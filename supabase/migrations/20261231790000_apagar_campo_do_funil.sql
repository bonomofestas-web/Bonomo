-- Apagar um campo personalizado do funil de verdade: alem de tirar a definicao do funil (feito pela tela),
-- o valor guardado nos leads DAQUELE funil tambem e removido. Cada campo e do funil: nada muda nos outros funis.
-- Sempre escopado pela conta (master) do funil; so quem e da conta (ou dev) executa. Idempotente.

CREATE OR REPLACE FUNCTION public.f5_funnel_field_guard(p_funnel uuid, p_field text) RETURNS uuid
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE v_master uuid; v_defs jsonb;
BEGIN
  SELECT master_id, custom_fields INTO v_master, v_defs FROM commercial_funnels WHERE id = p_funnel;
  IF v_master IS NULL THEN RAISE EXCEPTION 'Funil nao encontrado.'; END IF;
  IF NOT (v_master = public.f5_current_master_id() OR public.f5_is_dev()) THEN RAISE EXCEPTION 'Sem permissao neste funil.'; END IF;
  -- chaves do sistema nunca sao apagadas por aqui
  IF p_field IN ('kommoLeadId','kommoLeadIds','kommoStage','kommoPipeline','contacts','whatsappLid','avatarUrl','is_archived','is_removed_from_funnel',
                 'contractId','contractCode','contractTitle','associated_contract_id','linkedClientId','installmentValue') THEN
    RAISE EXCEPTION 'Campo do sistema nao pode ser apagado.';
  END IF;
  -- precisa ser um campo personalizado do funil (ainda definido) ou ter o formato dos ids gerados
  IF NOT (p_field ~ '^(f[0-9a-z]{4,}|kommo_[0-9]+)$'
          OR (jsonb_typeof(v_defs) = 'array' AND EXISTS (SELECT 1 FROM jsonb_array_elements(v_defs) c WHERE c ->> 'id' = p_field))) THEN
    RAISE EXCEPTION 'Campo invalido.';
  END IF;
  RETURN v_master;
END $$;
REVOKE ALL ON FUNCTION public.f5_funnel_field_guard(uuid, text) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.f5_funnel_field_count(p_funnel uuid, p_field text) RETURNS integer
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE v_master uuid; n integer;
BEGIN
  v_master := public.f5_funnel_field_guard(p_funnel, p_field);
  SELECT count(*) INTO n FROM leads
   WHERE funnel_id = p_funnel AND master_id = v_master AND custom_field_values ? p_field
     AND NULLIF(btrim(COALESCE(custom_field_values ->> p_field, '')), '') IS NOT NULL;
  RETURN n;
END $$;
REVOKE ALL ON FUNCTION public.f5_funnel_field_count(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.f5_funnel_field_count(uuid, text) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.f5_funnel_field_purge(p_funnel uuid, p_fields text[]) RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_master uuid; f text; n integer;
BEGIN
  IF p_fields IS NULL OR cardinality(p_fields) = 0 THEN RETURN 0; END IF;
  FOREACH f IN ARRAY p_fields LOOP v_master := public.f5_funnel_field_guard(p_funnel, f); END LOOP;
  UPDATE leads SET custom_field_values = custom_field_values - p_fields
   WHERE funnel_id = p_funnel AND master_id = v_master AND custom_field_values ?| p_fields;
  GET DIAGNOSTICS n = ROW_COUNT;
  RETURN n;
END $$;
REVOKE ALL ON FUNCTION public.f5_funnel_field_purge(uuid, text[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.f5_funnel_field_purge(uuid, text[]) TO authenticated, service_role;

NOTIFY pgrst, 'reload schema';
