-- Fiore lê a conta por SQL. A chave do banco não sai do servidor.
--
-- Como o isolamento funciona:
--  1. O servidor chama public.fiore_run_sql(conta, unidades, sql). Só o service_role executa essa função.
--  2. Ela assina o contexto (conta + unidades) com um segredo que só o banco conhece, liga a transação somente leitura
--     e chama fiore.exec(sql).
--  3. fiore.exec pertence ao papel fiore_reader (sem login, só enxerga o schema fiore). Dentro de função SECURITY DEFINER
--     o Postgres proíbe trocar de papel, então o SQL da IA não sai dele.
--  4. As views filtram pela conta do contexto assinado; o SQL não consegue forjar outra conta.
-- Colunas são listadas uma a uma: coluna nova não aparece sozinha. Sem senhas, tokens, chaves ou dados de plataforma.
-- Idempotente.

BEGIN;

CREATE SCHEMA IF NOT EXISTS fiore;
CREATE SCHEMA IF NOT EXISTS fiore_private;
REVOKE ALL ON SCHEMA fiore, fiore_private FROM PUBLIC, anon, authenticated;

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'fiore_reader') THEN
    CREATE ROLE fiore_reader NOLOGIN NOINHERIT;
  END IF;
END $$;
GRANT fiore_reader TO postgres WITH SET TRUE, INHERIT FALSE;
GRANT USAGE ON SCHEMA fiore TO fiore_reader;

CREATE TABLE IF NOT EXISTS fiore_private.secret (id boolean PRIMARY KEY DEFAULT true CHECK (id), key bytea NOT NULL);
INSERT INTO fiore_private.secret (id, key) VALUES (true, extensions.gen_random_bytes(32)) ON CONFLICT (id) DO NOTHING;
ALTER TABLE fiore_private.secret ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON fiore_private.secret FROM PUBLIC, anon, authenticated;

-- Contexto: "conta|unidades|validade.assinatura". Qualquer alteração invalida.
CREATE OR REPLACE FUNCTION fiore.ctx() RETURNS text[]
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  raw text := current_setting('fiore.ctx', true);
  body text := split_part(coalesce(raw, ''), '.', 1);
  parts text[];
BEGIN
  IF body = '' OR split_part(raw, '.', 2) IS DISTINCT FROM
     encode(extensions.hmac(convert_to(body, 'utf8'), (SELECT key FROM fiore_private.secret WHERE id), 'sha256'), 'hex') THEN
    RAISE EXCEPTION 'Contexto de conta inválido.' USING errcode = '42501';
  END IF;
  parts := string_to_array(body, '|');
  IF parts[3]::bigint < extract(epoch FROM now()) THEN RAISE EXCEPTION 'Contexto de conta expirado.' USING errcode = '42501'; END IF;
  RETURN parts;
END $$;
CREATE OR REPLACE FUNCTION fiore.m() RETURNS uuid LANGUAGE sql STABLE SET search_path = '' AS $$ SELECT (fiore.ctx())[1]::uuid $$;
-- NULL = todas as unidades da conta
CREATE OR REPLACE FUNCTION fiore.v() RETURNS uuid[] LANGUAGE sql STABLE SET search_path = '' AS $$
  SELECT CASE WHEN (fiore.ctx())[2] = '*' THEN NULL ELSE string_to_array((fiore.ctx())[2], ',')::uuid[] END
$$;
REVOKE ALL ON FUNCTION fiore.ctx(), fiore.m(), fiore.v() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION fiore.ctx(), fiore.m(), fiore.v() TO fiore_reader;

/* ───────────── Views ───────────── */

DO $$ DECLARE r record; BEGIN
  FOR r IN SELECT viewname FROM pg_views WHERE schemaname = 'fiore' LOOP EXECUTE format('DROP VIEW fiore.%I CASCADE', r.viewname); END LOOP;
END $$;

CREATE VIEW fiore.units WITH (security_barrier) AS
  SELECT id, name, address, phone, email, created_at FROM public.venues
  WHERE master_id = (SELECT fiore.m()) AND ((SELECT fiore.v()) IS NULL OR id = ANY ((SELECT fiore.v())::uuid[]));

