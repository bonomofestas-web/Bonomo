-- Visualizações personalizadas do Kanban (funis comerciais e de pós-venda).
-- Cada visualização escolhe etapas visíveis (e a ordem) e filtros. Só filtra/ordena: nunca libera lead ou etapa.
-- Visibilidade: 'private' (só o dono) ou 'shared' (todos que acessam o funil, criada só por Master/Diretoria/Gerência).
-- Isolamento por master_id. Idempotente.

CREATE TABLE IF NOT EXISTS public.funnel_views (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  master_id uuid NOT NULL,
  funnel_id uuid NOT NULL REFERENCES public.commercial_funnels (id) ON DELETE CASCADE,
  owner_id uuid NOT NULL REFERENCES public.collaborators (id) ON DELETE CASCADE,
  name text NOT NULL CHECK (length(btrim(name)) BETWEEN 1 AND 40),
  stage_ids jsonb NOT NULL DEFAULT '[]'::jsonb,
  filters jsonb NOT NULL DEFAULT '{}'::jsonb,
  visibility text NOT NULL DEFAULT 'private' CHECK (visibility IN ('private', 'shared')),
  is_default boolean NOT NULL DEFAULT false,
  position double precision NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS funnel_views_funnel_idx ON public.funnel_views (funnel_id, position);
CREATE INDEX IF NOT EXISTS funnel_views_master_idx ON public.funnel_views (master_id);
-- uma visualização padrão por funil
CREATE UNIQUE INDEX IF NOT EXISTS funnel_views_default_idx ON public.funnel_views (funnel_id) WHERE is_default;

ALTER TABLE public.funnel_views ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.funnel_views FROM anon;

-- Dono = colaborador do login (mesma função dos presets do menu; recriada aqui para não depender da ordem das migrações)
CREATE OR REPLACE FUNCTION public.f5_my_collaborator_id() RETURNS uuid
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT c.id FROM public.collaborators c
  WHERE lower(c.email) = lower(COALESCE(auth.jwt() ->> 'email', ''))
  ORDER BY c.active DESC NULLS LAST
  LIMIT 1
$$;
REVOKE ALL ON FUNCTION public.f5_my_collaborator_id() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.f5_my_collaborator_id() TO authenticated;

-- Pode compartilhar com a equipe: Master, Diretoria, Gerência (mesma regra de isUserDirector/isUserManager no app)
CREATE OR REPLACE FUNCTION public.f5_can_share_funnel_view() RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.collaborators c
    WHERE c.id = public.f5_my_collaborator_id()
      AND (
        lower(coalesce(c.role, '')) IN ('master', 'admin', 'gerencia', 'gerente', 'diretor', 'diretoria')
        OR COALESCE(c.is_dev, false)
        OR lower(coalesce(c.department, '')) IN ('diretoria', 'gerencia')
        OR COALESCE(c.sectors, '{}') && ARRAY['diretoria', 'gerencia']
        OR COALESCE(c.permissions, '[]'::jsonb) ?| ARRAY['sector:diretoria', 'sector:gerencia', 'dept:diretoria', 'dept:gerencia',
             'jobrole:diretoria:diretor', 'jobrole:diretoria:master', 'jobrole:marketing_tecnologia:head_growth']
        OR EXISTS (SELECT 1 FROM jsonb_array_elements_text(CASE WHEN jsonb_typeof(c.permissions) = 'array' THEN c.permissions ELSE '[]'::jsonb END) p WHERE p LIKE 'jobrole:gerencia:%')
      )
  )
$$;
REVOKE ALL ON FUNCTION public.f5_can_share_funnel_view() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.f5_can_share_funnel_view() TO authenticated;

DROP POLICY IF EXISTS funnel_views_read ON public.funnel_views;
CREATE POLICY funnel_views_read ON public.funnel_views FOR SELECT TO authenticated
  USING (master_id = (SELECT public.f5_current_master_id())
         AND (owner_id = (SELECT public.f5_my_collaborator_id()) OR visibility = 'shared'));

DROP POLICY IF EXISTS funnel_views_insert ON public.funnel_views;
CREATE POLICY funnel_views_insert ON public.funnel_views FOR INSERT TO authenticated
  WITH CHECK (master_id = (SELECT public.f5_current_master_id())
              AND owner_id = (SELECT public.f5_my_collaborator_id())
              AND ((visibility = 'private' AND NOT is_default) OR (SELECT public.f5_can_share_funnel_view())));

DROP POLICY IF EXISTS funnel_views_update ON public.funnel_views;
CREATE POLICY funnel_views_update ON public.funnel_views FOR UPDATE TO authenticated
  USING (master_id = (SELECT public.f5_current_master_id()) AND owner_id = (SELECT public.f5_my_collaborator_id()))
  WITH CHECK (master_id = (SELECT public.f5_current_master_id())
              AND owner_id = (SELECT public.f5_my_collaborator_id())
              AND ((visibility = 'private' AND NOT is_default) OR (SELECT public.f5_can_share_funnel_view())));

DROP POLICY IF EXISTS funnel_views_delete ON public.funnel_views;
CREATE POLICY funnel_views_delete ON public.funnel_views FOR DELETE TO authenticated
  USING (master_id = (SELECT public.f5_current_master_id()) AND owner_id = (SELECT public.f5_my_collaborator_id()));
