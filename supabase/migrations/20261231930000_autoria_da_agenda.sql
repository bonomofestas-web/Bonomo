-- Autoria da disponibilidade de agenda: quem criou e quem ajustou cada período, regra, data e agenda de especialista.
-- Gravado por gatilho (vale para qualquer tela ou chamada) e só leitura para o usuário. Idempotente.

CREATE TABLE IF NOT EXISTS public.agenda_change_log (
  id BIGSERIAL PRIMARY KEY,
  master_id UUID NOT NULL,
  venue_id UUID,
  item_key TEXT NOT NULL,          -- visits | tastings | block:<id> | date:<yyyy-mm-dd> | specialist:<pessoa>:<tipo>
  action TEXT NOT NULL CHECK (action IN ('created', 'updated', 'removed')),
  before JSONB,
  after JSONB,
  actor_id UUID,
  actor_name TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_agenda_change_log_venue ON public.agenda_change_log (master_id, venue_id, item_key, created_at);

ALTER TABLE public.agenda_change_log ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "agenda_change_log_read" ON public.agenda_change_log;
CREATE POLICY "agenda_change_log_read" ON public.agenda_change_log
  FOR SELECT TO authenticated USING (master_id = public.f5_current_master_id());
REVOKE ALL ON public.agenda_change_log FROM anon, authenticated;
GRANT SELECT ON public.agenda_change_log TO authenticated;
GRANT ALL ON public.agenda_change_log TO service_role;

-- Itens de uma configuração de unidade: {chave: conteúdo}, sem carimbos de data e sem o ponteiro do rodízio
CREATE OR REPLACE FUNCTION public.f5_agenda_items(p_visits JSONB, p_tastings JSONB, p_blackout JSONB)
RETURNS JSONB LANGUAGE sql IMMUTABLE AS $$
  SELECT jsonb_build_object(
           'visits', COALESCE(p_visits, '{}'::jsonb) - ARRAY['blockRules','closerDistributionMode','closerIds','closerNextIndex','closerAutoNotify'],
           'tastings', COALESCE(p_tastings, '{}'::jsonb))
      || COALESCE((SELECT jsonb_object_agg('block:' || (e->>'id'), e - ARRAY['createdAt','updatedAt','isBlockRule'])
                     FROM jsonb_array_elements(CASE WHEN jsonb_typeof(p_visits->'blockRules') = 'array' THEN p_visits->'blockRules' ELSE '[]'::jsonb END) e
                    WHERE e->>'id' IS NOT NULL), '{}'::jsonb)
      || COALESCE((SELECT jsonb_object_agg('date:' || (e->>'date'), e - ARRAY['createdAt','updatedAt'])
                     FROM jsonb_array_elements(CASE WHEN jsonb_typeof(p_blackout) = 'array' THEN p_blackout ELSE '[]'::jsonb END) e
                    WHERE e->>'date' IS NOT NULL AND e->>'startDate' IS NULL), '{}'::jsonb)
$$;

-- Regra semanal mudou de verdade? Campos que o app só completa com o padrão ao regravar não contam como ajuste de ninguém.
CREATE OR REPLACE FUNCTION public.f5_agenda_rule_changed(p_old JSONB, p_new JSONB)
RETURNS BOOLEAN LANGUAGE sql IMMUTABLE AS $$
  SELECT COALESCE(p_old->>'disabled','false') <> COALESCE(p_new->>'disabled','false')
      OR COALESCE(p_old->>'isFreeMode','false') <> COALESCE(p_new->>'isFreeMode','false')
      OR COALESCE(p_old->>'enabled','true') <> COALESCE(p_new->>'enabled','true')
      OR (p_old->>'mode') IS DISTINCT FROM (p_new->>'mode')
      OR EXISTS (SELECT 1 FROM jsonb_object_keys(p_old) k WHERE k NOT IN ('disabled','isFreeMode','enabled','mode') AND (p_old->k) IS DISTINCT FROM (p_new->k))
$$;

CREATE OR REPLACE FUNCTION public.f5_log_venue_agenda() RETURNS TRIGGER
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_old JSONB := '{}'; v_new JSONB := '{}'; v_venue UUID; v_master UUID; v_me UUID; v_name TEXT; k TEXT;
BEGIN
  BEGIN
    IF TG_OP <> 'INSERT' THEN v_old := public.f5_agenda_items(OLD.visits_rule, OLD.tastings_rule, OLD.blackout_dates); v_venue := OLD.venue_id; END IF;
    IF TG_OP <> 'DELETE' THEN v_new := public.f5_agenda_items(NEW.visits_rule, NEW.tastings_rule, NEW.blackout_dates); v_venue := NEW.venue_id; END IF;
    SELECT master_id INTO v_master FROM venues WHERE id = v_venue;
    IF v_master IS NULL THEN RETURN NULL; END IF;
    v_me := public.f5_my_collaborator_id();
    SELECT name INTO v_name FROM collaborators WHERE id = v_me;
    FOR k IN SELECT jsonb_object_keys(v_old || v_new) LOOP
      IF (CASE WHEN k IN ('visits','tastings') AND v_old ? k AND v_new ? k THEN public.f5_agenda_rule_changed(v_old -> k, v_new -> k)
               WHEN k IN ('visits','tastings') AND TG_OP = 'INSERT' THEN true
               ELSE (v_old -> k) IS DISTINCT FROM (v_new -> k) END) THEN
        INSERT INTO agenda_change_log (master_id, venue_id, item_key, action, before, after, actor_id, actor_name)
        VALUES (v_master, v_venue, k, CASE WHEN NOT v_old ? k THEN 'created' WHEN NOT v_new ? k THEN 'removed' ELSE 'updated' END,
                v_old -> k, v_new -> k, v_me, v_name);
      END IF;
    END LOOP;
  EXCEPTION WHEN OTHERS THEN RAISE WARNING 'autoria da agenda: %', SQLERRM;
  END;
  RETURN NULL;
END $$;
DROP TRIGGER IF EXISTS f5_log_venue_agenda ON public.venue_agenda_configs;
CREATE TRIGGER f5_log_venue_agenda AFTER INSERT OR UPDATE OR DELETE ON public.venue_agenda_configs
FOR EACH ROW EXECUTE FUNCTION public.f5_log_venue_agenda();

CREATE OR REPLACE FUNCTION public.f5_log_specialist_agenda() RETURNS TRIGGER
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE r public.specialist_availability%ROWTYPE; v_old JSONB; v_new JSONB; v_me UUID; v_name TEXT;
BEGIN
  BEGIN
    IF TG_OP <> 'INSERT' THEN v_old := to_jsonb(OLD) - ARRAY['id','created_at','updated_at']; r := OLD; END IF;
    IF TG_OP <> 'DELETE' THEN v_new := to_jsonb(NEW) - ARRAY['id','created_at','updated_at']; r := NEW; END IF;
    IF v_old IS NOT DISTINCT FROM v_new THEN RETURN NULL; END IF;
    v_me := public.f5_my_collaborator_id();
    SELECT name INTO v_name FROM collaborators WHERE id = v_me;
    INSERT INTO agenda_change_log (master_id, venue_id, item_key, action, before, after, actor_id, actor_name)
    VALUES (r.master_id, r.venue_id, 'specialist:' || r.user_id || ':' || r.kind,
            CASE TG_OP WHEN 'INSERT' THEN 'created' WHEN 'DELETE' THEN 'removed' ELSE 'updated' END, v_old, v_new, v_me, v_name);
  EXCEPTION WHEN OTHERS THEN RAISE WARNING 'autoria da agenda: %', SQLERRM;
  END;
  RETURN NULL;
END $$;
DROP TRIGGER IF EXISTS f5_log_specialist_agenda ON public.specialist_availability;
CREATE TRIGGER f5_log_specialist_agenda AFTER INSERT OR UPDATE OR DELETE ON public.specialist_availability
FOR EACH ROW EXECUTE FUNCTION public.f5_log_specialist_agenda();
