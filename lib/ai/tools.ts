import { z } from "zod";

/**
 * The tools the model may call.
 *
 * Two rules shape every schema here:
 *
 *   1. **No money.** Not one field carries an amount the model computed. It
 *      supplies quantities, names, dates and (only when the user said one out
 *      loud) a stated price. Every total and every share is computed by
 *      `lib/money` afterwards. If a model ever returns a computed amount, it
 *      is discarded.
 *   2. **Quantities are strings.** "aadha", "1½", "डेढ़" arrive verbatim and
 *      are parsed by `parseQuantity`. Asking the model to emit 0.5 is asking it
 *      to compute, and a lookup table cannot hallucinate.
 *
 * Function declarations are generated from these Zod objects, so the schema the
 * model is shown and the schema the server validates against cannot drift.
 */

const quantityString = z
  .string()
  .describe('Quantity exactly as said: "13", "1.5", "aadha", "1/2", "half", "डेढ़".');

const personName = z
  .string()
  .describe('A person as named in the sentence: "Suman", "JJ", "mujhe", or "sabne" for everyone.');

const dateHint = z
  .enum(["today", "yesterday", "tomorrow", "day_before_yesterday", "day_after_tomorrow", "explicit"])
  .describe(
    'Which day, relative to now. "kal" is yesterday for a past-tense verb and tomorrow for a future one -- decide from the verb, do not guess.',
  );

const explicitDate = z
  .string()
  .nullable()
  .describe('Only when dateHint is "explicit". Format YYYY-MM-DD.');

const mealSlot = z
  .enum(["lunch", "dinner", "other"])
  .describe('"raat"/"dinner" is dinner, "dopahar"/"lunch" is lunch. Omit if not stated.');

// --- log_vendor_meal ---------------------------------------------------------

export const logVendorMealSchema = z.object({
  dateHint,
  explicitDate,
  mealType: mealSlot.nullable(),
  vendorName: z
    .string()
    .nullable()
    .describe('The vendor, e.g. "Paripati". Null if not named.'),
  lines: z
    .array(
      z.object({
        itemName: z.string().describe('The dish as said: "roti", "chana", "veg rice".'),
        totalQuantity: quantityString.describe("How much was ordered in total on this line."),
        statedUnitPrice: z
          .string()
          .nullable()
          .describe(
            "Only if the user said a price out loud for this item, e.g. \"8 rupees each\". Null otherwise -- never guess a price.",
          ),
        perPerson: z
          .array(
            z.object({
              person: personName,
              quantity: quantityString.describe("How much this person had."),
            }),
          )
          .describe(
            "Who ate how much. Leave empty if the sentence does not say -- do NOT split it evenly yourself.",
          ),
      }),
    )
    .min(1),
});

// --- log_home_meal -----------------------------------------------------------

export const logHomeMealSchema = z.object({
  dateHint,
  explicitDate,
  mealType: mealSlot.nullable(),
  description: z.string().describe('What was cooked, e.g. "dal chawal".'),
  participants: z.array(personName).describe("Who ate it."),
  statedCost: z
    .string()
    .nullable()
    .describe("Total cost if the user said one. Null otherwise."),
});

// --- log_bill ----------------------------------------------------------------

export const logBillSchema = z.object({
  category: z.enum([
    "rent",
    "electricity",
    "gas_cylinder",
    "wifi",
    "water",
    "grocery",
    "other",
  ]),
  label: z.string().nullable().describe('Optional name, e.g. "August electricity".'),
  statedTotal: z.string().describe('The amount as said: "3120", "Rs 3,120".'),
  periodHint: z
    .enum(["this_month", "last_month", "explicit"])
    .describe("Which period the bill covers."),
  periodStart: z.string().nullable().describe('Only when periodHint is "explicit". YYYY-MM-DD.'),
  periodEnd: z.string().nullable().describe('Only when periodHint is "explicit". YYYY-MM-DD.'),
  paidBy: personName.nullable().describe("Who fronted the money, if said."),
  splitRule: z
    .enum(["equal", "by_present_days", "custom"])
    .nullable()
    .describe(
      "Rent is equal. Utilities are by_present_days unless the user says otherwise. Null to use the default for the category.",
    ),
});

// --- log_grocery -------------------------------------------------------------

export const logGrocerySchema = z.object({
  dateHint,
  explicitDate,
  statedAmount: z.string().describe("What was spent."),
  paidBy: personName.nullable(),
  participants: z
    .array(personName)
    .describe("Who shares this. Empty means everyone present that day."),
  description: z.string().nullable(),
});

// --- record_payment ----------------------------------------------------------

export const recordPaymentSchema = z.object({
  from: personName.describe("Who paid."),
  to: personName.describe("Who received it."),
  statedAmount: z.string(),
  dateHint,
  explicitDate,
  method: z.enum(["upi", "cash", "other"]).nullable(),
});

