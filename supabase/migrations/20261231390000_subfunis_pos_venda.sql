-- Subfunil de funil inteiro (pós-venda): sem etapa-mãe. O mesmo contrato entra no principal e em cada subfunil.

CREATE OR REPLACE FUNCTION public.f5_check_subfunnel()
RETURNS TRIGGER LANGUAGE plpgsql SET search_path = public AS $$
DECLARE p public.commercial_funnels%ROWTYPE;
BEGIN
    IF NEW.parent_funnel_id IS NULL THEN
        NEW.parent_stage_id := NULL;
        RETURN NEW;
    END IF;
    SELECT * INTO p FROM commercial_funnels WHERE id = NEW.parent_funnel_id;
    IF p.id IS NULL OR p.id = NEW.id
       OR p.master_id IS DISTINCT FROM NEW.master_id
       OR p.venue_id IS DISTINCT FROM NEW.venue_id
       OR p.parent_funnel_id IS NOT NULL
       OR EXISTS (SELECT 1 FROM commercial_funnels c WHERE c.parent_funnel_id = NEW.id)
       OR (NEW.parent_stage_id IS NULL AND NOT (COALESCE(p.is_post_sale, false) AND COALESCE(NEW.is_post_sale, false)))
       OR (NEW.parent_stage_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM jsonb_array_elements(p.stages) s WHERE s ->> 'id' = NEW.parent_stage_id))
    THEN
        RAISE EXCEPTION 'Subfunil inválido: use um funil principal da mesma unidade.';
    END IF;
    RETURN NEW;
END $$;

-- Só o subfunil de etapa vale como o mesmo funil (busca de conversa); o de funil inteiro tem a própria caixa de entrada.
CREATE OR REPLACE FUNCTION public.f5_funnel_family(p_funnel uuid)
RETURNS uuid[] LANGUAGE sql STABLE SET search_path = public AS $$
    WITH root AS (
        SELECT COALESCE((SELECT parent_funnel_id FROM commercial_funnels WHERE id = p_funnel AND parent_stage_id IS NOT NULL), p_funnel) AS id
    )
    SELECT ARRAY[p_funnel] || COALESCE(array_agg(f.id) FILTER (WHERE f.id <> p_funnel), '{}')
      FROM root r
      LEFT JOIN commercial_funnels f ON f.id = r.id OR (f.parent_funnel_id = r.id AND f.parent_stage_id IS NOT NULL)
$$;

-- Contrato que entra no principal (aprovação, vínculo, importação) entra sozinho em cada subfunil, na primeira etapa.
CREATE OR REPLACE FUNCTION public.f5_place_in_subfunnels()
RETURNS TRIGGER LANGUAGE plpgsql SET search_path = public AS $$
BEGIN
    INSERT INTO contract_funnel_placements (master_id, contract_id, funnel_id, stage_id, status)
    SELECT NEW.master_id, NEW.contract_id, f.id, COALESCE(f.stages -> 0 ->> 'id', 'onboarding'), 'in_progress'
      FROM commercial_funnels f
     WHERE f.parent_funnel_id = NEW.funnel_id AND f.parent_stage_id IS NULL
       AND f.master_id = NEW.master_id AND NOT f.is_hidden
    ON CONFLICT (contract_id, funnel_id) DO NOTHING;
    RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS f5_place_in_subfunnels ON public.contract_funnel_placements;
CREATE TRIGGER f5_place_in_subfunnels
AFTER INSERT ON public.contract_funnel_placements
FOR EACH ROW EXECUTE FUNCTION public.f5_place_in_subfunnels();
