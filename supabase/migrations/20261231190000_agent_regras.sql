-- Agente de IA: sinais e permissoes. Idempotente. Requer 20261231160000 e 20261231170000.
-- * Trava temporaria global (agent_takeover_guard) vira regra do funil: agent_rules.takeover_limit { max_age_hours, stages }.
-- * Cliente esperando resposta passa na frente de qualquer acao propria do agente e nao e descartado por etapa.
-- * Fora do expediente: mensagem passa o lead ao agente na hora; lead novo vai so para agentes; sem tomada em massa de follow-up.
-- * Follow-up visivel (followup_since), devolucao sem SDR anterior, mensagens seguidas em um sinal so, agendador completo.

ALTER TABLE public.agent_lead_state ADD COLUMN IF NOT EXISTS followup_since TIMESTAMPTZ;       -- agente em follow-up neste lead
ALTER TABLE public.agent_lead_state ADD COLUMN IF NOT EXISTS followup_replied_at TIMESTAMPTZ;  -- cliente respondeu ao follow-up

-- 1. Trava global -> regra do funil (copia os valores de hoje nos funis que estavam na trava e desliga a trava)
UPDATE public.commercial_funnels f SET agent_rules = COALESCE(f.agent_rules, '{}'::jsonb) || jsonb_build_object('takeover_limit', jsonb_build_object(
    'max_age_hours', g.max_age_hours,
    'stages', (
      WITH st AS (
        SELECT s ->> 'id' AS id, lower(COALESCE(s ->> 'name', '')) AS nm, ord
          FROM jsonb_array_elements(CASE WHEN jsonb_typeof(f.stages) = 'array' THEN f.stages ELSE '[]'::jsonb END) WITH ORDINALITY t(s, ord)
      ), con AS (SELECT min(ord) AS o FROM st WHERE nm ~ '^conectad')
      SELECT COALESCE(jsonb_agg(st.id ORDER BY st.ord), '[]'::jsonb) FROM st, con
       WHERE st.nm !~ 'follow' AND CASE WHEN con.o IS NOT NULL THEN st.ord >= con.o ELSE st.ord > 1 END
    )))
  FROM public.agent_takeover_guard g
 WHERE g.enabled AND f.id = ANY (g.funnel_ids) AND NOT (COALESCE(f.agent_rules, '{}'::jsonb) ? 'takeover_limit');
UPDATE public.agent_takeover_guard SET enabled = false, updated_at = now() WHERE enabled;

CREATE OR REPLACE FUNCTION public.f5_agent_takeover_window(p_funnel UUID, p_stage TEXT, p_created TIMESTAMPTZ) RETURNS BOOLEAN
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT COALESCE((
    SELECT (jsonb_typeof(l -> 'stages') IS DISTINCT FROM 'array' OR (l -> 'stages') ? p_stage)
       AND (COALESCE(l ->> 'max_age_hours', '') !~ '^[0-9]+$' OR p_created >= now() - make_interval(hours => (l ->> 'max_age_hours')::int))
      FROM (SELECT f.agent_rules -> 'takeover_limit' AS l FROM commercial_funnels f WHERE f.id = p_funnel) x
  ), true)
$$;
REVOKE ALL ON FUNCTION public.f5_agent_takeover_window(UUID, TEXT, TIMESTAMPTZ) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.f5_agent_takeover_window(UUID, TEXT, TIMESTAMPTZ) TO service_role;

-- 2. Cliente esperando resposta
CREATE OR REPLACE FUNCTION public.f5_lead_waiting(p_lead UUID) RETURNS BOOLEAN
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT COALESCE((SELECT last_message_direction IN ('incoming', 'inbound') FROM leads WHERE id = p_lead), false)
$$;
REVOKE ALL ON FUNCTION public.f5_lead_waiting(UUID) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.f5_lead_waiting(UUID) TO service_role;

