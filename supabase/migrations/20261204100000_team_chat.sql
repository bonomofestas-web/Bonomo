-- Chat interno da equipe (aba Equipe): conversas diretas e grupos, sempre dentro do mesmo Master.
-- Regras:
--   * Colaborador só conversa com quem compartilha unidade (venue_ids/venue_id).
--   * Diretoria (master, diretor, dev) alcança todos do próprio Master e cria grupos mistos.
--   * Tempo real por Broadcast privado: 1 canal por pessoa (team-user:<id>) + canal efêmero por conversa (team-conv:<id>, "digitando").
-- RLS estrita (nada de USING (true)). Idempotente.

-- ---------------------------------------------------------------------------
-- Tabelas
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.team_conversations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  master_id uuid NOT NULL,
  kind text NOT NULL CHECK (kind IN ('direct', 'group')),
  title text CHECK (title IS NULL OR length(btrim(title)) BETWEEN 1 AND 80),
  avatar_url text,
  direct_key text,
  created_by uuid REFERENCES public.collaborators (id) ON DELETE SET NULL,
  last_message_at timestamptz,
  last_message_preview text,
  last_message_sender_id uuid,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS team_conversations_direct_key_uidx
  ON public.team_conversations (master_id, direct_key) WHERE direct_key IS NOT NULL;
CREATE INDEX IF NOT EXISTS team_conversations_master_idx ON public.team_conversations (master_id);

CREATE TABLE IF NOT EXISTS public.team_conversation_members (
  conversation_id uuid NOT NULL REFERENCES public.team_conversations (id) ON DELETE CASCADE,
  collaborator_id uuid NOT NULL REFERENCES public.collaborators (id) ON DELETE CASCADE,
  master_id uuid NOT NULL,
  role text NOT NULL DEFAULT 'member' CHECK (role IN ('owner', 'admin', 'member')),
  last_read_at timestamptz,
  muted boolean NOT NULL DEFAULT false,
  pinned boolean NOT NULL DEFAULT false,
  joined_at timestamptz NOT NULL DEFAULT now(),
  left_at timestamptz,
  PRIMARY KEY (conversation_id, collaborator_id)
);
CREATE INDEX IF NOT EXISTS team_conversation_members_collab_idx
  ON public.team_conversation_members (collaborator_id) WHERE left_at IS NULL;

