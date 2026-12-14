-- Revert the frontend and gateway first. Back up checklist data before removal.
BEGIN;
ALTER TABLE public.tasks DROP COLUMN subtasks;
DROP FUNCTION public.valid_task_subtasks(jsonb);
COMMIT;
