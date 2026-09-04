import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createTestDb, seedFixture, type Fixture, type TestDb } from "./test-harness";

/**
 * Schema tests, run against real Postgres (PGlite) with the real migrations.
 *
 * These cover the guarantees that live in SQL rather than in TypeScript: the
 * sum invariants, the price-overlap exclusion, the month lock, and RLS.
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

/** Insert a confirmed vendor meal with its lines and shares, in one transaction. */
async function insertMeal(opts: {
  date: string;
  mealType?: "lunch" | "dinner";
  lines: {
    itemId: string;
    description: string;
    quantity: number;
    unitPricePaise: number;
    lineTotalPaise: number;
    shares: { memberId: string; quantity: number; amountPaise: number }[];
  }[];
  paidBy?: string | null;
}): Promise<string> {
  const total = opts.lines.reduce((a, l) => a + l.lineTotalPaise, 0);

  await t.query("begin");
  try {
    const meal = await t.one<{ id: string }>(
      `insert into meals (household_id, meal_date, meal_type, source, vendor_id, total_paise, paid_by_member_id, status)
       values ($1, $2, $3, 'vendor', $4, $5, $6, 'confirmed') returning id`,
      [
        f.householdId,
        opts.date,
        opts.mealType ?? "dinner",
        f.vendorId,
        total,
        opts.paidBy ?? null,
      ],
    );

    for (const [i, line] of opts.lines.entries()) {
      const li = await t.one<{ id: string }>(
        `insert into meal_line_items (meal_id, menu_item_id, description, quantity, unit_price_paise, line_total_paise, position)
         values ($1, $2, $3, $4, $5, $6, $7) returning id`,
        [
          meal.id,
          line.itemId,
          line.description,
          line.quantity,
          line.unitPricePaise,
          line.lineTotalPaise,
          i,
        ],
      );
      for (const s of line.shares) {
        await t.query(
          `insert into meal_line_shares (line_item_id, member_id, quantity, amount_paise)
           values ($1, $2, $3, $4)`,
          [li.id, s.memberId, s.quantity, s.amountPaise],
        );
      }
    }

    await t.query("commit");
    return meal.id;
  } catch (error) {
    await t.query("rollback");
    throw error;
  }
}

/** The order from the brief: 13 roti 4/4/5, 1.5 plates of chana half each. */
function paripatiOrder(date: string) {
  return {
    date,
    lines: [
      {
        itemId: f.items.roti,
        description: "roti",
        quantity: 13,
        unitPricePaise: 800,
        lineTotalPaise: 10_400,
        shares: [
          { memberId: f.members.hakkan, quantity: 5, amountPaise: 4000 },
          { memberId: f.members.jj, quantity: 4, amountPaise: 3200 },
          { memberId: f.members.suman, quantity: 4, amountPaise: 3200 },
        ],
      },
      {
        itemId: f.items.chana,
        description: "chana",
        quantity: 1.5,
        unitPricePaise: 2900,
        lineTotalPaise: 4350,
        shares: [
          { memberId: f.members.hakkan, quantity: 0.5, amountPaise: 1450 },
          { memberId: f.members.jj, quantity: 0.5, amountPaise: 1450 },
          { memberId: f.members.suman, quantity: 0.5, amountPaise: 1450 },
        ],
      },
    ],
  };
}

