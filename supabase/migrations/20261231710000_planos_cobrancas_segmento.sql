-- ==============================================================================
-- F5 SYSTEM • PLANOS COMPLETOS, COBRANÇAS, AVISO/BLOQUEIO E SEGMENTO DA CONTA
--
-- Planos passam a ter preço mensal, semestral e anual e marcam os módulos direto (sem "pacote").
-- Cobranças da assinatura são geradas e baixadas à mão. Vencida: aviso; 7 dias depois: bloqueio.
-- O segmento da conta (eventos ou serviços) chega ao app junto com as permissões.
-- Idempotente. Contas sem cobrança gerada não mudam em nada.
-- ==============================================================================

ALTER TABLE public.saas_plans
  ADD COLUMN IF NOT EXISTS description text,
  ADD COLUMN IF NOT EXISTS price_semiannual numeric(12,2) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS price_annual numeric(12,2) NOT NULL DEFAULT 0;

ALTER TABLE public.saas_accounts
  ADD COLUMN IF NOT EXISTS discount_pct numeric(5,2) NOT NULL DEFAULT 0 CHECK (discount_pct >= 0 AND discount_pct <= 100),
  ADD COLUMN IF NOT EXISTS billing_start date,
  ADD COLUMN IF NOT EXISTS suspended_at timestamptz;

CREATE TABLE IF NOT EXISTS public.saas_charges (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  master_id uuid NOT NULL REFERENCES public.saas_accounts (master_id) ON DELETE CASCADE,
  due_date date NOT NULL,
  amount numeric(12,2) NOT NULL CHECK (amount > 0),
  status text NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'paid', 'canceled')),
  paid_at date,
  payment_id uuid REFERENCES public.saas_payments (id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (master_id, due_date)
);
ALTER TABLE public.saas_charges ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.saas_charges FROM anon, authenticated;

/* ───────────── Módulos: agendamento x aniversariante ───────────── */
-- "eventos" vira "aniversariantes"; agenda de festas e visitas passam para o módulo de agendamento.
-- O pacote "serviços" deixa de ser regra escondida e vira marcação explícita no plano.
UPDATE public.saas_plans SET features = jsonb_set(features, '{modules}',
    '{"financeiro": false, "projetos": false, "aniversariantes": false}'::jsonb || COALESCE(features -> 'modules', '{}'::jsonb)), package = 'completo'
  WHERE package = 'servicos';
UPDATE public.saas_plans SET features = jsonb_set(features, '{modules}',
    (features -> 'modules') - 'eventos' || jsonb_build_object('aniversariantes', features -> 'modules' -> 'eventos'))
  WHERE features -> 'modules' ? 'eventos';
UPDATE public.saas_accounts SET features = jsonb_set(features, '{modules}',
    (features -> 'modules') - 'eventos' || jsonb_build_object('aniversariantes', features -> 'modules' -> 'eventos'))
  WHERE features -> 'modules' ? 'eventos';

/* ───────────── Cobranças ───────────── */
CREATE OR REPLACE FUNCTION public.f5_saas_today() RETURNS date
LANGUAGE sql STABLE AS $$ SELECT (now() AT TIME ZONE 'America/Sao_Paulo')::date $$;

CREATE OR REPLACE FUNCTION public.f5_saas_sync_due(p_master uuid) RETURNS void
LANGUAGE sql SECURITY DEFINER SET search_path = public AS $$
  UPDATE public.saas_accounts SET next_due_date = (SELECT min(due_date) FROM public.saas_charges WHERE master_id = p_master AND status = 'open')
  WHERE master_id = p_master AND EXISTS (SELECT 1 FROM public.saas_charges WHERE master_id = p_master)
$$;

-- Completa as cobranças até 12 meses à frente (ao menos uma). Não mexe nas que já existem.
CREATE OR REPLACE FUNCTION public.f5_saas_generate_charges(p_master uuid) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  a public.saas_accounts%ROWTYPE;
  step int;
  n int := 0;
  due date;
  after_date date;
  horizon date := public.f5_saas_today() + interval '12 months';
