import { compareDates, type ISODate } from "@/lib/date/civil";
import type { Paise } from "./paise";

/**
 * Resolving "what did this cost on that day".
 *
 * The same question `price_on()` answers in SQL, implemented here so the entry
 * form can price a line as the user types without a round trip per keystroke.
 * The server recomputes from the database before writing, so this is a
 * preview, never the source of truth.
 */

export type PriceWindow = {
  readonly unitPricePaise: Paise;
  readonly effectiveFrom: ISODate;
  /** Inclusive last day. `null` means "still current". */
  readonly effectiveTo: ISODate | null;
};

export type PricedMenuItem = {
  readonly id: string;
  readonly name: string;
  readonly unitLabel: string;
  readonly allowsFractional: boolean;
  readonly aliases: readonly string[];
  readonly prices: readonly PriceWindow[];
};

/**
 * The price in effect on `date`, or `null` if the item had no price then.
 *
 * `null` is a real answer, not a failure: an item added to the menu in
 * September genuinely has no price for an August meal, and the entry flow asks
 * the user for one rather than inventing it.
 */
export function resolvePriceOn(
  item: Pick<PricedMenuItem, "prices">,
  date: ISODate,
): Paise | null {
  for (const window of item.prices) {
    if (compareDates(date, window.effectiveFrom) < 0) continue;
    if (window.effectiveTo !== null && compareDates(date, window.effectiveTo) > 0) continue;
    return window.unitPricePaise;
  }
  return null;
}

/** The current price -- what the menu screen shows. */
export function currentPrice(item: Pick<PricedMenuItem, "prices">, today: ISODate): Paise | null {
  return resolvePriceOn(item, today);
}

/**
 * Match a spoken or typed item name against the menu.
 *
 * Exact, then case-insensitive, then alias, then a conservative fuzzy pass.
 * Ambiguity is reported rather than resolved: two items scoring equally means
 * the app asks, because guessing between "veg rice" and "egg rice" puts the
 * wrong price on somebody's dinner.
 */
export type ItemMatch =
  | { readonly kind: "exact"; readonly item: PricedMenuItem }
  | { readonly kind: "alias"; readonly item: PricedMenuItem }
  | { readonly kind: "fuzzy"; readonly item: PricedMenuItem; readonly distance: number }
  | { readonly kind: "ambiguous"; readonly candidates: readonly PricedMenuItem[] }
  | { readonly kind: "unknown" };

export function matchMenuItem(
  items: readonly PricedMenuItem[],
  query: string,
): ItemMatch {
  const needle = normalise(query);
  if (needle === "") return { kind: "unknown" };

  const exact = items.filter((i) => normalise(i.name) === needle);
  if (exact.length === 1) return { kind: "exact", item: exact[0] as PricedMenuItem };
  if (exact.length > 1) return { kind: "ambiguous", candidates: exact };

  const aliased = items.filter((i) => i.aliases.some((a) => normalise(a) === needle));
  if (aliased.length === 1) return { kind: "alias", item: aliased[0] as PricedMenuItem };
  if (aliased.length > 1) return { kind: "ambiguous", candidates: aliased };

  // Fuzzy is deliberately tight. Edit distance 2 over a short menu catches
  // "rooti"/"ruti" without ever reaching from "roti" to "rice".
  const scored = items
    .map((item) => ({
      item,
      distance: Math.min(
        levenshtein(needle, normalise(item.name)),
        ...item.aliases.map((a) => levenshtein(needle, normalise(a))),
      ),
    }))
    .filter((s) => s.distance <= 2)
    .sort((a, b) => a.distance - b.distance);

  const best = scored[0];
  if (!best) return { kind: "unknown" };

  const tied = scored.filter((s) => s.distance === best.distance);
  if (tied.length > 1) return { kind: "ambiguous", candidates: tied.map((s) => s.item) };

  return { kind: "fuzzy", item: best.item, distance: best.distance };
}

export function normalise(value: string): string {
  return (
    value
      .toLowerCase()
      /*
       * NFKC, not NFKD. Decomposing splits Devanagari vowel signs and the
       * nukta into separate combining marks, and the punctuation strip below
       * would then delete them -- turning "सबने" into "सबन" and "डेढ़" into
       * "डेढ". Composing keeps those graphemes whole while still folding
       * compatibility variants.
       */
      .normalize("NFKC")
      // Collapse punctuation and repeated spaces so "veg-rice" and "veg  rice"
      // are the same string. `\p{M}` keeps combining marks, which are letters'
      // vowel signs in every Indic script, not punctuation.
      .replace(/[^\p{L}\p{N}\p{M}\s]/gu, " ")
      .replace(/\s+/g, " ")
      // Trim last: stripping punctuation turns "chana!!" into "chana " and a
      // stray trailing space would defeat every exact match.
      .trim()
  );
}

/**
 * Levenshtein distance, capped for early exit.
 *
 * Two rolling rows rather than a full matrix -- the strings here are menu
 * items and names, so this runs constantly during resolution.
 */
export function levenshtein(a: string, b: string, max = 3): number {
  if (a === b) return 0;
  if (Math.abs(a.length - b.length) > max) return max + 1;

  let previous = Array.from({ length: b.length + 1 }, (_, i) => i);
  let current = new Array<number>(b.length + 1);

  for (let i = 1; i <= a.length; i++) {
    current[0] = i;
    let rowMin = i;

    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      const value = Math.min(
        (current[j - 1] as number) + 1,
        (previous[j] as number) + 1,
        (previous[j - 1] as number) + cost,
      );
      current[j] = value;
      if (value < rowMin) rowMin = value;
    }

    // Every remaining path can only get longer, so stop once the whole row is
    // already past the cap.
    if (rowMin > max) return max + 1;

    const swap = previous;
    previous = current;
    current = swap;
  }

  return previous[b.length] as number;
}
