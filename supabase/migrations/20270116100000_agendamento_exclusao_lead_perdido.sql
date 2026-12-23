-- Lead perdido/recusado: o sistema apaga os compromissos em aberto dele; essa limpeza automática continua liberada
-- (a trava de exclusão vale para o agendamento de um lead ativo). Idempotente.
CREATE OR REPLACE FUNCTION public.f5_guard_appointment_delete() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF auth.uid() IS NULL OR pg_trigger_depth() > 1 THEN RETURN OLD; END IF;
  IF OLD.lead_id IS NULL THEN RETURN OLD; END IF;
  IF public.f5_can_delete_appointment() THEN RETURN OLD; END IF;
  IF OLD.scheduled_by_id IS NOT NULL AND OLD.scheduled_by_id = public.f5_my_collaborator_id() AND OLD.created_at > now() - interval '3 minutes' THEN RETURN OLD; END IF;
  -- lead perdido (etapa de perda do funil): limpeza dos compromissos em aberto
  IF EXISTS (
    SELECT 1 FROM public.leads l LEFT JOIN public.commercial_funnels f ON f.id = l.funnel_id
     WHERE l.id = OLD.lead_id AND (l.stage = 'lost' OR EXISTS (
       SELECT 1 FROM jsonb_array_elements(CASE WHEN jsonb_typeof(f.stages) = 'array' THEN f.stages ELSE '[]'::jsonb END) s
        WHERE (s ->> 'id') = l.stage AND lower(COALESCE(s ->> 'isLoss', '')) = 'true'))
  ) THEN RETURN OLD; END IF;
  RAISE EXCEPTION 'Somente gerente geral ou diretoria podem excluir um agendamento. Use Cancelar.';
END $$;
