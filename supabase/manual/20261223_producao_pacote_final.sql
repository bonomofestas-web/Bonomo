-- F5 System v3.104.4: pacote final de produção (limites otimizados, aceite como prova, endurecimento, leads retidos). Idempotente.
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

-- F5 System v3.104.2/v3.104.3: prova do aceite dos termos + endurecimento da auditoria pré-beta.
-- Rode no SQL Editor da PRODUÇÃO, ANTES do push. Idempotente.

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

-- Endurecimento da auditoria pré-beta (v3.104.3). Idempotente.

-- 1) Funções de entrada novas: anônimo não executa (já se recusavam sem login; agora nem chegam a rodar).
--    Ficam de fora as públicas por desenho (collaborator_login_status, f5_legal_public) e os auxiliares usados em políticas de RLS (f5_active_space, f5_current_*).
DO $$
DECLARE r record;
BEGIN
  FOR r IN
    SELECT p.oid::regprocedure AS sig, p.prorettype = 'trigger'::regtype AS is_trigger
    FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public' AND p.prokind = 'f'
      AND (p.proname ~ '^(my_|platform_|space_|tm_|avatar_|account_request|legal_accept|beta_feedback)' OR p.proname IN ('f5_new_client_code', 'my_account_status')
           OR (p.prorettype = 'trigger'::regtype AND p.proname IN ('f5_avatar_due', 'f5_marketplace_addon_sync', 'f5_saas_count_guard', 'f5_sources_call_guard', 'trg_marketplace_order_to_request', 'trg_spaces_client_code')))
      AND p.proname NOT IN ('collaborator_login_status', 'f5_legal_public')
  LOOP
    EXECUTE format('REVOKE EXECUTE ON FUNCTION %s FROM PUBLIC, anon', r.sig);
    IF r.is_trigger THEN EXECUTE format('REVOKE EXECUTE ON FUNCTION %s FROM authenticated', r.sig); END IF;
  END LOOP;
END $$;

-- 2) Tabelas novas: ninguém grava pelo navegador (só por função ou pelo servidor), anônimo nem lê.
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['spaces', 'space_invites', 'space_creation_grants', 'traffic_manager_links', 'account_avatars', 'avatar_templates',
                           'platform_requests', 'saas_refunds', 'account_addons', 'coming_soon_items', 'user_space_prefs'] LOOP
    IF to_regclass('public.' || t) IS NOT NULL THEN
      EXECUTE format('REVOKE ALL ON public.%I FROM anon', t);
      EXECUTE format('REVOKE INSERT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER ON public.%I FROM authenticated', t);
    END IF;
  END LOOP;
END $$;

-- 3) Somente leitura de verdade: a trava de gravação (conta vencida há 7+ dias, teste vencido, conta privada ou encerrada)
--    passa a cobrir também tarefas, financeiro, agenda, metas, pesquisas, follow-up e demais dados de negócio.
--    Ficam livres: login e presença, notificações, preferências, conversas internas, aceite dos termos, cancelamento e feedback.
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY[
    'admin_tasks', 'task_databases', 'task_custom_statuses', 'task_custom_types', 'task_property_definitions', 'proposals',
    'fin_accounts', 'fin_budgets', 'fin_categories', 'fin_payables', 'fin_payable_allocations', 'fin_receivables', 'fin_recurrences',
    'fin_transactions', 'fin_card_settlements', 'fin_card_terminals', 'fin_contract_cancellations', 'fin_contract_reviews',
    'fin_contract_stage_overrides', 'fin_revenue_recognition', 'event_schedules', 'event_staff', 'venue_events', 'venue_goals',
    'collaborator_goals', 'team_goals', 'goal_periods', 'goal_reward_rules', 'surveys', 'survey_questions', 'survey_responses',
    'mql_profiles', 'mql_questions', 'mql_profile_funnels', 'followup_campaigns', 'followup_targets', 'tv_screens', 'tv_media', 'tv_events',
    'referrals', 'supplier_quotes', 'specialist_availability', 'appointment_types', 'family_groups', 'funnel_attendance_config',
    'funnel_attendant_numbers', 'job_roles', 'job_sectors', 'venue_baselines', 'venue_share_groups', 'venue_share_membership',
    'contact_venue_access', 'lead_attendance', 'marketplace_orders'] LOOP
    IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = t AND column_name = 'master_id') THEN
      EXECUTE format('DROP TRIGGER IF EXISTS trg_f5_locked_write ON public.%I', t);
      EXECUTE format('CREATE TRIGGER trg_f5_locked_write BEFORE INSERT OR UPDATE OR DELETE ON public.%I FOR EACH ROW EXECUTE FUNCTION public.f5_locked_write_guard()', t);
    END IF;
  END LOOP;
