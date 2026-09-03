import { describe, expect, it } from "vitest";
import {
  PricingError,
  absorbRemainderEqually,
  lineTotal,
  priceLine,
  priceMeal,
  quantityDelta,
  type LineInput,
} from "./pricing";
import type { Paise } from "./paise";

const p = (n: bigint): Paise => n as Paise;

// Paripati's menu, as of the meal date under test.
const ROTI = p(800n); // Rs 8.00 per piece
const CHANA = p(2900n); // Rs 29.00 per plate
const VEG_RICE = p(4500n); // Rs 45.00 per plate

describe("lineTotal", () => {
  it("multiplies whole and fractional quantities exactly", () => {
    expect(lineTotal(13, ROTI)).toBe(10_400n);
    expect(lineTotal(1.5, CHANA)).toBe(4350n);
    expect(lineTotal(0, ROTI)).toBe(0n);
  });

  it("rounds halves up", () => {
    // 0.5 plate at Rs 29.01 is Rs 14.505 -> Rs 14.51.
    expect(lineTotal(0.5, p(2901n))).toBe(1451n);
    // 0.5 plate at Rs 29.03 is Rs 14.515 -> Rs 14.52.
    expect(lineTotal(0.5, p(2903n))).toBe(1452n);
  });

  it("is immune to the float error a naive multiply would make", () => {
    // 0.1 * 2900 in floating point is 290.00000000000006.
    expect(lineTotal(0.1, CHANA)).toBe(290n);
    expect(lineTotal(1.1, p(300n))).toBe(330n);
  });

  it("rejects negative quantities and prices", () => {
    expect(() => lineTotal(-1, ROTI)).toThrow(PricingError);
    expect(() => lineTotal(1, p(-800n))).toThrow(PricingError);
    expect(() => lineTotal(Number.NaN, ROTI)).toThrow(PricingError);
  });
});

describe("quantityDelta", () => {
  it("balances 13 rotis split 4 + 4 + 5", () => {
    const delta = quantityDelta(13, [
      { memberId: "suman", weight: 4 },
      { memberId: "jj", weight: 4 },
      { memberId: "hakkan", weight: 5 },
    ]);
    expect(delta.balanced).toBe(true);
    expect(delta.delta).toBe(0);
  });

  it("catches the missing roti in 4 + 4 + 4", () => {
    const delta = quantityDelta(13, [
      { memberId: "suman", weight: 4 },
      { memberId: "jj", weight: 4 },
      { memberId: "hakkan", weight: 4 },
    ]);
    expect(delta.balanced).toBe(false);
    expect(delta.delta).toBe(1);
  });

  it("balances halves without float noise", () => {
    const delta = quantityDelta(1.5, [
      { memberId: "a", weight: 0.5 },
      { memberId: "b", weight: 0.5 },
      { memberId: "c", weight: 0.5 },
    ]);
    expect(delta.balanced).toBe(true);
  });
});

describe("priceLine", () => {
  it("prices and splits 13 rotis 4/4/5", () => {
    const line = priceLine({
      lineId: "l1",
      description: "roti",
      quantity: 13,
      unitPricePaise: ROTI,
      perMember: [
        { memberId: "hakkan", weight: 5 },
        { memberId: "jj", weight: 4 },
        { memberId: "suman", weight: 4 },
      ],
    });

    expect(line.lineTotalPaise).toBe(10_400n);
    expect(line.shares).toEqual([
      { memberId: "hakkan", amountPaise: 4000n },
      { memberId: "jj", amountPaise: 3200n },
      { memberId: "suman", amountPaise: 3200n },
    ]);
  });

  it("refuses to price a line whose quantities do not add up", () => {
    expect(() =>
      priceLine({
        lineId: "l1",
        description: "roti",
        quantity: 13,
        unitPricePaise: ROTI,
        perMember: [
          { memberId: "hakkan", weight: 4 },
          { memberId: "jj", weight: 4 },
          { memberId: "suman", weight: 4 },
        ],
      }),
    ).toThrow(/short by 1/);
  });
});

