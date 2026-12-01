-- Presets pessoais do menu lateral (ordem e seções visíveis). Cada pessoa só vê e grava os próprios.
-- O preset só reordena/esconde o que a pessoa já pode ver: o acesso continua decidido pelo sistema.
-- Idempotente.

CREATE TABLE IF NOT EXISTS public.user_menu_presets (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  master_id uuid NOT NULL,
  user_id uuid NOT NULL REFERENCES public.collaborators (id) ON DELETE CASCADE,
  name text NOT NULL CHECK (length(btrim(name)) BETWEEN 1 AND 40),
  sections jsonb NOT NULL DEFAULT '[]'::jsonb,
  hidden jsonb NOT NULL DEFAULT '[]'::jsonb,
  is_active boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS user_menu_presets_user_idx ON public.user_menu_presets (user_id);

ALTER TABLE public.user_menu_presets ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.user_menu_presets FROM anon;

-- Dono do preset = colaborador do e-mail do login, dentro do próprio Master
CREATE OR REPLACE FUNCTION public.f5_my_collaborator_id() RETURNS uuid
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT c.id FROM public.collaborators c
  WHERE lower(c.email) = lower(COALESCE(auth.jwt() ->> 'email', ''))
  ORDER BY c.active DESC NULLS LAST
  LIMIT 1
$$;
REVOKE ALL ON FUNCTION public.f5_my_collaborator_id() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.f5_my_collaborator_id() TO authenticated;

DROP POLICY IF EXISTS user_menu_presets_own ON public.user_menu_presets;
CREATE POLICY user_menu_presets_own ON public.user_menu_presets FOR ALL TO authenticated
  USING (user_id = (SELECT public.f5_my_collaborator_id()) AND master_id = (SELECT public.f5_current_master_id()))
  WITH CHECK (user_id = (SELECT public.f5_my_collaborator_id()) AND master_id = (SELECT public.f5_current_master_id()));
