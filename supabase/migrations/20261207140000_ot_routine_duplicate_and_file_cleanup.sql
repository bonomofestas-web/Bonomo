-- Projetos · duplicar rotina para outra unidade, "criar agora" e limpeza de arquivos na exclusão definitiva.
-- Idempotente.

/* ───────── Criar agora (a ocorrência do período atual, sem mexer na agenda) ───────── */
CREATE OR REPLACE FUNCTION public.ot_routine_run_now(p_routine uuid) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE r public.ot_routines; run timestamptz; step interval; tid uuid;
BEGIN
  SELECT * INTO r FROM public.ot_routines WHERE id = p_routine FOR UPDATE;
  IF NOT FOUND OR NOT (public.ot_can_edit(r.workspace_id) AND r.list_id = ANY (public.ot_my_list_ids())) THEN
    RAISE EXCEPTION 'Rotina não encontrada';
  END IF;
  step := public.ot_routine_step(r.frequency);
  run := r.next_run_at - step;
  WHILE run > now() LOOP run := run - step; END LOOP;
  WHILE run + step <= now() LOOP run := run + step; END LOOP;
  tid := public.ot_routine_spawn(r.id, run);
  UPDATE public.ot_routines SET runs_count = runs_count + 1, last_run_at = now(), last_task_id = tid, last_error = NULL WHERE id = r.id;
  RETURN tid;
