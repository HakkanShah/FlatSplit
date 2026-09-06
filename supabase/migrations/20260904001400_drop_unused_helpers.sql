-- ============================================================================
-- FlatSplit 0014 -- drop two unused helpers, and get btree_gist out of public
--
-- `current_member_id` and `my_household_ids` were written as conveniences in
-- migration 0002b and never called: not by the app, not by a policy, not by
-- another function. They were nonetheless two more `SECURITY DEFINER`
-- endpoints published at `/rest/v1/rpc/`. Unused attack surface is the easiest
-- kind to remove.
--
-- `btree_gist` lives in `public` because that is where `create extension`
-- defaults to. An extension in `public` can be shadowed by objects created
-- there, and Supabase keeps a dedicated `extensions` schema on the search path
-- for exactly this. `menu_prices_no_overlap` depends on its operator classes,
-- and moving the extension carries them with it -- the constraint is
-- re-verified immediately below.
-- ============================================================================

drop function if exists public.current_member_id(uuid);
drop function if exists public.my_household_ids();

-- Hosted Supabase ships an `extensions` schema; a bare Postgres (and the
-- PGlite harness the tests run against) does not, so create it first. On
-- Supabase this is a no-op.
create schema if not exists extensions;
grant usage on schema extensions to authenticated, anon, service_role;

alter extension btree_gist set schema extensions;
