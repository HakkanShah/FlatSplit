/**
 * Money primitives.
 *
 * Rule 1 of this codebase: **money is never a float.** Every amount is a
 * `bigint` count of paise. `4500n` is Rs 45.00. Floats are not merely imprecise
 * here, they are wrong in a way that compounds -- `0.1 + 0.2 !== 0.3` becomes a
 * ledger that does not balance, and this app's whole promise is that it
 * balances to the paise.
 *
 * Rupees exist only at two boundaries:
 *   - parsing what a human typed  -> `rupeesToPaise`
 *   - rendering to a screen/CSV   -> `formatRupees`
 *
 * Nothing in between is allowed to see a `number` that means money.
 */

/**
 * A monetary amount in paise. A branded `bigint`, so a raw count (a quantity,
 * a day count, a row id) cannot be passed where money is expected.
 */
export type Paise = bigint & { readonly __brand: "Paise" };

export const ZERO = 0n as Paise;

export class MoneyError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "MoneyError";
  }
}

/** Assert a `bigint` is an amount of paise. */
export function paise(value: bigint): Paise {
  return value as Paise;
}

/**
 * Coerce a value that came from Postgres (`bigint` columns arrive as strings
 * over the wire) into `Paise`.
 */
export function toPaise(value: bigint | string | number): Paise {
  if (typeof value === "bigint") return value as Paise;
  if (typeof value === "string") {
    if (!/^-?\d+$/.test(value.trim())) {
      throw new MoneyError(`not an integer paise string: ${JSON.stringify(value)}`);
    }
    return BigInt(value.trim()) as Paise;
  }
  // A `number` reaching here is nearly always a bug, but Postgres drivers and
  // JSON payloads do occasionally hand back small integers. Accept only exact
  // safe integers, and reject anything with a fractional part outright.
  if (!Number.isSafeInteger(value)) {
    throw new MoneyError(
      `refusing to treat ${value} as paise: not a safe integer (money must never be a float)`,
    );
  }
  return BigInt(value) as Paise;
}

/** Serialise for JSON / jsonb. `bigint` has no JSON representation. */
export function paiseToJSON(value: Paise): string {
  return value.toString();
}

export function add(...values: readonly Paise[]): Paise {
  let total = 0n;
  for (const v of values) total += v;
  return total as Paise;
}

export function sum(values: Iterable<Paise>): Paise {
  let total = 0n;
  for (const v of values) total += v;
  return total as Paise;
}

export function subtract(a: Paise, b: Paise): Paise {
  return (a - b) as Paise;
}

export function negate(a: Paise): Paise {
  return -a as Paise;
}

export function absolute(a: Paise): Paise {
  return (a < 0n ? -a : a) as Paise;
}

export function isZero(a: Paise): boolean {
  return a === 0n;
}

export function comparePaise(a: Paise, b: Paise): number {
  return a === b ? 0 : a < b ? -1 : 1;
}

/**
 * Divide `numerator / denominator`, rounding halves **away from zero**.
 *
 * Half-up is the convention a person doing this on paper uses, and it is what
 * the vendor does when he rounds a bill. Symmetric handling of negatives keeps
 * a reversal exactly equal and opposite to the entry it reverses.
 */
export function divideRoundHalfUp(numerator: bigint, denominator: bigint): bigint {
  if (denominator === 0n) throw new MoneyError("division by zero");

  const negative = numerator < 0n !== denominator < 0n;
  const n = numerator < 0n ? -numerator : numerator;
  const d = denominator < 0n ? -denominator : denominator;

  const quotient = n / d;
  const remainder = n % d;
  // `remainder * 2 >= d` is the half-up test without ever forming a fraction.
  const rounded = remainder * 2n >= d ? quotient + 1n : quotient;

  return negative ? -rounded : rounded;
}

// --- Decimal <-> scaled integer ---------------------------------------------

/** 10^n as a bigint. */
export function pow10(n: number): bigint {
  if (!Number.isInteger(n) || n < 0) throw new MoneyError(`bad scale: ${n}`);
  return 10n ** BigInt(n);
}

const DECIMAL_RE = /^([+-]?)(\d*)(?:\.(\d*))?$/;

