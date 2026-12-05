-- Motivo da perda na própria linha do lead (idempotente; não apaga dados)
ALTER TABLE public.leads ADD COLUMN IF NOT EXISTS loss_reason TEXT;

-- Aproveita o que já havia sido registrado nos leads perdidos
UPDATE public.leads l SET loss_reason = l.rejection_reason
WHERE l.loss_reason IS NULL AND COALESCE(trim(l.rejection_reason), '') <> ''
  AND (l.stage = 'lost' OR EXISTS (
    SELECT 1 FROM public.commercial_funnels f, jsonb_array_elements(f.stages::jsonb) s
    WHERE f.id = l.funnel_id AND s->>'id' = l.stage::text AND s->>'isLoss' = 'true'));

NOTIFY pgrst, 'reload schema';
