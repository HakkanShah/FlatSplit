import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createTestDb, seedFixture, type Fixture, type TestDb } from "./test-harness";

/**
 * RLS, the month lock, and voiding -- the acceptance criteria from the brief
 * that are enforced in the database rather than in application code.
 */

let t: TestDb;
let f: Fixture;
/** A second household, to prove the tenant boundary actually holds. */
let outsider: { userId: string; householdId: string; memberId: string };

beforeAll(async () => {
  t = await createTestDb();
  f = await seedFixture(t);

  outsider = await t.asAdmin(async () => {
    const user = await t.one<{ id: string }>(
      `insert into auth.users (email, raw_user_meta_data)
       values ('nosy@example.com', jsonb_build_object('full_name', 'Nosy'::text))
       returning id`,
    );
    const household = await t.one<{ id: string }>(
      `insert into households (name) values ('Other Flat') returning id`,
    );
    const member = await t.one<{ id: string }>(
      `insert into members (household_id, profile_id, display_name, role, joined_on)
       values ($1, $2, 'Nosy', 'admin', '2024-01-01') returning id`,
      [household.id, user.id],
    );
    return { userId: user.id, householdId: household.id, memberId: member.id };
  });
}, 120_000);

afterAll(async () => {
  await t?.close();
});

async function insertSimpleMeal(date: string, paidBy?: string): Promise<string> {
  return t.asAdmin(async () => {
    await t.query("begin");
    try {
      const meal = await t.one<{ id: string }>(
        `insert into meals (household_id, meal_date, meal_type, source, vendor_id, total_paise, paid_by_member_id)
         values ($1, $2, 'dinner', 'vendor', $3, 2400, $4) returning id`,
        [f.householdId, date, f.vendorId, paidBy ?? null],
      );
      const line = await t.one<{ id: string }>(
        `insert into meal_line_items (meal_id, menu_item_id, description, quantity, unit_price_paise, line_total_paise)
         values ($1, $2, 'roti', 3, 800, 2400) returning id`,
        [meal.id, f.items.roti],
      );
      for (const [memberId, qty] of [
        [f.members.hakkan, 1],
        [f.members.suman, 1],
        [f.members.jj, 1],
      ] as const) {
        await t.query(
          `insert into meal_line_shares (line_item_id, member_id, quantity, amount_paise)
           values ($1, $2, $3, 800)`,
          [line.id, memberId, qty],
        );
      }
      await t.query("commit");
      return meal.id;
    } catch (error) {
      await t.query("rollback");
      throw error;
    }
  });
}

