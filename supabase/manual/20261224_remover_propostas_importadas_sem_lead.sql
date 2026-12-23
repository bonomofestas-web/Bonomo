-- Remove as propostas abertas vindas de importação que não têm lead nem contrato (17 no Espaço Realizar em 23/12/2026).
-- Cópia dos dados: supabase/backups/propostas_importadas_realizar_2026-12-23.json
DELETE FROM public.proposals
WHERE source = 'importacao' AND lead_id IS NULL AND converted_contract_id IS NULL AND status = 'active';
