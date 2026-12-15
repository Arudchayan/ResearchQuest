-- Restore the two project collections as one transaction. The current
-- workspace import does not call this yet. It never grants XP or replaces
-- existing records, and no caller-supplied value selects the write owner.
CREATE FUNCTION public.restore_project_backup_pair(
  p_source_owner uuid, p_projects jsonb, p_milestones jsonb
)
RETURNS jsonb
LANGUAGE plpgsql
VOLATILE
SECURITY INVOKER
SET search_path = ''
AS $fn$
DECLARE
  owner_id CONSTANT uuid := auth.uid();
  projects public.research_projects[];
  milestones public.research_milestones[];
  project_ids jsonb;
  milestone_ids jsonb;
  added_projects integer;
  added_milestones integer;
  matched integer;
BEGIN
  IF owner_id IS NULL THEN
    RAISE EXCEPTION 'Sign in to restore projects' USING ERRCODE = '42501';
  END IF;
  IF p_source_owner IS NULL
    OR jsonb_typeof(p_projects) IS DISTINCT FROM 'array'
    OR jsonb_typeof(p_milestones) IS DISTINCT FROM 'array'
  THEN
    RAISE EXCEPTION 'A project backup must contain both collections and a source owner' USING ERRCODE = '22023';
  END IF;
  IF octet_length(p_projects::text) + octet_length(p_milestones::text) > 5 * 1024 * 1024
    OR jsonb_array_length(p_projects) + jsonb_array_length(p_milestones) > 5000
  THEN
    RAISE EXCEPTION 'Project backup exceeds the restore limit' USING ERRCODE = '22023';
  END IF;

  SELECT array_agg(p) INTO projects
    FROM jsonb_populate_recordset(NULL::public.research_projects, p_projects) AS p;
  SELECT array_agg(m) INTO milestones
    FROM jsonb_populate_recordset(NULL::public.research_milestones, p_milestones) AS m;

  IF EXISTS (SELECT 1 FROM unnest(projects) AS p WHERE
      p.id IS NULL OR p.user_id IS DISTINCT FROM p_source_owner OR p.name IS NULL)
    OR EXISTS (SELECT 1 FROM unnest(milestones) AS m WHERE
      m.id IS NULL OR m.user_id IS DISTINCT FROM p_source_owner OR m.title IS NULL)
    OR EXISTS (SELECT 1 FROM unnest(projects) AS p GROUP BY p.id HAVING count(*) > 1)
    OR EXISTS (SELECT 1 FROM unnest(milestones) AS m GROUP BY m.id HAVING count(*) > 1)
    OR EXISTS (SELECT 1 FROM unnest(milestones) AS m WHERE m.project_id IS NOT NULL
      AND NOT EXISTS (SELECT 1 FROM unnest(projects) AS p WHERE p.id = m.project_id))
  THEN
    RAISE EXCEPTION 'Invalid project backup ownership, duplicate ID, or missing milestone parent' USING ERRCODE = '22023';
  END IF;

  -- Keep IDs on a same-account restore. Namespace cross-account IDs by both
  -- accounts and collection so a retry after a lost response is a no-op.
  SELECT COALESCE(jsonb_object_agg(p.id::text, CASE WHEN owner_id = p_source_owner THEN p.id
    ELSE md5('rq-project:' || owner_id || ':' || p_source_owner || ':' || p.id)::uuid END), '{}'::jsonb)
    INTO project_ids FROM unnest(projects) AS p;
  SELECT COALESCE(jsonb_object_agg(m.id::text, CASE WHEN owner_id = p_source_owner THEN m.id
    ELSE md5('rq-milestone:' || owner_id || ':' || p_source_owner || ':' || m.id)::uuid END), '{}'::jsonb)
    INTO milestone_ids FROM unnest(milestones) AS m;

  INSERT INTO public.research_projects (id, user_id, name, description, status, start_date, target_date, created_at, updated_at)
    SELECT (project_ids ->> p.id::text)::uuid, owner_id, p.name, p.description, p.status,
      p.start_date, p.target_date, p.created_at, p.updated_at
    FROM unnest(projects) AS p ORDER BY (project_ids ->> p.id::text)
    ON CONFLICT (id) DO NOTHING;
  GET DIAGNOSTICS added_projects = ROW_COUNT;

  -- Do not quietly attach to a conflicting ID (even if a conflict is hidden
  -- by RLS). Lock our resolved parent rows through the child insert.
  PERFORM 1 FROM public.research_projects AS existing
    JOIN unnest(projects) AS p ON existing.id = (project_ids ->> p.id::text)::uuid
    WHERE existing.user_id = owner_id
    ORDER BY existing.id FOR KEY SHARE OF existing;
  GET DIAGNOSTICS matched = ROW_COUNT;
  IF matched <> jsonb_array_length(p_projects) THEN
    RAISE EXCEPTION 'A project ID could not be restored' USING ERRCODE = '23000';
  END IF;

  INSERT INTO public.research_milestones (id, user_id, project_id, title, description, completed, xp_reward, completed_at, created_at)
    SELECT (milestone_ids ->> m.id::text)::uuid, owner_id, (project_ids ->> m.project_id::text)::uuid,
      m.title, m.description, m.completed, m.xp_reward, m.completed_at, m.created_at
    FROM unnest(milestones) AS m ORDER BY (milestone_ids ->> m.id::text)
    ON CONFLICT (id) DO NOTHING;
  GET DIAGNOSTICS added_milestones = ROW_COUNT;

  PERFORM 1 FROM public.research_milestones AS existing
    JOIN unnest(milestones) AS m ON existing.id = (milestone_ids ->> m.id::text)::uuid
    WHERE existing.user_id = owner_id
      AND existing.project_id IS NOT DISTINCT FROM (project_ids ->> m.project_id::text)::uuid
    ORDER BY existing.id FOR SHARE OF existing;
  GET DIAGNOSTICS matched = ROW_COUNT;
  IF matched <> jsonb_array_length(p_milestones) THEN
    RAISE EXCEPTION 'A milestone ID or its project relationship could not be restored' USING ERRCODE = '23000';
  END IF;

  RETURN jsonb_build_object(
    'projectsImported', added_projects, 'milestonesImported', added_milestones,
    'projectsSkipped', jsonb_array_length(p_projects) - added_projects,
    'milestonesSkipped', jsonb_array_length(p_milestones) - added_milestones
  );
END;
$fn$;

REVOKE ALL ON FUNCTION public.restore_project_backup_pair(uuid, jsonb, jsonb) FROM PUBLIC, anon, service_role;
GRANT EXECUTE ON FUNCTION public.restore_project_backup_pair(uuid, jsonb, jsonb) TO authenticated;

-- Rollback, before a client calls this RPC:
-- DROP FUNCTION IF EXISTS public.restore_project_backup_pair(uuid, jsonb, jsonb);