describe("row level security", () => {
  it("lets a member read their own household", async () => {
    const rows = await t.asUser(f.users.suman, () =>
      t.query(`select id from households where id = $1`, [f.householdId]),
    );
    expect(rows).toHaveLength(1);
  });

  it("hides another household entirely", async () => {
    // Not an error -- RLS filters rows, it does not raise. The row simply is
    // not there, which is the behaviour the app should be written against.
    const rows = await t.asUser(outsider.userId, () =>
      t.query(`select id from households where id = $1`, [f.householdId]),
    );
    expect(rows).toEqual([]);
  });

  it("hides another household's meals, line items and shares", async () => {
    await insertSimpleMeal("2026-08-02");

    const meals = await t.asUser(outsider.userId, () =>
      t.query(`select id from meals where household_id = $1`, [f.householdId]),
    );
    const shares = await t.asUser(outsider.userId, () =>
      t.query(`select id from meal_line_shares`),
    );
    const items = await t.asUser(outsider.userId, () => t.query(`select id from meal_line_items`));

    expect(meals).toEqual([]);
    expect(shares).toEqual([]);
    expect(items).toEqual([]);
  });

  it("hides another household's food totals through the views", async () => {
    // Views are the easiest place to leak across tenants, because a view
    // without security_invoker runs as its definer.
    const rows = await t.asUser(outsider.userId, () =>
      t.query(`select * from v_member_month_food`),
    );
    expect(rows).toEqual([]);
  });

  it("refuses to write into another household", async () => {
    await expect(
      t.asUser(outsider.userId, () =>
        t.query(
          `insert into meals (household_id, meal_date, meal_type, source, vendor_id, total_paise)
           values ($1, '2026-08-03', 'lunch', 'vendor', $2, 0)`,
          [f.householdId, f.vendorId],
        ),
      ),
    ).rejects.toThrow(/row-level security/i);
  });

  it("lets any member add a guest, but only an admin deactivate a member", async () => {
    // Adding a guest happens mid-dinner from the confirm sheet; gating it on
    // admin would stall an entry at the moment it is most wanted.
    await t.asUser(f.users.suman, () =>
      t.query(
        `insert into members (household_id, display_name, is_resident, joined_on, left_on)
         values ($1, 'Visiting friend', false, '2026-08-05', '2026-08-08')`,
        [f.householdId],
      ),
    );

    const guest = await t.asAdmin(() =>
      t.one<{ id: string }>(`select id from members where display_name = 'Visiting friend'`),
    );

    // Suman is a plain member; deactivation is destructive and admin-only.
    await expect(
      t.asUser(f.users.suman, () =>
        t.query(`update members set is_active = false where id = $1`, [guest.id]),
      ),
    ).rejects.toThrow(/row-level security/i);

    await t.asUser(f.users.hakkan, () =>
      t.query(`update members set is_active = false where id = $1`, [guest.id]),
    );
    const after = await t.asAdmin(() =>
      t.one<{ is_active: boolean }>(`select is_active from members where id = $1`, [guest.id]),
    );
    expect(after.is_active).toBe(false);
  });

  it("gates voiding on admin", async () => {
    const mealId = await insertSimpleMeal("2026-08-04");

    await expect(
      t.asUser(f.users.suman, () =>
        t.query(`update meals set status = 'void', void_reason = 'oops' where id = $1`, [mealId]),
      ),
    ).rejects.toThrow(/row-level security/i);

    await t.asUser(f.users.hakkan, () =>
      t.query(`update meals set status = 'void', void_reason = 'double entry' where id = $1`, [
        mealId,
      ]),
    );
  });

  it("keeps the audit log append-only", async () => {
    await t.asAdmin(() =>
      t.query(
        `insert into audit_log (household_id, action, entity_type, source)
         values ($1, 'test', 'meal', 'system')`,
        [f.householdId],
      ),
    );

    // The rules in migration 0006 make these silent no-ops rather than errors.
    await t.asAdmin(() => t.query(`update audit_log set action = 'tampered'`));
    await t.asAdmin(() => t.query(`delete from audit_log`));

    const rows = await t.asAdmin(() =>
      t.query<{ action: string }>(`select action from audit_log where action = 'test'`),
    );
    expect(rows).toHaveLength(1);
  });
});

describe("voiding reverses a meal exactly", () => {
  it("returns balances to their prior values", async () => {
    const before = await t.asAdmin(() =>
      t.query<{ member_id: string; net_paise: string }>(
        `select member_id, net_paise from v_member_balances
         where household_id = $1 order by member_id`,
        [f.householdId],
      ),
    );

    const mealId = await insertSimpleMeal("2026-08-20", f.members.hakkan);

    const during = await t.asAdmin(() =>
      t.query<{ member_id: string; net_paise: string }>(
        `select member_id, net_paise from v_member_balances
         where household_id = $1 order by member_id`,
        [f.householdId],
      ),
    );
    expect(during).not.toEqual(before);

    await t.asUser(f.users.hakkan, () =>
      t.query(`update meals set status = 'void', void_reason = 'ordered twice' where id = $1`, [
        mealId,
      ]),
    );

    const after = await t.asAdmin(() =>
      t.query<{ member_id: string; net_paise: string }>(
        `select member_id, net_paise from v_member_balances
         where household_id = $1 order by member_id`,
        [f.householdId],
      ),
    );

    // Exactly, to the paise -- not approximately.
    expect(after).toEqual(before);

    // And the rows are still there: voided, not deleted.
    const meal = await t.asAdmin(() =>
      t.one<{ status: string; void_reason: string }>(
        `select status, void_reason from meals where id = $1`,
        [mealId],
      ),
    );
    expect(meal.status).toBe("void");
    expect(meal.void_reason).toBe("ordered twice");
  });

  it("requires a reason to void", async () => {
    const mealId = await insertSimpleMeal("2026-08-21");
    await expect(
      t.asUser(f.users.hakkan, () =>
        t.query(`update meals set status = 'void' where id = $1`, [mealId]),
      ),
    ).rejects.toThrow(/meals_void_has_reason/);
  });
});

