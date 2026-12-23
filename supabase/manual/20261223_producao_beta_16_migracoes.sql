-- F5 System v3.104.0: espaços de trabalho, avatares, limites, assinatura e cancelamento, termos, upgrade.
-- Rode TUDO de uma vez no SQL Editor da PRODUÇÃO (isclgcnxzkzdztrwfxng), DEPOIS do backup e ANTES do push do código.
-- São as 16 migrações 20270101100000 a 20270109130000, na ordem. Idempotente: se parar no meio, rode de novo.

-- =================== 20270101100000_espacos_de_trabalho.sql ===================
-- ==============================================================================
-- F5 SYSTEM • ESPACOS DE TRABALHO (etapas 1 e 2): uma pessoa, varios espacos
--
-- Antes: 1 e-mail = 1 ficha em collaborators = 1 conta (Master).
-- Agora: o mesmo e-mail pode ter uma ficha (vinculo) em cada espaco. O "espaco" e o Master de hoje:
--   spaces.id = id da ficha do Master, entao todas as colunas master_id e FKs continuam validas.
-- O espaco ATIVO vem do token da sessao (app_metadata.active_space_id, gravado so pelo servidor em
-- /api/hub?__fn=spaces) e e REVALIDADO a cada requisicao: sem ficha ativa naquele espaco, vale o padrao.
-- Quem tem 1 espaco so nao percebe nada. Idempotente. Dados nunca cruzam entre espacos.
-- ==============================================================================

-- 1. Espacos ---------------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.spaces (
    id          UUID PRIMARY KEY REFERENCES public.collaborators(id) ON DELETE CASCADE,
    name        TEXT NOT NULL,
    kind        TEXT NOT NULL DEFAULT 'company' CHECK (kind IN ('company', 'traffic_manager', 'personal')),
    client_code TEXT UNIQUE,
    created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
ALTER TABLE public.spaces ENABLE ROW LEVEL SECURITY;

CREATE OR REPLACE FUNCTION public.f5_new_client_code() RETURNS TEXT LANGUAGE plpgsql AS $$
DECLARE
  v_alpha CONSTANT TEXT := 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  v_code TEXT; i INT;
BEGIN
  LOOP
    v_code := 'F5-';
    FOR i IN 1..8 LOOP
      v_code := v_code || substr(v_alpha, 1 + floor(random() * length(v_alpha))::int, 1);
      IF i = 4 THEN v_code := v_code || '-'; END IF;
    END LOOP;
    EXIT WHEN NOT EXISTS (SELECT 1 FROM public.spaces WHERE client_code = v_code);
  END LOOP;
  RETURN v_code;
END $$;

CREATE OR REPLACE FUNCTION public.trg_spaces_client_code() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.client_code IS NULL THEN NEW.client_code := public.f5_new_client_code(); END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS trg_spaces_client_code ON public.spaces;
CREATE TRIGGER trg_spaces_client_code BEFORE INSERT ON public.spaces
    FOR EACH ROW EXECUTE FUNCTION public.trg_spaces_client_code();

-- Um espaco para cada Master que existe hoje (nome = primeira unidade, ou o nome do Master)
INSERT INTO public.spaces (id, name)
SELECT c.id,
       COALESCE((SELECT v.name FROM public.venues v WHERE v.master_id = c.id ORDER BY v.created_at LIMIT 1), c.name, 'Espaço')
FROM public.collaborators c
WHERE c.master_id IS NULL AND c.role = 'master'
ON CONFLICT (id) DO NOTHING;

-- 2. Mesmo e-mail em varios espacos ---------------------------------------------------------------
ALTER TABLE public.collaborators DROP CONSTRAINT IF EXISTS collaborators_email_key;
CREATE UNIQUE INDEX IF NOT EXISTS collaborators_email_space_uidx
    ON public.collaborators (lower(email), (COALESCE(master_id, id)));

-- 3. Espaco ativo da sessao ------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.f5_active_space() RETURNS UUID
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public
AS $$
  WITH me AS (
    SELECT COALESCE(c.master_id, c.id) AS sp, c.id, c.created_at
    FROM public.collaborators c
    WHERE lower(c.email) = lower(COALESCE(auth.jwt() ->> 'email', ''))
      AND COALESCE(c.active, true)
  ),
  claim AS (
    SELECT CASE WHEN (auth.jwt() -> 'app_metadata' ->> 'active_space_id') ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
                THEN (auth.jwt() -> 'app_metadata' ->> 'active_space_id')::uuid END AS sp
  )
  SELECT COALESCE(
    (SELECT me.sp FROM me JOIN claim ON claim.sp = me.sp LIMIT 1),
    (SELECT me.sp FROM me
      ORDER BY EXISTS (SELECT 1 FROM public.spaces s WHERE s.id = me.sp) DESC, (me.id = auth.uid()) DESC, me.created_at ASC
      LIMIT 1)
  );
$$;
REVOKE ALL ON FUNCTION public.f5_active_space() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.f5_active_space() TO authenticated, anon;

CREATE OR REPLACE FUNCTION public.f5_current_master_id() RETURNS UUID
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public
AS $$ SELECT public.f5_active_space() $$;

CREATE OR REPLACE FUNCTION public.f5_current_collaborator_id() RETURNS UUID
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public
AS $$
    SELECT c.id
    FROM public.collaborators c
    WHERE (c.id = auth.uid()
           OR (nullif(auth.jwt() ->> 'email', '') IS NOT NULL AND lower(c.email) = lower(auth.jwt() ->> 'email')))
      AND COALESCE(c.master_id, c.id) = public.f5_active_space()
    ORDER BY (c.id = auth.uid()) DESC
    LIMIT 1;
$$;

CREATE OR REPLACE FUNCTION public.f5_my_collaborator_id() RETURNS UUID
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public
AS $$ SELECT public.f5_current_collaborator_id() $$;

-- Nivel de acesso vale so no espaco ativo (dev vale em qualquer um)
CREATE OR REPLACE FUNCTION public.f5_caller_level() RETURNS text
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public
AS $$
  SELECT CASE
    WHEN bool_or(COALESCE(c.is_dev, false)) THEN 'dev'
    WHEN bool_or(public.f5_is_top_level(c.role, c.permissions)) THEN 'top'
    WHEN bool_or(
      lower(COALESCE(c.role, '')) IN ('admin', 'gerencia', 'gerente')
      OR EXISTS (SELECT 1 FROM public.f5_perm_list(c.permissions) p WHERE p = 'sector:gerencia' OR p LIKE 'jobrole:gerencia:%')
    ) THEN 'manager'
    ELSE 'member'
  END
  FROM public.collaborators c
  WHERE lower(c.email) = lower(COALESCE(auth.jwt() ->> 'email', ''))
    AND COALESCE(c.active, true)
    AND (COALESCE(c.is_dev, false) OR COALESCE(c.master_id, c.id) = public.f5_active_space())
$$;

CREATE OR REPLACE FUNCTION public.f5_guard_contract_approval() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
DECLARE
  v_email text := lower(COALESCE(auth.jwt() ->> 'email', ''));
  v_space uuid := public.f5_active_space();
BEGIN
  IF v_email <> ''
     AND EXISTS (SELECT 1 FROM public.collaborators c WHERE lower(c.email) = v_email AND COALESCE(c.master_id, c.id) = v_space)
     AND NOT EXISTS (
       SELECT 1 FROM public.collaborators c
       WHERE lower(c.email) = v_email AND COALESCE(c.master_id, c.id) = v_space
         AND (COALESCE(c.is_dev, false) OR c.role IN ('master', 'admin', 'gerente_comercial', 'gerente_geral', 'financeiro')
              OR 'financeiro' = ANY(COALESCE(c.sectors, '{}')))
     )
  THEN
    RAISE EXCEPTION 'Apenas Gerência Comercial ou Master podem homologar contratos.';
  END IF;
  RETURN NEW;
END $$;

-- Quem so tem ficha neutra ou outro espaco nao enxerga as fichas de espacos que nao sao o ativo
DROP POLICY IF EXISTS f5_tenant_isolation ON public.collaborators;
CREATE POLICY f5_tenant_isolation ON public.collaborators
    FOR ALL TO authenticated
    USING (
        (SELECT public.f5_is_dev())
        OR master_id = (SELECT public.f5_current_master_id())
        OR id = (SELECT public.f5_current_master_id())
        OR (lower(email) = lower(COALESCE(auth.jwt() ->> 'email', ''))
            AND COALESCE(master_id, id) = (SELECT public.f5_current_master_id()))
    )
    WITH CHECK (
        (SELECT public.f5_is_dev())
        OR master_id = (SELECT public.f5_current_master_id())
        OR id = (SELECT public.f5_current_master_id())
        OR (lower(email) = lower(COALESCE(auth.jwt() ->> 'email', ''))
            AND COALESCE(master_id, id) = (SELECT public.f5_current_master_id()))
    );

-- Cadastro pelo Auth: se ja existe ficha para o e-mail (em qualquer espaco), so liga; senao cria a neutra
CREATE OR REPLACE FUNCTION public.handle_new_auth_user() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
DECLARE v_email text := lower(trim(NEW.email));
BEGIN
  IF EXISTS (SELECT 1 FROM public.collaborators WHERE lower(email) = v_email) THEN
    UPDATE public.collaborators SET
      name = COALESCE(name, COALESCE(NEW.raw_user_meta_data->>'name', split_part(NEW.email, '@', 1))),
      phone = COALESCE(phone, NEW.raw_user_meta_data->>'phone'),
      updated_at = now()
    WHERE lower(email) = v_email;
  ELSE
    INSERT INTO public.collaborators (id, email, name, role, active, avatar_url, phone, is_first_access, created_at, updated_at)
    VALUES (NEW.id, v_email, COALESCE(NEW.raw_user_meta_data->>'name', split_part(NEW.email, '@', 1)),
            'crm', true, NEW.raw_user_meta_data->>'avatar_url', NEW.raw_user_meta_data->>'phone', true, now(), now());
  END IF;
  RETURN NEW;
EXCEPTION WHEN OTHERS THEN
  RETURN NEW;
END $$;

-- 4. Tela de login: lista de espacos e primeiro acesso por pessoa ------------------------------------
CREATE OR REPLACE FUNCTION public.collaborator_login_status(p_email TEXT) RETURNS json
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
DECLARE r RECORD;
BEGIN
  IF p_email IS NULL OR length(trim(p_email)) < 3 THEN RETURN json_build_object('exists', false); END IF;
  SELECT c.id, c.name, c.email, c.role, c.active, c.is_first_access,
         EXISTS (SELECT 1 FROM public.collaborator_secrets s WHERE s.collaborator_id = c.id) AS has_password
    INTO r
    FROM public.collaborators c
   WHERE lower(c.email) = lower(trim(p_email))
   ORDER BY COALESCE(c.active, true) DESC,
            EXISTS (SELECT 1 FROM public.collaborator_secrets s WHERE s.collaborator_id = c.id) DESC,
            c.created_at ASC
   LIMIT 1;
  IF NOT FOUND THEN RETURN json_build_object('exists', false); END IF;
  RETURN json_build_object(
    'exists', true, 'id', r.id, 'name', r.name, 'email', r.email, 'role', r.role,
    'active', COALESCE(r.active, true), 'is_first_access', COALESCE(r.is_first_access, false),
    'has_password', COALESCE(r.has_password, false)
  );
END $$;
REVOKE ALL ON FUNCTION public.collaborator_login_status(TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.collaborator_login_status(TEXT) TO anon, authenticated;

-- 5. Preferencias por pessoa (espaco prioritario) ----------------------------------------------------
CREATE TABLE IF NOT EXISTS public.user_space_prefs (
    email        TEXT NOT NULL,
    space_id     UUID NOT NULL REFERENCES public.spaces(id) ON DELETE CASCADE,
    is_priority  BOOLEAN NOT NULL DEFAULT false,
    last_used_at TIMESTAMPTZ,
    PRIMARY KEY (email, space_id)
);
ALTER TABLE public.user_space_prefs ENABLE ROW LEVEL SECURITY;   -- sem policy: so as funcoes abaixo

-- 6. Convites para um espaco (pessoa que ja tem conta aceita ou recusa) --------------------------------
CREATE TABLE IF NOT EXISTS public.space_invites (
    id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    space_id    UUID NOT NULL REFERENCES public.spaces(id) ON DELETE CASCADE,
    email       TEXT NOT NULL,
    name        TEXT,
    role        TEXT NOT NULL DEFAULT 'crm',
    venue_ids   UUID[] NOT NULL DEFAULT '{}',
    permissions JSONB NOT NULL DEFAULT '[]'::jsonb,
    sectors     TEXT[] NOT NULL DEFAULT '{}',
    department  TEXT,
    invited_by  UUID REFERENCES public.collaborators(id) ON DELETE SET NULL,
    inviter_name TEXT,
    status      TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'accepted', 'declined', 'revoked')),
    created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
    answered_at TIMESTAMPTZ
);
CREATE UNIQUE INDEX IF NOT EXISTS space_invites_pending_uidx ON public.space_invites (space_id, lower(email)) WHERE status = 'pending';
ALTER TABLE public.space_invites ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS space_invites_select ON public.space_invites;
CREATE POLICY space_invites_select ON public.space_invites FOR SELECT TO authenticated
    USING (space_id = (SELECT public.f5_current_master_id())
           OR lower(email) = lower(COALESCE(auth.jwt() ->> 'email', '')));
