import { MoneyError, type Paise } from "./paise";

/**
 * Turning a set of balances into the shortest list of payments.
 *
 * At month end nobody wants a matrix of who-owes-whom-for-what. They want a
 * line each: "JJ pays Hakkan Rs 812.50". Greedy min-cash-flow -- repeatedly
 * match the largest debtor against the largest creditor -- settles `n` people
 * in at most `n - 1` transfers, because every match zeroes at least one of the
 * two parties.
 *
 * This is not guaranteed to be the *minimum* number of transfers (that problem
 * is NP-hard, and the optimal answer sometimes involves spotting subsets that
 * cancel exactly). It is guaranteed to be correct, bounded, and stable, which
 * for a flat of three to six people is worth more than optimality.
 */

export type Balance = {
  readonly memberId: string;
  /**
   * `total_paid - total_owed`. Positive means the flat owes them; negative
   * means they owe the flat.
   */
  readonly netPaise: Paise;
};

export type Transfer = {
  readonly from: string;
  readonly to: string;
  readonly amountPaise: Paise;
};

export class SettlementError extends MoneyError {
  constructor(message: string) {
    super(message);
    this.name = "SettlementError";
  }
}

/**
 * Reduce balances to a list of payments.
 *
 * Requires `sum(net) === 0`. A non-zero sum means the ledger itself is broken
 * -- money was created or destroyed somewhere upstream -- and settling it would
 * paper over the bug by silently short-changing whoever sorts last.
 */
export function settle(balances: readonly Balance[]): Transfer[] {
  const seen = new Set<string>();
  let checksum = 0n;

  for (const b of balances) {
    if (seen.has(b.memberId)) {
      throw new SettlementError(`duplicate memberId in balances: ${b.memberId}`);
    }
    seen.add(b.memberId);
    checksum += b.netPaise;
  }

  if (checksum !== 0n) {
    throw new SettlementError(
      `balances do not sum to zero (off by ${checksum} paise) -- ` +
        "the ledger is inconsistent and cannot be settled",
    );
  }

  // Sort descending by amount, ties by memberId, so the output is identical for
  // identical input regardless of how the rows came back from Postgres.
  const byLargest = (a: Balance, b: Balance): number => {
    if (a.netPaise !== b.netPaise) return a.netPaise > b.netPaise ? -1 : 1;
    return a.memberId < b.memberId ? -1 : a.memberId > b.memberId ? 1 : 0;
  };

  const creditors = balances.filter((b) => b.netPaise > 0n).sort(byLargest).map(mutable);
  const debtors = balances
    .filter((b) => b.netPaise < 0n)
    .sort((a, b) => byLargest(b, a))
    .map(mutable);

  const transfers: Transfer[] = [];
  let ci = 0;
  let di = 0;

  while (ci < creditors.length && di < debtors.length) {
    const creditor = creditors[ci] as MutableBalance;
    const debtor = debtors[di] as MutableBalance;

    const owed = -debtor.net;
    const amount = owed < creditor.net ? owed : creditor.net;

    if (amount <= 0n) {
      throw new SettlementError("computed a non-positive transfer; this is a bug in settle()");
    }

    transfers.push({
      from: debtor.memberId,
      to: creditor.memberId,
      amountPaise: amount as Paise,
    });

    creditor.net -= amount;
    debtor.net += amount;

    // At least one side is now exactly zero -- that is what bounds the result
    // at n - 1 transfers.
    if (creditor.net === 0n) ci++;
    if (debtor.net === 0n) di++;
  }

  for (const c of creditors) {
    if (c.net !== 0n) {
      throw new SettlementError(`creditor ${c.memberId} left with ${c.net} paise unsettled`);
    }
  }
  for (const d of debtors) {
    if (d.net !== 0n) {
      throw new SettlementError(`debtor ${d.memberId} left with ${d.net} paise unsettled`);
    }
  }
  if (transfers.length > Math.max(balances.length - 1, 0)) {
    throw new SettlementError(
      `settlement produced ${transfers.length} transfers for ${balances.length} members; ` +
        "the greedy bound of n - 1 was violated",
    );
  }

  return transfers;
}

type MutableBalance = { memberId: string; net: bigint };

function mutable(b: Balance): MutableBalance {
  return { memberId: b.memberId, net: b.netPaise };
}

/**
 * Net position per member from raw paid/owed columns.
 *
 * Kept here so "net" is defined in exactly one place: what you put in, minus
 * what was charged to you. A positive net is money the flat owes you.
 */
export function netBalances(
  rows: readonly {
    readonly memberId: string;
    readonly paidPaise: Paise;
    readonly owedPaise: Paise;
  }[],
): Balance[] {
  return rows.map((r) => ({
    memberId: r.memberId,
    netPaise: (r.paidPaise - r.owedPaise) as Paise,
  }));
}
