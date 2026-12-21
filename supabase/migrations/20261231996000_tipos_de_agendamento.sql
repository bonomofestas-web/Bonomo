-- Tipos de agendamento livres por unidade + abas ocultas do rodape + contrato opcional.
-- So adiciona (tabela e colunas novas); nada existente e alterado ou apagado.

-- 1) Tipos de agendamento por unidade. visit/tasting sao semeados e seguem usando venue_agenda_configs (rule nulo = grade legada).
CREATE TABLE IF NOT EXISTS public.appointment_types (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  master_id uuid NOT NULL,
  venue_id uuid NOT NULL,
  key text NOT NULL,
  label text NOT NULL,
  color text,
  area text NOT NULL DEFAULT 'comercial' CHECK (area IN ('comercial', 'pos_venda')),
  participant_mode text NOT NULL DEFAULT 'closer' CHECK (participant_mode IN ('closer', 'team')),
  rule jsonb,
  sort integer NOT NULL DEFAULT 0,
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (venue_id, key)
);
CREATE INDEX IF NOT EXISTS appointment_types_master_idx ON public.appointment_types (master_id);

ALTER TABLE public.appointment_types ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS f5_tenant_isolation ON public.appointment_types;
CREATE POLICY f5_tenant_isolation ON public.appointment_types FOR ALL TO authenticated
  USING ((SELECT public.f5_is_dev()) OR master_id = public.f5_current_master_id())
  WITH CHECK ((SELECT public.f5_is_dev()) OR (master_id = public.f5_current_master_id()
    AND venue_id IN (SELECT unnest(public.f5_my_venue_ids()))));
REVOKE ALL ON public.appointment_types FROM anon;

-- master_id sempre vem da unidade (cliente nao escolhe)
CREATE OR REPLACE FUNCTION public.f5_appointment_type_defaults() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  SELECT master_id INTO NEW.master_id FROM public.venues WHERE id = NEW.venue_id;
  IF NEW.master_id IS NULL THEN RAISE EXCEPTION 'Unidade invalida.'; END IF;
  NEW.updated_at := now();
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS trg_appointment_type_defaults ON public.appointment_types;
CREATE TRIGGER trg_appointment_type_defaults BEFORE INSERT OR UPDATE ON public.appointment_types
  FOR EACH ROW EXECUTE FUNCTION public.f5_appointment_type_defaults();

-- Semeia visita e degustacao em toda unidade existente (o comportamento de hoje continua igual)
INSERT INTO public.appointment_types (master_id, venue_id, key, label, color, sort, is_active)
SELECT v.master_id, v.id, 'visit', 'Visita comercial', '#3B82F6', 0,
       COALESCE(NOT ((c.visits_rule ->> 'disabled')::boolean), true)
  FROM public.venues v
  LEFT JOIN public.venue_agenda_configs c ON c.venue_id = v.id
 WHERE v.master_id IS NOT NULL
ON CONFLICT (venue_id, key) DO NOTHING;
INSERT INTO public.appointment_types (master_id, venue_id, key, label, color, sort, is_active)
SELECT v.master_id, v.id, 'tasting', 'Degustação', '#10B981', 1,
       COALESCE(NOT ((c.tastings_rule ->> 'disabled')::boolean), true)
  FROM public.venues v
  LEFT JOIN public.venue_agenda_configs c ON c.venue_id = v.id
 WHERE v.master_id IS NOT NULL
ON CONFLICT (venue_id, key) DO NOTHING;

-- 2) Compromissos dos tipos criados pelo usuario (visit/tasting seguem nas colunas antigas)
ALTER TABLE public.leads ADD COLUMN IF NOT EXISTS extra_commitments jsonb;

-- 3) Abas do rodape da conversa ocultas por unidade
ALTER TABLE public.venues ADD COLUMN IF NOT EXISTS hidden_chat_tabs text[] NOT NULL DEFAULT '{}';

-- 4) Unidade nova ganha visita e degustacao so se a conta e do nicho eventos (ou ainda sem nicho definido)
CREATE OR REPLACE FUNCTION public.f5_seed_appointment_types() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_niche text;
BEGIN
  IF NEW.master_id IS NULL THEN RETURN NEW; END IF;
  SELECT niche INTO v_niche FROM public.saas_accounts WHERE master_id = NEW.master_id LIMIT 1;
  IF v_niche IS NULL OR v_niche = 'eventos' THEN
    INSERT INTO public.appointment_types (master_id, venue_id, key, label, color, sort)
    VALUES (NEW.master_id, NEW.id, 'visit', 'Visita comercial', '#3B82F6', 0),
           (NEW.master_id, NEW.id, 'tasting', 'Degustação', '#10B981', 1)
    ON CONFLICT (venue_id, key) DO NOTHING;
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS trg_seed_appointment_types ON public.venues;
CREATE TRIGGER trg_seed_appointment_types AFTER INSERT ON public.venues
  FOR EACH ROW EXECUTE FUNCTION public.f5_seed_appointment_types();
