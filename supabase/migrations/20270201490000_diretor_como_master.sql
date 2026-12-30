-- Diretor tem o mesmo poder de Master nos negocios liberados: paginas do site e homologacao de contrato
CREATE OR REPLACE FUNCTION public.f5_can_edit_sites()
 RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public'
AS $function$
  SELECT public.f5_i_own_space(public.f5_current_master_id()) OR EXISTS (
    SELECT 1 FROM public.collaborators c
    WHERE c.id = public.f5_current_collaborator_id() AND c.role IN ('master', 'diretor', 'diretoria', 'admin') AND COALESCE(c.active, true))
$function$;

CREATE OR REPLACE FUNCTION public.f5_guard_contract_approval()
 RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $function$
DECLARE
  v_email text := lower(COALESCE(auth.jwt() ->> 'email', ''));
  v_space uuid := public.f5_active_space();
BEGIN
  IF v_email <> ''
     AND EXISTS (SELECT 1 FROM public.collaborators c WHERE lower(c.email) = v_email AND COALESCE(c.master_id, c.id) = v_space)
     AND NOT EXISTS (
       SELECT 1 FROM public.collaborators c
       WHERE lower(c.email) = v_email AND COALESCE(c.master_id, c.id) = v_space
         AND (COALESCE(c.is_dev, false) OR c.role IN ('master', 'diretor', 'diretoria', 'admin', 'gerente_comercial', 'gerente_geral', 'financeiro')
              OR 'financeiro' = ANY(COALESCE(c.sectors, '{}')))
     )
  THEN
    RAISE EXCEPTION 'Apenas Gerência Comercial, Diretoria ou Master podem homologar contratos.';
  END IF;
  RETURN NEW;
END $function$;
