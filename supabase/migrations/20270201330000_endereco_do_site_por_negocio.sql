-- Endereço do site por negócio (nome.sistemaf5.com.br): um nome único em toda a plataforma. Idempotente.

CREATE TABLE IF NOT EXISTS public.landing_sites (
  venue_id   uuid PRIMARY KEY REFERENCES public.venues(id) ON DELETE CASCADE,
  master_id  uuid NOT NULL REFERENCES public.spaces(id) ON DELETE CASCADE,
  slug       text NOT NULL UNIQUE CHECK (slug ~ '^[a-z0-9]([a-z0-9-]{1,38})[a-z0-9]$'),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS landing_sites_master_idx ON public.landing_sites (master_id);
ALTER TABLE public.landing_sites ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.landing_sites FROM anon, authenticated;
GRANT SELECT ON public.landing_sites TO authenticated;
DROP POLICY IF EXISTS landing_sites_read ON public.landing_sites;
CREATE POLICY landing_sites_read ON public.landing_sites FOR SELECT TO authenticated USING (master_id = public.f5_current_master_id());

-- o caminho passa a ser único dentro do negócio, que tem endereço próprio
ALTER TABLE public.landing_pages DROP CONSTRAINT IF EXISTS landing_pages_master_id_path_key;
CREATE UNIQUE INDEX IF NOT EXISTS landing_pages_venue_path_idx ON public.landing_pages (venue_id, path);

-- quem já tinha página no endereço da empresa mantém o endereço no negócio da página inicial
INSERT INTO public.landing_sites (venue_id, master_id, slug)
SELECT DISTINCT ON (b.slug) p.venue_id, p.master_id, b.slug
FROM public.landing_pages p JOIN public.space_branding b ON b.master_id = p.master_id
WHERE b.slug IS NOT NULL
ORDER BY b.slug, (p.path = '') DESC, p.created_at
ON CONFLICT DO NOTHING;

CREATE OR REPLACE FUNCTION public.f5_slug_reserved(v text) RETURNS boolean LANGUAGE sql IMMUTABLE AS $$
  SELECT v IN ('app', 'www', 'api', 'admin', 'site', 'sites', 'mail', 'email', 'suporte', 'ajuda', 'login', 'conta', 'f5', 'f5system', 'sistema', 'sistemaf5', 'gestao', 'demo', 'teste', 'status', 'blog', 'loja')
$$;

-- endereço da tela de login: agora também não pode ser o site de outra conta
CREATE OR REPLACE FUNCTION public.f5_slug_status(p_slug text) RETURNS text
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE v text := lower(btrim(COALESCE(p_slug, ''))); m uuid := public.f5_current_master_id();
BEGIN
  IF v !~ '^[a-z0-9]([a-z0-9-]{1,38})[a-z0-9]$' THEN RETURN 'invalid'; END IF;
  IF public.f5_slug_reserved(v) THEN RETURN 'reserved'; END IF;
  IF EXISTS (SELECT 1 FROM public.space_branding b WHERE b.slug = v AND b.master_id IS DISTINCT FROM m)
     OR EXISTS (SELECT 1 FROM public.landing_sites s WHERE s.slug = v AND s.master_id IS DISTINCT FROM m) THEN RETURN 'taken'; END IF;
  RETURN 'free';
END $$;

CREATE OR REPLACE FUNCTION public.f5_site_slug_status(p_slug text, p_venue uuid) RETURNS text
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE v text := lower(btrim(COALESCE(p_slug, ''))); st text := public.f5_slug_status(p_slug);
BEGIN
  IF st <> 'free' THEN RETURN st; END IF;
  IF EXISTS (SELECT 1 FROM public.landing_sites s WHERE s.slug = v AND s.venue_id IS DISTINCT FROM p_venue) THEN RETURN 'taken'; END IF;
  RETURN 'free';
END $$;
REVOKE ALL ON FUNCTION public.f5_site_slug_status(text, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.f5_site_slug_status(text, uuid) TO authenticated;

-- sugestão livre a partir do nome do negócio
CREATE OR REPLACE FUNCTION public.f5_suggest_site_slug(p_venue uuid) RETURNS text
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE base text; candidate text; i int := 1;
BEGIN
  SELECT translate(lower(v.name), 'áàâãäéèêëíìîïóòôõöúùûüçñ', 'aaaaaeeeeiiiiooooouuuucn') INTO base
  FROM public.venues v WHERE v.id = p_venue AND v.master_id = public.f5_current_master_id();
  IF base IS NULL THEN RETURN NULL; END IF;
  base := btrim(left(btrim(regexp_replace(base, '[^a-z0-9]+', '-', 'g'), '-'), 34), '-');
  IF char_length(base) < 3 THEN base := btrim('site-' || base, '-'); END IF;
  candidate := base;
  WHILE public.f5_site_slug_status(candidate, p_venue) <> 'free' AND i < 50 LOOP
    i := i + 1;
    candidate := base || '-' || i;
  END LOOP;
  RETURN candidate;
END $$;
REVOKE ALL ON FUNCTION public.f5_suggest_site_slug(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.f5_suggest_site_slug(uuid) TO authenticated;

CREATE OR REPLACE FUNCTION public.f5_set_site_slug(p_venue uuid, p_slug text) RETURNS text
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE m uuid := public.f5_current_master_id(); v text := lower(btrim(COALESCE(p_slug, ''))); st text;
BEGIN
  IF m IS NULL OR NOT public.f5_can_edit_sites() OR NOT EXISTS (SELECT 1 FROM public.venues x WHERE x.id = p_venue AND x.master_id = m) THEN
    RAISE EXCEPTION 'Sem permissão para escolher o endereço deste negócio.' USING ERRCODE = '42501';
  END IF;
  IF NOT public.f5_sites_allowed(m) THEN RAISE EXCEPTION 'Site e páginas não faz parte do seu plano.' USING ERRCODE = '42501'; END IF;
  PERFORM pg_advisory_xact_lock(hashtext('f5_slug:' || v));
  st := public.f5_site_slug_status(v, p_venue);
  IF st = 'invalid' THEN RAISE EXCEPTION 'O endereço usa de 3 a 40 letras minúsculas, números ou hífen.'; END IF;
  IF st = 'reserved' THEN RAISE EXCEPTION 'Este endereço é reservado.'; END IF;
  IF st = 'taken' THEN RAISE EXCEPTION 'Este endereço já está em uso.'; END IF;
  BEGIN
    INSERT INTO public.landing_sites (venue_id, master_id, slug) VALUES (p_venue, m, v)
    ON CONFLICT (venue_id) DO UPDATE SET slug = EXCLUDED.slug, updated_at = now();
  EXCEPTION WHEN unique_violation THEN RAISE EXCEPTION 'Este endereço já está em uso.';
  END;
  RETURN v;
END $$;
REVOKE ALL ON FUNCTION public.f5_set_site_slug(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.f5_set_site_slug(uuid, text) TO authenticated;

CREATE OR REPLACE FUNCTION public.f5_public_page(p_slug text, p_path text) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT jsonb_build_object('name', p.name, 'content', p.published)
  FROM public.landing_sites s
  JOIN public.landing_pages p ON p.venue_id = s.venue_id AND p.master_id = s.master_id
  WHERE s.slug = lower(btrim(p_slug)) AND p.path = lower(btrim(COALESCE(p_path, '')))
    AND p.published IS NOT NULL AND public.f5_sites_allowed(s.master_id)
$$;
REVOKE ALL ON FUNCTION public.f5_public_page(text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.f5_public_page(text, text) TO anon, authenticated;
