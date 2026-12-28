-- Request limits that hold however many instances of an edge function are running.
-- Rollback: docs/sql/rollback-shared-request-limits.sql
--
-- One row per caller and limit: how many requests its current window has seen and
-- when that window ends. A window starts with the first request after the last one
-- ended. The table is UNLOGGED because a counter is not worth writing to the
-- replication stream; after a database crash the counts start again from zero.
--
-- Only edge functions (service role) can read or write it.
--
-- Locks: creates new objects only. Safe to run again.
CREATE UNLOGGED TABLE IF NOT EXISTS public.request_limits (
  key text PRIMARY KEY CHECK (char_length(key) <= 200),
  used integer NOT NULL,
  resets_at timestamp with time zone NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_request_limits_resets_at ON public.request_limits (resets_at);

ALTER TABLE public.request_limits ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "No client access to request limits" ON public.request_limits;
CREATE POLICY "No client access to request limits"
  ON public.request_limits FOR ALL TO anon, authenticated
  USING (false) WITH CHECK (false);
REVOKE ALL ON TABLE public.request_limits FROM PUBLIC, anon, authenticated, service_role;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.request_limits TO service_role;

COMMENT ON TABLE public.request_limits IS
  'Requests counted per caller and window for edge function limits. Service-role only; written by consume_request_limit.';

-- Counts one request against p_key and says whether it is within p_limit.
-- Simultaneous requests with the same key wait for each other on the row; other
-- keys are unaffected. A refused request does not move the end of the window.
CREATE OR REPLACE FUNCTION public.consume_request_limit(
  p_key text,
  p_limit integer,
  p_window_seconds integer
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
DECLARE
  moment timestamptz := clock_timestamp();
  counted public.request_limits;
BEGIN
  IF p_limit < 1 OR p_window_seconds < 1 OR p_window_seconds > 86400 THEN
    RAISE EXCEPTION 'limit must be at least 1 and the window 1 to 86400 seconds'
      USING ERRCODE = '22023';
  END IF;

  INSERT INTO public.request_limits AS l (key, used, resets_at)
  VALUES (p_key, 1, moment + make_interval(secs => p_window_seconds))
  ON CONFLICT (key) DO UPDATE SET
    used = CASE WHEN l.resets_at <= moment THEN 1 ELSE LEAST(l.used, p_limit) + 1 END,
    resets_at = CASE WHEN l.resets_at <= moment THEN excluded.resets_at ELSE l.resets_at END
  RETURNING * INTO counted;

  -- A new window may have added a row, so clear more expired rows than that.
  IF counted.used = 1 THEN
    DELETE FROM public.request_limits
    WHERE key IN (
      SELECT expired.key FROM public.request_limits AS expired
      WHERE expired.resets_at <= moment
      ORDER BY expired.resets_at
      LIMIT 10
      FOR UPDATE SKIP LOCKED
    );
  END IF;

  RETURN jsonb_build_object(
    'allowed', counted.used <= p_limit,
    'remaining', GREATEST(p_limit - counted.used, 0),
    'reset_after_seconds', GREATEST(1, ceil(extract(epoch FROM counted.resets_at - moment)))::integer
  );
END;
$$;

REVOKE ALL ON FUNCTION public.consume_request_limit(text, integer, integer)
  FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.consume_request_limit(text, integer, integer) TO service_role;
