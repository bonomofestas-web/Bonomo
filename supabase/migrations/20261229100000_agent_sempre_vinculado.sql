-- O agente fica SEMPRE vinculado (em Standby) a todo lead aberto de funil que tem agente, sem depender de um unico gatilho.
-- Rede de seguranca: (1) gatilhos de lead novo e de troca de funil garantem o vinculo ao final; (2) varredura a cada 5 minutos
-- vincula quem ficou sem (lead criado sem funil, movido, gatilho que falhou) e devolve ao Standby quem ficou parado em 'human'.
-- Nao liga prazo de assuncao (o prazo comeca quando o cliente escreve). Ignora arquivado, importado, ganho/perdido,
-- Fornecedor/Colaborador e funil com agent_auto_activate desligado. Tudo escopado por master_id. Idempotente.

CREATE OR REPLACE FUNCTION public.f5_agent_link_lead(p_lead UUID) RETURNS VOID
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v RECORD; v_agent UUID;
BEGIN
  IF EXISTS (SELECT 1 FROM agent_lead_state WHERE lead_id = p_lead) THEN RETURN; END IF;
  SELECT l.master_id, l.funnel_id, l.stage, l."group" AS grp, l.tags INTO v FROM leads l
   WHERE l.id = p_lead AND NOT COALESCE(l.is_archived, false) AND l.import_batch_id IS NULL AND l.funnel_id IS NOT NULL AND l.master_id IS NOT NULL;
  IF NOT FOUND THEN RETURN; END IF;
  IF COALESCE(v.grp, '') IN ('Fornecedor', 'Colaborador') THEN RETURN; END IF;
  IF EXISTS (SELECT 1 FROM jsonb_array_elements_text(CASE WHEN jsonb_typeof(v.tags) = 'array' THEN v.tags ELSE '[]'::jsonb END) t WHERE lower(t) IN ('fornecedor', 'colaborador')) THEN RETURN; END IF;
  IF NOT COALESCE((SELECT agent_auto_activate FROM commercial_funnels WHERE id = v.funnel_id AND master_id = v.master_id), true) THEN RETURN; END IF;
  IF f5_agent_stage_won_lost(v.funnel_id, v.stage) THEN RETURN; END IF;
  v_agent := f5_agent_pick(v.master_id, v.funnel_id);
  IF v_agent IS NULL THEN RETURN; END IF;
  INSERT INTO agent_lead_state (lead_id, master_id, agent_id, owner, state, reason)
  VALUES (p_lead, v.master_id, v_agent, 'human', 'standby', 'vinculo_automatico')
  ON CONFLICT (lead_id) DO NOTHING;
EXCEPTION WHEN OTHERS THEN
  RAISE WARNING 'f5_agent_link_lead: %', SQLERRM;
END $$;
REVOKE ALL ON FUNCTION public.f5_agent_link_lead(UUID) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.f5_agent_link_lead(UUID) TO service_role;

-- Roda por ultimo (ordem alfabetica dos gatilhos): se nenhum outro vinculou, vincula
CREATE OR REPLACE FUNCTION public.f5_agent_link_on_lead() RETURNS TRIGGER
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  PERFORM f5_agent_link_lead(NEW.id);
  RETURN NEW;
EXCEPTION WHEN OTHERS THEN RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS z_f5_agent_link_on_insert ON public.leads;
CREATE TRIGGER z_f5_agent_link_on_insert AFTER INSERT ON public.leads FOR EACH ROW EXECUTE FUNCTION public.f5_agent_link_on_lead();
DROP TRIGGER IF EXISTS z_f5_agent_link_on_move ON public.leads;
CREATE TRIGGER z_f5_agent_link_on_move AFTER UPDATE OF funnel_id, stage, is_archived ON public.leads FOR EACH ROW
  WHEN (NEW.funnel_id IS NOT NULL) EXECUTE FUNCTION public.f5_agent_link_on_lead();

-- Varredura: vincula os que ficaram sem e devolve ao Standby os parados em 'human' (estado antigo)
CREATE OR REPLACE FUNCTION public.f5_agent_reconcile(p_limit INTEGER DEFAULT 2000) RETURNS INTEGER
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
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
     AND NOT COALESCE(l.is_archived, false) AND NOT f5_agent_stage_won_lost(l.funnel_id, l.stage)
     AND COALESCE(l."group", '') NOT IN ('Fornecedor', 'Colaborador');
  GET DIAGNOSTICS m = ROW_COUNT;
  RETURN n + m;
END $$;
REVOKE ALL ON FUNCTION public.f5_agent_reconcile(INTEGER) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.f5_agent_reconcile(INTEGER) TO service_role;

-- Agenda a varredura (so onde pg_cron existe)
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'pg_cron') THEN
    IF EXISTS (SELECT 1 FROM cron.job WHERE jobname = 'f5-agent-reconcile') THEN PERFORM cron.unschedule('f5-agent-reconcile'); END IF;
    PERFORM cron.schedule('f5-agent-reconcile', '*/5 * * * *', 'SELECT public.f5_agent_reconcile()');
  END IF;
END $$;

-- Correcao imediata do que ja existe
SELECT public.f5_agent_reconcile(5000);
