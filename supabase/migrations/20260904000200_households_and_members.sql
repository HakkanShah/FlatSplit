-- ============================================================================
-- FlatSplit 0002 -- households, profiles, members, absences
--
-- Multi-tenant from day one even though there is exactly one household today.
-- Every downstream table carries `household_id` so that RLS is a single
-- predicate everywhere, and so the day a second flat appears is a data change
-- rather than a migration of the whole schema.
-- ============================================================================

create table households (
  id          uuid primary key default gen_random_uuid(),
  name        text not null check (length(btrim(name)) between 1 and 80),
  timezone    text not null default 'Asia/Kolkata',
  currency    text not null default 'INR',
  -- Short code a flatmate types once to join. Not a secret worth protecting
  -- with anything stronger -- the blast radius is one shared grocery ledger --
  -- but random enough not to be guessable by walking the space.
  --
  -- Derived from gen_random_uuid() rather than pgcrypto's gen_random_bytes so
  -- the schema depends only on built-ins: Supabase installs pgcrypto into the
  -- `extensions` schema, which is not where a portable migration can assume it.
  invite_code text not null unique
                default upper(substring(replace(gen_random_uuid()::text, '-', '') from 1 for 8)),
  created_at  timestamptz not null default now()
);

-- Mirrors auth.users. Supabase does not let application code read auth.users
-- directly, so anything the UI needs (a display name, an avatar) lives here.
create table profiles (
  id           uuid primary key references auth.users (id) on delete cascade,
  email        text,
  display_name text,
  avatar_url   text,
  created_at   timestamptz not null default now()
);

-- A person in a household.
--
-- `profile_id` is nullable on purpose: a guest who stays four days and eats
-- three dinners is a member of the ledger without ever signing in. Residents
-- carry bills; guests only ever carry food shares.
create table members (
  id           uuid primary key default gen_random_uuid(),
  household_id uuid not null references households (id) on delete cascade,
  profile_id   uuid references profiles (id) on delete set null,
  display_name text not null check (length(btrim(display_name)) between 1 and 60),
  is_resident  boolean not null default true,
  role         member_role not null default 'member',
  joined_on    date not null,
  left_on      date,
  is_active    boolean not null default true,
  created_at   timestamptz not null default now(),

  constraint members_left_after_joined check (left_on is null or left_on >= joined_on)
);

-- One login maps to at most one member per household.
create unique index members_household_profile_key
  on members (household_id, profile_id)
  where profile_id is not null;

-- Names are how people are addressed in an utterance ("4 roti Suman"), so they
-- have to be unambiguous within a household. Case-insensitive, active rows only
-- -- a departed flatmate should not block reusing the name.
create unique index members_household_name_key
  on members (household_id, lower(display_name))
  where is_active;

create index members_household_idx on members (household_id);

-- Residents are assumed present by default; utility splits subtract absent days.
create table absences (
  id           uuid primary key default gen_random_uuid(),
  household_id uuid not null references households (id) on delete cascade,
  member_id    uuid not null references members (id) on delete cascade,
  start_date   date not null,
  -- Inclusive. A one-day trip has start_date = end_date.
  end_date     date not null,
  note         text,
  created_by   uuid references profiles (id) on delete set null,
  created_at   timestamptz not null default now(),

  constraint absences_end_after_start check (end_date >= start_date)
);

create index absences_member_idx on absences (member_id, start_date, end_date);
create index absences_household_idx on absences (household_id);

-- Overlapping absences are allowed to exist (two people logging the same trip),
-- because the money engine merges them before counting days. Silently rejecting
-- the second one would be more surprising than tolerating it.
