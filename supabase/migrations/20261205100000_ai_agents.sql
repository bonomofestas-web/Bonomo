-- Agentes de IA como colaboradores (acesso por API key do F5 via MCP em /api/mcp).
-- Regras:
--  - O agente e uma linha em collaborators com is_agent = true, sem login, com EXATAMENTE 1 funil (agent_funnel_id).
--  - Agente atende so Comercial (role 'comercial') ou so Pos-venda (role 'pos_venda'); o tipo do funil precisa bater.
--  - Chave do F5: o banco guarda so o hash (sha256). A chave em claro aparece uma unica vez na criacao.
--  - Chave de IA do cliente: so cifrada (AES-256-GCM, feita no servidor). Nunca volta ao navegador.
--  - As tres tabelas novas tem RLS ligada e NENHUMA policy: so o servidor (service role) le e grava.

ALTER TABLE public.collaborators ADD COLUMN IF NOT EXISTS is_agent BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE public.collaborators ADD COLUMN IF NOT EXISTS agent_funnel_id UUID REFERENCES public.commercial_funnels(id) ON DELETE SET NULL;
ALTER TABLE public.collaborators ADD COLUMN IF NOT EXISTS agent_config JSONB NOT NULL DEFAULT '{}'::jsonb;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'collaborators_agent_role_check') THEN
    ALTER TABLE public.collaborators
      ADD CONSTRAINT collaborators_agent_role_check CHECK (NOT is_agent OR role IN ('comercial', 'pos_venda'));
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS idx_collaborators_agents ON public.collaborators (master_id) WHERE is_agent;

-- Chaves de API do F5 (uma ou mais por agente)
CREATE TABLE IF NOT EXISTS public.collaborator_api_keys (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  master_id UUID NOT NULL REFERENCES public.collaborators(id) ON DELETE CASCADE,
  collaborator_id UUID NOT NULL REFERENCES public.collaborators(id) ON DELETE CASCADE,
  name TEXT NOT NULL DEFAULT 'Chave',
  key_prefix TEXT NOT NULL,
  key_hash TEXT NOT NULL UNIQUE,
  scopes TEXT[] NOT NULL DEFAULT '{}',
  created_by UUID REFERENCES public.collaborators(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  last_used_at TIMESTAMPTZ,
  expires_at TIMESTAMPTZ,
  revoked_at TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS idx_collaborator_api_keys_agent ON public.collaborator_api_keys (master_id, collaborator_id);
ALTER TABLE public.collaborator_api_keys ENABLE ROW LEVEL SECURITY;

-- Chave de IA do cliente (Anthropic, OpenAI...), sempre cifrada
CREATE TABLE IF NOT EXISTS public.agent_ai_credentials (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  master_id UUID NOT NULL REFERENCES public.collaborators(id) ON DELETE CASCADE,
  collaborator_id UUID NOT NULL REFERENCES public.collaborators(id) ON DELETE CASCADE,
  provider TEXT NOT NULL,
  model TEXT,
  key_ciphertext TEXT NOT NULL,
  key_last4 TEXT NOT NULL,
  created_by UUID REFERENCES public.collaborators(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  revoked_at TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS idx_agent_ai_credentials_agent ON public.agent_ai_credentials (master_id, collaborator_id);
ALTER TABLE public.agent_ai_credentials ENABLE ROW LEVEL SECURITY;

-- Auditoria de tudo que o agente fez
CREATE TABLE IF NOT EXISTS public.agent_audit_log (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  master_id UUID NOT NULL REFERENCES public.collaborators(id) ON DELETE CASCADE,
  collaborator_id UUID NOT NULL REFERENCES public.collaborators(id) ON DELETE CASCADE,
  api_key_id UUID REFERENCES public.collaborator_api_keys(id) ON DELETE SET NULL,
  tool TEXT NOT NULL,
  args JSONB,
  result_status TEXT NOT NULL,
  error TEXT,
  lead_id UUID,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_agent_audit_log_agent ON public.agent_audit_log (master_id, collaborator_id, created_at DESC);
ALTER TABLE public.agent_audit_log ENABLE ROW LEVEL SECURITY;

-- Sem policies de proposito: anon/authenticated nao acessam estas tabelas.
REVOKE ALL ON public.collaborator_api_keys FROM anon, authenticated;
REVOKE ALL ON public.agent_ai_credentials FROM anon, authenticated;
REVOKE ALL ON public.agent_audit_log FROM anon, authenticated;
