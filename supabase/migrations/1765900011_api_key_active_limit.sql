-- Serialize API gateway mints per owner. Existing keys are not changed.
-- The gateway inserts in READ COMMITTED; the count runs after acquiring the lock.
CREATE OR REPLACE FUNCTION public.enforce_api_key_active_limit()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
    IF NEW.revoked_at IS NULL AND (NEW.expires_at IS NULL OR NEW.expires_at > statement_timestamp()) THEN
        PERFORM pg_catalog.pg_advisory_xact_lock(
            pg_catalog.hashtextextended('researchquest-api-key:' || NEW.user_id::text, 0)
        );
        IF (
            SELECT count(*)
            FROM public.api_keys
            WHERE user_id = NEW.user_id
              AND revoked_at IS NULL
              AND (expires_at IS NULL OR expires_at > statement_timestamp())
        ) >= 10 THEN
            RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'API key active limit reached',
                CONSTRAINT = 'api_keys_active_limit';
        END IF;
    END IF;
    RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.enforce_api_key_active_limit() FROM PUBLIC, anon, authenticated;

CREATE TRIGGER api_keys_active_limit
    BEFORE INSERT ON public.api_keys
    FOR EACH ROW EXECUTE FUNCTION public.enforce_api_key_active_limit();