END $$;

-- 4) Página de upgrade: mostra o plano atual e só os planos que a Gestão marcou como públicos (planos sob medida de outros clientes nunca aparecem)
CREATE OR REPLACE FUNCTION public.my_upgrade_options() RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE m uuid := public.f5_current_master_id(); cur uuid;
BEGIN
  IF m IS NULL THEN RAISE EXCEPTION 'Sem permissão.' USING ERRCODE = '42501'; END IF;
  SELECT plan_id INTO cur FROM public.saas_accounts WHERE master_id = m;
  RETURN jsonb_build_object(
    'current_plan_id', cur,
    'plans', COALESCE((SELECT jsonb_agg(jsonb_build_object('id', p.id, 'code', p.code, 'name', p.name, 'price_monthly', p.price_monthly,
                'limits', COALESCE(p.features -> 'limits', '{}'::jsonb), 'modules', COALESCE(p.features -> 'modules', '{}'::jsonb)) ORDER BY p.price_monthly)
              FROM public.saas_plans p WHERE p.active AND (p.id = cur OR COALESCE(p.features ->> 'upgrade_visible', 'false') = 'true')), '[]'::jsonb),
    'support', public.my_support_contact());
END $$;
REVOKE ALL ON FUNCTION public.my_upgrade_options() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.my_upgrade_options() TO authenticated;

-- Limite de leads e contatos: cadastro manual para no limite; o que chega pelo WhatsApp tem uma tolerância (padrão 10%) e,
-- passando dela, o contato novo fica RETIDO (não se perde) até a conta ampliar o plano. Idempotente.

-- Tolerância para o que chega sozinho (WhatsApp, importação): padrão 10%, ajustável por plano em features.overage_pct (0 a 50)
CREATE OR REPLACE FUNCTION public.f5_saas_overage_pct(p_master uuid) RETURNS int
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT LEAST(50, GREATEST(0, COALESCE((SELECT NULLIF(p.features ->> 'overage_pct', '')::int
                                         FROM public.saas_accounts a JOIN public.saas_plans p ON p.id = a.plan_id WHERE a.master_id = p_master), 10)))
$$;
REVOKE ALL ON FUNCTION public.f5_saas_overage_pct(uuid) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.f5_saas_count_guard() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE lim int; used int; cap int;
BEGIN
  IF NEW.master_id IS NULL THEN RETURN NEW; END IF;
  lim := NULLIF(public.f5_entitlements(NEW.master_id) -> 'limits' ->> TG_ARGV[0], '')::int;
  IF lim IS NULL THEN RETURN NEW; END IF;
  used := public.f5_saas_usage_key(NEW.master_id, TG_ARGV[0]);
  -- pessoa logada (cadastro manual): trava no limite. Servidor (WhatsApp, importação): trava só depois da tolerância.
  cap := CASE WHEN auth.uid() IS NOT NULL THEN lim ELSE lim + ceil(lim * public.f5_saas_overage_pct(NEW.master_id) / 100.0)::int END;
  IF used >= cap THEN
    RAISE EXCEPTION 'LIMITE_DO_PLANO: O plano desta conta atingiu o limite de % (máximo: %). Faça o upgrade para continuar.',
      CASE TG_ARGV[0] WHEN 'leads' THEN 'leads' ELSE 'contatos' END, lim USING ERRCODE = 'P0001';
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.f5_saas_count_guard() FROM PUBLIC, anon, authenticated;

