-- ==============================================================================
-- F5 SYSTEM • O QUE CADA CONTA PODE USAR (módulos, limites e marca)
--
-- Plano define o padrão (saas_plans.features); a conta pode ter ajustes próprios (saas_accounts.features).
--   features = { "modules": { "financeiro": false }, "limits": { "users": 5 } }
-- Módulo ausente = liberado; limite ausente = sem limite. Conta sem cadastro comercial = tudo liberado,
-- então quem já usa o sistema não muda. Os limites valem no banco (usuários, agentes, unidades, funis,
-- números de WhatsApp) e no envio dos agentes (conversas e mensagens por mês).
-- Idempotente e apenas aditiva.
-- ==============================================================================

ALTER TABLE public.saas_plans ADD COLUMN IF NOT EXISTS features jsonb NOT NULL DEFAULT '{}'::jsonb;
ALTER TABLE public.saas_accounts
  ADD COLUMN IF NOT EXISTS features jsonb NOT NULL DEFAULT '{}'::jsonb,
  ADD COLUMN IF NOT EXISTS brand_name text,
  ADD COLUMN IF NOT EXISTS brand_logo_url text CHECK (brand_logo_url IS NULL OR brand_logo_url ~* '^https://');

-- Consumo dos agentes no mês: uma linha por lead atendido
CREATE TABLE IF NOT EXISTS public.saas_agent_usage (
  master_id uuid NOT NULL,
  month date NOT NULL,
  lead_id uuid NOT NULL,
  messages int NOT NULL DEFAULT 0,
  PRIMARY KEY (master_id, month, lead_id)
);
ALTER TABLE public.saas_agent_usage ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.saas_agent_usage FROM anon, authenticated;

/* ───────────── Regra ───────────── */
CREATE OR REPLACE FUNCTION public.f5_entitlements(p_master uuid) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT COALESCE((
    SELECT jsonb_build_object(
      'modules',
        CASE WHEN p.package = 'servicos' THEN '{"financeiro": false, "projetos": false, "eventos": false}'::jsonb ELSE '{}'::jsonb END
        || COALESCE(p.features -> 'modules', '{}'::jsonb) || COALESCE(a.features -> 'modules', '{}'::jsonb),
      'limits', COALESCE(p.features -> 'limits', '{}'::jsonb) || COALESCE(a.features -> 'limits', '{}'::jsonb),
      'brand_name', a.brand_name, 'brand_logo_url', a.brand_logo_url)
    FROM public.saas_accounts a LEFT JOIN public.saas_plans p ON p.id = a.plan_id
    WHERE a.master_id = p_master
  ), '{"modules": {}, "limits": {}}'::jsonb)
$$;

CREATE OR REPLACE FUNCTION public.f5_saas_usage(p_master uuid) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT jsonb_build_object(
    'users', (SELECT count(*) FROM public.collaborators WHERE COALESCE(master_id, id) = p_master AND COALESCE(active, true) AND NOT COALESCE(is_agent, false)),
    'agents', (SELECT count(*) FROM public.collaborators WHERE master_id = p_master AND COALESCE(active, true) AND is_agent),
    'venues', (SELECT count(*) FROM public.venues WHERE master_id = p_master),
    'funnels', (SELECT count(*) FROM public.commercial_funnels WHERE master_id = p_master),
    'whatsapp', (SELECT count(*) FROM public.sources WHERE master_id = p_master AND type = 'whatsapp_api'),
    'agent_conversations', (SELECT count(*) FROM public.saas_agent_usage WHERE master_id = p_master AND month = date_trunc('month', now() AT TIME ZONE 'America/Sao_Paulo')::date),
    'agent_messages', (SELECT COALESCE(sum(messages), 0) FROM public.saas_agent_usage WHERE master_id = p_master AND month = date_trunc('month', now() AT TIME ZONE 'America/Sao_Paulo')::date)
  )
$$;

-- Mensagem de bloqueio quando mais um item estouraria o limite; NULL = pode
CREATE OR REPLACE FUNCTION public.f5_saas_limit_check(p_master uuid, p_key text) RETURNS text
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE
  lim int := NULLIF(public.f5_entitlements(p_master) -> 'limits' ->> p_key, '')::int;