-- Lead do agente: a mensagem sempre entra na fila (qualquer etapa). Mensagens seguidas viram um sinal so (20 s, teto 60 s).
CREATE OR REPLACE FUNCTION public.f5_agent_enqueue(p_lead UUID, p_activity UUID)
RETURNS BOOLEAN LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v agent_lead_state;
BEGIN
  SELECT * INTO v FROM agent_lead_state WHERE lead_id = p_lead AND owner = 'bot';
  IF NOT FOUND THEN RETURN false; END IF;
  INSERT INTO agent_queue (master_id, agent_id, lead_id, activity_id, available_at) VALUES (v.master_id, v.agent_id, p_lead, p_activity, now() + interval '20 seconds')
  ON CONFLICT (lead_id) WHERE status = 'queued' DO UPDATE SET activity_id = EXCLUDED.activity_id,
    available_at = GREATEST(now(), LEAST(now() + interval '20 seconds', agent_queue.first_message_at + interval '60 seconds'));
  UPDATE agent_lead_state SET state = CASE WHEN state IN ('replying', 'acionado') THEN state ELSE 'queued' END,
         queued_at = CASE WHEN state IN ('replying', 'acionado', 'queued') THEN queued_at ELSE now() END, updated_at = now() WHERE lead_id = p_lead;
  RETURN true;
END $$;

CREATE OR REPLACE FUNCTION public.f5_agent_enqueue_event(p_lead UUID, p_kind TEXT)
RETURNS BOOLEAN LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v agent_lead_state; v_act UUID;
BEGIN
  IF p_kind NOT IN ('activated', 'auto_takeover', 'team_followup') THEN RAISE EXCEPTION 'kind invalido'; END IF;
  SELECT * INTO v FROM agent_lead_state WHERE lead_id = p_lead AND (owner = 'bot' OR (p_kind = 'team_followup' AND owner = 'human' AND state = 'standby'));
  IF NOT FOUND THEN RETURN false; END IF;
  IF NOT f5_agent_stage_allowed_lead(p_lead) AND NOT f5_lead_waiting(p_lead) THEN RETURN false; END IF;
  SELECT id INTO v_act FROM lead_activities WHERE lead_id = p_lead AND type = 'contact' AND title ILIKE '%recebid%'
   ORDER BY timestamp DESC LIMIT 1;
  INSERT INTO agent_queue (master_id, agent_id, lead_id, activity_id, kind) VALUES (v.master_id, v.agent_id, p_lead, v_act, p_kind)
  ON CONFLICT (lead_id) WHERE status = 'queued' DO UPDATE SET kind = EXCLUDED.kind, activity_id = COALESCE(EXCLUDED.activity_id, agent_queue.activity_id);
  IF v.owner = 'bot' THEN
    UPDATE agent_lead_state SET state = CASE WHEN state IN ('replying', 'acionado') THEN state ELSE 'queued' END,
           queued_at = COALESCE(queued_at, now()), updated_at = now() WHERE lead_id = p_lead;
  END IF;
  RETURN true;
END $$;

-- Fila: quem espera resposta vem antes de tudo; depois o peso da etapa
CREATE OR REPLACE FUNCTION public.f5_agent_queue_head(p_agent UUID) RETURNS TABLE (id UUID, lead_id UUID, kind TEXT, priority INTEGER, first_message_at TIMESTAMPTZ, waiting INTEGER)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT q.id, q.lead_id, q.kind, f5_agent_lead_priority(q.lead_id), q.first_message_at,
         (SELECT count(*)::int FROM agent_queue w WHERE w.agent_id = p_agent AND w.status = 'queued' AND w.available_at <= now())
    FROM agent_queue q
   WHERE q.agent_id = p_agent AND q.status = 'queued' AND q.available_at <= now()
   ORDER BY f5_lead_waiting(q.lead_id) DESC, f5_agent_lead_priority(q.lead_id) DESC, (q.kind = 'followup'), q.first_message_at, q.id LIMIT 1
$$;

CREATE OR REPLACE FUNCTION public.f5_agent_claim(p_agent UUID) RETURNS SETOF agent_queue
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_id UUID;
BEGIN
  IF EXISTS (SELECT 1 FROM agent_queue WHERE agent_id = p_agent AND status = 'active') THEN RETURN; END IF;
  SELECT id INTO v_id FROM agent_queue
   WHERE agent_id = p_agent AND status = 'queued' AND available_at <= now()
   ORDER BY f5_lead_waiting(lead_id) DESC, f5_agent_lead_priority(lead_id) DESC, (kind = 'followup'), first_message_at, id LIMIT 1 FOR UPDATE SKIP LOCKED;
  IF v_id IS NULL THEN RETURN; END IF;
  BEGIN
    UPDATE agent_queue SET status = 'active', started_at = now(), attempts = attempts + 1 WHERE id = v_id;
  EXCEPTION WHEN unique_violation THEN RETURN;
  END;
  UPDATE agent_lead_state SET state = 'acionado', updated_at = now()
   WHERE lead_id = (SELECT lead_id FROM agent_queue WHERE id = v_id) AND owner = 'bot';
  RETURN QUERY SELECT * FROM agent_queue WHERE id = v_id;
