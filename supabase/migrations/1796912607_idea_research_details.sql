-- Migration: idea research details (evidence stance, criteria, stage history,
-- archive and review date) on public.ideas, written through save_idea_with_links.
--
--  * success_criteria / falsification_criteria: optional structured evaluation
--    criteria.
--  * evidence_annotations: jsonb object keyed by linked note/paper id with an
--    optional stance ('supports' | 'challenges') and short rationale. Keys that
--    are no longer linked are dropped on every save.
--  * stage_history: jsonb array of {from, to, at, reason?} appended by the RPC
--    only when the stage actually changes (oldest first, newest 100 kept).
--  * next_review_date: optional review date (date, no time zone).
--  * archived_at: set while an idea is archived; the stage is left untouched so
--    restoring returns the idea to the stage it had.
--
-- save_idea_with_links gains two trailing parameters:
--  * p_stage_reason text  - optional reason stored on a stage change.
--  * p_details jsonb      - research details. A key that is absent keeps the
--    stored value, an explicit null clears it. NULL keeps everything, so older
--    callers (edge api, previous clients) behave exactly as before.
-- The previous 7-argument overload is dropped so PostgREST named-argument calls
-- stay unambiguous. Everything else (SECURITY INVOKER, pinned search_path,
-- link-id ownership filtering, grants) is unchanged from 1765500000.

ALTER TABLE public.ideas
  ADD COLUMN IF NOT EXISTS success_criteria text,
  ADD COLUMN IF NOT EXISTS falsification_criteria text,
  ADD COLUMN IF NOT EXISTS evidence_annotations jsonb NOT NULL DEFAULT '{}'::jsonb,
  ADD COLUMN IF NOT EXISTS stage_history jsonb NOT NULL DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS next_review_date date,
  ADD COLUMN IF NOT EXISTS archived_at timestamp with time zone;

ALTER TABLE public.ideas
  DROP CONSTRAINT IF EXISTS ideas_details_shape_check,
  ADD CONSTRAINT ideas_details_shape_check CHECK (
    pg_catalog.jsonb_typeof(evidence_annotations) = 'object'
    AND pg_catalog.jsonb_typeof(stage_history) = 'array'
    AND (success_criteria IS NULL OR pg_catalog.char_length(success_criteria) <= 2000)
    AND (falsification_criteria IS NULL OR pg_catalog.char_length(falsification_criteria) <= 2000)
  );

DROP FUNCTION IF EXISTS public.save_idea_with_links(uuid, uuid, text, text, text, text[], text[]);

CREATE OR REPLACE FUNCTION public.save_idea_with_links(
  p_user_id uuid,
  p_idea_id uuid DEFAULT NULL,
  p_title text DEFAULT NULL,
  p_description text DEFAULT NULL,
  p_stage text DEFAULT 'Seed',
  p_linked_note_ids text[] DEFAULT NULL,
  p_linked_paper_ids text[] DEFAULT NULL,
  p_stage_reason text DEFAULT NULL,
  p_details jsonb DEFAULT NULL
)
RETURNS public.ideas
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
DECLARE
  caller uuid := auth.uid();
  uuid_re constant text := '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$';
  cleaned_title text;
  cleaned_description text;
  next_stage text;
  result public.ideas;
  existing public.ideas;
  existing_note_ids text[];
  existing_paper_ids text[];
  next_note_ids text[];
  next_paper_ids text[];
  details jsonb := coalesce(p_details, '{}'::jsonb);
  next_success text;
  next_falsification text;
  next_review date;
  next_archived timestamp with time zone;
  next_annotations jsonb;
  next_history jsonb;
  cleaned_reason text;
