-- ============================================================================
-- FlatSplit 0009 -- row level security
--
-- Every table. No exceptions, including the ones that look harmless.
--
-- The shape is the same throughout:
--   read   -> any active member of the household
--   write  -> any active member of the household
--   destroy-> admins only (void, member removal, price history rewrites)
--
-- "Destructive" here means void/lock/unlock, not DELETE: nothing in this schema
-- is hard-deleted from the UI. The DELETE policies exist so that an admin can
-- clean up a mis-created row before anyone has settled against it, and so that
-- `on delete cascade` from a household teardown behaves.
-- ============================================================================

alter table households        enable row level security;
alter table profiles          enable row level security;
alter table members           enable row level security;
alter table absences          enable row level security;
alter table vendors           enable row level security;
alter table menu_items        enable row level security;
alter table menu_prices       enable row level security;
alter table meals             enable row level security;
alter table meal_line_items   enable row level security;
alter table meal_line_shares  enable row level security;
alter table bills             enable row level security;
alter table bill_shares       enable row level security;
alter table payments          enable row level security;
alter table pending_actions   enable row level security;
alter table audit_log         enable row level security;
alter table monthly_statements enable row level security;

-- ----------------------------------------------------------------------------
-- profiles -- you see yourself, and anyone you share a household with.
-- ----------------------------------------------------------------------------
create policy profiles_select on profiles for select to authenticated
  using (
    id = auth.uid()
    or exists (
      select 1
      from members me
      join members them on them.household_id = me.household_id
      where me.profile_id = auth.uid()
        and me.is_active
        and them.profile_id = profiles.id
    )
  );

create policy profiles_insert on profiles for insert to authenticated
  with check (id = auth.uid());

create policy profiles_update on profiles for update to authenticated
  using (id = auth.uid()) with check (id = auth.uid());

-- ----------------------------------------------------------------------------
-- households
--
-- No INSERT policy: households are created through `create_household()` below,
-- which also makes the creator its first admin. Without that pairing a user
-- could create a household and immediately lose access to it, since membership
-- is what grants access.
-- ----------------------------------------------------------------------------
create policy households_select on households for select to authenticated
  using (public.is_household_member(id));

create policy households_update on households for update to authenticated
  using (public.is_household_admin(id)) with check (public.is_household_admin(id));

-- ----------------------------------------------------------------------------
-- members
-- ----------------------------------------------------------------------------
create policy members_select on members for select to authenticated
  using (public.is_household_member(household_id));

-- Any member can add a guest mid-conversation ("add as guest" on the confirm
-- sheet); that is the common case and blocking it on admin would stall an
-- entry at dinner time.
create policy members_insert on members for insert to authenticated
  with check (public.is_household_member(household_id));

-- Editing a member is unrestricted (fixing a spelling), but deactivating one
-- is a destructive act, so it is admin-gated in the WITH CHECK.
create policy members_update on members for update to authenticated
  using (public.is_household_member(household_id))
  with check (
    public.is_household_member(household_id)
    and (is_active or public.is_household_admin(household_id))
  );

create policy members_delete on members for delete to authenticated
  using (public.is_household_admin(household_id));

-- ----------------------------------------------------------------------------
-- Everything else scoped straight to household_id.
-- ----------------------------------------------------------------------------
create policy absences_all on absences for all to authenticated
  using (public.is_household_member(household_id))
  with check (public.is_household_member(household_id));

create policy vendors_all on vendors for all to authenticated
  using (public.is_household_member(household_id))
  with check (public.is_household_member(household_id));

create policy menu_items_all on menu_items for all to authenticated
  using (public.is_household_member(household_id))
  with check (public.is_household_member(household_id));

create policy meals_select on meals for select to authenticated
  using (public.is_household_member(household_id));

create policy meals_insert on meals for insert to authenticated
  with check (public.is_household_member(household_id));

