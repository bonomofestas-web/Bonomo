-- =====================================================================
-- F5 SYSTEM • PRIVACIDADE: DADOS LEGAIS, EXPORTAÇÃO E EXCLUSÃO DE CONTA
-- =====================================================================
-- Exclusão pedida pelo Master, com 15 dias para desistir. Depois o servidor apaga tudo da conta
-- (banco, arquivos, números de WhatsApp, logins) e confere se sobrou algo.
-- Fica retido, por obrigação de registro: os pagamentos recebidos (saas_payments) e a ficha comercial sem dados pessoais.

-- ---------- 1. Quem é o responsável (preenchido na Central) ----------
-- O registro comercial (sem dados pessoais) e os pagamentos precisam sobreviver à exclusão da conta:
-- a chave que apagava saas_accounts em cascata junto com o Master é removida.
ALTER TABLE public.saas_accounts DROP CONSTRAINT IF EXISTS saas_accounts_master_id_fkey;

CREATE TABLE IF NOT EXISTS public.saas_legal_settings (
  id int PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  controller_name text, controller_document text, contact_email text, city text,
  updated_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.saas_legal_settings ENABLE ROW LEVEL SECURITY;
INSERT INTO public.saas_legal_settings (id) VALUES (1) ON CONFLICT DO NOTHING;

-- Leitura pública (termos e privacidade) e edição só da gestão
CREATE OR REPLACE FUNCTION public.f5_legal_public() RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT jsonb_build_object('name', controller_name, 'document', controller_document, 'email', contact_email, 'city', city,
    'ready', COALESCE(btrim(controller_name), '') <> '' AND COALESCE(btrim(contact_email), '') <> '' AND COALESCE(btrim(city), '') <> '')
  FROM public.saas_legal_settings WHERE id = 1
$$;

CREATE OR REPLACE FUNCTION public.platform_legal() RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
BEGIN
  PERFORM public.f5_require_platform_admin();
  RETURN public.f5_legal_public() || (SELECT jsonb_build_object('updated_at', updated_at) FROM public.saas_legal_settings WHERE id = 1);
END $$;

CREATE OR REPLACE FUNCTION public.platform_save_legal(p jsonb) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  PERFORM public.f5_require_platform_admin();
  UPDATE public.saas_legal_settings SET
    controller_name = NULLIF(btrim(left(p ->> 'name', 160)), ''), controller_document = NULLIF(btrim(left(p ->> 'document', 40)), ''),
    contact_email = NULLIF(btrim(left(p ->> 'email', 160)), ''), city = NULLIF(btrim(left(p ->> 'city', 80)), ''), updated_at = now()
  WHERE id = 1;
  RETURN public.f5_legal_public();
END $$;

-- ---------- 2. Pedidos de exclusão ----------
-- Sem chave para a conta de propósito: o registro sobrevive à exclusão como comprovante.
CREATE TABLE IF NOT EXISTS public.saas_deletion_requests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  master_id uuid NOT NULL, company_name text, requested_by uuid,
  requested_at timestamptz NOT NULL DEFAULT now(), scheduled_for timestamptz NOT NULL,
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'cancelled', 'running', 'done', 'failed')),
  executed_at timestamptz, receipt jsonb
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_saas_deletion_pending ON public.saas_deletion_requests (master_id) WHERE status IN ('pending', 'running');
ALTER TABLE public.saas_deletion_requests ENABLE ROW LEVEL SECURITY;

CREATE OR REPLACE FUNCTION public.f5_account_company(p_master uuid) RETURNS text
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT COALESCE(NULLIF(btrim((SELECT company_name FROM public.saas_accounts WHERE master_id = p_master)), ''),
                  (SELECT name FROM public.collaborators WHERE id = p_master))
$$;

CREATE OR REPLACE FUNCTION public.account_deletion_status() RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT jsonb_build_object(
    'is_owner', public.f5_current_collaborator_id() = public.f5_current_master_id(),
    'company', public.f5_account_company(public.f5_current_master_id()),
    'pending', (SELECT to_jsonb(r) - 'receipt' - 'requested_by' FROM public.saas_deletion_requests r
                WHERE r.master_id = public.f5_current_master_id() AND r.status IN ('pending', 'running') LIMIT 1))
