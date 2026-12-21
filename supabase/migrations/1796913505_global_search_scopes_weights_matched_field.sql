-- global_search: optional scopes, weighted ranking, stable ordering, matched field.
--
-- * p_entity_types / p_task_state / p_topic_id / p_published_from / p_published_to
--   narrow the result set BEFORE the limit, so deep hits are not cut off.
--   Defaults (NULL) keep the global cross-entity behaviour. A topic scope covers
--   notes, papers and ideas linked to that topic (tasks and topics are not linked).
--   Publication-year bounds apply to papers only; papers without a parseable
--   publication year are excluded whenever a bound is set.
-- * Titles weigh more than tags/authors, which weigh more than body text, so a
--   long body repeating a term cannot outrank an exact title.
-- * p_sort = 'recent' orders by updated_at first; the default is relevance.
--   Both end with entity_type, entity_id so equal rows keep a stable order.
-- * matched_field reports title / tag / author / body and the snippet is an
--   excerpt around a body match.

DROP FUNCTION IF EXISTS public.global_search(uuid, text, int);

CREATE OR REPLACE FUNCTION public.global_search(
  search_user_id uuid,
  search_query text,
  limit_count int DEFAULT 20,
  p_entity_types text[] DEFAULT NULL,
  p_task_state text DEFAULT NULL,
  p_topic_id uuid DEFAULT NULL,
  p_published_from int DEFAULT NULL,
  p_published_to int DEFAULT NULL,
  p_sort text DEFAULT 'relevance'
)
RETURNS TABLE (
  entity_type text,
  entity_id uuid,
  title text,
  snippet text,
  rank real,
  updated_at timestamptz,
  matched_field text
)
LANGUAGE plpgsql
STABLE
SECURITY INVOKER
SET search_path = public
AS $$
DECLARE
  q tsquery;
  hl constant text := 'MaxFragments=1, MaxWords=25, MinWords=8, StartSel="", StopSel=""';
