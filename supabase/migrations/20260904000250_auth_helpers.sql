-- ============================================================================
-- FlatSplit 0002b -- authorisation helpers
--
-- Defined early because everything downstream leans on them: the month-lock
-- functions call `is_household_admin`, and every RLS policy in the schema is
-- written in terms of `is_household_member`.
--
-- These are `security definer` on purpose. A policy on `members` that queried
-- `members` would recurse forever; running the lookup as the function owner
-- steps outside RLS to break that cycle. `search_path` is pinned so the body
-- cannot be redirected by a caller-controlled schema.
-- ============================================================================

create function public.is_household_member(hid uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from members m
    where m.household_id = hid
      and m.profile_id = auth.uid()
      and m.is_active
  );
$$;

comment on function public.is_household_member is
  'True when the signed-in user is an active member of the household. The single predicate every RLS policy is built on.';

create function public.is_household_admin(hid uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from members m
    where m.household_id = hid
      and m.profile_id = auth.uid()
      and m.is_active
      and m.role = 'admin'
  );
$$;

comment on function public.is_household_admin is
  'True for admins. Gates the destructive actions: void, month lock/unlock, removing a member.';

-- The signed-in user as a member of a given household. Used to attribute an
-- entry ("who fronted the cash") without a round trip from the client.
create function public.current_member_id(hid uuid)
returns uuid
language sql
stable
security definer
set search_path = public
as $$
  select m.id
  from members m
  where m.household_id = hid
    and m.profile_id = auth.uid()
    and m.is_active
  limit 1;
$$;

-- Households the signed-in user belongs to. Cheaper than `is_household_member`
-- inside a policy that already has the household id in hand, and convenient
-- for `where household_id in (...)` list queries.
create function public.my_household_ids()
returns setof uuid
language sql
stable
security definer
set search_path = public
as $$
  select m.household_id
  from members m
  where m.profile_id = auth.uid()
    and m.is_active;
$$;
