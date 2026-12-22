-- Migration: conditional idea updates for the external API (If-Match)
--
-- The gateway updates every other entity with a plain conditional UPDATE
-- (... WHERE updated_at = <revision the client read>). Ideas edited with a user
-- session go through save_idea_with_links, which has no such condition.
--
-- This wrapper locks the caller's idea at the expected revision and then calls
-- save_idea_with_links in the same transaction. A concurrent writer either
-- commits first, in which case the locked re-check no longer matches and this
-- raises PT412, or waits for the lock. save_idea_with_links is unchanged.
--
-- PT412 is PostgREST's convention for "respond with HTTP 412".

CREATE OR REPLACE FUNCTION public.save_idea_with_links_if_current(
  p_expected_updated_at timestamp with time zone,
  p_user_id uuid,
  p_idea_id uuid,
  p_title text,
  p_description text,
  p_stage text,
  p_linked_note_ids text[],
  p_linked_paper_ids text[]
)
RETURNS public.ideas
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
BEGIN
  PERFORM 1
  FROM public.ideas AS i
  WHERE i.id = p_idea_id
    AND i.user_id = (SELECT auth.uid())
    AND i.updated_at = p_expected_updated_at
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'idea is not at the expected revision'
      USING ERRCODE = 'PT412';
  END IF;

  RETURN public.save_idea_with_links(
    p_user_id => p_user_id,
    p_idea_id => p_idea_id,
    p_title => p_title,
    p_description => p_description,
    p_stage => p_stage,
    p_linked_note_ids => p_linked_note_ids,
    p_linked_paper_ids => p_linked_paper_ids
  );
END;
$$;

REVOKE ALL ON FUNCTION public.save_idea_with_links_if_current(timestamp with time zone, uuid, uuid, text, text, text, text[], text[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.save_idea_with_links_if_current(timestamp with time zone, uuid, uuid, text, text, text, text[], text[]) TO authenticated, service_role;

COMMENT ON FUNCTION public.save_idea_with_links_if_current(timestamp with time zone, uuid, uuid, text, text, text, text[], text[])
  IS 'SECURITY INVOKER. Updates an idea through save_idea_with_links only while its updated_at still equals p_expected_updated_at; raises PT412 otherwise. Used by the API gateway for If-Match on user sessions.';