CREATE VIEW fiore.team WITH (security_barrier) AS
  SELECT id, name, role, custom_job_title, department, email, phone, active, is_agent, venue_id, venue_ids, created_at, last_login_at
  FROM public.collaborators
  WHERE (master_id = (SELECT fiore.m()) OR id = (SELECT fiore.m()))
    AND ((SELECT fiore.v()) IS NULL OR id = (SELECT fiore.m())
         OR venue_id::text = ANY (((SELECT fiore.v())::uuid[])::text[])
         OR venue_ids::text[] && ((SELECT fiore.v())::uuid[])::text[]);

CREATE VIEW fiore.funnels WITH (security_barrier) AS
  SELECT id, name, category, description, venue_id, is_post_sale, parent_funnel_id, parent_stage_id, is_hidden, stages, custom_fields, loss_reasons,
         predefined_tags, distribution_mode, assigned_sdr_ids, team_member_ids, closer_ids, agent_auto_activate, agent_rules, created_at
  FROM public.commercial_funnels
  WHERE master_id = (SELECT fiore.m()) AND ((SELECT fiore.v()) IS NULL OR venue_id = ANY ((SELECT fiore.v())::uuid[]));

CREATE VIEW fiore.sources WITH (security_barrier) AS
  SELECT id, name, type, venue_id, funnel_id, status, send_enabled, created_at FROM public.sources
  WHERE master_id = (SELECT fiore.m()) AND ((SELECT fiore.v()) IS NULL OR venue_id = ANY (((SELECT fiore.v())::uuid[])::text[]));

CREATE VIEW fiore.leads WITH (security_barrier) AS
  SELECT id, code, name, phone, email, cpf, birthday, address, neighborhood, profession, notes, venue_id, funnel_id, entry_funnel_id, stage,
         sdr_id, sdr_name, closer_id, closer_name, source_id, source_name, sub_source, temperature, mql_level, mql_score, mql_answers, tags,
         contacts, event_type, event_date, party_date, event_year, debutante_name, estimated_guests, estimated_budget, desired_period,
         interest_service, payment_method, down_payment, installments, installment_value, deal_value, package_sold, contract_date,
         contract_signed_at, loss_reason, rejection_reason, custom_field_values, custom_fields_data, is_client, is_archived, archived_at,
         post_sale_step, urgency_level, first_attendant_id, first_attendant_name, first_attendant_is_agent, first_attendant_at,
         last_message_text, last_message_at, last_message_direction, last_interaction_at, unread_count, awaiting_reply_since,
         funnel_entered_at, contact_id, followup_opt_out_at, ad_headline, ad_source_url, from_traffic, created_by_name, created_at, updated_at
  FROM public.leads
  WHERE master_id = (SELECT fiore.m()) AND ((SELECT fiore.v()) IS NULL OR venue_id = ANY ((SELECT fiore.v())::uuid[]));

-- Ligadas a um lead: a conta e a unidade são as do próprio lead (nunca a coluna repetida na tabela filha).
CREATE VIEW fiore.lead_activities WITH (security_barrier) AS
  SELECT a.id, a.lead_id, l.venue_id, a.type, a.title, a.text, a.author_id, a.author_name, a.channel_name, a.status, a.message_type, a."timestamp",
         CASE WHEN a.type <> 'contact' THEN NULL WHEN a.title ILIKE '%enviad%' THEN 'enviada' WHEN a.title ILIKE '%recebid%' THEN 'recebida' END AS direction,
         a.metadata ->> 'transcription' AS transcription
  FROM public.lead_activities a JOIN public.leads l ON l.id = a.lead_id
  WHERE a.master_id = (SELECT fiore.m()) AND l.master_id = (SELECT fiore.m()) AND ((SELECT fiore.v()) IS NULL OR l.venue_id = ANY ((SELECT fiore.v())::uuid[]));

CREATE VIEW fiore.lead_stage_history WITH (security_barrier) AS
  SELECT h.id, h.lead_id, l.venue_id, h.funnel_id, h.stage_id, h.stage_name, h.entered_at, h.left_at, h.moved_by_name,
         round((extract(epoch FROM (coalesce(h.left_at, now()) - h.entered_at)) / 3600)::numeric, 2) AS hours_in_stage
  FROM public.lead_stage_history h JOIN public.leads l ON l.id = h.lead_id
  WHERE l.master_id = (SELECT fiore.m()) AND ((SELECT fiore.v()) IS NULL OR l.venue_id = ANY ((SELECT fiore.v())::uuid[]));

