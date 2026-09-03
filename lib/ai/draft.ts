import { z } from "zod";
import { addDays, endOfMonth, isISODate, type ISODate } from "@/lib/date/civil";
import { monthKey, resolveRelativeDate, checkDateSanity, formatMonthLong } from "@/lib/date/ist";
import { matchMenuItem, resolvePriceOn, type PricedMenuItem } from "@/lib/money/menu";
import { lineTotal, quantityDelta } from "@/lib/money/pricing";
import { splitByWeights } from "@/lib/money/split";
import { rupeesToPaise, formatRupees, type Paise } from "@/lib/money/paise";
import { presentDayWeights, residentWeights, type Absence } from "@/lib/money/presence";
import { checkFractionAllowed, parseQuantity } from "./quantities";
import { resolveMemberName, type ResolvableMember } from "./resolve";
import { TOOL_SCHEMAS, type ToolName } from "./tools";

/**
 * Turning a parsed tool call into a reviewable draft.
 *
 * Everything here is deterministic. The model has already had its say; from
 * this point the app resolves names against the roster, items against the
 * menu, prices against `menu_prices` on the meal date, and computes every
 * amount with the money engine.
 *
 * The output is a preview plus a list of warnings. A **blocking** warning
 * cannot be confirmed at all -- these are the Section 6.3 rules. An
 * **advisory** warning is shown but does not stop the write.
 */

export type WarningCode =
  | "quantity_mismatch"
  | "unknown_person"
  | "unknown_item"
  | "ambiguous_person"
  | "no_price"
  | "price_differs"
  | "fraction_not_allowed"
  | "missing_split"
  | "duplicate_entry"
  | "month_locked"
  | "date_far_past"
  | "date_future"
  | "negative_amount";

export type DraftWarning = {
  readonly code: WarningCode;
  readonly severity: "blocking" | "advisory";
  readonly message: string;
  /** Which line it concerns, when it concerns one. */
  readonly lineIndex?: number;
  /** Offered resolutions the confirm sheet can render as one-tap actions. */
  readonly actions?: readonly DraftAction[];
};

export type DraftAction =
  | { readonly kind: "share_remainder"; readonly lineIndex: number; readonly label: string }
  | { readonly kind: "add_guest"; readonly name: string; readonly label: string }
  | { readonly kind: "set_price"; readonly itemName: string; readonly label: string }
  | { readonly kind: "choose_person"; readonly query: string; readonly candidates: readonly { id: string; displayName: string }[]; readonly label: string }
  | { readonly kind: "assign_eaters"; readonly lineIndex: number; readonly label: string }
  | { readonly kind: "replace_entry"; readonly mealId: string; readonly label: string }
  | { readonly kind: "add_as_second"; readonly label: string }
  | { readonly kind: "open_form"; readonly label: string };

export type DraftLinePreview = {
  readonly description: string;
  readonly menuItemId: string | null;
  readonly quantity: number;
  readonly unitPricePaise: string;
  readonly lineTotalPaise: string;
  readonly shares: readonly {
    readonly memberId: string;
    readonly displayName: string;
    readonly quantity: number;
    readonly amountPaise: string;
  }[];
};

export type Draft = {
  readonly toolName: ToolName;
  readonly title: string;
  readonly summary: string;
  readonly warnings: readonly DraftWarning[];
  readonly canConfirm: boolean;
  /** Rendered on the confirm sheet. Amounts are strings for the RSC boundary. */
  readonly preview: {
    readonly kind: "meal" | "bill" | "payment" | "absence" | "guest" | "question" | "clarification";
    readonly date?: string;
    readonly mealType?: string;
    readonly vendorName?: string;
    readonly lines?: readonly DraftLinePreview[];
    readonly totalPaise?: string;
    readonly memberTotals?: readonly {
      readonly memberId: string;
      readonly displayName: string;
      readonly amountPaise: string;
    }[];
    readonly question?: string;
    readonly [key: string]: unknown;
  };
  /** The exact jsonb the write RPC will be given, if confirmed. */
  readonly payload: Record<string, unknown> | null;
};

export type DraftContext = {
  readonly householdId: string;
  readonly members: readonly ResolvableMember[];
  readonly memberNames: ReadonlyMap<string, string>;
  readonly absences: readonly Absence[];
  readonly menu: readonly PricedMenuItem[];
  readonly vendors: readonly { id: string; name: string }[];
  readonly today: ISODate;
  readonly speakerMemberId: string;
  /** Confirmed meals, for duplicate detection. */
  readonly existingMeals: readonly {
    readonly id: string;
    readonly mealDate: ISODate;
    readonly mealType: string;
    readonly vendorId: string | null;
  }[];
  /** First-of-month dates that are locked. */
  readonly lockedMonths: readonly ISODate[];
};

