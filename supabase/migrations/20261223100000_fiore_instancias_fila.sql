-- Fiore: numeros proprios da F5 (NAO sao origens de clientes) e fila de atendimento.
-- - fiore_instances: instancias de WhatsApp da plataforma usadas pelo Fiore (varias). Token so cifrado; token_hash para achar a instancia no webhook.
-- - fiore_queue: fila do Fiore. O agente atende ate fiore_settings.max_concurrent conversas por vez; o resto espera por ordem de chegada.
-- RLS ligada e sem policy: so o servidor (service role).

ALTER TABLE public.fiore_settings ADD COLUMN IF NOT EXISTS max_concurrent INTEGER NOT NULL DEFAULT 1 CHECK (max_concurrent BETWEEN 1 AND 20);
ALTER TABLE public.fiore_settings ADD COLUMN IF NOT EXISTS queue_notice TEXT NOT NULL DEFAULT 'Estou atendendo outras pessoas agora. Voce e o proximo(a) da fila e ja ja te respondo.';

CREATE TABLE IF NOT EXISTS public.fiore_instances (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name TEXT NOT NULL,
  token_hash TEXT NOT NULL UNIQUE,
  token_ciphertext TEXT NOT NULL,
  phone TEXT,
  status TEXT NOT NULL DEFAULT 'disconnected',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
ALTER TABLE public.fiore_instances ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.fiore_sessions ADD COLUMN IF NOT EXISTS instance_id UUID REFERENCES public.fiore_instances(id) ON DELETE SET NULL;

CREATE TABLE IF NOT EXISTS public.fiore_queue (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  master_id UUID NOT NULL REFERENCES public.collaborators(id) ON DELETE CASCADE,
  contact_id UUID NOT NULL REFERENCES public.fiore_contacts(id) ON DELETE CASCADE,
  instance_id UUID REFERENCES public.fiore_instances(id) ON DELETE SET NULL,
  phone TEXT NOT NULL,
  kind TEXT NOT NULL DEFAULT 'message' CHECK (kind IN ('message', 'task')),
  payload JSONB NOT NULL DEFAULT '{}'::jsonb,
  status TEXT NOT NULL DEFAULT 'queued' CHECK (status IN ('queued', 'active', 'done', 'failed')),
  attempts INTEGER NOT NULL DEFAULT 0,
  error TEXT,
  first_message_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  available_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  started_at TIMESTAMPTZ,
  finished_at TIMESTAMPTZ,
  notified_at TIMESTAMPTZ
);
-- mensagens do mesmo numero que chegam enquanto esperam se juntam em um unico item
CREATE UNIQUE INDEX IF NOT EXISTS uq_fiore_queue_one_message_queued ON public.fiore_queue (phone) WHERE status = 'queued' AND kind = 'message';
CREATE INDEX IF NOT EXISTS idx_fiore_queue_pending ON public.fiore_queue (status, available_at, first_message_at) WHERE status IN ('queued', 'active');
CREATE INDEX IF NOT EXISTS idx_fiore_queue_master ON public.fiore_queue (master_id);
ALTER TABLE public.fiore_queue ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON public.fiore_instances, public.fiore_queue FROM anon, authenticated;
GRANT ALL ON public.fiore_instances, public.fiore_queue TO service_role;

-- A rotina a cada minuto tambem acorda quando ha item vencido na fila do Fiore
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM vault.decrypted_secrets WHERE name = 'cron_secret') THEN
    PERFORM cron.schedule('fiore-tasks-tick', '* * * * *', $job$
      SELECT net.http_post(
        url := 'https://sistemaf5.com.br/api/mcp?action=tick',
        headers := jsonb_build_object('Content-Type', 'application/json',
          'Authorization', 'Bearer ' || (SELECT decrypted_secret FROM vault.decrypted_secrets WHERE name = 'cron_secret' LIMIT 1)),
        body := '{}'::jsonb, timeout_milliseconds := 30000)
      WHERE EXISTS (SELECT 1 FROM public.fiore_tasks WHERE active AND next_run_at IS NOT NULL AND next_run_at <= now())
         OR EXISTS (SELECT 1 FROM public.fiore_queue WHERE (status = 'queued' AND available_at <= now()) OR (status = 'active' AND started_at < now() - interval '3 minutes'));
    $job$);
  END IF;
END $$;