BEGIN
  SELECT * INTO a FROM public.saas_accounts WHERE master_id = p_master;
  IF NOT FOUND OR a.billing_start IS NULL OR a.amount <= 0 OR a.status IN ('trial', 'canceled') THEN RETURN; END IF;
  step := CASE a.cycle WHEN 'annual' THEN 12 WHEN 'semiannual' THEN 6 ELSE 1 END;
  SELECT max(due_date) INTO after_date FROM public.saas_charges WHERE master_id = p_master;
  LOOP
    due := (a.billing_start + make_interval(months => n * step))::date;
    EXIT WHEN due > horizon AND EXISTS (SELECT 1 FROM public.saas_charges WHERE master_id = p_master AND status = 'open');
    IF after_date IS NULL OR due > after_date THEN
      INSERT INTO public.saas_charges (master_id, due_date, amount) VALUES (p_master, due, a.amount)
      ON CONFLICT (master_id, due_date) DO NOTHING;
    END IF;
    n := n + 1;
    EXIT WHEN n > 600;
  END LOOP;
  PERFORM public.f5_saas_sync_due(p_master);
END $$;

-- Estado da cobrança: ok, aviso (vencida ou suspensa) ou bloqueada (7 dias depois)
CREATE OR REPLACE FUNCTION public.f5_billing_state(p_master uuid) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE
  a public.saas_accounts%ROWTYPE;
  today date := public.f5_saas_today();
  overdue date;
  suspended date;
  since date;
BEGIN
  SELECT * INTO a FROM public.saas_accounts WHERE master_id = p_master;
  IF NOT FOUND THEN RETURN jsonb_build_object('state', 'ok'); END IF;
  IF a.status = 'canceled' THEN RETURN jsonb_build_object('state', 'blocked', 'reason', 'canceled'); END IF;
  SELECT min(due_date) INTO overdue FROM public.saas_charges WHERE master_id = p_master AND status = 'open' AND due_date < today;
  IF a.status = 'suspended' THEN suspended := COALESCE((a.suspended_at AT TIME ZONE 'America/Sao_Paulo')::date, today); END IF;
  since := LEAST(overdue, suspended);
  IF since IS NULL THEN RETURN jsonb_build_object('state', 'ok'); END IF;
  RETURN jsonb_build_object(
    'state', CASE WHEN today >= since + 7 THEN 'blocked' ELSE 'warning' END,
    'reason', CASE WHEN overdue IS NOT NULL THEN 'overdue' ELSE 'suspended' END,
    'due_date', overdue, 'block_on', since + 7);
END $$;

CREATE OR REPLACE FUNCTION public.f5_saas_suspended_guard() RETURNS trigger
LANGUAGE plpgsql SET search_path = public AS $$
BEGIN
  IF NEW.status = 'suspended' THEN
    IF TG_OP = 'INSERT' OR OLD.status IS DISTINCT FROM 'suspended' THEN NEW.suspended_at := now(); END IF;
  ELSE
    NEW.suspended_at := NULL;
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS saas_suspended_guard ON public.saas_accounts;
CREATE TRIGGER saas_suspended_guard BEFORE INSERT OR UPDATE OF status ON public.saas_accounts FOR EACH ROW EXECUTE FUNCTION public.f5_saas_suspended_guard();

-- Pagamento excluído: a cobrança que ele quitava volta a ficar em aberto
CREATE OR REPLACE FUNCTION public.f5_saas_reopen_charge() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  UPDATE public.saas_charges SET status = 'open', paid_at = NULL, payment_id = NULL WHERE payment_id = OLD.id;
  PERFORM public.f5_saas_sync_due(OLD.master_id);
  RETURN OLD;
