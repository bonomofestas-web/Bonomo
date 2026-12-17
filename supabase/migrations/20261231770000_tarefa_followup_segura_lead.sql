-- Tarefa de follow-up em aberto segura o lead antes de ele ser passado ao agente de IA.
-- Regra por funil (agent_rules.followup_task_guard_hours; sem o campo = desligado):
--   * tarefa do tipo follow-up em aberto e o cliente nao escreveu depois dela: o Standby nao passa o lead; o prazo vai para o fim da protecao.
--     Tarefa SEM hora: criacao + N horas. Tarefa COM hora marcada: a hora + tolerancia (padrao 5 min), sem o limite das N horas;
--   * cliente escreveu depois da tarefa: vale o prazo normal do Standby;
--   * protecao acabou com a tarefa ainda aberta: o agente assume, mesmo com a conversa encerrada por inatividade.
-- Nao vale fora do expediente nem para lead novo. Idempotente.

ALTER TABLE public.agent_lead_state ADD COLUMN IF NOT EXISTS followup_guard_until TIMESTAMPTZ;

-- Fim da protecao do lead, ou NULL quando nao ha protecao. Por tarefa de follow-up em aberto:
--   * com hora marcada (due_date + due_time, horario de Sao Paulo): vale ate a hora + tolerancia (followup_task_late_minutes, padrao 5);
--   * sem hora: vale ate a criacao + N horas (followup_task_guard_hours).
-- So conta se o cliente nao escreveu depois da criacao da tarefa. p_expired = true: ignora a janela (para checar "ainda aberta e sem resposta do cliente").
CREATE OR REPLACE FUNCTION public.f5_agent_followup_guard(p_lead UUID, p_expired BOOLEAN DEFAULT false)
RETURNS TIMESTAMPTZ LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE v_h INTEGER; v_late INTEGER; v_in TIMESTAMPTZ; v_end TIMESTAMPTZ;
BEGIN
  SELECT NULLIF(f5_agent_rule_minutes(l.funnel_id, 'followup_task_guard_hours'), 0), COALESCE(f5_agent_rule_minutes(l.funnel_id, 'followup_task_late_minutes'), 5)
    INTO v_h, v_late FROM leads l WHERE l.id = p_lead;
  IF v_h IS NULL THEN RETURN NULL; END IF;
  SELECT max(a.timestamp) INTO v_in FROM lead_activities a
   WHERE a.lead_id = p_lead AND a.type = 'contact' AND a.author_id IS NULL AND COALESCE(a.title, '') ILIKE '%recebid%'
     AND NOT COALESCE((a.metadata->>'isViewAudit')::boolean, false);
  SELECT max(x.fim) INTO v_end FROM (
    SELECT CASE WHEN t.due_date IS NOT NULL AND COALESCE(t.due_time, '') ~ '^[0-2]?[0-9]:[0-5][0-9]'
                THEN ((t.due_date + substring(t.due_time from '^[0-2]?[0-9]:[0-5][0-9]')::time) AT TIME ZONE 'America/Sao_Paulo') + make_interval(mins => v_late)
                ELSE t.created_at + make_interval(hours => v_h) END AS fim,
           t.created_at
      FROM admin_tasks t JOIN leads l ON l.id = t.lead_id AND COALESCE(t.master_id, l.master_id) = l.master_id
     WHERE t.lead_id = p_lead AND t.type = 'followup' AND COALESCE(t.agent_wake, false) = false
       AND t.completed_at IS NULL AND lower(COALESCE(t.status, '')) NOT IN ('completed', 'done', 'cancelled', 'canceled')
  ) x
  WHERE (v_in IS NULL OR v_in <= x.created_at) AND (p_expired OR x.fim > now());
  RETURN v_end;
END $$;
REVOKE ALL ON FUNCTION public.f5_agent_followup_guard(UUID, BOOLEAN) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.f5_agent_followup_guard(UUID, BOOLEAN) TO service_role;

