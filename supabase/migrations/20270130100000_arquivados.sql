-- Arquivados: excluir lead ou funil guarda uma cópia completa por 30 dias, com restauração.
-- A linha é apagada de verdade (nenhuma leitura precisa mudar); a cópia leva junto tudo que a exclusão levaria
-- (cascatas) e os vínculos que ficariam vazios. Só exclusões pedidas por estas funções entram: fusões e conversões
-- internas continuam apagando direto, para não voltarem como duplicata. Idempotente.

CREATE TABLE IF NOT EXISTS public.f5_trash (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  master_id UUID NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('lead', 'funnel')),
  entity_id UUID NOT NULL,
  title TEXT,
  subtitle TEXT,
  phone_key TEXT,
  snapshot JSONB NOT NULL,
  source TEXT NOT NULL DEFAULT 'app' CHECK (source IN ('app', 'fiore')),
  deleted_by_name TEXT,
  deleted_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  expires_at TIMESTAMPTZ NOT NULL DEFAULT now() + interval '30 days'
);
CREATE INDEX IF NOT EXISTS idx_f5_trash_master ON public.f5_trash (master_id, deleted_at DESC);
CREATE INDEX IF NOT EXISTS idx_f5_trash_phone ON public.f5_trash (master_id, phone_key) WHERE kind = 'lead';
ALTER TABLE public.f5_trash ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.f5_trash FROM anon, authenticated;
GRANT ALL ON public.f5_trash TO service_role;

-- Cópia das linhas de p_table onde p_col = p_id e de tudo que depende delas, na ordem de reinserir.
CREATE OR REPLACE FUNCTION public.f5_trash_collect(p_table regclass, p_col text, p_id uuid, p_depth int DEFAULT 0) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  rows jsonb; out jsonb := '[]'; fk record; r jsonb; keys jsonb; pk text[];
BEGIN
  EXECUTE format('SELECT coalesce(jsonb_agg(to_jsonb(t)), ''[]'') FROM %s t WHERE t.%I = $1', p_table, p_col) INTO rows USING p_id;
  IF rows = '[]'::jsonb THEN RETURN out; END IF;
  out := out || jsonb_build_array(jsonb_build_object('op', 'insert', 't', p_table::text, 'rows', rows));
  IF p_depth > 4 THEN RETURN out; END IF;
  FOR fk IN
    SELECT c.conrelid::regclass AS child, a.attname AS col, c.confdeltype AS act
      FROM pg_constraint c JOIN pg_attribute a ON a.attrelid = c.conrelid AND a.attnum = c.conkey[1]
     WHERE c.contype = 'f' AND c.confrelid = p_table AND c.confdeltype IN ('c', 'n') AND cardinality(c.conkey) = 1
     ORDER BY c.conrelid::regclass::text, a.attname
  LOOP
    FOR r IN SELECT * FROM jsonb_array_elements(rows) LOOP
      CONTINUE WHEN r ->> 'id' IS NULL;
      IF fk.act = 'c' THEN
        out := out || public.f5_trash_collect(fk.child, fk.col, (r ->> 'id')::uuid, p_depth + 1);
      ELSE
        SELECT array_agg(a.attname::text) INTO pk FROM pg_index i JOIN pg_attribute a ON a.attrelid = i.indrelid AND a.attnum = ANY (i.indkey)
         WHERE i.indrelid = fk.child AND i.indisprimary;
        CONTINUE WHEN pk IS NULL;
        EXECUTE format('SELECT jsonb_agg(to_jsonb(t)) FROM %s t WHERE t.%I = $1', fk.child, fk.col) INTO keys USING (r ->> 'id')::uuid;
        CONTINUE WHEN keys IS NULL;
        -- só a chave (e a etapa, no caso dos leads de um funil)
        SELECT jsonb_agg((SELECT jsonb_object_agg(k, v) FROM jsonb_each(e) AS x(k, v) WHERE k = ANY (pk) OR (fk.child = 'public.leads'::regclass AND k = 'stage')))
          INTO keys FROM jsonb_array_elements(keys) e;
        out := out || jsonb_build_array(jsonb_build_object('op', 'relink', 't', fk.child::text, 'col', fk.col, 'val', r ->> 'id', 'pk', to_jsonb(pk), 'rows', keys));
      END IF;
    END LOOP;
  END LOOP;
  RETURN out;
