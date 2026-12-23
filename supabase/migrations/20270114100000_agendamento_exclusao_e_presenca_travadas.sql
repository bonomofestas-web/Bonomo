-- Agendamento: exclusao so por gerente geral e diretoria; presenca so a partir do dia e horario marcados.
-- Travas no banco (valem mesmo se alguem chamar a API direto). Idempotente. Servidor (service role) e exclusoes em cascata passam.

CREATE OR REPLACE FUNCTION public.f5_can_delete_appointment() RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.collaborators c
     WHERE c.id = public.f5_my_collaborator_id() AND NOT COALESCE(c.is_agent, false) AND COALESCE(c.active, true)
       AND (c.role IN ('master', 'diretor', 'diretoria') OR COALESCE(c.is_dev, false)
            OR to_jsonb(c.permissions)::text LIKE '%jobrole:diretoria:%'
            OR to_jsonb(c.permissions)::text LIKE '%jobrole:gerencia:gerente_geral%')
  )
$$;
REVOKE ALL ON FUNCTION public.f5_can_delete_appointment() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.f5_can_delete_appointment() TO authenticated;

CREATE OR REPLACE FUNCTION public.f5_guard_appointment_delete() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF auth.uid() IS NULL OR pg_trigger_depth() > 1 THEN RETURN OLD; END IF;      -- servidor e cascata
  IF OLD.lead_id IS NULL THEN RETURN OLD; END IF;                                 -- so visitas e degustacoes de lead
  IF public.f5_can_delete_appointment() THEN RETURN OLD; END IF;
  -- desfazer o proprio agendamento recem-criado (falha no meio da gravacao)
  IF OLD.scheduled_by_id IS NOT NULL AND OLD.scheduled_by_id = public.f5_my_collaborator_id() AND OLD.created_at > now() - interval '3 minutes' THEN RETURN OLD; END IF;
  RAISE EXCEPTION 'Somente gerente geral ou diretoria podem excluir um agendamento. Use Cancelar.';
END $$;
DROP TRIGGER IF EXISTS a_f5_guard_appointment_delete ON public.appointments;
CREATE TRIGGER a_f5_guard_appointment_delete BEFORE DELETE ON public.appointments FOR EACH ROW EXECUTE FUNCTION public.f5_guard_appointment_delete();

-- Presenca (compareceu / nao compareceu) so depois do dia e horario marcados (horario de Brasilia).
CREATE OR REPLACE FUNCTION public.f5_guard_appointment_presence() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_at timestamp;
BEGIN
  IF auth.uid() IS NULL OR pg_trigger_depth() > 1 THEN RETURN NEW; END IF;
  IF NEW.status IN ('completed', 'no_show') AND NEW.status IS DISTINCT FROM OLD.status AND NEW.date IS NOT NULL THEN
    BEGIN v_at := NEW.date::timestamp + COALESCE(NULLIF(NEW.time::text, '')::time, time '00:00');
    EXCEPTION WHEN OTHERS THEN v_at := NEW.date::timestamp; END;
    IF v_at > (now() AT TIME ZONE 'America/Sao_Paulo') THEN
      RAISE EXCEPTION 'Voce nao consegue marcar como compareceu porque a data deste agendamento ainda nao aconteceu. Caso queira cancelar, marque a opcao de cancelado.';
    END IF;
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS a_f5_guard_appointment_presence ON public.appointments;
CREATE TRIGGER a_f5_guard_appointment_presence BEFORE UPDATE OF status ON public.appointments FOR EACH ROW EXECUTE FUNCTION public.f5_guard_appointment_presence();

-- O mesmo na ficha do lead (compromisso guardado no proprio lead)
CREATE OR REPLACE FUNCTION public.f5_guard_commitment_presence() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_new jsonb; v_old jsonb; k text; v_at timestamp;
BEGIN
  IF auth.uid() IS NULL OR pg_trigger_depth() > 1 THEN RETURN NEW; END IF;
  FOREACH k IN ARRAY ARRAY['visit_commitment', 'tasting_commitment'] LOOP
    v_new := to_jsonb(NEW) -> k; v_old := to_jsonb(OLD) -> k;
    IF v_new IS NOT NULL AND jsonb_typeof(v_new) = 'object' AND (v_new->>'status') IN ('completed', 'no_show')
       AND (v_old IS NULL OR jsonb_typeof(v_old) <> 'object' OR (v_old->>'status') IS DISTINCT FROM (v_new->>'status'))
       AND COALESCE(v_new->>'date', '') ~ '^\d{4}-\d{2}-\d{2}$' THEN
      BEGIN v_at := (v_new->>'date')::timestamp + COALESCE(NULLIF(v_new->>'time', '')::time, time '00:00');
      EXCEPTION WHEN OTHERS THEN v_at := (v_new->>'date')::timestamp; END;
      IF v_at > (now() AT TIME ZONE 'America/Sao_Paulo') THEN
        RAISE EXCEPTION 'Voce nao consegue marcar como compareceu porque a data deste agendamento ainda nao aconteceu. Caso queira cancelar, marque a opcao de cancelado.';
      END IF;
    END IF;
  END LOOP;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS a_f5_guard_commitment_presence ON public.leads;
CREATE TRIGGER a_f5_guard_commitment_presence BEFORE UPDATE OF visit_commitment, tasting_commitment ON public.leads FOR EACH ROW EXECUTE FUNCTION public.f5_guard_commitment_presence();
