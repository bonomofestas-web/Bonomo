-- Como cada tipo de agendamento é marcado: simplificado ou personalizado (dados da ficha e pessoas junto). Idempotente.
-- O "Agendamento" padrão é do sistema e não tem linha aqui.
ALTER TABLE public.appointment_types ADD COLUMN IF NOT EXISTS settings jsonb;