-- Gravacao so pelo servidor (service role) e pelas funcoes abaixo

-- Liberacao para criar o proprio espaco (hoje fechado: so o suporte libera)
CREATE TABLE IF NOT EXISTS public.space_creation_grants (
    email      TEXT PRIMARY KEY,
    granted_by TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
ALTER TABLE public.space_creation_grants ENABLE ROW LEVEL SECURITY;

-- 7. Funcoes que o app chama ------------------------------------------------------------------------
-- Espacos onde a pessoa tem ficha ativa
CREATE OR REPLACE FUNCTION public.my_spaces() RETURNS TABLE (
    space_id UUID, name TEXT, kind TEXT, role TEXT, collaborator_id UUID,
    is_priority BOOLEAN, last_used_at TIMESTAMPTZ, joined_at TIMESTAMPTZ, is_active BOOLEAN)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public
AS $$
  SELECT s.id, s.name, s.kind, c.role, c.id,
         COALESCE(p.is_priority, false), p.last_used_at, c.created_at,
         s.id = public.f5_active_space()
  FROM public.collaborators c
  JOIN public.spaces s ON s.id = COALESCE(c.master_id, c.id)
  LEFT JOIN public.user_space_prefs p ON p.email = lower(c.email) AND p.space_id = s.id
  WHERE lower(c.email) = lower(COALESCE(auth.jwt() ->> 'email', ''))
    AND COALESCE(c.active, true)
  ORDER BY COALESCE(p.is_priority, false) DESC, c.created_at ASC;
$$;

-- Convites pendentes para mim
CREATE OR REPLACE FUNCTION public.my_space_invites() RETURNS TABLE (
    id UUID, space_id UUID, space_name TEXT, role TEXT, inviter_name TEXT, created_at TIMESTAMPTZ)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public
AS $$
  SELECT i.id, i.space_id, s.name, i.role, i.inviter_name, i.created_at
  FROM public.space_invites i JOIN public.spaces s ON s.id = i.space_id
  WHERE i.status = 'pending' AND lower(i.email) = lower(COALESCE(auth.jwt() ->> 'email', ''))
  ORDER BY i.created_at DESC;
$$;

-- Aceitar ou recusar convite. Aceitar cria a ficha da pessoa naquele espaco.
CREATE OR REPLACE FUNCTION public.space_answer_invite(p_invite UUID, p_accept BOOLEAN) RETURNS UUID
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
DECLARE
  v_email TEXT := lower(COALESCE(auth.jwt() ->> 'email', ''));
  i public.space_invites%ROWTYPE;
  v_name TEXT; v_avatar TEXT; v_phone TEXT; v_theme TEXT;
BEGIN
  IF v_email = '' THEN RAISE EXCEPTION 'Sessão inválida.'; END IF;
  SELECT * INTO i FROM public.space_invites WHERE id = p_invite AND lower(email) = v_email AND status = 'pending';
  IF NOT FOUND THEN RAISE EXCEPTION 'Convite não encontrado ou já respondido.'; END IF;

  IF NOT p_accept THEN
    UPDATE public.space_invites SET status = 'declined', answered_at = now() WHERE id = i.id;
    RETURN NULL;
  END IF;

  IF EXISTS (SELECT 1 FROM public.collaborators WHERE lower(email) = v_email AND COALESCE(master_id, id) = i.space_id) THEN
    UPDATE public.collaborators SET active = true WHERE lower(email) = v_email AND COALESCE(master_id, id) = i.space_id;
  ELSE
    SELECT c.name, c.avatar_url, c.phone, c.theme INTO v_name, v_avatar, v_phone, v_theme
      FROM public.collaborators c WHERE lower(c.email) = v_email ORDER BY c.created_at LIMIT 1;
    INSERT INTO public.collaborators (id, email, name, role, active, avatar_url, phone, theme, master_id,
                                      venue_ids, permissions, sectors, department, is_first_access)
    VALUES (gen_random_uuid(), v_email, COALESCE(i.name, v_name, split_part(v_email, '@', 1)), i.role, true,
            v_avatar, v_phone, v_theme, i.space_id, i.venue_ids, i.permissions, i.sectors, i.department, false);
  END IF;
  UPDATE public.space_invites SET status = 'accepted', answered_at = now() WHERE id = i.id;
  RETURN i.space_id;
END $$;

-- Marcar/desmarcar espaco prioritario (so um) e registrar ultimo uso
CREATE OR REPLACE FUNCTION public.space_set_priority(p_space UUID, p_on BOOLEAN) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
DECLARE v_email TEXT := lower(COALESCE(auth.jwt() ->> 'email', ''));
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.my_spaces() m WHERE m.space_id = p_space) THEN
    RAISE EXCEPTION 'Você não faz parte deste espaço.';
  END IF;
  UPDATE public.user_space_prefs SET is_priority = false WHERE email = v_email;
  INSERT INTO public.user_space_prefs (email, space_id, is_priority) VALUES (v_email, p_space, p_on)
    ON CONFLICT (email, space_id) DO UPDATE SET is_priority = EXCLUDED.is_priority;
END $$;

CREATE OR REPLACE FUNCTION public.space_touch(p_space UUID) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
DECLARE v_email TEXT := lower(COALESCE(auth.jwt() ->> 'email', ''));
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.my_spaces() m WHERE m.space_id = p_space) THEN RETURN; END IF;
  INSERT INTO public.user_space_prefs (email, space_id, last_used_at) VALUES (v_email, p_space, now())
    ON CONFLICT (email, space_id) DO UPDATE SET last_used_at = now();
END $$;

-- Criar o proprio espaco: so com liberacao do suporte (fechado por padrao)
CREATE OR REPLACE FUNCTION public.space_can_create() RETURNS BOOLEAN
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public
AS $$ SELECT EXISTS (SELECT 1 FROM public.space_creation_grants g WHERE g.email = lower(COALESCE(auth.jwt() ->> 'email', ''))) $$;

-- Espacos do usuario: leitura da tabela spaces so dos seus
DROP POLICY IF EXISTS spaces_select ON public.spaces;
CREATE POLICY spaces_select ON public.spaces FOR SELECT TO authenticated
    USING (id = (SELECT public.f5_current_master_id()) OR (SELECT public.f5_is_dev()));

DO $$
DECLARE f TEXT;
BEGIN
  FOREACH f IN ARRAY ARRAY['my_spaces()', 'my_space_invites()', 'space_answer_invite(uuid,boolean)',
                           'space_set_priority(uuid,boolean)', 'space_touch(uuid)', 'space_can_create()'] LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION public.%s FROM PUBLIC', f);
    EXECUTE format('GRANT EXECUTE ON FUNCTION public.%s TO authenticated', f);
  END LOOP;
END $$;

-- =================== 20270101110000_gestor_de_trafego_vinculos.sql ===================
-- ==============================================================================
-- F5 SYSTEM • GESTOR DE TRAFEGO (etapa 4a): vinculo por codigo do cliente, aprovado so pelo Master
--
-- O gestor tem um espaco proprio (spaces.kind = 'traffic_manager'), criado pelo suporte.
-- Ele informa o CODIGO do cliente (spaces.client_code, visivel so ao Master do cliente), o pedido vira
-- notificacao para o Master do cliente, e SO o Master aprova. Aprovado, o gestor ganha uma ficha NAQUELE
-- espaco (cargo crm + setor marketing + marca 'traffic_manager'), entao tudo segue a RLS normal do espaco.
-- Revogar desativa a ficha na hora. O codigo so identifica; nao da acesso. Idempotente.
-- ==============================================================================

CREATE TABLE IF NOT EXISTS public.traffic_manager_links (
    id               UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    manager_space_id UUID NOT NULL REFERENCES public.spaces(id) ON DELETE CASCADE,
    client_space_id  UUID NOT NULL REFERENCES public.spaces(id) ON DELETE CASCADE,
    requested_by     TEXT NOT NULL,                       -- e-mail do gestor que pediu
    manager_name     TEXT,
    status           TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'active', 'rejected', 'revoked')),
    scopes           TEXT[] NOT NULL DEFAULT ARRAY['marketing'],
    created_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
    answered_at      TIMESTAMPTZ,
    CHECK (manager_space_id <> client_space_id)
);
CREATE UNIQUE INDEX IF NOT EXISTS tm_links_open_uidx
    ON public.traffic_manager_links (manager_space_id, client_space_id) WHERE status IN ('pending', 'active');
ALTER TABLE public.traffic_manager_links ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tm_links_select ON public.traffic_manager_links;
CREATE POLICY tm_links_select ON public.traffic_manager_links FOR SELECT TO authenticated
    USING (client_space_id = (SELECT public.f5_current_master_id())
        OR manager_space_id = (SELECT public.f5_current_master_id()));
-- Gravacao so pelas funcoes abaixo

-- Codigo do meu espaco: so o Master enxerga
CREATE OR REPLACE FUNCTION public.my_space_client_code() RETURNS TEXT
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public
AS $$
  SELECT s.client_code FROM public.spaces s
  WHERE s.id = public.f5_active_space()
    AND EXISTS (SELECT 1 FROM public.collaborators c WHERE c.id = public.f5_current_collaborator_id() AND (c.role = 'master' OR COALESCE(c.is_dev, false)))
$$;

-- Gestor pede o vinculo pelo codigo
CREATE OR REPLACE FUNCTION public.tm_request_link(p_code TEXT) RETURNS UUID
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
DECLARE
  v_space UUID := public.f5_active_space();
  v_me public.collaborators%ROWTYPE;
  v_client UUID; v_link UUID; v_mgr_name TEXT;
BEGIN
  SELECT * INTO v_me FROM public.collaborators WHERE id = public.f5_current_collaborator_id();
  IF v_me.id IS NULL OR NOT (v_me.role = 'master' OR COALESCE(v_me.is_dev, false)) THEN
    RAISE EXCEPTION 'Somente o Master do espaço do gestor pede vínculos.';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.spaces WHERE id = v_space AND kind = 'traffic_manager') THEN
    RAISE EXCEPTION 'Este espaço não é de gestor de tráfego.';
  END IF;
  IF (SELECT count(*) FROM public.traffic_manager_links WHERE manager_space_id = v_space AND created_at > now() - interval '1 hour') >= 10 THEN
    RAISE EXCEPTION 'Muitos pedidos seguidos. Tente de novo mais tarde.';
  END IF;

  SELECT id INTO v_client FROM public.spaces
   WHERE client_code = upper(trim(COALESCE(p_code, ''))) AND kind = 'company' AND id <> v_space;
  IF v_client IS NULL THEN RAISE EXCEPTION 'Código não encontrado.'; END IF;
  IF EXISTS (SELECT 1 FROM public.traffic_manager_links WHERE manager_space_id = v_space AND client_space_id = v_client AND status IN ('pending', 'active')) THEN
    RAISE EXCEPTION 'Já existe um pedido ou vínculo com este cliente.';
  END IF;

  SELECT name INTO v_mgr_name FROM public.spaces WHERE id = v_space;
  INSERT INTO public.traffic_manager_links (manager_space_id, client_space_id, requested_by, manager_name)
  VALUES (v_space, v_client, lower(v_me.email), v_mgr_name) RETURNING id INTO v_link;

  INSERT INTO public.notifications (master_id, recipient_id, type, title, body, entity_type, entity_id, payload, dedupe_key)
  VALUES (v_client, v_client, 'announcement', 'Pedido de acesso de gestor de tráfego',
          COALESCE(v_mgr_name, 'Um gestor') || ' pediu acesso ao seu espaço. Aprove ou recuse em Configurações, Acessos de gestores.',
          'announcement', v_link::text, jsonb_build_object('kind', 'traffic_manager_request', 'link_id', v_link),
          'tm-link-' || v_link::text)
  ON CONFLICT DO NOTHING;
  RETURN v_link;
END $$;

