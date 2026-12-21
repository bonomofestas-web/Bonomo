-- Anúncio (click-to-WhatsApp) gravado no lead no primeiro toque. Vem do campo "referral" do webhook novo da Orkesio
-- (nunca cria lead: só completa um lead que já existe). Idempotente; escopado pelo master_id que o lead já tem.
ALTER TABLE public.leads ADD COLUMN IF NOT EXISTS ad_source_id TEXT;
ALTER TABLE public.leads ADD COLUMN IF NOT EXISTS ad_headline TEXT;
ALTER TABLE public.leads ADD COLUMN IF NOT EXISTS ad_body TEXT;
ALTER TABLE public.leads ADD COLUMN IF NOT EXISTS ad_source_url TEXT;
ALTER TABLE public.leads ADD COLUMN IF NOT EXISTS ad_media_url TEXT;
ALTER TABLE public.leads ADD COLUMN IF NOT EXISTS ad_ctwa_clid TEXT;
ALTER TABLE public.leads ADD COLUMN IF NOT EXISTS ad_first_seen_at TIMESTAMPTZ;
CREATE INDEX IF NOT EXISTS idx_leads_master_ad ON public.leads(master_id, ad_source_id) WHERE ad_source_id IS NOT NULL;
