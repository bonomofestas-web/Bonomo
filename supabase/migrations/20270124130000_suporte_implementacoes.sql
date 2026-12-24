-- ==============================================================================
-- F5 SYSTEM • SUPORTE UNIFICADO DA GESTAO: CHAMADOS (#TKT) E IMPLEMENTACOES (#IMP)
--  - support_tickets ganha tipo, conta (master_id), etiquetas, etapa e vinculo com o avatar pedido.
--  - Todo pedido do cliente (avatar personalizado, avatar do catalogo, configuracao da conta) abre um chamado no Suporte.
--  - Historico interno (support_ticket_events): so a Gestao, via funcoes.
--  - A etapa do #IMP acompanha o avatar (Solicitado, Em configuracao, Em treinamento, Pronto).
--  - Isolamento: chamado sem negocio deixa de ser visivel a todas as contas; vale a conta do chamado.
-- Idempotente.
-- ==============================================================================

ALTER TABLE public.support_tickets ADD COLUMN IF NOT EXISTS kind text NOT NULL DEFAULT 'ticket';
ALTER TABLE public.support_tickets ADD COLUMN IF NOT EXISTS master_id uuid;
ALTER TABLE public.support_tickets ADD COLUMN IF NOT EXISTS tags text[] NOT NULL DEFAULT '{}';
ALTER TABLE public.support_tickets ADD COLUMN IF NOT EXISTS ref_kind text;
ALTER TABLE public.support_tickets ADD COLUMN IF NOT EXISTS ref_id text;
ALTER TABLE public.support_tickets ADD COLUMN IF NOT EXISTS stage text;
ALTER TABLE public.support_tickets ADD COLUMN IF NOT EXISTS title text;
ALTER TABLE public.support_tickets ADD COLUMN IF NOT EXISTS attachments jsonb NOT NULL DEFAULT '[]'::jsonb;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'support_tickets_kind_chk') THEN
    ALTER TABLE public.support_tickets ADD CONSTRAINT support_tickets_kind_chk CHECK (kind IN ('ticket', 'implementation'));
  END IF;
END $$;
CREATE INDEX IF NOT EXISTS idx_support_tickets_master ON public.support_tickets (master_id, updated_at DESC);
CREATE INDEX IF NOT EXISTS idx_support_tickets_ref ON public.support_tickets (ref_kind, ref_id);

-- Conta dos chamados antigos: pelo negocio ou por quem abriu
UPDATE public.support_tickets t SET master_id = v.master_id FROM public.venues v WHERE t.master_id IS NULL AND v.id = t.venue_id;
UPDATE public.support_tickets t SET master_id = COALESCE(c.master_id, c.id)
  FROM public.collaborators c WHERE t.master_id IS NULL AND c.id::text = t.user_id;

-- Novo chamado sempre nasce com a conta
CREATE OR REPLACE FUNCTION public.f5_support_fill_master() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NEW.master_id IS NULL THEN
    NEW.master_id := COALESCE((SELECT master_id FROM public.venues WHERE id = NEW.venue_id), public.f5_current_master_id());
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS trg_support_fill_master ON public.support_tickets;
CREATE TRIGGER trg_support_fill_master BEFORE INSERT ON public.support_tickets FOR EACH ROW EXECUTE FUNCTION public.f5_support_fill_master();

-- Isolamento: troca "sem negocio = todos veem" por "conta do chamado"
DROP POLICY IF EXISTS f5_tenant_isolation ON public.support_tickets;
CREATE POLICY f5_tenant_isolation ON public.support_tickets FOR ALL TO authenticated
  USING ((SELECT public.f5_is_dev()) OR master_id = (SELECT public.f5_current_master_id())
         OR (master_id IS NULL AND venue_id IN (SELECT unnest(public.f5_my_venue_ids()))))
  WITH CHECK ((SELECT public.f5_is_dev()) OR master_id IS NULL OR master_id = (SELECT public.f5_current_master_id()));

-- Historico interno
CREATE TABLE IF NOT EXISTS public.support_ticket_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  ticket_id uuid NOT NULL REFERENCES public.support_tickets(id) ON DELETE CASCADE,
  master_id uuid,
  kind text NOT NULL DEFAULT 'note' CHECK (kind IN ('note', 'status', 'system')),
  author_name text,
  text text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_support_events_ticket ON public.support_ticket_events (ticket_id, created_at);
ALTER TABLE public.support_ticket_events ENABLE ROW LEVEL SECURITY;   -- sem policy: so funcoes
REVOKE ALL ON public.support_ticket_events FROM anon, authenticated;

