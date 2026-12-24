-- Corrige o ajuste de SDR de 24/12: Lidiane (LEAD-JLFN3T) e Evelyn (LEAD-384PYL) ficam com a SDR de APOIO da Luana (Kathleen Mendonça)
-- como SDR do lead, e a Luana Carolina entra como AGENTE ATIVO (agent_lead_state.owner='bot', lead_attendance.starter='agent').
-- O SDR dos agendamentos desses leads continua sendo a Luana. Backup em ajuste_agente_ativo_bkp_20261224. Para ensaio, troque COMMIT por ROLLBACK.
BEGIN;

CREATE TABLE IF NOT EXISTS public.ajuste_agente_ativo_bkp_20261224 (
    lead_id uuid PRIMARY KEY, master_id uuid NOT NULL, old_sdr_id uuid, old_sdr_name text, old_assigned_to text,
    old_owner text, old_state text, old_reason text, old_starter text, old_attendance_agent uuid, saved_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.ajuste_agente_ativo_bkp_20261224 ENABLE ROW LEVEL SECURITY;

CREATE TEMP TABLE _alvo ON COMMIT DROP AS
SELECT l.id AS lead_id, l.master_id, l.funnel_id, l.name
  FROM public.leads l
  JOIN public.collaborators a ON a.id = '122f16ba-6764-4b22-ad1f-011e58d25268' AND a.master_id = l.master_id AND a.is_agent
  JOIN public.collaborators k ON k.id = '6daf1904-bfdf-4dff-8b2d-f0489ec5305c' AND COALESCE(k.master_id, k.id) = l.master_id
 WHERE l.code IN ('LEAD-JLFN3T', 'LEAD-384PYL');

SELECT count(*) AS leads_encontrados FROM _alvo; -- esperado: 2

INSERT INTO public.ajuste_agente_ativo_bkp_20261224 (lead_id, master_id, old_sdr_id, old_sdr_name, old_assigned_to, old_owner, old_state, old_reason, old_starter, old_attendance_agent)
SELECT t.lead_id, t.master_id, l.sdr_id, l.sdr_name, l.assigned_to, s.owner, s.state, s.reason, at.starter, at.agent_id
  FROM _alvo t JOIN public.leads l ON l.id = t.lead_id
  LEFT JOIN public.agent_lead_state s ON s.lead_id = t.lead_id
  LEFT JOIN public.lead_attendance at ON at.lead_id = t.lead_id AND at.funnel_id = t.funnel_id
ON CONFLICT (lead_id) DO NOTHING;

UPDATE public.leads l SET sdr_id = '6daf1904-bfdf-4dff-8b2d-f0489ec5305c', sdr_name = 'Kathleen Mendonça', assigned_to = 'Kathleen Mendonça', updated_at = now()
  FROM _alvo t WHERE l.id = t.lead_id AND l.master_id = t.master_id;

UPDATE public.agent_lead_state s SET agent_id = '122f16ba-6764-4b22-ad1f-011e58d25268', owner = 'bot', state = 'waiting', reason = 'ativado_manual',
       takeover_due_at = NULL, since = now(), updated_at = now(), prev_sdr_id = '6daf1904-bfdf-4dff-8b2d-f0489ec5305c'
  FROM _alvo t WHERE s.lead_id = t.lead_id;

INSERT INTO public.lead_attendance (lead_id, funnel_id, master_id, starter, agent_id)
SELECT t.lead_id, t.funnel_id, t.master_id, 'agent', '122f16ba-6764-4b22-ad1f-011e58d25268' FROM _alvo t
ON CONFLICT (lead_id, funnel_id) DO UPDATE SET starter = 'agent', agent_id = excluded.agent_id;

INSERT INTO public.lead_activities (id, lead_id, master_id, type, title, text, author_id, author_name, timestamp, metadata)
SELECT gen_random_uuid(), t.lead_id, t.master_id, 'note', 'Agente de IA ativado', 'Agente Luana Carolina ativo neste lead. SDR de apoio: Kathleen Mendonça.',
       '122f16ba-6764-4b22-ad1f-011e58d25268', 'Luana Carolina', now(), jsonb_build_object('via', 'ai_agent', 'manual_fix', true)
  FROM _alvo t;

SELECT l.code, l.name, l.sdr_name AS sdr_apoio, s.owner, s.state, at.starter,
       (SELECT count(*) FROM public.appointments ap WHERE ap.lead_id = l.id AND ap.sdr_id = '122f16ba-6764-4b22-ad1f-011e58d25268') AS agendamentos_com_luana
  FROM public.leads l LEFT JOIN public.agent_lead_state s ON s.lead_id = l.id LEFT JOIN public.lead_attendance at ON at.lead_id = l.id AND at.funnel_id = l.funnel_id
 WHERE l.code IN ('LEAD-JLFN3T', 'LEAD-384PYL');

COMMIT;
