-- Plano Fundador: espaços de trabalho e avatares personalizados praticamente ilimitados (999).
-- Só afeta o plano com código 'fundador' (contas da casa); idempotente; não toca em outros planos nem em limites de conta.
UPDATE public.saas_plans
   SET features = jsonb_set(COALESCE(features, '{}'::jsonb), '{limits}',
                            COALESCE(features -> 'limits', '{}'::jsonb) || '{"workspaces": 999, "custom_avatars": 999}'::jsonb, true),
       updated_at = now()
 WHERE code = 'fundador';
