-- ==============================================================================
-- F5 SYSTEM • PARCELA "A AVALIAR"
-- Parcela de plano aprovado em lote cuja situação real (paga ou não) o financeiro ainda vai conferir.
-- Não conta como atrasada nem como pendente de cobrança, mas também não deixa o contrato "quitado":
-- entra no saldo em aberto do contrato até a equipe (ou o avatar) marcar como paga ou como não paga.
-- Idempotente.
-- ==============================================================================
ALTER TABLE public.fin_receivables DROP CONSTRAINT IF EXISTS fin_receivables_status_check;
ALTER TABLE public.fin_receivables ADD CONSTRAINT fin_receivables_status_check
  CHECK (status IN ('pendente', 'parcial', 'pago', 'cancelado', 'renegociado', 'estornado', 'a_avaliar'));

-- Saldo em aberto do contrato inclui o que está a avaliar (atraso continua só com pendente/parcial)
CREATE OR REPLACE VIEW public.v_fin_contract_summary AS
WITH r AS (
         SELECT fin_receivables.contract_id,
            sum(fin_receivables.amount) FILTER (WHERE fin_receivables.status <> ALL (ARRAY['cancelado'::text, 'estornado'::text])) AS total_amount,
            sum(LEAST(fin_receivables.paid_amount, fin_receivables.amount)) FILTER (WHERE fin_receivables.status <> ALL (ARRAY['cancelado'::text, 'estornado'::text])) AS paid_amount,
            COALESCE(sum(fin_receivables.amount - LEAST(fin_receivables.paid_amount, fin_receivables.amount)) FILTER (WHERE fin_receivables.status = ANY (ARRAY['pendente'::text, 'parcial'::text, 'renegociado'::text, 'a_avaliar'::text])), 0::numeric) AS pending_amount,
            COALESCE(sum(fin_receivables.amount - LEAST(fin_receivables.paid_amount, fin_receivables.amount)) FILTER (WHERE (fin_receivables.status = ANY (ARRAY['pendente'::text, 'parcial'::text])) AND fin_receivables.due_date < CURRENT_DATE), 0::numeric) AS overdue_amount,
            count(*) FILTER (WHERE (fin_receivables.status = ANY (ARRAY['pendente'::text, 'parcial'::text])) AND fin_receivables.due_date < CURRENT_DATE) AS overdue_count,
            COALESCE(max(CURRENT_DATE - fin_receivables.due_date) FILTER (WHERE (fin_receivables.status = ANY (ARRAY['pendente'::text, 'parcial'::text])) AND fin_receivables.due_date < CURRENT_DATE), 0) AS max_overdue_days,
            min(fin_receivables.due_date) FILTER (WHERE fin_receivables.status = ANY (ARRAY['pendente'::text, 'parcial'::text])) AS next_due_date,
            count(*) FILTER (WHERE fin_receivables.status = 'parcial'::text) AS partial_count,
            count(*) AS receivables_count
           FROM fin_receivables
          GROUP BY fin_receivables.contract_id
        ), rv AS (
         SELECT DISTINCT ON (fin_contract_reviews.contract_id) fin_contract_reviews.contract_id,
            fin_contract_reviews.status AS review_status
           FROM fin_contract_reviews
          ORDER BY fin_contract_reviews.contract_id, fin_contract_reviews.created_at DESC
        )
 SELECT c.id AS contract_id,
    c.master_id,
    c.venue_id,
    c.contract_code,
    c.contract_title,
    c.client_id,
    c.contact_id,
    c.event_date,
    c.total_amount AS contract_total,
    COALESCE(r.total_amount, 0::numeric) AS receivables_total,
    COALESCE(r.paid_amount, 0::numeric) AS paid_amount,
    COALESCE(r.pending_amount, 0::numeric) AS pending_amount,
    COALESCE(r.overdue_amount, 0::numeric) AS overdue_amount,
    COALESCE(r.overdue_count, 0::bigint) AS overdue_count,
    COALESCE(r.max_overdue_days, 0) AS max_overdue_days,
    r.next_due_date,
    r.next_due_date IS NOT NULL AND r.next_due_date >= CURRENT_DATE AND r.next_due_date <= (CURRENT_DATE + 7) AS due_soon,
    COALESCE(r.partial_count, 0::bigint) AS partial_count,
    COALESCE(r.receivables_count, 0::bigint) AS receivables_count,
    rv.review_status,
    ov.manual_stage,
    ov.note AS manual_note,
        CASE
            WHEN rv.review_status = 'pendente'::text THEN 'aguardando_aprovacao'::text
            WHEN rv.review_status = 'reprovado'::text THEN 'reprovado'::text
            WHEN r.contract_id IS NULL THEN 'sem_plano'::text
            WHEN ov.manual_stage = 'cancelamento'::text THEN 'cancelamento'::text
            WHEN COALESCE(r.pending_amount, 0::numeric) <= 0::numeric THEN 'quitado'::text
            WHEN ov.manual_stage = 'renegociacao'::text THEN 'renegociacao'::text
            WHEN COALESCE(r.overdue_amount, 0::numeric) > 0::numeric THEN 'inadimplente'::text
            ELSE 'em_dia'::text
        END AS stage_key
   FROM contracts c
     LEFT JOIN r ON r.contract_id = c.id
     LEFT JOIN rv ON rv.contract_id = c.id
     LEFT JOIN fin_contract_stage_overrides ov ON ov.contract_id = c.id
  WHERE c.approval_status = ANY (ARRAY['approved'::text, 'completed'::text]);
ALTER VIEW public.v_fin_contract_summary SET (security_invoker = true);
REVOKE ALL ON public.v_fin_contract_summary FROM anon;
GRANT SELECT ON public.v_fin_contract_summary TO authenticated, service_role;

-- Avatar padrão: descrição mais longa (página de "implementar" no catálogo)
CREATE OR REPLACE FUNCTION public.platform_avatar_template_save(p jsonb) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_id TEXT := btrim(COALESCE(p ->> 'id', ''));
BEGIN
  PERFORM public.f5_require_platform_admin();
  IF v_id = '' OR COALESCE(btrim(p ->> 'name'), '') = '' THEN RAISE EXCEPTION 'Informe o nome do avatar.'; END IF;
  INSERT INTO public.avatar_templates (id, name, role_title, description, photo_url, area, active, sort_order)
  VALUES (v_id, left(p ->> 'name', 80), left(COALESCE(p ->> 'role_title', ''), 160), left(COALESCE(p ->> 'description', ''), 4000),
          NULLIF(btrim(COALESCE(p ->> 'photo_url', '')), ''), CASE WHEN p ->> 'area' = 'pos_venda' THEN 'pos_venda' ELSE 'comercial' END,
          COALESCE((p ->> 'active')::boolean, true), COALESCE((p ->> 'sort_order')::int, 100))
  ON CONFLICT (id) DO UPDATE SET name = EXCLUDED.name, role_title = EXCLUDED.role_title, description = EXCLUDED.description,
    photo_url = EXCLUDED.photo_url, area = EXCLUDED.area, active = EXCLUDED.active, sort_order = EXCLUDED.sort_order;
END $$;