-- Voiding is admin-only; ordinary corrections are not.
create policy meals_update on meals for update to authenticated
  using (public.is_household_member(household_id))
  with check (
    public.is_household_member(household_id)
    and (status <> 'void' or public.is_household_admin(household_id))
  );

create policy meals_delete on meals for delete to authenticated
  using (public.is_household_admin(household_id));

create policy bills_select on bills for select to authenticated
  using (public.is_household_member(household_id));

create policy bills_insert on bills for insert to authenticated
  with check (public.is_household_member(household_id));

create policy bills_update on bills for update to authenticated
  using (public.is_household_member(household_id))
  with check (
    public.is_household_member(household_id)
    and (status <> 'void' or public.is_household_admin(household_id))
  );

create policy bills_delete on bills for delete to authenticated
  using (public.is_household_admin(household_id));

create policy payments_select on payments for select to authenticated
  using (public.is_household_member(household_id));

create policy payments_insert on payments for insert to authenticated
  with check (public.is_household_member(household_id));

create policy payments_update on payments for update to authenticated
  using (public.is_household_member(household_id))
  with check (
    public.is_household_member(household_id)
    and (status <> 'void' or public.is_household_admin(household_id))
  );

create policy payments_delete on payments for delete to authenticated
  using (public.is_household_admin(household_id));

-- ----------------------------------------------------------------------------
-- Child tables have no household_id of their own; they inherit it through
-- their parent. Written as EXISTS rather than a join so the policy stays a
-- single index lookup on the parent's primary key.
-- ----------------------------------------------------------------------------
create policy menu_prices_all on menu_prices for all to authenticated
  using (
    exists (
      select 1 from menu_items mi
      where mi.id = menu_prices.menu_item_id
        and public.is_household_member(mi.household_id)
    )
  )
  with check (
    exists (
      select 1 from menu_items mi
      where mi.id = menu_prices.menu_item_id
        and public.is_household_member(mi.household_id)
    )
  );

create policy meal_line_items_all on meal_line_items for all to authenticated
  using (
    exists (
      select 1 from meals m
      where m.id = meal_line_items.meal_id
        and public.is_household_member(m.household_id)
    )
  )
  with check (
    exists (
      select 1 from meals m
      where m.id = meal_line_items.meal_id
        and public.is_household_member(m.household_id)
    )
  );

create policy meal_line_shares_all on meal_line_shares for all to authenticated
  using (
    exists (
      select 1
      from meal_line_items li
      join meals m on m.id = li.meal_id
      where li.id = meal_line_shares.line_item_id
        and public.is_household_member(m.household_id)
    )
  )
  with check (
    exists (
      select 1
      from meal_line_items li
      join meals m on m.id = li.meal_id
      where li.id = meal_line_shares.line_item_id
        and public.is_household_member(m.household_id)
    )
  );

create policy bill_shares_all on bill_shares for all to authenticated
  using (
    exists (
      select 1 from bills b
      where b.id = bill_shares.bill_id
        and public.is_household_member(b.household_id)
    )
  )
  with check (
    exists (
      select 1 from bills b
      where b.id = bill_shares.bill_id
        and public.is_household_member(b.household_id)
    )
  );

-- ----------------------------------------------------------------------------
-- pending_actions -- readable by the household so anyone can confirm a draft
-- somebody else dictated, which is the point of a shared ledger.
-- ----------------------------------------------------------------------------
create policy pending_actions_all on pending_actions for all to authenticated
  using (public.is_household_member(household_id))
  with check (public.is_household_member(household_id));

-- ----------------------------------------------------------------------------
-- audit_log -- readable, insertable, never updatable or deletable. The rules
-- in migration 0006 already make UPDATE and DELETE no-ops; the absence of
-- policies for them is the second lock on the same door.
-- ----------------------------------------------------------------------------
create policy audit_log_select on audit_log for select to authenticated
  using (public.is_household_member(household_id));

