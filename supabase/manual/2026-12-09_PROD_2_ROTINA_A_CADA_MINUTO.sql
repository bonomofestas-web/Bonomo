-- PRODUCAO v3.33.0 - PASSO 2 de 2: rotina que faz o F5 agir nos prazos (passar lead ao agente, follow-up, aviso de conversa parada).
-- 1) Troque COLE_A_CHAVE_AQUI pelo valor do CRON_SECRET da Vercel (Settings > Environment Variables) e rode.
-- 2) Se ja existir o segredo 'cron_secret', o bloco do Vault so atualiza o valor.
CREATE EXTENSION IF NOT EXISTS pg_cron;
CREATE EXTENSION IF NOT EXISTS pg_net WITH SCHEMA extensions;

DO $$
DECLARE v_id uuid;
BEGIN
  SELECT id INTO v_id FROM vault.secrets WHERE name = 'cron_secret';
  IF v_id IS NULL THEN PERFORM vault.create_secret('COLE_A_CHAVE_AQUI', 'cron_secret');
  ELSE PERFORM vault.update_secret(v_id, 'COLE_A_CHAVE_AQUI'); END IF;

  PERFORM cron.schedule('agent-queue-tick', '* * * * *', $job$
    SELECT net.http_post(
      url := 'https://sistemaf5.com.br/api/mcp?action=tick',
      headers := jsonb_build_object('Content-Type', 'application/json',
        'Authorization', 'Bearer ' || (SELECT decrypted_secret FROM vault.decrypted_secrets WHERE name = 'cron_secret' LIMIT 1)),
      body := '{}'::jsonb, timeout_milliseconds := 30000)
    WHERE EXISTS (SELECT 1 FROM public.agent_queue
                   WHERE (status = 'queued' AND available_at <= now()) OR (status = 'active' AND started_at < now() - interval '2 minutes'))
       OR EXISTS (SELECT 1 FROM public.agent_lead_state
                   WHERE (takeover_due_at IS NOT NULL AND takeover_due_at <= now()) OR (followup_due_at IS NOT NULL AND followup_due_at <= now()));
  $job$);

  PERFORM cron.schedule('proposals-expire', '*/15 * * * *', 'SELECT public.f5_proposals_expire()');
END $$;

-- Conferir (rode depois; em 2 minutos deve aparecer status 200 em respostas):
-- SELECT jobname, schedule, active FROM cron.job WHERE jobname IN ('agent-queue-tick','proposals-expire');
-- SELECT status_code, created FROM net._http_response ORDER BY created DESC LIMIT 5;
