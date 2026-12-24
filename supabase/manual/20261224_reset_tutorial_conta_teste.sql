-- Reinicia SÓ o tutorial de uma conta de teste. Não mexe em senha, is_first_access nem cadastro da casa.
-- Rodar depois da migração 20270121110000 (colunas pwa_install e tour_device). Confirme o e-mail abaixo antes de rodar.
-- Para ensaiar, troque COMMIT por ROLLBACK no fim.
BEGIN;
CREATE TABLE IF NOT EXISTS public.tour_reset_bkp_20261224 AS SELECT id, email, tour_seen_at, pwa_install, tour_device, now() AS saved_at FROM public.collaborators WHERE false;
INSERT INTO public.tour_reset_bkp_20261224 (id, email, tour_seen_at, pwa_install, tour_device, saved_at)
SELECT id, email, tour_seen_at, pwa_install, tour_device, now() FROM public.collaborators WHERE lower(email) = lower('ladolcecouto@gmail.com') AND lower(role) = 'master';

UPDATE public.collaborators SET tour_seen_at = NULL, pwa_install = NULL, tour_device = NULL
 WHERE lower(email) = lower('ladolcecouto@gmail.com') AND lower(role) = 'master';

SELECT id, email, tour_seen_at, pwa_install, tour_device FROM public.collaborators WHERE lower(email) = lower('ladolcecouto@gmail.com');
COMMIT;