describe("the month lock", () => {
  const JULY = "2026-07-01";

  beforeAll(async () => {
    // A July meal to lock around.
    await t.asAdmin(async () => {
      await t.query("begin");
      const meal = await t.one<{ id: string }>(
        `insert into meals (household_id, meal_date, meal_type, source, vendor_id, total_paise)
         values ($1, '2026-07-15', 'dinner', 'vendor', $2, 800) returning id`,
        [f.householdId, f.vendorId],
      );
      const line = await t.one<{ id: string }>(
        `insert into meal_line_items (meal_id, menu_item_id, description, quantity, unit_price_paise, line_total_paise)
         values ($1, $2, 'roti', 1, 800, 800) returning id`,
        [meal.id, f.items.roti],
      );
      await t.query(
        `insert into meal_line_shares (line_item_id, member_id, quantity, amount_paise)
         values ($1, $2, 1, 800)`,
        [line.id, f.members.hakkan],
      );
      await t.query("commit");
    });

    await t.asUser(f.users.hakkan, () =>
      t.query(`select lock_month($1, $2, '{"generated":"test"}'::jsonb)`, [f.householdId, JULY]),
    );
  });

  it("reports the month as locked", async () => {
    const row = await t.asAdmin(() =>
      t.one<{ locked: boolean }>(`select is_month_locked($1, '2026-07-20') as locked`, [
        f.householdId,
      ]),
    );
    expect(row.locked).toBe(true);
  });

  it("rejects a new meal in the locked month", async () => {
    await expect(
      t.asUser(f.users.suman, () =>
        t.query(
          `insert into meals (household_id, meal_date, meal_type, source, vendor_id, total_paise)
           values ($1, '2026-07-20', 'lunch', 'vendor', $2, 0)`,
          [f.householdId, f.vendorId],
        ),
      ),
    ).rejects.toThrow(/July 2026 is locked/);
  });

  it("rejects edits to existing entries in the locked month", async () => {
    await expect(
      t.asUser(f.users.hakkan, () =>
        t.query(`update meals set note = 'edited' where meal_date = '2026-07-15'`),
      ),
    ).rejects.toThrow(/July 2026 is locked/);
  });

  it("rejects a bill, a payment and an absence in the locked month", async () => {
    await expect(
      t.asUser(f.users.suman, () =>
        t.query(
          `insert into bills (household_id, category, label, period_start, period_end, total_paise, split_rule)
           values ($1, 'wifi', 'July wifi', '2026-07-01', '2026-07-31', 90000, 'by_present_days')`,
          [f.householdId],
        ),
      ),
    ).rejects.toThrow(/July 2026 is locked/);

    await expect(
      t.asUser(f.users.suman, () =>
        t.query(
          `insert into payments (household_id, from_member_id, to_member_id, amount_paise, paid_on)
           values ($1, $2, $3, 50000, '2026-07-10')`,
          [f.householdId, f.members.suman, f.members.hakkan],
        ),
      ),
    ).rejects.toThrow(/July 2026 is locked/);

    await expect(
      t.asUser(f.users.suman, () =>
        t.query(
          `insert into absences (household_id, member_id, start_date, end_date)
           values ($1, $2, '2026-07-05', '2026-07-09')`,
          [f.householdId, f.members.suman],
        ),
      ),
    ).rejects.toThrow(/July 2026 is locked/);
  });

  it("rejects a bill that merely overlaps the locked month", async () => {
    // Spanning June-July still restates July, so both ends are checked.
    await expect(
      t.asUser(f.users.suman, () =>
        t.query(
          `insert into bills (household_id, category, label, period_start, period_end, total_paise, split_rule)
           values ($1, 'electricity', 'Jun-Jul', '2026-06-15', '2026-07-14', 100000, 'by_present_days')`,
          [f.householdId],
        ),
      ),
    ).rejects.toThrow(/July 2026 is locked/);
  });

  it("still allows writes in an open month", async () => {
    await expect(insertSimpleMeal("2026-08-25")).resolves.toBeTruthy();
  });

  it("bounces a superuser too -- there is no path around the trigger", async () => {
    // The acceptance criterion is "every write path", including a direct
    // statement from the SQL editor, so the guard lives in a trigger rather
    // than in a policy or a server action.
    await expect(
      t.asAdmin(() =>
        t.query(
          `insert into meals (household_id, meal_date, meal_type, source, vendor_id, total_paise)
           values ($1, '2026-07-22', 'lunch', 'vendor', $2, 0)`,
          [f.householdId, f.vendorId],
        ),
      ),
    ).rejects.toThrow(/July 2026 is locked/);
  });

  it("lets only an admin unlock, and requires a reason", async () => {
    await expect(
      t.asUser(f.users.suman, () =>
        t.query(`select unlock_month($1, $2, 'let me in')`, [f.householdId, JULY]),
      ),
    ).rejects.toThrow(/only an admin can unlock/);

    await expect(
      t.asUser(f.users.hakkan, () =>
        t.query(`select unlock_month($1, $2, '')`, [f.householdId, JULY]),
      ),
    ).rejects.toThrow(/requires a reason/);

    await t.asUser(f.users.hakkan, () =>
      t.query(`select unlock_month($1, $2, 'missed a dinner')`, [f.householdId, JULY]),
    );

    // Writes flow again, and the unlock left an audit row.
    await t.asUser(f.users.suman, () =>
      t.query(
        `insert into meals (household_id, meal_date, meal_type, source, vendor_id, total_paise)
         values ($1, '2026-07-23', 'lunch', 'vendor', $2, 0)`,
        [f.householdId, f.vendorId],
      ),
    );

    const audit = await t.asAdmin(() =>
      t.query<{ action: string }>(
        `select action from audit_log where action = 'unlock_month' and household_id = $1`,
        [f.householdId],
      ),
    );
    expect(audit).toHaveLength(1);
  });

  it("lets only an admin lock", async () => {
    await expect(
      t.asUser(f.users.suman, () =>
        t.query(`select lock_month($1, $2, '{}'::jsonb)`, [f.householdId, JULY]),
      ),
    ).rejects.toThrow(/only an admin can lock/);
  });
});

