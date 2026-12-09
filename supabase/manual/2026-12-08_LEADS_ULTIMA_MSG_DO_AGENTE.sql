-- Ajuste avulso (rodar UMA vez em producao, DEPOIS da migracao 20261220110000_agent_standby_idle.sql).
-- Funis com Standby ligado (agent_rules.standby_minutes): lead aberto cuja ULTIMA mensagem da conversa foi do agente
--   -> o lead e do agente: SDR do lead = SDR do agente na unidade, atendimento creditado ao agente,
--      agente em Standby com prazo de 5 min. Passado o prazo, o F5 passa o lead ao agente e manda "lead.auto_assumed"
--      para ele conferir se precisa de follow-up.
-- O restante fica com os SDRs (Standby da equipe, sem mudar o SDR).
-- Conversa encerrada (ultima atividade = encerramento) fica de fora.
-- Escopo: cada lead so recebe agente e SDR do proprio Master (f5_agent_serves / f5_agent_owner).

-- ═════════ PARTE 1: CONFERIR (so leitura). Rode sozinha primeiro e veja a lista. ═════════
WITH f AS (
  SELECT id, master_id FROM commercial_funnels WHERE jsonb_typeof(agent_rules -> 'standby_minutes') = 'number'
), ultima AS (
  SELECT DISTINCT ON (a.lead_id) a.lead_id, a.author_id, a.timestamp, a.metadata, a.title
    FROM lead_activities a JOIN leads l ON l.id = a.lead_id JOIN f ON f.id = l.funnel_id AND f.master_id = l.master_id
   WHERE a.type = 'contact' AND NOT COALESCE((a.metadata->>'isViewAudit')::boolean, false) AND COALESCE(a.title, '') <> 'Mensagem Visualizada'
     AND NOT COALESCE(l.is_archived, false)
   ORDER BY a.lead_id, a.timestamp DESC
)
SELECT l.code, l.name, fu.name AS funil, ag.name AS agente, l.sdr_name AS sdr_atual,
       sdr.name AS sdr_do_agente, u.timestamp AS ultima_msg_do_agente
  FROM ultima u
  JOIN leads l ON l.id = u.lead_id
  JOIN commercial_funnels fu ON fu.id = l.funnel_id
  JOIN collaborators ag ON ag.id = u.author_id AND ag.is_agent AND ag.master_id = l.master_id
  LEFT JOIN collaborators sdr ON sdr.id = public.f5_agent_owner(l.funnel_id, l.venue_id, ag.id, l.master_id)
 WHERE COALESCE(u.metadata->>'via', '') = 'ai_agent'
   AND NOT COALESCE((u.metadata->>'isSessionEnd')::boolean, false)
   AND public.f5_agent_serves(ag.id::text, l.master_id, l.funnel_id) IS NOT NULL
 ORDER BY u.timestamp DESC;

