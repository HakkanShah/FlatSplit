-- ============================================================================
-- FlatSplit 0015 -- an append-only table holds no foreign keys
--
-- Found by probing the live database: **deleting a user account was
-- impossible**, and the error was unreadable --
--
--   referential integrity query on "profiles" from constraint
--   "audit_log_actor_profile_id_fkey" on "audit_log" gave unexpected result
--
-- The cause is an interaction between two things that are individually
-- correct. `audit_log` and `assistant_messages` are append-only, enforced with
-- `do instead nothing` rules on UPDATE and DELETE. But both carry foreign keys
-- with referential *actions* -- `on delete set null`, `on delete cascade` --
-- and those actions are implemented as ordinary UPDATEs and DELETEs against
-- the referencing table. The rules silently swallow them, Postgres notices the
-- row it asked to be changed was not changed, and the whole delete fails.
--
-- Five constraints were affected, so deleting an auth user, a member, a
-- household or a pending action would all have failed the first time anyone
-- tried it:
--
--   audit_log.household_id            -> households      on delete cascade
--   audit_log.actor_profile_id        -> profiles        on delete set null
--   assistant_messages.household_id   -> households      on delete cascade
--   assistant_messages.member_id      -> members         on delete set null
--   assistant_messages.pending_action_id -> pending_actions on delete set null
--
-- The fix is to drop the foreign keys and keep the columns. That is not a
-- concession: it is what an audit trail should do. "Hakkan voided this meal"
-- stays true after Hakkan deletes his account, and a record that can be
-- rewritten by a cascade was never immutable in the first place. The ids
-- become historical facts rather than live references.
--
-- What still guarantees correctness at write time:
--   * the RLS policies, which check `is_household_member(household_id)` on
--     every insert -- so a row cannot be filed against someone else's flat;
--   * the write API, which only ever passes ids it has just used itself.
--
-- Rule for anything added later: **if a table is append-only, it gets no
-- foreign key constraints.**
-- ============================================================================

alter table audit_log
  drop constraint if exists audit_log_household_id_fkey,
  drop constraint if exists audit_log_actor_profile_id_fkey;

alter table assistant_messages
  drop constraint if exists assistant_messages_household_id_fkey,
  drop constraint if exists assistant_messages_member_id_fkey,
  drop constraint if exists assistant_messages_pending_action_id_fkey;

comment on column audit_log.actor_profile_id is
  'Who did it, as a historical fact. Deliberately not a foreign key: this table is append-only, so a referential action could never rewrite it, and the actor may since have deleted their account.';

comment on column assistant_messages.member_id is
  'Who said it, as a historical fact. Deliberately not a foreign key -- see audit_log.actor_profile_id.';
