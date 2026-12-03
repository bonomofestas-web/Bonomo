-- Projetos (OpenTask) · Rotinas (tarefas que se repetem a partir de um MODELO guardado)
--
-- Antes: "Repetir" só criava a próxima tarefa ao CONCLUIR a atual e não copiava subtarefas nem objetivos.
-- Agora: ao virar rotina, a estrutura da tarefa é gravada como modelo (tarefa + subtarefas em qualquer nível,
-- descrições, objetivos, responsáveis, etiquetas, campos, prioridade, estimativa, datas relativas e dependências
-- internas). Uma nova cópia nasce a cada período (dia/semana/mês), concluída a anterior ou não.
-- Não vão para a cópia: atividade, comentários e anexos (o que os usuários acrescentam em cada ocorrência).
-- Editar o modelo só afeta as PRÓXIMAS ocorrências. O gestor pode pausar/retomar.
--
-- Isolamento: ot_routines tem workspace_id (= Master) e list_id; RLS igual às tarefas (membro do workspace e
-- lista numa unidade do usuário). A criação automática roda no banco (pg_cron), sem chamar a Vercel.
-- Idempotente.

/* ───────────── Tabela ───────────── */
CREATE TABLE IF NOT EXISTS public.ot_routines (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES public.ot_workspaces (id) ON DELETE CASCADE,
  list_id uuid NOT NULL REFERENCES public.ot_lists (id) ON DELETE CASCADE,
  source_task_id uuid REFERENCES public.ot_tasks (id) ON DELETE SET NULL,
  title text NOT NULL CHECK (char_length(trim(title)) BETWEEN 1 AND 300),
  frequency text NOT NULL CHECK (frequency IN ('daily', 'weekly', 'monthly')),
  next_run_at timestamptz NOT NULL,
  ends_at timestamptz,
  paused boolean NOT NULL DEFAULT false,
  template jsonb NOT NULL,
  runs_count integer NOT NULL DEFAULT 0,
  last_run_at timestamptz,
  last_task_id uuid REFERENCES public.ot_tasks (id) ON DELETE SET NULL,
  last_error text,
  created_by uuid DEFAULT public.ot_uid() REFERENCES public.collaborators (id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS ot_routines_ws_idx ON public.ot_routines (workspace_id, list_id);
CREATE INDEX IF NOT EXISTS ot_routines_due_idx ON public.ot_routines (next_run_at) WHERE NOT paused;
CREATE UNIQUE INDEX IF NOT EXISTS ot_routines_source_uq ON public.ot_routines (source_task_id) WHERE source_task_id IS NOT NULL;

-- tarefa de origem e cópias apontam para a rotina
ALTER TABLE public.ot_tasks ADD COLUMN IF NOT EXISTS routine_id uuid REFERENCES public.ot_routines (id) ON DELETE SET NULL;
CREATE INDEX IF NOT EXISTS ot_tasks_routine_idx ON public.ot_tasks (routine_id) WHERE routine_id IS NOT NULL;

-- workspace sempre o da lista
CREATE OR REPLACE FUNCTION public.ot_routines_before_write() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  SELECT l.workspace_id INTO NEW.workspace_id FROM public.ot_lists l WHERE l.id = NEW.list_id;
  IF NEW.workspace_id IS NULL THEN RAISE EXCEPTION 'Lista inexistente'; END IF;
  IF TG_OP = 'UPDATE' THEN NEW.updated_at := now(); END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS ot_routines_before_write_trg ON public.ot_routines;
CREATE TRIGGER ot_routines_before_write_trg BEFORE INSERT OR UPDATE ON public.ot_routines
  FOR EACH ROW EXECUTE FUNCTION public.ot_routines_before_write();

ALTER TABLE public.ot_routines ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS ot_routines_select ON public.ot_routines;
DROP POLICY IF EXISTS ot_routines_write ON public.ot_routines;
CREATE POLICY ot_routines_select ON public.ot_routines FOR SELECT TO authenticated
  USING (public.ot_is_member(workspace_id) AND list_id = ANY ((SELECT public.ot_my_list_ids())::uuid[]));
CREATE POLICY ot_routines_write ON public.ot_routines FOR ALL TO authenticated
  USING (public.ot_can_edit(workspace_id) AND list_id = ANY ((SELECT public.ot_my_list_ids())::uuid[]))
  WITH CHECK (public.ot_can_edit(workspace_id) AND list_id = ANY ((SELECT public.ot_my_list_ids())::uuid[]));
GRANT SELECT, INSERT, UPDATE, DELETE ON public.ot_routines TO authenticated;

/* ───────────── Passo da rotina ───────────── */
CREATE OR REPLACE FUNCTION public.ot_routine_step(p_frequency text) RETURNS interval
LANGUAGE sql IMMUTABLE AS $$
  SELECT CASE p_frequency WHEN 'daily' THEN interval '1 day' WHEN 'weekly' THEN interval '7 days' ELSE interval '1 month' END
$$;

/* ───────────── Modelo: fotografia da estrutura da tarefa ─────────────
   Cada nó guarda os dados da tarefa e as datas como deslocamento (segundos) a partir da âncora da tarefa-raiz. */
CREATE OR REPLACE FUNCTION public.ot_routine_node(p_task uuid, p_anchor timestamptz) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY INVOKER SET search_path = public AS $$
DECLARE
  t public.ot_tasks;
  kids jsonb;
BEGIN
  SELECT * INTO t FROM public.ot_tasks WHERE id = p_task AND archived_at IS NULL;
  IF NOT FOUND THEN RETURN NULL; END IF;
  SELECT coalesce(jsonb_agg(n ORDER BY pos), '[]'::jsonb) INTO kids FROM (
    SELECT public.ot_routine_node(c.id, p_anchor) AS n, c.position AS pos
    FROM public.ot_tasks c WHERE c.parent_id = p_task AND c.archived_at IS NULL
  ) x WHERE n IS NOT NULL;
  RETURN jsonb_build_object(
    'key', t.id,
    'title', t.title,
    'description', t.description,
    'priority', t.priority,
    'kind', t.kind,
    'estimate_minutes', t.estimate_minutes,
    'all_day', t.all_day,
    'position', t.position,
    'start_off', CASE WHEN t.start_at IS NULL OR p_anchor IS NULL THEN NULL ELSE extract(epoch FROM t.start_at - p_anchor) END,
    'due_off', CASE WHEN t.due_at IS NULL OR p_anchor IS NULL THEN NULL ELSE extract(epoch FROM t.due_at - p_anchor) END,
    'assignees', coalesce((SELECT jsonb_agg(a.user_id) FROM public.ot_task_assignees a WHERE a.task_id = t.id), '[]'::jsonb),
    'tags', coalesce((SELECT jsonb_agg(g.tag_id) FROM public.ot_task_tags g WHERE g.task_id = t.id), '[]'::jsonb),
    'fields', coalesce((SELECT jsonb_agg(jsonb_build_object('field_id', v.field_id, 'option_id', v.option_id, 'value', v.value)) FROM public.ot_task_field_values v WHERE v.task_id = t.id), '[]'::jsonb),
    'objectives', coalesce((SELECT jsonb_agg(jsonb_build_object('title', o.title, 'assignee_id', o.assignee_id, 'position', o.position) ORDER BY o.position) FROM public.ot_task_objectives o WHERE o.task_id = t.id), '[]'::jsonb),
    'children', kids
  );
END $$;

CREATE OR REPLACE FUNCTION public.ot_routine_snapshot(p_task uuid) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY INVOKER SET search_path = public AS $$
DECLARE
  t public.ot_tasks;
  anchor timestamptz;
  root jsonb;
  deps jsonb;
BEGIN
  SELECT * INTO t FROM public.ot_tasks WHERE id = p_task AND archived_at IS NULL;
  IF NOT FOUND THEN RAISE EXCEPTION 'Tarefa não encontrada'; END IF;
  anchor := coalesce(t.start_at, t.due_at);
  root := public.ot_routine_node(p_task, anchor);
  -- dependências entre tarefas da própria estrutura
  WITH RECURSIVE tree AS (
    SELECT id FROM public.ot_tasks WHERE id = p_task
    UNION ALL
    SELECT c.id FROM public.ot_tasks c JOIN tree ON c.parent_id = tree.id WHERE c.archived_at IS NULL
  )
  SELECT coalesce(jsonb_agg(jsonb_build_object('pred', d.predecessor_id, 'succ', d.successor_id, 'type', d.type, 'lag_days', d.lag_days)), '[]'::jsonb)
    INTO deps
    FROM public.ot_task_dependencies d
    WHERE d.predecessor_id IN (SELECT id FROM tree) AND d.successor_id IN (SELECT id FROM tree);
  RETURN jsonb_build_object('version', 1, 'has_anchor', anchor IS NOT NULL, 'root', root, 'deps', deps);
END $$;

/* ───────────── Criar uma ocorrência a partir do modelo ───────────── */
CREATE OR REPLACE FUNCTION public.ot_routine_spawn_node(p_routine public.ot_routines, p_node jsonb, p_parent uuid, p_run timestamptz, p_map jsonb)
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  nid uuid;
  child jsonb;
  m jsonb := p_map;
  s_at timestamptz;
  d_at timestamptz;
BEGIN
  s_at := CASE WHEN p_node->>'start_off' IS NULL THEN NULL ELSE p_run + make_interval(secs => (p_node->>'start_off')::double precision) END;
  d_at := CASE WHEN p_node->>'due_off' IS NULL THEN NULL ELSE p_run + make_interval(secs => (p_node->>'due_off')::double precision) END;
  IF s_at IS NOT NULL AND d_at IS NOT NULL AND d_at < s_at THEN d_at := s_at; END IF;

  INSERT INTO public.ot_tasks (list_id, parent_id, title, description, priority, kind, start_at, due_at, all_day, estimate_minutes, position, routine_id, created_by)
  VALUES (
    p_routine.list_id, p_parent,
    left(coalesce(nullif(trim(p_node->>'title'), ''), 'Tarefa'), 300),
    coalesce(p_node->>'description', ''),
    coalesce((p_node->>'priority')::public.ot_task_priority, 'none'),
    coalesce(p_node->>'kind', 'task'),
    s_at, d_at,
    coalesce((p_node->>'all_day')::boolean, true),
    (p_node->>'estimate_minutes')::integer,
    coalesce((p_node->>'position')::double precision, 0) + CASE WHEN p_parent IS NULL THEN 0.001 * (p_routine.runs_count + 1) ELSE 0 END,
    CASE WHEN p_parent IS NULL THEN p_routine.id ELSE NULL END,
    p_routine.created_by
  ) RETURNING id INTO nid;

  IF p_node ? 'key' THEN m := m || jsonb_build_object(p_node->>'key', nid); END IF;

  -- responsáveis que ainda fazem parte do workspace
  INSERT INTO public.ot_task_assignees (task_id, user_id)
    SELECT nid, u.value::uuid FROM jsonb_array_elements_text(coalesce(p_node->'assignees', '[]'::jsonb)) u
    WHERE EXISTS (SELECT 1 FROM public.ot_workspace_members wm WHERE wm.workspace_id = p_routine.workspace_id AND wm.user_id = u.value::uuid)
    ON CONFLICT DO NOTHING;
  -- etiquetas que ainda existem
  INSERT INTO public.ot_task_tags (task_id, tag_id)
    SELECT nid, g.value::uuid FROM jsonb_array_elements_text(coalesce(p_node->'tags', '[]'::jsonb)) g
    WHERE EXISTS (SELECT 1 FROM public.ot_tags x WHERE x.id = g.value::uuid)
    ON CONFLICT DO NOTHING;
  -- campos personalizados que ainda existem
  INSERT INTO public.ot_task_field_values (task_id, field_id, option_id, value)
    SELECT nid, (f->>'field_id')::uuid, f->>'option_id', f->'value'
    FROM jsonb_array_elements(coalesce(p_node->'fields', '[]'::jsonb)) f
    WHERE EXISTS (SELECT 1 FROM public.ot_custom_fields cf WHERE cf.id = (f->>'field_id')::uuid)
      AND (f->>'option_id' IS NOT NULL OR (f->'value' IS NOT NULL AND f->'value' <> 'null'::jsonb))
    ON CONFLICT DO NOTHING;
  -- objetivos (sempre em aberto)
  INSERT INTO public.ot_task_objectives (task_id, title, assignee_id, position, created_by)
    SELECT nid, left(o->>'title', 300),
      CASE WHEN EXISTS (SELECT 1 FROM public.ot_workspace_members wm WHERE wm.workspace_id = p_routine.workspace_id AND wm.user_id = (o->>'assignee_id')::uuid)
        THEN (o->>'assignee_id')::uuid ELSE NULL END,
      coalesce((o->>'position')::double precision, 0), p_routine.created_by
    FROM jsonb_array_elements(coalesce(p_node->'objectives', '[]'::jsonb)) o
    WHERE coalesce(trim(o->>'title'), '') <> '';

  FOR child IN SELECT * FROM jsonb_array_elements(coalesce(p_node->'children', '[]'::jsonb)) LOOP
    m := public.ot_routine_spawn_node(p_routine, child, nid, p_run, m);
  END LOOP;
  RETURN m;
END $$;

-- Cria UMA ocorrência no instante p_run e devolve o id da tarefa-raiz criada.
CREATE OR REPLACE FUNCTION public.ot_routine_spawn(p_routine uuid, p_run timestamptz) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  r public.ot_routines;
  m jsonb;
  d jsonb;
  root_key text;
BEGIN
  SELECT * INTO r FROM public.ot_routines WHERE id = p_routine;
  IF NOT FOUND THEN RAISE EXCEPTION 'Rotina não encontrada'; END IF;
  -- modelo sem datas: a ocorrência também não tem datas (a âncora só posiciona quem tinha data)
  m := public.ot_routine_spawn_node(r, r.template->'root', NULL, p_run, '{}'::jsonb);
  root_key := r.template->'root'->>'key';
  FOR d IN SELECT * FROM jsonb_array_elements(coalesce(r.template->'deps', '[]'::jsonb)) LOOP
    IF m ? (d->>'pred') AND m ? (d->>'succ') THEN
      BEGIN
        INSERT INTO public.ot_task_dependencies (predecessor_id, successor_id, type, lag_days)
        VALUES ((m->>(d->>'pred'))::uuid, (m->>(d->>'succ'))::uuid, coalesce(d->>'type', 'FS'), coalesce((d->>'lag_days')::integer, 0));
      EXCEPTION WHEN others THEN NULL; -- dependência inválida no novo contexto não impede a ocorrência
      END;
    END IF;
  END LOOP;
  RETURN (m->>root_key)::uuid;
END $$;

/* ───────────── Execução periódica (pg_cron) ─────────────
   A ocorrência nasce no DIA da próxima execução (fuso de São Paulo), concluída a anterior ou não.
   Atraso (ex.: banco fora do ar): recupera no máximo 3 ocorrências por rotina a cada rodada. */
CREATE OR REPLACE FUNCTION public.ot_routines_run_due() RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  r public.ot_routines;
  n integer := 0;
  i integer;
  tid uuid;
  today date := (now() AT TIME ZONE 'America/Sao_Paulo')::date;
BEGIN
  FOR r IN
    SELECT ro.* FROM public.ot_routines ro
    JOIN public.ot_lists l ON l.id = ro.list_id AND l.archived_at IS NULL
    WHERE NOT ro.paused
      AND (ro.next_run_at AT TIME ZONE 'America/Sao_Paulo')::date <= today
      AND (ro.ends_at IS NULL OR ro.next_run_at <= ro.ends_at)
    FOR UPDATE OF ro SKIP LOCKED
  LOOP
    i := 0;
    WHILE i < 3 AND (r.next_run_at AT TIME ZONE 'America/Sao_Paulo')::date <= today AND (r.ends_at IS NULL OR r.next_run_at <= r.ends_at) LOOP
      BEGIN
        tid := public.ot_routine_spawn(r.id, r.next_run_at);
        UPDATE public.ot_routines
          SET runs_count = runs_count + 1, last_run_at = now(), last_task_id = tid, last_error = NULL,
              next_run_at = next_run_at + public.ot_routine_step(frequency)
          WHERE id = r.id
          RETURNING * INTO r;
        n := n + 1;
      EXCEPTION WHEN others THEN
        UPDATE public.ot_routines SET last_error = left(SQLERRM, 500) WHERE id = r.id;
        EXIT;
      END;
      i := i + 1;
    END LOOP;
  END LOOP;
  RETURN n;
END $$;
REVOKE ALL ON FUNCTION public.ot_routines_run_due() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.ot_routine_spawn(uuid, timestamptz) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.ot_routine_spawn_node(public.ot_routines, jsonb, uuid, timestamptz, jsonb) FROM PUBLIC, anon, authenticated;

/* ───────────── Ações do usuário (respeitam a RLS) ───────────── */
-- Transforma a tarefa em rotina (ou atualiza a frequência e o modelo se já for).
CREATE OR REPLACE FUNCTION public.ot_routine_create(p_task uuid, p_frequency text, p_ends_at timestamptz DEFAULT NULL) RETURNS uuid
LANGUAGE plpgsql SECURITY INVOKER SET search_path = public AS $$
DECLARE
  t public.ot_tasks;
  rid uuid;
  nxt timestamptz;
  step interval;
BEGIN
  IF p_frequency NOT IN ('daily', 'weekly', 'monthly') THEN RAISE EXCEPTION 'Frequência inválida'; END IF;
  SELECT * INTO t FROM public.ot_tasks WHERE id = p_task AND archived_at IS NULL;
  IF NOT FOUND THEN RAISE EXCEPTION 'Tarefa não encontrada'; END IF;
  IF t.parent_id IS NOT NULL THEN RAISE EXCEPTION 'Só tarefas principais viram rotina (a subtarefa vai junto com a tarefa).'; END IF;
  IF NOT public.ot_can_edit(t.workspace_id) THEN RAISE EXCEPTION 'Sem permissão para editar.'; END IF;

  step := public.ot_routine_step(p_frequency);
  nxt := coalesce(t.start_at, t.due_at, date_trunc('day', now())) + step;
  WHILE (nxt AT TIME ZONE 'America/Sao_Paulo')::date <= (now() AT TIME ZONE 'America/Sao_Paulo')::date LOOP
    nxt := nxt + step;
  END LOOP;

  SELECT id INTO rid FROM public.ot_routines WHERE source_task_id = p_task;
  IF rid IS NULL THEN
    INSERT INTO public.ot_routines (list_id, source_task_id, title, frequency, next_run_at, ends_at, template)
    VALUES (t.list_id, t.id, t.title, p_frequency, nxt, p_ends_at, public.ot_routine_snapshot(p_task))
    RETURNING id INTO rid;
  ELSE
    UPDATE public.ot_routines
      SET frequency = p_frequency, next_run_at = nxt, ends_at = coalesce(p_ends_at, ends_at),
          template = public.ot_routine_snapshot(p_task), title = t.title, paused = false
      WHERE id = rid;
  END IF;
  UPDATE public.ot_tasks SET routine_id = rid, recurrence = p_frequency WHERE id = p_task;
  RETURN rid;
END $$;
GRANT EXECUTE ON FUNCTION public.ot_routine_create(uuid, text, timestamptz) TO authenticated;

-- Atualiza o modelo a partir da tarefa de origem (o que já foi criado não muda).
CREATE OR REPLACE FUNCTION public.ot_routine_refresh(p_routine uuid) RETURNS void
LANGUAGE plpgsql SECURITY INVOKER SET search_path = public AS $$
DECLARE r public.ot_routines;
BEGIN
  SELECT * INTO r FROM public.ot_routines WHERE id = p_routine;
  IF NOT FOUND THEN RAISE EXCEPTION 'Rotina não encontrada'; END IF;
  IF r.source_task_id IS NULL THEN RAISE EXCEPTION 'A tarefa de origem foi apagada; edite o modelo pela rotina.'; END IF;
  UPDATE public.ot_routines SET template = public.ot_routine_snapshot(r.source_task_id) WHERE id = p_routine;
END $$;
GRANT EXECUTE ON FUNCTION public.ot_routine_refresh(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.ot_routine_snapshot(uuid) TO authenticated;

/* ───────────── Fim do modelo antigo (criar só ao concluir) ───────────── */
DROP TRIGGER IF EXISTS tasks_recur_trg ON public.ot_tasks;

-- Tarefas que já repetiam no modelo antigo viram rotinas (a mais recente de cada cadeia, ainda não "recorrida").
DO $$
DECLARE
  t public.ot_tasks;
  rid uuid;
  nxt timestamptz;
  step interval;
BEGIN
  FOR t IN
    SELECT * FROM public.ot_tasks
    WHERE recurrence IS NOT NULL AND parent_id IS NULL AND archived_at IS NULL AND recurred_at IS NULL AND routine_id IS NULL
  LOOP
    BEGIN
      step := public.ot_routine_step(t.recurrence);
      nxt := coalesce(t.start_at, t.due_at, date_trunc('day', now())) + step;
      WHILE (nxt AT TIME ZONE 'America/Sao_Paulo')::date <= (now() AT TIME ZONE 'America/Sao_Paulo')::date LOOP
        nxt := nxt + step;
      END LOOP;
      INSERT INTO public.ot_routines (list_id, source_task_id, title, frequency, next_run_at, template, created_by)
      VALUES (t.list_id, t.id, t.title, t.recurrence, nxt, public.ot_routine_snapshot(t.id), t.created_by)
      ON CONFLICT DO NOTHING
      RETURNING id INTO rid;
      IF rid IS NOT NULL THEN UPDATE public.ot_tasks SET routine_id = rid WHERE id = t.id; END IF;
    EXCEPTION WHEN others THEN
      RAISE WARNING 'Rotina não migrada para a tarefa %: %', t.id, SQLERRM;
    END;
  END LOOP;
END $$;

/* ───────────── Agendamento (a cada 15 minutos) ───────────── */
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_available_extensions WHERE name = 'pg_cron') THEN
    CREATE EXTENSION IF NOT EXISTS pg_cron;
    IF EXISTS (SELECT 1 FROM cron.job WHERE jobname = 'ot-routines-tick') THEN
      PERFORM cron.unschedule('ot-routines-tick');
    END IF;
    PERFORM cron.schedule('ot-routines-tick', '*/15 * * * *', 'SELECT public.ot_routines_run_due()');
  END IF;
EXCEPTION WHEN others THEN
  RAISE WARNING 'pg_cron indisponível; rotinas não agendadas: %', SQLERRM;
END $$;
