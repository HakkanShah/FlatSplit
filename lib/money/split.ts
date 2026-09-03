import {
  MoneyError,
  numberToScaled,
  pow10,
  type Paise,
} from "./paise";

/**
 * Splitting a total across people, exactly.
 *
 * The hard requirement is that `sum(shares) === total`, always, to the paise.
 * Rs 100 across three people is 33.34 + 33.33 + 33.33 -- somebody has to absorb
 * the odd paisa, and the app has to decide who, deterministically, rather than
 * letting a rounding mode leak a paisa into or out of the ledger.
 *
 * Method: **largest remainder** (Hamilton's method). Floor every exact share,
 * then hand the leftover paise out one at a time to whoever was cheated most by
 * the flooring. Ties go to the lowest `memberId`, so the same input always
 * yields byte-identical output -- important, because these shares are written
 * to the database once at confirm time and must reproduce if ever recomputed.
 */

/** How many decimal places of a weight are significant. */
const WEIGHT_SCALE = 6;

export type Weight = {
  readonly memberId: string;
  /** Quantity eaten, days present, or any other non-negative measure. */
  readonly weight: number;
};

export type Share = {
  readonly memberId: string;
  readonly amountPaise: Paise;
};

export class SplitError extends MoneyError {
  constructor(message: string) {
    super(message);
    this.name = "SplitError";
  }
}

/**
 * Distribute `totalPaise` across `weights` so the shares sum to it exactly.
 *
 * Output preserves input order. Zero-weight members always receive exactly
 * zero: someone who ate nothing pays nothing, even when there are odd paise
 * looking for a home.
 */
export function splitByWeights(
  totalPaise: Paise,
  weights: readonly Weight[],
): Share[] {
  // --- validate -------------------------------------------------------------
  const seen = new Set<string>();
  for (const w of weights) {
    if (typeof w.memberId !== "string" || w.memberId === "") {
      throw new SplitError("every weight needs a non-empty memberId");
    }
    if (seen.has(w.memberId)) {
      // Merging silently would double a member's share without anyone noticing.
      throw new SplitError(`duplicate memberId in split: ${w.memberId}`);
    }
    seen.add(w.memberId);

    if (!Number.isFinite(w.weight)) {
      throw new SplitError(`weight for ${w.memberId} is not finite: ${w.weight}`);
    }
    if (w.weight < 0) {
      throw new SplitError(`negative weight for ${w.memberId}: ${w.weight}`);
    }
  }

  if (weights.length === 0) {
    if (totalPaise === 0n) return [];
    throw new SplitError("cannot split a non-zero total across nobody");
  }

  // --- scale weights to exact integers -------------------------------------
  // Weights arrive as JS numbers (quantities like 0.5, day counts like 16).
  // Scaling through a decimal string pins down the binary-float representation
  // before any arithmetic touches it.
  const scaled = weights.map((w) => numberToScaled(w.weight, WEIGHT_SCALE));
  const totalWeight = scaled.reduce((a, b) => a + b, 0n);

  if (totalWeight === 0n) {
    if (totalPaise === 0n) {
      return weights.map((w) => ({ memberId: w.memberId, amountPaise: 0n as Paise }));
    }
    throw new SplitError(
      "cannot split a non-zero total when every weight is zero -- nobody is accountable for it",
    );
  }
  if (totalWeight > pow10(WEIGHT_SCALE) * 10n ** 12n) {
    throw new SplitError("total weight is implausibly large");
  }

  // --- largest remainder ----------------------------------------------------
  // Work on the magnitude; a reversal must be exactly equal and opposite to the
  // entry it reverses, which sign-symmetric handling guarantees.
  const negative = totalPaise < 0n;
  const magnitude = negative ? -totalPaise : totalPaise;

  const base: bigint[] = new Array<bigint>(weights.length);
  const remainder: bigint[] = new Array<bigint>(weights.length);

  let distributed = 0n;
  for (let i = 0; i < weights.length; i++) {
    const numerator = magnitude * (scaled[i] as bigint);
    const q = numerator / totalWeight;
    base[i] = q;
    remainder[i] = numerator - q * totalWeight;
    distributed += q;
  }

  const leftover = magnitude - distributed;
  if (leftover < 0n || leftover >= BigInt(weights.length)) {
    // Unreachable via floor division; asserted because a violation here would
    // mean the arithmetic above is wrong, not that the input was bad.
    throw new SplitError(`leftover paise out of range: ${leftover}`);
  }

  // Rank by how badly each member was short-changed by flooring. Ties resolve
  // on memberId so the result never depends on array order or sort stability.
  const order = weights
    .map((w, i) => ({ index: i, memberId: w.memberId }))
    .sort((a, b) => {
      const ra = remainder[a.index] as bigint;
      const rb = remainder[b.index] as bigint;
      if (ra !== rb) return ra > rb ? -1 : 1;
      return a.memberId < b.memberId ? -1 : a.memberId > b.memberId ? 1 : 0;
    });

  for (let k = 0; k < Number(leftover); k++) {
    const target = order[k] as { index: number };
    if ((remainder[target.index] as bigint) === 0n) {
      // See the proof in the module docs: leftover is always strictly less than
      // the count of non-zero remainders, so this cannot fire. If it ever does,
      // a zero-weight member is about to be charged and we stop instead.
      throw new SplitError("refusing to assign a leftover paisa to a zero-weight member");
    }
    base[target.index] = (base[target.index] as bigint) + 1n;
  }

  const shares: Share[] = weights.map((w, i) => ({
    memberId: w.memberId,
    amountPaise: (negative ? -(base[i] as bigint) : (base[i] as bigint)) as Paise,
  }));

  assertSharesSumTo(totalPaise, shares);
  return shares;
}

/**
 * The invariant, as an assertion rather than only as a test.
 *
 * Called on every split and again before anything is written to the database.
 * Non-negotiable #4: if this ever throws, the correct behaviour is to refuse
 * the write, not to log and carry on with a ledger that is off by a paisa.
 */
export function assertSharesSumTo(
  expected: Paise,
  shares: readonly Share[],
  context = "split",
): void {
  let actual = 0n;
  for (const s of shares) actual += s.amountPaise;

  if (actual !== expected) {
    throw new SplitError(
      `${context}: shares sum to ${actual} paise but total is ${expected} paise ` +
        `(off by ${actual - expected})`,
    );
  }
}

/** Split equally -- shorthand for equal weights, used by rent and `split_rule = 'equal'`. */
export function splitEqually(
  totalPaise: Paise,
  memberIds: readonly string[],
): Share[] {
  return splitByWeights(
    totalPaise,
    memberIds.map((memberId) => ({ memberId, weight: 1 })),
  );
}
