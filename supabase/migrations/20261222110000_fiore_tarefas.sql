-- Tarefas do Fiore: cada numero cadastrado (fiore_contacts) tem as suas tarefas agendadas ("me entregue as metricas do dia as 18h").
-- Sempre por contato e por Master (master_id). Criadas pela tela ou pelo proprio Fiore (unico lugar onde ele escreve).
-- RLS ligada e SEM policy: so o servidor (service role). A varredura roda em /api/mcp?action=tick (pg_cron, so quando ha tarefa vencida).

CREATE TABLE IF NOT EXISTS public.fiore_tasks (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  master_id UUID NOT NULL REFERENCES public.collaborators(id) ON DELETE CASCADE,
  contact_id UUID NOT NULL REFERENCES public.fiore_contacts(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  instructions TEXT NOT NULL,
  run_time TEXT NOT NULL CHECK (run_time ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'),
  weekdays SMALLINT[] NOT NULL DEFAULT '{}',
  once BOOLEAN NOT NULL DEFAULT false,
  active BOOLEAN NOT NULL DEFAULT true,
  created_via TEXT NOT NULL DEFAULT 'tela' CHECK (created_via IN ('tela', 'fiore')),
  next_run_at TIMESTAMPTZ,
  last_run_at TIMESTAMPTZ,
  last_error TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_fiore_tasks_master ON public.fiore_tasks (master_id, contact_id);
CREATE INDEX IF NOT EXISTS idx_fiore_tasks_due ON public.fiore_tasks (next_run_at) WHERE active;
ALTER TABLE public.fiore_tasks ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.fiore_tasks FROM anon, authenticated;
GRANT ALL ON public.fiore_tasks TO service_role;

CREATE EXTENSION IF NOT EXISTS pg_cron;
CREATE EXTENSION IF NOT EXISTS pg_net WITH SCHEMA extensions;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM vault.decrypted_secrets WHERE name = 'cron_secret') THEN
    PERFORM cron.schedule('fiore-tasks-tick', '* * * * *', $job$
      SELECT net.http_post(
        url := 'https://sistemaf5.com.br/api/mcp?action=tick',
        headers := jsonb_build_object('Content-Type', 'application/json',
          'Authorization', 'Bearer ' || (SELECT decrypted_secret FROM vault.decrypted_secrets WHERE name = 'cron_secret' LIMIT 1)),
        body := '{}'::jsonb, timeout_milliseconds := 30000)
      WHERE EXISTS (SELECT 1 FROM public.fiore_tasks WHERE active AND next_run_at IS NOT NULL AND next_run_at <= now());
    $job$);
  END IF;
END $$;
