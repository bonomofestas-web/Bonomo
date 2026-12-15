-- Expõe o código do plano nas permissões da conta (quem é Fundador pode criar agentes personalizados).
CREATE OR REPLACE FUNCTION public.f5_entitlements(p_master uuid) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT COALESCE((
    SELECT jsonb_build_object(
      'modules',
        CASE WHEN p.package = 'servicos' THEN '{"financeiro": false, "projetos": false, "eventos": false}'::jsonb ELSE '{}'::jsonb END
        || COALESCE(p.features -> 'modules', '{}'::jsonb) || COALESCE(a.features -> 'modules', '{}'::jsonb),
      'limits', COALESCE(p.features -> 'limits', '{}'::jsonb) || COALESCE(a.features -> 'limits', '{}'::jsonb),
      'brand_name', a.brand_name, 'brand_logo_url', a.brand_logo_url, 'plan_code', p.code)
    FROM public.saas_accounts a LEFT JOIN public.saas_plans p ON p.id = a.plan_id
    WHERE a.master_id = p_master
  ), '{"modules": {}, "limits": {}}'::jsonb)
$$;