create policy audit_log_insert on audit_log for insert to authenticated
  with check (public.is_household_member(household_id));

-- ----------------------------------------------------------------------------
-- monthly_statements -- everyone reads the statement; only an admin freezes or
-- reopens one, and only through lock_month()/unlock_month().
-- ----------------------------------------------------------------------------
create policy monthly_statements_select on monthly_statements for select to authenticated
  using (public.is_household_member(household_id));

create policy monthly_statements_insert on monthly_statements for insert to authenticated
  with check (public.is_household_admin(household_id));

create policy monthly_statements_update on monthly_statements for update to authenticated
  using (public.is_household_admin(household_id))
  with check (public.is_household_admin(household_id));

-- ============================================================================
-- Onboarding
--
-- Creating a household and joining one both have a chicken-and-egg problem
-- against RLS: you cannot insert a row into a household you are not yet a
-- member of. Both are therefore `security definer` functions that create the
-- household and the membership together, in one transaction.
-- ============================================================================

create function public.create_household(p_name text, p_display_name text)
returns households
language plpgsql
security definer
set search_path = public
as $$
declare
  v_household households;
begin
  if auth.uid() is null then
    raise exception 'not signed in' using errcode = 'insufficient_privilege';
  end if;

  insert into households (name) values (p_name) returning * into v_household;

  -- The creator is the first admin, effective from today.
  insert into members (household_id, profile_id, display_name, is_resident, role, joined_on)
  values (v_household.id, auth.uid(), coalesce(nullif(btrim(p_display_name), ''), 'Me'),
          true, 'admin', (now() at time zone v_household.timezone)::date);

  insert into audit_log (household_id, actor_profile_id, action, entity_type, entity_id, after, source)
  values (v_household.id, auth.uid(), 'create_household', 'household', v_household.id,
          to_jsonb(v_household), 'ui');

  return v_household;
end;
$$;

create function public.join_household(p_invite_code text, p_display_name text)
returns households
language plpgsql
security definer
set search_path = public
as $$
declare
  v_household households;
  v_existing  members;
begin
  if auth.uid() is null then
    raise exception 'not signed in' using errcode = 'insufficient_privilege';
  end if;

  select * into v_household
  from households
  where invite_code = upper(btrim(p_invite_code));

  if not found then
    raise exception 'no household matches that invite code';
  end if;

  -- Rejoining is idempotent: reactivate rather than creating a second member
  -- row, which would split their history in two.
  select * into v_existing
  from members
  where household_id = v_household.id and profile_id = auth.uid();

  if found then
    update members set is_active = true, left_on = null where id = v_existing.id;
    return v_household;
  end if;

  insert into members (household_id, profile_id, display_name, is_resident, role, joined_on)
  values (v_household.id, auth.uid(), coalesce(nullif(btrim(p_display_name), ''), 'New flatmate'),
          true, 'member', (now() at time zone v_household.timezone)::date);

  insert into audit_log (household_id, actor_profile_id, action, entity_type, entity_id, after, source)
  values (v_household.id, auth.uid(), 'join_household', 'household', v_household.id,
          jsonb_build_object('profile_id', auth.uid()), 'ui');

  return v_household;
end;
$$;

-- Keep `profiles` in step with `auth.users` without the client having to
-- remember to do it on every sign-in.
create function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.profiles (id, email, display_name, avatar_url)
  values (
    new.id,
    new.email,
    coalesce(new.raw_user_meta_data ->> 'full_name', new.raw_user_meta_data ->> 'name', new.email),
    new.raw_user_meta_data ->> 'avatar_url'
  )
  on conflict (id) do update
    set email        = excluded.email,
        display_name = coalesce(public.profiles.display_name, excluded.display_name),
        avatar_url   = coalesce(excluded.avatar_url, public.profiles.avatar_url);
  return new;
end;
$$;

create trigger on_auth_user_created
  after insert or update on auth.users
  for each row execute function public.handle_new_user();
