-- Assinatura do dono, cancelamento em duas fases e contatos de suporte. Idempotente e aditiva.
-- Cancelar a conta: o acesso segue até o fim do período pago; depois a conta fecha e fica 30 dias recuperável; depois é apagada de vez
-- (a execução é o job diário já existente, que lê saas_deletion_requests.scheduled_for).
-- Conta vencida há mais de 7 dias: somente leitura (o banco já recusa gravação), sem tela cheia.

ALTER TABLE public.saas_deletion_requests ADD COLUMN IF NOT EXISTS access_until timestamptz;

-- Contatos de suporte editáveis pela Gestão (nada fixo no código)
ALTER TABLE public.saas_legal_settings ADD COLUMN IF NOT EXISTS support_whatsapp text;
ALTER TABLE public.saas_legal_settings ADD COLUMN IF NOT EXISTS support_url text CHECK (support_url IS NULL OR support_url ~* '^https://');

CREATE OR REPLACE FUNCTION public.f5_legal_public() RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT jsonb_build_object('name', controller_name, 'document', controller_document, 'email', contact_email, 'city', city,
    'support_whatsapp', support_whatsapp, 'support_url', support_url,
    'ready', COALESCE(btrim(controller_name), '') <> '' AND COALESCE(btrim(contact_email), '') <> '' AND COALESCE(btrim(city), '') <> '')
  FROM public.saas_legal_settings WHERE id = 1
$$;

CREATE OR REPLACE FUNCTION public.platform_save_legal(p jsonb) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  PERFORM public.f5_require_platform_admin();
  UPDATE public.saas_legal_settings SET
    controller_name = NULLIF(btrim(left(p ->> 'name', 160)), ''), controller_document = NULLIF(btrim(left(p ->> 'document', 40)), ''),
    contact_email = NULLIF(btrim(left(p ->> 'email', 160)), ''), city = NULLIF(btrim(left(p ->> 'city', 80)), ''),
    support_whatsapp = NULLIF(regexp_replace(left(COALESCE(p ->> 'support_whatsapp', ''), 30), '[^0-9+]', '', 'g'), ''),
    support_url = CASE WHEN COALESCE(p ->> 'support_url', '') ~* '^https://' THEN left(btrim(p ->> 'support_url'), 300) END,
    updated_at = now()
  WHERE id = 1;
  RETURN public.f5_legal_public();
END $$;

-- Estado da cobrança: conta privada = bloqueada; conta cancelada depois do fim do período pago = encerrada (recuperável)
CREATE OR REPLACE FUNCTION public.f5_billing_state(p_master uuid) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE d public.saas_deletion_requests%ROWTYPE;
BEGIN
  IF p_master IS NOT NULL AND EXISTS (SELECT 1 FROM public.spaces WHERE id = p_master AND blocked_at IS NOT NULL) THEN
    RETURN jsonb_build_object('state', 'blocked', 'reason', 'blocked');
  END IF;
  SELECT * INTO d FROM public.saas_deletion_requests WHERE master_id = p_master AND status IN ('pending', 'running') LIMIT 1;
  IF FOUND AND COALESCE(d.access_until, d.requested_at) <= now() THEN
    RETURN jsonb_build_object('state', 'closed', 'reason', 'closing', 'delete_on', d.scheduled_for);
  END IF;
  RETURN public.f5_billing_state_base(p_master);
END $$;
REVOKE ALL ON FUNCTION public.f5_billing_state(uuid) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.f5_account_locked(p_master uuid) RETURNS text
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE s text;
BEGIN
  IF p_master IS NULL THEN RETURN NULL; END IF;
  IF COALESCE((public.f5_test_state(p_master) ->> 'expired')::boolean, false) THEN
    RETURN 'Seu período de teste terminou. Você continua vendo todos os seus dados, mas não consegue registrar nada novo. Fale com o F5 System para ativar o plano.';
  END IF;
  s := public.f5_billing_state(p_master) ->> 'state';
  IF s = 'closed' THEN RETURN 'Esta conta foi encerrada. Reative para voltar a usar.'; END IF;
  IF s = 'blocked' THEN RETURN 'O acesso desta conta está em modo somente leitura. Regularize a assinatura ou fale com o F5 System.'; END IF;
  RETURN NULL;
END $$;
REVOKE ALL ON FUNCTION public.f5_account_locked(uuid) FROM PUBLIC, anon, authenticated;

