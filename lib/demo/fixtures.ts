import { addDays, endOfMonth, type ISODate } from "@/lib/date/civil";
import { monthKey, todayIST } from "@/lib/date/ist";
import { priceMeal, type LineInput } from "@/lib/money/pricing";
import { splitByWeights } from "@/lib/money/split";
import { presentDayWeights, residentWeights, type Absence } from "@/lib/money/presence";
import { toPaise, type Paise } from "@/lib/money/paise";
import type { PricedMenuItem } from "@/lib/money/menu";
import type { AbsenceRow, MemberRow, MenuItemRow } from "@/lib/supabase/rows";
import type { MealView } from "@/lib/data/meals";

/**
 * A flat's worth of plausible data, for looking at the interface.
 *
 * Every amount here is computed by the real money engine from real quantities
 * and prices -- nothing is a hand-typed total. So the numbers on screen
 * genuinely reconcile: the per-person column adds up to the vendor total, the
 * bill shares add up to the bill, and the settlement clears. A demo with
 * made-up totals would hide exactly the layout problems (a column that does
 * not align, a total that does not fit) this mode exists to reveal.
 *
 * Dates are anchored to today rather than fixed, so Today always has a lunch
 * and a dinner on it and the month calendar is never empty.
 */

export const DEMO_HOUSEHOLD_ID = "demo-household";

const TODAY = (): ISODate => todayIST();

// --- people ------------------------------------------------------------------

export function demoMembers(): MemberRow[] {
  const today = TODAY();

  return [
    {
      id: "demo-hakkan",
      householdId: DEMO_HOUSEHOLD_ID,
      profileId: "demo-profile-hakkan",
      displayName: "Hakkan",
      isResident: true,
      role: "admin",
      joinedOn: "2024-01-01",
      leftOn: null,
      isActive: true,
    },
    {
      id: "demo-suman",
      householdId: DEMO_HOUSEHOLD_ID,
      profileId: "demo-profile-suman",
      displayName: "Suman",
      isResident: true,
      role: "member",
      joinedOn: "2024-01-01",
      leftOn: null,
      isActive: true,
    },
    {
      id: "demo-jj",
      householdId: DEMO_HOUSEHOLD_ID,
      profileId: "demo-profile-jj",
      displayName: "JJ",
      isResident: true,
      role: "member",
      joinedOn: "2024-01-01",
      leftOn: null,
      isActive: true,
    },
    {
      // A guest, so the Settings screen shows the resident/guest distinction
      // and Balances shows someone with food but no bills.
      id: "demo-rahul",
      householdId: DEMO_HOUSEHOLD_ID,
      profileId: null,
      displayName: "Rahul",
      isResident: false,
      role: "member",
      joinedOn: addDays(today, -6),
      leftOn: addDays(today, -3),
      isActive: true,
    },
  ];
}

export function demoAbsences(): AbsenceRow[] {
  const month = monthKey(TODAY());
  return [
    {
      id: "demo-absence-1",
      memberId: "demo-suman",
      start: month,
      end: addDays(month, 7),
      note: "village",
    },
  ];
}

// --- menu --------------------------------------------------------------------

type DemoItem = {
  id: string;
  name: string;
  unitLabel: string;
  allowsFractional: boolean;
  aliases: string[];
  pricePaise: number;
};

const ITEMS: DemoItem[] = [
  { id: "demo-roti", name: "roti", unitLabel: "piece", allowsFractional: false, aliases: ["rooti", "ruti", "chapati"], pricePaise: 800 },
  { id: "demo-chana", name: "chana", unitLabel: "plate", allowsFractional: true, aliases: ["chola"], pricePaise: 2900 },
  { id: "demo-veg-rice", name: "veg rice", unitLabel: "plate", allowsFractional: true, aliases: [], pricePaise: 4500 },
  { id: "demo-egg-rice", name: "egg rice", unitLabel: "plate", allowsFractional: true, aliases: [], pricePaise: 5500 },
  { id: "demo-fish", name: "fish", unitLabel: "piece", allowsFractional: false, aliases: [], pricePaise: 6000 },
  { id: "demo-tadka", name: "tadka", unitLabel: "plate", allowsFractional: true, aliases: ["dal tadka"], pricePaise: 3200 },
];

