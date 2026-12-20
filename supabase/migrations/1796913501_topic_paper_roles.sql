-- Topic-local reading role for a paper linked to a topic. The role lives on the
-- junction row, so the same paper can be a starting point in one topic and
-- competing evidence in another without touching the paper itself.
ALTER TABLE public.topic_papers
  ADD COLUMN IF NOT EXISTS role text;

ALTER TABLE public.topic_papers
  DROP CONSTRAINT IF EXISTS topic_papers_role_check;

ALTER TABLE public.topic_papers
  ADD CONSTRAINT topic_papers_role_check
  CHECK (role IS NULL OR role IN ('starting_point', 'supporting_evidence', 'competing_evidence'));
