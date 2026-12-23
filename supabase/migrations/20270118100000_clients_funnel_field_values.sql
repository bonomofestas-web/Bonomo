-- Ficha do cliente no pós-venda: valores dos campos adicionais de cada funil/subfunil.
-- Formato: { "<funnel_id>": { "<field_id>": valor } }. O cadastro é único por contrato, então vale para todos os subfunis.
-- Só adiciona coluna; segue a RLS já existente de clients (isolamento por master_id continua nos serviços).
ALTER TABLE public.clients ADD COLUMN IF NOT EXISTS funnel_field_values jsonb NOT NULL DEFAULT '{}'::jsonb;
