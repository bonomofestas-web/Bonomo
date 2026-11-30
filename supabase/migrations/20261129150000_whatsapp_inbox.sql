-- ==============================================================================
-- F5 SYSTEM • CAIXA DE ENTRADA DO WEBHOOK WHATSAPP (whatsapp_inbox)
-- Data: 2026-11-29
--
-- Todo evento de mensagem que chega da UAZAPI é gravado bruto ANTES de ser processado.
-- - status: received (gravado) → done (processado) | error (falhou; reprocessado por /api/whatsapp-replay)
-- - Auditoria: dá para provar se uma mensagem "sumida" chegou ou não ao sistema.
-- - Só o service role (funções em api/) acessa: RLS ligado e SEM policies (nada de USING (true)).
-- - Limpeza: /api/whatsapp-replay apaga registros concluídos com mais de 7 dias.
--
-- Idempotente.
-- ==============================================================================

CREATE TABLE IF NOT EXISTS public.whatsapp_inbox (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  master_id UUID,
  source_id UUID,
  instance_token TEXT,
  event_type TEXT,
  message_id TEXT,
  payload JSONB NOT NULL,
  status TEXT NOT NULL DEFAULT 'received',
  attempts INT NOT NULL DEFAULT 0,
  error TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  processed_at TIMESTAMPTZ
);

CREATE INDEX IF NOT EXISTS idx_whatsapp_inbox_pending
  ON public.whatsapp_inbox (created_at)
  WHERE status <> 'done';

CREATE INDEX IF NOT EXISTS idx_whatsapp_inbox_master_created
  ON public.whatsapp_inbox (master_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_whatsapp_inbox_message_id
  ON public.whatsapp_inbox (message_id)
  WHERE message_id IS NOT NULL;

ALTER TABLE public.whatsapp_inbox ENABLE ROW LEVEL SECURITY;
