-- Regra do funil "Standby travado" (commercial_funnels.agent_rules.standby_lock = true):
-- o avatar fica em Standby em TODOS os leads abertos do funil e ninguem da equipe consegue tira-lo de la
-- (nem Assumir, nem Desativar, nem rotina automatica). Se a equipe nao cumprir os prazos do funil, o F5 passa o lead ao avatar.
-- Quem pode destravar: so desligar a regra no funil (Master/Gerencia). Tudo escopado pelo master do lead. Idempotente.
-- Padrao: desligado (agent_rules sem a chave), entao nada muda para quem nao ativar.

CREATE OR REPLACE FUNCTION public.f5_agent_standby_locked(p_funnel UUID) RETURNS BOOLEAN
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT COALESCE((SELECT lower(COALESCE(agent_rules ->> 'standby_lock', '')) = 'true' FROM commercial_funnels WHERE id = p_funnel), false)
$$;
REVOKE ALL ON FUNCTION public.f5_agent_standby_locked(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.f5_agent_standby_locked(UUID) TO authenticated, service_role;

-- Trava no banco: nenhum caminho (tela, servidor, webhook, rotina) deixa o lead "parado" para o avatar num funil travado
CREATE OR REPLACE FUNCTION public.f5_agent_standby_lock_guard() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_funnel UUID;
BEGIN
  IF NEW.owner = 'human' AND NEW.state = 'human' THEN
    SELECT funnel_id INTO v_funnel FROM leads WHERE id = NEW.lead_id AND master_id = NEW.master_id;
    IF v_funnel IS NOT NULL AND f5_agent_standby_locked(v_funnel) AND NOT f5_agent_stage_won_lost(v_funnel, (SELECT stage FROM leads WHERE id = NEW.lead_id)) THEN
      NEW.state := 'standby';
      NEW.reason := CASE WHEN COALESCE(NEW.reason, '') IN ('', 'desativado', 'assumido_manual') THEN 'assumido' ELSE NEW.reason END;
      NEW.takeover_due_at := NULL; NEW.queued_at := NULL;
    END IF;
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS b_f5_agent_standby_lock ON public.agent_lead_state;
CREATE TRIGGER b_f5_agent_standby_lock BEFORE INSERT OR UPDATE ON public.agent_lead_state FOR EACH ROW EXECUTE FUNCTION public.f5_agent_standby_lock_guard();

-- Desativar fica recusado com mensagem clara
CREATE OR REPLACE FUNCTION public.f5_agent_stop(p_lead UUID)
RETURNS public.agent_lead_state LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v public.agent_lead_state; v_funnel UUID;
BEGIN
  SELECT funnel_id INTO v_funnel FROM leads WHERE id = p_lead AND master_id = f5_current_master_id();
  IF NOT FOUND THEN RAISE EXCEPTION 'Lead nao encontrado.'; END IF;
  IF f5_agent_standby_locked(v_funnel) THEN
    RAISE EXCEPTION 'Neste funil o avatar fica sempre em Standby e nao pode ser desativado.';
  END IF;
  PERFORM f5_agent_assert_intervene(v_funnel);
  PERFORM f5_agent_assign(p_lead);
  PERFORM f5_agent_set_human(p_lead, 'desativado');
  SELECT * INTO v FROM agent_lead_state WHERE lead_id = p_lead;
  RETURN v;
END $$;

-- Ao ligar a regra: quem ja estava parado volta ao Standby e os leads abertos sem avatar passam a te-lo
CREATE OR REPLACE FUNCTION public.f5_agent_standby_lock_apply() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF lower(COALESCE(NEW.agent_rules ->> 'standby_lock', '')) = 'true'
     AND lower(COALESCE(OLD.agent_rules ->> 'standby_lock', '')) <> 'true' THEN
    UPDATE agent_lead_state s SET owner = 'human', state = 'standby', reason = 'standby_manual', takeover_due_at = NULL, queued_at = NULL, since = now(), updated_at = now()
      FROM leads l
     WHERE s.lead_id = l.id AND l.master_id = NEW.master_id AND s.master_id = NEW.master_id AND l.funnel_id = NEW.id
       AND s.owner = 'human' AND s.state = 'human'
       AND NOT COALESCE(l.is_archived, false) AND NOT f5_agent_stage_won_lost(l.funnel_id, l.stage);
    PERFORM f5_agent_apply_funnel_core(NEW.master_id, NEW.id);
  END IF;
  RETURN NEW;
EXCEPTION WHEN OTHERS THEN
  RAISE WARNING 'f5_agent_standby_lock_apply: %', SQLERRM;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS z_f5_agent_standby_lock_apply ON public.commercial_funnels;
CREATE TRIGGER z_f5_agent_standby_lock_apply AFTER UPDATE OF agent_rules ON public.commercial_funnels FOR EACH ROW EXECUTE FUNCTION public.f5_agent_standby_lock_apply();