CREATE TABLE IF NOT EXISTS public.team_messages (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  master_id uuid NOT NULL,
  conversation_id uuid NOT NULL REFERENCES public.team_conversations (id) ON DELETE CASCADE,
  sender_id uuid REFERENCES public.collaborators (id) ON DELETE SET NULL,
  kind text NOT NULL DEFAULT 'text' CHECK (kind IN ('text', 'image', 'file', 'audio', 'system')),
  body text NOT NULL DEFAULT '' CHECK (length(body) <= 4000),
  attachments jsonb NOT NULL DEFAULT '[]'::jsonb,
  reply_to_id uuid REFERENCES public.team_messages (id) ON DELETE SET NULL,
  edited_at timestamptz,
  deleted_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS team_messages_conv_created_idx
  ON public.team_messages (conversation_id, created_at DESC);

CREATE TABLE IF NOT EXISTS public.team_message_reactions (
  message_id uuid NOT NULL REFERENCES public.team_messages (id) ON DELETE CASCADE,
  collaborator_id uuid NOT NULL REFERENCES public.collaborators (id) ON DELETE CASCADE,
  reaction text NOT NULL CHECK (reaction IN ('thumbs-up', 'heart', 'check', 'laugh', 'party', 'eye')),
  conversation_id uuid NOT NULL,
  master_id uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (message_id, collaborator_id, reaction)
);
CREATE INDEX IF NOT EXISTS team_message_reactions_conv_idx ON public.team_message_reactions (conversation_id);

ALTER TABLE public.team_conversations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.team_conversation_members ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.team_messages ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.team_message_reactions ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON public.team_conversations FROM anon, authenticated;
REVOKE ALL ON public.team_conversation_members FROM anon, authenticated;
REVOKE ALL ON public.team_messages FROM anon, authenticated;
REVOKE ALL ON public.team_message_reactions FROM anon, authenticated;

GRANT SELECT ON public.team_conversations TO authenticated;
GRANT SELECT ON public.team_conversation_members TO authenticated;
GRANT UPDATE (last_read_at, muted, pinned) ON public.team_conversation_members TO authenticated;
GRANT SELECT ON public.team_messages TO authenticated;
GRANT INSERT (id, conversation_id, sender_id, kind, body, attachments, reply_to_id) ON public.team_messages TO authenticated;
GRANT UPDATE (body, attachments, edited_at, deleted_at) ON public.team_messages TO authenticated;
GRANT SELECT, DELETE ON public.team_message_reactions TO authenticated;
GRANT INSERT (message_id, collaborator_id, reaction) ON public.team_message_reactions TO authenticated;

-- ---------------------------------------------------------------------------
-- Funções auxiliares
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.f5_team_master_of(p_collab uuid) RETURNS uuid
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT COALESCE(c.master_id, c.id) FROM public.collaborators c WHERE c.id = p_collab
$$;

-- Diretoria do chat: alcança todos do Master e cria grupos mistos
CREATE OR REPLACE FUNCTION public.f5_team_is_director(p_collab uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.collaborators c
    WHERE c.id = p_collab
      AND (
        lower(coalesce(c.role, '')) IN ('master', 'diretor', 'diretoria')
        OR COALESCE(c.is_dev, false)
        OR lower(coalesce(c.department, '')) = 'diretoria'
        OR 'diretoria' = ANY (COALESCE(c.sectors, '{}'))
      )
  )
$$;

CREATE OR REPLACE FUNCTION public.f5_team_can_reach(p_a uuid, p_b uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.collaborators a, public.collaborators b
    WHERE a.id = p_a AND b.id = p_b AND a.id <> b.id
      AND COALESCE(a.active, true) AND COALESCE(b.active, true)
      AND COALESCE(a.master_id, a.id) = COALESCE(b.master_id, b.id)
      AND (
        public.f5_team_is_director(a.id)
        OR public.f5_team_is_director(b.id)
        OR (COALESCE(a.venue_ids, '{}') || COALESCE(ARRAY[a.venue_id], '{}'))
           && (COALESCE(b.venue_ids, '{}') || COALESCE(ARRAY[b.venue_id], '{}'))
      )
  )
$$;

CREATE OR REPLACE FUNCTION public.f5_is_team_member(p_conversation uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.team_conversation_members m
    WHERE m.conversation_id = p_conversation
      AND m.collaborator_id = public.f5_my_collaborator_id()
      AND m.left_at IS NULL
  )
$$;

-- Envia um evento privado para todos os membros ativos de uma conversa
CREATE OR REPLACE FUNCTION public.f5_team_notify_members(p_conversation uuid, p_event text, p_payload jsonb) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  r record;
BEGIN
  FOR r IN
    SELECT collaborator_id FROM public.team_conversation_members
    WHERE conversation_id = p_conversation AND left_at IS NULL
  LOOP
    BEGIN
      PERFORM realtime.send(p_payload, p_event, 'team-user:' || r.collaborator_id::text, true);
    EXCEPTION WHEN OTHERS THEN
      NULL; -- tempo real nunca bloqueia a gravação
    END;
  END LOOP;
END;
$$;

CREATE OR REPLACE FUNCTION public.f5_team_notify_user(p_collab uuid, p_event text, p_payload jsonb) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  PERFORM realtime.send(p_payload, p_event, 'team-user:' || p_collab::text, true);
EXCEPTION WHEN OTHERS THEN
  NULL;
END;
$$;

CREATE OR REPLACE FUNCTION public.f5_team_message_json(m public.team_messages) RETURNS jsonb
LANGUAGE sql IMMUTABLE AS $$
  SELECT jsonb_build_object(
    'id', m.id, 'conversation_id', m.conversation_id, 'sender_id', m.sender_id, 'kind', m.kind,
    'body', m.body, 'attachments', m.attachments, 'reply_to_id', m.reply_to_id,
    'edited_at', m.edited_at, 'deleted_at', m.deleted_at, 'created_at', m.created_at
  )
$$;

CREATE OR REPLACE FUNCTION public.f5_team_preview(p_kind text, p_body text) RETURNS text
LANGUAGE sql IMMUTABLE AS $$
  SELECT CASE
    WHEN p_kind = 'image' AND btrim(p_body) = '' THEN 'Imagem'
    WHEN p_kind = 'audio' THEN 'Áudio'
    WHEN p_kind = 'file' AND btrim(p_body) = '' THEN 'Arquivo'
    ELSE left(regexp_replace(p_body, '\s+', ' ', 'g'), 140)
  END
$$;

REVOKE ALL ON FUNCTION public.f5_team_master_of(uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.f5_team_is_director(uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.f5_team_can_reach(uuid, uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.f5_is_team_member(uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.f5_team_notify_members(uuid, text, jsonb) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.f5_team_notify_user(uuid, text, jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.f5_team_is_director(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.f5_team_can_reach(uuid, uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.f5_is_team_member(uuid) TO authenticated;

-- ---------------------------------------------------------------------------
-- Policies
-- ---------------------------------------------------------------------------
DROP POLICY IF EXISTS team_conversations_member_read ON public.team_conversations;
CREATE POLICY team_conversations_member_read ON public.team_conversations FOR SELECT TO authenticated
  USING (master_id = (SELECT public.f5_current_master_id()) AND public.f5_is_team_member(id));

DROP POLICY IF EXISTS team_members_read ON public.team_conversation_members;
CREATE POLICY team_members_read ON public.team_conversation_members FOR SELECT TO authenticated
  USING (master_id = (SELECT public.f5_current_master_id()) AND public.f5_is_team_member(conversation_id));

DROP POLICY IF EXISTS team_members_update_own ON public.team_conversation_members;
CREATE POLICY team_members_update_own ON public.team_conversation_members FOR UPDATE TO authenticated
  USING (collaborator_id = (SELECT public.f5_my_collaborator_id()) AND left_at IS NULL)
  WITH CHECK (collaborator_id = (SELECT public.f5_my_collaborator_id()) AND master_id = (SELECT public.f5_current_master_id()));

DROP POLICY IF EXISTS team_messages_read ON public.team_messages;
CREATE POLICY team_messages_read ON public.team_messages FOR SELECT TO authenticated
  USING (master_id = (SELECT public.f5_current_master_id()) AND public.f5_is_team_member(conversation_id));

DROP POLICY IF EXISTS team_messages_insert ON public.team_messages;
CREATE POLICY team_messages_insert ON public.team_messages FOR INSERT TO authenticated
  WITH CHECK (
    sender_id = (SELECT public.f5_my_collaborator_id())
    AND master_id = (SELECT public.f5_current_master_id())
    AND kind <> 'system'
    AND public.f5_is_team_member(conversation_id)
  );

DROP POLICY IF EXISTS team_messages_update_own ON public.team_messages;
CREATE POLICY team_messages_update_own ON public.team_messages FOR UPDATE TO authenticated
  USING (sender_id = (SELECT public.f5_my_collaborator_id()) AND kind <> 'system' AND public.f5_is_team_member(conversation_id))
  WITH CHECK (sender_id = (SELECT public.f5_my_collaborator_id()) AND master_id = (SELECT public.f5_current_master_id()));

DROP POLICY IF EXISTS team_reactions_read ON public.team_message_reactions;
CREATE POLICY team_reactions_read ON public.team_message_reactions FOR SELECT TO authenticated
  USING (master_id = (SELECT public.f5_current_master_id()) AND public.f5_is_team_member(conversation_id));

DROP POLICY IF EXISTS team_reactions_insert ON public.team_message_reactions;
CREATE POLICY team_reactions_insert ON public.team_message_reactions FOR INSERT TO authenticated
  WITH CHECK (
    collaborator_id = (SELECT public.f5_my_collaborator_id())
    AND master_id = (SELECT public.f5_current_master_id())
    AND public.f5_is_team_member(conversation_id)
  );

DROP POLICY IF EXISTS team_reactions_delete_own ON public.team_message_reactions;
CREATE POLICY team_reactions_delete_own ON public.team_message_reactions FOR DELETE TO authenticated
  USING (collaborator_id = (SELECT public.f5_my_collaborator_id()));

-- ---------------------------------------------------------------------------
-- Triggers
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.f5_team_messages_before() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    SELECT c.master_id INTO NEW.master_id FROM public.team_conversations c WHERE c.id = NEW.conversation_id;
    IF NEW.kind <> 'system' THEN
      NEW.sender_id := COALESCE(public.f5_my_collaborator_id(), NEW.sender_id);
    END IF;
    NEW.created_at := now();
    NEW.edited_at := NULL;
    NEW.deleted_at := NULL;
    IF NEW.reply_to_id IS NOT NULL AND NOT EXISTS (
      SELECT 1 FROM public.team_messages r WHERE r.id = NEW.reply_to_id AND r.conversation_id = NEW.conversation_id
    ) THEN
      NEW.reply_to_id := NULL;
    END IF;
    IF jsonb_typeof(NEW.attachments) <> 'array' THEN
      NEW.attachments := '[]'::jsonb;
    END IF;
    IF NEW.kind <> 'system' AND btrim(NEW.body) = '' AND jsonb_array_length(NEW.attachments) = 0 THEN
      RAISE EXCEPTION 'Mensagem vazia';
    END IF;
  ELSE
    -- Campos fixos depois do envio
    NEW.id := OLD.id;
    NEW.master_id := OLD.master_id;
    NEW.conversation_id := OLD.conversation_id;
    NEW.sender_id := OLD.sender_id;
    NEW.kind := OLD.kind;
    NEW.reply_to_id := OLD.reply_to_id;
    NEW.created_at := OLD.created_at;
    IF OLD.deleted_at IS NOT NULL THEN
      RETURN OLD; -- apagada não volta
    END IF;
    IF NEW.deleted_at IS NOT NULL THEN
      NEW.deleted_at := now();
      NEW.body := '';
      NEW.attachments := '[]'::jsonb;
    ELSIF NEW.body IS DISTINCT FROM OLD.body THEN
      NEW.edited_at := now();
      NEW.attachments := OLD.attachments;
    ELSE
      NEW.attachments := OLD.attachments;
      NEW.edited_at := OLD.edited_at;
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION public.f5_team_messages_after() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    UPDATE public.team_conversations
       SET last_message_at = NEW.created_at,
           last_message_preview = public.f5_team_preview(NEW.kind, NEW.body),
           last_message_sender_id = NEW.sender_id
     WHERE id = NEW.conversation_id;
    PERFORM public.f5_team_notify_members(NEW.conversation_id, 'message', public.f5_team_message_json(NEW));
  ELSE
    IF NEW.deleted_at IS NOT NULL AND OLD.deleted_at IS NULL THEN
      UPDATE public.team_conversations
         SET last_message_preview = 'Mensagem apagada'
       WHERE id = NEW.conversation_id AND last_message_at = NEW.created_at;
    ELSIF NEW.body IS DISTINCT FROM OLD.body THEN
      UPDATE public.team_conversations
         SET last_message_preview = public.f5_team_preview(NEW.kind, NEW.body)
       WHERE id = NEW.conversation_id AND last_message_at = NEW.created_at;
    END IF;
    PERFORM public.f5_team_notify_members(NEW.conversation_id, 'message_updated', public.f5_team_message_json(NEW));
  END IF;
  RETURN NULL;
END;
$$;

DROP TRIGGER IF EXISTS team_messages_before ON public.team_messages;
CREATE TRIGGER team_messages_before BEFORE INSERT OR UPDATE ON public.team_messages
  FOR EACH ROW EXECUTE FUNCTION public.f5_team_messages_before();
DROP TRIGGER IF EXISTS team_messages_after ON public.team_messages;
CREATE TRIGGER team_messages_after AFTER INSERT OR UPDATE ON public.team_messages
  FOR EACH ROW EXECUTE FUNCTION public.f5_team_messages_after();

CREATE OR REPLACE FUNCTION public.f5_team_reactions_before() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  NEW.collaborator_id := COALESCE(public.f5_my_collaborator_id(), NEW.collaborator_id);
  SELECT m.conversation_id, m.master_id INTO NEW.conversation_id, NEW.master_id
    FROM public.team_messages m WHERE m.id = NEW.message_id AND m.deleted_at IS NULL;
  IF NEW.conversation_id IS NULL THEN
    RAISE EXCEPTION 'Mensagem indisponível';
  END IF;
  NEW.created_at := now();
  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION public.f5_team_reactions_after() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  r public.team_message_reactions;
BEGIN
  r := CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
  PERFORM public.f5_team_notify_members(r.conversation_id, 'reaction', jsonb_build_object(
    'op', lower(TG_OP), 'message_id', r.message_id, 'conversation_id', r.conversation_id,
    'collaborator_id', r.collaborator_id, 'reaction', r.reaction
  ));
  RETURN NULL;
END;
$$;

DROP TRIGGER IF EXISTS team_reactions_before ON public.team_message_reactions;
CREATE TRIGGER team_reactions_before BEFORE INSERT ON public.team_message_reactions
  FOR EACH ROW EXECUTE FUNCTION public.f5_team_reactions_before();
DROP TRIGGER IF EXISTS team_reactions_after ON public.team_message_reactions;
CREATE TRIGGER team_reactions_after AFTER INSERT OR DELETE ON public.team_message_reactions
  FOR EACH ROW EXECUTE FUNCTION public.f5_team_reactions_after();

CREATE OR REPLACE FUNCTION public.f5_team_members_after() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF TG_OP = 'UPDATE' AND NEW.last_read_at IS DISTINCT FROM OLD.last_read_at
     AND NEW.left_at IS NULL AND OLD.left_at IS NULL THEN
    PERFORM public.f5_team_notify_members(NEW.conversation_id, 'read', jsonb_build_object(
      'conversation_id', NEW.conversation_id, 'collaborator_id', NEW.collaborator_id, 'last_read_at', NEW.last_read_at
    ));
  END IF;
  -- Entradas chegam aos clientes pela mensagem de sistema (evento 'message' de conversa desconhecida recarrega a caixa).
  IF TG_OP = 'UPDATE' AND NEW.left_at IS NOT NULL AND OLD.left_at IS NULL THEN
    PERFORM public.f5_team_notify_user(NEW.collaborator_id, 'conversation', jsonb_build_object('conversation_id', NEW.conversation_id, 'removed', true));
  ELSIF TG_OP = 'UPDATE' AND NEW.role IS DISTINCT FROM OLD.role AND NEW.left_at IS NULL THEN
    PERFORM public.f5_team_notify_members(NEW.conversation_id, 'conversation', jsonb_build_object('conversation_id', NEW.conversation_id));
  END IF;
  RETURN NULL;
END;
$$;

DROP TRIGGER IF EXISTS team_members_after ON public.team_conversation_members;
CREATE TRIGGER team_members_after AFTER INSERT OR UPDATE ON public.team_conversation_members
  FOR EACH ROW EXECUTE FUNCTION public.f5_team_members_after();

-- ---------------------------------------------------------------------------
-- RPCs
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.team_chat_open_direct(p_other uuid) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_me uuid := public.f5_my_collaborator_id();
  v_master uuid := public.f5_current_master_id();
  v_key text;
  v_id uuid;
BEGIN
  IF v_me IS NULL OR v_master IS NULL THEN RAISE EXCEPTION 'Sem sessão'; END IF;
  IF NOT public.f5_team_can_reach(v_me, p_other) THEN
    RAISE EXCEPTION 'Você não tem acesso a esse colaborador';
  END IF;
  v_key := least(v_me::text, p_other::text) || ':' || greatest(v_me::text, p_other::text);
  SELECT id INTO v_id FROM public.team_conversations WHERE master_id = v_master AND direct_key = v_key;
  IF v_id IS NULL THEN
    INSERT INTO public.team_conversations (master_id, kind, direct_key, created_by)
    VALUES (v_master, 'direct', v_key, v_me)
    ON CONFLICT (master_id, direct_key) WHERE direct_key IS NOT NULL DO NOTHING
    RETURNING id INTO v_id;
    IF v_id IS NULL THEN
      SELECT id INTO v_id FROM public.team_conversations WHERE master_id = v_master AND direct_key = v_key;
    END IF;
  END IF;
  INSERT INTO public.team_conversation_members (conversation_id, collaborator_id, master_id, role)
  VALUES (v_id, v_me, v_master, 'member'), (v_id, p_other, v_master, 'member')
  ON CONFLICT (conversation_id, collaborator_id) DO UPDATE SET left_at = NULL
    WHERE public.team_conversation_members.left_at IS NOT NULL;
  RETURN v_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.f5_team_assert_can_add(p_actor uuid, p_members uuid[]) RETURNS void
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_master uuid := public.f5_team_master_of(p_actor);
  v_dir boolean := public.f5_team_is_director(p_actor);
  v_id uuid;
BEGIN
  FOREACH v_id IN ARRAY COALESCE(p_members, '{}') LOOP
    IF v_id = p_actor THEN CONTINUE; END IF;
    IF v_dir THEN
      IF NOT EXISTS (
        SELECT 1 FROM public.collaborators c
        WHERE c.id = v_id AND COALESCE(c.active, true) AND COALESCE(c.master_id, c.id) = v_master
      ) THEN
        RAISE EXCEPTION 'Colaborador fora da sua conta';
      END IF;
    ELSIF NOT public.f5_team_can_reach(p_actor, v_id) THEN
      RAISE EXCEPTION 'Você não tem acesso a um dos colaboradores escolhidos';
    END IF;
  END LOOP;
END;
$$;

CREATE OR REPLACE FUNCTION public.team_chat_create_group(p_title text, p_members uuid[]) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_me uuid := public.f5_my_collaborator_id();
  v_master uuid := public.f5_current_master_id();
  v_id uuid;
BEGIN
  IF v_me IS NULL OR v_master IS NULL THEN RAISE EXCEPTION 'Sem sessão'; END IF;
  IF p_title IS NULL OR length(btrim(p_title)) = 0 THEN RAISE EXCEPTION 'Informe o nome do grupo'; END IF;
  IF COALESCE(cardinality(p_members), 0) = 0 THEN RAISE EXCEPTION 'Escolha ao menos uma pessoa'; END IF;
  PERFORM public.f5_team_assert_can_add(v_me, p_members);

  INSERT INTO public.team_conversations (master_id, kind, title, created_by)
  VALUES (v_master, 'group', btrim(p_title), v_me) RETURNING id INTO v_id;

  INSERT INTO public.team_conversation_members (conversation_id, collaborator_id, master_id, role)
  VALUES (v_id, v_me, v_master, 'owner');
  INSERT INTO public.team_conversation_members (conversation_id, collaborator_id, master_id, role)
  SELECT DISTINCT v_id, u, v_master, 'member' FROM unnest(p_members) u WHERE u <> v_me
  ON CONFLICT DO NOTHING;

  INSERT INTO public.team_messages (conversation_id, sender_id, kind, body)
  VALUES (v_id, v_me, 'system', 'criou o grupo');
  RETURN v_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.team_chat_update_group(
  p_conversation uuid, p_title text DEFAULT NULL, p_add uuid[] DEFAULT NULL, p_remove uuid[] DEFAULT NULL
) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_me uuid := public.f5_my_collaborator_id();
  v_master uuid := public.f5_current_master_id();
  v_role text;
  v_kind text;
  v_count int;
BEGIN
  SELECT c.kind INTO v_kind FROM public.team_conversations c WHERE c.id = p_conversation AND c.master_id = v_master;
  IF v_kind IS DISTINCT FROM 'group' THEN RAISE EXCEPTION 'Grupo não encontrado'; END IF;
  SELECT m.role INTO v_role FROM public.team_conversation_members m
   WHERE m.conversation_id = p_conversation AND m.collaborator_id = v_me AND m.left_at IS NULL;
  IF v_role IS NULL OR (v_role NOT IN ('owner', 'admin') AND NOT public.f5_team_is_director(v_me)) THEN
    RAISE EXCEPTION 'Só administradores do grupo podem alterá-lo';
  END IF;

  IF p_title IS NOT NULL AND length(btrim(p_title)) > 0 THEN
    UPDATE public.team_conversations SET title = btrim(p_title) WHERE id = p_conversation;
  END IF;

  IF COALESCE(cardinality(p_add), 0) > 0 THEN
    PERFORM public.f5_team_assert_can_add(v_me, p_add);
    INSERT INTO public.team_conversation_members (conversation_id, collaborator_id, master_id, role)
    SELECT DISTINCT p_conversation, u, v_master, 'member' FROM unnest(p_add) u WHERE u <> v_me
    ON CONFLICT (conversation_id, collaborator_id) DO UPDATE SET left_at = NULL, joined_at = now()
      WHERE public.team_conversation_members.left_at IS NOT NULL;
    GET DIAGNOSTICS v_count = ROW_COUNT;
    IF v_count > 0 THEN
      INSERT INTO public.team_messages (conversation_id, sender_id, kind, body)
      VALUES (p_conversation, v_me, 'system', 'adicionou ' || v_count || CASE WHEN v_count = 1 THEN ' pessoa' ELSE ' pessoas' END);
    END IF;
  END IF;

  IF COALESCE(cardinality(p_remove), 0) > 0 THEN
    UPDATE public.team_conversation_members
       SET left_at = now()
     WHERE conversation_id = p_conversation AND collaborator_id = ANY (p_remove)
       AND collaborator_id <> v_me AND role <> 'owner' AND left_at IS NULL;
    GET DIAGNOSTICS v_count = ROW_COUNT;
    IF v_count > 0 THEN
      INSERT INTO public.team_messages (conversation_id, sender_id, kind, body)
      VALUES (p_conversation, v_me, 'system', 'removeu ' || v_count || CASE WHEN v_count = 1 THEN ' pessoa' ELSE ' pessoas' END);
    END IF;
  END IF;
END;
$$;

CREATE OR REPLACE FUNCTION public.team_chat_set_admin(p_conversation uuid, p_member uuid, p_admin boolean) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_me uuid := public.f5_my_collaborator_id();
  v_role text;
BEGIN
  SELECT m.role INTO v_role FROM public.team_conversation_members m
   WHERE m.conversation_id = p_conversation AND m.collaborator_id = v_me AND m.left_at IS NULL;
  IF v_role IS DISTINCT FROM 'owner' AND NOT public.f5_team_is_director(v_me) THEN
    RAISE EXCEPTION 'Só o dono do grupo define administradores';
  END IF;
  UPDATE public.team_conversation_members
     SET role = CASE WHEN p_admin THEN 'admin' ELSE 'member' END
   WHERE conversation_id = p_conversation AND collaborator_id = p_member AND role <> 'owner' AND left_at IS NULL;
END;
$$;

CREATE OR REPLACE FUNCTION public.team_chat_leave(p_conversation uuid) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_me uuid := public.f5_my_collaborator_id();
  v_kind text;
  v_role text;
  v_next uuid;
BEGIN
  SELECT c.kind INTO v_kind FROM public.team_conversations c WHERE c.id = p_conversation;
  IF v_kind IS DISTINCT FROM 'group' THEN RAISE EXCEPTION 'Só é possível sair de grupos'; END IF;
  SELECT m.role INTO v_role FROM public.team_conversation_members m
   WHERE m.conversation_id = p_conversation AND m.collaborator_id = v_me AND m.left_at IS NULL;
  IF v_role IS NULL THEN RETURN; END IF;

  INSERT INTO public.team_messages (conversation_id, sender_id, kind, body)
  VALUES (p_conversation, v_me, 'system', 'saiu do grupo');
  UPDATE public.team_conversation_members SET left_at = now()
   WHERE conversation_id = p_conversation AND collaborator_id = v_me;

  IF v_role = 'owner' THEN
    SELECT collaborator_id INTO v_next FROM public.team_conversation_members
     WHERE conversation_id = p_conversation AND left_at IS NULL
     ORDER BY (role = 'admin') DESC, joined_at LIMIT 1;
    IF v_next IS NOT NULL THEN
      UPDATE public.team_conversation_members SET role = 'owner'
       WHERE conversation_id = p_conversation AND collaborator_id = v_next;
    END IF;
  END IF;
END;
$$;

-- Caixa de entrada: conversas do usuário + não lidas + membros (para nomes e "lido por")
CREATE OR REPLACE FUNCTION public.team_chat_inbox(p_conversation uuid DEFAULT NULL) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  WITH me AS (
    SELECT public.f5_my_collaborator_id() AS id, public.f5_current_master_id() AS master_id
  )
  SELECT COALESCE(jsonb_agg(row_data ORDER BY sort_at DESC), '[]'::jsonb)
  FROM (
    SELECT
      COALESCE(c.last_message_at, c.created_at) AS sort_at,
      jsonb_build_object(
        'id', c.id, 'kind', c.kind, 'title', c.title, 'avatar_url', c.avatar_url,
        'created_by', c.created_by, 'created_at', c.created_at,
        'last_message_at', c.last_message_at, 'last_message_preview', c.last_message_preview,
        'last_message_sender_id', c.last_message_sender_id,
        'my_role', mm.role, 'muted', mm.muted, 'pinned', mm.pinned, 'last_read_at', mm.last_read_at,
        'unread_count', (
          SELECT count(*) FROM public.team_messages t
          WHERE t.conversation_id = c.id
            AND t.created_at > COALESCE(mm.last_read_at, mm.joined_at - interval '1 second')
            AND t.sender_id IS DISTINCT FROM mm.collaborator_id
            AND t.kind <> 'system'
            AND t.deleted_at IS NULL
        ),
        'members', (
          SELECT COALESCE(jsonb_agg(jsonb_build_object(
            'collaborator_id', o.collaborator_id, 'role', o.role, 'last_read_at', o.last_read_at
          )), '[]'::jsonb)
          FROM public.team_conversation_members o
          WHERE o.conversation_id = c.id AND o.left_at IS NULL
        )
      ) AS row_data
    FROM me
    JOIN public.team_conversation_members mm ON mm.collaborator_id = me.id AND mm.left_at IS NULL
    JOIN public.team_conversations c ON c.id = mm.conversation_id AND c.master_id = me.master_id
    WHERE (p_conversation IS NULL OR c.id = p_conversation)
      -- conversa direta só aparece depois da primeira mensagem (ou se fui eu quem abriu)
      AND (c.kind = 'group' OR c.last_message_at IS NOT NULL OR c.created_by = me.id OR p_conversation IS NOT NULL)
  ) s
$$;

REVOKE ALL ON FUNCTION public.f5_team_assert_can_add(uuid, uuid[]) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.team_chat_open_direct(uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.team_chat_create_group(text, uuid[]) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.team_chat_update_group(uuid, text, uuid[], uuid[]) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.team_chat_set_admin(uuid, uuid, boolean) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.team_chat_leave(uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.team_chat_inbox(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.team_chat_open_direct(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.team_chat_create_group(text, uuid[]) TO authenticated;
GRANT EXECUTE ON FUNCTION public.team_chat_update_group(uuid, text, uuid[], uuid[]) TO authenticated;
GRANT EXECUTE ON FUNCTION public.team_chat_set_admin(uuid, uuid, boolean) TO authenticated;
GRANT EXECUTE ON FUNCTION public.team_chat_leave(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.team_chat_inbox(uuid) TO authenticated;

-- ---------------------------------------------------------------------------
-- Realtime: canais privados do chat
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.f5_team_topic_allowed(p_topic text) RETURNS boolean
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_conv uuid;
BEGIN
  IF p_topic = 'team-user:' || COALESCE(public.f5_my_collaborator_id()::text, '-') THEN
    RETURN true;
  END IF;
  IF p_topic LIKE 'team-conv:%' THEN
    BEGIN
      v_conv := substring(p_topic FROM 11)::uuid;
    EXCEPTION WHEN OTHERS THEN
      RETURN false;
    END;
    RETURN public.f5_is_team_member(v_conv);
  END IF;
  RETURN false;
END;
$$;
REVOKE ALL ON FUNCTION public.f5_team_topic_allowed(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.f5_team_topic_allowed(text) TO authenticated;

DROP POLICY IF EXISTS team_chat_realtime_read ON realtime.messages;
CREATE POLICY team_chat_realtime_read ON realtime.messages FOR SELECT TO authenticated
  USING (realtime.messages.extension = 'broadcast' AND public.f5_team_topic_allowed((SELECT realtime.topic())));

-- Cliente só publica "digitando" no canal da conversa
DROP POLICY IF EXISTS team_chat_realtime_write ON realtime.messages;
CREATE POLICY team_chat_realtime_write ON realtime.messages FOR INSERT TO authenticated
  WITH CHECK (
    realtime.messages.extension = 'broadcast'
    AND (SELECT realtime.topic()) LIKE 'team-conv:%'
    AND public.f5_team_topic_allowed((SELECT realtime.topic()))
  );
