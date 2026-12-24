-- The owner's own triage record on a Feed lead, independent of its status: a
-- note, why it was dismissed, a priority pin and a day to come back to it.
-- Every column is nullable, so existing clients and the ingest API keep working,
-- and the owner-only row-level security and grants on feed_items cover them.
ALTER TABLE public.feed_items
  ADD COLUMN IF NOT EXISTS triage_note text,
  ADD COLUMN IF NOT EXISTS dismiss_reason text,
  ADD COLUMN IF NOT EXISTS pinned_at timestamptz,
  ADD COLUMN IF NOT EXISTS snoozed_until date;

ALTER TABLE public.feed_items
  DROP CONSTRAINT IF EXISTS feed_items_triage_note_check;

ALTER TABLE public.feed_items
  ADD CONSTRAINT feed_items_triage_note_check
  CHECK (triage_note IS NULL OR char_length(triage_note) <= 1000);

ALTER TABLE public.feed_items
  DROP CONSTRAINT IF EXISTS feed_items_dismiss_reason_check;

ALTER TABLE public.feed_items
  ADD CONSTRAINT feed_items_dismiss_reason_check
  CHECK (dismiss_reason IS NULL OR dismiss_reason IN
    ('outside_scope', 'already_considered', 'insufficient_detail', 'other'));
