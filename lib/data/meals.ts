import { createClient } from "@/lib/supabase/server";
import { toPaise, type Paise } from "@/lib/money/paise";
import type { ISODate } from "@/lib/date/civil";
import { monthKey } from "@/lib/date/ist";
import { endOfMonth } from "@/lib/date/civil";
import { isDemoMode } from "@/lib/demo/mode";
import {
  demoMeal,
  demoMealsBetween,
  demoMemberMonthFood,
  demoMemberMonthFoodTotals,
  demoVendorMonthTotals,
} from "@/lib/demo/reads";

/**
 * Reads for the meal screens. Every query is scoped by household explicitly as
 * well as by RLS -- belt and braces, and it keeps the generated SQL honest
 * about which index it should use.
 */

export type MealShareView = {
  readonly memberId: string;
  readonly amountPaise: Paise;
  readonly quantity: number;
};

export type MealLineView = {
  readonly id: string;
  readonly description: string;
  readonly quantity: number;
  readonly unitPricePaise: Paise;
  readonly lineTotalPaise: Paise;
  readonly shares: readonly MealShareView[];
};

export type MealView = {
  readonly id: string;
  readonly mealDate: ISODate;
  readonly mealType: "lunch" | "dinner" | "other";
  readonly source: "vendor" | "home_cooked";
  readonly vendorId: string | null;
  readonly totalPaise: Paise;
  readonly paidByMemberId: string | null;
  readonly note: string | null;
  readonly rawInput: string | null;
  /** Voided meals are still readable on their own page; they just stop counting. */
  readonly status: "pending" | "confirmed" | "void";
  readonly lines: readonly MealLineView[];
  /** Per-person totals across all lines, largest first. */
  readonly memberTotals: readonly MealShareView[];
};

/** The nested select PostgREST needs to fetch a meal and its children at once. */
const MEAL_SELECT = `
  id, meal_date, meal_type, source, vendor_id, total_paise,
  paid_by_member_id, note, raw_input, status,
  meal_line_items (
    id, description, quantity, unit_price_paise, line_total_paise, position,
    meal_line_shares ( member_id, quantity, amount_paise )
  )
` as const;

type RawMeal = {
  id: string;
  meal_date: string;
  meal_type: "lunch" | "dinner" | "other";
  source: "vendor" | "home_cooked";
  vendor_id: string | null;
  total_paise: number;
  paid_by_member_id: string | null;
  note: string | null;
  raw_input: string | null;
  status: "pending" | "confirmed" | "void";
  meal_line_items: {
    id: string;
    description: string;
    quantity: number;
    unit_price_paise: number;
    line_total_paise: number;
    position: number;
    meal_line_shares: { member_id: string; quantity: number; amount_paise: number }[];
  }[];
};

function toMealView(row: RawMeal): MealView {
  const lines = [...row.meal_line_items]
    .sort((a, b) => a.position - b.position)
    .map((line) => ({
      id: line.id,
      description: line.description,
      quantity: Number(line.quantity),
      unitPricePaise: toPaise(line.unit_price_paise),
      lineTotalPaise: toPaise(line.line_total_paise),
      shares: line.meal_line_shares.map((s) => ({
        memberId: s.member_id,
        amountPaise: toPaise(s.amount_paise),
        quantity: Number(s.quantity),
      })),
    }));

  // Roll the line shares up per person. This is the same computation as
  // `v_meal_shares`, done here because the nested select already has the rows
  // in hand and a second round trip for a sum would be wasteful.
  const totals = new Map<string, { amount: bigint; quantity: number }>();
  for (const line of lines) {
    for (const share of line.shares) {
      const current = totals.get(share.memberId) ?? { amount: 0n, quantity: 0 };
      totals.set(share.memberId, {
        amount: current.amount + share.amountPaise,
        quantity: current.quantity + share.quantity,
      });
    }
  }

  return {
    id: row.id,
    mealDate: row.meal_date,
    mealType: row.meal_type,
    source: row.source,
    vendorId: row.vendor_id,
    totalPaise: toPaise(row.total_paise),
    paidByMemberId: row.paid_by_member_id,
    note: row.note,
    rawInput: row.raw_input,
    status: row.status,
    lines,
    memberTotals: [...totals.entries()]
      .map(([memberId, v]) => ({
        memberId,
        amountPaise: v.amount as Paise,
        quantity: v.quantity,
      }))
      .sort((a, b) => Number(b.amountPaise - a.amountPaise)),
  };
}

