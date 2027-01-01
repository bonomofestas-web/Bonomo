-- "Sempre perguntar qual workspace abrir": preferência da pessoa (por e-mail do login). Sem ela, abre o principal ou o mais antigo.
CREATE TABLE IF NOT EXISTS public.user_login_prefs (
  email         TEXT PRIMARY KEY,
  ask_workspace BOOLEAN NOT NULL DEFAULT false
);
ALTER TABLE public.user_login_prefs ENABLE ROW LEVEL SECURITY; -- sem policy: só pelas funções abaixo

CREATE OR REPLACE FUNCTION public.space_login_ask() RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT COALESCE((SELECT ask_workspace FROM public.user_login_prefs WHERE email = lower(auth.jwt() ->> 'email')), false)
$$;

CREATE OR REPLACE FUNCTION public.space_set_login_ask(p_on boolean) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_email text := lower(COALESCE(auth.jwt() ->> 'email', ''));
BEGIN
  IF v_email = '' THEN RETURN; END IF;
  INSERT INTO public.user_login_prefs (email, ask_workspace) VALUES (v_email, p_on)
    ON CONFLICT (email) DO UPDATE SET ask_workspace = EXCLUDED.ask_workspace;
  -- perguntar sempre e ter um principal são escolhas excludentes
  IF p_on THEN UPDATE public.user_space_prefs SET is_priority = false WHERE email = v_email; END IF;
END $$;

REVOKE ALL ON FUNCTION public.space_login_ask(), public.space_set_login_ask(boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.space_login_ask(), public.space_set_login_ask(boolean) TO authenticated;