END $$;

CREATE OR REPLACE FUNCTION public.f5_agent_auto_takeover(p_lead UUID)
RETURNS UUID LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v agent_lead_state; l RECORD; a RECORD; v_owner UUID; v_owner_name TEXT; v_agent_name TEXT; v_min INTEGER; v_off BOOLEAN := false;
BEGIN
  SELECT * INTO v FROM agent_lead_state
   WHERE lead_id = p_lead AND takeover_due_at <= now() AND ((owner = 'human' AND state = 'standby') OR owner = 'bot')
   FOR UPDATE SKIP LOCKED;
  IF NOT FOUND THEN RETURN NULL; END IF;
  SELECT id, master_id, funnel_id, venue_id, sdr_id, stage, created_at INTO l FROM leads
   WHERE id = p_lead AND master_id = v.master_id AND NOT COALESCE(is_archived, false);
  IF l.id IS NULL OR f5_agent_serves(v.agent_id::text, l.master_id, l.funnel_id) IS NULL OR (NOT f5_agent_stage_allowed(l.funnel_id, l.stage) AND NOT (f5_agent_off_hours(l.funnel_id) AND f5_lead_waiting(l.id))) THEN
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
  -- fora do expediente do SDR (regra do funil): o agente atende em colaboracao, sem tirar o SDR
  v_off := v.owner = 'human' AND f5_agent_off_hours(l.funnel_id);

  -- Trava temporaria (agent_takeover_guard): so lead recente de Conectado em diante; follow-up e leads antigos ficam como estao.
  -- (lead que o agente ja assumiu segue pelo ramo abaixo, sem mudanca)
  IF v.owner = 'human' AND NOT v_off AND NOT f5_agent_takeover_window(l.funnel_id, l.stage, l.created_at) THEN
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
  UPDATE agent_lead_state SET owner = 'bot', state = 'waiting', reason = CASE WHEN v_off THEN 'fora_do_expediente' ELSE 'sem_interacao' END, off_hours = v_off, task_id = NULL, cause_activity_id = NULL,
         taken_by = NULL, queued_at = NULL, takeover_due_at = NULL, idle_check_at = now(), since = now(), updated_at = now(),
         prev_sdr_id = l.sdr_id, prev_starter = a.starter, prev_agent_id = a.agent_id
   WHERE lead_id = p_lead;

  IF v_off THEN
    -- SDR continua responsavel; o agente entra como participante (o resultado conta para os dois)
    SELECT name INTO v_agent_name FROM collaborators WHERE id = v.agent_id;
    SELECT name INTO v_owner_name FROM collaborators WHERE id = l.sdr_id;
    IF NOT EXISTS (SELECT 1 FROM lead_participants p WHERE p.lead_id = l.id AND p.collaborator_id = v.agent_id AND p.action = 'Atendeu fora do expediente (agente de IA)') THEN
      INSERT INTO lead_participants (id, lead_id, collaborator_id, collaborator_name, collaborator_role, action, timestamp)
      VALUES (gen_random_uuid(), l.id, v.agent_id, COALESCE(v_agent_name, 'Agente de IA'), 'sdr', 'Atendeu fora do expediente (agente de IA)', now());
    END IF;
  ELSE
  -- o agente vira a prioridade: SDR do lead passa a ser o SDR do agente
  v_owner := f5_agent_owner(l.funnel_id, l.venue_id, v.agent_id, l.master_id);
  IF v_owner IS NOT NULL AND v_owner IS DISTINCT FROM l.sdr_id THEN
    SELECT name INTO v_owner_name FROM collaborators WHERE id = v_owner;
    UPDATE leads SET sdr_id = v_owner, sdr_name = v_owner_name, assigned_to = v_owner_name WHERE id = l.id AND master_id = l.master_id;
  END IF;
  INSERT INTO lead_attendance (lead_id, funnel_id, master_id, starter, agent_id)
  VALUES (l.id, l.funnel_id, l.master_id, 'agent', v.agent_id)
  ON CONFLICT (lead_id, funnel_id) DO UPDATE SET starter = 'agent', agent_id = excluded.agent_id;
  END IF;

  IF NOT v_off THEN SELECT name INTO v_agent_name FROM collaborators WHERE id = v.agent_id; END IF;
  INSERT INTO lead_activities (id, lead_id, master_id, type, title, text, author_id, author_name, timestamp, metadata)
  VALUES (gen_random_uuid(), l.id, l.master_id, 'note', CASE WHEN v_off THEN 'Agente de IA atendeu fora do expediente' ELSE 'Agente de IA assumiu o atendimento' END,
          CASE WHEN v_off THEN 'Fora do expediente da equipe: o agente atende em colaboração e o SDR continua responsável' || CASE WHEN v_owner_name IS NOT NULL THEN ' (' || v_owner_name || ')' ELSE '' END || '.' ELSE 'Conversa aberta sem interação' || CASE WHEN v_min IS NOT NULL THEN ' por ' || v_min || ' min' ELSE '' END || '.'
            || CASE WHEN v_owner_name IS NOT NULL THEN ' SDR responsável: ' || v_owner_name || '.' ELSE '' END END,
          v.agent_id, COALESCE(v_agent_name, 'Agente de IA'), now(),
          jsonb_build_object('via', 'ai_agent', 'auto_takeover', true, 'minutes', v_min, 'off_hours', v_off));

  PERFORM f5_agent_enqueue_event(l.id, 'auto_takeover');
  RETURN v.agent_id;
