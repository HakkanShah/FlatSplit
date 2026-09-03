-- ============================================================================
-- FlatSplit 0010 -- the write API
--
-- A meal is one entity spread over three tables, and it is only ever valid as
-- a whole: the deferred constraint triggers check `sum(shares) == line_total`
-- and `sum(lines) == meal_total` at commit. PostgREST gives each insert its own
-- transaction, so writing the three tables from the client would commit a meal
-- with no lines, then fail -- leaving a broken entry behind.
--
-- These functions are the atomic unit instead. They are `security invoker`, so
-- RLS and the month-lock triggers apply exactly as they would to a direct
-- insert; nothing here is a way around a policy.
--
-- Every amount arrives already computed by `lib/money`. SQL stores what it is
-- given and the triggers verify it adds up. No arithmetic on money happens
-- here, and none happens in the model that produced the payload.
-- ============================================================================

create function public.create_meal(
  p_household_id uuid,
  p_payload      jsonb
)
returns uuid
language plpgsql
security invoker
set search_path = public
as $$
declare
  v_meal_id uuid;
  v_line    jsonb;
  v_share   jsonb;
  v_line_id uuid;
  v_position int := 0;
begin
  insert into meals (
    household_id, meal_date, meal_type, source, vendor_id,
    total_paise, paid_by_member_id, note, status, created_by, raw_input
  )
  values (
    p_household_id,
    (p_payload ->> 'meal_date')::date,
    (p_payload ->> 'meal_type')::meal_type,
    (p_payload ->> 'source')::meal_source,
    nullif(p_payload ->> 'vendor_id', '')::uuid,
    (p_payload ->> 'total_paise')::bigint,
    nullif(p_payload ->> 'paid_by_member_id', '')::uuid,
    nullif(p_payload ->> 'note', ''),
    'confirmed',
    auth.uid(),
    nullif(p_payload ->> 'raw_input', '')
  )
  returning id into v_meal_id;

  for v_line in select * from jsonb_array_elements(p_payload -> 'lines')
  loop
    insert into meal_line_items (
      meal_id, menu_item_id, description, quantity,
      unit_price_paise, line_total_paise, position
    )
    values (
      v_meal_id,
      nullif(v_line ->> 'menu_item_id', '')::uuid,
      v_line ->> 'description',
      (v_line ->> 'quantity')::numeric,
      (v_line ->> 'unit_price_paise')::bigint,
      (v_line ->> 'line_total_paise')::bigint,
      v_position
    )
    returning id into v_line_id;

    v_position := v_position + 1;

    for v_share in select * from jsonb_array_elements(v_line -> 'shares')
    loop
      insert into meal_line_shares (line_item_id, member_id, quantity, amount_paise)
      values (
        v_line_id,
        (v_share ->> 'member_id')::uuid,
        (v_share ->> 'quantity')::numeric,
        (v_share ->> 'amount_paise')::bigint
      );
    end loop;
  end loop;

  insert into audit_log (household_id, actor_profile_id, action, entity_type, entity_id, after, source)
  values (p_household_id, auth.uid(), 'create_meal', 'meal', v_meal_id, p_payload,
          coalesce(nullif(p_payload ->> 'source_channel', ''), 'ui')::audit_source);

  return v_meal_id;
end;
$$;

-- Replace a meal wholesale: void the old one and write a new one, rather than
-- mutating shares in place. The original stays readable, and "what changed"
-- is answerable from the audit log.
create function public.replace_meal(
  p_household_id uuid,
  p_meal_id      uuid,
  p_payload      jsonb,
  p_reason       text
)
returns uuid
language plpgsql
security invoker
set search_path = public
as $$
declare
  v_new_id uuid;
begin
  perform public.void_meal(p_meal_id, coalesce(nullif(btrim(p_reason), ''), 'replaced'));
  v_new_id := public.create_meal(p_household_id, p_payload);

  insert into audit_log (household_id, actor_profile_id, action, entity_type, entity_id, before, after, source)
  values (p_household_id, auth.uid(), 'replace_meal', 'meal', v_new_id,
          jsonb_build_object('replaced_meal_id', p_meal_id),
          jsonb_build_object('new_meal_id', v_new_id), 'ui');

  return v_new_id;