BEGIN
  IF caller IS NULL THEN
    RAISE EXCEPTION 'permission denied'
      USING ERRCODE = '42501';
  END IF;

  IF p_user_id IS NOT NULL AND p_user_id IS DISTINCT FROM caller THEN
    RAISE EXCEPTION 'permission denied'
      USING ERRCODE = '42501';
  END IF;

  IF pg_catalog.jsonb_typeof(details) IS DISTINCT FROM 'object' THEN
    RAISE EXCEPTION 'p_details must be a JSON object'
      USING ERRCODE = '22023';
  END IF;

  cleaned_title := pg_catalog.btrim(coalesce(p_title, ''));
  IF cleaned_title = '' THEN
    RAISE EXCEPTION 'title is required';
  END IF;

  cleaned_description := nullif(pg_catalog.btrim(coalesce(p_description, '')), '');
  next_stage := coalesce(nullif(pg_catalog.btrim(coalesce(p_stage, '')), ''), 'Seed');

  IF next_stage NOT IN ('Seed', 'Developing', 'Supported', 'Mature') THEN
    RAISE EXCEPTION 'invalid idea stage: %', next_stage;
  END IF;

  IF p_idea_id IS NULL THEN
    next_note_ids := coalesce(p_linked_note_ids, '{}'::text[]);
    next_paper_ids := coalesce(p_linked_paper_ids, '{}'::text[]);
  ELSE
    SELECT i.* INTO existing
    FROM public.ideas AS i
    WHERE i.id = p_idea_id
      AND i.user_id = caller;

    IF NOT FOUND THEN
      RAISE EXCEPTION 'Idea % not found for user %', p_idea_id, caller;
    END IF;

    existing_note_ids := existing.linked_note_ids;
    existing_paper_ids := existing.linked_paper_ids;

    -- NULL arrays on update keep stored links; those stored ids are
    -- filtered to owned rows below (dead links dropped).
    next_note_ids := coalesce(p_linked_note_ids, existing_note_ids, '{}'::text[]);
    next_paper_ids := coalesce(p_linked_paper_ids, existing_paper_ids, '{}'::text[]);
  END IF;

  IF EXISTS (
    SELECT 1 FROM pg_catalog.unnest(next_note_ids) AS t(v)
    WHERE t.v IS NULL OR t.v !~ uuid_re
  ) THEN
    RAISE EXCEPTION 'linked_note_ids must be an array of UUIDs'
      USING ERRCODE = '22P02';
  END IF;

  IF EXISTS (
    SELECT 1 FROM pg_catalog.unnest(next_paper_ids) AS t(v)
    WHERE t.v IS NULL OR t.v !~ uuid_re
  ) THEN
    RAISE EXCEPTION 'linked_paper_ids must be an array of UUIDs'
      USING ERRCODE = '22P02';
  END IF;

  -- UUID-shaped ids: keep only rows the caller owns. Deleted and foreign
  -- ids are indistinguishable under INVOKER RLS, so both are dropped.
  -- Preserve first-seen order and de-duplicate.
  SELECT coalesce(pg_catalog.array_agg(s.x ORDER BY s.min_ord), '{}'::text[])
    INTO next_note_ids
  FROM (
    SELECT u.x, min(u.ord) AS min_ord
    FROM pg_catalog.unnest(next_note_ids) WITH ORDINALITY AS u(x, ord)
    WHERE EXISTS (
      SELECT 1 FROM public.notes n
      WHERE n.id = u.x::uuid AND n.user_id = caller
    )
    GROUP BY u.x
  ) AS s;

  SELECT coalesce(pg_catalog.array_agg(s.x ORDER BY s.min_ord), '{}'::text[])
    INTO next_paper_ids
  FROM (
    SELECT u.x, min(u.ord) AS min_ord
    FROM pg_catalog.unnest(next_paper_ids) WITH ORDINALITY AS u(x, ord)
    WHERE EXISTS (
      SELECT 1 FROM public.papers p
      WHERE p.id = u.x::uuid AND p.user_id = caller
    )
    GROUP BY u.x
  ) AS s;

  -- Research details: an absent key keeps the stored value, null clears it.
  next_success := CASE
    WHEN details ? 'success_criteria'
      THEN nullif(pg_catalog.btrim(coalesce(details ->> 'success_criteria', '')), '')
    ELSE existing.success_criteria
  END;
  next_falsification := CASE
    WHEN details ? 'falsification_criteria'
      THEN nullif(pg_catalog.btrim(coalesce(details ->> 'falsification_criteria', '')), '')
    ELSE existing.falsification_criteria
  END;
  next_review := CASE
    WHEN details ? 'next_review_date'
      THEN nullif(details ->> 'next_review_date', '')::date
    ELSE existing.next_review_date
  END;
  next_archived := CASE
    WHEN details ? 'archived_at'
      THEN nullif(details ->> 'archived_at', '')::timestamp with time zone
    ELSE existing.archived_at
  END;
  next_annotations := CASE
    WHEN details ? 'evidence_annotations'
      THEN coalesce(details -> 'evidence_annotations', '{}'::jsonb)
    ELSE coalesce(existing.evidence_annotations, '{}'::jsonb)
  END;

  IF pg_catalog.jsonb_typeof(next_annotations) IS DISTINCT FROM 'object' THEN
    -- A JSON null clears the annotations.
    IF pg_catalog.jsonb_typeof(next_annotations) = 'null' THEN
      next_annotations := '{}'::jsonb;
    ELSE
      RAISE EXCEPTION 'evidence_annotations must be a JSON object'
        USING ERRCODE = '22023';
    END IF;
  END IF;

  IF pg_catalog.char_length(coalesce(next_success, '')) > 2000
    OR pg_catalog.char_length(coalesce(next_falsification, '')) > 2000 THEN
    RAISE EXCEPTION 'evaluation criteria exceed 2000 characters'
      USING ERRCODE = '22001';
  END IF;

  -- Keep only annotations for ids that are still linked and carry a known
  -- stance or a rationale (trimmed to at most 500 characters).
  SELECT coalesce(
    pg_catalog.jsonb_object_agg(
      a.key,
      pg_catalog.jsonb_strip_nulls(pg_catalog.jsonb_build_object(
        'stance', CASE
          WHEN a.value ->> 'stance' IN ('supports', 'challenges') THEN a.value ->> 'stance'
          ELSE NULL
        END,
        'rationale', nullif(pg_catalog.left(pg_catalog.btrim(coalesce(a.value ->> 'rationale', '')), 500), '')
      ))
    ),
    '{}'::jsonb
  )
    INTO next_annotations
  FROM pg_catalog.jsonb_each(next_annotations) AS a
  WHERE pg_catalog.jsonb_typeof(a.value) = 'object'
    AND (a.key = ANY (next_note_ids) OR a.key = ANY (next_paper_ids))
    AND (
      a.value ->> 'stance' IN ('supports', 'challenges')
      OR pg_catalog.btrim(coalesce(a.value ->> 'rationale', '')) <> ''
    );

  next_history := coalesce(existing.stage_history, '[]'::jsonb);
  IF p_idea_id IS NOT NULL AND existing.stage IS DISTINCT FROM next_stage THEN
    cleaned_reason := nullif(pg_catalog.left(pg_catalog.btrim(coalesce(p_stage_reason, '')), 500), '');
    next_history := next_history || pg_catalog.jsonb_build_array(
      pg_catalog.jsonb_strip_nulls(pg_catalog.jsonb_build_object(
        'from', existing.stage,
        'to', next_stage,
        'at', pg_catalog.now(),
        'reason', cleaned_reason
      ))
    );
    -- Bound the stored history to the newest 100 events.
    IF pg_catalog.jsonb_array_length(next_history) > 100 THEN
      SELECT coalesce(pg_catalog.jsonb_agg(e.value ORDER BY e.ord), '[]'::jsonb)
        INTO next_history
      FROM pg_catalog.jsonb_array_elements(next_history) WITH ORDINALITY AS e(value, ord)
      WHERE e.ord > pg_catalog.jsonb_array_length(next_history) - 100;
    END IF;
  END IF;

  IF p_idea_id IS NULL THEN
    INSERT INTO public.ideas (
      user_id,
      title,
      description,
      stage,
      linked_note_ids,
      linked_paper_ids,
      success_criteria,
      falsification_criteria,
      evidence_annotations,
      stage_history,
      next_review_date,
      archived_at,
      updated_at
    )
    VALUES (
      caller,
      cleaned_title,
      cleaned_description,
      next_stage,
      next_note_ids,
      next_paper_ids,
      next_success,
      next_falsification,
      next_annotations,
      '[]'::jsonb,
      next_review,
      next_archived,
      pg_catalog.now()
    )
    RETURNING * INTO result;
  ELSE
    UPDATE public.ideas AS i
    SET
      title = cleaned_title,
      description = cleaned_description,
      stage = next_stage,
      linked_note_ids = next_note_ids,
      linked_paper_ids = next_paper_ids,
      success_criteria = next_success,
      falsification_criteria = next_falsification,
      evidence_annotations = next_annotations,
      stage_history = next_history,
      next_review_date = next_review,
      archived_at = next_archived,
      updated_at = pg_catalog.now()
    WHERE i.id = p_idea_id
      AND i.user_id = caller
    RETURNING i.* INTO result;

    IF NOT FOUND THEN
      RAISE EXCEPTION 'Idea % not found for user %', p_idea_id, caller;
    END IF;
  END IF;

  RETURN result;
