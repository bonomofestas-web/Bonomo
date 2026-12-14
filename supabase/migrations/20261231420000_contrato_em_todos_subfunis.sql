-- Contrato com ficha entra no pós-venda na hora (mesmo em aprovação), e daí em todos os subfunis.
-- Só age em funil de pós-venda que tem subfunil de funil inteiro.
CREATE OR REPLACE FUNCTION public.f5_contract_enters_post_sale()
RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
    f public.commercial_funnels%ROWTYPE;
    v_stage text;
    v_card_stage text;
    v_card_funnel text;
BEGIN
    IF NEW.client_id IS NULL OR NEW.approval_status = 'canceled' THEN RETURN NEW; END IF;
    SELECT funnel_id::text, stage INTO v_card_funnel, v_card_stage FROM clients WHERE id = NEW.client_id AND master_id = NEW.master_id;
    SELECT p.* INTO f FROM commercial_funnels p
     WHERE p.master_id = NEW.master_id AND p.venue_id = NEW.venue_id AND p.is_post_sale AND p.parent_funnel_id IS NULL
       AND EXISTS (SELECT 1 FROM commercial_funnels s WHERE s.parent_funnel_id = p.id AND s.parent_stage_id IS NULL AND NOT s.is_hidden)
     ORDER BY (p.id::text = v_card_funnel) DESC NULLS LAST, p.created_at
     LIMIT 1;
    IF f.id IS NULL THEN RETURN NEW; END IF;
    SELECT s ->> 'id' INTO v_stage FROM jsonb_array_elements(f.stages) s WHERE s ->> 'id' = v_card_stage;
    INSERT INTO contract_funnel_placements (master_id, contract_id, funnel_id, stage_id, status)
    VALUES (NEW.master_id, NEW.id, f.id, COALESCE(v_stage, f.stages -> 0 ->> 'id', 'onboarding'), 'in_progress')
    ON CONFLICT (contract_id, funnel_id) DO NOTHING;
    RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.f5_contract_enters_post_sale() FROM PUBLIC, anon;

DROP TRIGGER IF EXISTS f5_contract_enters_post_sale ON public.contracts;
CREATE TRIGGER f5_contract_enters_post_sale
AFTER INSERT OR UPDATE OF client_id ON public.contracts
FOR EACH ROW EXECUTE FUNCTION public.f5_contract_enters_post_sale();
