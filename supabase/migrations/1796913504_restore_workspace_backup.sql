-- Restore the core workspace collections of a backup as one transaction.
-- A failure on any collection (including the last link insert) rolls back every
-- earlier insert in the same call. Rows are inserted for the signed-in account
-- only (SECURITY INVOKER, so row-level security still applies), existing rows
-- and rows that would break a unique constraint are skipped, never replaced.
CREATE FUNCTION public.restore_workspace_backup(p_data jsonb)
RETURNS jsonb
LANGUAGE plpgsql
VOLATILE
SECURITY INVOKER
SET search_path = ''
AS $fn$
DECLARE
  owner_id CONSTANT uuid := auth.uid();
  -- Parents first so links and quests can reference them.
  tables CONSTANT text[] := ARRAY[
    'topics', 'notes', 'papers', 'ideas', 'tasks', 'research_goals',
    'topic_quests', 'topic_notes', 'topic_papers', 'topic_ideas'
  ];
  tbl text;
  rows jsonb;
  cols text;
  unknown_key text;
  total integer;
  added integer;
  row_added integer;
  item jsonb;
  not_restored integer := 0;
  not_restored_total integer := 0;
  imported_total integer := 0;
  skipped_total integer := 0;
  per_table jsonb := '{}'::jsonb;
BEGIN
  IF owner_id IS NULL THEN
    RAISE EXCEPTION 'Sign in to restore a backup' USING ERRCODE = '42501';
  END IF;
  IF jsonb_typeof(p_data) IS DISTINCT FROM 'object' THEN
    RAISE EXCEPTION 'A workspace backup must be an object of collections' USING ERRCODE = '22023';
  END IF;
  IF octet_length(p_data::text) > 20 * 1024 * 1024 THEN
    RAISE EXCEPTION 'Workspace backup exceeds the restore limit' USING ERRCODE = '22023';
  END IF;

  FOREACH tbl IN ARRAY tables LOOP
    rows := p_data -> tbl;
    IF rows IS NULL OR jsonb_typeof(rows) = 'null' THEN CONTINUE; END IF;
    IF jsonb_typeof(rows) <> 'array' THEN
      RAISE EXCEPTION 'Collection % must be an array', tbl USING ERRCODE = '22023';
    END IF;
    total := jsonb_array_length(rows);
    IF total = 0 THEN CONTINUE; END IF;

    IF EXISTS (SELECT 1 FROM jsonb_array_elements(rows) AS e WHERE jsonb_typeof(e) <> 'object'
        OR e ->> 'id' IS NULL OR e ->> 'user_id' IS DISTINCT FROM owner_id::text) THEN
      RAISE EXCEPTION 'Collection % has a row without an ID or for another account', tbl USING ERRCODE = '22023';
    END IF;

    -- Only columns that exist on the table; anything else is rejected, as the
    -- table API rejects unknown columns.
    SELECT k INTO unknown_key
      FROM (SELECT DISTINCT jsonb_object_keys(e) AS k FROM jsonb_array_elements(rows) AS e) AS keys
      WHERE NOT EXISTS (
        SELECT 1 FROM pg_attribute a
        WHERE a.attrelid = ('public.' || quote_ident(tbl))::regclass
          AND a.attname = keys.k AND a.attnum > 0 AND NOT a.attisdropped AND a.attgenerated = ''
      ) LIMIT 1;
    IF unknown_key IS NOT NULL THEN
      RAISE EXCEPTION 'Collection % has an unknown field %', tbl, unknown_key USING ERRCODE = '22023';
    END IF;

    -- Insert row by row with only the columns that row carries, so absent
    -- fields take the column default. No conflict target: an existing ID or a
    -- unique pair such as (topic_id, note_id) is skipped instead of failing
    -- the whole restore.
    added := 0;
    not_restored := 0;
    FOR item IN SELECT e FROM jsonb_array_elements(rows) AS e ORDER BY e ->> 'id' LOOP
      SELECT string_agg(quote_ident(k), ', ' ORDER BY k) INTO cols FROM jsonb_object_keys(item) AS k;
      EXECUTE format(
        'INSERT INTO public.%1$I (%2$s) SELECT %2$s FROM jsonb_populate_record(NULL::public.%1$I, $1) ON CONFLICT DO NOTHING',
        tbl, cols
      ) USING item;
      GET DIAGNOSTICS row_added = ROW_COUNT;
      added := added + row_added;
      -- A goal whose ID belongs to a row this account cannot see is reported
      -- as not restored, without revealing why.
      IF row_added = 0 AND tbl = 'research_goals' AND NOT EXISTS (
        SELECT 1 FROM public.research_goals g WHERE g.id = (item ->> 'id')::uuid AND g.user_id = owner_id
      ) THEN
        not_restored := not_restored + 1;
      END IF;
    END LOOP;

    imported_total := imported_total + added;
    skipped_total := skipped_total + (total - added - not_restored);
    not_restored_total := not_restored_total + not_restored;
    per_table := per_table || jsonb_build_object(tbl, jsonb_build_object('imported', added, 'skipped', total - added - not_restored, 'notRestored', not_restored));
  END LOOP;

  RETURN jsonb_build_object('imported', imported_total, 'skipped', skipped_total, 'notRestored', not_restored_total, 'tables', per_table);
END;
$fn$;

REVOKE ALL ON FUNCTION public.restore_workspace_backup(jsonb) FROM PUBLIC, anon, service_role;
GRANT EXECUTE ON FUNCTION public.restore_workspace_backup(jsonb) TO authenticated;

-- Rollback, before a client calls this RPC:
-- DROP FUNCTION IF EXISTS public.restore_workspace_backup(jsonb);