$$;

CREATE OR REPLACE FUNCTION public.account_request_deletion(p_confirm text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  me uuid := public.f5_current_collaborator_id();
  m uuid := public.f5_current_master_id();
  company text;
  r public.saas_deletion_requests%ROWTYPE;
BEGIN
  IF me IS NULL OR m IS NULL OR me <> m THEN RAISE EXCEPTION 'Só o responsável principal da conta pode pedir a exclusão.' USING ERRCODE = '42501'; END IF;
  IF EXISTS (SELECT 1 FROM public.platform_admins WHERE collaborator_id = m) OR COALESCE((SELECT is_dev FROM public.collaborators WHERE id = m), false) THEN
    RAISE EXCEPTION 'Esta conta não pode ser excluída por aqui.' USING ERRCODE = '42501';
  END IF;
  company := public.f5_account_company(m);
  IF lower(btrim(COALESCE(p_confirm, ''))) <> lower(btrim(COALESCE(company, ''))) OR btrim(COALESCE(company, '')) = '' THEN
    RAISE EXCEPTION 'O nome digitado não confere com "%".', company USING ERRCODE = 'P0001';
  END IF;
  INSERT INTO public.saas_deletion_requests (master_id, company_name, requested_by, scheduled_for)
  VALUES (m, company, me, now() + interval '15 days')
  ON CONFLICT (master_id) WHERE status IN ('pending', 'running') DO NOTHING
  RETURNING * INTO r;
  RETURN public.account_deletion_status();
END $$;

CREATE OR REPLACE FUNCTION public.account_cancel_deletion() RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF public.f5_current_collaborator_id() IS DISTINCT FROM public.f5_current_master_id() THEN
    RAISE EXCEPTION 'Só o responsável principal da conta pode cancelar a exclusão.' USING ERRCODE = '42501';
  END IF;
  UPDATE public.saas_deletion_requests SET status = 'cancelled' WHERE master_id = public.f5_current_master_id() AND status = 'pending';
  RETURN public.account_deletion_status();
END $$;

-- A tela precisa saber que a conta está em exclusão
CREATE OR REPLACE FUNCTION public.my_entitlements() RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT public.f5_entitlements(public.f5_current_master_id()) || jsonb_build_object('deletion_scheduled_for',
    (SELECT scheduled_for FROM public.saas_deletion_requests WHERE master_id = public.f5_current_master_id() AND status IN ('pending', 'running') LIMIT 1))
$$;

CREATE OR REPLACE FUNCTION public.platform_deletion_requests() RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
BEGIN
  PERFORM public.f5_require_platform_admin();
  RETURN COALESCE((SELECT jsonb_agg(to_jsonb(r) - 'requested_by' ORDER BY r.requested_at DESC) FROM public.saas_deletion_requests r), '[]'::jsonb);
END $$;

-- ---------- 3. O que pertence a cada conta ----------
-- Devolve a condição SQL que seleciona as linhas da conta em uma tabela; NULL = tabela global ou fora do escopo.
-- Tabela sem coluna de conta ou unidade é achada pela chave estrangeira que a liga a uma tabela que tem.
CREATE OR REPLACE FUNCTION public.f5_account_filter(p_table text, p_master uuid, p_alias text DEFAULT 't', p_depth int DEFAULT 0) RETURNS text
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE
  skip text[] := ARRAY['saas_plans','saas_payments','saas_accounts','saas_deletion_requests','saas_legal_settings','saas_expenses','saas_entries','saas_status_history',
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

CREATE OR REPLACE FUNCTION public.f5_account_tables(p_master uuid) RETURNS TABLE (table_name text, filter text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT t.table_name::text, public.f5_account_filter(t.table_name::text, p_master) FROM information_schema.tables t
  WHERE t.table_schema = 'public' AND t.table_type = 'BASE TABLE' AND public.f5_account_filter(t.table_name::text, p_master) IS NOT NULL
  ORDER BY 1
$$;

-- Uma página de uma tabela da conta, sem senhas, chaves e tokens
CREATE OR REPLACE FUNCTION public.f5_account_export_page(p_master uuid, p_table text, p_offset int, p_limit int DEFAULT 1000) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE f text := public.f5_account_filter(p_table, p_master); drop_cols text[]; res jsonb;
BEGIN
  IF f IS NULL THEN RAISE EXCEPTION 'Tabela fora do escopo da conta.'; END IF;
  SELECT COALESCE(array_agg(column_name::text), '{}') INTO drop_cols FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = p_table AND column_name ~* '(password|secret|ciphertext|_enc$|token|api_key)';
  EXECUTE format('SELECT COALESCE(jsonb_agg(to_jsonb(t) - $1), ''[]''::jsonb) FROM (SELECT * FROM public.%I t WHERE %s ORDER BY ctid OFFSET %s LIMIT %s) t',
                 p_table, f, GREATEST(p_offset, 0), LEAST(GREATEST(p_limit, 1), 2000)) INTO res USING drop_cols;
  RETURN res;
END $$;

CREATE OR REPLACE FUNCTION public.f5_account_counts(p_master uuid) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE r record; n bigint; out jsonb := '{}'::jsonb;
BEGIN
  FOR r IN SELECT * FROM public.f5_account_tables(p_master) LOOP
    EXECUTE format('SELECT count(*) FROM public.%I t WHERE %s', r.table_name, r.filter) INTO n;
    IF n > 0 THEN out := out || jsonb_build_object(r.table_name, n); END IF;
  END LOOP;
  RETURN out;
END $$;

-- Arquivos citados em qualquer linha da conta (endereços do Storage) mais os do controle de mídia
CREATE OR REPLACE FUNCTION public.f5_account_files(p_master uuid) RETURNS TABLE (bucket text, file_key text)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE r record;
BEGIN
  FOR r IN SELECT * FROM public.f5_account_tables(p_master) LOOP
    RETURN QUERY EXECUTE format(
      'SELECT DISTINCT m[1], m[2] FROM public.%I t, regexp_matches(to_jsonb(t)::text, ''object/public/(media|media-fallback)/([^"\s\\\\?]+)'', ''g'') m WHERE %s', r.table_name, r.filter);
  END LOOP;
  RETURN QUERY SELECT DISTINCT 'media'::text, w.r2_key::text FROM public.whatsapp_media w WHERE w.master_id::text = p_master::text AND w.r2_key IS NOT NULL;
END $$;

-- ---------- 4. Apagar ----------
-- Só o servidor chama. Apaga em rodadas: o que esbarra em outra tabela espera a vez.
CREATE OR REPLACE FUNCTION public.f5_account_purge(p_master uuid) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE r record; n bigint; pass int := 0; progress boolean; deleted jsonb := '{}'::jsonb; pending text[]; t text; f text;
BEGIN
  IF EXISTS (SELECT 1 FROM public.platform_admins WHERE collaborator_id = p_master) OR COALESCE((SELECT is_dev FROM public.collaborators WHERE id = p_master), false) THEN
    RAISE EXCEPTION 'Conta protegida: não pode ser apagada.';
  END IF;
  -- primeiro o que só se acha pelo id dos leads, tarefas e pessoas (depois de apagar o pai não haveria como achar)
  FOREACH t IN ARRAY ARRAY['bkp_auditoria_etapas','bkp_contatos_leads','lead_merge_backup','lead_merge_links','bkp_planilha_agenda','bkp_tarefas_acentos','ot_file_trash','collaborator_secrets','collaborator_time_logs','password_reset_codes'] LOOP
    f := public.f5_account_filter(t, p_master);
    IF f IS NOT NULL THEN
      EXECUTE format('DELETE FROM public.%I t WHERE %s', t, f);
      GET DIAGNOSTICS n = ROW_COUNT;
      IF n > 0 THEN deleted := jsonb_set(deleted, ARRAY[t], to_jsonb(n)); END IF;
    END IF;
  END LOOP;
  LOOP
    pass := pass + 1; progress := false; pending := '{}';
    FOR r IN SELECT * FROM public.f5_account_tables(p_master) LOOP
      BEGIN
        EXECUTE format('DELETE FROM public.%I t WHERE %s', r.table_name, r.filter);
        GET DIAGNOSTICS n = ROW_COUNT;
        IF n > 0 THEN progress := true; deleted := jsonb_set(deleted, ARRAY[r.table_name], to_jsonb(COALESCE((deleted ->> r.table_name)::bigint, 0) + n)); END IF;
      EXCEPTION WHEN foreign_key_violation THEN pending := pending || r.table_name;
      END;
    END LOOP;
    EXIT WHEN pass >= 10 OR (NOT progress AND array_length(pending, 1) IS NULL) OR (NOT progress AND pass > 1);
  END LOOP;
  -- ficha comercial sem dado pessoal; os pagamentos recebidos ficam como registro
  UPDATE public.saas_accounts SET company_name = '(conta excluída)', document = NULL, phone = NULL, contract_url = NULL, seller_name = NULL, referrer_name = NULL,
    notes = NULL, subdomain = NULL, brand_name = NULL, brand_logo_url = NULL, features = '{}'::jsonb, status = 'canceled', updated_at = now() WHERE master_id = p_master;
  DELETE FROM public.saas_status_history WHERE master_id = p_master;
  RETURN jsonb_build_object('deleted', deleted, 'passes', pass, 'blocked', to_jsonb(pending), 'retained', jsonb_build_array('saas_payments', 'saas_accounts (sem dados pessoais)'));
END $$;

-- Prova de que não sobrou nada: procura o id da conta, das unidades e das pessoas em toda coluna de id e texto
CREATE OR REPLACE FUNCTION public.f5_account_residue(p_ids text[], p_emails text[] DEFAULT '{}') RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE r record; n bigint; out jsonb := '{}'::jsonb;
  keep text[] := ARRAY['saas_payments','saas_accounts','saas_deletion_requests'];
BEGIN
  FOR r IN
    SELECT c.table_name, c.column_name, c.data_type FROM information_schema.columns c
    JOIN information_schema.tables t ON t.table_schema = c.table_schema AND t.table_name = c.table_name AND t.table_type = 'BASE TABLE'
    WHERE c.table_schema = 'public' AND c.data_type IN ('uuid', 'text', 'character varying') AND NOT (c.table_name = ANY(keep))
      AND c.column_name NOT IN ('created_by', 'updated_by')
  LOOP
    IF r.data_type = 'uuid' THEN
      EXECUTE format('SELECT count(*) FROM public.%I WHERE %I::text = ANY($1)', r.table_name, r.column_name) INTO n USING p_ids;
    ELSE
      EXECUTE format('SELECT count(*) FROM public.%I WHERE lower(%I) = ANY($1) OR %I = ANY($2)', r.table_name, r.column_name, r.column_name) INTO n USING p_emails, p_ids;
    END IF;
    IF n > 0 THEN out := out || jsonb_build_object(r.table_name || '.' || r.column_name, n); END IF;
  END LOOP;
  RETURN out;
END $$;

REVOKE ALL ON FUNCTION public.f5_account_filter(text, uuid, text, int), public.f5_account_tables(uuid), public.f5_account_export_page(uuid, text, int, int),
  public.f5_account_counts(uuid), public.f5_account_files(uuid), public.f5_account_purge(uuid), public.f5_account_residue(text[], text[]), public.f5_account_company(uuid)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.f5_account_filter(text, uuid, text, int), public.f5_account_tables(uuid), public.f5_account_export_page(uuid, text, int, int),
  public.f5_account_counts(uuid), public.f5_account_files(uuid), public.f5_account_purge(uuid), public.f5_account_residue(text[], text[]) TO service_role;
GRANT EXECUTE ON FUNCTION public.f5_legal_public() TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.account_deletion_status(), public.account_request_deletion(text), public.account_cancel_deletion(), public.my_entitlements(),
  public.platform_legal(), public.platform_save_legal(jsonb), public.platform_deletion_requests() TO authenticated;
NOTIFY pgrst, 'reload schema';
