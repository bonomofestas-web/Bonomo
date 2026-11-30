-- ==============================================================================
-- F5 SYSTEM • SEGURANÇA: FECHA O ACESSO ANÔNIMO ÀS TABELAS DO PAINEL (fase 1)
-- Data: 2026-11-29
--
-- Problema: as policies *_full_access (USING true) valiam para `anon`. A chave anon vai no JavaScript do site,
-- então qualquer pessoa SEM LOGIN conseguia ler/alterar/apagar contratos, mensagens, tarefas etc. e ler os
-- tokens das instâncias de WhatsApp (sources.whatsapp_instance_id).
--
-- O que muda:
-- 1) Tabelas usadas só pelo painel logado: a policy existente passa a valer apenas para `authenticated`.
-- 2) sources: visitante sem login só LÊ origens ativas e SEM a coluna whatsapp_instance_id (token).
--    Escrita em sources só com login.
--
-- Fica para a fase 2 (exige mover fluxos públicos para api/ e policies por master_id):
--   leads, contacts, contact_venue_access, commercial_funnels, venues, collaborators (login), password_reset_codes,
--   debutantes, guests, referrals, appointments, source_events, catálogos, system_feature_flags.
--
-- Idempotente. Reverter: ALTER POLICY <nome> ON <tabela> TO anon, authenticated;
-- ==============================================================================

-- 1. Tabelas exclusivas do painel ------------------------------------------------
DO $$
DECLARE
  r RECORD;
BEGIN
  FOR r IN
    SELECT p.tablename, p.policyname
    FROM pg_policies p
    WHERE p.schemaname = 'public'
      AND 'anon' = ANY (p.roles)
      AND p.tablename IN (
        'contracts', 'clients', 'contract_funnel_placements',
        'lead_activities', 'lead_participants',
        'quick_messages',
        'support_tickets', 'support_ticket_messages',
        'admin_tasks', 'task_comments', 'task_custom_statuses', 'task_custom_types',
        'task_databases', 'task_property_definitions',
        'team_goals', 'venue_goals',
        'contact_dependents', 'family_groups', 'event_schedules', 'journey_templates',
        'venue_agenda_configs', 'venue_events',
        'system_broadcast_announcements'
      )
  LOOP
    EXECUTE format('ALTER POLICY %I ON public.%I TO authenticated', r.policyname, r.tablename);
    RAISE NOTICE 'anon removido: %.%', r.tablename, r.policyname;
  END LOOP;
END $$;

-- 2. sources: leitura pública restrita, sem token ---------------------------------
DO $$
DECLARE
  r RECORD;
  cols TEXT;
BEGIN
  FOR r IN
    SELECT policyname FROM pg_policies
    WHERE schemaname = 'public' AND tablename = 'sources' AND 'anon' = ANY (roles)
      AND policyname <> 'sources_public_read_active'
  LOOP
    EXECUTE format('ALTER POLICY %I ON public.sources TO authenticated', r.policyname);
  END LOOP;

  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'sources' AND policyname = 'sources_public_read_active') THEN
    CREATE POLICY sources_public_read_active ON public.sources FOR SELECT TO anon USING (status = 'active');
  END IF;

  SELECT string_agg(quote_ident(column_name), ', ' ORDER BY ordinal_position) INTO cols
  FROM information_schema.columns
  WHERE table_schema = 'public' AND table_name = 'sources' AND column_name <> 'whatsapp_instance_id';

  REVOKE SELECT, INSERT, UPDATE, DELETE ON public.sources FROM anon;
  EXECUTE format('GRANT SELECT (%s) ON public.sources TO anon', cols);
END $$;

-- 3. collaborators: sem login só LEITURA (a tela de login ainda consulta antes de autenticar).
--    Antes, sem login, dava para gravar uma senha na ficha de qualquer colaborador e entrar com ela.
--    Senha nova passa sempre por /api/activate-collaborator (service role) ou por sessão autenticada.
DO $$
DECLARE
  r RECORD;
BEGIN
  FOR r IN
    SELECT policyname FROM pg_policies
    WHERE schemaname = 'public' AND tablename = 'collaborators' AND 'anon' = ANY (roles)
      AND policyname <> 'collaborators_public_read'
  LOOP
    EXECUTE format('ALTER POLICY %I ON public.collaborators TO authenticated', r.policyname);
  END LOOP;

  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'collaborators' AND policyname = 'collaborators_public_read') THEN
    CREATE POLICY collaborators_public_read ON public.collaborators FOR SELECT TO anon USING (true);
  END IF;

  REVOKE INSERT, UPDATE, DELETE ON public.collaborators FROM anon;
END $$;
