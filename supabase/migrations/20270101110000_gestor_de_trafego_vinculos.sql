-- ==============================================================================
-- F5 SYSTEM • GESTOR DE TRAFEGO (etapa 4a): vinculo por codigo do cliente, aprovado so pelo Master
--
-- O gestor tem um espaco proprio (spaces.kind = 'traffic_manager'), criado pelo suporte.
-- Ele informa o CODIGO do cliente (spaces.client_code, visivel so ao Master do cliente), o pedido vira
-- notificacao para o Master do cliente, e SO o Master aprova. Aprovado, o gestor ganha uma ficha NAQUELE
-- espaco (cargo crm + setor marketing + marca 'traffic_manager'), entao tudo segue a RLS normal do espaco.
-- Revogar desativa a ficha na hora. O codigo so identifica; nao da acesso. Idempotente.
-- ==============================================================================

CREATE TABLE IF NOT EXISTS public.traffic_manager_links (
    id               UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    manager_space_id UUID NOT NULL REFERENCES public.spaces(id) ON DELETE CASCADE,
    client_space_id  UUID NOT NULL REFERENCES public.spaces(id) ON DELETE CASCADE,
    requested_by     TEXT NOT NULL,                       -- e-mail do gestor que pediu
    manager_name     TEXT,
    status           TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'active', 'rejected', 'revoked')),
    scopes           TEXT[] NOT NULL DEFAULT ARRAY['marketing'],
    created_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
    answered_at      TIMESTAMPTZ,
    CHECK (manager_space_id <> client_space_id)
);
CREATE UNIQUE INDEX IF NOT EXISTS tm_links_open_uidx
    ON public.traffic_manager_links (manager_space_id, client_space_id) WHERE status IN ('pending', 'active');
ALTER TABLE public.traffic_manager_links ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tm_links_select ON public.traffic_manager_links;
CREATE POLICY tm_links_select ON public.traffic_manager_links FOR SELECT TO authenticated
    USING (client_space_id = (SELECT public.f5_current_master_id())
        OR manager_space_id = (SELECT public.f5_current_master_id()));
-- Gravacao so pelas funcoes abaixo

-- Codigo do meu espaco: so o Master enxerga
CREATE OR REPLACE FUNCTION public.my_space_client_code() RETURNS TEXT
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public
AS $$
  SELECT s.client_code FROM public.spaces s
  WHERE s.id = public.f5_active_space()
    AND EXISTS (SELECT 1 FROM public.collaborators c WHERE c.id = public.f5_current_collaborator_id() AND (c.role = 'master' OR COALESCE(c.is_dev, false)))
$$;

-- Gestor pede o vinculo pelo codigo
CREATE OR REPLACE FUNCTION public.tm_request_link(p_code TEXT) RETURNS UUID
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
DECLARE
  v_space UUID := public.f5_active_space();
  v_me public.collaborators%ROWTYPE;
  v_client UUID; v_link UUID; v_mgr_name TEXT;
BEGIN
  SELECT * INTO v_me FROM public.collaborators WHERE id = public.f5_current_collaborator_id();
  IF v_me.id IS NULL OR NOT (v_me.role = 'master' OR COALESCE(v_me.is_dev, false)) THEN
    RAISE EXCEPTION 'Somente o Master do espaço do gestor pede vínculos.';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.spaces WHERE id = v_space AND kind = 'traffic_manager') THEN
    RAISE EXCEPTION 'Este espaço não é de gestor de tráfego.';
  END IF;
  IF (SELECT count(*) FROM public.traffic_manager_links WHERE manager_space_id = v_space AND created_at > now() - interval '1 hour') >= 10 THEN
    RAISE EXCEPTION 'Muitos pedidos seguidos. Tente de novo mais tarde.';
  END IF;

  SELECT id INTO v_client FROM public.spaces
   WHERE client_code = upper(trim(COALESCE(p_code, ''))) AND kind = 'company' AND id <> v_space;
  IF v_client IS NULL THEN RAISE EXCEPTION 'Código não encontrado.'; END IF;
  IF EXISTS (SELECT 1 FROM public.traffic_manager_links WHERE manager_space_id = v_space AND client_space_id = v_client AND status IN ('pending', 'active')) THEN
    RAISE EXCEPTION 'Já existe um pedido ou vínculo com este cliente.';
  END IF;

  SELECT name INTO v_mgr_name FROM public.spaces WHERE id = v_space;
  INSERT INTO public.traffic_manager_links (manager_space_id, client_space_id, requested_by, manager_name)
  VALUES (v_space, v_client, lower(v_me.email), v_mgr_name) RETURNING id INTO v_link;

  INSERT INTO public.notifications (master_id, recipient_id, type, title, body, entity_type, entity_id, payload, dedupe_key)
  VALUES (v_client, v_client, 'announcement', 'Pedido de acesso de gestor de tráfego',
          COALESCE(v_mgr_name, 'Um gestor') || ' pediu acesso ao seu espaço. Aprove ou recuse em Configurações, Acessos de gestores.',
          'announcement', v_link::text, jsonb_build_object('kind', 'traffic_manager_request', 'link_id', v_link),
          'tm-link-' || v_link::text)
  ON CONFLICT DO NOTHING;
  RETURN v_link;
END $$;

-- Master do cliente aprova ou recusa
CREATE OR REPLACE FUNCTION public.tm_answer_link(p_link UUID, p_accept BOOLEAN) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
DECLARE
  l public.traffic_manager_links%ROWTYPE;
  v_me public.collaborators%ROWTYPE;
  v_name TEXT; v_avatar TEXT; v_phone TEXT;
  v_venues UUID[];
