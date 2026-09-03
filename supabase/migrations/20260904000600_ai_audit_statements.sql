-- ============================================================================
-- FlatSplit 0006 -- pending actions, audit log, monthly statements
--
-- `pending_actions` is the airlock between the language model and the ledger.
-- The model never writes to a domain table. It produces a row here; a human
-- reads the preview and taps Confirm; a server action applies it in one
-- transaction and stamps `applied_entity_id` back onto this row.
-- ============================================================================

create table pending_actions (
  id                  uuid primary key default gen_random_uuid(),
  household_id        uuid not null references households (id) on delete cascade,
  created_by          uuid references profiles (id) on delete set null,
  raw_input           text not null,
  -- Which tool the model called: log_vendor_meal, log_bill, record_payment, ...
  tool_name           text not null,
  -- The model's structured output, after Zod validation. Contains quantities
  -- and references -- never money the model computed.
  parsed_payload      jsonb not null,
  -- The human-readable diff rendered on the confirm sheet: resolved names,
  -- resolved prices, and the per-person amounts the money engine computed.
  preview             jsonb not null default '{}'::jsonb,
  -- Blocking problems and soft warnings, each with a code the UI can act on.
  warnings            jsonb not null default '[]'::jsonb,
  status              pending_action_status not null default 'pending',
  applied_entity_type text,
  applied_entity_id   uuid,
  -- Applying the same action twice is a no-op that returns the original
  -- entity. A unique key is what makes that possible: a double-tap on Confirm,
  -- or a retried request, cannot produce two dinners.
  idempotency_key     text not null unique,
  created_at          timestamptz not null default now(),
  -- Stale drafts are meaningless -- prices and rosters move on. A daily cron
  -- expires anything past this.
  expires_at          timestamptz not null default now() + interval '24 hours',

  constraint pending_actions_applied_has_entity check (
    status <> 'applied' or (applied_entity_type is not null and applied_entity_id is not null)
  )
);

create index pending_actions_household_idx
  on pending_actions (household_id, created_at desc);
create index pending_actions_open_idx
  on pending_actions (expires_at)
  where status = 'pending';

-- Append-only. Every confirmed write, every void, every lock.
create table audit_log (
  id               bigserial primary key,
  household_id     uuid not null references households (id) on delete cascade,
  actor_profile_id uuid references profiles (id) on delete set null,
  action           text not null,
  entity_type      text not null,
  entity_id        uuid,
  before           jsonb,
  after            jsonb,
  source           audit_source not null default 'ui',
  created_at       timestamptz not null default now()
);

create index audit_log_household_idx on audit_log (household_id, created_at desc);
create index audit_log_entity_idx on audit_log (entity_type, entity_id);

-- Append-only is enforced, not merely intended: an audit trail that can be
-- rewritten is not an audit trail.
create rule audit_log_no_update as on update to audit_log do instead nothing;
create rule audit_log_no_delete as on delete to audit_log do instead nothing;

-- A frozen month.
--
-- `snapshot` holds the entire computation -- every per-person food total, every
-- bill share, the settlement -- as it stood at lock time. The statement is
-- therefore reproducible byte-for-byte even if the underlying rows are later
-- voided or corrected, which is the point of locking at all.
create table monthly_statements (
  id           uuid primary key default gen_random_uuid(),
  household_id uuid not null references households (id) on delete cascade,
  -- Always the first of the month.
  month        date not null,
  snapshot     jsonb not null,
  locked_at    timestamptz,
  locked_by    uuid references profiles (id) on delete set null,
  unlocked_at  timestamptz,
  unlocked_by  uuid references profiles (id) on delete set null,
  created_at   timestamptz not null default now(),

  constraint monthly_statements_month_is_first check (extract(day from month) = 1),
  constraint monthly_statements_unique_month unique (household_id, month)
);

create index monthly_statements_household_idx on monthly_statements (household_id, month desc);
