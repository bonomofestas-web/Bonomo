-- ==============================================================================
-- F5 SYSTEM • DUAS VERSÕES DO STANDBY DO AVATAR
--   Standby agora (standby_manual): os prazos do funil passam a contar no momento em que é acionado.
--   Standby na próxima ação (standby_aguardando): o avatar fica parado até a equipe agir no lead (mensagem,
--   anotação, tarefa, mudança de etapa/temperatura). Aí vira o Standby normal e os prazos começam a contar.
-- Depende de 20270126100000_pausa_do_avatar. Escopo por lead/conta. Idempotente.
-- ==============================================================================

-- Arma o prazo do Standby a partir da conversa como ela está agora
CREATE OR REPLACE FUNCTION public.f5_agent_arm_standby(p_lead uuid) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE l record; m record; v_min int; v_fu int; v_in boolean;
BEGIN
  SELECT funnel_id, stage INTO l FROM leads WHERE id = p_lead;
  IF l.funnel_id IS NULL OR NOT f5_agent_stage_allowed(l.funnel_id, l.stage) THEN RETURN; END IF;
  SELECT title, metadata, author_id INTO m FROM lead_activities
   WHERE lead_id = p_lead AND type = 'contact' AND NOT COALESCE((metadata->>'isViewAudit')::boolean, false) AND COALESCE(title, '') <> 'Mensagem Visualizada'
   ORDER BY timestamp DESC LIMIT 1;
  -- sem conversa, ou conversa encerrada: não há o que cobrar ainda (a próxima mensagem arma)
  IF NOT FOUND OR COALESCE((m.metadata->>'isSessionEnd')::boolean, false) OR COALESCE(m.title, '') ~* 'conversa encerrada|atendimento finalizado' THEN RETURN; END IF;
  v_min := f5_agent_rule_minutes(l.funnel_id, 'standby_minutes');
  v_fu := f5_agent_rule_minutes(l.funnel_id, 'followup_minutes');
  v_in := m.author_id IS NULL AND COALESCE(m.title, '') ILIKE '%recebid%';
  UPDATE agent_lead_state SET
         takeover_due_at = CASE WHEN (v_in OR v_fu IS NULL) AND v_min IS NOT NULL THEN now() + make_interval(mins => v_min) END,
         followup_due_at = CASE WHEN NOT v_in AND v_fu IS NOT NULL THEN now() + make_interval(mins => v_fu) END,
         idle_check_at = NULL, updated_at = now()
   WHERE lead_id = p_lead AND owner = 'human' AND state = 'standby';
END $$;
REVOKE ALL ON FUNCTION public.f5_agent_arm_standby(uuid) FROM PUBLIC, anon, authenticated;

