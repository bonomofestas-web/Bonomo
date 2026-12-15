-- =====================================================================
-- F5 SYSTEM • APP DA DEBUTANTE E CONVITES SEM ACESSO DIRETO ÀS TABELAS
-- =====================================================================
-- Quem não faz login passa a ler e gravar só o que é da própria debutante do link.
-- Só ADICIONA funções. Aplicar antes de publicar o código; o fechamento vem em 20261231590000.

CREATE OR REPLACE FUNCTION public.f5_public_debutante(p_ref text) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE
  ref text := lower(btrim(COALESCE(p_ref, '')));
  base text;
  d public.debutantes%ROWTYPE;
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

-- O que a própria debutante pode alterar no cadastro dela
CREATE OR REPLACE FUNCTION public.f5_public_debutante_save(p_id uuid, p jsonb) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  UPDATE public.debutantes SET
    has_seen_welcome_video = CASE WHEN p ? 'has_seen_welcome_video' THEN (p ->> 'has_seen_welcome_video')::boolean ELSE has_seen_welcome_video END,
    avatar_url = CASE WHEN p ? 'avatar_url' THEN p ->> 'avatar_url' ELSE avatar_url END,
    custom_invite_photo_url = CASE WHEN p ? 'custom_invite_photo_url' THEN p ->> 'custom_invite_photo_url' ELSE custom_invite_photo_url END,
    use_custom_invite_photo = CASE WHEN p ? 'use_custom_invite_photo' THEN (p ->> 'use_custom_invite_photo')::boolean ELSE use_custom_invite_photo END,
    reception_message = CASE WHEN p ? 'reception_message' THEN left(p ->> 'reception_message', 300) ELSE reception_message END,
    updated_at = now()
  WHERE id = p_id;
  RETURN FOUND;
END $$;

CREATE OR REPLACE FUNCTION public.f5_public_guest_add(p_debutante uuid, p jsonb) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF btrim(COALESCE(p ->> 'name', '')) = '' OR NOT EXISTS (SELECT 1 FROM public.debutantes WHERE id = p_debutante) THEN RETURN false; END IF;
  INSERT INTO public.guests (debutante_id, name, phone, age, gender, "group", status, plus_ones, companion_details, sweet_message,
                             is_self_registered, origin, confirmation_source, is_link_expired, confirmed_at)
  SELECT p_debutante, left(btrim(r.name), 120), left(r.phone, 30), COALESCE(r.age, 15), COALESCE(r.gender, 'female'), COALESCE(r."group", 'Amigos'),
         'confirmed', LEAST(GREATEST(COALESCE(r.plus_ones, 0), 0), 20), COALESCE(r.companion_details, '[]'), left(r.sweet_message, 500),
         COALESCE(r.is_self_registered, true), 'general_link', 'guest', true, current_date
  FROM jsonb_populate_record(NULL::public.guests, p - 'id' - 'debutante_id') r;
  RETURN true;
END $$;

-- Resposta do convite, remover da lista e marcar como indicado. O convidado precisa ser daquela debutante.
CREATE OR REPLACE FUNCTION public.f5_public_guest_update(p_debutante uuid, p_guest uuid, p jsonb) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  old public.guests%ROWTYPE;
  r public.guests%ROWTYPE;
BEGIN
  SELECT * INTO old FROM public.guests WHERE id = p_guest AND debutante_id = p_debutante;
  IF old.id IS NULL THEN RETURN false; END IF;
  r := jsonb_populate_record(old, p - 'id' - 'debutante_id');
  UPDATE public.guests SET
    status = CASE WHEN r.status::text IN ('confirmed', 'declined') THEN r.status ELSE old.status END,
    confirmed_at = r.confirmed_at, sweet_message = left(r.sweet_message, 500), declined_message = left(r.declined_message, 500),
    is_link_expired = r.is_link_expired, confirmation_source = r.confirmation_source, companion_details = r.companion_details,
    plus_ones = LEAST(GREATEST(COALESCE(r.plus_ones, 0), 0), 20), is_removed = r.is_removed, is_referred = r.is_referred
  WHERE id = p_guest;
  RETURN true;
END $$;

GRANT EXECUTE ON FUNCTION public.f5_public_debutante(text), public.f5_public_debutante_save(uuid, jsonb),
  public.f5_public_guest_add(uuid, jsonb), public.f5_public_guest_update(uuid, uuid, jsonb) TO anon, authenticated;
NOTIFY pgrst, 'reload schema';
