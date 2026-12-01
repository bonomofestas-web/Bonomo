-- Webhook de saida dos agentes de IA: o F5 avisa a URL do agente quando chega mensagem num lead do funil dele.
-- 1 webhook por agente. O segredo de assinatura (HMAC) e cifrado (AES-256-GCM no servidor) e so aparece uma vez na criacao.
-- RLS ligada SEM policy: so o servidor (service role) acessa. Mesmo padrao das outras tabelas de agente.

CREATE TABLE IF NOT EXISTS public.agent_webhooks (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  master_id UUID NOT NULL REFERENCES public.collaborators(id) ON DELETE CASCADE,
  collaborator_id UUID NOT NULL UNIQUE REFERENCES public.collaborators(id) ON DELETE CASCADE,
  url TEXT NOT NULL,
  secret_ciphertext TEXT NOT NULL,
  secret_last4 TEXT NOT NULL,
  enabled BOOLEAN NOT NULL DEFAULT true,
  consecutive_failures INTEGER NOT NULL DEFAULT 0,
  last_status INTEGER,
  last_delivery_at TIMESTAMPTZ,
  last_error TEXT,
  created_by UUID REFERENCES public.collaborators(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_agent_webhooks_master ON public.agent_webhooks (master_id) WHERE enabled;
ALTER TABLE public.agent_webhooks ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.agent_webhooks FROM anon, authenticated;

-- Garante agente do mesmo master_id (funcao criada em 20261205110000_ai_agents_hardening.sql)
DROP TRIGGER IF EXISTS trg_f5_guard_agent_webhooks ON public.agent_webhooks;
CREATE TRIGGER trg_f5_guard_agent_webhooks
  BEFORE INSERT OR UPDATE ON public.agent_webhooks
  FOR EACH ROW EXECUTE FUNCTION public.f5_guard_agent_secrets();