describe("acceptance: the Paripati order from the brief", () => {
  // "humne aaj raat Paripati se 13 roti aur 1.5 plate chana mangaya jisme
  //  4 roti Suman, 4 roti JJ aur 5 roti Hakkan ne khaya aur sabne aadha plate
  //  karke chana"
  const order: LineInput[] = [
    {
      lineId: "roti",
      description: "roti",
      quantity: 13,
      unitPricePaise: ROTI,
      perMember: [
        { memberId: "hakkan", weight: 5 },
        { memberId: "jj", weight: 4 },
        { memberId: "suman", weight: 4 },
      ],
    },
    {
      lineId: "chana",
      description: "chana",
      quantity: 1.5,
      unitPricePaise: CHANA,
      perMember: [
        { memberId: "hakkan", weight: 0.5 },
        { memberId: "jj", weight: 0.5 },
        { memberId: "suman", weight: 0.5 },
      ],
    },
  ];

  it("produces three correctly-priced per-person shares", () => {
    const meal = priceMeal(order);

    expect(meal.totalPaise).toBe(14_750n); // Rs 104.00 + Rs 43.50
    expect(meal.memberTotals).toEqual([
      { memberId: "hakkan", amountPaise: 5450n }, // 5 roti + half chana
      { memberId: "jj", amountPaise: 4650n }, // 4 roti + half chana
      { memberId: "suman", amountPaise: 4650n },
    ]);
  });

  it("has per-person totals that reconcile with the vendor's single total", () => {
    const meal = priceMeal(order);
    const sumOfPeople = meal.memberTotals.reduce((a, s) => a + s.amountPaise, 0n);
    const sumOfLines = meal.lines.reduce((a, l) => a + l.lineTotalPaise, 0n);

    // The vendor bills the flat one number; the flat divides it three ways.
    // Both roll-ups must agree exactly, or somebody is subsidising somebody.
    expect(sumOfPeople).toBe(meal.totalPaise);
    expect(sumOfLines).toBe(meal.totalPaise);
  });

  it("blocks the same order when the rotis are miscounted as 4 + 4 + 4", () => {
    const miscounted = order.map((line) =>
      line.lineId === "roti"
        ? {
            ...line,
            perMember: line.perMember.map((w) => ({ ...w, weight: 4 })),
          }
        : line,
    );
    expect(() => priceMeal(miscounted)).toThrow(/short by 1/);
  });
});

describe("absorbRemainderEqually", () => {
  it("shares the missing roti out, keeping the quantities exact", () => {
    const fixed = absorbRemainderEqually({
      lineId: "roti",
      description: "roti",
      quantity: 13,
      unitPricePaise: ROTI,
      perMember: [
        { memberId: "hakkan", weight: 4 },
        { memberId: "jj", weight: 4 },
        { memberId: "suman", weight: 4 },
      ],
    });

    // One roti across three eaters: 0.34 / 0.33 / 0.33.
    expect(fixed.perMember).toEqual([
      { memberId: "hakkan", weight: 4.34 },
      { memberId: "jj", weight: 4.33 },
      { memberId: "suman", weight: 4.33 },
    ]);
    expect(quantityDelta(fixed.quantity, fixed.perMember).balanced).toBe(true);

    // And it now prices cleanly.
    const priced = priceLine(fixed);
    expect(priced.lineTotalPaise).toBe(10_400n);
    expect(priced.shares.reduce((a, s) => a + s.amountPaise, 0n)).toBe(10_400n);
  });

  it("leaves a balanced line untouched", () => {
    const line: LineInput = {
      lineId: "rice",
      description: "veg rice",
      quantity: 2,
      unitPricePaise: VEG_RICE,
      perMember: [
        { memberId: "a", weight: 1 },
        { memberId: "b", weight: 1 },
      ],
    };
    expect(absorbRemainderEqually(line)).toBe(line);
  });

  it("refuses to absorb an over-count -- that is a mistake, not a remainder", () => {
    expect(() =>
      absorbRemainderEqually({
        lineId: "roti",
        description: "roti",
        quantity: 3,
        unitPricePaise: ROTI,
        perMember: [
          { memberId: "a", weight: 2 },
          { memberId: "b", weight: 2 },
        ],
      }),
    ).toThrow(/exceed the line total/);
  });
});