END $$;

-- Varredura: so toma quem esta esperando resposta. Follow-up o agente puxa da lista e o lead so vira dele ao agir.
CREATE OR REPLACE FUNCTION public.f5_agent_off_hours_tick() RETURNS INTEGER
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE n INTEGER := 0; r RECORD;
BEGIN
  UPDATE agent_lead_state SET off_hours = false WHERE off_hours AND owner <> 'bot';
  FOR r IN
    SELECT s.lead_id, s.master_id, s.agent_id, l.sdr_name, c.name AS agent_name
      FROM agent_lead_state s
      JOIN leads l ON l.id = s.lead_id AND l.master_id = s.master_id
      LEFT JOIN collaborators c ON c.id = s.agent_id
     WHERE s.off_hours AND s.owner = 'bot' AND s.state IN ('waiting', 'queued') AND NOT f5_agent_off_hours(l.funnel_id)
     LIMIT 200
  LOOP
    UPDATE agent_lead_state SET owner = 'human', state = 'standby', reason = 'fim_do_expediente', off_hours = false, takeover_due_at = NULL,
           task_id = NULL, cause_activity_id = NULL, queued_at = NULL, taken_by = NULL, since = now(), updated_at = now()
     WHERE lead_id = r.lead_id;
    UPDATE agent_queue SET status = 'canceled', finished_at = now() WHERE lead_id = r.lead_id AND status IN ('queued', 'active');
    INSERT INTO lead_activities (id, lead_id, master_id, type, title, text, author_id, author_name, timestamp, metadata)
    VALUES (gen_random_uuid(), r.lead_id, r.master_id, 'note', 'Fim do expediente: lead de volta à equipe',
            'O agente de IA atendeu fora do expediente e devolveu o lead' || CASE WHEN r.sdr_name IS NOT NULL THEN ' para ' || r.sdr_name ELSE '' END || '. Leia a conversa e continue.',
            r.agent_id, COALESCE(r.agent_name, 'Agente de IA'), now(), jsonb_build_object('via', 'ai_agent', 'off_hours_end', true));
    n := n + 1;
  END LOOP;

  UPDATE agent_lead_state SET off_hours_followup_at = NULL
   WHERE off_hours_followup_at IS NOT NULL
     AND NOT COALESCE(f5_agent_off_hours((SELECT l.funnel_id FROM leads l WHERE l.id = agent_lead_state.lead_id)), false);

  UPDATE agent_lead_state s SET state = 'standby', takeover_due_at = now(), reason = 'fora_do_expediente', updated_at = now(),
         off_hours_seen = CASE WHEN c.inbound THEN c.act_id ELSE s.off_hours_seen END,
         off_hours_followup_at = CASE WHEN c.inbound THEN s.off_hours_followup_at ELSE now() END
    FROM (
      SELECT s2.lead_id, la.id AS act_id, (la.author_id IS NULL AND COALESCE(la.title, '') ILIKE '%recebid%') AS inbound
        FROM agent_lead_state s2
        JOIN leads l ON l.id = s2.lead_id AND l.master_id = s2.master_id AND NOT COALESCE(l.is_archived, false)
        JOIN LATERAL (SELECT a.id, a.timestamp, a.author_id, a.title, a.metadata FROM lead_activities a
                       WHERE a.lead_id = s2.lead_id AND a.type = 'contact' AND NOT COALESCE((a.metadata ->> 'isViewAudit')::boolean, false)
                         AND COALESCE(a.title, '') <> 'Mensagem Visualizada'
                       ORDER BY a.timestamp DESC LIMIT 1) la ON true
       WHERE s2.owner = 'human' AND s2.state IN ('standby', 'human')
         AND l.funnel_id IN (SELECT id FROM commercial_funnels WHERE COALESCE((agent_rules -> 'off_hours' ->> 'enabled')::boolean, false))
         AND f5_agent_off_hours(l.funnel_id) AND f5_agent_stage_allowed(l.funnel_id, l.stage)
         AND NOT (COALESCE((la.metadata ->> 'isSessionEnd')::boolean, false) OR COALESCE(la.title, '') ~* 'conversa encerrada|atendimento finalizado')
         AND la.timestamp > now() - interval '30 days'
         AND (
           (la.author_id IS NULL AND COALESCE(la.title, '') ILIKE '%recebid%') AND s2.off_hours_seen IS DISTINCT FROM la.id
         )
         AND (s2.takeover_due_at IS NULL OR s2.takeover_due_at > now())
       LIMIT 1000
    ) c
   WHERE s.lead_id = c.lead_id;
  RETURN n;
