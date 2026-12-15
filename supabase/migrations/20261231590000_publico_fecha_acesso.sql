-- =====================================================================
-- F5 SYSTEM • FECHA AS LEITURAS E GRAVAÇÕES ABERTAS
-- =====================================================================
-- Aplicar DEPOIS de publicar o código que usa as funções de 20261231580000.

-- 1. Sem login não se lê nem grava direto nestas tabelas
DROP POLICY IF EXISTS debutantes_full_access ON public.debutantes;
DROP POLICY IF EXISTS debutantes_public_update ON public.debutantes;
DROP POLICY IF EXISTS guests_full_access ON public.guests;
DROP POLICY IF EXISTS guests_public_read ON public.guests;
DROP POLICY IF EXISTS guests_public_insert ON public.guests;
DROP POLICY IF EXISTS guests_public_update ON public.guests;
DROP POLICY IF EXISTS referrals_full_access ON public.referrals;
DROP POLICY IF EXISTS f5_public_read ON public.venues;
DROP POLICY IF EXISTS f5_public_read ON public.commercial_funnels;

-- 2. Comunicados do sistema: só dev e gestão publicam; os demais só registram que leram
DROP POLICY IF EXISTS "Gerenciamento de anúncios por dev ou master" ON public.system_broadcast_announcements;
DROP POLICY IF EXISTS f5_anuncios_gestao ON public.system_broadcast_announcements;
CREATE POLICY f5_anuncios_gestao ON public.system_broadcast_announcements FOR ALL TO authenticated
  USING (public.f5_is_dev() OR public.f5_is_platform_admin()) WITH CHECK (public.f5_is_dev() OR public.f5_is_platform_admin());
DROP POLICY IF EXISTS f5_anuncios_leitura ON public.system_broadcast_announcements;
CREATE POLICY f5_anuncios_leitura ON public.system_broadcast_announcements FOR UPDATE TO authenticated USING (true) WITH CHECK (true);
CREATE OR REPLACE FUNCTION public.f5_anuncios_guard() RETURNS trigger
LANGUAGE plpgsql SET search_path = public AS $$
BEGIN
  IF current_user = 'authenticated' AND NOT (public.f5_is_dev() OR public.f5_is_platform_admin())
     AND (to_jsonb(NEW) - 'read_receipts' - 'updated_at') IS DISTINCT FROM (to_jsonb(OLD) - 'read_receipts' - 'updated_at') THEN
    RAISE EXCEPTION 'Apenas a gestão do sistema altera comunicados.' USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS f5_anuncios_guard ON public.system_broadcast_announcements;
CREATE TRIGGER f5_anuncios_guard BEFORE UPDATE ON public.system_broadcast_announcements
  FOR EACH ROW EXECUTE FUNCTION public.f5_anuncios_guard();

-- 3. Registro bruto do webhook (tem conteúdo de mensagem): só o servidor grava e só dev lê
DROP POLICY IF EXISTS "Permitir inserção de logs de webhook via service role e anon" ON public.whatsapp_webhook_logs;
DROP POLICY IF EXISTS "Permitir leitura de logs de webhook para administradores" ON public.whatsapp_webhook_logs;
DROP POLICY IF EXISTS f5_webhook_logs_dev ON public.whatsapp_webhook_logs;
CREATE POLICY f5_webhook_logs_dev ON public.whatsapp_webhook_logs FOR SELECT TO authenticated USING (public.f5_is_dev());

-- 4. Configurações de tarefas: o que já existe fica como padrão de todos (só dev altera); o novo é de cada conta
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['task_databases','task_custom_statuses','task_custom_types','task_property_definitions'] LOOP
    EXECUTE format('ALTER TABLE public.%I ADD COLUMN IF NOT EXISTS master_id uuid', t);
    EXECUTE format('ALTER TABLE public.%I ALTER COLUMN master_id SET DEFAULT public.f5_current_master_id()', t);
    EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I', t || '_all', t);
    EXECUTE format('DROP POLICY IF EXISTS f5_tarefas_leitura ON public.%I', t);
    EXECUTE format('CREATE POLICY f5_tarefas_leitura ON public.%I FOR SELECT TO authenticated USING (master_id IS NULL OR master_id = public.f5_current_master_id() OR public.f5_is_dev())', t);
    EXECUTE format('DROP POLICY IF EXISTS f5_tarefas_da_conta ON public.%I', t);
    EXECUTE format('CREATE POLICY f5_tarefas_da_conta ON public.%I FOR ALL TO authenticated USING (master_id = public.f5_current_master_id() OR public.f5_is_dev()) WITH CHECK (master_id = public.f5_current_master_id() OR public.f5_is_dev())', t);
  END LOOP;
END $$;
NOTIFY pgrst, 'reload schema';
