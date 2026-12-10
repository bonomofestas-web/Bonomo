-- Mensagens rápidas: dono e visibilidade ('team' = time da unidade; 'private' = só quem criou). Idempotente.
ALTER TABLE public.quick_messages ADD COLUMN IF NOT EXISTS owner_id UUID;
ALTER TABLE public.quick_messages ADD COLUMN IF NOT EXISTS visibility TEXT NOT NULL DEFAULT 'team';
