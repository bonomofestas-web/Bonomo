-- SDR registrado no proprio agendamento (quem marcou), para o dashboard poder creditar cada visita. Idempotente.
ALTER TABLE public.appointments ADD COLUMN IF NOT EXISTS sdr_id UUID;