-- Contatos retidos: chegaram pelo WhatsApp acima da tolerância. A mensagem original fica guardada na caixa de entrada (whatsapp_inbox)
CREATE TABLE IF NOT EXISTS public.held_leads (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  master_id uuid NOT NULL,
  venue_id uuid,
  inbox_id uuid UNIQUE,
  phone text,
  name text,
  preview text,
  status text NOT NULL DEFAULT 'held' CHECK (status IN ('held', 'released', 'discarded')),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS held_leads_master_idx ON public.held_leads (master_id, status, created_at DESC);
ALTER TABLE public.held_leads ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.held_leads FROM anon, authenticated;

-- Só o servidor (webhook) chama: guarda o contato e tira a mensagem da fila de reprocessamento automático
CREATE OR REPLACE FUNCTION public.wa_hold_lead(p_master uuid, p_venue uuid, p_inbox uuid, p_phone text, p_name text, p_preview text) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF p_master IS NULL THEN RETURN; END IF;
  INSERT INTO public.held_leads (master_id, venue_id, inbox_id, phone, name, preview)
  VALUES (p_master, p_venue, p_inbox, left(p_phone, 40), left(p_name, 120), left(p_preview, 300))
  ON CONFLICT (inbox_id) DO NOTHING;
  IF p_inbox IS NOT NULL THEN
    UPDATE public.whatsapp_inbox SET status = 'held', attempts = 5, error = 'LIMITE_DO_PLANO', master_id = COALESCE(master_id, p_master) WHERE id = p_inbox;
  END IF;
END $$;
REVOKE ALL ON FUNCTION public.wa_hold_lead(uuid, uuid, uuid, text, text, text) FROM PUBLIC, anon, authenticated;

-- Retidos vistos pela conta: total, contatos distintos e os mais recentes
CREATE OR REPLACE FUNCTION public.my_held_leads() RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE m uuid := public.f5_current_master_id();
BEGIN
  IF m IS NULL THEN RETURN jsonb_build_object('count', 0, 'items', '[]'::jsonb, 'overage_pct', 10); END IF;
  RETURN jsonb_build_object(
    'count', (SELECT count(DISTINCT COALESCE(phone, id::text)) FROM public.held_leads WHERE master_id = m AND status = 'held'),
    'overage_pct', public.f5_saas_overage_pct(m),
    'items', COALESCE((SELECT jsonb_agg(jsonb_build_object('id', h.id, 'name', h.name, 'phone', h.phone, 'preview', h.preview, 'created_at', h.created_at) ORDER BY h.created_at DESC)
                       FROM (SELECT * FROM public.held_leads WHERE master_id = m AND status = 'held' ORDER BY created_at DESC LIMIT 30) h), '[]'::jsonb));
END $$;

-- Depois do upgrade: devolve as mensagens retidas à fila (o reprocessamento automático cria os leads)
CREATE OR REPLACE FUNCTION public.held_leads_release() RETURNS int
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE m uuid := public.f5_current_master_id(); lim int; used int; n int;
BEGIN
  IF m IS NULL OR public.f5_current_collaborator_id() IS DISTINCT FROM m THEN RAISE EXCEPTION 'Só o responsável principal libera os contatos retidos.' USING ERRCODE = '42501'; END IF;
  lim := NULLIF(public.f5_entitlements(m) -> 'limits' ->> 'leads', '')::int;
  used := public.f5_saas_usage_key(m, 'leads');
  IF lim IS NOT NULL AND used >= lim THEN RAISE EXCEPTION 'Seu plano ainda está no limite de leads. Faça o upgrade e libere de novo.'; END IF;
  UPDATE public.whatsapp_inbox SET status = 'received', attempts = 0, error = NULL
   WHERE id IN (SELECT inbox_id FROM public.held_leads WHERE master_id = m AND status = 'held' AND inbox_id IS NOT NULL);
  UPDATE public.held_leads SET status = 'released' WHERE master_id = m AND status = 'held';
  GET DIAGNOSTICS n = ROW_COUNT;
  RETURN n;
END $$;

CREATE OR REPLACE FUNCTION public.held_leads_discard() RETURNS int
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE m uuid := public.f5_current_master_id(); n int;
BEGIN
  IF m IS NULL OR public.f5_current_collaborator_id() IS DISTINCT FROM m THEN RAISE EXCEPTION 'Só o responsável principal descarta os contatos retidos.' USING ERRCODE = '42501'; END IF;
  UPDATE public.whatsapp_inbox SET status = 'done', error = NULL, processed_at = now()
   WHERE id IN (SELECT inbox_id FROM public.held_leads WHERE master_id = m AND status = 'held' AND inbox_id IS NOT NULL);
  UPDATE public.held_leads SET status = 'discarded' WHERE master_id = m AND status = 'held';
  GET DIAGNOSTICS n = ROW_COUNT;
  RETURN n;
END $$;
REVOKE ALL ON FUNCTION public.my_held_leads(), public.held_leads_release(), public.held_leads_discard() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.my_held_leads(), public.held_leads_release(), public.held_leads_discard() TO authenticated;

-- A exclusão da conta apaga os retidos (têm telefone e nome de terceiros); a tabela segue o filtro padrão por master_id
