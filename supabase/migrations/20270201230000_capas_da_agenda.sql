-- ==============================================================================
-- F5 SYSTEM • CAPAS DA AGENDA
--   appointment_types.cover  capa escolhida para o tipo de agendamento
-- Escopo por master_id. Idempotente.
-- ==============================================================================
ALTER TABLE public.appointment_types ADD COLUMN IF NOT EXISTS cover jsonb;