// --- date resolution ---------------------------------------------------------

type DateHint =
  | "today"
  | "yesterday"
  | "tomorrow"
  | "day_before_yesterday"
  | "day_after_tomorrow"
  | "explicit";

function resolveDate(
  hint: DateHint,
  explicit: string | null,
  today: ISODate,
): { date: ISODate } | { error: string } {
  if (hint === "explicit") {
    if (!explicit || !isISODate(explicit)) {
      return { error: "That date is not one I can read." };
    }
    return { date: explicit };
  }
  // `todayIST()` is not consulted here: `today` was resolved on the server and
  // is passed in, so a wrong browser clock cannot shift the entry.
  return { date: resolveRelativeDate(hint, new Date(`${today}T12:00:00+05:30`)) };
}

function dateWarnings(date: ISODate, context: DraftContext): DraftWarning[] {
  const warnings: DraftWarning[] = [];

  if (context.lockedMonths.includes(monthKey(date))) {
    warnings.push({
      code: "month_locked",
      severity: "blocking",
      message: `${formatMonthLong(date)} is locked. An admin can reopen it from the statement.`,
    });
  }

  const sanity = checkDateSanity(date, new Date(`${context.today}T12:00:00+05:30`));
  if (sanity.kind === "future") {
    warnings.push({
      code: "date_future",
      severity: "advisory",
      message: `That is ${sanity.daysAhead} day${sanity.daysAhead === 1 ? "" : "s"} in the future. Confirm if you meant it.`,
    });
  } else if (sanity.kind === "old") {
    warnings.push({
      code: "date_far_past",
      severity: "advisory",
      message: `That was ${sanity.daysAgo} days ago. Confirm if you meant it.`,
    });
  }

  return warnings;
}

// --- vendor meal -------------------------------------------------------------

type VendorMealPayload = z.infer<(typeof TOOL_SCHEMAS)["log_vendor_meal"]>;

