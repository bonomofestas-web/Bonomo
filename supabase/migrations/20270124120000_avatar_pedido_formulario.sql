-- ==============================================================================
-- F5 SYSTEM • PEDIDO DE AVATAR PERSONALIZADO EM FORMULARIO GUIADO
-- O cliente indica setor (comercial/pos_venda) e negocio; a equipe do F5 confirma ou ajusta ao montar.
-- O pedido guarda o formulario inteiro e a fila da Gestao recebe um texto legivel. Idempotente; isolado por master_id.
-- ==============================================================================

ALTER TABLE public.account_avatars ADD COLUMN IF NOT EXISTS area text CHECK (area IS NULL OR area IN ('comercial', 'pos_venda'));
ALTER TABLE public.account_avatars ADD COLUMN IF NOT EXISTS venue_id uuid REFERENCES public.venues(id) ON DELETE SET NULL;
ALTER TABLE public.account_avatars ADD COLUMN IF NOT EXISTS request_form jsonb NOT NULL DEFAULT '{}'::jsonb;

CREATE OR REPLACE FUNCTION public.avatar_request_custom(p_name TEXT, p_photo TEXT, p_brief TEXT, p_files jsonb, p_form jsonb) RETURNS UUID
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_m UUID := public.f5_current_master_id();
  v_area TEXT := COALESCE(p_form ->> 'area', '');
  v_venue UUID := NULLIF(p_form ->> 'venueId', '')::uuid;
  v_venue_name TEXT;
  v_tasks TEXT;
  v_info TEXT := left(btrim(COALESCE(p_form ->> 'info', '')), 4000);
  v_id UUID;
BEGIN
  IF v_area NOT IN ('comercial', 'pos_venda') THEN RAISE EXCEPTION 'Escolha onde o avatar vai trabalhar: Comercial ou Pós-venda.'; END IF;
  SELECT name INTO v_venue_name FROM public.venues WHERE id = v_venue AND master_id = v_m;
  IF v_venue_name IS NULL THEN RAISE EXCEPTION 'Escolha um negócio da sua conta.'; END IF;
  v_id := public.avatar_request_custom(p_name, p_photo, p_brief, p_files);
  SELECT string_agg(t, ', ') INTO v_tasks FROM jsonb_array_elements_text(CASE WHEN jsonb_typeof(p_form -> 'tasks') = 'array' THEN p_form -> 'tasks' ELSE '[]'::jsonb END) t;
  UPDATE public.account_avatars
     SET area = v_area, venue_id = v_venue,
         request_form = jsonb_build_object('area', v_area, 'venueId', v_venue, 'tasks', COALESCE(p_form -> 'tasks', '[]'::jsonb),
                                           'tone', left(COALESCE(p_form ->> 'tone', ''), 40), 'schedule', left(COALESCE(p_form ->> 'schedule', ''), 60), 'info', v_info)
   WHERE id = v_id AND master_id = v_m;
  UPDATE public.platform_requests
     SET body = concat_ws(E'\n',
           'Setor pedido: ' || CASE v_area WHEN 'comercial' THEN 'Comercial' ELSE 'Pós-venda' END,
           'Negócio: ' || v_venue_name,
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

-- Ao montar: setor e negocio pedidos pelo cliente (a Gestao ajusta depois, se precisar)
CREATE OR REPLACE FUNCTION public.platform_avatar_provision(p_id UUID) RETURNS UUID
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE a public.account_avatars%ROWTYPE; t public.avatar_templates%ROWTYPE; v_area TEXT := 'comercial'; v_agent UUID; v_venue UUID;
BEGIN
  PERFORM public.f5_require_platform_admin();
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
          CASE WHEN v_venue IS NULL THEN '{}'::uuid[] ELSE ARRAY[v_venue] END, false, false, true, '{}',
          jsonb_build_object('setupPending', true, 'instructions', COALESCE(a.brief, t.description, '')), a.photo_url,
          jsonb_build_array('dept:' || v_area, 'sector:' || v_area), v_area);
  UPDATE public.account_avatars SET agent_id = v_agent, status = 'em_configuracao', updated_at = now() WHERE id = a.id;
  RETURN v_agent;
END $$;
