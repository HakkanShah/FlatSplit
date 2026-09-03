import { createClient } from "@/lib/supabase/server";
import { toPaise, formatRupees, type Paise } from "@/lib/money/paise";
import { addDays } from "@/lib/date/civil";
import { formatMonthLong, monthKey } from "@/lib/date/ist";
import { resolveMemberName } from "./resolve";
import { matchMenuItem } from "@/lib/money/menu";
import type { DraftContext } from "./draft";

/**
 * Read-only questions.
 *
 * `ask_question` maps to exactly these five named reports and nothing else.
 * The model chooses a report and its arguments; it never composes a query.
 * That is what makes it safe to answer a question without a confirmation step
 * -- there is no reachable code path from an utterance to arbitrary SQL, so
 * the worst a bad parse can do is answer the wrong question.
 */

export type ReportAnswer = {
  readonly headline: string;
  readonly detail?: string;
  readonly rows?: readonly { readonly label: string; readonly amountPaise: string }[];
};

type AskQuestion = {
  report: "monthSummary" | "memberSummary" | "vendorTotal" | "balances" | "itemHistory";
  person: string | null;
  itemName: string | null;
  monthHint: "this_month" | "last_month" | "explicit";
  explicitMonth: string | null;
};

function resolveMonth(payload: AskQuestion, today: string): string {
  if (payload.monthHint === "explicit" && payload.explicitMonth) {
    return monthKey(payload.explicitMonth);
  }
  if (payload.monthHint === "last_month") {
    return monthKey(addDays(monthKey(today), -1));
  }
  return monthKey(today);
}

export async function runReport(
  raw: unknown,
  context: DraftContext,
  householdId: string,
): Promise<ReportAnswer> {
  const payload = raw as AskQuestion;
  const month = resolveMonth(payload, context.today);
  const supabase = await createClient();

  switch (payload.report) {
    case "memberSummary": {
      if (!payload.person) {
        return { headline: "Who did you mean?" };
      }
      const resolution = resolveMemberName(payload.person, context.members, {
        onDate: context.today,
        absences: context.absences,
        speakerMemberId: context.speakerMemberId,
      });
      if (resolution.kind !== "resolved") {
        return { headline: `I do not know who "${payload.person}" is.` };
      }

      const { data, error } = await supabase
        .from("v_member_month_food")
        .select("amount_paise, source")
        .eq("household_id", householdId)
        .eq("member_id", resolution.memberId)
        .eq("month", month);
      if (error) throw error;

      const total = (data ?? []).reduce<bigint>((a, r) => a + toPaise(r.amount_paise ?? 0), 0n);
      const name = context.memberNames.get(resolution.memberId) ?? payload.person;

      return {
        headline: `${name} spent ${formatRupees(total as Paise)} on food in ${formatMonthLong(month)}.`,
      };
    }

    case "monthSummary": {
      const { data, error } = await supabase
        .from("v_member_month_food")
        .select("member_id, amount_paise")
        .eq("household_id", householdId)
        .eq("month", month);
      if (error) throw error;

      const byMember = new Map<string, bigint>();
      for (const row of data ?? []) {
        if (!row.member_id) continue;
        byMember.set(
          row.member_id,
          (byMember.get(row.member_id) ?? 0n) + toPaise(row.amount_paise ?? 0),
        );
      }

      const total = [...byMember.values()].reduce((a, b) => a + b, 0n);
      return {
        headline: `${formatMonthLong(month)}: ${formatRupees(total as Paise)} on food.`,
        rows: [...byMember.entries()]
          .sort(([, a], [, b]) => Number(b - a))
          .map(([memberId, amount]) => ({
            label: context.memberNames.get(memberId) ?? "Unknown",
            amountPaise: amount.toString(),
          })),
      };
    }

    case "vendorTotal": {
      const { data, error } = await supabase
        .from("v_vendor_month_total")
        .select("vendor_id, total_paise, order_count")
        .eq("household_id", householdId)
        .eq("month", month);
      if (error) throw error;

      const rows = (data ?? []).map((r) => ({
        label:
          context.vendors.find((v) => v.id === r.vendor_id)?.name ?? "Vendor",
        amountPaise: toPaise(r.total_paise ?? 0).toString(),
      }));
      const total = rows.reduce<bigint>((a, r) => a + BigInt(r.amountPaise), 0n);

      return {
        headline: `${formatMonthLong(month)} vendor total: ${formatRupees(total as Paise)}.`,
        rows,
      };
    }

    case "balances": {
      const { data, error } = await supabase
        .from("v_member_balances")
        .select("member_id, net_paise")
        .eq("household_id", householdId);
      if (error) throw error;

      const rows = (data ?? [])
        .filter((r): r is typeof r & { member_id: string } => r.member_id !== null)
        .map((r) => ({
          label: context.memberNames.get(r.member_id) ?? "Unknown",
          amountPaise: toPaise(r.net_paise ?? 0).toString(),
        }))
        .sort((a, b) => Number(BigInt(b.amountPaise) - BigInt(a.amountPaise)));

      return {
        headline: "Where everyone stands.",
        detail: "A positive number means the flat owes them.",
        rows,
      };
    }

    case "itemHistory": {
      if (!payload.itemName) return { headline: "Which item?" };

      const match = matchMenuItem(context.menu, payload.itemName);
      if (match.kind === "unknown" || match.kind === "ambiguous") {
        return { headline: `I do not have "${payload.itemName}" on the menu.` };
      }

      const { data, error } = await supabase
        .from("v_item_history")
        .select("meal_date, quantity, unit_price_paise, line_total_paise")
        .eq("household_id", householdId)
        .eq("menu_item_id", match.item.id)
        .gte("meal_date", month)
        .order("meal_date", { ascending: false })
        .limit(60);
      if (error) throw error;

      const rows = data ?? [];
      const totalQuantity = rows.reduce((a, r) => a + Number(r.quantity ?? 0), 0);
      const totalSpend = rows.reduce<bigint>((a, r) => a + toPaise(r.line_total_paise ?? 0), 0n);

      return {
        headline: `${totalQuantity} ${match.item.name} since ${formatMonthLong(month)}, ${formatRupees(totalSpend as Paise)} in all.`,
        detail:
          rows.length > 0
            ? `Most recently on ${rows[0]?.meal_date}.`
            : "Nothing logged in that period.",
      };
    }
  }
}
