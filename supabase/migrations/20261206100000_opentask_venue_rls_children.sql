-- Projetos (OpenTask) · isolamento por UNIDADE nas tabelas filhas das tarefas
--
-- Antes: espaços, pastas, listas, tarefas e leitura de comentários/anexos já filtravam pelas unidades do usuário
-- (ot_my_list_ids). As tabelas abaixo ainda filtravam só por workspace (= Master), então um membro da unidade A
-- conseguia ler/gravar responsáveis, etiquetas, campos, vínculos, objetivos e atividade de tarefas da unidade B
-- pelo id. O tempo real segue a RLS, então esses eventos também vazavam entre unidades.
--
-- Agora: a linha só é visível/gravável se a tarefa (ou a lista) estiver numa unidade do usuário.
-- Padrão de desempenho: (SELECT public.ot_my_list_ids()) vira InitPlan e roda uma vez por consulta.
-- Idempotente: DROP POLICY IF EXISTS + CREATE.

/* ───────────── Tabelas ligadas à tarefa (task_id) ───────────── */
DO $$
DECLARE
  t text;
  vis text := 'exists (select 1 from public.ot_tasks x where x.id = task_id and x.list_id = any ((select public.ot_my_list_ids())::uuid[]))';
BEGIN
  FOREACH t IN ARRAY ARRAY['ot_task_assignees', 'ot_task_tags'] LOOP
    EXECUTE format('drop policy if exists %I on public.%I', t || '_select', t);
    EXECUTE format('drop policy if exists %I on public.%I', t || '_insert', t);
    EXECUTE format('drop policy if exists %I on public.%I', t || '_update', t);
    EXECUTE format('drop policy if exists %I on public.%I', t || '_delete', t);
    EXECUTE format('create policy %I on public.%I for select to authenticated using (public.ot_is_member(workspace_id) and %s)', t || '_select', t, vis);
    EXECUTE format('create policy %I on public.%I for insert to authenticated with check (public.ot_can_edit(workspace_id) and %s)', t || '_insert', t, vis);
    EXECUTE format('create policy %I on public.%I for update to authenticated using (public.ot_can_edit(workspace_id) and %s) with check (public.ot_can_edit(workspace_id) and %s)', t || '_update', t, vis, vis);
    EXECUTE format('create policy %I on public.%I for delete to authenticated using (public.ot_can_edit(workspace_id) and %s)', t || '_delete', t, vis);
  END LOOP;

  FOREACH t IN ARRAY ARRAY['ot_task_field_values', 'ot_task_links', 'ot_task_objectives'] LOOP
    EXECUTE format('drop policy if exists %I on public.%I', t || '_select', t);
    EXECUTE format('drop policy if exists %I on public.%I', t || '_write', t);
    EXECUTE format('create policy %I on public.%I for select to authenticated using (public.ot_is_member(workspace_id) and %s)', t || '_select', t, vis);
    EXECUTE format('create policy %I on public.%I for all to authenticated using (public.ot_can_edit(workspace_id) and %s) with check (public.ot_can_edit(workspace_id) and %s)', t || '_write', t, vis, vis);
  END LOOP;

  -- atividade: só leitura pelo cliente (gravada por gatilhos)
  DROP POLICY IF EXISTS ot_activity_select ON public.ot_activity;
  EXECUTE format('create policy ot_activity_select on public.ot_activity for select to authenticated using (public.ot_is_member(workspace_id) and %s)', vis);

  -- comentários: escrever só em tarefa de unidade visível
  DROP POLICY IF EXISTS ot_comments_insert ON public.ot_comments;
  DROP POLICY IF EXISTS ot_comments_update ON public.ot_comments;
  DROP POLICY IF EXISTS ot_comments_delete ON public.ot_comments;
  EXECUTE format('create policy ot_comments_insert on public.ot_comments for insert to authenticated with check (public.ot_is_member(workspace_id) and author_id = public.ot_uid() and %s)', vis);
  EXECUTE format('create policy ot_comments_update on public.ot_comments for update to authenticated using (author_id = public.ot_uid() and %s) with check (author_id = public.ot_uid() and %s)', vis, vis);
  EXECUTE format('create policy ot_comments_delete on public.ot_comments for delete to authenticated using ((author_id = public.ot_uid() or public.ot_has_role(workspace_id, array[''owner'', ''admin'']::public.ot_member_role[])) and %s)', vis);

  -- anexos
  DROP POLICY IF EXISTS ot_attachments_insert ON public.ot_attachments;
  DROP POLICY IF EXISTS ot_attachments_update ON public.ot_attachments;
  DROP POLICY IF EXISTS ot_attachments_delete ON public.ot_attachments;
  EXECUTE format('create policy ot_attachments_insert on public.ot_attachments for insert to authenticated with check (public.ot_can_edit(workspace_id) and %s)', vis);
  EXECUTE format('create policy ot_attachments_update on public.ot_attachments for update to authenticated using (public.ot_can_edit(workspace_id) and %s) with check (public.ot_can_edit(workspace_id) and %s)', vis, vis);
  EXECUTE format('create policy ot_attachments_delete on public.ot_attachments for delete to authenticated using (public.ot_can_edit(workspace_id) and %s)', vis);
