-- Modo TV: biblioteca de audios dos avisos (guardados por conta e reaproveitados entre as telas)
BEGIN;
CREATE TABLE IF NOT EXISTS public.tv_media (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  master_id UUID NOT NULL,
  name TEXT NOT NULL,
  url TEXT NOT NULL,
  duration_seconds INT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_tv_media_master ON public.tv_media (master_id, created_at DESC);
ALTER TABLE public.tv_media ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "tv_media_manage" ON public.tv_media;
CREATE POLICY "tv_media_manage" ON public.tv_media
  FOR ALL TO authenticated
  USING (master_id = public.f5_current_master_id() AND public.f5_can_share_funnel_view())
  WITH CHECK (master_id = public.f5_current_master_id() AND public.f5_can_share_funnel_view());
REVOKE ALL ON public.tv_media FROM anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.tv_media TO authenticated;
COMMIT;
