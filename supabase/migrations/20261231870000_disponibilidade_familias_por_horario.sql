-- Agenda de disponibilidade: famílias atendidas ao mesmo tempo no horário (max_families) e pessoas por família (max_people).
-- Idempotente; a tabela já tem master_id e RLS por master.
ALTER TABLE public.specialist_availability ADD COLUMN IF NOT EXISTS max_families INTEGER NOT NULL DEFAULT 1;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'specialist_availability_max_families_check') THEN
    ALTER TABLE public.specialist_availability ADD CONSTRAINT specialist_availability_max_families_check CHECK (max_families BETWEEN 1 AND 50);
  END IF;
END $$;
