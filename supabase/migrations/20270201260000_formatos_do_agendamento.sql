-- Formatos principais do "Agendamento" padrão, por conta (os demais ficam em "Outros"). Só o dono grava. Idempotente.
CREATE TABLE IF NOT EXISTS public.agenda_standard_formats (
  master_id uuid PRIMARY KEY DEFAULT public.f5_current_master_id(),
  formats jsonb NOT NULL CHECK (jsonb_typeof(formats) = 'array' AND length(formats::text) <= 1000),
  updated_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.agenda_standard_formats ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.agenda_standard_formats FROM anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.agenda_standard_formats TO authenticated;

DROP POLICY IF EXISTS agenda_standard_formats_read ON public.agenda_standard_formats;
CREATE POLICY agenda_standard_formats_read ON public.agenda_standard_formats FOR SELECT TO authenticated
  USING (master_id = public.f5_current_master_id());

DROP POLICY IF EXISTS agenda_standard_formats_write ON public.agenda_standard_formats;
CREATE POLICY agenda_standard_formats_write ON public.agenda_standard_formats FOR ALL TO authenticated
  USING (master_id = public.f5_current_master_id() AND public.f5_current_collaborator_id() = public.f5_current_master_id())
  WITH CHECK (master_id = public.f5_current_master_id() AND public.f5_current_collaborator_id() = public.f5_current_master_id());
