-- Primeiros passos do dono (contagens da própria conta) e caixa de feedback do beta. Idempotente e aditiva.

CREATE OR REPLACE FUNCTION public.my_first_steps() RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE m uuid := public.f5_current_master_id();
BEGIN
  IF m IS NULL OR public.f5_current_collaborator_id() IS DISTINCT FROM m OR public.f5_is_platform_admin() THEN RETURN NULL; END IF;
  RETURN jsonb_build_object(
    'venues', (SELECT count(*) FROM public.venues WHERE master_id = m),
    'whatsapp', (SELECT count(*) FROM public.sources WHERE master_id = m AND status = 'active'),
    'funnels', (SELECT count(*) FROM public.commercial_funnels WHERE master_id = m),
    'team', (SELECT count(*) FROM public.collaborators WHERE master_id = m AND COALESCE(active, true) AND NOT COALESCE(is_agent, false)),
    'agents', (SELECT count(*) FROM public.collaborators WHERE master_id = m AND COALESCE(is_agent, false)),
    'leads', (SELECT count(*) FROM public.leads WHERE master_id = m));
END $$;
REVOKE ALL ON FUNCTION public.my_first_steps() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.my_first_steps() TO authenticated;

-- Feedback do beta: qualquer membro envia; a Gestão lê tudo. Escopo por conta (master_id).
CREATE TABLE IF NOT EXISTS public.beta_feedback (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  master_id uuid NOT NULL,
  user_id uuid NOT NULL,
  kind text NOT NULL DEFAULT 'idea' CHECK (kind IN ('bug', 'idea', 'praise', 'question')),
  message text NOT NULL CHECK (length(message) BETWEEN 3 AND 2000),
  page text,
  status text NOT NULL DEFAULT 'new' CHECK (status IN ('new', 'seen', 'done')),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS beta_feedback_master_idx ON public.beta_feedback (master_id, created_at DESC);
ALTER TABLE public.beta_feedback ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.beta_feedback FROM anon, authenticated;

CREATE OR REPLACE FUNCTION public.beta_feedback_send(p_kind text, p_message text, p_page text DEFAULT NULL) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE m uuid := public.f5_current_master_id();
BEGIN
  IF auth.uid() IS NULL OR m IS NULL THEN RAISE EXCEPTION 'Sem permissão.' USING ERRCODE = '42501'; END IF;
  IF (SELECT count(*) FROM public.beta_feedback WHERE user_id = auth.uid() AND created_at > now() - interval '1 hour') >= 20 THEN
    RAISE EXCEPTION 'Muitos envios seguidos. Tente de novo mais tarde.';
  END IF;
  INSERT INTO public.beta_feedback (master_id, user_id, kind, message, page)
  VALUES (m, auth.uid(), CASE WHEN p_kind IN ('bug', 'idea', 'praise', 'question') THEN p_kind ELSE 'idea' END, left(btrim(p_message), 2000), left(p_page, 120));
END $$;

CREATE OR REPLACE FUNCTION public.platform_beta_feedback(p_limit int DEFAULT 200) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
BEGIN
  PERFORM public.f5_require_platform_admin();
  RETURN COALESCE((SELECT jsonb_agg(to_jsonb(x) ORDER BY x.created_at DESC) FROM (
    SELECT f.id, f.kind, f.message, f.page, f.status, f.created_at, f.master_id, COALESCE(a.company_name, s.name) AS account, c.email AS email
    FROM public.beta_feedback f
    LEFT JOIN public.saas_accounts a ON a.master_id = f.master_id
    LEFT JOIN public.spaces s ON s.id = f.master_id
    LEFT JOIN public.collaborators c ON c.id = f.user_id
    ORDER BY f.created_at DESC LIMIT LEAST(GREATEST(COALESCE(p_limit, 200), 1), 500)) x), '[]'::jsonb);
END $$;

CREATE OR REPLACE FUNCTION public.platform_beta_feedback_set(p_id uuid, p_status text) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  PERFORM public.f5_require_platform_admin();
  UPDATE public.beta_feedback SET status = CASE WHEN p_status IN ('new', 'seen', 'done') THEN p_status ELSE status END WHERE id = p_id;
END $$;
REVOKE ALL ON FUNCTION public.beta_feedback_send(text, text, text), public.platform_beta_feedback(int), public.platform_beta_feedback_set(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.beta_feedback_send(text, text, text), public.platform_beta_feedback(int), public.platform_beta_feedback_set(uuid, text) TO authenticated;
