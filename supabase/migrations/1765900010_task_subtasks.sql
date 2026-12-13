-- Rollback: revert clients that send subtasks before running the rollback in docs/sql.
CREATE FUNCTION public.valid_task_subtasks(value jsonb)
RETURNS boolean
LANGUAGE sql IMMUTABLE STRICT SET search_path = ''
AS $$
  SELECT CASE
    WHEN jsonb_typeof(value) <> 'array' THEN false
    WHEN jsonb_array_length(value) > 50 THEN false
    ELSE NOT EXISTS (
      SELECT FROM jsonb_array_elements(value) AS item
      WHERE jsonb_typeof(item) <> 'object'
         OR jsonb_typeof(item->'id') IS DISTINCT FROM 'string'
         OR char_length(item->>'id') NOT BETWEEN 1 AND 80
         OR jsonb_typeof(item->'title') IS DISTINCT FROM 'string'
         OR char_length(item->>'title') > 200
         OR item->>'title' !~ '[^[:space:]]'
         OR jsonb_typeof(item->'done') IS DISTINCT FROM 'boolean'
    ) AND (
      SELECT count(DISTINCT item->>'id') = count(*)
      FROM jsonb_array_elements(value) AS item
    )
  END;
$$;
ALTER TABLE public.tasks
  ADD COLUMN subtasks jsonb NOT NULL DEFAULT '[]'::jsonb,
  ADD CONSTRAINT tasks_valid_subtasks CHECK (public.valid_task_subtasks(subtasks));
