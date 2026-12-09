-- v3.32.5: no Standby, qualquer mensagem da equipe (mesmo de quem nao pode interferir no agente) reinicia o prazo.
-- Quem nao tem permissao so nao consegue tirar o lead do agente; a equipe trabalhando mantem o agente em Standby.
BEGIN;

CREATE OR REPLACE FUNCTION public.f5_agent_on_activity() RETURNS TRIGGER
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v agent_lead_state; v_funnel UUID; v_stage TEXT; v_min INTEGER; v_inbound BOOLEAN; v_msg BOOLEAN; v_end BOOLEAN; v_agent_msg BOOLEAN;
BEGIN
  BEGIN
    IF TG_OP = 'UPDATE' THEN
      IF NEW.metadata->>'via' = 'ai_agent' THEN
        UPDATE agent_lead_state SET owner = 'bot', state = 'waiting', reason = NULL, cause_activity_id = NULL, updated_at = now()
         WHERE lead_id = NEW.lead_id AND cause_activity_id = NEW.id;
      END IF;
      RETURN NEW;
    END IF;
    SELECT * INTO v FROM agent_lead_state WHERE lead_id = NEW.lead_id;
    IF NOT FOUND THEN RETURN NEW; END IF;
    IF NEW.timestamp < now() - interval '10 minutes' THEN RETURN NEW; END IF; -- importacao de historico
    SELECT funnel_id, stage INTO v_funnel, v_stage FROM leads WHERE id = NEW.lead_id;
    v_inbound := NEW.type = 'contact' AND NEW.author_id IS NULL AND COALESCE(NEW.title, '') ILIKE '%recebid%';
    v_msg := NEW.type = 'contact' AND NOT COALESCE((NEW.metadata->>'isViewAudit')::boolean, false) AND COALESCE(NEW.title, '') <> 'Mensagem Visualizada';
    v_end := v_msg AND (COALESCE((NEW.metadata->>'isSessionEnd')::boolean, false)
                        OR COALESCE(NEW.title, '') ~* 'conversa encerrada|atendimento finalizado|sess[aã]o encerrada');
    v_agent_msg := v_msg AND NOT v_inbound AND (COALESCE(NEW.metadata->>'via', '') = 'ai_agent' OR NEW.author_id = v.agent_id
                   OR (NEW.author_id IS NULL AND v.last_bot_send_at > now() - interval '90 seconds'));
    v_min := CASE WHEN f5_agent_stage_allowed(v_funnel, v_stage) THEN f5_agent_rule_minutes(v_funnel, 'standby_minutes') END;

    IF v.owner = 'human' AND v.state = 'standby' THEN
      IF NOT v_msg OR v_agent_msg THEN RETURN NEW; END IF;
      IF v_end THEN
        -- conversa encerrada (pela equipe ou pelo agente): sem prazo, o agente nao assume
        UPDATE agent_lead_state SET takeover_due_at = NULL, idle_check_at = NULL, updated_at = now() WHERE lead_id = NEW.lead_id;
        RETURN NEW;
      END IF;
      IF true THEN
        -- qualquer interacao (cliente ou qualquer pessoa da equipe, com ou sem permissao no agente) reinicia o prazo
        UPDATE agent_lead_state SET
               takeover_due_at = CASE WHEN v_min IS NOT NULL THEN GREATEST(NEW.timestamp, now()) + make_interval(mins => v_min) END,
               reason = CASE WHEN reason = 'agente_ocioso' THEN 'mensagem' ELSE reason END,
               idle_check_at = NULL, updated_at = now()
         WHERE lead_id = NEW.lead_id;
      END IF;
      RETURN NEW;
    END IF;

    IF v.owner <> 'bot' THEN RETURN NEW; END IF;
    -- ── conversa do agente
    IF v_end AND (v_agent_msg OR NEW.author_id IS NULL) THEN
      UPDATE agent_lead_state SET takeover_due_at = NULL, idle_check_at = NULL, updated_at = now() WHERE lead_id = NEW.lead_id;
      RETURN NEW;
    END IF;
    IF v_inbound THEN
      -- cliente escreveu: o agente responde pela fila; se a conversa parar, o prazo avisa o agente
      UPDATE agent_lead_state SET takeover_due_at = CASE WHEN v_min IS NOT NULL THEN GREATEST(NEW.timestamp, now()) + make_interval(mins => v_min) END,
             idle_check_at = NULL, updated_at = now() WHERE lead_id = NEW.lead_id;
      RETURN NEW;
    END IF;
    IF v_agent_msg THEN
      -- mensagem do agente arma o prazo de conversa parada, mas so uma vez ate o cliente ou a equipe escreverem
      IF v.idle_check_at IS NULL AND v_min IS NOT NULL THEN
        UPDATE agent_lead_state SET takeover_due_at = GREATEST(NEW.timestamp, now()) + make_interval(mins => v_min), updated_at = now() WHERE lead_id = NEW.lead_id;
      END IF;
      RETURN NEW;
    END IF;
    IF NOT f5_is_human_activity(NEW.type, NEW.title, NEW.author_id, NEW.metadata) THEN RETURN NEW; END IF;
    IF NEW.author_id IS NOT NULL AND NOT f5_agent_can_intervene(NEW.author_id, v_funnel) THEN RETURN NEW; END IF; -- sem permissao nao tira o agente
    PERFORM f5_agent_set_human(NEW.lead_id, CASE WHEN NEW.type = 'contact' THEN 'mensagem' ELSE 'trabalho' END, false, NULL, NEW.id);
  EXCEPTION WHEN OTHERS THEN RAISE WARNING 'f5_agent_on_activity: %', SQLERRM;
  END;
  RETURN NEW;
END $$;

NOTIFY pgrst, 'reload schema';
COMMIT;
