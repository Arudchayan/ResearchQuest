-- Keep existing research_goals rows manual by default. No new data table.
ALTER TABLE public.research_goals
  ADD COLUMN progress_source text NOT NULL DEFAULT 'manual'
    CHECK (progress_source IN ('manual', 'papers_added', 'notes_created', 'focus_minutes'));

-- Keep goals in the same read snapshot as the other selected records.
-- Read the current backup format's records and relationships from one MVCC
-- snapshot. This is a read-only primitive, not a delete precondition or a
-- change to the client backup flow. No owner id is accepted from the caller.
CREATE OR REPLACE FUNCTION public.read_backup_snapshot()
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY INVOKER
SET search_path = ''
AS $fn$
DECLARE
  owner_id CONSTANT uuid := auth.uid();
BEGIN
  IF owner_id IS NULL THEN
    RAISE EXCEPTION 'Sign in to read a backup snapshot' USING ERRCODE = '42501';
  END IF;

  -- One SELECT, not one request per table. Scalar JSON bypasses PostgREST's
  -- row limit without paging (which would acquire a new snapshot per page).
  RETURN (
    SELECT jsonb_build_object(
      'user', (SELECT jsonb_build_object(
        'id', p.id, 'username', p.username, 'total_xp', p.total_xp,
        'current_level', p.current_level, 'current_streak', p.current_streak,
        'longest_streak', p.longest_streak, 'last_activity_date', p.last_activity_date,
        'streak_freeze_tokens', p.streak_freeze_tokens, 'active_boost', p.active_boost,
        'rest_days', p.rest_days, 'auto_create_reading_tasks', p.auto_create_reading_tasks,
        'theme_preference', p.theme_preference, 'notes_count', p.notes_count,
        'papers_count', p.papers_count, 'tasks_completed_count', p.tasks_completed_count,
        'papers_with_insights_count', p.papers_with_insights_count,
        'created_at', p.created_at, 'updated_at', p.updated_at
      ) FROM public.user_profiles AS p WHERE p.id = owner_id),
      'notes', (SELECT COALESCE(jsonb_agg(n ORDER BY n.id), '[]'::jsonb)
        FROM public.notes AS n WHERE n.user_id = owner_id),
      'papers', (SELECT COALESCE(jsonb_agg(p ORDER BY p.id), '[]'::jsonb)
        FROM public.papers AS p WHERE p.user_id = owner_id),
      'ideas', (SELECT COALESCE(jsonb_agg(i ORDER BY i.id), '[]'::jsonb)
        FROM public.ideas AS i WHERE i.user_id = owner_id),
      'tasks', (SELECT COALESCE(jsonb_agg(t ORDER BY t.id), '[]'::jsonb)
        FROM public.tasks AS t WHERE t.user_id = owner_id),
      'topics', (SELECT COALESCE(jsonb_agg(t ORDER BY t.id), '[]'::jsonb)
        FROM public.topics AS t WHERE t.user_id = owner_id),
      'topicNotes', (SELECT COALESCE(jsonb_agg(j ORDER BY j.id), '[]'::jsonb)
        FROM public.topic_notes AS j WHERE j.user_id = owner_id),
      'topicPapers', (SELECT COALESCE(jsonb_agg(j ORDER BY j.id), '[]'::jsonb)
        FROM public.topic_papers AS j WHERE j.user_id = owner_id),
      'topicIdeas', (SELECT COALESCE(jsonb_agg(j ORDER BY j.id), '[]'::jsonb)
        FROM public.topic_ideas AS j WHERE j.user_id = owner_id),
      'researchGoals', (SELECT COALESCE(jsonb_agg(g ORDER BY g.id), '[]'::jsonb)
        FROM public.research_goals AS g WHERE g.user_id = owner_id),
      'topicQuests', (SELECT COALESCE(jsonb_agg(q ORDER BY q.id), '[]'::jsonb)
        FROM public.topic_quests AS q WHERE q.user_id = owner_id)
    )
  );
END;
$fn$;

REVOKE ALL ON FUNCTION public.read_backup_snapshot() FROM PUBLIC, anon, service_role;
GRANT EXECUTE ON FUNCTION public.read_backup_snapshot() TO authenticated;
