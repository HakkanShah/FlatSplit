import { compareDates, endOfMonth, type ISODate } from "@/lib/date/civil";
import { formatMonthLong, monthKey, todayIST } from "@/lib/date/ist";
import { toPaise, type Paise } from "@/lib/money/paise";
import { netBalances, settle } from "@/lib/money/settle";
import type { PricedMenuItem } from "@/lib/money/menu";
import type { HouseholdContext } from "@/lib/data/context";
import type { MealView } from "@/lib/data/meals";
import type { SettlementView } from "@/lib/data/balances";
import type { Statement } from "@/lib/data/statement";
import type { SerialisedMenuItem } from "@/lib/data/menu";
import {
  DEMO_HOUSEHOLD_ID,
  DEMO_VENDORS,
  demoAbsences,
  demoBills,
  demoLedger,
  demoMeals,
  demoMembers,
  demoMenuItems,
  demoPayments,
  demoPricedMenu,
} from "./fixtures";

/**
 * Demo answers for each read in `lib/data/`.
 *
 * These return the same types the real queries do, so the pages that consume
 * them are unmodified. Anything derived -- balances, the settlement, the
 * statement -- is computed here by the same money engine the real code uses,
 * rather than being stated, so the screens agree with each other.
 */

const nameOf = (id: string): string =>
  demoMembers().find((m) => m.id === id)?.displayName ?? "Unknown";

export function demoContext(): HouseholdContext {
  const members = demoMembers();
  return {
    householdId: DEMO_HOUSEHOLD_ID,
    householdName: "Flat 3B",
    inviteCode: "DEMO2026",
    timezone: "Asia/Kolkata",
    // Signed in as Hakkan, so "your food this month" and the highlighted chips
    // have a subject.
    me: members[0] as HouseholdContext["me"],
    members,
    absences: demoAbsences(),
    menuItems: demoMenuItems(),
    vendors: DEMO_VENDORS,
  };
}

export function demoMealsBetween(from: ISODate, to: ISODate): MealView[] {
  return demoMeals()
    .filter((m) => compareDates(m.mealDate, from) >= 0 && compareDates(m.mealDate, to) <= 0)
    .sort((a, b) => compareDates(a.mealDate, b.mealDate) || a.mealType.localeCompare(b.mealType));
}

export function demoMeal(mealId: string): MealView | null {
  return demoMeals().find((m) => m.id === mealId) ?? null;
}

export function demoMemberMonthFood(memberId: string, anyDateInMonth: ISODate): Paise {
  const month = monthKey(anyDateInMonth);
  let total = 0n;

  for (const meal of demoMeals()) {
    if (monthKey(meal.mealDate) !== month) continue;
    for (const share of meal.memberTotals) {
      if (share.memberId === memberId) total += share.amountPaise;
    }
  }
  return total as Paise;
}

export function demoVendorMonthTotals(anyDateInMonth: ISODate) {
  const month = monthKey(anyDateInMonth);
  let total = 0n;
  let orders = 0;

  for (const meal of demoMeals()) {
    if (monthKey(meal.mealDate) !== month || meal.vendorId === null) continue;
    total += meal.totalPaise;
    orders += 1;
  }

  return orders === 0
    ? []
    : [{ vendorId: "demo-vendor", totalPaise: total as Paise, orderCount: orders }];
}

export function demoMemberMonthFoodTotals(anyDateInMonth: ISODate) {
  const month = monthKey(anyDateInMonth);
  const byMember = new Map<string, { amount: bigint; meals: number }>();

  for (const meal of demoMeals()) {
    if (monthKey(meal.mealDate) !== month) continue;
    for (const share of meal.memberTotals) {
      const current = byMember.get(share.memberId) ?? { amount: 0n, meals: 0 };
      byMember.set(share.memberId, {
        amount: current.amount + share.amountPaise,
        meals: current.meals + 1,
      });
    }
  }

  return [...byMember.entries()].map(([memberId, v]) => ({
    memberId,
    vendorId: "demo-vendor" as string | null,
    source: "vendor" as const,
    amountPaise: v.amount as Paise,
    mealCount: v.meals,
  }));
}

