-- ============================================================================
-- FlatSplit 0001 -- extensions and enums
--
-- Conventions that hold across every migration in this directory:
--
--   * Money is `bigint` paise. There is no `numeric` and no `float8` anywhere
--     near an amount. Column names always end in `_paise` so a review can spot
--     a violation by grep alone.
--   * Quantities are `numeric(8,2)` -- a plate can be halved, and 0.1 + 0.2 in
--     a float column would not equal 0.3.
--   * Event times are `timestamptz`; "which day's meal" is a plain `date`. They
--     are different questions and conflating them is how you charge somebody
--     for a dinner they ate on a different day.
--   * Nothing is hard-deleted. Entries move to `void` and leave an audit row.
-- ============================================================================

-- Required for the exclusion constraint that stops two menu prices for the
-- same item from covering the same day.
create extension if not exists btree_gist;

create type meal_type     as enum ('lunch', 'dinner', 'other');
create type meal_source   as enum ('vendor', 'home_cooked');
create type bill_category as enum (
  'rent', 'electricity', 'gas_cylinder', 'wifi', 'water', 'grocery', 'other'
);
create type split_rule    as enum ('equal', 'by_present_days', 'custom');
create type entry_status  as enum ('pending', 'confirmed', 'void');

-- Any member may write; destructive actions (void, lock, unlock, removing a
-- member) additionally require admin.
create type member_role   as enum ('admin', 'member');

create type payment_method as enum ('upi', 'cash', 'other');

create type pending_action_status as enum ('pending', 'applied', 'rejected', 'expired');

-- Where a write came from, for the audit trail. 'ai' means it originated in a
-- parsed utterance -- though a human still pressed Confirm.
create type audit_source  as enum ('ui', 'ai', 'system');
