import { readFile, readdir } from "node:fs/promises";
import path from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { btree_gist } from "@electric-sql/pglite/contrib/btree_gist";

/**
 * Runs the real migrations against a real Postgres.
 *
 * PGlite is Postgres compiled to WebAssembly, so these tests execute the exact
 * SQL in `supabase/migrations/` -- the triggers, the exclusion constraint, the
 * generated columns, the policies -- rather than a hand-written imitation of
 * it. Constraints only count if something has actually tried to violate them.
 *
 * Two things Supabase provides that PGlite does not, stubbed below:
 *
 *   auth.users  -- a real table in hosted Supabase; here, a plain table with
 *                  the columns the `handle_new_user` trigger reads.
 *   auth.uid()  -- normally derived from the request JWT; here, read from a
 *                  session GUC that `signIn()` sets.
 *
 * The stubs are deliberately thin. Everything the app relies on -- the policy
 * predicates, the helper functions, the lock triggers -- is the production SQL.
 */

const MIGRATIONS_DIR = path.join(process.cwd(), "supabase", "migrations");

/** Minimal stand-in for the parts of Supabase's `auth` schema the schema touches. */
const AUTH_STUB = `
  create schema if not exists auth;

  create table auth.users (
    id                  uuid primary key default gen_random_uuid(),
    email               text,
    raw_user_meta_data  jsonb not null default '{}'::jsonb,
    created_at          timestamptz not null default now()
  );

  -- In hosted Supabase this reads the request JWT. Here it reads a session
  -- setting, so a test can act as a specific signed-in user.
  create function auth.uid() returns uuid
  language sql stable as $fn$
    select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid;
  $fn$;

  -- Supabase's roles. RLS policies are written "to authenticated", so the role
  -- has to exist for the policies to be creatable.
  do $do$
  begin
    if not exists (select 1 from pg_roles where rolname = 'authenticated') then
      create role authenticated;
    end if;
    if not exists (select 1 from pg_roles where rolname = 'anon') then
      create role anon;
    end if;
    if not exists (select 1 from pg_roles where rolname = 'service_role') then
      create role service_role;
    end if;
  end
  $do$;
`;

export type TestDb = {
  readonly db: PGlite;
  /** Act as this auth user for subsequent statements. `null` signs out. */
  signIn(userId: string | null): Promise<void>;
  /** Run as the table owner, bypassing RLS -- for arranging fixtures. */
  asAdmin<T>(fn: () => Promise<T>): Promise<T>;
  /** Run with RLS enforced as `authenticated`, the way the app connects. */
  asUser<T>(userId: string, fn: () => Promise<T>): Promise<T>;
  query<T = Record<string, unknown>>(sql: string, params?: unknown[]): Promise<T[]>;
  one<T = Record<string, unknown>>(sql: string, params?: unknown[]): Promise<T>;
  close(): Promise<void>;
};

export async function migrationFiles(): Promise<string[]> {
  const entries = await readdir(MIGRATIONS_DIR);
  return entries.filter((f) => f.endsWith(".sql")).sort();
}

