-- Backend prerequisite for restorable project editing (#1568). Keep the
-- existing download endpoint untouched until the client can round-trip both
-- collections. The STABLE invoker reads every collection at one MVCC snapshot.
CREATE FUNCTION public.read_backup_snapshot_with_projects()
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path = ''
AS $fn$
  SELECT public.read_backup_snapshot() || jsonb_build_object(
    'researchProjects', (
      SELECT COALESCE(jsonb_agg(p ORDER BY p.id), '[]'::jsonb)
      FROM public.research_projects AS p
      WHERE p.user_id = (SELECT auth.uid())
    ),
    'researchMilestones', (
      SELECT COALESCE(jsonb_agg(m ORDER BY m.id), '[]'::jsonb)
      FROM public.research_milestones AS m
      WHERE m.user_id = (SELECT auth.uid())
    )
  );
$fn$;

REVOKE ALL ON FUNCTION public.read_backup_snapshot_with_projects() FROM PUBLIC, anon, service_role;
GRANT EXECUTE ON FUNCTION public.read_backup_snapshot_with_projects() TO authenticated;

-- Rollback (before any client depends on this RPC):
-- DROP FUNCTION IF EXISTS public.read_backup_snapshot_with_projects();