END $$;
DROP TRIGGER IF EXISTS saas_reopen_charge ON public.saas_payments;
CREATE TRIGGER saas_reopen_charge BEFORE DELETE ON public.saas_payments FOR EACH ROW EXECUTE FUNCTION public.f5_saas_reopen_charge();

/* ───────────── Permissões da conta ───────────── */
CREATE OR REPLACE FUNCTION public.f5_entitlements(p_master uuid) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT COALESCE((
    SELECT jsonb_build_object(
      'modules', COALESCE(p.features -> 'modules', '{}'::jsonb) || COALESCE(a.features -> 'modules', '{}'::jsonb),
      'limits', COALESCE(p.features -> 'limits', '{}'::jsonb) || COALESCE(a.features -> 'limits', '{}'::jsonb),
      'brand_name', a.brand_name, 'brand_logo_url', a.brand_logo_url, 'plan_code', p.code,
      'segment', CASE WHEN a.niche = 'eventos' THEN 'eventos' ELSE 'servicos' END)
    FROM public.saas_accounts a LEFT JOIN public.saas_plans p ON p.id = a.plan_id
    WHERE a.master_id = p_master
  ), '{"modules": {}, "limits": {}, "segment": "eventos"}'::jsonb)
$$;

CREATE OR REPLACE FUNCTION public.my_entitlements() RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT public.f5_entitlements(public.f5_current_master_id()) || jsonb_build_object(
    'billing', public.f5_billing_state(public.f5_current_master_id()),
    'deletion_scheduled_for',
    (SELECT scheduled_for FROM public.saas_deletion_requests WHERE master_id = public.f5_current_master_id() AND status IN ('pending', 'running') LIMIT 1))
$$;

-- Conta bloqueada: o agente de IA para de responder (o que chega continua guardado)
CREATE OR REPLACE FUNCTION public.f5_agent_consume(p_master uuid, p_lead uuid) RETURNS text
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  ent jsonb := public.f5_entitlements(p_master);
  v_month date := date_trunc('month', now() AT TIME ZONE 'America/Sao_Paulo')::date;
  max_conv int := NULLIF(ent -> 'limits' ->> 'agent_conversations', '')::int;
  max_msg int := NULLIF(ent -> 'limits' ->> 'agent_messages', '')::int;
BEGIN
  IF public.f5_billing_state(p_master) ->> 'state' = 'blocked' THEN RETURN 'O acesso desta conta está bloqueado. A equipe precisa falar com o F5 System.'; END IF;
  IF ent -> 'modules' ->> 'agentes' = 'false' THEN RETURN 'O plano desta conta não inclui agentes de IA.'; END IF;
  IF max_conv IS NOT NULL OR max_msg IS NOT NULL THEN
    PERFORM pg_advisory_xact_lock(hashtext('saas-agent-' || p_master::text));
  END IF;
  -- conversa nova além do limite é recusada; as já iniciadas no mês continuam
  IF max_conv IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.saas_agent_usage WHERE master_id = p_master AND month = v_month AND lead_id = p_lead)
     AND (SELECT count(*) FROM public.saas_agent_usage WHERE master_id = p_master AND month = v_month) >= max_conv THEN
    RETURN format('Limite de %s conversas do agente neste mês atingido. A equipe precisa atender este contato.', max_conv);
  END IF;
  IF max_msg IS NOT NULL AND (SELECT COALESCE(sum(messages), 0) FROM public.saas_agent_usage WHERE master_id = p_master AND month = v_month) >= max_msg THEN
    RETURN format('Limite de %s mensagens do agente neste mês atingido. A equipe precisa atender este contato.', max_msg);
  END IF;
  INSERT INTO public.saas_agent_usage (master_id, month, lead_id, messages) VALUES (p_master, v_month, p_lead, 1)
  ON CONFLICT (master_id, month, lead_id) DO UPDATE SET messages = public.saas_agent_usage.messages + 1;
  RETURN NULL;
END $$;

