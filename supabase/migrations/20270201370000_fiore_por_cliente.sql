-- Fiore por cliente: a Gestão escolhe o que cada conta tem (seguir o plano, sem Fiore, analista ou construtor).
-- Grava só as duas chaves em saas_accounts.features.modules, por cima do plano. Só administrador da plataforma. Idempotente.
CREATE OR REPLACE FUNCTION public.platform_fiore_mode(p_master uuid) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE a public.saas_accounts%ROWTYPE; m jsonb; eff jsonb; mode text;
BEGIN
  PERFORM public.f5_require_platform_admin();
  SELECT * INTO a FROM public.saas_accounts WHERE master_id = p_master;
  IF NOT FOUND THEN RETURN NULL; END IF;
  m := COALESCE(a.features -> 'modules', '{}'::jsonb);
  mode := CASE WHEN NOT (m ? 'assistente') AND NOT (m ? 'fiore_construtor') THEN 'plano'
               WHEN m ->> 'assistente' = 'false' THEN 'sem'
               WHEN m ->> 'fiore_construtor' = 'true' THEN 'construtor' ELSE 'analista' END;
  eff := public.f5_entitlements(p_master) -> 'modules';
  RETURN jsonb_build_object('mode', mode, 'effective',
    CASE WHEN eff ->> 'assistente' = 'false' THEN 'sem' WHEN eff ->> 'fiore_construtor' = 'true' THEN 'construtor' ELSE 'analista' END);
END $$;

CREATE OR REPLACE FUNCTION public.platform_set_fiore_mode(p_master uuid, p_mode text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE patch jsonb;
BEGIN
  PERFORM public.f5_require_platform_admin();
  IF p_mode NOT IN ('plano', 'sem', 'analista', 'construtor') THEN RAISE EXCEPTION 'Opção inválida.'; END IF;
  patch := CASE p_mode WHEN 'sem' THEN '{"assistente": false, "fiore_construtor": false}'::jsonb
                       WHEN 'analista' THEN '{"assistente": true, "fiore_construtor": false}'::jsonb
                       WHEN 'construtor' THEN '{"assistente": true, "fiore_construtor": true}'::jsonb ELSE '{}'::jsonb END;
  UPDATE public.saas_accounts a
     SET features = COALESCE(a.features, '{}'::jsonb)
       || jsonb_build_object('modules', (COALESCE(a.features -> 'modules', '{}'::jsonb) - 'assistente' - 'fiore_construtor') || patch)
   WHERE a.master_id = p_master;
  IF NOT FOUND THEN RAISE EXCEPTION 'Conta sem cadastro de plano.'; END IF;
  -- o dono da conta acompanha o que foi liberado; o nível da equipe continua sendo escolha dele
  IF p_mode = 'construtor' THEN
    UPDATE public.fiore_contacts SET level = 'construtor' WHERE master_id = p_master AND collaborator_id = p_master;
  END IF;
  RETURN public.platform_fiore_mode(p_master);
END $$;

REVOKE ALL ON FUNCTION public.platform_fiore_mode(uuid), public.platform_set_fiore_mode(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.platform_fiore_mode(uuid), public.platform_set_fiore_mode(uuid, text) TO authenticated;
NOTIFY pgrst, 'reload schema';
