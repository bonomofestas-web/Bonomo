-- Sites e landing pages: páginas por negócio, endereço único por empresa e leitura pública só do publicado. Idempotente.

CREATE TABLE IF NOT EXISTS public.landing_pages (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  master_id    uuid NOT NULL REFERENCES public.spaces(id) ON DELETE CASCADE,
  venue_id     uuid NOT NULL REFERENCES public.venues(id) ON DELETE CASCADE,
  name         text NOT NULL CHECK (char_length(name) BETWEEN 1 AND 80),
  path         text NOT NULL DEFAULT '' CHECK (path = '' OR path ~ '^[a-z0-9]([a-z0-9-]{0,58}[a-z0-9])?$'),
  draft        jsonb NOT NULL,
  published    jsonb,
  published_at timestamptz,
  created_at   timestamptz NOT NULL DEFAULT now(),
  updated_at   timestamptz NOT NULL DEFAULT now(),
  UNIQUE (master_id, path),
  CHECK (pg_column_size(draft) < 600000)
);
CREATE INDEX IF NOT EXISTS landing_pages_master_idx ON public.landing_pages (master_id, venue_id);

-- Versões publicadas (histórico) e blocos salvos para reaproveitar
CREATE TABLE IF NOT EXISTS public.landing_versions (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  master_id  uuid NOT NULL REFERENCES public.spaces(id) ON DELETE CASCADE,
  page_id    uuid NOT NULL REFERENCES public.landing_pages(id) ON DELETE CASCADE,
  content    jsonb NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS landing_versions_page_idx ON public.landing_versions (page_id, created_at DESC);
CREATE TABLE IF NOT EXISTS public.landing_blocks (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  master_id  uuid NOT NULL REFERENCES public.spaces(id) ON DELETE CASCADE,
  name       text NOT NULL CHECK (char_length(name) BETWEEN 1 AND 60),
  content    jsonb NOT NULL CHECK (pg_column_size(content) < 200000),
  created_at timestamptz NOT NULL DEFAULT now()
);

-- Quem edita: o responsável principal do workspace ou Master/Administrador dele
CREATE OR REPLACE FUNCTION public.f5_can_edit_sites() RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT public.f5_i_own_space(public.f5_current_master_id()) OR EXISTS (
    SELECT 1 FROM public.collaborators c
    WHERE c.id = public.f5_current_collaborator_id() AND c.role IN ('master', 'admin') AND COALESCE(c.active, true))
$$;
CREATE OR REPLACE FUNCTION public.f5_sites_allowed(p_master uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT COALESCE(public.f5_entitlements(p_master) -> 'modules' ->> 'sites' = 'true', false)
$$;
REVOKE ALL ON FUNCTION public.f5_sites_allowed(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.f5_sites_allowed(uuid) TO authenticated;

ALTER TABLE public.landing_pages ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.landing_versions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.landing_blocks ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.landing_pages, public.landing_versions, public.landing_blocks FROM anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.landing_pages, public.landing_versions, public.landing_blocks TO authenticated;

DROP POLICY IF EXISTS landing_pages_read ON public.landing_pages;
CREATE POLICY landing_pages_read ON public.landing_pages FOR SELECT TO authenticated USING (master_id = public.f5_current_master_id());
DROP POLICY IF EXISTS landing_pages_write ON public.landing_pages;
CREATE POLICY landing_pages_write ON public.landing_pages FOR ALL TO authenticated
  USING (master_id = public.f5_current_master_id() AND public.f5_can_edit_sites())
  WITH CHECK (master_id = public.f5_current_master_id() AND public.f5_can_edit_sites() AND public.f5_sites_allowed(master_id));
DROP POLICY IF EXISTS landing_versions_all ON public.landing_versions;
CREATE POLICY landing_versions_all ON public.landing_versions FOR ALL TO authenticated
  USING (master_id = public.f5_current_master_id() AND public.f5_can_edit_sites())
  WITH CHECK (master_id = public.f5_current_master_id() AND public.f5_can_edit_sites()
              AND EXISTS (SELECT 1 FROM public.landing_pages p WHERE p.id = page_id AND p.master_id = landing_versions.master_id));
DROP POLICY IF EXISTS landing_blocks_all ON public.landing_blocks;
CREATE POLICY landing_blocks_all ON public.landing_blocks FOR ALL TO authenticated
  USING (master_id = public.f5_current_master_id())
  WITH CHECK (master_id = public.f5_current_master_id() AND public.f5_can_edit_sites());

-- O negócio tem que ser do mesmo workspace, e o plano limita páginas por negócio
CREATE OR REPLACE FUNCTION public.trg_landing_pages_guard() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_limit int; v_used int;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.venues v WHERE v.id = NEW.venue_id AND v.master_id = NEW.master_id) THEN
    RAISE EXCEPTION 'Este negócio não é deste workspace.' USING ERRCODE = '42501';
  END IF;
  IF TG_OP = 'INSERT' OR NEW.venue_id <> OLD.venue_id THEN
    v_limit := NULLIF(public.f5_entitlements(NEW.master_id) -> 'limits' ->> 'pages_per_venue', '')::int;
    IF v_limit IS NOT NULL THEN
      PERFORM pg_advisory_xact_lock(hashtext('landing_pages:' || NEW.venue_id::text));
      SELECT count(*) INTO v_used FROM public.landing_pages p WHERE p.venue_id = NEW.venue_id AND p.id <> NEW.id;
      IF v_used >= v_limit THEN RAISE EXCEPTION 'Seu plano permite % página(s) por negócio.', v_limit USING ERRCODE = 'P0001'; END IF;
    END IF;
  END IF;
  NEW.updated_at := now();
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS landing_pages_guard ON public.landing_pages;
CREATE TRIGGER landing_pages_guard BEFORE INSERT OR UPDATE ON public.landing_pages FOR EACH ROW EXECUTE FUNCTION public.trg_landing_pages_guard();

-- Endereço da empresa: um nome só para o site e para o sistema (guardado em space_branding.slug)
CREATE OR REPLACE FUNCTION public.f5_slug_status(p_slug text) RETURNS text
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE v text := lower(btrim(COALESCE(p_slug, '')));
BEGIN
  IF v !~ '^[a-z0-9]([a-z0-9-]{1,38})[a-z0-9]$' THEN RETURN 'invalid'; END IF;
  IF v IN ('app', 'www', 'api', 'admin', 'site', 'sites', 'mail', 'email', 'suporte', 'ajuda', 'login', 'conta', 'f5', 'f5system', 'sistema', 'sistemaf5', 'gestao', 'demo', 'teste', 'status', 'blog', 'loja') THEN RETURN 'reserved'; END IF;
  -- responde só livre ou em uso: nunca de quem é
  IF EXISTS (SELECT 1 FROM public.space_branding b WHERE b.slug = v AND b.master_id IS DISTINCT FROM public.f5_current_master_id()) THEN RETURN 'taken'; END IF;
  RETURN 'free';
END $$;
REVOKE ALL ON FUNCTION public.f5_slug_status(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.f5_slug_status(text) TO authenticated;

CREATE OR REPLACE FUNCTION public.f5_company_slug() RETURNS text
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT slug FROM public.space_branding WHERE master_id = public.f5_current_master_id()
$$;
REVOKE ALL ON FUNCTION public.f5_company_slug() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.f5_company_slug() TO authenticated;

CREATE OR REPLACE FUNCTION public.f5_set_company_slug(p_slug text) RETURNS text
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE m uuid := public.f5_current_master_id(); v text := lower(btrim(COALESCE(p_slug, ''))); st text;
BEGIN
  IF m IS NULL OR NOT public.f5_i_own_space(m) THEN RAISE EXCEPTION 'Só o responsável principal escolhe o endereço.' USING ERRCODE = '42501'; END IF;
  IF NOT (public.f5_sites_allowed(m) OR public.f5_branding_allowed(m)) THEN RAISE EXCEPTION 'O endereço próprio não faz parte do seu plano.' USING ERRCODE = '42501'; END IF;
  st := public.f5_slug_status(v);
  IF st = 'invalid' THEN RAISE EXCEPTION 'O endereço usa de 3 a 40 letras minúsculas, números ou hífen.'; END IF;
  IF st = 'reserved' THEN RAISE EXCEPTION 'Este endereço é reservado.'; END IF;
  IF st = 'taken' THEN RAISE EXCEPTION 'Este endereço já está em uso.'; END IF;
  BEGIN
    INSERT INTO public.space_branding (master_id, slug) VALUES (m, v)
    ON CONFLICT (master_id) DO UPDATE SET slug = EXCLUDED.slug, updated_at = now();
  EXCEPTION WHEN unique_violation THEN RAISE EXCEPTION 'Este endereço já está em uso.';
  END;
  RETURN v;
END $$;
REVOKE ALL ON FUNCTION public.f5_set_company_slug(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.f5_set_company_slug(text) TO authenticated;

-- Página publicada (sem login): só o conteúdo publicado, de conta com o recurso ligado
CREATE OR REPLACE FUNCTION public.f5_public_page(p_slug text, p_path text) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT jsonb_build_object('name', p.name, 'content', p.published)
  FROM public.space_branding b
  JOIN public.landing_pages p ON p.master_id = b.master_id
  WHERE b.slug = lower(btrim(p_slug)) AND p.path = lower(btrim(COALESCE(p_path, '')))
    AND p.published IS NOT NULL AND public.f5_sites_allowed(b.master_id)
$$;
REVOKE ALL ON FUNCTION public.f5_public_page(text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.f5_public_page(text, text) TO anon, authenticated;
