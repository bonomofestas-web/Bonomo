-- Ganhos: novo tipo "valor por unidade por faixa" (ex.: 20 agendamentos → R$ 2 cada; 30 → R$ 3; 50 → R$ 4,50).
-- Só amplia o CHECK de goal_reward_rules.kind. Idempotente; não mexe em quem vê (RLS inalterado).
ALTER TABLE public.goal_reward_rules DROP CONSTRAINT IF EXISTS goal_reward_rules_kind_check;
ALTER TABLE public.goal_reward_rules ADD CONSTRAINT goal_reward_rules_kind_check
  CHECK (kind IN ('per_unit', 'unit_tiers', 'percent_tiers', 'levels', 'goal_bonus', 'trigger_bonus'));