-- Master do cliente aprova ou recusa
CREATE OR REPLACE FUNCTION public.tm_answer_link(p_link UUID, p_accept BOOLEAN) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
DECLARE
  l public.traffic_manager_links%ROWTYPE;
  v_me public.collaborators%ROWTYPE;
  v_name TEXT; v_avatar TEXT; v_phone TEXT;
  v_venues UUID[];
BEGIN
  SELECT * INTO v_me FROM public.collaborators WHERE id = public.f5_current_collaborator_id();
  SELECT * INTO l FROM public.traffic_manager_links WHERE id = p_link AND status = 'pending';
  IF NOT FOUND THEN RAISE EXCEPTION 'Pedido não encontrado ou já respondido.'; END IF;
  IF v_me.id IS NULL OR COALESCE(v_me.master_id, v_me.id) <> l.client_space_id
     OR NOT (v_me.role = 'master' OR COALESCE(v_me.is_dev, false)) THEN
    RAISE EXCEPTION 'Somente o Master deste espaço responde ao pedido.';
  END IF;

  IF NOT p_accept THEN
    UPDATE public.traffic_manager_links SET status = 'rejected', answered_at = now() WHERE id = l.id;
    RETURN;
  END IF;

  SELECT COALESCE(array_agg(id), '{}') INTO v_venues FROM public.venues WHERE master_id = l.client_space_id;
  IF EXISTS (SELECT 1 FROM public.collaborators WHERE lower(email) = l.requested_by AND COALESCE(master_id, id) = l.client_space_id) THEN
    UPDATE public.collaborators
       SET active = true, venue_ids = v_venues, sectors = ARRAY['marketing'], department = 'marketing',
           permissions = CASE WHEN permissions @> '"traffic_manager"'::jsonb THEN permissions ELSE COALESCE(permissions, '[]'::jsonb) || '"traffic_manager"'::jsonb END
     WHERE lower(email) = l.requested_by AND COALESCE(master_id, id) = l.client_space_id;
  ELSE
    SELECT c.name, c.avatar_url, c.phone INTO v_name, v_avatar, v_phone
      FROM public.collaborators c WHERE lower(c.email) = l.requested_by ORDER BY c.created_at LIMIT 1;
    INSERT INTO public.collaborators (id, email, name, role, active, avatar_url, phone, master_id, venue_ids,
                                      sectors, department, permissions, is_first_access)
    VALUES (gen_random_uuid(), l.requested_by, COALESCE(v_name, l.manager_name, split_part(l.requested_by, '@', 1)), 'crm', true,
            v_avatar, v_phone, l.client_space_id, v_venues, ARRAY['marketing'], 'marketing', '["traffic_manager"]'::jsonb, false);
  END IF;
  UPDATE public.traffic_manager_links SET status = 'active', answered_at = now() WHERE id = l.id;
END $$;

-- Master do cliente OU o gestor revogam; a ficha do gestor naquele espaco e desativada na hora
CREATE OR REPLACE FUNCTION public.tm_revoke_link(p_link UUID) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
DECLARE
  l public.traffic_manager_links%ROWTYPE;
  v_me public.collaborators%ROWTYPE;
  v_ok BOOLEAN := false;
BEGIN
  SELECT * INTO v_me FROM public.collaborators WHERE id = public.f5_current_collaborator_id();
  SELECT * INTO l FROM public.traffic_manager_links WHERE id = p_link AND status IN ('pending', 'active');
  IF NOT FOUND THEN RAISE EXCEPTION 'Vínculo não encontrado.'; END IF;
  IF v_me.id IS NOT NULL AND (v_me.role = 'master' OR COALESCE(v_me.is_dev, false))
     AND COALESCE(v_me.master_id, v_me.id) IN (l.client_space_id, l.manager_space_id) THEN v_ok := true; END IF;
  IF NOT v_ok THEN RAISE EXCEPTION 'Sem permissão para revogar este vínculo.'; END IF;

  UPDATE public.traffic_manager_links SET status = 'revoked', answered_at = now() WHERE id = l.id;
  UPDATE public.collaborators SET active = false
   WHERE lower(email) = l.requested_by AND COALESCE(master_id, id) = l.client_space_id
     AND permissions @> '"traffic_manager"'::jsonb;
END $$;

-- Lista para o Master do cliente (quem pediu / quem tem acesso)
CREATE OR REPLACE FUNCTION public.tm_client_links() RETURNS TABLE (
    id UUID, manager_name TEXT, requested_by TEXT, status TEXT, created_at TIMESTAMPTZ, answered_at TIMESTAMPTZ)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public
AS $$
  SELECT l.id, l.manager_name, l.requested_by, l.status, l.created_at, l.answered_at
  FROM public.traffic_manager_links l
  WHERE l.client_space_id = public.f5_active_space()
    AND EXISTS (SELECT 1 FROM public.collaborators c WHERE c.id = public.f5_current_collaborator_id() AND (c.role = 'master' OR COALESCE(c.is_dev, false)))
  ORDER BY l.created_at DESC
$$;

-- Lista para o gestor (meus clientes)
CREATE OR REPLACE FUNCTION public.tm_my_clients() RETURNS TABLE (
    id UUID, client_space_id UUID, client_name TEXT, status TEXT, created_at TIMESTAMPTZ)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public
AS $$
  SELECT l.id, l.client_space_id, s.name, l.status, l.created_at
  FROM public.traffic_manager_links l JOIN public.spaces s ON s.id = l.client_space_id
  WHERE l.manager_space_id = public.f5_active_space()
  ORDER BY l.created_at DESC
$$;

DO $$
DECLARE f TEXT;
BEGIN
  FOREACH f IN ARRAY ARRAY['my_space_client_code()', 'tm_request_link(text)', 'tm_answer_link(uuid,boolean)',
                           'tm_revoke_link(uuid)', 'tm_client_links()', 'tm_my_clients()'] LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION public.%s FROM PUBLIC', f);
    EXECUTE format('GRANT EXECUTE ON FUNCTION public.%s TO authenticated', f);
  END LOOP;
END $$;

-- =================== 20270102100000_avatares_e_solicitacoes.sql ===================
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

-- =================== 20270102110000_avatares_padrao_do_marketplace.sql ===================
-- Os avatares do Marketplace viram modelos de avatar padrao (mesmo id), para a Gestao poder adiciona-los as contas
-- quando vende um servico Plus. Idempotente; nao altera o catalogo da loja.
INSERT INTO public.avatar_templates (id, name, role_title, description, photo_url, area, active, sort_order)
SELECT m.id, m.name, m.role_title, left(m.description, 1000), m.photo_url, 'comercial', true, m.sort_order
FROM public.marketplace_items m
ON CONFLICT (id) DO NOTHING;

-- =================== 20270103100000_modos_de_inicio_do_plano.sql ===================
-- Modos de início de plano (sem gateway): paga já, teste grátis, teste com cartão, teste pago com reembolso.
-- Só estrutura: o cartão guarda marca/últimos 4 dígitos como marcador; nada é tokenizado nem cobrado automaticamente.

ALTER TABLE public.saas_plans ADD COLUMN IF NOT EXISTS start_options jsonb NOT NULL DEFAULT '{}'::jsonb;

ALTER TABLE public.saas_accounts
  ADD COLUMN IF NOT EXISTS start_mode text,
  ADD COLUMN IF NOT EXISTS trial_days int,
  ADD COLUMN IF NOT EXISTS first_charge_on date,
  ADD COLUMN IF NOT EXISTS refund_days int,
  ADD COLUMN IF NOT EXISTS refund_until date,
  ADD COLUMN IF NOT EXISTS refunded_at date,
  ADD COLUMN IF NOT EXISTS refund_amount numeric,
  ADD COLUMN IF NOT EXISTS card_on_file boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS card_brand text,
  ADD COLUMN IF NOT EXISTS card_last4 text,
  ADD COLUMN IF NOT EXISTS card_registered_at timestamptz,
  ADD COLUMN IF NOT EXISTS gateway_customer_id text;

DO $$ BEGIN
  ALTER TABLE public.saas_accounts ADD CONSTRAINT saas_accounts_start_mode_check
    CHECK (start_mode IS NULL OR start_mode IN ('pay_now','free_trial','card_trial','paid_trial'));
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

CREATE TABLE IF NOT EXISTS public.saas_refunds (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  master_id uuid NOT NULL,
  amount numeric NOT NULL CHECK (amount > 0),
  refunded_at date NOT NULL DEFAULT CURRENT_DATE,
  notes text,
  created_by text,
  created_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.saas_refunds ENABLE ROW LEVEL SECURITY; -- sem policy: só as funções da Gestão (SECURITY DEFINER) acessam

-- Aplica o modo de início a uma conta já cadastrada.
-- p: { mode, days, refund_days, card_brand, card_last4, start_on }
CREATE OR REPLACE FUNCTION public.platform_set_start(p_master uuid, p jsonb)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_mode text := p ->> 'mode';
  v_days int := COALESCE(NULLIF(p ->> 'days', '')::int, 14);
  v_refund int := COALESCE(NULLIF(p ->> 'refund_days', '')::int, 7);
  v_today date := public.f5_saas_today();
  v_start date := COALESCE(NULLIF(p ->> 'start_on', '')::date, public.f5_saas_today());
  v_brand text := NULLIF(btrim(p ->> 'card_brand'), '');
  v_last4 text := NULLIF(btrim(p ->> 'card_last4'), '');
  v_charge uuid;
BEGIN
  PERFORM public.f5_require_platform_admin();
  IF v_mode NOT IN ('pay_now','free_trial','card_trial','paid_trial') THEN RAISE EXCEPTION 'Modo de início inválido.'; END IF;
  IF v_days < 1 OR v_days > 365 THEN RAISE EXCEPTION 'Dias de teste devem ficar entre 1 e 365.'; END IF;
  IF v_refund < 0 OR v_refund > 365 THEN RAISE EXCEPTION 'Prazo de reembolso inválido.'; END IF;
  IF v_mode = 'card_trial' AND (v_last4 IS NULL OR v_last4 !~ '^[0-9]{4}$') THEN
    RAISE EXCEPTION 'Informe os 4 últimos dígitos do cartão cadastrado.';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.saas_accounts WHERE master_id = p_master) THEN
    RAISE EXCEPTION 'Salve o cadastro do cliente primeiro.';
  END IF;

  IF v_mode IN ('free_trial','card_trial') THEN
    UPDATE public.saas_accounts SET start_mode = v_mode, trial_days = v_days, status = 'trial',
      test_until = v_today + v_days - 1, first_charge_on = v_today + v_days, billing_start = v_today + v_days,
      refund_days = NULL, refund_until = NULL, refunded_at = NULL, refund_amount = NULL,
      card_on_file = (v_mode = 'card_trial'),
      card_brand = CASE WHEN v_mode = 'card_trial' THEN v_brand END,
      card_last4 = CASE WHEN v_mode = 'card_trial' THEN v_last4 END,
      card_registered_at = CASE WHEN v_mode = 'card_trial' THEN now() END,
      updated_at = now()
    WHERE master_id = p_master;
  ELSE
    UPDATE public.saas_accounts SET start_mode = v_mode, trial_days = NULL, status = 'active', test_until = NULL,
      first_charge_on = v_start, billing_start = v_start,
      refund_days = CASE WHEN v_mode = 'paid_trial' THEN v_refund END,
      refund_until = CASE WHEN v_mode = 'paid_trial' THEN v_start + v_refund END,
      refunded_at = NULL, refund_amount = NULL,
      card_on_file = false, card_brand = NULL, card_last4 = NULL, card_registered_at = NULL,
      updated_at = now()
    WHERE master_id = p_master;
    PERFORM public.f5_saas_generate_charges(p_master);
    -- teste pago: a primeira cobrança já nasce paga, para o reembolso ter o que devolver
    IF v_mode = 'paid_trial' THEN
      SELECT id INTO v_charge FROM public.saas_charges WHERE master_id = p_master AND status = 'open' ORDER BY due_date LIMIT 1;
      IF v_charge IS NOT NULL THEN
        PERFORM public.platform_pay_charge(v_charge, jsonb_build_object('paid_at', v_start, 'notes', 'Primeiro período (teste pago, reembolsável)'));
      END IF;
    END IF;
  END IF;
END $$;

