"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { requireContext } from "@/lib/data/context";
import { mealInput, type MealInput } from "@/lib/validation/entries";
import { priceMeal, quantityDelta, type LineInput } from "@/lib/money/pricing";
import { rupeesToPaise, type Paise } from "@/lib/money/paise";
import { resolvePriceOn, type PriceWindow } from "@/lib/money/menu";
import { checkDateSanity } from "@/lib/date/ist";
import type { ISODate } from "@/lib/date/civil";
import { humaniseDbError, type ActionResult } from "./errors";
import { DEMO_READONLY_MESSAGE, isDemoMode } from "@/lib/demo/mode";

/**
 * Writing a meal.
 *
 * The one rule that shapes this file: **amounts are recomputed here, from the
 * database's own prices, and never taken from the caller.** The browser form
 * shows a live split preview and the AI confirm sheet shows a proposal, but
 * both are previews. What gets written is computed from quantities plus
 * `menu_prices`, so a tampered payload or a stale client cannot move money.
 */

/** Prices for the menu items a payload references, as of the meal date. */
async function loadPrices(
  householdId: string,
  menuItemIds: readonly string[],
): Promise<Map<string, PriceWindow[]>> {
  if (menuItemIds.length === 0) return new Map();

  const supabase = await createClient();
  const { data, error } = await supabase
    .from("menu_items")
    .select("id, menu_prices ( unit_price_paise, effective_from, effective_to )")
    .eq("household_id", householdId)
    .in("id", [...menuItemIds]);

  if (error) throw error;

  const map = new Map<string, PriceWindow[]>();
  for (const item of data ?? []) {
    map.set(
      item.id,
      (item.menu_prices ?? []).map((p) => ({
        unitPricePaise: BigInt(p.unit_price_paise) as Paise,
        effectiveFrom: p.effective_from,
        effectiveTo: p.effective_to,
      })),
    );
  }
  return map;
}

/**
 * Turn a validated input into priced lines.
 *
 * Exported because the AI confirm path needs exactly the same computation to
 * build its preview -- there must be one pricing implementation, not two that
 * agree most of the time.
 */
export async function priceMealInput(
  householdId: string,
  input: MealInput,
): Promise<
  | { readonly ok: true; readonly priced: ReturnType<typeof priceMeal>; readonly lines: LineInput[] }
  | { readonly ok: false; readonly error: string; readonly field?: string }
> {
  const menuItemIds = input.lines
    .map((l) => l.menuItemId)
    .filter((id): id is string => id !== null);
  const prices = await loadPrices(householdId, menuItemIds);

  const lines: LineInput[] = [];

  for (const [index, line] of input.lines.entries()) {
    // Quantity conservation blocks the write. There is no honest answer to
    // "who owes for the 13th roti", so the caller resolves it first.
    const balance = quantityDelta(line.quantity, line.perMember.map(toWeight));
    if (!balance.balanced) {
      const direction = balance.delta > 0 ? "short by" : "over by";
      return {
        ok: false,
        error: `"${line.description}": the per-person amounts are ${direction} ${Math.abs(balance.delta)}. Fix the split, or share the remainder equally.`,
        field: `lines.${index}.perMember`,
      };
    }

    let unitPricePaise: Paise;

    if (line.unitPriceOverride !== null) {
      // The user stated a price for this order. It wins for this entry only;
      // the menu is not silently rewritten.
      unitPricePaise = rupeesToPaise(line.unitPriceOverride);
    } else if (line.menuItemId !== null) {
      const resolved = resolvePriceOn(
        { prices: prices.get(line.menuItemId) ?? [] },
        input.mealDate as ISODate,
      );
      if (resolved === null) {
        return {
          ok: false,
          error: `No price for "${line.description}" on ${input.mealDate}. Add one, or enter the price for this order.`,
          field: `lines.${index}.unitPriceOverride`,
        };
      }
      unitPricePaise = resolved;
    } else {
      return {
        ok: false,
        error: `"${line.description}" is not on the menu, so it needs a price.`,
        field: `lines.${index}.unitPriceOverride`,
      };
    }

    lines.push({
      lineId: String(index),
      description: line.description,
      quantity: line.quantity,
      unitPricePaise,
      perMember: line.perMember.map(toWeight),
    });
  }

  try {
    return { ok: true, priced: priceMeal(lines), lines };
  } catch (error) {
    return {
      ok: false,
      error: error instanceof Error ? error.message : "could not price this meal",
    };
  }
}