END $$;
REVOKE ALL ON FUNCTION public.f5_trash_collect(regclass, text, uuid, int) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.f5_trash_delete_core(p_master uuid, p_kind text, p_ids uuid[], p_by text, p_source text) RETURNS int
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_id uuid; v_title text; v_sub text; v_phone text; snap jsonb; src jsonb; n int := 0;
BEGIN
  IF p_master IS NULL OR p_kind NOT IN ('lead', 'funnel') THEN RAISE EXCEPTION 'Pedido de exclusão inválido.'; END IF;
  IF cardinality(p_ids) > 100 THEN RAISE EXCEPTION 'Exclua no máximo 100 por vez.'; END IF;
  FOREACH v_id IN ARRAY p_ids LOOP
    IF p_kind = 'lead' THEN
      SELECT l.name, concat_ws(' · ', l.commercial_code, l.phone), public.phone_match_key(l.phone) INTO v_title, v_sub, v_phone
        FROM public.leads l WHERE l.id = v_id AND l.master_id = p_master;
    ELSE
      SELECT f.name, v.name, NULL INTO v_title, v_sub, v_phone
        FROM public.commercial_funnels f LEFT JOIN public.venues v ON v.id = f.venue_id WHERE f.id = v_id AND f.master_id = p_master;
    END IF;
    CONTINUE WHEN NOT FOUND;
    snap := public.f5_trash_collect(CASE p_kind WHEN 'lead' THEN 'public.leads' ELSE 'public.commercial_funnels' END::regclass, 'id', v_id);
    IF p_kind = 'funnel' THEN
      -- sources.funnel_id é texto, sem chave estrangeira
      SELECT jsonb_agg(jsonb_build_object('id', s.id)) INTO src FROM public.sources s WHERE s.funnel_id = v_id::text AND s.master_id = p_master;
      IF src IS NOT NULL THEN
        snap := snap || jsonb_build_array(jsonb_build_object('op', 'relink', 't', 'sources', 'col', 'funnel_id', 'val', v_id::text, 'pk', jsonb_build_array('id'), 'rows', src));
      END IF;
    END IF;
    INSERT INTO public.f5_trash (master_id, kind, entity_id, title, subtitle, phone_key, snapshot, source, deleted_by_name)
    VALUES (p_master, p_kind, v_id, v_title, v_sub, v_phone, snap, p_source, p_by);
    IF p_kind = 'lead' THEN DELETE FROM public.leads WHERE id = v_id AND master_id = p_master;
    ELSE DELETE FROM public.commercial_funnels WHERE id = v_id AND master_id = p_master; END IF;
    n := n + 1;
  END LOOP;
  RETURN n;
