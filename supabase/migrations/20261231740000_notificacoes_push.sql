-- Notificações push (PWA): aparelhos inscritos por colaborador e gatilhos que avisam o servidor (/api/push).
-- Isolamento: master_id obrigatório; a inscrição só nasce pela função abaixo, sempre para quem está logado.
-- Sem o segredo 'cron_secret' no cofre ou sem aparelho inscrito na conta, nada é disparado. Idempotente.

CREATE TABLE IF NOT EXISTS public.push_subscriptions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  master_id UUID NOT NULL REFERENCES public.collaborators(id) ON DELETE CASCADE,
  collaborator_id UUID NOT NULL REFERENCES public.collaborators(id) ON DELETE CASCADE,
  endpoint TEXT NOT NULL UNIQUE,
  p256dh TEXT NOT NULL,
  auth TEXT NOT NULL,
  user_agent TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_push_subscriptions_owner ON public.push_subscriptions (master_id, collaborator_id);

ALTER TABLE public.push_subscriptions ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "push_subscriptions_owner_select" ON public.push_subscriptions;
CREATE POLICY "push_subscriptions_owner_select" ON public.push_subscriptions
  FOR SELECT TO authenticated
  USING (master_id = public.f5_current_master_id() AND collaborator_id = public.f5_current_collaborator_id());

-- O aparelho passa a ser de quem está logado agora (sai de qualquer outra pessoa que o usou antes)
CREATE OR REPLACE FUNCTION public.f5_push_subscribe(p_endpoint TEXT, p_p256dh TEXT, p_auth TEXT, p_user_agent TEXT)
RETURNS VOID LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_me UUID := public.f5_current_collaborator_id(); v_master UUID := public.f5_current_master_id();
BEGIN
  IF v_me IS NULL OR v_master IS NULL THEN RAISE EXCEPTION 'Sessão inválida.'; END IF;
  IF p_endpoint !~ '^https://' OR length(p_endpoint) > 1000 THEN RAISE EXCEPTION 'Aparelho inválido.'; END IF;
  DELETE FROM public.push_subscriptions WHERE endpoint = p_endpoint;
  INSERT INTO public.push_subscriptions (master_id, collaborator_id, endpoint, p256dh, auth, user_agent)
  VALUES (v_master, v_me, p_endpoint, p_p256dh, p_auth, left(p_user_agent, 300));
END $$;

-- Ao sair da conta ou desligar: só apaga o próprio aparelho (o endereço é secreto de quem o tem)
CREATE OR REPLACE FUNCTION public.f5_push_unsubscribe(p_endpoint TEXT)
RETURNS VOID LANGUAGE sql SECURITY DEFINER SET search_path = public AS $$
  DELETE FROM public.push_subscriptions WHERE endpoint = p_endpoint AND collaborator_id = public.f5_current_collaborator_id();
$$;

