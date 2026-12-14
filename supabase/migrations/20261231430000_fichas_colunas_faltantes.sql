-- Colunas que o app grava e que não existiam: sem elas o banco recusava a gravação inteira da ficha.
ALTER TABLE public.clients ADD COLUMN IF NOT EXISTS tags JSONB NOT NULL DEFAULT '[]'::jsonb;
ALTER TABLE public.clients ADD COLUMN IF NOT EXISTS upsell_sales JSONB NOT NULL DEFAULT '[]'::jsonb;
ALTER TABLE public.clients ADD COLUMN IF NOT EXISTS funnel_entered_at TIMESTAMPTZ;
ALTER TABLE public.leads ADD COLUMN IF NOT EXISTS contract_id UUID;
NOTIFY pgrst, 'reload schema';