END $$;
REVOKE ALL ON FUNCTION public.ot_routine_run_now(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.ot_routine_run_now(uuid) TO authenticated;

/* ───────── Duplicar para outra lista/unidade ───────── */
-- Adapta cada nó do modelo à lista de destino: etiquetas por nome (cria se faltar); campos personalizados só se a
-- lista tiver um campo com o mesmo nome e tipo (opções pelo nome); responsáveis são mantidos ou removidos.
CREATE OR REPLACE FUNCTION public.ot_routine_adapt_node(p_node jsonb, p_list uuid, p_keep_people boolean) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE n jsonb := p_node; v_tags jsonb := '[]'; v_fields jsonb := '[]'; kids jsonb := '[]'; x jsonb; v_name text; v_color text; v_id uuid;
  src public.ot_custom_fields; dst public.ot_custom_fields; opt_name text; opt_id text;
BEGIN
  FOR x IN SELECT * FROM jsonb_array_elements(coalesce(p_node->'tags', '[]')) LOOP
    SELECT name, color INTO v_name, v_color FROM public.ot_tags WHERE id = (x #>> '{}')::uuid;
    CONTINUE WHEN v_name IS NULL;
    SELECT id INTO v_id FROM public.ot_tags WHERE list_id = p_list AND lower(name) = lower(v_name) LIMIT 1;
    IF v_id IS NULL THEN INSERT INTO public.ot_tags (list_id, name, color) VALUES (p_list, v_name, v_color) RETURNING id INTO v_id; END IF;
    v_tags := v_tags || to_jsonb(v_id);
  END LOOP;
  FOR x IN SELECT * FROM jsonb_array_elements(coalesce(p_node->'fields', '[]')) LOOP
    SELECT * INTO src FROM public.ot_custom_fields WHERE id = (x->>'field_id')::uuid;
    CONTINUE WHEN NOT FOUND;
    SELECT * INTO dst FROM public.ot_custom_fields WHERE list_id = p_list AND lower(name) = lower(src.name) AND type = src.type LIMIT 1;
    CONTINUE WHEN NOT FOUND OR src.type::text = 'relation';
    IF x->>'option_id' IS NOT NULL THEN
      SELECT o->>'name' INTO opt_name FROM jsonb_array_elements(to_jsonb(src.options)) o WHERE o->>'id' = x->>'option_id';
      SELECT o->>'id' INTO opt_id FROM jsonb_array_elements(to_jsonb(dst.options)) o WHERE lower(o->>'name') = lower(opt_name) LIMIT 1;
      CONTINUE WHEN opt_id IS NULL;
      v_fields := v_fields || jsonb_build_object('field_id', dst.id, 'option_id', opt_id, 'value', NULL);
    ELSIF src.type::text NOT IN ('multiselect') THEN
      v_fields := v_fields || jsonb_build_object('field_id', dst.id, 'option_id', NULL, 'value', x->'value');
    END IF;
  END LOOP;
  FOR x IN SELECT * FROM jsonb_array_elements(coalesce(p_node->'children', '[]')) LOOP
    kids := kids || public.ot_routine_adapt_node(x, p_list, p_keep_people);
  END LOOP;
  n := n || jsonb_build_object('tags', v_tags, 'fields', v_fields, 'children', kids);
  IF NOT p_keep_people THEN
    n := n || jsonb_build_object('assignees', '[]'::jsonb, 'objectives',
      coalesce((SELECT jsonb_agg(o || '{"assignee_id": null}') FROM jsonb_array_elements(coalesce(p_node->'objectives', '[]')) o), '[]'));
  END IF;
  RETURN n;
END $$;
REVOKE ALL ON FUNCTION public.ot_routine_adapt_node(jsonb, uuid, boolean) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.ot_routine_duplicate(p_routine uuid, p_list uuid, p_keep_people boolean DEFAULT true) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE r public.ot_routines; l public.ot_lists; nid uuid; tpl jsonb;
BEGIN
  SELECT * INTO r FROM public.ot_routines WHERE id = p_routine;
  IF NOT FOUND OR NOT (r.list_id = ANY (public.ot_my_list_ids())) THEN RAISE EXCEPTION 'Rotina não encontrada'; END IF;
  -- só gestor
  IF NOT public.ot_has_role(r.workspace_id, array['owner', 'admin']::public.ot_member_role[]) THEN RAISE EXCEPTION 'Só o gestor pode duplicar rotinas.'; END IF;
  -- destino: mesma conta e unidade que a pessoa acessa
  SELECT * INTO l FROM public.ot_lists WHERE id = p_list AND archived_at IS NULL;
  IF NOT FOUND OR l.workspace_id <> r.workspace_id OR NOT (l.id = ANY (public.ot_my_list_ids())) THEN RAISE EXCEPTION 'Lista de destino indisponível.'; END IF;
  PERFORM public.ot_routine_sync(r.id);
  SELECT * INTO r FROM public.ot_routines WHERE id = p_routine;
  tpl := jsonb_set(r.template, '{root}', public.ot_routine_adapt_node(r.template->'root', l.id, p_keep_people));
  INSERT INTO public.ot_routines (list_id, title, frequency, next_run_at, ends_at, template)
  VALUES (l.id, r.title, r.frequency,
          CASE WHEN r.next_run_at > now() THEN r.next_run_at ELSE now() + public.ot_routine_step(r.frequency) END,
          r.ends_at, tpl)
  RETURNING id INTO nid;
  PERFORM public.ot_routine_make_template(nid);
  RETURN nid;
END $$;
REVOKE ALL ON FUNCTION public.ot_routine_duplicate(uuid, uuid, boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.ot_routine_duplicate(uuid, uuid, boolean) TO authenticated;

/* ───────── Limpeza de arquivos ───────── */
-- fila: o que precisa sair do armazenamento (só o servidor lê)
CREATE TABLE IF NOT EXISTS public.ot_file_trash (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL,
  provider text NOT NULL,
  storage_path text,
  external_id text,
  connection_id uuid,
  created_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.ot_file_trash ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.ot_file_trash FROM anon, authenticated;
CREATE INDEX IF NOT EXISTS ot_file_trash_ws_idx ON public.ot_file_trash (workspace_id, created_at);

-- todo anexo apagado (direto ou em cascata) entra na fila
CREATE OR REPLACE FUNCTION public.ot_attachments_to_trash() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF OLD.kind = 'file' AND (OLD.storage_path IS NOT NULL OR OLD.external_id IS NOT NULL) THEN
    INSERT INTO public.ot_file_trash (workspace_id, provider, storage_path, external_id, connection_id)
    VALUES (OLD.workspace_id, coalesce(OLD.provider, ''), OLD.storage_path, OLD.external_id, OLD.connection_id);
  END IF;
  RETURN OLD;
END $$;
DROP TRIGGER IF EXISTS ot_attachments_to_trash_trg ON public.ot_attachments;
CREATE TRIGGER ot_attachments_to_trash_trg AFTER DELETE ON public.ot_attachments
  FOR EACH ROW EXECUTE FUNCTION public.ot_attachments_to_trash();

-- antes de apagar uma tarefa: imagem/vídeo dela usado por OUTRA tarefa (ex.: cópias de rotina) passa para essa tarefa
CREATE OR REPLACE FUNCTION public.ot_tasks_keep_shared_files() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE a record; other uuid;
BEGIN
  FOR a IN SELECT id FROM public.ot_attachments WHERE task_id = OLD.id LOOP
    SELECT t.id INTO other FROM public.ot_tasks t
     WHERE t.workspace_id = OLD.workspace_id AND t.id <> OLD.id AND t.archived_at IS NULL
       AND (t.description LIKE '%/api/files/' || a.id || '%' OR t.cover_url = '/api/files/' || a.id)
     ORDER BY t.is_template DESC, t.created_at LIMIT 1;
    IF other IS NOT NULL THEN
      UPDATE public.ot_attachments SET task_id = other, comment_id = NULL WHERE id = a.id;
    END IF;
  END LOOP;
  RETURN OLD;
END $$;
DROP TRIGGER IF EXISTS ot_tasks_keep_shared_files_trg ON public.ot_tasks;
CREATE TRIGGER ot_tasks_keep_shared_files_trg BEFORE DELETE ON public.ot_tasks
  FOR EACH ROW EXECUTE FUNCTION public.ot_tasks_keep_shared_files();