END $$;

/* ───────────── Dependências: as duas pontas precisam estar visíveis ───────────── */
DROP POLICY IF EXISTS ot_task_dependencies_select ON public.ot_task_dependencies;
DROP POLICY IF EXISTS ot_task_dependencies_insert ON public.ot_task_dependencies;
DROP POLICY IF EXISTS ot_task_dependencies_update ON public.ot_task_dependencies;
DROP POLICY IF EXISTS ot_task_dependencies_delete ON public.ot_task_dependencies;
CREATE POLICY ot_task_dependencies_select ON public.ot_task_dependencies FOR SELECT TO authenticated
  USING (public.ot_is_member(workspace_id)
    AND EXISTS (SELECT 1 FROM public.ot_tasks x WHERE x.id = predecessor_id AND x.list_id = ANY ((SELECT public.ot_my_list_ids())::uuid[])));
CREATE POLICY ot_task_dependencies_insert ON public.ot_task_dependencies FOR INSERT TO authenticated
  WITH CHECK (public.ot_can_edit(workspace_id)
    AND EXISTS (SELECT 1 FROM public.ot_tasks x WHERE x.id = predecessor_id AND x.list_id = ANY ((SELECT public.ot_my_list_ids())::uuid[]))
    AND EXISTS (SELECT 1 FROM public.ot_tasks x WHERE x.id = successor_id AND x.list_id = ANY ((SELECT public.ot_my_list_ids())::uuid[])));
CREATE POLICY ot_task_dependencies_update ON public.ot_task_dependencies FOR UPDATE TO authenticated
  USING (public.ot_can_edit(workspace_id)
    AND EXISTS (SELECT 1 FROM public.ot_tasks x WHERE x.id = predecessor_id AND x.list_id = ANY ((SELECT public.ot_my_list_ids())::uuid[])))
  WITH CHECK (public.ot_can_edit(workspace_id)
    AND EXISTS (SELECT 1 FROM public.ot_tasks x WHERE x.id = predecessor_id AND x.list_id = ANY ((SELECT public.ot_my_list_ids())::uuid[])));
CREATE POLICY ot_task_dependencies_delete ON public.ot_task_dependencies FOR DELETE TO authenticated
  USING (public.ot_can_edit(workspace_id)
    AND EXISTS (SELECT 1 FROM public.ot_tasks x WHERE x.id = predecessor_id AND x.list_id = ANY ((SELECT public.ot_my_list_ids())::uuid[])));

/* ───────────── Estrutura por lista (etiquetas, campos, etapas) ───────────── */
DROP POLICY IF EXISTS ot_tags_select ON public.ot_tags;
DROP POLICY IF EXISTS ot_tags_insert ON public.ot_tags;
DROP POLICY IF EXISTS ot_tags_update ON public.ot_tags;
DROP POLICY IF EXISTS ot_tags_delete ON public.ot_tags;
CREATE POLICY ot_tags_select ON public.ot_tags FOR SELECT TO authenticated
  USING (public.ot_is_member(workspace_id) AND list_id = ANY ((SELECT public.ot_my_list_ids())::uuid[]));
CREATE POLICY ot_tags_insert ON public.ot_tags FOR INSERT TO authenticated
  WITH CHECK (public.ot_can_edit(workspace_id) AND list_id = ANY ((SELECT public.ot_my_list_ids())::uuid[]));
