/**
 * Parsing the quantities people actually say.
 *
 * The model returns quantities as *strings* -- "13", "1.5", "aadha", "½",
 * "डेढ़" -- and this file turns them into numbers. Deliberately not the model's
 * job: asking it to emit 0.5 for "aadha" is asking it to compute, and the one
 * rule that keeps this app trustworthy is that arithmetic never happens inside
 * the model. It is also simply more reliable here, because a lookup table
 * cannot hallucinate.
 *
 * Hinglish is the working language of this flat, so the vocabulary covers
 * Devanagari, Latin transliteration, and English, with the spelling variants
 * people really type ("aadha", "adha", "aada").
 */

/** Fractional words, in every script and spelling the flat uses. */
const FRACTION_WORDS: ReadonlyMap<string, number> = new Map([
  // Halves
  ["aadha", 0.5],
  ["adha", 0.5],
  ["aada", 0.5],
  ["aadhi", 0.5],
  ["adhi", 0.5],
  ["half", 0.5],
  ["आधा", 0.5],
  ["आधी", 0.5],

  // Quarters
  ["paav", 0.25],
  ["pav", 0.25],
  ["quarter", 0.25],
  ["पाव", 0.25],

  // One and a half / two and a half -- single words in Hindi, and extremely
  // common when ordering ("dedh plate chana").
  ["dedh", 1.5],
  ["derh", 1.5],
  ["deodh", 1.5],
  ["डेढ़", 1.5],
  ["डेढ", 1.5],
  ["dhai", 2.5],
  ["dhaai", 2.5],
  ["ढाई", 2.5],
  ["sawa", 1.25],
  ["sava", 1.25],
  ["सवा", 1.25],

  // Three quarters
  ["pauna", 0.75],
  ["paune", 0.75],
  ["पौना", 0.75],
]);

/** Whole-number words. */
const NUMBER_WORDS: ReadonlyMap<string, number> = new Map([
  ["ek", 1], ["एक", 1], ["one", 1],
  ["do", 2], ["दो", 2], ["two", 2],
  ["teen", 3], ["तीन", 3], ["three", 3],
  ["char", 4], ["chaar", 4], ["चार", 4], ["four", 4],
  ["paanch", 5], ["panch", 5], ["पांच", 5], ["पाँच", 5], ["five", 5],
  ["chhe", 6], ["che", 6], ["chah", 6], ["छह", 6], ["six", 6],
  ["saat", 7], ["सात", 7], ["seven", 7],
  ["aath", 8], ["आठ", 8], ["eight", 8],
  ["nau", 9], ["नौ", 9], ["nine", 9],
  ["das", 10], ["दस", 10], ["ten", 10],
  ["gyarah", 11], ["ग्यारह", 11], ["eleven", 11],
  ["barah", 12], ["बारह", 12], ["twelve", 12],
  ["terah", 13], ["तेरह", 13], ["thirteen", 13],
]);

/** Unicode vulgar fractions, which phone keyboards produce readily. */
const VULGAR_FRACTIONS: ReadonlyMap<string, number> = new Map([
  ["½", 0.5],
  ["¼", 0.25],
  ["¾", 0.75],
  ["⅓", 1 / 3],
  ["⅔", 2 / 3],
  ["⅕", 0.2],
]);

export type QuantityResult =
  | { readonly ok: true; readonly value: number }
  | { readonly ok: false; readonly reason: string };

/** Devanagari digits, which appear when a phone keyboard is set to Hindi. */
function foldDevanagariDigits(input: string): string {
  return input.replace(/[०-९]/g, (d) =>
    String(d.charCodeAt(0) - 0x0966),
  );
}

/**
 * Parse a spoken or typed quantity.
 *
 * Handles: plain numbers, decimals, `a/b` fractions, mixed forms ("1½",
 * "1 1/2", "ek aadha"), vulgar fractions, and the word list above. Anything
 * else is refused with a reason rather than guessed at -- a quantity the app
 * cannot read is a clarification, not a default of 1.
 */
