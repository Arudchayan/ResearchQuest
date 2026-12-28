-- Tell a person's other devices that a note was deleted.
-- Rollback: docs/sql/rollback-realtime-delete-owner.sql
--
-- The app subscribes with `user_id=eq.<me>`. Realtime matches a DELETE against
-- that filter only if user_id is in the replication stream, and by default the
-- stream holds the primary key alone. With this index as replica identity it holds
-- id and user_id. The next four migrations do the same for papers, ideas, tasks
-- and feed_items, each on its own so that only one table is locked at a time.
--
-- What others can see: Realtime does not apply row-level security to deletes. A
-- subscriber is told the id of any deleted row whose old values match their
-- filter, whoever owns it. Those values are now id and user_id, so with well-chosen
-- filters someone can also work out which account id it belonged to. No other
-- column is in the stream. That is why this is not REPLICA IDENTITY FULL, which
-- would let filters match on the deleted text.
--
-- Do not drop this index while it is the replica identity: every UPDATE and DELETE
-- on the table would then fail, also after creating it again. Set REPLICA IDENTITY
-- DEFAULT first. Renaming or reindexing it is harmless.
--
-- Locks: writes to this table wait while the index is built, reads do not; then
-- everything waits for the switch, a catalog change. On a large table, build the
-- index beforehand as docs/deploy-runbook.md describes, and only the switch is
-- left. If the table is busy for three seconds this fails and changes nothing; run
-- it again.
DO $$
BEGIN
  PERFORM set_config('lock_timeout', '3s', true);
  CREATE UNIQUE INDEX IF NOT EXISTS notes_id_user_id_key ON public.notes (id, user_id);
  -- PostgreSQL accepts an unfinished index here and then refuses every edit.
  IF NOT (SELECT indisvalid FROM pg_index WHERE indexrelid = 'public.notes_id_user_id_key'::regclass) THEN
    RAISE EXCEPTION 'The index notes_id_user_id_key was not built completely.'
      USING HINT = 'DROP INDEX public.notes_id_user_id_key; then run this again.';
  END IF;
  ALTER TABLE public.notes REPLICA IDENTITY USING INDEX notes_id_user_id_key;
END $$;

COMMENT ON INDEX public.notes_id_user_id_key IS
  'Replica identity of notes: lets Realtime match deletes by owner. Set REPLICA IDENTITY DEFAULT on the table before dropping it, or updates and deletes fail.';