describe("onboarding", () => {
  it("creates a household with the creator as its first admin", async () => {
    const userId = await t.asAdmin(async () => {
      const u = await t.one<{ id: string }>(
        `insert into auth.users (email, raw_user_meta_data)
         values ('newbie@example.com', jsonb_build_object('full_name', 'Newbie'::text))
         returning id`,
      );
      return u.id;
    });

    const created = await t.asUser(userId, () =>
      t.one<{ create_household: string }>(`select create_household('Flat 9C', 'Newbie')`),
    );
    expect(created.create_household).toBeTruthy();

    // And they can immediately see it -- the chicken-and-egg problem the
    // security definer function exists to solve.
    const visible = await t.asUser(userId, () =>
      t.query<{ name: string }>(`select name from households where name = 'Flat 9C'`),
    );
    expect(visible).toHaveLength(1);
  });

  it("joins an existing household by invite code", async () => {
    const { userId, code } = await t.asAdmin(async () => {
      const u = await t.one<{ id: string }>(
        `insert into auth.users (email, raw_user_meta_data)
         values ('joiner@example.com', jsonb_build_object('full_name', 'Joiner'::text))
         returning id`,
      );
      const h = await t.one<{ invite_code: string }>(
        `select invite_code from households where id = $1`,
        [f.householdId],
      );
      return { userId: u.id, code: h.invite_code };
    });

    await t.asUser(userId, () => t.query(`select join_household($1, 'Joiner')`, [code]));

    const rows = await t.asUser(userId, () =>
      t.query(`select id from households where id = $1`, [f.householdId]),
    );
    expect(rows).toHaveLength(1);
  });

  it("rejects a bad invite code", async () => {
    const userId = await t.asAdmin(async () => {
      const u = await t.one<{ id: string }>(
        `insert into auth.users (email) values ('wrong@example.com') returning id`,
      );
      return u.id;
    });
    await expect(
      t.asUser(userId, () => t.query(`select join_household('NOPE1234', 'Wrong')`)),
    ).rejects.toThrow(/no household matches/);
  });
});

