-- "Assumir" e "Desativar" feitos por uma pessoa só desfazem com Reativar (clique manual da gerência/diretoria).
-- Antes: Assumir deixava o agente em Standby (assumia sozinho após X min sem interação) e a rotina f5_agent_reconcile
-- devolvia ao Standby até quem tinha sido Desativado. Agora a parada manual fica travada no banco:
--   owner = 'human', state = 'human', reason = 'assumido_manual' (Assumir) ou 'desativado' (Desativar).
-- Só passam por cima dela: Reativar (reason 'liberado') e Standby manual (reason 'standby_manual').
-- Idempotente.

CREATE OR REPLACE FUNCTION public.f5_agent_take(p_lead uuid)
 RETURNS agent_lead_state LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $function$
DECLARE v public.agent_lead_state; v_funnel UUID;
BEGIN
  SELECT funnel_id INTO v_funnel FROM leads WHERE id = p_lead AND master_id = f5_current_master_id();
  IF NOT FOUND THEN RAISE EXCEPTION 'Lead nao encontrado.'; END IF;
  PERFORM f5_agent_assert_intervene_lead(p_lead);
  PERFORM f5_agent_assign(p_lead);
  PERFORM f5_agent_set_human(p_lead, 'assumido_manual');
  SELECT * INTO v FROM agent_lead_state WHERE lead_id = p_lead;
  RETURN v;
END $function$;

-- a rotina de conciliação não pode devolver ao Standby quem foi parado à mão
CREATE OR REPLACE FUNCTION public.f5_agent_reconcile(p_limit integer DEFAULT 2000)
 RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $function$
DECLARE r RECORD; n INTEGER := 0; m INTEGER := 0;
BEGIN
  FOR r IN
    SELECT l.id FROM leads l JOIN commercial_funnels f ON f.id = l.funnel_id AND f.master_id = l.master_id
     WHERE NOT COALESCE(l.is_archived, false) AND l.import_batch_id IS NULL AND COALESCE(f.agent_auto_activate, true)
       AND EXISTS (SELECT 1 FROM collaborators c WHERE c.master_id = l.master_id AND c.is_agent AND COALESCE(c.active, true) AND l.funnel_id = ANY (c.agent_funnel_ids))
       AND NOT EXISTS (SELECT 1 FROM agent_lead_state s WHERE s.lead_id = l.id)
     ORDER BY l.created_at DESC LIMIT p_limit
  LOOP
    PERFORM f5_agent_link_lead(r.id);
    n := n + 1;
  END LOOP;
  UPDATE agent_lead_state s SET state = 'standby', reason = COALESCE(NULLIF(s.reason, ''), 'regra_do_funil'), takeover_due_at = NULL, queued_at = NULL, updated_at = now()
    FROM leads l
   WHERE s.lead_id = l.id AND s.master_id = l.master_id AND s.owner = 'human' AND s.state = 'human'
     AND COALESCE(s.reason, '') NOT IN ('desativado', 'assumido_manual')
     AND NOT COALESCE(l.is_archived, false) AND NOT f5_agent_stage_won_lost(l.funnel_id, l.stage)
     AND COALESCE(l."group", '') NOT IN ('Fornecedor', 'Colaborador');
  GET DIAGNOSTICS m = ROW_COUNT;
  RETURN n + m;
END $function$;

-- trava geral: nenhuma rotina automática (mensagem, palavra-chave, expediente, follow-up, conciliação) tira o lead da parada manual
CREATE OR REPLACE FUNCTION public.f5_agent_manual_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF OLD.owner = 'human' AND OLD.state = 'human' AND OLD.reason IN ('desativado', 'assumido_manual')
     AND NOT (NEW.owner = 'human' AND NEW.state = 'human')
     AND COALESCE(NEW.reason, '') NOT IN ('liberado', 'standby_manual') THEN
    NEW.owner := OLD.owner; NEW.state := OLD.state; NEW.reason := OLD.reason;
    NEW.takeover_due_at := NULL; NEW.followup_due_at := NULL; NEW.followup_until := NULL;
  ELSIF OLD.owner = 'human' AND OLD.state = 'human' AND OLD.reason IN ('desativado', 'assumido_manual')
     AND NEW.owner = 'human' AND NEW.state = 'human' AND COALESCE(NEW.reason, '') NOT IN ('desativado', 'assumido_manual', 'liberado', 'standby_manual') THEN
    NEW.reason := OLD.reason; NEW.takeover_due_at := NULL;
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS a_f5_agent_manual_guard ON public.agent_lead_state;
CREATE TRIGGER a_f5_agent_manual_guard BEFORE UPDATE ON public.agent_lead_state FOR EACH ROW EXECUTE FUNCTION public.f5_agent_manual_guard();

-- quem já tinha clicado em Assumir e ficou em Standby passa para a parada manual
UPDATE agent_lead_state SET state = 'human', reason = 'assumido_manual', takeover_due_at = NULL, followup_due_at = NULL, updated_at = now()
 WHERE owner = 'human' AND state = 'standby' AND reason = 'assumido';
