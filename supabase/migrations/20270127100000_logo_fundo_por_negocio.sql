-- Fundo da logo de cada negócio: vazio = automático (decidido pela cor da logo), 'dark' ou 'light'. Idempotente.
ALTER TABLE public.venues ADD COLUMN IF NOT EXISTS logo_background text;
ALTER TABLE public.venues DROP CONSTRAINT IF EXISTS venues_logo_background_check;
ALTER TABLE public.venues ADD CONSTRAINT venues_logo_background_check CHECK (logo_background IS NULL OR logo_background IN ('dark', 'light'));
