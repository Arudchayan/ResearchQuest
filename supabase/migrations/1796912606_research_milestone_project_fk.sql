-- Bind each research milestone to a project owned by the same account, and
-- remove a project's milestones with it (#1568). research_milestones.project_id
-- was a bare UUID, so first detach (never delete) milestones whose project is
-- missing or belongs to another account. Detached milestones keep their data
-- and stay visible to their owner in backups.
UPDATE public.research_milestones AS m
  SET project_id = NULL
  WHERE m.project_id IS NOT NULL
    AND NOT EXISTS (
      SELECT 1 FROM public.research_projects AS p
      WHERE p.id = m.project_id AND p.user_id IS NOT DISTINCT FROM m.user_id
    );

-- A composite key lets the milestone FK also require the same owner, so a
-- milestone can never be attached to another account's project ID.
ALTER TABLE public.research_projects
  ADD CONSTRAINT research_projects_id_user_id_key UNIQUE (id, user_id);

ALTER TABLE public.research_milestones
  ADD CONSTRAINT research_milestones_project_owner_fkey
  FOREIGN KEY (project_id, user_id)
  REFERENCES public.research_projects (id, user_id)
  ON DELETE CASCADE;

-- Covers the FK (cascade lookups) and the per-project milestone read.
CREATE INDEX IF NOT EXISTS idx_research_milestones_project_id
  ON public.research_milestones (project_id, user_id);

-- Owner-scoped UPDATE policies with an explicit WITH CHECK, so a row cannot
-- be moved to another account.
DROP POLICY IF EXISTS "Users can update own projects" ON public.research_projects;
CREATE POLICY "Users can update own projects"
  ON public.research_projects FOR UPDATE
  USING ((select auth.uid()) = user_id)
  WITH CHECK ((select auth.uid()) = user_id);

DROP POLICY IF EXISTS "Users can update own milestones" ON public.research_milestones;
CREATE POLICY "Users can update own milestones"
  ON public.research_milestones FOR UPDATE
  USING ((select auth.uid()) = user_id)
  WITH CHECK ((select auth.uid()) = user_id);

-- Rollback (detached project_id values are not restored):
-- 1. Re-run the two "Users can update own ..." policy blocks for
--    research_projects and research_milestones from
--    1765100000_rls_initplan_and_topic_fk_indexes.sql (USING only).
-- 2. DROP INDEX IF EXISTS public.idx_research_milestones_project_id;
-- 3. ALTER TABLE public.research_milestones DROP CONSTRAINT IF EXISTS research_milestones_project_owner_fkey;
-- 4. ALTER TABLE public.research_projects DROP CONSTRAINT IF EXISTS research_projects_id_user_id_key;