ALTER TABLE public.account_avatars ADD COLUMN IF NOT EXISTS notified_stages text[] NOT NULL DEFAULT '{}';

CREATE OR REPLACE FUNCTION public.f5_support_event(p_ticket uuid, p_kind text, p_text text, p_author text DEFAULT NULL) RETURNS void
LANGUAGE sql SECURITY DEFINER SET search_path = public AS $$
  INSERT INTO public.support_ticket_events (ticket_id, master_id, kind, author_name, text)
  SELECT t.id, t.master_id, p_kind, p_author, left(p_text, 4000) FROM public.support_tickets t WHERE t.id = p_ticket;
$$;
REVOKE ALL ON FUNCTION public.f5_support_event(uuid, text, text, text) FROM PUBLIC, anon, authenticated;

-- Pedido do cliente vira chamado no Suporte
CREATE OR REPLACE FUNCTION public.f5_support_from_request() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_imp boolean := NEW.kind IN ('avatar_personalizado', 'avatar_padrao');
  v_me public.collaborators%ROWTYPE;
  v_venue uuid;
  v_id uuid;
BEGIN
  SELECT * INTO v_me FROM public.collaborators WHERE lower(email) = lower(NEW.requested_by_email) AND COALESCE(master_id, id) = NEW.master_id LIMIT 1;
  IF v_imp THEN SELECT venue_id INTO v_venue FROM public.account_avatars WHERE id::text = NEW.ref_id; END IF;
  v_venue := COALESCE(v_venue, (SELECT id FROM public.venues WHERE master_id = NEW.master_id ORDER BY created_at LIMIT 1));
  INSERT INTO public.support_tickets (ticket_code, user_id, user_name, user_email, user_role, venue_id, venue_name, module, description,
                                      status, kind, master_id, tags, ref_kind, ref_id, stage, title, attachments)
  VALUES ((CASE WHEN v_imp THEN '#IMP-' ELSE '#TKT-' END) || lpad((floor(random() * 100000))::int::text, 5, '0'),
          COALESCE(v_me.id::text, NEW.requested_by_email, 'cliente'), COALESCE(NEW.requested_by_name, v_me.name, 'Cliente'), NEW.requested_by_email,
          COALESCE(v_me.role, 'master'), v_venue, (SELECT name FROM public.venues WHERE id = v_venue),
          CASE WHEN v_imp THEN 'avatar' ELSE 'other' END, COALESCE(NEW.body, NEW.title), 'new',
          CASE WHEN v_imp THEN 'implementation' ELSE 'ticket' END, NEW.master_id,
          CASE WHEN v_imp THEN ARRAY['imp', 'avatar'] ELSE ARRAY['conta'] END,
          CASE WHEN v_imp THEN 'account_avatar' ELSE 'platform_request' END, COALESCE(NEW.ref_id, NEW.id::text),
          CASE WHEN v_imp THEN 'pendente' END, NEW.title, COALESCE(NEW.attachments, '[]'::jsonb))
  RETURNING id INTO v_id;
  PERFORM public.f5_support_event(v_id, 'system', 'Pedido recebido do cliente.', NEW.requested_by_name);
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS trg_support_from_request ON public.platform_requests;
CREATE TRIGGER trg_support_from_request AFTER INSERT ON public.platform_requests FOR EACH ROW EXECUTE FUNCTION public.f5_support_from_request();

-- O texto completo e os anexos do formulario chegam depois do insert: o chamado acompanha
CREATE OR REPLACE FUNCTION public.f5_support_sync_request() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NEW.body IS DISTINCT FROM OLD.body OR NEW.attachments IS DISTINCT FROM OLD.attachments THEN
    UPDATE public.support_tickets SET description = COALESCE(NEW.body, description), attachments = COALESCE(NEW.attachments, attachments),
           venue_id = COALESCE((SELECT venue_id FROM public.account_avatars WHERE id::text = NEW.ref_id), venue_id), updated_at = now()
     WHERE master_id = NEW.master_id AND ref_id = COALESCE(NEW.ref_id, NEW.id::text);
    UPDATE public.support_tickets t SET venue_name = v.name FROM public.venues v
     WHERE t.master_id = NEW.master_id AND t.ref_id = COALESCE(NEW.ref_id, NEW.id::text) AND v.id = t.venue_id;
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS trg_support_sync_request ON public.platform_requests;
CREATE TRIGGER trg_support_sync_request AFTER UPDATE OF body, attachments ON public.platform_requests FOR EACH ROW EXECUTE FUNCTION public.f5_support_sync_request();