-- ═════════ PARTE 2: APLICAR. Rode depois de conferir (bloco unico; pode rodar de novo sem problema). ═════════
DO $$
DECLARE n_agente INTEGER; n_sdr INTEGER;
BEGIN
  -- todos os leads abertos dos funis com Standby ficam em Standby (mesmo efeito de salvar o funil)
  PERFORM public.f5_agent_apply_funnel_core(master_id, id) FROM commercial_funnels WHERE jsonb_typeof(agent_rules -> 'standby_minutes') = 'number';

  DROP TABLE IF EXISTS pg_temp._alvo;
  CREATE TEMP TABLE _alvo AS
  WITH f AS (
    SELECT id, master_id FROM commercial_funnels WHERE jsonb_typeof(agent_rules -> 'standby_minutes') = 'number'
  ), ultima AS (
    SELECT DISTINCT ON (a.lead_id) a.lead_id, a.author_id, a.metadata
      FROM lead_activities a JOIN leads l ON l.id = a.lead_id JOIN f ON f.id = l.funnel_id AND f.master_id = l.master_id
     WHERE a.type = 'contact' AND NOT COALESCE((a.metadata->>'isViewAudit')::boolean, false) AND COALESCE(a.title, '') <> 'Mensagem Visualizada'
       AND NOT COALESCE(l.is_archived, false)
     ORDER BY a.lead_id, a.timestamp DESC
  )
  SELECT l.id AS lead_id, l.master_id, l.funnel_id, ag.id AS agent_id,
         public.f5_agent_owner(l.funnel_id, l.venue_id, ag.id, l.master_id) AS sdr_id
    FROM ultima u
    JOIN leads l ON l.id = u.lead_id
    JOIN collaborators ag ON ag.id = u.author_id AND ag.is_agent AND ag.master_id = l.master_id
   WHERE COALESCE(u.metadata->>'via', '') = 'ai_agent'
     AND NOT COALESCE((u.metadata->>'isSessionEnd')::boolean, false)
     AND public.f5_agent_serves(ag.id::text, l.master_id, l.funnel_id) IS NOT NULL;

  -- SDR do lead = SDR do agente
  UPDATE leads l SET sdr_id = c.id, sdr_name = c.name, assigned_to = c.name
    FROM _alvo t JOIN collaborators c ON c.id = t.sdr_id
   WHERE l.id = t.lead_id AND l.master_id = t.master_id AND l.sdr_id IS DISTINCT FROM c.id;

  -- merito: atendimento do agente
  INSERT INTO lead_attendance (lead_id, funnel_id, master_id, starter, agent_id)
  SELECT lead_id, funnel_id, master_id, 'agent', agent_id FROM _alvo
  ON CONFLICT (lead_id, funnel_id) DO UPDATE SET starter = 'agent', agent_id = excluded.agent_id;

  -- agente em Standby com prazo de 5 min (o F5 assume e manda o aviso para conferir follow-up)
  INSERT INTO agent_lead_state (lead_id, master_id, agent_id, owner, state, reason, takeover_due_at)
  SELECT lead_id, master_id, agent_id, 'human', 'standby', 'ajuste_ultima_msg_agente', now() + interval '5 minutes' FROM _alvo
  ON CONFLICT (lead_id) DO UPDATE SET agent_id = excluded.agent_id, owner = 'human', state = 'standby', reason = excluded.reason,
    task_id = NULL, cause_activity_id = NULL, taken_by = NULL, queued_at = NULL, takeover_due_at = excluded.takeover_due_at,
    since = now(), updated_at = now()
  WHERE agent_lead_state.state NOT IN ('queued', 'acionado', 'replying'); -- agente atuando agora: deixa terminar

  -- o restante fica com os SDRs: Standby da equipe (o prazo comeca na proxima mensagem)
  UPDATE agent_lead_state s SET reason = 'regra_do_funil', updated_at = now()
    FROM leads l JOIN commercial_funnels f ON f.id = l.funnel_id AND f.master_id = l.master_id
   WHERE s.lead_id = l.id AND s.master_id = l.master_id AND jsonb_typeof(f.agent_rules -> 'standby_minutes') = 'number'
     AND s.owner = 'human' AND s.state = 'standby' AND s.reason = 'agente_ocioso'
     AND NOT EXISTS (SELECT 1 FROM _alvo t WHERE t.lead_id = s.lead_id);

  SELECT count(*), count(sdr_id) INTO n_agente, n_sdr FROM _alvo;
  RAISE NOTICE 'Leads do agente: %, com SDR do agente: %', n_agente, n_sdr;
  DROP TABLE IF EXISTS pg_temp._alvo;
END $$;

-- Resultado
SELECT reason, count(*) FROM agent_lead_state
 WHERE reason IN ('ajuste_ultima_msg_agente', 'regra_do_funil', 'agente_ocioso') AND state = 'standby'
 GROUP BY reason;
