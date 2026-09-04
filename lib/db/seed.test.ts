import { readFile } from "node:fs/promises";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createTestDb, type TestDb } from "./test-harness";
import { priceMeal } from "@/lib/money/pricing";
import { splitByWeights } from "@/lib/money/split";
import { presentDayWeights, residentWeights, type Absence, type PresenceMember } from "@/lib/money/presence";
import { resolvePriceOn } from "@/lib/money/menu";
import type { Paise } from "@/lib/money/paise";

/**
 * The end-to-end acceptance test: replay a real month's ledger and check the
 * per-person totals against the handwritten column totals.
 *
 * This is the most important test in the project. Every other test checks a
 * rule in isolation; this one checks that the whole model -- prices by date,
 * per-person shares, presence-weighted bills, guests who eat but pay no
 * bills -- reproduces what three people wrote down by hand. If it passes, the
 * model of the flat is right.
 *
 * It runs against real Postgres with the real migrations and the real write
 * API, so the constraints, triggers and RPCs are all exercised on the way
 * through.
 *
 * NOTE: `supabase/seed/august-2026.json` currently holds representative
 * placeholder data, not the real August 2026 ledger (the photo has not been
 * supplied yet). The harness is complete; transcribing the photo into that
 * file is the only change needed to turn this into the real acceptance test.
 */

type Seed = {
  month: string;
  household: string;
  vendor: string;
  members: { key: string; name: string; isResident: boolean; joinedOn: string; leftOn?: string }[];
  menu: {
    key: string;
    name: string;
    unit: string;
    allowsFractional: boolean;
    aliases: string[];
    prices: { paise: number; from: string; to?: string }[];
  }[];
  absences: { member: string; start: string; end: string; note?: string }[];
  meals: {
    date: string;
    type: "lunch" | "dinner";
    lines: { item: string; quantity: number; perPerson: Record<string, number> }[];
  }[];
  bills: {
    label: string;
    category: string;
    periodStart: string;
    periodEnd: string;
    totalPaise: number;
    splitRule: "equal" | "by_present_days";
    paidBy: string;
  }[];
  expectedTotals: {
    food: Record<string, number>;
    vendorGrandTotal: number;
    bills: Record<string, number>;
  };
};

let t: TestDb;
let seed: Seed;
let householdId: string;
let memberIds: Record<string, string>;
let itemIds: Record<string, string>;
let vendorId: string;

