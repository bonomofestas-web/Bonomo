-- Desempenho (28/12/2026): índices para as consultas mais lentas medidas em produção. Só leitura mais rápida; nenhum dado muda.

-- Mensagens recentes da conta (carga inicial e recuperação do tempo real): antes ordenava dezenas de milhares de linhas a cada vez
CREATE INDEX IF NOT EXISTS idx_lead_activities_master_ts ON public.lead_activities (master_id, "timestamp" DESC);
-- o índice acima começa pela mesma coluna e substitui o antigo
DROP INDEX IF EXISTS public.idx_lead_activities_master_id;

-- Carga do funil (mais novos primeiro) e colunas paradas (por última interação)
CREATE INDEX IF NOT EXISTS idx_leads_master_created ON public.leads (master_id, created_at DESC, id);
CREATE INDEX IF NOT EXISTS idx_leads_master_stage_interaction ON public.leads (master_id, stage, last_interaction_at DESC NULLS LAST, id);
