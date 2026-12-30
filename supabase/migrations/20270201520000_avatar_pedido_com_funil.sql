-- ==============================================================================
-- F5 SYSTEM • PEDIDO DE AVATAR EXIGE PELO MENOS UM FUNIL
--  - Sem funil o avatar nao conecta (a chave responde 401). O funil passa a ser escolhido no pedido
--    (personalizado e catalogo) e o avatar ja nasce vinculado quando a Gestao monta.
--  - So vale funil da mesma conta (master_id), do mesmo negocio e do mesmo setor.
-- Idempotente.
-- ==============================================================================

-- Dos ids enviados, so os que sao da conta, do negocio e do setor
CREATE OR REPLACE FUNCTION public.f5_avatar_funnels(p_master UUID, p_venue UUID, p_area TEXT, p_ids jsonb) RETURNS uuid[]
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT COALESCE(array_agg(f.id ORDER BY f.name), '{}'::uuid[])
    FROM public.commercial_funnels f
   WHERE f.master_id = p_master AND f.venue_id::text = p_venue::text
     AND COALESCE(f.is_post_sale, false) = (p_area = 'pos_venda')
     AND f.id::text IN (SELECT jsonb_array_elements_text(CASE WHEN jsonb_typeof(p_ids) = 'array' THEN p_ids ELSE '[]'::jsonb END))
$$;
REVOKE ALL ON FUNCTION public.f5_avatar_funnels(uuid, uuid, text, jsonb) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.avatar_request_custom(p_name TEXT, p_photo TEXT, p_brief TEXT, p_files jsonb, p_form jsonb) RETURNS UUID
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_m UUID := public.f5_current_master_id();
  v_area TEXT := COALESCE(p_form ->> 'area', '');
  v_venue UUID := NULLIF(p_form ->> 'venueId', '')::uuid;
  v_venue_name TEXT;
  v_funnels uuid[];
  v_funnel_names TEXT;
  v_tasks TEXT;
  v_info TEXT := left(btrim(COALESCE(p_form ->> 'info', '')), 4000);
  v_id UUID;
BEGIN
  IF v_area NOT IN ('comercial', 'pos_venda') THEN RAISE EXCEPTION 'Escolha onde o avatar vai trabalhar: Comercial ou Pós-venda.'; END IF;
  SELECT name INTO v_venue_name FROM public.venues WHERE id = v_venue AND master_id = v_m;
  IF v_venue_name IS NULL THEN RAISE EXCEPTION 'Escolha um negócio da sua conta.'; END IF;
  v_funnels := public.f5_avatar_funnels(v_m, v_venue, v_area, p_form -> 'funnelIds');
  IF cardinality(v_funnels) = 0 THEN RAISE EXCEPTION 'Escolha pelo menos um funil deste negócio para o avatar atender.'; END IF;
  SELECT string_agg(name, ', ' ORDER BY name) INTO v_funnel_names FROM public.commercial_funnels WHERE id = ANY (v_funnels) AND master_id = v_m;
  v_id := public.avatar_request_custom(p_name, p_photo, p_brief, p_files);
  SELECT string_agg(t, ', ') INTO v_tasks FROM jsonb_array_elements_text(CASE WHEN jsonb_typeof(p_form -> 'tasks') = 'array' THEN p_form -> 'tasks' ELSE '[]'::jsonb END) t;
  UPDATE public.account_avatars
     SET area = v_area, venue_id = v_venue,
         request_form = jsonb_build_object('area', v_area, 'venueId', v_venue, 'funnelIds', to_jsonb(v_funnels), 'tasks', COALESCE(p_form -> 'tasks', '[]'::jsonb),
                                           'tone', left(COALESCE(p_form ->> 'tone', ''), 40), 'schedule', left(COALESCE(p_form ->> 'schedule', ''), 60), 'info', v_info)
   WHERE id = v_id AND master_id = v_m;
  UPDATE public.platform_requests
     SET body = concat_ws(E'\n',
           'Setor pedido: ' || CASE v_area WHEN 'comercial' THEN 'Comercial' ELSE 'Pós-venda' END,
           'Negócio: ' || v_venue_name,
           'Funis: ' || v_funnel_names,
           'O que deve fazer: ' || btrim(COALESCE(p_brief, '')),
           CASE WHEN v_tasks IS NOT NULL THEN 'Tarefas: ' || v_tasks END,
           CASE WHEN COALESCE(p_form ->> 'tone', '') <> '' THEN 'Tom de voz: ' || (p_form ->> 'tone') END,
           CASE WHEN COALESCE(p_form ->> 'schedule', '') <> '' THEN 'Quando atua: ' || (p_form ->> 'schedule') END,
           CASE WHEN v_info <> '' THEN E'Informações úteis:\n' || v_info END)
   WHERE ref_id = v_id::text AND master_id = v_m;
  RETURN v_id;
