-- Avisos por e-mail: vencimento próximo, atraso, modo somente leitura, conta encerrando e exclusão próxima.
-- Uma linha por conta, tipo e referência: o mesmo aviso nunca sai duas vezes. Só o servidor (service role) lê e grava.
CREATE TABLE IF NOT EXISTS public.billing_notices (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  master_id uuid NOT NULL,
  kind text NOT NULL,
  ref text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  sent_at timestamptz,
  UNIQUE (master_id, kind, ref)
);
ALTER TABLE public.billing_notices ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.billing_notices FROM anon, authenticated;

CREATE OR REPLACE FUNCTION public.f5_billing_notices_collect() RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE today date := public.f5_saas_today();
BEGIN
  INSERT INTO public.billing_notices (master_id, kind, ref)
  SELECT c.master_id, CASE WHEN c.due_date = today + 3 THEN 'due_soon' WHEN c.due_date = today - 1 THEN 'overdue' ELSE 'readonly' END, c.id::text
  FROM public.saas_charges c JOIN public.saas_accounts a ON a.master_id = c.master_id
  WHERE c.status = 'open' AND a.status <> 'canceled' AND c.due_date IN (today + 3, today - 1, today - 7)
  ON CONFLICT DO NOTHING;
  INSERT INTO public.billing_notices (master_id, kind, ref)
  SELECT d.master_id, k.kind, d.id::text
  FROM public.saas_deletion_requests d
  CROSS JOIN LATERAL (VALUES
    (CASE WHEN d.access_until::date = (now() + interval '3 days')::date THEN 'closing_soon' END),
    (CASE WHEN d.access_until::date = now()::date THEN 'closed' END),
    (CASE WHEN d.scheduled_for::date = (now() + interval '7 days')::date THEN 'delete_7d' END),
    (CASE WHEN d.scheduled_for::date = (now() + interval '1 day')::date THEN 'delete_1d' END)) k(kind)
  WHERE d.status = 'pending' AND k.kind IS NOT NULL
  ON CONFLICT DO NOTHING;
  RETURN COALESCE((SELECT jsonb_agg(jsonb_build_object('id', n.id, 'kind', n.kind, 'email', o.email, 'name', COALESCE(a.company_name, o.name),
      'due_date', (SELECT due_date FROM public.saas_charges WHERE id::text = n.ref LIMIT 1),
      'amount', (SELECT amount FROM public.saas_charges WHERE id::text = n.ref LIMIT 1),
      'access_until', (SELECT access_until FROM public.saas_deletion_requests WHERE id::text = n.ref LIMIT 1),
      'delete_on', (SELECT scheduled_for FROM public.saas_deletion_requests WHERE id::text = n.ref LIMIT 1)))
    FROM public.billing_notices n JOIN public.collaborators o ON o.id = n.master_id LEFT JOIN public.saas_accounts a ON a.master_id = n.master_id
    WHERE n.sent_at IS NULL AND n.created_at > now() - interval '3 days'), '[]'::jsonb);
END $$;
CREATE OR REPLACE FUNCTION public.f5_billing_notice_sent(p_id uuid) RETURNS void
LANGUAGE sql SECURITY DEFINER SET search_path = public AS $$ UPDATE public.billing_notices SET sent_at = now() WHERE id = p_id $$;
REVOKE ALL ON FUNCTION public.f5_billing_notices_collect(), public.f5_billing_notice_sent(uuid) FROM PUBLIC, anon, authenticated;