END $$;
REVOKE ALL ON FUNCTION public.f5_trash_delete_core(uuid, text, uuid[], text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.f5_trash_delete_core(uuid, text, uuid[], text, text) TO service_role;

-- Reinsere sem disparar os gatilhos (aviso de lead novo, avatar, numeração): eles são desligados só nesta transação,
-- que segura as gravações dessas tabelas por alguns milissegundos. Fila do avatar e follow-ups pendentes não voltam.
CREATE OR REPLACE FUNCTION public.f5_trash_restore_core(p_trash uuid, p_master uuid) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public SET lock_timeout = '4s' AS $$
DECLARE
  item public.f5_trash%ROWTYPE; step jsonb; tbl regclass; cols text; exprs text; conds text; n int; first boolean := true;
  skip text[] := ARRAY['agent_queue', 'followup_targets', 'agent_lead_state', 'summary_jobs', 'lead_form_sessions'];
  trg record; disabled jsonb := '[]';
BEGIN
  SELECT * INTO item FROM public.f5_trash WHERE id = p_trash AND master_id = p_master FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Item não encontrado nos Arquivados.'; END IF;

  FOR trg IN
    SELECT t.tgrelid::regclass AS rel, t.tgname FROM pg_trigger t
     WHERE NOT t.tgisinternal AND t.tgenabled <> 'D'
       AND t.tgrelid IN (SELECT DISTINCT (s ->> 't')::regclass FROM jsonb_array_elements(item.snapshot) s WHERE NOT (s ->> 't') = ANY (skip))
     ORDER BY t.tgrelid::regclass::text, t.tgname
  LOOP
    EXECUTE format('ALTER TABLE %s DISABLE TRIGGER %I', trg.rel, trg.tgname);
    disabled := disabled || jsonb_build_array(jsonb_build_object('rel', trg.rel::text, 'name', trg.tgname));
  END LOOP;

  FOR step IN SELECT * FROM jsonb_array_elements(item.snapshot) LOOP
    CONTINUE WHEN (step ->> 't') = ANY (skip);
    tbl := (step ->> 't')::regclass;
    IF step ->> 'op' = 'insert' THEN
      -- referência a algo que não existe mais: fica vazia (ou a linha é deixada de fora, se o campo for obrigatório)
      SELECT string_agg(quote_ident(a.attname), ', ' ORDER BY a.attnum),
             string_agg(CASE WHEN f.confrelid IS NOT NULL AND NOT a.attnotnull
                             THEN format('CASE WHEN EXISTS (SELECT 1 FROM %s p WHERE p.%I = r.%I) THEN r.%I END', f.confrelid::regclass, f.pcol, a.attname, a.attname)
                             ELSE 'r.' || quote_ident(a.attname) END, ', ' ORDER BY a.attnum),
             coalesce(string_agg(CASE WHEN f.confrelid IS NOT NULL AND a.attnotnull
                             THEN format('EXISTS (SELECT 1 FROM %s p WHERE p.%I = r.%I)', f.confrelid::regclass, f.pcol, a.attname) END, ' AND '), 'true')
        INTO cols, exprs, conds
        FROM pg_attribute a
        LEFT JOIN LATERAL (
          SELECT c.confrelid, pa.attname AS pcol FROM pg_constraint c JOIN pg_attribute pa ON pa.attrelid = c.confrelid AND pa.attnum = c.confkey[1]
           WHERE c.contype = 'f' AND c.conrelid = a.attrelid AND cardinality(c.conkey) = 1 AND c.conkey[1] = a.attnum LIMIT 1
        ) f ON true
       WHERE a.attrelid = tbl AND a.attnum > 0 AND NOT a.attisdropped AND a.attgenerated = '';
      EXECUTE format('INSERT INTO %s (%s) OVERRIDING SYSTEM VALUE SELECT %s FROM jsonb_populate_recordset(NULL::%s, $1) r WHERE %s ON CONFLICT DO NOTHING', tbl, cols, exprs, tbl, conds)
        USING step -> 'rows';
      GET DIAGNOSTICS n = ROW_COUNT;
      IF first AND n = 0 THEN RAISE EXCEPTION 'Não foi possível restaurar: já existe um registro igual.'; END IF;
      first := false;
    ELSE
      SELECT string_agg(format('x.%I = k.%I', c, c), ' AND ') INTO conds FROM jsonb_array_elements_text(step -> 'pk') c;
      EXECUTE format('UPDATE %s x SET %I = (jsonb_populate_record(NULL::%s, jsonb_build_object(%L, $2))).%I%s FROM jsonb_populate_recordset(NULL::%s, $1) k WHERE %s AND coalesce(x.%I::text, '''') = ''''',
                     tbl, step ->> 'col', tbl, step ->> 'col', step ->> 'col',
                     CASE WHEN tbl = 'public.leads'::regclass THEN ', stage = coalesce(k.stage, x.stage)' ELSE '' END, tbl, conds, step ->> 'col')
        USING step -> 'rows', step ->> 'val';
    END IF;
  END LOOP;

  FOR step IN SELECT * FROM jsonb_array_elements(disabled) LOOP
    EXECUTE format('ALTER TABLE %s ENABLE TRIGGER %I', (step ->> 'rel')::regclass, step ->> 'name');
  END LOOP;
  DELETE FROM public.f5_trash WHERE id = p_trash;
  RETURN item.entity_id;
END $$;
REVOKE ALL ON FUNCTION public.f5_trash_restore_core(uuid, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.f5_trash_restore_core(uuid, uuid) TO service_role;

/* ───────────── Telas ───────────── */

-- Quem pode restaurar: Master, diretoria e gerência da conta
CREATE OR REPLACE FUNCTION public.f5_trash_manager() RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS (SELECT 1 FROM public.collaborators c WHERE c.id = public.f5_current_collaborator_id() AND coalesce(c.active, true)
    AND (c.role IN ('master', 'diretor', 'diretoria', 'gerencia') OR coalesce(c.permissions::text, '') LIKE '%jobrole:diretoria:%'))
$$;
REVOKE ALL ON FUNCTION public.f5_trash_manager() FROM PUBLIC, anon;

CREATE OR REPLACE FUNCTION public.f5_trash_delete(p_kind text, p_ids uuid[]) RETURNS int
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_master uuid := public.f5_current_master_id(); v_name text;
BEGIN
  IF v_master IS NULL THEN RAISE EXCEPTION 'Sessão sem conta.' USING errcode = '42501'; END IF;
  SELECT name INTO v_name FROM public.collaborators WHERE id = public.f5_current_collaborator_id();
  RETURN public.f5_trash_delete_core(v_master, p_kind, p_ids, v_name, 'app');
END $$;

CREATE OR REPLACE FUNCTION public.f5_trash_list() RETURNS TABLE (id uuid, kind text, title text, subtitle text, source text, deleted_by_name text, deleted_at timestamptz, expires_at timestamptz)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NOT public.f5_trash_manager() THEN RAISE EXCEPTION 'Só Master, diretoria e gerência veem os Arquivados.' USING errcode = '42501'; END IF;
  RETURN QUERY SELECT t.id, t.kind, t.title, t.subtitle, t.source, t.deleted_by_name, t.deleted_at, t.expires_at
    FROM public.f5_trash t WHERE t.master_id = public.f5_current_master_id() AND t.expires_at > now() ORDER BY t.deleted_at DESC LIMIT 500;
END $$;

CREATE OR REPLACE FUNCTION public.f5_trash_restore(p_id uuid) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NOT public.f5_trash_manager() THEN RAISE EXCEPTION 'Só Master, diretoria e gerência restauram.' USING errcode = '42501'; END IF;
  RETURN public.f5_trash_restore_core(p_id, public.f5_current_master_id());
END $$;

CREATE OR REPLACE FUNCTION public.f5_trash_purge(p_id uuid) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.collaborators c WHERE c.id = public.f5_current_collaborator_id() AND c.role = 'master') THEN
    RAISE EXCEPTION 'Só o Master apaga em definitivo.' USING errcode = '42501';
  END IF;
  DELETE FROM public.f5_trash WHERE id = p_id AND master_id = public.f5_current_master_id();
END $$;

REVOKE ALL ON FUNCTION public.f5_trash_delete(text, uuid[]), public.f5_trash_list(), public.f5_trash_restore(uuid), public.f5_trash_purge(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.f5_trash_delete(text, uuid[]), public.f5_trash_list(), public.f5_trash_restore(uuid), public.f5_trash_purge(uuid) TO authenticated;

-- Lead arquivado que volta a escrever é restaurado (chamado pelo webhook quando não acha o lead)
CREATE OR REPLACE FUNCTION public.wa_restore_trashed_lead(p_funnel uuid, p_phone text) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_master uuid; v_key text := public.phone_match_key(p_phone); v_item uuid;
BEGIN
  SELECT master_id INTO v_master FROM public.commercial_funnels WHERE id = p_funnel;
  IF v_master IS NULL OR v_key IS NULL THEN RETURN NULL; END IF;
  SELECT id INTO v_item FROM public.f5_trash WHERE master_id = v_master AND kind = 'lead' AND phone_key = v_key AND expires_at > now()
     AND snapshot #>> '{0,rows,0,funnel_id}' = p_funnel::text ORDER BY deleted_at DESC LIMIT 1;
  IF v_item IS NULL THEN RETURN NULL; END IF;
  RETURN public.f5_trash_restore_core(v_item, v_master);
END $$;
REVOKE ALL ON FUNCTION public.wa_restore_trashed_lead(uuid, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.wa_restore_trashed_lead(uuid, text) TO service_role;

/* ───────────── Expurgo ───────────── */

-- Conta apagada leva os arquivados dela na hora
CREATE OR REPLACE FUNCTION public.f5_trash_drop_account() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  DELETE FROM public.f5_trash WHERE master_id = OLD.id;
  RETURN OLD;
END $$;
REVOKE ALL ON FUNCTION public.f5_trash_drop_account() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS f5_trash_drop_account ON public.collaborators;
CREATE TRIGGER f5_trash_drop_account AFTER DELETE ON public.collaborators FOR EACH ROW EXECUTE FUNCTION public.f5_trash_drop_account();

DO $$ BEGIN
  PERFORM cron.schedule('f5-trash-purge', '20 6 * * *', $job$ DELETE FROM public.f5_trash WHERE expires_at < now(); $job$);
END $$;

NOTIFY pgrst, 'reload schema';