export function demoMenuItems(): MenuItemRow[] {
  return ITEMS.map((i) => ({
    id: i.id,
    vendorId: "demo-vendor",
    name: i.name,
    unitLabel: i.unitLabel,
    allowsFractional: i.allowsFractional,
    aliases: i.aliases,
    isActive: true,
  }));
}

export function demoPricedMenu(): PricedMenuItem[] {
  return ITEMS.map((i) => ({
    id: i.id,
    name: i.name,
    unitLabel: i.unitLabel,
    allowsFractional: i.allowsFractional,
    aliases: i.aliases,
    prices: [
      // Roti went up mid-month, so the menu screen shows a price history and
      // older meals keep the older price.
      ...(i.id === "demo-roti"
        ? [
            {
              unitPricePaise: toPaise(900),
              effectiveFrom: addDays(monthKey(TODAY()), 20),
              effectiveTo: null,
            },
            {
              unitPricePaise: toPaise(800),
              effectiveFrom: "2024-01-01" as ISODate,
              effectiveTo: addDays(monthKey(TODAY()), 19),
            },
          ]
        : [
            {
              unitPricePaise: toPaise(i.pricePaise),
              effectiveFrom: "2024-01-01" as ISODate,
              effectiveTo: null,
            },
          ]),
    ],
  }));
}

export const DEMO_VENDORS = [{ id: "demo-vendor", name: "Paripati" }];

// --- meals -------------------------------------------------------------------

type DemoOrder = {
  offset: number;
  type: "lunch" | "dinner";
  raw?: string;
  lines: { item: string; quantity: number; per: Record<string, number> }[];
};

/**
 * Deliberately varied: an odd 4/4/5 split, halves, a guest, a day where only
 * one person ate. Uniform data makes an interface look better than it is.
 */
const ORDERS: DemoOrder[] = [
  {
    offset: 0,
    type: "dinner",
    raw: "aaj raat Paripati se 13 roti aur 1½ plate chana, 4 roti Suman, 4 roti JJ, 5 roti mujhe, sabne aadha plate chana",
    lines: [
      { item: "demo-roti", quantity: 13, per: { "demo-hakkan": 5, "demo-jj": 4, "demo-suman": 4 } },
      { item: "demo-chana", quantity: 1.5, per: { "demo-hakkan": 0.5, "demo-jj": 0.5, "demo-suman": 0.5 } },
    ],
  },
  {
    offset: 0,
    type: "lunch",
    lines: [
      { item: "demo-veg-rice", quantity: 2, per: { "demo-hakkan": 1, "demo-jj": 1 } },
      { item: "demo-tadka", quantity: 1, per: { "demo-hakkan": 0.5, "demo-jj": 0.5 } },
    ],
  },
  {
    offset: -1,
    type: "dinner",
    raw: "kal raat 8 roti aur 2 fish, 4 roti mujhe 4 JJ, ek ek fish",
    lines: [
      { item: "demo-roti", quantity: 8, per: { "demo-hakkan": 4, "demo-jj": 4 } },
      { item: "demo-fish", quantity: 2, per: { "demo-hakkan": 1, "demo-jj": 1 } },
    ],
  },
  {
    offset: -1,
    type: "lunch",
    lines: [{ item: "demo-egg-rice", quantity: 3, per: { "demo-hakkan": 1, "demo-jj": 1, "demo-suman": 1 } }],
  },
  {
    offset: -4,
    type: "dinner",
    lines: [
      { item: "demo-roti", quantity: 10, per: { "demo-hakkan": 4, "demo-jj": 3, "demo-rahul": 3 } },
      { item: "demo-chana", quantity: 2, per: { "demo-hakkan": 0.5, "demo-jj": 0.5, "demo-rahul": 1 } },
    ],
  },
  {
    offset: -5,
    type: "lunch",
    lines: [{ item: "demo-veg-rice", quantity: 3, per: { "demo-hakkan": 1, "demo-jj": 1, "demo-rahul": 1 } }],
  },
  {
    offset: -8,
    type: "dinner",
    lines: [{ item: "demo-roti", quantity: 9, per: { "demo-hakkan": 3, "demo-jj": 3, "demo-suman": 3 } }],
  },
  {
    offset: -11,
    type: "dinner",
    lines: [{ item: "demo-egg-rice", quantity: 1, per: { "demo-hakkan": 1 } }],
  },
];