-- Teste com cartão ou grátis chegou ao fim: vira conta paga e gera as cobranças.
CREATE OR REPLACE FUNCTION public.platform_start_convert(p_master uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  PERFORM public.f5_require_platform_admin();
  UPDATE public.saas_accounts SET status = 'active', test_until = NULL,
    billing_start = COALESCE(first_charge_on, public.f5_saas_today()), updated_at = now()
  WHERE master_id = p_master AND status = 'trial';
  IF NOT FOUND THEN RAISE EXCEPTION 'A conta não está em teste.'; END IF;
  PERFORM public.f5_saas_generate_charges(p_master);
END $$;

-- Reembolso dentro do prazo: devolve o que foi pago e cancela a conta.
CREATE OR REPLACE FUNCTION public.platform_refund(p_master uuid, p_amount numeric DEFAULT NULL, p_notes text DEFAULT NULL)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  a public.saas_accounts%ROWTYPE;
  v_paid numeric;
  v_amount numeric;
BEGIN
  PERFORM public.f5_require_platform_admin();
  SELECT * INTO a FROM public.saas_accounts WHERE master_id = p_master FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Conta não encontrada.'; END IF;
  IF a.refund_until IS NULL THEN RAISE EXCEPTION 'Esta conta não tem período de reembolso.'; END IF;
  IF a.refunded_at IS NOT NULL THEN RAISE EXCEPTION 'Esta conta já foi reembolsada.'; END IF;
  IF public.f5_saas_today() > a.refund_until THEN RAISE EXCEPTION 'O prazo de reembolso terminou em %.', to_char(a.refund_until, 'DD/MM/YYYY'); END IF;
  SELECT COALESCE(sum(amount), 0) INTO v_paid FROM public.saas_payments
  WHERE master_id = p_master AND paid_at >= a.refund_until - COALESCE(a.refund_days, 0);
  v_amount := COALESCE(p_amount, v_paid);
  IF v_amount <= 0 OR v_amount > v_paid THEN RAISE EXCEPTION 'Valor de reembolso inválido (pago: %).', v_paid; END IF;
  INSERT INTO public.saas_refunds (master_id, amount, notes, created_by)
  VALUES (p_master, v_amount, NULLIF(btrim(p_notes), ''), auth.jwt() ->> 'email');
  DELETE FROM public.saas_charges WHERE master_id = p_master AND status = 'open';
  UPDATE public.saas_accounts SET refunded_at = public.f5_saas_today(), refund_amount = v_amount,
    status = 'canceled', updated_at = now() WHERE master_id = p_master;
END $$;

-- Estado do início para a Gestão e para o dono.
CREATE OR REPLACE FUNCTION public.f5_start_state(p_master uuid)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT CASE WHEN a.start_mode IS NULL THEN NULL ELSE jsonb_build_object(
    'mode', a.start_mode,
    'trial_days', a.trial_days,
    'first_charge_on', a.first_charge_on,
    'refund_until', a.refund_until,
    'refund_open', (a.refund_until IS NOT NULL AND a.refunded_at IS NULL AND public.f5_saas_today() <= a.refund_until),
    'refunded_at', a.refunded_at,
    'refund_amount', a.refund_amount,
    'card_on_file', a.card_on_file,
    'card_brand', a.card_brand,
    'card_last4', a.card_last4) END
  FROM public.saas_accounts a WHERE a.master_id = p_master
$$;

CREATE OR REPLACE FUNCTION public.platform_start_state(p_master uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
BEGIN
  PERFORM public.f5_require_platform_admin();
  RETURN public.f5_start_state(p_master);
END $$;

-- my_account_status passa a devolver também o 'start' (só o estado, sem dados de cartão além dos 4 dígitos).
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace WHERE n.nspname = 'public' AND p.proname = 'my_account_status_base') THEN
    ALTER FUNCTION public.my_account_status() RENAME TO my_account_status_base;
  END IF;
END $$;

CREATE OR REPLACE FUNCTION public.my_account_status()
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE v_master uuid;
BEGIN
  v_master := public.f5_current_master_id();
  RETURN public.my_account_status_base() || jsonb_build_object('start', public.f5_start_state(v_master));
END $$;

REVOKE ALL ON FUNCTION public.my_account_status_base() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.f5_start_state(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.platform_set_start(uuid, jsonb), public.platform_start_convert(uuid),
  public.platform_refund(uuid, numeric, text), public.platform_start_state(uuid), public.my_account_status() TO authenticated;

-- =================== 20270104100000_em_breve_e_extras_do_marketplace.sql ===================
-- 1) "Em breve": lista editável pela Gestão (catálogo da plataforma, igual ao Marketplace: todos leem os ativos, só o admin da plataforma escreve).
CREATE TABLE IF NOT EXISTS public.coming_soon_items (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  icon TEXT NOT NULL DEFAULT 'sparkles',
  status TEXT NOT NULL DEFAULT 'em_breve' CHECK (status IN ('em_breve', 'em_teste')),
  active BOOLEAN NOT NULL DEFAULT true,
  sort_order INTEGER NOT NULL DEFAULT 100,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
ALTER TABLE public.coming_soon_items ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.coming_soon_items FROM anon, authenticated;
GRANT SELECT ON public.coming_soon_items TO authenticated;
DROP POLICY IF EXISTS coming_soon_read_active ON public.coming_soon_items;
CREATE POLICY coming_soon_read_active ON public.coming_soon_items FOR SELECT TO authenticated USING (active);

CREATE OR REPLACE FUNCTION public.platform_coming_soon_items() RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
BEGIN
  PERFORM public.f5_require_platform_admin();
  RETURN COALESCE((SELECT jsonb_agg(to_jsonb(i) ORDER BY i.sort_order, i.created_at) FROM public.coming_soon_items i), '[]'::jsonb);
END $$;

CREATE OR REPLACE FUNCTION public.platform_coming_soon_save(p jsonb) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_id TEXT := NULLIF(btrim(p->>'id'), '');
BEGIN
  PERFORM public.f5_require_platform_admin();
  IF v_id IS NULL OR length(btrim(coalesce(p->>'title', ''))) = 0 THEN RAISE EXCEPTION 'Informe o código e o título.'; END IF;
  IF coalesce(p->>'status', 'em_breve') NOT IN ('em_breve', 'em_teste') THEN RAISE EXCEPTION 'Situação inválida.'; END IF;
  INSERT INTO public.coming_soon_items (id, title, description, icon, status, active, sort_order)
  VALUES (v_id, left(p->>'title', 120), left(coalesce(p->>'description', ''), 600), left(coalesce(NULLIF(btrim(p->>'icon'), ''), 'sparkles'), 40),
          coalesce(p->>'status', 'em_breve'), coalesce((p->>'active')::boolean, true), coalesce((p->>'sort_order')::int, 100))
  ON CONFLICT (id) DO UPDATE SET title = EXCLUDED.title, description = EXCLUDED.description, icon = EXCLUDED.icon,
    status = EXCLUDED.status, active = EXCLUDED.active, sort_order = EXCLUDED.sort_order, updated_at = now();
END $$;

CREATE OR REPLACE FUNCTION public.platform_coming_soon_delete(p_id TEXT) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  PERFORM public.f5_require_platform_admin();
  DELETE FROM public.coming_soon_items WHERE id = p_id;
END $$;
REVOKE ALL ON FUNCTION public.platform_coming_soon_items(), public.platform_coming_soon_save(jsonb), public.platform_coming_soon_delete(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.platform_coming_soon_items(), public.platform_coming_soon_save(jsonb), public.platform_coming_soon_delete(text) TO authenticated;

INSERT INTO public.coming_soon_items (id, title, description, icon, sort_order) VALUES
('instagram-direct', 'Instagram Direct', 'Conecte o Instagram e responda o direct dentro do mesmo atendimento do WhatsApp.', 'instagram', 10),
('tiktok-direct', 'TikTok Direct', 'Receba e responda as mensagens do TikTok direto no F5.', 'music', 20),
('google-ads', 'Google Ads', 'Conexão com o Google Ads para ver o que cada campanha traz de contato e venda.', 'search', 30),
('meta-ads-mcp', 'Meta Ads via MCP', 'Conecte o Meta Ads por MCP para o seu avatar ou gestor acompanhar e ajustar campanhas.', 'megaphone', 40),
('sms', 'Envio de SMS', 'Dispare SMS para leads e clientes, com histórico na ficha.', 'message-square', 50),
('email', 'Envio de e-mail', 'Envie e-mails pelo sistema e guarde a conversa na ficha do contato.', 'mail', 60),
('fluxos', 'Fluxos personalizados', 'Monte os seus próprios fluxos de automação, com gatilhos, condições e ações.', 'workflow', 70)
ON CONFLICT (id) DO NOTHING;

-- 2) Extras do Marketplace: itens que somam ao limite do plano (mais um número, mais um colaborador...)
ALTER TABLE public.marketplace_items
  ADD COLUMN IF NOT EXISTS kind TEXT NOT NULL DEFAULT 'avatar',
  ADD COLUMN IF NOT EXISTS addon_limit TEXT,
  ADD COLUMN IF NOT EXISTS addon_qty INTEGER NOT NULL DEFAULT 1;
DO $$ BEGIN
  ALTER TABLE public.marketplace_items ADD CONSTRAINT marketplace_items_kind_check CHECK (kind IN ('avatar', 'addon'));
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  ALTER TABLE public.marketplace_items ADD CONSTRAINT marketplace_items_addon_qty_check CHECK (addon_qty >= 1 AND addon_qty <= 1000);
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

CREATE OR REPLACE FUNCTION public.platform_marketplace_item_save(p jsonb) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_id TEXT := NULLIF(btrim(p->>'id'), '');
  v_kind TEXT := coalesce(NULLIF(p->>'kind', ''), 'avatar');
  v_limit TEXT := NULLIF(btrim(p->>'addon_limit'), '');
BEGIN
  PERFORM public.f5_require_platform_admin();
  IF v_id IS NULL OR length(btrim(coalesce(p->>'name', ''))) = 0 THEN RAISE EXCEPTION 'Informe o código e o nome.'; END IF;
  IF v_kind NOT IN ('avatar', 'addon') THEN RAISE EXCEPTION 'Tipo inválido.'; END IF;
  IF v_kind = 'addon' AND v_limit IS NULL THEN RAISE EXCEPTION 'Escolha qual limite o extra aumenta.'; END IF;
  INSERT INTO public.marketplace_items (id, name, role_title, tagline, description, photo_url, price_cents, period_label, schedule_text, limits_text, what_it_does, impacts, active, sort_order, kind, addon_limit, addon_qty)
  VALUES (v_id, left(p->>'name', 120), left(coalesce(p->>'role_title', ''), 160), left(coalesce(p->>'tagline', ''), 240), left(coalesce(p->>'description', ''), 4000),
          NULLIF(btrim(p->>'photo_url'), ''), GREATEST(0, coalesce((p->>'price_cents')::int, 0)), left(coalesce(p->>'period_label', 'por mês'), 60),
          left(coalesce(p->>'schedule_text', ''), 200), left(coalesce(p->>'limits_text', ''), 200),
          CASE WHEN jsonb_typeof(p->'what_it_does') = 'array' THEN p->'what_it_does' ELSE '[]'::jsonb END,
          CASE WHEN jsonb_typeof(p->'impacts') = 'array' THEN p->'impacts' ELSE '[]'::jsonb END,
          coalesce((p->>'active')::boolean, true), coalesce((p->>'sort_order')::int, 100),
          v_kind, CASE WHEN v_kind = 'addon' THEN v_limit END, GREATEST(1, coalesce((p->>'addon_qty')::int, 1)))
  ON CONFLICT (id) DO UPDATE SET name = EXCLUDED.name, role_title = EXCLUDED.role_title, tagline = EXCLUDED.tagline, description = EXCLUDED.description,
    photo_url = EXCLUDED.photo_url, price_cents = EXCLUDED.price_cents, period_label = EXCLUDED.period_label, schedule_text = EXCLUDED.schedule_text,
    limits_text = EXCLUDED.limits_text, what_it_does = EXCLUDED.what_it_does, impacts = EXCLUDED.impacts, active = EXCLUDED.active,
    sort_order = EXCLUDED.sort_order, kind = EXCLUDED.kind, addon_limit = EXCLUDED.addon_limit, addon_qty = EXCLUDED.addon_qty, updated_at = now();
END $$;

-- Extras comprados: nascem quando a Gestão marca o pedido como concluído e saem se ele deixar de estar concluído.
CREATE TABLE IF NOT EXISTS public.account_addons (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  master_id UUID NOT NULL REFERENCES public.collaborators(id) ON DELETE CASCADE,
  order_id UUID NOT NULL UNIQUE REFERENCES public.marketplace_orders(id) ON DELETE CASCADE,
  item_id TEXT NOT NULL,
  limit_id TEXT NOT NULL,
  qty INTEGER NOT NULL CHECK (qty >= 1),
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'canceled')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_account_addons_master ON public.account_addons (master_id) WHERE status = 'active';
ALTER TABLE public.account_addons ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.account_addons FROM anon, authenticated;
GRANT SELECT ON public.account_addons TO authenticated;
DROP POLICY IF EXISTS account_addons_read_master ON public.account_addons;
CREATE POLICY account_addons_read_master ON public.account_addons FOR SELECT TO authenticated USING (master_id = public.f5_current_master_id());

CREATE OR REPLACE FUNCTION public.f5_marketplace_addon_sync() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE it public.marketplace_items%ROWTYPE;
BEGIN
  SELECT * INTO it FROM public.marketplace_items WHERE id = NEW.item_id;
  IF NOT FOUND OR it.kind <> 'addon' OR it.addon_limit IS NULL THEN RETURN NEW; END IF;
  IF NEW.status = 'done' THEN
    INSERT INTO public.account_addons (master_id, order_id, item_id, limit_id, qty)
    VALUES (NEW.master_id, NEW.id, NEW.item_id, it.addon_limit, it.addon_qty)
    ON CONFLICT (order_id) DO UPDATE SET status = 'active';
  ELSE
    UPDATE public.account_addons SET status = 'canceled' WHERE order_id = NEW.id;
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS marketplace_addon_sync ON public.marketplace_orders;
CREATE TRIGGER marketplace_addon_sync AFTER UPDATE OF status ON public.marketplace_orders
  FOR EACH ROW WHEN (OLD.status IS DISTINCT FROM NEW.status) EXECUTE FUNCTION public.f5_marketplace_addon_sync();

-- O limite efetivo = plano + extras ativos (limite ilimitado continua ilimitado)
DO $$ BEGIN
  IF to_regprocedure('public.f5_entitlements_base(uuid)') IS NULL THEN
    ALTER FUNCTION public.f5_entitlements(uuid) RENAME TO f5_entitlements_base;
  END IF;
END $$;
CREATE OR REPLACE FUNCTION public.f5_entitlements(p_master uuid) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE
  r jsonb := public.f5_entitlements_base(p_master);
  lim jsonb := COALESCE(r -> 'limits', '{}'::jsonb);
  x record;
BEGIN
  FOR x IN SELECT limit_id, sum(qty)::int AS qty FROM public.account_addons WHERE master_id = p_master AND status = 'active' GROUP BY limit_id LOOP
    IF (lim ->> x.limit_id) IS NOT NULL THEN
      lim := lim || jsonb_build_object(x.limit_id, (lim ->> x.limit_id)::int + x.qty);
    END IF;
  END LOOP;
  RETURN r || jsonb_build_object('limits', lim);
END $$;

-- 3) Números para ligação: de todos os números de WhatsApp da conta, só alguns ligam
ALTER TABLE public.sources ADD COLUMN IF NOT EXISTS calls_enabled BOOLEAN NOT NULL DEFAULT true;

CREATE OR REPLACE FUNCTION public.f5_sources_call_guard() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE lim int; used int;
BEGIN
  IF NEW.type IS DISTINCT FROM 'whatsapp_api' OR NOT COALESCE(NEW.calls_enabled, true) OR NEW.master_id IS NULL THEN RETURN NEW; END IF;
  IF TG_OP = 'UPDATE' AND COALESCE(OLD.calls_enabled, true) THEN RETURN NEW; END IF;
  lim := NULLIF(public.f5_entitlements(NEW.master_id) -> 'limits' ->> 'call_numbers', '')::int;
  IF lim IS NULL THEN RETURN NEW; END IF;
  SELECT count(*) INTO used FROM public.sources WHERE master_id = NEW.master_id AND type = 'whatsapp_api' AND calls_enabled AND id IS DISTINCT FROM NEW.id;
  IF used >= lim THEN
    -- número novo entra sem ligação; ligar um existente é recusado com o motivo
    IF TG_OP = 'INSERT' THEN NEW.calls_enabled := false; RETURN NEW; END IF;
    RAISE EXCEPTION 'O plano desta conta atingiu o limite de números para ligação (%). Compre mais no Marketplace ou fale com o F5 System.', lim USING ERRCODE = 'P0001';
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS zz_sources_call_guard ON public.sources;
CREATE TRIGGER zz_sources_call_guard BEFORE INSERT OR UPDATE OF calls_enabled ON public.sources FOR EACH ROW EXECUTE FUNCTION public.f5_sources_call_guard();

CREATE OR REPLACE FUNCTION public.f5_saas_usage(p_master uuid) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT public.f5_saas_usage_base(p_master)
      || jsonb_build_object('custom_avatars', (SELECT count(*) FROM public.account_avatars WHERE master_id = p_master AND is_custom),
                            'call_numbers', (SELECT count(*) FROM public.sources WHERE master_id = p_master AND type = 'whatsapp_api' AND calls_enabled))
$$;

-- Extras de partida (preços para a Gestão ajustar; não sobrescreve o que já foi editado)
INSERT INTO public.marketplace_items (id, name, role_title, tagline, description, price_cents, period_label, what_it_does, impacts, sort_order, kind, addon_limit, addon_qty) VALUES
('extra-whatsapp', 'Número de WhatsApp extra', 'Mais um número conectado', 'Some um número ao que o seu plano já inclui.', 'Conecte mais um número de WhatsApp à conta, com funil e equipe próprios.', 9700, 'por mês', '[]'::jsonb, '[]'::jsonb, 200, 'addon', 'whatsapp', 1),
('extra-ligacao', 'Número para ligação', 'Mais um número que liga', 'Entre os seus números, escolha mais um para ligar e gravar chamadas.', 'Libera mais um número de WhatsApp para fazer e receber ligações pelo F5, com gravação.', 6700, 'por mês', '[]'::jsonb, '[]'::jsonb, 210, 'addon', 'call_numbers', 1),
('extra-usuario', 'Colaborador extra', 'Mais um acesso ao sistema', 'Adicione mais um membro à equipe, com a sessão dele.', 'Soma mais um usuário ao limite do seu plano, com login e permissões próprios.', 4900, 'por mês', '[]'::jsonb, '[]'::jsonb, 220, 'addon', 'users', 1)
ON CONFLICT (id) DO NOTHING;

-- =================== 20270105100000_avatar_ativacao_pelo_dono.sql ===================
-- Ciclo do avatar entregue pela Gestão: pedido -> preparando (prazo) -> configurado -> conversa de onboarding -> avatar avisa que está pronto -> dono libera.
-- Só depois de liberado o avatar pode ser ligado ou vinculado a funil. Idempotente.
ALTER TABLE public.account_avatars
  ADD COLUMN IF NOT EXISTS due_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS first_contact_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS onboarding_done_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS released_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS ready_notified_at TIMESTAMPTZ;

-- Avatares que já estavam configurados antes desta regra continuam funcionando como estão
UPDATE public.account_avatars SET released_at = COALESCE(configured_at, now()), ready_notified_at = COALESCE(ready_notified_at, now())
 WHERE status = 'configurado' AND released_at IS NULL;

-- Prazo padrão de 24 horas a partir do pedido
CREATE OR REPLACE FUNCTION public.f5_avatar_due() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.due_at IS NULL AND NEW.status <> 'configurado' THEN NEW.due_at := now() + interval '24 hours'; END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS account_avatars_due ON public.account_avatars;
CREATE TRIGGER account_avatars_due BEFORE INSERT ON public.account_avatars FOR EACH ROW EXECUTE FUNCTION public.f5_avatar_due();

-- A Gestão ajusta o prazo mostrado ao cliente
CREATE OR REPLACE FUNCTION public.platform_avatar_set_due(p_id UUID, p_due TIMESTAMPTZ) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  PERFORM public.f5_require_platform_admin();
  UPDATE public.account_avatars SET due_at = p_due, updated_at = now() WHERE id = p_id;
END $$;

-- O dono começa a conversa de onboarding (primeira mensagem ao avatar)
CREATE OR REPLACE FUNCTION public.avatar_mark_contact(p_id UUID) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NOT public.f5_is_space_owner() THEN RAISE EXCEPTION 'Somente o Master da conta ativa avatares.'; END IF;
  UPDATE public.account_avatars SET first_contact_at = COALESCE(first_contact_at, now()), updated_at = now()
   WHERE id = p_id AND master_id = public.f5_current_master_id() AND status = 'configurado';
END $$;

-- O dono libera o avatar depois que ele avisou que terminou o onboarding
CREATE OR REPLACE FUNCTION public.avatar_release(p_id UUID) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE a public.account_avatars%ROWTYPE;
BEGIN
  IF NOT public.f5_is_space_owner() THEN RAISE EXCEPTION 'Somente o Master da conta libera avatares.'; END IF;
  SELECT * INTO a FROM public.account_avatars WHERE id = p_id AND master_id = public.f5_current_master_id() FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Avatar não encontrado.'; END IF;
  IF a.status <> 'configurado' OR a.agent_id IS NULL THEN RAISE EXCEPTION 'Este avatar ainda está sendo preparado pela equipe do F5.'; END IF;
  IF a.onboarding_done_at IS NULL THEN RAISE EXCEPTION 'Converse com o avatar: ele avisa quando terminar o onboarding e puder ser liberado.'; END IF;
  UPDATE public.account_avatars SET released_at = COALESCE(released_at, now()), updated_at = now() WHERE id = a.id;
  UPDATE public.collaborators SET active = true WHERE id = a.agent_id AND master_id = a.master_id;
END $$;

-- Ligar só depois de liberado (desligar é sempre permitido)
CREATE OR REPLACE FUNCTION public.avatar_set_enabled(p_id UUID, p_on BOOLEAN) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE a public.account_avatars%ROWTYPE;
BEGIN
  IF NOT public.f5_is_space_owner() THEN RAISE EXCEPTION 'Somente o Master da conta liga ou desliga avatares.'; END IF;
  SELECT * INTO a FROM public.account_avatars WHERE id = p_id AND master_id = public.f5_current_master_id();
  IF NOT FOUND THEN RAISE EXCEPTION 'Avatar não encontrado.'; END IF;
  IF a.status <> 'configurado' OR a.agent_id IS NULL THEN RAISE EXCEPTION 'Este avatar ainda está sendo configurado pela equipe do F5.'; END IF;
  IF p_on AND a.released_at IS NULL THEN RAISE EXCEPTION 'Primeiro converse com o avatar e libere-o quando ele avisar que está pronto.'; END IF;
  UPDATE public.collaborators SET active = p_on WHERE id = a.agent_id AND master_id = a.master_id;
END $$;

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
        'role_title', t.role_title, 'due_at', a.due_at, 'first_contact_at', a.first_contact_at,
        'onboarding_done_at', a.onboarding_done_at, 'released_at', a.released_at) ORDER BY a.created_at)
      FROM public.account_avatars a LEFT JOIN public.avatar_templates t ON t.id = a.template_id
      WHERE a.master_id = v_m), '[]'::jsonb));
