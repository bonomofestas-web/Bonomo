-- Trava: um lead que já avançou não volta sozinho para NOVO LEAD no mesmo funil.
-- Registro: toda mudança de etapa, funil, SDR ou closer guarda quem gravou.

CREATE TABLE IF NOT EXISTS public.lead_change_audit (
    id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    master_id UUID,
    lead_id UUID NOT NULL,
    changed_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    old_stage TEXT,
    new_stage TEXT,
    old_funnel_id UUID,
    new_funnel_id UUID,
    old_sdr_id UUID,
    new_sdr_id UUID,
    old_closer_id UUID,
    new_closer_id UUID,
    blocked BOOLEAN NOT NULL DEFAULT false,
    actor_id TEXT,
    actor_role TEXT,
    user_agent TEXT
);

CREATE INDEX IF NOT EXISTS lead_change_audit_lead_idx ON public.lead_change_audit (master_id, lead_id, changed_at DESC);

-- Sem policy: só o service role lê.
ALTER TABLE public.lead_change_audit ENABLE ROW LEVEL SECURITY;

CREATE OR REPLACE FUNCTION public.f5_lead_change_guard()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_blocked BOOLEAN := false;
    v_asked_stage TEXT := NEW.stage;
    v_claims JSONB := COALESCE(NULLIF(current_setting('request.jwt.claims', true), ''), '{}')::jsonb;
    v_headers JSONB := COALESCE(NULLIF(current_setting('request.headers', true), ''), '{}')::jsonb;
BEGIN
    IF NEW.stage = 'new_lead'
       AND OLD.stage IS NOT NULL
       AND OLD.stage NOT IN ('new_lead', 'onboarding', 'lost')
       AND NEW.funnel_id IS NOT DISTINCT FROM OLD.funnel_id
       -- desarquivar e devolver ao funil continuam podendo voltar para o início
       AND COALESCE(OLD.is_archived, false) = false
       AND COALESCE(OLD.custom_field_values ->> 'is_removed_from_funnel', 'false') <> 'true'
       -- só trava se a etapa atual existe no funil e não é de perda
       AND EXISTS (
           SELECT 1
           FROM commercial_funnels f, jsonb_array_elements(f.stages) s
           WHERE f.id = OLD.funnel_id
             AND s ->> 'id' = OLD.stage
             AND COALESCE(s ->> 'isLoss', 'false') <> 'true'
       )
    THEN
        NEW.stage := OLD.stage;
        v_blocked := true;
    END IF;

    IF v_blocked
       OR NEW.stage IS DISTINCT FROM OLD.stage
       OR NEW.funnel_id IS DISTINCT FROM OLD.funnel_id
       OR NEW.sdr_id IS DISTINCT FROM OLD.sdr_id
       OR NEW.closer_id IS DISTINCT FROM OLD.closer_id
    THEN
        INSERT INTO lead_change_audit (
            master_id, lead_id, old_stage, new_stage, old_funnel_id, new_funnel_id,
            old_sdr_id, new_sdr_id, old_closer_id, new_closer_id, blocked, actor_id, actor_role, user_agent
        ) VALUES (
            OLD.master_id, OLD.id, OLD.stage, v_asked_stage, OLD.funnel_id, NEW.funnel_id,
            OLD.sdr_id, NEW.sdr_id, OLD.closer_id, NEW.closer_id, v_blocked,
            v_claims ->> 'sub', v_claims ->> 'role', left(v_headers ->> 'user-agent', 300)
        );
    END IF;

    RETURN NEW;
END;
$$;

-- Nome com zz: roda depois dos outros gatilhos BEFORE e vê o valor final.
DROP TRIGGER IF EXISTS zz_lead_change_guard ON public.leads;
CREATE TRIGGER zz_lead_change_guard
BEFORE UPDATE ON public.leads
FOR EACH ROW EXECUTE FUNCTION public.f5_lead_change_guard();
