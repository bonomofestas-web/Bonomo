-- Acrescenta o dono da conta (nome e e-mail parcialmente oculto) ao resultado por CPF/CNPJ, para a Gestão conferir se é a mesma pessoa.
-- Central de Gestão > Novo cliente: antes de cadastrar, a Gestão consulta o e-mail e o CPF/CNPJ.
-- Devolve só o que a plataforma já sabe da conta (plano, situação, ciclo), nunca conteúdo de cliente (leads, conversas, contatos).
-- E-mail: pessoa já cadastrada, onde ela é convidada (nome do espaço e perfil), se tem espaço próprio e se esse espaço tem plano.
-- Documento: contas SaaS com o mesmo CPF/CNPJ (histórico de plano). Só admin da plataforma. Idempotente.

CREATE OR REPLACE FUNCTION public.platform_lookup_client(p_email text, p_document text) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_email text := lower(btrim(COALESCE(p_email, '')));
  v_digits text := regexp_replace(COALESCE(p_document, ''), '\D', '', 'g');
  v_person jsonb := NULL; v_own jsonb := NULL; v_member jsonb := '[]'::jsonb; v_docs jsonb := '[]'::jsonb;
  v_name text; v_phone text; v_own_id uuid;
BEGIN
  PERFORM public.f5_require_platform_admin();

  IF v_email ~ '^[^\s@]+@[^\s@]+\.[^\s@]+$' THEN
    SELECT c.name, c.phone INTO v_name, v_phone FROM public.collaborators c WHERE lower(c.email) = v_email ORDER BY c.created_at LIMIT 1;
    IF FOUND THEN
      v_person := jsonb_build_object('name', v_name, 'phone', v_phone);
      SELECT c.id INTO v_own_id FROM public.collaborators c
       WHERE lower(c.email) = v_email AND lower(c.role) = 'master' AND COALESCE(c.master_id, c.id) = c.id AND EXISTS (SELECT 1 FROM public.spaces s WHERE s.id = c.id) LIMIT 1;
      IF v_own_id IS NOT NULL THEN
        SELECT jsonb_build_object('master_id', s.id, 'name', s.name, 'client_code', s.client_code,
          'plan_name', p.name, 'status', a.status, 'cycle', a.cycle, 'amount', a.amount, 'has_account', a.master_id IS NOT NULL, 'has_plan', a.plan_id IS NOT NULL)
          INTO v_own
          FROM public.spaces s LEFT JOIN public.saas_accounts a ON a.master_id = s.id LEFT JOIN public.saas_plans p ON p.id = a.plan_id
         WHERE s.id = v_own_id;
      END IF;
      SELECT COALESCE(jsonb_agg(jsonb_build_object('space_name', s.name, 'role', c.role, 'active', COALESCE(c.active, true)) ORDER BY s.name), '[]'::jsonb)
        INTO v_member
        FROM public.collaborators c JOIN public.spaces s ON s.id = COALESCE(c.master_id, c.id)
       WHERE lower(c.email) = v_email AND (v_own_id IS NULL OR s.id <> v_own_id);
    END IF;
  END IF;

  IF length(v_digits) IN (11, 14) THEN
    SELECT COALESCE(jsonb_agg(jsonb_build_object('company_name', a.company_name, 'plan_name', p.name, 'status', a.status, 'cycle', a.cycle,
             'amount', a.amount, 'created_at', a.created_at, 'next_due_date', a.next_due_date,
             'owner_name', o.name, 'owner_email', CASE WHEN o.email IS NULL THEN NULL ELSE left(o.email, 2) || '***' || substr(o.email, position('@' in o.email)) END,
             'same_email', lower(COALESCE(o.email, '')) = v_email) ORDER BY a.created_at DESC), '[]'::jsonb)
      INTO v_docs
      FROM public.saas_accounts a LEFT JOIN public.saas_plans p ON p.id = a.plan_id LEFT JOIN public.collaborators o ON o.id = a.master_id
     WHERE regexp_replace(COALESCE(a.document, ''), '\D', '', 'g') = v_digits;
  END IF;

  RETURN jsonb_build_object('person', v_person, 'own_space', v_own, 'member_of', v_member, 'documents', v_docs);
END $$;

REVOKE ALL ON FUNCTION public.platform_lookup_client(text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.platform_lookup_client(text, text) TO authenticated;
NOTIFY pgrst, 'reload schema';
