-- Colaboradores com acesso a tela do Assistente (Fiore) do Master, alem de Master/Gerencia/Diretoria.
-- Sempre dentro do Master (master_id). RLS ligada, sem policy: so o servidor.
CREATE TABLE IF NOT EXISTS public.fiore_access (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  master_id UUID NOT NULL REFERENCES public.collaborators(id) ON DELETE CASCADE,
  collaborator_id UUID NOT NULL REFERENCES public.collaborators(id) ON DELETE CASCADE,
  created_by UUID REFERENCES public.collaborators(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (master_id, collaborator_id)
);
ALTER TABLE public.fiore_access ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.fiore_access FROM anon, authenticated;
GRANT ALL ON public.fiore_access TO service_role;
