-- Formato de venda e pós-venda por espaço de trabalho (um por Master, nunca por unidade ou funil). Idempotente.
--  parallel       = ao virar venda: gera o processo contratual e leva o lead ao pós-venda na hora (cada um com sua independência)
--  contract_first = ao virar venda: marca Ganho/dashboard na hora, mas o cliente só chega ao pós-venda quando o contrato é finalizado
--  client_only    = ao virar venda: o lead já cai no pós-venda como cliente; "contrato" vira só registro de serviço
CREATE TABLE IF NOT EXISTS public.workspace_settings (
  master_id uuid PRIMARY KEY,
  post_sale_mode text NOT NULL DEFAULT 'parallel' CHECK (post_sale_mode IN ('parallel', 'contract_first', 'client_only')),
  updated_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.workspace_settings ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.workspace_settings FROM anon, authenticated;

DROP TRIGGER IF EXISTS zz_audit ON public.workspace_settings;
CREATE TRIGGER zz_audit AFTER INSERT OR UPDATE ON public.workspace_settings FOR EACH ROW EXECUTE FUNCTION public.f5_audit_trigger('master_id');

-- Qualquer membro do espaço lê (o portal usa para decidir o que fazer ao ganhar). Sem linha: formato 1, como era antes.
CREATE OR REPLACE FUNCTION public.my_post_sale_mode() RETURNS text
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT COALESCE((SELECT post_sale_mode FROM public.workspace_settings WHERE master_id = public.f5_current_master_id()), 'parallel')
$$;

-- Só o dono do espaço troca; vale para as vendas novas
CREATE OR REPLACE FUNCTION public.space_set_post_sale_mode(p_mode text) RETURNS text
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE m uuid := public.f5_current_master_id();
BEGIN
  IF m IS NULL OR public.f5_current_collaborator_id() IS DISTINCT FROM m THEN RAISE EXCEPTION 'Só o responsável principal troca o formato de venda.' USING ERRCODE = '42501'; END IF;
  IF p_mode NOT IN ('parallel', 'contract_first', 'client_only') THEN RAISE EXCEPTION 'Formato inválido.'; END IF;
  INSERT INTO public.workspace_settings (master_id, post_sale_mode) VALUES (m, p_mode)
  ON CONFLICT (master_id) DO UPDATE SET post_sale_mode = EXCLUDED.post_sale_mode, updated_at = now();
  RETURN p_mode;
END $$;

-- Gestão troca na ficha da conta (a ação fica no registro de auditoria pelo gatilho)
CREATE OR REPLACE FUNCTION public.platform_set_post_sale_mode(p_master uuid, p_mode text) RETURNS text
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  PERFORM public.f5_require_platform_admin();
  IF p_mode NOT IN ('parallel', 'contract_first', 'client_only') THEN RAISE EXCEPTION 'Formato inválido.'; END IF;
  INSERT INTO public.workspace_settings (master_id, post_sale_mode) VALUES (p_master, p_mode)
  ON CONFLICT (master_id) DO UPDATE SET post_sale_mode = EXCLUDED.post_sale_mode, updated_at = now();
  RETURN p_mode;
END $$;

CREATE OR REPLACE FUNCTION public.platform_get_post_sale_mode(p_master uuid) RETURNS text
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
BEGIN
  PERFORM public.f5_require_platform_admin();
  RETURN COALESCE((SELECT post_sale_mode FROM public.workspace_settings WHERE master_id = p_master), 'parallel');
END $$;

REVOKE ALL ON FUNCTION public.my_post_sale_mode(), public.space_set_post_sale_mode(text), public.platform_set_post_sale_mode(uuid, text), public.platform_get_post_sale_mode(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.my_post_sale_mode(), public.space_set_post_sale_mode(text), public.platform_set_post_sale_mode(uuid, text), public.platform_get_post_sale_mode(uuid) TO authenticated;
