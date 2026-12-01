-- Chat da equipe: mensagens encaminhadas ganham a marca "Encaminhada". Idempotente.
ALTER TABLE public.team_messages ADD COLUMN IF NOT EXISTS forwarded boolean NOT NULL DEFAULT false;
GRANT INSERT (forwarded) ON public.team_messages TO authenticated;

CREATE OR REPLACE FUNCTION public.f5_team_message_json(m public.team_messages) RETURNS jsonb
LANGUAGE sql IMMUTABLE AS $$
  SELECT jsonb_build_object(
    'id', m.id, 'conversation_id', m.conversation_id, 'sender_id', m.sender_id, 'kind', m.kind,
    'body', m.body, 'attachments', m.attachments, 'reply_to_id', m.reply_to_id,
    'edited_at', m.edited_at, 'deleted_at', m.deleted_at, 'created_at', m.created_at,
    'forwarded', m.forwarded
  )
$$;

-- Edição não pode mudar a marca de encaminhada
CREATE OR REPLACE FUNCTION public.f5_team_messages_forward_lock() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  NEW.forwarded := OLD.forwarded;
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS team_messages_forward_lock ON public.team_messages;
CREATE TRIGGER team_messages_forward_lock BEFORE UPDATE ON public.team_messages
  FOR EACH ROW EXECUTE FUNCTION public.f5_team_messages_forward_lock();