function priceOnDate(itemId: string, date: ISODate): Paise {
  const item = demoPricedMenu().find((i) => i.id === itemId);
  const window = item?.prices.find(
    (p) => date >= p.effectiveFrom && (p.effectiveTo === null || date <= p.effectiveTo),
  );
  return window?.unitPricePaise ?? toPaise(0);
}

/** Every demo meal, priced and split by the real engine. */
export function demoMeals(): MealView[] {
  const today = TODAY();

  return ORDERS.map((order, index) => {
    const date = addDays(today, order.offset);

    const lines: LineInput[] = order.lines.map((line, i) => ({
      lineId: `${index}-${i}`,
      description: ITEMS.find((it) => it.id === line.item)?.name ?? "item",
      quantity: line.quantity,
      unitPricePaise: priceOnDate(line.item, date),
      perMember: Object.entries(line.per).map(([memberId, quantity]) => ({
        memberId,
        weight: quantity,
      })),
    }));

    const priced = priceMeal(lines);

    return {
      id: `demo-meal-${index}`,
      mealDate: date,
      mealType: order.type,
      source: "vendor" as const,
      vendorId: "demo-vendor",
      totalPaise: priced.totalPaise,
      // Paripati bills the flat once at month end, so most orders are unpaid.
      paidByMemberId: null,
      note: null,
      rawInput: order.raw ?? null,
      status: "confirmed" as const,
      lines: priced.lines.map((line, i) => ({
        id: `demo-line-${index}-${i}`,
        description: line.description,
        quantity: line.quantity,
        unitPricePaise: line.unitPricePaise,
        lineTotalPaise: line.lineTotalPaise,
        shares: line.shares.map((share) => ({
          memberId: share.memberId,
          amountPaise: share.amountPaise,
          quantity: order.lines[i]?.per[share.memberId] ?? 0,
        })),
      })),
      memberTotals: priced.memberTotals
        .map((share) => ({
          memberId: share.memberId,
          amountPaise: share.amountPaise,
          quantity: 0,
        }))
        .sort((a, b) => Number(b.amountPaise - a.amountPaise)),
    };
  });
}

// --- bills -------------------------------------------------------------------

export type DemoBill = {
  id: string;
  label: string;
  category: "rent" | "electricity" | "wifi" | "gas_cylinder" | "water" | "grocery" | "other";
  periodStart: ISODate;
  periodEnd: ISODate;
  totalPaise: Paise;
  splitRule: "equal" | "by_present_days" | "custom";
  paidByMemberId: string | null;
  shares: { memberId: string; weight: number; amountPaise: Paise }[];
};

