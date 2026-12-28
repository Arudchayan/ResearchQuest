-- Undoes 1796915600, if one of these functions stops finding its tables.
ALTER FUNCTION public.ensure_user_id() RESET search_path;
ALTER FUNCTION public.evaluate_user_streaks() RESET search_path;
ALTER FUNCTION public.handle_new_user() RESET search_path;
