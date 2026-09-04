import Link from "next/link";
import { Plus } from "lucide-react";
import { requireContext, memberName } from "@/lib/data/context";
import { createClient } from "@/lib/supabase/server";
import { Amount } from "@/components/money/amount";
import { Button } from "@/components/ui/button";
import { toPaise } from "@/lib/money/paise";
import { formatDayShort } from "@/lib/date/ist";
import { isDemoMode } from "@/lib/demo/mode";
import { demoBillList } from "@/lib/demo/reads";

/** Bills and their stored shares, most recent period first. */
async function loadBills(householdId: string) {
  const supabase = await createClient();

  const { data, error } = await supabase
    .from("bills")
    .select(
      `id, label, category, period_start, period_end, total_paise, split_rule,
       paid_by_member_id, bill_shares ( member_id, weight, amount_paise )`,
    )
    .eq("household_id", householdId)
    .eq("status", "confirmed")
    .order("period_start", { ascending: false })
    .limit(60);

  if (error) throw error;
  return data ?? [];
}

export default async function BillsPage() {
  const context = await requireContext();
  const bills = isDemoMode() ? demoBillList() : await loadBills(context.householdId);

  return (
    <div className="px-4 pb-24 pt-6">
      <div className="flex items-baseline justify-between">
        <h1 className="text-2xl font-semibold tracking-tight">Bills</h1>
        <Button size="sm" className="tap" render={<Link href="/bills/new" />}>
          <Plus className="size-4" aria-hidden="true" />
          Add
        </Button>
      </div>

      {bills.length === 0 ? (
        <p className="mt-8 rounded-lg border border-dashed px-4 py-8 text-center text-sm text-muted-foreground">
          No bills yet. Rent, electricity, wifi and the gas cylinder go here.
        </p>
      ) : (
        <ul className="mt-5 space-y-3">
          {bills.map((bill) => {
            const myShare = (bill.bill_shares ?? []).find(
              (s) => s.member_id === context.me.id,
            );

            return (
              <li key={bill.id} className="rounded-lg border bg-card">
                <div className="flex items-baseline justify-between gap-3 px-4 py-3">
                  <div className="min-w-0">
                    <h2 className="truncate text-sm font-semibold">{bill.label}</h2>
                    <p className="mt-0.5 text-xs text-muted-foreground">
                      {formatDayShort(bill.period_start)} – {formatDayShort(bill.period_end)}
                      {bill.paid_by_member_id
                        ? ` · paid by ${memberName(context.members, bill.paid_by_member_id)}`
                        : " · unpaid"}
                    </p>
                  </div>
                  <Amount paise={bill.total_paise} size="lg" />
                </div>

                <div className="ruled border-t px-4">
                  {(bill.bill_shares ?? [])
                    .slice()
                    .sort((a, b) => b.amount_paise - a.amount_paise)
                    .map((share) => (
                      <div
                        key={share.member_id}
                        className="flex items-baseline justify-between py-2"
                      >
                        <span className="text-sm">
                          {memberName(context.members, share.member_id)}
                          {bill.split_rule === "by_present_days" ? (
                            <span className="ml-2 text-xs text-muted-foreground">
                              <span className="num">{Number(share.weight)}</span> days
                            </span>
                          ) : null}
                        </span>
                        <Amount
                          paise={share.amount_paise}
                          tone={share.member_id === context.me.id ? "default" : "muted"}
                        />
                      </div>
                    ))}
                </div>

                {myShare ? (
                  <p className="border-t px-4 py-2 text-xs text-muted-foreground">
                    Your share: <Amount paise={toPaise(myShare.amount_paise)} size="sm" />
                  </p>
                ) : (
                  <p className="border-t px-4 py-2 text-xs text-muted-foreground">
                    You were away — no share of this one.
                  </p>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