END;
$$;

REVOKE ALL ON FUNCTION public.save_idea_with_links(uuid, uuid, text, text, text, text[], text[], text, jsonb) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.save_idea_with_links(uuid, uuid, text, text, text, text[], text[], text, jsonb) FROM anon;
GRANT EXECUTE ON FUNCTION public.save_idea_with_links(uuid, uuid, text, text, text, text[], text[], text, jsonb) TO authenticated;
GRANT EXECUTE ON FUNCTION public.save_idea_with_links(uuid, uuid, text, text, text, text[], text[], text, jsonb) TO service_role;

COMMENT ON FUNCTION public.save_idea_with_links(uuid, uuid, text, text, text, text[], text[], text, jsonb)
  IS 'SECURITY INVOKER. Creates or updates an idea as auth.uid() only (RLS applies). p_user_id must match the caller. UUID-shaped linked note/paper ids are filtered to rows the caller owns (deleted and foreign ids dropped together so the function is not an existence oracle); non-UUID-shaped ids raise 22P02. NULL link arrays on update keep then filter stored ids. p_details (jsonb) sets success_criteria, falsification_criteria, next_review_date, archived_at and evidence_annotations: absent keys keep stored values, null clears. A stage change appends {from,to,at,reason} to stage_history; p_stage_reason is the optional reason.';
