-- ==============================================================================
-- F5 SYSTEM • PLANO CONGELADO NA COMPRA, TESTE POR PERÍODO E APP DO ANIVERSARIANTE PAUSÁVEL
--
-- 1. Os módulos e limites do plano são copiados para a conta quando ela entra no plano. Editar o
--    plano depois não muda quem já assinou. Exceção: o Fundador vale sempre pelo plano atual.
-- 2. A Central libera extras por um período (só acrescenta, nunca tira).
-- 3. Feature flag "birthday_app": desligada, esconde o app do aniversariante em todas as contas.
-- Idempotente.
-- ==============================================================================

ALTER TABLE public.saas_accounts
  ADD COLUMN IF NOT EXISTS plan_snapshot jsonb,
  ADD COLUMN IF NOT EXISTS trial_features jsonb NOT NULL DEFAULT '{}'::jsonb,
  ADD COLUMN IF NOT EXISTS trial_until date;

CREATE OR REPLACE FUNCTION public.f5_saas_freeze_plan() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF TG_OP = 'INSERT' OR NEW.plan_id IS DISTINCT FROM OLD.plan_id THEN
    NEW.plan_snapshot := (SELECT features FROM public.saas_plans WHERE id = NEW.plan_id);
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS saas_freeze_plan ON public.saas_accounts;
CREATE TRIGGER saas_freeze_plan BEFORE INSERT OR UPDATE OF plan_id ON public.saas_accounts
  FOR EACH ROW EXECUTE FUNCTION public.f5_saas_freeze_plan();

-- Quem já assina fica com o que o plano tem hoje
UPDATE public.saas_accounts a SET plan_snapshot = p.features
  FROM public.saas_plans p WHERE p.id = a.plan_id AND a.plan_snapshot IS NULL;

-- Base da conta: a cópia da compra; no Fundador, o plano como está agora
CREATE OR REPLACE FUNCTION public.f5_saas_plan_base(p_code text, p_live jsonb, p_snapshot jsonb) RETURNS jsonb
LANGUAGE sql IMMUTABLE AS $$
  SELECT COALESCE(CASE WHEN p_code = 'fundador' THEN p_live ELSE COALESCE(p_snapshot, p_live) END, '{}'::jsonb)
$$;

INSERT INTO public.system_feature_flags (feature_id, name, description, category, status)
VALUES ('birthday_app', 'App do aniversariante', 'App do aniversariante, convites, benefícios e indicações, em todas as contas.', 'Comercial & CRM', 'disabled')
ON CONFLICT (feature_id) DO NOTHING;

CREATE OR REPLACE FUNCTION public.f5_entitlements(p_master uuid) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE
  a public.saas_accounts%ROWTYPE;
  v_code text;
  v_live jsonb;
  base jsonb;
  modules jsonb := '{}'::jsonb;
  limits jsonb := '{}'::jsonb;
  result jsonb := '{"segment": "eventos"}'::jsonb;
  k text;
  v jsonb;