-- Etapa do #IMP acompanha o avatar
CREATE OR REPLACE FUNCTION public.f5_support_sync_avatar() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_stage text; v_status text; v_label text; t record;
BEGIN
  v_stage := CASE WHEN NEW.released_at IS NOT NULL THEN 'pronto' ELSE NEW.status END;
  v_status := CASE v_stage WHEN 'pendente' THEN 'new' WHEN 'pronto' THEN 'resolved' ELSE 'in_progress' END;
  v_label := CASE v_stage WHEN 'pendente' THEN 'Solicitado' WHEN 'em_configuracao' THEN 'Em configuração' WHEN 'configurado' THEN 'Em treinamento' ELSE 'Pronto (liberado pelo cliente)' END;
  FOR t IN SELECT id, stage FROM public.support_tickets WHERE ref_kind = 'account_avatar' AND ref_id = NEW.id::text AND master_id = NEW.master_id LOOP
    IF t.stage IS DISTINCT FROM v_stage THEN
      UPDATE public.support_tickets SET stage = v_stage, status = v_status, updated_at = now() WHERE id = t.id;
      PERFORM public.f5_support_event(t.id, 'status', 'Etapa: ' || v_label || '.', NULL);
    END IF;
  END LOOP;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS trg_support_sync_avatar ON public.account_avatars;
CREATE TRIGGER trg_support_sync_avatar AFTER UPDATE OF status, released_at ON public.account_avatars FOR EACH ROW EXECUTE FUNCTION public.f5_support_sync_avatar();

-- Apresentacao do avatar cita o pedido
CREATE OR REPLACE FUNCTION public.f5_avatar_intro_message() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_what text := NULLIF(btrim(left(COALESCE(NEW.brief, ''), 220)), '');
BEGIN
  IF NEW.status = 'configurado' AND OLD.status IS DISTINCT FROM 'configurado' AND NEW.agent_id IS NOT NULL
     AND NOT EXISTS (SELECT 1 FROM public.agent_chat_messages m WHERE m.master_id = NEW.master_id AND m.agent_id = NEW.agent_id AND m.text LIKE 'Oi, tudo bem? Meu nome é %') THEN
    INSERT INTO public.agent_chat_messages (master_id, agent_id, author, author_name, text, options, kind, thread_user_id)
    VALUES (NEW.master_id, NEW.agent_id, 'agent', NEW.display_name,
            'Oi, tudo bem? Meu nome é ' || NEW.display_name || '. Fui preparado pela equipe do F5' ||
            CASE WHEN v_what IS NOT NULL THEN ' para: ' || v_what || CASE WHEN char_length(COALESCE(NEW.brief, '')) > 220 THEN '...' ELSE '' END ELSE '' END ||
            E'\n\nAgora preciso passar pelo treinamento com você para começar a trabalhar. Vamos começar?',
            '["Vamos começar", "Agora não"]'::jsonb, 'chat', NEW.master_id);
  END IF;
  RETURN NEW;
END $$;

-- ---------------- Funcoes da Gestao ----------------
CREATE OR REPLACE FUNCTION public.platform_support_list() RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
BEGIN
  PERFORM public.f5_require_platform_admin();
  RETURN COALESCE((SELECT jsonb_agg(x ORDER BY x->>'last_at' DESC) FROM (
    SELECT jsonb_build_object('id', t.id, 'code', t.ticket_code, 'kind', t.kind, 'title', COALESCE(t.title, left(t.description, 90)),
      'status', t.status, 'stage', t.stage, 'tags', t.tags, 'module', t.module, 'master_id', t.master_id,
      'account', COALESCE(s.name, t.venue_name), 'user_name', t.user_name, 'created_at', t.created_at,
      'last_at', GREATEST(t.updated_at, COALESCE(lm.created_at, t.updated_at)),
      'last_text', lm.message, 'unread', COALESCE(lm.sender_role <> 'dev', false)) AS x
    FROM public.support_tickets t
    LEFT JOIN public.spaces s ON s.id = t.master_id
    LEFT JOIN LATERAL (SELECT m.message, m.sender_role, m.created_at FROM public.support_ticket_messages m WHERE m.ticket_id = t.id ORDER BY m.created_at DESC LIMIT 1) lm ON true
  ) q), '[]'::jsonb);
END $$;

