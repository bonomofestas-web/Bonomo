-- Espaço Realizar, degustação: SDR dos leads Lidiane C. (LEAD-JLFN3T) e Evelyn Lima (LEAD-384PYL) passa a ser a agente Luana Carolina,
-- e o SDR registrado nos agendamentos desses leads também. O SDR mostrado no cartão do agendamento é o do próprio agendamento
-- (appointments.sdr_id); mudar o SDR do lead depois NÃO altera o agendamento. Não mexe no especialista (Closer) nem em nenhuma outra coluna.
-- Produção: Luana Carolina = 122f16ba-6764-4b22-ad1f-011e58d25268 (conferir o master antes).

BEGIN;

CREATE TABLE IF NOT EXISTS public.ajuste_sdr_luana_bkp_20261224 (
    kind text NOT NULL, row_id uuid NOT NULL, old_sdr_id uuid, old_sdr_name text, old_assigned_to text, saved_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (kind, row_id)
);
ALTER TABLE public.ajuste_sdr_luana_bkp_20261224 ENABLE ROW LEVEL SECURITY;

CREATE TEMP TABLE _alvo ON COMMIT DROP AS
SELECT l.id AS lead_id, l.master_id, l.sdr_id, l.sdr_name, l.assigned_to
  FROM public.leads l
  JOIN public.collaborators a ON a.id = '122f16ba-6764-4b22-ad1f-011e58d25268' AND a.master_id = l.master_id AND a.is_agent
 WHERE l.code IN ('LEAD-JLFN3T', 'LEAD-384PYL');

SELECT count(*) AS leads_encontrados FROM _alvo; -- esperado: 2

INSERT INTO public.ajuste_sdr_luana_bkp_20261224 (kind, row_id, old_sdr_id, old_sdr_name, old_assigned_to)
SELECT 'lead', lead_id, sdr_id, sdr_name, assigned_to FROM _alvo ON CONFLICT DO NOTHING;
INSERT INTO public.ajuste_sdr_luana_bkp_20261224 (kind, row_id, old_sdr_id)
SELECT 'appointment', ap.id, ap.sdr_id FROM public.appointments ap JOIN _alvo t ON t.lead_id = ap.lead_id
 ON CONFLICT DO NOTHING;

UPDATE public.leads l SET sdr_id = '122f16ba-6764-4b22-ad1f-011e58d25268', sdr_name = 'Luana Carolina', assigned_to = 'Luana Carolina', updated_at = now()
  FROM _alvo t WHERE l.id = t.lead_id AND l.master_id = t.master_id;
UPDATE public.appointments ap SET sdr_id = '122f16ba-6764-4b22-ad1f-011e58d25268'
  FROM _alvo t WHERE ap.lead_id = t.lead_id AND ap.status NOT IN ('cancelled', 'rescheduled');

SELECT l.code, l.name, l.sdr_name, (SELECT count(*) FROM public.appointments ap WHERE ap.lead_id = l.id AND ap.sdr_id = '122f16ba-6764-4b22-ad1f-011e58d25268') AS agendamentos_com_luana
  FROM public.leads l WHERE l.code IN ('LEAD-JLFN3T', 'LEAD-384PYL');

COMMIT;
