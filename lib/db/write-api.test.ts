import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createTestDb, seedFixture, type Fixture, type TestDb } from "./test-harness";

/**
 * The RPC write API: atomicity, voiding, and the idempotency rule that a
 * pending action applied twice is a no-op returning the original entity.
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

/** The Paripati order, as `create_meal` expects it. */
function mealPayload(date: string, overrides: { rotiShareHakkan?: number } = {}) {
  return {
    meal_date: date,
    meal_type: "dinner",
    source: "vendor",
    vendor_id: f.vendorId,
    total_paise: 14_750,
    raw_input: "aaj raat Paripati se 13 roti aur 1.5 plate chana",
    lines: [
      {
        menu_item_id: f.items.roti,
        description: "roti",
        quantity: 13,
        unit_price_paise: 800,
        line_total_paise: 10_400,
        shares: [
          {
            member_id: f.members.hakkan,
            quantity: 5,
            amount_paise: overrides.rotiShareHakkan ?? 4000,
          },
          { member_id: f.members.jj, quantity: 4, amount_paise: 3200 },
          { member_id: f.members.suman, quantity: 4, amount_paise: 3200 },
        ],
      },
      {
        menu_item_id: f.items.chana,
        description: "chana",
        quantity: 1.5,
        unit_price_paise: 2900,
        line_total_paise: 4350,
        shares: [
          { member_id: f.members.hakkan, quantity: 0.5, amount_paise: 1450 },
          { member_id: f.members.jj, quantity: 0.5, amount_paise: 1450 },
          { member_id: f.members.suman, quantity: 0.5, amount_paise: 1450 },
        ],
      },
    ],
  };
}

describe("create_meal", () => {
  it("writes the meal, its lines and its shares in one call", async () => {
    const row = await t.asUser(f.users.hakkan, () =>
      t.one<{ create_meal: string }>(`select create_meal($1, $2::jsonb) as create_meal`, [
        f.householdId,
        JSON.stringify(mealPayload("2026-08-12")),
      ]),
    );

    const shares = await t.asUser(f.users.hakkan, () =>
      t.query<{ member_id: string; amount_paise: string }>(
        `select member_id, amount_paise from v_meal_shares where meal_id = $1
         order by amount_paise desc`,
        [row.create_meal],
      ),
    );

    expect(shares.map((s) => Number(s.amount_paise))).toEqual([5450, 4650, 4650]);
  });

  it("records the original sentence for auditing", async () => {
    const meal = await t.asAdmin(() =>
      t.one<{ raw_input: string }>(
        `select raw_input from meals where meal_date = '2026-08-12' limit 1`,
      ),
    );
    expect(meal.raw_input).toContain("13 roti");
  });

  it("leaves nothing behind when the shares do not balance", async () => {
    // Atomicity is the reason this is an RPC at all: three separate PostgREST
    // inserts would commit the meal, then fail on the shares, leaving a
    // half-written entry in the ledger.
    await expect(
      t.asUser(f.users.hakkan, () =>
        t.query(`select create_meal($1, $2::jsonb)`, [
          f.householdId,
          JSON.stringify(mealPayload("2026-08-18", { rotiShareHakkan: 3999 })),
        ]),
      ),
    ).rejects.toThrow(/shares sum to/);

    const orphans = await t.asAdmin(() =>
      t.query(`select id from meals where meal_date = '2026-08-18'`),
    );
    expect(orphans).toEqual([]);
  });

  it("writes an audit row tagged with where the entry came from", async () => {
    const rows = await t.asAdmin(() =>
      t.query<{ action: string; source: string }>(
        `select action, source from audit_log
         where action = 'create_meal' and household_id = $1`,
        [f.householdId],
      ),
    );
    expect(rows.length).toBeGreaterThan(0);
    expect(rows[0]?.source).toBe("ui");
  });
});