function buildVendorMeal(payload: VendorMealPayload, context: DraftContext): Draft {
  const warnings: DraftWarning[] = [];

  const dateResult = resolveDate(payload.dateHint, payload.explicitDate, context.today);
  if ("error" in dateResult) {
    return clarification(dateResult.error, ["the date"], "log_vendor_meal");
  }
  const date = dateResult.date;
  warnings.push(...dateWarnings(date, context));

  const mealType = payload.mealType ?? "dinner";

  // Vendor: named, or the only one the flat uses.
  const vendor = payload.vendorName
    ? (context.vendors.find(
        (v) => v.name.toLowerCase() === payload.vendorName?.toLowerCase(),
      ) ?? context.vendors[0])
    : context.vendors[0];

  if (!vendor) {
    return clarification(
      "Which vendor was this from? Add one in Settings first.",
      ["the vendor"],
      "log_vendor_meal",
    );
  }

  // Duplicate detection: same date + meal type + vendor already confirmed.
  const duplicate = context.existingMeals.find(
    (m) => m.mealDate === date && m.mealType === mealType && m.vendorId === vendor.id,
  );
  if (duplicate) {
    warnings.push({
      code: "duplicate_entry",
      severity: "advisory",
      message: `There is already a ${mealType} from ${vendor.name} on ${date}.`,
      actions: [
        { kind: "replace_entry", mealId: duplicate.id, label: "Replace it" },
        { kind: "add_as_second", label: "Add as a second order" },
      ],
    });
  }

  const lines: DraftLinePreview[] = [];
  const memberTotals = new Map<string, bigint>();
  let mealTotal = 0n;

  for (const [index, line] of payload.lines.entries()) {
    // --- item ---------------------------------------------------------------
    const match = matchMenuItem(context.menu, line.itemName);

    if (match.kind === "unknown") {
      warnings.push({
        code: "unknown_item",
        severity: "blocking",
        message: `"${line.itemName}" is not on the menu. Add it with a price, or enter this order on the form.`,
        lineIndex: index,
        actions: [
          { kind: "set_price", itemName: line.itemName, label: `Add "${line.itemName}" to the menu` },
          { kind: "open_form", label: "Enter it on the form" },
        ],
      });
      continue;
    }
    if (match.kind === "ambiguous") {
      warnings.push({
        code: "unknown_item",
        severity: "blocking",
        message: `"${line.itemName}" could be ${match.candidates.map((c) => c.name).join(" or ")}. Which one?`,
        lineIndex: index,
      });
      continue;
    }

    const item = match.item;

    // --- quantity -----------------------------------------------------------
    const total = parseQuantity(line.totalQuantity);
    if (!total.ok) {
      warnings.push({
        code: "quantity_mismatch",
        severity: "blocking",
        message: `${item.name}: ${total.reason}.`,
        lineIndex: index,
      });
      continue;
    }

    const fractionProblem = checkFractionAllowed(total.value, item.allowsFractional, item.name);
    if (fractionProblem) {
      warnings.push({
        code: "fraction_not_allowed",
        severity: "blocking",
        message: fractionProblem,
        lineIndex: index,
      });
      continue;
    }

    // --- price --------------------------------------------------------------
    const menuPrice = resolvePriceOn(item, date);
    let unitPrice: Paise | null = menuPrice;

    if (line.statedUnitPrice) {
      const stated = safeRupees(line.statedUnitPrice);
      if (stated !== null) {
        unitPrice = stated;
        if (menuPrice !== null && menuPrice !== stated) {
          // The user's price wins for this entry; the menu is untouched.
          warnings.push({
            code: "price_differs",
            severity: "advisory",
            message: `The menu says ${formatRupees(menuPrice)} for ${item.name}, you said ${formatRupees(stated)}. Using yours for this order.`,
            lineIndex: index,
            actions: [
              { kind: "set_price", itemName: item.name, label: "Save as the new menu price" },
            ],
          });
        }
      }
    }

    if (unitPrice === null) {
      warnings.push({
        code: "no_price",
        severity: "blocking",
        message: `${item.name} has no price for ${date}. Add one before saving.`,
        lineIndex: index,
        actions: [{ kind: "set_price", itemName: item.name, label: `Set a price for ${item.name}` }],
      });
      continue;
    }

    // --- who ate it ---------------------------------------------------------
    const perMember: { memberId: string; quantity: number }[] = [];
    let personProblem = false;

    for (const entry of line.perPerson) {
      const resolution = resolveMemberName(entry.person, context.members, {
        onDate: date,
        absences: context.absences,
        speakerMemberId: context.speakerMemberId,
      });

      const quantity = parseQuantity(entry.quantity);
      if (!quantity.ok) {
        warnings.push({
          code: "quantity_mismatch",
          severity: "blocking",
          message: `${entry.person} on ${item.name}: ${quantity.reason}.`,
          lineIndex: index,
        });
        personProblem = true;
        continue;
      }

      switch (resolution.kind) {
        case "resolved":
          perMember.push({ memberId: resolution.memberId, quantity: quantity.value });
          break;

        case "everyone": {
          // "sabne aadha plate" -- the stated quantity is *each*, not the total.
          for (const memberId of resolution.memberIds) {
            perMember.push({ memberId, quantity: quantity.value });
          }
          break;
        }

        case "ambiguous":
          warnings.push({
            code: "ambiguous_person",
            severity: "blocking",
            message: `"${entry.person}" could be ${resolution.candidates.map((c) => c.displayName).join(" or ")}.`,
            lineIndex: index,
            actions: [
              {
                kind: "choose_person",
                query: entry.person,
                candidates: resolution.candidates,
                label: "Choose who",
              },
            ],
          });
          personProblem = true;
          break;

        case "unknown":
          warnings.push({
            code: "unknown_person",
            severity: "blocking",
            message: `"${entry.person}" is not in this flat.`,
            lineIndex: index,
            actions: [
              { kind: "add_guest", name: entry.person, label: `Add ${entry.person} as a guest` },
            ],
          });
          personProblem = true;
          break;
      }
    }

    if (personProblem) continue;

    if (perMember.length === 0) {
      // The brief is explicit: no breakdown means ask, never split evenly.
      warnings.push({
        code: "missing_split",
        severity: "blocking",
        message: `Who ate the ${item.name}?`,
        lineIndex: index,
        actions: [{ kind: "assign_eaters", lineIndex: index, label: "Say who ate it" }],
      });
      continue;
    }

    // Merge duplicate mentions of the same person on one line.
    const merged = new Map<string, number>();
    for (const entry of perMember) {
      merged.set(entry.memberId, (merged.get(entry.memberId) ?? 0) + entry.quantity);
    }
    const weights = [...merged.entries()].map(([memberId, quantity]) => ({
      memberId,
      weight: quantity,
    }));

    // --- quantity conservation ---------------------------------------------
    const balance = quantityDelta(total.value, weights);
    if (!balance.balanced) {
      const missing = Math.abs(balance.delta);
      warnings.push({
        code: "quantity_mismatch",
        severity: "blocking",
        message:
          balance.delta > 0
            ? `${total.value} ${item.name} ordered but only ${total.value - missing} accounted for — ${missing} unassigned.`
            : `More ${item.name} assigned (${total.value + missing}) than ordered (${total.value}).`,
        lineIndex: index,
        ...(balance.delta > 0
          ? {
              actions: [
                {
                  kind: "share_remainder" as const,
                  lineIndex: index,
                  label: `Share the remaining ${missing} equally`,
                },
              ],
            }
          : {}),
      });
      continue;
    }

    // --- price it -----------------------------------------------------------
    const lineTotalPaise = lineTotal(total.value, unitPrice);
    const shares = splitByWeights(lineTotalPaise, weights);

    mealTotal += lineTotalPaise;
    for (const share of shares) {
      memberTotals.set(
        share.memberId,
        (memberTotals.get(share.memberId) ?? 0n) + share.amountPaise,
      );
    }

    lines.push({
      description: item.name,
      menuItemId: item.id,
      quantity: total.value,
      unitPricePaise: unitPrice.toString(),
      lineTotalPaise: lineTotalPaise.toString(),
      shares: shares.map((share) => ({
        memberId: share.memberId,
        displayName: context.memberNames.get(share.memberId) ?? "Unknown",
        quantity: merged.get(share.memberId) ?? 0,
        amountPaise: share.amountPaise.toString(),
      })),
    });
  }

  const blocking = warnings.some((w) => w.severity === "blocking");
  const canConfirm = !blocking && lines.length > 0;

  return {
    toolName: "log_vendor_meal",
    title: `${vendor.name} · ${mealType}`,
    summary: canConfirm
      ? `${lines.length} item${lines.length === 1 ? "" : "s"}, ${formatRupees(mealTotal as Paise)}`
      : "Needs a moment before this can be saved",
    warnings,
    canConfirm,
    preview: {
      kind: "meal",
      date,
      mealType,
      vendorName: vendor.name,
      lines,
      totalPaise: mealTotal.toString(),
      memberTotals: [...memberTotals.entries()]
        .sort(([, a], [, b]) => Number(b - a))
        .map(([memberId, amount]) => ({
          memberId,
          displayName: context.memberNames.get(memberId) ?? "Unknown",
          amountPaise: amount.toString(),
        })),
    },
    payload: canConfirm
      ? {
          meal_date: date,
          meal_type: mealType,
          source: "vendor",
          vendor_id: vendor.id,
          paid_by_member_id: null,
          total_paise: Number(mealTotal),
          lines: lines.map((line) => ({
            menu_item_id: line.menuItemId,
            description: line.description,
            quantity: line.quantity,
            unit_price_paise: Number(line.unitPricePaise),
            line_total_paise: Number(line.lineTotalPaise),
            shares: line.shares.map((share) => ({
              member_id: share.memberId,
              quantity: share.quantity,
              amount_paise: Number(share.amountPaise),
            })),
          })),
        }
      : null,
  };
}

