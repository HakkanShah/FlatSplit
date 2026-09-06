-- ============================================================================
-- FlatSplit 0013 -- tighten who can call what
--
-- Found by Supabase's database linter after the first deploy, and worth fixing
-- properly rather than dismissing as warnings.
--
-- Postgres grants EXECUTE on new functions to PUBLIC by default, and Supabase
-- additionally grants to `anon`, `authenticated` and `service_role`. Every
-- function in `public` is therefore exposed at `/rest/v1/rpc/<name>` to anyone
-- holding the anon key -- which is shipped in the browser bundle, so in
-- practice that means the internet.
--
-- Most of these are harmless on inspection: the RLS helpers return false for a
-- signed-out caller, and the onboarding functions raise on a null `auth.uid()`.
-- Two are not:
--
--   handle_new_user()             a SECURITY DEFINER trigger function, callable
--                                 as an RPC by anyone. It happens to fail
--                                 outside trigger context, but a definer-rights
--                                 function reachable by `anon` is not something
--                                 to leave standing on the argument that the
--                                 current body does not exploit.
--
--   expire_stale_pending_actions()  a SECURITY DEFINER *write*, callable
--                                 unauthenticated. The damage is bounded (it
--                                 only expires already-expired drafts) but it
--                                 is a genuine unauthenticated write endpoint,
--                                 and the daily cron calls it with the service
--                                 role anyway.
--
-- Approach: revoke the blanket PUBLIC and anon grants across the schema, then
-- hand back only what each role actually needs. Doing it as a sweep rather
-- than function-by-function means a function added later is locked down by
-- default instead of inheriting the permissive default.
-- ============================================================================

do $$
declare
  fn record;
begin
  for fn in
    select p.oid::regprocedure as signature
    from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public'
      and p.prokind = 'f'
  loop
    -- `anon` never needs to call anything here: every screen in this app is
    -- behind sign-in, and onboarding happens after Google OAuth.
    execute format('revoke all on function %s from public, anon', fn.signature);
  end loop;
end
$$;

-- Trigger-only. It fires as the table owner from `auth.users`; nobody should
-- be able to invoke it directly.
revoke all on function public.handle_new_user() from authenticated;

-- Cron-only, and the handler authenticates with the service role key.
revoke all on function public.expire_stale_pending_actions() from authenticated;
grant execute on function public.expire_stale_pending_actions() to service_role;

-- ----------------------------------------------------------------------------
-- The RLS helpers must stay callable by `authenticated`.
--
-- A policy expression is evaluated as the querying role, so if `authenticated`
-- cannot execute `is_household_member`, every policy built on it fails and the
-- entire app returns permission errors. Restated explicitly here so a future
-- sweep does not quietly take the app down.
-- ----------------------------------------------------------------------------
grant execute on function public.is_household_member(uuid) to authenticated;
grant execute on function public.is_household_admin(uuid) to authenticated;

-- Anything added to `public` from now on starts locked to PUBLIC and anon.
alter default privileges in schema public revoke execute on functions from public;
