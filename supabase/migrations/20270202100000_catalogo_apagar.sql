-- Quem edita o catálogo pode apagar o item em qualquer situação (antes: só rascunho).
-- Arquivos, movimentos de estoque e avisos saem junto (cascade); leads e propostas mantêm o texto do pacote.
CREATE OR REPLACE FUNCTION public.f5_catalog_delete(p_item uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE old public.product_items%ROWTYPE;
BEGIN
  SELECT * INTO old FROM public.product_items WHERE id = p_item AND master_id = public.f5_current_master_id();
  IF old.id IS NULL OR public.f5_catalog_level(old.master_id, old.venue_id, old.area) <> 'edit' THEN
    RAISE EXCEPTION 'Sem permissão para apagar este item.';
  END IF;
  DELETE FROM public.product_items WHERE id = p_item AND master_id = old.master_id;
END $$;

REVOKE ALL ON FUNCTION public.f5_catalog_delete(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.f5_catalog_delete(uuid) TO authenticated;
