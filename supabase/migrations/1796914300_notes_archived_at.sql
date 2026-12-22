-- Let a note leave the active library without being deleted. NULL means the
-- note is active; a timestamp is when it was archived. Existing rows stay
-- active, the note keeps its ID, links, tags and topic relations, and the
-- column is part of whole-row backup snapshots and restores
-- (read_backup_snapshot / restore_workspace_backup copy every column).
-- Clients that predate the column keep working: they read and write the other
-- columns unchanged and simply list archived notes with the rest.
ALTER TABLE public.notes
  ADD COLUMN IF NOT EXISTS archived_at timestamptz;

-- Rollback, before a client archives a note:
-- ALTER TABLE public.notes DROP COLUMN IF EXISTS archived_at;
