-- ==============================================================================
-- F5 SYSTEM • CONTRATO PADRÃO PARA QUALQUER NEGÓCIO (fase 1)
-- Regra do usuário: o que já funciona não pode parar. Tudo o que o código tinha fixo para festa é gravado aqui,
-- em cada conta de festa existente, antes de o app passar a ler do banco. Idempotente; escopo por master_id.
--   workspace_settings.contract_form  configuração do formulário (tipos de evento, pessoas, turnos, obrigatórios, campos)
--   contracts.extra_fields            valores dos campos adicionais (com o nome, para o registro continuar legível)
-- ==============================================================================
ALTER TABLE public.workspace_settings ADD COLUMN IF NOT EXISTS contract_form jsonb;
ALTER TABLE public.contracts ADD COLUMN IF NOT EXISTS extra_fields jsonb NOT NULL DEFAULT '{}'::jsonb;

CREATE OR REPLACE FUNCTION public.f5_contract_form_base(p_party boolean) RETURNS jsonb
LANGUAGE sql IMMUTABLE AS $f$
  SELECT CASE WHEN p_party THEN '{"version":1,"eventBlock":{"on":true,"label":"Festa","fields":{"eventType":{"on":true,"label":"Tipo de evento","required":true},"eventDate":{"on":true,"label":"Data da festa","required":true},"eventShift":{"on":true,"label":"Turno da festa","required":false},"eventTime":{"on":true,"label":"Horário","required":false},"guestCount":{"on":true,"label":"Convidados","required":true},"honoree":{"on":true,"label":"Homenageada","required":true}}},"packageField":{"on":true,"label":"Pacote","required":false},"required":{"signedContract":true,"signalReceipt":true},"eventTypes":[{"value":"15_anos","label":"15 Anos","person":"Nome da debutante","personPlaceholder":"Quem vai ser homenageada","people":{"heading":"Debutante","slots":[{"role":"debutante","label":"Debutante","placeholder":"Nome da debutante"}]}},{"value":"casamento","label":"Casamento","person":"Nome dos noivos","personPlaceholder":"Ex.: Ana e Pedro","people":{"heading":"Noivos","slots":[{"role":"noivo","label":"Noiva / Noivo","placeholder":"Nome do(a) noivo(a)"},{"role":"noivo","label":"Noiva / Noivo","placeholder":"Nome do(a) segundo(a) noivo(a)","optional":true}]}},{"value":"aniversario","label":"Aniversário","person":"Nome do(a) aniversariante","personPlaceholder":"Quem faz aniversário","people":{"heading":"Homenageado","slots":[{"role":"aniversariante","label":"Homenageado","placeholder":"Nome do homenageado"}]}},{"value":"infantil","label":"Infantil","person":"Nome do(a) aniversariante","personPlaceholder":"Quem faz aniversário","people":{"heading":"Aniversariante","slots":[{"role":"aniversariante","label":"Criança","placeholder":"Nome da criança"}]}},{"value":"formatura","label":"Formatura","person":"Nome do(a) formando(a)","personPlaceholder":"Quem se forma","people":{"heading":"Empresa responsável","slots":[{"role":"empresa","label":"Empresa","placeholder":"Nome da empresa"}]}},{"value":"bodas","label":"Bodas","person":"Nome dos homenageados","personPlaceholder":"Ex.: Maria e João","people":{"heading":"Homenageado","slots":[{"role":"aniversariante","label":"Homenageado","placeholder":"Nome do homenageado"}]}},{"value":"corporativo","label":"Corporativo","person":"Nome da empresa ou evento","personPlaceholder":"Ex.: Confraternização ACME","people":{"heading":"Empresa responsável","slots":[{"role":"empresa","label":"Empresa","placeholder":"Nome da empresa"}]}},{"value":"outro","label":"Outro","person":"Nome do(a) homenageado(a)","personPlaceholder":"Quem é homenageado","people":{"heading":"Homenageado","slots":[{"role":"aniversariante","label":"Homenageado","placeholder":"Nome do homenageado"}]}}],"shifts":[{"value":"manha","label":"Manhã"},{"value":"tarde","label":"Tarde"},{"value":"noite","label":"Noite"},{"value":"dia_inteiro","label":"Dia inteiro"}],"fields":[]}'::jsonb ELSE '{"version":1,"eventBlock":{"on":false,"label":"Execução","fields":{"eventType":{"on":true,"label":"Tipo de evento","required":true},"eventDate":{"on":true,"label":"Data da festa","required":true},"eventShift":{"on":true,"label":"Turno da festa","required":false},"eventTime":{"on":true,"label":"Horário","required":false},"guestCount":{"on":true,"label":"Convidados","required":true},"honoree":{"on":true,"label":"Homenageada","required":true}}},"packageField":{"on":true,"label":"O que foi vendido","required":false},"required":{"signedContract":false,"signalReceipt":false},"eventTypes":[{"value":"15_anos","label":"15 Anos","person":"Nome da debutante","personPlaceholder":"Quem vai ser homenageada","people":{"heading":"Debutante","slots":[{"role":"debutante","label":"Debutante","placeholder":"Nome da debutante"}]}},{"value":"casamento","label":"Casamento","person":"Nome dos noivos","personPlaceholder":"Ex.: Ana e Pedro","people":{"heading":"Noivos","slots":[{"role":"noivo","label":"Noiva / Noivo","placeholder":"Nome do(a) noivo(a)"},{"role":"noivo","label":"Noiva / Noivo","placeholder":"Nome do(a) segundo(a) noivo(a)","optional":true}]}},{"value":"aniversario","label":"Aniversário","person":"Nome do(a) aniversariante","personPlaceholder":"Quem faz aniversário","people":{"heading":"Homenageado","slots":[{"role":"aniversariante","label":"Homenageado","placeholder":"Nome do homenageado"}]}},{"value":"infantil","label":"Infantil","person":"Nome do(a) aniversariante","personPlaceholder":"Quem faz aniversário","people":{"heading":"Aniversariante","slots":[{"role":"aniversariante","label":"Criança","placeholder":"Nome da criança"}]}},{"value":"formatura","label":"Formatura","person":"Nome do(a) formando(a)","personPlaceholder":"Quem se forma","people":{"heading":"Empresa responsável","slots":[{"role":"empresa","label":"Empresa","placeholder":"Nome da empresa"}]}},{"value":"bodas","label":"Bodas","person":"Nome dos homenageados","personPlaceholder":"Ex.: Maria e João","people":{"heading":"Homenageado","slots":[{"role":"aniversariante","label":"Homenageado","placeholder":"Nome do homenageado"}]}},{"value":"corporativo","label":"Corporativo","person":"Nome da empresa ou evento","personPlaceholder":"Ex.: Confraternização ACME","people":{"heading":"Empresa responsável","slots":[{"role":"empresa","label":"Empresa","placeholder":"Nome da empresa"}]}},{"value":"outro","label":"Outro","person":"Nome do(a) homenageado(a)","personPlaceholder":"Quem é homenageado","people":{"heading":"Homenageado","slots":[{"role":"aniversariante","label":"Homenageado","placeholder":"Nome do homenageado"}]}}],"shifts":[{"value":"manha","label":"Manhã"},{"value":"tarde","label":"Tarde"},{"value":"noite","label":"Noite"},{"value":"dia_inteiro","label":"Dia inteiro"}],"fields":[]}'::jsonb END
