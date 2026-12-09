-- Perguntas do Fiore aos agentes de IA: o Fiore pergunta (ask_agent), o agente responde (answer_fiore) e o Fiore monta a resposta.
-- Sempre dentro do mesmo Master. So service role acessa (RLS ligada, sem policy).
CREATE TABLE IF NOT EXISTS public.fiore_agent_requests (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  master_id UUID NOT NULL,
  agent_id UUID NOT NULL,
  phone TEXT NOT NULL,
  question TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'answered', 'failed')),
  answer TEXT,
  error TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  answered_at TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS idx_fiore_agent_requests_master ON public.fiore_agent_requests (master_id, agent_id, status, created_at DESC);
ALTER TABLE public.fiore_agent_requests ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.fiore_agent_requests FROM anon, authenticated;
GRANT ALL ON public.fiore_agent_requests TO service_role;
