-- ============================================================================
-- FlatSplit 0007 -- the month lock
--
-- Once a month is locked, everyone has seen the statement and settled against
-- it. A write into that month afterwards would restate a number people have
-- already paid, so it is rejected -- and rejected *here*, in the database,
-- rather than in a server action, because the acceptance criterion is that
-- every write path bounces: the manual form, the AI confirm, and a direct call
-- to a server action or the SQL editor. There is exactly one enforcement point
-- and nothing routes around it.
-- ============================================================================

create function public.is_month_locked(p_household_id uuid, p_on date)
returns boolean
language sql
stable
set search_path = public
as $$
  select exists (
    select 1
    from monthly_statements ms
    where ms.household_id = p_household_id
      and ms.month = date_trunc('month', p_on)::date
      and ms.locked_at is not null
  );
$$;

create function public.month_locked_at(p_household_id uuid, p_on date)
returns timestamptz
language sql
stable
set search_path = public
as $$
  select ms.locked_at
  from monthly_statements ms
  where ms.household_id = p_household_id
    and ms.month = date_trunc('month', p_on)::date
    and ms.locked_at is not null;
$$;

-- Raises with the lock date in the message, so the UI can show something
-- actionable ("August was locked on 2 September -- unlock it to edit").
create function public.assert_month_open(p_household_id uuid, p_on date)
returns void
language plpgsql
stable
set search_path = public
as $$
declare
  v_locked_at timestamptz;
begin
  v_locked_at := public.month_locked_at(p_household_id, p_on);

  if v_locked_at is not null then
    raise exception
      '% is locked (locked at %); unlock the month before editing it',
      to_char(date_trunc('month', p_on), 'FMMonth YYYY'), v_locked_at
      using errcode = 'raise_exception',
            hint = 'An admin can unlock the month from Settings.';
  end if;
end;
$$;

-- ----------------------------------------------------------------------------
-- One trigger function, dispatching on the table it fires for. Each branch
-- resolves the row to (household_id, affected date) and asserts the month is
-- open. Child tables resolve through their parent.
-- ----------------------------------------------------------------------------
create function public.guard_month_lock()
returns trigger
language plpgsql
set search_path = public
as $$
declare
  v_row         record;
  v_household   uuid;
  v_date        date;
  v_second_date date;
begin
  v_row := coalesce(new, old);

  case tg_table_name
    when 'meals' then
      v_household := v_row.household_id;
      v_date := v_row.meal_date;

    when 'bills' then
      v_household := v_row.household_id;
      v_date := v_row.period_start;
      -- A bill spanning a locked month into an open one is still a restatement
      -- of the locked month, so both ends are checked.
      v_second_date := v_row.period_end;

    when 'payments' then
      v_household := v_row.household_id;
      v_date := v_row.paid_on;

    when 'meal_line_items' then
      select m.household_id, m.meal_date into v_household, v_date
      from meals m where m.id = v_row.meal_id;

    when 'meal_line_shares' then
      select m.household_id, m.meal_date into v_household, v_date
      from meals m
      join meal_line_items li on li.meal_id = m.id
      where li.id = v_row.line_item_id;

    when 'bill_shares' then
      select b.household_id, b.period_start, b.period_end
      into v_household, v_date, v_second_date
      from bills b where b.id = v_row.bill_id;

    when 'absences' then
      -- Absences feed present-day weights. Editing one that overlaps a locked
      -- month would change the basis of a settled utility split. The stored
      -- bill_shares would not move (they are frozen), but the roster shown on
      -- the statement would disagree with them, so this is blocked too.
      v_household := v_row.household_id;
      v_date := v_row.start_date;
      v_second_date := v_row.end_date;

    else
      raise exception 'guard_month_lock attached to an unhandled table: %', tg_table_name;
  end case;

  -- The parent was deleted in this same statement; nothing to guard.
  if v_household is null then
    return coalesce(new, old);
  end if;

  perform public.assert_month_open(v_household, v_date);

  if v_second_date is not null
     and date_trunc('month', v_second_date) <> date_trunc('month', v_date)
  then
    perform public.assert_month_open(v_household, v_second_date);
  end if;

  return coalesce(new, old);
end;
$$;

create trigger meals_month_lock
  before insert or update or delete on meals
  for each row execute function public.guard_month_lock();

create trigger meal_line_items_month_lock
  before insert or update or delete on meal_line_items
  for each row execute function public.guard_month_lock();

create trigger meal_line_shares_month_lock
  before insert or update or delete on meal_line_shares
  for each row execute function public.guard_month_lock();

create trigger bills_month_lock
  before insert or update or delete on bills
  for each row execute function public.guard_month_lock();

create trigger bill_shares_month_lock
  before insert or update or delete on bill_shares
  for each row execute function public.guard_month_lock();

create trigger payments_month_lock
  before insert or update or delete on payments
  for each row execute function public.guard_month_lock();

create trigger absences_month_lock
  before insert or update or delete on absences
  for each row execute function public.guard_month_lock();

-- ----------------------------------------------------------------------------
-- Locking and unlocking.
--
-- Both are admin-only and both write an audit row. Unlocking in particular is
-- meant to feel like a deliberate act rather than a toggle: it reopens numbers
-- other people have already settled against.
-- ----------------------------------------------------------------------------

create function public.lock_month(
  p_household_id uuid,
  p_month        date,
  p_snapshot     jsonb
)
returns monthly_statements
language plpgsql
security invoker
set search_path = public
as $$
declare
  v_month  date := date_trunc('month', p_month)::date;
  v_result monthly_statements;
begin
  if not public.is_household_admin(p_household_id) then
    raise exception 'only an admin can lock a month' using errcode = 'insufficient_privilege';
  end if;

  insert into monthly_statements (household_id, month, snapshot, locked_at, locked_by)
  values (p_household_id, v_month, p_snapshot, now(), auth.uid())
  on conflict (household_id, month) do update
    set snapshot    = excluded.snapshot,
        locked_at   = now(),
        locked_by   = auth.uid(),
        unlocked_at = null,
        unlocked_by = null
  returning * into v_result;

  insert into audit_log (household_id, actor_profile_id, action, entity_type, entity_id, after, source)
  values (p_household_id, auth.uid(), 'lock_month', 'monthly_statement', v_result.id,
          jsonb_build_object('month', v_month), 'ui');

  return v_result;
end;
$$;

create function public.unlock_month(
  p_household_id uuid,
  p_month        date,
  p_reason       text
)
returns monthly_statements
language plpgsql
security invoker
set search_path = public
as $$
declare
  v_month  date := date_trunc('month', p_month)::date;
  v_result monthly_statements;
begin
  if not public.is_household_admin(p_household_id) then
    raise exception 'only an admin can unlock a month' using errcode = 'insufficient_privilege';
  end if;

  if p_reason is null or length(btrim(p_reason)) = 0 then
    raise exception 'unlocking a month requires a reason';
  end if;

  update monthly_statements
     set locked_at   = null,
         locked_by   = null,
         unlocked_at = now(),
         unlocked_by = auth.uid()
   where household_id = p_household_id and month = v_month
  returning * into v_result;

  if not found then
    raise exception 'no statement for % is locked', to_char(v_month, 'FMMonth YYYY');
  end if;

  insert into audit_log (household_id, actor_profile_id, action, entity_type, entity_id, after, source)
  values (p_household_id, auth.uid(), 'unlock_month', 'monthly_statement', v_result.id,
          jsonb_build_object('month', v_month, 'reason', p_reason), 'ui');

  return v_result;
end;
$$;
