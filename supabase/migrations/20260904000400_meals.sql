-- ============================================================================
-- FlatSplit 0004 -- meals, line items, line shares
--
-- The granularity here is the point of the whole app. The vendor sends one
-- combined bill, but "Suman ate 4 of the 13 rotis" is the atomic fact, and
-- every total in the system is built upward from those rows:
--
--   meal_line_shares -> per-person per-line amounts   (the truth)
--   meal_line_items  -> per-line totals               (sum of shares)
--   meals            -> the order total               (sum of lines)
--
-- Totals are stored, not derived on read, because a price change or an edited
-- absence in October must not silently restate an August meal.
-- ============================================================================

create table meals (
  id                uuid primary key default gen_random_uuid(),
  household_id      uuid not null references households (id) on delete cascade,
  -- The calendar day the food was eaten, resolved in Asia/Kolkata. Not an
  -- instant: a dinner logged at 00:40 belongs to the previous day's dinner.
  meal_date         date not null,
  meal_type         meal_type not null,
  source            meal_source not null,
  vendor_id         uuid references vendors (id) on delete restrict,
  total_paise       bigint not null default 0 check (total_paise >= 0),
  -- Who fronted the cash. Null when nobody paid yet (the usual case for
  -- Paripati, who bills the flat once at month end).
  paid_by_member_id uuid references members (id) on delete restrict,
  note              text,
  status            entry_status not null default 'confirmed',
  void_reason       text,
  created_by        uuid references profiles (id) on delete set null,
  created_at        timestamptz not null default now(),
  -- The original sentence, kept verbatim for auditing and for improving the
  -- parser. Null for meals entered through the manual form.
  raw_input         text,

  constraint meals_vendor_matches_source check (
    (source = 'vendor' and vendor_id is not null) or
    (source = 'home_cooked' and vendor_id is null)
  ),
  constraint meals_void_has_reason check (
    status <> 'void' or (void_reason is not null and length(btrim(void_reason)) > 0)
  )
);

create index meals_household_date_idx on meals (household_id, meal_date desc);
create index meals_lookup_idx on meals (household_id, meal_date, meal_type, vendor_id)
  where status = 'confirmed';

create table meal_line_items (
  id               uuid primary key default gen_random_uuid(),
  meal_id          uuid not null references meals (id) on delete cascade,
  -- Null for a freeform line ("extra achar") that is not on the menu.
  menu_item_id     uuid references menu_items (id) on delete restrict,
  description      text not null check (length(btrim(description)) between 1 and 120),
  quantity         numeric(8, 2) not null check (quantity >= 0),
  -- Frozen at entry time from `price_on(menu_item_id, meal_date)`, or from a
  -- price the user stated for this one order. Never re-read from menu_prices.
  unit_price_paise bigint not null check (unit_price_paise >= 0),
  line_total_paise bigint not null check (line_total_paise >= 0),
  position         integer not null default 0,
  created_at       timestamptz not null default now()
);

create index meal_line_items_meal_idx on meal_line_items (meal_id, position);

-- "Suman ate 4 of the 13 rotis." One row per person per line.
create table meal_line_shares (
  id           uuid primary key default gen_random_uuid(),
  line_item_id uuid not null references meal_line_items (id) on delete cascade,
  member_id    uuid not null references members (id) on delete restrict,
  quantity     numeric(8, 2) not null check (quantity >= 0),
  amount_paise bigint not null check (amount_paise >= 0),
  created_at   timestamptz not null default now(),

  -- A person appears at most once per line; two rows would double their share
  -- while still summing to the line total, which is the hardest kind of bug to
  -- see in a statement.
  constraint meal_line_shares_unique_member unique (line_item_id, member_id)
);

create index meal_line_shares_member_idx on meal_line_shares (member_id);
create index meal_line_shares_line_idx on meal_line_shares (line_item_id);

-- ----------------------------------------------------------------------------
-- The sum invariant, enforced in the database as well as in TypeScript.
--
-- The application asserts `sum(shares) == total` before it writes. This is the
-- backstop for everything that does not go through the application: a manual
-- fix in the SQL editor, a future background job, a bug in a server action.
-- Deferred to commit time so a transaction can insert the line and its shares
-- in any order.
-- ----------------------------------------------------------------------------

create function public.assert_line_shares_balance()
returns trigger
language plpgsql
set search_path = public
as $$
declare
  v_line_id     uuid;
  v_line_total  bigint;
  v_share_total bigint;
  v_line_qty    numeric(8, 2);
  v_share_qty   numeric(8, 2);
begin
  v_line_id := coalesce(new.line_item_id, old.line_item_id);

  select line_total_paise, quantity into v_line_total, v_line_qty
  from meal_line_items where id = v_line_id;

  -- The line itself was deleted in this transaction; nothing left to balance.
  if not found then
    return null;
  end if;

  select coalesce(sum(amount_paise), 0), coalesce(sum(quantity), 0)
  into v_share_total, v_share_qty
  from meal_line_shares where line_item_id = v_line_id;

  if v_share_total <> v_line_total then
    raise exception
      'line % shares sum to % paise but the line total is % paise (off by %)',
      v_line_id, v_share_total, v_line_total, v_share_total - v_line_total
      using errcode = 'check_violation';
  end if;

  if v_share_qty <> v_line_qty then
    raise exception
      'line % per-person quantities sum to % but the line is % (off by %)',
      v_line_id, v_share_qty, v_line_qty, v_share_qty - v_line_qty
      using errcode = 'check_violation';
  end if;

  return null;
end;
$$;

create constraint trigger meal_line_shares_balance
  after insert or update or delete on meal_line_shares
  deferrable initially deferred
  for each row execute function public.assert_line_shares_balance();

create function public.assert_meal_total_balance()
returns trigger
language plpgsql
set search_path = public
as $$
declare
  v_meal_id     uuid;
  v_meal_total  bigint;
  v_lines_total bigint;
begin
  v_meal_id := coalesce(new.meal_id, old.meal_id);

  select total_paise into v_meal_total from meals where id = v_meal_id;
  if not found then
    return null;
  end if;

  select coalesce(sum(line_total_paise), 0) into v_lines_total
  from meal_line_items where meal_id = v_meal_id;

  if v_lines_total <> v_meal_total then
    raise exception
      'meal % line totals sum to % paise but the meal total is % paise',
      v_meal_id, v_lines_total, v_meal_total
      using errcode = 'check_violation';
  end if;

  return null;
end;
$$;

create constraint trigger meal_line_items_balance
  after insert or update or delete on meal_line_items
  deferrable initially deferred
  for each row execute function public.assert_meal_total_balance();

-- Same check, entered from the `meals` side, where the row's own `id` is the
-- meal id rather than a `meal_id` column.
create function public.assert_meal_total_balance_from_meal()
returns trigger
language plpgsql
set search_path = public
as $$
declare
  v_lines_total bigint;
begin
  select coalesce(sum(line_total_paise), 0) into v_lines_total
  from meal_line_items where meal_id = new.id;

  if v_lines_total <> new.total_paise then
    raise exception
      'meal % line totals sum to % paise but the meal total is % paise',
      new.id, v_lines_total, new.total_paise
      using errcode = 'check_violation';
  end if;

  return null;
end;
$$;

-- Editing `meals.total_paise` on its own must not slip past the line check.
create constraint trigger meals_total_balance
  after insert or update of total_paise on meals
  deferrable initially deferred
  for each row execute function public.assert_meal_total_balance_from_meal();
