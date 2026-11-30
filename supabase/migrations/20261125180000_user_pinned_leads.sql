-- ==============================================================================
-- F5 SYSTEM • Conversas Fixadas por Usuário no Topo do Sistema
-- Cada colaborador/gerente fixa seus próprios leads para acompanhamento rápido.
-- ==============================================================================

CREATE TABLE IF NOT EXISTS public.user_pinned_leads (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  master_id UUID NOT NULL,
  user_id UUID NOT NULL,
  lead_id UUID NOT NULL REFERENCES public.leads(id) ON DELETE CASCADE,
  position INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_user_pinned_leads_unique
  ON public.user_pinned_leads (master_id, user_id, lead_id);

CREATE INDEX IF NOT EXISTS idx_user_pinned_leads_user_pos
  ON public.user_pinned_leads (master_id, user_id, position ASC, created_at DESC);

ALTER TABLE public.user_pinned_leads ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "user_pinned_leads_master_isolation" ON public.user_pinned_leads;
CREATE POLICY "user_pinned_leads_master_isolation"
  ON public.user_pinned_leads
  FOR ALL
  TO authenticated
  USING (master_id = public.f5_current_master_id())
  WITH CHECK (master_id = public.f5_current_master_id());

REVOKE ALL ON public.user_pinned_leads FROM anon;
GRANT ALL ON public.user_pinned_leads TO authenticated, service_role;