export function demoBills(): DemoBill[] {
  const month = monthKey(TODAY());
  const monthEnd = endOfMonth(month);

  const presence = demoMembers().map((m) => ({
    id: m.id,
    isResident: m.isResident,
    joinedOn: m.joinedOn,
    leftOn: m.leftOn,
  }));
  const absences: Absence[] = demoAbsences().map((a) => ({
    memberId: a.memberId,
    start: a.start,
    end: a.end,
  }));

  const build = (
    id: string,
    label: string,
    category: DemoBill["category"],
    totalPaise: number,
    rule: "equal" | "by_present_days",
    paidBy: string | null,
    periodStart: ISODate = month,
    periodEnd: ISODate = monthEnd,
  ): DemoBill => {
    const period = { start: periodStart, end: periodEnd };
    const weights =
      rule === "by_present_days"
        ? presentDayWeights(presence, period, absences)
        : residentWeights(presence, period);

    const shares = splitByWeights(toPaise(totalPaise), weights);

    return {
      id,
      label,
      category,
      periodStart,
      periodEnd,
      totalPaise: toPaise(totalPaise),
      splitRule: rule,
      paidByMemberId: paidBy,
      shares: shares.map((s) => ({
        memberId: s.memberId,
        weight: weights.find((w) => w.memberId === s.memberId)?.weight ?? 0,
        amountPaise: s.amountPaise,
      })),
    };
  };

  return [
    build("demo-bill-rent", "Rent", "rent", 1_200_000, "equal", "demo-hakkan"),
    build("demo-bill-elec", "Electricity", "electricity", 312_000, "by_present_days", "demo-hakkan"),
    build("demo-bill-wifi", "Wifi", "wifi", 90_000, "by_present_days", "demo-jj"),
    build("demo-bill-gas", "Gas cylinder", "gas_cylinder", 92_000, "equal", "demo-suman"),
  ];
}

// --- payments ----------------------------------------------------------------

export function demoPayments() {
  const today = TODAY();
  return [
    {
      id: "demo-payment-1",
      fromMemberId: "demo-jj",
      toMemberId: "demo-hakkan",
      amountPaise: toPaise(250_000),
      paidOn: addDays(today, -9),
      method: "upi" as const,
      note: null,
    },
    {
      id: "demo-payment-2",
      fromMemberId: "demo-suman",
      toMemberId: "demo-hakkan",
      amountPaise: toPaise(180_000),
      paidOn: addDays(today, -9),
      method: "cash" as const,
      note: null,
    },
  ];
}

// --- the ledger, netted ------------------------------------------------------

/**
 * Paid and owed per member, from the demo meals, bills and payments.
 *
 * Computed rather than stated, so Balances and Statement agree with what the
 * other screens show -- and so the settlement actually clears to zero.
 */
export function demoLedger(): { memberId: string; paidPaise: Paise; owedPaise: Paise }[] {
  const paid = new Map<string, bigint>();
  const owed = new Map<string, bigint>();

  const add = (map: Map<string, bigint>, id: string, amount: bigint) =>
    map.set(id, (map.get(id) ?? 0n) + amount);

  // Mirrors v_member_ledger: a share only enters the internal ledger once
  // somebody in the flat has actually fronted the entry. Unpaid orders are a
  // debt to Paripati, not to each other -- see demoOutstanding().
  for (const meal of demoMeals()) {
    if (!meal.paidByMemberId) continue;
    add(paid, meal.paidByMemberId, meal.totalPaise);
    for (const share of meal.memberTotals) add(owed, share.memberId, share.amountPaise);
  }

  for (const bill of demoBills()) {
    if (!bill.paidByMemberId) continue;
    add(paid, bill.paidByMemberId, bill.totalPaise);
    for (const share of bill.shares) add(owed, share.memberId, share.amountPaise);
  }

  for (const payment of demoPayments()) {
    add(paid, payment.fromMemberId, payment.amountPaise);
    add(owed, payment.toMemberId, payment.amountPaise);
  }

  return demoMembers().map((m) => ({
    memberId: m.id,
    paidPaise: (paid.get(m.id) ?? 0n) as Paise,
    owedPaise: (owed.get(m.id) ?? 0n) as Paise,
  }));
}

// --- assistant transcript ----------------------------------------------------

