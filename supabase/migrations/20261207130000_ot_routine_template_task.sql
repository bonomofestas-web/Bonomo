-- Projetos · o MODELO da rotina passa a ser uma tarefa de verdade, escondida (abre no mesmo modal das tarefas)
-- e objetivo com responsável só pode ser marcado/desmarcado por ele.
-- Escondido por padrão no próprio banco: a política de leitura só mostra o modelo quando a tela de edição da
-- rotina envia o cabeçalho x-f5-routine = id da rotina. Listas, buscas, contadores e "Meus afazeres" não o veem.
-- Idempotente.

ALTER TABLE public.ot_tasks ADD COLUMN IF NOT EXISTS is_template boolean NOT NULL DEFAULT false;
ALTER TABLE public.ot_routines ADD COLUMN IF NOT EXISTS template_task_id uuid REFERENCES public.ot_tasks (id) ON DELETE SET NULL;

CREATE OR REPLACE FUNCTION public.ot_routine_scope() RETURNS text
LANGUAGE sql STABLE AS $$
  SELECT coalesce(nullif(current_setting('request.headers', true), '')::json ->> 'x-f5-routine', '')
$$;
GRANT EXECUTE ON FUNCTION public.ot_routine_scope() TO authenticated, anon;

DROP POLICY IF EXISTS ot_tasks_select ON public.ot_tasks;
CREATE POLICY ot_tasks_select ON public.ot_tasks FOR SELECT TO authenticated
  USING (public.ot_is_member(workspace_id) AND archived_at IS NULL AND list_id = ANY ((SELECT public.ot_my_list_ids())::uuid[])
         AND (NOT is_template OR routine_id::text = (SELECT public.ot_routine_scope())));

-- subtarefas do modelo também são modelo; a marca não muda depois
CREATE OR REPLACE FUNCTION public.ot_tasks_template_mark() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE p public.ot_tasks; making text;
BEGIN
  IF TG_OP = 'UPDATE' THEN NEW.is_template := OLD.is_template; RETURN NEW; END IF;
  NEW.is_template := false;
  IF NEW.parent_id IS NOT NULL THEN
    SELECT * INTO p FROM public.ot_tasks WHERE id = NEW.parent_id;
    IF p.is_template THEN NEW.is_template := true; NEW.routine_id := p.routine_id; END IF;
  END IF;
  making := coalesce(current_setting('f5.routine_template', true), '');
  IF making <> '' THEN NEW.is_template := true; NEW.routine_id := making::uuid; END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS ot_tasks_template_mark_trg ON public.ot_tasks;
CREATE TRIGGER ot_tasks_template_mark_trg BEFORE INSERT OR UPDATE ON public.ot_tasks
  FOR EACH ROW EXECUTE FUNCTION public.ot_tasks_template_mark();

-- cria a tarefa-modelo a partir da fotografia guardada na rotina
CREATE OR REPLACE FUNCTION public.ot_routine_make_template(p_routine uuid) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE r public.ot_routines; m jsonb; d jsonb; old uuid; tid uuid; anchor timestamptz;
BEGIN
  SELECT * INTO r FROM public.ot_routines WHERE id = p_routine;
  IF NOT FOUND THEN RAISE EXCEPTION 'Rotina não encontrada'; END IF;
  old := r.template_task_id;
  anchor := r.next_run_at - public.ot_routine_step(r.frequency);
  PERFORM set_config('f5.routine_template', r.id::text, true);
  m := public.ot_routine_spawn_node(r, r.template->'root', NULL, anchor, '{}'::jsonb);
  FOR d IN SELECT * FROM jsonb_array_elements(coalesce(r.template->'deps', '[]'::jsonb)) LOOP
    IF m ? (d->>'pred') AND m ? (d->>'succ') THEN
      BEGIN
        INSERT INTO public.ot_task_dependencies (predecessor_id, successor_id, type, lag_days)
        VALUES ((m->>(d->>'pred'))::uuid, (m->>(d->>'succ'))::uuid, coalesce(d->>'type', 'FS'), coalesce((d->>'lag_days')::integer, 0));
      EXCEPTION WHEN others THEN NULL;
      END;
    END IF;
  END LOOP;
  PERFORM set_config('f5.routine_template', '', true);
  tid := (m->>(r.template->'root'->>'key'))::uuid;
  UPDATE public.ot_routines SET template_task_id = tid, template = public.ot_routine_snapshot(tid) WHERE id = p_routine;
  IF old IS NOT NULL THEN DELETE FROM public.ot_tasks WHERE id = old AND is_template; END IF;
  RETURN tid;
