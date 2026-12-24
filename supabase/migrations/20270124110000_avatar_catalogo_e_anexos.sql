-- ==============================================================================
-- F5 SYSTEM • CATALOGO DE AVATARES, IMPLEMENTACAO COM LIMITE E ANEXOS NO PEDIDO PERSONALIZADO
--  - O dono ve o catalogo de avatares padrao do F5 e pede a implementacao (limite do plano: avatar_implementations).
--  - Pedido de avatar personalizado aceita anexos (links de arquivos ja enviados) e vai para a fila da Gestao.
--  - Aviso de "avatar pronto" ganha telefone do dono para o WhatsApp do Fiore.
-- Tudo isolado por master_id; so funcoes (sem policy nova). Idempotente.
-- ==============================================================================

ALTER TABLE public.account_avatars   ADD COLUMN IF NOT EXISTS attachments jsonb NOT NULL DEFAULT '[]'::jsonb;
ALTER TABLE public.platform_requests ADD COLUMN IF NOT EXISTS attachments jsonb NOT NULL DEFAULT '[]'::jsonb;

-- Anexos: lista de { name, url } (maximo 6)
CREATE OR REPLACE FUNCTION public.f5_clean_attachments(p jsonb) RETURNS jsonb
LANGUAGE sql IMMUTABLE AS $$
  SELECT COALESCE((SELECT jsonb_agg(jsonb_build_object('name', left(COALESCE(x ->> 'name', 'arquivo'), 120), 'url', x ->> 'url'))
                   FROM (SELECT x FROM jsonb_array_elements(CASE WHEN jsonb_typeof(p) = 'array' THEN p ELSE '[]'::jsonb END) x
                         WHERE COALESCE(x ->> 'url', '') ~ '^https://' LIMIT 6) t), '[]'::jsonb)
$$;

CREATE OR REPLACE FUNCTION public.avatar_request_custom(p_name TEXT, p_photo TEXT, p_brief TEXT, p_files jsonb) RETURNS UUID
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_id UUID;
BEGIN
  IF COALESCE(btrim(p_brief), '') = '' THEN RAISE EXCEPTION 'Descreva o que o avatar deve fazer.'; END IF;
  v_id := public.avatar_request_custom(p_name, p_photo, p_brief);
  UPDATE public.account_avatars SET attachments = public.f5_clean_attachments(p_files) WHERE id = v_id AND master_id = public.f5_current_master_id();
  UPDATE public.platform_requests SET attachments = public.f5_clean_attachments(p_files) WHERE ref_id = v_id::text AND master_id = public.f5_current_master_id();
  RETURN v_id;
END $$;

-- Catalogo (so modelos ativos) + situacao do limite de implementacoes da conta
CREATE OR REPLACE FUNCTION public.avatar_catalog() RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_m UUID := public.f5_current_master_id();
  v_lim INT := NULLIF(public.f5_entitlements(v_m) -> 'limits' ->> 'avatar_implementations', '')::int;
  v_used INT;
BEGIN
  IF v_m IS NULL THEN RETURN jsonb_build_object('items', '[]'::jsonb, 'limit', 0, 'used', 0); END IF;
  SELECT count(*) INTO v_used FROM public.account_avatars WHERE master_id = v_m AND template_id IS NOT NULL;
  RETURN jsonb_build_object(
    'limit', COALESCE(v_lim, 0), 'used', v_used,
    'items', COALESCE((SELECT jsonb_agg(jsonb_build_object('id', t.id, 'name', t.name, 'role_title', t.role_title, 'description', t.description,
              'photo_url', t.photo_url, 'area', t.area,
              'requested', EXISTS (SELECT 1 FROM public.account_avatars a WHERE a.master_id = v_m AND a.template_id = t.id)) ORDER BY t.sort_order, t.name)
            FROM public.avatar_templates t WHERE t.active), '[]'::jsonb));
END $$;

CREATE OR REPLACE FUNCTION public.avatar_request_template(p_template TEXT) RETURNS UUID
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_m UUID := public.f5_current_master_id();
  v_me public.collaborators%ROWTYPE;
  v_t public.avatar_templates%ROWTYPE;
  v_lim INT := NULLIF(public.f5_entitlements(v_m) -> 'limits' ->> 'avatar_implementations', '')::int;
  v_used INT;
  v_id UUID;
BEGIN
  IF NOT public.f5_is_space_owner() THEN RAISE EXCEPTION 'Somente o Master da conta pede avatares.'; END IF;
  SELECT * INTO v_t FROM public.avatar_templates WHERE id = p_template AND active;
  IF NOT FOUND THEN RAISE EXCEPTION 'Avatar não encontrado no catálogo.'; END IF;
  IF EXISTS (SELECT 1 FROM public.account_avatars WHERE master_id = v_m AND template_id = p_template) THEN
    RAISE EXCEPTION 'Este avatar já foi solicitado na sua conta.';
  END IF;
  SELECT count(*) INTO v_used FROM public.account_avatars WHERE master_id = v_m AND template_id IS NOT NULL;
  IF v_lim IS NULL OR v_lim <= 0 OR v_used >= v_lim THEN
    RAISE EXCEPTION 'Você usou as implementações de avatar do seu plano. Fale com a equipe do F5 ou faça um upgrade.';
  END IF;
  SELECT * INTO v_me FROM public.collaborators WHERE id = public.f5_current_collaborator_id();
  INSERT INTO public.account_avatars (master_id, template_id, is_custom, display_name, photo_url, brief, requested_by)
  VALUES (v_m, v_t.id, false, v_t.name, v_t.photo_url, v_t.description, lower(v_me.email)) RETURNING id INTO v_id;
  INSERT INTO public.platform_requests (master_id, kind, title, body, ref_id, requested_by_name, requested_by_email)
  VALUES (v_m, 'avatar_padrao', 'Implementar avatar do catálogo: ' || v_t.name, v_t.description, v_id::text, v_me.name, lower(v_me.email));
  RETURN v_id;