END $$;

DO $$
DECLARE f TEXT;
BEGIN
  FOREACH f IN ARRAY ARRAY['platform_avatar_set_due(uuid,timestamptz)', 'avatar_mark_contact(uuid)', 'avatar_release(uuid)'] LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION public.%s FROM PUBLIC, anon', f);
    EXECUTE format('GRANT EXECUTE ON FUNCTION public.%s TO authenticated', f);
  END LOOP;
END $$;

-- =================== 20270105110000_avatar_pronto_aviso_por_email.sql ===================
-- Aviso por e-mail quando o avatar fica pronto: a API lê os dados com o token da Gestão e registra o envio. Só admin da plataforma.
CREATE OR REPLACE FUNCTION public.platform_avatar_ready_info(p_id UUID) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
BEGIN
  PERFORM public.f5_require_platform_admin();
  RETURN (SELECT jsonb_build_object('name', a.display_name, 'status', a.status, 'notified', a.ready_notified_at IS NOT NULL,
            'email', m.email, 'owner_name', m.name, 'account_name', s.name)
          FROM public.account_avatars a
          JOIN public.collaborators m ON m.id = a.master_id
          LEFT JOIN public.spaces s ON s.id = a.master_id
          WHERE a.id = p_id);
END $$;

CREATE OR REPLACE FUNCTION public.platform_avatar_mark_notified(p_id UUID) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  PERFORM public.f5_require_platform_admin();
  UPDATE public.account_avatars SET ready_notified_at = now() WHERE id = p_id AND ready_notified_at IS NULL;
END $$;
REVOKE ALL ON FUNCTION public.platform_avatar_ready_info(uuid), public.platform_avatar_mark_notified(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.platform_avatar_ready_info(uuid), public.platform_avatar_mark_notified(uuid) TO authenticated;

-- =================== 20270106100000_privar_conta_e_visao_de_usuarios.sql ===================
-- 1) Privar uma conta (espaço de trabalho): efeito em cascata, quem entra naquela conta cai na tela de acesso bloqueado
--    e o banco recusa gravações. Só a Gestão liga e desliga. Dados ficam guardados.
ALTER TABLE public.spaces
  ADD COLUMN IF NOT EXISTS blocked_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS blocked_reason TEXT;

