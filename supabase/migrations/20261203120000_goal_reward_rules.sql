-- Ganhos das metas individuais (remuneração variável): regras por colaborador.
-- Quem vê: a própria pessoa e a Diretoria/Master. Quem grava: só Diretoria/Master (gerência NÃO).
-- Isolamento por master_id. Idempotente.

CREATE TABLE IF NOT EXISTS public.goal_reward_rules (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  master_id uuid NOT NULL,
  collaborator_id uuid NOT NULL REFERENCES public.collaborators (id) ON DELETE CASCADE,
  venue_id uuid NULL,
  period_id uuid NULL,
  name text NOT NULL CHECK (length(btrim(name)) BETWEEN 1 AND 60),
  kind text NOT NULL CHECK (kind IN ('per_unit', 'percent_tiers', 'levels', 'goal_bonus', 'trigger_bonus')),
  metric text NOT NULL CHECK (metric IN ('scheduled', 'attendances', 'closings', 'revenue', 'entries', 'upsell_revenue', 'upsell_count', 'team_revenue', 'team_closings')),
  config jsonb NOT NULL DEFAULT '{}'::jsonb,
  active boolean NOT NULL DEFAULT true,
  created_by uuid NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS goal_reward_rules_collab_idx ON public.goal_reward_rules (collaborator_id) WHERE active;
CREATE INDEX IF NOT EXISTS goal_reward_rules_master_idx ON public.goal_reward_rules (master_id);

ALTER TABLE public.goal_reward_rules ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.goal_reward_rules FROM anon;

CREATE OR REPLACE FUNCTION public.f5_my_collaborator_id() RETURNS uuid
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT c.id FROM public.collaborators c
  WHERE lower(c.email) = lower(COALESCE(auth.jwt() ->> 'email', ''))
  ORDER BY c.active DESC NULLS LAST
  LIMIT 1
$$;
REVOKE ALL ON FUNCTION public.f5_my_collaborator_id() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.f5_my_collaborator_id() TO authenticated;

-- Master ou Diretoria (mesma regra de isUserDirector no app). Gerência fica de fora.
CREATE OR REPLACE FUNCTION public.f5_is_director() RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.collaborators c
    WHERE c.id = public.f5_my_collaborator_id()
      AND (
        lower(coalesce(c.role, '')) IN ('master', 'diretor', 'diretoria')
        OR COALESCE(c.is_dev, false)
        OR lower(coalesce(c.department, '')) = 'diretoria'
        OR 'diretoria' = ANY (COALESCE(c.sectors, '{}'))
        OR COALESCE(c.permissions, '[]'::jsonb) ?| ARRAY['sector:diretoria', 'dept:diretoria', 'jobrole:diretoria:diretor', 'jobrole:diretoria:master', 'jobrole:marketing_tecnologia:head_growth']
      )
  )
$$;
REVOKE ALL ON FUNCTION public.f5_is_director() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.f5_is_director() TO authenticated;

DROP POLICY IF EXISTS goal_reward_rules_read ON public.goal_reward_rules;
CREATE POLICY goal_reward_rules_read ON public.goal_reward_rules FOR SELECT TO authenticated
  USING (master_id = (SELECT public.f5_current_master_id())
         AND (collaborator_id = (SELECT public.f5_my_collaborator_id()) OR (SELECT public.f5_is_director())));

DROP POLICY IF EXISTS goal_reward_rules_write ON public.goal_reward_rules;
CREATE POLICY goal_reward_rules_write ON public.goal_reward_rules FOR ALL TO authenticated
  USING (master_id = (SELECT public.f5_current_master_id()) AND (SELECT public.f5_is_director()))
  WITH CHECK (master_id = (SELECT public.f5_current_master_id()) AND (SELECT public.f5_is_director()));