describe("void_meal", () => {
  it("voids with a reason and leaves an audit trail", async () => {
    const created = await t.asUser(f.users.hakkan, () =>
      t.one<{ create_meal: string }>(`select create_meal($1, $2::jsonb) as create_meal`, [
        f.householdId,
        JSON.stringify(mealPayload("2026-08-19")),
      ]),
    );

    await t.asUser(f.users.hakkan, () =>
      t.query(`select void_meal($1, 'ordered twice')`, [created.create_meal]),
    );

    const meal = await t.asAdmin(() =>
      t.one<{ status: string }>(`select status from meals where id = $1`, [created.create_meal]),
    );
    expect(meal.status).toBe("void");

    const audit = await t.asAdmin(() =>
      t.query(`select id from audit_log where action = 'void_meal' and entity_id = $1`, [
        created.create_meal,
      ]),
    );
    expect(audit).toHaveLength(1);

    // The shares stop counting the moment it is voided.
    const shares = await t.asAdmin(() =>
      t.query(`select * from v_meal_shares where meal_id = $1`, [created.create_meal]),
    );
    expect(shares).toEqual([]);
  });

  it("refuses to void without a reason", async () => {
    const created = await t.asUser(f.users.hakkan, () =>
      t.one<{ create_meal: string }>(`select create_meal($1, $2::jsonb) as create_meal`, [
        f.householdId,
        JSON.stringify(mealPayload("2026-08-22")),
      ]),
    );
    await expect(
      t.asUser(f.users.hakkan, () => t.query(`select void_meal($1, '  ')`, [created.create_meal])),
    ).rejects.toThrow(/requires a reason/);
  });
});

describe("create_bill", () => {
  it("stores the weight alongside each share, so the statement can explain itself", async () => {
    const payload = {
      category: "electricity",
      label: "August electricity",
      period_start: "2026-08-01",
      period_end: "2026-08-31",
      total_paise: 312_000,
      paid_by_member_id: f.members.hakkan,
      split_rule: "by_present_days",
      shares: [
        { member_id: f.members.hakkan, weight: 31, amount_paise: 124_000 },
        { member_id: f.members.jj, weight: 31, amount_paise: 124_000 },
        { member_id: f.members.suman, weight: 16, amount_paise: 64_000 },
      ],
    };

    const created = await t.asUser(f.users.hakkan, () =>
      t.one<{ create_bill: string }>(`select create_bill($1, $2::jsonb) as create_bill`, [
        f.householdId,
        JSON.stringify(payload),
      ]),
    );

    const shares = await t.asAdmin(() =>
      t.query<{ weight: string; amount_paise: string }>(
        `select weight, amount_paise from bill_shares where bill_id = $1 order by amount_paise desc`,
        [created.create_bill],
      ),
    );
    expect(shares.map((s) => Number(s.weight))).toEqual([31, 31, 16]);
    expect(shares.reduce((a, s) => a + Number(s.amount_paise), 0)).toBe(312_000);
  });

  it("rolls back a bill whose shares do not cover the total", async () => {
    await expect(
      t.asUser(f.users.hakkan, () =>
        t.query(`select create_bill($1, $2::jsonb)`, [
          f.householdId,
          JSON.stringify({
            category: "wifi",
            label: "Bad wifi",
            period_start: "2026-08-01",
            period_end: "2026-08-31",
            total_paise: 90_000,
            split_rule: "equal",
            shares: [{ member_id: f.members.hakkan, weight: 1, amount_paise: 45_000 }],
          }),
        ]),
      ),
    ).rejects.toThrow(/shares sum to/);

    const orphans = await t.asAdmin(() =>
      t.query(`select id from bills where label = 'Bad wifi'`),
    );
    expect(orphans).toEqual([]);
  });
});

