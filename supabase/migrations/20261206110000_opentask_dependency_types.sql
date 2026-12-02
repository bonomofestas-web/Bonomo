-- Projetos (OpenTask) · tipos de vínculo entre tarefas no cronograma
--   FS (termina → começa)  : a sucessora só começa depois que a predecessora termina (padrão)
--   SS (começa → começa)   : a sucessora só começa depois que a predecessora começa
--   FF (termina → termina) : a sucessora só termina depois que a predecessora termina
--   related                : só relação, sem efeito nas datas
-- Entre tarefa e subtarefa o app escolhe sozinho: pai → subtarefa = SS; subtarefa → pai = FF. São compatíveis com o
-- ajuste automático do pai (o pai sempre cobre as subtarefas), sem empurrar datas a cada edição.
-- Idempotente.

ALTER TABLE public.ot_task_dependencies DROP CONSTRAINT IF EXISTS ot_task_dependencies_type_check;
ALTER TABLE public.ot_task_dependencies ADD CONSTRAINT ot_task_dependencies_type_check CHECK (type IN ('FS', 'SS', 'FF', 'related'));

CREATE OR REPLACE FUNCTION public.ot_task_dependencies_guard() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  ws_p uuid;
  ws_s uuid;
  list_p uuid;
  list_s uuid;
BEGIN
  SELECT workspace_id, list_id INTO ws_p, list_p FROM public.ot_tasks WHERE id = NEW.predecessor_id;
  SELECT workspace_id, list_id INTO ws_s, list_s FROM public.ot_tasks WHERE id = NEW.successor_id;
  IF ws_p IS NULL OR ws_s IS NULL THEN RAISE EXCEPTION 'Tarefa inexistente'; END IF;
  IF ws_p <> ws_s THEN RAISE EXCEPTION 'As tarefas precisam ser do mesmo workspace'; END IF;
  IF list_p <> list_s THEN RAISE EXCEPTION 'Só é possível relacionar tarefas da mesma lista'; END IF;
  NEW.workspace_id := ws_p;

  -- ciclos só importam para vínculos que mexem em datas (FS/SS/FF)
  IF NEW.type <> 'related' AND EXISTS (
    WITH RECURSIVE downstream(id) AS (
      SELECT d.successor_id FROM public.ot_task_dependencies d
       WHERE d.predecessor_id = NEW.successor_id AND d.type <> 'related' AND d.id <> NEW.id
      UNION
      SELECT d.successor_id FROM public.ot_task_dependencies d JOIN downstream x ON d.predecessor_id = x.id
       WHERE d.type <> 'related' AND d.id <> NEW.id
    )
    SELECT 1 FROM downstream WHERE id = NEW.predecessor_id
  ) THEN
    RAISE EXCEPTION 'Dependência circular';
  END IF;
  RETURN NEW;
END $$;
