-- Lead em standby ou aguardando a equipe (agente nao esta conduzindo): qualquer pessoa da conta trabalha normalmente,
-- e o que ela fizer conta como atendimento. A regra "quem pode interferir" vale so com o lead nas maos do agente. Idempotente.

CREATE OR REPLACE FUNCTION public.f5_agent_can_intervene_lead(p_collab uuid, p_lead uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS (
    SELECT 1 FROM leads l JOIN collaborators c ON c.id = p_collab AND COALESCE(c.master_id, c.id) = l.master_id
     WHERE l.id = p_lead AND COALESCE(c.active, true) AND NOT COALESCE(c.is_agent, false)
       AND (
         l.closer_id::text = c.id::text
         OR EXISTS (SELECT 1 FROM agent_lead_state s WHERE s.lead_id = l.id AND s.owner = 'human')
         OR public.f5_agent_can_intervene(c.id, l.funnel_id)
       )
  )
$$;
REVOKE ALL ON FUNCTION public.f5_agent_can_intervene_lead(uuid, uuid) FROM PUBLIC, anon, authenticated;

-- mudanca de etapa/ficha pela equipe: mesma regra
DO $$
DECLARE
  v_def text; v_new text;
  v_old CONSTANT text := '(f5_agent_can_intervene(f5_current_collaborator_id(), NEW.funnel_id) OR NEW.closer_id::text = f5_current_collaborator_id()::text)';
  v_add CONSTANT text := '(f5_agent_can_intervene(f5_current_collaborator_id(), NEW.funnel_id) OR NEW.closer_id::text = f5_current_collaborator_id()::text OR f5_agent_can_intervene_lead(f5_current_collaborator_id(), NEW.id))';
BEGIN
  SELECT pg_get_functiondef(p.oid) INTO v_def FROM pg_proc p WHERE p.proname = 'f5_agent_on_lead' AND p.pronamespace = 'public'::regnamespace;
  IF v_def IS NULL THEN RAISE EXCEPTION 'Funcao f5_agent_on_lead nao encontrada.'; END IF;
  IF position(v_add IN v_def) = 0 THEN
    v_new := replace(v_def, v_old, v_add);
    IF v_new = v_def THEN RAISE EXCEPTION 'Funcao f5_agent_on_lead diferente do esperado; nada foi alterado.'; END IF;
    EXECUTE v_new;
  END IF;
END $$;
