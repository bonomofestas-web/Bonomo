-- Ciclo do avatar entregue pela Gestão: pedido -> preparando (prazo) -> configurado -> conversa de onboarding -> avatar avisa que está pronto -> dono libera.
-- Só depois de liberado o avatar pode ser ligado ou vinculado a funil. Idempotente.
ALTER TABLE public.account_avatars
  ADD COLUMN IF NOT EXISTS due_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS first_contact_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS onboarding_done_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS released_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS ready_notified_at TIMESTAMPTZ;

-- Avatares que já estavam configurados antes desta regra continuam funcionando como estão
UPDATE public.account_avatars SET released_at = COALESCE(configured_at, now()), ready_notified_at = COALESCE(ready_notified_at, now())
 WHERE status = 'configurado' AND released_at IS NULL;

-- Prazo padrão de 24 horas a partir do pedido
CREATE OR REPLACE FUNCTION public.f5_avatar_due() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.due_at IS NULL AND NEW.status <> 'configurado' THEN NEW.due_at := now() + interval '24 hours'; END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS account_avatars_due ON public.account_avatars;
CREATE TRIGGER account_avatars_due BEFORE INSERT ON public.account_avatars FOR EACH ROW EXECUTE FUNCTION public.f5_avatar_due();

-- A Gestão ajusta o prazo mostrado ao cliente
CREATE OR REPLACE FUNCTION public.platform_avatar_set_due(p_id UUID, p_due TIMESTAMPTZ) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  PERFORM public.f5_require_platform_admin();
  UPDATE public.account_avatars SET due_at = p_due, updated_at = now() WHERE id = p_id;
END $$;

-- O dono começa a conversa de onboarding (primeira mensagem ao avatar)
CREATE OR REPLACE FUNCTION public.avatar_mark_contact(p_id UUID) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NOT public.f5_is_space_owner() THEN RAISE EXCEPTION 'Somente o Master da conta ativa avatares.'; END IF;
  UPDATE public.account_avatars SET first_contact_at = COALESCE(first_contact_at, now()), updated_at = now()
   WHERE id = p_id AND master_id = public.f5_current_master_id() AND status = 'configurado';
END $$;

-- O dono libera o avatar depois que ele avisou que terminou o onboarding
CREATE OR REPLACE FUNCTION public.avatar_release(p_id UUID) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE a public.account_avatars%ROWTYPE;
BEGIN
  IF NOT public.f5_is_space_owner() THEN RAISE EXCEPTION 'Somente o Master da conta libera avatares.'; END IF;
  SELECT * INTO a FROM public.account_avatars WHERE id = p_id AND master_id = public.f5_current_master_id() FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Avatar não encontrado.'; END IF;
  IF a.status <> 'configurado' OR a.agent_id IS NULL THEN RAISE EXCEPTION 'Este avatar ainda está sendo preparado pela equipe do F5.'; END IF;
  IF a.onboarding_done_at IS NULL THEN RAISE EXCEPTION 'Converse com o avatar: ele avisa quando terminar o onboarding e puder ser liberado.'; END IF;
  UPDATE public.account_avatars SET released_at = COALESCE(released_at, now()), updated_at = now() WHERE id = a.id;
  UPDATE public.collaborators SET active = true WHERE id = a.agent_id AND master_id = a.master_id;
END $$;

-- Ligar só depois de liberado (desligar é sempre permitido)
CREATE OR REPLACE FUNCTION public.avatar_set_enabled(p_id UUID, p_on BOOLEAN) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE a public.account_avatars%ROWTYPE;
BEGIN
  IF NOT public.f5_is_space_owner() THEN RAISE EXCEPTION 'Somente o Master da conta liga ou desliga avatares.'; END IF;
  SELECT * INTO a FROM public.account_avatars WHERE id = p_id AND master_id = public.f5_current_master_id();
  IF NOT FOUND THEN RAISE EXCEPTION 'Avatar não encontrado.'; END IF;
  IF a.status <> 'configurado' OR a.agent_id IS NULL THEN RAISE EXCEPTION 'Este avatar ainda está sendo configurado pela equipe do F5.'; END IF;
  IF p_on AND a.released_at IS NULL THEN RAISE EXCEPTION 'Primeiro converse com o avatar e libere-o quando ele avisar que está pronto.'; END IF;
  UPDATE public.collaborators SET active = p_on WHERE id = a.agent_id AND master_id = a.master_id;
END $$;

CREATE OR REPLACE FUNCTION public.my_avatar_overview() RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_m UUID := public.f5_current_master_id();
  v_lim INT := NULLIF(public.f5_entitlements(v_m) -> 'limits' ->> 'custom_avatars', '')::int;
BEGIN
  RETURN jsonb_build_object(
    'custom_limit', v_lim,
    'custom_used', (SELECT count(*) FROM public.account_avatars WHERE master_id = v_m AND is_custom),
    'items', COALESCE((SELECT jsonb_agg(jsonb_build_object(
        'id', a.id, 'template_id', a.template_id, 'is_custom', a.is_custom, 'name', a.display_name, 'photo_url', a.photo_url,
        'brief', a.brief, 'status', a.status, 'agent_id', a.agent_id, 'created_at', a.created_at,
        'role_title', t.role_title, 'due_at', a.due_at, 'first_contact_at', a.first_contact_at,
        'onboarding_done_at', a.onboarding_done_at, 'released_at', a.released_at) ORDER BY a.created_at)
      FROM public.account_avatars a LEFT JOIN public.avatar_templates t ON t.id = a.template_id
      WHERE a.master_id = v_m), '[]'::jsonb));
END $$;

DO $$
DECLARE f TEXT;
BEGIN
  FOREACH f IN ARRAY ARRAY['platform_avatar_set_due(uuid,timestamptz)', 'avatar_mark_contact(uuid)', 'avatar_release(uuid)'] LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION public.%s FROM PUBLIC, anon', f);
    EXECUTE format('GRANT EXECUTE ON FUNCTION public.%s TO authenticated', f);
  END LOOP;
END $$;
