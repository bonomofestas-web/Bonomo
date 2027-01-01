-- ==============================================================================
-- F5 SYSTEM • TAREFA DO AVATAR E PAUSA POR MENSAGEM
-- 1) Lead com tarefa do avatar pendente fica em Standby: só sai dele cancelando a tarefa.
-- 2) Tarefa criada para um avatar em lead que ele não atende o coloca em Standby até ela rodar.
-- 3) Pessoa escreve por cima do avatar: funil com "Standby em todos" volta ao Standby; funil "só leads novos" pausa.
-- Escopo sempre por lead/conta. Idempotente.
-- ==============================================================================

-- Tarefas do avatar que ainda vão rodar neste lead
CREATE OR REPLACE FUNCTION public.f5_agent_lead_tasks(p_lead uuid)
RETURNS TABLE (id uuid, title text, due_date date, due_time text, agent_id uuid)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT t.id, t.title::text, t.due_date::date, t.due_time::text, c.id
    FROM admin_tasks t
    JOIN leads l ON l.id = t.lead_id AND l.master_id = t.master_id
    JOIN collaborators c ON c.id::text = (t.assigned_to_ids[1])::text AND c.master_id = t.master_id AND c.is_agent AND COALESCE(c.active, true)
   WHERE t.lead_id = p_lead AND t.agent_wake AND t.agent_notified_at IS NULL AND t.status IN ('todo', 'in_progress')
     AND cardinality(t.assigned_to_ids) = 1 AND t.due_date >= (now() AT TIME ZONE 'America/Sao_Paulo')::date - 1
   ORDER BY t.due_date, t.due_time NULLS FIRST