CREATE VIEW fiore.lead_summaries WITH (security_barrier) AS
  SELECT s.lead_id, l.venue_id, s.text, s.updated_at FROM public.lead_summaries s JOIN public.leads l ON l.id = s.lead_id
  WHERE l.master_id = (SELECT fiore.m()) AND ((SELECT fiore.v()) IS NULL OR l.venue_id = ANY ((SELECT fiore.v())::uuid[]));

CREATE VIEW fiore.appointments WITH (security_barrier) AS
  SELECT id, venue_id, lead_id, lead_name, title, category, commitment_type, date, time, status, pax, location, notes, responsible_collaborator_id,
         responsible_name, responsible_role, sdr_id, scheduled_by_id, scheduled_by_name, created_at
  FROM public.appointments
  WHERE venue_id IN (SELECT id FROM public.venues WHERE master_id = (SELECT fiore.m()))
    AND ((SELECT fiore.v()) IS NULL OR venue_id = ANY ((SELECT fiore.v())::uuid[]));

CREATE VIEW fiore.contacts WITH (security_barrier) AS
  SELECT id, code, name, nickname, primary_phone, secondary_phone, email, cpf, rg, birth_date, postal_code, street, number, complement,
         neighborhood, city, state, notes, custom_fields, is_supplier, is_collaborator, owner_venue_id, created_at, updated_at
  FROM public.contacts
  WHERE master_id = (SELECT fiore.m()) AND deleted_at IS NULL AND ((SELECT fiore.v()) IS NULL OR owner_venue_id = ANY ((SELECT fiore.v())::uuid[]));

CREATE VIEW fiore.clients WITH (security_barrier) AS
  SELECT id, code, name, payer_name, payer_relationship, payer_cpf, payer_phone, payer_email, payer_address, payer_neighborhood, payer_city,
         birthday_person_name, birthday_person_age, birthday_person_birthdate, event_type, event_date, event_time, guest_count, venue_id,
         package_sold, deal_value, contract_date, payment_terms, payment_status, stage, assigned_success_manager_name, commercial_lead_id,
         notes, contract_status, contract_signed_at, signal_paid, signal_value, funnel_id, funnel_entered_at, contract_id, tags, upsell_sales,
         funnel_field_values, no_contract, created_at, updated_at
  FROM public.clients
  WHERE master_id = (SELECT fiore.m()) AND ((SELECT fiore.v()) IS NULL OR venue_id = ANY ((SELECT fiore.v())::uuid[]));

CREATE VIEW fiore.contracts WITH (security_barrier) AS
  SELECT id, contract_code, contract_title, venue_id, contact_id, client_id, lead_id, origin_lead_id, origin_funnel_id, source_id, event_type,
         event_title, event_date, event_time, event_end_time, guest_count, package_name, client_snapshot, commercial_fields_snapshot, extra_fields,
         total_amount, entry_amount, signal_amount, balance_amount, payment_terms, payment_summary, sdr_id, sdr_name, closer_id, closer_name,
         approval_status, submitted_at, approved_by_name, approved_at, rejection_reason, closed_at, handover_notes, notes, created_at, updated_at
  FROM public.contracts
  WHERE master_id = (SELECT fiore.m()) AND ((SELECT fiore.v()) IS NULL OR venue_id = ANY ((SELECT fiore.v())::uuid[]));

CREATE VIEW fiore.contract_placements WITH (security_barrier) AS
  SELECT p.id, p.contract_id, c.venue_id, p.funnel_id, p.stage_id, p.assigned_to, p.status, p.completed_at, p.notes, p.created_at, p.updated_at
  FROM public.contract_funnel_placements p JOIN public.contracts c ON c.id = p.contract_id
  WHERE c.master_id = (SELECT fiore.m()) AND ((SELECT fiore.v()) IS NULL OR c.venue_id = ANY ((SELECT fiore.v())::uuid[]));