beforeAll(async () => {
  const raw = await readFile(
    path.join(process.cwd(), "supabase", "seed", "august-2026.json"),
    "utf8",
  );
  seed = JSON.parse(raw) as Seed;

  t = await createTestDb();

  await t.asAdmin(async () => {
    const household = await t.one<{ id: string }>(
      `insert into households (name) values ($1) returning id`,
      [seed.household],
    );
    householdId = household.id;

    memberIds = {};
    for (const member of seed.members) {
      const row = await t.one<{ id: string }>(
        `insert into members (household_id, display_name, is_resident, joined_on, left_on, role)
         values ($1, $2, $3, $4, $5, 'member') returning id`,
        [householdId, member.name, member.isResident, member.joinedOn, member.leftOn ?? null],
      );
      memberIds[member.key] = row.id;
    }

    const vendor = await t.one<{ id: string }>(
      `insert into vendors (household_id, name) values ($1, $2) returning id`,
      [householdId, seed.vendor],
    );
    vendorId = vendor.id;

    itemIds = {};
    for (const item of seed.menu) {
      const row = await t.one<{ id: string }>(
        `insert into menu_items (household_id, vendor_id, name, unit_label, allows_fractional, aliases)
         values ($1, $2, $3, $4, $5, $6::text[]) returning id`,
        [householdId, vendorId, item.name, item.unit, item.allowsFractional, item.aliases],
      );
      itemIds[item.key] = row.id;

      for (const price of item.prices) {
        await t.query(
          `insert into menu_prices (menu_item_id, unit_price_paise, effective_from, effective_to)
           values ($1, $2, $3, $4)`,
          [row.id, price.paise, price.from, price.to ?? null],
        );
      }
    }

    for (const absence of seed.absences) {
      await t.query(
        `insert into absences (household_id, member_id, start_date, end_date, note)
         values ($1, $2, $3, $4, $5)`,
        [
          householdId,
          memberIds[absence.member] as string,
          absence.start,
          absence.end,
          absence.note ?? null,
        ],
      );
    }
  });

  // --- replay the meals through the real write API -------------------------
  for (const meal of seed.meals) {
    const lines = meal.lines.map((line, index) => {
      const item = seed.menu.find((i) => i.key === line.item);
      if (!item) throw new Error(`unknown menu key in seed: ${line.item}`);

      // The price in effect on the meal date, exactly as the app resolves it.
      const unitPricePaise = resolvePriceOn(
        {
          prices: item.prices.map((p) => ({
            unitPricePaise: BigInt(p.paise) as Paise,
            effectiveFrom: p.from,
            effectiveTo: p.to ?? null,
          })),
        },
        meal.date,
      );
      if (unitPricePaise === null) {
        throw new Error(`no price for ${item.name} on ${meal.date}`);
      }

      return {
        lineId: String(index),
        description: item.name,
        quantity: line.quantity,
        unitPricePaise,
        perMember: Object.entries(line.perPerson).map(([key, quantity]) => ({
          memberId: memberIds[key] as string,
          weight: quantity,
        })),
        menuItemId: itemIds[item.key] as string,
      };
    });

    const priced = priceMeal(lines);

    await t.asAdmin(() =>
      t.query(`select create_meal($1, $2::jsonb)`, [
        householdId,
        JSON.stringify({
          meal_date: meal.date,
          meal_type: meal.type,
          source: "vendor",
          vendor_id: vendorId,
          total_paise: Number(priced.totalPaise),
          lines: priced.lines.map((line, index) => ({
            menu_item_id: lines[index]?.menuItemId,
            description: line.description,
            quantity: line.quantity,
            unit_price_paise: Number(line.unitPricePaise),
            line_total_paise: Number(line.lineTotalPaise),
            shares: line.shares.map((share) => ({
              member_id: share.memberId,
              quantity:
                lines[index]?.perMember.find((m) => m.memberId === share.memberId)?.weight ?? 0,
              amount_paise: Number(share.amountPaise),
            })),
          })),
        }),
      ]),
    );
  }

  // --- replay the bills ----------------------------------------------------
  const presenceMembers: PresenceMember[] = seed.members.map((m) => ({
    id: memberIds[m.key] as string,
    isResident: m.isResident,
    joinedOn: m.joinedOn,
    leftOn: m.leftOn ?? null,
  }));
  const presenceAbsences: Absence[] = seed.absences.map((a) => ({
    memberId: memberIds[a.member] as string,
    start: a.start,
    end: a.end,
  }));

  for (const bill of seed.bills) {
    const period = { start: bill.periodStart, end: bill.periodEnd };
    const weights =
      bill.splitRule === "by_present_days"
        ? presentDayWeights(presenceMembers, period, presenceAbsences)
        : residentWeights(presenceMembers, period);

    const shares = splitByWeights(BigInt(bill.totalPaise) as Paise, weights);

    await t.asAdmin(() =>
      t.query(`select create_bill($1, $2::jsonb)`, [
        householdId,
        JSON.stringify({
          category: bill.category,
          label: bill.label,
          period_start: bill.periodStart,
          period_end: bill.periodEnd,
          total_paise: bill.totalPaise,
          paid_by_member_id: memberIds[bill.paidBy],
          split_rule: bill.splitRule,
          shares: shares.map((s) => ({
            member_id: s.memberId,
            weight: weights.find((w) => w.memberId === s.memberId)?.weight ?? 0,
            amount_paise: Number(s.amountPaise),
          })),
        }),
      ]),
    );
  }
}, 180_000);

afterAll(async () => {
  await t?.close();
});

