import { describe, expect, it } from "vitest";
import { splitByWeights, splitEqually, SplitError, type Weight } from "./split";
import type { Paise } from "./paise";

const p = (n: bigint): Paise => n as Paise;
const amounts = (shares: readonly { amountPaise: Paise }[]): bigint[] =>
  shares.map((s) => s.amountPaise);
const total = (shares: readonly { amountPaise: Paise }[]): bigint =>
  shares.reduce((a, s) => a + s.amountPaise, 0n);

const equalWeights = (ids: readonly string[]): Weight[] =>
  ids.map((memberId) => ({ memberId, weight: 1 }));

describe("splitByWeights", () => {
  it("gives the odd paisa to the first member on an equal three-way split", () => {
    // The canonical case from the brief: Rs 100 across three people.
    const shares = splitByWeights(p(10000n), equalWeights(["m1", "m2", "m3"]));

    expect(amounts(shares)).toEqual([3334n, 3333n, 3333n]);
    expect(total(shares)).toBe(10000n);
  });

  it("is deterministic across runs and independent of input order", () => {
    const ids = ["m3", "m1", "m2"];
    const first = splitByWeights(p(10000n), equalWeights(ids));
    const second = splitByWeights(p(10000n), equalWeights(ids));

    expect(amounts(first)).toEqual(amounts(second));

    // Ties break on memberId, so m1 takes the extra paisa wherever it sits in
    // the array -- here, at index 1.
    expect(amounts(first)).toEqual([3333n, 3334n, 3333n]);
  });

  it("splits 13 rotis 4/4/5 in proportion", () => {
    // 13 rotis at Rs 8 = Rs 104.
    const shares = splitByWeights(p(10400n), [
      { memberId: "hakkan", weight: 5 },
      { memberId: "jj", weight: 4 },
      { memberId: "suman", weight: 4 },
    ]);

    expect(amounts(shares)).toEqual([4000n, 3200n, 3200n]);
    expect(total(shares)).toBe(10400n);
  });

  it("handles fractional weights (half a plate each)", () => {
    // 1.5 plates of chana at Rs 29 = Rs 43.50, three people at half a plate.
    const shares = splitByWeights(p(4350n), [
      { memberId: "hakkan", weight: 0.5 },
      { memberId: "jj", weight: 0.5 },
      { memberId: "suman", weight: 0.5 },
    ]);

    expect(amounts(shares)).toEqual([1450n, 1450n, 1450n]);
    expect(total(shares)).toBe(4350n);
  });

  it("never charges a zero-weight member", () => {
    // Rs 100.01 across two eaters plus somebody who ate nothing.
    const shares = splitByWeights(p(10001n), [
      { memberId: "away", weight: 0 },
      { memberId: "hakkan", weight: 1 },
      { memberId: "jj", weight: 1 },
    ]);

    expect(shares[0]?.amountPaise).toBe(0n);
    expect(total(shares)).toBe(10001n);
  });

  it("returns exact zeros when the total is zero", () => {
    const shares = splitByWeights(p(0n), equalWeights(["a", "b", "c"]));
    expect(amounts(shares)).toEqual([0n, 0n, 0n]);
  });

  it("reverses exactly: a negative total mirrors the positive split", () => {
    const forward = splitByWeights(p(10000n), equalWeights(["m1", "m2", "m3"]));
    const reversal = splitByWeights(p(-10000n), equalWeights(["m1", "m2", "m3"]));

    expect(amounts(reversal)).toEqual(amounts(forward).map((a) => -a));
    expect(total(reversal)).toBe(-10000n);
  });

  it("rejects duplicate members rather than silently merging them", () => {
    expect(() =>
      splitByWeights(p(1000n), [
        { memberId: "hakkan", weight: 1 },
        { memberId: "hakkan", weight: 1 },
      ]),
    ).toThrow(SplitError);
  });

  it("rejects negative and non-finite weights", () => {
    expect(() =>
      splitByWeights(p(1000n), [{ memberId: "a", weight: -1 }]),
    ).toThrow(/negative weight/);
    expect(() =>
      splitByWeights(p(1000n), [{ memberId: "a", weight: Number.NaN }]),
    ).toThrow(/not finite/);
  });

  it("refuses to split a non-zero total across nobody, or across zero weights", () => {
    expect(() => splitByWeights(p(1000n), [])).toThrow(SplitError);
    expect(() =>
      splitByWeights(p(1000n), [{ memberId: "a", weight: 0 }]),
    ).toThrow(/nobody is accountable/);
  });

  it("survives amounts beyond Number.MAX_SAFE_INTEGER", () => {
    const huge = p(9_007_199_254_740_993n * 7n);
    const shares = splitByWeights(huge, equalWeights(["a", "b", "c"]));
    expect(total(shares)).toBe(huge);
  });
});

describe("splitByWeights — property: the sum always holds", () => {
  it("sums exactly on 1000 random inputs", () => {
    // Deterministic PRNG so a failure is reproducible from the seed alone.
    let seed = 0x9e3779b9;
    const rand = (): number => {
      seed ^= seed << 13;
      seed ^= seed >>> 17;
      seed ^= seed << 5;
      return (seed >>> 0) / 0x1_0000_0000;
    };

    for (let run = 0; run < 1000; run++) {
      const n = 1 + Math.floor(rand() * 8);
      const weights: Weight[] = Array.from({ length: n }, (_, i) => ({
        memberId: `m${String(i).padStart(2, "0")}`,
        // Mix of integers, halves and awkward two-decimal quantities, plus the
        // occasional zero-weight member.
        weight: Math.round(rand() * 600) / (rand() < 0.5 ? 100 : 1),
      }));

      if (weights.every((w) => w.weight === 0)) continue;

      const amount = p(BigInt(Math.floor(rand() * 5_000_000)));
      const shares = splitByWeights(amount, weights);

      expect(total(shares)).toBe(amount);
      expect(shares).toHaveLength(n);

      for (const share of shares) {
        expect(share.amountPaise >= 0n).toBe(true);
      }
      // Anyone who ate nothing pays nothing, in every one of the 1000 runs.
      for (const [i, w] of weights.entries()) {
        if (w.weight === 0) expect(shares[i]?.amountPaise).toBe(0n);
      }
    }
  });
});

describe("splitEqually", () => {
  it("matches an all-ones weighted split", () => {
    expect(amounts(splitEqually(p(10000n), ["m1", "m2", "m3"]))).toEqual([
      3334n,
      3333n,
      3333n,
    ]);
  });

  it("splits rent evenly when it divides cleanly", () => {
    // Rs 12,000 rent, three residents.
    expect(amounts(splitEqually(p(1_200_000n), ["hakkan", "jj", "suman"]))).toEqual([
      400_000n,
      400_000n,
      400_000n,
    ]);
  });
});
