-- Escala das festas: quem trabalha em cada contrato (freelancer da base de contatos ou pessoa da equipe).
CREATE TABLE IF NOT EXISTS public.event_staff (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  master_id UUID NOT NULL,
  venue_id UUID REFERENCES public.venues(id) ON DELETE SET NULL,
  contract_id UUID NOT NULL REFERENCES public.contracts(id) ON DELETE CASCADE,
  contact_id UUID REFERENCES public.contacts(id) ON DELETE CASCADE,
  collaborator_id UUID,
  person_name TEXT NOT NULL,
  role TEXT,
  created_by_name TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK (contact_id IS NOT NULL OR collaborator_id IS NOT NULL)
);
CREATE INDEX IF NOT EXISTS idx_event_staff_contract ON public.event_staff (master_id, contract_id);
CREATE INDEX IF NOT EXISTS idx_event_staff_contact ON public.event_staff (master_id, contact_id);
CREATE INDEX IF NOT EXISTS idx_event_staff_collab ON public.event_staff (master_id, collaborator_id);
CREATE UNIQUE INDEX IF NOT EXISTS event_staff_unica ON public.event_staff (contract_id, COALESCE(contact_id, collaborator_id));

ALTER TABLE public.event_staff ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.event_staff FROM anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.event_staff TO authenticated;
GRANT ALL ON public.event_staff TO service_role;
DROP POLICY IF EXISTS event_staff_tenant ON public.event_staff;
CREATE POLICY event_staff_tenant ON public.event_staff FOR ALL TO authenticated
  USING (master_id = (SELECT public.f5_current_master_id()))
  WITH CHECK (master_id = (SELECT public.f5_current_master_id())
    AND EXISTS (SELECT 1 FROM public.contracts c WHERE c.id = contract_id AND c.master_id = event_staff.master_id));