-- Pedido de cancelamento: acesso até o fim do período pago, mais 30 dias para desistir
CREATE OR REPLACE FUNCTION public.account_request_deletion(p_confirm text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  me uuid := public.f5_current_collaborator_id();
  m uuid := public.f5_current_master_id();
  company text; v_until timestamptz; v_due date;
BEGIN
  IF me IS NULL OR m IS NULL OR me <> m THEN RAISE EXCEPTION 'Só o responsável principal da conta pode cancelar.' USING ERRCODE = '42501'; END IF;
  IF EXISTS (SELECT 1 FROM public.platform_admins WHERE collaborator_id = m) OR COALESCE((SELECT is_dev FROM public.collaborators WHERE id = m), false) THEN
    RAISE EXCEPTION 'Esta conta não pode ser cancelada por aqui.' USING ERRCODE = '42501';
  END IF;
  company := public.f5_account_company(m);
  IF lower(btrim(COALESCE(p_confirm, ''))) <> lower(btrim(COALESCE(company, ''))) OR btrim(COALESCE(company, '')) = '' THEN
    RAISE EXCEPTION 'O nome digitado não confere com "%".', company USING ERRCODE = 'P0001';
  END IF;
  SELECT GREATEST(next_due_date, test_until) INTO v_due FROM public.saas_accounts WHERE master_id = m;
  v_until := CASE WHEN v_due IS NOT NULL AND v_due > public.f5_saas_today()
                  THEN (v_due::timestamp + interval '1 day') AT TIME ZONE 'America/Sao_Paulo' ELSE now() END;
  INSERT INTO public.saas_deletion_requests (master_id, company_name, requested_by, access_until, scheduled_for)
  VALUES (m, company, me, v_until, v_until + interval '30 days')
  ON CONFLICT (master_id) WHERE status IN ('pending', 'running') DO NOTHING;
  RETURN public.account_deletion_status();
END $$;

-- Reativar: o dono (mesmo com a conta encerrada) ou a Gestão desfaz o pedido enquanto não foi executado
CREATE OR REPLACE FUNCTION public.platform_reactivate_account(p_master uuid) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  PERFORM public.f5_require_platform_admin();
  UPDATE public.saas_deletion_requests SET status = 'cancelled' WHERE master_id = p_master AND status = 'pending';
END $$;
REVOKE ALL ON FUNCTION public.platform_reactivate_account(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.platform_reactivate_account(uuid) TO authenticated;

-- Assinatura vista pelo dono: plano, vencimento, último pagamento e histórico (só da própria conta)
CREATE OR REPLACE FUNCTION public.my_billing_overview() RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE m uuid := public.f5_current_master_id();
BEGIN
  IF m IS NULL OR public.f5_current_collaborator_id() IS DISTINCT FROM m THEN RAISE EXCEPTION 'Só o responsável principal vê a assinatura.' USING ERRCODE = '42501'; END IF;
  RETURN jsonb_build_object(
    'account', (SELECT jsonb_build_object('status', a.status, 'cycle', a.cycle, 'amount', a.amount, 'next_due_date', a.next_due_date,
                  'plan_name', p.name, 'test_until', a.test_until)
                FROM public.saas_accounts a LEFT JOIN public.saas_plans p ON p.id = a.plan_id WHERE a.master_id = m),
    'billing', public.f5_billing_state(m),
    'last_payment', (SELECT jsonb_build_object('amount', amount, 'paid_at', paid_at, 'method', method)
                     FROM public.saas_payments WHERE master_id = m ORDER BY paid_at DESC, created_at DESC LIMIT 1),
    'payments', COALESCE((SELECT jsonb_agg(jsonb_build_object('id', id, 'amount', amount, 'paid_at', paid_at, 'method', method) ORDER BY paid_at DESC, created_at DESC)
                          FROM (SELECT * FROM public.saas_payments WHERE master_id = m ORDER BY paid_at DESC, created_at DESC LIMIT 36) x), '[]'::jsonb),
    'charges', COALESCE((SELECT jsonb_agg(jsonb_build_object('id', id, 'due_date', due_date, 'amount', amount, 'status', status, 'paid_at', paid_at) ORDER BY due_date DESC)
                         FROM (SELECT * FROM public.saas_charges WHERE master_id = m AND status <> 'canceled' ORDER BY due_date DESC LIMIT 36) y), '[]'::jsonb),
    'support', (SELECT jsonb_build_object('whatsapp', support_whatsapp, 'url', support_url, 'email', contact_email) FROM public.saas_legal_settings WHERE id = 1)
  );
END $$;
REVOKE ALL ON FUNCTION public.my_billing_overview() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.my_billing_overview() TO authenticated;

-- Estado simples para qualquer membro: o aviso do topo e a tela de conta encerrada precisam dele, e o contato de suporte também
CREATE OR REPLACE FUNCTION public.my_support_contact() RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT jsonb_build_object('whatsapp', support_whatsapp, 'url', support_url, 'email', contact_email) FROM public.saas_legal_settings WHERE id = 1
$$;
REVOKE ALL ON FUNCTION public.my_support_contact() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.my_support_contact() TO authenticated;
