-- Data e horario da festa ajustaveis pelo resumo da festa (Pos-Venda, Gerencia, Diretoria, Master e quem e responsavel pelo contrato).
-- Idempotente. Escopado por master_id. O historico (com motivo) vai para contract_audit_log.

CREATE OR REPLACE FUNCTION public.f5_set_event_schedule(p_contract uuid, p_date date, p_start text, p_end text DEFAULT NULL, p_reason text DEFAULT NULL)
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_master uuid := public.f5_current_master_id();
  me public.collaborators%ROWTYPE; c public.contracts%ROWTYPE;
  v_start text := NULLIF(trim(COALESCE(p_start, '')), '');
  v_end text := NULLIF(trim(COALESCE(p_end, '')), '');
  v_reason text := NULLIF(left(trim(COALESCE(p_reason, '')), 500), '');
  v_old text; v_new text; v_shift text; v_ids uuid[]; v_linked boolean;
BEGIN
  SELECT * INTO me FROM public.collaborators WHERE id = public.f5_my_collaborator_id();
  IF v_master IS NULL OR me.id IS NULL OR me.active IS FALSE THEN RAISE EXCEPTION 'Sessao invalida.'; END IF;
  IF p_date IS NULL THEN RAISE EXCEPTION 'Informe a data da festa.'; END IF;
  IF v_start IS NULL OR v_start !~ '^([01][0-9]|2[0-3]):[0-5][0-9]$' OR (v_end IS NOT NULL AND v_end !~ '^([01][0-9]|2[0-3]):[0-5][0-9]$') THEN
    RAISE EXCEPTION 'Informe o horario no formato 00:00.';
  END IF;
  IF v_reason IS NULL THEN RAISE EXCEPTION 'Informe o motivo do ajuste.'; END IF;

  SELECT * INTO c FROM public.contracts WHERE id = p_contract AND master_id = v_master FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Contrato nao encontrado.'; END IF;
  IF c.approval_status = 'canceled' THEN RAISE EXCEPTION 'Contrato cancelado nao pode ser alterado.'; END IF;

  v_linked := me.id IN (c.sdr_id, c.closer_id);
  IF NOT (v_linked
       OR COALESCE(me.is_dev, false)
       OR lower(COALESCE(me.role, '')) IN ('master', 'admin', 'pos_venda', 'gerente', 'gerencia', 'diretor', 'diretoria')
       OR lower(COALESCE(me.department, '')) IN ('pos_venda', 'gerencia', 'diretoria')
       OR to_jsonb(me.sectors)::text ~ '"(pos_venda|gerencia|diretoria)"'
       OR COALESCE(to_jsonb(me.permissions)::text, '') ~ '"(sector|dept|jobrole):(pos_venda|gerencia|diretoria)') THEN
    RAISE EXCEPTION 'Somente Pos-Venda, Gerencia, Diretoria ou responsavel pela festa podem ajustar data e horario.';
  END IF;
  IF NOT v_linked AND lower(COALESCE(me.role, '')) NOT IN ('master', 'diretor', 'diretoria') AND NOT COALESCE(me.is_dev, false)
     AND COALESCE(cardinality(me.venue_ids), 0) > 0 AND NOT (c.venue_id::text = ANY (me.venue_ids::text[])) THEN
    RAISE EXCEPTION 'Este contrato e de uma unidade que nao e a sua.';
  END IF;

  v_old := COALESCE(c.event_date::text, 'sem data') || ' ' || COALESCE(c.event_time, 'sem horario') || COALESCE(' às ' || c.event_end_time, '');
  v_new := p_date::text || ' ' || v_start || COALESCE(' às ' || v_end, '');
  IF v_old = v_new THEN RETURN jsonb_build_object('changed', false); END IF;
  v_shift := CASE WHEN v_start < '12:00' THEN 'manha' WHEN v_start < '18:00' THEN 'tarde' ELSE 'noite' END;

  PERFORM set_config('f5.time_logged', 'on', true);
  UPDATE public.contracts SET event_date = p_date, event_time = v_start, event_end_time = v_end, updated_at = now() WHERE id = c.id;
  PERFORM set_config('f5.time_logged', 'off', true);

  WITH s AS (
    UPDATE public.event_schedules SET event_date = p_date, start_time = v_start, end_time = COALESCE(v_end, end_time),
           shift = CASE WHEN shift = 'dia_inteiro' THEN shift ELSE v_shift END, updated_at = now()
     WHERE contract_id = c.id AND master_id = v_master AND status <> 'cancelado' RETURNING id)
  SELECT COALESCE(array_agg(id), '{}') INTO v_ids FROM s;
  UPDATE public.venue_events SET event_date = p_date, start_time = v_start, end_time = COALESCE(v_end, end_time), updated_at = now()
   WHERE master_id = v_master AND (id = ANY (v_ids) OR id = c.id OR (c.client_id IS NOT NULL AND client_id = c.client_id));
  UPDATE public.clients SET event_date = p_date, event_time = v_start || COALESCE(' às ' || v_end, '') WHERE id = c.client_id AND master_id = v_master;

  INSERT INTO public.contract_audit_log (master_id, contract_id, field, old_value, new_value, reason, author_id, author_name)
  VALUES (v_master, c.id, 'event_schedule', v_old, v_new, v_reason, me.id, me.name);
  RETURN jsonb_build_object('changed', true);
