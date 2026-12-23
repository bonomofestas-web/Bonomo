-- Limites por plano que faltavam: leads, contatos e conversas do mês, com trava no banco e estado legível por qualquer membro da conta.
-- Limite ausente = sem limite (nada muda para quem não tem limite definido). A contagem só roda quando existe limite.

-- Uso de uma chave só: leads e contatos contam direto (índice), sem montar o uso inteiro da conta (a conta grande ficaria lenta a cada criação)
CREATE OR REPLACE FUNCTION public.f5_saas_usage_key(p_master uuid, p_key text) RETURNS int
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF p_key = 'leads' THEN RETURN (SELECT count(*) FROM public.leads WHERE master_id = p_master); END IF;
  IF p_key = 'contacts' THEN RETURN (SELECT count(*) FROM public.contacts WHERE master_id = p_master AND deleted_at IS NULL); END IF;
  IF p_key = 'conversations' THEN
    RETURN (SELECT count(DISTINCT lead_id) FROM public.lead_activities WHERE master_id = p_master AND type = 'contact'
              AND "timestamp" >= (date_trunc('month', now() AT TIME ZONE 'America/Sao_Paulo')) AT TIME ZONE 'America/Sao_Paulo');
  END IF;
  IF p_key = 'custom_avatars' THEN RETURN (SELECT count(*) FROM public.account_avatars WHERE master_id = p_master AND is_custom); END IF;
  IF p_key = 'call_numbers' THEN RETURN (SELECT count(*) FROM public.sources WHERE master_id = p_master AND type = 'whatsapp_api' AND calls_enabled); END IF;
  IF p_key = 'workspaces' THEN RETURN (SELECT count(*) FROM public.collaborators o WHERE o.master_id IS NULL AND lower(o.email) = (SELECT lower(m.email) FROM public.collaborators m WHERE m.id = p_master)); END IF;
  RETURN COALESCE((public.f5_saas_usage_base(p_master) ->> p_key)::int, 0);
END $$;
REVOKE ALL ON FUNCTION public.f5_saas_usage_key(uuid, text) FROM PUBLIC, anon, authenticated;

-- Mensagem amigável por tipo de limite
CREATE OR REPLACE FUNCTION public.f5_saas_limit_check(p_master uuid, p_key text) RETURNS text
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE
  lim int := NULLIF(public.f5_entitlements(p_master) -> 'limits' ->> p_key, '')::int;
BEGIN
  IF lim IS NULL THEN RETURN NULL; END IF;
  IF public.f5_saas_usage_key(p_master, p_key) < lim THEN RETURN NULL; END IF;
  RETURN format('O plano desta conta atingiu o limite (máximo de %s: %s). Faça o upgrade para continuar.',
    CASE p_key WHEN 'users' THEN 'usuários' WHEN 'agents' THEN 'avatares de IA' WHEN 'venues' THEN 'unidades'
               WHEN 'funnels' THEN 'funis' WHEN 'whatsapp' THEN 'números de WhatsApp' WHEN 'leads' THEN 'leads'
               WHEN 'contacts' THEN 'contatos' WHEN 'conversations' THEN 'conversas no mês' ELSE p_key END, lim);
END $$;
REVOKE ALL ON FUNCTION public.f5_saas_limit_check(uuid, text) FROM PUBLIC, anon, authenticated;

-- Uso: soma leads, contatos e conversas do mês (contatos distintos atendidos pela equipe)
CREATE OR REPLACE FUNCTION public.f5_saas_usage(p_master uuid) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT public.f5_saas_usage_base(p_master)
      || jsonb_build_object('custom_avatars', (SELECT count(*) FROM public.account_avatars WHERE master_id = p_master AND is_custom),
                            'call_numbers', (SELECT count(*) FROM public.sources WHERE master_id = p_master AND type = 'whatsapp_api' AND calls_enabled),
                            'workspaces', (SELECT count(*) FROM public.collaborators o
                                            WHERE o.master_id IS NULL AND lower(o.email) = (SELECT lower(m.email) FROM public.collaborators m WHERE m.id = p_master)))
      || jsonb_build_object(
           'leads', (SELECT count(*) FROM public.leads WHERE master_id = p_master),
           'contacts', (SELECT count(*) FROM public.contacts WHERE master_id = p_master AND deleted_at IS NULL),
           'conversations', (SELECT count(DISTINCT lead_id) FROM public.lead_activities
                              WHERE master_id = p_master AND type = 'contact'
                                AND "timestamp" >= (date_trunc('month', now() AT TIME ZONE 'America/Sao_Paulo')) AT TIME ZONE 'America/Sao_Paulo'))
$$;
REVOKE ALL ON FUNCTION public.f5_saas_usage(uuid) FROM PUBLIC, anon, authenticated;

-- Travas de criação: leads e contatos (inclusive os criados pelo webhook)
CREATE OR REPLACE FUNCTION public.f5_saas_count_guard() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_msg text;
BEGIN
  IF NEW.master_id IS NULL THEN RETURN NEW; END IF;
  v_msg := public.f5_saas_limit_check(NEW.master_id, TG_ARGV[0]);
  IF v_msg IS NOT NULL THEN RAISE EXCEPTION 'LIMITE_DO_PLANO: %', v_msg USING ERRCODE = 'P0001'; END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS zz_saas_limit ON public.leads;
CREATE TRIGGER zz_saas_limit BEFORE INSERT ON public.leads FOR EACH ROW EXECUTE FUNCTION public.f5_saas_count_guard('leads');
DROP TRIGGER IF EXISTS zz_saas_limit ON public.contacts;
CREATE TRIGGER zz_saas_limit BEFORE INSERT ON public.contacts FOR EACH ROW EXECUTE FUNCTION public.f5_saas_count_guard('contacts');

-- Estado dos limites para qualquer membro da conta (a tela troca botões e caixa de texto por avisos de upgrade)
CREATE OR REPLACE FUNCTION public.my_limit_state() RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_m uuid := public.f5_current_master_id();
  lim jsonb; k text; v jsonb; out jsonb := '{}'::jsonb;
BEGIN
  IF v_m IS NULL THEN RETURN out; END IF;
  lim := public.f5_entitlements(v_m) -> 'limits';
  FOR k, v IN SELECT * FROM jsonb_each(COALESCE(lim, '{}'::jsonb)) LOOP
    IF v = 'null'::jsonb THEN CONTINUE; END IF;
    out := out || jsonb_build_object(k, jsonb_build_object('limit', (v #>> '{}')::int, 'used', public.f5_saas_usage_key(v_m, k)));
  END LOOP;
  RETURN out;
END $$;
REVOKE ALL ON FUNCTION public.my_limit_state() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.my_limit_state() TO authenticated;
