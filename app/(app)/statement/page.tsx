import Link from "next/link";
import { Lock, TriangleAlert } from "lucide-react";
import { requireContext, memberName } from "@/lib/data/context";
import { buildStatement, statementToText } from "@/lib/data/statement";
import { Amount } from "@/components/money/amount";
import { Button } from "@/components/ui/button";
import { ShareStatement } from "@/components/statement/share-statement";
import { LockMonthButton } from "@/components/statement/lock-month";
import { lockMonth, unlockMonth } from "@/lib/actions/statement";
import { todayIST, monthKey, formatMonthLong } from "@/lib/date/ist";
import { isISODate, addDays, endOfMonth } from "@/lib/date/civil";

/**
 * The month-end statement: Paripati's grand total with the per-person
 * breakdown, the bills with theirs, and the settlement that clears everyone.
 */
export default async function StatementPage({
  searchParams,
}: {
  searchParams: Promise<{ m?: string }>;
}) {
  const { m } = await searchParams;
  const context = await requireContext();
  const today = todayIST();
  const month = m && isISODate(m) ? monthKey(m) : monthKey(today);

  const statement = await buildStatement(
    context.householdId,
    context.members.map((mm) => ({ id: mm.id, displayName: mm.displayName })),
    month,
  );

  const prevMonth = monthKey(addDays(month, -1));
  const nextMonth = monthKey(addDays(endOfMonth(month), 1));

  return (
    <div className="px-4 pb-dock pt-6">
      <div className="flex items-baseline justify-between gap-3">
        <h1 className="text-2xl font-semibold tracking-tight">{statement.monthLabel}</h1>
        {statement.lockedAt ? (
          <span className="inline-flex items-center gap-1 rounded-md bg-muted px-2 py-1 text-xs text-muted-foreground">
            <Lock className="size-3" aria-hidden="true" />
            Locked
          </span>
        ) : null}
      </div>

      <nav className="mt-2 flex gap-4 text-xs text-muted-foreground">
        <Link href={`/statement?m=${prevMonth}`} className="underline underline-offset-4">
          {formatMonthLong(prevMonth)}
        </Link>
        <Link href={`/statement?m=${nextMonth}`} className="underline underline-offset-4">
          {formatMonthLong(nextMonth)}
        </Link>
      </nav>

      {statement.imbalancePaise !== null ? (
        <div
          role="alert"
          className="mt-5 flex gap-2 rounded-md bg-debit-soft px-4 py-3 text-sm text-debit"
        >
          <TriangleAlert className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
          <p>
            The ledger is out by{" "}
            <Amount paise={statement.imbalancePaise} size="sm" tone="debit" />, so no settlement
            is shown.
          </p>
        </div>
      ) : null}

      {/* 1. The vendor's single bill, and what each person owes inside it. */}
      {statement.vendors.map((vendor) => (
        <section key={vendor.vendorId} className="mt-8">
          <div className="flex items-baseline justify-between border-b pb-2">
            <div>
              <h2 className="text-sm font-semibold">{vendor.name}</h2>
              <p className="text-xs text-muted-foreground">
                <span className="num">{vendor.orderCount}</span> orders
              </p>
            </div>
            <Amount paise={vendor.totalPaise} size="display" />
          </div>

          <ul className="paper ruled mt-3 overflow-hidden">
            {statement.food
              .filter((f) => f.vendorPaise > 0n)
              .map((f) => (
                <li
                  key={f.memberId}
                  className="flex items-baseline justify-between px-4 py-2.5"
                >
                  <span className="text-sm">
                    {f.memberId === context.me.id ? "You" : f.displayName}
                  </span>
                  <Amount
                    paise={f.vendorPaise}
                    tone={f.memberId === context.me.id ? "default" : "muted"}
                  />
                </li>
              ))}
          </ul>

          <p className="mt-2 text-xs text-muted-foreground">
            These add up to the grand total exactly — that is the point of the ledger.
          </p>
        </section>
      ))}

      {statement.food.some((f) => f.homePaise > 0n) ? (
        <section className="mt-8">
          <h2 className="border-b pb-2 text-sm font-semibold">Cooked at home</h2>
          <ul className="ruled">
            {statement.food
              .filter((f) => f.homePaise > 0n)
              .map((f) => (
                <li key={f.memberId} className="flex items-baseline justify-between py-2.5">
                  <span className="text-sm">{f.displayName}</span>
                  <Amount paise={f.homePaise} tone="muted" />
                </li>
              ))}
          </ul>
        </section>
      ) : null}

      {/* 2. Bills, each showing its working. */}
      <section className="mt-8">
        <div className="flex items-baseline justify-between border-b pb-2">
          <h2 className="text-sm font-semibold">Bills</h2>
          <Amount paise={statement.billsTotalPaise} size="lg" />
        </div>

        {statement.bills.length === 0 ? (
          <p className="py-4 text-sm text-muted-foreground">No bills this month.</p>
        ) : (
          <div className="space-y-4 pt-3">
            {statement.bills.map((bill) => (
              <div key={bill.id} className="paper">
                <div className="flex items-baseline justify-between gap-3 px-4 py-2.5">
                  <div className="min-w-0">
                    <h3 className="truncate text-sm font-medium">{bill.label}</h3>
                    <p className="text-xs text-muted-foreground">
                      {bill.splitRule === "by_present_days"
                        ? "by days present"
                        : bill.splitRule === "equal"
                          ? "equally"
                          : "custom split"}
                      {bill.paidByMemberId
                        ? ` · paid by ${memberName(context.members, bill.paidByMemberId)}`
                        : " · unpaid"}
                    </p>
                  </div>
                  <Amount paise={bill.totalPaise} />
                </div>
                <ul className="ruled border-t px-4">
                  {bill.shares.map((s) => (
                    <li key={s.memberId} className="flex items-baseline justify-between py-2">
                      <span className="text-sm">
                        {s.displayName}
                        {bill.splitRule === "by_present_days" ? (
                          <span className="ml-2 text-xs text-muted-foreground">
                            <span className="num">{s.weight}</span> days
                          </span>
                        ) : null}
                      </span>
                      <Amount paise={s.amountPaise} tone="muted" />
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* 3. Who pays whom. */}
      <section className="mt-8">
        <h2 className="border-b pb-2 text-sm font-semibold">Settle up</h2>
        {statement.transfers.length === 0 ? (
          <p className="py-4 text-sm text-muted-foreground">
            {statement.imbalancePaise === null
              ? "Everyone is square."
              : "Not available while the ledger is out of balance."}
          </p>
        ) : (
          <ul className="ruled">
            {statement.transfers.map((t) => (
              <li
                key={`${t.from}-${t.to}`}
                className="flex items-baseline justify-between gap-3 py-2.5"
              >
                <span className="text-sm">
                  <span className="font-medium">{memberName(context.members, t.from)}</span>
                  <span className="text-muted-foreground"> pays </span>
                  <span className="font-medium">{memberName(context.members, t.to)}</span>
                </span>
                <Amount paise={t.amountPaise} size="lg" />
              </li>
            ))}
          </ul>
        )}
      </section>

      <div className="mt-8 space-y-3">
        <ShareStatement text={statementToText(statement)} monthLabel={statement.monthLabel} />

        <Button
          variant="outline"
          className="tap w-full"
          nativeButton={false}
          render={<a href={`/api/statement/${statement.month}/csv`} download />}
        >
          Download CSV
        </Button>

        {context.me.role === "admin" ? (
          <LockMonthButton
            month={statement.month}
            monthLabel={statement.monthLabel}
            isLocked={statement.lockedAt !== null}
            lockedAt={statement.lockedAt}
            lock={lockMonth}
            unlock={unlockMonth}
          />
        ) : (
          <p className="text-center text-xs text-muted-foreground">
            An admin can lock this month once everyone has settled.
          </p>
        )}
      </div>
    </div>
  );
}
