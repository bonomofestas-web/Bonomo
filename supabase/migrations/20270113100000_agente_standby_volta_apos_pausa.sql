-- Leads que ficaram sem o avatar porque ele estava desligado ou deu erro (reason 'bot_fora' / 'bot_com_erro', state needs_human)
-- voltam sozinhos ao Standby quando o avatar do funil esta ativo de novo e o funil usa Standby (prazo configurado ou Standby travado).
-- 'agente_pediu' (o avatar pediu ajuda de proposito) nao e tocado. Escopo: o proprio master do lead. Idempotente.
CREATE OR REPLACE FUNCTION public.f5_agent_reconcile(p_limit integer DEFAULT 2000)
 RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $function$
DECLARE r RECORD; n INTEGER := 0; m INTEGER := 0; k INTEGER := 0;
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
  -- avatar voltou: quem ficou sem ele por pausa ou erro volta ao Standby (so em funil que usa Standby)
  UPDATE agent_lead_state s SET owner = 'human', state = 'standby', reason = 'regra_do_funil', taken_by = NULL, takeover_due_at = NULL, queued_at = NULL, since = now(), updated_at = now()
    FROM leads l JOIN commercial_funnels f ON f.id = l.funnel_id AND f.master_id = l.master_id
   WHERE s.lead_id = l.id AND s.master_id = l.master_id
     AND s.owner = 'human' AND s.state = 'needs_human' AND s.reason IN ('bot_fora', 'bot_com_erro')
     AND NOT COALESCE(l.is_archived, false) AND NOT f5_agent_stage_won_lost(l.funnel_id, l.stage)
     AND COALESCE(l."group", '') NOT IN ('Fornecedor', 'Colaborador')
     AND (jsonb_typeof(f.agent_rules -> 'standby_minutes') = 'number' OR lower(COALESCE(f.agent_rules ->> 'standby_lock', '')) = 'true')
     AND EXISTS (SELECT 1 FROM collaborators c WHERE c.master_id = l.master_id AND c.is_agent AND COALESCE(c.active, true) AND l.funnel_id = ANY (c.agent_funnel_ids));
  GET DIAGNOSTICS k = ROW_COUNT;
  RETURN n + m + k;
END $function$;
REVOKE ALL ON FUNCTION public.f5_agent_reconcile(INTEGER) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.f5_agent_reconcile(INTEGER) TO service_role;
