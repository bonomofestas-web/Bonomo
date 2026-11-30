-- WhatsApp: reprocessamento de mensagens presas (whatsapp_inbox) a cada 10 minutos, agendado no próprio Supabase.
-- O plano Hobby da Vercel só permite cron diário; o cron diário da Vercel fica como reserva.
--
-- Como funciona: pg_cron dispara, a cada 10 min, uma chamada HTTP (pg_net) para
--   https://sistemaf5.com.br/api/whatsapp-replay  com  Authorization: Bearer <CRON_SECRET>
-- O segredo NÃO fica neste arquivo: é lido do Vault (secret 'cron_secret') a cada execução.
--
-- Só agenda onde o segredo existe (produção). No staging, sem o segredo, nada é agendado
-- (evita o banco de teste chamar a produção).
--
-- Pré-requisito na produção (uma vez, no SQL Editor), com o MESMO valor da variável CRON_SECRET da Vercel:
--   select vault.create_secret('<valor do CRON_SECRET>', 'cron_secret');
-- Depois de criar o segredo, rode este arquivo de novo (é idempotente) para criar o agendamento.

CREATE EXTENSION IF NOT EXISTS pg_cron;
CREATE EXTENSION IF NOT EXISTS pg_net WITH SCHEMA extensions;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM vault.decrypted_secrets WHERE name = 'cron_secret') THEN
    PERFORM cron.schedule(
      'whatsapp-replay',
      '*/10 * * * *',
      $job$
        SELECT net.http_post(
          url := 'https://sistemaf5.com.br/api/whatsapp-replay',
          headers := jsonb_build_object(
            'Content-Type', 'application/json',
            'Authorization', 'Bearer ' || (SELECT decrypted_secret FROM vault.decrypted_secrets WHERE name = 'cron_secret' LIMIT 1)
          ),
          body := '{}'::jsonb,
          timeout_milliseconds := 60000
        );
      $job$
    );
    -- O pg_cron guarda o histórico de cada execução (cron.job_run_details) sem limite: mantém só 7 dias.
    PERFORM cron.schedule(
      'cron-history-cleanup',
      '15 3 * * *',
      $job$ DELETE FROM cron.job_run_details WHERE end_time < now() - interval '7 days' $job$
    );
    RAISE NOTICE 'Agendamento whatsapp-replay criado/atualizado (a cada 10 minutos) + limpeza diária do histórico.';
  ELSE
    IF EXISTS (SELECT 1 FROM cron.job WHERE jobname = 'whatsapp-replay') THEN
      PERFORM cron.unschedule('whatsapp-replay');
    END IF;
    RAISE NOTICE 'Segredo cron_secret não encontrado no Vault: agendamento NÃO criado (esperado fora da produção).';
  END IF;
END $$;