END $$;
REVOKE ALL ON FUNCTION public.avatar_request_custom(text, text, text, jsonb, jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.avatar_request_custom(text, text, text, jsonb, jsonb) TO authenticated;

-- As versoes curtas seguem existindo so para uso interno (sem atalho que pule o funil)
REVOKE ALL ON FUNCTION public.avatar_request_custom(text, text, text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.avatar_request_custom(text, text, text, jsonb) FROM PUBLIC, anon, authenticated;

-- Avatar do catalogo: mesmo criterio (o setor vem do modelo)
DROP FUNCTION IF EXISTS public.avatar_request_template(text);
CREATE OR REPLACE FUNCTION public.avatar_request_template(p_template TEXT, p_venue UUID, p_funnels jsonb) RETURNS UUID
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_m UUID := public.f5_current_master_id();
  v_me public.collaborators%ROWTYPE;
  v_t public.avatar_templates%ROWTYPE;
  v_lim INT := NULLIF(public.f5_entitlements(v_m) -> 'limits' ->> 'avatar_implementations', '')::int;
  v_used INT;
  v_area TEXT;
  v_venue_name TEXT;
  v_funnels uuid[];
  v_funnel_names TEXT;
  v_id UUID;
BEGIN
  IF NOT public.f5_is_space_owner() THEN RAISE EXCEPTION 'Somente o Master da conta pede avatares.'; END IF;
  SELECT * INTO v_t FROM public.avatar_templates WHERE id = p_template AND active;
  IF NOT FOUND THEN RAISE EXCEPTION 'Avatar não encontrado no catálogo.'; END IF;
  IF EXISTS (SELECT 1 FROM public.account_avatars WHERE master_id = v_m AND template_id = p_template) THEN
    RAISE EXCEPTION 'Este avatar já foi solicitado na sua conta.';
  END IF;
  SELECT count(*) INTO v_used FROM public.account_avatars WHERE master_id = v_m AND template_id IS NOT NULL;
  IF v_lim IS NULL OR v_lim <= 0 OR v_used >= v_lim THEN
    RAISE EXCEPTION 'Você usou as implementações de avatar do seu plano. Fale com a equipe do F5 ou faça um upgrade.';
  END IF;
  v_area := COALESCE(v_t.area, 'comercial');
  SELECT name INTO v_venue_name FROM public.venues WHERE id = p_venue AND master_id = v_m;
  IF v_venue_name IS NULL THEN RAISE EXCEPTION 'Escolha um negócio da sua conta.'; END IF;
  v_funnels := public.f5_avatar_funnels(v_m, p_venue, v_area, p_funnels);
  IF cardinality(v_funnels) = 0 THEN RAISE EXCEPTION 'Escolha pelo menos um funil deste negócio para o avatar atender.'; END IF;
  SELECT string_agg(name, ', ' ORDER BY name) INTO v_funnel_names FROM public.commercial_funnels WHERE id = ANY (v_funnels) AND master_id = v_m;
  SELECT * INTO v_me FROM public.collaborators WHERE id = public.f5_current_collaborator_id();
  INSERT INTO public.account_avatars (master_id, template_id, is_custom, display_name, photo_url, brief, requested_by, area, venue_id, request_form)
  VALUES (v_m, v_t.id, false, v_t.name, v_t.photo_url, v_t.description, lower(v_me.email), v_area, p_venue,
          jsonb_build_object('area', v_area, 'venueId', p_venue, 'funnelIds', to_jsonb(v_funnels)))
  RETURNING id INTO v_id;
  INSERT INTO public.platform_requests (master_id, kind, title, body, ref_id, requested_by_name, requested_by_email)
  VALUES (v_m, 'avatar_padrao', 'Implementar avatar do catálogo: ' || v_t.name,
          concat_ws(E'\n', 'Negócio: ' || v_venue_name, 'Funis: ' || v_funnel_names, v_t.description), v_id::text, v_me.name, lower(v_me.email));
  RETURN v_id;
END $$;
REVOKE ALL ON FUNCTION public.avatar_request_template(text, uuid, jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.avatar_request_template(text, uuid, jsonb) TO authenticated;

-- Ao montar: o avatar ja nasce com os funis pedidos (desligado; a trava de permissao da Gestao continua)
CREATE OR REPLACE FUNCTION public.platform_avatar_provision(p_id UUID) RETURNS UUID
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE a public.account_avatars%ROWTYPE; t public.avatar_templates%ROWTYPE; v_area TEXT := 'comercial'; v_agent UUID; v_venue UUID;
BEGIN
  PERFORM public.f5_require_platform('support');
  SELECT * INTO a FROM public.account_avatars WHERE id = p_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'Avatar não encontrado.'; END IF;
  IF a.agent_id IS NOT NULL THEN RETURN a.agent_id; END IF;
  IF a.template_id IS NOT NULL THEN SELECT * INTO t FROM public.avatar_templates WHERE id = a.template_id; END IF;
  v_area := COALESCE(a.area, t.area, 'comercial');
  SELECT id INTO v_venue FROM public.venues WHERE id = a.venue_id AND master_id = a.master_id;
  v_agent := gen_random_uuid();
  INSERT INTO public.collaborators (id, email, name, role, master_id, venue_id, venue_ids, active, is_first_access, is_agent, agent_funnel_ids,
                                    agent_config, avatar_url, permissions, department)
  VALUES (v_agent, 'agente-' || v_agent || '@agentes.f5system.local', a.display_name, v_area, a.master_id, v_venue,
          CASE WHEN v_venue IS NULL THEN '{}'::uuid[] ELSE ARRAY[v_venue] END, false, false, true,
          public.f5_avatar_funnels(a.master_id, v_venue, v_area, a.request_form -> 'funnelIds'),
          jsonb_build_object('setupPending', true, 'instructions', COALESCE(a.brief, t.description, '')), a.photo_url,
          jsonb_build_array('dept:' || v_area, 'sector:' || v_area), v_area);
  UPDATE public.account_avatars SET agent_id = v_agent, status = 'em_configuracao', updated_at = now() WHERE id = a.id;
  RETURN v_agent;
END $$;

NOTIFY pgrst, 'reload schema';
