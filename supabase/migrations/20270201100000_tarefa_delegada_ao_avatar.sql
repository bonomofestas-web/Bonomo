-- Tarefa delegada a um avatar de IA por Master, Diretoria ou Gerência: o avatar é acordado no prazo, envia a mensagem
-- daquele lead (mesmo que ele esteja com a equipe) e a tarefa fecha sozinha. Tudo por master_id. Idempotente.
-- Também corrige o relógio: tarefa vencida com aviso não acordava o servidor sozinha.

ALTER TABLE public.admin_tasks ADD COLUMN IF NOT EXISTS delegated_by UUID REFERENCES public.collaborators(id) ON DELETE SET NULL;

-- A tarefa vira "do avatar" quando Master, Diretoria ou Gerência a deixa só com ele, num lead do funil que ele atende
CREATE OR REPLACE FUNCTION public.f5_agent_can_delegate(p_agent UUID, p_lead UUID) RETURNS UUID
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE v_me UUID := public.f5_my_collaborator_id(); v_master UUID := public.f5_current_master_id(); v_level TEXT := public.f5_caller_level(); l RECORD;
BEGIN
  IF v_me IS NULL OR v_master IS NULL OR v_level NOT IN ('dev', 'top', 'manager') THEN RETURN NULL; END IF;
  SELECT venue_id, funnel_id INTO l FROM leads WHERE id = p_lead AND master_id = v_master;
  IF NOT FOUND THEN RETURN NULL; END IF;
  IF v_level = 'manager' AND NOT COALESCE(l.venue_id IN (SELECT unnest(f5_my_venue_ids())), false) THEN RETURN NULL; END IF;
  IF NOT EXISTS (SELECT 1 FROM collaborators WHERE id = p_agent AND master_id = v_master AND is_agent AND COALESCE(active, true)
                   AND COALESCE(agent_config ->> 'role', '') <> 'summarizer' AND l.funnel_id = ANY (agent_funnel_ids)) THEN RETURN NULL; END IF;
  RETURN v_me;
END $$;
REVOKE ALL ON FUNCTION public.f5_agent_can_delegate(UUID, UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.f5_agent_can_delegate(UUID, UUID) TO authenticated;
DROP FUNCTION IF EXISTS public.f5_delegate_agent_task(UUID, UUID, DATE, TEXT, TEXT);

-- A tela nunca escreve as marcas do avatar direto: quem decide é este gatilho
CREATE OR REPLACE FUNCTION public.f5_agent_task_guard() RETURNS trigger
LANGUAGE plpgsql SET search_path = public AS $$
DECLARE v_by UUID; v_moved BOOLEAN;
BEGIN
  IF current_user IN ('authenticated', 'anon') THEN
    IF TG_OP = 'INSERT' THEN NEW.delegated_by := NULL; NEW.agent_wake := false;
    ELSE NEW.delegated_by := OLD.delegated_by; NEW.agent_wake := OLD.agent_wake; END IF;
    v_moved := TG_OP = 'INSERT';
    IF TG_OP = 'UPDATE' THEN v_moved := NEW.assigned_to_ids IS DISTINCT FROM OLD.assigned_to_ids; END IF;
    IF v_moved THEN
      IF TG_OP = 'UPDATE' AND OLD.delegated_by IS NOT NULL THEN NEW.delegated_by := NULL; NEW.agent_wake := false; END IF;
      IF NEW.lead_id IS NOT NULL AND cardinality(NEW.assigned_to_ids) = 1 AND NEW.status IN ('todo', 'in_progress') THEN
        v_by := public.f5_agent_can_delegate(NEW.assigned_to_ids[1], NEW.lead_id);
        IF v_by IS NOT NULL THEN
          NEW.delegated_by := v_by; NEW.agent_wake := true; NEW.agent_notified_at := NULL; NEW.cancel_reason := NULL; NEW.cancel_on := ARRAY['opt_out'];
        END IF;
      END IF;
    END IF;
  END IF;
  IF TG_OP = 'UPDATE' AND NEW.delegated_by IS NOT NULL AND (NEW.due_date IS DISTINCT FROM OLD.due_date OR NEW.due_time IS DISTINCT FROM OLD.due_time) AND NEW.status IN ('todo', 'in_progress') THEN
    NEW.agent_notified_at := NULL; NEW.cancel_reason := NULL;
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS trg_f5_agent_task_guard ON public.admin_tasks;
CREATE TRIGGER trg_f5_agent_task_guard BEFORE INSERT OR UPDATE ON public.admin_tasks FOR EACH ROW EXECUTE FUNCTION public.f5_agent_task_guard();

-- Coloca a delegada vencida na fila do avatar (não depende de quem está com o lead)
CREATE OR REPLACE FUNCTION public.f5_agent_enqueue_delegated(p_task UUID) RETURNS BOOLEAN
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE t RECORD;
BEGIN
  SELECT id, master_id, lead_id, assigned_to_ids[1] AS agent_id INTO t FROM admin_tasks
   WHERE id = p_task AND delegated_by IS NOT NULL AND agent_wake AND agent_notified_at IS NULL AND status IN ('todo', 'in_progress') FOR UPDATE;
  IF NOT FOUND OR t.lead_id IS NULL OR t.agent_id IS NULL THEN RETURN false; END IF;
  IF EXISTS (SELECT 1 FROM agent_queue WHERE lead_id = t.lead_id AND status IN ('queued', 'active')) THEN RETURN false; END IF;
  INSERT INTO agent_queue (master_id, agent_id, lead_id, kind, task_id) VALUES (t.master_id, t.agent_id, t.lead_id, 'task_due', t.id);
  UPDATE admin_tasks SET agent_notified_at = now() WHERE id = t.id;
  RETURN true;
EXCEPTION WHEN unique_violation THEN RETURN false;
END $$;
REVOKE ALL ON FUNCTION public.f5_agent_enqueue_delegated(UUID) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.f5_agent_enqueue_delegated(UUID) TO service_role;

-- Quem fecha a tarefa é o servidor, quando o avatar aceita o aviso
DROP TRIGGER IF EXISTS trg_f5_agent_task_done ON public.lead_activities;
DROP FUNCTION IF EXISTS public.f5_agent_task_done_on_send();

-- Relógio: passa a olhar as tarefas vencidas (das 8h às 22h, só as de ontem para cá, para não disparar atrasadas antigas)
DO $$
DECLARE j RECORD;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'pg_cron') THEN RETURN; END IF;
  FOR j IN SELECT jobid, command FROM cron.job WHERE jobname = 'agent-queue-tick' AND position('admin_tasks' IN command) = 0 LOOP
    PERFORM cron.alter_job(j.jobid, command := regexp_replace(j.command, ';\s*$', '') ||
      $c$ OR EXISTS (SELECT 1 FROM public.admin_tasks WHERE agent_wake AND agent_notified_at IS NULL AND status IN ('todo', 'in_progress')
            AND due_date >= (now() AT TIME ZONE 'America/Sao_Paulo')::date - 1
            AND (due_date + COALESCE(NULLIF(substring(due_time FROM '^[0-2][0-9]:[0-5][0-9]'), ''), '00:00')::time) <= (now() AT TIME ZONE 'America/Sao_Paulo')
            AND (now() AT TIME ZONE 'America/Sao_Paulo')::time BETWEEN '08:00' AND '22:00');$c$);
  END LOOP;
END $$;
NOTIFY pgrst, 'reload schema';
