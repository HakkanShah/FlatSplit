import { createClient } from "@/lib/supabase/server";
import { toPaise, type Paise } from "@/lib/money/paise";
import { settle, type Balance, type Transfer } from "@/lib/money/settle";
import { isDemoMode } from "@/lib/demo/mode";
import { demoBalances, demoPaymentHistory } from "@/lib/demo/reads";
import { demoOutstanding } from "@/lib/demo/fixtures";

/**
 * Balances and the settlement list.
 *
 * `v_member_balances` does the summing in SQL; the minimal set of transfers is
 * computed here by the money engine, which asserts that the balances sum to
 * zero before it starts. A non-zero sum means the ledger itself is broken, and
 * that surfaces as an error rather than as a settlement that quietly
 * short-changes whoever sorts last.
 */

export type MemberBalance = {
  readonly memberId: string;
  readonly displayName: string;
  readonly totalPaidPaise: Paise;
  readonly totalOwedPaise: Paise;
  readonly netPaise: Paise;
};

export type SettlementView = {
  readonly balances: readonly MemberBalance[];
  readonly transfers: readonly Transfer[];
  /**
   * Set when the balances do not sum to zero. Every member of the household is
   * represented in the ledger, so this should be impossible -- if it appears,
   * something upstream created or destroyed money and the UI says so plainly
   * instead of showing a settlement built on a broken total.
   */
  readonly imbalancePaise: Paise | null;
};

export async function getBalances(
  householdId: string,
  members: readonly { id: string; displayName: string }[],
): Promise<SettlementView> {
  if (isDemoMode()) return demoBalances(members);

  const supabase = await createClient();

  const { data, error } = await supabase
    .from("v_member_balances")
    .select("member_id, total_paid_paise, total_owed_paise, net_paise")
    .eq("household_id", householdId);

  if (error) throw error;

  const byMember = new Map(
    (data ?? [])
      .filter((r): r is typeof r & { member_id: string } => r.member_id !== null)
      .map((r) => [r.member_id, r]),
  );

  // Every current member gets a row, including those with no activity, so the
  // Balances screen shows the whole flat rather than only the people who have
  // spent something this month.
  const balances: MemberBalance[] = members.map((m) => {
    const row = byMember.get(m.id);
    return {
      memberId: m.id,
      displayName: m.displayName,
      totalPaidPaise: toPaise(row?.total_paid_paise ?? 0),
      totalOwedPaise: toPaise(row?.total_owed_paise ?? 0),
      netPaise: toPaise(row?.net_paise ?? 0),
    };
  });

  const checksum = balances.reduce<bigint>((a, b) => a + b.netPaise, 0n);

  if (checksum !== 0n) {
    return {
      balances,
      transfers: [],
      imbalancePaise: checksum as Paise,
    };
  }

  const forSettlement: Balance[] = balances.map((b) => ({
    memberId: b.memberId,
    netPaise: b.netPaise,
  }));

  return { balances, transfers: settle(forSettlement), imbalancePaise: null };
}

/**
 * A UPI deep link for one transfer.
 *
 * `upi://pay` is understood by GPay, PhonePe and Paytm on Android; iOS support
 * is patchy, so this is offered alongside "mark as paid" rather than instead of
 * it. The amount is in rupees with two decimals, which is what the UPI spec
 * wants -- the one place outside the render boundary where paise become a
 * decimal string, and it goes through the same formatter.
 */
export function upiLink(options: {
  readonly vpa: string;
  readonly payeeName: string;
  readonly amountPaise: Paise;
  readonly note?: string;
}): string {
  const rupees = `${options.amountPaise / 100n}.${String(options.amountPaise % 100n).padStart(2, "0")}`;

  const params = new URLSearchParams({
    pa: options.vpa,
    pn: options.payeeName,
    am: rupees,
    cu: "INR",
  });
  if (options.note) params.set("tn", options.note);

  return `upi://pay?${params.toString()}`;
}

export type PaymentHistoryRow = {
  readonly id: string;
  readonly fromMemberId: string;
  readonly toMemberId: string;
  readonly amountPaise: Paise;
  readonly paidOn: string;
  readonly method: "upi" | "cash" | "other";
  readonly note: string | null;
};

export async function getPayments(
  householdId: string,
  limit = 50,
): Promise<PaymentHistoryRow[]> {
  if (isDemoMode()) return demoPaymentHistory();

  const supabase = await createClient();
  const { data, error } = await supabase
    .from("payments")
    .select("id, from_member_id, to_member_id, amount_paise, paid_on, method, note")
    .eq("household_id", householdId)
    .eq("status", "confirmed")
    .order("paid_on", { ascending: false })
    .limit(limit);

  if (error) throw error;

  return (data ?? []).map((p) => ({
    id: p.id,
    fromMemberId: p.from_member_id,
    toMemberId: p.to_member_id,
    amountPaise: toPaise(p.amount_paise),
    paidOn: p.paid_on,
    method: p.method,
    note: p.note,
  }));
}

export type OutstandingRow = {
  readonly memberId: string;
  readonly amountPaise: Paise;
};

/**
 * Each person's share of entries nobody in the flat has paid for yet.
 *
 * Kept out of `v_member_balances` deliberately: until a flatmate fronts the
 * money, an unpaid Paripati order is a debt to Paripati, not to each other.
 * Folding it into the internal balances is what used to leave the ledger
 * permanently unbalanced for the whole of an ordinary month.
 */
export async function getOutstanding(householdId: string): Promise<OutstandingRow[]> {
  if (isDemoMode()) return demoOutstanding();

  const supabase = await createClient();
  const { data, error } = await supabase
    .from("v_member_outstanding")
    .select("member_id, amount_paise")
    .eq("household_id", householdId);

  if (error) throw error;

  const byMember = new Map<string, bigint>();
  for (const row of data ?? []) {
    if (row.member_id === null) continue;
    byMember.set(row.member_id, (byMember.get(row.member_id) ?? 0n) + toPaise(row.amount_paise ?? 0));
  }

  return [...byMember.entries()]
    .map(([memberId, amount]) => ({ memberId, amountPaise: amount as Paise }))
    .sort((a, b) => Number(b.amountPaise - a.amountPaise));
}
