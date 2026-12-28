-- ==============================================================================
-- F5 SYSTEM • COMO CADA UM VÊ A AGENDA
--   agenda_mark_prefs  por tipo de item: capa, linha simples ou oculto.
--   scope = id da pessoa (a visão dela) ou 'default' (padrão do espaço, só o dono grava).
-- Escopo por master_id. Idempotente.
-- ==============================================================================
CREATE TABLE IF NOT EXISTS public.agenda_mark_prefs (
  master_id uuid NOT NULL DEFAULT public.f5_current_master_id(),
  scope text NOT NULL CHECK (length(scope) BETWEEN 3 AND 60),
  marks jsonb NOT NULL CHECK (jsonb_typeof(marks) = 'object' AND length(marks::text) <= 12000),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (master_id, scope)
);
ALTER TABLE public.agenda_mark_prefs ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.agenda_mark_prefs FROM anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.agenda_mark_prefs TO authenticated;

DROP POLICY IF EXISTS agenda_mark_prefs_read ON public.agenda_mark_prefs;
CREATE POLICY agenda_mark_prefs_read ON public.agenda_mark_prefs FOR SELECT TO authenticated
  USING (master_id = public.f5_current_master_id() AND (scope = 'default' OR scope = public.f5_current_collaborator_id()::text));

DROP POLICY IF EXISTS agenda_mark_prefs_write ON public.agenda_mark_prefs;
CREATE POLICY agenda_mark_prefs_write ON public.agenda_mark_prefs FOR ALL TO authenticated
  USING (master_id = public.f5_current_master_id()
    AND (scope = public.f5_current_collaborator_id()::text OR (scope = 'default' AND public.f5_current_collaborator_id() = public.f5_current_master_id())))
  WITH CHECK (master_id = public.f5_current_master_id()
    AND (scope = public.f5_current_collaborator_id()::text OR (scope = 'default' AND public.f5_current_collaborator_id() = public.f5_current_master_id())));
