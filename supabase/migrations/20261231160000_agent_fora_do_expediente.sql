-- Fora do expediente: em horarios definidos no funil o agente atende livremente (100% de prioridade em qualquer mensagem do cliente),
-- vira participante do lead e NAO troca o SDR responsavel. O resultado conta para os dois. Quando o horario acaba, o lead volta
-- para a equipe (Standby). Regra em commercial_funnels.agent_rules.off_hours:
--   { "enabled": true, "windows": [ { "days": [1,2,3,4,5], "from": "18:00", "to": "08:00" }, { "days": [0,6], "from": "00:00", "to": "00:00" } ] }
-- days: 0 = domingo ... 6 = sabado (dia em que a janela COMECA); from > to atravessa a meia-noite; from = to = dia inteiro.
-- Fuso fixo: America/Sao_Paulo.
ALTER TABLE public.agent_lead_state ADD COLUMN IF NOT EXISTS off_hours BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE public.agent_lead_state ADD COLUMN IF NOT EXISTS off_hours_seen UUID;
ALTER TABLE public.agent_lead_state ADD COLUMN IF NOT EXISTS off_hours_followup_at TIMESTAMPTZ;

CREATE OR REPLACE FUNCTION public.f5_agent_off_hours(p_funnel UUID, p_at TIMESTAMPTZ DEFAULT now()) RETURNS BOOLEAN
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT COALESCE((
    SELECT EXISTS (
      SELECT 1
        FROM jsonb_array_elements(CASE WHEN jsonb_typeof(f.agent_rules -> 'off_hours' -> 'windows') = 'array' THEN f.agent_rules -> 'off_hours' -> 'windows' ELSE '[]'::jsonb END) w,
             LATERAL (SELECT p_at AT TIME ZONE 'America/Sao_Paulo' AS t) lt,
             LATERAL (SELECT (extract(hour FROM lt.t) * 60 + extract(minute FROM lt.t))::int AS m, extract(dow FROM lt.t)::int AS d,
                             (split_part(COALESCE(w ->> 'from', '00:00'), ':', 1)::int * 60 + split_part(COALESCE(w ->> 'from', '00:00'), ':', 2)::int) AS fm,
                             (split_part(COALESCE(w ->> 'to', '00:00'), ':', 1)::int * 60 + split_part(COALESCE(w ->> 'to', '00:00'), ':', 2)::int) AS tm) c
       WHERE CASE
               WHEN c.fm = c.tm THEN (w -> 'days') @> to_jsonb(c.d)
               WHEN c.fm < c.tm THEN (w -> 'days') @> to_jsonb(c.d) AND c.m >= c.fm AND c.m < c.tm
               ELSE ((w -> 'days') @> to_jsonb(c.d) AND c.m >= c.fm) OR ((w -> 'days') @> to_jsonb((c.d + 6) % 7) AND c.m < c.tm)
             END
    )
    FROM commercial_funnels f
   WHERE f.id = p_funnel AND COALESCE((f.agent_rules -> 'off_hours' ->> 'enabled')::boolean, false)
  ), false)
$$;
REVOKE ALL ON FUNCTION public.f5_agent_off_hours(UUID, TIMESTAMPTZ) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.f5_agent_off_hours(UUID, TIMESTAMPTZ) TO service_role;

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
REVOKE ALL ON FUNCTION public.f5_agent_auto_takeover(UUID) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.f5_agent_auto_takeover(UUID) TO service_role;

-- Varredura do minuto: (1) devolve a equipe os leads do agente quando o expediente fora de hora acaba; (2) dentro do horario o agente
-- assume TODOS os leads do funil com conversa aberta (cliente aguardando resposta ou candidato a follow-up): todos ficam roxos de uma vez e
-- a fila de execucao e montada pela prioridade das etapas. Mensagem nova do cliente re-arma o lead (off_hours_seen); o follow-up entra
-- uma vez por janela (off_hours_followup_at, zerado quando a janela fecha). Conversa encerrada, ganho/perdido, arquivado e
-- conversa parada ha mais de 30 dias ficam de fora.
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
           ((la.author_id IS NULL AND COALESCE(la.title, '') ILIKE '%recebid%') AND s2.off_hours_seen IS DISTINCT FROM la.id)
           OR (NOT (la.author_id IS NULL AND COALESCE(la.title, '') ILIKE '%recebid%') AND s2.off_hours_followup_at IS NULL)
         )
         AND (s2.takeover_due_at IS NULL OR s2.takeover_due_at > now())
       LIMIT 1000
    ) c
   WHERE s.lead_id = c.lead_id;
  RETURN n;
EXCEPTION WHEN OTHERS THEN RAISE WARNING 'f5_agent_off_hours_tick: %', SQLERRM; RETURN n;
END $$;
REVOKE ALL ON FUNCTION public.f5_agent_off_hours_tick() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.f5_agent_off_hours_tick() TO service_role;
