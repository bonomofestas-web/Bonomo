-- O cron do agente so chamava o tick quando havia fila ou Standby vencido; por isso o "fora do expediente" nunca começava sozinho.
-- Agora tambem chama a cada minuto quando algum funil tem a janela aberta agora, ou quando ha leads do agente em modo fora do
-- expediente esperando a devolucao ao fim do horario. Sem funil com a regra ligada, nada muda (nenhuma chamada extra).
-- Requer 20261231160000_agent_fora_do_expediente.sql.
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM vault.decrypted_secrets WHERE name = 'cron_secret') THEN
    PERFORM cron.schedule(
      'agent-queue-tick',
      '* * * * *',
      $job$
        SELECT net.http_post(
          url := 'https://sistemaf5.com.br/api/mcp?action=tick',
          headers := jsonb_build_object(
            'Content-Type', 'application/json',
            'Authorization', 'Bearer ' || (SELECT decrypted_secret FROM vault.decrypted_secrets WHERE name = 'cron_secret' LIMIT 1)
          ),
          body := '{}'::jsonb,
          timeout_milliseconds := 30000
        )
        WHERE EXISTS (
          SELECT 1 FROM public.agent_queue
          WHERE (status = 'queued' AND available_at <= now()) OR (status = 'active' AND started_at < now() - interval '2 minutes')
        ) OR EXISTS (
          SELECT 1 FROM public.agent_lead_state WHERE takeover_due_at <= now()
        ) OR EXISTS (
          SELECT 1 FROM public.commercial_funnels
          WHERE COALESCE((agent_rules -> 'off_hours' ->> 'enabled')::boolean, false) AND public.f5_agent_off_hours(id)
        ) OR EXISTS (
          SELECT 1 FROM public.agent_lead_state WHERE off_hours AND owner = 'bot'
        );
      $job$
    );
  END IF;
END $$;
