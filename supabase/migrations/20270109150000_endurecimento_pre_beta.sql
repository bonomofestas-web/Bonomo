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
