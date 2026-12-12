-- A full workspace backup must not combine several PostgREST snapshots.
-- Keep this read-only endpoint separate from every destructive operation.
CREATE FUNCTION public.research_backup_snapshot()
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY INVOKER
SET search_path = ''
AS $$
DECLARE
  owner_id uuid := auth.uid();
  backup jsonb;
BEGIN
  IF owner_id IS NULL THEN
    RAISE EXCEPTION 'Authentication required' USING ERRCODE = '42501';
  END IF;

  -- Profile, parent rows and links share a single statement's MVCC snapshot.
  SELECT jsonb_build_object(
    'ownerId', owner_id,
    'user', (SELECT jsonb_build_object(
      'id', p.id, 'username', p.username,
      'total_xp', p.total_xp, 'current_level', p.current_level,
      'current_streak', p.current_streak, 'longest_streak', p.longest_streak,
      'last_activity_date', p.last_activity_date, 'streak_freeze_tokens', p.streak_freeze_tokens,
      'active_boost', p.active_boost, 'rest_days', p.rest_days,
      'auto_create_reading_tasks', p.auto_create_reading_tasks, 'theme_preference', p.theme_preference,
      'notes_count', p.notes_count, 'papers_count', p.papers_count,
      'tasks_completed_count', p.tasks_completed_count, 'papers_with_insights_count', p.papers_with_insights_count,
      'created_at', p.created_at, 'updated_at', p.updated_at
    ) FROM public.user_profiles AS p WHERE p.id = owner_id),
    'rows', jsonb_build_object(
      'notes', COALESCE((SELECT jsonb_agg(to_jsonb(t) ORDER BY t.id) FROM public.notes AS t WHERE t.user_id = owner_id), '[]'::jsonb),
      'papers', COALESCE((SELECT jsonb_agg(to_jsonb(t) ORDER BY t.id) FROM public.papers AS t WHERE t.user_id = owner_id), '[]'::jsonb),
      'ideas', COALESCE((SELECT jsonb_agg(to_jsonb(t) ORDER BY t.id) FROM public.ideas AS t WHERE t.user_id = owner_id), '[]'::jsonb),
      'tasks', COALESCE((SELECT jsonb_agg(to_jsonb(t) ORDER BY t.id) FROM public.tasks AS t WHERE t.user_id = owner_id), '[]'::jsonb),
      'topics', COALESCE((SELECT jsonb_agg(to_jsonb(t) ORDER BY t.id) FROM public.topics AS t WHERE t.user_id = owner_id), '[]'::jsonb),
      'topicNotes', COALESCE((SELECT jsonb_agg(to_jsonb(t) ORDER BY t.id) FROM public.topic_notes AS t WHERE t.user_id = owner_id), '[]'::jsonb),
      'topicPapers', COALESCE((SELECT jsonb_agg(to_jsonb(t) ORDER BY t.id) FROM public.topic_papers AS t WHERE t.user_id = owner_id), '[]'::jsonb),
      'topicIdeas', COALESCE((SELECT jsonb_agg(to_jsonb(t) ORDER BY t.id) FROM public.topic_ideas AS t WHERE t.user_id = owner_id), '[]'::jsonb),
      'topicQuests', COALESCE((SELECT jsonb_agg(to_jsonb(t) ORDER BY t.id) FROM public.topic_quests AS t WHERE t.user_id = owner_id), '[]'::jsonb)
    )
  ) INTO backup;
  RETURN backup;
END;
$$;

REVOKE ALL ON FUNCTION public.research_backup_snapshot() FROM PUBLIC, anon, service_role;
GRANT EXECUTE ON FUNCTION public.research_backup_snapshot() TO authenticated;
