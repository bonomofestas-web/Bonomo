-- ==============================================================================
-- F5 SYSTEM • SEGURANÇA (fase 3): ISOLAMENTO ENTRE MASTERS NO BANCO + SENHAS FORA DO ALCANCE
-- Data: 2026-11-30
--
-- Antes: qualquer usuário LOGADO conseguia ler/alterar dados de outro Master chamando a API do banco direto
-- (as policies eram USING (true)); e o hash das senhas ficava em collaborators.password, legível por logados.
--
-- O que muda:
-- 1) Senhas: o hash passa para public.collaborator_secrets (sem acesso para anon/authenticated; só funções
--    SECURITY DEFINER e service role). collaborators.password guarda só o marcador '••••••••' (senha definida).
-- 2) Funções de escopo: f5_current_master_id(), f5_is_dev(), f5_my_venue_ids() (pelo e-mail do usuário logado).
-- 3) Para `authenticated`, cada tabela com master_id só mostra/aceita linhas do próprio Master
--    (linhas antigas sem master_id: pela unidade). Tabelas sem master_id: pela unidade, pelo lead ou pela tarefa.
--    Dev (is_dev) continua vendo tudo (suporte/impersonação). Service role (webhook, api/) não muda.
-- 4) Acesso anônimo de escrita fechado onde o público não grava: venues, commercial_funnels,
--    system_feature_flags (só leitura), appointments (só leitura), source_events (só inserir).
--
-- Mantido por ora (app público da debutante grava direto): debutantes, guests, referrals, password_reset_codes.
-- Idempotente.
-- ==============================================================================

-- 1. Senhas em tabela separada ----------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.collaborator_secrets (
  collaborator_id UUID PRIMARY KEY,
  password_hash   TEXT NOT NULL,
  updated_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);
ALTER TABLE public.collaborator_secrets ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.collaborator_secrets FROM anon, authenticated;

-- Copia os hashes existentes e troca a coluna pública pelo marcador
INSERT INTO public.collaborator_secrets (collaborator_id, password_hash)
SELECT id, password FROM public.collaborators
WHERE password ~ '^\$2[aby]\$[0-9]{2}\$'
ON CONFLICT (collaborator_id) DO UPDATE SET password_hash = EXCLUDED.password_hash, updated_at = now();

-- Toda gravação de senha vai para collaborator_secrets; a tabela pública fica só com o marcador
CREATE OR REPLACE FUNCTION public.trg_encrypt_collaborator_password()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
DECLARE
  v_hash TEXT;
BEGIN
  IF NEW.password IS NOT NULL AND trim(NEW.password) <> '' AND position('••' in NEW.password) = 0 THEN
    IF NEW.password ~ '^\$2[aby]\$[0-9]{2}\$' THEN
      v_hash := NEW.password;
    ELSE
      v_hash := crypt(NEW.password, gen_salt('bf', 10));
    END IF;
    INSERT INTO public.collaborator_secrets (collaborator_id, password_hash, updated_at)
    VALUES (NEW.id, v_hash, now())
    ON CONFLICT (collaborator_id) DO UPDATE SET password_hash = EXCLUDED.password_hash, updated_at = now();
    NEW.password := '••••••••';
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_collaborators_encrypt_pw ON public.collaborators;
CREATE TRIGGER trg_collaborators_encrypt_pw
BEFORE INSERT OR UPDATE OF password ON public.collaborators
FOR EACH ROW EXECUTE FUNCTION public.trg_encrypt_collaborator_password();

CREATE OR REPLACE FUNCTION public.trg_delete_collaborator_secret()
RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  DELETE FROM public.collaborator_secrets WHERE collaborator_id = OLD.id;
  RETURN OLD;
END;
$$;
DROP TRIGGER IF EXISTS trg_collaborators_delete_secret ON public.collaborators;
CREATE TRIGGER trg_collaborators_delete_secret
AFTER DELETE ON public.collaborators
FOR EACH ROW EXECUTE FUNCTION public.trg_delete_collaborator_secret();

UPDATE public.collaborators SET password = '••••••••'
WHERE password ~ '^\$2[aby]\$[0-9]{2}\$';