BEGIN
  SELECT * INTO v_me FROM public.collaborators WHERE id = public.f5_current_collaborator_id();
  SELECT * INTO l FROM public.traffic_manager_links WHERE id = p_link AND status = 'pending';
  IF NOT FOUND THEN RAISE EXCEPTION 'Pedido não encontrado ou já respondido.'; END IF;
  IF v_me.id IS NULL OR COALESCE(v_me.master_id, v_me.id) <> l.client_space_id
     OR NOT (v_me.role = 'master' OR COALESCE(v_me.is_dev, false)) THEN
    RAISE EXCEPTION 'Somente o Master deste espaço responde ao pedido.';
  END IF;

  IF NOT p_accept THEN
    UPDATE public.traffic_manager_links SET status = 'rejected', answered_at = now() WHERE id = l.id;
    RETURN;
  END IF;

  SELECT COALESCE(array_agg(id), '{}') INTO v_venues FROM public.venues WHERE master_id = l.client_space_id;
  IF EXISTS (SELECT 1 FROM public.collaborators WHERE lower(email) = l.requested_by AND COALESCE(master_id, id) = l.client_space_id) THEN
    UPDATE public.collaborators
       SET active = true, venue_ids = v_venues, sectors = ARRAY['marketing'], department = 'marketing',
           permissions = CASE WHEN permissions @> '"traffic_manager"'::jsonb THEN permissions ELSE COALESCE(permissions, '[]'::jsonb) || '"traffic_manager"'::jsonb END
     WHERE lower(email) = l.requested_by AND COALESCE(master_id, id) = l.client_space_id;
  ELSE
    SELECT c.name, c.avatar_url, c.phone INTO v_name, v_avatar, v_phone
      FROM public.collaborators c WHERE lower(c.email) = l.requested_by ORDER BY c.created_at LIMIT 1;
    INSERT INTO public.collaborators (id, email, name, role, active, avatar_url, phone, master_id, venue_ids,
                                      sectors, department, permissions, is_first_access)
    VALUES (gen_random_uuid(), l.requested_by, COALESCE(v_name, l.manager_name, split_part(l.requested_by, '@', 1)), 'crm', true,
            v_avatar, v_phone, l.client_space_id, v_venues, ARRAY['marketing'], 'marketing', '["traffic_manager"]'::jsonb, false);
  END IF;
  UPDATE public.traffic_manager_links SET status = 'active', answered_at = now() WHERE id = l.id;
END $$;

-- Master do cliente OU o gestor revogam; a ficha do gestor naquele espaco e desativada na hora
CREATE OR REPLACE FUNCTION public.tm_revoke_link(p_link UUID) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
DECLARE
  l public.traffic_manager_links%ROWTYPE;
  v_me public.collaborators%ROWTYPE;
  v_ok BOOLEAN := false;
BEGIN
  SELECT * INTO v_me FROM public.collaborators WHERE id = public.f5_current_collaborator_id();
  SELECT * INTO l FROM public.traffic_manager_links WHERE id = p_link AND status IN ('pending', 'active');
  IF NOT FOUND THEN RAISE EXCEPTION 'Vínculo não encontrado.'; END IF;
  IF v_me.id IS NOT NULL AND (v_me.role = 'master' OR COALESCE(v_me.is_dev, false))
     AND COALESCE(v_me.master_id, v_me.id) IN (l.client_space_id, l.manager_space_id) THEN v_ok := true; END IF;
  IF NOT v_ok THEN RAISE EXCEPTION 'Sem permissão para revogar este vínculo.'; END IF;

  UPDATE public.traffic_manager_links SET status = 'revoked', answered_at = now() WHERE id = l.id;
  UPDATE public.collaborators SET active = false
   WHERE lower(email) = l.requested_by AND COALESCE(master_id, id) = l.client_space_id
     AND permissions @> '"traffic_manager"'::jsonb;
END $$;

-- Lista para o Master do cliente (quem pediu / quem tem acesso)
CREATE OR REPLACE FUNCTION public.tm_client_links() RETURNS TABLE (
    id UUID, manager_name TEXT, requested_by TEXT, status TEXT, created_at TIMESTAMPTZ, answered_at TIMESTAMPTZ)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public
AS $$
  SELECT l.id, l.manager_name, l.requested_by, l.status, l.created_at, l.answered_at
  FROM public.traffic_manager_links l
  WHERE l.client_space_id = public.f5_active_space()
    AND EXISTS (SELECT 1 FROM public.collaborators c WHERE c.id = public.f5_current_collaborator_id() AND (c.role = 'master' OR COALESCE(c.is_dev, false)))
  ORDER BY l.created_at DESC
$$;

-- Lista para o gestor (meus clientes)
CREATE OR REPLACE FUNCTION public.tm_my_clients() RETURNS TABLE (
    id UUID, client_space_id UUID, client_name TEXT, status TEXT, created_at TIMESTAMPTZ)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public
AS $$
  SELECT l.id, l.client_space_id, s.name, l.status, l.created_at
  FROM public.traffic_manager_links l JOIN public.spaces s ON s.id = l.client_space_id
  WHERE l.manager_space_id = public.f5_active_space()
  ORDER BY l.created_at DESC
$$;

DO $$
DECLARE f TEXT;
BEGIN
  FOREACH f IN ARRAY ARRAY['my_space_client_code()', 'tm_request_link(text)', 'tm_answer_link(uuid,boolean)',
                           'tm_revoke_link(uuid)', 'tm_client_links()', 'tm_my_clients()'] LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION public.%s FROM PUBLIC', f);
    EXECUTE format('GRANT EXECUTE ON FUNCTION public.%s TO authenticated', f);
  END LOOP;
END $$;