EXCEPTION WHEN OTHERS THEN RAISE WARNING 'f5_agent_off_hours_tick: %', SQLERRM; RETURN n;
END $$;

-- Mensagem fora do expediente: passa o lead ao agente na mesma hora (sem esperar o agendador), mantendo o SDR.
-- Lead que uma pessoa tirou do agente (state 'human') continua fora.
CREATE OR REPLACE FUNCTION public.f5_agent_off_hours_claim(p_lead UUID) RETURNS UUID
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE l RECORD; v_agent UUID;
BEGIN
  SELECT id, master_id, funnel_id INTO l FROM leads WHERE id = p_lead AND NOT COALESCE(is_archived, false);
  IF l.id IS NULL OR NOT f5_agent_off_hours(l.funnel_id) THEN RETURN NULL; END IF;
  IF NOT EXISTS (SELECT 1 FROM agent_lead_state WHERE lead_id = p_lead) THEN
    v_agent := f5_agent_pick(l.master_id, l.funnel_id);
    IF v_agent IS NULL THEN RETURN NULL; END IF;
    INSERT INTO agent_lead_state (lead_id, master_id, agent_id, owner, state, reason)
    VALUES (p_lead, l.master_id, v_agent, 'human', 'standby', 'fora_do_expediente') ON CONFLICT (lead_id) DO NOTHING;
  END IF;
  UPDATE agent_lead_state SET state = 'standby', reason = 'fora_do_expediente', takeover_due_at = now(), updated_at = now()
   WHERE lead_id = p_lead AND owner = 'human' AND state IN ('standby', 'needs_human');
  IF NOT FOUND THEN RETURN NULL; END IF;
  v_agent := f5_agent_auto_takeover(p_lead);
  IF v_agent IS NOT NULL THEN
    UPDATE agent_lead_state SET off_hours_seen = (SELECT id FROM lead_activities WHERE lead_id = p_lead AND type = 'contact' AND title ILIKE '%recebid%' ORDER BY timestamp DESC LIMIT 1)
     WHERE lead_id = p_lead;
  END IF;
  RETURN v_agent;
END $$;
REVOKE ALL ON FUNCTION public.f5_agent_off_hours_claim(UUID) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.f5_agent_off_hours_claim(UUID) TO service_role;