END $$;
REVOKE ALL ON FUNCTION public.f5_set_event_schedule(uuid, date, text, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.f5_set_event_schedule(uuid, date, text, text, text) TO authenticated;

-- O gatilho de historico nao duplica a data quando o ajuste ja registra a propria linha com motivo.
CREATE OR REPLACE FUNCTION public.f5_log_contract_changes() RETURNS TRIGGER
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  o jsonb := to_jsonb(OLD); n jsonb := to_jsonb(NEW); k text;
  v_master uuid; v_author uuid; v_name text;
BEGIN
  v_master := COALESCE(NEW.master_id, (SELECT v.master_id FROM public.venues v WHERE v.id = NEW.venue_id));
  IF v_master IS NULL THEN RETURN NULL; END IF;
  v_author := public.f5_my_collaborator_id();
  SELECT c.name INTO v_name FROM public.collaborators c WHERE c.id = v_author;
  FOREACH k IN ARRAY ARRAY['event_date', 'event_time', 'event_end_time', 'guest_count', 'event_type', 'package_name', 'contract_title', 'venue_id',
      'total_amount', 'signal_amount', 'entry_amount', 'balance_amount', 'payment_terms', 'payment_summary', 'client_snapshot', 'commercial_fields_snapshot',
      'sdr_name', 'closer_name', 'approval_status', 'rejection_reason', 'closed_at', 'notes', 'handover_notes', 'contract_file_url', 'payment_file_url', 'attachments'] LOOP
    CONTINUE WHEN (o -> k) IS NOT DISTINCT FROM (n -> k);
    CONTINUE WHEN k IN ('event_date', 'event_time', 'event_end_time') AND current_setting('f5.time_logged', true) = 'on';
    INSERT INTO public.contract_audit_log (master_id, contract_id, field, old_value, new_value, author_id, author_name)
    VALUES (v_master, NEW.id, k,
      CASE WHEN k IN ('payment_terms', 'payment_summary', 'client_snapshot', 'commercial_fields_snapshot', 'attachments', 'notes', 'handover_notes', 'contract_file_url', 'payment_file_url') THEN NULL ELSE left(o ->> k, 200) END,
      CASE WHEN k IN ('payment_terms', 'payment_summary', 'client_snapshot', 'commercial_fields_snapshot', 'attachments', 'notes', 'handover_notes', 'contract_file_url', 'payment_file_url') THEN NULL ELSE left(n ->> k, 200) END,
      v_author, COALESCE(v_name, 'Sistema'));
  END LOOP;
  RETURN NULL;
END $$;
