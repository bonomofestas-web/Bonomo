-- Produtividade: ações da equipe por dia. Sem este índice a busca lia todo o histórico da conta e passava do tempo limite.
CREATE INDEX IF NOT EXISTS idx_lead_activities_author_day ON public.lead_activities (master_id, "timestamp") WHERE author_id IS NOT NULL;
ANALYZE public.lead_activities;
