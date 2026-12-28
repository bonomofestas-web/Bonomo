-- Imagens que a conta envia para capas e confirmações da Agenda, com nome para reaproveitar. Idempotente.
CREATE TABLE IF NOT EXISTS public.agenda_images (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  master_id uuid NOT NULL DEFAULT public.f5_current_master_id(),
  name text NOT NULL CHECK (length(name) BETWEEN 1 AND 80),
  url text NOT NULL CHECK (length(url) BETWEEN 8 AND 1000),
  bg text NOT NULL DEFAULT '#EAEDF2' CHECK (bg ~ '^#[0-9a-fA-F]{6}$'),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS agenda_images_master ON public.agenda_images (master_id, created_at DESC);
ALTER TABLE public.agenda_images ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.agenda_images FROM anon, authenticated;
GRANT SELECT, INSERT, DELETE ON public.agenda_images TO authenticated;

DROP POLICY IF EXISTS agenda_images_read ON public.agenda_images;
CREATE POLICY agenda_images_read ON public.agenda_images FOR SELECT TO authenticated
  USING (master_id = public.f5_current_master_id());
DROP POLICY IF EXISTS agenda_images_insert ON public.agenda_images;
CREATE POLICY agenda_images_insert ON public.agenda_images FOR INSERT TO authenticated
  WITH CHECK (master_id = public.f5_current_master_id());
DROP POLICY IF EXISTS agenda_images_delete ON public.agenda_images;
CREATE POLICY agenda_images_delete ON public.agenda_images FOR DELETE TO authenticated
  USING (master_id = public.f5_current_master_id() AND public.f5_current_collaborator_id() = public.f5_current_master_id());
