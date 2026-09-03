import { describe, expect, it } from "vitest";
import { checkFractionAllowed, parseQuantity } from "./quantities";

const value = (input: string): number | string => {
  const result = parseQuantity(input);
  return result.ok ? result.value : `ERROR: ${result.reason}`;
};

describe("parseQuantity", () => {
  it("reads plain numbers", () => {
    expect(value("13")).toBe(13);
    expect(value("1.5")).toBe(1.5);
    expect(value(" 4 ")).toBe(4);
    expect(value("0")).toBe(0);
  });

  it("reads the fraction forms from the brief", () => {
    // "accept ½, 1/2, aadha, 1.5, डेढ़"
    expect(value("½")).toBe(0.5);
    expect(value("1/2")).toBe(0.5);
    expect(value("aadha")).toBe(0.5);
    expect(value("1.5")).toBe(1.5);
    expect(value("डेढ़")).toBe(1.5);
  });

  it("reads mixed numbers", () => {
    expect(value("1½")).toBe(1.5);
    expect(value("1 1/2")).toBe(1.5);
    expect(value("3 1/2")).toBe(3.5);
    expect(value("1-1/2")).toBe(1.5);
  });

  it("reads Hinglish spelling variants", () => {
    expect(value("adha")).toBe(0.5);
    expect(value("aadhi")).toBe(0.5);
    expect(value("dedh")).toBe(1.5);
    expect(value("derh")).toBe(1.5);
    expect(value("dhai")).toBe(2.5);
    expect(value("paav")).toBe(0.25);
    expect(value("sawa")).toBe(1.25);
  });

  it("reads Devanagari words and digits", () => {
    expect(value("आधा")).toBe(0.5);
    expect(value("ढाई")).toBe(2.5);
    expect(value("दो")).toBe(2);
    expect(value("१३")).toBe(13);
  });

  it("reads number words and simple phrases", () => {
    expect(value("ek")).toBe(1);
    expect(value("teen")).toBe(3);
    expect(value("terah")).toBe(13);
    expect(value("do aur aadha")).toBe(2.5);
    expect(value("one and a half")).toBe(1.5);
  });

  it("rounds to the two decimal places the schema stores", () => {
    // A third of a plate is not representable in numeric(8,2); rounding here
    // is honest, whereas letting the database do it silently is not.
    expect(value("⅓")).toBe(0.33);
  });

  it("refuses what it cannot read, rather than defaulting to 1", () => {
    expect(value("kuch")).toMatch(/^ERROR/);
    expect(value("")).toMatch(/^ERROR/);
    expect(value("lots")).toMatch(/^ERROR/);
    expect(value("1/0")).toMatch(/^ERROR/);
  });

  it("refuses negatives", () => {
    expect(value("-2")).toMatch(/^ERROR/);
  });
});

describe("checkFractionAllowed", () => {
  it("permits halves where the item allows them", () => {
    expect(checkFractionAllowed(0.5, true, "chana")).toBeNull();
    expect(checkFractionAllowed(1.5, true, "chana")).toBeNull();
  });

  it("permits whole numbers everywhere", () => {
    expect(checkFractionAllowed(4, false, "roti")).toBeNull();
  });

  it("rejects half a roti", () => {
    expect(checkFractionAllowed(0.5, false, "roti")).toMatch(/cannot be split/);
  });
});