BEGIN
  IF lim IS NULL THEN RETURN NULL; END IF;
  IF (public.f5_saas_usage(p_master) ->> p_key)::int < lim THEN RETURN NULL; END IF;
  RETURN format('O plano desta conta atingiu o limite (máximo de %s: %s). Fale com o F5 System para ampliar.',
    CASE p_key WHEN 'users' THEN 'usuários' WHEN 'agents' THEN 'agentes de IA' WHEN 'venues' THEN 'unidades'
               WHEN 'funnels' THEN 'funis' WHEN 'whatsapp' THEN 'números de WhatsApp' ELSE p_key END, lim);
END $$;

CREATE OR REPLACE FUNCTION public.f5_saas_limit_guard() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  row_data jsonb := to_jsonb(NEW);
  v_key text := TG_ARGV[0];
  v_master uuid := NULLIF(row_data ->> 'master_id', '')::uuid;
  v_msg text;
  exists_already boolean;
BEGIN
  IF v_master IS NULL THEN RETURN NEW; END IF;
  IF TG_TABLE_NAME = 'collaborators' THEN
    IF lower(COALESCE(row_data ->> 'role', '')) = 'master' OR NOT COALESCE((row_data ->> 'active')::boolean, true) THEN RETURN NEW; END IF;
    -- alteração só conta quando reativa alguém
    IF TG_OP = 'UPDATE' AND COALESCE((to_jsonb(OLD) ->> 'active')::boolean, true) THEN RETURN NEW; END IF;
    v_key := CASE WHEN COALESCE((row_data ->> 'is_agent')::boolean, false) THEN 'agents' ELSE 'users' END;
  ELSIF TG_TABLE_NAME = 'sources' AND COALESCE(row_data ->> 'type', '') <> 'whatsapp_api' THEN
    RETURN NEW;
  END IF;
  -- "salvar" com ON CONFLICT passa por aqui mesmo quando o registro já existe
  IF TG_OP = 'INSERT' THEN
    EXECUTE format('SELECT EXISTS (SELECT 1 FROM public.%I WHERE id::text = $1)', TG_TABLE_NAME) INTO exists_already USING row_data ->> 'id';
    IF exists_already THEN RETURN NEW; END IF;
  END IF;
  v_msg := public.f5_saas_limit_check(v_master, v_key);
  IF v_msg IS NOT NULL THEN RAISE EXCEPTION '%', v_msg USING ERRCODE = 'P0001'; END IF;
  RETURN NEW;
END $$;

-- prefixo zz: roda depois dos gatilhos que preenchem o master_id
DROP TRIGGER IF EXISTS zz_saas_limit ON public.collaborators;
CREATE TRIGGER zz_saas_limit BEFORE INSERT OR UPDATE OF active ON public.collaborators FOR EACH ROW EXECUTE FUNCTION public.f5_saas_limit_guard('users');
DROP TRIGGER IF EXISTS zz_saas_limit ON public.venues;
CREATE TRIGGER zz_saas_limit BEFORE INSERT ON public.venues FOR EACH ROW EXECUTE FUNCTION public.f5_saas_limit_guard('venues');
DROP TRIGGER IF EXISTS zz_saas_limit ON public.commercial_funnels;
CREATE TRIGGER zz_saas_limit BEFORE INSERT ON public.commercial_funnels FOR EACH ROW EXECUTE FUNCTION public.f5_saas_limit_guard('funnels');
DROP TRIGGER IF EXISTS zz_saas_limit ON public.sources;
CREATE TRIGGER zz_saas_limit BEFORE INSERT ON public.sources FOR EACH ROW EXECUTE FUNCTION public.f5_saas_limit_guard('whatsapp');

-- Chamada pelo servidor antes de cada mensagem do agente. Devolve o motivo do bloqueio; NULL = enviar
CREATE OR REPLACE FUNCTION public.f5_agent_consume(p_master uuid, p_lead uuid) RETURNS text
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  ent jsonb := public.f5_entitlements(p_master);
  v_month date := date_trunc('month', now() AT TIME ZONE 'America/Sao_Paulo')::date;
  max_conv int := NULLIF(ent -> 'limits' ->> 'agent_conversations', '')::int;
  max_msg int := NULLIF(ent -> 'limits' ->> 'agent_messages', '')::int;
