import { supabase, isSupabaseConfigured } from '../lib/supabase';
import type { EarningMetric, RewardKind, RewardRule } from '../utils/goalEarnings';

/** Regras de ganho das metas individuais. O banco só entrega à própria pessoa e à Diretoria/Master. */
export interface StoredRewardRule extends RewardRule { collaboratorId: string; periodId: string | null }

const COLS = 'id, collaborator_id, venue_id, period_id, name, kind, metric, config, active';
const map = (r: any): StoredRewardRule => ({
  id: r.id, collaboratorId: r.collaborator_id, venueId: r.venue_id || null, periodId: r.period_id || null,
  name: r.name, kind: r.kind as RewardKind, metric: r.metric as EarningMetric, config: r.config || {}, active: r.active !== false,
});

export const goalRewardService = {
  async listFor(collaboratorId: string): Promise<StoredRewardRule[]> {
    if (!isSupabaseConfigured || !collaboratorId) return [];
    const { data, error } = await supabase.from('goal_reward_rules').select(COLS).eq('collaborator_id', collaboratorId).order('created_at');
    if (error) return []; // tabela ainda não migrada ou sem permissão
    return (data || []).map(map);
  },
  async save(masterId: string, collaboratorId: string, rule: Partial<StoredRewardRule> & Pick<RewardRule, 'name' | 'kind' | 'metric' | 'config'>, actorId?: string): Promise<StoredRewardRule> {
    const row: Record<string, unknown> = {
      master_id: masterId, collaborator_id: collaboratorId, venue_id: rule.venueId || null, period_id: rule.periodId || null,
      name: rule.name.trim().slice(0, 60), kind: rule.kind, metric: rule.metric, config: rule.config, active: rule.active !== false,
      updated_at: new Date().toISOString(),
    };
    if (!rule.id && actorId) row.created_by = actorId;
    const q = rule.id
      ? supabase.from('goal_reward_rules').update(row).eq('id', rule.id).select(COLS).single()
      : supabase.from('goal_reward_rules').insert(row).select(COLS).single();
    const { data, error } = await q;
    if (error) throw new Error(/row-level security/i.test(error.message) ? 'Só a Diretoria pode definir ganhos.' : error.message);
    return map(data);
  },
  async remove(id: string): Promise<void> {
    const { error } = await supabase.from('goal_reward_rules').delete().eq('id', id);
    if (error) throw new Error(error.message);
  },
};