end;
$$;

create function public.void_meal(p_meal_id uuid, p_reason text)
returns void
language plpgsql
security invoker
set search_path = public
as $$
declare
  v_before jsonb;
  v_household uuid;
begin
  if p_reason is null or length(btrim(p_reason)) = 0 then
    raise exception 'voiding an entry requires a reason';
  end if;

  select to_jsonb(m), m.household_id into v_before, v_household
  from meals m where m.id = p_meal_id;

  if v_before is null then
    raise exception 'meal not found';
  end if;

  update meals set status = 'void', void_reason = btrim(p_reason) where id = p_meal_id;

  insert into audit_log (household_id, actor_profile_id, action, entity_type, entity_id, before, after, source)
  values (v_household, auth.uid(), 'void_meal', 'meal', p_meal_id, v_before,
          jsonb_build_object('reason', btrim(p_reason)), 'ui');
end;
$$;

-- ----------------------------------------------------------------------------
-- Bills
-- ----------------------------------------------------------------------------
create function public.create_bill(
  p_household_id uuid,
  p_payload      jsonb
)
returns uuid
language plpgsql
security invoker
set search_path = public
as $$
declare
  v_bill_id uuid;
  v_share   jsonb;
begin
  insert into bills (
    household_id, category, label, period_start, period_end, total_paise,
    paid_by_member_id, split_rule, status, note, created_by, raw_input
  )
  values (
    p_household_id,
    (p_payload ->> 'category')::bill_category,
    p_payload ->> 'label',
    (p_payload ->> 'period_start')::date,
    (p_payload ->> 'period_end')::date,
    (p_payload ->> 'total_paise')::bigint,
    nullif(p_payload ->> 'paid_by_member_id', '')::uuid,
    (p_payload ->> 'split_rule')::split_rule,
    'confirmed',
    nullif(p_payload ->> 'note', ''),
    auth.uid(),
    nullif(p_payload ->> 'raw_input', '')
  )
  returning id into v_bill_id;

  for v_share in select * from jsonb_array_elements(p_payload -> 'shares')
  loop
    insert into bill_shares (bill_id, member_id, weight, amount_paise)
    values (
      v_bill_id,
      (v_share ->> 'member_id')::uuid,
      (v_share ->> 'weight')::numeric,
      (v_share ->> 'amount_paise')::bigint
    );
  end loop;

  insert into audit_log (household_id, actor_profile_id, action, entity_type, entity_id, after, source)
  values (p_household_id, auth.uid(), 'create_bill', 'bill', v_bill_id, p_payload,
          coalesce(nullif(p_payload ->> 'source_channel', ''), 'ui')::audit_source);

  return v_bill_id;
end;
$$;

create function public.void_bill(p_bill_id uuid, p_reason text)
returns void
language plpgsql
security invoker
set search_path = public
as $$
declare
  v_before jsonb;
  v_household uuid;
begin
  if p_reason is null or length(btrim(p_reason)) = 0 then
    raise exception 'voiding an entry requires a reason';
  end if;

  select to_jsonb(b), b.household_id into v_before, v_household
  from bills b where b.id = p_bill_id;

  if v_before is null then
    raise exception 'bill not found';
  end if;

  update bills set status = 'void', void_reason = btrim(p_reason) where id = p_bill_id;

  insert into audit_log (household_id, actor_profile_id, action, entity_type, entity_id, before, after, source)
  values (v_household, auth.uid(), 'void_bill', 'bill', p_bill_id, v_before,
          jsonb_build_object('reason', btrim(p_reason)), 'ui');
end;
$$;

-- ----------------------------------------------------------------------------
-- Payments
-- ----------------------------------------------------------------------------
create function public.create_payment(
  p_household_id uuid,
  p_payload      jsonb
)
returns uuid
language plpgsql
security invoker
set search_path = public
as $$
declare
  v_payment_id uuid;
