-- Tell a person's other devices that a feed item was deleted. What this lets others see,
-- why the index must stay and what is locked are explained in 1796915300.
-- Rollback: docs/sql/rollback-realtime-delete-owner.sql
DO $$
BEGIN
  PERFORM set_config('lock_timeout', '3s', true);
  CREATE UNIQUE INDEX IF NOT EXISTS feed_items_id_user_id_key ON public.feed_items (id, user_id);
  IF NOT (SELECT indisvalid FROM pg_index WHERE indexrelid = 'public.feed_items_id_user_id_key'::regclass) THEN
    RAISE EXCEPTION 'The index feed_items_id_user_id_key was not built completely.'
      USING HINT = 'DROP INDEX public.feed_items_id_user_id_key; then run this again.';
  END IF;
  ALTER TABLE public.feed_items REPLICA IDENTITY USING INDEX feed_items_id_user_id_key;
END $$;

COMMENT ON INDEX public.feed_items_id_user_id_key IS
  'Replica identity of feed_items: lets Realtime match deletes by owner. Set REPLICA IDENTITY DEFAULT on the table before dropping it, or updates and deletes fail.';
