-- Clear an account's research data while locking only the caller's rows.
-- Rollback: docs/sql/rollback-clear-without-table-locks.sql
--
-- One lock per account keeps two clears of the same account apart; then the
-- caller's own rows are locked for the comparison and the delete.
--
-- It deletes nothing unless the account still matches the backup fingerprint, and
-- never a row that is not in that backup:
--   * the locked rows cannot change between the comparison and the delete;
--   * a row added after the comparison is not in the list being deleted;
--   * a link added to a locked row waits for its foreign key check, then fails,
--     because what it points to is gone. If it was there first, this is 'busy'.
--
-- Locks: replaces a function body; no table is touched. Safe to run again.
DO $$
BEGIN
  -- A function body is not checked when it is stored; clearing would fail later.
  IF to_regprocedure('public.research_clear_snapshot()') IS NULL THEN
    RAISE EXCEPTION 'research_clear_snapshot() is missing: apply 1796912602_atomic_research_backup_clear.sql first.';
  END IF;
END $$;

CREATE OR REPLACE FUNCTION public.research_clear_if_current(p_attempt_id uuid, p_fingerprint text)
RETURNS text
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  -- Table and its key in the snapshot; links go before what they point to.
  collections constant text[] := ARRAY[
    ['topic_notes', 'topicNotes'], ['topic_papers', 'topicPapers'],
    ['topic_ideas', 'topicIdeas'], ['topic_quests', 'topicQuests'],
    ['notes', 'notes'], ['papers', 'papers'], ['ideas', 'ideas'],
    ['tasks', 'tasks'], ['topics', 'topics']
  ];
  owner_id uuid := auth.uid();
  previous_fingerprint text;
  backup jsonb;
  collection text[];
BEGIN
  IF owner_id IS NULL THEN
    RAISE EXCEPTION 'Authentication required' USING ERRCODE = '42501';
  END IF;
  IF p_attempt_id IS NULL OR p_fingerprint IS NULL OR p_fingerprint !~ '^[0-9a-f]{64}$' THEN
    RAISE EXCEPTION 'Backup receipt required' USING ERRCODE = '22023';
  END IF;

  -- PostgREST transactions default to READ COMMITTED. The re-read below must see
  -- what was committed before the locks were taken.
  IF current_setting('transaction_isolation') <> 'read committed' THEN
    RETURN 'busy';
  END IF;
  IF NOT pg_try_advisory_xact_lock(hashtextextended('research_clear:' || owner_id::text, 0)) THEN
    RETURN 'busy';
  END IF;

  SELECT receipt.fingerprint INTO previous_fingerprint
    FROM public.research_clear_receipts AS receipt
    WHERE receipt.user_id = owner_id AND receipt.attempt_id = p_attempt_id;
  IF FOUND THEN
    RETURN CASE WHEN previous_fingerprint = p_fingerprint THEN 'replayed' ELSE 'stale' END;
  END IF;

  BEGIN
    FOREACH collection SLICE 1 IN ARRAY collections LOOP
      EXECUTE format('SELECT 1 FROM public.%I WHERE user_id = $1 FOR UPDATE NOWAIT', collection[1])
        USING owner_id;
    END LOOP;
  EXCEPTION WHEN lock_not_available THEN
    RETURN 'busy';
  END;

  backup := public.research_clear_snapshot();
  IF backup ->> 'fingerprint' IS DISTINCT FROM p_fingerprint THEN
    RETURN 'stale';
  END IF;

  -- Legacy cross-account links must not be deleted by a parent cascade.
  IF EXISTS (
    SELECT 1 FROM public.topic_notes AS link
    JOIN public.topics AS topic ON topic.id = link.topic_id
    JOIN public.notes AS entity ON entity.id = link.note_id
    WHERE link.user_id IS DISTINCT FROM owner_id
      AND (topic.user_id = owner_id OR entity.user_id = owner_id)
  ) OR EXISTS (
    SELECT 1 FROM public.topic_papers AS link
    JOIN public.topics AS topic ON topic.id = link.topic_id
    JOIN public.papers AS entity ON entity.id = link.paper_id
    WHERE link.user_id IS DISTINCT FROM owner_id
      AND (topic.user_id = owner_id OR entity.user_id = owner_id)
  ) OR EXISTS (
    SELECT 1 FROM public.topic_ideas AS link
    JOIN public.topics AS topic ON topic.id = link.topic_id
    JOIN public.ideas AS entity ON entity.id = link.idea_id
    WHERE link.user_id IS DISTINCT FROM owner_id
      AND (topic.user_id = owner_id OR entity.user_id = owner_id)
  ) OR EXISTS (
    SELECT 1 FROM public.topic_quests AS link
    JOIN public.topics AS topic ON topic.id = link.topic_id
    WHERE link.user_id IS DISTINCT FROM owner_id
      AND topic.user_id = owner_id
  ) THEN
    RETURN 'ownership_conflict';
  END IF;

  FOREACH collection SLICE 1 IN ARRAY collections LOOP
    EXECUTE format(
      'DELETE FROM public.%I WHERE user_id = $1 AND id IN (
         SELECT (item ->> ''id'')::uuid FROM jsonb_array_elements($2) AS item)',
      collection[1]
    ) USING owner_id, backup -> 'rows' -> collection[2];
  END LOOP;
  INSERT INTO public.research_clear_receipts (user_id, attempt_id, fingerprint)
    VALUES (owner_id, p_attempt_id, p_fingerprint);
  RETURN 'cleared';
END;
$$;

REVOKE ALL ON FUNCTION public.research_clear_if_current(uuid, text)
  FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.research_clear_if_current(uuid, text) TO authenticated;
