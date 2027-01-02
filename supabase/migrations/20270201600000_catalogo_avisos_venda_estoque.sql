-- Fase 2 e 3 do catálogo: aviso aos avatares, item escolhido no lead/proposta e estoque ligado à venda.

ALTER TABLE public.product_items
  ADD COLUMN IF NOT EXISTS notify_pending  BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS notify_attempts INTEGER NOT NULL DEFAULT 0;
CREATE INDEX IF NOT EXISTS product_items_notify_idx ON public.product_items (updated_at) WHERE notify_pending;

-- O que cada avatar já sabe de cada item (só o servidor lê e grava).
CREATE TABLE IF NOT EXISTS public.product_notices (
  item_id      UUID NOT NULL REFERENCES public.product_items(id) ON DELETE CASCADE,
  agent_id     UUID NOT NULL,
  master_id    UUID NOT NULL,
  version      INTEGER NOT NULL,
  published    BOOLEAN NOT NULL DEFAULT false,
  available    BOOLEAN NOT NULL DEFAULT true,
  delivered_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (item_id, agent_id)
);
ALTER TABLE public.product_notices ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.product_notices FROM anon, authenticated;

-- Marca o aviso: item novo, versão nova, ou produto que esgotou/voltou.
CREATE OR REPLACE FUNCTION public.trg_product_items_notify() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'INSERT' OR NEW.version <> OLD.version OR (NEW.kind = 'produto' AND (NEW.stock_qty > 0) <> (OLD.stock_qty > 0)) THEN
    NEW.notify_pending := true;
    NEW.notify_attempts := 0;
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS product_items_notify ON public.product_items;
CREATE TRIGGER product_items_notify BEFORE INSERT OR UPDATE ON public.product_items
  FOR EACH ROW EXECUTE FUNCTION public.trg_product_items_notify();

