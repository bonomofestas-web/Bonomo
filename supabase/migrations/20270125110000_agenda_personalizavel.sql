-- ==============================================================================
-- F5 SYSTEM • AGENDA PERSONALIZÁVEL (fases 2 e 3)
--   agenda_milestones        datas do contrato na agenda (fechamento e prazos dos campos marcados "mostrar na agenda")
--   venues.agenda_sections   seções da agenda por negócio (eventos, prazos, contratos fechados)
-- Não usa venue_events: ela bloqueia o dia e entra na checagem de horários. Escopo por master_id. Idempotente.
-- A agenda das contas atuais não muda: eventos como hoje, "contratos fechados" nasce desligado.
-- ==============================================================================
CREATE TABLE IF NOT EXISTS public.agenda_milestones (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  master_id uuid NOT NULL,
  venue_id uuid,
  contract_id uuid NOT NULL REFERENCES public.contracts(id) ON DELETE CASCADE,
  client_id uuid,
  kind text NOT NULL CHECK (kind IN ('closing', 'deadline')),
  field_id text NOT NULL DEFAULT '',
  title text NOT NULL,
  date date NOT NULL,
  color text,
  done_at timestamptz,
  done_by uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (contract_id, kind, field_id)
);
CREATE INDEX IF NOT EXISTS idx_agenda_milestones_master ON public.agenda_milestones (master_id, date);
ALTER TABLE public.agenda_milestones ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.agenda_milestones FROM anon, authenticated;
GRANT SELECT ON public.agenda_milestones TO authenticated;
DROP POLICY IF EXISTS agenda_milestones_read ON public.agenda_milestones;
CREATE POLICY agenda_milestones_read ON public.agenda_milestones FOR SELECT TO authenticated USING (master_id = public.f5_current_master_id());

CREATE OR REPLACE FUNCTION public.f5_sync_agenda_milestones(p_contract uuid) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $f$
DECLARE c record; d jsonb; v text; v_keep text[] := '{}'; v_name text;
BEGIN
  SELECT id, master_id, venue_id, client_id, approval_status, closed_at, extra_fields,
         COALESCE(NULLIF(contract_title, ''), NULLIF(title, ''), contract_code) AS name
    INTO c FROM contracts WHERE id = p_contract;
  IF c.id IS NULL OR c.master_id IS NULL OR c.approval_status IN ('canceled', 'rejected') THEN
    DELETE FROM agenda_milestones WHERE contract_id = p_contract;
    RETURN;
  END IF;
  IF c.closed_at IS NOT NULL THEN
    INSERT INTO agenda_milestones (master_id, venue_id, contract_id, client_id, kind, field_id, title, date)
    VALUES (c.master_id, c.venue_id, c.id, c.client_id, 'closing', '', c.name, c.closed_at)
    ON CONFLICT (contract_id, kind, field_id) DO UPDATE SET venue_id = EXCLUDED.venue_id, client_id = EXCLUDED.client_id, title = EXCLUDED.title, date = EXCLUDED.date;
  ELSE
    DELETE FROM agenda_milestones WHERE contract_id = c.id AND kind = 'closing';
  END IF;
  FOR d IN SELECT f FROM workspace_settings s, jsonb_array_elements(COALESCE(s.contract_form -> 'fields', '[]'::jsonb)) f
            WHERE s.master_id = c.master_id AND f ->> 'type' = 'date' AND lower(COALESCE(f -> 'agenda' ->> 'show', '')) = 'true'
  LOOP
    v := c.extra_fields -> (d ->> 'id') ->> 'value';
    CONTINUE WHEN v IS NULL OR v !~ '^\d{4}-\d{2}-\d{2}';
    v_name := COALESCE(d ->> 'label', 'Prazo');
    INSERT INTO agenda_milestones (master_id, venue_id, contract_id, client_id, kind, field_id, title, date, color)
    VALUES (c.master_id, c.venue_id, c.id, c.client_id, 'deadline', d ->> 'id', v_name || ' · ' || c.name, left(v, 10)::date, d -> 'agenda' ->> 'color')
    ON CONFLICT (contract_id, kind, field_id) DO UPDATE SET venue_id = EXCLUDED.venue_id, client_id = EXCLUDED.client_id, title = EXCLUDED.title,
      color = EXCLUDED.color, date = EXCLUDED.date,
      done_at = CASE WHEN agenda_milestones.date = EXCLUDED.date THEN agenda_milestones.done_at END;
    v_keep := v_keep || (d ->> 'id');
  END LOOP;
  DELETE FROM agenda_milestones WHERE contract_id = c.id AND kind = 'deadline' AND NOT (field_id = ANY (v_keep));
