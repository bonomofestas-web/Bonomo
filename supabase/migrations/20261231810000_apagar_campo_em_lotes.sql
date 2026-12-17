-- Apagar campo por funil em LOTES: a versao anterior atualizava todos os leads do funil de uma vez (statement timeout em funis grandes).
-- Agora cada chamada limpa so os leads que ainda tem valor, ate p_limit por vez, e devolve quantos limpou; a tela repete ate voltar 0.
-- Sem p_limit (NULL) o comportamento e o de antes, mas tambem so nos leads que tem valor. Idempotente.

DROP FUNCTION IF EXISTS public.f5_funnel_field_purge(uuid, text[]);
CREATE OR REPLACE FUNCTION public.f5_funnel_field_purge(p_funnel uuid, p_fields text[], p_limit integer DEFAULT NULL) RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_master uuid; f text; n integer;
BEGIN
  IF p_fields IS NULL OR cardinality(p_fields) = 0 THEN RETURN 0; END IF;
  FOREACH f IN ARRAY p_fields LOOP v_master := public.f5_funnel_field_guard(p_funnel, f); END LOOP;
  WITH t AS (
    SELECT id FROM leads WHERE funnel_id = p_funnel AND master_id = v_master AND custom_field_values ?| p_fields LIMIT COALESCE(p_limit, 2147483647)
  )
  UPDATE leads l SET custom_field_values = l.custom_field_values - p_fields FROM t WHERE l.id = t.id;
  GET DIAGNOSTICS n = ROW_COUNT;
  RETURN n;
END $$;
REVOKE ALL ON FUNCTION public.f5_funnel_field_purge(uuid, text[], integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.f5_funnel_field_purge(uuid, text[], integer) TO authenticated, service_role;

DROP FUNCTION IF EXISTS public.f5_funnel_native_purge(uuid, text[]);
CREATE OR REPLACE FUNCTION public.f5_funnel_native_purge(p_funnel uuid, p_keys text[], p_limit integer DEFAULT NULL) RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_master uuid; k text; m record; sets text; cond text; n integer;
BEGIN
  v_master := public.f5_funnel_native_guard(p_funnel);
  FOREACH k IN ARRAY COALESCE(p_keys, '{}') LOOP
    IF k IN ('sdrId','closerId','dealValue','temperature') THEN RAISE EXCEPTION 'Este campo nao pode ser apagado.'; END IF;
    SELECT * INTO m FROM public.f5_native_field_map(k);
    IF m.cols IS NULL THEN RAISE EXCEPTION 'Campo invalido.'; END IF;
    SELECT string_agg(format('%I = NULL', c), ', ') INTO sets FROM unnest(m.cols) c;
    SELECT string_agg(format('NULLIF(btrim(COALESCE(%I::text, '''')), '''') IS NOT NULL', c), ' OR ') INTO cond FROM unnest(m.cols) c;
    -- so os leads que ainda tem valor, em lote: a primeira chave com trabalho devolve a quantidade e a tela chama de novo
    EXECUTE format('WITH t AS (SELECT id FROM leads WHERE funnel_id = $1 AND master_id = $2 AND ((%s) OR custom_field_values ?| $3) LIMIT $4) '
                   'UPDATE leads l SET %s, custom_field_values = COALESCE(l.custom_field_values, ''{}''::jsonb) - $3 FROM t WHERE l.id = t.id', cond, sets)
      USING p_funnel, v_master, m.json_keys, COALESCE(p_limit, 2147483647);
    GET DIAGNOSTICS n = ROW_COUNT;
    IF n > 0 THEN RETURN n; END IF;
  END LOOP;
  RETURN 0;
END $$;
REVOKE ALL ON FUNCTION public.f5_funnel_native_purge(uuid, text[], integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.f5_funnel_native_purge(uuid, text[], integer) TO authenticated, service_role;

NOTIFY pgrst, 'reload schema';
