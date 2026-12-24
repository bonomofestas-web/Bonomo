-- Desfaz 20261224_creditar_agendamentos_do_agente.sql. Atenção: com o gatilho ativo, um UPDATE do servidor volta a creditar o agente;
-- para restaurar de fato, desative antes: ALTER TABLE public.appointments DISABLE TRIGGER trg_appointment_sign_credit; ... e reative depois.
BEGIN;
ALTER TABLE public.appointments DISABLE TRIGGER trg_appointment_sign_credit;
UPDATE public.appointments a SET sdr_id = b.old_sdr_id FROM public.appointments_sdr_bkp_20261224 b WHERE a.id = b.appointment_id;
ALTER TABLE public.appointments ENABLE TRIGGER trg_appointment_sign_credit;
COMMIT;
