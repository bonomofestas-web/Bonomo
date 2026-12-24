-- Reinicia só o onboarding de ladolcecouto@gmail.com (senha e cadastro intactos). Desfazer: tabela tour_reset_bkp_20261224b.
BEGIN;
CREATE TABLE IF NOT EXISTS public.tour_reset_bkp_20261224b AS SELECT id, email, tour_seen_at, pwa_install, tour_device, now() AS saved_at FROM public.collaborators WHERE false;
INSERT INTO public.tour_reset_bkp_20261224b SELECT id, email, tour_seen_at, pwa_install, tour_device, now() FROM public.collaborators WHERE lower(email) = 'ladolcecouto@gmail.com' AND lower(role) = 'master';
UPDATE public.collaborators SET tour_seen_at = NULL, pwa_install = NULL, tour_device = NULL WHERE lower(email) = 'ladolcecouto@gmail.com' AND lower(role) = 'master';
SELECT email, tour_seen_at, pwa_install, tour_device FROM public.collaborators WHERE lower(email) = 'ladolcecouto@gmail.com';
COMMIT;
