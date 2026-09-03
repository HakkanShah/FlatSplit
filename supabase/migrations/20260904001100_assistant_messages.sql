-- ============================================================================
-- FlatSplit 0011 -- assistant conversation history
--
-- The Chat screen needs the conversation to survive a reload, and read-only
-- questions ("Suman ne is mahine kitna khaya?") leave no other trace: they
-- write nothing to the ledger, so without this table they would vanish the
-- moment the page refreshed.
--
-- It is also the record of what the parser was actually asked. When a draft
-- comes out wrong, the row here holds the sentence that produced it next to
-- the tool that was chosen, which is the pair you need to fix the prompt.
-- ============================================================================

create type assistant_role as enum ('user', 'assistant');

create table assistant_messages (
  id                bigserial primary key,
  household_id      uuid not null references households (id) on delete cascade,
  -- Who said it. Null for an assistant turn.
  member_id         uuid references members (id) on delete set null,
  role              assistant_role not null,
  body              text not null,
  -- 'utterance' | 'draft' | 'answer' | 'clarification' | 'fallback' | 'error'
  kind              text not null default 'utterance',
  -- The answer rows or draft preview, so the transcript renders the same way
  -- it did live rather than as a bare sentence.
  payload           jsonb,
  pending_action_id uuid references pending_actions (id) on delete set null,
  created_at        timestamptz not null default now()
);

create index assistant_messages_household_idx
  on assistant_messages (household_id, created_at desc);

alter table assistant_messages enable row level security;

-- The whole flat reads the conversation: someone should be able to see the
-- draft a flatmate dictated and confirm it themselves.
create policy assistant_messages_select on assistant_messages for select to authenticated
  using (public.is_household_member(household_id));

create policy assistant_messages_insert on assistant_messages for insert to authenticated
  with check (public.is_household_member(household_id));

-- Append-only, like the audit log. A transcript that can be edited after the
-- fact is not a transcript.
create rule assistant_messages_no_update as on update to assistant_messages do instead nothing;
create rule assistant_messages_no_delete as on delete to assistant_messages do instead nothing;
