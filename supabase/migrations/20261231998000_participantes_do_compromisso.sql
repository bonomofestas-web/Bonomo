-- Participantes (equipe) de um compromisso, usado pelos agendamentos do pos-venda. Aditiva e idempotente.
ALTER TABLE public.appointments ADD COLUMN IF NOT EXISTS participant_ids uuid[] NOT NULL DEFAULT '{}';
