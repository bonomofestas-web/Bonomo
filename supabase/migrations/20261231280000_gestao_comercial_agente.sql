-- Gestao do comercial (gerente comercial, gerencia geral, diretoria, Master): so ela ativa, reativa,
-- troca, desativa ou poe o agente em Standby. Assumir continua com a regra de quem pode interferir. Idempotente.

CREATE OR REPLACE FUNCTION public.f5_is_commercial_manager(p_collab uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS (
    SELECT 1 FROM collaborators c
     WHERE c.id = p_collab AND COALESCE(c.active, true) AND NOT COALESCE(c.is_agent, false)
       AND (
         lower(COALESCE(c.role, '')) IN ('master', 'admin', 'gerencia', 'diretor', 'diretoria', 'dev') OR COALESCE(c.is_dev, false)
         OR COALESCE(c.sectors, '{}'::text[]) && ARRAY['diretoria', 'gerencia']
         OR EXISTS (
           SELECT 1 FROM jsonb_array_elements_text(CASE WHEN jsonb_typeof(c.permissions) = 'array' THEN c.permissions ELSE '[]'::jsonb END) p(v)
            WHERE p.v IN ('jobrole:comercial:gerente', 'jobrole:marketing_tecnologia:head_growth') OR p.v LIKE 'jobrole:diretoria:%'
         )
       )
  )
$$;
REVOKE ALL ON FUNCTION public.f5_is_commercial_manager(uuid) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.f5_agent_assert_manage()
RETURNS void LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NOT public.f5_is_commercial_manager(public.f5_current_collaborator_id()) THEN
    RAISE EXCEPTION 'Somente o gerente comercial ou a diretoria ativam, trocam ou desativam o agente.';
  END IF;
END $$;
REVOKE ALL ON FUNCTION public.f5_agent_assert_manage() FROM PUBLIC, anon, authenticated;

DO $$
DECLARE
  r record; v_def text; v_new text;
BEGIN
  FOR r IN SELECT * FROM (VALUES
    ('f5_agent_release', 'PERFORM f5_agent_assert_intervene_lead(p_lead);', 'PERFORM f5_agent_assert_intervene_lead(p_lead); PERFORM f5_agent_assert_manage();'),
    ('f5_agent_stop', 'PERFORM f5_agent_assert_intervene_lead(p_lead);', 'PERFORM f5_agent_assert_intervene_lead(p_lead); PERFORM f5_agent_assert_manage();'),
    ('f5_agent_standby', 'PERFORM f5_agent_assert_intervene(l.funnel_id);', 'PERFORM f5_agent_assert_intervene(l.funnel_id); PERFORM f5_agent_assert_manage();'),
    -- gerente comercial tambem pode usar o Standby
    ('f5_agent_standby', 'IF NOT EXISTS (', 'IF NOT public.f5_is_commercial_manager(v_me) AND NOT EXISTS ('),
    -- gerente comercial que tambem e SDR nao fica preso pela regra do funil
    ('f5_agent_can_intervene', 'c.permissions ? ''jobrole:comercial:closer''', 'c.permissions ?| ARRAY[''jobrole:comercial:closer'', ''jobrole:comercial:gerente'']')
  ) AS t(fn, old, new) LOOP
    SELECT pg_get_functiondef(p.oid) INTO v_def FROM pg_proc p WHERE p.proname = r.fn AND p.pronamespace = 'public'::regnamespace;
    IF v_def IS NULL THEN RAISE EXCEPTION 'Funcao % nao encontrada.', r.fn; END IF;
    CONTINUE WHEN position(r.new IN v_def) > 0;
    v_new := replace(v_def, r.old, r.new);
    IF v_new = v_def THEN RAISE EXCEPTION 'Funcao % diferente do esperado; nada foi alterado.', r.fn; END IF;
    EXECUTE v_new;
  END LOOP;
END $$;