describe("migrations", () => {
  it("apply cleanly and create every table the brief specifies", async () => {
    const rows = await t.asAdmin(() =>
      t.query<{ table_name: string }>(
        `select table_name from information_schema.tables
         where table_schema = 'public' and table_type = 'BASE TABLE'
         order by table_name`,
      ),
    );
    const names = rows.map((r) => r.table_name);

    expect(names).toEqual([
      "absences",
      "assistant_messages",
      "audit_log",
      "bill_shares",
      "bills",
      "households",
      "meal_line_items",
      "meal_line_shares",
      "meals",
      "members",
      "menu_items",
      "menu_prices",
      "monthly_statements",
      "payments",
      "pending_actions",
      "profiles",
      "vendors",
    ]);
  });

  it("leaves no public table without row level security", async () => {
    // The one that matters most: a table added later without RLS is a silent
    // cross-household data leak, so this asserts over the whole schema rather
    // than a list somebody has to remember to update.
    const rows = await t.asAdmin(() =>
      t.query<{ relname: string }>(
        `select c.relname
         from pg_class c
         join pg_namespace n on n.oid = c.relnamespace
         where n.nspname = 'public' and c.relkind = 'r' and not c.relrowsecurity
         order by c.relname`,
      ),
    );
    expect(rows.map((r) => r.relname)).toEqual([]);
  });

  it("gives every view security_invoker, so views cannot bypass RLS", async () => {
    const rows = await t.asAdmin(() =>
      t.query<{ relname: string }>(
        `select c.relname
         from pg_class c
         join pg_namespace n on n.oid = c.relnamespace
         where n.nspname = 'public' and c.relkind = 'v'
           and not coalesce(
             (select option_value::boolean from pg_options_to_table(c.reloptions)
              where option_name = 'security_invoker'), false)
         order by c.relname`,
      ),
    );
    expect(rows.map((r) => r.relname)).toEqual([]);
  });

  it("stores every money column as bigint, never a float or numeric", async () => {
    const rows = await t.asAdmin(() =>
      t.query<{ table_name: string; column_name: string; data_type: string }>(
        `select table_name, column_name, data_type
         from information_schema.columns
         where table_schema = 'public' and column_name like '%_paise'
           and data_type <> 'bigint'`,
      ),
    );
    expect(rows).toEqual([]);
  });
});

describe("menu prices", () => {
  it("resolves the price in effect on a date", async () => {
    const row = await t.asAdmin(() =>
      t.one<{ price_on: number }>(`select price_on($1, '2026-08-12') as price_on`, [f.items.roti]),
    );
    expect(Number(row.price_on)).toBe(800);
  });

  it("refuses two prices covering the same day", async () => {
    // The whole point of the exclusion constraint: "what did a roti cost on
    // 12 August" must have exactly one answer.
    await expect(
      t.asAdmin(() =>
        t.query(
          `insert into menu_prices (menu_item_id, unit_price_paise, effective_from)
           values ($1, 900, '2025-01-01')`,
          [f.items.roti],
        ),
      ),
    ).rejects.toThrow(/menu_prices_no_overlap|conflicting key value/i);
  });

  it("keeps historical entries on their old price when the price changes", async () => {
    await t.asAdmin(async () => {
      const item = await t.one<{ id: string }>(
        `insert into menu_items (household_id, vendor_id, name, unit_label, allows_fractional)
         values ($1, $2, 'fish', 'piece', false) returning id`,
        [f.householdId, f.vendorId],
      );
      await t.query(
        `insert into menu_prices (menu_item_id, unit_price_paise, effective_from, effective_to)
         values ($1, 6000, '2026-01-01', '2026-08-31')`,
        [item.id],
      );
      await t.query(
        `insert into menu_prices (menu_item_id, unit_price_paise, effective_from)
         values ($1, 7000, '2026-09-01')`,
        [item.id],
      );

      // effective_to is inclusive: 31 August is still the old price.
      const aug = await t.one<{ p: number }>(`select price_on($1, '2026-08-31') as p`, [item.id]);
      const sep = await t.one<{ p: number }>(`select price_on($1, '2026-09-01') as p`, [item.id]);
      expect(Number(aug.p)).toBe(6000);
      expect(Number(sep.p)).toBe(7000);
    });
  });
});

