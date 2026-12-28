-- Desempenho: a rotina de fora do expediente (1x por minuto) conferia o horário do funil conversa por conversa.
-- Mesmo resultado, com o horário conferido uma vez por funil. Permissões da função são mantidas pelo REPLACE.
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

  WITH funis_fora AS MATERIALIZED (
    SELECT id FROM commercial_funnels
     WHERE COALESCE((agent_rules -> 'off_hours' ->> 'enabled')::boolean, false) AND f5_agent_off_hours(id)
  )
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
         -- o horário é conferido uma vez por funil, e não a cada conversa (eram milhares de chamadas por minuto)
         AND l.funnel_id IN (SELECT id FROM funis_fora)
         AND f5_agent_stage_allowed(l.funnel_id, l.stage)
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
