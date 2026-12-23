-- Financeiro volta para a primeira etapa (ENTRADA DO CLIENTE): Espaço Realizar e Viena.
-- Reorganização pedida em 23/12/2026. Só funis FINANCEIRO dessas duas unidades.
-- Contratos já concluídos (festa realizada) ou cancelados FICAM onde estão.
-- Não toca no funil principal (RLZ POS / VIENA POS), em outros subfunis nem em outras unidades (ex.: ERL FINANCEIRO).
-- Rodar primeiro no staging/bench, conferir o relatório, e só depois em produção (pelo usuário).
-- Para desfazer: 20261223_financeiro_para_entrada_desfazer.sql (usa a tabela de backup criada aqui).
--
-- Atenção: na Viena o funil "VI FINANCEIRO" não é subfunil (sem funil pai) no staging; entra pelo nome + unidade.

BEGIN;

-- 1. Backup do estado atual (só cria uma vez; reexecutar não sobrescreve o backup original)
CREATE TABLE IF NOT EXISTS public.contract_funnel_placements_bkp_20261223 (
    placement_id uuid PRIMARY KEY,
    master_id uuid NOT NULL,
    funnel_id uuid NOT NULL,
    old_stage_id text NOT NULL,
    old_status text NOT NULL,
    old_completed_at timestamptz,
    saved_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.contract_funnel_placements_bkp_20261223 ENABLE ROW LEVEL SECURITY; -- sem policy: só o servidor lê

-- 2. Alvos: posições dos funis FINANCEIRO das duas unidades, fora de etapa final e não concluídas
CREATE TEMP TABLE _fin_alvo ON COMMIT DROP AS
SELECT p.id AS placement_id, p.master_id, p.funnel_id, p.stage_id AS old_stage_id, p.status AS old_status,
       p.completed_at AS old_completed_at, f.name AS funil, v.name AS unidade,
       (f.stages -> 0 ->> 'id') AS primeira_etapa
  FROM public.contract_funnel_placements p
  JOIN public.commercial_funnels f ON f.id = p.funnel_id AND f.master_id = p.master_id
  JOIN public.venues v ON v.id = f.venue_id AND v.master_id = p.master_id
 WHERE f.name ILIKE '%FINANCEIRO%'
   AND (v.name ILIKE '%realizar%' OR v.name ILIKE '%viena%')
   AND p.status <> 'completed'
   AND public.f5_stage_kind(f.stages, p.stage_id) NOT IN ('won', 'lost')
   AND (f.stages -> 0 ->> 'id') IS NOT NULL
   AND p.stage_id <> (f.stages -> 0 ->> 'id');

-- 3. Relatório ANTES
SELECT unidade, funil, old_stage_id AS etapa_atual, count(*) AS contratos, 'vai para ' || max(primeira_etapa) AS destino
  FROM _fin_alvo GROUP BY unidade, funil, old_stage_id ORDER BY unidade, funil, old_stage_id;

-- 4. Guarda o estado anterior e move
INSERT INTO public.contract_funnel_placements_bkp_20261223 (placement_id, master_id, funnel_id, old_stage_id, old_status, old_completed_at)
SELECT placement_id, master_id, funnel_id, old_stage_id, old_status, old_completed_at FROM _fin_alvo
ON CONFLICT (placement_id) DO NOTHING;

UPDATE public.contract_funnel_placements p
   SET stage_id = a.primeira_etapa, status = 'in_progress', completed_at = NULL, updated_at = now()
  FROM _fin_alvo a
 WHERE p.id = a.placement_id AND p.master_id = a.master_id;

-- 5. Relatório DEPOIS (por etapa, em cada funil financeiro das duas unidades)
SELECT v.name AS unidade, f.name AS funil, p.stage_id AS etapa, p.status, count(*) AS contratos
  FROM public.contract_funnel_placements p
  JOIN public.commercial_funnels f ON f.id = p.funnel_id AND f.master_id = p.master_id
  JOIN public.venues v ON v.id = f.venue_id AND v.master_id = p.master_id
 WHERE f.name ILIKE '%FINANCEIRO%' AND (v.name ILIKE '%realizar%' OR v.name ILIKE '%viena%')
 GROUP BY v.name, f.name, p.stage_id, p.status ORDER BY 1, 2, 3, 4;

COMMIT;
