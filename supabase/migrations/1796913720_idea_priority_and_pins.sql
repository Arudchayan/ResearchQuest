-- Migration: optional prioritization ratings and a pinned shortlist on ideas.
--
--  * priority_impact / priority_effort / priority_confidence: optional 1-5
--    ratings. The board scores an idea as impact x confidence / effort only
--    when all three are set; older ideas stay unscored.
--  * pin_order: position in the pinned shortlist (0 = first), NULL when the
--    idea is not pinned.
--
-- Ratings and pins are written with plain owner-scoped column updates (RLS
-- applies), so save_idea_with_links is unchanged and keeps these columns as
-- they are on every save.

ALTER TABLE public.ideas
  ADD COLUMN IF NOT EXISTS priority_impact smallint,
  ADD COLUMN IF NOT EXISTS priority_effort smallint,
  ADD COLUMN IF NOT EXISTS priority_confidence smallint,
  ADD COLUMN IF NOT EXISTS pin_order integer;

ALTER TABLE public.ideas
  DROP CONSTRAINT IF EXISTS ideas_priority_pin_check,
  ADD CONSTRAINT ideas_priority_pin_check CHECK (
    (priority_impact IS NULL OR priority_impact BETWEEN 1 AND 5)
    AND (priority_effort IS NULL OR priority_effort BETWEEN 1 AND 5)
    AND (priority_confidence IS NULL OR priority_confidence BETWEEN 1 AND 5)
    AND (pin_order IS NULL OR pin_order >= 0)
  );
