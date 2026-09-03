import { describe, expect, it } from "vitest";
import {
  MoneyError,
  decimalStringToScaled,
  divideRoundHalfUp,
  formatRupees,
  numberToScaled,
  paiseToRupeeString,
  rupeesToPaise,
  scaledToDecimalString,
  toPaise,
  type Paise,
} from "./paise";

const p = (n: bigint): Paise => n as Paise;

describe("rupeesToPaise", () => {
  it("parses plain and decimal rupees", () => {
    expect(rupeesToPaise("45")).toBe(4500n);
    expect(rupeesToPaise("45.00")).toBe(4500n);
    expect(rupeesToPaise("45.5")).toBe(4550n);
    expect(rupeesToPaise("0.01")).toBe(1n);
  });

  it("strips currency prefixes and thousands separators", () => {
    expect(rupeesToPaise("Rs 45")).toBe(4500n);
    expect(rupeesToPaise("rs. 45.50")).toBe(4550n);
    expect(rupeesToPaise("₹1,250.75")).toBe(125_075n);
    expect(rupeesToPaise("INR 12,000")).toBe(1_200_000n);
  });

  it("does not lose the paise that float parsing would", () => {
    // parseFloat("0.29") * 100 === 28.999999999999996
    expect(rupeesToPaise("0.29")).toBe(29n);
    expect(rupeesToPaise("1.005")).toBe(101n); // half-up, not banker's
    expect(rupeesToPaise(0.29)).toBe(29n);
  });

  it("rejects nonsense rather than coercing it to zero", () => {
    expect(() => rupeesToPaise("")).toThrow(MoneyError);
    expect(() => rupeesToPaise("abc")).toThrow(MoneyError);
    expect(() => rupeesToPaise("12.34.56")).toThrow(MoneyError);
  });
});

describe("toPaise", () => {
  it("accepts the string form Postgres returns for bigint columns", () => {
    expect(toPaise("4500")).toBe(4500n);
    expect(toPaise("-4500")).toBe(-4500n);
    expect(toPaise(4500n)).toBe(4500n);
  });

  it("refuses a fractional number outright", () => {
    expect(() => toPaise(45.5)).toThrow(/never be a float/);
    expect(() => toPaise("45.5")).toThrow(MoneyError);
  });
});

describe("divideRoundHalfUp", () => {
  it("rounds halves away from zero, symmetrically", () => {
    expect(divideRoundHalfUp(5n, 2n)).toBe(3n);
    expect(divideRoundHalfUp(-5n, 2n)).toBe(-3n);
    expect(divideRoundHalfUp(4n, 2n)).toBe(2n);
    expect(divideRoundHalfUp(1n, 3n)).toBe(0n);
    expect(divideRoundHalfUp(2n, 3n)).toBe(1n);
  });

  it("throws on division by zero", () => {
    expect(() => divideRoundHalfUp(1n, 0n)).toThrow(MoneyError);
  });
});

describe("decimal scaling", () => {
  it("scales decimal strings exactly", () => {
    expect(decimalStringToScaled("1.5", 2)).toBe(150n);
    expect(decimalStringToScaled("0.005", 2)).toBe(1n); // rounds half-up
    expect(decimalStringToScaled("-2.25", 2)).toBe(-225n);
    expect(decimalStringToScaled(".5", 2)).toBe(50n);
  });

  it("round-trips through the decimal string form", () => {
    expect(scaledToDecimalString(150n, 2)).toBe("1.50");
    expect(scaledToDecimalString(-225n, 2)).toBe("-2.25");
    expect(scaledToDecimalString(5n, 2)).toBe("0.05");
    expect(scaledToDecimalString(42n, 0)).toBe("42");
  });

  it("pins down binary float representations", () => {
    expect(numberToScaled(0.1 + 0.2, 2)).toBe(30n);
  });

  it("shows why amounts must arrive as strings, not numbers", () => {
    // The literal 1.005 is not 1.005 -- the nearest double is 1.00499999...,
    // so scaling the *number* honestly rounds down. Only the decimal *string*
    // carries the user's actual intent. This is the whole reason
    // `rupeesToPaise` takes a string from every form field in the app.
    expect(numberToScaled(1.005, 2)).toBe(100n);
    expect(decimalStringToScaled("1.005", 2)).toBe(101n);
  });
});

describe("formatRupees", () => {
  it("uses Indian digit grouping", () => {
    expect(formatRupees(p(4500n))).toBe("₹45.00");
    expect(formatRupees(p(125_075n))).toBe("₹1,250.75");
    expect(formatRupees(p(1_200_000n))).toBe("₹12,000.00");
    expect(formatRupees(p(12_345_678n))).toBe("₹1,23,456.78");
    expect(formatRupees(p(1_234_567_890n))).toBe("₹1,23,45,678.90");
  });

  it("handles zero, negatives and sub-rupee amounts", () => {
    expect(formatRupees(p(0n))).toBe("₹0.00");
    expect(formatRupees(p(-4500n))).toBe("-₹45.00");
    expect(formatRupees(p(7n))).toBe("₹0.07");
  });

  it("honours the symbol and paise options", () => {
    expect(formatRupees(p(125_075n), { symbol: false })).toBe("1,250.75");
    expect(formatRupees(p(1_200_000n), { paise: false })).toBe("₹12,000");
  });

  it("formats amounts larger than Number.MAX_SAFE_INTEGER without loss", () => {
    expect(formatRupees(p(900_719_925_474_099_300n), { symbol: false })).toBe(
      "9,00,71,99,25,47,40,993.00",
    );
  });

  it("round-trips against the parser", () => {
    for (const value of [0n, 1n, 99n, 4500n, 125_075n, 1_200_000n, 98_765_432n]) {
      expect(rupeesToPaise(paiseToRupeeString(p(value)))).toBe(value);
    }
  });
});
