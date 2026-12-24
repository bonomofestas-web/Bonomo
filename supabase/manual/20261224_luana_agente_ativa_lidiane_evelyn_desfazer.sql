-- Desfaz 20261224_luana_agente_ativa_lidiane_evelyn.sql (restaura do backup).
BEGIN;
UPDATE public.leads l SET sdr_id = b.old_sdr_id, sdr_name = b.old_sdr_name, assigned_to = b.old_assigned_to, updated_at = now()
  FROM public.ajuste_agente_ativo_bkp_20261224 b WHERE l.id = b.lead_id AND l.master_id = b.master_id;
UPDATE public.agent_lead_state s SET owner = COALESCE(b.old_owner, s.owner), state = COALESCE(b.old_state, s.state), reason = b.old_reason, updated_at = now()
  FROM public.ajuste_agente_ativo_bkp_20261224 b WHERE s.lead_id = b.lead_id;
UPDATE public.lead_attendance a SET starter = COALESCE(b.old_starter, a.starter), agent_id = b.old_attendance_agent
  FROM public.ajuste_agente_ativo_bkp_20261224 b WHERE a.lead_id = b.lead_id;
COMMIT;
