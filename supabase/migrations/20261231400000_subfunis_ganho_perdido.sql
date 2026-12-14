-- Ganho e perdido de subfunil: ligados (ou não) ao funil principal, por subfunil.
-- duplicate_rule_config: _linkWon (padrão: ligado no comercial, desligado no pós-venda), _linkLost (padrão: ligado).

ALTER TABLE public.contract_funnel_placements ADD COLUMN IF NOT EXISTS stage_before_lost TEXT;

CREATE OR REPLACE FUNCTION public.f5_stage_kind(p_stages jsonb, p_stage text)
RETURNS text LANGUAGE sql IMMUTABLE AS $$
    SELECT CASE
        WHEN p_stage = 'lost' OR COALESCE((SELECT s ->> 'isLoss' FROM jsonb_array_elements(p_stages) s WHERE s ->> 'id' = p_stage LIMIT 1), 'false') = 'true' THEN 'lost'
        WHEN p_stage IN ('completed', 'deal_closed') OR COALESCE((SELECT s ->> 'isWon' FROM jsonb_array_elements(p_stages) s WHERE s ->> 'id' = p_stage LIMIT 1), 'false') = 'true' THEN 'won'
        ELSE 'open' END
$$;

CREATE OR REPLACE FUNCTION public.f5_end_stage(p_stages jsonb, p_kind text)
RETURNS text LANGUAGE sql IMMUTABLE AS $$
    SELECT COALESCE(
        (SELECT s ->> 'id' FROM jsonb_array_elements(p_stages) s WHERE s ->> (CASE p_kind WHEN 'won' THEN 'isWon' ELSE 'isLoss' END) = 'true' LIMIT 1),
        CASE p_kind WHEN 'won' THEN 'completed' ELSE 'lost' END)
$$;

-- Pós-venda: o mesmo contrato no principal e nos subfunis de funil inteiro
CREATE OR REPLACE FUNCTION public.f5_sync_subfunnel_outcome()
RETURNS TRIGGER LANGUAGE plpgsql SET search_path = public AS $$
DECLARE
    src public.commercial_funnels%ROWTYPE;
    root_id uuid;
    new_kind text;
    old_kind text;
    t record;
    src_won boolean;
    src_lost boolean;
BEGIN
    IF pg_trigger_depth() > 1 OR NEW.stage_id IS NOT DISTINCT FROM OLD.stage_id THEN RETURN NEW; END IF;
    SELECT * INTO src FROM commercial_funnels WHERE id = NEW.funnel_id AND master_id = NEW.master_id;
    IF src.id IS NULL THEN RETURN NEW; END IF;
    root_id := COALESCE(CASE WHEN src.parent_stage_id IS NULL THEN src.parent_funnel_id END, src.id);
    IF NOT EXISTS (SELECT 1 FROM commercial_funnels WHERE parent_funnel_id = root_id AND parent_stage_id IS NULL) THEN RETURN NEW; END IF;

    new_kind := f5_stage_kind(src.stages, NEW.stage_id);
    old_kind := f5_stage_kind(src.stages, OLD.stage_id);
    src_won := src.id = root_id OR COALESCE((src.duplicate_rule_config ->> '_linkWon')::boolean, false);
    src_lost := src.id = root_id OR COALESCE((src.duplicate_rule_config ->> '_linkLost')::boolean, true);

    IF new_kind = 'lost' AND old_kind <> 'lost' THEN
        NEW.stage_before_lost := OLD.stage_id;
        UPDATE contract_funnel_placements SET stage_before_lost = OLD.stage_id WHERE id = NEW.id;
    END IF;

    FOR t IN
        SELECT p.id, p.stage_id, p.stage_before_lost, f.id AS funnel_id, f.stages, f.duplicate_rule_config AS cfg
          FROM contract_funnel_placements p
          JOIN commercial_funnels f ON f.id = p.funnel_id
         WHERE p.contract_id = NEW.contract_id AND p.master_id = NEW.master_id AND p.id <> NEW.id
           AND (f.id = root_id OR (f.parent_funnel_id = root_id AND f.parent_stage_id IS NULL))
         ORDER BY (f.id = root_id) -- o principal por último: depende dos outros
    LOOP
        IF new_kind = 'lost' AND src_lost AND (t.funnel_id = root_id OR COALESCE((t.cfg ->> '_linkLost')::boolean, true)) THEN
            IF f5_stage_kind(t.stages, t.stage_id) <> 'lost' THEN
                UPDATE contract_funnel_placements SET stage_before_lost = t.stage_id, stage_id = f5_end_stage(t.stages, 'lost'),
                    status = 'in_progress', completed_at = NULL, updated_at = now() WHERE id = t.id;
            END IF;
        ELSIF old_kind = 'lost' AND new_kind <> 'lost' AND src_lost AND t.stage_before_lost IS NOT NULL
              AND f5_stage_kind(t.stages, t.stage_id) = 'lost' THEN
            UPDATE contract_funnel_placements SET stage_id = t.stage_before_lost, stage_before_lost = NULL,
                status = CASE WHEN f5_stage_kind(t.stages, t.stage_before_lost) = 'won' THEN 'completed' ELSE 'in_progress' END,
                updated_at = now() WHERE id = t.id;
        ELSIF new_kind = 'won' AND src_won AND (
              (t.funnel_id <> root_id AND COALESCE((t.cfg ->> '_linkWon')::boolean, false))
              OR (t.funnel_id = root_id AND NOT EXISTS (
                    SELECT 1 FROM contract_funnel_placements o JOIN commercial_funnels of ON of.id = o.funnel_id
                     WHERE o.contract_id = NEW.contract_id AND o.id <> NEW.id
                       AND of.parent_funnel_id = root_id AND of.parent_stage_id IS NULL
                       AND f5_stage_kind(of.stages, o.stage_id) <> 'won'))) THEN
            UPDATE contract_funnel_placements SET stage_id = f5_end_stage(t.stages, 'won'), status = 'completed',
                completed_at = COALESCE(completed_at, now()), updated_at = now() WHERE id = t.id;
        END IF;
    END LOOP;

    -- o quadro do principal lê o card do cliente
    UPDATE clients cl SET stage = p.stage_id, updated_at = now()
      FROM contract_funnel_placements p, contracts ct
     WHERE p.contract_id = NEW.contract_id AND p.funnel_id = root_id AND p.id <> NEW.id
       AND ct.id = p.contract_id AND cl.id::text = ct.client_id::text AND cl.master_id = NEW.master_id
       AND cl.funnel_id::text = root_id::text AND cl.stage IS DISTINCT FROM p.stage_id;
    RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS f5_sync_subfunnel_outcome ON public.contract_funnel_placements;
