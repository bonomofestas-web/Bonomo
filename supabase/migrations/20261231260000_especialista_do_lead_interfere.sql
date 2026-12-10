-- O especialista (closer) DO LEAD sempre conversa e assume, mesmo fora da lista "quem pode interferir no agente".
-- Os demais continuam seguindo a regra do funil. Idempotente.

CREATE OR REPLACE FUNCTION public.f5_agent_can_intervene_lead(p_collab uuid, p_lead uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS (
    SELECT 1 FROM leads l JOIN collaborators c ON c.id = p_collab AND COALESCE(c.master_id, c.id) = l.master_id
     WHERE l.id = p_lead AND COALESCE(c.active, true) AND NOT COALESCE(c.is_agent, false)
       AND (l.closer_id::text = c.id::text OR public.f5_agent_can_intervene(c.id, l.funnel_id))
  )
$$;
REVOKE ALL ON FUNCTION public.f5_agent_can_intervene_lead(uuid, uuid) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.f5_agent_assert_intervene_lead(p_lead uuid)
RETURNS void LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NOT public.f5_agent_can_intervene_lead(public.f5_current_collaborator_id(), p_lead) THEN
    RAISE EXCEPTION 'Voce nao tem permissao para interferir no agente de IA deste funil.';
  END IF;
END $$;
REVOKE ALL ON FUNCTION public.f5_agent_assert_intervene_lead(uuid) FROM PUBLIC, anon, authenticated;

-- troca so a checagem dentro das funcoes ja existentes (o restante delas fica igual)
DO $$
DECLARE
  r record; v_def text; v_new text;
BEGIN
  FOR r IN SELECT * FROM (VALUES
    ('f5_agent_on_activity', 'f5_agent_can_intervene(NEW.author_id, v_funnel)', 'f5_agent_can_intervene_lead(NEW.author_id, NEW.lead_id)'),
    ('f5_agent_on_appointment', 'f5_agent_can_intervene(f5_current_collaborator_id(), (SELECT funnel_id FROM leads WHERE id = NEW.lead_id))', 'f5_agent_can_intervene_lead(f5_current_collaborator_id(), NEW.lead_id)'),
    ('f5_agent_on_lead', 'f5_agent_can_intervene(f5_current_collaborator_id(), NEW.funnel_id)', '(f5_agent_can_intervene(f5_current_collaborator_id(), NEW.funnel_id) OR NEW.closer_id::text = f5_current_collaborator_id()::text)'),
    ('f5_agent_take', 'f5_agent_assert_intervene(v_funnel)', 'f5_agent_assert_intervene_lead(p_lead)'),
    ('f5_agent_stop', 'f5_agent_assert_intervene(v_funnel)', 'f5_agent_assert_intervene_lead(p_lead)'),
    ('f5_agent_release', 'f5_agent_assert_intervene(l.funnel_id)', 'f5_agent_assert_intervene_lead(p_lead)')
  ) AS t(fn, old, new) LOOP
    SELECT pg_get_functiondef(p.oid) INTO v_def FROM pg_proc p WHERE p.proname = r.fn AND p.pronamespace = 'public'::regnamespace;
    IF v_def IS NULL THEN RAISE EXCEPTION 'Funcao % nao encontrada.', r.fn; END IF;
    CONTINUE WHEN position(r.new IN v_def) > 0;
    v_new := replace(v_def, r.old, r.new);
    IF v_new = v_def THEN RAISE EXCEPTION 'Funcao % diferente do esperado; nada foi alterado.', r.fn; END IF;
    EXECUTE v_new;
  END LOOP;
END $$;
