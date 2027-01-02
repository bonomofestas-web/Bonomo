-- Em quais pipelines do negócio o item está disponível (vazio = todas; subfunil segue o principal).
ALTER TABLE public.product_items ADD COLUMN IF NOT EXISTS funnel_ids UUID[] NOT NULL DEFAULT '{}';

CREATE OR REPLACE FUNCTION public.f5_catalog_save(p_item jsonb, p_files jsonb DEFAULT '[]'::jsonb)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_master uuid := public.f5_current_master_id();
  v_me     uuid := public.f5_current_collaborator_id();
  v_name   text;
  v_id     uuid := NULLIF(p_item->>'id', '')::uuid;
  old      public.product_items%ROWTYPE;
  v_venue  uuid := (p_item->>'venue_id')::uuid;
  v_area   text := p_item->>'area';
BEGIN
  IF v_id IS NOT NULL THEN
    SELECT * INTO old FROM public.product_items WHERE id = v_id AND master_id = v_master FOR UPDATE;
    IF old.id IS NULL OR public.f5_catalog_level(v_master, old.venue_id, old.area) <> 'edit' THEN
      RAISE EXCEPTION 'Sem permissão para editar este item.';
    END IF;
    v_venue := old.venue_id;  -- item não muda de negócio nem de área
    v_area := old.area;
  ELSIF public.f5_catalog_level(v_master, v_venue, v_area) <> 'edit' THEN
    RAISE EXCEPTION 'Sem permissão para cadastrar neste negócio.';
  END IF;

  IF COALESCE(btrim(p_item->>'name'), '') = '' THEN RAISE EXCEPTION 'Informe o nome.'; END IF;
  SELECT name INTO v_name FROM public.collaborators WHERE id = v_me;

  IF v_id IS NULL THEN
    INSERT INTO public.product_items (master_id, venue_id, area, kind, name, created_by, created_by_name, updated_by, updated_by_name)
    VALUES (v_master, v_venue, v_area, COALESCE(p_item->>'kind', 'servico'), btrim(p_item->>'name'), v_me, v_name, v_me, v_name)
    RETURNING id INTO v_id;
  END IF;

  UPDATE public.product_items SET
    kind          = COALESCE(p_item->>'kind', kind),
    name          = btrim(p_item->>'name'),
    category      = NULLIF(btrim(COALESCE(p_item->>'category', '')), ''),
    summary       = NULLIF(btrim(COALESCE(p_item->>'summary', '')), ''),
    description   = NULLIF(btrim(COALESCE(p_item->>'description', '')), ''),
    includes      = ARRAY(SELECT jsonb_array_elements_text(COALESCE(p_item->'includes', '[]'::jsonb))),
    excludes      = ARRAY(SELECT jsonb_array_elements_text(COALESCE(p_item->'excludes', '[]'::jsonb))),
    faq           = COALESCE(p_item->'faq', '[]'::jsonb),
    price_mode    = COALESCE(p_item->>'price_mode', 'fixo'),
    price         = CASE WHEN COALESCE(p_item->>'price_mode', 'fixo') = 'fixo' THEN NULLIF(p_item->>'price', '')::numeric END,
    price_text    = NULLIF(btrim(COALESCE(p_item->>'price_text', '')), ''),
    payment_terms = NULLIF(btrim(COALESCE(p_item->>'payment_terms', '')), ''),
    valid_until   = NULLIF(p_item->>'valid_until', '')::date,
    -- só pipelines do mesmo negócio e área; lista vazia = todas
    funnel_ids    = ARRAY(SELECT f.id FROM public.commercial_funnels f
                           WHERE f.master_id = v_master AND f.venue_id = v_venue AND COALESCE(f.is_post_sale, false) = (v_area = 'pos_venda')
                             AND f.id::text IN (SELECT jsonb_array_elements_text(COALESCE(p_item->'funnel_ids', '[]'::jsonb)))),
    status        = COALESCE(p_item->>'status', status),
    cover_url     = (SELECT f->>'url' FROM jsonb_array_elements(COALESCE(p_files, '[]'::jsonb)) f WHERE f->>'role' = 'capa' LIMIT 1),
    version       = CASE WHEN old.id IS NULL THEN 1 ELSE version + 1 END,
    updated_by    = v_me,
    updated_by_name = v_name,
    updated_at    = now()
  WHERE id = v_id;

  DELETE FROM public.product_item_files WHERE item_id = v_id;
  INSERT INTO public.product_item_files (master_id, item_id, role, title, how_to_use, sendable, url, mime_type, file_name, size_bytes, extracted_text, position)
  SELECT v_master, v_id, f->>'role', NULLIF(f->>'title', ''), NULLIF(f->>'how_to_use', ''), COALESCE((f->>'sendable')::boolean, false),
         f->>'url', f->>'mime_type', f->>'file_name', NULLIF(f->>'size_bytes', '')::bigint, NULLIF(f->>'extracted_text', ''), (n - 1)::int
    FROM jsonb_array_elements(COALESCE(p_files, '[]'::jsonb)) WITH ORDINALITY AS t(f, n)
   WHERE COALESCE(f->>'url', '') LIKE 'http%';

  RETURN v_id;
END $$;
