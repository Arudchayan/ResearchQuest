-- Undoes 1796915300 to 1796915304. Deletes then reach a person's other devices when
-- they reload. Apply one block at a time, so that only one table is locked.
-- The order inside a block matters: a table whose replica identity index is dropped
-- first refuses every update and delete.

ALTER TABLE public.notes REPLICA IDENTITY DEFAULT;
DROP INDEX public.notes_id_user_id_key;

ALTER TABLE public.papers REPLICA IDENTITY DEFAULT;
DROP INDEX public.papers_id_user_id_key;

-- Tasks refer to an idea through its index, so that one stays.
ALTER TABLE public.ideas REPLICA IDENTITY DEFAULT;
COMMENT ON INDEX public.ideas_id_user_id_key IS NULL;

ALTER TABLE public.tasks REPLICA IDENTITY DEFAULT;
DROP INDEX public.tasks_id_user_id_key;

ALTER TABLE public.feed_items REPLICA IDENTITY DEFAULT;
DROP INDEX public.feed_items_id_user_id_key;
