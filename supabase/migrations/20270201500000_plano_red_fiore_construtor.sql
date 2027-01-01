-- O plano Fundador passa a se chamar RED (o código interno continua 'fundador') e passa a incluir o Fiore Construtor.
-- Os números do Fiore já cadastrados nas contas desse plano passam ao nível Construtor. Só afeta esse plano; idempotente.
UPDATE public.saas_plans
   SET name = 'RED',
       features = jsonb_set(COALESCE(features, '{}'::jsonb), '{modules}', COALESCE(features -> 'modules', '{}'::jsonb) || '{"assistente": true, "fiore_construtor": true}'::jsonb, true),
       updated_at = now()
 WHERE code = 'fundador';

UPDATE public.fiore_contacts c SET level = 'construtor'
  FROM public.saas_accounts a JOIN public.saas_plans p ON p.id = a.plan_id
 WHERE p.code = 'fundador' AND c.master_id = a.master_id AND c.level <> 'construtor'
   AND COALESCE(a.features -> 'modules' ->> 'fiore_construtor', 'true') <> 'false';