EXCEPTION WHEN OTHERS THEN RAISE WARNING 'f5_sync_agenda_milestones: %', SQLERRM;
END $f$;
REVOKE ALL ON FUNCTION public.f5_sync_agenda_milestones(uuid) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.f5_contract_milestones_trigger() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $f$
BEGIN
  PERFORM public.f5_sync_agenda_milestones(NEW.id);
  RETURN NEW;
EXCEPTION WHEN OTHERS THEN RETURN NEW;
END $f$;
DROP TRIGGER IF EXISTS zz_f5_contract_milestones ON public.contracts;
CREATE TRIGGER zz_f5_contract_milestones AFTER INSERT OR UPDATE OF closed_at, approval_status, extra_fields, venue_id, client_id, contract_title, title
  ON public.contracts FOR EACH ROW EXECUTE FUNCTION public.f5_contract_milestones_trigger();

-- contratos que já existem
SELECT public.f5_sync_agenda_milestones(id) FROM public.contracts WHERE closed_at IS NOT NULL;

-- salvar o formulário de contrato atualiza os prazos na agenda (campo marcado ou desmarcado)
CREATE OR REPLACE FUNCTION public.f5_contract_form_resync() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $f$
BEGIN
  IF NEW.contract_form -> 'fields' IS DISTINCT FROM OLD.contract_form -> 'fields' THEN
    PERFORM public.f5_sync_agenda_milestones(id) FROM public.contracts WHERE master_id = NEW.master_id AND extra_fields <> '{}'::jsonb;
  END IF;
  RETURN NEW;
END $f$;
DROP TRIGGER IF EXISTS zz_f5_contract_form_resync ON public.workspace_settings;
CREATE TRIGGER zz_f5_contract_form_resync AFTER UPDATE OF contract_form ON public.workspace_settings
  FOR EACH ROW EXECUTE FUNCTION public.f5_contract_form_resync();

CREATE OR REPLACE FUNCTION public.agenda_milestone_done(p_id uuid, p_done boolean) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $f$
BEGIN
  UPDATE agenda_milestones SET done_at = CASE WHEN p_done THEN now() END, done_by = CASE WHEN p_done THEN f5_current_collaborator_id() END
   WHERE id = p_id AND master_id = f5_current_master_id();
  IF NOT FOUND THEN RAISE EXCEPTION 'Prazo não encontrado.'; END IF;
END $f$;
REVOKE ALL ON FUNCTION public.agenda_milestone_done(uuid, boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.agenda_milestone_done(uuid, boolean) TO authenticated;

-- ── Seções da agenda por negócio ──
ALTER TABLE public.venues ADD COLUMN IF NOT EXISTS agenda_sections jsonb;
UPDATE public.venues v SET agenda_sections = jsonb_build_object(
    'events', jsonb_build_object('on', public.f5_is_party_account(v.master_id), 'label', 'Festas'),
    'deadlines', jsonb_build_object('on', true, 'label', 'Prazos'),
    'closings', jsonb_build_object('on', false, 'label', 'Contratos fechados'))
 WHERE v.agenda_sections IS NULL AND v.master_id IS NOT NULL;

CREATE OR REPLACE FUNCTION public.venue_set_agenda_sections(p_venue uuid, p_sections jsonb) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $f$
DECLARE m uuid := f5_current_master_id(); me uuid := f5_current_collaborator_id();
BEGIN
  IF m IS NULL OR NOT EXISTS (
    SELECT 1 FROM collaborators c WHERE c.id = me AND COALESCE(c.active, true) AND NOT COALESCE(c.is_agent, false)
       AND (c.id = m OR lower(COALESCE(c.role, '')) IN ('master', 'admin', 'gerencia', 'diretor') OR COALESCE(c.is_dev, false)
            OR 'gerencia' = ANY (COALESCE(c.sectors, '{}'::text[])))
  ) THEN RAISE EXCEPTION 'Apenas Master ou Gerência configuram a agenda.' USING ERRCODE = '42501'; END IF;
  IF jsonb_typeof(p_sections) IS DISTINCT FROM 'object' OR length(p_sections::text) > 2000 THEN RAISE EXCEPTION 'Configuração inválida.'; END IF;
  UPDATE venues SET agenda_sections = p_sections WHERE id = p_venue AND master_id = m;
  IF NOT FOUND THEN RAISE EXCEPTION 'Negócio não encontrado.'; END IF;
END $f$;
REVOKE ALL ON FUNCTION public.venue_set_agenda_sections(uuid, jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.venue_set_agenda_sections(uuid, jsonb) TO authenticated;
