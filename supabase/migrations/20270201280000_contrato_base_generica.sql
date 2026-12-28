-- Base do contrato passa a ser genérica (entrega do serviço + data na agenda). Festa vira modelo aplicado por escolha.
-- Só troca a configuração de conta SEM NENHUM contrato e ainda idêntica à base antiga; quem tem contrato ou personalizou não é tocado.
-- A troca vem antes da nova função porque compara com a base antiga. Idempotente; escopo por master_id.
UPDATE public.workspace_settings s
   SET contract_form = (
     '{"version":1,"eventBlock":{"on":true,"label":"Entrega do serviço","fields":{"eventType":{"on":false,"label":"Tipo de serviço","required":true},"eventDate":{"on":true,"label":"Data da entrega","required":false},"eventShift":{"on":false,"label":"Turno","required":false},"eventTime":{"on":false,"label":"Horário","required":false},"guestCount":{"on":false,"label":"Quantidade de pessoas","required":false},"honoree":{"on":false,"label":"Pessoa homenageada","required":false}}},"packageField":{"on":true,"label":"O que foi vendido","required":false},"required":{"signedContract":false,"signalReceipt":false},"eventTypes":[],"fields":[]}'::jsonb
     || jsonb_build_object('shifts', s.contract_form -> 'shifts')
     || CASE WHEN s.contract_form ? 'setupAt' THEN jsonb_build_object('setupAt', s.contract_form -> 'setupAt') ELSE '{}'::jsonb END
   ), updated_at = now()
 WHERE s.contract_form IS NOT NULL
   AND (s.contract_form - 'setupAt') IN (public.f5_contract_form_base(true), public.f5_contract_form_base(false))
   AND NOT EXISTS (SELECT 1 FROM public.contracts c WHERE c.master_id = s.master_id);

-- conta nova: mesma base para qualquer negócio (a assinatura fica para não quebrar quem já chama)
CREATE OR REPLACE FUNCTION public.f5_contract_form_base(p_party boolean) RETURNS jsonb
LANGUAGE sql IMMUTABLE AS $f$
  SELECT '{"version":1,"eventBlock":{"on":true,"label":"Entrega do serviço","fields":{"eventType":{"on":false,"label":"Tipo de serviço","required":true},"eventDate":{"on":true,"label":"Data da entrega","required":false},"eventShift":{"on":false,"label":"Turno","required":false},"eventTime":{"on":false,"label":"Horário","required":false},"guestCount":{"on":false,"label":"Quantidade de pessoas","required":false},"honoree":{"on":false,"label":"Pessoa homenageada","required":false}}},"packageField":{"on":true,"label":"O que foi vendido","required":false},"required":{"signedContract":false,"signalReceipt":false},"eventTypes":[],"shifts":[{"value":"manha","label":"Manhã"},{"value":"tarde","label":"Tarde"},{"value":"noite","label":"Noite"},{"value":"dia_inteiro","label":"Dia inteiro"}],"fields":[]}'::jsonb
$f$;