// --- log_absence -------------------------------------------------------------

export const logAbsenceSchema = z.object({
  person: personName,
  startDate: z.string().describe("YYYY-MM-DD, resolved from what was said."),
  endDate: z.string().describe("YYYY-MM-DD, inclusive."),
  note: z.string().nullable(),
});

// --- add_guest ---------------------------------------------------------------

export const addGuestSchema = z.object({
  name: z.string().describe("The guest's name as said."),
  arrivalDate: z.string().describe("YYYY-MM-DD."),
  expectedDeparture: z.string().nullable().describe("YYYY-MM-DD, or null if not said."),
});

// --- correct_entry / void_entry ---------------------------------------------

export const correctEntrySchema = z.object({
  targetDescription: z
    .string()
    .describe('How the user referred to the entry: "kal ka dinner", "yesterday lunch".'),
  targetDateHint: dateHint,
  targetExplicitDate: explicitDate,
  targetMealType: mealSlot.nullable(),
  change: z.string().describe("What they want changed, in their own words."),
});

export const voidEntrySchema = z.object({
  targetDescription: z.string(),
  targetDateHint: dateHint,
  targetExplicitDate: explicitDate,
  targetMealType: mealSlot.nullable(),
  reason: z.string().describe("Why it is being removed."),
});

// --- ask_question ------------------------------------------------------------

/**
 * Read-only questions map to a fixed set of named reports.
 *
 * The model picks a report and its arguments. It never writes SQL, and there is
 * no free-text query field -- the set of answerable questions is exactly this
 * enum, which is what makes it safe to run without confirmation.
 */
export const askQuestionSchema = z.object({
  report: z.enum([
    "monthSummary",
    "memberSummary",
    "vendorTotal",
    "balances",
    "itemHistory",
  ]),
  person: personName.nullable().describe("For memberSummary."),
  itemName: z.string().nullable().describe("For itemHistory."),
  monthHint: z
    .enum(["this_month", "last_month", "explicit"])
    .describe("Which month the question is about."),
  explicitMonth: z.string().nullable().describe('Only when monthHint is "explicit". YYYY-MM-01.'),
});

// --- clarification -----------------------------------------------------------

/**
 * The escape hatch, and an important one.
 *
 * When the sentence is ambiguous, the model is expected to call this rather
 * than fill the gaps itself. "Never silently guess" only works if guessing has
 * a legitimate alternative.
 */
export const needClarificationSchema = z.object({
  question: z.string().describe("What to ask the user, in one short sentence."),
  missing: z
    .array(z.string())
    .describe('What is unclear, e.g. ["who ate the rice", "the price of fish"].'),
});

export const TOOL_SCHEMAS = {
  log_vendor_meal: logVendorMealSchema,
  log_home_meal: logHomeMealSchema,
  log_bill: logBillSchema,
  log_grocery: logGrocerySchema,
  record_payment: recordPaymentSchema,
  log_absence: logAbsenceSchema,
  add_guest: addGuestSchema,
  correct_entry: correctEntrySchema,
  void_entry: voidEntrySchema,
  ask_question: askQuestionSchema,
  need_clarification: needClarificationSchema,
} as const;

export type ToolName = keyof typeof TOOL_SCHEMAS;

export const TOOL_DESCRIPTIONS: Record<ToolName, string> = {
  log_vendor_meal:
    "Log food ordered from a tiffin vendor, with per-person quantities for each item.",
  log_home_meal: "Log a meal cooked at home and who ate it.",
  log_bill: "Log a rent or utility bill to be split.",
  log_grocery: "Log a grocery purchase shared between people.",
  record_payment: "Record that one person paid another to settle up.",
  log_absence: "Record that someone was away, so utilities are split fairly.",
  add_guest: "Add a visitor who will eat with the flat but pays no bills.",
  correct_entry: "Change something about an entry that already exists.",
  void_entry: "Remove an entry that should not have been logged.",
  ask_question: "Answer a read-only question about spending or balances.",
  need_clarification:
    "Ask the user a question. Use this whenever the sentence is ambiguous, a person or item is unrecognised, or you would otherwise have to guess. Never invent a quantity, a price, or who ate something.",
};

/** Every tool that produces a draft the user must confirm before it is written. */
export const WRITING_TOOLS: readonly ToolName[] = [
  "log_vendor_meal",
  "log_home_meal",
  "log_bill",
  "log_grocery",
  "record_payment",
  "log_absence",
  "add_guest",
  "correct_entry",
  "void_entry",
];

export function isWritingTool(name: string): name is ToolName {
  return (WRITING_TOOLS as readonly string[]).includes(name);
}
