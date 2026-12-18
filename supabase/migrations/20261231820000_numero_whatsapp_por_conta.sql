-- O mesmo número de WhatsApp pode ser conectado em contas (Masters) diferentes.
-- A trava continua valendo dentro da mesma conta: um número não pode estar em duas origens ativas do mesmo Master.
-- Antes a trava olhava todas as contas e bloqueava (em silêncio) a gravação da conexão numa conta nova.
CREATE OR REPLACE FUNCTION public.f5_sources_unique_phone() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $function$
DECLARE
  v_new text := regexp_replace(COALESCE(NEW.configuration ->> 'connectedPhone', ''), '\D', '', 'g');
  v_key text;
  v_master uuid;
BEGIN
  IF NEW.type <> 'whatsapp_api' OR v_new = '' OR NEW.status = 'inactive' THEN RETURN NEW; END IF;
  IF TG_OP = 'UPDATE' AND v_new = regexp_replace(COALESCE(OLD.configuration ->> 'connectedPhone', ''), '\D', '', 'g') THEN
    RETURN NEW;
  END IF;
  v_master := COALESCE(NEW.master_id, (SELECT v.master_id FROM public.venues v WHERE v.id::text = NEW.venue_id::text LIMIT 1));
  v_key := COALESCE(public.phone_match_key(v_new), v_new);
  PERFORM pg_advisory_xact_lock(hashtext('wa_phone:' || v_key));
  IF EXISTS (
    SELECT 1 FROM public.sources s
     WHERE s.id <> NEW.id AND s.type = 'whatsapp_api' AND s.status IS DISTINCT FROM 'inactive'
       AND COALESCE(s.configuration ->> 'connectedPhone', '') <> ''
       AND COALESCE(public.phone_match_key(s.configuration ->> 'connectedPhone'),
                    regexp_replace(s.configuration ->> 'connectedPhone', '\D', '', 'g')) = v_key
       AND COALESCE(s.master_id, (SELECT v.master_id FROM public.venues v WHERE v.id::text = s.venue_id::text LIMIT 1)) IS NOT DISTINCT FROM v_master
  ) THEN
    RAISE EXCEPTION 'Este número já está conectado em outra instância desta conta. Desconecte-o lá antes de conectar aqui.'
      USING errcode = '23505';
  END IF;
  RETURN NEW;
END $function$;
