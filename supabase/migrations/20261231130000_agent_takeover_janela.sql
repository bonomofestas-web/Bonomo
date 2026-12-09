-- TRAVA TEMPORARIA de seguranca na passagem automatica (Standby da equipe -> agente). Enquanto ligada:
--  * so leads que chegaram nas ultimas 48 horas (max_age_hours);
--  * so da etapa Conectado em diante (funil sem etapa Conectado: qualquer etapa depois da primeira);
--  * etapa de follow-up nao e assumida;
--  * so nos funis listados em funnel_ids (padrao: o funil RLZ Kommo; lista vazia = o agente nao assume nenhum lead).
-- Lead que o agente ja assumiu e lead fora da regra seguem como estao; o prazo vencido deles e apenas limpo.
-- Para voltar ao comportamento normal (sem a trava), uma linha:  UPDATE public.agent_takeover_guard SET enabled = false;
CREATE TABLE IF NOT EXISTS public.agent_takeover_guard (
  id BOOLEAN PRIMARY KEY DEFAULT true CHECK (id),
  enabled BOOLEAN NOT NULL DEFAULT true,
  max_age_hours INTEGER NOT NULL DEFAULT 48,
  funnel_ids UUID[],
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
ALTER TABLE public.agent_takeover_guard ADD COLUMN IF NOT EXISTS funnel_ids UUID[];
ALTER TABLE public.agent_takeover_guard ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.agent_takeover_guard FROM anon, authenticated;
GRANT ALL ON public.agent_takeover_guard TO service_role;
INSERT INTO public.agent_takeover_guard (id, enabled, max_age_hours, funnel_ids)
VALUES (true, true, 48, COALESCE((SELECT array_agg(id) FROM public.commercial_funnels WHERE name ~* 'rlz.*(kommo|koomo)|(kommo|koomo).*rlz'), '{}'::uuid[]))
ON CONFLICT (id) DO NOTHING;

CREATE OR REPLACE FUNCTION public.f5_agent_takeover_window(p_funnel UUID, p_stage TEXT, p_created TIMESTAMPTZ) RETURNS BOOLEAN
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT COALESCE((SELECT NOT g.enabled FROM agent_takeover_guard g LIMIT 1), true)
      OR (
        COALESCE((SELECT p_funnel = ANY (g.funnel_ids) FROM agent_takeover_guard g LIMIT 1), true)
        AND COALESCE(p_created >= now() - make_interval(hours => COALESCE((SELECT g.max_age_hours FROM agent_takeover_guard g LIMIT 1), 48)), false)
        AND COALESCE((
          WITH st AS (
            SELECT s ->> 'id' AS id, lower(COALESCE(s ->> 'name', '')) AS nm, ord
              FROM commercial_funnels f, jsonb_array_elements(CASE WHEN jsonb_typeof(f.stages) = 'array' THEN f.stages ELSE '[]'::jsonb END) WITH ORDINALITY t(s, ord)
             WHERE f.id = p_funnel
          ), me AS (SELECT * FROM st WHERE id = p_stage), con AS (SELECT min(ord) AS o FROM st WHERE nm ~ '^conectad')
          SELECT me.nm !~ 'follow' AND CASE WHEN (SELECT o FROM con) IS NOT NULL THEN me.ord >= (SELECT o FROM con) ELSE me.ord > 1 END FROM me
        ), false)
      )
$$;
REVOKE ALL ON FUNCTION public.f5_agent_takeover_window(UUID, TEXT, TIMESTAMPTZ) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.f5_agent_takeover_window(UUID, TEXT, TIMESTAMPTZ) TO service_role;

CREATE OR REPLACE FUNCTION public.f5_agent_auto_takeover(p_lead UUID)
RETURNS UUID LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v agent_lead_state; l RECORD; a RECORD; v_owner UUID; v_owner_name TEXT; v_agent_name TEXT; v_min INTEGER;
BEGIN
  SELECT * INTO v FROM agent_lead_state
   WHERE lead_id = p_lead AND takeover_due_at <= now() AND ((owner = 'human' AND state = 'standby') OR owner = 'bot')
   FOR UPDATE SKIP LOCKED;
  IF NOT FOUND THEN RETURN NULL; END IF;
  SELECT id, master_id, funnel_id, venue_id, sdr_id, stage, created_at INTO l FROM leads
   WHERE id = p_lead AND master_id = v.master_id AND NOT COALESCE(is_archived, false);
  IF l.id IS NULL OR f5_agent_serves(v.agent_id::text, l.master_id, l.funnel_id) IS NULL OR NOT f5_agent_stage_allowed(l.funnel_id, l.stage) THEN
    UPDATE agent_lead_state SET takeover_due_at = NULL, updated_at = now() WHERE lead_id = p_lead;
    RETURN NULL;
  END IF;
  -- conversa encerrada (ultima atividade de conversa e o encerramento): nao age
  IF EXISTS (SELECT 1 FROM (SELECT x.metadata, x.title FROM lead_activities x
                             WHERE x.lead_id = p_lead AND x.type = 'contact' AND NOT COALESCE((x.metadata->>'isViewAudit')::boolean, false)
                               AND COALESCE(x.title, '') <> 'Mensagem Visualizada'
                             ORDER BY x.timestamp DESC LIMIT 1) z
              WHERE COALESCE((z.metadata->>'isSessionEnd')::boolean, false) OR COALESCE(z.title, '') ~* 'conversa encerrada|atendimento finalizado') THEN
    UPDATE agent_lead_state SET takeover_due_at = NULL, updated_at = now() WHERE lead_id = p_lead;
    RETURN NULL;
  END IF;
  v_min := f5_agent_rule_minutes(l.funnel_id, 'standby_minutes');

  -- Trava temporaria (agent_takeover_guard): so lead recente de Conectado em diante; follow-up e leads antigos ficam como estao.
  -- (lead que o agente ja assumiu segue pelo ramo abaixo, sem mudanca)
  IF v.owner = 'human' AND NOT f5_agent_takeover_window(l.funnel_id, l.stage, l.created_at) THEN
    UPDATE agent_lead_state SET takeover_due_at = NULL, updated_at = now() WHERE lead_id = p_lead;
    RETURN NULL;
  END IF;

  IF v.owner = 'bot' THEN
    -- conversa do agente parada: avisa uma vez para ele decidir (follow-up ou devolver ao SDR)
    UPDATE agent_lead_state SET takeover_due_at = NULL, idle_check_at = now(), reason = 'conversa_parada', updated_at = now() WHERE lead_id = p_lead;
    IF NOT f5_agent_enqueue_event(l.id, 'auto_takeover') THEN RETURN NULL; END IF;
    RETURN v.agent_id;
  END IF;

  SELECT starter, agent_id INTO a FROM lead_attendance WHERE lead_id = l.id AND funnel_id = l.funnel_id;
  UPDATE agent_lead_state SET owner = 'bot', state = 'waiting', reason = 'sem_interacao', task_id = NULL, cause_activity_id = NULL,
         taken_by = NULL, queued_at = NULL, takeover_due_at = NULL, idle_check_at = now(), since = now(), updated_at = now(),
         prev_sdr_id = l.sdr_id, prev_starter = a.starter, prev_agent_id = a.agent_id
   WHERE lead_id = p_lead;

  -- o agente vira a prioridade: SDR do lead passa a ser o SDR do agente
  v_owner := f5_agent_owner(l.funnel_id, l.venue_id, v.agent_id, l.master_id);
  IF v_owner IS NOT NULL AND v_owner IS DISTINCT FROM l.sdr_id THEN
    SELECT name INTO v_owner_name FROM collaborators WHERE id = v_owner;
    UPDATE leads SET sdr_id = v_owner, sdr_name = v_owner_name, assigned_to = v_owner_name WHERE id = l.id AND master_id = l.master_id;
  END IF;
  INSERT INTO lead_attendance (lead_id, funnel_id, master_id, starter, agent_id)
  VALUES (l.id, l.funnel_id, l.master_id, 'agent', v.agent_id)
  ON CONFLICT (lead_id, funnel_id) DO UPDATE SET starter = 'agent', agent_id = excluded.agent_id;

  SELECT name INTO v_agent_name FROM collaborators WHERE id = v.agent_id;
  INSERT INTO lead_activities (id, lead_id, master_id, type, title, text, author_id, author_name, timestamp, metadata)
  VALUES (gen_random_uuid(), l.id, l.master_id, 'note', 'Agente de IA assumiu o atendimento',
          'Conversa aberta sem interação' || CASE WHEN v_min IS NOT NULL THEN ' por ' || v_min || ' min' ELSE '' END || '.'
            || CASE WHEN v_owner_name IS NOT NULL THEN ' SDR responsável: ' || v_owner_name || '.' ELSE '' END,
          v.agent_id, COALESCE(v_agent_name, 'Agente de IA'), now(),
          jsonb_build_object('via', 'ai_agent', 'auto_takeover', true, 'minutes', v_min));

  PERFORM f5_agent_enqueue_event(l.id, 'auto_takeover');
  RETURN v.agent_id;
END $$;
REVOKE ALL ON FUNCTION public.f5_agent_auto_takeover(UUID) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.f5_agent_auto_takeover(UUID) TO service_role;
