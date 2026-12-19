-- ==============================================================================
-- F5 SYSTEM • APRESENTAÇÃO NO PRIMEIRO ACESSO
-- Guarda só se a pessoa já viu o passeio guiado. Os dados de exemplo ficam no navegador e não vêm para o banco.
-- Quem já usa o sistema é marcado como visto: só acessos novos recebem a apresentação. Idempotente.
-- ==============================================================================
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'collaborators' AND column_name = 'tour_seen_at') THEN
    ALTER TABLE public.collaborators ADD COLUMN tour_seen_at timestamptz;
    UPDATE public.collaborators SET tour_seen_at = now();
  END IF;
END $$;

-- Só a própria pessoa logada lê e marca. Contas da plataforma e de desenvolvimento ficam de fora.
CREATE OR REPLACE FUNCTION public.f5_tour_pending() RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.collaborators c
    WHERE c.id = public.f5_current_collaborator_id() AND c.tour_seen_at IS NULL AND lower(c.role) <> 'dev' AND NOT COALESCE(c.is_agent, false)
      AND NOT EXISTS (SELECT 1 FROM public.platform_admins pa WHERE pa.collaborator_id = c.id))
$$;

CREATE OR REPLACE FUNCTION public.f5_tour_done() RETURNS void
LANGUAGE sql SECURITY DEFINER SET search_path = public AS $$
  -- a apresentação é o primeiro acesso: ao terminar, o menu é liberado
  UPDATE public.collaborators SET tour_seen_at = now(), is_first_access = false, activated_at = COALESCE(activated_at, now())
  WHERE id = public.f5_current_collaborator_id() AND tour_seen_at IS NULL
$$;

REVOKE ALL ON FUNCTION public.f5_tour_pending(), public.f5_tour_done() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.f5_tour_pending(), public.f5_tour_done() TO authenticated;

NOTIFY pgrst, 'reload schema';
