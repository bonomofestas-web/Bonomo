-- Trafego e uma origem que SOBREPOE a de entrada, sem anula-la: o lead continua com o numero/canal por onde chegou (source_id/source_name,
-- contado nas mensagens do WhatsApp) e ganha from_traffic = true quando veio de anuncio (clique para o WhatsApp). Idempotente; mesmo master_id do lead.
ALTER TABLE public.leads ADD COLUMN IF NOT EXISTS from_traffic BOOLEAN NOT NULL DEFAULT false;
CREATE INDEX IF NOT EXISTS idx_leads_master_traffic ON public.leads(master_id) WHERE from_traffic;

UPDATE public.leads l SET from_traffic = true
 WHERE NOT l.from_traffic
   AND (l.ad_first_seen_at IS NOT NULL OR l.ad_source_id IS NOT NULL OR l.ad_ctwa_clid IS NOT NULL
        OR EXISTS (SELECT 1 FROM public.lead_activities a WHERE a.lead_id::text = l.id::text AND a.metadata ? 'adReferral'));
