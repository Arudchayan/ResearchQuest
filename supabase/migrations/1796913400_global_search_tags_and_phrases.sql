-- global_search: index saved note tags and support quoted exact phrases.
--
-- * Notes also match on their tags (array_to_string(tags, ' ')).
-- * A query containing a double quote is parsed with websearch_to_tsquery, so
--   "exact phrase" requires adjacent words and malformed quotes never raise a
--   syntax error. Unquoted queries keep the plainto_tsquery behaviour.

CREATE OR REPLACE FUNCTION public.global_search(
  search_user_id uuid,
  search_query text,
  limit_count int DEFAULT 20
)
RETURNS TABLE (
  entity_type text,
  entity_id uuid,
  title text,
  snippet text,
  rank real,
  updated_at timestamptz
)
LANGUAGE plpgsql
STABLE
SECURITY INVOKER
SET search_path = public
AS $$
DECLARE
  q tsquery;
BEGIN
  IF auth.uid() IS NULL OR search_user_id IS DISTINCT FROM auth.uid() THEN
    RAISE EXCEPTION 'permission denied'
      USING ERRCODE = '42501';
  END IF;

  q := CASE
    WHEN position('"' IN search_query) > 0
      THEN websearch_to_tsquery('english', search_query)
    ELSE plainto_tsquery('english', search_query)
  END;

  RETURN QUERY
  SELECT s.entity_type, s.entity_id, s.title, s.snippet, s.rank, s.updated_at
  FROM (
    SELECT
      'note'::text AS entity_type,
      n.id AS entity_id,
      COALESCE(n.title, 'Untitled')::text AS title,
      LEFT(n.markdown_body, 200)::text AS snippet,
      ts_rank(
        to_tsvector('english', n.markdown_body || ' ' || COALESCE(n.title, '') || ' ' || COALESCE(array_to_string(n.tags, ' '), '')),
        q
      ) AS rank,
      n.updated_at AS updated_at
    FROM public.notes n
    WHERE n.user_id = auth.uid()
      AND to_tsvector('english', n.markdown_body || ' ' || COALESCE(n.title, '') || ' ' || COALESCE(array_to_string(n.tags, ' '), ''))
          @@ q

    UNION ALL

    SELECT
      'paper'::text,
      p.id,
      p.title::text,
      LEFT(COALESCE(p.abstract, ''), 200)::text,
      ts_rank(
        to_tsvector(
          'english',
          p.title || ' ' || COALESCE(p.abstract, '') || ' ' || COALESCE(array_to_string(p.authors, ' '), '')
        ),
        q
      ),
      p.updated_at
    FROM public.papers p
    WHERE p.user_id = auth.uid()
      AND to_tsvector(
            'english',
            p.title || ' ' || COALESCE(p.abstract, '') || ' ' || COALESCE(array_to_string(p.authors, ' '), '')
          ) @@ q

    UNION ALL

    SELECT
      'idea'::text,
      i.id,
      i.title::text,
      LEFT(COALESCE(i.description, ''), 200)::text,
      ts_rank(
        to_tsvector('english', i.title || ' ' || COALESCE(i.description, '')),
        q
      ),
      i.updated_at
    FROM public.ideas i
    WHERE i.user_id = auth.uid()
      AND to_tsvector('english', i.title || ' ' || COALESCE(i.description, ''))
          @@ q

    UNION ALL

    SELECT
      'task'::text,
      t.id,
      t.title::text,
      LEFT(COALESCE(t.description, ''), 200)::text,
      ts_rank(
        to_tsvector('english', t.title || ' ' || COALESCE(t.description, '')),
        q
      ),
      t.updated_at
    FROM public.tasks t
    WHERE t.user_id = auth.uid()
      AND to_tsvector('english', t.title || ' ' || COALESCE(t.description, ''))
          @@ q

    UNION ALL

    SELECT
      'topic'::text,
      tp.id,
      tp.name::text,
      LEFT(COALESCE(tp.description, ''), 200)::text,
      ts_rank(
        to_tsvector('english', tp.name || ' ' || COALESCE(tp.description, '')),
        q
      ),
      tp.updated_at
    FROM public.topics tp
    WHERE tp.user_id = auth.uid()
      AND to_tsvector('english', tp.name || ' ' || COALESCE(tp.description, ''))
          @@ q
  ) AS s
  ORDER BY s.rank DESC, s.updated_at DESC
  LIMIT limit_count;
END;
$$;

REVOKE ALL ON FUNCTION public.global_search(uuid, text, int) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.global_search(uuid, text, int) FROM anon;
GRANT EXECUTE ON FUNCTION public.global_search(uuid, text, int) TO authenticated;
GRANT EXECUTE ON FUNCTION public.global_search(uuid, text, int) TO service_role;

COMMENT ON FUNCTION public.global_search(uuid, text, int)
  IS 'Search notes (title/body/tags), papers, ideas, tasks and topics for auth.uid() only. Double-quoted text is an exact phrase. search_user_id must match the caller.';
