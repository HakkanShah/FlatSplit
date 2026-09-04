"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { requireContext, toPresenceAbsences, toPresenceMembers } from "@/lib/data/context";
import { billInput, type BillInput } from "@/lib/validation/entries";
import { rupeesToPaise, type Paise } from "@/lib/money/paise";
import { splitByWeights, type Weight } from "@/lib/money/split";
import { presentDayWeights, residentWeights } from "@/lib/money/presence";
import { humaniseDbError, type ActionResult } from "./errors";
import type { DateRange } from "@/lib/date/civil";
import { DEMO_READONLY_MESSAGE, isDemoMode } from "@/lib/demo/mode";

/**
 * Writing a bill.
 *
 * Rent is equal among residents. Utilities are weighted by days present, so a
 * flatmate away for half of August pays for half of August's electricity and
 * one away the whole period pays nothing at all.
 *
 * The weights are resolved here, once, and stored on `bill_shares` alongside
 * the amounts. They are never recomputed on read -- logging a trip in October
 * must not restate a settled August bill.
 */

export type SplitPreview = {
  readonly memberId: string;
  readonly displayName: string;
  readonly weight: number;
  readonly amountPaise: string;
};

/** Weights for a rule, before any money is involved. */
function weightsFor(
  rule: BillInput["splitRule"],
  input: BillInput,
  members: ReturnType<typeof toPresenceMembers>,
  absences: ReturnType<typeof toPresenceAbsences>,
): Weight[] {
  const period: DateRange = { start: input.periodStart, end: input.periodEnd };

  switch (rule) {
    case "equal":
      return residentWeights(members, period);
    case "by_present_days":
      return presentDayWeights(members, period, absences);
    case "custom":
      return (input.customWeights ?? [])
        .filter((w) => w.weight > 0)
        .map((w) => ({ memberId: w.memberId, weight: w.weight }));
  }
}

/**
 * The live preview the Bills form shows as you change the rule.
 *
 * Amounts come back as strings: `bigint` cannot cross the RSC boundary into a
 * Client Component's props.
 */
export async function previewBillSplit(
  raw: unknown,
): Promise<ActionResult<{ shares: SplitPreview[]; totalPaise: string }>> {
  const parsed = billInput.safeParse(raw);
  if (!parsed.success) {
    return { ok: false, error: parsed.error.issues[0]?.message ?? "not a valid bill" };
  }

  const context = await requireContext();
  const input = parsed.data;

  const total = rupeesToPaise(input.total);
  const weights = weightsFor(
    input.splitRule,
    input,
    toPresenceMembers(context.members),
    toPresenceAbsences(context.absences),
  );

  if (weights.length === 0) {
    return {
      ok: false,
      error:
        "Nobody was here for any of that period, so a by-days split has nothing to " +
        "divide. Switch to an equal split if the flat still owes this.",
    };
  }

  try {
    const shares = splitByWeights(total, weights);
    return {
      ok: true,
      data: {
        totalPaise: total.toString(),
        shares: shares.map((s) => ({
          memberId: s.memberId,
          displayName:
            context.members.find((m) => m.id === s.memberId)?.displayName ?? "Unknown",
          weight: weights.find((w) => w.memberId === s.memberId)?.weight ?? 0,
          amountPaise: s.amountPaise.toString(),
        })),
      },
    };
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : "could not split this" };
  }
}

export async function createBill(raw: unknown): Promise<ActionResult<{ billId: string }>> {
  if (isDemoMode()) return { ok: false, error: DEMO_READONLY_MESSAGE };

  const parsed = billInput.safeParse(raw);
  if (!parsed.success) {
    const first = parsed.error.issues[0];
    return {
      ok: false,
      error: first?.message ?? "that bill is not valid",
      ...(first?.path.length ? { field: first.path.join(".") } : {}),
    };
  }

  const context = await requireContext();
  const input = parsed.data;

  const total: Paise = rupeesToPaise(input.total);
  if (total <= 0n) return { ok: false, error: "A bill needs an amount." };

  const weights = weightsFor(
    input.splitRule,
    input,
    toPresenceMembers(context.members),
    toPresenceAbsences(context.absences),
  );

  if (weights.length === 0) {
    return {
      ok: false,
      error: "Nobody was here during that period, so there is nobody to split this between.",
    };
  }

  let shares;
  try {
    shares = splitByWeights(total, weights);
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : "could not split this" };
  }

  const supabase = await createClient();
  const { data, error } = await supabase.rpc("create_bill", {
    p_household_id: context.householdId,
    p_payload: {
      category: input.category,
      label: input.label,
      period_start: input.periodStart,
      period_end: input.periodEnd,
      total_paise: Number(total),
      paid_by_member_id: input.paidByMemberId,
      split_rule: input.splitRule,
      note: input.note,
      raw_input: input.rawInput,
      shares: shares.map((s) => ({
        member_id: s.memberId,
        weight: weights.find((w) => w.memberId === s.memberId)?.weight ?? 0,
        amount_paise: Number(s.amountPaise),
      })),
    },
  });

  if (error) return { ok: false, error: humaniseDbError(error.message) };

  revalidatePath("/", "layout");
  return { ok: true, data: { billId: data as unknown as string } };
}

export async function voidBill(billId: string, reason: string): Promise<ActionResult> {
  if (isDemoMode()) return { ok: false, error: DEMO_READONLY_MESSAGE };

  if (reason.trim() === "") return { ok: false, error: "Say why this is being voided." };

  const supabase = await createClient();
  const { error } = await supabase.rpc("void_bill", {
    p_bill_id: billId,
    p_reason: reason.trim(),
  });

  if (error) return { ok: false, error: humaniseDbError(error.message) };

  revalidatePath("/", "layout");
  return { ok: true, data: undefined };
}
