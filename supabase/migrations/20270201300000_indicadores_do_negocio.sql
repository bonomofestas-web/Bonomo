-- Quais indicadores cada negócio mostra no topo da sua configuração (NULL = padrão do app). Idempotente.
ALTER TABLE public.venues ADD COLUMN IF NOT EXISTS indicators jsonb;