export async function getMealsBetween(
  householdId: string,
  from: ISODate,
  to: ISODate,
): Promise<MealView[]> {
  if (isDemoMode()) return demoMealsBetween(from, to);

  const supabase = await createClient();
  const { data, error } = await supabase
    .from("meals")
    .select(MEAL_SELECT)
    .eq("household_id", householdId)
    .eq("status", "confirmed")
    .gte("meal_date", from)
    .lte("meal_date", to)
    .order("meal_date", { ascending: true })
    .order("meal_type", { ascending: true });

  if (error) throw error;
  return (data as unknown as RawMeal[]).map(toMealView);
}

export async function getMealsOn(householdId: string, date: ISODate): Promise<MealView[]> {
  return getMealsBetween(householdId, date, date);
}

export async function getMeal(mealId: string): Promise<MealView | null> {
  if (isDemoMode()) return demoMeal(mealId);

  const supabase = await createClient();
  const { data, error } = await supabase
    .from("meals")
    .select(MEAL_SELECT)
    .eq("id", mealId)
    .maybeSingle();

  if (error) throw error;
  return data ? toMealView(data as unknown as RawMeal) : null;
}

/** What one member has run up on food so far this month. */
export async function getMemberMonthFood(
  householdId: string,
  memberId: string,
  anyDateInMonth: ISODate,
): Promise<Paise> {
  if (isDemoMode()) return demoMemberMonthFood(memberId, anyDateInMonth);

  const supabase = await createClient();
  const month = monthKey(anyDateInMonth);

  const { data, error } = await supabase
    .from("v_member_month_food")
    .select("amount_paise")
    .eq("household_id", householdId)
    .eq("member_id", memberId)
    .eq("month", month);

  if (error) throw error;

  let total = 0n;
  for (const row of data ?? []) total += toPaise(row.amount_paise ?? 0);
  return total as Paise;
}

export type VendorMonthTotal = {
  readonly vendorId: string;
  readonly totalPaise: Paise;
  readonly orderCount: number;
};

export async function getVendorMonthTotals(
  householdId: string,
  anyDateInMonth: ISODate,
): Promise<VendorMonthTotal[]> {
  if (isDemoMode()) return demoVendorMonthTotals(anyDateInMonth);

  const supabase = await createClient();
  const { data, error } = await supabase
    .from("v_vendor_month_total")
    .select("vendor_id, total_paise, order_count")
    .eq("household_id", householdId)
    .eq("month", monthKey(anyDateInMonth));

  if (error) throw error;

  return (data ?? [])
    .filter((r): r is typeof r & { vendor_id: string } => r.vendor_id !== null)
    .map((r) => ({
      vendorId: r.vendor_id,
      totalPaise: toPaise(r.total_paise ?? 0),
      orderCount: Number(r.order_count ?? 0),
    }));
}

/** Per-member food totals for a month, split by vendor vs home-cooked. */
export type MemberFoodTotal = {
  readonly memberId: string;
  readonly vendorId: string | null;
  readonly source: "vendor" | "home_cooked";
  readonly amountPaise: Paise;
  readonly mealCount: number;
};

export async function getMemberMonthFoodTotals(
  householdId: string,
  anyDateInMonth: ISODate,
): Promise<MemberFoodTotal[]> {
  if (isDemoMode()) return demoMemberMonthFoodTotals(anyDateInMonth);

  const supabase = await createClient();
  const { data, error } = await supabase
    .from("v_member_month_food")
    .select("member_id, vendor_id, source, amount_paise, meal_count")
    .eq("household_id", householdId)
    .eq("month", monthKey(anyDateInMonth));

  if (error) throw error;

  return (data ?? [])
    .filter((r): r is typeof r & { member_id: string } => r.member_id !== null)
    .map((r) => ({
      memberId: r.member_id,
      vendorId: r.vendor_id,
      source: (r.source ?? "vendor") as "vendor" | "home_cooked",
      amountPaise: toPaise(r.amount_paise ?? 0),
      mealCount: Number(r.meal_count ?? 0),
    }));
}

/** Every meal in the month a date falls in -- backs the Month calendar. */
export async function getMonthMeals(
  householdId: string,
  anyDateInMonth: ISODate,
): Promise<MealView[]> {
  const start = monthKey(anyDateInMonth);
  return getMealsBetween(householdId, start, endOfMonth(start));
}
