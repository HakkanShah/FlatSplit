import Link from "next/link";
import { TriangleAlert } from "lucide-react";
import { requireContext, memberName } from "@/lib/data/context";
import { getBalances, getOutstanding, getPayments } from "@/lib/data/balances";
import { Amount } from "@/components/money/amount";
import { RecordPaymentButton } from "@/components/balances/record-payment";
import { recordPayment } from "@/lib/actions/payments";
import { todayIST, formatDayShort } from "@/lib/date/ist";

/**
 * Balances: net position per person, then the shortest list of payments that
 * clears everyone.
 */
export default async function BalancesPage() {
  const context = await requireContext();
  const today = todayIST();

  const [settlement, payments, outstanding] = await Promise.all([
    getBalances(
      context.householdId,
      context.members.map((m) => ({ id: m.id, displayName: m.displayName })),
    ),
    getPayments(context.householdId, 20),
    getOutstanding(context.householdId),
  ]);

  const mine = settlement.balances.find((b) => b.memberId === context.me.id);
  const outstandingTotal = outstanding.reduce((a, o) => a + o.amountPaise, 0n);

  return (
    <div className="px-4 pb-24 pt-6">
      <h1 className="text-2xl font-semibold tracking-tight">Balances</h1>

      {mine ? (
        <div className="mt-5 border-t pt-4">
          <p className="text-xs text-muted-foreground">
            {mine.netPaise > 0n
              ? "The flat owes you"
              : mine.netPaise < 0n
                ? "You owe the flat"
                : "You are square"}
          </p>
          <Amount
            paise={mine.netPaise < 0n ? -mine.netPaise : mine.netPaise}
            size="display"
            tone={mine.netPaise === 0n ? "muted" : mine.netPaise > 0n ? "credit" : "debit"}
          />
        </div>
      ) : null}

      {settlement.imbalancePaise !== null ? (
        <div
          role="alert"
          className="mt-5 flex gap-2 rounded-md bg-debit-soft px-4 py-3 text-sm text-debit"
        >
          <TriangleAlert className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
          <div>
            <p className="font-medium">The ledger does not balance.</p>
            <p className="mt-1">
              It is out by <Amount paise={settlement.imbalancePaise} size="sm" tone="debit" />.
              A settlement cannot be produced from an inconsistent ledger, so none is shown.
              This is a bug worth reporting.
            </p>
          </div>
        </div>
      ) : null}

      <section className="mt-8">
        <h2 className="mb-2 text-sm font-semibold">Everyone</h2>
        <ul className="ruled rounded-lg border bg-card">
          {settlement.balances.map((b) => (
            <li key={b.memberId} className="flex items-baseline justify-between gap-3 px-4 py-3">
              <div className="min-w-0">
                <p className="truncate text-sm font-medium">{b.displayName}</p>
                <p className="mt-0.5 text-xs text-muted-foreground">
                  paid <Amount paise={b.totalPaidPaise} size="sm" tone="muted" /> · charged{" "}
                  <Amount paise={b.totalOwedPaise} size="sm" tone="muted" />
                </p>
              </div>
              <Amount paise={b.netPaise} tone="auto" signed size="lg" />
            </li>
          ))}
        </ul>
        <p className="mt-2 text-xs text-muted-foreground">
          Green means the flat owes them. Red means they owe the flat.
        </p>
      </section>


      {/* Money the flat still owes outside itself -- Paripati's running tab and
          any unpaid bill. Deliberately separate from the balances above: until
          somebody fronts it, this is not a debt between flatmates. */}
      {outstandingTotal > 0n ? (
        <section className="mt-8">
          <div className="mb-2 flex items-baseline justify-between">
            <h2 className="text-sm font-semibold">Still to pay Paripati</h2>
            <Amount paise={outstandingTotal} size="lg" />
          </div>
          <p className="mb-2 text-xs text-muted-foreground">
            Nobody has fronted these yet, so they are not part of the balances above.
          </p>
          <ul className="ruled rounded-lg border bg-card">
            {outstanding.map((row) => (
              <li key={row.memberId} className="flex items-baseline justify-between px-4 py-2.5">
                <span className="text-sm">{memberName(context.members, row.memberId)}</span>
                <Amount
                  paise={row.amountPaise}
                  tone={row.memberId === context.me.id ? "default" : "muted"}
                />
              </li>
            ))}
          </ul>
        </section>
      ) : null}
      <section className="mt-8">
        <h2 className="mb-2 text-sm font-semibold">Settle up</h2>

        {settlement.transfers.length === 0 ? (
          <p className="rounded-lg border border-dashed px-4 py-6 text-center text-sm text-muted-foreground">
            {settlement.imbalancePaise === null
              ? "Everyone is square."
              : "Not available while the ledger is out of balance."}
          </p>
        ) : (
          <ul className="space-y-2">
            {settlement.transfers.map((t) => (
              <li
                key={`${t.from}-${t.to}`}
                className="flex items-center justify-between gap-3 rounded-lg border bg-card px-4 py-3"
              >
                <div className="min-w-0">
                  <p className="truncate text-sm">
                    <span className="font-medium">{memberName(context.members, t.from)}</span>
                    <span className="text-muted-foreground"> pays </span>
                    <span className="font-medium">{memberName(context.members, t.to)}</span>
                  </p>
                  <Amount paise={t.amountPaise} size="lg" className="mt-0.5 block" />
                </div>

                <RecordPaymentButton
                  fromMemberId={t.from}
                  toMemberId={t.to}
                  fromName={memberName(context.members, t.from)}
                  toName={memberName(context.members, t.to)}
                  amountPaise={t.amountPaise.toString()}
                  today={today}
                  submit={recordPayment}
                />
              </li>
            ))}
          </ul>
        )}
      </section>

      {payments.length > 0 ? (
        <section className="mt-8">
          <h2 className="mb-2 text-sm font-semibold">Recent payments</h2>
          <ul className="ruled rounded-lg border bg-card">
            {payments.map((p) => (
              <li key={p.id} className="flex items-baseline justify-between gap-3 px-4 py-2.5">
                <span className="min-w-0 truncate text-sm">
                  {memberName(context.members, p.fromMemberId)} →{" "}
                  {memberName(context.members, p.toMemberId)}
                  <span className="ml-2 text-xs text-muted-foreground">
                    {formatDayShort(p.paidOn, today)} · {p.method}
                  </span>
                </span>
                <Amount paise={p.amountPaise} tone="muted" />
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      <p className="mt-8 text-center text-xs text-muted-foreground">
        <Link href="/statement" className="underline underline-offset-4">
          See the full month statement
        </Link>
      </p>
    </div>
  );
}