CREATE TRIGGER f5_sync_subfunnel_outcome
AFTER UPDATE OF stage_id ON public.contract_funnel_placements
FOR EACH ROW EXECUTE FUNCTION public.f5_sync_subfunnel_outcome();

-- Comercial (subfunil de etapa): ganho/perdido do próprio subfunil, quando ligado, leva o lead ao principal
CREATE OR REPLACE FUNCTION public.f5_route_subfunnel()
RETURNS TRIGGER LANGUAGE plpgsql SET search_path = public AS $$
DECLARE
    own public.commercial_funnels%ROWTYPE;
    sub public.commercial_funnels%ROWTYPE;
    par public.commercial_funnels%ROWTYPE;
    kind text;
BEGIN
    IF NEW.stage IS NOT DISTINCT FROM OLD.stage AND NEW.funnel_id IS NOT DISTINCT FROM OLD.funnel_id THEN
        RETURN NEW;
    END IF;
    SELECT * INTO own FROM commercial_funnels WHERE id = NEW.funnel_id;
    IF own.id IS NULL THEN
        RETURN NEW;
    END IF;
    IF own.parent_funnel_id IS NULL THEN
        SELECT * INTO sub FROM commercial_funnels
         WHERE parent_funnel_id = own.id AND parent_stage_id = NEW.stage LIMIT 1;
        IF sub.id IS NOT NULL THEN
            NEW.funnel_id := sub.id;
            NEW.stage := COALESCE(
                (SELECT s ->> 'id' FROM jsonb_array_elements(sub.stages) s WHERE s ->> 'id' = sub.parent_stage_id),
                (SELECT s ->> 'id' FROM jsonb_array_elements(sub.stages) WITH ORDINALITY x(s, n)
                  WHERE COALESCE(s ->> 'isWon', 'false') <> 'true' AND COALESCE(s ->> 'isLoss', 'false') <> 'true'
                    AND s ->> 'id' NOT IN ('new_lead', 'onboarding') ORDER BY n LIMIT 1),
                'new_lead');
        END IF;
    ELSIF own.parent_stage_id IS NOT NULL THEN
        SELECT * INTO par FROM commercial_funnels WHERE id = own.parent_funnel_id;
        IF NOT EXISTS (SELECT 1 FROM jsonb_array_elements(own.stages) s WHERE s ->> 'id' = NEW.stage) THEN
            IF EXISTS (SELECT 1 FROM jsonb_array_elements(par.stages) s WHERE s ->> 'id' = NEW.stage) THEN
                NEW.funnel_id := par.id;
            END IF;
        ELSE
            kind := f5_stage_kind(own.stages, NEW.stage);
            IF (kind = 'won' AND COALESCE((own.duplicate_rule_config ->> '_linkWon')::boolean, true))
               OR (kind = 'lost' AND COALESCE((own.duplicate_rule_config ->> '_linkLost')::boolean, true)) THEN
                NEW.funnel_id := par.id;
                NEW.stage := CASE kind WHEN 'won' THEN 'deal_closed' ELSE 'lost' END;
            END IF;
        END IF;
    END IF;
    RETURN NEW;
END $$;
