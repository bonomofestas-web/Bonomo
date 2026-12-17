-- Apagar um campo PADRAO da ficha de um funil: o valor guardado nos leads daquele funil e limpo (colunas e valores da ficha).
-- Nunca vale para SDR, Especialista, Valor Venda e Temperatura. Sempre escopado pela conta do funil e pelo proprio funil. Idempotente.

CREATE OR REPLACE FUNCTION public.f5_native_field_map(p_key text, OUT cols text[], OUT json_keys text[]) RETURNS record
LANGUAGE sql IMMUTABLE AS $$
  SELECT
    CASE p_key
      WHEN 'downPayment' THEN ARRAY['down_payment'] WHEN 'installments' THEN ARRAY['installments'] WHEN 'hasCreditCard' THEN ARRAY['has_credit_card']
      WHEN 'eventType' THEN ARRAY['event_type'] WHEN 'estimatedGuests' THEN ARRAY['estimated_guests'] WHEN 'desiredPeriod' THEN ARRAY['desired_period']
      WHEN 'packageSold' THEN ARRAY['package_sold','interest_service'] WHEN 'paymentMethod' THEN ARRAY['payment_method']
      WHEN 'eventDate' THEN ARRAY['event_date','party_date'] WHEN 'eventYear' THEN ARRAY['event_year'] WHEN 'urgencyLevel' THEN ARRAY['urgency_level']
      WHEN 'decisionMakers' THEN ARRAY['decision_makers'] WHEN 'neighborhood' THEN ARRAY['neighborhood'] WHEN 'profession' THEN ARRAY['profession']
      ELSE NULL END,
    CASE p_key
      WHEN 'neighborhood' THEN ARRAY['neighborhood','bairro','ficha_neighborhood']
      ELSE ARRAY[p_key, 'ficha_' || p_key] END
$$;

CREATE OR REPLACE FUNCTION public.f5_funnel_native_guard(p_funnel uuid) RETURNS uuid
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE v_master uuid;
BEGIN
  SELECT master_id INTO v_master FROM commercial_funnels WHERE id = p_funnel;
  IF v_master IS NULL THEN RAISE EXCEPTION 'Funil nao encontrado.'; END IF;
  IF NOT (v_master = public.f5_current_master_id() OR public.f5_is_dev()) THEN RAISE EXCEPTION 'Sem permissao neste funil.'; END IF;
  RETURN v_master;
END $$;
REVOKE ALL ON FUNCTION public.f5_funnel_native_guard(uuid) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.f5_funnel_native_count(p_funnel uuid, p_key text) RETURNS integer
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE v_master uuid; m record; cond text; n integer;
BEGIN
  v_master := public.f5_funnel_native_guard(p_funnel);
  SELECT * INTO m FROM public.f5_native_field_map(p_key);
  IF m.cols IS NULL THEN RETURN 0; END IF; -- closerId e afins: nada a apagar
  SELECT string_agg(format('NULLIF(btrim(COALESCE(%I::text, '''')), '''') IS NOT NULL', c), ' OR ') INTO cond FROM unnest(m.cols) c;
  EXECUTE format('SELECT count(*) FROM leads WHERE funnel_id = $1 AND master_id = $2 AND ((%s) OR custom_field_values ?| $3)', cond) INTO n USING p_funnel, v_master, m.json_keys;
  RETURN n;
END $$;
REVOKE ALL ON FUNCTION public.f5_funnel_native_count(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.f5_funnel_native_count(uuid, text) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.f5_funnel_native_purge(p_funnel uuid, p_keys text[]) RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_master uuid; k text; m record; sets text; total integer := 0; n integer;
BEGIN
  v_master := public.f5_funnel_native_guard(p_funnel);
  FOREACH k IN ARRAY COALESCE(p_keys, '{}') LOOP
    IF k IN ('sdrId','closerId','dealValue','temperature') THEN RAISE EXCEPTION 'Este campo nao pode ser apagado.'; END IF;
    SELECT * INTO m FROM public.f5_native_field_map(k);
    IF m.cols IS NULL THEN RAISE EXCEPTION 'Campo invalido.'; END IF;
    SELECT string_agg(format('%I = NULL', c), ', ') INTO sets FROM unnest(m.cols) c;
    EXECUTE format('UPDATE leads SET %s, custom_field_values = COALESCE(custom_field_values, ''{}''::jsonb) - $3 WHERE funnel_id = $1 AND master_id = $2', sets)
      USING p_funnel, v_master, m.json_keys;
    GET DIAGNOSTICS n = ROW_COUNT; total := total + n;
  END LOOP;
  RETURN total;
END $$;
REVOKE ALL ON FUNCTION public.f5_funnel_native_purge(uuid, text[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.f5_funnel_native_purge(uuid, text[]) TO authenticated, service_role;

NOTIFY pgrst, 'reload schema';
