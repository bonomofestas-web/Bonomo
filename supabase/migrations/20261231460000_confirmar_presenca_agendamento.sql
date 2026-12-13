-- Confirmar presenca (e cancelar) de agendamento: so o SDR ou closer ligados ao agendamento/lead, gerente comercial, diretor e Master.
-- Mesmo Master e mesma unidade; atualiza o agendamento e o compromisso da ficha; guarda nota no historico do lead.
CREATE OR REPLACE FUNCTION public.f5_set_appointment_status(p_appointment uuid, p_status text, p_reason text DEFAULT NULL)
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_master uuid := public.f5_current_master_id();
  me public.collaborators%ROWTYPE; a public.appointments%ROWTYPE; l public.leads%ROWTYPE;
  v_reason text := NULLIF(left(trim(COALESCE(p_reason, '')), 500), '');
  v_allowed boolean; v_vm uuid; v_is_tasting boolean; v_col text; v_label text;
BEGIN
  SELECT * INTO me FROM public.collaborators WHERE id = public.f5_my_collaborator_id();
  IF v_master IS NULL OR me.id IS NULL OR me.active IS FALSE THEN RAISE EXCEPTION 'Sessao invalida.'; END IF;
  IF p_status NOT IN ('scheduled', 'confirmed', 'completed', 'no_show', 'cancelled') THEN RAISE EXCEPTION 'Status invalido.'; END IF;
  SELECT * INTO a FROM public.appointments WHERE id = p_appointment;
  IF a.id IS NULL THEN RAISE EXCEPTION 'Agendamento nao encontrado.'; END IF;
  SELECT v.master_id INTO v_vm FROM public.venues v WHERE v.id = a.venue_id;
  IF v_vm IS DISTINCT FROM v_master THEN RAISE EXCEPTION 'Agendamento de outra conta.'; END IF;
  IF a.lead_id IS NOT NULL THEN SELECT * INTO l FROM public.leads WHERE id = a.lead_id AND master_id = v_master; END IF;
  v_allowed := COALESCE(me.is_dev, false)
    OR lower(COALESCE(me.role, '')) IN ('master', 'admin', 'diretor', 'diretoria', 'gerente', 'gerencia')
    OR lower(COALESCE(me.department, '')) IN ('gerencia', 'diretoria')
    OR to_jsonb(me.sectors)::text ~ '"(gerencia|diretoria)"'
    OR COALESCE(to_jsonb(me.permissions)::text, '') ~ '(jobrole|sector|dept):(comercial:gerente|gerencia|diretoria)'
    OR me.id IN (a.responsible_collaborator_id, a.sdr_id, l.sdr_id, l.closer_id);
  IF NOT v_allowed THEN RAISE EXCEPTION 'Somente o SDR ou closer do agendamento, o gerente comercial ou a diretoria podem alterar a presenca.'; END IF;

  UPDATE public.appointments SET status = p_status,
    notes = CASE WHEN v_reason IS NULL THEN notes ELSE trim(both E'\n' from COALESCE(notes, '') || E'\n[' || p_status || ': ' || v_reason || ']') END
   WHERE id = a.id;

  IF l.id IS NOT NULL AND p_status <> 'confirmed' THEN
    v_is_tasting := COALESCE(a.title, '') || ' ' || COALESCE(a.category, '') ~* 'degust|tasting|buffet';
    v_col := CASE WHEN v_is_tasting THEN 'tasting_commitment' ELSE 'visit_commitment' END;
    IF v_is_tasting THEN
      UPDATE public.leads SET tasting_commitment = jsonb_set(tasting_commitment, '{status}', to_jsonb(p_status))
       WHERE id = l.id AND tasting_commitment IS NOT NULL AND (tasting_commitment->>'appointmentId' = a.id::text OR tasting_commitment->>'date' = a.date::text);
    ELSE
      UPDATE public.leads SET visit_commitment = jsonb_set(visit_commitment, '{status}', to_jsonb(p_status))
       WHERE id = l.id AND visit_commitment IS NOT NULL AND (visit_commitment->>'appointmentId' = a.id::text OR visit_commitment->>'date' = a.date::text);
    END IF;
  END IF;

  IF l.id IS NOT NULL THEN
    v_label := CASE p_status WHEN 'confirmed' THEN 'confirmou presenca' WHEN 'completed' THEN 'compareceu' WHEN 'no_show' THEN 'nao compareceu'
                             WHEN 'cancelled' THEN 'cancelado' ELSE 'agendado' END;
    INSERT INTO public.lead_activities (lead_id, master_id, type, title, text, author_name, author_id, timestamp)
    VALUES (l.id, v_master, 'note', COALESCE(me.name, 'Equipe') || ' (Presenca)',
      'Agendamento de ' || to_char(a.date, 'DD/MM/YYYY') || COALESCE(' as ' || a.time, '') || ': ' || v_label || COALESCE('. Motivo: ' || v_reason, '') || '.',
      COALESCE(me.name, 'Equipe'), me.id, now());
  END IF;
  RETURN jsonb_build_object('ok', true, 'status', p_status);
END $$;
REVOKE ALL ON FUNCTION public.f5_set_appointment_status(uuid, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.f5_set_appointment_status(uuid, text, text) TO authenticated;