$$;
REVOKE ALL ON FUNCTION public.f5_agent_lead_tasks(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.f5_agent_lead_tasks(uuid) TO service_role;

-- O que a tela mostra antes de tirar o avatar do Standby (só leads da conta)
CREATE OR REPLACE FUNCTION public.f5_agent_pending_tasks(p_lead uuid)
RETURNS TABLE (id uuid, title text, due_date date, due_time text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT t.id, t.title, t.due_date, t.due_time FROM leads l CROSS JOIN LATERAL f5_agent_lead_tasks(l.id) t
   WHERE l.id = p_lead AND l.master_id = f5_current_master_id()
$$;
REVOKE ALL ON FUNCTION public.f5_agent_pending_tasks(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.f5_agent_pending_tasks(uuid) TO authenticated, service_role;

-- Cancelar as tarefas do avatar (quem pode pausar), antes de desativá-lo no lead
CREATE OR REPLACE FUNCTION public.f5_agent_cancel_tasks(p_lead uuid)
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_funnel uuid; n integer;
BEGIN
  SELECT funnel_id INTO v_funnel FROM leads WHERE id = p_lead AND master_id = f5_current_master_id();
  IF NOT FOUND THEN RAISE EXCEPTION 'Lead nao encontrado.'; END IF;
  PERFORM f5_agent_assert_pause(v_funnel);
  UPDATE agent_queue SET status = 'canceled', finished_at = now()
   WHERE lead_id = p_lead AND status = 'queued' AND task_id IN (SELECT id FROM f5_agent_lead_tasks(p_lead));
  UPDATE admin_tasks SET status = 'cancelled', agent_wake = false, mandatory_feedback = 'Cancelada ao tirar o avatar do Standby.'
   WHERE id IN (SELECT id FROM f5_agent_lead_tasks(p_lead));
  GET DIAGNOSTICS n = ROW_COUNT;
  RETURN n;
END $$;
REVOKE ALL ON FUNCTION public.f5_agent_cancel_tasks(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.f5_agent_cancel_tasks(uuid) TO authenticated, service_role;

-- Com tarefa pendente, nada tira o avatar do Standby (nem pausa automática)
CREATE OR REPLACE FUNCTION public.f5_agent_task_hold() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NEW.owner = 'human' AND NEW.state = 'human' AND EXISTS (SELECT 1 FROM f5_agent_lead_tasks(NEW.lead_id)) THEN
    NEW.state := 'standby'; NEW.reason := 'tarefa_agendada'; NEW.takeover_due_at := NULL; NEW.queued_at := NULL;
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS trg_f5_agent_zz_task_hold ON public.agent_lead_state;
CREATE TRIGGER trg_f5_agent_zz_task_hold BEFORE INSERT OR UPDATE ON public.agent_lead_state FOR EACH ROW EXECUTE FUNCTION public.f5_agent_task_hold();

-- Tarefa criada, fechada ou trocada de mãos: liga ou desliga o Standby por tarefa
CREATE OR REPLACE FUNCTION public.f5_agent_task_standby() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_lead uuid; t record; l record;
BEGIN
  v_lead := CASE WHEN TG_OP = 'DELETE' THEN OLD.lead_id ELSE NEW.lead_id END;
  IF v_lead IS NULL THEN RETURN NULL; END IF;
  SELECT id, master_id, funnel_id INTO l FROM leads WHERE id = v_lead;
  IF NOT FOUND THEN RETURN NULL; END IF;
  SELECT * INTO t FROM f5_agent_lead_tasks(v_lead) LIMIT 1;
  IF FOUND THEN
    IF NOT EXISTS (SELECT 1 FROM collaborators c WHERE c.id = t.agent_id AND l.funnel_id = ANY (c.agent_funnel_ids)) THEN RETURN NULL; END IF;
    INSERT INTO agent_lead_state (lead_id, master_id, agent_id, owner, state, reason)
    VALUES (l.id, l.master_id, t.agent_id, 'human', 'standby', 'tarefa_agendada')
    ON CONFLICT (lead_id) DO UPDATE SET agent_id = excluded.agent_id, state = 'standby', reason = 'tarefa_agendada', takeover_due_at = NULL, updated_at = now()
      WHERE agent_lead_state.owner = 'human' AND agent_lead_state.state = 'human';
  ELSE
    -- acabou a tarefa que o segurava: volta a ficar fora, como estava
    UPDATE agent_lead_state SET state = 'human', reason = 'desativado', takeover_due_at = NULL, updated_at = now()
     WHERE lead_id = v_lead AND owner = 'human' AND state = 'standby' AND reason = 'tarefa_agendada';
  END IF;
  RETURN NULL;
EXCEPTION WHEN OTHERS THEN RAISE WARNING 'f5_agent_task_standby: %', SQLERRM; RETURN NULL;
END $$;
DROP TRIGGER IF EXISTS trg_f5_agent_zz_task_standby ON public.admin_tasks;
CREATE TRIGGER trg_f5_agent_zz_task_standby AFTER INSERT OR DELETE OR UPDATE OF status, assigned_to_ids, due_date, agent_wake ON public.admin_tasks
  FOR EACH ROW EXECUTE FUNCTION public.f5_agent_task_standby();

-- Funil em que o avatar acompanha todos os leads abertos ("Standby em todos")
CREATE OR REPLACE FUNCTION public.f5_agent_standby_all(p_lead uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT COALESCE((SELECT lower(COALESCE(f.agent_rules ->> 'monitor_existing', 'true')) <> 'false' OR lower(COALESCE(f.agent_rules ->> 'standby_lock', '')) = 'true'
                     FROM leads l JOIN commercial_funnels f ON f.id = l.funnel_id WHERE l.id = p_lead), true)
$$;
REVOKE ALL ON FUNCTION public.f5_agent_standby_all(uuid) FROM PUBLIC, anon, authenticated;

-- Tarefa do próprio avatar também roda com o lead em Standby
CREATE OR REPLACE FUNCTION public.f5_agent_enqueue_task(p_task UUID) RETURNS BOOLEAN
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE t RECORD; v agent_lead_state;
BEGIN
  SELECT id, master_id, lead_id, created_by_id INTO t FROM admin_tasks WHERE id = p_task AND agent_wake AND agent_notified_at IS NULL AND status IN ('todo', 'in_progress');
  IF NOT FOUND OR t.lead_id IS NULL THEN RETURN false; END IF;
  SELECT * INTO v FROM agent_lead_state WHERE lead_id = t.lead_id AND master_id = t.master_id AND (owner = 'bot' OR state = 'standby') AND agent_id::text = t.created_by_id::text;
  IF NOT FOUND THEN RETURN false; END IF;
  IF EXISTS (SELECT 1 FROM agent_queue WHERE lead_id = t.lead_id AND status IN ('queued', 'active')) THEN RETURN false; END IF;
  INSERT INTO agent_queue (master_id, agent_id, lead_id, kind, task_id) VALUES (t.master_id, v.agent_id, t.lead_id, 'task_due', t.id);
  UPDATE admin_tasks SET agent_notified_at = now() WHERE id = t.id;
  UPDATE agent_lead_state SET state = CASE WHEN state IN ('replying', 'acionado') THEN state ELSE 'queued' END,
         queued_at = COALESCE(queued_at, now()), followup_streak = followup_streak + 1, updated_at = now() WHERE lead_id = t.lead_id AND owner = 'bot';
  RETURN true;
EXCEPTION WHEN unique_violation THEN RETURN false;
END $$;
REVOKE ALL ON FUNCTION public.f5_agent_enqueue_task(UUID) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.f5_agent_enqueue_task(UUID) TO service_role;

-- Ajustes pontuais nas funções que já existem (o restante delas fica igual)
DO $$
DECLARE r record; v_def text; v_new text;
BEGIN
  FOR r IN SELECT * FROM (VALUES
    -- pessoa escreveu por cima: sem "Standby em todos", o avatar pausa de vez
    ('f5_agent_set_human', $a$WHEN p_reason IN ('mensagem', 'trabalho', 'assumido') THEN 'standby'$a$,
       $b$WHEN p_reason = 'mensagem' AND NOT f5_agent_standby_all(p_lead) THEN 'human' WHEN p_reason IN ('mensagem', 'trabalho', 'assumido') THEN 'standby'$b$),
    ('f5_agent_set_human', $a$takeover_due_at = CASE WHEN v_min IS NOT NULL$a$,
       $b$takeover_due_at = CASE WHEN v_min IS NOT NULL AND (p_reason <> 'mensagem' OR f5_agent_standby_all(p_lead))$b$),
    -- Standby só por causa da tarefa não arma prazo nem faz o avatar assumir
    ('f5_agent_on_activity', $a$v.reason = 'standby_aguardando'$a$, $b$v.reason IN ('standby_aguardando', 'tarefa_agendada')$b$),
    -- fora do expediente não pega quem foi pausado, desativado ou só espera uma tarefa
    ('f5_agent_off_hours_tick', $a$WHERE s2.owner = 'human' AND s2.state IN ('standby', 'human')$a$,
       $b$WHERE s2.owner = 'human' AND s2.state IN ('standby', 'human') AND COALESCE(s2.reason, '') <> 'tarefa_agendada' AND NOT (s2.state = 'human' AND COALESCE(s2.reason, '') IN ('desativado', 'mensagem'))$b$)
  ) AS t(fn, antes, depois)
  LOOP
    SELECT pg_get_functiondef(p.oid) INTO v_def FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace WHERE n.nspname = 'public' AND p.proname = r.fn LIMIT 1;
    IF v_def IS NULL THEN RAISE EXCEPTION 'f5 tarefa do avatar: funcao % nao encontrada', r.fn; END IF;
    CONTINUE WHEN position(r.depois IN v_def) > 0;
    v_new := replace(v_def, r.antes, r.depois);
    IF v_new = v_def THEN RAISE EXCEPTION 'f5 tarefa do avatar: trecho nao encontrado em %', r.fn; END IF;
    EXECUTE v_new;
  END LOOP;
END $$;
NOTIFY pgrst, 'reload schema';