$f$;

-- conta de festa: nicho eventos, ou ainda sem conta SaaS (as contas antigas)
CREATE OR REPLACE FUNCTION public.f5_is_party_account(p_master uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $f$
  SELECT COALESCE((SELECT a.niche = 'eventos' OR a.niche IS NULL FROM saas_accounts a WHERE a.master_id = p_master), true)
$f$;
REVOKE ALL ON FUNCTION public.f5_is_party_account(uuid) FROM PUBLIC, anon, authenticated;

-- grava a base nas contas que já existem (quem já personalizou não é tocado)
INSERT INTO public.workspace_settings (master_id, contract_form)
SELECT v.master_id, public.f5_contract_form_base(public.f5_is_party_account(v.master_id))
  FROM (SELECT DISTINCT master_id FROM public.venues WHERE master_id IS NOT NULL) v
ON CONFLICT (master_id) DO UPDATE SET contract_form = COALESCE(public.workspace_settings.contract_form, EXCLUDED.contract_form);

-- conta nova (sem linha) recebe a base do segmento pela própria leitura
CREATE OR REPLACE FUNCTION public.my_contract_form() RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $f$
  SELECT CASE WHEN public.f5_current_master_id() IS NULL THEN NULL ELSE
    COALESCE((SELECT contract_form FROM public.workspace_settings WHERE master_id = public.f5_current_master_id()),
             public.f5_contract_form_base(public.f5_is_party_account(public.f5_current_master_id()))) END
$f$;

CREATE OR REPLACE FUNCTION public.space_set_contract_form(p_form jsonb) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $f$
DECLARE m uuid := public.f5_current_master_id();
BEGIN
  IF m IS NULL OR public.f5_current_collaborator_id() IS DISTINCT FROM m THEN
    RAISE EXCEPTION 'Só o responsável principal (Master) configura o contrato.' USING ERRCODE = '42501';
  END IF;
  IF jsonb_typeof(p_form) IS DISTINCT FROM 'object' OR jsonb_typeof(p_form -> 'eventBlock') IS DISTINCT FROM 'object'
     OR jsonb_typeof(p_form -> 'fields') IS DISTINCT FROM 'array' OR length(p_form::text) > 60000 THEN
    RAISE EXCEPTION 'Configuração de contrato inválida.';
  END IF;
  INSERT INTO public.workspace_settings (master_id, contract_form) VALUES (m, p_form)
  ON CONFLICT (master_id) DO UPDATE SET contract_form = EXCLUDED.contract_form, updated_at = now();
  RETURN p_form;
END $f$;
REVOKE ALL ON FUNCTION public.my_contract_form(), public.space_set_contract_form(jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.my_contract_form(), public.space_set_contract_form(jsonb) TO authenticated;
