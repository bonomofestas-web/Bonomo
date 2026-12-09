-- Fiore Assistente: agente de WhatsApp que atende gestores/Masters por numero cadastrado.
-- - fiore_settings: configuracao unica da plataforma (numero/source do Fiore e webhook do agente externo). So admin da plataforma (via servidor).
-- - fiore_contacts: numeros que o Fiore atende, SEMPRE dentro de um Master. Um telefone pertence a um unico Master.
-- - fiore_sessions: ultima interacao por telefone (prioridade sobre a fila dos agentes, disponibilidade e auditoria leve).
-- RLS ligada e SEM policy: so o servidor (service role) le e grava. Nao copiar o padrao de policy permissiva.

BEGIN;

CREATE TABLE IF NOT EXISTS public.fiore_settings (
  id BOOLEAN PRIMARY KEY DEFAULT true CHECK (id),
  source_id UUID REFERENCES public.sources(id) ON DELETE SET NULL,
  webhook_url TEXT,
  webhook_secret_ciphertext TEXT,
  enabled BOOLEAN NOT NULL DEFAULT false,
  unknown_reply TEXT NOT NULL DEFAULT 'Ola! No momento nao conseguimos te atender por aqui. Para qualquer necessidade, visite o nosso site.',
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
INSERT INTO public.fiore_settings (id) VALUES (true) ON CONFLICT (id) DO NOTHING;
ALTER TABLE public.fiore_settings ENABLE ROW LEVEL SECURITY;

CREATE TABLE IF NOT EXISTS public.fiore_contacts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  master_id UUID NOT NULL REFERENCES public.collaborators(id) ON DELETE CASCADE,
  phone TEXT NOT NULL,
  name TEXT NOT NULL,
  active BOOLEAN NOT NULL DEFAULT true,
  created_by UUID REFERENCES public.collaborators(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_fiore_contacts_phone ON public.fiore_contacts (phone);
CREATE INDEX IF NOT EXISTS idx_fiore_contacts_master ON public.fiore_contacts (master_id);
ALTER TABLE public.fiore_contacts ENABLE ROW LEVEL SECURITY;

CREATE TABLE IF NOT EXISTS public.fiore_sessions (
  phone TEXT PRIMARY KEY,
  master_id UUID NOT NULL REFERENCES public.collaborators(id) ON DELETE CASCADE,
  contact_id UUID REFERENCES public.fiore_contacts(id) ON DELETE SET NULL,
  last_message_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  last_reply_at TIMESTAMPTZ,
  unknown_replied_at TIMESTAMPTZ,
  status TEXT NOT NULL DEFAULT 'idle' CHECK (status IN ('idle', 'waiting_agent'))
);
-- agente que a pessoa pediu para falar: enquanto agent_hold_until estiver no futuro, a fila desse agente espera (o Fiore tem prioridade)
ALTER TABLE public.fiore_sessions ADD COLUMN IF NOT EXISTS agent_id UUID REFERENCES public.collaborators(id) ON DELETE SET NULL;
ALTER TABLE public.fiore_sessions ADD COLUMN IF NOT EXISTS agent_hold_until TIMESTAMPTZ;
CREATE INDEX IF NOT EXISTS idx_fiore_sessions_master ON public.fiore_sessions (master_id, last_message_at DESC);
CREATE INDEX IF NOT EXISTS idx_fiore_sessions_hold ON public.fiore_sessions (agent_id) WHERE agent_hold_until IS NOT NULL;
ALTER TABLE public.fiore_sessions ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON public.fiore_settings, public.fiore_contacts, public.fiore_sessions FROM anon, authenticated;
GRANT ALL ON public.fiore_settings, public.fiore_contacts, public.fiore_sessions TO service_role;

COMMIT;
