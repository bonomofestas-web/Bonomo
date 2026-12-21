-- Aviso que reaparece a cada vez que a pessoa abre ou atualiza o F5, durante N horas desde que foi criado.
-- Vazio = aviso comum (aparece uma vez até ser lido). Idempotente.
ALTER TABLE public.system_broadcast_announcements ADD COLUMN IF NOT EXISTS repeat_hours INTEGER;
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'system_broadcast_repeat_hours_check') THEN
    ALTER TABLE public.system_broadcast_announcements
      ADD CONSTRAINT system_broadcast_repeat_hours_check CHECK (repeat_hours IS NULL OR (repeat_hours >= 1 AND repeat_hours <= 720));
  END IF;
END $$;
