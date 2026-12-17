-- Encerramento automático: conversa sem nenhuma mensagem por 5 minutos é encerrada pelo sistema, não importa quem falou por último.
-- Gera o mesmo "Conversa Encerrada" do botão (metadata.isSessionEnd), então o resumo e o acordar do agente seguem o fluxo de sempre.
-- Não encerra enquanto o F5 ainda deve uma resposta: vez do agente na fila ou Standby marcado (senão o Standby nunca agiria).
-- Só olha conversas com a última mensagem das últimas 6 horas (não mexe no histórico antigo). Não altera o contador de não lidas
-- nem a direção da última mensagem: mensagem do cliente sem resposta continua aparecendo como pendente para a equipe. Idempotente.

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
       AND NOT EXISTS (SELECT 1 FROM agent_lead_state s WHERE s.lead_id = l.id AND s.takeover_due_at IS NOT NULL)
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
REVOKE ALL ON FUNCTION public.f5_auto_close_idle(INTEGER, INTEGER) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.f5_auto_close_idle(INTEGER, INTEGER) TO service_role;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'pg_cron') THEN
    IF EXISTS (SELECT 1 FROM cron.job WHERE jobname = 'f5-auto-close-idle') THEN PERFORM cron.unschedule('f5-auto-close-idle'); END IF;
    PERFORM cron.schedule('f5-auto-close-idle', '* * * * *', 'SELECT public.f5_auto_close_idle(5, 6)');
  END IF;
END $$;
