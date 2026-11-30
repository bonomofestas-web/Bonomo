-- ==============================================================================
-- F5 SYSTEM • Central de Acesso Rápido (Suporte a Leads e Clientes)
-- Estende user_pinned_leads para aceitar leads OU clients mantendo isolamento
-- estrito por master_id (Regra Suprema).
-- ==============================================================================

ALTER TABLE public.user_pinned_leads
  ALTER COLUMN lead_id DROP NOT NULL,
  ADD COLUMN IF NOT EXISTS client_id UUID REFERENCES public.clients(id) ON DELETE CASCADE;

ALTER TABLE public.user_pinned_leads DROP CONSTRAINT IF EXISTS chk_user_pinned_target;
ALTER TABLE public.user_pinned_leads ADD CONSTRAINT chk_user_pinned_target
  CHECK ((lead_id IS NOT NULL)::int + (client_id IS NOT NULL)::int = 1);

-- Índice único padrão (Postgres permite múltiplos NULLs e suporta ON CONFLICT no PostgREST)
CREATE UNIQUE INDEX IF NOT EXISTS idx_user_pinned_clients_unique
  ON public.user_pinned_leads (master_id, user_id, client_id);
