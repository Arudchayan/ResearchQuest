-- Existing tasks have no reliable idea provenance; leave them untouched.
-- Pair the source ID with the task owner so a promotion cannot cross accounts.
ALTER TABLE public.ideas
  ADD CONSTRAINT ideas_id_user_id_key UNIQUE (id, user_id);

ALTER TABLE public.tasks
  ADD COLUMN source_idea_id uuid,
  ADD CONSTRAINT tasks_one_promotion_per_idea UNIQUE (user_id, source_idea_id),
  ADD CONSTRAINT tasks_source_idea_owner_fkey
    FOREIGN KEY (source_idea_id, user_id)
    REFERENCES public.ideas (id, user_id) ON DELETE SET NULL (source_idea_id);