CREATE POLICY ot_tags_update ON public.ot_tags FOR UPDATE TO authenticated
  USING (public.ot_can_edit(workspace_id) AND list_id = ANY ((SELECT public.ot_my_list_ids())::uuid[]))
  WITH CHECK (public.ot_can_edit(workspace_id) AND list_id = ANY ((SELECT public.ot_my_list_ids())::uuid[]));
CREATE POLICY ot_tags_delete ON public.ot_tags FOR DELETE TO authenticated
  USING (public.ot_can_edit(workspace_id) AND list_id = ANY ((SELECT public.ot_my_list_ids())::uuid[]));

DROP POLICY IF EXISTS ot_custom_fields_select ON public.ot_custom_fields;
DROP POLICY IF EXISTS ot_custom_fields_write ON public.ot_custom_fields;
CREATE POLICY ot_custom_fields_select ON public.ot_custom_fields FOR SELECT TO authenticated
  USING (public.ot_is_member(workspace_id) AND list_id = ANY ((SELECT public.ot_my_list_ids())::uuid[]));
CREATE POLICY ot_custom_fields_write ON public.ot_custom_fields FOR ALL TO authenticated
  USING (public.ot_member_can(workspace_id, 'structure') AND list_id = ANY ((SELECT public.ot_my_list_ids())::uuid[]))
  WITH CHECK (public.ot_member_can(workspace_id, 'structure') AND list_id = ANY ((SELECT public.ot_my_list_ids())::uuid[]));

DROP POLICY IF EXISTS ot_statuses_select ON public.ot_statuses;
DROP POLICY IF EXISTS ot_statuses_insert ON public.ot_statuses;
DROP POLICY IF EXISTS ot_statuses_update ON public.ot_statuses;
DROP POLICY IF EXISTS ot_statuses_delete ON public.ot_statuses;
CREATE POLICY ot_statuses_select ON public.ot_statuses FOR SELECT TO authenticated
  USING (public.ot_is_member(workspace_id) AND list_id = ANY ((SELECT public.ot_my_list_ids())::uuid[]));
CREATE POLICY ot_statuses_insert ON public.ot_statuses FOR INSERT TO authenticated
  WITH CHECK (public.ot_member_can(workspace_id, 'structure') AND list_id = ANY ((SELECT public.ot_my_list_ids())::uuid[]));
CREATE POLICY ot_statuses_update ON public.ot_statuses FOR UPDATE TO authenticated
  USING (public.ot_member_can(workspace_id, 'structure') AND list_id = ANY ((SELECT public.ot_my_list_ids())::uuid[]))
  WITH CHECK (public.ot_member_can(workspace_id, 'structure') AND list_id = ANY ((SELECT public.ot_my_list_ids())::uuid[]));
CREATE POLICY ot_statuses_delete ON public.ot_statuses FOR DELETE TO authenticated
  USING (public.ot_has_role(workspace_id, ARRAY['owner', 'admin']::public.ot_member_role[]) AND list_id = ANY ((SELECT public.ot_my_list_ids())::uuid[]));

/* ───────────── Arquivar exige a permissão "excluir tarefas" (também pela API direta) ───────────── */
CREATE OR REPLACE FUNCTION public.ot_tasks_archive_guard() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NEW.archived_at IS DISTINCT FROM OLD.archived_at
     AND public.ot_uid() IS NOT NULL
     AND NOT public.ot_member_can(NEW.workspace_id, 'tasks_delete') THEN
    RAISE EXCEPTION 'Sem permissão para arquivar tarefas' USING errcode = '42501';
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS ot_tasks_archive_guard ON public.ot_tasks;
CREATE TRIGGER ot_tasks_archive_guard BEFORE UPDATE OF archived_at ON public.ot_tasks
  FOR EACH ROW EXECUTE FUNCTION public.ot_tasks_archive_guard();

/* ───────────── Aviso: o título só vem de tarefa do mesmo workspace ───────────── */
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

/* ───────────── Tempo real: valores de campos personalizados ───────────── */
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime')
     AND NOT EXISTS (SELECT 1 FROM pg_publication_tables WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = 'ot_task_field_values') THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.ot_task_field_values;
  END IF;
END $$;