-- "Standby agora": o mesmo de antes, já com o prazo contando
DO $$
DECLARE v_def text; v_new text;
BEGIN
  SELECT pg_get_functiondef(p.oid) INTO v_def FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace WHERE n.nspname = 'public' AND p.proname = 'f5_agent_standby' LIMIT 1;
  IF position('f5_agent_arm_standby' IN v_def) = 0 THEN
    v_new := replace(v_def, 'SELECT * INTO v FROM agent_lead_state WHERE lead_id = p_lead;
  RETURN v;', 'PERFORM f5_agent_arm_standby(p_lead);
  SELECT * INTO v FROM agent_lead_state WHERE lead_id = p_lead;
  RETURN v;');
    IF v_new = v_def THEN RAISE EXCEPTION 'f5 standby: trecho nao encontrado'; END IF;
    EXECUTE v_new;
  END IF;
END $$;

-- "Standby na próxima ação"
CREATE OR REPLACE FUNCTION public.f5_agent_standby_wait(p_lead uuid)
RETURNS public.agent_lead_state LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v public.agent_lead_state;
BEGIN
  PERFORM f5_agent_standby(p_lead); -- confere permissão e conta, e cancela a fila
  UPDATE agent_lead_state SET reason = 'standby_aguardando', takeover_due_at = NULL, followup_due_at = NULL, followup_until = NULL,
         followup_guard_until = NULL, idle_check_at = NULL, updated_at = now() WHERE lead_id = p_lead;
  SELECT * INTO v FROM agent_lead_state WHERE lead_id = p_lead;
  RETURN v;
END $$;
REVOKE ALL ON FUNCTION public.f5_agent_standby_wait(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.f5_agent_standby_wait(uuid) TO authenticated, service_role;

-- A equipe agiu: acorda o Standby em espera
CREATE OR REPLACE FUNCTION public.f5_agent_standby_wake(p_lead uuid) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  UPDATE agent_lead_state SET reason = 'standby_manual', since = now(), updated_at = now()
   WHERE lead_id = p_lead AND owner = 'human' AND state = 'standby' AND reason = 'standby_aguardando';
  IF FOUND THEN PERFORM f5_agent_arm_standby(p_lead); END IF;
END $$;
REVOKE ALL ON FUNCTION public.f5_agent_standby_wake(uuid) FROM PUBLIC, anon, authenticated;

-- mensagem, anotação e demais registros feitos por uma pessoa (o aviso da própria pausa não conta)
CREATE OR REPLACE FUNCTION public.f5_agent_wake_on_activity() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF COALESCE(NEW.title, '') NOT LIKE 'Avatar %' AND COALESCE(NEW.title, '') <> 'Atendimento assumido'
     AND f5_is_human_activity(NEW.type, NEW.title, NEW.author_id, NEW.metadata) THEN
    PERFORM f5_agent_standby_wake(NEW.lead_id);
  END IF;
  RETURN NEW;
EXCEPTION WHEN OTHERS THEN RETURN NEW;
END $$;
-- "zzz_": depois dos gatilhos do avatar, para o prazo armado aqui ser o que vale
DROP TRIGGER IF EXISTS trg_f5_agent_zzzz_standby_wake ON public.lead_activities;
CREATE TRIGGER trg_f5_agent_zzzz_standby_wake AFTER INSERT ON public.lead_activities FOR EACH ROW EXECUTE FUNCTION public.f5_agent_wake_on_activity();

-- tarefa criada por uma pessoa
CREATE OR REPLACE FUNCTION public.f5_agent_wake_on_task() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NEW.lead_id IS NOT NULL AND NOT COALESCE(NEW.agent_wake, false)
     AND EXISTS (SELECT 1 FROM collaborators c WHERE c.id::text = NEW.created_by_id::text AND NOT COALESCE(c.is_agent, false)) THEN
    PERFORM f5_agent_standby_wake(NEW.lead_id);
  END IF;
  RETURN NEW;
EXCEPTION WHEN OTHERS THEN RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS trg_f5_agent_standby_wake_task ON public.admin_tasks;
CREATE TRIGGER trg_f5_agent_standby_wake_task AFTER INSERT ON public.admin_tasks FOR EACH ROW EXECUTE FUNCTION public.f5_agent_wake_on_task();

-- movimentação feita na tela (etapa, funil ou temperatura)
CREATE OR REPLACE FUNCTION public.f5_agent_wake_on_lead() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF COALESCE(NULLIF(current_setting('request.jwt.claims', true), '')::jsonb ->> 'role', '') = 'authenticated'
     AND (NEW.stage IS DISTINCT FROM OLD.stage OR NEW.funnel_id IS DISTINCT FROM OLD.funnel_id OR NEW.temperature IS DISTINCT FROM OLD.temperature) THEN
    PERFORM f5_agent_standby_wake(NEW.id);
  END IF;
  RETURN NEW;
EXCEPTION WHEN OTHERS THEN RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS trg_f5_agent_zzzz_standby_wake_lead ON public.leads;
CREATE TRIGGER trg_f5_agent_zzzz_standby_wake_lead AFTER UPDATE OF stage, funnel_id, temperature ON public.leads FOR EACH ROW EXECUTE FUNCTION public.f5_agent_wake_on_lead();

-- Enquanto espera, mensagem do cliente não arma prazo nem faz o avatar assumir
DO $$
DECLARE v_def text; v_new text;
BEGIN
  SELECT pg_get_functiondef(p.oid) INTO v_def FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace WHERE n.nspname = 'public' AND p.proname = 'f5_agent_on_activity' LIMIT 1;
  IF position('standby_aguardando' IN v_def) = 0 THEN
    v_new := replace(v_def, 'IF NOT v_msg THEN RETURN NEW; END IF;', 'IF NOT v_msg OR v.reason = ''standby_aguardando'' THEN RETURN NEW; END IF;');
    IF v_new = v_def THEN RAISE EXCEPTION 'f5 standby: trecho do gatilho nao encontrado'; END IF;
    EXECUTE v_new;
  END IF;
END $$;