END $$;

-- Aviso de pronto: telefone e descricao do pedido
CREATE OR REPLACE FUNCTION public.platform_avatar_ready_info(p_id UUID) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
BEGIN
  PERFORM public.f5_require_platform_admin();
  RETURN (SELECT jsonb_build_object('name', a.display_name, 'status', a.status, 'notified', a.ready_notified_at IS NOT NULL,
            'email', m.email, 'phone', m.phone, 'owner_name', m.name, 'account_name', s.name, 'brief', a.brief)
          FROM public.account_avatars a
          JOIN public.collaborators m ON m.id = a.master_id
          LEFT JOIN public.spaces s ON s.id = a.master_id
          WHERE a.id = p_id);
END $$;

DO $$ DECLARE f text; BEGIN
  FOREACH f IN ARRAY ARRAY['avatar_request_custom(text,text,text,jsonb)', 'avatar_catalog()', 'avatar_request_template(text)'] LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION public.%s FROM PUBLIC, anon', f);
    EXECUTE format('GRANT EXECUTE ON FUNCTION public.%s TO authenticated', f);
  END LOOP;
END $$;

-- Plano Fundador: implementacoes de avatar liberadas
UPDATE public.saas_plans
   SET features = jsonb_set(COALESCE(features, '{}'::jsonb), '{limits}', COALESCE(features -> 'limits', '{}'::jsonb) || '{"avatar_implementations": 999}'::jsonb, true),
       updated_at = now()
 WHERE code = 'fundador';

-- Fila da Gestao passa a trazer os anexos do pedido
CREATE OR REPLACE FUNCTION public.platform_requests_list(p_status TEXT DEFAULT NULL) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
BEGIN
  PERFORM public.f5_require_platform_admin();
  RETURN COALESCE((SELECT jsonb_agg(jsonb_build_object(
      'id', r.id, 'master_id', r.master_id, 'account_name', s.name, 'kind', r.kind, 'title', r.title, 'body', r.body, 'ref_id', r.ref_id,
      'status', r.status, 'requested_by_name', r.requested_by_name, 'requested_by_email', r.requested_by_email,
      'response', r.response, 'handled_by', r.handled_by, 'handled_at', r.handled_at, 'created_at', r.created_at,
      'attachments', COALESCE(r.attachments, '[]'::jsonb))
      ORDER BY CASE r.status WHEN 'aberto' THEN 0 WHEN 'em_andamento' THEN 1 ELSE 2 END, r.created_at DESC)
    FROM public.platform_requests r LEFT JOIN public.spaces s ON s.id = r.master_id
    WHERE p_status IS NULL OR r.status = p_status), '[]'::jsonb);
END $$;

-- Quando a Gestao marca o avatar como configurado (em treinamento), ele se apresenta na conversa da equipe com o dono
CREATE OR REPLACE FUNCTION public.f5_avatar_intro_message() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NEW.status = 'configurado' AND OLD.status IS DISTINCT FROM 'configurado' AND NEW.agent_id IS NOT NULL
     AND NOT EXISTS (SELECT 1 FROM public.agent_chat_messages m WHERE m.master_id = NEW.master_id AND m.agent_id = NEW.agent_id AND m.text LIKE 'Oi, tudo bem? Meu nome é %') THEN
    INSERT INTO public.agent_chat_messages (master_id, agent_id, author, author_name, text, options, kind, thread_user_id)
    VALUES (NEW.master_id, NEW.agent_id, 'agent', NEW.display_name,
            'Oi, tudo bem? Meu nome é ' || NEW.display_name || '. Estou fazendo parte da sua equipe e preciso, urgentemente, passar pelo tutorial com você. Vamos começar?',
            '["Vamos começar", "Agora não"]'::jsonb, 'chat', NEW.master_id);
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS trg_avatar_intro_message ON public.account_avatars;
CREATE TRIGGER trg_avatar_intro_message AFTER UPDATE OF status ON public.account_avatars
  FOR EACH ROW EXECUTE FUNCTION public.f5_avatar_intro_message();

-- Tudo que e gerado para um avatar (chave de API, webhook, credencial de IA) pertence a conta do cliente dono do avatar:
-- o master_id gravado precisa ser o mesmo do avatar, nunca o de quem configurou (Gestao).
CREATE OR REPLACE FUNCTION public.f5_guard_agent_owner() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.collaborators c WHERE c.id = NEW.collaborator_id AND c.master_id = NEW.master_id AND COALESCE(c.is_agent, false)) THEN
    RAISE EXCEPTION 'Chave, webhook e credencial do avatar precisam ser da conta do cliente dono do avatar.';
  END IF;
  RETURN NEW;
END $$;
DO $$ DECLARE t text; BEGIN
  FOREACH t IN ARRAY ARRAY['collaborator_api_keys', 'agent_webhooks', 'agent_ai_credentials'] LOOP
    EXECUTE format('DROP TRIGGER IF EXISTS trg_guard_agent_owner ON public.%I', t);
    EXECUTE format('CREATE TRIGGER trg_guard_agent_owner BEFORE INSERT OR UPDATE OF master_id, collaborator_id ON public.%I FOR EACH ROW EXECUTE FUNCTION public.f5_guard_agent_owner()', t);
  END LOOP;
END $$;
