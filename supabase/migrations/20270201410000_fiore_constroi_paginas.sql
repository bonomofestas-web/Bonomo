-- Fiore constrói páginas: quem está com a construção, os passos para a tela reproduzir e a trava do rascunho. Idempotente.

ALTER TABLE public.landing_pages ADD COLUMN IF NOT EXISTS builder text;
ALTER TABLE public.landing_pages ADD COLUMN IF NOT EXISTS builder_contact_id uuid REFERENCES public.fiore_contacts(id) ON DELETE SET NULL;
ALTER TABLE public.landing_pages ADD COLUMN IF NOT EXISTS builder_seen_at timestamptz;
ALTER TABLE public.landing_pages DROP CONSTRAINT IF EXISTS landing_pages_builder_check;
ALTER TABLE public.landing_pages ADD CONSTRAINT landing_pages_builder_check CHECK (builder IS NULL OR builder IN ('fiore', 'person'));

CREATE TABLE IF NOT EXISTS public.landing_build_steps (
  id         bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  master_id  uuid NOT NULL REFERENCES public.spaces(id) ON DELETE CASCADE,
  page_id    uuid NOT NULL REFERENCES public.landing_pages(id) ON DELETE CASCADE,
  step       jsonb NOT NULL CHECK (pg_column_size(step) < 300000),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS landing_build_steps_page_idx ON public.landing_build_steps (page_id, id);

-- leitura só da própria conta por quem edita sites; escrita só do servidor
ALTER TABLE public.landing_build_steps ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.landing_build_steps FROM anon, authenticated;
GRANT SELECT ON public.landing_build_steps TO authenticated;
GRANT ALL ON public.landing_build_steps TO service_role;
DROP POLICY IF EXISTS landing_build_steps_read ON public.landing_build_steps;
CREATE POLICY landing_build_steps_read ON public.landing_build_steps FOR SELECT TO authenticated
  USING (master_id = public.f5_current_master_id() AND public.f5_can_edit_sites());

-- enquanto o Fiore está com a página, a tela não grava por cima: primeiro a pessoa assume
CREATE OR REPLACE FUNCTION public.trg_landing_pages_fiore_lock() RETURNS trigger
LANGUAGE plpgsql SET search_path = public AS $$
BEGIN
  IF OLD.builder = 'fiore' AND COALESCE(auth.role(), '') = 'authenticated'
     AND (NEW.draft IS DISTINCT FROM OLD.draft OR NEW.published IS DISTINCT FROM OLD.published AND NEW.published IS NOT NULL) THEN
    RAISE EXCEPTION 'O Fiore está construindo esta página. Clique em Assumir para editar.' USING ERRCODE = 'P0001';
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS landing_pages_fiore_lock ON public.landing_pages;
CREATE TRIGGER landing_pages_fiore_lock BEFORE UPDATE ON public.landing_pages FOR EACH ROW EXECUTE FUNCTION public.trg_landing_pages_fiore_lock();

DO $$ BEGIN
  PERFORM cron.schedule('f5-landing-build-steps-purge', '40 6 * * *', $job$
    DELETE FROM public.landing_build_steps WHERE created_at < now() - interval '7 days';
  $job$);
END $$;

NOTIFY pgrst, 'reload schema';
