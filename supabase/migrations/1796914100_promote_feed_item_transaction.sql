-- Promote a Feed item as one transaction.
-- The Edge API used to claim the item, insert the destination row and then
-- patch the item metadata as three writes, so a failure in between could leave
-- a promoted item without a destination (or a destination without a confirmed
-- item). This function does all of it atomically: any failure rolls back the
-- destination row and the item status together, so a retry sees the item as it
-- was. The item row is locked first, so concurrent promotes serialise and the
-- loser reports 'already_promoted' instead of creating a duplicate.
--
-- SECURITY INVOKER with an empty search_path. It is called by the Edge API's
-- service-role client on behalf of the authenticated API-key owner, so the
-- owner is passed in and every statement is scoped to it; the browser roles
-- have no EXECUTE.
CREATE FUNCTION public.promote_feed_item(
  p_user_id uuid,
  p_item_id uuid,
  p_target text,
  p_row jsonb
)
RETURNS jsonb
LANGUAGE plpgsql
VOLATILE
SECURITY INVOKER
SET search_path = ''
AS $fn$
DECLARE
  v_table CONSTANT text := CASE p_target
    WHEN 'paper' THEN 'papers'
    WHEN 'task' THEN 'tasks'
    WHEN 'note' THEN 'notes'
  END;
  v_status text;
  v_row jsonb;
  v_cols text;
  v_entity jsonb;
  v_item jsonb;
BEGIN
  IF p_user_id IS NULL OR p_item_id IS NULL THEN
    RAISE EXCEPTION 'A user and a feed item are required' USING ERRCODE = '22023';
  END IF;
  IF v_table IS NULL THEN
    RAISE EXCEPTION 'Unknown promotion target' USING ERRCODE = '22023';
  END IF;
  IF jsonb_typeof(p_row) IS DISTINCT FROM 'object' THEN
    RAISE EXCEPTION 'The destination row must be an object' USING ERRCODE = '22023';
  END IF;

  SELECT f.status INTO v_status
    FROM public.feed_items AS f
    WHERE f.id = p_item_id AND f.user_id = p_user_id
    FOR UPDATE;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('outcome', 'not_found');
  END IF;
  IF v_status = 'promoted' THEN
    RETURN jsonb_build_object('outcome', 'already_promoted');
  END IF;

  -- The destination always belongs to the item's owner and gets a new ID.
  v_row := (p_row - 'id') || jsonb_build_object('user_id', p_user_id);
  SELECT string_agg(quote_ident(k), ', ' ORDER BY k) INTO v_cols FROM jsonb_object_keys(v_row) AS k;
  EXECUTE format(
    'INSERT INTO public.%1$I (%2$s) SELECT %2$s FROM jsonb_populate_record(NULL::public.%1$I, $1) RETURNING to_jsonb(public.%1$I.*)',
    v_table, v_cols
  ) INTO v_entity USING v_row;

  UPDATE public.feed_items AS f
    SET status = 'promoted',
        payload = CASE WHEN jsonb_typeof(f.payload) = 'object' THEN f.payload ELSE '{}'::jsonb END
          || jsonb_build_object('promotion', jsonb_build_object(
            'target', p_target,
            'entity_id', v_entity ->> 'id',
            'promoted_at', to_char(clock_timestamp() AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')
          ))
    WHERE f.id = p_item_id AND f.user_id = p_user_id
    RETURNING to_jsonb(f.*) INTO v_item;

  RETURN jsonb_build_object('outcome', 'promoted', 'entity', v_entity, 'item', v_item);
END;
$fn$;

REVOKE ALL ON FUNCTION public.promote_feed_item(uuid, uuid, text, jsonb) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.promote_feed_item(uuid, uuid, text, jsonb) FROM anon, authenticated;
GRANT EXECUTE ON FUNCTION public.promote_feed_item(uuid, uuid, text, jsonb) TO service_role;
