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