/* ───────────── Central: leitura ───────────── */
CREATE OR REPLACE FUNCTION public.platform_clients() RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  PERFORM public.f5_require_platform_admin();
  -- abrir a Central completa as cobranças que entraram na janela de 12 meses
  PERFORM public.f5_saas_generate_charges(master_id) FROM public.saas_accounts WHERE billing_start IS NOT NULL;
  RETURN COALESCE((
    SELECT jsonb_agg(jsonb_build_object(
      'master_id', c.id, 'name', c.name, 'email', c.email, 'registered', a.master_id IS NOT NULL,
      'created_at', c.created_at, 'last_login_at', c.last_login_at,
      'company_name', a.company_name, 'document', a.document, 'phone', a.phone,
      'plan_id', a.plan_id, 'plan_name', p.name, 'niche', a.niche, 'status', a.status, 'cycle', a.cycle,
      'amount', a.amount, 'discount_pct', a.discount_pct, 'billing_start', a.billing_start, 'next_due_date', a.next_due_date,
      'contract_url', a.contract_url, 'seller_name', a.seller_name, 'referrer_name', a.referrer_name, 'notes', a.notes,
      'billing', public.f5_billing_state(c.id),
      'charges', (SELECT COALESCE(jsonb_agg(to_jsonb(h) ORDER BY h.due_date), '[]'::jsonb)
                  FROM public.saas_charges h WHERE h.master_id = c.id),
      'payments', (SELECT COALESCE(jsonb_agg(to_jsonb(x) ORDER BY x.paid_at DESC, x.created_at DESC), '[]'::jsonb)
                   FROM public.saas_payments x WHERE x.master_id = c.id)
    ) ORDER BY COALESCE(a.company_name, c.name))
    FROM public.collaborators c
    LEFT JOIN public.saas_accounts a ON a.master_id = c.id
    LEFT JOIN public.saas_plans p ON p.id = a.plan_id
    WHERE lower(c.role) = 'master'
      AND NOT EXISTS (SELECT 1 FROM public.platform_admins pa WHERE pa.collaborator_id = c.id)
  ), '[]'::jsonb);
END $$;

/* ───────────── Central: escrita ───────────── */
CREATE OR REPLACE FUNCTION public.platform_save_plan(p jsonb) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_id uuid := NULLIF(p ->> 'id', '')::uuid;
  v_name text := btrim(COALESCE(p ->> 'name', ''));
BEGIN
  PERFORM public.f5_require_platform_admin();
  IF v_name = '' THEN RAISE EXCEPTION 'Informe o nome do plano.'; END IF;
  IF v_id IS NULL THEN
    INSERT INTO public.saas_plans (code, name, package) VALUES ('plano-' || substr(gen_random_uuid()::text, 1, 8), v_name, 'completo')
    RETURNING id INTO v_id;
  END IF;
  UPDATE public.saas_plans SET
    name = v_name,
    description = CASE WHEN p ? 'description' THEN NULLIF(btrim(p ->> 'description'), '') ELSE description END,
    price_monthly = COALESCE(NULLIF(p ->> 'price_monthly', '')::numeric, price_monthly),
    price_semiannual = COALESCE(NULLIF(p ->> 'price_semiannual', '')::numeric, price_semiannual),
    price_annual = COALESCE(NULLIF(p ->> 'price_annual', '')::numeric, price_annual),
    white_label = COALESCE((p ->> 'white_label')::boolean, white_label),
    active = COALESCE((p ->> 'active')::boolean, active),
    features = COALESCE(p -> 'features', features),
    updated_at = now()
  WHERE id = v_id;
  RETURN v_id;
END $$;

CREATE OR REPLACE FUNCTION public.platform_save_client(p_master_id uuid, p jsonb) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  old public.saas_accounts%ROWTYPE;
  cur public.saas_accounts%ROWTYPE;