describe("append-only tables carry no foreign keys", () => {
  /**
   * Regression cover for a bug found only by probing the deployed database.
   *
   * `audit_log` and `assistant_messages` are append-only, enforced with
   * `do instead nothing` rules. A foreign key with a referential *action*
   * (`on delete set null`, `on delete cascade`) implements that action as an
   * ordinary UPDATE or DELETE against the referencing table -- which the rule
   * swallows, so Postgres sees the row it asked to change was not changed and
   * aborts the whole delete.
   *
   * The visible symptom was that deleting a user account was impossible, with
   * an error naming an internal referential-integrity query.
   */
  it("declares no FK constraints on the append-only tables", async () => {
    const rows = await t.asAdmin(() =>
      t.query<{ table_name: string; constraint_name: string }>(
        `select rel.relname as table_name, con.conname as constraint_name
         from pg_constraint con
         join pg_class rel on rel.oid = con.conrelid
         join pg_namespace n on n.oid = rel.relnamespace
         where n.nspname = 'public'
           and con.contype = 'f'
           and rel.relname in ('audit_log', 'assistant_messages')
         order by rel.relname, con.conname`,
      ),
    );
    expect(rows).toEqual([]);
  });

  it("lets a profile be deleted while its audit rows survive", async () => {
    const { userId, householdId } = await t.asAdmin(async () => {
      const u = await t.one<{ id: string }>(
        `insert into auth.users (email) values ('leaving@example.com') returning id`,
      );
      const h = await t.one<{ id: string }>(
        `insert into households (name) values ('Departing flat') returning id`,
      );
      await t.query(
        `insert into audit_log (household_id, actor_profile_id, action, entity_type, source)
         values ($1, $2, 'create_meal', 'meal', 'ui')`,
        [h.id, u.id],
      );
      return { userId: u.id, householdId: h.id };
    });

    // The whole point: this must not throw.
    await t.asAdmin(() => t.query(`delete from auth.users where id = $1`, [userId]));

    const surviving = await t.asAdmin(() =>
      t.query<{ actor_profile_id: string }>(
        `select actor_profile_id from audit_log where household_id = $1`,
        [householdId],
      ),
    );

    // "Hakkan voided this meal" stays true after Hakkan deletes his account.
    expect(surviving).toHaveLength(1);
    expect(surviving[0]?.actor_profile_id).toBe(userId);
  });

  it("keeps the append-only rules themselves intact", async () => {
    const rows = await t.asAdmin(() =>
      t.query<{ tablename: string; rulename: string }>(
        `select tablename, rulename from pg_rules
         where schemaname = 'public'
           and tablename in ('audit_log', 'assistant_messages')
         order by tablename, rulename`,
      ),
    );
    expect(rows.map((r) => `${r.tablename}.${r.rulename}`)).toEqual([
      "assistant_messages.assistant_messages_no_delete",
      "assistant_messages.assistant_messages_no_update",
      "audit_log.audit_log_no_delete",
      "audit_log.audit_log_no_update",
    ]);
  });
});