END $$;
REVOKE ALL ON FUNCTION public.ot_routine_make_template(uuid) FROM PUBLIC, anon, authenticated;

-- atualiza a fotografia (e o nome) a partir da tarefa-modelo editada
CREATE OR REPLACE FUNCTION public.ot_routine_sync(p_routine uuid) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE r public.ot_routines; t public.ot_tasks;
BEGIN
  SELECT * INTO r FROM public.ot_routines WHERE id = p_routine;
  IF NOT FOUND THEN RETURN; END IF;
  -- chamada pelo usuário: só da própria conta e unidades; pelo agendador (sem usuário) segue
  IF public.ot_uid() IS NOT NULL AND NOT (public.ot_is_member(r.workspace_id) AND r.list_id = ANY (public.ot_my_list_ids())) THEN
    RAISE EXCEPTION 'Sem acesso a esta rotina.';
  END IF;
  SELECT * INTO t FROM public.ot_tasks WHERE id = r.template_task_id AND archived_at IS NULL;
  IF NOT FOUND THEN RETURN; END IF;
  UPDATE public.ot_routines SET template = public.ot_routine_snapshot(t.id), title = t.title WHERE id = p_routine;
END $$;
GRANT EXECUTE ON FUNCTION public.ot_routine_sync(uuid) TO authenticated;

-- cada ocorrência nasce da tarefa-modelo como está agora
CREATE OR REPLACE FUNCTION public.ot_routine_spawn(p_routine uuid, p_run timestamptz) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE r public.ot_routines; m jsonb; d jsonb;
BEGIN
  PERFORM public.ot_routine_sync(p_routine);
  SELECT * INTO r FROM public.ot_routines WHERE id = p_routine;
  IF NOT FOUND THEN RAISE EXCEPTION 'Rotina não encontrada'; END IF;
  m := public.ot_routine_spawn_node(r, r.template->'root', NULL, p_run, '{}'::jsonb);
  FOR d IN SELECT * FROM jsonb_array_elements(coalesce(r.template->'deps', '[]'::jsonb)) LOOP
    IF m ? (d->>'pred') AND m ? (d->>'succ') THEN
      BEGIN
        INSERT INTO public.ot_task_dependencies (predecessor_id, successor_id, type, lag_days)
        VALUES ((m->>(d->>'pred'))::uuid, (m->>(d->>'succ'))::uuid, coalesce(d->>'type', 'FS'), coalesce((d->>'lag_days')::integer, 0));
      EXCEPTION WHEN others THEN NULL;
      END;
    END IF;
  END LOOP;
  RETURN (m->>(r.template->'root'->>'key'))::uuid;
END $$;
REVOKE ALL ON FUNCTION public.ot_routine_spawn(uuid, timestamptz) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.ot_routine_create(p_task uuid, p_frequency text, p_ends_at timestamptz DEFAULT NULL) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE t public.ot_tasks; rid uuid; nxt timestamptz; step interval;
BEGIN
  IF p_frequency NOT IN ('daily', 'weekly', 'monthly') THEN RAISE EXCEPTION 'Frequência inválida'; END IF;
  SELECT * INTO t FROM public.ot_tasks WHERE id = p_task AND archived_at IS NULL AND NOT is_template;
  IF NOT FOUND OR NOT (t.list_id = ANY (public.ot_my_list_ids())) THEN RAISE EXCEPTION 'Tarefa não encontrada'; END IF;
  IF t.parent_id IS NOT NULL THEN RAISE EXCEPTION 'Só tarefas principais viram rotina (a subtarefa vai junto com a tarefa).'; END IF;
  IF NOT public.ot_can_edit(t.workspace_id) THEN RAISE EXCEPTION 'Sem permissão para editar.'; END IF;
  step := public.ot_routine_step(p_frequency);
  nxt := coalesce(t.start_at, t.due_at, date_trunc('day', now())) + step;
  WHILE (nxt AT TIME ZONE 'America/Sao_Paulo')::date <= (now() AT TIME ZONE 'America/Sao_Paulo')::date LOOP nxt := nxt + step; END LOOP;
  SELECT id INTO rid FROM public.ot_routines WHERE source_task_id = p_task;
  IF rid IS NULL THEN
    INSERT INTO public.ot_routines (list_id, source_task_id, title, frequency, next_run_at, ends_at, template)
    VALUES (t.list_id, t.id, t.title, p_frequency, nxt, p_ends_at, public.ot_routine_snapshot(p_task))
    RETURNING id INTO rid;
  ELSE
    UPDATE public.ot_routines SET frequency = p_frequency, next_run_at = nxt, ends_at = coalesce(p_ends_at, ends_at),
      template = public.ot_routine_snapshot(p_task), title = t.title, paused = false WHERE id = rid;
  END IF;
  UPDATE public.ot_tasks SET routine_id = rid, recurrence = p_frequency WHERE id = p_task;
  PERFORM public.ot_routine_make_template(rid);
  RETURN rid;