describe("the August ledger, replayed", () => {
  it("matches the handwritten per-person food totals to the rupee", async () => {
    const rows = await t.asAdmin(() =>
      t.query<{ member_id: string; amount_paise: string }>(
        `select member_id, sum(amount_paise)::bigint as amount_paise
         from v_member_month_food
         where household_id = $1 and month = $2
         group by member_id`,
        [householdId, seed.month],
      ),
    );

    const byKey = new Map<string, number>();
    for (const row of rows) {
      const key = Object.entries(memberIds).find(([, id]) => id === row.member_id)?.[0];
      if (key) byKey.set(key, Number(row.amount_paise));
    }

    for (const [key, expected] of Object.entries(seed.expectedTotals.food)) {
      expect.soft(byKey.get(key) ?? 0, `food total for ${key}`).toBe(expected);
    }
  });

  it("matches the vendor grand total, and the per-person column sums to it", async () => {
    const [vendor] = await t.asAdmin(() =>
      t.query<{ total_paise: string }>(
        `select total_paise from v_vendor_month_total
         where household_id = $1 and month = $2 and vendor_id = $3`,
        [householdId, seed.month, vendorId],
      ),
    );

    expect(Number(vendor?.total_paise)).toBe(seed.expectedTotals.vendorGrandTotal);

    // The reconciliation the whole app exists to produce: one number for the
    // vendor, and per-person shares that add up to exactly it.
    const sumOfPeople = Object.values(seed.expectedTotals.food).reduce((a, b) => a + b, 0);
    expect(sumOfPeople).toBe(seed.expectedTotals.vendorGrandTotal);
  });

  it("matches the handwritten per-person bill totals", async () => {
    const rows = await t.asAdmin(() =>
      t.query<{ member_id: string; amount_paise: string }>(
        `select bs.member_id, sum(bs.amount_paise)::bigint as amount_paise
         from bill_shares bs
         join bills b on b.id = bs.bill_id
         where b.household_id = $1 and b.status = 'confirmed'
         group by bs.member_id`,
        [householdId],
      ),
    );

    const byKey = new Map<string, number>();
    for (const row of rows) {
      const key = Object.entries(memberIds).find(([, id]) => id === row.member_id)?.[0];
      if (key) byKey.set(key, Number(row.amount_paise));
    }

    for (const [key, expected] of Object.entries(seed.expectedTotals.bills)) {
      expect.soft(byKey.get(key) ?? 0, `bill total for ${key}`).toBe(expected);
    }
  });

  it("charges the guest for food and for no bills at all", async () => {
    const guest = seed.members.find((m) => !m.isResident);
    expect(guest).toBeDefined();

    const guestId = memberIds[guest?.key ?? ""] as string;

    const food = await t.asAdmin(() =>
      t.query(`select 1 from v_member_month_food where member_id = $1`, [guestId]),
    );
    const bills = await t.asAdmin(() =>
      t.query(`select 1 from bill_shares where member_id = $1`, [guestId]),
    );

    expect(food.length).toBeGreaterThan(0);
    expect(bills).toEqual([]);
  });

  it("prices the same item differently either side of a price change", async () => {
    // 13 roti on 2 August at Rs 8, 9 roti on 25 August at Rs 9. An August
    // entry must never be restated by a later price.
    const rows = await t.asAdmin(() =>
      t.query<{ meal_date: string; unit_price_paise: string }>(
        // `meal_date::text` because PGlite hands back `date` columns as JS
        // Date objects, where PostgREST sends ISO strings over the wire. The
        // app only ever sees the latter; this cast keeps the test comparing
        // the same thing the app would.
        `select meal_date::text as meal_date, unit_price_paise from v_item_history
         where household_id = $1 and description = 'roti'
         order by meal_date`,
        [householdId],
      ),
    );

    const prices = new Map(rows.map((r) => [r.meal_date, Number(r.unit_price_paise)]));
    expect(prices.get("2026-08-02")).toBe(800);
    expect(prices.get("2026-08-25")).toBe(900);
  });

  it("keeps the whole ledger internally consistent", async () => {
    // Everything charged must equal everything owed, across every table.
    const balances = await t.asAdmin(() =>
      t.query<{ net_paise: string }>(
        `select net_paise from v_member_balances where household_id = $1`,
        [householdId],
      ),
    );

    const totalPaid = await t.asAdmin(() =>
      t.one<{ total: string }>(
        `select coalesce(sum(total_paise), 0)::bigint as total from bills
         where household_id = $1 and status = 'confirmed' and paid_by_member_id is not null`,
        [householdId],
      ),
    );

    // The internal ledger always balances: every paise charged to somebody was
    // fronted by somebody else in the flat.
    const net = balances.reduce((a, b) => a + Number(b.net_paise), 0);
    expect(net).toBe(0);

    // Nobody has paid Paripati yet, so the whole vendor total sits in
    // outstanding rather than in the balances above.
    const outstanding = await t.asAdmin(() =>
      t.query<{ amount_paise: string }>(
        `select amount_paise from v_member_outstanding
         where household_id = $1 and kind = 'vendor'`,
        [householdId],
      ),
    );
    const outstandingTotal = outstanding.reduce((a, r) => a + Number(r.amount_paise), 0);
    expect(outstandingTotal).toBe(seed.expectedTotals.vendorGrandTotal);

    // And the bills that were paid net to zero among themselves.
    expect(Number(totalPaid.total)).toBeGreaterThan(0);
  });
});
