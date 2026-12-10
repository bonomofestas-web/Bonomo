-- A trava do agente de IA vale somente para quem e SDR (e nao e tambem Especialista).
-- Vendedores e demais cargos nunca ficam so olhando por causa do agente. Idempotente.

CREATE OR REPLACE FUNCTION public.f5_agent_can_intervene(p_collab UUID, p_funnel UUID)
RETURNS BOOLEAN LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS (
    SELECT 1 FROM collaborators c JOIN commercial_funnels f ON f.id = p_funnel AND f.master_id = COALESCE(c.master_id, c.id)
     WHERE c.id = p_collab AND COALESCE(c.active, true) AND NOT COALESCE(c.is_agent, false)
       AND (
         -- nao e SDR, ou tambem e Especialista: sempre pode
         NOT (lower(COALESCE(c.role, '')) = 'sdr' OR COALESCE(jsonb_typeof(c.permissions) = 'array' AND c.permissions ? 'jobrole:comercial:sdr', false))
         OR COALESCE(jsonb_typeof(c.permissions) = 'array' AND c.permissions ? 'jobrole:comercial:closer', false)
         OR lower(COALESCE(c.role, '')) IN ('master', 'admin', 'diretor', 'diretoria', 'dev') OR COALESCE(c.is_dev, false)
         OR 'diretoria' = ANY (COALESCE(c.sectors, '{}'::text[]))
         OR NOT (f.agent_rules ? 'intervener_roles' OR f.agent_rules ? 'intervener_ids')
         OR (jsonb_typeof(f.agent_rules -> 'intervener_ids') = 'array' AND f.agent_rules -> 'intervener_ids' ? c.id::text)
         OR EXISTS (
           SELECT 1 FROM jsonb_array_elements_text(CASE WHEN jsonb_typeof(f.agent_rules -> 'intervener_roles') = 'array' THEN f.agent_rules -> 'intervener_roles' ELSE '[]'::jsonb END) r(v)
            WHERE (jsonb_typeof(c.permissions) = 'array' AND c.permissions ? ('jobrole:' || r.v))
               OR (r.v = 'gerencia' AND 'gerencia' = ANY (COALESCE(c.sectors, '{}'::text[])))
         )
       )
  )
$$;
REVOKE ALL ON FUNCTION public.f5_agent_can_intervene(UUID, UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.f5_agent_can_intervene(UUID, UUID) TO authenticated, service_role;