export function parseQuantity(raw: string): QuantityResult {
  const input = foldDevanagariDigits(raw)
    .trim()
    .toLowerCase()
    .replace(/\s+/g, " ");

  if (input === "") return { ok: false, reason: "empty quantity" };

  // Plain decimal, the overwhelmingly common case.
  if (/^\d+(?:\.\d+)?$/.test(input)) {
    return finite(Number.parseFloat(input));
  }

  // `a/b`, optionally with a whole part: "1/2", "3 1/2", "1-1/2".
  const fractionMatch = /^(?:(\d+)\s*[-\s]\s*)?(\d+)\s*\/\s*(\d+)$/.exec(input);
  if (fractionMatch) {
    const whole = fractionMatch[1] ? Number.parseInt(fractionMatch[1], 10) : 0;
    const numerator = Number.parseInt(fractionMatch[2] as string, 10);
    const denominator = Number.parseInt(fractionMatch[3] as string, 10);
    if (denominator === 0) return { ok: false, reason: "divide by zero in a fraction" };
    return finite(whole + numerator / denominator);
  }

  // A number glued to a vulgar fraction: "1½".
  const vulgarMatch = /^(\d*)\s*([½¼¾⅓⅔⅕])$/.exec(input);
  if (vulgarMatch) {
    const whole = vulgarMatch[1] ? Number.parseInt(vulgarMatch[1], 10) : 0;
    const fraction = VULGAR_FRACTIONS.get(vulgarMatch[2] as string) ?? 0;
    return finite(whole + fraction);
  }

  // Word forms, possibly several: "ek aadha", "do aur aadha", "one and a half".
  const tokens = input
    .split(/[\s,]+/)
    .filter((t) => t !== "" && t !== "aur" && t !== "and" && t !== "a" && t !== "और");

  if (tokens.length > 0 && tokens.length <= 4) {
    let total = 0;
    let understood = 0;

    for (const token of tokens) {
      const asNumber = NUMBER_WORDS.get(token);
      if (asNumber !== undefined) {
        total += asNumber;
        understood++;
        continue;
      }
      const asFraction = FRACTION_WORDS.get(token);
      if (asFraction !== undefined) {
        total += asFraction;
        understood++;
        continue;
      }
      const asVulgar = VULGAR_FRACTIONS.get(token);
      if (asVulgar !== undefined) {
        total += asVulgar;
        understood++;
        continue;
      }
      if (/^\d+(?:\.\d+)?$/.test(token)) {
        total += Number.parseFloat(token);
        understood++;
        continue;
      }
      // An unrecognised token means the phrase as a whole was not understood.
      return { ok: false, reason: `could not read "${token}" as a quantity` };
    }

    if (understood > 0) return finite(total);
  }

  return { ok: false, reason: `could not read "${raw.trim()}" as a quantity` };
}

function finite(value: number): QuantityResult {
  if (!Number.isFinite(value)) return { ok: false, reason: "not a finite quantity" };
  if (value < 0) return { ok: false, reason: "a quantity cannot be negative" };

  // The schema stores `numeric(8,2)`; anything finer would be silently rounded
  // at the database, so round here and be honest about the precision.
  const rounded = Math.round(value * 100) / 100;
  return { ok: true, value: rounded };
}

/**
 * Reject a fraction on an item that cannot be divided.
 *
 * A plate of chana can be half. A roti cannot -- and quietly pricing 0.5 of a
 * piece of bread is exactly the kind of nonsense that makes people stop
 * trusting the ledger.
 */
export function checkFractionAllowed(
  quantity: number,
  allowsFractional: boolean,
  itemName: string,
): string | null {
  if (allowsFractional || Number.isInteger(quantity)) return null;
  return `${itemName} cannot be split into fractions — you said ${quantity}.`;
}