export function demoMessages() {
  const now = Date.now();
  const at = (minutesAgo: number) => new Date(now - minutesAgo * 60_000).toISOString();

  return [
    {
      id: 1,
      member_id: "demo-hakkan",
      role: "user" as const,
      body: "Suman ne is mahine kitna khaya?",
      kind: "utterance",
      payload: null,
      created_at: at(240),
    },
    {
      id: 2,
      member_id: null,
      role: "assistant" as const,
      body: "Suman spent ₹73.50 on food this month.",
      kind: "answer",
      payload: null,
      created_at: at(239),
    },
    {
      id: 3,
      member_id: "demo-jj",
      role: "user" as const,
      body: "kal lunch me 3 veg rice",
      kind: "utterance",
      payload: null,
      created_at: at(180),
    },
    {
      id: 4,
      member_id: null,
      role: "assistant" as const,
      body: "Who ate the veg rice? I will not split it evenly unless you tell me to.",
      kind: "clarification",
      payload: null,
      created_at: at(179),
    },
    {
      id: 5,
      member_id: "demo-hakkan",
      role: "user" as const,
      body: "aaj raat Paripati se 13 roti aur 1½ plate chana, 4 roti Suman, 4 roti JJ, 5 roti mujhe, sabne aadha plate chana",
      kind: "utterance",
      payload: null,
      created_at: at(20),
    },
    {
      id: 6,
      member_id: null,
      role: "assistant" as const,
      body: "2 items, ₹147.50",
      kind: "draft",
      payload: null,
      created_at: at(19),
    },
  ];
}

// --- audit log ---------------------------------------------------------------

export function demoAuditLog() {
  const now = Date.now();
  const at = (minutesAgo: number) => new Date(now - minutesAgo * 60_000).toISOString();

  return [
    { id: 6, actor_profile_id: "demo-profile-hakkan", action: "create_meal", entity_type: "meal", entity_id: "demo-meal-0", after: null, source: "ai" as const, created_at: at(19) },
    { id: 5, actor_profile_id: "demo-profile-jj", action: "create_meal", entity_type: "meal", entity_id: "demo-meal-1", after: null, source: "ui" as const, created_at: at(300) },
    { id: 4, actor_profile_id: "demo-profile-hakkan", action: "void_meal", entity_type: "meal", entity_id: "demo-meal-x", after: { reason: "ordered twice" }, source: "ui" as const, created_at: at(1500) },
    { id: 3, actor_profile_id: "demo-profile-suman", action: "create_payment", entity_type: "payment", entity_id: "demo-payment-2", after: null, source: "ui" as const, created_at: at(12_960) },
    { id: 2, actor_profile_id: "demo-profile-hakkan", action: "create_bill", entity_type: "bill", entity_id: "demo-bill-rent", after: null, source: "ui" as const, created_at: at(20_000) },
    { id: 1, actor_profile_id: "demo-profile-hakkan", action: "create_household", entity_type: "household", entity_id: DEMO_HOUSEHOLD_ID, after: null, source: "ui" as const, created_at: at(900_000) },
  ];
}

/** Each person's share of what nobody has paid for yet -- the Paripati tab. */
export function demoOutstanding(): { memberId: string; amountPaise: Paise }[] {
  const byMember = new Map<string, bigint>();

  for (const meal of demoMeals()) {
    if (meal.paidByMemberId) continue;
    for (const share of meal.memberTotals) {
      byMember.set(share.memberId, (byMember.get(share.memberId) ?? 0n) + share.amountPaise);
    }
  }
  for (const bill of demoBills()) {
    if (bill.paidByMemberId) continue;
    for (const share of bill.shares) {
      byMember.set(share.memberId, (byMember.get(share.memberId) ?? 0n) + share.amountPaise);
    }
  }

  return [...byMember.entries()]
    .map(([memberId, amount]) => ({ memberId, amountPaise: amount as Paise }))
    .sort((a, b) => Number(b.amountPaise - a.amountPaise));
}