-- Follow-up puxado pelo agente: vale so se o funil tem prazo de follow-up e ele venceu. Atomico: se uma pessoa agir antes, falha.
CREATE OR REPLACE FUNCTION public.f5_agent_followup_claim(p_lead UUID, p_agent UUID) RETURNS BOOLEAN
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v agent_lead_state; l RECORD; v_min INTEGER;
BEGIN
  SELECT * INTO v FROM agent_lead_state WHERE lead_id = p_lead AND agent_id = p_agent AND owner = 'human' AND state = 'standby' FOR UPDATE;
  IF NOT FOUND THEN RETURN false; END IF;
  SELECT id, funnel_id, stage, last_message_at, last_message_direction INTO l FROM leads WHERE id = p_lead AND master_id = v.master_id AND NOT COALESCE(is_archived, false);
  IF l.id IS NULL OR NOT f5_agent_stage_allowed(l.funnel_id, l.stage) THEN RETURN false; END IF;
  v_min := f5_agent_rule_minutes(l.funnel_id, 'followup_minutes');
  IF v_min IS NULL OR l.last_message_direction IS DISTINCT FROM 'outgoing' OR l.last_message_at IS NULL
     OR l.last_message_at > now() - make_interval(mins => v_min) THEN RETURN false; END IF;
  IF (SELECT agent_rules ->> 'followup_mode' FROM commercial_funnels WHERE id = l.funnel_id) = 'agent_takes' THEN
    UPDATE agent_lead_state SET takeover_due_at = now() - interval '1 second' WHERE lead_id = p_lead;
    IF f5_agent_auto_takeover(p_lead) IS NOT NULL THEN RETURN true; END IF;
    -- fora do limite de tomada do funil: envia o follow-up assim mesmo, e o lead continua com o SDR
  END IF;
  UPDATE agent_lead_state SET followup_due_at = NULL, followup_until = now() + interval '20 minutes', updated_at = now() WHERE lead_id = p_lead;
  RETURN true;
END $$;
REVOKE ALL ON FUNCTION public.f5_agent_followup_claim(UUID, UUID) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.f5_agent_followup_claim(UUID, UUID) TO service_role;

-- "Em follow-up" sai quando o cliente escreve (fica a marca da resposta) ou quando uma pessoa fala com o cliente
CREATE OR REPLACE FUNCTION public.f5_agent_followup_clear() RETURNS TRIGGER
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NEW.type = 'contact' AND NEW.author_id IS NULL AND COALESCE(NEW.title, '') ILIKE '%recebid%' THEN
    UPDATE agent_lead_state SET followup_since = NULL, followup_replied_at = now(), updated_at = now() WHERE lead_id = NEW.lead_id AND followup_since IS NOT NULL;
  ELSIF NEW.type = 'contact' AND f5_is_human_activity(NEW.type, NEW.title, NEW.author_id, NEW.metadata) THEN
    UPDATE agent_lead_state SET followup_since = NULL, updated_at = now() WHERE lead_id = NEW.lead_id AND followup_since IS NOT NULL;
  END IF;
  RETURN NEW;
EXCEPTION WHEN OTHERS THEN RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS trg_f5_agent_followup_clear ON public.lead_activities;
CREATE TRIGGER trg_f5_agent_followup_clear AFTER INSERT ON public.lead_activities FOR EACH ROW EXECUTE FUNCTION public.f5_agent_followup_clear();

