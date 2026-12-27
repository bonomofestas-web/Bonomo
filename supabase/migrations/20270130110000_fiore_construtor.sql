-- Fiore Construtor: propostas aguardando aprovação no WhatsApp e histórico de 7 dias para desfazer.
-- Só o servidor acessa (RLS sem políticas). Idempotente.

CREATE TABLE IF NOT EXISTS public.fiore_proposals (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  master_id UUID NOT NULL REFERENCES public.collaborators(id) ON DELETE CASCADE,
  contact_id UUID NOT NULL REFERENCES public.fiore_contacts(id) ON DELETE CASCADE,
  phone TEXT NOT NULL,
  code TEXT NOT NULL,
  operations JSONB,
  plan JSONB NOT NULL,
  summary TEXT NOT NULL,
  needs_typed BOOLEAN NOT NULL DEFAULT false,
  venue_ids TEXT[],
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'done', 'rejected', 'expired', 'failed')),
  expires_at TIMESTAMPTZ NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_fiore_proposals_phone ON public.fiore_proposals (phone, code, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_fiore_proposals_contact ON public.fiore_proposals (contact_id, status);

CREATE TABLE IF NOT EXISTS public.fiore_changes (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  master_id UUID NOT NULL REFERENCES public.collaborators(id) ON DELETE CASCADE,
  proposal_id UUID,
  contact_id UUID,
  actor_name TEXT,
  kind TEXT NOT NULL,
  target_id TEXT NOT NULL,
  target_name TEXT,
  before JSONB,
  after JSONB,
  description TEXT NOT NULL,
  undone_at TIMESTAMPTZ,
  undone_by TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_fiore_changes_master ON public.fiore_changes (master_id, created_at DESC);

ALTER TABLE public.fiore_proposals ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.fiore_changes ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.fiore_proposals, public.fiore_changes FROM anon, authenticated;
GRANT ALL ON public.fiore_proposals, public.fiore_changes TO service_role;

DO $$ BEGIN
  PERFORM cron.schedule('f5-fiore-history-purge', '30 6 * * *', $job$
    DELETE FROM public.fiore_changes WHERE created_at < now() - interval '7 days';
    DELETE FROM public.fiore_proposals WHERE created_at < now() - interval '7 days';
  $job$);
END $$;

NOTIFY pgrst, 'reload schema';