// --- bill --------------------------------------------------------------------

type BillPayload = z.infer<(typeof TOOL_SCHEMAS)["log_bill"]>;

function buildBill(payload: BillPayload, context: DraftContext): Draft {
  const warnings: DraftWarning[] = [];

  let periodStart: ISODate;
  let periodEnd: ISODate;

  if (payload.periodHint === "explicit") {
    if (!payload.periodStart || !isISODate(payload.periodStart)) {
      return clarification("Which period does this bill cover?", ["the period"], "log_bill");
    }
    periodStart = payload.periodStart;
    periodEnd =
      payload.periodEnd && isISODate(payload.periodEnd)
        ? payload.periodEnd
        : endOfMonth(periodStart);
  } else if (payload.periodHint === "last_month") {
    periodStart = monthKey(addDays(monthKey(context.today), -1));
    periodEnd = endOfMonth(periodStart);
  } else {
    periodStart = monthKey(context.today);
    periodEnd = endOfMonth(periodStart);
  }

  warnings.push(...dateWarnings(periodStart, context));

  const total = safeRupees(payload.statedTotal);
  if (total === null || total <= 0n) {
    return clarification("How much was the bill?", ["the amount"], "log_bill");
  }

  const rule =
    payload.splitRule ?? (payload.category === "rent" ? "equal" : "by_present_days");

  const weights =
    rule === "by_present_days"
      ? presentDayWeights(context.members, { start: periodStart, end: periodEnd }, context.absences)
      : residentWeights(context.members, { start: periodStart, end: periodEnd });

  if (weights.length === 0) {
    return clarification(
      "Nobody was here during that period, so there is nobody to split this between.",
      ["who should pay"],
      "log_bill",
    );
  }

  let paidByMemberId: string | null = null;
  if (payload.paidBy) {
    const resolution = resolveMemberName(payload.paidBy, context.members, {
      onDate: periodStart,
      absences: context.absences,
      speakerMemberId: context.speakerMemberId,
    });
    if (resolution.kind === "resolved") {
      paidByMemberId = resolution.memberId;
    } else {
      warnings.push({
        code: "unknown_person",
        severity: "advisory",
        message: `Could not tell who "${payload.paidBy}" is, so this is logged as unpaid.`,
      });
    }
  }

  const shares = splitByWeights(total, weights);
  const label = payload.label ?? `${formatMonthLong(periodStart)} ${payload.category.replace("_", " ")}`;
  const blocking = warnings.some((w) => w.severity === "blocking");

  return {
    toolName: "log_bill",
    title: label,
    summary: `${formatRupees(total)}, split ${rule === "by_present_days" ? "by days present" : "equally"}`,
    warnings,
    canConfirm: !blocking,
    preview: {
      kind: "bill",
      date: periodStart,
      periodStart,
      periodEnd,
      splitRule: rule,
      totalPaise: total.toString(),
      memberTotals: shares.map((share) => ({
        memberId: share.memberId,
        displayName: context.memberNames.get(share.memberId) ?? "Unknown",
        amountPaise: share.amountPaise.toString(),
        weight: weights.find((w) => w.memberId === share.memberId)?.weight ?? 0,
      })),
    },
    payload: blocking
      ? null
      : {
          category: payload.category,
          label,
          period_start: periodStart,
          period_end: periodEnd,
          total_paise: Number(total),
          paid_by_member_id: paidByMemberId,
          split_rule: rule,
          shares: shares.map((share) => ({
            member_id: share.memberId,
            weight: weights.find((w) => w.memberId === share.memberId)?.weight ?? 0,
            amount_paise: Number(share.amountPaise),
          })),
        },
  };
}