DO $$ BEGIN
  IF to_regprocedure('public.f5_billing_state_base(uuid)') IS NULL THEN
    ALTER FUNCTION public.f5_billing_state(uuid) RENAME TO f5_billing_state_base;
  END IF;
END $$;
CREATE OR REPLACE FUNCTION public.f5_billing_state(p_master uuid) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF p_master IS NOT NULL AND EXISTS (SELECT 1 FROM public.spaces WHERE id = p_master AND blocked_at IS NOT NULL) THEN
    RETURN jsonb_build_object('state', 'blocked', 'reason', 'blocked');
  END IF;
  RETURN public.f5_billing_state_base(p_master);
END $$;
REVOKE ALL ON FUNCTION public.f5_billing_state_base(uuid), public.f5_billing_state(uuid) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.platform_set_space_blocked(p_space UUID, p_blocked BOOLEAN, p_reason TEXT DEFAULT NULL) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  PERFORM public.f5_require_platform_admin();
  IF EXISTS (SELECT 1 FROM public.platform_admins pa WHERE pa.collaborator_id = p_space) THEN
    RAISE EXCEPTION 'A conta da Gestão não pode ser privada.';
  END IF;
  UPDATE public.spaces SET blocked_at = CASE WHEN p_blocked THEN now() END,
         blocked_reason = CASE WHEN p_blocked THEN NULLIF(btrim(p_reason), '') END WHERE id = p_space;
  IF NOT FOUND THEN RAISE EXCEPTION 'Conta não encontrada.'; END IF;
END $$;

-- Nome do espaço de trabalho (pode ser diferente do nome da conta/empresa)
CREATE OR REPLACE FUNCTION public.platform_set_space_name(p_space UUID, p_name TEXT) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  PERFORM public.f5_require_platform_admin();
  IF length(btrim(coalesce(p_name, ''))) < 2 THEN RAISE EXCEPTION 'Informe um nome para o espaço.'; END IF;
  UPDATE public.spaces SET name = left(btrim(p_name), 80) WHERE id = p_space;
  IF NOT FOUND THEN RAISE EXCEPTION 'Espaço não encontrado.'; END IF;
END $$;

-- Desativar/reativar o acesso de uma pessoa a um espaço (ficha). Nunca a de um dono nem da Gestão.
CREATE OR REPLACE FUNCTION public.platform_set_user_active(p_id UUID, p_active BOOLEAN) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE c public.collaborators%ROWTYPE;
BEGIN
  PERFORM public.f5_require_platform_admin();
  SELECT * INTO c FROM public.collaborators WHERE id = p_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'Usuário não encontrado.'; END IF;
  IF c.master_id IS NULL THEN RAISE EXCEPTION 'Esta é a ficha do dono da conta: use "Privar conta".'; END IF;
  IF EXISTS (SELECT 1 FROM public.platform_admins pa WHERE pa.collaborator_id = c.id) THEN RAISE EXCEPTION 'Usuário da Gestão não pode ser alterado aqui.'; END IF;
  UPDATE public.collaborators SET active = p_active WHERE id = p_id;
END $$;

-- 2) Usuários: conta completa x convidado, quantos espaços, nome do espaço
DO $$ BEGIN
  IF to_regprocedure('public.platform_users_base(uuid)') IS NULL THEN
    ALTER FUNCTION public.platform_users(uuid) RENAME TO platform_users_base;
  END IF;
  IF to_regprocedure('public.platform_accounts_base()') IS NULL THEN
    ALTER FUNCTION public.platform_accounts() RENAME TO platform_accounts_base;
  END IF;
END $$;

CREATE OR REPLACE FUNCTION public.platform_users(p_master_id UUID DEFAULT NULL) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
BEGIN
  PERFORM public.f5_require_platform_admin();
  RETURN COALESCE((
    SELECT jsonb_agg(e || jsonb_build_object(
      'own_space', EXISTS (SELECT 1 FROM public.collaborators o WHERE lower(o.email) = lower(e ->> 'email') AND o.master_id IS NULL),
      'spaces_count', (SELECT count(DISTINCT COALESCE(o.master_id, o.id)) FROM public.collaborators o WHERE lower(o.email) = lower(e ->> 'email') AND COALESCE(o.active, true)),
      'space_name', (SELECT s.name FROM public.spaces s WHERE s.id = (e ->> 'account_id')::uuid),
      'account_blocked', EXISTS (SELECT 1 FROM public.spaces s WHERE s.id = (e ->> 'account_id')::uuid AND s.blocked_at IS NOT NULL),
      'is_owner', (e ->> 'id') = (e ->> 'account_id')
    ))
    FROM jsonb_array_elements(public.platform_users_base(p_master_id)) e), '[]'::jsonb);
END $$;

CREATE OR REPLACE FUNCTION public.platform_accounts() RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
BEGIN
  PERFORM public.f5_require_platform_admin();
  RETURN COALESCE((
    SELECT jsonb_agg(e || jsonb_build_object(
      'space_name', s.name, 'space_kind', s.kind, 'blocked', s.blocked_at IS NOT NULL, 'blocked_reason', s.blocked_reason))
    FROM jsonb_array_elements(public.platform_accounts_base()) e
    LEFT JOIN public.spaces s ON s.id = (e ->> 'id')::uuid), '[]'::jsonb);
END $$;

REVOKE ALL ON FUNCTION public.platform_users_base(uuid), public.platform_accounts_base() FROM PUBLIC, anon, authenticated;
DO $$
DECLARE f TEXT;
BEGIN
  FOREACH f IN ARRAY ARRAY['platform_set_space_blocked(uuid,boolean,text)', 'platform_set_space_name(uuid,text)', 'platform_set_user_active(uuid,boolean)', 'platform_users(uuid)', 'platform_accounts()'] LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION public.%s FROM PUBLIC, anon', f);
    EXECUTE format('GRANT EXECUTE ON FUNCTION public.%s TO authenticated', f);
  END LOOP;
END $$;

-- =================== 20270106110000_em_breve_imagem_e_cor.sql ===================
-- "Em breve": imagem opcional e cor de destaque por item (a lista continua editável pela Gestão).
ALTER TABLE public.coming_soon_items
  ADD COLUMN IF NOT EXISTS image_url TEXT,
  ADD COLUMN IF NOT EXISTS color TEXT;
DO $$ BEGIN
  ALTER TABLE public.coming_soon_items ADD CONSTRAINT coming_soon_color_check CHECK (color IS NULL OR color ~ '^#[0-9A-Fa-f]{6}$');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

CREATE OR REPLACE FUNCTION public.platform_coming_soon_save(p jsonb) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_id TEXT := NULLIF(btrim(p->>'id'), '');
BEGIN
  PERFORM public.f5_require_platform_admin();
  IF v_id IS NULL OR length(btrim(coalesce(p->>'title', ''))) = 0 THEN RAISE EXCEPTION 'Informe o código e o título.'; END IF;
  IF coalesce(p->>'status', 'em_breve') NOT IN ('em_breve', 'em_teste') THEN RAISE EXCEPTION 'Situação inválida.'; END IF;
  INSERT INTO public.coming_soon_items (id, title, description, icon, status, active, sort_order, image_url, color)
  VALUES (v_id, left(p->>'title', 120), left(coalesce(p->>'description', ''), 600), left(coalesce(NULLIF(btrim(p->>'icon'), ''), 'sparkles'), 40),
          coalesce(p->>'status', 'em_breve'), coalesce((p->>'active')::boolean, true), coalesce((p->>'sort_order')::int, 100),
          NULLIF(btrim(p->>'image_url'), ''), NULLIF(btrim(p->>'color'), ''))
  ON CONFLICT (id) DO UPDATE SET title = EXCLUDED.title, description = EXCLUDED.description, icon = EXCLUDED.icon,
    status = EXCLUDED.status, active = EXCLUDED.active, sort_order = EXCLUDED.sort_order,
    image_url = EXCLUDED.image_url, color = EXCLUDED.color, updated_at = now();
END $$;

UPDATE public.coming_soon_items SET color = CASE id
  WHEN 'instagram-direct' THEN '#E1306C' WHEN 'tiktok-direct' THEN '#111827' WHEN 'google-ads' THEN '#4285F4'
  WHEN 'meta-ads-mcp' THEN '#0866FF' WHEN 'sms' THEN '#F59E0B' WHEN 'email' THEN '#EF4444' WHEN 'fluxos' THEN '#8B5CF6' END
 WHERE color IS NULL AND id IN ('instagram-direct','tiktok-direct','google-ads','meta-ads-mcp','sms','email','fluxos');

-- =================== 20270107100000_limite_de_espacos_de_trabalho.sql ===================
-- Limite de espaços de trabalho próprios: conta sem plano = 0; toda conta com plano tem no mínimo 1; extras do Marketplace somam.
DO $$ BEGIN
  IF to_regprocedure('public.f5_entitlements_base(uuid)') IS NULL THEN RAISE EXCEPTION 'Rode antes a migração dos extras do Marketplace.'; END IF;
END $$;

CREATE OR REPLACE FUNCTION public.f5_entitlements(p_master uuid) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE
  r jsonb := public.f5_entitlements_base(p_master);
  lim jsonb := COALESCE(r -> 'limits', '{}'::jsonb);
  v_plan boolean := EXISTS (SELECT 1 FROM public.saas_accounts a WHERE a.master_id = p_master AND a.plan_id IS NOT NULL AND a.status IN ('active', 'overdue'));
  x record;
BEGIN
  -- espaços de trabalho: não definido = 0 sem plano, 1 com plano; com plano nunca fica abaixo de 1
  IF NOT (lim ? 'workspaces') THEN lim := lim || jsonb_build_object('workspaces', CASE WHEN v_plan THEN 1 ELSE 0 END);
  ELSIF v_plan AND (lim ->> 'workspaces') IS NOT NULL AND (lim ->> 'workspaces')::int < 1 THEN lim := lim || '{"workspaces": 1}'::jsonb;
  END IF;
  FOR x IN SELECT limit_id, sum(qty)::int AS qty FROM public.account_addons WHERE master_id = p_master AND status = 'active' GROUP BY limit_id LOOP
    IF (lim ->> x.limit_id) IS NOT NULL THEN
      lim := lim || jsonb_build_object(x.limit_id, (lim ->> x.limit_id)::int + x.qty);
    END IF;
  END LOOP;
  RETURN r || jsonb_build_object('limits', lim);
END $$;
REVOKE ALL ON FUNCTION public.f5_entitlements(uuid) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.f5_saas_usage(p_master uuid) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT public.f5_saas_usage_base(p_master)
      || jsonb_build_object('custom_avatars', (SELECT count(*) FROM public.account_avatars WHERE master_id = p_master AND is_custom),
                            'call_numbers', (SELECT count(*) FROM public.sources WHERE master_id = p_master AND type = 'whatsapp_api' AND calls_enabled),
                            'workspaces', (SELECT count(*) FROM public.collaborators o
                                            WHERE o.master_id IS NULL AND lower(o.email) = (SELECT lower(m.email) FROM public.collaborators m WHERE m.id = p_master)))
$$;
REVOKE ALL ON FUNCTION public.f5_saas_usage(uuid) FROM PUBLIC, anon, authenticated;

-- Extra de espaço de trabalho no Marketplace (preço fictício para a Gestão ajustar)
INSERT INTO public.marketplace_items (id, name, role_title, tagline, description, price_cents, period_label, what_it_does, impacts, sort_order, kind, addon_limit, addon_qty)
VALUES ('extra-espaco', 'Espaço de trabalho extra', 'Mais um espaço na sua conta', 'Crie um espaço para outra empresa ou operação.', 'Soma mais um espaço de trabalho ao limite do seu plano, com unidades, equipe e dados separados.', 14900, 'por mês', '[]'::jsonb, '[]'::jsonb, 230, 'addon', 'workspaces', 1)
ON CONFLICT (id) DO NOTHING;

-- =================== 20270108100000_limites_leads_contatos_conversas.sql ===================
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

-- =================== 20270109100000_assinatura_cancelamento_e_suporte.sql ===================
-- Assinatura do dono, cancelamento em duas fases e contatos de suporte. Idempotente e aditiva.
-- Cancelar a conta: o acesso segue até o fim do período pago; depois a conta fecha e fica 30 dias recuperável; depois é apagada de vez
-- (a execução é o job diário já existente, que lê saas_deletion_requests.scheduled_for).
-- Conta vencida há mais de 7 dias: somente leitura (o banco já recusa gravação), sem tela cheia.

ALTER TABLE public.saas_deletion_requests ADD COLUMN IF NOT EXISTS access_until timestamptz;

