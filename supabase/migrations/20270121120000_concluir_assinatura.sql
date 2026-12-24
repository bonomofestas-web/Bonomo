-- Fim do teste: a própria conta conclui a assinatura (dados de cobrança + plano). Só o dono da conta, só a própria conta (master da sessão).
-- Sem gateway: a conta fica "aguardando pagamento" e a Gestão libera manualmente (platform_start_convert). Idempotente.
ALTER TABLE public.saas_accounts ADD COLUMN IF NOT EXISTS billing_address jsonb;
ALTER TABLE public.saas_accounts ADD COLUMN IF NOT EXISTS billing_name text;
ALTER TABLE public.saas_accounts ADD COLUMN IF NOT EXISTS subscription_requested_at timestamptz;

-- Plano oferecido: o plano pago que a conta já tem; senão o de código 'pro'; senão o pago ativo mais barato.
CREATE OR REPLACE FUNCTION public.f5_pro_plan(p_master uuid) RETURNS uuid
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT COALESCE(
    (SELECT p.id FROM public.saas_accounts a JOIN public.saas_plans p ON p.id = a.plan_id WHERE a.master_id = p_master AND p.active AND p.price_monthly > 0),
    (SELECT id FROM public.saas_plans WHERE active AND lower(code) = 'pro' LIMIT 1),
    (SELECT id FROM public.saas_plans WHERE active AND price_monthly > 0 ORDER BY price_monthly LIMIT 1))
$$;
REVOKE ALL ON FUNCTION public.f5_pro_plan(uuid) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.my_subscription_state() RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE m uuid := public.f5_current_master_id(); a public.saas_accounts; c public.collaborators; pl public.saas_plans;
BEGIN
  IF m IS NULL THEN RAISE EXCEPTION 'Sem permissão.' USING ERRCODE = '42501'; END IF;
  SELECT * INTO a FROM public.saas_accounts WHERE master_id = m;
  SELECT * INTO c FROM public.collaborators WHERE id = m;
  SELECT * INTO pl FROM public.saas_plans WHERE id = public.f5_pro_plan(m);
  RETURN jsonb_build_object(
    'name', COALESCE(a.billing_name, c.name, a.company_name), 'email', c.email, 'document', a.document, 'phone', a.phone,
    'address', COALESCE(a.billing_address, '{}'::jsonb), 'requested_at', a.subscription_requested_at,
    'plan', jsonb_build_object('id', pl.id, 'name', pl.name, 'price_monthly', pl.price_monthly));
END $$;

CREATE OR REPLACE FUNCTION public.my_complete_subscription(p jsonb) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  m uuid := public.f5_current_master_id(); v_name text := btrim(COALESCE(p ->> 'name', '')); v_doc text := regexp_replace(COALESCE(p ->> 'document', ''), '\D', '', 'g');
  v_phone text := regexp_replace(COALESCE(p ->> 'phone', ''), '\D', '', 'g'); v_addr jsonb := COALESCE(p -> 'address', '{}'::jsonb);
  v_cep text := regexp_replace(COALESCE(v_addr ->> 'cep', ''), '\D', '', 'g'); v_plan uuid;
BEGIN
  IF m IS NULL OR public.f5_current_collaborator_id() IS DISTINCT FROM m THEN RAISE EXCEPTION 'Sem permissão.' USING ERRCODE = '42501'; END IF;
  IF length(v_name) < 3 THEN RAISE EXCEPTION 'Informe o nome completo.'; END IF;
  IF length(v_doc) NOT IN (11, 14) THEN RAISE EXCEPTION 'Informe um CPF ou CNPJ válido.'; END IF;
  IF length(v_phone) < 10 OR length(v_phone) > 13 THEN RAISE EXCEPTION 'Informe o telefone com DDD.'; END IF;
  IF length(v_cep) <> 8 OR btrim(COALESCE(v_addr ->> 'street', '')) = '' OR btrim(COALESCE(v_addr ->> 'number', '')) = ''
     OR btrim(COALESCE(v_addr ->> 'city', '')) = '' OR length(btrim(COALESCE(v_addr ->> 'state', ''))) <> 2 THEN
    RAISE EXCEPTION 'Complete o endereço de cobrança (CEP, rua, número, cidade e UF).';
  END IF;
  IF COALESCE((p ->> 'accepted')::boolean, false) IS NOT TRUE THEN RAISE EXCEPTION 'É preciso aceitar os termos.'; END IF;
  v_plan := public.f5_pro_plan(m);
  IF v_plan IS NULL THEN RAISE EXCEPTION 'Nenhum plano disponível. Fale com o suporte.'; END IF;
  UPDATE public.saas_accounts SET document = v_doc, phone = v_phone, billing_name = left(v_name, 120), plan_id = v_plan,
    billing_address = jsonb_build_object('cep', v_cep, 'street', left(btrim(v_addr ->> 'street'), 120), 'number', left(btrim(v_addr ->> 'number'), 20),
      'complement', left(btrim(COALESCE(v_addr ->> 'complement', '')), 80), 'district', left(btrim(COALESCE(v_addr ->> 'district', '')), 80),
      'city', left(btrim(v_addr ->> 'city'), 80), 'state', upper(btrim(v_addr ->> 'state'))),
    subscription_requested_at = now(), updated_at = now()
  WHERE master_id = m;
  IF NOT FOUND THEN RAISE EXCEPTION 'Conta não encontrada.'; END IF;
END $$;

REVOKE ALL ON FUNCTION public.my_subscription_state(), public.my_complete_subscription(jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.my_subscription_state(), public.my_complete_subscription(jsonb) TO authenticated;
NOTIFY pgrst, 'reload schema';