function toWeight(p: { memberId: string; quantity: number }) {
  return { memberId: p.memberId, weight: p.quantity };
}

/** Build the jsonb payload `create_meal` expects from a priced meal. */
function toPayload(input: MealInput, priced: ReturnType<typeof priceMeal>) {
  return {
    meal_date: input.mealDate,
    meal_type: input.mealType,
    source: input.source,
    vendor_id: input.vendorId,
    paid_by_member_id: input.paidByMemberId,
    note: input.note,
    raw_input: input.rawInput,
    total_paise: Number(priced.totalPaise),
    lines: priced.lines.map((line, index) => ({
      menu_item_id: input.lines[index]?.menuItemId ?? null,
      description: line.description,
      quantity: line.quantity,
      unit_price_paise: Number(line.unitPricePaise),
      line_total_paise: Number(line.lineTotalPaise),
      shares: line.shares.map((share) => ({
        member_id: share.memberId,
        quantity:
          input.lines[index]?.perMember.find((p) => p.memberId === share.memberId)?.quantity ?? 0,
        amount_paise: Number(share.amountPaise),
      })),
    })),
  };
}

export async function createMeal(raw: unknown): Promise<ActionResult<{ mealId: string }>> {
  if (isDemoMode()) return { ok: false, error: DEMO_READONLY_MESSAGE };

  const parsed = mealInput.safeParse(raw);
  if (!parsed.success) {
    const first = parsed.error.issues[0];
    return {
      ok: false,
      error: first?.message ?? "that entry is not valid",
      ...(first?.path.length ? { field: first.path.join(".") } : {}),
    };
  }
  const input = parsed.data;
  const context = await requireContext();

  // Every named person must be on the roster. RLS would catch a cross-household
  // id anyway, but this produces a message a human can act on.
  const roster = new Set(context.members.map((m) => m.id));
  for (const line of input.lines) {
    for (const share of line.perMember) {
      if (!roster.has(share.memberId)) {
        return { ok: false, error: "That person is not in this flat." };
      }
    }
  }

  const priced = await priceMealInput(context.householdId, input);
  if (!priced.ok) return priced;

  const supabase = await createClient();
  const { data, error } = await supabase.rpc("create_meal", {
    p_household_id: context.householdId,
    p_payload: toPayload(input, priced.priced),
  });

  if (error) return { ok: false, error: humaniseDbError(error.message) };

  revalidatePath("/", "layout");
  return { ok: true, data: { mealId: data as unknown as string } };
}

export async function voidMeal(mealId: string, reason: string): Promise<ActionResult> {
  if (isDemoMode()) return { ok: false, error: DEMO_READONLY_MESSAGE };

  if (reason.trim() === "") {
    return { ok: false, error: "Say why this is being voided." };
  }

  const supabase = await createClient();
  const { error } = await supabase.rpc("void_meal", {
    p_meal_id: mealId,
    p_reason: reason.trim(),
  });

  if (error) return { ok: false, error: humaniseDbError(error.message) };

  revalidatePath("/", "layout");
  return { ok: true, data: undefined };
}

export async function replaceMeal(
  mealId: string,
  raw: unknown,
  reason: string,
): Promise<ActionResult<{ mealId: string }>> {
  if (isDemoMode()) return { ok: false, error: DEMO_READONLY_MESSAGE };

  const parsed = mealInput.safeParse(raw);
  if (!parsed.success) {
    return { ok: false, error: parsed.error.issues[0]?.message ?? "that entry is not valid" };
  }

  const context = await requireContext();
  const priced = await priceMealInput(context.householdId, parsed.data);
  if (!priced.ok) return priced;

  const supabase = await createClient();
  const { data, error } = await supabase.rpc("replace_meal", {
    p_household_id: context.householdId,
    p_meal_id: mealId,
    p_reason: reason.trim() || "corrected",
    p_payload: toPayload(parsed.data, priced.priced),
  });

  if (error) return { ok: false, error: humaniseDbError(error.message) };

  revalidatePath("/", "layout");
  return { ok: true, data: { mealId: data as unknown as string } };
}

/** Warn about, but do not block, a date that looks like a slip. */
export async function describeDateWarning(date: ISODate): Promise<string | null> {
  const sanity = checkDateSanity(date);
  if (sanity.kind === "future") {
    return `That date is ${sanity.daysAhead} day${sanity.daysAhead === 1 ? "" : "s"} in the future.`;
  }
  if (sanity.kind === "old") {
    return `That was ${sanity.daysAgo} days ago. Log it anyway?`;
  }
  return null;
}