CREATE VIEW fiore.proposals WITH (security_barrier) AS
  SELECT id, proposal_code, venue_id, lead_id, contact_id, title, event_type, event_date, event_shift, guest_count, package_name, total_amount,
         payment_summary, notes, status, lost_reason, source, proposal_date, valid_until, converted_at, created_by_name, closer_name, sdr_name, created_at
  FROM public.proposals
  WHERE master_id = (SELECT fiore.m()) AND ((SELECT fiore.v()) IS NULL OR venue_id = ANY ((SELECT fiore.v())::uuid[]));

CREATE VIEW fiore.event_schedules WITH (security_barrier) AS
  SELECT id, venue_id, contract_id, contact_id, lead_id, title, event_type, event_date, shift, start_time, end_time, guest_count, status,
         blocks_venue_day, notes, created_by_name, created_at
  FROM public.event_schedules
  WHERE master_id = (SELECT fiore.m()) AND ((SELECT fiore.v()) IS NULL OR venue_id = ANY ((SELECT fiore.v())::uuid[]));

CREATE VIEW fiore.venue_events WITH (security_barrier) AS
  SELECT id, venue_id, client_id, client_name, title, event_type, event_date, start_time, end_time, guest_count, status, blocks_venue_day, notes, created_at
  FROM public.venue_events
  WHERE master_id = (SELECT fiore.m()) AND ((SELECT fiore.v()) IS NULL OR venue_id = ANY ((SELECT fiore.v())::uuid[]));

CREATE VIEW fiore.tasks WITH (security_barrier) AS
  SELECT id, venue_id, lead_id, title, description, due_date, due_time, status, priority, type, created_by_id, created_by_name, assigned_to_ids,
         custom_properties, created_at, completed_at
  FROM public.admin_tasks
  WHERE master_id = (SELECT fiore.m()) AND ((SELECT fiore.v()) IS NULL OR venue_id = ANY ((SELECT fiore.v())::uuid[]));

CREATE VIEW fiore.receivables WITH (security_barrier) AS
  SELECT id, venue_id, contract_id, client_id, contact_id, kind, seq, total_seq, due_date, amount, paid_amount, status, payment_method,
         installments, competence_date, notes, created_at,
         (due_date < current_date AND coalesce(paid_amount, 0) < amount AND status::text NOT IN ('paid', 'canceled', 'cancelled')) AS is_overdue
  FROM public.fin_receivables
  WHERE master_id = (SELECT fiore.m()) AND ((SELECT fiore.v()) IS NULL OR venue_id = ANY ((SELECT fiore.v())::uuid[]));

CREATE VIEW fiore.payables WITH (security_barrier) AS
  SELECT id, venue_id, supplier_name, category_id, cost_nature, description, competence_date, due_date, amount, paid_amount, status, source, notes, created_at
  FROM public.fin_payables
  WHERE master_id = (SELECT fiore.m()) AND ((SELECT fiore.v()) IS NULL OR venue_id = ANY ((SELECT fiore.v())::uuid[]));

CREATE VIEW fiore.transactions WITH (security_barrier) AS
  SELECT id, venue_id, account_id, direction, tx_date, kind, gross_amount, fee_amount, net_amount, method, installments, description, category_id,
         contract_id, receivable_id, payable_id, reconciled_at, created_at
  FROM public.fin_transactions
  WHERE master_id = (SELECT fiore.m()) AND ((SELECT fiore.v()) IS NULL OR venue_id = ANY ((SELECT fiore.v())::uuid[]));

CREATE VIEW fiore.fin_accounts WITH (security_barrier) AS
  SELECT id, venue_id, name, kind, bank, initial_balance, active FROM public.fin_accounts
  WHERE master_id = (SELECT fiore.m()) AND ((SELECT fiore.v()) IS NULL OR venue_id = ANY ((SELECT fiore.v())::uuid[]));

CREATE VIEW fiore.fin_categories WITH (security_barrier) AS
  SELECT id, parent_id, name, kind, cost_nature, accounting_code, active FROM public.fin_categories WHERE master_id = (SELECT fiore.m());

CREATE VIEW fiore.goal_periods WITH (security_barrier) AS
  SELECT id, venue_id, kind, starts_on, ends_on, status, revenue_target, closings_target, appointments_target, attendance_rate_target,
         scheduling_rate_target, closing_rate_target, response_time_target_minutes, avg_response_target_minutes
  FROM public.goal_periods
  WHERE master_id = (SELECT fiore.m()) AND ((SELECT fiore.v()) IS NULL OR venue_id = ANY ((SELECT fiore.v())::uuid[]));

