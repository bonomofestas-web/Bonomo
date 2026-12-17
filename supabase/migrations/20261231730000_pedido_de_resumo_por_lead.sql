-- Botão "Pedir resumo" na ficha: o trabalho do resumidor ganha o motivo 'requested'.
ALTER TABLE public.summary_jobs DROP CONSTRAINT IF EXISTS summary_jobs_reason_check;
ALTER TABLE public.summary_jobs ADD CONSTRAINT summary_jobs_reason_check CHECK (reason IN ('closed', 'idle', 'requested'));
