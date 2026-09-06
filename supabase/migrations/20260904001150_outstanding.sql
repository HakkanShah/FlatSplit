-- ============================================================================
-- FlatSplit 0011 -- separate what the flat owes *outside* from what the
-- flatmates owe *each other*
--
-- The bug this fixes: `v_member_ledger` counted every share as money charged,
-- but only counted money put in when an entry had `paid_by_member_id`. Paripati
-- bills the flat once at month end, so for most of the month every meal is
-- unpaid -- and the ledger therefore never summed to zero. `settle()` correctly
-- refuses to work from an inconsistent ledger, so Balances showed a permanent
-- "the ledger does not balance" error during ordinary use.
--
-- The modelling error was treating an unpaid vendor order as an internal debt.
-- It is not: when nobody in the flat has fronted the money, the flat owes
-- *Paripati*, not each other. A share only becomes an internal transfer once a
-- flatmate has actually paid for it.
--
-- So:
--   v_member_ledger      -- internal only. Sums to zero by construction, so
--                           the settlement is always computable.
--   v_member_outstanding -- each person's share of entries nobody has paid yet.
--                           This is what you will owe when the bill lands.
-- ============================================================================

drop view if exists v_member_balances;
drop view if exists v_member_ledger;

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

  -- Money charged.
  --
  -- Only for entries somebody actually fronted. An unpaid share is a debt to
  -- the vendor or the landlord, and belongs in v_member_outstanding instead --
  -- counting it here would charge a flatmate for money no flatmate has yet
  -- laid out, and unbalance the ledger by exactly that amount.
  union all
  select b.household_id, bs.member_id,
         'bill_share', 0::bigint, bs.amount_paise, b.period_start
  from bill_shares bs
  join bills b on b.id = bs.bill_id
  where b.status = 'confirmed' and b.paid_by_member_id is not null

  union all
  select vs.household_id, vs.member_id,
         'meal_share', 0::bigint, vs.amount_paise, vs.meal_date
  from v_meal_shares vs
  join meals m on m.id = vs.meal_id
  where m.paid_by_member_id is not null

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
  'Internal balances only: total_paid - total_owed = net_paise, summing to zero across the household. Money still owed to a vendor is in v_member_outstanding.';

-- What each person will owe once the outstanding bills are settled with the
-- people outside the flat.
create view v_member_outstanding
with (security_invoker = on) as
  select vs.household_id,
         vs.member_id,
         'vendor'::text as kind,
         m.vendor_id    as counterparty_id,
         date_trunc('month', vs.meal_date)::date as month,
         sum(vs.amount_paise)::bigint as amount_paise
  from v_meal_shares vs
  join meals m on m.id = vs.meal_id
  where m.paid_by_member_id is null
  group by vs.household_id, vs.member_id, m.vendor_id, date_trunc('month', vs.meal_date)::date

  union all

  select b.household_id,
         bs.member_id,
         'bill',
         null::uuid,
         date_trunc('month', b.period_start)::date,
         sum(bs.amount_paise)::bigint
  from bill_shares bs
  join bills b on b.id = bs.bill_id
  where b.status = 'confirmed' and b.paid_by_member_id is null
  group by b.household_id, bs.member_id, date_trunc('month', b.period_start)::date;

comment on view v_member_outstanding is
  'Per member, their share of entries nobody in the flat has paid for yet -- what they will owe when the vendor or landlord is settled.';