CREATE OR REPLACE FUNCTION public.platform_support_detail(p_id uuid) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE t public.support_tickets%ROWTYPE;
BEGIN
  PERFORM public.f5_require_platform_admin();
  SELECT * INTO t FROM public.support_tickets WHERE id = p_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'Chamado não encontrado.'; END IF;
  RETURN jsonb_build_object(
    'ticket', to_jsonb(t) || jsonb_build_object('account', (SELECT name FROM public.spaces WHERE id = t.master_id)),
    'messages', COALESCE((SELECT jsonb_agg(jsonb_build_object('id', m.id, 'sender_name', m.sender_name, 'sender_role', m.sender_role, 'message', m.message, 'created_at', m.created_at) ORDER BY m.created_at)
                          FROM public.support_ticket_messages m WHERE m.ticket_id = t.id), '[]'::jsonb),
    'events', COALESCE((SELECT jsonb_agg(jsonb_build_object('id', e.id, 'kind', e.kind, 'author_name', e.author_name, 'text', e.text, 'created_at', e.created_at) ORDER BY e.created_at)
                        FROM public.support_ticket_events e WHERE e.ticket_id = t.id), '[]'::jsonb),
    'avatar', CASE WHEN t.ref_kind = 'account_avatar' THEN (
      SELECT jsonb_build_object('id', a.id, 'name', a.display_name, 'photo_url', a.photo_url, 'brief', a.brief, 'status', a.status, 'agent_id', a.agent_id,
        'area', a.area, 'venue_id', a.venue_id, 'venue_name', v.name, 'request_form', a.request_form, 'attachments', a.attachments, 'is_custom', a.is_custom,
        'released_at', a.released_at, 'notified_stages', a.notified_stages, 'template_id', a.template_id)
      FROM public.account_avatars a LEFT JOIN public.venues v ON v.id = a.venue_id WHERE a.id::text = t.ref_id AND a.master_id = t.master_id) END);
END $$;

CREATE OR REPLACE FUNCTION public.platform_support_set_status(p_id uuid, p_status text) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_me text := (SELECT name FROM public.collaborators WHERE id = public.f5_current_collaborator_id());
BEGIN
  PERFORM public.f5_require_platform_admin();
  IF p_status NOT IN ('new', 'in_progress', 'resolved') THEN RAISE EXCEPTION 'Situação inválida.'; END IF;
  UPDATE public.support_tickets SET status = p_status, updated_at = now() WHERE id = p_id AND status IS DISTINCT FROM p_status;
  IF FOUND THEN PERFORM public.f5_support_event(p_id, 'status', 'Situação: ' || CASE p_status WHEN 'new' THEN 'Novo' WHEN 'in_progress' THEN 'Em andamento' ELSE 'Resolvido' END || '.', v_me); END IF;
END $$;

CREATE OR REPLACE FUNCTION public.platform_support_set_tags(p_id uuid, p_tags text[]) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  PERFORM public.f5_require_platform_admin();
  UPDATE public.support_tickets SET tags = (SELECT COALESCE(array_agg(DISTINCT lower(left(btrim(x), 30))), '{}') FROM unnest(p_tags) x WHERE btrim(x) <> ''), updated_at = now() WHERE id = p_id;
END $$;

CREATE OR REPLACE FUNCTION public.platform_support_note(p_id uuid, p_text text, p_kind text DEFAULT 'note') RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  PERFORM public.f5_require_platform_admin();
  IF COALESCE(btrim(p_text), '') = '' THEN RAISE EXCEPTION 'Escreva o que foi feito.'; END IF;
  PERFORM public.f5_support_event(p_id, CASE WHEN p_kind IN ('note', 'system') THEN p_kind ELSE 'note' END, btrim(p_text),
          (SELECT name FROM public.collaborators WHERE id = public.f5_current_collaborator_id()));
END $$;

CREATE OR REPLACE FUNCTION public.platform_support_send(p_id uuid, p_text text) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_me public.collaborators%ROWTYPE;
BEGIN
  PERFORM public.f5_require_platform_admin();
  IF COALESCE(btrim(p_text), '') = '' THEN RAISE EXCEPTION 'Escreva a mensagem.'; END IF;
  SELECT * INTO v_me FROM public.collaborators WHERE id = public.f5_current_collaborator_id();
  INSERT INTO public.support_ticket_messages (ticket_id, sender_id, sender_name, sender_role, message)
  VALUES (p_id, COALESCE(v_me.id::text, 'f5'), 'Equipe F5', 'dev', left(btrim(p_text), 4000));
  UPDATE public.support_tickets SET updated_at = now(), status = CASE WHEN status = 'new' THEN 'in_progress' ELSE status END WHERE id = p_id;
