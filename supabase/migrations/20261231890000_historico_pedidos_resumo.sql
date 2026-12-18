-- Histórico de solicitações de resumo feitas à equipe/agente resumidor (quem pediu, período, funil, quantos leads).
CREATE TABLE IF NOT EXISTS public.summary_requests (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  master_id UUID NOT NULL,
  summarizer_id UUID NOT NULL,
  requested_by_id UUID,
  requested_by_name TEXT,
  period_by TEXT NOT NULL DEFAULT 'last_message' CHECK (period_by IN ('created', 'last_message')),
  from_date DATE,
  to_date DATE,
  funnel_id UUID,
  funnel_name TEXT,
  lead_count INTEGER,
  status TEXT NOT NULL DEFAULT 'sent' CHECK (status IN ('sent', 'failed')),
  error TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS summary_requests_agent_idx ON public.summary_requests (master_id, summarizer_id, created_at DESC);
ALTER TABLE public.summary_requests ENABLE ROW LEVEL SECURITY;
-- leitura só do próprio Master; gravação só pelo servidor (service role)
DROP POLICY IF EXISTS summary_requests_read ON public.summary_requests;
CREATE POLICY summary_requests_read ON public.summary_requests FOR SELECT TO authenticated USING (master_id = f5_current_master_id());
NOTIFY pgrst, 'reload schema';