END $$;
GRANT EXECUTE ON FUNCTION public.ot_routine_create(uuid, text, timestamptz) TO authenticated;

-- "puxar de novo da tarefa de origem": refaz o modelo
CREATE OR REPLACE FUNCTION public.ot_routine_refresh(p_routine uuid) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE r public.ot_routines;
BEGIN
  SELECT * INTO r FROM public.ot_routines WHERE id = p_routine;
  IF NOT FOUND OR NOT (public.ot_can_edit(r.workspace_id) AND r.list_id = ANY (public.ot_my_list_ids())) THEN RAISE EXCEPTION 'Rotina não encontrada'; END IF;
  IF r.source_task_id IS NULL THEN RAISE EXCEPTION 'A tarefa de origem foi apagada; edite o modelo pela rotina.'; END IF;
  UPDATE public.ot_routines SET template = public.ot_routine_snapshot(r.source_task_id) WHERE id = p_routine;
  PERFORM public.ot_routine_make_template(p_routine);
END $$;
GRANT EXECUTE ON FUNCTION public.ot_routine_refresh(uuid) TO authenticated;

-- excluir a rotina apaga o modelo escondido junto
CREATE OR REPLACE FUNCTION public.ot_routines_drop_template() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  -- depois da exclusão: apagar a tarefa-modelo (subtarefas saem em cascata)
  DELETE FROM public.ot_tasks WHERE id = OLD.template_task_id AND is_template;
  RETURN OLD;
END $$;
DROP TRIGGER IF EXISTS ot_routines_drop_template_trg ON public.ot_routines;
CREATE TRIGGER ot_routines_drop_template_trg AFTER DELETE ON public.ot_routines
  FOR EACH ROW EXECUTE FUNCTION public.ot_routines_drop_template();

create or replace function public.ot_task_objectives_guard() returns trigger
language plpgsql security definer set search_path = public as $$
declare ws uuid;
begin
  if tg_op = 'INSERT' then
    select workspace_id into ws from public.ot_tasks where id = new.task_id;
    if ws is null then raise exception 'Tarefa inexistente'; end if;
    new.workspace_id := ws;
  end if;
  if new.assignee_id is not null and not exists (
    select 1 from public.ot_workspace_members m where m.workspace_id = new.workspace_id and m.user_id = new.assignee_id
  ) then
    raise exception 'A pessoa não faz parte do workspace';
  end if;
  if tg_op = 'UPDATE' then
    -- objetivo com responsável: só ele marca ou desmarca (servidor/agendador não têm usuário e seguem)
    if (new.done_at is null) <> (old.done_at is null) and old.assignee_id is not null
       and public.ot_uid() is not null and public.ot_uid() <> old.assignee_id then
      raise exception 'Somente o responsável por este objetivo pode marcá-lo.';
    end if;
    if new.done_at is not null and old.done_at is null then new.done_by := coalesce(public.ot_uid(), new.done_by); end if;
    if new.done_at is null then new.done_by := null; end if;
  elsif new.done_at is not null then
    new.done_by := coalesce(public.ot_uid(), new.done_by);
  end if;
  return new;
end $$;

