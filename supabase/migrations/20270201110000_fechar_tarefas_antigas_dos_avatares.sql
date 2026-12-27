-- Tarefas que são só de avatar não podem acumular em aberto. APLICAR DEPOIS de publicar o código (a versão antiga da tela
-- recarrega a lista inteira a cada tarefa alterada). Não toca em tarefa que tenha alguma pessoa como responsável. Idempotente.

CREATE OR REPLACE FUNCTION public.f5_close_stale_agent_tasks(p_include_notified BOOLEAN DEFAULT false, p_days INTEGER DEFAULT 2) RETURNS INTEGER
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE n INTEGER; v_today DATE := (now() AT TIME ZONE 'America/Sao_Paulo')::date;
BEGIN
  UPDATE admin_tasks t SET status = 'completed', custom_status_id = 'st_completed',
         completed_at = COALESCE(t.agent_notified_at, (t.due_date + time '12:00') AT TIME ZONE 'America/Sao_Paulo', now()),
         mandatory_feedback = CASE WHEN t.agent_notified_at IS NOT NULL THEN 'Executada: aviso enviado ao avatar.' ELSE 'Fechada pelo F5: o prazo passou sem aviso ao avatar.' END
   WHERE t.status IN ('todo', 'in_progress') AND t.delegated_by IS NULL
     AND cardinality(t.assigned_to_ids) > 0
     AND NOT EXISTS (SELECT 1 FROM unnest(t.assigned_to_ids) x WHERE NOT EXISTS (SELECT 1 FROM collaborators c WHERE c.id = x AND c.is_agent))
     AND (t.due_date < v_today - p_days OR (p_include_notified AND (t.agent_notified_at IS NOT NULL OR t.due_date < v_today)));
  GET DIAGNOSTICS n = ROW_COUNT;
  RETURN n;
END $$;
REVOKE ALL ON FUNCTION public.f5_close_stale_agent_tasks(BOOLEAN, INTEGER) FROM PUBLIC, anon, authenticated;

-- Passado: o que já foi avisado ao avatar e o que venceu antes de hoje
SELECT public.f5_close_stale_agent_tasks(true, 2);

-- Daqui para frente, uma limpeza por dia do que ficou sem aviso (tarefa sem hora, lead que mudou de mãos)
DO $$ BEGIN
    IF EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'pg_cron') THEN
        PERFORM cron.schedule('f5-agent-tasks-close', '10 6 * * *', 'SELECT public.f5_close_stale_agent_tasks()');
    END IF;
END $$;
