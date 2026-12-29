-- Convite para espaço de trabalho chega na central de notificações (e no aparelho, pelo gatilho de push que já existe).
-- A linha nasce no espaço de QUEM FOI CONVIDADO (master_id dele); só a própria pessoa lê. Idempotente.
-- No deploy: aplicar DEPOIS do app no ar (a tela antiga não conhece o tipo 'invite').

ALTER TABLE public.notifications DROP CONSTRAINT IF EXISTS notifications_type_check;
ALTER TABLE public.notifications ADD CONSTRAINT notifications_type_check CHECK (type IN (
  'new_opportunity', 'message', 'task', 'contract', 'post_sale', 'appointment', 'visit_tasting',
  'support', 'announcement', 'opentask', 'invite'));

-- Colegas do espaço em que a pessoa está não podem ler o convite que ela recebeu de outra empresa
DROP POLICY IF EXISTS notifications_invite_owner_only ON public.notifications;
CREATE POLICY notifications_invite_owner_only ON public.notifications AS RESTRICTIVE
  FOR ALL TO authenticated
  USING (type <> 'invite' OR recipient_id = (SELECT public.f5_current_collaborator_id()))
  WITH CHECK (type <> 'invite' OR recipient_id = (SELECT public.f5_current_collaborator_id()));

-- Uma linha por ficha da pessoa (o sino mostra a do espaço em que ela está agora)
CREATE OR REPLACE FUNCTION public.f5_notify_space_invite(p_invite UUID) RETURNS VOID
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE i public.space_invites%ROWTYPE; v_space TEXT; c RECORD;
BEGIN
  SELECT * INTO i FROM public.space_invites WHERE id = p_invite AND status = 'pending';
  IF NOT FOUND THEN RETURN; END IF;
  SELECT name INTO v_space FROM public.spaces WHERE id = i.space_id;
  FOR c IN
    SELECT id, COALESCE(master_id, id) AS master_id FROM public.collaborators
     WHERE lower(email) = lower(i.email) AND active IS NOT FALSE AND is_agent IS NOT TRUE
       AND COALESCE(master_id, id) <> i.space_id
  LOOP
    BEGIN
      INSERT INTO public.notifications (master_id, recipient_id, type, title, body, payload, dedupe_key)
      VALUES (c.master_id, c.id, 'invite', 'Convite para ' || COALESCE(v_space, 'um espaço de trabalho'),
              COALESCE(NULLIF(i.inviter_name, ''), 'Alguém') || ' convidou você. Toque para aceitar ou recusar.',
              jsonb_build_object('inviteId', i.id), 'invite:' || i.id)
      ON CONFLICT (recipient_id, dedupe_key) WHERE dedupe_key IS NOT NULL DO NOTHING;
    EXCEPTION WHEN OTHERS THEN RAISE WARNING 'convite sem notificação: %', SQLERRM;
    END;
  END LOOP;
END $$;
REVOKE ALL ON FUNCTION public.f5_notify_space_invite(UUID) FROM PUBLIC, anon, authenticated;

-- Criado: avisa. Respondido: marca como lida. Revogado (ou reenviado): some.
CREATE OR REPLACE FUNCTION public.f5_on_space_invite() RETURNS TRIGGER
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    PERFORM public.f5_notify_space_invite(NEW.id);
  ELSIF NEW.status = 'revoked' THEN
    DELETE FROM public.notifications WHERE type = 'invite' AND dedupe_key = 'invite:' || NEW.id;
  ELSIF NEW.status <> 'pending' THEN
    UPDATE public.notifications SET read_at = COALESCE(read_at, now()) WHERE type = 'invite' AND dedupe_key = 'invite:' || NEW.id;
  END IF;
  RETURN NEW;
EXCEPTION WHEN OTHERS THEN
  RAISE WARNING 'aviso de convite falhou: %', SQLERRM;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS trg_f5_space_invite_notify ON public.space_invites;
CREATE TRIGGER trg_f5_space_invite_notify AFTER INSERT OR UPDATE OF status ON public.space_invites
  FOR EACH ROW EXECUTE FUNCTION public.f5_on_space_invite();

-- Convites que já estavam esperando resposta
SELECT public.f5_notify_space_invite(id) FROM public.space_invites WHERE status = 'pending';
