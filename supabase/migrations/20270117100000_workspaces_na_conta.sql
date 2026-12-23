-- Workspaces na conta: o dono vê seus espaços, renomeia e escolhe o formato de venda de cada um, sem trocar de espaço. Idempotente.
-- Regra: dono do espaço = quem tem a ficha principal dele (collaborators.id = espaço) com o e-mail da sessão. Nada cruza espaços:
-- cada função age em um único espaço, conferido aqui dentro (nunca pelo espaço ativo do token).

CREATE OR REPLACE FUNCTION public.f5_i_own_space(p_space uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.collaborators c
    WHERE c.id = p_space AND COALESCE(c.active, true)
      AND lower(c.email) = lower(COALESCE(auth.jwt() ->> 'email', ''))
  )
$$;

CREATE OR REPLACE FUNCTION public.f5_i_am_in_space(p_space uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.collaborators c
    WHERE COALESCE(c.master_id, c.id) = p_space AND COALESCE(c.active, true)
      AND lower(c.email) = lower(COALESCE(auth.jwt() ->> 'email', ''))
  )
$$;

-- Nome do espaço (só o dono)
CREATE OR REPLACE FUNCTION public.space_rename(p_space uuid, p_name text) RETURNS text
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v text := btrim(COALESCE(p_name, ''));
BEGIN
  IF NOT public.f5_i_own_space(p_space) THEN RAISE EXCEPTION 'Só o responsável principal renomeia o workspace.' USING ERRCODE = '42501'; END IF;
  IF char_length(v) < 2 OR char_length(v) > 80 THEN RAISE EXCEPTION 'O nome precisa ter entre 2 e 80 caracteres.'; END IF;
  UPDATE public.spaces SET name = v WHERE id = p_space;
  RETURN v;
END $$;

-- Formato de venda de um espaço específico: leitura por qualquer membro, troca só pelo dono
CREATE OR REPLACE FUNCTION public.space_get_post_sale_mode(p_space uuid) RETURNS text
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NOT public.f5_i_am_in_space(p_space) THEN RAISE EXCEPTION 'Sem acesso a este workspace.' USING ERRCODE = '42501'; END IF;
  RETURN COALESCE((SELECT post_sale_mode FROM public.workspace_settings WHERE master_id = p_space), 'parallel');
END $$;

CREATE OR REPLACE FUNCTION public.space_set_post_sale_mode(p_space uuid, p_mode text) RETURNS text
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NOT public.f5_i_own_space(p_space) THEN RAISE EXCEPTION 'Só o responsável principal troca o formato de venda.' USING ERRCODE = '42501'; END IF;
  IF p_mode NOT IN ('parallel', 'contract_first', 'client_only') THEN RAISE EXCEPTION 'Formato inválido.'; END IF;
  INSERT INTO public.workspace_settings (master_id, post_sale_mode) VALUES (p_space, p_mode)
  ON CONFLICT (master_id) DO UPDATE SET post_sale_mode = EXCLUDED.post_sale_mode, updated_at = now();
  RETURN p_mode;
END $$;

-- Unidades do espaço (nome): o dono vê todas
DROP FUNCTION IF EXISTS public.space_units(uuid);
CREATE OR REPLACE FUNCTION public.space_units(p_space uuid) RETURNS TABLE (id uuid, name text)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NOT public.f5_i_own_space(p_space) THEN RETURN; END IF;
  RETURN QUERY SELECT v.id, v.name FROM public.venues v WHERE v.master_id = p_space ORDER BY v.created_at;
END $$;

DROP TRIGGER IF EXISTS zz_audit ON public.spaces;
CREATE TRIGGER zz_audit AFTER UPDATE ON public.spaces FOR EACH ROW EXECUTE FUNCTION public.f5_audit_trigger('id');

REVOKE ALL ON FUNCTION public.f5_i_own_space(uuid), public.f5_i_am_in_space(uuid), public.space_rename(uuid, text), public.space_get_post_sale_mode(uuid), public.space_set_post_sale_mode(uuid, text), public.space_units(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.f5_i_own_space(uuid), public.f5_i_am_in_space(uuid), public.space_rename(uuid, text), public.space_get_post_sale_mode(uuid), public.space_set_post_sale_mode(uuid, text), public.space_units(uuid) TO authenticated;