CREATE VIEW fiore.collaborator_goals WITH (security_barrier) AS
  SELECT id, venue_id, period_id, collaborator_id, metric, target_value, status FROM public.collaborator_goals
  WHERE master_id = (SELECT fiore.m()) AND ((SELECT fiore.v()) IS NULL OR venue_id = ANY ((SELECT fiore.v())::uuid[]));

CREATE VIEW fiore.goal_results WITH (security_barrier) AS
  SELECT id, venue_id, period_id, scope, collaborator_id, collaborator_name, metric, starts_on, ends_on, target_value, actual_value, pct, outcome
  FROM public.goal_results
  WHERE master_id = (SELECT fiore.m()) AND ((SELECT fiore.v()) IS NULL OR venue_id = ANY ((SELECT fiore.v())::uuid[]));

CREATE VIEW fiore.followup_campaigns WITH (security_barrier) AS
  SELECT c.id, c.funnel_id, c.agent_id, c.name, c.status, c.pause_reason, c.created_by_name, c.created_at, c.started_at, c.finished_at
  FROM public.followup_campaigns c JOIN public.commercial_funnels f ON f.id = c.funnel_id
  WHERE c.master_id = (SELECT fiore.m()) AND ((SELECT fiore.v()) IS NULL OR f.venue_id = ANY ((SELECT fiore.v())::uuid[]));

CREATE VIEW fiore.followup_targets WITH (security_barrier) AS
  SELECT t.id, t.campaign_id, t.lead_id, l.venue_id, t.status, t.reason, t.steps_sent, t.last_sent_at, t.last_text, t.replied_at, t.created_at
  FROM public.followup_targets t JOIN public.leads l ON l.id = t.lead_id
  WHERE l.master_id = (SELECT fiore.m()) AND ((SELECT fiore.v()) IS NULL OR l.venue_id = ANY ((SELECT fiore.v())::uuid[]));

CREATE VIEW fiore.agent_queue WITH (security_barrier) AS
  SELECT q.id, q.agent_id, q.lead_id, l.venue_id, q.status, q.attempts, q.kind, q.error, q.first_message_at, q.started_at, q.finished_at
  FROM public.agent_queue q JOIN public.leads l ON l.id = q.lead_id
  WHERE l.master_id = (SELECT fiore.m()) AND q.master_id = (SELECT fiore.m()) AND ((SELECT fiore.v()) IS NULL OR l.venue_id = ANY ((SELECT fiore.v())::uuid[]));

CREATE VIEW fiore.calls WITH (security_barrier) AS
  SELECT c.id, c.lead_id, l.venue_id, c.collaborator_id, c.direction, c.status, c.started_at, c.answered_at, c.ended_at, c.duration_seconds, c.end_reason
  FROM public.lead_calls c JOIN public.leads l ON l.id = c.lead_id
  WHERE l.master_id = (SELECT fiore.m()) AND c.master_id = (SELECT fiore.m()) AND ((SELECT fiore.v()) IS NULL OR l.venue_id = ANY ((SELECT fiore.v())::uuid[]));

CREATE VIEW fiore.surveys WITH (security_barrier) AS
  SELECT id, venue_id, title, description, status, created_at FROM public.surveys
  WHERE master_id = (SELECT fiore.m()) AND ((SELECT fiore.v()) IS NULL OR venue_id = ANY ((SELECT fiore.v())::uuid[]));

CREATE VIEW fiore.survey_questions WITH (security_barrier) AS
  SELECT q.id, q.survey_id, q.position, q.type, q.title, q.options FROM public.survey_questions q JOIN public.surveys s ON s.id = q.survey_id
  WHERE s.master_id = (SELECT fiore.m()) AND ((SELECT fiore.v()) IS NULL OR s.venue_id = ANY ((SELECT fiore.v())::uuid[]));

