-- Modo TV: sinal instantaneo. Quando nasce um evento, as telas da conta que mostram a unidade recebem um "ping"
-- vazio pelo Realtime Broadcast, e a TV busca na hora. O sinal nao leva dado nenhum e a TV continua sem acesso
-- ao banco. O canal sai do hash do token da tela (so quem tem o link sabe). Idempotente.

CREATE OR REPLACE FUNCTION public.f5_tv_ping() RETURNS TRIGGER
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE s RECORD;
BEGIN
  FOR s IN
    SELECT share_token FROM public.tv_screens
     WHERE master_id = NEW.master_id AND link_enabled AND NEW.venue_id = ANY (venue_ids)
  LOOP
    PERFORM realtime.send('{}'::jsonb, 'ping', 'tv:' || encode(sha256(convert_to(s.share_token, 'UTF8')), 'hex'), false);
  END LOOP;
  RETURN NEW;
EXCEPTION WHEN OTHERS THEN RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.f5_tv_ping() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_f5_tv_ping ON public.tv_events;
CREATE TRIGGER trg_f5_tv_ping AFTER INSERT ON public.tv_events
  FOR EACH ROW EXECUTE FUNCTION public.f5_tv_ping();
