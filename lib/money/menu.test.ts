import { describe, expect, it } from "vitest";
import {
  levenshtein,
  matchMenuItem,
  normalise,
  resolvePriceOn,
  type PricedMenuItem,
} from "./menu";
import type { Paise } from "./paise";

const p = (n: bigint): Paise => n as Paise;

const roti: PricedMenuItem = {
  id: "roti",
  name: "roti",
  unitLabel: "piece",
  allowsFractional: false,
  aliases: ["rooti", "ruti", "chapati"],
  prices: [
    { unitPricePaise: p(900n), effectiveFrom: "2026-09-01", effectiveTo: null },
    { unitPricePaise: p(800n), effectiveFrom: "2024-01-01", effectiveTo: "2026-08-31" },
  ],
};

const vegRice: PricedMenuItem = {
  id: "veg-rice",
  name: "veg rice",
  unitLabel: "plate",
  allowsFractional: true,
  aliases: ["sabzi rice"],
  prices: [{ unitPricePaise: p(4500n), effectiveFrom: "2024-01-01", effectiveTo: null }],
};

const eggRice: PricedMenuItem = {
  id: "egg-rice",
  name: "egg rice",
  unitLabel: "plate",
  allowsFractional: true,
  aliases: [],
  prices: [{ unitPricePaise: p(5500n), effectiveFrom: "2024-01-01", effectiveTo: null }],
};

const menu = [roti, vegRice, eggRice];

describe("resolvePriceOn", () => {
  it("returns the price in effect on the date, not the current one", () => {
    // An August entry keeps the August price forever, even after a rise.
    expect(resolvePriceOn(roti, "2026-08-12")).toBe(800n);
    expect(resolvePriceOn(roti, "2026-09-05")).toBe(900n);
  });

  it("treats effective_to as inclusive", () => {
    expect(resolvePriceOn(roti, "2026-08-31")).toBe(800n);
    expect(resolvePriceOn(roti, "2026-09-01")).toBe(900n);
  });

  it("returns null before the item had any price", () => {
    // Not an error: the entry flow asks for a price rather than inventing one.
    expect(resolvePriceOn(roti, "2023-12-31")).toBeNull();
  });
});

describe("matchMenuItem", () => {
  it("matches exactly, ignoring case and spacing", () => {
    expect(matchMenuItem(menu, "roti")).toMatchObject({ kind: "exact", item: roti });
    expect(matchMenuItem(menu, "  VEG  RICE ")).toMatchObject({ kind: "exact", item: vegRice });
  });

  it("matches known aliases", () => {
    expect(matchMenuItem(menu, "chapati")).toMatchObject({ kind: "alias", item: roti });
    expect(matchMenuItem(menu, "sabzi rice")).toMatchObject({ kind: "alias", item: vegRice });
  });

  it("tolerates a misspelling", () => {
    expect(matchMenuItem(menu, "rotii")).toMatchObject({ kind: "fuzzy", item: roti });
    expect(matchMenuItem(menu, "chapathi")).toMatchObject({ kind: "fuzzy", item: roti });
  });

  it("never reaches from one dish to a different one", () => {
    // The failure that would matter: silently pricing egg rice as veg rice.
    const match = matchMenuItem(menu, "egg rice");
    expect(match).toMatchObject({ kind: "exact", item: eggRice });

    const nonsense = matchMenuItem(menu, "biryani");
    expect(nonsense.kind).toBe("unknown");
  });

  it("reports ambiguity instead of guessing", () => {
    const duplicated: PricedMenuItem[] = [
      { ...vegRice, id: "a", aliases: ["rice"] },
      { ...eggRice, id: "b", aliases: ["rice"] },
    ];
    const match = matchMenuItem(duplicated, "rice");
    expect(match.kind).toBe("ambiguous");
    if (match.kind === "ambiguous") expect(match.candidates).toHaveLength(2);
  });

  it("returns unknown for an empty query", () => {
    expect(matchMenuItem(menu, "   ").kind).toBe("unknown");
  });
});

describe("levenshtein", () => {
  it("measures edit distance", () => {
    expect(levenshtein("roti", "roti")).toBe(0);
    expect(levenshtein("roti", "rooti")).toBe(1);
    expect(levenshtein("roti", "ruti")).toBe(1);
    expect(levenshtein("kitten", "sitting", 10)).toBe(3);
  });

  it("bails out early past the cap", () => {
    expect(levenshtein("roti", "biryani")).toBeGreaterThan(3);
  });
});

describe("normalise", () => {
  it("folds case, punctuation and spacing", () => {
    expect(normalise("Veg-Rice")).toBe("veg rice");
    expect(normalise("  CHANA!! ")).toBe("chana");
  });

  it("keeps Devanagari graphemes intact", () => {
    // Decomposing first would split the vowel signs into combining marks, and
    // the punctuation strip would then eat them -- silently mangling every
    // Hindi item name and every "sabne" in an utterance.
    expect(normalise("सबने")).toBe("सबने");
    expect(normalise("डेढ़")).toBe("डेढ़");
    expect(normalise("  वेज राइस ")).toBe("वेज राइस");
  });
});
