-- Devolve o estado do tutorial salvo no backup do reset.
BEGIN;
UPDATE public.collaborators c SET tour_seen_at = b.tour_seen_at, pwa_install = b.pwa_install, tour_device = b.tour_device
  FROM public.tour_reset_bkp_20261224 b WHERE b.id = c.id;
COMMIT;
