-- Quem já usa o sistema não recebe a tarefa "Configurar venda e contrato" nos primeiros passos:
-- a configuração gravada em 20270125100000 passa a contar como feita. Idempotente.
UPDATE public.workspace_settings
   SET contract_form = contract_form || jsonb_build_object('setupAt', now()::text)
 WHERE contract_form IS NOT NULL AND NOT contract_form ? 'setupAt';
