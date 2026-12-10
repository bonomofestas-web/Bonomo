-- Horario da festa ajustavel pelo Pos-Venda (inclusive em contrato aprovado) e historico de TODA alteracao de contrato.
-- Idempotente. Escopado por master_id.

ALTER TABLE public.contracts ADD COLUMN IF NOT EXISTS event_end_time text;

-- Historico: so o banco grava (gatilho e funcao); a tela apenas le. Ninguem edita nem apaga.
CREATE TABLE IF NOT EXISTS public.contract_audit_log (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  master_id uuid NOT NULL,
  contract_id uuid NOT NULL,
  field text NOT NULL,
  old_value text,
  new_value text,
  reason text,
  author_id uuid,
  author_name text NOT NULL DEFAULT 'Sistema',
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_contract_audit_log_contract ON public.contract_audit_log (contract_id, created_at DESC);
ALTER TABLE public.contract_audit_log ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.contract_audit_log FROM anon, authenticated;
GRANT SELECT ON public.contract_audit_log TO authenticated;
DROP POLICY IF EXISTS "contract_audit_log_select" ON public.contract_audit_log;
CREATE POLICY "contract_audit_log_select" ON public.contract_audit_log
  FOR SELECT TO authenticated USING (master_id = public.f5_current_master_id());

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
    -- o ajuste de horario ja registra a propria linha, com o motivo
    CONTINUE WHEN k IN ('event_time', 'event_end_time') AND current_setting('f5.time_logged', true) = 'on';
    -- dados pessoais, plano de pagamento e arquivos: registra QUE mudou, sem copiar o conteudo
    INSERT INTO public.contract_audit_log (master_id, contract_id, field, old_value, new_value, author_id, author_name)
    VALUES (v_master, NEW.id, k,
      CASE WHEN k IN ('payment_terms', 'payment_summary', 'client_snapshot', 'commercial_fields_snapshot', 'attachments', 'notes', 'handover_notes', 'contract_file_url', 'payment_file_url') THEN NULL ELSE left(o ->> k, 200) END,
      CASE WHEN k IN ('payment_terms', 'payment_summary', 'client_snapshot', 'commercial_fields_snapshot', 'attachments', 'notes', 'handover_notes', 'contract_file_url', 'payment_file_url') THEN NULL ELSE left(n ->> k, 200) END,
      v_author, COALESCE(v_name, 'Sistema'));
  END LOOP;
  RETURN NULL;
END $$;
DROP TRIGGER IF EXISTS f5_contracts_audit ON public.contracts;
CREATE TRIGGER f5_contracts_audit AFTER UPDATE ON public.contracts FOR EACH ROW EXECUTE FUNCTION public.f5_log_contract_changes();

-- Ajuste de horario: so Pos-Venda, Gerencia, Diretoria e Master, nas unidades da pessoa. Nao toca em valores nem em dados do cliente.
CREATE OR REPLACE FUNCTION public.f5_set_event_time(p_contract uuid, p_start text, p_end text DEFAULT NULL, p_reason text DEFAULT NULL)
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_master uuid := public.f5_current_master_id();
  me public.collaborators%ROWTYPE; c public.contracts%ROWTYPE;
  v_start text := NULLIF(trim(COALESCE(p_start, '')), '');
  v_end text := NULLIF(trim(COALESCE(p_end, '')), '');
  v_reason text := NULLIF(left(trim(COALESCE(p_reason, '')), 500), '');
  v_old text; v_new text; v_shift text; v_ids uuid[];
BEGIN
  SELECT * INTO me FROM public.collaborators WHERE id = public.f5_my_collaborator_id();
  IF v_master IS NULL OR me.id IS NULL OR me.active IS FALSE THEN RAISE EXCEPTION 'Sessao invalida.'; END IF;
  IF NOT (COALESCE(me.is_dev, false)
       OR lower(COALESCE(me.role, '')) IN ('master', 'admin', 'pos_venda', 'gerente', 'gerencia', 'diretor', 'diretoria')
       OR lower(COALESCE(me.department, '')) IN ('pos_venda', 'gerencia', 'diretoria')
       OR to_jsonb(me.sectors)::text ~ '"(pos_venda|gerencia|diretoria)"'
       OR COALESCE(to_jsonb(me.permissions)::text, '') ~ '"(sector|dept|jobrole):(pos_venda|gerencia|diretoria)') THEN
    RAISE EXCEPTION 'Somente Pos-Venda, Gerencia ou Diretoria podem ajustar o horario da festa.';
  END IF;
  IF v_start IS NULL OR v_start !~ '^([01][0-9]|2[0-3]):[0-5][0-9]$' OR (v_end IS NOT NULL AND v_end !~ '^([01][0-9]|2[0-3]):[0-5][0-9]$') THEN
    RAISE EXCEPTION 'Informe o horario no formato 00:00.';
  END IF;
  IF v_reason IS NULL THEN RAISE EXCEPTION 'Informe o motivo do ajuste.'; END IF;

  SELECT * INTO c FROM public.contracts WHERE id = p_contract AND master_id = v_master FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Contrato nao encontrado.'; END IF;
  IF c.approval_status = 'canceled' THEN RAISE EXCEPTION 'Contrato cancelado nao pode ser alterado.'; END IF;
  IF lower(COALESCE(me.role, '')) NOT IN ('master', 'diretor', 'diretoria') AND NOT COALESCE(me.is_dev, false)
     AND COALESCE(cardinality(me.venue_ids), 0) > 0 AND NOT (c.venue_id::text = ANY (me.venue_ids::text[])) THEN
    RAISE EXCEPTION 'Este contrato e de uma unidade que nao e a sua.';
  END IF;

  v_old := COALESCE(c.event_time, 'sem horario') || COALESCE(' às ' || c.event_end_time, '');
  v_new := v_start || COALESCE(' às ' || v_end, '');
  IF v_old = v_new THEN RETURN jsonb_build_object('changed', false); END IF;
  v_shift := CASE WHEN v_start < '12:00' THEN 'manha' WHEN v_start < '18:00' THEN 'tarde' ELSE 'noite' END;

  PERFORM set_config('f5.time_logged', 'on', true);
  UPDATE public.contracts SET event_time = v_start, event_end_time = v_end, updated_at = now() WHERE id = c.id;
  PERFORM set_config('f5.time_logged', 'off', true);

  -- agenda da casa acompanha (a trava de conflito de turno continua valendo e desfaz tudo se houver choque)
  WITH s AS (
    UPDATE public.event_schedules SET start_time = v_start, end_time = COALESCE(v_end, end_time),
           shift = CASE WHEN shift = 'dia_inteiro' THEN shift ELSE v_shift END, updated_at = now()
     WHERE contract_id = c.id AND master_id = v_master AND status <> 'cancelado' RETURNING id)
  SELECT COALESCE(array_agg(id), '{}') INTO v_ids FROM s;
  UPDATE public.venue_events SET start_time = v_start, end_time = COALESCE(v_end, end_time), updated_at = now()
   WHERE master_id = v_master AND (id = ANY (v_ids) OR id = c.id OR (c.client_id IS NOT NULL AND client_id = c.client_id));
  UPDATE public.clients SET event_time = v_new WHERE id = c.client_id AND master_id = v_master;

  INSERT INTO public.contract_audit_log (master_id, contract_id, field, old_value, new_value, reason, author_id, author_name)
  VALUES (v_master, c.id, 'event_time', v_old, v_new, v_reason, me.id, me.name);
  RETURN jsonb_build_object('changed', true);
END $$;
REVOKE ALL ON FUNCTION public.f5_set_event_time(uuid, text, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.f5_set_event_time(uuid, text, text, text) TO authenticated;