BEGIN
  PERFORM public.f5_require_platform_admin();
  IF NOT EXISTS (SELECT 1 FROM public.collaborators WHERE id = p_master_id AND lower(role) = 'master') THEN
    RAISE EXCEPTION 'Conta não encontrada.';
  END IF;
  SELECT * INTO old FROM public.saas_accounts WHERE master_id = p_master_id;

  INSERT INTO public.saas_accounts AS a (
    master_id, company_name, document, phone, plan_id, niche, status, cycle, amount, discount_pct, billing_start,
    contract_url, seller_name, referrer_name, notes
  ) VALUES (
    p_master_id, NULLIF(btrim(p ->> 'company_name'), ''), NULLIF(btrim(p ->> 'document'), ''), NULLIF(btrim(p ->> 'phone'), ''),
    NULLIF(p ->> 'plan_id', '')::uuid, COALESCE(NULLIF(p ->> 'niche', ''), 'eventos'), COALESCE(NULLIF(p ->> 'status', ''), 'active'),
    COALESCE(NULLIF(p ->> 'cycle', ''), 'monthly'), COALESCE(NULLIF(p ->> 'amount', '')::numeric, 0),
    COALESCE(NULLIF(p ->> 'discount_pct', '')::numeric, 0), NULLIF(p ->> 'billing_start', '')::date,
    NULLIF(btrim(p ->> 'contract_url'), ''), NULLIF(btrim(p ->> 'seller_name'), ''), NULLIF(btrim(p ->> 'referrer_name'), ''), NULLIF(btrim(p ->> 'notes'), '')
  )
  ON CONFLICT (master_id) DO UPDATE SET
    company_name = EXCLUDED.company_name, document = EXCLUDED.document, phone = EXCLUDED.phone, plan_id = EXCLUDED.plan_id,
    niche = EXCLUDED.niche, status = EXCLUDED.status, cycle = EXCLUDED.cycle, amount = EXCLUDED.amount,
    discount_pct = EXCLUDED.discount_pct, billing_start = EXCLUDED.billing_start, contract_url = EXCLUDED.contract_url,
    seller_name = EXCLUDED.seller_name, referrer_name = EXCLUDED.referrer_name, notes = EXCLUDED.notes, updated_at = now()
  RETURNING * INTO cur;

  -- mudou a regra da cobrança: refaz as que ainda não venceram (pagas e vencidas ficam)
  IF (old.cycle, old.amount, old.billing_start, old.status) IS DISTINCT FROM (cur.cycle, cur.amount, cur.billing_start, cur.status) THEN
    DELETE FROM public.saas_charges WHERE master_id = p_master_id AND status = 'open' AND due_date >= public.f5_saas_today();
    PERFORM public.f5_saas_generate_charges(p_master_id);
  END IF;
END $$;

CREATE OR REPLACE FUNCTION public.platform_pay_charge(p_charge_id uuid, p jsonb) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  h public.saas_charges%ROWTYPE;
  v_paid date := COALESCE(NULLIF(p ->> 'paid_at', '')::date, public.f5_saas_today());
  v_payment uuid;
BEGIN
  PERFORM public.f5_require_platform_admin();
  SELECT * INTO h FROM public.saas_charges WHERE id = p_charge_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Cobrança não encontrada.'; END IF;
  IF h.status <> 'open' THEN RAISE EXCEPTION 'Esta cobrança não está em aberto.'; END IF;
  INSERT INTO public.saas_payments (master_id, amount, paid_at, method, notes, created_by)
  VALUES (h.master_id, COALESCE(NULLIF(p ->> 'amount', '')::numeric, h.amount), v_paid, COALESCE(NULLIF(p ->> 'method', ''), 'pix'),
    COALESCE(NULLIF(btrim(p ->> 'notes'), ''), 'Cobrança de ' || to_char(h.due_date, 'DD/MM/YYYY')), auth.jwt() ->> 'email')
  RETURNING id INTO v_payment;
  UPDATE public.saas_charges SET status = 'paid', paid_at = v_paid, payment_id = v_payment WHERE id = h.id;
  PERFORM public.f5_saas_sync_due(h.master_id);
  PERFORM public.f5_saas_generate_charges(h.master_id);
