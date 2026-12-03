-- Projetos (OpenTask): capa da tarefa (thumbnail no Kanban).
-- Guarda o endereço de uma imagem da própria tarefa: anexo do F5/Drive (/api/files/<id>) ou imagem https.
-- Isolamento por Master continua pelas policies de ot_tasks (workspace do Master); nenhuma tabela nova.
ALTER TABLE public.ot_tasks ADD COLUMN IF NOT EXISTS cover_url text;

ALTER TABLE public.ot_tasks DROP CONSTRAINT IF EXISTS ot_tasks_cover_url_check;
ALTER TABLE public.ot_tasks
  ADD CONSTRAINT ot_tasks_cover_url_check
  CHECK (cover_url IS NULL OR (char_length(cover_url) <= 2000 AND (cover_url LIKE '/api/files/%' OR cover_url LIKE 'https://%')));
