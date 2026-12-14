-- Coherent account backup and transactional clear for #1474 / #1557.
-- Only a caller's authenticated account can be backed up or cleared.
BEGIN;

CREATE TABLE public.research_clear_receipts (
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  attempt_id uuid NOT NULL,
  fingerprint text NOT NULL,
  PRIMARY KEY (user_id, attempt_id)
);
ALTER TABLE public.research_clear_receipts ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.research_clear_receipts FROM PUBLIC, anon, authenticated, service_role;

CREATE FUNCTION public.research_clear_snapshot()
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY INVOKER
SET search_path = ''
AS $$
DECLARE
  owner_id uuid := auth.uid();
  backup_rows jsonb;
BEGIN
  IF owner_id IS NULL THEN
    RAISE EXCEPTION 'Authentication required' USING ERRCODE = '42501';
  END IF;
  -- One read snapshot, one scalar result, deterministic row order.
  SELECT jsonb_build_object(
    'notes', COALESCE((SELECT jsonb_agg(to_jsonb(t) ORDER BY t.id) FROM public.notes AS t WHERE t.user_id = owner_id), '[]'::jsonb),
    'papers', COALESCE((SELECT jsonb_agg(to_jsonb(t) ORDER BY t.id) FROM public.papers AS t WHERE t.user_id = owner_id), '[]'::jsonb),
    'ideas', COALESCE((SELECT jsonb_agg(to_jsonb(t) ORDER BY t.id) FROM public.ideas AS t WHERE t.user_id = owner_id), '[]'::jsonb),
    'tasks', COALESCE((SELECT jsonb_agg(to_jsonb(t) ORDER BY t.id) FROM public.tasks AS t WHERE t.user_id = owner_id), '[]'::jsonb),
    'topics', COALESCE((SELECT jsonb_agg(to_jsonb(t) ORDER BY t.id) FROM public.topics AS t WHERE t.user_id = owner_id), '[]'::jsonb),
    'topicNotes', COALESCE((SELECT jsonb_agg(to_jsonb(t) ORDER BY t.id) FROM public.topic_notes AS t WHERE t.user_id = owner_id), '[]'::jsonb),
    'topicPapers', COALESCE((SELECT jsonb_agg(to_jsonb(t) ORDER BY t.id) FROM public.topic_papers AS t WHERE t.user_id = owner_id), '[]'::jsonb),
    'topicIdeas', COALESCE((SELECT jsonb_agg(to_jsonb(t) ORDER BY t.id) FROM public.topic_ideas AS t WHERE t.user_id = owner_id), '[]'::jsonb),
    'topicQuests', COALESCE((SELECT jsonb_agg(to_jsonb(t) ORDER BY t.id) FROM public.topic_quests AS t WHERE t.user_id = owner_id), '[]'::jsonb)
  ) INTO backup_rows;
  RETURN jsonb_build_object(
    'rows', backup_rows,
    'fingerprint', encode(sha256(convert_to(owner_id::text || ':' || backup_rows::text, 'UTF8')), 'hex')
  );
END;
$$;
REVOKE ALL ON FUNCTION public.research_clear_snapshot() FROM PUBLIC, anon, service_role;
GRANT EXECUTE ON FUNCTION public.research_clear_snapshot() TO authenticated;

CREATE FUNCTION public.research_clear_if_current(p_attempt_id uuid, p_fingerprint text)
RETURNS text
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  owner_id uuid := auth.uid();
  previous_fingerprint text;
BEGIN
  IF owner_id IS NULL THEN
    RAISE EXCEPTION 'Authentication required' USING ERRCODE = '42501';
  END IF;
  IF p_attempt_id IS NULL OR p_fingerprint IS NULL OR p_fingerprint !~ '^[0-9a-f]{64}$' THEN
    RAISE EXCEPTION 'Backup receipt required' USING ERRCODE = '22023';
  END IF;

  SELECT receipt.fingerprint INTO previous_fingerprint
    FROM public.research_clear_receipts AS receipt
    WHERE receipt.user_id = owner_id AND receipt.attempt_id = p_attempt_id;
  IF FOUND THEN
    RETURN CASE WHEN previous_fingerprint = p_fingerprint THEN 'replayed' ELSE 'stale' END;
  END IF;

  -- PostgREST transactions default to READ COMMITTED. The locked re-read
  -- below must not reuse a snapshot taken before the lock was acquired.
  IF current_setting('transaction_isolation') <> 'read committed' THEN
    RETURN 'busy';
  END IF;
  -- Reject mismatched requests before taking locks that would affect writers.
  IF public.research_clear_snapshot() ->> 'fingerprint' IS DISTINCT FROM p_fingerprint THEN
    RETURN 'stale';
  END IF;

  -- No waiting behind a writer, and no writes can begin between comparing
  -- the whole snapshot and deleting. A row lock cannot prevent new rows.
  BEGIN
    LOCK TABLE public.notes, public.papers, public.ideas, public.tasks,
      public.topics, public.topic_notes, public.topic_papers, public.topic_ideas,
      public.topic_quests IN SHARE ROW EXCLUSIVE MODE NOWAIT;
  EXCEPTION WHEN lock_not_available THEN
    RETURN 'busy';
  END;
  SELECT receipt.fingerprint INTO previous_fingerprint
    FROM public.research_clear_receipts AS receipt
    WHERE receipt.user_id = owner_id AND receipt.attempt_id = p_attempt_id;
  IF FOUND THEN
    RETURN CASE WHEN previous_fingerprint = p_fingerprint THEN 'replayed' ELSE 'stale' END;
  END IF;

  IF public.research_clear_snapshot() ->> 'fingerprint' IS DISTINCT FROM p_fingerprint THEN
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
      AND (topic.user_id = owner_id)
  ) THEN
    RETURN 'ownership_conflict';
  END IF;

  DELETE FROM public.topic_notes WHERE user_id = owner_id;
  DELETE FROM public.topic_papers WHERE user_id = owner_id;
  DELETE FROM public.topic_ideas WHERE user_id = owner_id;
  DELETE FROM public.topic_quests WHERE user_id = owner_id;
  DELETE FROM public.notes WHERE user_id = owner_id;
  DELETE FROM public.papers WHERE user_id = owner_id;
  DELETE FROM public.ideas WHERE user_id = owner_id;
  DELETE FROM public.tasks WHERE user_id = owner_id;
  DELETE FROM public.topics WHERE user_id = owner_id;
  INSERT INTO public.research_clear_receipts (user_id, attempt_id, fingerprint)
    VALUES (owner_id, p_attempt_id, p_fingerprint);
  RETURN 'cleared';
END;
$$;
REVOKE ALL ON FUNCTION public.research_clear_if_current(uuid, text) FROM PUBLIC, anon, service_role;
GRANT EXECUTE ON FUNCTION public.research_clear_if_current(uuid, text) TO authenticated;

COMMIT;
