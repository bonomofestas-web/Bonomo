-- Crédito dos agendamentos de dezembro: marcados por agente de IA => appointments.sdr_id = o agente.
-- Dentro do expediente do funil: sempre do agente. Fora do expediente: só se o agente conduziu a conversa (falou antes e nenhuma pessoa antes).
-- Só mexe em appointments.sdr_id (não toca assinatura, status, data, especialista). Backup em appointments_sdr_bkp_20261224.
-- Pressupõe a migração 20270121100000 (usa f5_agent_conducted). Para ensaio, troque COMMIT por ROLLBACK.
BEGIN;

CREATE TABLE IF NOT EXISTS public.appointments_sdr_bkp_20261224 (
    appointment_id uuid PRIMARY KEY, master_id uuid, old_sdr_id uuid, new_sdr_id uuid, motivo text, saved_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.appointments_sdr_bkp_20261224 ENABLE ROW LEVEL SECURITY;

CREATE TEMP TABLE _alvo ON COMMIT DROP AS
SELECT a.id AS appointment_id, v.master_id, a.sdr_id AS old_sdr_id, a.scheduled_by_id AS agent_id, a.created_at, l.funnel_id, a.lead_id,
       public.f5_agent_off_hours(l.funnel_id, a.created_at) AS fora_expediente,
       public.f5_agent_conducted(a.lead_id, a.created_at) AS agente_conduziu
  FROM public.appointments a
  JOIN public.leads l ON l.id = a.lead_id
  JOIN public.venues v ON v.id = a.venue_id AND v.master_id = l.master_id
  JOIN public.collaborators c ON c.id = a.scheduled_by_id AND c.is_agent IS TRUE
 WHERE a.created_at >= '2026-12-01' AND a.commitment_type IS NOT NULL AND a.lead_id IS NOT NULL
   AND a.sdr_id IS DISTINCT FROM a.scheduled_by_id;

-- Relatório ANTES
SELECT ag.name AS agente, COALESCE(sd.name, '(sem sdr)') AS sdr_atual, count(*) AS agendamentos,
       count(*) FILTER (WHERE t.fora_expediente AND NOT t.agente_conduziu) AS ficam_de_fora
  FROM _alvo t JOIN public.collaborators ag ON ag.id = t.agent_id LEFT JOIN public.collaborators sd ON sd.id = t.old_sdr_id
 GROUP BY 1, 2 ORDER BY 1, 3 DESC;

INSERT INTO public.appointments_sdr_bkp_20261224 (appointment_id, master_id, old_sdr_id, new_sdr_id, motivo)
SELECT appointment_id, master_id, old_sdr_id, agent_id, CASE WHEN fora_expediente THEN 'fora do expediente, conduzido pelo agente' ELSE 'dentro do expediente' END
  FROM _alvo WHERE NOT fora_expediente OR agente_conduziu
ON CONFLICT (appointment_id) DO NOTHING;

UPDATE public.appointments a SET sdr_id = t.agent_id
  FROM _alvo t WHERE a.id = t.appointment_id AND (NOT t.fora_expediente OR t.agente_conduziu);

-- Relatório DEPOIS: agendamentos de agente de dezembro cujo SDR não é o agente (esperado: só os que ficaram de fora)
SELECT ag.name AS agente, count(*) FILTER (WHERE a.sdr_id = a.scheduled_by_id) AS creditados_ao_agente, count(*) FILTER (WHERE a.sdr_id IS DISTINCT FROM a.scheduled_by_id) AS ainda_com_outra_pessoa
  FROM public.appointments a JOIN public.collaborators ag ON ag.id = a.scheduled_by_id AND ag.is_agent IS TRUE
 WHERE a.created_at >= '2026-12-01' AND a.commitment_type IS NOT NULL AND a.lead_id IS NOT NULL GROUP BY 1 ORDER BY 1;

COMMIT;
