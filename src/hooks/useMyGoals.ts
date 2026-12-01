import { useEffect, useState } from 'react';
import { goalPlanService, todayISO, type CollaboratorGoal, type GoalPeriod, type GoalResult } from '../services/goalPlanService';
import { goalRewardService, type StoredRewardRule } from '../services/goalRewardService';

/** Metas e ganhos da PRÓPRIA pessoa: períodos ativos que contêm hoje, metas individuais, regras de ganho e histórico. */
export interface MyGoalsData {
  periods: GoalPeriod[];
  goals: CollaboratorGoal[];
  rules: StoredRewardRule[];
  results: GoalResult[];
}

const cache = new Map<string, { at: number; data: MyGoalsData }>();
const TTL = 2 * 60 * 1000;

export const useMyGoals = (masterId: string | undefined, collaboratorId: string | undefined) => {
  const key = `${masterId}|${collaboratorId}`;
  const [data, setData] = useState<MyGoalsData | null>(() => cache.get(key)?.data || null);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!masterId || !collaboratorId) return;
    const hit = cache.get(key);
    if (hit && Date.now() - hit.at < TTL) { setData(hit.data); return; }
    let alive = true;
    setLoading(true);
    const today = todayISO();
    void (async () => {
      const [goals, rules, results] = await Promise.all([
        goalPlanService.listCollaboratorGoals(masterId, { collaboratorId }).catch(() => []),
        goalRewardService.listFor(collaboratorId),
        goalPlanService.listResults(masterId, { collaboratorId, limit: 60 }).catch(() => []),
      ]);
      const periodIds = Array.from(new Set(goals.map(g => g.periodId)));
      const periods = periodIds.length
        ? (await goalPlanService.listPeriods(masterId, { statuses: ['active'], overlapStart: today, overlapEnd: today }).catch(() => [])).filter(p => periodIds.includes(p.id))
        : [];
      const activePeriodIds = new Set(periods.map(p => p.id));
      const v: MyGoalsData = {
        periods,
        goals: goals.filter(g => activePeriodIds.has(g.periodId) && g.status === 'active'),
        rules: rules.filter(r => r.active && (!r.periodId || activePeriodIds.has(r.periodId))),
        results,
      };
      cache.set(key, { at: Date.now(), data: v });
      if (alive) { setData(v); setLoading(false); }
    })();
    return () => { alive = false; };
  }, [key]); // eslint-disable-line react-hooks/exhaustive-deps

  const hasGoals = Boolean(data && (data.goals.length > 0 || data.rules.length > 0));
  return { data, loading, hasGoals };
};
