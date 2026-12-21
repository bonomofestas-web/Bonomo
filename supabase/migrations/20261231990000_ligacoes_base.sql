-- Ligações pelo F5 (voz): registro, fila de espera, configuração por Master e bucket privado das gravações.
-- Tudo isolado por master_id. Leitura só pelo próprio Master; gravação só pelo servidor (chave de serviço).
-- Idempotente. Não mexe em mensagens, leads nem origens.

-- 1) Ligações
CREATE TABLE IF NOT EXISTS public.lead_calls (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    master_id UUID NOT NULL,
    venue_id TEXT,
    source_id UUID NOT NULL,                 -- número (origem) por onde a ligação passou
    lead_id UUID,
    contact_id UUID,
    collaborator_id UUID,                    -- quem ligou ou atendeu
    direction TEXT NOT NULL DEFAULT 'out' CHECK (direction IN ('in', 'out')),
    phone TEXT,
    status TEXT NOT NULL DEFAULT 'ringing' CHECK (status IN ('ringing', 'active', 'ended', 'missed', 'rejected', 'failed')),
    started_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    answered_at TIMESTAMPTZ,
    ended_at TIMESTAMPTZ,
    heartbeat_at TIMESTAMPTZ NOT NULL DEFAULT now(),   -- o navegador renova a cada ~20 s; sem isso a linha não fica presa
    duration_seconds INTEGER NOT NULL DEFAULT 0,
    end_reason TEXT,
    provider_call_id TEXT,
    recording_path TEXT,                     -- caminho no bucket privado call-recordings
    recording_bytes BIGINT,
    via_pool BOOLEAN NOT NULL DEFAULT false, -- saiu por um número de ligação global, e não pelo número da conversa
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_lead_calls_master_started ON public.lead_calls(master_id, started_at DESC);
CREATE INDEX IF NOT EXISTS idx_lead_calls_lead ON public.lead_calls(lead_id) WHERE lead_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_lead_calls_collab ON public.lead_calls(master_id, collaborator_id, started_at DESC);
CREATE UNIQUE INDEX IF NOT EXISTS uq_lead_calls_provider ON public.lead_calls(source_id, provider_call_id) WHERE provider_call_id IS NOT NULL;
-- Uma ligação por vez por número: o banco recusa a segunda
CREATE UNIQUE INDEX IF NOT EXISTS uq_lead_calls_one_live_per_source ON public.lead_calls(source_id) WHERE status IN ('ringing', 'active');

-- 2) Fila de espera
CREATE TABLE IF NOT EXISTS public.call_queue (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    master_id UUID NOT NULL,
    collaborator_id UUID NOT NULL,
    lead_id UUID,
    phone TEXT NOT NULL,
    preferred_source_id UUID,                -- número da conversa do lead
    use_pool BOOLEAN NOT NULL DEFAULT true,
    status TEXT NOT NULL DEFAULT 'waiting' CHECK (status IN ('waiting', 'ready', 'started', 'cancelled', 'expired')),
    chosen_source_id UUID,                   -- linha liberada para esta pessoa
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    ready_at TIMESTAMPTZ,
    expires_at TIMESTAMPTZ NOT NULL DEFAULT (now() + interval '10 minutes')
);
CREATE INDEX IF NOT EXISTS idx_call_queue_master_status ON public.call_queue(master_id, status, created_at);
CREATE INDEX IF NOT EXISTS idx_call_queue_collab ON public.call_queue(collaborator_id) WHERE status IN ('waiting', 'ready');

-- 3) Configuração por Master (retenção vazia = nunca apagar; aviso de gravação desligado por padrão)
CREATE TABLE IF NOT EXISTS public.call_settings (
    master_id UUID PRIMARY KEY,
    retention_days INTEGER CHECK (retention_days IS NULL OR retention_days >= 1),
    beep BOOLEAN NOT NULL DEFAULT false,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 4) Acesso: leitura só do próprio Master; nada de escrita pelo navegador
DO $$
DECLARE t TEXT;
BEGIN
  FOREACH t IN ARRAY ARRAY['lead_calls', 'call_queue', 'call_settings'] LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('REVOKE ALL ON public.%I FROM anon, authenticated', t);
    EXECUTE format('GRANT SELECT ON public.%I TO authenticated', t);
    EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I', t || '_read_master', t);
    EXECUTE format('CREATE POLICY %I ON public.%I FOR SELECT TO authenticated USING (master_id = public.f5_current_master_id())', t || '_read_master', t);
  END LOOP;
END $$;

-- 5) Bucket privado das gravações (sem policy: só o servidor, com a chave de serviço, grava e gera links temporários)
INSERT INTO storage.buckets (id, name, public)
VALUES ('call-recordings', 'call-recordings', false)
ON CONFLICT (id) DO NOTHING;

-- 6) Tempo real: ligação em andamento aparece na hora (o Realtime respeita o RLS acima)
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime') THEN
    BEGIN ALTER PUBLICATION supabase_realtime ADD TABLE public.lead_calls; EXCEPTION WHEN duplicate_object THEN NULL; END;
    BEGIN ALTER PUBLICATION supabase_realtime ADD TABLE public.call_queue; EXCEPTION WHEN duplicate_object THEN NULL; END;
  END IF;
END $$;
