-- SDR nunca ativa, reativa, troca ou desativa o agente, mesmo com o setor Gerencia marcado ou papel admin.
-- So passa se for tambem gerente comercial ou da diretoria. Idempotente.

CREATE OR REPLACE FUNCTION public.f5_is_commercial_manager(p_collab uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS (
    SELECT 1 FROM collaborators c
    CROSS JOIN LATERAL (SELECT CASE WHEN jsonb_typeof(c.permissions) = 'array' THEN c.permissions ELSE '[]'::jsonb END AS p) j
     WHERE c.id = p_collab AND COALESCE(c.active, true) AND NOT COALESCE(c.is_agent, false)
       AND (
         -- diretoria e gerente comercial
         lower(COALESCE(c.role, '')) IN ('master', 'diretor', 'diretoria', 'dev') OR COALESCE(c.is_dev, false)
         OR 'diretoria' = ANY (COALESCE(c.sectors, '{}'::text[]))
         OR EXISTS (SELECT 1 FROM jsonb_array_elements_text(j.p) x(v)
                     WHERE x.v IN ('jobrole:comercial:gerente', 'jobrole:marketing_tecnologia:head_growth') OR x.v LIKE 'jobrole:diretoria:%')
         -- gerencia geral, desde que nao seja SDR
         OR (
           (lower(COALESCE(c.role, '')) IN ('admin', 'gerencia') OR 'gerencia' = ANY (COALESCE(c.sectors, '{}'::text[])))
           AND lower(COALESCE(c.role, '')) <> 'sdr' AND NOT (j.p ? 'jobrole:comercial:sdr')
         )
       )
  )
$$;
REVOKE ALL ON FUNCTION public.f5_is_commercial_manager(uuid) FROM PUBLIC, anon, authenticated;
