-- Motivos de perda configuráveis por funil. NULL = lista padrão do sistema (a tela usa o padrão). Idempotente.
ALTER TABLE public.commercial_funnels ADD COLUMN IF NOT EXISTS loss_reasons JSONB;
NOTIFY pgrst, 'reload schema';
