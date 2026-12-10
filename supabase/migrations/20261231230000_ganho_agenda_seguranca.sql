-- 1) Agenda: qualquer pessoa com a chave pública lia os compromissos de todas as contas.
--    O app da debutante segue com f5_public_read (só linhas com debutante_id).
DROP POLICY IF EXISTS "appointments_public_read" ON public.appointments;
DROP POLICY IF EXISTS "appointments_full_access" ON public.appointments;
DROP POLICY IF EXISTS "appointments_auth_write" ON public.appointments;

-- 2) Homologação de contrato também travada no banco (antes só na tela).
--    Vale para usuário logado com cadastro de equipe; serviços do servidor e contas sem cadastro de equipe passam.
--    Não mexe em contrato já aprovado (completed <-> approved do pós-venda continua livre).
CREATE OR REPLACE FUNCTION public.f5_guard_contract_approval()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE
  v_email text := lower(COALESCE(auth.jwt() ->> 'email', ''));
BEGIN
  IF v_email <> ''
     AND EXISTS (SELECT 1 FROM public.collaborators c WHERE lower(c.email) = v_email)
     AND NOT EXISTS (
       SELECT 1 FROM public.collaborators c
       WHERE lower(c.email) = v_email
         AND (COALESCE(c.is_dev, false) OR c.role IN ('master', 'admin', 'gerente_comercial', 'gerente_geral', 'financeiro')
              OR 'financeiro' = ANY(COALESCE(c.sectors, '{}')))
     )
  THEN
    RAISE EXCEPTION 'Apenas Gerência Comercial ou Master podem homologar contratos.';
  END IF;
  RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS trg_f5_guard_contract_approval ON public.contracts;
CREATE TRIGGER trg_f5_guard_contract_approval
BEFORE UPDATE OF approval_status ON public.contracts
FOR EACH ROW
WHEN (NEW.approval_status = 'approved' AND COALESCE(OLD.approval_status, '') IN ('', 'pending_approval', 'rejected'))
EXECUTE FUNCTION public.f5_guard_contract_approval();
