import {
  MoneyError,
  divideRoundHalfUp,
  numberToScaled,
  pow10,
  sum,
  type Paise,
} from "./paise";
import { assertSharesSumTo, splitByWeights, type Share, type Weight } from "./split";

/**
 * Pricing a meal.
 *
 * The shape of the problem: the vendor delivers one order, but everyone ate a
 * different amount of it, so a single order produces a different amount owed
 * per person. The unit of truth is therefore the *line share* -- "Suman ate 4
 * of the 13 rotis" -- and every total in the app is a sum of those, computed
 * upward. Nothing is ever taken on trust from an LLM or typed in as a total.
 */

/** `quantity numeric(8,2)` in the schema -- two decimal places, no more. */
export const QUANTITY_SCALE = 2;

export type LineInput = {
  readonly lineId: string;
  readonly description: string;
  /** Total quantity ordered on this line, e.g. 13 rotis or 1.5 plates. */
  readonly quantity: number;
  /**
   * Price per unit, **frozen at entry time**. Looked up from `menu_prices`
   * valid on the meal date, or overridden by the user for this one entry.
   */
  readonly unitPricePaise: Paise;
  /** Who ate how much of this line. Must sum to `quantity`. */
  readonly perMember: readonly Weight[];
};

export type PricedLine = {
  readonly lineId: string;
  readonly description: string;
  readonly quantity: number;
  readonly unitPricePaise: Paise;
  readonly lineTotalPaise: Paise;
  readonly shares: readonly Share[];
};

export type PricedMeal = {
  readonly lines: readonly PricedLine[];
  readonly totalPaise: Paise;
  /** Per-member totals across every line, ordered by member id. */
  readonly memberTotals: readonly Share[];
};

export class PricingError extends MoneyError {
  constructor(message: string) {
    super(message);
    this.name = "PricingError";
  }
}

/**
 * `line_total = round_half_up(quantity * unit_price_paise)`.
 *
 * The multiplication happens in scaled integers -- 1.5 plates becomes `150`
 * hundredths -- so `1.5 * 2900` is not at the mercy of binary floating point.
 */
export function lineTotal(quantity: number, unitPricePaise: Paise): Paise {
  if (!Number.isFinite(quantity)) {
    throw new PricingError(`quantity is not finite: ${quantity}`);
  }
  if (quantity < 0) {
    throw new PricingError(`negative quantity: ${quantity}`);
  }
  if (unitPricePaise < 0n) {
    throw new PricingError(`negative unit price: ${unitPricePaise}`);
  }

  const scaledQuantity = numberToScaled(quantity, QUANTITY_SCALE);
  const product = scaledQuantity * unitPricePaise;
  return divideRoundHalfUp(product, pow10(QUANTITY_SCALE)) as Paise;
}

/**
 * Does the per-person breakdown account for everything that was ordered?
 *
 * "13 roti split 4 + 4 + 5" balances; "4 + 4 + 4" leaves a roti unaccounted
 * for. Compared as scaled integers so 0.1 + 0.2 does not read as a discrepancy.
 */
export function quantityDelta(
  quantity: number,
  perMember: readonly Weight[],
): { readonly balanced: boolean; readonly deltaScaled: bigint; readonly delta: number } {
  const expected = numberToScaled(quantity, QUANTITY_SCALE);
  const actual = perMember.reduce(
    (acc, w) => acc + numberToScaled(w.weight, QUANTITY_SCALE),
    0n,
  );
  const deltaScaled = expected - actual;
  return {
    balanced: deltaScaled === 0n,
    deltaScaled,
    delta: Number(deltaScaled) / Number(pow10(QUANTITY_SCALE)),
  };
}

/**
 * Price one line and split it across the people who ate it.
 *
 * Quantity conservation is enforced here rather than warned about: an
 * unbalanced line cannot be priced, because there is no honest answer to "who
 * owes for the 13th roti". Resolving the mismatch is a decision for the human
 * at the confirm sheet (fix the split, or share the remainder equally); by the
 * time we reach pricing, that decision has been made.
 */
export function priceLine(line: LineInput): PricedLine {
  const balance = quantityDelta(line.quantity, line.perMember);
  if (!balance.balanced) {
    throw new PricingError(
      `line "${line.description}": per-person quantities sum to ` +
        `${line.perMember.reduce((a, w) => a + w.weight, 0)} but the line is ` +
        `${line.quantity} (short by ${balance.delta})`,
    );
  }

  const total = lineTotal(line.quantity, line.unitPricePaise);
  const shares = splitByWeights(total, line.perMember);
  assertSharesSumTo(total, shares, `line ${line.lineId}`);

  return {
    lineId: line.lineId,
    description: line.description,
    quantity: line.quantity,
    unitPricePaise: line.unitPricePaise,
    lineTotalPaise: total,
    shares,
  };
}

/**
 * Price a whole meal: every line, then each member's total across lines.
 *
 * The meal total is the sum of line totals -- recomputed here, never read from
 * the LLM's output or from a total the user typed on a vendor order.
 */
export function priceMeal(lines: readonly LineInput[]): PricedMeal {
  const priced = lines.map(priceLine);
  const totalPaise = sum(priced.map((l) => l.lineTotalPaise));

  const byMember = new Map<string, bigint>();
  for (const line of priced) {
    for (const share of line.shares) {
      byMember.set(share.memberId, (byMember.get(share.memberId) ?? 0n) + share.amountPaise);
    }
  }

  const memberTotals: Share[] = [...byMember.entries()]
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    .map(([memberId, amount]) => ({ memberId, amountPaise: amount as Paise }));

  // Rolling the same paise up two different ways must agree. If it does not,
  // the split is losing or inventing money and the meal must not be written.
  assertSharesSumTo(totalPaise, memberTotals, "meal member totals");

  return { lines: priced, totalPaise, memberTotals };
}

/**
 * Absorb an unaccounted-for remainder by sharing it equally.
 *
 * The one-tap escape hatch offered at the confirm sheet when the per-person
 * quantities do not add up ("4 + 4 + 4 of 13 rotis"). Never applied
 * automatically -- a silent equal split of the missing roti is exactly the kind
 * of guess that erodes trust in the ledger.
 */
export function absorbRemainderEqually(line: LineInput): LineInput {
  const balance = quantityDelta(line.quantity, line.perMember);
  if (balance.balanced) return line;

  if (line.perMember.length === 0) {
    throw new PricingError("cannot share a remainder among nobody");
  }
  if (balance.deltaScaled < 0n) {
    throw new PricingError(
      `per-person quantities exceed the line total by ${-balance.delta}; ` +
        "fix the split rather than absorbing a negative remainder",
    );
  }

  // Distribute the missing quantity in scaled units using the same
  // largest-remainder logic, so quantities stay exact at two decimal places.
  const perHead = splitByWeights(
    balance.deltaScaled as Paise,
    line.perMember.map((w) => ({ memberId: w.memberId, weight: 1 })),
  );
  const extra = new Map(perHead.map((s) => [s.memberId, s.amountPaise]));
  const divisor = Number(pow10(QUANTITY_SCALE));

  return {
    ...line,
    perMember: line.perMember.map((w) => ({
      memberId: w.memberId,
      weight: w.weight + Number(extra.get(w.memberId) ?? 0n) / divisor,
    })),
  };
}
