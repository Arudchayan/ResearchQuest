-- Tell a person's other devices that an idea was deleted. What this lets others see
-- and why the index must stay are explained in 1796915300.
-- Rollback: docs/sql/rollback-realtime-delete-owner.sql
--
-- The index exists already: tasks refer to an idea and its owner through it.
--
-- Locks: everything on this table waits for a catalog change that reads no rows. If
-- the table is busy for three seconds this fails and changes nothing; run it again.
DO $$
BEGIN
  PERFORM set_config('lock_timeout', '3s', true);
  ALTER TABLE public.ideas REPLICA IDENTITY USING INDEX ideas_id_user_id_key;
END $$;

COMMENT ON INDEX public.ideas_id_user_id_key IS
  'Replica identity of ideas: lets Realtime match deletes by owner. Set REPLICA IDENTITY DEFAULT on the table before dropping it, or updates and deletes fail.';
