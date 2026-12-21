-- Migration: safe retries for API creates (Idempotency-Key)
--
-- A caller that loses the response to a create cannot tell whether it took
-- effect. With an Idempotency-Key, the gateway calls api_create_idempotent,
-- which claims the key, inserts the rows and stores the result in ONE
-- transaction. There is no "claimed but unfinished" state to recover from:
-- either all of it committed, and a retry replays the stored result, or none of
-- it did, and a retry creates normally. Simultaneous requests with one key
-- serialize on the primary key.
--
-- Scope: a key belongs to one user, one credential (an API key id, or 'session'
-- for a signed-in user) and one operation. Nothing is ever looked up by the
-- caller-supplied key alone, so one owner's result cannot reach another.
--
-- Retention: 24 hours. The stored result repeats what the create returned, so
-- expired rows are removed as later keyed creates run, and deleting the user
-- deletes them.

CREATE TABLE public.api_idempotency_keys (
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  credential text NOT NULL,
  operation varchar(64) NOT NULL,
  idempotency_key varchar(255) NOT NULL,
  request_hash text NOT NULL,
  -- NULL only inside the transaction that is creating the rows.
  result jsonb,
  created_at timestamp with time zone NOT NULL DEFAULT now(),
  expires_at timestamp with time zone NOT NULL DEFAULT now() + interval '24 hours',
  PRIMARY KEY (user_id, credential, operation, idempotency_key)
);

CREATE INDEX idx_api_idempotency_keys_expires_at
  ON public.api_idempotency_keys (expires_at);

-- Gateway (service role) only. The policy states the default deny explicitly.
ALTER TABLE public.api_idempotency_keys ENABLE ROW LEVEL SECURITY;
CREATE POLICY "No client access to api idempotency keys"
  ON public.api_idempotency_keys FOR ALL TO anon, authenticated
  USING (false) WITH CHECK (false);
REVOKE ALL ON TABLE public.api_idempotency_keys FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.api_idempotency_keys TO service_role;

COMMENT ON TABLE public.api_idempotency_keys IS
  'Results of API creates sent with an Idempotency-Key, kept 24 hours so a retry returns the original result. Service-role only; written by api_create_idempotent.';