BEGIN
  IF ent -> 'modules' ->> 'agentes' = 'false' THEN RETURN 'O plano desta conta não inclui agentes de IA.'; END IF;
  IF max_conv IS NOT NULL OR max_msg IS NOT NULL THEN
    PERFORM pg_advisory_xact_lock(hashtext('saas-agent-' || p_master::text));
  END IF;
  -- conversa nova além do limite é recusada; as já iniciadas no mês continuam
  IF max_conv IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.saas_agent_usage WHERE master_id = p_master AND month = v_month AND lead_id = p_lead)
     AND (SELECT count(*) FROM public.saas_agent_usage WHERE master_id = p_master AND month = v_month) >= max_conv THEN
    RETURN format('Limite de %s conversas do agente neste mês atingido. A equipe precisa atender este contato.', max_conv);
  END IF;
  IF max_msg IS NOT NULL AND (SELECT COALESCE(sum(messages), 0) FROM public.saas_agent_usage WHERE master_id = p_master AND month = v_month) >= max_msg THEN
    RETURN format('Limite de %s mensagens do agente neste mês atingido. A equipe precisa atender este contato.', max_msg);
  END IF;
  INSERT INTO public.saas_agent_usage (master_id, month, lead_id, messages) VALUES (p_master, v_month, p_lead, 1)
  ON CONFLICT (master_id, month, lead_id) DO UPDATE SET messages = public.saas_agent_usage.messages + 1;
  RETURN NULL;
END $$;

/* ───────────── App (só a própria conta) ───────────── */
CREATE OR REPLACE FUNCTION public.my_entitlements() RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT public.f5_entitlements(public.f5_current_master_id())
$$;

/* ───────────── Central ───────────── */
CREATE OR REPLACE FUNCTION public.platform_client_access(p_master_id uuid) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
BEGIN
  PERFORM public.f5_require_platform_admin();
  RETURN COALESCE((
    SELECT jsonb_build_object(
      'package', p.package, 'plan_features', COALESCE(p.features, '{}'::jsonb), 'features', a.features,
      'brand_name', a.brand_name, 'brand_logo_url', a.brand_logo_url, 'usage', public.f5_saas_usage(a.master_id))
    FROM public.saas_accounts a LEFT JOIN public.saas_plans p ON p.id = a.plan_id
    WHERE a.master_id = p_master_id
  ), 'null'::jsonb);
END $$;

CREATE OR REPLACE FUNCTION public.platform_save_client_access(p_master_id uuid, p jsonb) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  PERFORM public.f5_require_platform_admin();
  UPDATE public.saas_accounts SET
    features = COALESCE(p -> 'features', '{}'::jsonb), brand_name = NULLIF(btrim(p ->> 'brand_name'), ''),
    brand_logo_url = NULLIF(btrim(p ->> 'brand_logo_url'), ''), updated_at = now()
  WHERE master_id = p_master_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'Salve o cadastro do cliente primeiro.'; END IF;
END $$;

CREATE OR REPLACE FUNCTION public.platform_save_plan_features(p_plan_id uuid, p jsonb) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  PERFORM public.f5_require_platform_admin();
  UPDATE public.saas_plans SET features = COALESCE(p, '{}'::jsonb), updated_at = now() WHERE id = p_plan_id;
END $$;

REVOKE ALL ON FUNCTION public.f5_entitlements(uuid), public.f5_saas_usage(uuid), public.f5_saas_limit_check(uuid, text),
  public.f5_saas_limit_guard(), public.f5_agent_consume(uuid, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.f5_saas_limit_check(uuid, text), public.f5_agent_consume(uuid, uuid) TO service_role;
REVOKE ALL ON FUNCTION public.my_entitlements(), public.platform_client_access(uuid), public.platform_save_client_access(uuid, jsonb),
  public.platform_save_plan_features(uuid, jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.my_entitlements(), public.platform_client_access(uuid), public.platform_save_client_access(uuid, jsonb),
  public.platform_save_plan_features(uuid, jsonb) TO authenticated;

NOTIFY pgrst, 'reload schema';