REVOKE ALL ON FUNCTION public.f5_push_subscribe(TEXT, TEXT, TEXT, TEXT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.f5_push_unsubscribe(TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.f5_push_subscribe(TEXT, TEXT, TEXT, TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.f5_push_unsubscribe(TEXT) TO authenticated;

-- Chama o servidor depois do commit (pg_net). Nunca derruba a gravação que o disparou.
CREATE OR REPLACE FUNCTION public.f5_push_dispatch(p_kind TEXT, p_id UUID, p_master UUID)
RETURNS VOID LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_secret TEXT;
BEGIN
  IF p_master IS NULL OR NOT EXISTS (SELECT 1 FROM public.push_subscriptions WHERE master_id = p_master) THEN RETURN; END IF;
  SELECT decrypted_secret INTO v_secret FROM vault.decrypted_secrets WHERE name = 'cron_secret' LIMIT 1;
  IF v_secret IS NULL THEN RETURN; END IF;
  PERFORM net.http_post(
    url := 'https://sistemaf5.com.br/api/push?action=event',
    headers := jsonb_build_object('Content-Type', 'application/json', 'Authorization', 'Bearer ' || v_secret),
    body := jsonb_build_object('kind', p_kind, 'id', p_id),
    timeout_milliseconds := 15000);
EXCEPTION WHEN OTHERS THEN RETURN;
END $$;
REVOKE ALL ON FUNCTION public.f5_push_dispatch(TEXT, UUID, UUID) FROM PUBLIC, anon, authenticated;

-- 1) Tudo que já entra na central de notificações (tarefa, contrato, agendamento, projetos...)
CREATE OR REPLACE FUNCTION public.f5_push_on_notification() RETURNS TRIGGER
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  PERFORM public.f5_push_dispatch('notification', NEW.id, NEW.master_id);
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS trg_f5_push_notification ON public.notifications;
CREATE TRIGGER trg_f5_push_notification AFTER INSERT ON public.notifications
  FOR EACH ROW EXECUTE FUNCTION public.f5_push_on_notification();

-- 2) Mensagem recebida do cliente, agora (histórico importado tem horário antigo e fica de fora)
CREATE OR REPLACE FUNCTION public.f5_push_on_message() RETURNS TRIGGER
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NEW.type = 'contact' AND NEW.status = 'delivered' AND NEW.author_id IS NULL
     AND COALESCE(NEW.author_avatar_url, '') <> 'whatsapp_brand'
     AND COALESCE(NEW.title, '') ~* '(receb|compartilhad)'
     AND COALESCE(NEW.message_type, '') <> 'reaction'
     AND NEW.timestamp > now() - interval '5 minutes' THEN
    PERFORM public.f5_push_dispatch('message', NEW.id, NEW.master_id);
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS trg_f5_push_message ON public.lead_activities;
CREATE TRIGGER trg_f5_push_message AFTER INSERT ON public.lead_activities
  FOR EACH ROW EXECUTE FUNCTION public.f5_push_on_message();

-- 3) Lead novo (importações com data antiga não avisam)
CREATE OR REPLACE FUNCTION public.f5_push_on_lead() RETURNS TRIGGER
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF COALESCE(NEW.created_at, now()) > now() - interval '5 minutes' THEN
    PERFORM public.f5_push_dispatch('lead', NEW.id, NEW.master_id);
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS trg_f5_push_lead ON public.leads;
CREATE TRIGGER trg_f5_push_lead AFTER INSERT ON public.leads
  FOR EACH ROW EXECUTE FUNCTION public.f5_push_on_lead();

-- 4) Agendamento marcado ou remarcado: vira notificação mesmo sem ninguém com o sistema aberto.
--    Mesma chave usada pela tela (appt:id:data:hora), então não duplica.
CREATE OR REPLACE FUNCTION public.f5_notify_appointment() RETURNS TRIGGER
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_master UUID; v_kind TEXT;
BEGIN
  IF NEW.venue_id IS NULL OR NEW.date IS NULL OR NEW.date < current_date
     OR lower(COALESCE(NEW.status, '')) IN ('cancelled', 'canceled', 'completed', 'done') THEN RETURN NEW; END IF;
  IF TG_OP = 'UPDATE' AND NEW.date IS NOT DISTINCT FROM OLD.date AND NEW.time IS NOT DISTINCT FROM OLD.time THEN RETURN NEW; END IF;
  SELECT master_id INTO v_master FROM public.venues WHERE id = NEW.venue_id;
  IF v_master IS NULL THEN RETURN NEW; END IF;
  v_kind := CASE WHEN lower(COALESCE(NEW.category, '')) ~ '(visit|degust|tasting)' THEN 'visit_tasting' ELSE 'appointment' END;
  INSERT INTO public.notifications (master_id, venue_id, recipient_id, type, title, body, entity_type, entity_id, payload, dedupe_key)
  SELECT v_master, NEW.venue_id::text, c.id, v_kind,
         CASE WHEN TG_OP = 'UPDATE' THEN 'Agendamento remarcado' ELSE 'Agendamento marcado' END,
         concat_ws(' · ', NULLIF(NEW.lead_name, ''), NEW.title, concat_ws(' ', to_char(NEW.date, 'DD/MM'), NEW.time)),
         'appointment', NEW.id::text,
         jsonb_build_object('appointmentId', NEW.id, 'leadId', NEW.lead_id, 'date', NEW.date, 'time', NEW.time),
         'appt:' || NEW.id || ':' || NEW.date || ':' || COALESCE(NEW.time, '')
    FROM public.collaborators c
   WHERE c.id IN (NEW.responsible_collaborator_id, NEW.sdr_id)
     AND (c.id = v_master OR c.master_id = v_master) AND c.active IS NOT FALSE
  ON CONFLICT (recipient_id, dedupe_key) WHERE dedupe_key IS NOT NULL DO NOTHING;
  RETURN NEW;
EXCEPTION WHEN OTHERS THEN RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS trg_f5_notify_appointment ON public.appointments;
CREATE TRIGGER trg_f5_notify_appointment AFTER INSERT OR UPDATE OF date, time ON public.appointments
  FOR EACH ROW EXECUTE FUNCTION public.f5_notify_appointment();