// --- payment -----------------------------------------------------------------

type PaymentPayload = z.infer<(typeof TOOL_SCHEMAS)["record_payment"]>;

function buildPayment(payload: PaymentPayload, context: DraftContext): Draft {
  const dateResult = resolveDate(payload.dateHint, payload.explicitDate, context.today);
  if ("error" in dateResult) {
    return clarification(dateResult.error, ["the date"], "record_payment");
  }
  const date = dateResult.date;

  const resolveOne = (name: string) =>
    resolveMemberName(name, context.members, {
      onDate: date,
      absences: context.absences,
      speakerMemberId: context.speakerMemberId,
    });

  const from = resolveOne(payload.from);
  const to = resolveOne(payload.to);

  if (from.kind !== "resolved" || to.kind !== "resolved") {
    const unclear = [from.kind !== "resolved" ? payload.from : null, to.kind !== "resolved" ? payload.to : null]
      .filter((n): n is string => n !== null)
      .join(" and ");
    return clarification(`Who is ${unclear}?`, [unclear], "record_payment");
  }

  if (from.memberId === to.memberId) {
    return clarification("A payment needs two different people.", ["who paid whom"], "record_payment");
  }

  const amount = safeRupees(payload.statedAmount);
  if (amount === null || amount <= 0n) {
    return clarification("How much was paid?", ["the amount"], "record_payment");
  }

  const warnings = dateWarnings(date, context);
  const blocking = warnings.some((w) => w.severity === "blocking");

  return {
    toolName: "record_payment",
    title: `${context.memberNames.get(from.memberId)} pays ${context.memberNames.get(to.memberId)}`,
    summary: formatRupees(amount),
    warnings,
    canConfirm: !blocking,
    preview: {
      kind: "payment",
      date,
      totalPaise: amount.toString(),
      fromName: context.memberNames.get(from.memberId) ?? "Unknown",
      toName: context.memberNames.get(to.memberId) ?? "Unknown",
      method: payload.method ?? "upi",
    },
    payload: blocking
      ? null
      : {
          from_member_id: from.memberId,
          to_member_id: to.memberId,
          amount_paise: Number(amount),
          paid_on: date,
          method: payload.method ?? "upi",
        },
  };
}