-- modelo de rotina não aparece em Arquivados nem avisa ninguém
CREATE OR REPLACE FUNCTION public.ot_list_archived_tasks(p_ws uuid)
RETURNS TABLE (id uuid, title text, list_id uuid, list_name text, space_name text, parent_id uuid, archived_at timestamptz, archived_by_name text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT t.id, t.title, t.list_id, l.name, s.name, t.parent_id, t.archived_at, p.name
  FROM public.ot_tasks t
  JOIN public.ot_lists l ON l.id = t.list_id
  JOIN public.ot_spaces s ON s.id = l.space_id
  LEFT JOIN public.ot_profiles p ON p.id = t.archived_by
  LEFT JOIN public.ot_tasks par ON par.id = t.parent_id
  WHERE NOT t.is_template AND t.workspace_id = p_ws AND t.archived_at IS NOT NULL AND public.ot_is_member(p_ws)
    AND s.venue_id = ANY (public.ot_my_venue_ids())
    AND (par.id IS NULL OR par.archived_at IS NULL)
  ORDER BY t.archived_at DESC
$$;

CREATE OR REPLACE FUNCTION public.ot_notifications_forward() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  m uuid;
  t_title text;
  t_list uuid;
  actor_name text;
  v_title text;
  v_body text;
  v_key text;
BEGIN
  IF EXISTS (SELECT 1 FROM public.ot_tasks x WHERE x.id = NEW.task_id AND x.is_template) THEN RETURN NEW; END IF;
  IF NEW.user_id IS NULL OR NEW.workspace_id IS NULL THEN RETURN NULL; END IF;
  -- nunca avisa a própria pessoa
  IF NEW.actor_id IS NOT NULL AND NEW.user_id = NEW.actor_id THEN RETURN NULL; END IF;
  -- autor = quem está logado (impede gravar aviso em nome de outra pessoa)
  IF NEW.actor_id IS NOT NULL AND NEW.actor_id IS DISTINCT FROM public.ot_uid() THEN RETURN NULL; END IF;

  SELECT w.master_id INTO m FROM public.ot_workspaces w WHERE w.id = NEW.workspace_id;
  -- só dentro do próprio Master, e só para quem tem acesso ao OpenTask
  IF m IS NULL OR m IS DISTINCT FROM public.f5_current_master_id() THEN RETURN NULL; END IF;
  IF NOT EXISTS (
    SELECT 1 FROM public.collaborators c
    WHERE c.id = NEW.user_id AND COALESCE(c.master_id, c.id) = m AND public.ot_collab_role(c.id) IS NOT NULL
  ) THEN RETURN NULL; END IF;

  SELECT t.title, t.list_id INTO t_title, t_list FROM public.ot_tasks t WHERE t.id = NEW.task_id AND t.workspace_id = NEW.workspace_id;
  -- tarefa de outro workspace (id adivinhado): não gera aviso
  IF NEW.task_id IS NOT NULL AND t_list IS NULL THEN RETURN NULL; END IF;
  SELECT split_part(COALESCE(NULLIF(trim(c.name), ''), c.email, 'Alguém'), ' ', 1) INTO actor_name
    FROM public.collaborators c WHERE c.id = NEW.actor_id;
  actor_name := COALESCE(actor_name, 'Alguém');

  v_title := CASE NEW.type
    WHEN 'assigned' THEN actor_name || ' atribuiu uma tarefa a você'
    WHEN 'due_changed' THEN 'Prazo de tarefa alterado'
    WHEN 'mention' THEN actor_name || ' mencionou você'
    WHEN 'comment' THEN actor_name || ' comentou numa tarefa sua'
    ELSE 'Atualização no OpenTask'
  END;
  v_body := COALESCE(t_title, 'Tarefa');

  v_key := 'ot:' || NEW.type || ':' || COALESCE(NEW.task_id::text, '-') || ':' || CASE
    WHEN NEW.comment_id IS NOT NULL THEN NEW.comment_id::text
    -- arrastar na timeline muda vários prazos seguidos: um aviso por tarefa a cada minuto
    WHEN NEW.type = 'due_changed' THEN to_char(now(), 'YYYYMMDDHH24MI')
    ELSE to_char(clock_timestamp(), 'YYYYMMDDHH24MISSMS')
  END;

  INSERT INTO public.notifications (master_id, recipient_id, type, title, body, entity_type, entity_id, payload, dedupe_key)
  VALUES (
    m, NEW.user_id, 'opentask', v_title, v_body, 'ot_task', NEW.task_id::text,
    COALESCE(NEW.payload, '{}'::jsonb) || jsonb_build_object(
      'kind', NEW.type, 'taskId', NEW.task_id, 'listId', t_list, 'commentId', NEW.comment_id,
      'workspaceId', NEW.workspace_id, 'actorId', NEW.actor_id
    ),
    v_key
  )
  ON CONFLICT (recipient_id, dedupe_key) WHERE dedupe_key IS NOT NULL DO NOTHING;
  RETURN NULL;
END $$;

-- rotinas já existentes ganham a tarefa-modelo
DO $$
DECLARE r record;
BEGIN
  FOR r IN SELECT id FROM public.ot_routines WHERE template_task_id IS NULL LOOP
    BEGIN
      PERFORM public.ot_routine_make_template(r.id);
    EXCEPTION WHEN others THEN
      PERFORM set_config('f5.routine_template', '', true);
      RAISE WARNING 'Modelo não criado para a rotina %: %', r.id, SQLERRM;
    END;
  END LOOP;
END $$;
