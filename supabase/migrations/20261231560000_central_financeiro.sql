-- ==============================================================================
-- F5 SYSTEM • FINANCEIRO DA CENTRAL (DRE mensal da própria F5) e erros de mensagem por dia
--
-- Custo fixo = modelo (saas_expenses) que gera um lançamento por mês em saas_entries. Editar pergunta se vale
-- só para o mês ou para os próximos; meses anteriores e lançamentos pagos não mudam sozinhos.
-- Custo variável e receita avulsa são lançamentos sem modelo. Mensalidades vêm de saas_payments.
-- Dados da própria F5, não de clientes: por isso não há master_id. Só a Central lê e grava, por função.
-- ==============================================================================

CREATE TABLE IF NOT EXISTS public.saas_expenses (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL,
  category text NOT NULL DEFAULT 'Outros',
  account_label text,
  amount numeric(12,2) CHECK (amount IS NULL OR amount >= 0),
  currency text NOT NULL DEFAULT 'BRL' CHECK (currency IN ('BRL', 'USD')),
  approx_brl numeric(12,2) CHECK (approx_brl IS NULL OR approx_brl >= 0), -- só para conta em dólar
  frequency text NOT NULL DEFAULT 'monthly' CHECK (frequency IN ('monthly', 'annual')),
  due_day int CHECK (due_day BETWEEN 1 AND 31),
  due_month int CHECK (due_month BETWEEN 1 AND 12),
  payment_method text,
  notes text,
  start_month date NOT NULL,
  end_month date,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.saas_entries (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  month date NOT NULL,
  direction text NOT NULL CHECK (direction IN ('in', 'out')),
  kind text NOT NULL CHECK (kind IN ('fixed', 'variable')),
  expense_id uuid REFERENCES public.saas_expenses (id) ON DELETE SET NULL,
  name text NOT NULL,
  category text NOT NULL DEFAULT 'Outros',
  account_label text,
  amount numeric(12,2) CHECK (amount IS NULL OR amount >= 0),
  currency text NOT NULL DEFAULT 'BRL' CHECK (currency IN ('BRL', 'USD')),
  approx_brl numeric(12,2) CHECK (approx_brl IS NULL OR approx_brl >= 0), -- só para conta em dólar
  due_date date,
  paid_at date,
  paid_brl numeric(12,2) CHECK (paid_brl IS NULL OR paid_brl >= 0),
  payment_method text,
  notes text,
  removed boolean NOT NULL DEFAULT false,
  created_by text,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (expense_id, month)
);
CREATE INDEX IF NOT EXISTS saas_entries_month_idx ON public.saas_entries (month);

-- Histórico da situação de cada cliente (para saber quem cancelou e quem voltou, e quando)
CREATE TABLE IF NOT EXISTS public.saas_status_history (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  master_id uuid NOT NULL REFERENCES public.saas_accounts (master_id) ON DELETE CASCADE,
  from_status text,
  to_status text NOT NULL,
  changed_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.saas_expenses ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.saas_entries ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.saas_status_history ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.saas_expenses, public.saas_entries, public.saas_status_history FROM anon, authenticated;

CREATE OR REPLACE FUNCTION public.f5_saas_status_log() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF TG_OP = 'INSERT' OR NEW.status IS DISTINCT FROM OLD.status THEN
    INSERT INTO public.saas_status_history (master_id, from_status, to_status)
    VALUES (NEW.master_id, CASE WHEN TG_OP = 'UPDATE' THEN OLD.status END, NEW.status);
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS saas_accounts_status_log ON public.saas_accounts;
CREATE TRIGGER saas_accounts_status_log AFTER INSERT OR UPDATE OF status ON public.saas_accounts
  FOR EACH ROW EXECUTE FUNCTION public.f5_saas_status_log();

-- Ferramentas em uso hoje, como custos fixos. Só na primeira vez; valor não informado fica em branco.
INSERT INTO public.saas_expenses (name, category, amount, currency, frequency, notes, start_month)
SELECT v.name, v.category, v.amount, v.currency, v.frequency, v.notes, date_trunc('month', now() AT TIME ZONE 'America/Sao_Paulo')::date
FROM (VALUES
  ('Claude Code (conta 1)', 'Inteligência artificial', 20::numeric, 'USD', 'monthly', 'Plano de US$ 20'),
  ('Claude Code (conta 2)', 'Inteligência artificial', 20, 'USD', 'monthly', 'Plano de US$ 20'),
  ('OpenBot (agentes de atendimento)', 'Inteligência artificial', NULL, 'BRL', 'monthly', NULL),
  ('Supabase (banco de dados)', 'Infraestrutura', NULL, 'USD', 'monthly', 'Produção no plano Pro'),
  ('Vercel (hospedagem)', 'Infraestrutura', NULL, 'USD', 'monthly', 'Conferir o plano na fatura'),
  ('Cloudflare R2 (arquivos)', 'Infraestrutura', NULL, 'USD', 'monthly', 'Cobrança por consumo'),
  ('UAZAPI (WhatsApp)', 'Comunicação', NULL, 'BRL', 'monthly', NULL),
  ('Resend (e-mails)', 'Comunicação', NULL, 'USD', 'monthly', NULL),
  ('Domínio sistemaf5.com.br', 'Domínio', NULL, 'BRL', 'annual', 'Ajustar o mês da renovação')
) AS v(name, category, amount, currency, frequency, notes)
WHERE NOT EXISTS (SELECT 1 FROM public.saas_expenses);

/* ───────────── Apoio ───────────── */
-- Clientes de verdade: sem a nossa gestão, contas de teste e demonstração
CREATE OR REPLACE FUNCTION public.f5_saas_real_accounts() RETURNS SETOF public.saas_accounts
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT a.* FROM public.saas_accounts a
  JOIN public.collaborators c ON c.id = a.master_id
  WHERE NOT COALESCE(c.is_dev, false) AND c.email NOT ILIKE '%.f5system.local'
    AND NOT EXISTS (SELECT 1 FROM public.platform_admins p WHERE p.collaborator_id = c.id)
$$;

CREATE OR REPLACE FUNCTION public.f5_due_date(p_month date, p_day int) RETURNS date
LANGUAGE sql IMMUTABLE AS $$
  SELECT CASE WHEN p_day IS NULL THEN NULL
    ELSE p_month + LEAST(p_day, EXTRACT(DAY FROM (p_month + interval '1 month - 1 day'))::int) - 1 END
$$;

-- Cria os lançamentos fixos que faltam até o mês pedido (o que já existe não é tocado)
CREATE OR REPLACE FUNCTION public.f5_finance_ensure(p_upto date) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  upto date := LEAST(date_trunc('month', p_upto)::date, (date_trunc('month', now()) + interval '24 months')::date);
BEGIN
  INSERT INTO public.saas_entries (month, direction, kind, expense_id, name, category, account_label, amount, currency, approx_brl, due_date, payment_method, notes)
  SELECT m.month, 'out', 'fixed', e.id, e.name, e.category, e.account_label, e.amount, e.currency, e.approx_brl,
         public.f5_due_date(m.month, e.due_day), e.payment_method, e.notes
  FROM public.saas_expenses e
  CROSS JOIN LATERAL (
    SELECT g::date AS month FROM generate_series(e.start_month::timestamp, LEAST(COALESCE(e.end_month, upto), upto)::timestamp, interval '1 month') g
  ) m
  WHERE e.frequency = 'monthly' OR EXTRACT(MONTH FROM m.month) = COALESCE(e.due_month, EXTRACT(MONTH FROM e.start_month))
  ON CONFLICT (expense_id, month) DO NOTHING;
END $$;

/* ───────────── Leitura ───────────── */
CREATE OR REPLACE FUNCTION public.platform_finance_month(p_month date) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_month date := date_trunc('month', p_month)::date;
  out jsonb;
BEGIN
  PERFORM public.f5_require_platform_admin();
  PERFORM public.f5_finance_ensure(v_month);
  SELECT jsonb_build_object(
    'entries', (SELECT COALESCE(jsonb_agg(to_jsonb(e) || jsonb_build_object('frequency', x.frequency) ORDER BY e.due_date NULLS LAST, e.category, e.name), '[]'::jsonb)
                FROM public.saas_entries e LEFT JOIN public.saas_expenses x ON x.id = e.expense_id
                WHERE e.month = v_month AND NOT e.removed),
    'received', (SELECT COALESCE(jsonb_agg(jsonb_build_object('id', p.id, 'name', COALESCE(r.company_name, c.name), 'amount', p.amount, 'date', p.paid_at) ORDER BY p.paid_at), '[]'::jsonb)
                 FROM public.saas_payments p
                 JOIN public.f5_saas_real_accounts() r ON r.master_id = p.master_id
                 JOIN public.collaborators c ON c.id = r.master_id
                 WHERE date_trunc('month', p.paid_at)::date = v_month),
    'expected', (SELECT COALESCE(jsonb_agg(jsonb_build_object('id', r.master_id, 'name', COALESCE(r.company_name, c.name), 'amount', r.amount, 'date', r.next_due_date) ORDER BY r.next_due_date), '[]'::jsonb)
                 FROM public.f5_saas_real_accounts() r JOIN public.collaborators c ON c.id = r.master_id
                 WHERE r.status IN ('active', 'overdue') AND r.amount > 0 AND date_trunc('month', r.next_due_date)::date = v_month)
  ) INTO out;
  RETURN out;
END $$;

-- DRE: uma linha por mês, grupo e categoria, com o previsto e o realizado em reais
CREATE OR REPLACE FUNCTION public.platform_finance_year(p_year int) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  first_day date := make_date(p_year, 1, 1);
  out jsonb;
BEGIN
  PERFORM public.f5_require_platform_admin();
  PERFORM public.f5_finance_ensure(make_date(p_year, 12, 1));
  WITH lines AS (
    SELECT month, CASE WHEN direction = 'in' THEN 'income' ELSE kind END AS grp, category,
           CASE WHEN paid_at IS NOT NULL THEN paid_brl
                ELSE COALESCE(CASE WHEN currency = 'USD' THEN approx_brl ELSE amount END, 0) END AS planned,
           CASE WHEN paid_at IS NOT NULL THEN paid_brl ELSE 0 END AS done
    FROM public.saas_entries WHERE NOT removed AND month BETWEEN first_day AND make_date(p_year, 12, 1)
    UNION ALL
    SELECT date_trunc('month', p.paid_at)::date, 'income', 'Mensalidades', p.amount, p.amount
    FROM public.saas_payments p JOIN public.f5_saas_real_accounts() r ON r.master_id = p.master_id
    WHERE p.paid_at >= first_day AND p.paid_at < first_day + interval '1 year'
    UNION ALL
    SELECT date_trunc('month', r.next_due_date)::date, 'income', 'Mensalidades', r.amount, 0
    FROM public.f5_saas_real_accounts() r
    WHERE r.status IN ('active', 'overdue') AND r.amount > 0 AND r.next_due_date >= first_day AND r.next_due_date < first_day + interval '1 year'
  )
  SELECT COALESCE(jsonb_agg(x), '[]'::jsonb) INTO out FROM (
    SELECT EXTRACT(MONTH FROM month)::int AS month, grp AS "group", category,
           COALESCE(sum(planned), 0) AS planned, COALESCE(sum(done), 0) AS done
    FROM lines GROUP BY 1, 2, 3
  ) x;
  RETURN out;
END $$;

-- Resumo da Visão geral: 12 meses realizados e situação dos clientes
CREATE OR REPLACE FUNCTION public.platform_finance() RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE
  today date := (now() AT TIME ZONE 'America/Sao_Paulo')::date;
  out jsonb;
BEGIN
  PERFORM public.f5_require_platform_admin();
  WITH real AS (
    SELECT r.*, c.created_at AS joined_at FROM public.f5_saas_real_accounts() r -- entrou quando a conta foi criada
    JOIN public.collaborators c ON c.id = r.master_id
  ),
  months AS (
    SELECT (date_trunc('month', today) - make_interval(months => n))::date AS month FROM generate_series(0, 11) n
  ),
  cash AS (
    SELECT date_trunc('month', p.paid_at)::date AS month, p.amount AS income, 0::numeric AS expense
    FROM public.saas_payments p JOIN real r ON r.master_id = p.master_id
    UNION ALL
    SELECT month, CASE WHEN direction = 'in' THEN paid_brl ELSE 0 END, CASE WHEN direction = 'out' THEN paid_brl ELSE 0 END
    FROM public.saas_entries WHERE paid_at IS NOT NULL AND NOT removed
  ),
  totals AS (SELECT month, sum(income) AS income, sum(expense) AS expense FROM cash GROUP BY 1),
  joined AS (SELECT date_trunc('month', joined_at AT TIME ZONE 'America/Sao_Paulo')::date AS month, count(*) AS v FROM real GROUP BY 1),
  moves AS (
    SELECT date_trunc('month', h.changed_at AT TIME ZONE 'America/Sao_Paulo')::date AS month,
           count(*) FILTER (WHERE h.to_status = 'canceled') AS canceled,
           count(*) FILTER (WHERE h.from_status = 'canceled' AND h.to_status <> 'canceled') AS reactivated
    FROM public.saas_status_history h JOIN real r ON r.master_id = h.master_id GROUP BY 1
  )
  SELECT jsonb_build_object(
    'clients', (SELECT jsonb_build_object(
        'total', count(*) FILTER (WHERE status <> 'canceled'),
        'active', count(*) FILTER (WHERE status = 'active'),
        'trial', count(*) FILTER (WHERE status = 'trial'),
        'overdue', count(*) FILTER (WHERE status <> 'canceled' AND (status = 'overdue' OR next_due_date < today)),
        'suspended', count(*) FILTER (WHERE status = 'suspended'),
        'canceled', count(*) FILTER (WHERE status = 'canceled'),
        'mrr', COALESCE(sum(amount / CASE cycle WHEN 'annual' THEN 12 WHEN 'semiannual' THEN 6 ELSE 1 END)
                        FILTER (WHERE status IN ('active', 'overdue')), 0)
      ) FROM real),
    'months', (SELECT jsonb_agg(jsonb_build_object(
        'month', m.month, 'income', COALESCE(t.income, 0), 'expense', COALESCE(t.expense, 0), 'new_clients', COALESCE(j.v, 0),
        'canceled', COALESCE(mv.canceled, 0), 'reactivated', COALESCE(mv.reactivated, 0)) ORDER BY m.month)
      FROM months m
      LEFT JOIN totals t ON t.month = m.month
      LEFT JOIN joined j ON j.month = m.month
      LEFT JOIN moves mv ON mv.month = m.month),
    'balance_total', COALESCE((SELECT sum(income - expense) FROM totals), 0)
  ) INTO out;
  RETURN out;
END $$;

/* ───────────── Escrita ───────────── */
-- p_scope: 'month' (só este lançamento) ou 'future' (também o modelo e os próximos meses não pagos)
CREATE OR REPLACE FUNCTION public.platform_save_entry(p jsonb, p_scope text DEFAULT 'month') RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_id uuid := NULLIF(p ->> 'id', '')::uuid;
  v_name text := btrim(COALESCE(p ->> 'name', ''));
  v_category text := COALESCE(NULLIF(p ->> 'category', ''), 'Outros');
  v_account text := NULLIF(btrim(p ->> 'account_label'), '');
  v_amount numeric := NULLIF(p ->> 'amount', '')::numeric;
  v_currency text := COALESCE(NULLIF(p ->> 'currency', ''), 'BRL');
  v_approx numeric := CASE WHEN p ->> 'currency' = 'USD' THEN NULLIF(p ->> 'approx_brl', '')::numeric END;
  v_day int := NULLIF(p ->> 'due_day', '')::int;
  v_method text := NULLIF(btrim(p ->> 'payment_method'), '');
  v_notes text := NULLIF(btrim(p ->> 'notes'), '');
  v_month date := date_trunc('month', (p ->> 'month')::date)::date;
  e public.saas_entries;
  v_template uuid;
BEGIN
  PERFORM public.f5_require_platform_admin();
  IF v_name = '' THEN RAISE EXCEPTION 'Informe o nome.'; END IF;
  IF v_day IS NOT NULL AND v_day NOT BETWEEN 1 AND 31 THEN RAISE EXCEPTION 'O dia do vencimento vai de 1 a 31.'; END IF;

  IF v_id IS NULL THEN
    IF p ->> 'direction' = 'out' AND p ->> 'kind' = 'fixed' THEN
      INSERT INTO public.saas_expenses (name, category, account_label, amount, currency, approx_brl, frequency, due_day, due_month, payment_method, notes, start_month)
      VALUES (v_name, v_category, v_account, v_amount, v_currency, v_approx, COALESCE(NULLIF(p ->> 'frequency', ''), 'monthly'), v_day,
              EXTRACT(MONTH FROM v_month), v_method, v_notes, v_month);
      PERFORM public.f5_finance_ensure(v_month);
    ELSE
      INSERT INTO public.saas_entries (month, direction, kind, name, category, account_label, amount, currency, approx_brl, due_date, payment_method, notes, created_by)
      VALUES (v_month, p ->> 'direction', 'variable', v_name, v_category, v_account, v_amount, v_currency, v_approx,
              public.f5_due_date(v_month, v_day), v_method, v_notes, auth.jwt() ->> 'email');
    END IF;
    RETURN;
  END IF;

  UPDATE public.saas_entries SET
    name = v_name, category = v_category, account_label = v_account, amount = v_amount, currency = v_currency, approx_brl = v_approx,
    due_date = public.f5_due_date(month, v_day), payment_method = v_method, notes = v_notes
  WHERE id = v_id RETURNING * INTO e;
  IF e.id IS NULL THEN RAISE EXCEPTION 'Lançamento não encontrado.'; END IF;

  v_template := e.expense_id;
  IF p_scope = 'future' AND v_template IS NOT NULL THEN
    UPDATE public.saas_expenses SET name = v_name, category = v_category, account_label = v_account, amount = v_amount, currency = v_currency,
      approx_brl = v_approx, due_day = v_day, payment_method = v_method, notes = v_notes, updated_at = now()
    WHERE id = v_template;
    UPDATE public.saas_entries SET name = v_name, category = v_category, account_label = v_account, amount = v_amount, currency = v_currency,
      approx_brl = v_approx, due_date = public.f5_due_date(month, v_day), payment_method = v_method, notes = v_notes
    WHERE expense_id = v_template AND month > e.month AND paid_at IS NULL AND NOT removed;
  END IF;
END $$;

-- Marca como pago/recebido; sem data, desfaz
CREATE OR REPLACE FUNCTION public.platform_pay_entry(p_id uuid, p jsonb) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_date date := NULLIF(p ->> 'paid_at', '')::date;
  v_value numeric := NULLIF(p ->> 'paid_brl', '')::numeric;
BEGIN
  PERFORM public.f5_require_platform_admin();
  IF v_date IS NOT NULL AND COALESCE(v_value, 0) <= 0 THEN RAISE EXCEPTION 'Informe o valor em reais.'; END IF;
  UPDATE public.saas_entries SET paid_at = v_date, paid_brl = CASE WHEN v_date IS NULL THEN NULL ELSE v_value END WHERE id = p_id;
END $$;

CREATE OR REPLACE FUNCTION public.platform_delete_entry(p_id uuid, p_scope text DEFAULT 'month') RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  e public.saas_entries;
BEGIN
  PERFORM public.f5_require_platform_admin();
  SELECT * INTO e FROM public.saas_entries WHERE id = p_id;
  IF e.id IS NULL THEN RETURN; END IF;
  IF e.expense_id IS NULL THEN
    DELETE FROM public.saas_entries WHERE id = p_id;
  ELSIF p_scope = 'future' THEN
    -- encerra o custo a partir deste mês; o que já foi pago continua no histórico
    UPDATE public.saas_expenses SET end_month = (e.month - interval '1 month')::date, updated_at = now() WHERE id = e.expense_id;
    UPDATE public.saas_entries SET removed = true WHERE expense_id = e.expense_id AND month >= e.month AND paid_at IS NULL;
  ELSE
    UPDATE public.saas_entries SET removed = true WHERE id = p_id;
  END IF;
END $$;

/* ───────────── Erros de mensagem por dia ───────────── */
CREATE INDEX IF NOT EXISTS idx_lead_activities_contact_errors
  ON public.lead_activities ("timestamp")
  WHERE type = 'contact' AND (status IN ('failed', 'error') OR COALESCE(error_message, '') <> '');

CREATE OR REPLACE FUNCTION public.platform_message_errors(p_days int DEFAULT 30) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE
  d int := LEAST(GREATEST(COALESCE(p_days, 30), 7), 90);
  since date := (now() AT TIME ZONE 'America/Sao_Paulo')::date - (d - 1);
  out jsonb;
BEGIN
  PERFORM public.f5_require_platform_admin();
  WITH days AS (SELECT generate_series(since, since + (d - 1), interval '1 day')::date AS day),
  send AS (
    SELECT (a."timestamp" AT TIME ZONE 'America/Sao_Paulo')::date AS day, count(*) n FROM public.lead_activities a
    WHERE a.type = 'contact' AND (a.status IN ('failed', 'error') OR COALESCE(a.error_message, '') <> '') AND a."timestamp" >= since
    GROUP BY 1
  ),
  inbox AS (
    SELECT (created_at AT TIME ZONE 'America/Sao_Paulo')::date AS day, count(*) n FROM public.whatsapp_inbox
    WHERE error IS NOT NULL AND created_at >= since GROUP BY 1
  )
  SELECT jsonb_agg(jsonb_build_object('day', days.day, 'send', COALESCE(send.n, 0), 'inbox', COALESCE(inbox.n, 0)) ORDER BY days.day)
  INTO out
  FROM days LEFT JOIN send ON send.day = days.day LEFT JOIN inbox ON inbox.day = days.day;
  RETURN out;
END $$;

DO $$
DECLARE f text;
BEGIN
  FOREACH f IN ARRAY ARRAY[
    'public.platform_finance()', 'public.platform_finance_month(date)', 'public.platform_finance_year(int)',
    'public.platform_save_entry(jsonb, text)', 'public.platform_pay_entry(uuid, jsonb)', 'public.platform_delete_entry(uuid, text)',
    'public.platform_message_errors(int)'
  ] LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC, anon', f);
    EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO authenticated', f);
  END LOOP;
  -- apoio interno: ninguém chama direto
  REVOKE ALL ON FUNCTION public.f5_saas_status_log(), public.f5_saas_real_accounts(), public.f5_finance_ensure(date) FROM PUBLIC, anon, authenticated;
END $$;

NOTIFY pgrst, 'reload schema';
