import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createTestDb, seedFixture, type Fixture, type TestDb } from "./test-harness";
import { netBalances, settle } from "@/lib/money/settle";
import { toPaise } from "@/lib/money/paise";

/**
 * The internal ledger must always balance.
 *
 * Regression cover for a real bug: shares were counted as money charged even
 * when nobody in the flat had fronted the entry, so an ordinary unpaid Paripati
 * month left the ledger short by exactly the food total and `settle()` refused
 * to produce a settlement at all. An unpaid order is a debt to the vendor, not
 * an internal transfer, and it belongs in `v_member_outstanding`.
 */

let t: TestDb;
let f: Fixture;

beforeAll(async () => {
  t = await createTestDb();
  f = await seedFixture(t);
}, 120_000);

afterAll(async () => {
  await t?.close();
});

async function insertMeal(date: string, paidBy: string | null): Promise<string> {
  return t.asUser(f.users.hakkan, async () => {
    const row = await t.one<{ id: string }>(
      `select create_meal($1, $2::jsonb) as id`,
      [
        f.householdId,
        JSON.stringify({
          meal_date: date,
          meal_type: "dinner",
          source: "vendor",
          vendor_id: f.vendorId,
          paid_by_member_id: paidBy,
          total_paise: 10_400,
          lines: [
            {
              menu_item_id: f.items.roti,
              description: "roti",
              quantity: 13,
              unit_price_paise: 800,
              line_total_paise: 10_400,
              shares: [
                { member_id: f.members.hakkan, quantity: 5, amount_paise: 4000 },
                { member_id: f.members.jj, quantity: 4, amount_paise: 3200 },
                { member_id: f.members.suman, quantity: 4, amount_paise: 3200 },
              ],
            },
          ],
        }),
      ],
    );
    return row.id;
  });
}

async function ledgerSum(): Promise<bigint> {
  const rows = await t.asAdmin(() =>
    t.query<{ net_paise: string }>(
      `select net_paise from v_member_balances where household_id = $1`,
      [f.householdId],
    ),
  );
  return rows.reduce((a, r) => a + BigInt(r.net_paise), 0n);
}

describe("v_member_balances", () => {
  it("sums to zero with nothing in the ledger", async () => {
    expect(await ledgerSum()).toBe(0n);
  });

  it("still sums to zero when a vendor meal is unpaid", async () => {
    // The ordinary case: Paripati delivers all month and bills once at the end,
    // so for most of the month no flatmate has fronted anything.
    await insertMeal("2026-08-05", null);
    expect(await ledgerSum()).toBe(0n);
  });

  it("moves an unpaid meal into outstanding instead", async () => {
    const rows = await t.asAdmin(() =>
      t.query<{ member_id: string; amount_paise: string; kind: string }>(
        `select member_id, amount_paise, kind from v_member_outstanding
         where household_id = $1 order by amount_paise desc`,
        [f.householdId],
      ),
    );

    expect(rows.map((r) => Number(r.amount_paise))).toEqual([4000, 3200, 3200]);
    expect(rows.every((r) => r.kind === "vendor")).toBe(true);
  });

  it("becomes an internal balance once somebody pays for it", async () => {
    await insertMeal("2026-08-06", f.members.hakkan);

    // Hakkan is owed the two other shares; the ledger still balances.
    expect(await ledgerSum()).toBe(0n);

    const rows = await t.asAdmin(() =>
      t.query<{ member_id: string; net_paise: string }>(
        `select member_id, net_paise from v_member_balances where household_id = $1`,
        [f.householdId],
      ),
    );
    const byId = new Map(rows.map((r) => [r.member_id, BigInt(r.net_paise)]));

    expect(byId.get(f.members.hakkan)).toBe(6400n); // 10400 fronted - 4000 eaten
    expect(byId.get(f.members.jj)).toBe(-3200n);
    expect(byId.get(f.members.suman)).toBe(-3200n);
  });

  it("produces a settlement the money engine accepts", async () => {
    const rows = await t.asAdmin(() =>
      t.query<{ member_id: string; total_paid_paise: string; total_owed_paise: string }>(
        `select member_id, total_paid_paise, total_owed_paise
         from v_member_balances where household_id = $1`,
        [f.householdId],
      ),
    );

    const transfers = settle(
      netBalances(
        rows.map((r) => ({
          memberId: r.member_id,
          paidPaise: toPaise(r.total_paid_paise),
          owedPaise: toPaise(r.total_owed_paise),
        })),
      ),
    );

    expect(transfers).toHaveLength(2);
    expect(transfers.reduce((a, tr) => a + tr.amountPaise, 0n)).toBe(6400n);
  });

  it("keeps balancing after a bill, a payment and a void", async () => {
    await t.asUser(f.users.hakkan, () =>
      t.query(`select create_bill($1, $2::jsonb)`, [
        f.householdId,
        JSON.stringify({
          category: "wifi",
          label: "August wifi",
          period_start: "2026-08-01",
          period_end: "2026-08-31",
          total_paise: 90_000,
          paid_by_member_id: f.members.jj,
          split_rule: "equal",
          shares: [
            { member_id: f.members.hakkan, weight: 1, amount_paise: 30_000 },
            { member_id: f.members.jj, weight: 1, amount_paise: 30_000 },
            { member_id: f.members.suman, weight: 1, amount_paise: 30_000 },
          ],
        }),
      ]),
    );
    expect(await ledgerSum()).toBe(0n);

    await t.asUser(f.users.suman, () =>
      t.query(`select create_payment($1, $2::jsonb)`, [
        f.householdId,
        JSON.stringify({
          from_member_id: f.members.suman,
          to_member_id: f.members.jj,
          amount_paise: 30_000,
          paid_on: "2026-08-20",
          method: "upi",
        }),
      ]),
    );
    expect(await ledgerSum()).toBe(0n);

    const mealId = await insertMeal("2026-08-07", f.members.suman);
    expect(await ledgerSum()).toBe(0n);

    await t.asUser(f.users.hakkan, () =>
      t.query(`select void_meal($1, 'ordered twice')`, [mealId]),
    );
    expect(await ledgerSum()).toBe(0n);
  });

  it("leaves an unpaid bill out of the internal ledger too", async () => {
    await t.asUser(f.users.hakkan, () =>
      t.query(`select create_bill($1, $2::jsonb)`, [
        f.householdId,
        JSON.stringify({
          category: "electricity",
          label: "August electricity",
          period_start: "2026-08-01",
          period_end: "2026-08-31",
          total_paise: 60_000,
          paid_by_member_id: null,
          split_rule: "equal",
          shares: [
            { member_id: f.members.hakkan, weight: 1, amount_paise: 20_000 },
            { member_id: f.members.jj, weight: 1, amount_paise: 20_000 },
            { member_id: f.members.suman, weight: 1, amount_paise: 20_000 },
          ],
        }),
      ]),
    );

    expect(await ledgerSum()).toBe(0n);

    const outstanding = await t.asAdmin(() =>
      t.query<{ amount_paise: string }>(
        `select amount_paise from v_member_outstanding
         where household_id = $1 and kind = 'bill'`,
        [f.householdId],
      ),
    );
    expect(outstanding.reduce((a, r) => a + Number(r.amount_paise), 0)).toBe(60_000);
  });
});
