-- Rede de segurança da fila dos bots: a cada 1 minuto, SÓ SE houver item pendente ou preso, chama
--   https://sistemaf5.com.br/api/mcp?action=tick  com  Authorization: Bearer <CRON_SECRET>
-- Sem fila pendente não há chamada (não gasta função da Vercel).
-- Mesmo padrão de 20261202160000_cron_whatsapp_replay.sql: segredo no Vault ('cron_secret'); só agenda onde ele existe
-- (no staging, sem o segredo, nada é agendado). Idempotente.

CREATE EXTENSION IF NOT EXISTS pg_cron;
CREATE EXTENSION IF NOT EXISTS pg_net WITH SCHEMA extensions;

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
        );
      $job$
    );
  ELSIF EXISTS (SELECT 1 FROM cron.job WHERE jobname = 'agent-queue-tick') THEN
    PERFORM cron.unschedule('agent-queue-tick');
  END IF;
END $$;