// --- absence and guest -------------------------------------------------------

type AbsencePayload = z.infer<(typeof TOOL_SCHEMAS)["log_absence"]>;

function buildAbsence(payload: AbsencePayload, context: DraftContext): Draft {
  if (!isISODate(payload.startDate) || !isISODate(payload.endDate)) {
    return clarification("Which dates were they away?", ["the dates"], "log_absence");
  }
  if (payload.endDate < payload.startDate) {
    return clarification("That range ends before it starts.", ["the dates"], "log_absence");
  }

  const person = resolveMemberName(payload.person, context.members, {
    onDate: payload.startDate,
    absences: context.absences,
    speakerMemberId: context.speakerMemberId,
  });

  if (person.kind !== "resolved") {
    return clarification(`Who is "${payload.person}"?`, [payload.person], "log_absence");
  }

  const warnings = dateWarnings(payload.startDate, context);
  const blocking = warnings.some((w) => w.severity === "blocking");

  return {
    toolName: "log_absence",
    title: `${context.memberNames.get(person.memberId)} away`,
    summary: `${payload.startDate} to ${payload.endDate}`,
    warnings,
    canConfirm: !blocking,
    preview: {
      kind: "absence",
      date: payload.startDate,
      endDate: payload.endDate,
      personName: context.memberNames.get(person.memberId) ?? "Unknown",
    },
    payload: blocking
      ? null
      : {
          member_id: person.memberId,
          start_date: payload.startDate,
          end_date: payload.endDate,
          note: payload.note,
        },
  };
}

type GuestPayload = z.infer<(typeof TOOL_SCHEMAS)["add_guest"]>;

function buildGuest(payload: GuestPayload, context: DraftContext): Draft {
  if (!isISODate(payload.arrivalDate)) {
    return clarification("When did they arrive?", ["the arrival date"], "add_guest");
  }

  return {
    toolName: "add_guest",
    title: `Add ${payload.name} as a guest`,
    summary: "Eats with the flat, pays no bills",
    warnings: [],
    canConfirm: true,
    preview: {
      kind: "guest",
      date: payload.arrivalDate,
      guestName: payload.name,
      expectedDeparture: payload.expectedDeparture,
    },
    payload: {
      household_id: context.householdId,
      display_name: payload.name,
      is_resident: false,
      joined_on: payload.arrivalDate,
      left_on: payload.expectedDeparture,
    },
  };
}

// --- helpers -----------------------------------------------------------------

function clarification(question: string, missing: readonly string[], toolName: ToolName): Draft {
  return {
    toolName,
    title: "One thing first",
    summary: question,
    warnings: [],
    canConfirm: false,
    preview: { kind: "clarification", question, missing },
    payload: null,
  };
}

/** Parse a stated amount without letting a bad string throw. */
function safeRupees(value: string): Paise | null {
  try {
    return rupeesToPaise(value);
  } catch {
    return null;
  }
}

/**
 * Build a draft from a validated tool call.
 *
 * Pure: everything it needs is in `context`, which is what lets the acceptance
 * tests run the whole parse-to-preview path against fixtures with no database
 * and no API.
 */
export function buildDraft(
  toolName: ToolName,
  payload: unknown,
  context: DraftContext,
): Draft {
  switch (toolName) {
    case "log_vendor_meal":
      return buildVendorMeal(payload as VendorMealPayload, context);
    case "log_bill":
      return buildBill(payload as BillPayload, context);
    case "record_payment":
      return buildPayment(payload as PaymentPayload, context);
    case "log_absence":
      return buildAbsence(payload as AbsencePayload, context);
    case "add_guest":
      return buildGuest(payload as GuestPayload, context);

    case "need_clarification": {
      const p = payload as z.infer<(typeof TOOL_SCHEMAS)["need_clarification"]>;
      return clarification(p.question, p.missing, "need_clarification");
    }

    default:
      // log_home_meal, log_grocery, correct_entry, void_entry and ask_question
      // are handled by their own paths (reports) or route to the form. Rather
      // than half-implement them here, say so plainly.
      return clarification(
        "I understood that, but it needs the form. Opening it for you.",
        [toolName],
        toolName,
      );
  }
}
