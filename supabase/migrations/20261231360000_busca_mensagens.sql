-- Busca por texto dentro das mensagens: índice por trigramas para o ILIKE não varrer a tabela toda.
-- Aplicar primeiro no staging. Em tabela grande a criação pode levar alguns minutos e segura novas gravações.
CREATE EXTENSION IF NOT EXISTS pg_trgm;
CREATE INDEX IF NOT EXISTS idx_lead_activities_contact_text_trgm
  ON public.lead_activities USING gin (text gin_trgm_ops)
  WHERE type = 'contact';