/** A fresh in-memory database with every migration applied, in order. */
export async function createTestDb(): Promise<TestDb> {
  const db = await PGlite.create({ extensions: { btree_gist } });

  await db.exec(AUTH_STUB);

  for (const file of await migrationFiles()) {
    const sql = await readFile(path.join(MIGRATIONS_DIR, file), "utf8");
    try {
      await db.exec(sql);
    } catch (error) {
      throw new Error(
        `migration ${file} failed: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
  }

  // Supabase configures default privileges so that anything created in `public`
  // is granted to anon/authenticated/service_role. Migrations therefore never
  // write GRANTs, and the harness has to reproduce that here or every policy
  // test would fail on "permission denied" before RLS was ever consulted.
  await db.exec(`
    grant usage on schema public to authenticated, anon;
    -- Hosted Supabase lets authenticated call auth.uid(); without this, any
    -- security-invoker function that reads the current user fails before it
    -- reaches the logic under test.
    grant usage on schema auth to authenticated, anon;
    grant execute on function auth.uid() to authenticated, anon;
    grant all on all tables in schema public to authenticated;
    grant all on all sequences in schema public to authenticated;
    grant execute on all functions in schema public to authenticated;
  `);

  const signIn = async (userId: string | null): Promise<void> => {
    await db.query("select set_config('request.jwt.claim.sub', $1, false)", [userId ?? ""]);
  };

  const query = async <T>(sql: string, params: unknown[] = []): Promise<T[]> => {
    const result = await db.query<T>(sql, params);
    return result.rows;
  };

  return {
    db,
    signIn,
    query,

    async one<T>(sql: string, params: unknown[] = []): Promise<T> {
      const rows = await query<T>(sql, params);
      const first = rows[0];
      if (first === undefined) throw new Error(`expected a row, got none:\n${sql}`);
      return first;
    },

    async asAdmin<T>(fn: () => Promise<T>): Promise<T> {
      await db.exec("reset role");
      return fn();
    },

    async asUser<T>(userId: string, fn: () => Promise<T>): Promise<T> {
      await signIn(userId);
      await db.exec("set role authenticated");
      try {
        return await fn();
      } finally {
        await db.exec("reset role");
      }
    },

    async close(): Promise<void> {
      await db.close();
    },
  };
}

/**
 * A household with the three flatmates from the brief, a vendor, and a menu.
 * Returns the ids tests need, so no test has to know the fixture SQL.
 */
export type Fixture = {
  readonly householdId: string;
  readonly users: Record<"hakkan" | "suman" | "jj", string>;
  readonly members: Record<"hakkan" | "suman" | "jj", string>;
  readonly vendorId: string;
  readonly items: Record<"roti" | "chana" | "vegRice", string>;
};

export async function seedFixture(t: TestDb): Promise<Fixture> {
  return t.asAdmin(async () => {
    const users: Record<string, string> = {};
    for (const [key, name] of [
      ["hakkan", "Hakkan"],
      ["suman", "Suman"],
      ["jj", "JJ"],
    ] as const) {
      const row = await t.one<{ id: string }>(
        `insert into auth.users (email, raw_user_meta_data)
         values ($1, jsonb_build_object('full_name', $2::text))
         returning id`,
        [`${key}@example.com`, name],
      );
      users[key] = row.id;
    }

    const household = await t.one<{ id: string }>(
      `insert into households (name) values ('Flat 3B') returning id`,
    );

    const members: Record<string, string> = {};
    for (const [key, name, role] of [
      ["hakkan", "Hakkan", "admin"],
      ["suman", "Suman", "member"],
      ["jj", "JJ", "member"],
    ] as const) {
      const row = await t.one<{ id: string }>(
        `insert into members (household_id, profile_id, display_name, is_resident, role, joined_on)
         values ($1, $2, $3, true, $4, '2024-01-01')
         returning id`,
        [household.id, users[key] as string, name, role],
      );
      members[key] = row.id;
    }

    const vendor = await t.one<{ id: string }>(
      `insert into vendors (household_id, name, phone)
       values ($1, 'Paripati', '9800000000') returning id`,
      [household.id],
    );

    const items: Record<string, string> = {};
    for (const [key, name, unit, fractional, price, aliases] of [
      ["roti", "roti", "piece", false, 800, ["rooti", "ruti", "chapati"]],
      ["chana", "chana", "plate", true, 2900, ["chola", "chhole"]],
      ["vegRice", "veg rice", "plate", true, 4500, ["veg-rice", "sabzi rice"]],
    ] as const) {
      const item = await t.one<{ id: string }>(
        `insert into menu_items (household_id, vendor_id, name, unit_label, allows_fractional, aliases)
         values ($1, $2, $3, $4, $5, $6::text[]) returning id`,
        [household.id, vendor.id, name, unit, fractional, aliases as unknown as string[]],
      );
      items[key] = item.id;
      await t.query(
        `insert into menu_prices (menu_item_id, unit_price_paise, effective_from)
         values ($1, $2, '2024-01-01')`,
        [item.id, price],
      );
    }

    return {
      householdId: household.id,
      users: users as Fixture["users"],
      members: members as Fixture["members"],
      vendorId: vendor.id,
      items: items as Fixture["items"],
    };
  });
}
