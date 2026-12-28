-- Undoes 1796915400. Holds no user data. The edge functions may stay as they are:
-- each instance then counts for itself.
DROP FUNCTION public.consume_request_limit(text, integer, integer);
DROP TABLE public.request_limits;