-- Verificação de senha passa a ler collaborator_secrets (sem fallback de texto puro)
CREATE OR REPLACE FUNCTION public.verify_collaborator_password(email_input TEXT, password_input TEXT)
RETURNS BOOLEAN
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
DECLARE
  v_hash TEXT;
BEGIN
  SELECT s.password_hash INTO v_hash
  FROM public.collaborators c
  JOIN public.collaborator_secrets s ON s.collaborator_id = c.id
  WHERE lower(c.email) = lower(trim(email_input))
  LIMIT 1;
  IF v_hash IS NULL OR password_input IS NULL OR password_input = '' THEN
    RETURN false;
  END IF;
  RETURN v_hash = crypt(password_input, v_hash);
END;
$$;
REVOKE ALL ON FUNCTION public.verify_collaborator_password(TEXT, TEXT) FROM PUBLIC, anon, authenticated;

-- Status de login: "tem senha" vem de collaborator_secrets
CREATE OR REPLACE FUNCTION public.collaborator_login_status(p_email TEXT)
RETURNS JSON
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  r RECORD;
BEGIN
  IF p_email IS NULL OR length(trim(p_email)) < 3 THEN
    RETURN json_build_object('exists', false);
  END IF;
  SELECT c.id, c.name, c.email, c.role, c.active, c.is_first_access,
         EXISTS (SELECT 1 FROM public.collaborator_secrets s WHERE s.collaborator_id = c.id) AS has_password
    INTO r
    FROM public.collaborators c
   WHERE lower(c.email) = lower(trim(p_email))
   LIMIT 1;
  IF NOT FOUND THEN
    RETURN json_build_object('exists', false);
  END IF;
  RETURN json_build_object(
    'exists', true, 'id', r.id, 'name', r.name, 'email', r.email, 'role', r.role,
    'active', COALESCE(r.active, true), 'is_first_access', COALESCE(r.is_first_access, false),
    'has_password', COALESCE(r.has_password, false)
  );
