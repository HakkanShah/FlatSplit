-- ============================================================================
-- FlatSplit 0003 -- vendors, menu items, menu prices
--
-- The price of a roti is a fact about a *date*, not about the item. When
-- Paripati raises roti from Rs 8 to Rs 9 in September, the August entries must
-- keep costing Rs 8 forever. So prices are a history, queried by meal date,
-- and the resolved price is frozen onto the line item at entry time.
-- ============================================================================

create table vendors (
  id           uuid primary key default gen_random_uuid(),
  household_id uuid not null references households (id) on delete cascade,
  name         text not null check (length(btrim(name)) between 1 and 80),
  phone        text,
  is_active    boolean not null default true,
  created_at   timestamptz not null default now()
);

create unique index vendors_household_name_key
  on vendors (household_id, lower(name));

create table menu_items (
  id           uuid primary key default gen_random_uuid(),
  household_id uuid not null references households (id) on delete cascade,
  -- Null for things cooked at home (rice, dal) that still want a name and a
  -- price for grocery splits.
  vendor_id    uuid references vendors (id) on delete cascade,
  name         text not null check (length(btrim(name)) between 1 and 60),
  unit_label   text not null default 'piece',
  -- A plate can be half. A roti cannot. Enforced at parse time so "aadha roti"
  -- is rejected rather than quietly priced.
  allows_fractional boolean not null default false,
  -- Alternate spellings the resolver matches against: rooti, ruti, chapati.
  aliases      text[] not null default '{}',
  is_active    boolean not null default true,
  created_at   timestamptz not null default now()
);

create unique index menu_items_vendor_name_key
  on menu_items (household_id, coalesce(vendor_id, '00000000-0000-0000-0000-000000000000'::uuid), lower(name));

create index menu_items_household_idx on menu_items (household_id);
-- Alias lookup during name resolution.
create index menu_items_aliases_idx on menu_items using gin (aliases);

create table menu_prices (
  id               uuid primary key default gen_random_uuid(),
  menu_item_id     uuid not null references menu_items (id) on delete cascade,
  unit_price_paise bigint not null check (unit_price_paise >= 0),
  effective_from   date not null,
  -- Inclusive last day this price applies. Null means "still current".
  effective_to     date,
  note             text,
  created_by       uuid references profiles (id) on delete set null,
  created_at       timestamptz not null default now(),

  constraint menu_prices_range_ordered
    check (effective_to is null or effective_to >= effective_from),

  -- Half-open range built from inclusive bounds, so `effective_to + 1` is the
  -- exclusive upper edge. A null upper bound is unbounded, which is what
  -- "still current" means.
  validity daterange generated always as (
    daterange(effective_from, effective_to + 1, '[)')
  ) stored,

  -- Two prices for the same item may never cover the same day. Without this,
  -- "the price of roti on 12 August" has more than one answer and the ledger
  -- becomes a matter of which row the planner reached first.
  constraint menu_prices_no_overlap
    exclude using gist (menu_item_id with =, validity with &&)
);

create index menu_prices_lookup_idx on menu_prices (menu_item_id, effective_from desc);

-- The one way to ask "what did this cost on that day".
create function public.price_on(p_menu_item_id uuid, p_on date)
returns bigint
language sql
stable
set search_path = public
as $$
  select mp.unit_price_paise
  from menu_prices mp
  where mp.menu_item_id = p_menu_item_id
    and mp.validity @> p_on
  limit 1;
$$;

comment on function public.price_on is
  'Unit price in paise for a menu item on a given date, or null if no price was in effect.';
