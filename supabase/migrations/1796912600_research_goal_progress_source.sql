-- Keep existing research_goals rows manual by default. No new data table.
ALTER TABLE public.research_goals
  ADD COLUMN progress_source text NOT NULL DEFAULT 'manual'
    CHECK (progress_source IN ('manual', 'papers_added', 'notes_created', 'focus_minutes'));
