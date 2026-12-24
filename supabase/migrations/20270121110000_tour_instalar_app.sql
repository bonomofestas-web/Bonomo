-- Primeiro acesso no celular: guarda se a pessoa instalou o app (PWA) e onde prefere fazer o tutorial (celular ou computador).
-- Só a própria pessoa lê e grava (pelo id da ficha da sessão). Sem policy aberta. Idempotente.
ALTER TABLE public.collaborators ADD COLUMN IF NOT EXISTS pwa_install TEXT CHECK (pwa_install IN ('done', 'skipped'));
ALTER TABLE public.collaborators ADD COLUMN IF NOT EXISTS tour_device TEXT CHECK (tour_device IN ('computer', 'phone'));

CREATE OR REPLACE FUNCTION public.f5_tour_state() RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT jsonb_build_object('pending', public.f5_tour_pending(),
    'pwa_install', (SELECT c.pwa_install FROM public.collaborators c WHERE c.id = public.f5_current_collaborator_id()),
    'tour_device', (SELECT c.tour_device FROM public.collaborators c WHERE c.id = public.f5_current_collaborator_id()))
$$;

CREATE OR REPLACE FUNCTION public.f5_pwa_install_set(p_value TEXT) RETURNS void
LANGUAGE sql SECURITY DEFINER SET search_path = public AS $$
  UPDATE public.collaborators SET pwa_install = CASE WHEN p_value IN ('done', 'skipped') THEN p_value ELSE NULL END
   WHERE id = public.f5_current_collaborator_id()
$$;

CREATE OR REPLACE FUNCTION public.f5_tour_device_set(p_value TEXT) RETURNS void
LANGUAGE sql SECURITY DEFINER SET search_path = public AS $$
  UPDATE public.collaborators SET tour_device = CASE WHEN p_value IN ('computer', 'phone') THEN p_value ELSE NULL END
   WHERE id = public.f5_current_collaborator_id()
$$;

REVOKE ALL ON FUNCTION public.f5_tour_state(), public.f5_pwa_install_set(TEXT), public.f5_tour_device_set(TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.f5_tour_state(), public.f5_pwa_install_set(TEXT), public.f5_tour_device_set(TEXT) TO authenticated;
NOTIFY pgrst, 'reload schema';
