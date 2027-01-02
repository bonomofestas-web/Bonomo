-- Catálogo de Produtos e Serviços por negócio, em duas áreas (comercial e pós-venda).
-- Leitura por política (master + setor + negócio). Gravação só pelas funções abaixo: um salvamento = uma versão.

CREATE TABLE IF NOT EXISTS public.product_items (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  master_id       UUID NOT NULL,
  venue_id        UUID NOT NULL REFERENCES public.venues(id) ON DELETE CASCADE,
  area            TEXT NOT NULL CHECK (area IN ('comercial', 'pos_venda')),
  kind            TEXT NOT NULL CHECK (kind IN ('servico', 'produto')),
  name            TEXT NOT NULL,
  category        TEXT,
  summary         TEXT,
  description     TEXT,
  includes        TEXT[] NOT NULL DEFAULT '{}',
  excludes        TEXT[] NOT NULL DEFAULT '{}',
  faq             JSONB NOT NULL DEFAULT '[]'::jsonb,
  price_mode      TEXT NOT NULL DEFAULT 'fixo' CHECK (price_mode IN ('fixo', 'variavel')),
  price           NUMERIC(14, 2),
  price_text      TEXT,
  payment_terms   TEXT,
  valid_until     DATE,
  status          TEXT NOT NULL DEFAULT 'rascunho' CHECK (status IN ('rascunho', 'publicado', 'arquivado')),
  stock_qty       INTEGER NOT NULL DEFAULT 0,
  cover_url       TEXT,
  version         INTEGER NOT NULL DEFAULT 1,
  created_by      UUID,
  created_by_name TEXT,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_by      UUID,
  updated_by_name TEXT,
  updated_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS product_items_scope_idx ON public.product_items (master_id, venue_id, area, status);

CREATE TABLE IF NOT EXISTS public.product_item_files (
  id             UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  master_id      UUID NOT NULL,
  item_id        UUID NOT NULL REFERENCES public.product_items(id) ON DELETE CASCADE,
  role           TEXT NOT NULL CHECK (role IN ('capa', 'galeria', 'tabela', 'material')),
  title          TEXT,
  how_to_use     TEXT,
  sendable       BOOLEAN NOT NULL DEFAULT false,
  url            TEXT NOT NULL,
  mime_type      TEXT,
  file_name      TEXT,
  size_bytes     BIGINT,
  extracted_text TEXT,
  position       INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS product_item_files_item_idx ON public.product_item_files (item_id, position);

CREATE TABLE IF NOT EXISTS public.product_stock_movements (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  master_id   UUID NOT NULL,
  item_id     UUID NOT NULL REFERENCES public.product_items(id) ON DELETE CASCADE,
  quantity    INTEGER NOT NULL CHECK (quantity <> 0),
  reason      TEXT NOT NULL CHECK (reason IN ('entrada', 'ajuste', 'venda', 'estorno')),
  note        TEXT,
  lead_id     UUID,
  author_id   UUID,
  author_name TEXT,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS product_stock_movements_item_idx ON public.product_stock_movements (item_id, created_at DESC);

-- 'edit', 'view' ou 'none' para quem está logado, naquele negócio e área. Espelha catalogAccess() da tela.
CREATE OR REPLACE FUNCTION public.f5_catalog_level(p_master uuid, p_venue uuid, p_area text)
RETURNS text LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE
  c        public.collaborators%ROWTYPE;
  perms    text[];
  jobs     text[];
  sects    text[];
  venues_  uuid[];
  v_role   text;
BEGIN
  IF p_master IS NULL OR p_master <> public.f5_current_master_id() THEN RETURN 'none'; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.venues v WHERE v.id = p_venue AND v.master_id = p_master) THEN RETURN 'none'; END IF;
  IF public.f5_i_own_space(p_master) THEN RETURN 'edit'; END IF;

  SELECT * INTO c FROM public.collaborators WHERE id = public.f5_current_collaborator_id();
  IF c.id IS NULL OR NOT COALESCE(c.active, true) OR COALESCE(c.is_agent, false) THEN RETURN 'none'; END IF;

  v_role := lower(COALESCE(c.role, ''));
  SELECT COALESCE(array_agg(x), '{}') INTO perms FROM public.f5_perm_list(c.permissions) x;
  SELECT COALESCE(array_agg(substr(x, 9)), '{}') INTO jobs FROM unnest(perms) x WHERE x LIKE 'jobrole:%';

  IF public.f5_is_top_level(c.role, c.permissions) OR COALESCE(c.is_dev, false)
     OR 'diretoria' = ANY (COALESCE(c.sectors, '{}'::text[])) OR 'marketing_tecnologia:head_growth' = ANY (jobs) THEN
    RETURN 'edit';
  END IF;

  venues_ := COALESCE(c.venue_ids, '{}'::uuid[]) || CASE WHEN c.venue_id IS NULL THEN '{}'::uuid[] ELSE ARRAY[c.venue_id] END;
  IF cardinality(venues_) > 0 AND NOT p_venue = ANY (venues_) THEN RETURN 'none'; END IF;

  IF EXISTS (SELECT 1 FROM unnest(jobs) j WHERE j LIKE 'gerencia:%')
     OR (v_role IN ('admin', 'gerencia') AND cardinality(jobs) = 0)
     OR (p_area || ':gerente') = ANY (jobs) THEN
    RETURN 'edit';
  END IF;

  sects := COALESCE(c.sectors, '{}'::text[])
        || CASE WHEN COALESCE(c.department, '') = '' THEN '{}'::text[] ELSE ARRAY[c.department] END
        || ARRAY(SELECT split_part(j, ':', 1) FROM unnest(jobs) j WHERE split_part(j, ':', 1) NOT IN ('gerencia', 'diretoria'));
  IF cardinality(sects) = 0 THEN
    sects := CASE WHEN v_role = 'admin' THEN ARRAY['gerencia', 'comercial', 'pos_venda']
                  WHEN v_role = 'pos_venda' THEN ARRAY['pos_venda'] ELSE ARRAY['comercial'] END;
  END IF;

  IF 'gerencia' = ANY (sects) OR 'pos_venda' = ANY (sects) THEN RETURN 'view'; END IF;
  IF p_area = 'comercial' AND 'comercial' = ANY (sects) THEN RETURN 'view'; END IF;
  RETURN 'none';
END $$;

ALTER TABLE public.product_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.product_item_files ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.product_stock_movements ENABLE ROW LEVEL SECURITY;

-- Rascunho e arquivado: só quem edita. Publicado: quem consulta também.
DROP POLICY IF EXISTS product_items_read ON public.product_items;
CREATE POLICY product_items_read ON public.product_items FOR SELECT TO authenticated
  USING (master_id = public.f5_current_master_id()
         AND (CASE public.f5_catalog_level(master_id, venue_id, area)
                WHEN 'edit' THEN true WHEN 'view' THEN status = 'publicado' ELSE false END));

DROP POLICY IF EXISTS product_item_files_read ON public.product_item_files;
CREATE POLICY product_item_files_read ON public.product_item_files FOR SELECT TO authenticated
  USING (master_id = public.f5_current_master_id()
         AND EXISTS (SELECT 1 FROM public.product_items i WHERE i.id = item_id));

DROP POLICY IF EXISTS product_stock_movements_read ON public.product_stock_movements;
CREATE POLICY product_stock_movements_read ON public.product_stock_movements FOR SELECT TO authenticated
  USING (master_id = public.f5_current_master_id()
         AND EXISTS (SELECT 1 FROM public.product_items i WHERE i.id = item_id));

-- Cria ou atualiza o item e troca a lista de arquivos numa operação só.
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

-- Só rascunho é apagado de vez; o que já foi publicado é arquivado.
CREATE OR REPLACE FUNCTION public.f5_catalog_delete(p_item uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE old public.product_items%ROWTYPE;
BEGIN
  SELECT * INTO old FROM public.product_items WHERE id = p_item AND master_id = public.f5_current_master_id();
  IF old.id IS NULL OR public.f5_catalog_level(old.master_id, old.venue_id, old.area) <> 'edit' THEN
    RAISE EXCEPTION 'Sem permissão para apagar este item.';
  END IF;
  IF old.status <> 'rascunho' THEN RAISE EXCEPTION 'Só é possível apagar um rascunho. Arquive o item.'; END IF;
  DELETE FROM public.product_items WHERE id = p_item;
END $$;

-- Entrada e ajuste de estoque, com histórico.
CREATE OR REPLACE FUNCTION public.f5_catalog_stock_move(p_item uuid, p_quantity integer, p_reason text, p_note text DEFAULT NULL)
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE old public.product_items%ROWTYPE; v_me uuid := public.f5_current_collaborator_id(); v_qty integer;
BEGIN
  SELECT * INTO old FROM public.product_items WHERE id = p_item AND master_id = public.f5_current_master_id() FOR UPDATE;
  IF old.id IS NULL OR public.f5_catalog_level(old.master_id, old.venue_id, old.area) <> 'edit' THEN
    RAISE EXCEPTION 'Sem permissão para movimentar o estoque.';
  END IF;
  IF old.kind <> 'produto' THEN RAISE EXCEPTION 'Serviço não tem estoque.'; END IF;
  IF p_reason NOT IN ('entrada', 'ajuste') OR COALESCE(p_quantity, 0) = 0 THEN RAISE EXCEPTION 'Movimentação inválida.'; END IF;

  INSERT INTO public.product_stock_movements (master_id, item_id, quantity, reason, note, author_id, author_name)
  VALUES (old.master_id, p_item, p_quantity, p_reason, NULLIF(btrim(COALESCE(p_note, '')), ''), v_me,
          (SELECT name FROM public.collaborators WHERE id = v_me));
  UPDATE public.product_items SET stock_qty = stock_qty + p_quantity WHERE id = p_item RETURNING stock_qty INTO v_qty;
  RETURN v_qty;
END $$;

REVOKE ALL ON FUNCTION public.f5_catalog_save(jsonb, jsonb), public.f5_catalog_delete(uuid), public.f5_catalog_stock_move(uuid, integer, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.f5_catalog_save(jsonb, jsonb), public.f5_catalog_delete(uuid), public.f5_catalog_stock_move(uuid, integer, text, text) TO authenticated;
REVOKE INSERT, UPDATE, DELETE ON public.product_items, public.product_item_files, public.product_stock_movements FROM anon, authenticated;
