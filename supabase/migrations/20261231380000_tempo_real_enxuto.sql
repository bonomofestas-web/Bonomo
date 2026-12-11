-- Desempenho: tira da publicação do tempo real as tabelas que nenhuma tela assina.
-- Idempotente; para voltar atrás: ALTER PUBLICATION supabase_realtime ADD TABLE public.<tabela>;
DO $$
DECLARE t TEXT;
BEGIN
  FOREACH t IN ARRAY ARRAY[
    'journey_templates', 'task_databases', 'task_custom_statuses', 'task_custom_types', 'task_property_definitions',
    'task_comments', 'whatsapp_instances', 'quick_messages', 'venue_goals', 'ot_task_dependencies', 'ot_task_links',
    'ot_task_objectives', 'ot_list_views', 'followup_chat_messages'
  ] LOOP
    IF EXISTS (SELECT 1 FROM pg_publication_tables WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = t) THEN
      EXECUTE format('ALTER PUBLICATION supabase_realtime DROP TABLE public.%I', t);
    END IF;
  END LOOP;
END $$;

-- Busca do que mudou desde a última visita (o app baixa só os leads alterados)
CREATE INDEX IF NOT EXISTS idx_leads_master_updated ON public.leads (master_id, updated_at);
