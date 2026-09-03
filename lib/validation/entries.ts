import { z } from "zod";
import { isISODate } from "@/lib/date/civil";

/**
 * The shape of an entry, validated once and shared everywhere.
 *
 * These schemas are the contract for **both** the manual forms and the LLM
 * tool declarations. Deriving the model's function schemas from the same Zod
 * objects the server actions validate against is what stops the two drifting:
 * a field added to a tool but not to the validator would otherwise be accepted
 * by the model and silently dropped on write.
 *
 * Note what is *absent*: no field anywhere carries a computed amount. The
 * model supplies quantities and references; unit prices come from
 * `menu_prices`; every total and every share is computed by `lib/money`. If a
 * payload ever arrives with a total on it, that total is discarded.
 */

export const isoDate = z
  .string()
  .refine(isISODate, { message: "expected a calendar date as YYYY-MM-DD" });

export const uuid = z.string().uuid();

/** Rupees as typed by a human: "45", "45.50", "1,250.75", "Rs 45". */
export const rupeeString = z
  .string()
  .trim()
  .min(1, "enter an amount")
  .regex(/^(?:rs\.?|inr|₹)?\s*-?[\d,]*\.?\d+$/i, "that does not look like an amount");

/** `numeric(8,2)` -- at most two decimal places, never negative. */
export const quantity = z
  .number()
  .finite()
  .nonnegative("a quantity cannot be negative")
  .max(999_999, "that quantity is implausible")
  .refine((n) => Number.isInteger(Math.round(n * 100)) && Math.abs(n * 100 - Math.round(n * 100)) < 1e-9, {
    message: "quantities are limited to two decimal places",
  });

export const mealType = z.enum(["lunch", "dinner", "other"]);
export const mealSource = z.enum(["vendor", "home_cooked"]);
export const billCategory = z.enum([
  "rent",
  "electricity",
  "gas_cylinder",
  "wifi",
  "water",
  "grocery",
  "other",
]);
export const splitRule = z.enum(["equal", "by_present_days", "custom"]);
export const paymentMethod = z.enum(["upi", "cash", "other"]);

/** How much of one line a single person had. */
export const perMemberQuantity = z.object({
  memberId: uuid,
  quantity,
});

export const mealLineInput = z.object({
  /** Null for a freeform line that is not on the menu. */
  menuItemId: uuid.nullable().default(null),
  description: z.string().trim().min(1).max(120),
  quantity,
  /**
   * Only set when the user states a price that differs from the menu. Left
   * null, the server resolves the price from `menu_prices` on the meal date.
   */
  unitPriceOverride: rupeeString.nullable().default(null),
  perMember: z.array(perMemberQuantity).min(1, "say who ate this"),
});

export const mealInput = z
  .object({
    mealDate: isoDate,
    mealType,
    source: mealSource,
    vendorId: uuid.nullable().default(null),
    paidByMemberId: uuid.nullable().default(null),
    note: z.string().trim().max(500).nullable().default(null),
    rawInput: z.string().trim().max(2000).nullable().default(null),
    lines: z.array(mealLineInput).min(1, "add at least one item"),
  })
  .refine((m) => (m.source === "vendor" ? m.vendorId !== null : m.vendorId === null), {
    message: "a vendor order needs a vendor, and a home-cooked meal must not have one",
    path: ["vendorId"],
  })
  .refine(
    (m) => {
      // Nobody may appear twice on the same line: two rows would double their
      // share while still summing to the line total.
      return m.lines.every((line) => {
        const ids = line.perMember.map((p) => p.memberId);
        return new Set(ids).size === ids.length;
      });
    },
    { message: "a person can only appear once per line", path: ["lines"] },
  );

export type MealInput = z.infer<typeof mealInput>;
export type MealLineInput = z.infer<typeof mealLineInput>;

export const billInput = z
  .object({
    category: billCategory,
    label: z.string().trim().min(1).max(80),
    periodStart: isoDate,
    periodEnd: isoDate,
    total: rupeeString,
    paidByMemberId: uuid.nullable().default(null),
    splitRule,
    /** Required for `custom`, ignored otherwise. */
    customWeights: z
      .array(z.object({ memberId: uuid, weight: z.number().finite().nonnegative() }))
      .nullable()
      .default(null),
    note: z.string().trim().max(500).nullable().default(null),
    rawInput: z.string().trim().max(2000).nullable().default(null),
  })
  .refine((b) => b.periodEnd >= b.periodStart, {
    message: "the period ends before it starts",
    path: ["periodEnd"],
  })
  .refine((b) => b.splitRule !== "custom" || (b.customWeights?.length ?? 0) > 0, {
    message: "a custom split needs weights",
    path: ["customWeights"],
  });

export type BillInput = z.infer<typeof billInput>;

export const paymentInput = z
  .object({
    fromMemberId: uuid,
    toMemberId: uuid,
    amount: rupeeString,
    paidOn: isoDate,
    method: paymentMethod.default("upi"),
    note: z.string().trim().max(500).nullable().default(null),
    rawInput: z.string().trim().max(2000).nullable().default(null),
  })
  .refine((p) => p.fromMemberId !== p.toMemberId, {
    message: "a payment needs two different people",
    path: ["toMemberId"],
  });

export type PaymentInput = z.infer<typeof paymentInput>;

export const absenceInput = z
  .object({
    memberId: uuid,
    startDate: isoDate,
    endDate: isoDate,
    note: z.string().trim().max(200).nullable().default(null),
  })
  .refine((a) => a.endDate >= a.startDate, {
    message: "the absence ends before it starts",
    path: ["endDate"],
  });

export type AbsenceInput = z.infer<typeof absenceInput>;

export const memberInput = z.object({
  displayName: z.string().trim().min(1).max(60),
  isResident: z.boolean().default(true),
  joinedOn: isoDate,
  leftOn: isoDate.nullable().default(null),
});

export type MemberInput = z.infer<typeof memberInput>;

export const menuItemInput = z.object({
  vendorId: uuid.nullable().default(null),
  name: z.string().trim().min(1).max(60),
  unitLabel: z.string().trim().min(1).max(20).default("piece"),
  allowsFractional: z.boolean().default(false),
  aliases: z.array(z.string().trim().min(1).max(40)).default([]),
  price: rupeeString,
  effectiveFrom: isoDate,
});

export type MenuItemInput = z.infer<typeof menuItemInput>;
