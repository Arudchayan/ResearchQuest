-- Grant every achievement the caller has earned, evaluated on the server.
--
-- The client calls this on profile open and (debounced) after XP actions.
-- It takes no arguments: the owner is auth.uid(), and each rule reads only
-- the caller's own rows in papers, notes, tasks, focus_sessions, daily_logs
-- and user_profiles.current_streak. Rows are inserted once per
-- (user_id, achievement_type) through uq_research_achievements_user_type
-- (1765001000 / 1765700000), and catalogue XP is credited only for rows this
-- call inserted, so repeating the call (or racing award_achievement_xp)
-- grants and credits each badge once.
--
-- Clients still cannot INSERT/UPDATE/DELETE research_achievements
-- (1765800000 revoked the privileges and dropped the write policies); this
-- SECURITY DEFINER function is the only new writer. Hardening follows
-- 1765000000 / 1765800000: empty search_path, schema-qualified names,
-- EXECUTE revoked from PUBLIC/anon, granted to authenticated.
--
-- The five original badge types, titles, descriptions, XP and rules match
-- award_achievement_xp (1765800000 section E) exactly; the client catalogue
-- (src/utils/achievements.ts) mirrors this list and its version.
-- Catalogue version: 2.

CREATE FUNCTION public.grant_achievements()
RETURNS TABLE (
  badge_type TEXT,
  badge_title TEXT,
  badge_xp INTEGER,
  total_xp INTEGER,
  current_level INTEGER
)
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = ''
AS $fn$
DECLARE
  v_uid CONSTANT UUID := auth.uid();
  v_papers INTEGER;
  v_insight_papers INTEGER;
  v_notes INTEGER;
  v_tasks_done INTEGER;
  v_focus INTEGER;
  v_active_days INTEGER;
  v_streak INTEGER;
  v_granted JSONB;
  v_xp INTEGER;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'permission denied' USING ERRCODE = '42501';
  END IF;

  SELECT COALESCE(p.current_streak, 0) INTO v_streak
  FROM public.user_profiles AS p
  WHERE p.id = v_uid;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'profile not found for user %', v_uid;
  END IF;

  SELECT count(*), count(*) FILTER (WHERE NULLIF(btrim(p.key_insights), '') IS NOT NULL)
  INTO v_papers, v_insight_papers
  FROM public.papers AS p WHERE p.user_id = v_uid;
  SELECT count(*) INTO v_notes FROM public.notes AS n WHERE n.user_id = v_uid;
  SELECT count(*) INTO v_tasks_done
  FROM public.tasks AS t WHERE t.user_id = v_uid AND t.completed IS TRUE;
  -- Same 25-minute minimum as the client's FOCUS_MIN_SESSION_MINUTES.
  SELECT count(*) INTO v_focus
  FROM public.focus_sessions AS f WHERE f.user_id = v_uid AND f.duration_seconds >= 25 * 60;
  -- daily_logs is written only by award_xp (one row per credited local day).
  SELECT count(DISTINCT d.date) INTO v_active_days
  FROM public.daily_logs AS d WHERE d.user_id = v_uid;

  WITH catalogue (achievement_type, title, description, xp, eligible) AS (
    VALUES
      ('first_paper', 'First Paper', 'Added your first research paper', 50, v_papers >= 1),
      ('research_streak_7', 'Research Streak', '7 days consecutive research activity', 100, v_streak >= 7),
      ('note_master', 'Note Master', 'Written 50 notes', 200, v_notes >= 50),
      ('task_warrior', 'Task Warrior', 'Completed 25 tasks', 150, v_tasks_done >= 25),
      ('insight_collector', 'Insight Collector', 'Added insights from 10 papers', 120, v_insight_papers >= 10),
      ('first_note', 'First Note', 'Wrote your first note', 20, v_notes >= 1),
      ('note_taker_10', 'Note Taker', 'Written 10 notes', 50, v_notes >= 10),
      ('first_task_done', 'Task Starter', 'Completed your first task', 20, v_tasks_done >= 1),
      ('library_builder_25', 'Library Builder', 'Added 25 research papers', 100, v_papers >= 25),
      ('first_focus', 'Deep Focus', 'Completed a 25-minute focus session', 25, v_focus >= 1),
      ('focus_regular_5', 'Focus Regular', 'Completed 5 focus sessions', 75, v_focus >= 5),
      ('active_days_30', 'Dedicated Researcher', 'Earned XP on 30 different days', 150, v_active_days >= 30)
  ),
  granted AS (
    INSERT INTO public.research_achievements AS ra
      (user_id, achievement_type, title, description, xp_awarded)
    SELECT v_uid, c.achievement_type, c.title, c.description, c.xp
    FROM catalogue AS c
    WHERE c.eligible
    ORDER BY c.achievement_type
    ON CONFLICT (user_id, achievement_type) DO NOTHING
    RETURNING ra.achievement_type, ra.title, ra.xp_awarded
  )
  SELECT
    COALESCE(jsonb_agg(jsonb_build_object(
      'type', g.achievement_type, 'title', g.title, 'xp', g.xp_awarded
    ) ORDER BY g.achievement_type), '[]'::jsonb),
    COALESCE(sum(g.xp_awarded), 0)::INTEGER
  INTO v_granted, v_xp
  FROM granted AS g;

  IF jsonb_array_length(v_granted) = 0 THEN
    RETURN;
  END IF;

  UPDATE public.user_profiles AS p
  SET
    total_xp = COALESCE(p.total_xp, 0) + v_xp,
    current_level = ((COALESCE(p.total_xp, 0) + v_xp) / 500) + 1
  WHERE p.id = v_uid
  RETURNING p.total_xp, p.current_level
  INTO total_xp, current_level;

  FOR badge_type, badge_title, badge_xp IN
    SELECT e ->> 'type', e ->> 'title', (e ->> 'xp')::INTEGER
    FROM jsonb_array_elements(v_granted) AS e
  LOOP
    RETURN NEXT;
  END LOOP;
END;
$fn$;

REVOKE ALL ON FUNCTION public.grant_achievements() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.grant_achievements() FROM anon;
GRANT EXECUTE ON FUNCTION public.grant_achievements() TO authenticated;
GRANT EXECUTE ON FUNCTION public.grant_achievements() TO service_role;

COMMENT ON FUNCTION public.grant_achievements() IS
  'Grants every catalogue (v2) achievement auth.uid() is eligible for from papers/notes/tasks/focus_sessions/daily_logs/current_streak; one row per (user, type); credits catalogue XP for newly inserted rows only and returns them.';

-- Rollback (manual, do not run in this file). Before a client calls the RPC
-- this is a plain drop. Afterwards the client falls back to reading recorded
-- rows; already granted rows and the XP they credited are kept on purpose
-- (deleting them would need a reviewed XP correction):
--
--   DROP FUNCTION IF EXISTS public.grant_achievements();
