-- Aceite dos termos como prova: quem, quando, de onde, em qual versão e sobre quais textos. Registro imutável e retido na exclusão da conta.
ALTER TABLE public.legal_acceptances
  ADD COLUMN IF NOT EXISTS email text,
  ADD COLUMN IF NOT EXISTS user_name text,
  ADD COLUMN IF NOT EXISTS account_name text,
  ADD COLUMN IF NOT EXISTS ip text,
  ADD COLUMN IF NOT EXISTS user_agent text,
  ADD COLUMN IF NOT EXISTS method text,
  ADD COLUMN IF NOT EXISTS documents text[],
  ADD COLUMN IF NOT EXISTS texts_hash text;

-- Quem aceita não consegue editar nem apagar o próprio aceite (nem a Gestão): é prova.
CREATE OR REPLACE FUNCTION public.f5_legal_acceptance_immutable() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'O registro de aceite dos termos não pode ser alterado nem apagado.' USING ERRCODE = '42501';
END $$;
DROP TRIGGER IF EXISTS legal_acceptance_immutable ON public.legal_acceptances;
CREATE TRIGGER legal_acceptance_immutable BEFORE UPDATE OR DELETE ON public.legal_acceptances FOR EACH ROW EXECUTE FUNCTION public.f5_legal_acceptance_immutable();

DROP FUNCTION IF EXISTS public.legal_accept(text);
CREATE OR REPLACE FUNCTION public.legal_accept(p_version text, p_method text DEFAULT 'gate', p_hash text DEFAULT NULL, p_documents text[] DEFAULT NULL) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  h jsonb := COALESCE(NULLIF(current_setting('request.headers', true), '')::jsonb, '{}'::jsonb);
  v_ip text := COALESCE(NULLIF(h ->> 'cf-connecting-ip', ''), NULLIF(btrim(split_part(COALESCE(h ->> 'x-forwarded-for', ''), ',', 1)), ''), NULLIF(h ->> 'x-real-ip', ''));
  v_email text := lower(COALESCE(auth.jwt() ->> 'email', ''));
  m uuid := public.f5_current_master_id();
BEGIN
  IF auth.uid() IS NULL OR btrim(COALESCE(p_version, '')) = '' THEN RAISE EXCEPTION 'Sem permissão.' USING ERRCODE = '42501'; END IF;
  INSERT INTO public.legal_acceptances (user_id, master_id, version, email, user_name, account_name, ip, user_agent, method, documents, texts_hash)
  VALUES (auth.uid(), m, left(p_version, 40), NULLIF(v_email, ''),
          (SELECT left(c.name, 120) FROM public.collaborators c WHERE lower(c.email) = v_email AND (c.master_id = m OR c.id = m) ORDER BY (c.id = m) DESC LIMIT 1),
          left(public.f5_account_company(m), 160), left(v_ip, 64), left(h ->> 'user-agent', 300),
          CASE WHEN p_method IN ('gate', 'first_access', 'invite') THEN p_method ELSE 'gate' END,
          p_documents, left(p_hash, 80))
  ON CONFLICT (user_id, version) DO NOTHING;
END $$;
REVOKE ALL ON FUNCTION public.legal_accept(text, text, text, text[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.legal_accept(text, text, text, text[]) TO authenticated;

CREATE OR REPLACE FUNCTION public.platform_legal_acceptances(p_master uuid) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
BEGIN
  PERFORM public.f5_require_platform_admin();
  RETURN COALESCE((SELECT jsonb_agg(to_jsonb(l) - 'id' ORDER BY l.accepted_at DESC) FROM public.legal_acceptances l WHERE l.master_id = p_master), '[]'::jsonb);
END $$;
REVOKE ALL ON FUNCTION public.platform_legal_acceptances(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.platform_legal_acceptances(uuid) TO authenticated;

-- A exclusão da conta apaga tudo, menos a prova do aceite e o registro de ações da Gestão (exercício regular de direitos, LGPD art. 7, VI)
DO $$
DECLARE d text;
BEGIN
  SELECT pg_get_functiondef(to_regprocedure('public.f5_account_filter(text,uuid,text,integer)')) INTO d;
  IF d IS NOT NULL AND position('legal_acceptances' IN d) = 0 THEN
    d := replace(d, '''saas_legal_settings'',', '''saas_legal_settings'',''legal_acceptances'',''platform_audit_log'',');
    EXECUTE d;
  END IF;
  SELECT pg_get_functiondef(to_regprocedure('public.f5_account_residue(text[],text[])')) INTO d;
  IF d IS NOT NULL AND position('legal_acceptances' IN d) = 0 THEN
    d := replace(d, '''saas_deletion_requests'']', '''saas_deletion_requests'',''legal_acceptances'',''platform_audit_log'']');
    EXECUTE d;
  END IF;
END $$;
