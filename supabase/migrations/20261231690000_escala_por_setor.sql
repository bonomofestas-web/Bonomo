-- Escala da festa organizada por setor (Cozinha, Salão, Recepção, Cerimonial...). A função continua em "role".
ALTER TABLE public.event_staff ADD COLUMN IF NOT EXISTS sector TEXT;
