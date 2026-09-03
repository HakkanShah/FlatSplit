-- ============================================================================
-- FlatSplit 0012 -- realtime
--
-- Three people sit at the same table logging one dinner. Without this, the
-- other two see a stale screen and re-enter what has already been recorded,
-- which is precisely the duplicate the app is meant to prevent.
--
-- Only the tables whose changes should move somebody else's screen are
-- published. `pending_actions` is included so a draft one flatmate dictated
-- appears for the others to confirm.
--
-- Realtime respects RLS, so a subscriber is only ever sent rows they could
-- already read.
-- ============================================================================

do $$
begin
  -- Supabase creates this publication; a bare local Postgres may not have it.
  if not exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    create publication supabase_realtime;
  end if;
end
$$;

alter publication supabase_realtime add table meals;
alter publication supabase_realtime add table meal_line_items;
alter publication supabase_realtime add table meal_line_shares;
alter publication supabase_realtime add table bills;
alter publication supabase_realtime add table bill_shares;
alter publication supabase_realtime add table payments;
alter publication supabase_realtime add table pending_actions;
alter publication supabase_realtime add table assistant_messages;