begin
  insert into payments (
    household_id, from_member_id, to_member_id, amount_paise,
    paid_on, method, note, created_by, raw_input
  )
  values (
    p_household_id,
    (p_payload ->> 'from_member_id')::uuid,
    (p_payload ->> 'to_member_id')::uuid,
    (p_payload ->> 'amount_paise')::bigint,
    (p_payload ->> 'paid_on')::date,
    (p_payload ->> 'method')::payment_method,
    nullif(p_payload ->> 'note', ''),
    auth.uid(),
    nullif(p_payload ->> 'raw_input', '')
  )
  returning id into v_payment_id;

  insert into audit_log (household_id, actor_profile_id, action, entity_type, entity_id, after, source)
  values (p_household_id, auth.uid(), 'create_payment', 'payment', v_payment_id, p_payload,
          coalesce(nullif(p_payload ->> 'source_channel', ''), 'ui')::audit_source);

  return v_payment_id;
end;
$$;

-- ----------------------------------------------------------------------------
-- Applying a pending action.
--
-- Idempotent by construction: an action already marked `applied` returns the
-- entity it produced the first time instead of creating a second one. That
-- covers a double-tapped Confirm button and a retried request equally.
-- ----------------------------------------------------------------------------
create function public.apply_pending_action(p_action_id uuid)
returns uuid
language plpgsql
security invoker
set search_path = public
as $$
declare
  v_action   pending_actions;
  v_entity   uuid;
  v_payload  jsonb;
begin
  select * into v_action from pending_actions where id = p_action_id for update;

  if not found then
    raise exception 'pending action not found';
  end if;

  if v_action.status = 'applied' then
    -- Already done. Hand back the original entity rather than making another.
    return v_action.applied_entity_id;
  end if;

  if v_action.status <> 'pending' then
    raise exception 'this draft is % and can no longer be confirmed', v_action.status;
  end if;

  if v_action.expires_at < now() then
    -- Deliberately does not mark the row expired here: the RAISE below rolls
    -- this whole transaction back, so any UPDATE would be undone anyway. The
    -- row stays `pending` until `expire_stale_pending_actions` (the daily
    -- cron) transitions it, which is the one place that state change happens.
    raise exception 'this draft has expired; please enter it again';
  end if;

  -- The payload the confirm sheet displayed, with amounts already computed by
  -- the money engine. Marked as AI-sourced for the audit trail.
  v_payload := (v_action.preview -> 'payload') || jsonb_build_object('source_channel', 'ai');

  case v_action.tool_name
    when 'log_vendor_meal' then
      v_entity := public.create_meal(v_action.household_id, v_payload);
      update pending_actions set applied_entity_type = 'meal' where id = p_action_id;
    when 'log_home_meal' then
      v_entity := public.create_meal(v_action.household_id, v_payload);
      update pending_actions set applied_entity_type = 'meal' where id = p_action_id;
    when 'log_bill' then
      v_entity := public.create_bill(v_action.household_id, v_payload);
      update pending_actions set applied_entity_type = 'bill' where id = p_action_id;
    when 'log_grocery' then
      v_entity := public.create_bill(v_action.household_id, v_payload);
      update pending_actions set applied_entity_type = 'bill' where id = p_action_id;
    when 'record_payment' then
      v_entity := public.create_payment(v_action.household_id, v_payload);
      update pending_actions set applied_entity_type = 'payment' where id = p_action_id;
    else
      raise exception 'tool % cannot be applied', v_action.tool_name;
  end case;

  update pending_actions
     set status = 'applied', applied_entity_id = v_entity
   where id = p_action_id;

  return v_entity;
end;
$$;

-- Cron target: drafts stop being meaningful once prices and rosters move on.
create function public.expire_stale_pending_actions()
returns integer
language sql
security definer
set search_path = public
as $$
  with expired as (
    update pending_actions
       set status = 'expired'
     where status = 'pending' and expires_at < now()
    returning 1
  )
  select count(*)::integer from expired;
$$;