END;
$$;
REVOKE ALL ON FUNCTION public.collaborator_login_status(TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.collaborator_login_status(TEXT) TO anon, authenticated;

-- 2. Funções de escopo do usuário logado -------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.f5_current_master_id()
RETURNS UUID LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT COALESCE(c.master_id, c.id)
  FROM public.collaborators c
  WHERE lower(c.email) = lower(COALESCE(auth.jwt() ->> 'email', ''))
    AND COALESCE(c.active, true)
  LIMIT 1
$$;

CREATE OR REPLACE FUNCTION public.f5_is_dev()
RETURNS BOOLEAN LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT COALESCE(bool_or(c.is_dev), false)
  FROM public.collaborators c
  WHERE lower(c.email) = lower(COALESCE(auth.jwt() ->> 'email', ''))
$$;

CREATE OR REPLACE FUNCTION public.f5_my_venue_ids()
RETURNS UUID[] LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT COALESCE(array_agg(v.id), '{}'::uuid[])
  FROM public.venues v
  WHERE v.master_id = public.f5_current_master_id()
$$;

REVOKE ALL ON FUNCTION public.f5_current_master_id() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.f5_is_dev() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.f5_my_venue_ids() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.f5_current_master_id() TO authenticated;
GRANT EXECUTE ON FUNCTION public.f5_is_dev() TO authenticated;
GRANT EXECUTE ON FUNCTION public.f5_my_venue_ids() TO authenticated;

-- 3. Isolamento para `authenticated` -----------------------------------------------------------------
-- Para cada tabela: policies só de `authenticated` são removidas; as que também valem para anon
-- passam a valer só para anon (o comportamento público não muda aqui). Depois cria a policy do Master.
DO $$
DECLARE
  t RECORD;
  p RECORD;
  has_venue BOOLEAN;
  m_type TEXT;
  v_type TEXT;
  me_cmp TEXT;
  myv_cmp TEXT;
  expr TEXT;
  dev TEXT := '(SELECT public.f5_is_dev())';
  me  TEXT := '(SELECT public.f5_current_master_id())';
  myv TEXT := '(SELECT unnest(public.f5_my_venue_ids()))';
BEGIN
  FOR t IN
    SELECT c.table_name
    FROM information_schema.columns c
    JOIN information_schema.tables tb ON tb.table_schema = c.table_schema AND tb.table_name = c.table_name AND tb.table_type = 'BASE TABLE'
    WHERE c.table_schema = 'public' AND c.column_name = 'master_id'
  LOOP
    SELECT data_type INTO m_type FROM information_schema.columns WHERE table_schema = 'public' AND table_name = t.table_name AND column_name = 'master_id';
    SELECT data_type INTO v_type FROM information_schema.columns WHERE table_schema = 'public' AND table_name = t.table_name AND column_name = 'venue_id';
    has_venue := v_type IS NOT NULL;
    -- Algumas tabelas guardam master_id/venue_id como texto: compara no mesmo tipo (uuid mantém o índice)
    me_cmp  := CASE WHEN m_type = 'uuid' THEN me ELSE '(SELECT public.f5_current_master_id()::text)' END;
    myv_cmp := CASE WHEN v_type = 'uuid' THEN myv ELSE '(SELECT unnest(public.f5_my_venue_ids())::text)' END;

    IF t.table_name = 'collaborators' THEN
      expr := format('%s OR master_id = %s OR id = %s OR lower(email) = lower(COALESCE(auth.jwt() ->> ''email'', ''''))', dev, me_cmp, me);
    ELSIF has_venue THEN
      expr := format('%s OR master_id = %s OR (master_id IS NULL AND venue_id IN %s)', dev, me_cmp, myv_cmp);
    ELSE
      expr := format('%s OR master_id = %s', dev, me_cmp);
    END IF;

    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', t.table_name);
    FOR p IN SELECT policyname, roles FROM pg_policies WHERE schemaname = 'public' AND tablename = t.table_name LOOP
      IF 'anon' = ANY (p.roles) THEN
        EXECUTE format('ALTER POLICY %I ON public.%I TO anon', p.policyname, t.table_name);
      ELSIF p.policyname <> 'f5_tenant_isolation' THEN
        EXECUTE format('DROP POLICY %I ON public.%I', p.policyname, t.table_name);
      END IF;
    END LOOP;
    EXECUTE format('DROP POLICY IF EXISTS f5_tenant_isolation ON public.%I', t.table_name);
    EXECUTE format('CREATE POLICY f5_tenant_isolation ON public.%I FOR ALL TO authenticated USING (%s) WITH CHECK (%s)', t.table_name, expr, expr);
  END LOOP;
END $$;

-- Tabelas sem master_id: escopo pela unidade, pelo lead, pela debutante, pela tarefa ou pelo chamado
DO $$
DECLARE
  spec RECORD;
  p RECORD;
BEGIN
  FOR spec IN
    SELECT * FROM (VALUES
      ('appointments',             '(SELECT public.f5_is_dev()) OR venue_id IN (SELECT unnest(public.f5_my_venue_ids())) OR EXISTS (SELECT 1 FROM public.leads l WHERE l.id = lead_id)'),
      ('debutantes',               '(SELECT public.f5_is_dev()) OR venue_id IN (SELECT unnest(public.f5_my_venue_ids()))'),
      ('benefit_catalog_items',    '(SELECT public.f5_is_dev()) OR venue_id IS NULL OR venue_id IN (SELECT unnest(public.f5_my_venue_ids()))'),
      ('vip_reward_catalog_items', '(SELECT public.f5_is_dev()) OR venue_id IS NULL OR venue_id IN (SELECT unnest(public.f5_my_venue_ids()))'),
      ('journey_templates',        '(SELECT public.f5_is_dev()) OR venue_id IS NULL OR venue_id IN (SELECT unnest(public.f5_my_venue_ids()))'),
      ('venue_agenda_configs',     '(SELECT public.f5_is_dev()) OR venue_id IN (SELECT unnest(public.f5_my_venue_ids()))'),
      ('source_events',            '(SELECT public.f5_is_dev()) OR venue_id IN (SELECT unnest(public.f5_my_venue_ids())::text)'),
      ('guests',                   '(SELECT public.f5_is_dev()) OR EXISTS (SELECT 1 FROM public.debutantes d WHERE d.id = debutante_id)'),
      ('lead_participants',        '(SELECT public.f5_is_dev()) OR EXISTS (SELECT 1 FROM public.leads l WHERE l.id = lead_id)'),
      ('task_comments',            '(SELECT public.f5_is_dev()) OR EXISTS (SELECT 1 FROM public.admin_tasks t WHERE t.id::text = task_id::text)'),
      ('support_tickets',          '(SELECT public.f5_is_dev()) OR venue_id IS NULL OR venue_id IN (SELECT unnest(public.f5_my_venue_ids()))'),
      ('support_ticket_messages',  '(SELECT public.f5_is_dev()) OR EXISTS (SELECT 1 FROM public.support_tickets s WHERE s.id::text = ticket_id::text)')
    ) AS v(tbl, expr)
  LOOP
    IF to_regclass('public.' || spec.tbl) IS NULL THEN CONTINUE; END IF;
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', spec.tbl);
    FOR p IN SELECT policyname, roles FROM pg_policies WHERE schemaname = 'public' AND tablename = spec.tbl LOOP
      IF 'anon' = ANY (p.roles) THEN
        EXECUTE format('ALTER POLICY %I ON public.%I TO anon', p.policyname, spec.tbl);
      ELSIF p.policyname <> 'f5_tenant_isolation' THEN
        EXECUTE format('DROP POLICY %I ON public.%I', p.policyname, spec.tbl);
      END IF;
    END LOOP;
    EXECUTE format('DROP POLICY IF EXISTS f5_tenant_isolation ON public.%I', spec.tbl);
    EXECUTE format('CREATE POLICY f5_tenant_isolation ON public.%I FOR ALL TO authenticated USING (%s) WITH CHECK (%s)', spec.tbl, spec.expr, spec.expr);
  END LOOP;
END $$;

-- 4. Anônimo: só o necessário para as telas públicas ------------------------------------------------
DO $$
DECLARE
  p RECORD;
BEGIN
  -- Leitura pública mantida, escrita anônima fechada
  FOR p IN SELECT tablename, policyname FROM pg_policies
           WHERE schemaname = 'public' AND 'anon' = ANY (roles) AND cmd <> 'SELECT'
             AND tablename IN ('venues', 'commercial_funnels', 'system_feature_flags', 'appointments')
  LOOP
    EXECUTE format('DROP POLICY %I ON public.%I', p.policyname, p.tablename);
  END LOOP;
  -- source_events: visitante só registra eventos (clique/visualização), não lê nem altera
  FOR p IN SELECT tablename, policyname FROM pg_policies
           WHERE schemaname = 'public' AND tablename = 'source_events' AND 'anon' = ANY (roles)
  LOOP
    EXECUTE format('DROP POLICY %I ON public.%I', p.policyname, p.tablename);
  END LOOP;
END $$;

DROP POLICY IF EXISTS f5_public_read ON public.venues;
CREATE POLICY f5_public_read ON public.venues FOR SELECT TO anon USING (true);
DROP POLICY IF EXISTS f5_public_read ON public.commercial_funnels;
CREATE POLICY f5_public_read ON public.commercial_funnels FOR SELECT TO anon USING (true);
DROP POLICY IF EXISTS f5_public_read ON public.system_feature_flags;
CREATE POLICY f5_public_read ON public.system_feature_flags FOR SELECT TO anon USING (true);
DROP POLICY IF EXISTS f5_public_read ON public.appointments;
CREATE POLICY f5_public_read ON public.appointments FOR SELECT TO anon USING (debutante_id IS NOT NULL);
DROP POLICY IF EXISTS f5_public_insert ON public.source_events;
CREATE POLICY f5_public_insert ON public.source_events FOR INSERT TO anon WITH CHECK (true);

-- Feature flags: todos os logados leem; só dev altera
DROP POLICY IF EXISTS f5_auth_read ON public.system_feature_flags;
CREATE POLICY f5_auth_read ON public.system_feature_flags FOR SELECT TO authenticated USING (true);
DROP POLICY IF EXISTS f5_dev_write ON public.system_feature_flags;
CREATE POLICY f5_dev_write ON public.system_feature_flags FOR ALL TO authenticated
  USING ((SELECT public.f5_is_dev())) WITH CHECK ((SELECT public.f5_is_dev()));

-- Service role (rotas de servidor) continua podendo verificar senha
GRANT EXECUTE ON FUNCTION public.verify_collaborator_password(TEXT, TEXT) TO service_role;