CREATE VIEW fiore.survey_responses WITH (security_barrier) AS
  SELECT r.id, r.survey_id, r.lead_id, r.contact_id, r.status, r.answers, r.sent_by_name, r.sent_at, r.completed_at, r.created_at
  FROM public.survey_responses r JOIN public.surveys s ON s.id = r.survey_id
  WHERE s.master_id = (SELECT fiore.m()) AND r.master_id = (SELECT fiore.m()) AND ((SELECT fiore.v()) IS NULL OR s.venue_id = ANY ((SELECT fiore.v())::uuid[]));

CREATE VIEW fiore.referrals WITH (security_barrier) AS
  SELECT r.id, r.lead_id, r.debutante_name, r.name, r.phone, r.status, r.created_at FROM public.referrals r
  WHERE r.master_id = (SELECT fiore.m()) AND (SELECT fiore.v()) IS NULL;

COMMENT ON VIEW fiore.units IS 'Unidades/negócios da conta. Use para dar nome a venue_id.';
COMMENT ON VIEW fiore.team IS 'Equipe e avatares de IA (is_agent).';
COMMENT ON VIEW fiore.funnels IS 'Funis. stages é JSON [{id,name,order,...}]; leads.stage guarda o id da etapa. is_post_sale = pós-venda.';
COMMENT ON VIEW fiore.sources IS 'Origens e números de WhatsApp.';
COMMENT ON VIEW fiore.leads IS 'Leads (oportunidades). is_archived = fora do funil.';
COMMENT ON VIEW fiore.lead_activities IS 'Histórico e CONVERSAS. type=contact são mensagens (text, direction, transcription de áudio). Filtre por período ou lead: a tabela é grande.';
COMMENT ON VIEW fiore.lead_stage_history IS 'Passagem por etapas; hours_in_stage até sair (ou até agora).';
COMMENT ON VIEW fiore.lead_summaries IS 'Resumo escrito por lead.';
COMMENT ON VIEW fiore.appointments IS 'Visitas, degustações e compromissos. status: scheduled, confirmed, rescheduled, completed, no_show, cancelled.';
COMMENT ON VIEW fiore.contacts IS 'Central de contatos (pessoas).';
COMMENT ON VIEW fiore.clients IS 'Clientes do pós-venda.';
COMMENT ON VIEW fiore.contracts IS 'Contratos. approval_status: pending_approval, approved, completed, canceled. Venda por data: closed_at ou approved_at.';
COMMENT ON VIEW fiore.contract_placements IS 'Contrato em cada funil de pós-venda.';
COMMENT ON VIEW fiore.proposals IS 'Propostas.';
COMMENT ON VIEW fiore.event_schedules IS 'Ocupação de datas.';
COMMENT ON VIEW fiore.venue_events IS 'Eventos da agenda.';
COMMENT ON VIEW fiore.tasks IS 'Tarefas da equipe.';
COMMENT ON VIEW fiore.receivables IS 'Parcelas a receber (is_overdue = vencida e não paga).';
COMMENT ON VIEW fiore.payables IS 'Contas a pagar.';
COMMENT ON VIEW fiore.transactions IS 'Caixa. direction: in = entrada, out = saída.';
COMMENT ON VIEW fiore.goal_results IS 'Meta x realizado.';

REVOKE ALL ON ALL TABLES IN SCHEMA fiore FROM PUBLIC, anon, authenticated;
GRANT SELECT ON ALL TABLES IN SCHEMA fiore TO fiore_reader;

/* ───────────── Execução ───────────── */

-- O dono é o fiore_reader, então recriar exige apagar antes (o dono do schema pode).
DROP FUNCTION IF EXISTS fiore.exec(text);
DROP FUNCTION IF EXISTS fiore.check_plan(text);

-- Barreira que não depende do texto: toda tabela do plano tem de ser dos dados de negócio (as views expandem para public).
-- Sem isso, tabelas abertas a qualquer papel (ex.: respostas HTTP do pg_net) só estariam protegidas pelo filtro de termos.
CREATE FUNCTION fiore.check_plan(p_sql text) RETURNS void
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = fiore AS $$
DECLARE plan json;
BEGIN
  EXECUTE 'EXPLAIN (VERBOSE, FORMAT JSON) ' || p_sql INTO plan;
  IF jsonb_path_exists(plan::jsonb, '$.** ? (exists(@."Relation Name") && !(@."Schema" == "public"))') THEN
    RAISE EXCEPTION 'Consulta usa uma tabela não permitida. Use só as tabelas de describe_database.' USING errcode = '42501';
  END IF;
