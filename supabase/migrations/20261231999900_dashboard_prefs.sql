-- Personalização dos dashboards: cada pessoa guarda o que quer ver em cada tela (principal, agendamento, pipeline, equipe).
CREATE TABLE IF NOT EXISTS public.dashboard_prefs (
  master_id UUID NOT NULL,
  user_id TEXT NOT NULL,
  scope TEXT NOT NULL,
  config JSONB NOT NULL DEFAULT '{}'::jsonb,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (master_id, user_id, scope)
);

ALTER TABLE public.dashboard_prefs ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "dashboard_prefs_master_isolation" ON public.dashboard_prefs;
CREATE POLICY "dashboard_prefs_master_isolation"
  ON public.dashboard_prefs
  FOR ALL
  TO authenticated
  USING (master_id = public.f5_current_master_id())
  WITH CHECK (master_id = public.f5_current_master_id());

REVOKE ALL ON public.dashboard_prefs FROM anon;
GRANT ALL ON public.dashboard_prefs TO authenticated, service_role;
