-- Fiore: confirmação de identidade (30 dias), nível por pessoa, registro de uso e correção de acesso órfão. Idempotente.

ALTER TABLE public.fiore_contacts
  ADD COLUMN IF NOT EXISTS verified_until TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS verified_by UUID REFERENCES public.collaborators(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS level TEXT NOT NULL DEFAULT 'analista';

ALTER TABLE public.fiore_contacts DROP CONSTRAINT IF EXISTS fiore_contacts_level_check;
ALTER TABLE public.fiore_contacts ADD CONSTRAINT fiore_contacts_level_check CHECK (level IN ('analista', 'construtor'));

-- Excluir o usuário vinculado zerava o vínculo (ON DELETE SET NULL) e o número passava a enxergar a conta toda.
-- Agora o número é desativado antes de o vínculo sumir.
CREATE OR REPLACE FUNCTION public.fiore_contacts_disable_on_user_delete() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  UPDATE public.fiore_contacts SET active = false, verified_until = NULL WHERE collaborator_id = OLD.id;
  RETURN OLD;
END $$;
REVOKE ALL ON FUNCTION public.fiore_contacts_disable_on_user_delete() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS fiore_disable_contacts ON public.collaborators;
CREATE TRIGGER fiore_disable_contacts BEFORE DELETE ON public.collaborators
  FOR EACH ROW EXECUTE FUNCTION public.fiore_contacts_disable_on_user_delete();

-- O que o Fiore consultou ou fez, por conta. Só o servidor lê e grava.
CREATE TABLE IF NOT EXISTS public.fiore_audit (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  master_id UUID NOT NULL REFERENCES public.collaborators(id) ON DELETE CASCADE,
  contact_id UUID REFERENCES public.fiore_contacts(id) ON DELETE SET NULL,
  phone TEXT NOT NULL,
  tool TEXT NOT NULL,
  detail JSONB,
  channel TEXT,
  outcome TEXT NOT NULL CHECK (outcome IN ('ok', 'blocked', 'error')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_fiore_audit_master ON public.fiore_audit (master_id, created_at DESC);
ALTER TABLE public.fiore_audit ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.fiore_audit FROM anon, authenticated;
GRANT ALL ON public.fiore_audit TO service_role;

NOTIFY pgrst, 'reload schema';
