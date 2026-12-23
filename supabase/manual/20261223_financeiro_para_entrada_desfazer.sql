-- Desfaz 20261223_financeiro_para_entrada.sql: devolve cada contrato à etapa e ao status em que estava.
-- Só restaura quem ainda está na etapa de entrada para onde o script o levou (quem já foi mexido depois não é sobrescrito).

BEGIN;

WITH alvo AS (
  SELECT b.*, (f.stages -> 0 ->> 'id') AS primeira_etapa
    FROM public.contract_funnel_placements_bkp_20261223 b
    JOIN public.commercial_funnels f ON f.id = b.funnel_id AND f.master_id = b.master_id
)
UPDATE public.contract_funnel_placements p
   SET stage_id = a.old_stage_id, status = a.old_status, completed_at = a.old_completed_at, updated_at = now()
  FROM alvo a
 WHERE p.id = a.placement_id AND p.master_id = a.master_id AND p.stage_id = a.primeira_etapa;

SELECT f.name AS funil, p.stage_id AS etapa, p.status, count(*) AS contratos
  FROM public.contract_funnel_placements p
  JOIN public.commercial_funnels f ON f.id = p.funnel_id
 WHERE p.id IN (SELECT placement_id FROM public.contract_funnel_placements_bkp_20261223)
 GROUP BY f.name, p.stage_id, p.status ORDER BY 1, 2, 3;

COMMIT;
-- A tabela de backup fica (apague com DROP TABLE public.contract_funnel_placements_bkp_20261223 quando não precisar mais).
