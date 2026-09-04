"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { requireContext } from "@/lib/data/context";
import { paymentInput } from "@/lib/validation/entries";
import { rupeesToPaise } from "@/lib/money/paise";
import { humaniseDbError, type ActionResult } from "./errors";
import { DEMO_READONLY_MESSAGE, isDemoMode } from "@/lib/demo/mode";

/**
 * Recording a settlement.
 *
 * A payment is the only entry that actually moves money between two people; it
 * appears on both sides of the ledger (what the payer has put in, and what the
 * recipient has been given), which is how a transfer drives two balances
 * toward zero at once.
 */
export async function recordPayment(raw: unknown): Promise<ActionResult<{ paymentId: string }>> {
  if (isDemoMode()) return { ok: false, error: DEMO_READONLY_MESSAGE };

  const parsed = paymentInput.safeParse(raw);
  if (!parsed.success) {
    const first = parsed.error.issues[0];
    return {
      ok: false,
      error: first?.message ?? "that payment is not valid",
      ...(first?.path.length ? { field: first.path.join(".") } : {}),
    };
  }

  const context = await requireContext();
  const input = parsed.data;

  const amount = rupeesToPaise(input.amount);
  if (amount <= 0n) return { ok: false, error: "A payment needs an amount." };

  const roster = new Set(context.members.map((m) => m.id));
  if (!roster.has(input.fromMemberId) || !roster.has(input.toMemberId)) {
    return { ok: false, error: "That person is not in this flat." };
  }

  const supabase = await createClient();
  const { data, error } = await supabase.rpc("create_payment", {
    p_household_id: context.householdId,
    p_payload: {
      from_member_id: input.fromMemberId,
      to_member_id: input.toMemberId,
      amount_paise: Number(amount),
      paid_on: input.paidOn,
      method: input.method,
      note: input.note,
      raw_input: input.rawInput,
    },
  });

  if (error) return { ok: false, error: humaniseDbError(error.message) };

  revalidatePath("/", "layout");
  return { ok: true, data: { paymentId: data as unknown as string } };
}
