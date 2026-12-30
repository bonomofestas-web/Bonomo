-- Cor de fundo da tela de login do workspace
ALTER TABLE public.space_branding ADD COLUMN IF NOT EXISTS background_color text CHECK (background_color IS NULL OR background_color ~* '^#[0-9a-f]{6}$');

CREATE OR REPLACE FUNCTION public.f5_branding_json(p_master uuid) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT jsonb_build_object(
    'enabled', COALESCE(b.enabled, false), 'slug', b.slug, 'logo_mode', COALESCE(b.logo_mode, 'venues'),
    'logo_url', b.logo_url, 'accent_color', b.accent_color, 'headline', b.headline, 'background_color', b.background_color,
    'images', COALESCE(to_jsonb(b.images), '[]'::jsonb),
    'name', s.name,
    'venues', COALESCE((SELECT jsonb_agg(jsonb_build_object('name', v.name, 'logo_url', v.logo_url, 'logo_background', v.logo_background) ORDER BY v.created_at)
                          FROM public.venues v WHERE v.master_id = p_master), '[]'::jsonb))
  FROM public.spaces s LEFT JOIN public.space_branding b ON b.master_id = s.id
  WHERE s.id = p_master
$$;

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
    INSERT INTO public.space_branding (master_id, enabled, slug, logo_mode, logo_url, accent_color, headline, images, background_color, updated_at)
    VALUES (m, COALESCE((p ->> 'enabled')::boolean, false), v_slug, COALESCE(p ->> 'logo_mode', 'venues'),
            NULLIF(p ->> 'logo_url', ''), NULLIF(p ->> 'accent_color', ''), NULLIF(btrim(COALESCE(p ->> 'headline', '')), ''), v_images, NULLIF(p ->> 'background_color', ''), now())
    ON CONFLICT (master_id) DO UPDATE SET enabled = EXCLUDED.enabled, slug = EXCLUDED.slug, logo_mode = EXCLUDED.logo_mode,
      logo_url = EXCLUDED.logo_url, accent_color = EXCLUDED.accent_color, headline = EXCLUDED.headline, images = EXCLUDED.images, background_color = EXCLUDED.background_color, updated_at = now();
  EXCEPTION WHEN unique_violation THEN
    RAISE EXCEPTION 'Este endereço já está em uso.';
  END;
  RETURN public.f5_my_branding();
END $$;
