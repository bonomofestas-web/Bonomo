-- Projetos · mover pasta/lista para OUTRA UNIDADE: só o gestor, com aviso e desatribuição de quem não tem acesso.
-- Idempotente.

-- a pessoa tem acesso à unidade? (mesma regra de ot_my_venue_ids, para qualquer colaborador)
CREATE OR REPLACE FUNCTION public.ot_user_has_venue(p_user uuid, p_venue uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  WITH me AS (
    SELECT c.id, c.venue_ids, c.venue_id::text AS venue_one, COALESCE(c.master_id, c.id) AS master, public.ot_collab_role(c.id) AS role
    FROM public.collaborators c WHERE c.id = p_user
  ),
  tenant AS (SELECT v.id FROM public.venues v, me WHERE v.master_id = me.master),
  assigned AS (
    SELECT t.id FROM tenant t, me
    WHERE me.role IS NOT NULL AND (me.role = 'owner' OR t.id = ANY (COALESCE(me.venue_ids, '{}'))
      OR (COALESCE(cardinality(me.venue_ids), 0) = 0 AND t.id::text = me.venue_one))
  )
  SELECT EXISTS (SELECT 1 FROM assigned WHERE id = p_venue)
      OR (NOT EXISTS (SELECT 1 FROM assigned) AND EXISTS (SELECT 1 FROM tenant t, me WHERE t.id = p_venue AND me.role IS NOT NULL))
$$;
REVOKE ALL ON FUNCTION public.ot_user_has_venue(uuid, uuid) FROM PUBLIC, anon, authenticated;

-- listas que vão junto (a lista, ou todas as listas da pasta)
CREATE OR REPLACE FUNCTION public.ot_node_list_ids(p_node text, p_id uuid) RETURNS uuid[]
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT COALESCE(array_agg(id), '{}') FROM public.ot_lists WHERE CASE WHEN p_node = 'folder' THEN folder_id = p_id ELSE id = p_id END
$$;
REVOKE ALL ON FUNCTION public.ot_node_list_ids(text, uuid) FROM PUBLIC, anon, authenticated;

-- quem será desatribuído ao levar para a unidade do espaço de destino (somente gestor)
CREATE OR REPLACE FUNCTION public.ot_move_preview(p_node text, p_id uuid, p_space uuid) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE s public.ot_spaces; lists uuid[]; src_venue uuid; names jsonb; tasks_n int;
BEGIN
  SELECT * INTO s FROM public.ot_spaces WHERE id = p_space;
  IF NOT FOUND OR NOT public.ot_is_member(s.workspace_id) OR NOT (s.venue_id = ANY (public.ot_my_venue_ids())) THEN
    RAISE EXCEPTION 'Destino indisponível.';
  END IF;
  SELECT sp.venue_id INTO src_venue FROM public.ot_spaces sp WHERE sp.id =
    CASE WHEN p_node = 'folder' THEN (SELECT space_id FROM public.ot_folders WHERE id = p_id AND workspace_id = s.workspace_id)
         ELSE (SELECT space_id FROM public.ot_lists WHERE id = p_id AND workspace_id = s.workspace_id) END;
  IF src_venue IS NULL OR NOT (src_venue = ANY (public.ot_my_venue_ids())) THEN RAISE EXCEPTION 'Item não encontrado.'; END IF;
  lists := public.ot_node_list_ids(p_node, p_id);
  SELECT count(*) INTO tasks_n FROM public.ot_tasks WHERE list_id = ANY (lists) AND NOT is_template AND archived_at IS NULL;
  SELECT COALESCE(jsonb_agg(c.name ORDER BY c.name), '[]') INTO names FROM public.collaborators c
   WHERE c.id IN (
     SELECT a.user_id FROM public.ot_task_assignees a JOIN public.ot_tasks t ON t.id = a.task_id WHERE t.list_id = ANY (lists)
     UNION SELECT o.assignee_id FROM public.ot_task_objectives o JOIN public.ot_tasks t ON t.id = o.task_id WHERE t.list_id = ANY (lists) AND o.assignee_id IS NOT NULL
   ) AND NOT public.ot_user_has_venue(c.id, s.venue_id);
  RETURN jsonb_build_object('crossUnit', src_venue <> s.venue_id,
    'canMove', src_venue = s.venue_id OR public.ot_has_role(s.workspace_id, array['owner', 'admin']::public.ot_member_role[]),
    'venueName', (SELECT name FROM public.venues WHERE id = s.venue_id), 'people', names, 'tasks', tasks_n);
END $$;
REVOKE ALL ON FUNCTION public.ot_move_preview(text, uuid, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.ot_move_preview(text, uuid, uuid) TO authenticated;

-- trava e limpeza no próprio banco: vale para qualquer caminho que troque o espaço
CREATE OR REPLACE FUNCTION public.ot_node_unit_guard() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_old uuid; v_new uuid;
BEGIN
  IF NEW.space_id IS NOT DISTINCT FROM OLD.space_id THEN RETURN NEW; END IF;
  SELECT venue_id INTO v_old FROM public.ot_spaces WHERE id = OLD.space_id;
  SELECT venue_id INTO v_new FROM public.ot_spaces WHERE id = NEW.space_id;
  IF v_old IS DISTINCT FROM v_new AND public.ot_uid() IS NOT NULL
     AND NOT public.ot_has_role(NEW.workspace_id, array['owner', 'admin']::public.ot_member_role[]) THEN
    RAISE EXCEPTION 'Só o gestor pode mover para outra unidade.';
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS ot_folders_unit_guard_trg ON public.ot_folders;
CREATE TRIGGER ot_folders_unit_guard_trg BEFORE UPDATE OF space_id ON public.ot_folders FOR EACH ROW EXECUTE FUNCTION public.ot_node_unit_guard();
DROP TRIGGER IF EXISTS ot_lists_unit_guard_trg ON public.ot_lists;
CREATE TRIGGER ot_lists_unit_guard_trg BEFORE UPDATE OF space_id, folder_id ON public.ot_lists FOR EACH ROW EXECUTE FUNCTION public.ot_node_unit_guard();

-- depois que a LISTA muda de unidade (direto ou junto com a pasta): tira quem não tem acesso à nova unidade
CREATE OR REPLACE FUNCTION public.ot_lists_unassign_outsiders() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_old uuid; v_new uuid;
BEGIN
  SELECT venue_id INTO v_old FROM public.ot_spaces WHERE id = OLD.space_id;
  SELECT venue_id INTO v_new FROM public.ot_spaces WHERE id = NEW.space_id;
  IF v_old IS NOT DISTINCT FROM v_new THEN RETURN NULL; END IF;
  DELETE FROM public.ot_task_assignees a USING public.ot_tasks t
   WHERE t.id = a.task_id AND t.list_id = NEW.id AND NOT public.ot_user_has_venue(a.user_id, v_new);
  UPDATE public.ot_task_objectives o SET assignee_id = NULL FROM public.ot_tasks t
   WHERE t.id = o.task_id AND t.list_id = NEW.id AND o.assignee_id IS NOT NULL AND NOT public.ot_user_has_venue(o.assignee_id, v_new);
  RETURN NULL;
END $$;
DROP TRIGGER IF EXISTS ot_lists_unassign_outsiders_trg ON public.ot_lists;
CREATE TRIGGER ot_lists_unassign_outsiders_trg AFTER UPDATE ON public.ot_lists
  FOR EACH ROW WHEN (OLD.space_id IS DISTINCT FROM NEW.space_id) EXECUTE FUNCTION public.ot_lists_unassign_outsiders();
