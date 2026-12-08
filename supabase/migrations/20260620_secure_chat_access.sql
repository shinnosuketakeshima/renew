DROP POLICY IF EXISTS "Allow anonymous inserts" ON public.chat_conversations;
DROP POLICY IF EXISTS "Allow anon to select own data" ON public.chat_conversations;
REVOKE ALL ON public.chat_conversations FROM PUBLIC, anon, authenticated;
GRANT INSERT ON public.chat_conversations TO service_role;
GRANT USAGE ON SEQUENCE public.chat_conversations_id_seq TO service_role;

ALTER TABLE public.taiken_experiences ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.taiken_experiences FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.taiken_experiences TO service_role;
GRANT USAGE ON SEQUENCE public.taiken_experiences_id_seq TO service_role;
REVOKE EXECUTE ON FUNCTION public.match_taiken_experiences(extensions.vector, int, double precision)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.match_taiken_experiences(extensions.vector, int, double precision)
  TO service_role;

CREATE TABLE public.taiken_chat_rate_limits (
  client_key text PRIMARY KEY,
  window_start bigint NOT NULL,
  request_count int NOT NULL
);

ALTER TABLE public.taiken_chat_rate_limits ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.taiken_chat_rate_limits FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.taiken_chat_rate_limits TO service_role;

CREATE FUNCTION public.reserve_taiken_chat_request(p_client_key text)
RETURNS boolean
LANGUAGE plpgsql
SET search_path = ''
AS $$
DECLARE
  current_window bigint;
  total_count int;
  client_count int;
BEGIN
  PERFORM pg_catalog.pg_advisory_xact_lock(218233037, 1);
  current_window := floor(extract(epoch FROM pg_catalog.clock_timestamp()) / 60);
  SELECT request_count INTO total_count FROM public.taiken_chat_rate_limits
    WHERE client_key = 'global' AND window_start = current_window;
  IF total_count IS NULL THEN
    DELETE FROM public.taiken_chat_rate_limits WHERE window_start <> current_window;
    total_count := 0;
  END IF;
  SELECT request_count INTO client_count FROM public.taiken_chat_rate_limits
    WHERE client_key = p_client_key AND window_start = current_window;
  IF total_count >= 60 OR coalesce(client_count, 0) >= 6 THEN
    RETURN false;
  END IF;
  INSERT INTO public.taiken_chat_rate_limits (client_key, window_start, request_count)
    VALUES ('global', current_window, total_count + 1),
           (p_client_key, current_window, coalesce(client_count, 0) + 1)
    ON CONFLICT (client_key) DO UPDATE
      SET window_start = excluded.window_start, request_count = excluded.request_count;
  RETURN true;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.reserve_taiken_chat_request(text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.reserve_taiken_chat_request(text) TO service_role;