-- Qualquer mensagem de conversa zera a marca (volta o prazo normal). O encerramento (da equipe, do agente ou por inatividade)
-- apaga o prazo no gatilho do Standby: aqui o prazo da protecao e devolvido. Nome com "zz" para rodar depois de trg_f5_agent_on_activity.
CREATE OR REPLACE FUNCTION public.f5_agent_guard_activity() RETURNS TRIGGER
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NEW.type = 'contact' AND NOT COALESCE((NEW.metadata->>'isViewAudit')::boolean, false) AND COALESCE(NEW.title, '') <> 'Mensagem Visualizada' THEN
    IF COALESCE((NEW.metadata->>'isSessionEnd')::boolean, false) OR COALESCE(NEW.title, '') ~* 'conversa encerrada|atendimento finalizado|sess[aã]o encerrada' THEN
      UPDATE agent_lead_state SET takeover_due_at = followup_guard_until
       WHERE lead_id = NEW.lead_id AND followup_guard_until > now() AND takeover_due_at IS NULL AND owner = 'human';
    ELSE
      UPDATE agent_lead_state SET followup_guard_until = NULL WHERE lead_id = NEW.lead_id AND followup_guard_until IS NOT NULL;
    END IF;
  END IF;
  RETURN NEW;
EXCEPTION WHEN OTHERS THEN RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS trg_f5_agent_zz_guard ON public.lead_activities;
CREATE TRIGGER trg_f5_agent_zz_guard AFTER INSERT ON public.lead_activities FOR EACH ROW EXECUTE FUNCTION public.f5_agent_guard_activity();

