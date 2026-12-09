-- Fiore: o mesmo telefone pode ter acesso a mais de uma conta (Master) e o agente conecta por chave MCP da plataforma.
-- - fiore_contacts: unico por (master_id, phone) em vez de so phone.
-- - fiore_sessions: conta escolhida na conversa (selected_contact_id) com validade; master/contact podem estar vazios antes da escolha.
-- - fiore_queue: a fila e por telefone; a conta pode ainda nao estar escolhida.
-- - fiore_api_keys: chave de liberacao do Fiore (f5_fk_...), so o hash fica no banco. Sem policy: so o servidor.

DROP INDEX IF EXISTS public.uq_fiore_contacts_phone;
CREATE UNIQUE INDEX IF NOT EXISTS uq_fiore_contacts_master_phone ON public.fiore_contacts (master_id, phone);
CREATE INDEX IF NOT EXISTS idx_fiore_contacts_phone ON public.fiore_contacts (phone);

ALTER TABLE public.fiore_sessions ALTER COLUMN master_id DROP NOT NULL;
ALTER TABLE public.fiore_sessions ADD COLUMN IF NOT EXISTS selected_contact_id UUID REFERENCES public.fiore_contacts(id) ON DELETE SET NULL;
ALTER TABLE public.fiore_sessions ADD COLUMN IF NOT EXISTS selected_at TIMESTAMPTZ;

ALTER TABLE public.fiore_queue ALTER COLUMN master_id DROP NOT NULL;
ALTER TABLE public.fiore_queue ALTER COLUMN contact_id DROP NOT NULL;

CREATE TABLE IF NOT EXISTS public.fiore_api_keys (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name TEXT NOT NULL DEFAULT 'Chave do Fiore',
  key_prefix TEXT NOT NULL,
  key_hash TEXT NOT NULL UNIQUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  last_used_at TIMESTAMPTZ,
  revoked_at TIMESTAMPTZ
);
ALTER TABLE public.fiore_api_keys ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.fiore_api_keys FROM anon, authenticated;
GRANT ALL ON public.fiore_api_keys TO service_role;
