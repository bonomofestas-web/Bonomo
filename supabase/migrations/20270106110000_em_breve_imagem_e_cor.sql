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