export function demoBalances(
  members: readonly { id: string; displayName: string }[],
): SettlementView {
  const ledger = demoLedger();
  const byMember = new Map(ledger.map((l) => [l.memberId, l]));

  const balances = members.map((m) => {
    const row = byMember.get(m.id);
    const paid = row?.paidPaise ?? (0n as Paise);
    const owed = row?.owedPaise ?? (0n as Paise);
    return {
      memberId: m.id,
      displayName: m.displayName,
      totalPaidPaise: paid,
      totalOwedPaise: owed,
      netPaise: (paid - owed) as Paise,
    };
  });

  const nets = netBalances(
    balances.map((b) => ({
      memberId: b.memberId,
      paidPaise: b.totalPaidPaise,
      owedPaise: b.totalOwedPaise,
    })),
  );

  const sum = nets.reduce((a, b) => a + b.netPaise, 0n);
  if (sum !== 0n) {
    // Should be impossible -- every fixture amount is engine-computed -- but
    // the real screen surfaces an imbalance rather than hiding it, and the
    // demo should show that state honestly too.
    return { balances, transfers: [], imbalancePaise: sum as Paise };
  }

  return { balances, transfers: settle(nets), imbalancePaise: null };
}

export function demoPaymentHistory() {
  return demoPayments().map((p) => ({
    id: p.id,
    fromMemberId: p.fromMemberId,
    toMemberId: p.toMemberId,
    amountPaise: p.amountPaise,
    paidOn: p.paidOn,
    method: p.method,
    note: p.note,
  }));
}

export function demoBillList() {
  return demoBills().map((b) => ({
    id: b.id,
    label: b.label,
    category: b.category,
    period_start: b.periodStart,
    period_end: b.periodEnd,
    total_paise: Number(b.totalPaise),
    split_rule: b.splitRule,
    paid_by_member_id: b.paidByMemberId,
    bill_shares: b.shares.map((s) => ({
      member_id: s.memberId,
      weight: s.weight,
      amount_paise: Number(s.amountPaise),
    })),
  }));
}

export function demoStatement(
  members: readonly { id: string; displayName: string }[],
  anyDateInMonth: ISODate,
): Statement {
  const month = monthKey(anyDateInMonth);
  const vendors = demoVendorMonthTotals(month);

  const food = members
    .map((m) => {
      const vendorPaise = demoMemberMonthFood(m.id, month);
      return {
        memberId: m.id,
        displayName: m.displayName,
        vendorPaise,
        homePaise: 0n as Paise,
        totalPaise: vendorPaise,
      };
    })
    .filter((f) => f.totalPaise > 0n);

  const bills = demoBills()
    .filter((b) => monthKey(b.periodStart) === month)
    .map((b) => ({
      id: b.id,
      label: b.label,
      category: b.category as string,
      periodStart: b.periodStart,
      periodEnd: b.periodEnd,
      totalPaise: b.totalPaise,
      splitRule: b.splitRule as string,
      paidByMemberId: b.paidByMemberId,
      shares: b.shares.map((s) => ({
        memberId: s.memberId,
        displayName: nameOf(s.memberId),
        weight: s.weight,
        amountPaise: s.amountPaise,
      })),
    }));

  const settlement = demoBalances(members);

  return {
    month,
    monthLabel: formatMonthLong(month),
    vendors: vendors.map((v) => ({
      vendorId: v.vendorId,
      name: "Paripati",
      totalPaise: v.totalPaise,
      orderCount: v.orderCount,
    })),
    food,
    foodTotalPaise: food.reduce((a, f) => (a + f.totalPaise) as Paise, 0n as Paise),
    bills,
    billsTotalPaise: bills.reduce((a, b) => (a + b.totalPaise) as Paise, 0n as Paise),
    transfers: settlement.transfers,
    balances: settlement.balances.map((b) => ({
      memberId: b.memberId,
      displayName: b.displayName,
      netPaise: b.netPaise,
    })),
    lockedAt: null,
    imbalancePaise: settlement.imbalancePaise,
  };
}

export function demoMenuPriced(): PricedMenuItem[] {
  return demoPricedMenu();
}

export function demoSerialisedMenu(): SerialisedMenuItem[] {
  return demoPricedMenu().map((item) => ({
    id: item.id,
    name: item.name,
    unitLabel: item.unitLabel,
    allowsFractional: item.allowsFractional,
    aliases: [...item.aliases],
    vendorId: "demo-vendor",
    prices: item.prices.map((p) => ({
      unitPricePaise: p.unitPricePaise.toString(),
      effectiveFrom: p.effectiveFrom,
      effectiveTo: p.effectiveTo,
    })),
  }));
}

/** Month bounds helper, so the demo month screen matches the real one. */
export function demoMonthRange(anyDateInMonth: ISODate): { start: ISODate; end: ISODate } {
  const start = monthKey(anyDateInMonth);
  return { start, end: endOfMonth(start) };
}

export function demoToday(): ISODate {
  return todayIST();
}

export { toPaise };