CREATE OR REPLACE FUNCTION public.f5_agent_auto_takeover(p_lead uuid)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE v agent_lead_state; l RECORD; a RECORD; v_owner UUID; v_owner_name TEXT; v_agent_name TEXT; v_min INTEGER; v_off BOOLEAN := false; v_guard TIMESTAMPTZ; v_expired BOOLEAN := false; v_hours INTEGER;
BEGIN
  SELECT * INTO v FROM agent_lead_state
   WHERE lead_id = p_lead AND takeover_due_at <= now() AND ((owner = 'human' AND state = 'standby') OR owner = 'bot')
   FOR UPDATE SKIP LOCKED;
  IF NOT FOUND THEN RETURN NULL; END IF;
  SELECT id, master_id, funnel_id, venue_id, sdr_id, stage, created_at INTO l FROM leads
   WHERE id = p_lead AND master_id = v.master_id AND NOT COALESCE(is_archived, false);
  IF l.id IS NULL OR (f5_agent_serves(v.agent_id::text, l.master_id, l.funnel_id) IS NULL AND v.guest_funnel_id IS DISTINCT FROM l.funnel_id) OR (NOT f5_agent_stage_allowed(l.funnel_id, l.stage) AND NOT (f5_agent_off_hours(l.funnel_id) AND f5_lead_waiting(l.id))) THEN
    UPDATE agent_lead_state SET takeover_due_at = NULL, updated_at = now() WHERE lead_id = p_lead;
    RETURN NULL;
  END IF;
  -- Tarefa de follow-up em aberto segura o lead (so o passe da equipe; fora do expediente o agente so colabora)
  IF v.owner = 'human' AND NOT f5_agent_off_hours(l.funnel_id) THEN
    v_guard := f5_agent_followup_guard(p_lead);
    IF v_guard IS NOT NULL AND v_guard > now() THEN
      UPDATE agent_lead_state SET takeover_due_at = v_guard, followup_guard_until = v_guard, updated_at = now() WHERE lead_id = p_lead;
      RETURN NULL;
    END IF;
    -- a protecao acabou com a tarefa ainda aberta e o cliente sem escrever: o agente assume, mesmo com a conversa encerrada por inatividade
    IF v.followup_guard_until IS NOT NULL AND v.followup_guard_until <= now() AND f5_agent_followup_guard(p_lead, true) IS NOT NULL THEN
      v_expired := true;
      v_hours := f5_agent_rule_minutes(l.funnel_id, 'followup_task_guard_hours');
    END IF;
  END IF;
  -- conversa encerrada (ultima atividade de conversa e o encerramento): nao age
  IF NOT v_expired AND EXISTS (SELECT 1 FROM (SELECT x.metadata, x.title FROM lead_activities x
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
  UPDATE agent_lead_state SET owner = 'bot', state = 'waiting', reason = CASE WHEN v_off THEN 'fora_do_expediente' WHEN v_expired THEN 'followup_vencido' ELSE 'sem_interacao' END, off_hours = v_off, followup_guard_until = NULL, task_id = NULL, cause_activity_id = NULL,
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
          CASE WHEN v_off THEN 'Fora do expediente da equipe: o agente atende em colaboração e o SDR continua responsável' || CASE WHEN v_owner_name IS NOT NULL THEN ' (' || v_owner_name || ')' ELSE '' END || '.' WHEN v_expired THEN 'A equipe não concluiu a tarefa de follow-up no prazo.' ELSE 'Conversa aberta sem interação' || CASE WHEN v_min IS NOT NULL THEN ' por ' || v_min || ' min' ELSE '' END || '.'
            || CASE WHEN v_owner_name IS NOT NULL THEN ' SDR responsável: ' || v_owner_name || '.' ELSE '' END END,
          v.agent_id, COALESCE(v_agent_name, 'Agente de IA'), now(),
          jsonb_build_object('via', 'ai_agent', 'auto_takeover', true, 'minutes', v_min, 'off_hours', v_off));

  PERFORM f5_agent_enqueue_event(l.id, 'auto_takeover');
  RETURN v.agent_id;
END $function$;

-- Encerramento automatico: o lead protegido pela tarefa tambem fecha em 5 min
CREATE OR REPLACE FUNCTION public.f5_auto_close_idle(p_minutes INTEGER DEFAULT 5, p_window_hours INTEGER DEFAULT 6)
RETURNS INTEGER LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_closed INTEGER := 0; v_secret TEXT;
BEGIN
  WITH last_chat AS (
    -- última atividade de conversa de cada lead (visualização e marcadores de leitura não contam como interação)
    SELECT DISTINCT ON (a.lead_id) a.lead_id, a.timestamp AS ts, a.metadata, a.title
      FROM lead_activities a
     WHERE a.type = 'contact' AND a.timestamp > now() - make_interval(hours => p_window_hours)
       AND NOT COALESCE((a.metadata->>'isViewAudit')::boolean, false) AND COALESCE(a.title, '') <> 'Mensagem Visualizada'
     ORDER BY a.lead_id, a.timestamp DESC
  ), due AS (
    SELECT c.lead_id, l.master_id, l.phone
      FROM last_chat c
      JOIN leads l ON l.id = c.lead_id
      LEFT JOIN commercial_funnels f ON f.id = l.funnel_id
     WHERE c.ts <= now() - make_interval(mins => p_minutes)
       AND NOT (COALESCE((c.metadata->>'isSessionEnd')::boolean, false) OR COALESCE(c.title, '') ~* 'conversa encerrada|atendimento finalizado|sess[aã]o encerrada')
       AND l.master_id IS NOT NULL AND NOT COALESCE(l.is_archived, false)
       AND COALESCE(f.name, '') <> 'Colaboradores e Fornecedores'
       AND NOT EXISTS (SELECT 1 FROM agent_queue q WHERE q.lead_id = l.id AND q.status IN ('queued', 'active'))
       AND NOT EXISTS (SELECT 1 FROM agent_lead_state s WHERE s.lead_id = l.id AND s.takeover_due_at IS NOT NULL AND s.followup_guard_until IS NULL)
     LIMIT 300
  ), ins AS (
    INSERT INTO lead_activities (id, lead_id, master_id, type, title, text, author_name, status, timestamp, metadata)
    SELECT gen_random_uuid(), d.lead_id, d.master_id, 'contact', 'Conversa Encerrada',
           'Conversa encerrada automaticamente por inatividade (' || p_minutes || ' min sem mensagens)', 'Sistema', 'read', now(),
           jsonb_build_object('isSessionEnd', true, 'auto', true, 'idleMinutes', p_minutes, 'closedByName', 'Sistema', 'recipientPhone', d.phone, 'phone', d.phone, 'fromMe', true)
      FROM due d
    RETURNING 1
  )
  SELECT count(*) INTO v_closed FROM ins;

  -- acorda o servidor uma vez para o resumo sair já (sem isso ele só sai quando o relógio acordar por outro motivo)
  IF v_closed > 0 THEN
    BEGIN
      SELECT decrypted_secret INTO v_secret FROM vault.decrypted_secrets WHERE name = 'cron_secret' LIMIT 1;
      IF v_secret IS NOT NULL THEN
        PERFORM net.http_post(
          url := 'https://sistemaf5.com.br/api/mcp?action=tick',
          headers := jsonb_build_object('Content-Type', 'application/json', 'Authorization', 'Bearer ' || v_secret),
          body := '{}'::jsonb, timeout_milliseconds := 30000);
      END IF;
    EXCEPTION WHEN OTHERS THEN NULL;
    END;
  END IF;
  RETURN v_closed;
END $$;
NOTIFY pgrst, 'reload schema';
