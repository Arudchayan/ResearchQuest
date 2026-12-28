-- Pin search_path to public on three functions that run with their owner's rights.
-- Rollback: docs/sql/rollback-pin-definer-search-path.sql
--
-- Locks: changes a setting on each function; no table is touched. Safe to run
-- again, and a function that does not exist is skipped.
DO $$
DECLARE
  definer regprocedure;
BEGIN
  FOR definer IN
    SELECT p.oid::regprocedure
    FROM pg_proc p
    WHERE p.pronamespace = 'public'::regnamespace
      AND p.proname IN ('ensure_user_id', 'evaluate_user_streaks', 'handle_new_user')
      AND p.pronargs = 0
  LOOP
    EXECUTE format('ALTER FUNCTION %s SET search_path = public', definer);
  END LOOP;
END $$;
