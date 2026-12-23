-- ==============================================================================
-- F5 SYSTEM • AVATARES ENTREGUES PELA GESTAO + CENTRAL DE SOLICITACOES
--
-- O dono da conta nao monta avatar sozinho: recebe os avatares padrao que a Gestao adiciona e pode PEDIR avatares
-- personalizados (ate o limite do plano). Cada avatar passa por pendente -> em configuracao -> configurado; a equipe
-- da Gestao configura (conexao, webhook, API) conta a conta. Tudo que o dono pede cai na central de solicitacoes.
-- Contas que ja tem avatares (colaboradores is_agent) NAO mudam: so aparecem aqui os avatares novos.
-- Dados isolados por master_id; gravacao so por funcoes. Idempotente.
-- ==============================================================================

-- 1. Modelos de avatar padrao (catalogo da plataforma) ---------------------------------------------
CREATE TABLE IF NOT EXISTS public.avatar_templates (
    id          TEXT PRIMARY KEY,
    name        TEXT NOT NULL,
    role_title  TEXT NOT NULL DEFAULT '',
    description TEXT NOT NULL DEFAULT '',
    photo_url   TEXT,
    area        TEXT NOT NULL DEFAULT 'comercial' CHECK (area IN ('comercial', 'pos_venda')),
    active      BOOLEAN NOT NULL DEFAULT true,
    sort_order  INTEGER NOT NULL DEFAULT 100,
    created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
ALTER TABLE public.avatar_templates ENABLE ROW LEVEL SECURITY;   -- sem policy: so funcoes

-- 2. Avatares da conta (os que ainda dependem da Gestao) ------------------------------------------
CREATE TABLE IF NOT EXISTS public.account_avatars (
    id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    master_id     UUID NOT NULL REFERENCES public.collaborators(id) ON DELETE CASCADE,
    template_id   TEXT REFERENCES public.avatar_templates(id) ON DELETE SET NULL,
    is_custom     BOOLEAN NOT NULL DEFAULT false,
    display_name  TEXT NOT NULL,
    photo_url     TEXT,
    brief         TEXT CHECK (brief IS NULL OR char_length(brief) <= 1000),
    status        TEXT NOT NULL DEFAULT 'pendente' CHECK (status IN ('pendente', 'em_configuracao', 'configurado')),
    agent_id      UUID REFERENCES public.collaborators(id) ON DELETE SET NULL,
    notes         TEXT,
    requested_by  TEXT,
    created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
    configured_at TIMESTAMPTZ
);
CREATE UNIQUE INDEX IF NOT EXISTS account_avatars_template_uidx ON public.account_avatars (master_id, template_id) WHERE template_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS account_avatars_master_idx ON public.account_avatars (master_id);
ALTER TABLE public.account_avatars ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS account_avatars_select ON public.account_avatars;
CREATE POLICY account_avatars_select ON public.account_avatars FOR SELECT TO authenticated
    USING (master_id = (SELECT public.f5_current_master_id()));

-- 3. Central de solicitacoes ------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.platform_requests (
    id                 UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    master_id          UUID NOT NULL REFERENCES public.collaborators(id) ON DELETE CASCADE,
    kind               TEXT NOT NULL CHECK (kind IN ('avatar_padrao', 'avatar_personalizado', 'configurar_conta', 'marketplace', 'outro')),
    title              TEXT NOT NULL,
    body               TEXT,
    ref_id             TEXT,
    status             TEXT NOT NULL DEFAULT 'aberto' CHECK (status IN ('aberto', 'em_andamento', 'concluido', 'recusado')),
    requested_by_name  TEXT,
    requested_by_email TEXT,
    response           TEXT,
    handled_by         TEXT,
    handled_at         TIMESTAMPTZ,
    created_at         TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at         TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS platform_requests_master_idx ON public.platform_requests (master_id, created_at DESC);
CREATE INDEX IF NOT EXISTS platform_requests_status_idx ON public.platform_requests (status, created_at DESC);
ALTER TABLE public.platform_requests ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS platform_requests_select ON public.platform_requests;
CREATE POLICY platform_requests_select ON public.platform_requests FOR SELECT TO authenticated
    USING (master_id = (SELECT public.f5_current_master_id()));

-- 4. Limite "avatares personalizados" entra no uso da conta ---------------------------------------
DO $$
BEGIN
  IF to_regprocedure('public.f5_saas_usage_base(uuid)') IS NULL THEN
    ALTER FUNCTION public.f5_saas_usage(uuid) RENAME TO f5_saas_usage_base;
  END IF;
END $$;
CREATE OR REPLACE FUNCTION public.f5_saas_usage(p_master uuid) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT public.f5_saas_usage_base(p_master)
      || jsonb_build_object('custom_avatars', (SELECT count(*) FROM public.account_avatars WHERE master_id = p_master AND is_custom))
$$;

-- Quem e dono do espaco ativo (Master) -----------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.f5_is_space_owner() RETURNS BOOLEAN
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS (SELECT 1 FROM public.collaborators c
                 WHERE c.id = public.f5_current_collaborator_id() AND (c.role = 'master' OR COALESCE(c.is_dev, false)))
$$;

-- 5. Funcoes do dono da conta ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.my_avatar_overview() RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_m UUID := public.f5_current_master_id();
  v_lim INT := NULLIF(public.f5_entitlements(v_m) -> 'limits' ->> 'custom_avatars', '')::int;
BEGIN
  RETURN jsonb_build_object(
    'custom_limit', v_lim,
    'custom_used', (SELECT count(*) FROM public.account_avatars WHERE master_id = v_m AND is_custom),
    'items', COALESCE((SELECT jsonb_agg(jsonb_build_object(
        'id', a.id, 'template_id', a.template_id, 'is_custom', a.is_custom, 'name', a.display_name, 'photo_url', a.photo_url,
        'brief', a.brief, 'status', a.status, 'agent_id', a.agent_id, 'created_at', a.created_at,
        'role_title', t.role_title) ORDER BY a.created_at)
      FROM public.account_avatars a LEFT JOIN public.avatar_templates t ON t.id = a.template_id
      WHERE a.master_id = v_m), '[]'::jsonb));
END $$;

CREATE OR REPLACE FUNCTION public.avatar_request_custom(p_name TEXT, p_photo TEXT, p_brief TEXT) RETURNS UUID
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_m UUID := public.f5_current_master_id();
  v_me public.collaborators%ROWTYPE;
  v_lim INT := NULLIF(public.f5_entitlements(v_m) -> 'limits' ->> 'custom_avatars', '')::int;
  v_id UUID;
BEGIN
  IF NOT public.f5_is_space_owner() THEN RAISE EXCEPTION 'Somente o Master da conta pede avatares.'; END IF;
  IF COALESCE(btrim(p_name), '') = '' THEN RAISE EXCEPTION 'Dê um nome ao avatar.'; END IF;
  IF char_length(COALESCE(p_brief, '')) > 1000 THEN RAISE EXCEPTION 'O resumo aceita até 1000 caracteres.'; END IF;
  IF v_lim IS NULL OR v_lim <= 0 THEN RAISE EXCEPTION 'O plano desta conta não inclui avatares personalizados.'; END IF;
  IF (SELECT count(*) FROM public.account_avatars WHERE master_id = v_m AND is_custom) >= v_lim THEN
    RAISE EXCEPTION 'Você já usou os % avatares personalizados do seu plano.', v_lim;
  END IF;
  SELECT * INTO v_me FROM public.collaborators WHERE id = public.f5_current_collaborator_id();
  INSERT INTO public.account_avatars (master_id, is_custom, display_name, photo_url, brief, requested_by)
  VALUES (v_m, true, left(btrim(p_name), 80), NULLIF(btrim(COALESCE(p_photo, '')), ''), NULLIF(btrim(COALESCE(p_brief, '')), ''), lower(v_me.email))
  RETURNING id INTO v_id;
  INSERT INTO public.platform_requests (master_id, kind, title, body, ref_id, requested_by_name, requested_by_email)
  VALUES (v_m, 'avatar_personalizado', 'Avatar personalizado: ' || left(btrim(p_name), 80), NULLIF(btrim(COALESCE(p_brief, '')), ''), v_id::text, v_me.name, lower(v_me.email));
  RETURN v_id;
END $$;

-- Renomear: so avatar padrao (foto e comportamento seguem o modelo)
CREATE OR REPLACE FUNCTION public.avatar_rename(p_id UUID, p_name TEXT) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE a public.account_avatars%ROWTYPE;
BEGIN
  IF NOT public.f5_is_space_owner() THEN RAISE EXCEPTION 'Somente o Master da conta renomeia avatares.'; END IF;
  SELECT * INTO a FROM public.account_avatars WHERE id = p_id AND master_id = public.f5_current_master_id();
  IF NOT FOUND THEN RAISE EXCEPTION 'Avatar não encontrado.'; END IF;
  IF a.is_custom THEN RAISE EXCEPTION 'Avatar personalizado é ajustado pela equipe do F5.'; END IF;
  IF COALESCE(btrim(p_name), '') = '' THEN RAISE EXCEPTION 'Informe o nome.'; END IF;
  UPDATE public.account_avatars SET display_name = left(btrim(p_name), 80), updated_at = now() WHERE id = a.id;
  IF a.agent_id IS NOT NULL THEN UPDATE public.collaborators SET name = left(btrim(p_name), 80) WHERE id = a.agent_id AND master_id = a.master_id; END IF;
END $$;

-- Ligar/desligar: so depois de configurado
CREATE OR REPLACE FUNCTION public.avatar_set_enabled(p_id UUID, p_on BOOLEAN) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE a public.account_avatars%ROWTYPE;
BEGIN
  IF NOT public.f5_is_space_owner() THEN RAISE EXCEPTION 'Somente o Master da conta liga ou desliga avatares.'; END IF;
  SELECT * INTO a FROM public.account_avatars WHERE id = p_id AND master_id = public.f5_current_master_id();
  IF NOT FOUND THEN RAISE EXCEPTION 'Avatar não encontrado.'; END IF;
  IF a.status <> 'configurado' OR a.agent_id IS NULL THEN RAISE EXCEPTION 'Este avatar ainda está sendo configurado pela equipe do F5.'; END IF;
  UPDATE public.collaborators SET active = p_on WHERE id = a.agent_id AND master_id = a.master_id;
END $$;

-- Pedido livre: configurar a conta (conexao, funil, numero, etc.)
CREATE OR REPLACE FUNCTION public.account_request_create(p_kind TEXT, p_title TEXT, p_body TEXT) RETURNS UUID
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_me public.collaborators%ROWTYPE; v_id UUID;
BEGIN
  IF p_kind NOT IN ('configurar_conta', 'outro') THEN RAISE EXCEPTION 'Tipo de pedido inválido.'; END IF;
  IF COALESCE(btrim(p_title), '') = '' THEN RAISE EXCEPTION 'Dê um título ao pedido.'; END IF;
  IF char_length(COALESCE(p_body, '')) > 2000 THEN RAISE EXCEPTION 'O texto aceita até 2000 caracteres.'; END IF;
  SELECT * INTO v_me FROM public.collaborators WHERE id = public.f5_current_collaborator_id();
  IF v_me.id IS NULL THEN RAISE EXCEPTION 'Sessão inválida.'; END IF;
  -- Limite simples contra abuso: 20 pedidos por hora por conta
  IF (SELECT count(*) FROM public.platform_requests WHERE master_id = public.f5_current_master_id() AND created_at > now() - interval '1 hour') >= 20 THEN
    RAISE EXCEPTION 'Muitos pedidos seguidos. Tente de novo mais tarde.';
  END IF;
  INSERT INTO public.platform_requests (master_id, kind, title, body, requested_by_name, requested_by_email)
  VALUES (public.f5_current_master_id(), p_kind, left(btrim(p_title), 160), NULLIF(btrim(COALESCE(p_body, '')), ''), v_me.name, lower(v_me.email))
  RETURNING id INTO v_id;
  RETURN v_id;
END $$;

-- 6. Funcoes da Gestao ---------------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.platform_avatar_templates() RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
BEGIN
  PERFORM public.f5_require_platform_admin();
  RETURN COALESCE((SELECT jsonb_agg(to_jsonb(t) ORDER BY t.sort_order, t.created_at) FROM public.avatar_templates t), '[]'::jsonb);
END $$;

CREATE OR REPLACE FUNCTION public.platform_avatar_template_save(p jsonb) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_id TEXT := btrim(COALESCE(p ->> 'id', ''));
BEGIN
  PERFORM public.f5_require_platform_admin();
  IF v_id = '' OR COALESCE(btrim(p ->> 'name'), '') = '' THEN RAISE EXCEPTION 'Informe o nome do avatar.'; END IF;
  INSERT INTO public.avatar_templates (id, name, role_title, description, photo_url, area, active, sort_order)
  VALUES (v_id, left(p ->> 'name', 80), left(COALESCE(p ->> 'role_title', ''), 160), left(COALESCE(p ->> 'description', ''), 1000),
          NULLIF(btrim(COALESCE(p ->> 'photo_url', '')), ''), CASE WHEN p ->> 'area' = 'pos_venda' THEN 'pos_venda' ELSE 'comercial' END,
          COALESCE((p ->> 'active')::boolean, true), COALESCE((p ->> 'sort_order')::int, 100))
  ON CONFLICT (id) DO UPDATE SET name = EXCLUDED.name, role_title = EXCLUDED.role_title, description = EXCLUDED.description,
    photo_url = EXCLUDED.photo_url, area = EXCLUDED.area, active = EXCLUDED.active, sort_order = EXCLUDED.sort_order;
END $$;

CREATE OR REPLACE FUNCTION public.platform_avatar_template_delete(p_id TEXT) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  PERFORM public.f5_require_platform_admin();
  DELETE FROM public.avatar_templates WHERE id = p_id;
END $$;

CREATE OR REPLACE FUNCTION public.platform_account_avatars(p_master UUID) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
BEGIN
  PERFORM public.f5_require_platform_admin();
  RETURN jsonb_build_object(
    'custom_limit', NULLIF(public.f5_entitlements(p_master) -> 'limits' ->> 'custom_avatars', '')::int,
    'items', COALESCE((SELECT jsonb_agg(jsonb_build_object(
        'id', a.id, 'template_id', a.template_id, 'is_custom', a.is_custom, 'name', a.display_name, 'photo_url', a.photo_url,
        'brief', a.brief, 'status', a.status, 'agent_id', a.agent_id, 'notes', a.notes, 'requested_by', a.requested_by, 'created_at', a.created_at)
        ORDER BY a.created_at) FROM public.account_avatars a WHERE a.master_id = p_master), '[]'::jsonb));
END $$;

-- Adiciona um avatar padrao a uma conta (nasce pendente)
CREATE OR REPLACE FUNCTION public.platform_avatar_add_template(p_master UUID, p_template TEXT) RETURNS UUID
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE t public.avatar_templates%ROWTYPE; v_id UUID;
BEGIN
  PERFORM public.f5_require_platform_admin();
  IF NOT EXISTS (SELECT 1 FROM public.spaces WHERE id = p_master) THEN RAISE EXCEPTION 'Conta não encontrada.'; END IF;
  SELECT * INTO t FROM public.avatar_templates WHERE id = p_template;
  IF NOT FOUND THEN RAISE EXCEPTION 'Avatar padrão não encontrado.'; END IF;
  INSERT INTO public.account_avatars (master_id, template_id, is_custom, display_name, photo_url)
  VALUES (p_master, t.id, false, t.name, t.photo_url)
  ON CONFLICT (master_id, template_id) WHERE template_id IS NOT NULL DO NOTHING
  RETURNING id INTO v_id;
  RETURN v_id;
END $$;

-- Cria o avatar de verdade na conta (desligado) para a equipe configurar; muda o status para "em configuracao"
CREATE OR REPLACE FUNCTION public.platform_avatar_provision(p_id UUID) RETURNS UUID
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE a public.account_avatars%ROWTYPE; t public.avatar_templates%ROWTYPE; v_area TEXT := 'comercial'; v_agent UUID;
BEGIN
  PERFORM public.f5_require_platform_admin();
  SELECT * INTO a FROM public.account_avatars WHERE id = p_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'Avatar não encontrado.'; END IF;
  IF a.agent_id IS NOT NULL THEN RETURN a.agent_id; END IF;
  IF a.template_id IS NOT NULL THEN SELECT * INTO t FROM public.avatar_templates WHERE id = a.template_id; v_area := COALESCE(t.area, 'comercial'); END IF;
  v_agent := gen_random_uuid();
  INSERT INTO public.collaborators (id, email, name, role, master_id, venue_ids, active, is_first_access, is_agent, agent_funnel_ids,
                                    agent_config, avatar_url, permissions, department)
  VALUES (v_agent, 'agente-' || v_agent || '@agentes.f5system.local', a.display_name, v_area, a.master_id, '{}', false, false, true, '{}',
          jsonb_build_object('setupPending', true, 'instructions', COALESCE(a.brief, t.description, '')), a.photo_url,
          jsonb_build_array('dept:' || v_area, 'sector:' || v_area), v_area);
  UPDATE public.account_avatars SET agent_id = v_agent, status = 'em_configuracao', updated_at = now() WHERE id = a.id;
  RETURN v_agent;
END $$;

CREATE OR REPLACE FUNCTION public.platform_avatar_set_status(p_id UUID, p_status TEXT, p_notes TEXT) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE a public.account_avatars%ROWTYPE;
BEGIN
  PERFORM public.f5_require_platform_admin();
  IF p_status NOT IN ('pendente', 'em_configuracao', 'configurado') THEN RAISE EXCEPTION 'Situação inválida.'; END IF;
  SELECT * INTO a FROM public.account_avatars WHERE id = p_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'Avatar não encontrado.'; END IF;
  IF p_status = 'configurado' AND a.agent_id IS NULL THEN RAISE EXCEPTION 'Crie o avatar na conta antes de marcar como configurado.'; END IF;
  UPDATE public.account_avatars SET status = p_status, notes = COALESCE(p_notes, notes), updated_at = now(),
         configured_at = CASE WHEN p_status = 'configurado' THEN now() ELSE configured_at END WHERE id = a.id;
END $$;

-- Fila de solicitacoes de todas as contas
CREATE OR REPLACE FUNCTION public.platform_requests_list(p_status TEXT DEFAULT NULL) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
BEGIN
  PERFORM public.f5_require_platform_admin();
  RETURN COALESCE((SELECT jsonb_agg(jsonb_build_object(
      'id', r.id, 'master_id', r.master_id, 'account_name', s.name, 'kind', r.kind, 'title', r.title, 'body', r.body, 'ref_id', r.ref_id,
      'status', r.status, 'requested_by_name', r.requested_by_name, 'requested_by_email', r.requested_by_email,
      'response', r.response, 'handled_by', r.handled_by, 'handled_at', r.handled_at, 'created_at', r.created_at)
      ORDER BY CASE r.status WHEN 'aberto' THEN 0 WHEN 'em_andamento' THEN 1 ELSE 2 END, r.created_at DESC)
    FROM public.platform_requests r LEFT JOIN public.spaces s ON s.id = r.master_id
    WHERE p_status IS NULL OR r.status = p_status), '[]'::jsonb);
END $$;

CREATE OR REPLACE FUNCTION public.platform_request_update(p_id UUID, p_status TEXT, p_response TEXT) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  PERFORM public.f5_require_platform_admin();
  IF p_status NOT IN ('aberto', 'em_andamento', 'concluido', 'recusado') THEN RAISE EXCEPTION 'Situação inválida.'; END IF;
  UPDATE public.platform_requests SET status = p_status, response = COALESCE(p_response, response), updated_at = now(),
         handled_by = lower(COALESCE(auth.jwt() ->> 'email', '')), handled_at = now() WHERE id = p_id;
END $$;

-- Pedidos do Marketplace tambem entram na fila (a tela antiga de pedidos continua valendo)
CREATE OR REPLACE FUNCTION public.trg_marketplace_order_to_request() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  INSERT INTO public.platform_requests (master_id, kind, title, body, ref_id)
  VALUES (NEW.master_id, 'marketplace', 'Marketplace: ' || NEW.item_name, NEW.note, NEW.id::text);
  RETURN NEW;
EXCEPTION WHEN OTHERS THEN RETURN NEW;
END $$;
DO $$
BEGIN
  IF to_regclass('public.marketplace_orders') IS NOT NULL THEN
    DROP TRIGGER IF EXISTS trg_marketplace_order_to_request ON public.marketplace_orders;
    CREATE TRIGGER trg_marketplace_order_to_request AFTER INSERT ON public.marketplace_orders
      FOR EACH ROW EXECUTE FUNCTION public.trg_marketplace_order_to_request();
  END IF;
END $$;

-- 7. Permissoes --------------------------------------------------------------------------------------------------
DO $$
DECLARE f TEXT;
BEGIN
  FOREACH f IN ARRAY ARRAY[
    'f5_is_space_owner()', 'my_avatar_overview()', 'avatar_request_custom(text,text,text)', 'avatar_rename(uuid,text)',
    'avatar_set_enabled(uuid,boolean)', 'account_request_create(text,text,text)',
    'platform_avatar_templates()', 'platform_avatar_template_save(jsonb)', 'platform_avatar_template_delete(text)',
    'platform_account_avatars(uuid)', 'platform_avatar_add_template(uuid,text)', 'platform_avatar_provision(uuid)',
    'platform_avatar_set_status(uuid,text,text)', 'platform_requests_list(text)', 'platform_request_update(uuid,text,text)'] LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION public.%s FROM PUBLIC, anon', f);
    EXECUTE format('GRANT EXECUTE ON FUNCTION public.%s TO authenticated', f);
  END LOOP;
END $$;
