import { toPaise, type Paise } from "@/lib/money/paise";
import type { ISODate } from "@/lib/date/civil";

/**
 * The boundary where wire data becomes money.
 *
 * PostgREST serialises Postgres `bigint` as a JSON number, so a `*_paise`
 * column arrives as `number` no matter what the generated types say. Every
 * read passes through here, converting to the branded `Paise` type, so the
 * rest of the app is structurally unable to do float arithmetic on rupees:
 * a raw `number` will not typecheck where `Paise` is expected.
 *
 * `toPaise` rejects anything that is not an exact safe integer, which is the
 * tripwire for the one case that would otherwise pass silently -- a column
 * accidentally declared `numeric` and arriving as `45.5`.
 */

export type MemberRow = {
  readonly id: string;
  readonly householdId: string;
  readonly profileId: string | null;
  readonly displayName: string;
  readonly isResident: boolean;
  readonly role: "admin" | "member";
  readonly joinedOn: ISODate;
  readonly leftOn: ISODate | null;
  readonly isActive: boolean;
};

export function toMember(row: {
  id: string;
  household_id: string;
  profile_id: string | null;
  display_name: string;
  is_resident: boolean;
  role: "admin" | "member";
  joined_on: string;
  left_on: string | null;
  is_active: boolean;
}): MemberRow {
  return {
    id: row.id,
    householdId: row.household_id,
    profileId: row.profile_id,
    displayName: row.display_name,
    isResident: row.is_resident,
    role: row.role,
    joinedOn: row.joined_on,
    leftOn: row.left_on,
    isActive: row.is_active,
  };
}

export type MenuItemRow = {
  readonly id: string;
  readonly vendorId: string | null;
  readonly name: string;
  readonly unitLabel: string;
  readonly allowsFractional: boolean;
  readonly aliases: readonly string[];
  readonly isActive: boolean;
};

export function toMenuItem(row: {
  id: string;
  vendor_id: string | null;
  name: string;
  unit_label: string;
  allows_fractional: boolean;
  aliases: string[];
  is_active: boolean;
}): MenuItemRow {
  return {
    id: row.id,
    vendorId: row.vendor_id,
    name: row.name,
    unitLabel: row.unit_label,
    allowsFractional: row.allows_fractional,
    aliases: row.aliases,
    isActive: row.is_active,
  };
}

export type MealShareRow = {
  readonly memberId: string;
  readonly amountPaise: Paise;
  readonly quantity: number;
};

export type MealRow = {
  readonly id: string;
  readonly mealDate: ISODate;
  readonly mealType: "lunch" | "dinner" | "other";
  readonly source: "vendor" | "home_cooked";
  readonly vendorId: string | null;
  readonly totalPaise: Paise;
  readonly paidByMemberId: string | null;
  readonly note: string | null;
  readonly status: "pending" | "confirmed" | "void";
  readonly rawInput: string | null;
};

export function toMeal(row: {
  id: string;
  meal_date: string;
  meal_type: "lunch" | "dinner" | "other";
  source: "vendor" | "home_cooked";
  vendor_id: string | null;
  total_paise: number;
  paid_by_member_id: string | null;
  note: string | null;
  status: "pending" | "confirmed" | "void";
  raw_input: string | null;
}): MealRow {
  return {
    id: row.id,
    mealDate: row.meal_date,
    mealType: row.meal_type,
    source: row.source,
    vendorId: row.vendor_id,
    totalPaise: toPaise(row.total_paise),
    paidByMemberId: row.paid_by_member_id,
    note: row.note,
    status: row.status,
    rawInput: row.raw_input,
  };
}

export type LineItemRow = {
  readonly id: string;
  readonly menuItemId: string | null;
  readonly description: string;
  readonly quantity: number;
  readonly unitPricePaise: Paise;
  readonly lineTotalPaise: Paise;
  readonly shares: readonly MealShareRow[];
};

export function toLineItem(
  row: {
    id: string;
    menu_item_id: string | null;
    description: string;
    quantity: number;
    unit_price_paise: number;
    line_total_paise: number;
  },
  shares: readonly { member_id: string; amount_paise: number; quantity: number }[],
): LineItemRow {
  return {
    id: row.id,
    menuItemId: row.menu_item_id,
    description: row.description,
    quantity: Number(row.quantity),
    unitPricePaise: toPaise(row.unit_price_paise),
    lineTotalPaise: toPaise(row.line_total_paise),
    shares: shares.map((s) => ({
      memberId: s.member_id,
      amountPaise: toPaise(s.amount_paise),
      quantity: Number(s.quantity),
    })),
  };
}

export type BillRow = {
  readonly id: string;
  readonly category:
    | "rent"
    | "electricity"
    | "gas_cylinder"
    | "wifi"
    | "water"
    | "grocery"
    | "other";
  readonly label: string;
  readonly periodStart: ISODate;
  readonly periodEnd: ISODate;
  readonly totalPaise: Paise;
  readonly paidByMemberId: string | null;
  readonly splitRule: "equal" | "by_present_days" | "custom";
  readonly status: "pending" | "confirmed" | "void";
  readonly note: string | null;
};

export function toBill(row: {
  id: string;
  category: BillRow["category"];
  label: string;
  period_start: string;
  period_end: string;
  total_paise: number;
  paid_by_member_id: string | null;
  split_rule: BillRow["splitRule"];
  status: BillRow["status"];
  note: string | null;
}): BillRow {
  return {
    id: row.id,
    category: row.category,
    label: row.label,
    periodStart: row.period_start,
    periodEnd: row.period_end,
    totalPaise: toPaise(row.total_paise),
    paidByMemberId: row.paid_by_member_id,
    splitRule: row.split_rule,
    status: row.status,
    note: row.note,
  };
}

export type BalanceRow = {
  readonly memberId: string;
  readonly totalPaidPaise: Paise;
  readonly totalOwedPaise: Paise;
  readonly netPaise: Paise;
};

export function toBalance(row: {
  member_id: string | null;
  total_paid_paise: number | null;
  total_owed_paise: number | null;
  net_paise: number | null;
}): BalanceRow {
  if (row.member_id === null) {
    throw new Error("balance row without a member_id");
  }
  return {
    memberId: row.member_id,
    totalPaidPaise: toPaise(row.total_paid_paise ?? 0),
    totalOwedPaise: toPaise(row.total_owed_paise ?? 0),
    netPaise: toPaise(row.net_paise ?? 0),
  };
}

export type AbsenceRow = {
  readonly id: string;
  readonly memberId: string;
  readonly start: ISODate;
  readonly end: ISODate;
  readonly note: string | null;
};

export function toAbsence(row: {
  id: string;
  member_id: string;
  start_date: string;
  end_date: string;
  note: string | null;
}): AbsenceRow {
  return {
    id: row.id,
    memberId: row.member_id,
    start: row.start_date,
    end: row.end_date,
    note: row.note,
  };
}