ALTER TABLE public.leads
  ADD COLUMN IF NOT EXISTS product_item_id UUID REFERENCES public.product_items(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS product_qty     INTEGER;
ALTER TABLE public.proposals
  ADD COLUMN IF NOT EXISTS product_item_id UUID REFERENCES public.product_items(id) ON DELETE SET NULL;
ALTER TABLE public.product_stock_movements ADD COLUMN IF NOT EXISTS sale_ref TEXT;
CREATE INDEX IF NOT EXISTS product_stock_movements_sale_idx ON public.product_stock_movements (sale_ref);

-- Deixa o estoque de uma venda (sale_ref) igual a "p_qty vendidas do p_item". Chamar de novo não muda nada.
CREATE OR REPLACE FUNCTION public.f5_stock_sync(p_master uuid, p_ref text, p_item uuid, p_qty integer, p_lead uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE r record; v_sold integer; v_diff integer;
BEGIN
  -- trocou de item: devolve o que a venda tinha baixado dos outros
  FOR r IN SELECT item_id, -sum(quantity)::int AS sold FROM public.product_stock_movements
            WHERE master_id = p_master AND sale_ref = p_ref AND item_id IS DISTINCT FROM p_item GROUP BY item_id HAVING sum(quantity) <> 0 LOOP
    INSERT INTO public.product_stock_movements (master_id, item_id, quantity, reason, lead_id, sale_ref) VALUES (p_master, r.item_id, r.sold, 'estorno', p_lead, p_ref);
    UPDATE public.product_items SET stock_qty = stock_qty + r.sold WHERE id = r.item_id AND master_id = p_master;
  END LOOP;

  IF p_item IS NULL OR NOT EXISTS (SELECT 1 FROM public.product_items WHERE id = p_item AND master_id = p_master AND kind = 'produto') THEN RETURN; END IF;
  SELECT COALESCE(-sum(quantity), 0)::int INTO v_sold FROM public.product_stock_movements WHERE master_id = p_master AND sale_ref = p_ref AND item_id = p_item;
  v_diff := GREATEST(COALESCE(p_qty, 0), 0) - v_sold;
  IF v_diff = 0 THEN RETURN; END IF;
  INSERT INTO public.product_stock_movements (master_id, item_id, quantity, reason, lead_id, sale_ref)
  VALUES (p_master, p_item, -v_diff, CASE WHEN v_diff > 0 THEN 'venda' ELSE 'estorno' END, p_lead, p_ref);
  UPDATE public.product_items SET stock_qty = stock_qty - v_diff WHERE id = p_item AND master_id = p_master;
END $$;
REVOKE ALL ON FUNCTION public.f5_stock_sync(uuid, text, uuid, integer, uuid) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.f5_stage_is_won(p_funnel uuid, p_stage text)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT COALESCE(p_stage, '') IN ('deal_closed', 'contract_signed', 'contrato_fechado', 'ganho')
      OR EXISTS (SELECT 1 FROM public.commercial_funnels f,
                        jsonb_array_elements(CASE WHEN jsonb_typeof(to_jsonb(f.stages)) = 'array' THEN to_jsonb(f.stages) ELSE '[]'::jsonb END) s
                  WHERE f.id = p_funnel AND s->>'id' = p_stage AND s->>'isWon' = 'true')
$$;

-- Venda do comercial. Nunca impede a gravação do lead.
CREATE OR REPLACE FUNCTION public.trg_leads_stock() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NEW.product_item_id IS NULL AND (TG_OP = 'INSERT' OR OLD.product_item_id IS NULL) THEN RETURN NEW; END IF;
  BEGIN
    PERFORM public.f5_stock_sync(NEW.master_id, 'lead:' || NEW.id, NEW.product_item_id,
      CASE WHEN public.f5_stage_is_won(NEW.funnel_id, NEW.stage) THEN COALESCE(NEW.product_qty, 1) ELSE 0 END, NEW.id);
  EXCEPTION WHEN OTHERS THEN RAISE WARNING 'estoque do lead %: %', NEW.id, SQLERRM;
  END;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS leads_stock ON public.leads;
CREATE TRIGGER leads_stock AFTER INSERT OR UPDATE OF stage, funnel_id, product_item_id, product_qty ON public.leads
  FOR EACH ROW EXECUTE FUNCTION public.trg_leads_stock();

-- Vendas adicionais do pós-venda (clients.upsell_sales). Nunca impede a gravação do cliente.
CREATE OR REPLACE FUNCTION public.trg_clients_upsell_stock() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE s jsonb; old_list jsonb; new_list jsonb;
BEGIN
  BEGIN
    new_list := CASE WHEN jsonb_typeof(to_jsonb(NEW.upsell_sales)) = 'array' THEN to_jsonb(NEW.upsell_sales) ELSE '[]'::jsonb END;
    old_list := CASE WHEN TG_OP = 'UPDATE' AND jsonb_typeof(to_jsonb(OLD.upsell_sales)) = 'array' THEN to_jsonb(OLD.upsell_sales) ELSE '[]'::jsonb END;
    IF new_list = old_list THEN RETURN NEW; END IF;
    -- venda removida: devolve
    FOR s IN SELECT e FROM jsonb_array_elements(old_list) e WHERE e ? 'productItemId'
              AND NOT EXISTS (SELECT 1 FROM jsonb_array_elements(new_list) n WHERE n->>'id' = e->>'id') LOOP
      PERFORM public.f5_stock_sync(NEW.master_id, 'upsell:' || (s->>'id'), NULL, 0, NULL);
    END LOOP;
    FOR s IN SELECT e FROM jsonb_array_elements(new_list) e WHERE COALESCE(e->>'productItemId', '') ~ '^[0-9a-f-]{36}$' LOOP
      PERFORM public.f5_stock_sync(NEW.master_id, 'upsell:' || (s->>'id'), (s->>'productItemId')::uuid,
        COALESCE(NULLIF(s->>'quantity', '')::int, 1), NULL);
    END LOOP;
  EXCEPTION WHEN OTHERS THEN RAISE WARNING 'estoque do cliente %: %', NEW.id, SQLERRM;
  END;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS clients_upsell_stock ON public.clients;
CREATE TRIGGER clients_upsell_stock AFTER INSERT OR UPDATE OF upsell_sales ON public.clients
  FOR EACH ROW EXECUTE FUNCTION public.trg_clients_upsell_stock();