describe("sum invariants", () => {
  it("accepts a meal whose shares balance", async () => {
    const id = await t.asAdmin(() => insertMeal(paripatiOrder("2026-08-12")));
    const row = await t.asAdmin(() =>
      t.one<{ total_paise: number }>(`select total_paise from meals where id = $1`, [id]),
    );
    expect(Number(row.total_paise)).toBe(14_750);
  });

  it("rejects a line whose per-person amounts do not sum to the line total", async () => {
    const order = paripatiOrder("2026-08-13");
    // Short-change the line by a single paisa.
    order.lines[0]!.shares[0]!.amountPaise = 3999;

    await expect(t.asAdmin(() => insertMeal(order))).rejects.toThrow(/shares sum to/);
  });

  it("rejects a line whose per-person quantities do not sum to the quantity", async () => {
    const order = paripatiOrder("2026-08-14");
    // The 4 + 4 + 4 = 12 case, with amounts contrived to still balance.
    order.lines[0]!.quantity = 13;
    order.lines[0]!.shares = [
      { memberId: f.members.hakkan, quantity: 4, amountPaise: 4000 },
      { memberId: f.members.jj, quantity: 4, amountPaise: 3200 },
      { memberId: f.members.suman, quantity: 4, amountPaise: 3200 },
    ];

    await expect(t.asAdmin(() => insertMeal(order))).rejects.toThrow(/quantities sum to/);
  });

  it("rejects a meal total that disagrees with its lines", async () => {
    await expect(
      t.asAdmin(async () => {
        await t.query("begin");
        try {
          const meal = await t.one<{ id: string }>(
            `insert into meals (household_id, meal_date, meal_type, source, vendor_id, total_paise)
             values ($1, '2026-08-15', 'lunch', 'vendor', $2, 9999) returning id`,
            [f.householdId, f.vendorId],
          );
          await t.query(
            `insert into meal_line_items (meal_id, menu_item_id, description, quantity, unit_price_paise, line_total_paise)
             values ($1, $2, 'roti', 1, 800, 800)`,
            [meal.id, f.items.roti],
          );
          await t.query(
            `insert into meal_line_shares (line_item_id, member_id, quantity, amount_paise)
             select id, $1, 1, 800 from meal_line_items where meal_id = $2`,
            [f.members.hakkan, meal.id],
          );
          await t.query("commit");
        } catch (error) {
          await t.query("rollback");
          throw error;
        }
      }),
    ).rejects.toThrow(/line totals sum to/);
  });

  it("refuses to record the same member twice on one line", async () => {
    const order = paripatiOrder("2026-08-16");
    order.lines[0]!.shares = [
      { memberId: f.members.hakkan, quantity: 6.5, amountPaise: 5200 },
      { memberId: f.members.hakkan, quantity: 6.5, amountPaise: 5200 },
    ];
    await expect(t.asAdmin(() => insertMeal(order))).rejects.toThrow(
      /meal_line_shares_unique_member|duplicate key/i,
    );
  });
});

describe("views", () => {
  it("rolls line shares up to per-member meal totals", async () => {
    const rows = await t.asAdmin(() =>
      t.query<{ member_id: string; amount_paise: number }>(
        `select member_id, amount_paise from v_meal_shares
         where meal_date = '2026-08-12' order by amount_paise desc`,
      ),
    );
    expect(rows.map((r) => Number(r.amount_paise))).toEqual([5450, 4650, 4650]);
  });

  it("reconciles the vendor grand total against the per-person column", async () => {
    const [vendor] = await t.asAdmin(() =>
      t.query<{ total_paise: number }>(
        `select total_paise from v_vendor_month_total
         where month = '2026-08-01' and vendor_id = $1`,
        [f.vendorId],
      ),
    );
    const people = await t.asAdmin(() =>
      t.query<{ amount_paise: number }>(
        `select amount_paise from v_member_month_food
         where month = '2026-08-01' and vendor_id = $1`,
        [f.vendorId],
      ),
    );

    // The single number Paripati bills the flat must equal what the three
    // flatmates individually owe. This is the reconciliation the whole app
    // exists to produce.
    const sumOfPeople = people.reduce((a, r) => a + Number(r.amount_paise), 0);
    expect(sumOfPeople).toBe(Number(vendor?.total_paise));
  });

  it("nets balances to zero across the household", async () => {
    const rows = await t.asAdmin(() =>
      t.query<{ net_paise: number }>(
        `select net_paise from v_member_balances where household_id = $1`,
        [f.householdId],
      ),
    );
    // Nobody has paid for the August meal yet, so it is a debt to Paripati
    // rather than between flatmates: the internal ledger still nets to zero,
    // and the whole 14,750 sits in outstanding.
    const totalOwed = rows.reduce((a, r) => a + Number(r.net_paise), 0);
    expect(totalOwed).toBe(0);

    const outstanding = await t.asAdmin(() =>
      t.query<{ amount_paise: string }>(
        `select amount_paise from v_member_outstanding where household_id = $1`,
        [f.householdId],
      ),
    );
    expect(outstanding.reduce((a, r) => a + Number(r.amount_paise), 0)).toBe(14_750);
  });
});