/**
 * Parse a decimal *string* into an integer scaled by `10^scale`.
 *
 * Strings, not numbers: `parseFloat("0.29") * 100` is `28.999999999999996`, and
 * rounding that back is a coin flip we are not taking. Excess precision beyond
 * `scale` is rounded half-up.
 */
export function decimalStringToScaled(value: string, scale: number): bigint {
  const trimmed = value.trim();
  const m = DECIMAL_RE.exec(trimmed);
  if (!m || (m[2] === "" && (m[3] === undefined || m[3] === ""))) {
    throw new MoneyError(`not a decimal number: ${JSON.stringify(value)}`);
  }

  const sign = m[1] === "-" ? -1n : 1n;
  const whole = m[2] === "" ? "0" : (m[2] as string);
  const fraction = m[3] ?? "";

  const kept = fraction.slice(0, scale).padEnd(scale, "0");
  const scaled = BigInt(whole) * pow10(scale) + BigInt(kept === "" ? "0" : kept);

  // Round away anything below the scale rather than truncating it.
  const dropped = fraction.slice(scale);
  const roundUp =
    dropped.length > 0 && (dropped.charCodeAt(0) - 48) >= 5;

  return sign * (roundUp ? scaled + 1n : scaled);
}

/**
 * Convert a `number` to an integer scaled by `10^scale`.
 *
 * Routed through `toFixed` so the binary-float representation is resolved by
 * the same decimal rounding a human would apply, rather than by whichever way
 * the bits happen to fall.
 */
export function numberToScaled(value: number, scale: number): bigint {
  if (!Number.isFinite(value)) {
    throw new MoneyError(`not a finite number: ${value}`);
  }
  if (scale > 100) throw new MoneyError(`scale too large: ${scale}`);
  return decimalStringToScaled(value.toFixed(scale), scale);
}

/** Render a scaled integer back to a decimal string with `scale` places. */
export function scaledToDecimalString(value: bigint, scale: number): string {
  const negative = value < 0n;
  const digits = (negative ? -value : value).toString().padStart(scale + 1, "0");
  const whole = digits.slice(0, digits.length - scale);
  const fraction = scale > 0 ? `.${digits.slice(digits.length - scale)}` : "";
  return `${negative ? "-" : ""}${whole}${fraction}`;
}

// --- Rupee boundary ----------------------------------------------------------

/** Parse what a human typed ("45", "45.50", "1,250.75", "Rs 45") into paise. */
export function rupeesToPaise(input: string | number): Paise {
  if (typeof input === "number") return numberToScaled(input, 2) as Paise;

  const cleaned = input
    .trim()
    .replace(/^(?:rs\.?|inr|₹)\s*/i, "")
    .replace(/,/g, "");

  if (cleaned === "") throw new MoneyError("empty amount");
  return decimalStringToScaled(cleaned, 2) as Paise;
}

/** Paise as a plain decimal string of rupees: `4500n` -> `"45.00"`. */
export function paiseToRupeeString(value: Paise): string {
  return scaledToDecimalString(value, 2);
}

/**
 * Indian digit grouping: the last three digits, then pairs.
 * `12345678` -> `1,23,45,678`.
 */
function groupIndian(digits: string): string {
  if (digits.length <= 3) return digits;
  const last3 = digits.slice(-3);
  const rest = digits.slice(0, -3);
  return `${rest.replace(/\B(?=(?:\d{2})+$)/g, ",")},${last3}`;
}

/**
 * Format paise for display, in the Indian digit grouping (`1,23,456.00`).
 *
 * Hand-rolled rather than `Intl.NumberFormat` because the input is a `bigint`
 * that may exceed `Number.MAX_SAFE_INTEGER`, and converting to `number` to
 * please `Intl` would reintroduce exactly the float we banned.
 */
export function formatRupees(
  value: Paise,
  options: { readonly symbol?: boolean; readonly paise?: boolean } = {},
): string {
  const { symbol = true, paise: showPaise = true } = options;

  const negative = value < 0n;
  const abs = negative ? -value : value;

  const whole = (abs / 100n).toString();
  const fraction = (abs % 100n).toString().padStart(2, "0");

  const grouped = groupIndian(whole);
  const body = showPaise ? `${grouped}.${fraction}` : grouped;

  return `${negative ? "-" : ""}${symbol ? "₹" : ""}${body}`;
}