describe("apply_pending_action", () => {
  async function stageAction(key: string, date: string): Promise<string> {
    return t.asUser(f.users.hakkan, async () => {
      const row = await t.one<{ id: string }>(
        `insert into pending_actions
           (household_id, created_by, raw_input, tool_name, parsed_payload, preview, idempotency_key)
         values ($1, $2, $3, 'log_vendor_meal', '{}'::jsonb, $4::jsonb, $5)
         returning id`,
        [
          f.householdId,
          f.users.hakkan,
          "aaj raat Paripati se 13 roti",
          JSON.stringify({ payload: mealPayload(date) }),
          key,
        ],
      );
      return row.id;
    });
  }

  /**
   * Regression: the sentence must survive Confirm.
   *
   * `apply_pending_action` hands `preview -> 'payload'` to create_meal, and
   * create_meal reads `raw_input` from *that object*. Staging code once set
   * raw_input only at the preview's top level, which looked correct, applied
   * cleanly, and silently wrote a null -- throwing away the one thing you need
   * to work out why a draft came out wrong.
   */
  it("persists raw_input only when it is inside preview.payload", async () => {
    const withSentence = await t.asUser(f.users.hakkan, async () => {
      const row = await t.one<{ id: string }>(
        `insert into pending_actions
           (household_id, created_by, raw_input, tool_name, parsed_payload, preview, idempotency_key)
         values ($1, $2, $3, 'log_vendor_meal', '{}'::jsonb, $4::jsonb, $5)
         returning id`,
        [
          f.householdId,
          f.users.hakkan,
          "aaj raat Paripati se 13 roti",
          JSON.stringify({
            // Alongside the payload -- where it does NOT reach the RPC.
            raw_input: "top level, ignored by create_meal",
            payload: { ...mealPayload("2026-08-31"), raw_input: "aaj raat 13 roti" },
          }),
          "idem-raw",
        ],
      );
      return row.id;
    });

    const applied = await t.asUser(f.users.hakkan, () =>
      t.one<{ id: string }>(`select apply_pending_action($1) as id`, [withSentence]),
    );

    const meal = await t.asAdmin(() =>
      t.one<{ raw_input: string | null }>(`select raw_input from meals where id = $1`, [
        applied.id,
      ]),
    );
    expect(meal.raw_input).toBe("aaj raat 13 roti");
  });

  it("applies a draft and marks it applied", async () => {
    const actionId = await stageAction("idem-1", "2026-08-23");

    const applied = await t.asUser(f.users.hakkan, () =>
      t.one<{ apply_pending_action: string }>(
        `select apply_pending_action($1) as apply_pending_action`,
        [actionId],
      ),
    );

    const action = await t.asAdmin(() =>
      t.one<{ status: string; applied_entity_type: string; applied_entity_id: string }>(
        `select status, applied_entity_type, applied_entity_id from pending_actions where id = $1`,
        [actionId],
      ),
    );

    expect(action.status).toBe("applied");
    expect(action.applied_entity_type).toBe("meal");
    expect(action.applied_entity_id).toBe(applied.apply_pending_action);
  });

  it("is a no-op the second time, returning the same entity", async () => {
    // A double-tapped Confirm must not produce two dinners.
    const actionId = await stageAction("idem-2", "2026-08-24");

    const first = await t.asUser(f.users.hakkan, () =>
      t.one<{ id: string }>(`select apply_pending_action($1) as id`, [actionId]),
    );
    const second = await t.asUser(f.users.hakkan, () =>
      t.one<{ id: string }>(`select apply_pending_action($1) as id`, [actionId]),
    );

    expect(second.id).toBe(first.id);

    const meals = await t.asAdmin(() =>
      t.query(`select id from meals where meal_date = '2026-08-24' and status = 'confirmed'`),
    );
    expect(meals).toHaveLength(1);
  });

  it("refuses duplicate idempotency keys at the source", async () => {
    await stageAction("idem-3", "2026-08-26");
    await expect(stageAction("idem-3", "2026-08-27")).rejects.toThrow(
      /idempotency_key|duplicate key/i,
    );
  });

  it("marks the entry AI-sourced in the audit log", async () => {
    const actionId = await stageAction("idem-4", "2026-08-28");
    const applied = await t.asUser(f.users.hakkan, () =>
      t.one<{ id: string }>(`select apply_pending_action($1) as id`, [actionId]),
    );

    const audit = await t.asAdmin(() =>
      t.one<{ source: string }>(
        `select source from audit_log where action = 'create_meal' and entity_id = $1`,
        [applied.id],
      ),
    );
    // A human still pressed Confirm, but the entry originated in a parsed
    // utterance and the trail says so.
    expect(audit.source).toBe("ai");
  });

  it("will not apply an expired draft", async () => {
    const actionId = await stageAction("idem-5", "2026-08-29");
    await t.asAdmin(() =>
      t.query(`update pending_actions set expires_at = now() - interval '1 hour' where id = $1`, [
        actionId,
      ]),
    );

    await expect(
      t.asUser(f.users.hakkan, () => t.query(`select apply_pending_action($1)`, [actionId])),
    ).rejects.toThrow(/expired/);

    // The rejection rolls its own transaction back, so the row is still
    // `pending` -- the cron is the only thing that moves it to `expired`.
    const action = await t.asAdmin(() =>
      t.one<{ status: string }>(`select status from pending_actions where id = $1`, [actionId]),
    );
    expect(action.status).toBe("pending");
  });

  it("expires stale drafts in bulk, for the daily cron", async () => {
    await stageAction("idem-6", "2026-08-30");
    await t.asAdmin(() =>
      t.query(`update pending_actions set expires_at = now() - interval '2 days'
               where status = 'pending'`),
    );

    const result = await t.asAdmin(() =>
      t.one<{ expire_stale_pending_actions: number }>(
        `select expire_stale_pending_actions() as expire_stale_pending_actions`,
      ),
    );
    expect(Number(result.expire_stale_pending_actions)).toBeGreaterThan(0);

    const stillPending = await t.asAdmin(() =>
      t.query(`select id from pending_actions where status = 'pending'`),
    );
    expect(stillPending).toEqual([]);
  });
});