END $$;

-- Avisos de etapa: dados e marca de enviado (uma vez por etapa)
CREATE OR REPLACE FUNCTION public.platform_avatar_ready_info(p_id UUID) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
BEGIN
  PERFORM public.f5_require_platform_admin();
  RETURN (SELECT jsonb_build_object('name', a.display_name, 'status', a.status, 'notified', a.ready_notified_at IS NOT NULL,
            'notified_stages', a.notified_stages, 'email', m.email, 'phone', m.phone, 'owner_name', m.name, 'account_name', s.name, 'brief', a.brief,
            'ticket_id', (SELECT t.id FROM public.support_tickets t WHERE t.ref_kind = 'account_avatar' AND t.ref_id = a.id::text ORDER BY t.created_at DESC LIMIT 1))
          FROM public.account_avatars a
          JOIN public.collaborators m ON m.id = a.master_id
          LEFT JOIN public.spaces s ON s.id = a.master_id
          WHERE a.id = p_id);
END $$;

CREATE OR REPLACE FUNCTION public.platform_avatar_stage_notified(p_id uuid, p_stage text, p_result text) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_ticket uuid;
BEGIN
  PERFORM public.f5_require_platform_admin();
  UPDATE public.account_avatars SET notified_stages = (SELECT array_agg(DISTINCT x) FROM unnest(notified_stages || p_stage) x),
         ready_notified_at = CASE WHEN p_stage = 'configurado' THEN COALESCE(ready_notified_at, now()) ELSE ready_notified_at END
   WHERE id = p_id;
  SELECT t.id INTO v_ticket FROM public.support_tickets t WHERE t.ref_kind = 'account_avatar' AND t.ref_id = p_id::text ORDER BY t.created_at DESC LIMIT 1;
  IF v_ticket IS NOT NULL THEN PERFORM public.f5_support_event(v_ticket, 'system', p_result, 'Avisos automáticos'); END IF;
END $$;

-- Mensagem automatica do suporte no #IMP (quando a etapa muda)
CREATE OR REPLACE FUNCTION public.platform_support_auto_message(p_ticket uuid, p_text text) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  PERFORM public.f5_require_platform_admin();
  INSERT INTO public.support_ticket_messages (ticket_id, sender_id, sender_name, sender_role, message)
  VALUES (p_ticket, 'f5', 'Equipe F5', 'dev', left(p_text, 4000));
END $$;

DO $$ DECLARE f text; BEGIN
  FOREACH f IN ARRAY ARRAY['platform_support_list()', 'platform_support_detail(uuid)', 'platform_support_set_status(uuid,text)', 'platform_support_set_tags(uuid,text[])',
                           'platform_support_note(uuid,text,text)', 'platform_support_send(uuid,text)', 'platform_avatar_stage_notified(uuid,text,text)',
                           'platform_support_auto_message(uuid,text)', 'platform_avatar_ready_info(uuid)'] LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION public.%s FROM PUBLIC, anon', f);
    EXECUTE format('GRANT EXECUTE ON FUNCTION public.%s TO authenticated', f);
  END LOOP;
END $$;

-- Pedidos de avatar ja existentes ganham o seu #IMP (uma vez)
INSERT INTO public.support_tickets (ticket_code, user_id, user_name, user_email, user_role, venue_id, venue_name, module, description, status, kind, master_id, tags, ref_kind, ref_id, stage, title, attachments)
SELECT '#IMP-' || lpad((floor(random() * 100000))::int::text, 5, '0'), COALESCE(r.requested_by_email, 'cliente'), COALESCE(r.requested_by_name, 'Cliente'), r.requested_by_email, 'master',
       a.venue_id, v.name, 'avatar', COALESCE(r.body, r.title),
       CASE WHEN a.released_at IS NOT NULL THEN 'resolved' WHEN a.status = 'pendente' THEN 'new' ELSE 'in_progress' END,
       'implementation', a.master_id, ARRAY['imp', 'avatar'], 'account_avatar', a.id::text,
       CASE WHEN a.released_at IS NOT NULL THEN 'pronto' ELSE a.status END, r.title, COALESCE(a.attachments, '[]'::jsonb)
  FROM public.account_avatars a
  JOIN public.platform_requests r ON r.ref_id = a.id::text AND r.master_id = a.master_id
  LEFT JOIN public.venues v ON v.id = a.venue_id
 WHERE NOT EXISTS (SELECT 1 FROM public.support_tickets t WHERE t.ref_kind = 'account_avatar' AND t.ref_id = a.id::text);
