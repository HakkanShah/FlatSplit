-- ============================================================================
-- FlatSplit 0008 -- reporting views
--
-- Two rules hold throughout:
--
--   1. Voided entries are excluded everywhere. That is how a void "reverses"
--      its shares: the rows stay as a historical record, but they stop
--      counting, so balances return to exactly their prior values.
--   2. `security_invoker = on`. Without it a view runs with the *definer's*
--      rights and quietly bypasses RLS, which would make every household's
--      food totals readable by every other household. This is the single
--      easiest way to punch a hole in an otherwise airtight policy set.
-- ============================================================================

-- Rolls the granular line shares up to (meal, member).
create view v_meal_shares
with (security_invoker = on) as
select
  m.id            as meal_id,
  m.household_id,
  m.meal_date,
  m.meal_type,
  m.source,
  m.vendor_id,
  s.member_id,
  sum(s.amount_paise)::bigint as amount_paise,
  sum(s.quantity)             as quantity
from meals m
join meal_line_items li on li.meal_id = m.id
join meal_line_shares s  on s.line_item_id = li.id
where m.status = 'confirmed'
group by m.id, m.household_id, m.meal_date, m.meal_type, m.source, m.vendor_id, s.member_id;

-- Per member, per month, per vendor. The backbone of the Paripati statement:
-- one grand total for the vendor, and what each person owes inside it.
create view v_member_month_food
with (security_invoker = on) as
select
  vs.household_id,
  date_trunc('month', vs.meal_date)::date as month,
  vs.member_id,
  vs.vendor_id,
  vs.source,
  sum(vs.amount_paise)::bigint as amount_paise,
  count(distinct vs.meal_id)   as meal_count
from v_meal_shares vs
group by vs.household_id, date_trunc('month', vs.meal_date)::date,
         vs.member_id, vs.vendor_id, vs.source;

-- ----------------------------------------------------------------------------
-- Balances.
--
-- Everything a member *paid*, minus everything they were *charged*.
--
--   paid  = bills they fronted + meals they fronted + payments they made
--   owed  = their bill shares  + their meal shares  + payments made to them
--
-- A settlement payment appears on both sides deliberately: paying Rs 500 to
-- Hakkan increases what you have put in and increases what he has been given,
-- which is exactly how a transfer moves two balances toward zero.
-- ----------------------------------------------------------------------------
create view v_member_ledger
with (security_invoker = on) as
  -- Money put in
  select b.household_id, b.paid_by_member_id as member_id,
         'bill_paid'::text as kind, b.total_paise as paid_paise, 0::bigint as owed_paise,
         b.period_start as on_date
  from bills b
  where b.status = 'confirmed' and b.paid_by_member_id is not null

  union all
  select m.household_id, m.paid_by_member_id,
         'meal_paid', m.total_paise, 0::bigint, m.meal_date
  from meals m
  where m.status = 'confirmed' and m.paid_by_member_id is not null

  union all
  select p.household_id, p.from_member_id,
         'payment_sent', p.amount_paise, 0::bigint, p.paid_on
  from payments p
  where p.status = 'confirmed'

  -- Money charged
  union all
  select b.household_id, bs.member_id,
         'bill_share', 0::bigint, bs.amount_paise, b.period_start
  from bill_shares bs
  join bills b on b.id = bs.bill_id
  where b.status = 'confirmed'

  union all
  select vs.household_id, vs.member_id,
         'meal_share', 0::bigint, vs.amount_paise, vs.meal_date
  from v_meal_shares vs

  union all
  select p.household_id, p.to_member_id,
         'payment_received', 0::bigint, p.amount_paise, p.paid_on
  from payments p
  where p.status = 'confirmed';

create view v_member_balances
with (security_invoker = on) as
select
  l.household_id,
  l.member_id,
  sum(l.paid_paise)::bigint                        as total_paid_paise,
  sum(l.owed_paise)::bigint                        as total_owed_paise,
  (sum(l.paid_paise) - sum(l.owed_paise))::bigint  as net_paise
from v_member_ledger l
group by l.household_id, l.member_id;

comment on view v_member_balances is
  'Per member: total_paid - total_owed = net_paise. Positive means the flat owes them. Feeds settle().';

-- Vendor grand total per month -- the single number Paripati bills the flat.
-- The per-person column of `v_member_month_food` must sum to exactly this.
create view v_vendor_month_total
with (security_invoker = on) as
select
  m.household_id,
  date_trunc('month', m.meal_date)::date as month,
  m.vendor_id,
  sum(m.total_paise)::bigint as total_paise,
  count(*)                   as order_count
from meals m
where m.status = 'confirmed' and m.vendor_id is not null
group by m.household_id, date_trunc('month', m.meal_date)::date, m.vendor_id;

-- What a given item has cost over time, and how much of it gets eaten.
-- Backs the `itemHistory` report the assistant can answer from.
create view v_item_history
with (security_invoker = on) as
select
  m.household_id,
  li.menu_item_id,
  li.description,
  m.meal_date,
  li.quantity,
  li.unit_price_paise,
  li.line_total_paise
from meal_line_items li
join meals m on m.id = li.meal_id
where m.status = 'confirmed';
