-- Topic kind on the account record, plus topic-local rationale and pins on the
-- junction rows. Every column is nullable, so existing clients keep working and
-- existing row-level security (owner-only, FOR ALL on the junctions) covers it.
-- A NULL kind means "not classified yet" and reads as Research.
ALTER TABLE public.topics
  ADD COLUMN IF NOT EXISTS kind text;

ALTER TABLE public.topics
  DROP CONSTRAINT IF EXISTS topics_kind_check;

ALTER TABLE public.topics
  ADD CONSTRAINT topics_kind_check
  CHECK (kind IS NULL OR kind IN ('research', 'area', 'subject'));

ALTER TABLE public.topic_papers
  ADD COLUMN IF NOT EXISTS memo text,
  ADD COLUMN IF NOT EXISTS pinned_at timestamptz;

ALTER TABLE public.topic_papers
  DROP CONSTRAINT IF EXISTS topic_papers_memo_check;

ALTER TABLE public.topic_papers
  ADD CONSTRAINT topic_papers_memo_check
  CHECK (memo IS NULL OR char_length(memo) <= 500);

ALTER TABLE public.topic_notes
  ADD COLUMN IF NOT EXISTS pinned_at timestamptz;

ALTER TABLE public.topic_ideas
  ADD COLUMN IF NOT EXISTS pinned_at timestamptz;
