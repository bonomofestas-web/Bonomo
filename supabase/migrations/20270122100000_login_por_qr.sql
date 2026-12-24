-- Login no computador autorizado pelo celular (QR Code). Idempotente.
-- Segurança:
--  * a tabela não tem policy e está revogada para anon/authenticated: só o servidor (service role) e as 2 funções abaixo a tocam;
--  * o QR leva apenas o id da sessão; o SEGREDO fica na memória do computador que pediu (guardamos só o hash);
--  * o celular precisa estar logado e escolher, entre 3 números, o que aparece no computador (impede aprovar o QR de outra pessoa sem ver a tela);
--  * vale 2 minutos, uma tentativa de aprovação e uma única retirada da sessão.
CREATE TABLE IF NOT EXISTS public.login_qr_sessions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  secret_hash text NOT NULL,
  code integer NOT NULL,
  decoys integer[] NOT NULL,
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'denied', 'claimed')),
  approved_user uuid,
  approved_email text,
  approved_at timestamptz,
  req_ip text,
  req_agent text,
  created_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL
);
CREATE INDEX IF NOT EXISTS login_qr_sessions_ip_idx ON public.login_qr_sessions (req_ip, created_at DESC);
ALTER TABLE public.login_qr_sessions ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.login_qr_sessions FROM PUBLIC, anon, authenticated;

-- O que o celular mostra antes de autorizar: aparelho que pediu e as 3 opções de número
CREATE OR REPLACE FUNCTION public.qr_login_info(p_id uuid) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE s public.login_qr_sessions;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Sem permissão.' USING ERRCODE = '42501'; END IF;
  SELECT * INTO s FROM public.login_qr_sessions WHERE id = p_id;
  IF NOT FOUND OR s.status <> 'pending' OR s.expires_at < now() THEN RAISE EXCEPTION 'Este QR Code venceu. Gere outro no computador.'; END IF;
  RETURN jsonb_build_object(
    'agent', left(COALESCE(s.req_agent, ''), 160), 'created_at', s.created_at, 'seconds_left', GREATEST(0, extract(epoch FROM (s.expires_at - now()))::int),
    'options', (SELECT jsonb_agg(n ORDER BY n) FROM unnest(s.decoys || s.code) AS n));
END $$;

-- Autoriza (acertou o número) ou nega (errou). Uma tentativa só.
CREATE OR REPLACE FUNCTION public.qr_login_approve(p_id uuid, p_choice integer) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE s public.login_qr_sessions; v_email text := lower(COALESCE(auth.jwt() ->> 'email', ''));
BEGIN
  IF auth.uid() IS NULL OR v_email = '' THEN RAISE EXCEPTION 'Sem permissão.' USING ERRCODE = '42501'; END IF;
  SELECT * INTO s FROM public.login_qr_sessions WHERE id = p_id FOR UPDATE;
  IF NOT FOUND OR s.status <> 'pending' OR s.expires_at < now() THEN RAISE EXCEPTION 'Este QR Code venceu. Gere outro no computador.'; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.collaborators WHERE lower(email) = v_email AND COALESCE(active, true)) THEN
    RAISE EXCEPTION 'Seu acesso está bloqueado.';
  END IF;
  IF p_choice IS DISTINCT FROM s.code THEN
    UPDATE public.login_qr_sessions SET status = 'denied' WHERE id = p_id;
    RETURN false;
  END IF;
  UPDATE public.login_qr_sessions SET status = 'approved', approved_user = auth.uid(), approved_email = v_email, approved_at = now() WHERE id = p_id;
  RETURN true;
END $$;

REVOKE ALL ON FUNCTION public.qr_login_info(uuid), public.qr_login_approve(uuid, integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.qr_login_info(uuid), public.qr_login_approve(uuid, integer) TO authenticated;
NOTIFY pgrst, 'reload schema';
