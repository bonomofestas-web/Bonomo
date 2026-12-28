-- Marca própria do workspace: endereço empresa.app.sistemaf5.com.br, logo, cor e fotos da tela de login.
-- Leitura pública só pelo endereço, só de marca ligada e só de campos que aparecem na tela. Idempotente.
CREATE TABLE IF NOT EXISTS public.space_branding (
  master_id    uuid PRIMARY KEY REFERENCES public.spaces(id) ON DELETE CASCADE,
  enabled      boolean NOT NULL DEFAULT false,
  slug         text UNIQUE CHECK (slug ~ '^[a-z0-9]([a-z0-9-]{1,38})[a-z0-9]$'),
  logo_mode    text NOT NULL DEFAULT 'venues' CHECK (logo_mode IN ('custom', 'venues')),
  logo_url     text CHECK (logo_url IS NULL OR logo_url ~* '^https://'),
  accent_color text CHECK (accent_color IS NULL OR accent_color ~* '^#[0-9a-f]{6}$'),
  headline     text CHECK (headline IS NULL OR char_length(headline) <= 90),
  images       text[] NOT NULL DEFAULT '{}' CHECK (cardinality(images) <= 8),
  updated_at   timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.space_branding ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.space_branding FROM anon, authenticated;

-- O plano (ou a Gestão) libera o recurso
CREATE OR REPLACE FUNCTION public.f5_branding_allowed(p_master uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT COALESCE(public.f5_entitlements(p_master) -> 'modules' ->> 'marca_propria' = 'true', false)
$$;
REVOKE ALL ON FUNCTION public.f5_branding_allowed(uuid) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.f5_branding_json(p_master uuid) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT jsonb_build_object(
    'enabled', COALESCE(b.enabled, false), 'slug', b.slug, 'logo_mode', COALESCE(b.logo_mode, 'venues'),
    'logo_url', b.logo_url, 'accent_color', b.accent_color, 'headline', b.headline,
    'images', COALESCE(to_jsonb(b.images), '[]'::jsonb),
    'name', s.name,
    'venues', COALESCE((SELECT jsonb_agg(jsonb_build_object('name', v.name, 'logo_url', v.logo_url, 'logo_background', v.logo_background) ORDER BY v.created_at)
                          FROM public.venues v WHERE v.master_id = p_master), '[]'::jsonb))
  FROM public.spaces s LEFT JOIN public.space_branding b ON b.master_id = s.id
  WHERE s.id = p_master
$$;
REVOKE ALL ON FUNCTION public.f5_branding_json(uuid) FROM PUBLIC, anon, authenticated;

-- Tela de login (sem login): só pelo endereço
CREATE OR REPLACE FUNCTION public.f5_login_brand(p_slug text) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT public.f5_branding_json(b.master_id)
  FROM public.space_branding b
  WHERE b.slug = lower(btrim(p_slug)) AND b.enabled AND public.f5_branding_allowed(b.master_id)
$$;
REVOKE ALL ON FUNCTION public.f5_login_brand(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.f5_login_brand(text) TO anon, authenticated;

-- Quem está no workspace aberto
CREATE OR REPLACE FUNCTION public.f5_my_branding() RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT public.f5_branding_json(public.f5_current_master_id())
         || jsonb_build_object('allowed', public.f5_branding_allowed(public.f5_current_master_id()),
                               'can_edit', public.f5_i_own_space(public.f5_current_master_id()))
  WHERE public.f5_current_master_id() IS NOT NULL
$$;
REVOKE ALL ON FUNCTION public.f5_my_branding() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.f5_my_branding() TO authenticated;

CREATE OR REPLACE FUNCTION public.f5_save_branding(p jsonb) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  m uuid := public.f5_current_master_id();
  v_slug text := NULLIF(lower(btrim(COALESCE(p ->> 'slug', ''))), '');
  v_images text[] := ARRAY(SELECT x FROM jsonb_array_elements_text(COALESCE(p -> 'images', '[]'::jsonb)) x WHERE x ~* '^https://');
BEGIN
  IF m IS NULL OR NOT public.f5_i_own_space(m) THEN RAISE EXCEPTION 'Só o responsável principal altera a marca.' USING ERRCODE = '42501'; END IF;
  IF NOT public.f5_branding_allowed(m) THEN RAISE EXCEPTION 'A marca própria não faz parte do seu plano.' USING ERRCODE = '42501'; END IF;
  IF v_slug IS NOT NULL AND v_slug !~ '^[a-z0-9]([a-z0-9-]{1,38})[a-z0-9]$' THEN
    RAISE EXCEPTION 'O endereço usa de 3 a 40 letras minúsculas, números ou hífen.';
  END IF;
  IF v_slug IN ('app', 'www', 'api', 'admin', 'site', 'sites', 'mail', 'email', 'suporte', 'ajuda', 'login', 'conta', 'f5', 'f5system', 'sistema', 'sistemaf5', 'gestao', 'demo', 'teste', 'status', 'blog', 'loja') THEN
    RAISE EXCEPTION 'Este endereço é reservado.';
  END IF;
  IF COALESCE((p ->> 'enabled')::boolean, false) AND v_slug IS NULL THEN RAISE EXCEPTION 'Escolha o endereço antes de ligar.'; END IF;
  IF cardinality(v_images) > 8 THEN RAISE EXCEPTION 'São no máximo 8 fotos.'; END IF;
  BEGIN
    INSERT INTO public.space_branding (master_id, enabled, slug, logo_mode, logo_url, accent_color, headline, images, updated_at)
    VALUES (m, COALESCE((p ->> 'enabled')::boolean, false), v_slug, COALESCE(p ->> 'logo_mode', 'venues'),
            NULLIF(p ->> 'logo_url', ''), NULLIF(p ->> 'accent_color', ''), NULLIF(btrim(COALESCE(p ->> 'headline', '')), ''), v_images, now())
    ON CONFLICT (master_id) DO UPDATE SET enabled = EXCLUDED.enabled, slug = EXCLUDED.slug, logo_mode = EXCLUDED.logo_mode,
      logo_url = EXCLUDED.logo_url, accent_color = EXCLUDED.accent_color, headline = EXCLUDED.headline, images = EXCLUDED.images, updated_at = now();
  EXCEPTION WHEN unique_violation THEN
    RAISE EXCEPTION 'Este endereço já está em uso.';
  END;
  RETURN public.f5_my_branding();
END $$;
REVOKE ALL ON FUNCTION public.f5_save_branding(jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.f5_save_branding(jsonb) TO authenticated;
