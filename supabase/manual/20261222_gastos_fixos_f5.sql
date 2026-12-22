-- Gastos fixos da F5 em reais (dólar a R$ 5,77), cadastrados como modelos em saas_expenses.
-- Regra do banco: o modelo gera os lançamentos de todos os meses seguintes (f5_finance_ensure); mudar "deste mês em diante"
-- (platform_save_entry com escopo future) altera só os meses ainda não pagos; o passado fica como está.
-- Idempotente: pode rodar de novo. Total mensal: R$ 825,44.
-- Não sobrescreve o que a pessoa já preencheu na tela (e-mail/conta, forma de pagamento, observações, dia, nome e valor já em reais).
DO $$
DECLARE
  m date := date_trunc('month', now() AT TIME ZONE 'America/Sao_Paulo')::date;
  r record;
  eid uuid;
BEGIN
  FOR r IN SELECT * FROM (VALUES
    ('Vercel (hospedagem)',            'Vercel Pro',                              'Infraestrutura',          115.40::numeric, 'Plano Pro, US$ 20 (dólar a R$ 5,77)', NULL::text),
    ('Supabase (banco de dados)',      'Supabase Pro',                            'Infraestrutura',          144.25,          'Plano Pro de produção, US$ 25 (dólar a R$ 5,77)', NULL),
    ('Claude Code (conta 1)',          'Claude (conta contato@)',                 'Inteligência artificial', 115.40,          'Assinatura de US$ 20 (dólar a R$ 5,77). Também roda os agentes.', 'contato@'),
    ('Claude Code (conta 2)',          'Claude (conta Bonomo Festas)',            'Inteligência artificial', 115.40,          'Assinatura de US$ 20 (dólar a R$ 5,77)', 'Bonomo Festas'),
    ('Hostinger VPS KVM 4 (agentes de IA)', 'Hostinger VPS KVM 4 (agentes de IA)', 'Infraestrutura',        196.99,          'Servidor onde as IAs ficam hospedadas 24 horas', NULL),
    ('UAZAPI (WhatsApp)',              'Orkesio (WhatsApp, 100 números)',         'Comunicação',             138.00,          'Plano de 100 números; ligação e gravação incluídas', NULL)
  ) AS v(old_name, new_name, category, amount, notes, account)
  LOOP
    SELECT id INTO eid FROM public.saas_expenses
    WHERE name IN (r.old_name, r.new_name)
       OR (r.new_name = 'Vercel Pro' AND name ILIKE '%vercel%')
       OR (r.new_name = 'Supabase Pro' AND name ILIKE '%supabase%')
       OR (r.new_name LIKE 'Orkesio%' AND (name ILIKE '%uazapi%' OR name ILIKE '%orkesio%'))
       OR (r.new_name LIKE 'Hostinger%' AND name ILIKE '%hostinger%')
    ORDER BY created_at LIMIT 1;
    IF eid IS NULL THEN
      INSERT INTO public.saas_expenses (name, category, account_label, amount, currency, frequency, due_day, notes, start_month)
      VALUES (r.new_name, r.category, r.account, r.amount, 'BRL', 'monthly', 1, r.notes, m) RETURNING id INTO eid;
    ELSE
      -- valor: só entra se ainda estiver em branco ou em dólar (nunca troca um valor em reais que a pessoa já definiu)
      UPDATE public.saas_expenses SET
        name = CASE WHEN name = r.old_name THEN r.new_name ELSE name END,
        amount = CASE WHEN amount IS NULL OR currency = 'USD' THEN r.amount ELSE amount END,
        currency = 'BRL', approx_brl = NULL, frequency = 'monthly', due_day = COALESCE(due_day, 1), end_month = NULL,
        category = COALESCE(NULLIF(category, 'Outros'), r.category), account_label = COALESCE(account_label, r.account),
        notes = COALESCE(notes, r.notes), updated_at = now()
      WHERE id = eid;
    END IF;
    -- só do mês atual em diante e só o que ainda não foi pago: o passado não é tocado
    UPDATE public.saas_entries en SET name = ex.name, category = ex.category, account_label = ex.account_label, amount = ex.amount,
      currency = ex.currency, approx_brl = ex.approx_brl, due_date = public.f5_due_date(en.month, ex.due_day),
      payment_method = ex.payment_method, notes = ex.notes
    FROM public.saas_expenses ex
    WHERE en.expense_id = eid AND ex.id = eid AND en.month >= m AND en.paid_at IS NULL AND NOT en.removed;
  END LOOP;

  -- Ferramentas que não são mais cobradas à parte: encerradas daqui em diante (histórico pago fica)
  UPDATE public.saas_entries SET removed = true
  WHERE paid_at IS NULL AND month >= m AND expense_id IN (
    SELECT id FROM public.saas_expenses WHERE name IN ('OpenBot (agentes de atendimento)', 'Cloudflare R2 (arquivos)', 'Resend (e-mails)', 'Domínio sistemaf5.com.br') AND end_month IS NULL);
  UPDATE public.saas_expenses SET end_month = (m - interval '1 month')::date, updated_at = now()
  WHERE name IN ('OpenBot (agentes de atendimento)', 'Cloudflare R2 (arquivos)', 'Resend (e-mails)', 'Domínio sistemaf5.com.br') AND end_month IS NULL;

  PERFORM public.f5_finance_ensure((m + interval '24 months')::date);
END $$;
