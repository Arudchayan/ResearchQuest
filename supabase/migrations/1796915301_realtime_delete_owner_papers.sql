-- Tell a person's other devices that a paper was deleted. What this lets others see,
-- why the index must stay and what is locked are explained in 1796915300.
-- Rollback: docs/sql/rollback-realtime-delete-owner.sql
DO $$
BEGIN
  PERFORM set_config('lock_timeout', '3s', true);
  CREATE UNIQUE INDEX IF NOT EXISTS papers_id_user_id_key ON public.papers (id, user_id);
  IF NOT (SELECT indisvalid FROM pg_index WHERE indexrelid = 'public.papers_id_user_id_key'::regclass) THEN
    RAISE EXCEPTION 'The index papers_id_user_id_key was not built completely.'
      USING HINT = 'DROP INDEX public.papers_id_user_id_key; then run this again.';
  END IF;
  ALTER TABLE public.papers REPLICA IDENTITY USING INDEX papers_id_user_id_key;
END $$;

COMMENT ON INDEX public.papers_id_user_id_key IS
  'Replica identity of papers: lets Realtime match deletes by owner. Set REPLICA IDENTITY DEFAULT on the table before dropping it, or updates and deletes fail.';