END $$;

-- Vencimento, valor ou cancelamento de uma cobrança em aberto
CREATE OR REPLACE FUNCTION public.platform_update_charge(p_charge_id uuid, p jsonb) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  h public.saas_charges%ROWTYPE;
BEGIN
  PERFORM public.f5_require_platform_admin();
  SELECT * INTO h FROM public.saas_charges WHERE id = p_charge_id AND status <> 'paid' FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Só dá para alterar cobrança não paga.'; END IF;
  IF EXISTS (SELECT 1 FROM public.saas_charges WHERE master_id = h.master_id AND id <> h.id AND due_date = NULLIF(p ->> 'due_date', '')::date) THEN
    RAISE EXCEPTION 'Já existe uma cobrança nesta data.';
  END IF;
  UPDATE public.saas_charges SET
    due_date = COALESCE(NULLIF(p ->> 'due_date', '')::date, due_date),
    amount = COALESCE(NULLIF(p ->> 'amount', '')::numeric, amount),
    status = COALESCE(NULLIF(p ->> 'status', ''), status)
  WHERE id = h.id;
  PERFORM public.f5_saas_sync_due(h.master_id);
END $$;

REVOKE ALL ON FUNCTION public.f5_saas_today(), public.f5_saas_sync_due(uuid), public.f5_saas_generate_charges(uuid), public.f5_billing_state(uuid),
  public.f5_saas_suspended_guard(), public.f5_saas_reopen_charge(), public.f5_entitlements(uuid), public.f5_agent_consume(uuid, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.f5_agent_consume(uuid, uuid) TO service_role;
REVOKE ALL ON FUNCTION public.my_entitlements(), public.platform_clients(), public.platform_save_plan(jsonb), public.platform_save_client(uuid, jsonb),
  public.platform_pay_charge(uuid, jsonb), public.platform_update_charge(uuid, jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.my_entitlements(), public.platform_clients(), public.platform_save_plan(jsonb), public.platform_save_client(uuid, jsonb),
  public.platform_pay_charge(uuid, jsonb), public.platform_update_charge(uuid, jsonb) TO authenticated;

/* ───────────── Exclusão de conta: cobranças ficam, como os pagamentos ───────────── */
CREATE OR REPLACE FUNCTION public.f5_account_filter(p_table text, p_master uuid, p_alias text DEFAULT 't', p_depth int DEFAULT 0) RETURNS text
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE
  skip text[] := ARRAY['saas_plans','saas_payments','saas_charges','saas_accounts','saas_deletion_requests','saas_legal_settings','saas_expenses','saas_entries','saas_status_history',
    'platform_admins','platform_usage_snapshots','system_changelog','system_feature_flags','system_goals','system_broadcast_announcements','f5_tick_lock'];
  has_master boolean; has_venue boolean; parts text[] := '{}'; fk record; sub text;
BEGIN
  IF p_table = ANY(skip) OR p_depth > 5 THEN RETURN NULL; END IF;
  IF p_table IN ('whatsapp_webhook_logs', 'whatsapp_inbox') THEN
    RETURN format('%I.instance_token IN (SELECT s.whatsapp_instance_id FROM public.sources s WHERE s.master_id::text = %L AND s.whatsapp_instance_id IS NOT NULL)', p_alias, p_master::text);
  END IF;
  -- tabelas ligadas só por id (sem chave estrangeira): senhas, horas, cópias de segurança e lixeira de arquivos
  IF p_table IN ('collaborator_secrets', 'collaborator_time_logs') THEN
    RETURN format('%I.collaborator_id IN (SELECT c.id FROM public.collaborators c WHERE c.master_id::text = %L OR c.id::text = %L)', p_alias, p_master::text, p_master::text);
  ELSIF p_table IN ('bkp_auditoria_etapas', 'bkp_contatos_leads') THEN
    RETURN format('%I.lead_id IN (SELECT l.id FROM public.leads l WHERE l.master_id::text = %L)', p_alias, p_master::text);
  ELSIF p_table = 'password_reset_codes' THEN
    RETURN format('lower(%I.email) IN (SELECT lower(c.email) FROM public.collaborators c WHERE c.master_id::text = %L OR c.id::text = %L)', p_alias, p_master::text, p_master::text);
  ELSIF p_table = 'lead_merge_backup' THEN
    RETURN format('%I.id IN (SELECT l.id FROM public.leads l WHERE l.master_id::text = %L)', p_alias, p_master::text);
  ELSIF p_table = 'lead_merge_links' THEN
    RETURN format('(%I.filho IN (SELECT l.id FROM public.leads l WHERE l.master_id::text = %L) OR %I.principal IN (SELECT l.id FROM public.leads l WHERE l.master_id::text = %L))', p_alias, p_master::text, p_alias, p_master::text);
  ELSIF p_table = 'bkp_planilha_agenda' THEN
    RETURN format('%I.id IN (SELECT x.id FROM public.appointments x WHERE %s)', p_alias, public.f5_account_filter('appointments', p_master, 'x', p_depth + 1));
  ELSIF p_table = 'bkp_tarefas_acentos' THEN
    RETURN format('%I.id IN (SELECT x.id FROM public.admin_tasks x WHERE %s)', p_alias, public.f5_account_filter('admin_tasks', p_master, 'x', p_depth + 1));
  ELSIF p_table = 'ot_file_trash' THEN
    RETURN format('%I.workspace_id IN (SELECT x.id FROM public.ot_workspaces x WHERE %s)', p_alias, public.f5_account_filter('ot_workspaces', p_master, 'x', p_depth + 1));
  END IF;
  SELECT bool_or(column_name = 'master_id'), bool_or(column_name = 'venue_id') INTO has_master, has_venue
    FROM information_schema.columns WHERE table_schema = 'public' AND table_name = p_table;
  IF has_master THEN parts := parts || format('%I.master_id::text = %L', p_alias, p_master::text); END IF;
  IF has_venue THEN parts := parts || format('%I.venue_id::text IN (SELECT v.id::text FROM public.venues v WHERE v.master_id::text = %L)', p_alias, p_master::text); END IF;
  IF array_length(parts, 1) > 0 THEN RETURN '(' || array_to_string(parts, ' OR ') || ')'; END IF;
  -- a linha é da conta se qualquer uma das tabelas a que ela se liga for da conta
  FOR fk IN
    SELECT a.attname AS col, pc.relname AS parent, pa.attname AS pcol
    FROM pg_constraint c
    JOIN pg_class cc ON cc.oid = c.conrelid AND cc.relnamespace = 'public'::regnamespace AND cc.relname = p_table
    JOIN pg_class pc ON pc.oid = c.confrelid AND pc.relnamespace = 'public'::regnamespace
    JOIN pg_attribute a ON a.attrelid = c.conrelid AND a.attnum = c.conkey[1]
    JOIN pg_attribute pa ON pa.attrelid = c.confrelid AND pa.attnum = c.confkey[1]
    WHERE c.contype = 'f' AND array_length(c.conkey, 1) = 1 AND pc.relname <> p_table
    ORDER BY a.attname
  LOOP
    sub := public.f5_account_filter(fk.parent, p_master, 'p' || (p_depth + 1), p_depth + 1);
    IF sub IS NOT NULL THEN
      parts := parts || format('%I.%I IN (SELECT %I.%I FROM public.%I %I WHERE %s)', p_alias, fk.col, 'p' || (p_depth + 1), fk.pcol, fk.parent, 'p' || (p_depth + 1), sub);
    END IF;
  END LOOP;
  IF array_length(parts, 1) > 0 THEN RETURN '(' || array_to_string(parts, ' OR ') || ')'; END IF;
  RETURN NULL;
END $$;

NOTIFY pgrst, 'reload schema';
