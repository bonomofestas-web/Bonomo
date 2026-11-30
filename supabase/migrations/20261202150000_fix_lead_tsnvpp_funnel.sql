-- LEAD-TSNVPP (lead de teste do Yuri, origem ERL ADM do próprio Yuri) estava no funil "SDR" de outro Master.
-- Volta para o funil comercial da própria unidade (RLZ KOMMO, Espaço Realizar). Idempotente e restrito aos ids.
UPDATE public.leads
SET funnel_id = 'af1a4cd5-f883-40e3-b60c-81d3da1f6647'
WHERE id = 'f581bf7b-817a-4d92-a5d1-dffc7d864e52'
  AND master_id = 'a0000000-0000-0000-0000-000000000001'
  AND funnel_id = '41d857a5-107e-4607-908c-7ebd5ba32cc9'
  AND EXISTS (SELECT 1 FROM public.commercial_funnels WHERE id = 'af1a4cd5-f883-40e3-b60c-81d3da1f6647' AND master_id = 'a0000000-0000-0000-0000-000000000001');
