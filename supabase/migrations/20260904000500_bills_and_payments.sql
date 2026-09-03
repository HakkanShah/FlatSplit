-- ============================================================================
-- FlatSplit 0005 -- bills, bill shares, payments
--
-- Bill shares are **computed once at confirm time and stored**. They are never
-- recomputed on read.
--
-- That is a deliberate and slightly unusual choice, so: if shares were derived
-- from `absences` at query time, then logging a trip in October would silently
-- restate August's settled electricity bill, and a statement everyone already
-- paid against would quietly change under them. Storing the weight alongside
-- the amount also means the statement can show its working ("16 of 78 days")
-- long after the absence rows have been edited.
-- ============================================================================

create table bills (
  id                uuid primary key default gen_random_uuid(),
  household_id      uuid not null references households (id) on delete cascade,
  category          bill_category not null,
  label             text not null check (length(btrim(label)) between 1 and 80),
  -- Inclusive billing period. Utilities are split across the days it covers.
  period_start      date not null,
  period_end        date not null,
  total_paise       bigint not null check (total_paise >= 0),
  paid_by_member_id uuid references members (id) on delete restrict,
  split_rule        split_rule not null,
  status            entry_status not null default 'confirmed',
  note              text,
  void_reason       text,
  created_by        uuid references profiles (id) on delete set null,
  created_at        timestamptz not null default now(),
  raw_input         text,

  constraint bills_period_ordered check (period_end >= period_start),
  constraint bills_void_has_reason check (
    status <> 'void' or (void_reason is not null and length(btrim(void_reason)) > 0)
  )
);

create index bills_household_period_idx on bills (household_id, period_start desc);

create table bill_shares (
  id           uuid primary key default gen_random_uuid(),
  bill_id      uuid not null references bills (id) on delete cascade,
  member_id    uuid not null references members (id) on delete restrict,
  -- What this share was based on: present days for `by_present_days`, 1 for
  -- `equal`, whatever the user set for `custom`. Kept so the statement can
  -- explain itself.
  weight       numeric(10, 4) not null check (weight >= 0),
  amount_paise bigint not null check (amount_paise >= 0),
  created_at   timestamptz not null default now(),

  constraint bill_shares_unique_member unique (bill_id, member_id)
);

create index bill_shares_member_idx on bill_shares (member_id);

-- Same backstop as meals: the stored shares must account for the whole bill.
create function public.assert_bill_shares_balance()
returns trigger
language plpgsql
set search_path = public
as $$
declare
  v_bill_id     uuid;
  v_bill_total  bigint;
  v_share_total bigint;
begin
  v_bill_id := coalesce(new.bill_id, old.bill_id);

  select total_paise into v_bill_total from bills where id = v_bill_id;
  if not found then
    return null;
  end if;

  select coalesce(sum(amount_paise), 0) into v_share_total
  from bill_shares where bill_id = v_bill_id;

  -- A confirmed bill must be fully allocated. A pending one is still being
  -- built, and a voided one is deliberately left as it was.
  if v_share_total <> v_bill_total
     and exists (select 1 from bills where id = v_bill_id and status = 'confirmed')
  then
    raise exception
      'bill % shares sum to % paise but the bill total is % paise (off by %)',
      v_bill_id, v_share_total, v_bill_total, v_share_total - v_bill_total
      using errcode = 'check_violation';
  end if;

  return null;
end;
$$;

create constraint trigger bill_shares_balance
  after insert or update or delete on bill_shares
  deferrable initially deferred
  for each row execute function public.assert_bill_shares_balance();

-- Settlements between people. Not a bill and not a meal -- money actually
-- moving, which is what finally zeroes a balance.
create table payments (
  id              uuid primary key default gen_random_uuid(),
  household_id    uuid not null references households (id) on delete cascade,
  from_member_id  uuid not null references members (id) on delete restrict,
  to_member_id    uuid not null references members (id) on delete restrict,
  amount_paise    bigint not null check (amount_paise > 0),
  paid_on         date not null,
  method          payment_method not null default 'upi',
  note            text,
  status          entry_status not null default 'confirmed',
  void_reason     text,
  created_by      uuid references profiles (id) on delete set null,
  created_at      timestamptz not null default now(),
  raw_input       text,

  constraint payments_distinct_parties check (from_member_id <> to_member_id),
  constraint payments_void_has_reason check (
    status <> 'void' or (void_reason is not null and length(btrim(void_reason)) > 0)
  )
);

create index payments_household_date_idx on payments (household_id, paid_on desc);
create index payments_from_idx on payments (from_member_id);
create index payments_to_idx on payments (to_member_id);