-- Contatos de suporte editáveis pela Gestão (nada fixo no código)
ALTER TABLE public.saas_legal_settings ADD COLUMN IF NOT EXISTS support_whatsapp text;
ALTER TABLE public.saas_legal_settings ADD COLUMN IF NOT EXISTS support_url text CHECK (support_url IS NULL OR support_url ~* '^https://');

CREATE OR REPLACE FUNCTION public.f5_legal_public() RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT jsonb_build_object('name', controller_name, 'document', controller_document, 'email', contact_email, 'city', city,
    'support_whatsapp', support_whatsapp, 'support_url', support_url,
    'ready', COALESCE(btrim(controller_name), '') <> '' AND COALESCE(btrim(contact_email), '') <> '' AND COALESCE(btrim(city), '') <> '')
  FROM public.saas_legal_settings WHERE id = 1
$$;

CREATE OR REPLACE FUNCTION public.platform_save_legal(p jsonb) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  PERFORM public.f5_require_platform_admin();
  UPDATE public.saas_legal_settings SET
    controller_name = NULLIF(btrim(left(p ->> 'name', 160)), ''), controller_document = NULLIF(btrim(left(p ->> 'document', 40)), ''),
    contact_email = NULLIF(btrim(left(p ->> 'email', 160)), ''), city = NULLIF(btrim(left(p ->> 'city', 80)), ''),
    support_whatsapp = NULLIF(regexp_replace(left(COALESCE(p ->> 'support_whatsapp', ''), 30), '[^0-9+]', '', 'g'), ''),
    support_url = CASE WHEN COALESCE(p ->> 'support_url', '') ~* '^https://' THEN left(btrim(p ->> 'support_url'), 300) END,
    updated_at = now()
  WHERE id = 1;
  RETURN public.f5_legal_public();
END $$;

-- Estado da cobrança: conta privada = bloqueada; conta cancelada depois do fim do período pago = encerrada (recuperável)
CREATE OR REPLACE FUNCTION public.f5_billing_state(p_master uuid) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE d public.saas_deletion_requests%ROWTYPE;
BEGIN
  IF p_master IS NOT NULL AND EXISTS (SELECT 1 FROM public.spaces WHERE id = p_master AND blocked_at IS NOT NULL) THEN
    RETURN jsonb_build_object('state', 'blocked', 'reason', 'blocked');
  END IF;
  SELECT * INTO d FROM public.saas_deletion_requests WHERE master_id = p_master AND status IN ('pending', 'running') LIMIT 1;
  IF FOUND AND COALESCE(d.access_until, d.requested_at) <= now() THEN
    RETURN jsonb_build_object('state', 'closed', 'reason', 'closing', 'delete_on', d.scheduled_for);
  END IF;
  RETURN public.f5_billing_state_base(p_master);
END $$;
REVOKE ALL ON FUNCTION public.f5_billing_state(uuid) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.f5_account_locked(p_master uuid) RETURNS text
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE s text;
BEGIN
  IF p_master IS NULL THEN RETURN NULL; END IF;
  IF COALESCE((public.f5_test_state(p_master) ->> 'expired')::boolean, false) THEN
    RETURN 'Seu período de teste terminou. Você continua vendo todos os seus dados, mas não consegue registrar nada novo. Fale com o F5 System para ativar o plano.';
  END IF;
  s := public.f5_billing_state(p_master) ->> 'state';
  IF s = 'closed' THEN RETURN 'Esta conta foi encerrada. Reative para voltar a usar.'; END IF;
  IF s = 'blocked' THEN RETURN 'O acesso desta conta está em modo somente leitura. Regularize a assinatura ou fale com o F5 System.'; END IF;
  RETURN NULL;
END $$;
REVOKE ALL ON FUNCTION public.f5_account_locked(uuid) FROM PUBLIC, anon, authenticated;

-- Pedido de cancelamento: acesso até o fim do período pago, mais 30 dias para desistir
CREATE OR REPLACE FUNCTION public.account_request_deletion(p_confirm text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  me uuid := public.f5_current_collaborator_id();
  m uuid := public.f5_current_master_id();
  company text; v_until timestamptz; v_due date;
BEGIN
  IF me IS NULL OR m IS NULL OR me <> m THEN RAISE EXCEPTION 'Só o responsável principal da conta pode cancelar.' USING ERRCODE = '42501'; END IF;
  IF EXISTS (SELECT 1 FROM public.platform_admins WHERE collaborator_id = m) OR COALESCE((SELECT is_dev FROM public.collaborators WHERE id = m), false) THEN
    RAISE EXCEPTION 'Esta conta não pode ser cancelada por aqui.' USING ERRCODE = '42501';
  END IF;
  company := public.f5_account_company(m);
  IF lower(btrim(COALESCE(p_confirm, ''))) <> lower(btrim(COALESCE(company, ''))) OR btrim(COALESCE(company, '')) = '' THEN
    RAISE EXCEPTION 'O nome digitado não confere com "%".', company USING ERRCODE = 'P0001';
  END IF;
  SELECT GREATEST(next_due_date, test_until) INTO v_due FROM public.saas_accounts WHERE master_id = m;
  v_until := CASE WHEN v_due IS NOT NULL AND v_due > public.f5_saas_today()
                  THEN (v_due::timestamp + interval '1 day') AT TIME ZONE 'America/Sao_Paulo' ELSE now() END;
  INSERT INTO public.saas_deletion_requests (master_id, company_name, requested_by, access_until, scheduled_for)
  VALUES (m, company, me, v_until, v_until + interval '30 days')
  ON CONFLICT (master_id) WHERE status IN ('pending', 'running') DO NOTHING;
  RETURN public.account_deletion_status();
END $$;

-- Reativar: o dono (mesmo com a conta encerrada) ou a Gestão desfaz o pedido enquanto não foi executado
CREATE OR REPLACE FUNCTION public.platform_reactivate_account(p_master uuid) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  PERFORM public.f5_require_platform_admin();
  UPDATE public.saas_deletion_requests SET status = 'cancelled' WHERE master_id = p_master AND status = 'pending';
END $$;
REVOKE ALL ON FUNCTION public.platform_reactivate_account(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.platform_reactivate_account(uuid) TO authenticated;

-- Assinatura vista pelo dono: plano, vencimento, último pagamento e histórico (só da própria conta)
CREATE OR REPLACE FUNCTION public.my_billing_overview() RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE m uuid := public.f5_current_master_id();
BEGIN
  IF m IS NULL OR public.f5_current_collaborator_id() IS DISTINCT FROM m THEN RAISE EXCEPTION 'Só o responsável principal vê a assinatura.' USING ERRCODE = '42501'; END IF;
  RETURN jsonb_build_object(
    'account', (SELECT jsonb_build_object('status', a.status, 'cycle', a.cycle, 'amount', a.amount, 'next_due_date', a.next_due_date,
                  'plan_name', p.name, 'test_until', a.test_until)
                FROM public.saas_accounts a LEFT JOIN public.saas_plans p ON p.id = a.plan_id WHERE a.master_id = m),
    'billing', public.f5_billing_state(m),
    'last_payment', (SELECT jsonb_build_object('amount', amount, 'paid_at', paid_at, 'method', method)
                     FROM public.saas_payments WHERE master_id = m ORDER BY paid_at DESC, created_at DESC LIMIT 1),
    'payments', COALESCE((SELECT jsonb_agg(jsonb_build_object('id', id, 'amount', amount, 'paid_at', paid_at, 'method', method) ORDER BY paid_at DESC, created_at DESC)
                          FROM (SELECT * FROM public.saas_payments WHERE master_id = m ORDER BY paid_at DESC, created_at DESC LIMIT 36) x), '[]'::jsonb),
    'charges', COALESCE((SELECT jsonb_agg(jsonb_build_object('id', id, 'due_date', due_date, 'amount', amount, 'status', status, 'paid_at', paid_at) ORDER BY due_date DESC)
                         FROM (SELECT * FROM public.saas_charges WHERE master_id = m AND status <> 'canceled' ORDER BY due_date DESC LIMIT 36) y), '[]'::jsonb),
    'support', (SELECT jsonb_build_object('whatsapp', support_whatsapp, 'url', support_url, 'email', contact_email) FROM public.saas_legal_settings WHERE id = 1)
  );
END $$;
REVOKE ALL ON FUNCTION public.my_billing_overview() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.my_billing_overview() TO authenticated;

-- Estado simples para qualquer membro: o aviso do topo e a tela de conta encerrada precisam dele, e o contato de suporte também
CREATE OR REPLACE FUNCTION public.my_support_contact() RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT jsonb_build_object('whatsapp', support_whatsapp, 'url', support_url, 'email', contact_email) FROM public.saas_legal_settings WHERE id = 1
$$;
REVOKE ALL ON FUNCTION public.my_support_contact() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.my_support_contact() TO authenticated;

-- =================== 20270109110000_upgrade_aceite_legal_e_auditoria.sql ===================
-- Página de upgrade (planos visíveis), aceite versionado dos termos e registro de ações da Gestão. Idempotente e aditiva.

-- 1) Planos que a conta pode contratar (preço e limites públicos; nada de outras contas)
CREATE OR REPLACE FUNCTION public.my_upgrade_options() RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE m uuid := public.f5_current_master_id();
BEGIN
  IF m IS NULL THEN RAISE EXCEPTION 'Sem permissão.' USING ERRCODE = '42501'; END IF;
  RETURN jsonb_build_object(
    'current_plan_id', (SELECT plan_id FROM public.saas_accounts WHERE master_id = m),
    'plans', COALESCE((SELECT jsonb_agg(jsonb_build_object('id', p.id, 'code', p.code, 'name', p.name, 'price_monthly', p.price_monthly,
                'limits', COALESCE(p.features -> 'limits', '{}'::jsonb), 'modules', COALESCE(p.features -> 'modules', '{}'::jsonb)) ORDER BY p.price_monthly)
              FROM public.saas_plans p WHERE p.active), '[]'::jsonb),
    'support', public.my_support_contact());
END $$;
REVOKE ALL ON FUNCTION public.my_upgrade_options() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.my_upgrade_options() TO authenticated;

-- 2) Aceite dos termos: uma linha por pessoa e versão do pacote jurídico
CREATE TABLE IF NOT EXISTS public.legal_acceptances (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL,
  master_id uuid,
  version text NOT NULL,
  accepted_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (user_id, version)
);
ALTER TABLE public.legal_acceptances ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.legal_acceptances FROM anon, authenticated;

CREATE OR REPLACE FUNCTION public.my_legal_state(p_version text) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS (SELECT 1 FROM public.legal_acceptances WHERE user_id = auth.uid() AND version = left(p_version, 40))
$$;
CREATE OR REPLACE FUNCTION public.legal_accept(p_version text) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF auth.uid() IS NULL OR btrim(COALESCE(p_version, '')) = '' THEN RAISE EXCEPTION 'Sem permissão.' USING ERRCODE = '42501'; END IF;
  INSERT INTO public.legal_acceptances (user_id, master_id, version) VALUES (auth.uid(), public.f5_current_master_id(), left(p_version, 40))
  ON CONFLICT (user_id, version) DO NOTHING;
