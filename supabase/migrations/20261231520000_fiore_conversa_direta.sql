-- Conversa direta pelo número do Fiore: enquanto direct_agent_id estiver preenchido, as mensagens do telefone vão para
-- o agente (mesmo caminho do chat interno) e voltam pelo mesmo número. Tabela já é só do servidor. Idempotente.
ALTER TABLE public.fiore_sessions
  ADD COLUMN IF NOT EXISTS direct_agent_id UUID REFERENCES public.collaborators(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS direct_user_id UUID REFERENCES public.collaborators(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS direct_started_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS direct_activity_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS direct_warned_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS direct_pending BOOLEAN NOT NULL DEFAULT false;

-- um agente conversa direto com um telefone por vez
CREATE UNIQUE INDEX IF NOT EXISTS idx_fiore_sessions_direct_agent ON public.fiore_sessions (direct_agent_id) WHERE direct_agent_id IS NOT NULL;

-- o relógio acorda o servidor enquanto houver conversa direta aberta (avisos de inatividade e encerramento)
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM vault.decrypted_secrets WHERE name = 'cron_secret') THEN
    PERFORM cron.schedule('fiore-direct-tick', '* * * * *', $job$
      SELECT net.http_post(
        url := 'https://sistemaf5.com.br/api/mcp?action=tick',
        headers := jsonb_build_object('Content-Type', 'application/json',
          'Authorization', 'Bearer ' || (SELECT decrypted_secret FROM vault.decrypted_secrets WHERE name = 'cron_secret' LIMIT 1)),
        body := '{}'::jsonb, timeout_milliseconds := 30000)
      WHERE EXISTS (SELECT 1 FROM public.fiore_sessions WHERE direct_agent_id IS NOT NULL);
    $job$);
  END IF;
END $$;

NOTIFY pgrst, 'reload schema';