BEGIN
  IF auth.uid() IS NULL OR search_user_id IS DISTINCT FROM auth.uid() THEN
    RAISE EXCEPTION 'permission denied'
      USING ERRCODE = '42501';
  END IF;
  IF p_task_state IS NOT NULL AND p_task_state NOT IN ('open', 'completed') THEN
    RAISE EXCEPTION 'invalid task state' USING ERRCODE = '22023';
  END IF;

  q := CASE
    WHEN position('"' IN search_query) > 0
      THEN websearch_to_tsquery('english', search_query)
    ELSE plainto_tsquery('english', search_query)
  END;

  RETURN QUERY
  SELECT s.entity_type, s.entity_id, s.title, s.snippet, s.rank, s.updated_at, s.matched_field
  FROM (
    SELECT
      'note'::text AS entity_type,
      n.id AS entity_id,
      COALESCE(n.title, 'Untitled')::text AS title,
      LEFT((CASE WHEN f.field = 'body' THEN ts_headline('english', n.markdown_body, q, hl) ELSE n.markdown_body END), 200)::text AS snippet,
      ts_rank(f.v, q) AS rank,
      n.updated_at AS updated_at,
      f.field::text AS matched_field
    FROM public.notes n
    CROSS JOIN LATERAL (
      SELECT
        setweight(to_tsvector('english', COALESCE(n.title, '')), 'A')
          || setweight(to_tsvector('english', COALESCE(array_to_string(n.tags, ' '), '')), 'B')
          || setweight(to_tsvector('english', n.markdown_body), 'C') AS v,
        CASE
          WHEN to_tsvector('english', COALESCE(n.title, '')) @@ q THEN 'title'
          WHEN to_tsvector('english', COALESCE(array_to_string(n.tags, ' '), '')) @@ q THEN 'tag'
          ELSE 'body'
        END AS field
    ) f
    WHERE n.user_id = auth.uid()
      AND (p_entity_types IS NULL OR 'note' = ANY (p_entity_types))
      AND (p_topic_id IS NULL OR EXISTS (
        SELECT 1 FROM public.topic_notes l
        WHERE l.topic_id = p_topic_id AND l.note_id = n.id AND l.user_id = auth.uid()))
      AND f.v @@ q

    UNION ALL

    SELECT
      'paper'::text,
      p.id,
      p.title::text,
      LEFT((CASE WHEN f.field = 'body' THEN ts_headline('english', COALESCE(p.abstract, ''), q, hl) ELSE COALESCE(p.abstract, '') END), 200)::text,
      ts_rank(f.v, q),
      p.updated_at,
      f.field::text
    FROM public.papers p
    CROSS JOIN LATERAL (
      SELECT
        setweight(to_tsvector('english', p.title), 'A')
          || setweight(to_tsvector('english', COALESCE(array_to_string(p.authors, ' '), '')), 'B')
          || setweight(to_tsvector('english', COALESCE(p.abstract, '')), 'C') AS v,
        CASE
          WHEN to_tsvector('english', p.title) @@ q THEN 'title'
          WHEN to_tsvector('english', COALESCE(array_to_string(p.authors, ' '), '')) @@ q THEN 'author'
          ELSE 'body'
        END AS field
    ) f
    WHERE p.user_id = auth.uid()
      AND (p_entity_types IS NULL OR 'paper' = ANY (p_entity_types))
      AND (p_topic_id IS NULL OR EXISTS (
        SELECT 1 FROM public.topic_papers l
        WHERE l.topic_id = p_topic_id AND l.paper_id = p.id AND l.user_id = auth.uid()))
      AND (
        (p_published_from IS NULL AND p_published_to IS NULL)
        OR (
          substring(p.publication_date FROM '^\d{4}') IS NOT NULL
          AND substring(p.publication_date FROM '^\d{4}')::int
              BETWEEN COALESCE(p_published_from, 0) AND COALESCE(p_published_to, 9999)
        )
      )
      AND f.v @@ q

    UNION ALL

    SELECT
      'idea'::text,
      i.id,
      i.title::text,
      LEFT((CASE WHEN f.field = 'body' THEN ts_headline('english', COALESCE(i.description, ''), q, hl) ELSE COALESCE(i.description, '') END), 200)::text,
      ts_rank(f.v, q),
      i.updated_at,
      f.field::text
    FROM public.ideas i
    CROSS JOIN LATERAL (
      SELECT
        setweight(to_tsvector('english', i.title), 'A')
          || setweight(to_tsvector('english', COALESCE(i.description, '')), 'C') AS v,
        CASE WHEN to_tsvector('english', i.title) @@ q THEN 'title' ELSE 'body' END AS field
    ) f
    WHERE i.user_id = auth.uid()
      AND (p_entity_types IS NULL OR 'idea' = ANY (p_entity_types))
      AND (p_topic_id IS NULL OR EXISTS (
        SELECT 1 FROM public.topic_ideas l
        WHERE l.topic_id = p_topic_id AND l.idea_id = i.id AND l.user_id = auth.uid()))
      AND f.v @@ q

    UNION ALL

    SELECT
      'task'::text,
      t.id,
      t.title::text,
      LEFT((CASE WHEN f.field = 'body' THEN ts_headline('english', COALESCE(t.description, ''), q, hl) ELSE COALESCE(t.description, '') END), 200)::text,
      ts_rank(f.v, q),
      t.updated_at,
      f.field::text
    FROM public.tasks t
    CROSS JOIN LATERAL (
      SELECT
        setweight(to_tsvector('english', t.title), 'A')
          || setweight(to_tsvector('english', COALESCE(t.description, '')), 'C') AS v,
        CASE WHEN to_tsvector('english', t.title) @@ q THEN 'title' ELSE 'body' END AS field
    ) f
    WHERE t.user_id = auth.uid()
      AND p_topic_id IS NULL
      AND (p_entity_types IS NULL OR 'task' = ANY (p_entity_types))
      AND (p_task_state IS NULL
        OR (p_task_state = 'open' AND NOT t.completed)
        OR (p_task_state = 'completed' AND t.completed))
      AND f.v @@ q

    UNION ALL

    SELECT
      'topic'::text,
      tp.id,
      tp.name::text,
      LEFT((CASE WHEN f.field = 'body' THEN ts_headline('english', COALESCE(tp.description, ''), q, hl) ELSE COALESCE(tp.description, '') END), 200)::text,
      ts_rank(f.v, q),
      tp.updated_at,
      f.field::text
    FROM public.topics tp
    CROSS JOIN LATERAL (
      SELECT
        setweight(to_tsvector('english', tp.name), 'A')
          || setweight(to_tsvector('english', COALESCE(tp.description, '')), 'C') AS v,
        CASE WHEN to_tsvector('english', tp.name) @@ q THEN 'title' ELSE 'body' END AS field
    ) f
    WHERE tp.user_id = auth.uid()
      AND p_topic_id IS NULL
      AND (p_entity_types IS NULL OR 'topic' = ANY (p_entity_types))
      AND f.v @@ q
  ) AS s
  ORDER BY
    (CASE WHEN p_sort = 'recent' THEN s.updated_at END) DESC NULLS LAST,
    s.rank DESC,
    s.updated_at DESC,
    s.entity_type,
    s.entity_id
  LIMIT limit_count;
END;
$$;

REVOKE ALL ON FUNCTION public.global_search(uuid, text, int, text[], text, uuid, int, int, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.global_search(uuid, text, int, text[], text, uuid, int, int, text) FROM anon;
GRANT EXECUTE ON FUNCTION public.global_search(uuid, text, int, text[], text, uuid, int, int, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.global_search(uuid, text, int, text[], text, uuid, int, int, text) TO service_role;

COMMENT ON FUNCTION public.global_search(uuid, text, int, text[], text, uuid, int, int, text)
  IS 'Search notes, papers, ideas, tasks and topics for auth.uid() only. Optional scopes: entity types, task state, topic, paper publication years, sort (relevance|recent). Double-quoted text is an exact phrase. search_user_id must match the caller.';
