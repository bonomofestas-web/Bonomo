-- Fiore: vinculo opcional do numero a um usuario (diretor/gerente) e boas-vindas uma unica vez.
-- - fiore_contacts.collaborator_id: usuario vinculado (opcional). Vinculado = ganha a aba Assistente e so enxerga as unidades dele.
-- - fiore_contacts.welcomed_at: marca que o webhook de boas-vindas ja foi gerado (acontece uma unica vez por cadastro).
-- - fiore_queue.kind aceita 'welcome'.
ALTER TABLE public.fiore_contacts ADD COLUMN IF NOT EXISTS collaborator_id UUID REFERENCES public.collaborators(id) ON DELETE SET NULL;
ALTER TABLE public.fiore_contacts ADD COLUMN IF NOT EXISTS welcomed_at TIMESTAMPTZ;
UPDATE public.fiore_contacts SET welcomed_at = now() WHERE welcomed_at IS NULL; -- cadastros anteriores nao recebem boas-vindas
CREATE INDEX IF NOT EXISTS idx_fiore_contacts_collab ON public.fiore_contacts (collaborator_id) WHERE collaborator_id IS NOT NULL;

ALTER TABLE public.fiore_queue DROP CONSTRAINT IF EXISTS fiore_queue_kind_check;
ALTER TABLE public.fiore_queue ADD CONSTRAINT fiore_queue_kind_check CHECK (kind IN ('message', 'task', 'welcome'));
