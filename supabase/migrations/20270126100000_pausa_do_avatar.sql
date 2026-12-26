-- ==============================================================================
-- F5 SYSTEM • PAUSA DO AVATAR (Standby ou somente humano)
-- Pausar (Standby, desativar, assumir) é só de Diretoria, Gerente geral e de quem o funil libera em
-- agent_rules.intervener_ids / intervener_roles. Vale também no funil com Standby travado.
-- Lead desativado fica desativado: salvar o funil não o devolve ao Standby. Escopo por conta. Idempotente.
-- ==============================================================================
CREATE OR REPLACE FUNCTION public.f5_agent_can_pause(p_collab uuid, p_funnel uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS (
    SELECT 1 FROM collaborators c JOIN commercial_funnels f ON f.id = p_funnel AND f.master_id = COALESCE(c.master_id, c.id)
     WHERE c.id = p_collab AND COALESCE(c.active, true) AND NOT COALESCE(c.is_agent, false)
       AND (
         c.id = f.master_id OR COALESCE(c.is_dev, false)
         OR lower(COALESCE(c.role, '')) IN ('master', 'diretor', 'diretoria', 'dev')
         OR 'diretoria' = ANY (COALESCE(c.sectors, '{}'::text[]))
         OR EXISTS (SELECT 1 FROM jsonb_array_elements_text(CASE WHEN jsonb_typeof(c.permissions) = 'array' THEN c.permissions ELSE '[]'::jsonb END) p(v)
                     WHERE p.v LIKE 'jobrole:diretoria:%' OR p.v = 'jobrole:gerencia:gerente_geral')
         OR (jsonb_typeof(f.agent_rules -> 'intervener_ids') = 'array' AND f.agent_rules -> 'intervener_ids' ? c.id::text)
         OR EXISTS (
           SELECT 1 FROM jsonb_array_elements_text(CASE WHEN jsonb_typeof(f.agent_rules -> 'intervener_roles') = 'array' THEN f.agent_rules -> 'intervener_roles' ELSE '[]'::jsonb END) r(v)
            WHERE (jsonb_typeof(c.permissions) = 'array' AND c.permissions ? ('jobrole:' || r.v))
               OR (r.v = 'gerencia' AND 'gerencia' = ANY (COALESCE(c.sectors, '{}'::text[])))
         )
       )
  )
$$;
REVOKE ALL ON FUNCTION public.f5_agent_can_pause(uuid, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.f5_agent_can_pause(uuid, uuid) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.f5_agent_assert_pause(p_funnel uuid) RETURNS void
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NOT f5_agent_can_pause(f5_current_collaborator_id(), p_funnel) THEN
    RAISE EXCEPTION 'Só Diretoria, Gerente geral ou quem o funil libera pode pausar o avatar.' USING ERRCODE = '42501';
  END IF;
END $$;
REVOKE ALL ON FUNCTION public.f5_agent_assert_pause(uuid) FROM PUBLIC, anon, authenticated;

-- Somente humano
CREATE OR REPLACE FUNCTION public.f5_agent_stop(p_lead uuid)
RETURNS public.agent_lead_state LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v public.agent_lead_state; v_funnel uuid;
BEGIN
  SELECT funnel_id INTO v_funnel FROM leads WHERE id = p_lead AND master_id = f5_current_master_id();
  IF NOT FOUND THEN RAISE EXCEPTION 'Lead nao encontrado.'; END IF;
  PERFORM f5_agent_assert_pause(v_funnel);
  PERFORM f5_agent_assign(p_lead);
  PERFORM f5_agent_set_human(p_lead, 'desativado');
  SELECT * INTO v FROM agent_lead_state WHERE lead_id = p_lead;
  RETURN v;
END $$;

CREATE OR REPLACE FUNCTION public.f5_agent_take(p_lead uuid)
RETURNS public.agent_lead_state LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v public.agent_lead_state; v_funnel uuid;
BEGIN
  SELECT funnel_id INTO v_funnel FROM leads WHERE id = p_lead AND master_id = f5_current_master_id();
  IF NOT FOUND THEN RAISE EXCEPTION 'Lead nao encontrado.'; END IF;
  PERFORM f5_agent_assert_pause(v_funnel);
  PERFORM f5_agent_assign(p_lead);
  PERFORM f5_agent_set_human(p_lead, 'assumido_manual');
  SELECT * INTO v FROM agent_lead_state WHERE lead_id = p_lead;
  RETURN v;
END $$;

-- O Standby travado não desfaz a desativação feita por quem pode pausar
CREATE OR REPLACE FUNCTION public.f5_agent_standby_lock_guard() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_funnel uuid;
BEGIN
  IF NEW.owner = 'human' AND NEW.state = 'human' AND COALESCE(NEW.reason, '') <> 'desativado' THEN
    SELECT funnel_id INTO v_funnel FROM leads WHERE id = NEW.lead_id AND master_id = NEW.master_id;
    IF v_funnel IS NOT NULL AND f5_agent_standby_locked(v_funnel) AND NOT f5_agent_stage_won_lost(v_funnel, (SELECT stage FROM leads WHERE id = NEW.lead_id)) THEN
      NEW.state := 'standby';
      NEW.reason := CASE WHEN COALESCE(NEW.reason, '') IN ('', 'assumido_manual') THEN 'assumido' ELSE NEW.reason END;
      NEW.takeover_due_at := NULL; NEW.queued_at := NULL;
    END IF;
  END IF;
  RETURN NEW;
END $$;

-- Ajustes pontuais nas funções que já existem (o restante delas fica igual)
DO $$
DECLARE r record; v_def text; v_new text;
BEGIN
  FOR r IN SELECT * FROM (VALUES
    ('f5_postsale_manual', 'PERFORM f5_agent_assert_intervene(p_funnel);', 'IF p_on THEN PERFORM f5_agent_assert_intervene(p_funnel); ELSE PERFORM f5_agent_assert_pause(p_funnel); END IF;'),
    ('f5_agent_apply_funnel_core', '((s.owner = ''human'' AND s.state = ''human'')', '((s.owner = ''human'' AND s.state = ''human'' AND COALESCE(s.reason, '''') <> ''desativado'')')
  ) AS t(fn, antes, depois)
  LOOP
    SELECT pg_get_functiondef(p.oid) INTO v_def FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace WHERE n.nspname = 'public' AND p.proname = r.fn LIMIT 1;
    CONTINUE WHEN v_def IS NULL OR position(r.depois IN v_def) > 0;
    v_new := replace(v_def, r.antes, r.depois);
    IF v_new = v_def THEN RAISE EXCEPTION 'f5 pausa: trecho nao encontrado em %', r.fn; END IF;
    EXECUTE v_new;
  END LOOP;
END $$;

-- Standby: o humano trabalha e o avatar acompanha; se os prazos do funil não forem cumpridos, ele assume de volta
CREATE OR REPLACE FUNCTION public.f5_agent_standby(p_lead uuid, p_agent uuid DEFAULT NULL)
RETURNS public.agent_lead_state LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v public.agent_lead_state; l record; v_me uuid; v_pick uuid;
BEGIN
  v_me := f5_current_collaborator_id();
  SELECT id, master_id, funnel_id INTO l FROM leads WHERE id = p_lead AND master_id = f5_current_master_id();
  IF NOT FOUND THEN RAISE EXCEPTION 'Lead nao encontrado.'; END IF;
  PERFORM f5_agent_assert_pause(l.funnel_id);
  SELECT * INTO v FROM agent_lead_state WHERE lead_id = p_lead;
  v_pick := COALESCE(p_agent, v.agent_id, (SELECT id FROM collaborators WHERE master_id = l.master_id AND is_agent AND COALESCE(active, true)
                                            AND l.funnel_id = ANY (agent_funnel_ids) ORDER BY created_at, id LIMIT 1));
  IF v_pick IS NULL OR (f5_agent_serves(v_pick::text, l.master_id, l.funnel_id) IS NULL AND v.guest_funnel_id IS NULL) THEN
    RAISE EXCEPTION 'Agente indisponivel para este funil.';
  END IF;
  INSERT INTO agent_lead_state (lead_id, master_id, agent_id, owner, state, reason, taken_by)
  VALUES (p_lead, l.master_id, v_pick, 'human', 'standby', 'standby_manual', v_me)
  ON CONFLICT (lead_id) DO UPDATE SET agent_id = excluded.agent_id, owner = 'human', state = 'standby', reason = 'standby_manual',
    task_id = NULL, cause_activity_id = NULL, taken_by = v_me, queued_at = NULL, takeover_due_at = NULL, since = now(), updated_at = now();
  UPDATE agent_queue SET status = 'canceled', finished_at = now() WHERE lead_id = p_lead AND status IN ('queued', 'active');
  SELECT * INTO v FROM agent_lead_state WHERE lead_id = p_lead;
  RETURN v;
END $$;