END $$;

CREATE FUNCTION fiore.exec(p_sql text) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = fiore AS $$
DECLARE r jsonb;
BEGIN
  EXECUTE 'SELECT coalesce(jsonb_agg(to_jsonb(q)), ''[]''::jsonb) FROM (SELECT * FROM (' || E'\n' || p_sql || E'\n' || ') s LIMIT 501) q' INTO r;
  IF length(r::text) > 200000 THEN RAISE EXCEPTION 'Resultado grande demais: selecione menos colunas, agregue ou use LIMIT.'; END IF;
  RETURN r;
END $$;
GRANT CREATE ON SCHEMA fiore TO fiore_reader;
ALTER FUNCTION fiore.exec(text) OWNER TO fiore_reader;
ALTER FUNCTION fiore.check_plan(text) OWNER TO fiore_reader;
REVOKE CREATE ON SCHEMA fiore FROM fiore_reader;
SET LOCAL ROLE fiore_reader;
REVOKE ALL ON FUNCTION fiore.exec(text), fiore.check_plan(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION fiore.exec(text), fiore.check_plan(text) TO postgres;
RESET ROLE;
GRANT USAGE ON SCHEMA fiore TO postgres;

CREATE OR REPLACE FUNCTION public.fiore_run_sql(p_master uuid, p_venues uuid[], p_sql text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  q text := regexp_replace(coalesce(p_sql, ''), '[\s;]+$', '');
  body text;
BEGIN
  IF p_master IS NULL THEN RAISE EXCEPTION 'Conta não informada.'; END IF;
  IF length(q) > 8000 THEN RAISE EXCEPTION 'Consulta grande demais.'; END IF;
  IF q !~* '^\s*(select|with)\M' THEN RAISE EXCEPTION 'Só consultas: comece com SELECT ou WITH.'; END IF;
  IF position(';' IN q) > 0 THEN RAISE EXCEPTION 'Uma consulta por vez, sem ponto e vírgula.'; END IF;
  -- catálogo do banco, funções que executam texto, HTTP do banco e identificadores com escape
  IF q ~* '(u&|pg_|information_schema|current_setting|set_config|to_xml|_to_xml|ts_stat|ts_rewrite|_http_response|http_request_queue|http_get|http_post|http_delete|http_collect|\mnet\M|dblink|lo_import|lo_export)' THEN
    RAISE EXCEPTION 'Consulta com termo não permitido. Use só as tabelas de describe_database.';
  END IF;
  body := p_master::text || '|' || coalesce(array_to_string(p_venues, ','), '*') || '|' || (extract(epoch FROM now())::bigint + 60)::text;
  PERFORM set_config('fiore.ctx', body || '.' || encode(extensions.hmac(convert_to(body, 'utf8'), (SELECT key FROM fiore_private.secret WHERE id), 'sha256'), 'hex'), true);
  PERFORM set_config('transaction_read_only', 'on', true);
  PERFORM fiore.check_plan(q);
  RETURN fiore.exec(q);
END $$;
REVOKE ALL ON FUNCTION public.fiore_run_sql(uuid, uuid[], text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.fiore_run_sql(uuid, uuid[], text) TO service_role;

CREATE OR REPLACE FUNCTION public.fiore_describe(p_table text DEFAULT NULL) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT coalesce(jsonb_agg(jsonb_build_object('table', c.relname, 'about', obj_description(c.oid, 'pg_class'),
           'columns', (SELECT jsonb_agg(a.attname || ' ' || format_type(a.atttypid, NULL) ORDER BY a.attnum)
                       FROM pg_catalog.pg_attribute a WHERE a.attrelid = c.oid AND a.attnum > 0 AND NOT a.attisdropped)) ORDER BY c.relname), '[]'::jsonb)
  FROM pg_catalog.pg_class c JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
  WHERE n.nspname = 'fiore' AND c.relkind = 'v' AND (p_table IS NULL OR c.relname = p_table)
$$;
REVOKE ALL ON FUNCTION public.fiore_describe(text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.fiore_describe(text) TO service_role;

NOTIFY pgrst, 'reload schema';

COMMIT;