-- Fora do expediente o lead novo vai so para agentes (e continua com o agente depois)
CREATE OR REPLACE FUNCTION public.f5_attendance_decide(p_lead uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  l record; v_cfg jsonb; v_slot text; v_agent uuid; v_sdr record; v_owner uuid;
  v_pos bigint; v_queue text[];
BEGIN
  SELECT id, master_id, funnel_id, venue_id, source_id INTO l FROM leads WHERE id = p_lead;
  IF NOT public.f5_has_wheel(l.funnel_id, l.venue_id) THEN RETURN; END IF;

  IF l.source_id IS NULL THEN
    INSERT INTO lead_attendance (lead_id, funnel_id, master_id, starter) VALUES (l.id, l.funnel_id, l.master_id, 'human')
    ON CONFLICT (lead_id, funnel_id) DO NOTHING;
    RETURN;
  END IF;

  SELECT venue_distribution_config -> (l.venue_id::text) INTO v_cfg FROM commercial_funnels WHERE id = l.funnel_id AND master_id = l.master_id;

  SELECT array_agg(x.id ORDER BY x.ord) INTO v_queue
    FROM jsonb_array_elements_text(v_cfg -> 'queue') WITH ORDINALITY x(id, ord)
    JOIN collaborators p ON p.id::text = x.id AND COALESCE(p.active, true) AND COALESCE(p.master_id, p.id) = l.master_id
                        AND (NOT COALESCE(p.is_agent, false)
                             OR (l.funnel_id = ANY (p.agent_funnel_ids) AND f5_agent_owner(l.funnel_id, l.venue_id, p.id, l.master_id) IS NOT NULL));
  IF v_queue IS NULL THEN RETURN; END IF;
  IF f5_agent_off_hours(l.funnel_id) THEN
    v_queue := COALESCE((SELECT array_agg(q.id ORDER BY q.ord) FROM unnest(v_queue) WITH ORDINALITY q(id, ord)
                          WHERE f5_agent_serves(q.id, l.master_id, l.funnel_id) IS NOT NULL), v_queue);
  END IF;

  INSERT INTO funnel_attendance_config (funnel_id, venue_id, master_id, counter)
  VALUES (l.funnel_id, l.venue_id, l.master_id, 1)
  ON CONFLICT (funnel_id, venue_id) DO UPDATE SET counter = funnel_attendance_config.counter + 1
  RETURNING counter INTO v_pos;

  v_slot := v_queue[1 + ((v_pos - 1) % cardinality(v_queue))::int];
  v_agent := f5_agent_serves(v_slot, l.master_id, l.funnel_id);

  INSERT INTO lead_attendance (lead_id, funnel_id, master_id, starter, agent_id)
  VALUES (l.id, l.funnel_id, l.master_id, CASE WHEN v_agent IS NULL THEN 'human' ELSE 'agent' END, v_agent)
  ON CONFLICT (lead_id, funnel_id) DO UPDATE SET starter = excluded.starter, agent_id = excluded.agent_id;

  IF v_agent IS NULL THEN
    SELECT id, name INTO v_sdr FROM collaborators WHERE id::text = v_slot;
  ELSE
    INSERT INTO agent_lead_state (lead_id, master_id, agent_id, owner, state, reason)
    VALUES (l.id, l.master_id, v_agent, 'bot', 'waiting', 'esteira')
    ON CONFLICT (lead_id) DO NOTHING;
    v_owner := f5_agent_owner(l.funnel_id, l.venue_id, v_agent, l.master_id);
    SELECT id, name INTO v_sdr FROM collaborators WHERE id = v_owner;
  END IF;

  UPDATE leads SET sdr_id = v_sdr.id, sdr_name = v_sdr.name, assigned_to = v_sdr.name WHERE id = l.id;
  -- vez da equipe: o agente ja fica ligado em Standby, com o prazo da equipe correndo
  IF v_agent IS NULL AND f5_agent_initial_due(l.funnel_id) IS NOT NULL THEN
    PERFORM f5_agent_connect(l.id);
  END IF;
END $$;

CREATE OR REPLACE FUNCTION public.f5_agent_initial_due(p_funnel UUID)
RETURNS TIMESTAMPTZ LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT CASE WHEN m > 0 AND NOT f5_agent_off_hours(p_funnel) THEN now() + make_interval(mins => m) END
    FROM (SELECT COALESCE(f5_agent_rule_minutes(p_funnel, 'new_lead_minutes'), f5_agent_rule_minutes(p_funnel, 'standby_minutes')) m) x
$$;

-- Devolver: sem SDR anterior (rodizio) o atendimento tambem deixa de ser do agente
CREATE OR REPLACE FUNCTION public.f5_agent_return_to_team(p_lead UUID, p_agent UUID)
RETURNS TEXT LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v agent_lead_state; l RECORD; v_sdr RECORD; v_agent_name TEXT; v_sdr_name TEXT;
BEGIN
  SELECT * INTO v FROM agent_lead_state WHERE lead_id = p_lead AND agent_id = p_agent AND owner = 'bot' FOR UPDATE;
  IF NOT FOUND THEN RETURN NULL; END IF;
  SELECT id, master_id, funnel_id INTO l FROM leads WHERE id = p_lead AND master_id = v.master_id;
  IF v.prev_sdr_id IS NOT NULL THEN
    SELECT id, name INTO v_sdr FROM collaborators WHERE id = v.prev_sdr_id AND COALESCE(master_id, id) = v.master_id AND COALESCE(active, true);
    IF v_sdr.id IS NOT NULL THEN
      v_sdr_name := v_sdr.name;
      UPDATE leads SET sdr_id = v_sdr.id, sdr_name = v_sdr.name, assigned_to = v_sdr.name WHERE id = p_lead AND master_id = v.master_id;
    END IF;
  END IF;
  IF v.prev_starter IS NOT NULL THEN
    UPDATE lead_attendance SET starter = v.prev_starter, agent_id = v.prev_agent_id WHERE lead_id = p_lead AND funnel_id = l.funnel_id;
  ELSE
    UPDATE lead_attendance SET starter = 'human', agent_id = NULL WHERE lead_id = p_lead AND funnel_id = l.funnel_id AND starter = 'agent';
  END IF;
  UPDATE agent_lead_state SET owner = 'human', state = 'standby', reason = 'devolvido_pelo_agente', takeover_due_at = NULL, idle_check_at = NULL,
         queued_at = NULL, taken_by = NULL, prev_sdr_id = NULL, prev_starter = NULL, prev_agent_id = NULL, since = now(), updated_at = now()
   WHERE lead_id = p_lead;
  UPDATE agent_queue SET status = 'canceled', finished_at = now() WHERE lead_id = p_lead AND status = 'queued';
  SELECT name INTO v_agent_name FROM collaborators WHERE id = p_agent;
  INSERT INTO lead_activities (id, lead_id, master_id, type, title, text, author_id, author_name, timestamp, metadata)
  VALUES (gen_random_uuid(), p_lead, v.master_id, 'note', 'Agente de IA devolveu o lead para a equipe',
          'Sem assunto em aberto para continuar.' || CASE WHEN v_sdr_name IS NOT NULL THEN ' SDR responsável: ' || v_sdr_name || '.' ELSE '' END,
          p_agent, COALESCE(v_agent_name, 'Agente de IA'), now(), jsonb_build_object('via', 'ai_agent', 'returned_to_team', true));
  RETURN COALESCE(v_sdr_name, '');
END $$;

-- Agendador: todas as condicoes (inclui follow-up) e a nova tentativa de webhook desligado por falha
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM vault.decrypted_secrets WHERE name = 'cron_secret') THEN
    PERFORM cron.schedule('agent-queue-tick', '* * * * *', $job$
      SELECT net.http_post(
        url := 'https://sistemaf5.com.br/api/mcp?action=tick',
        headers := jsonb_build_object('Content-Type', 'application/json',
          'Authorization', 'Bearer ' || (SELECT decrypted_secret FROM vault.decrypted_secrets WHERE name = 'cron_secret' LIMIT 1)),
        body := '{}'::jsonb, timeout_milliseconds := 30000)
      WHERE EXISTS (SELECT 1 FROM public.agent_queue WHERE (status = 'queued' AND available_at <= now()) OR (status = 'active' AND started_at < now() - interval '2 minutes'))
         OR EXISTS (SELECT 1 FROM public.agent_lead_state WHERE takeover_due_at <= now() OR followup_due_at <= now() OR (off_hours AND owner = 'bot'))
         OR EXISTS (SELECT 1 FROM public.commercial_funnels WHERE COALESCE((agent_rules -> 'off_hours' ->> 'enabled')::boolean, false) AND public.f5_agent_off_hours(id))
         OR EXISTS (SELECT 1 FROM public.agent_webhooks WHERE NOT enabled AND consecutive_failures >= 5 AND last_delivery_at < now() - interval '10 minutes');
    $job$);
  END IF;
END $$;

-- Aviso unico de inicio/fim do expediente fora de hora
ALTER TABLE public.commercial_funnels ADD COLUMN IF NOT EXISTS agent_shift_open BOOLEAN NOT NULL DEFAULT false;
-- (a janela fechada tambem precisa chamar o agendador uma vez para o aviso de fim)
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM cron.job WHERE jobname = 'agent-queue-tick') THEN
    PERFORM cron.alter_job(job_id := j.jobid, command := replace(j.command, 'OR EXISTS (SELECT 1 FROM public.agent_webhooks', 'OR EXISTS (SELECT 1 FROM public.commercial_funnels WHERE agent_shift_open AND NOT public.f5_agent_off_hours(id))
         OR EXISTS (SELECT 1 FROM public.agent_webhooks'))
      FROM cron.job j WHERE j.jobname = 'agent-queue-tick' AND j.command NOT LIKE '%agent_shift_open%';
  END IF;
END $$;