END $$;
REVOKE ALL ON FUNCTION public.my_legal_state(text), public.legal_accept(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.my_legal_state(text), public.legal_accept(text) TO authenticated;

-- A Gestão vê quem aceitou o quê
CREATE OR REPLACE FUNCTION public.platform_legal_acceptances(p_master uuid) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
BEGIN
  PERFORM public.f5_require_platform_admin();
  RETURN COALESCE((SELECT jsonb_agg(jsonb_build_object('user_id', l.user_id, 'email', c.email, 'version', l.version, 'accepted_at', l.accepted_at) ORDER BY l.accepted_at DESC)
                   FROM public.legal_acceptances l LEFT JOIN public.collaborators c ON c.id = l.user_id WHERE l.master_id = p_master), '[]'::jsonb);
END $$;
REVOKE ALL ON FUNCTION public.platform_legal_acceptances(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.platform_legal_acceptances(uuid) TO authenticated;

-- 3) Registro das ações da Gestão sobre contas (plano, cobrança, pagamento, privar, exclusão, usuário ativo/inativo)
CREATE TABLE IF NOT EXISTS public.platform_audit_log (
  id bigserial PRIMARY KEY,
  at timestamptz NOT NULL DEFAULT now(),
  actor_id uuid,
  actor_email text,
  table_name text NOT NULL,
  op text NOT NULL,
  master_id uuid,
  row_id text,
  changes jsonb
);
CREATE INDEX IF NOT EXISTS platform_audit_master_idx ON public.platform_audit_log (master_id, at DESC);
ALTER TABLE public.platform_audit_log ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.platform_audit_log FROM anon, authenticated;

CREATE OR REPLACE FUNCTION public.f5_audit_trigger() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE n jsonb; o jsonb; v_master text; diff jsonb := '{}'::jsonb; k text;
BEGIN
  IF auth.uid() IS NULL THEN RETURN COALESCE(NEW, OLD); END IF;  -- só ações feitas por pessoas logadas
  n := CASE WHEN TG_OP <> 'DELETE' THEN to_jsonb(NEW) END;
  o := CASE WHEN TG_OP <> 'INSERT' THEN to_jsonb(OLD) END;
  v_master := COALESCE((COALESCE(n, o)) ->> TG_ARGV[0], (COALESCE(n, o)) ->> 'id');
  IF TG_OP = 'UPDATE' THEN
    FOR k IN SELECT jsonb_object_keys(n) LOOP
      IF k NOT IN ('updated_at', 'last_seen_at', 'last_seen') AND n -> k IS DISTINCT FROM o -> k THEN diff := diff || jsonb_build_object(k, jsonb_build_object('de', o -> k, 'para', n -> k)); END IF;
    END LOOP;
    IF diff = '{}'::jsonb THEN RETURN NEW; END IF;
  ELSE
    diff := COALESCE(n, o) - 'features' - 'notes';
  END IF;
  INSERT INTO public.platform_audit_log (actor_id, actor_email, table_name, op, master_id, row_id, changes)
  VALUES (auth.uid(), (SELECT email FROM public.collaborators WHERE id = auth.uid() LIMIT 1), TG_TABLE_NAME, TG_OP,
          NULLIF(v_master, '')::uuid, COALESCE((COALESCE(n, o)) ->> 'id', v_master), diff);
  RETURN COALESCE(NEW, OLD);
END $$;
REVOKE ALL ON FUNCTION public.f5_audit_trigger() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS zz_audit ON public.saas_accounts;
CREATE TRIGGER zz_audit AFTER INSERT OR UPDATE OR DELETE ON public.saas_accounts FOR EACH ROW EXECUTE FUNCTION public.f5_audit_trigger('master_id');
DROP TRIGGER IF EXISTS zz_audit ON public.saas_payments;
CREATE TRIGGER zz_audit AFTER INSERT OR UPDATE OR DELETE ON public.saas_payments FOR EACH ROW EXECUTE FUNCTION public.f5_audit_trigger('master_id');
DROP TRIGGER IF EXISTS zz_audit ON public.saas_charges;
CREATE TRIGGER zz_audit AFTER INSERT OR UPDATE OR DELETE ON public.saas_charges FOR EACH ROW EXECUTE FUNCTION public.f5_audit_trigger('master_id');
DROP TRIGGER IF EXISTS zz_audit ON public.saas_deletion_requests;
CREATE TRIGGER zz_audit AFTER INSERT OR UPDATE ON public.saas_deletion_requests FOR EACH ROW EXECUTE FUNCTION public.f5_audit_trigger('master_id');
DROP TRIGGER IF EXISTS zz_audit ON public.spaces;
CREATE TRIGGER zz_audit AFTER UPDATE ON public.spaces FOR EACH ROW EXECUTE FUNCTION public.f5_audit_trigger('id');
DROP TRIGGER IF EXISTS zz_audit ON public.collaborators;
CREATE TRIGGER zz_audit AFTER UPDATE OF active ON public.collaborators FOR EACH ROW EXECUTE FUNCTION public.f5_audit_trigger('master_id');

CREATE OR REPLACE FUNCTION public.platform_audit_list(p_master uuid DEFAULT NULL, p_limit int DEFAULT 100) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
BEGIN
  PERFORM public.f5_require_platform_admin();
  RETURN COALESCE((SELECT jsonb_agg(to_jsonb(x) ORDER BY x.at DESC) FROM (
    SELECT id, at, actor_email, table_name, op, master_id, row_id, changes FROM public.platform_audit_log
    WHERE p_master IS NULL OR master_id = p_master ORDER BY at DESC LIMIT LEAST(GREATEST(COALESCE(p_limit, 100), 1), 500)) x), '[]'::jsonb);
END $$;
REVOKE ALL ON FUNCTION public.platform_audit_list(uuid, int) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.platform_audit_list(uuid, int) TO authenticated;

-- =================== 20270109120000_primeiros_passos_e_feedback.sql ===================
-- Primeiros passos do dono (contagens da própria conta) e caixa de feedback do beta. Idempotente e aditiva.

CREATE OR REPLACE FUNCTION public.my_first_steps() RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE m uuid := public.f5_current_master_id();
BEGIN
  IF m IS NULL OR public.f5_current_collaborator_id() IS DISTINCT FROM m OR public.f5_is_platform_admin() THEN RETURN NULL; END IF;
  RETURN jsonb_build_object(
    'venues', (SELECT count(*) FROM public.venues WHERE master_id = m),
    'whatsapp', (SELECT count(*) FROM public.sources WHERE master_id = m AND status = 'active'),
    'funnels', (SELECT count(*) FROM public.commercial_funnels WHERE master_id = m),
    'team', (SELECT count(*) FROM public.collaborators WHERE master_id = m AND COALESCE(active, true) AND NOT COALESCE(is_agent, false)),
    'agents', (SELECT count(*) FROM public.collaborators WHERE master_id = m AND COALESCE(is_agent, false)),
    'leads', (SELECT count(*) FROM public.leads WHERE master_id = m));
END $$;
REVOKE ALL ON FUNCTION public.my_first_steps() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.my_first_steps() TO authenticated;

-- Feedback do beta: qualquer membro envia; a Gestão lê tudo. Escopo por conta (master_id).
CREATE TABLE IF NOT EXISTS public.beta_feedback (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  master_id uuid NOT NULL,
  user_id uuid NOT NULL,
  kind text NOT NULL DEFAULT 'idea' CHECK (kind IN ('bug', 'idea', 'praise', 'question')),
  message text NOT NULL CHECK (length(message) BETWEEN 3 AND 2000),
  page text,
  status text NOT NULL DEFAULT 'new' CHECK (status IN ('new', 'seen', 'done')),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS beta_feedback_master_idx ON public.beta_feedback (master_id, created_at DESC);
ALTER TABLE public.beta_feedback ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.beta_feedback FROM anon, authenticated;

CREATE OR REPLACE FUNCTION public.beta_feedback_send(p_kind text, p_message text, p_page text DEFAULT NULL) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE m uuid := public.f5_current_master_id();
BEGIN
  IF auth.uid() IS NULL OR m IS NULL THEN RAISE EXCEPTION 'Sem permissão.' USING ERRCODE = '42501'; END IF;
  IF (SELECT count(*) FROM public.beta_feedback WHERE user_id = auth.uid() AND created_at > now() - interval '1 hour') >= 20 THEN
    RAISE EXCEPTION 'Muitos envios seguidos. Tente de novo mais tarde.';
  END IF;
  INSERT INTO public.beta_feedback (master_id, user_id, kind, message, page)
  VALUES (m, auth.uid(), CASE WHEN p_kind IN ('bug', 'idea', 'praise', 'question') THEN p_kind ELSE 'idea' END, left(btrim(p_message), 2000), left(p_page, 120));
END $$;

CREATE OR REPLACE FUNCTION public.platform_beta_feedback(p_limit int DEFAULT 200) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
BEGIN
  PERFORM public.f5_require_platform_admin();
  RETURN COALESCE((SELECT jsonb_agg(to_jsonb(x) ORDER BY x.created_at DESC) FROM (
    SELECT f.id, f.kind, f.message, f.page, f.status, f.created_at, f.master_id, COALESCE(a.company_name, s.name) AS account, c.email AS email
    FROM public.beta_feedback f
    LEFT JOIN public.saas_accounts a ON a.master_id = f.master_id
    LEFT JOIN public.spaces s ON s.id = f.master_id
    LEFT JOIN public.collaborators c ON c.id = f.user_id
    ORDER BY f.created_at DESC LIMIT LEAST(GREATEST(COALESCE(p_limit, 200), 1), 500)) x), '[]'::jsonb);
END $$;

CREATE OR REPLACE FUNCTION public.platform_beta_feedback_set(p_id uuid, p_status text) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  PERFORM public.f5_require_platform_admin();
  UPDATE public.beta_feedback SET status = CASE WHEN p_status IN ('new', 'seen', 'done') THEN p_status ELSE status END WHERE id = p_id;
END $$;
REVOKE ALL ON FUNCTION public.beta_feedback_send(text, text, text), public.platform_beta_feedback(int), public.platform_beta_feedback_set(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.beta_feedback_send(text, text, text), public.platform_beta_feedback(int), public.platform_beta_feedback_set(uuid, text) TO authenticated;

-- =================== 20270109130000_avisos_de_cobranca_por_email.sql ===================
-- Avisos por e-mail: vencimento próximo, atraso, modo somente leitura, conta encerrando e exclusão próxima.
-- Uma linha por conta, tipo e referência: o mesmo aviso nunca sai duas vezes. Só o servidor (service role) lê e grava.
CREATE TABLE IF NOT EXISTS public.billing_notices (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  master_id uuid NOT NULL,
  kind text NOT NULL,
  ref text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  sent_at timestamptz,
  UNIQUE (master_id, kind, ref)
);
ALTER TABLE public.billing_notices ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.billing_notices FROM anon, authenticated;

CREATE OR REPLACE FUNCTION public.f5_billing_notices_collect() RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE today date := public.f5_saas_today();
BEGIN
  INSERT INTO public.billing_notices (master_id, kind, ref)
  SELECT c.master_id, CASE WHEN c.due_date = today + 3 THEN 'due_soon' WHEN c.due_date = today - 1 THEN 'overdue' ELSE 'readonly' END, c.id::text
  FROM public.saas_charges c JOIN public.saas_accounts a ON a.master_id = c.master_id
  WHERE c.status = 'open' AND a.status <> 'canceled' AND c.due_date IN (today + 3, today - 1, today - 7)
  ON CONFLICT DO NOTHING;
  INSERT INTO public.billing_notices (master_id, kind, ref)
  SELECT d.master_id, k.kind, d.id::text
  FROM public.saas_deletion_requests d
  CROSS JOIN LATERAL (VALUES
    (CASE WHEN d.access_until::date = (now() + interval '3 days')::date THEN 'closing_soon' END),
    (CASE WHEN d.access_until::date = now()::date THEN 'closed' END),
    (CASE WHEN d.scheduled_for::date = (now() + interval '7 days')::date THEN 'delete_7d' END),
    (CASE WHEN d.scheduled_for::date = (now() + interval '1 day')::date THEN 'delete_1d' END)) k(kind)
  WHERE d.status = 'pending' AND k.kind IS NOT NULL
  ON CONFLICT DO NOTHING;
  RETURN COALESCE((SELECT jsonb_agg(jsonb_build_object('id', n.id, 'kind', n.kind, 'email', o.email, 'name', COALESCE(a.company_name, o.name),
      'due_date', (SELECT due_date FROM public.saas_charges WHERE id::text = n.ref LIMIT 1),
      'amount', (SELECT amount FROM public.saas_charges WHERE id::text = n.ref LIMIT 1),
      'access_until', (SELECT access_until FROM public.saas_deletion_requests WHERE id::text = n.ref LIMIT 1),
      'delete_on', (SELECT scheduled_for FROM public.saas_deletion_requests WHERE id::text = n.ref LIMIT 1)))
    FROM public.billing_notices n JOIN public.collaborators o ON o.id = n.master_id LEFT JOIN public.saas_accounts a ON a.master_id = n.master_id
    WHERE n.sent_at IS NULL AND n.created_at > now() - interval '3 days'), '[]'::jsonb);
END $$;
CREATE OR REPLACE FUNCTION public.f5_billing_notice_sent(p_id uuid) RETURNS void
LANGUAGE sql SECURITY DEFINER SET search_path = public AS $$ UPDATE public.billing_notices SET sent_at = now() WHERE id = p_id $$;
REVOKE ALL ON FUNCTION public.f5_billing_notices_collect(), public.f5_billing_notice_sent(uuid) FROM PUBLIC, anon, authenticated;

-- WhatsApp de suporte (mesmo número do Fiore); pode ser trocado em Central > Privacidade
UPDATE public.saas_legal_settings SET support_whatsapp = COALESCE(support_whatsapp, '5521997006264') WHERE id = 1;

-- Extras do Marketplace nascem DESLIGADOS na produção (os preços de partida são fictícios).
-- Ajuste preço e texto em Central > Marketplace e ligue cada um quando estiver pronto.
UPDATE public.marketplace_items SET active = false WHERE id IN ('extra-whatsapp', 'extra-ligacao', 'extra-usuario', 'extra-espaco');
