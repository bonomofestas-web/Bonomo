-- Registros do Fiore: ao final de cada conversa o Fiore salva um resumo do que aconteceu com aquele numero.
-- Por numero (contact_id) e por Master (master_id). Serve de memoria de consulta para o Fiore, nao de treinamento:
-- o cliente nunca ensina nada ao Fiore. RLS ligada e sem policy: so o servidor.
CREATE TABLE IF NOT EXISTS public.fiore_records (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  master_id UUID NOT NULL REFERENCES public.collaborators(id) ON DELETE CASCADE,
  contact_id UUID NOT NULL REFERENCES public.fiore_contacts(id) ON DELETE CASCADE,
  summary TEXT NOT NULL,
  started_at TIMESTAMPTZ,
  ended_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  duration_minutes INTEGER,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_fiore_records_contact ON public.fiore_records (master_id, contact_id, ended_at DESC);
ALTER TABLE public.fiore_records ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.fiore_records FROM anon, authenticated;
GRANT ALL ON public.fiore_records TO service_role;
