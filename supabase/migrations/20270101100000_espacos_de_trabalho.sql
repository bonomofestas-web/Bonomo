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