BEGIN
  SELECT * INTO a FROM public.saas_accounts WHERE master_id = p_master;
  IF FOUND THEN
    SELECT code, features INTO v_code, v_live FROM public.saas_plans WHERE id = a.plan_id;
    base := public.f5_saas_plan_base(v_code, v_live, a.plan_snapshot);
    modules := COALESCE(base -> 'modules', '{}'::jsonb) || COALESCE(a.features -> 'modules', '{}'::jsonb);
    limits := COALESCE(base -> 'limits', '{}'::jsonb) || COALESCE(a.features -> 'limits', '{}'::jsonb);

    IF a.trial_until >= public.f5_saas_today() THEN
      FOR k, v IN SELECT * FROM jsonb_each(COALESCE(a.trial_features -> 'modules', '{}'::jsonb)) LOOP
        IF v = 'true'::jsonb THEN modules := modules || jsonb_build_object(k, true); END IF;
      END LOOP;
      -- limite de teste só amplia: quem já é ilimitado continua, e um número menor não vale
      FOR k, v IN SELECT * FROM jsonb_each(COALESCE(a.trial_features -> 'limits', '{}'::jsonb)) LOOP
        IF (limits ->> k) IS NULL THEN CONTINUE; END IF;
        IF v = 'null'::jsonb THEN limits := limits || jsonb_build_object(k, NULL);
        ELSE limits := limits || jsonb_build_object(k, GREATEST((limits ->> k)::int, (v #>> '{}')::int));
        END IF;
      END LOOP;
    END IF;

    result := jsonb_build_object(
      'brand_name', a.brand_name, 'brand_logo_url', a.brand_logo_url, 'plan_code', v_code,
      'segment', CASE WHEN a.niche = 'eventos' THEN 'eventos' ELSE 'servicos' END);
  END IF;

  IF EXISTS (SELECT 1 FROM public.system_feature_flags WHERE feature_id = 'birthday_app' AND status <> 'active') THEN
    modules := modules || '{"aniversariantes": false}'::jsonb;
  END IF;

  RETURN result || jsonb_build_object('modules', modules, 'limits', limits);
END $$;

CREATE OR REPLACE FUNCTION public.platform_client_access(p_master_id uuid) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
BEGIN
  PERFORM public.f5_require_platform_admin();
  RETURN COALESCE((
    SELECT jsonb_build_object(
      'package', p.package, 'plan_features', public.f5_saas_plan_base(p.code, p.features, a.plan_snapshot),
      'frozen', COALESCE(p.code <> 'fundador', false),
      'features', a.features, 'trial_features', a.trial_features, 'trial_until', a.trial_until,
      'brand_name', a.brand_name, 'brand_logo_url', a.brand_logo_url, 'usage', public.f5_saas_usage(a.master_id))
    FROM public.saas_accounts a LEFT JOIN public.saas_plans p ON p.id = a.plan_id
    WHERE a.master_id = p_master_id
  ), 'null'::jsonb);
END $$;

CREATE OR REPLACE FUNCTION public.platform_save_client_access(p_master_id uuid, p jsonb) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  PERFORM public.f5_require_platform_admin();
  UPDATE public.saas_accounts SET
    features = COALESCE(p -> 'features', '{}'::jsonb),
    trial_features = COALESCE(p -> 'trial_features', trial_features),
    trial_until = CASE WHEN p ? 'trial_until' THEN NULLIF(p ->> 'trial_until', '')::date ELSE trial_until END,
    brand_name = NULLIF(btrim(p ->> 'brand_name'), ''),
    brand_logo_url = NULLIF(btrim(p ->> 'brand_logo_url'), ''), updated_at = now()
  WHERE master_id = p_master_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'Salve o cadastro do cliente primeiro.'; END IF;
END $$;

-- App do aniversariante: com o módulo desligado, o link público responde "pausado"
CREATE OR REPLACE FUNCTION public.f5_public_debutante(p_ref text) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE
  ref text := lower(btrim(COALESCE(p_ref, '')));
  base text;
  d public.debutantes%ROWTYPE;
  v_master uuid;
BEGIN
  IF ref = '' THEN RETURN NULL; END IF;
  IF ref ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' THEN
    SELECT * INTO d FROM public.debutantes WHERE id = ref::uuid;
  END IF;
  IF d.id IS NULL THEN SELECT * INTO d FROM public.debutantes WHERE lower(slug) = ref LIMIT 1; END IF;
  -- link antigo com sufixo de um cadastro que hoje não tem. Sem busca por começo de nome: o link não pode ser adivinhado.
  base := regexp_replace(ref, '-[a-z0-9]{4}$', '');
  IF d.id IS NULL AND base <> ref THEN SELECT * INTO d FROM public.debutantes WHERE lower(slug) = base LIMIT 1; END IF;
  IF d.id IS NULL THEN RETURN NULL; END IF;

  SELECT NULLIF(v.master_id::text, '')::uuid INTO v_master FROM public.venues v WHERE v.id = d.venue_id;
  IF public.f5_entitlements(v_master) -> 'modules' ->> 'aniversariantes' = 'false' THEN
    RETURN jsonb_build_object('paused', true);
  END IF;

  RETURN jsonb_build_object(
    'debutante', to_jsonb(d),
    'venue', (SELECT to_jsonb(v) - 'master_id' - 'goals' - 'lead_distribution_mode' - 'lead_distribution_sdr_ids' - 'round_robin_next_index'
                FROM public.venues v WHERE v.id = d.venue_id),
    'guests', COALESCE((SELECT jsonb_agg(to_jsonb(g)) FROM public.guests g WHERE g.debutante_id = d.id), '[]'::jsonb),
    'referrals', COALESCE((SELECT jsonb_agg(to_jsonb(r) - 'master_id') FROM public.referrals r WHERE r.debutante_id = d.id), '[]'::jsonb),
    'appointments', COALESCE((SELECT jsonb_agg(jsonb_build_object(
        'id', a.id, 'debutante_id', a.debutante_id, 'title', a.title, 'category', a.category, 'date', a.date, 'time', a.time,
        'location', a.location, 'address', a.address, 'status', a.status, 'notes', a.notes, 'responsible_name', a.responsible_name,
        'responsible_role', a.responsible_role, 'responsible_phone', a.responsible_phone, 'venue_id', a.venue_id))
      FROM public.appointments a WHERE a.debutante_id = d.id), '[]'::jsonb),
    -- indicações que já viraram lead: sem as anotações internas da equipe comercial
    'leads', COALESCE((SELECT jsonb_agg(jsonb_build_object(
        'id', l.id, 'name', l.name, 'phone', l.phone, 'age', l.age, 'group', l."group",
        'is_validated', l.is_validated, 'stage', l.stage, 'points_granted', l.points_granted, 'created_at', l.created_at))
      FROM public.leads l WHERE l.debutante_id = d.id), '[]'::jsonb)
  );
END $$;

REVOKE ALL ON FUNCTION public.f5_saas_freeze_plan(), public.f5_saas_plan_base(text, jsonb, jsonb), public.f5_entitlements(uuid) FROM PUBLIC, anon, authenticated;

NOTIFY pgrst, 'reload schema';