-- p_rows:   [{"index": 0, "row": {column: value, ...}}, ...], already validated
--           by the gateway. user_id is always overwritten with p_user_id.
-- p_errors: [{"index": 1, "error": "..."}], batch items the gateway rejected.
-- p_batch:  true  -> a row that fails to insert becomes an entry in errors;
--           false -> it raises, and the key stays unused.
-- Returns {"outcome": "created" | "replayed", "result": {"data": [], "errors": []}}
-- or      {"outcome": "mismatch"} when the key was used for a different request.
CREATE FUNCTION public.api_create_idempotent(
  p_user_id uuid,
  p_credential text,
  p_operation text,
  p_idempotency_key text,
  p_request_hash text,
  p_table text,
  p_columns text[],
  p_rows jsonb,
  p_errors jsonb,
  p_batch boolean
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public, pg_temp
AS $$
DECLARE
  existing public.api_idempotency_keys;
  item jsonb;
  new_row jsonb;
  column_list text;
  known_columns integer;
  created jsonb;
  created_rows jsonb := '[]'::jsonb;
  item_errors jsonb := coalesce(p_errors, '[]'::jsonb);
  final_result jsonb;
BEGIN
  IF p_table IS NULL OR p_table <> ALL (ARRAY[
    'notes', 'papers', 'ideas', 'topics', 'tasks', 'research_goals'
  ]) THEN
    RAISE EXCEPTION 'unsupported table' USING ERRCODE = '22023';
  END IF;

  -- An expired key can be used again.
  DELETE FROM public.api_idempotency_keys AS k
  WHERE k.user_id = p_user_id
    AND k.credential = p_credential
    AND k.operation = p_operation
    AND k.idempotency_key = p_idempotency_key
    AND k.expires_at <= now();

  -- Waits here while another request with the same key is still running.
  INSERT INTO public.api_idempotency_keys
    (user_id, credential, operation, idempotency_key, request_hash)
  VALUES
    (p_user_id, p_credential, p_operation, p_idempotency_key, p_request_hash)
  ON CONFLICT DO NOTHING;

  IF NOT FOUND THEN
    SELECT k.* INTO existing
    FROM public.api_idempotency_keys AS k
    WHERE k.user_id = p_user_id
      AND k.credential = p_credential
      AND k.operation = p_operation
      AND k.idempotency_key = p_idempotency_key;
    IF NOT FOUND THEN
      -- Expired and removed between the two statements.
      RAISE EXCEPTION 'idempotency key changed concurrently' USING ERRCODE = '40001';
    END IF;
    IF existing.request_hash <> p_request_hash THEN
      RETURN jsonb_build_object('outcome', 'mismatch');
    END IF;
    RETURN jsonb_build_object('outcome', 'replayed', 'result', existing.result);
  END IF;

  FOR item IN
    SELECT e.value FROM jsonb_array_elements(p_rows) WITH ORDINALITY AS e(value, ord) ORDER BY e.ord
  LOOP
    BEGIN
      new_row := (item -> 'row') || jsonb_build_object('user_id', p_user_id);

      -- Name only the supplied columns so every other one keeps its default.
      SELECT string_agg(format('%I', a.attname), ', ' ORDER BY a.attnum), count(*)
        INTO column_list, known_columns
      FROM pg_attribute AS a
      WHERE a.attrelid = format('public.%I', p_table)::regclass
        AND a.attnum > 0
        AND NOT a.attisdropped
        AND new_row ? a.attname::text;
      IF known_columns <> (SELECT count(*) FROM jsonb_object_keys(new_row)) THEN
        RAISE EXCEPTION 'unknown column in request' USING ERRCODE = '42703';
      END IF;

      EXECUTE format(
        'INSERT INTO public.%1$I AS t (%2$s) '
        'SELECT %2$s FROM jsonb_populate_record(NULL::public.%1$I, $1) '
        'RETURNING to_jsonb(t.*)',
        p_table, column_list
      ) INTO created USING new_row;

      created_rows := created_rows || jsonb_build_array((
        SELECT jsonb_object_agg(c.key, c.value)
        FROM jsonb_each(created) AS c
        WHERE c.key = ANY (p_columns)
      ));
    EXCEPTION WHEN OTHERS THEN
      IF NOT p_batch THEN
        RAISE;
      END IF;
      item_errors := item_errors || jsonb_build_array(
        jsonb_build_object('index', item -> 'index', 'error', SQLERRM)
      );
    END;
  END LOOP;

  SELECT jsonb_build_object(
    'data', created_rows,
    'errors', coalesce(jsonb_agg(e.value ORDER BY (e.value ->> 'index')::integer), '[]'::jsonb)
  ) INTO final_result
  FROM jsonb_array_elements(item_errors) AS e;

  UPDATE public.api_idempotency_keys AS k
  SET result = final_result
  WHERE k.user_id = p_user_id
    AND k.credential = p_credential
    AND k.operation = p_operation
    AND k.idempotency_key = p_idempotency_key;

  -- Bounded cleanup of other expired rows. SKIP LOCKED: never waits, so it
  -- cannot deadlock with another request doing the same.
  DELETE FROM public.api_idempotency_keys AS k
  WHERE k.ctid = ANY (ARRAY(
    SELECT old.ctid
    FROM public.api_idempotency_keys AS old
    WHERE old.expires_at <= now()
    ORDER BY old.expires_at
    LIMIT 100
    FOR UPDATE SKIP LOCKED
  ));

  RETURN jsonb_build_object('outcome', 'created', 'result', final_result);
END;
$$;

REVOKE ALL ON FUNCTION public.api_create_idempotent(uuid, text, text, text, text, text, text[], jsonb, jsonb, boolean) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.api_create_idempotent(uuid, text, text, text, text, text, text[], jsonb, jsonb, boolean) TO service_role;

COMMENT ON FUNCTION public.api_create_idempotent(uuid, text, text, text, text, text, text[], jsonb, jsonb, boolean)
  IS 'Service-role only. Claims an idempotency key, inserts the given entity rows for p_user_id and stores the result in one transaction; a repeat within 24 hours returns the stored result.';
