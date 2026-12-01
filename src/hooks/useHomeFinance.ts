import { useEffect, useState } from 'react';
import { financeService, type CashCalendarData } from '../services/financeService';
import type { FinContractSummary } from '../types/finance';

/** Resumo financeiro do Início: a receber/pagar hoje e na semana, recebido no mês, atrasos e aprovações. Cache de 5 min. */
export interface HomeFinanceData {
  calendar: CashCalendarData;
  summaries: FinContractSummary[];
  pendingReviews: number;
  loadedAt: number;
}

const CACHE_MS = 5 * 60 * 1000;
const cache = new Map<string, HomeFinanceData>();

const iso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

export const useHomeFinance = (enabled: boolean, masterId: string | undefined, venueIds: string[]) => {
  const key = `${masterId}|${venueIds.slice().sort().join(',')}`;
  const [data, setData] = useState<HomeFinanceData | null>(() => cache.get(key) || null);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!enabled || !masterId) return;
    const hit = cache.get(key);
    if (hit && Date.now() - hit.loadedAt < CACHE_MS) { setData(hit); return; }
    let alive = true;
    setLoading(true);
    const now = new Date();
    const monthStart = new Date(now.getFullYear(), now.getMonth(), 1);
    const weekEnd = new Date(now); weekEnd.setDate(now.getDate() + 7);
    const to = weekEnd > new Date(now.getFullYear(), now.getMonth() + 1, 0) ? weekEnd : new Date(now.getFullYear(), now.getMonth() + 1, 0);
    Promise.all([
      financeService.getCashCalendar(masterId, iso(monthStart), iso(to), venueIds).catch(() => ({ inflows: [], outflows: [] })),
      financeService.getContractSummaries(masterId, venueIds).catch(() => []),
      financeService.getPendingReviews(masterId, venueIds).catch(() => []),
    ]).then(([calendar, summaries, reviews]) => {
      const v: HomeFinanceData = { calendar: calendar as CashCalendarData, summaries: summaries as FinContractSummary[], pendingReviews: (reviews as any[]).length, loadedAt: Date.now() };
      cache.set(key, v);
      if (alive) { setData(v); setLoading(false); }
    });
    return () => { alive = false; };
  }, [enabled, masterId, key]); // eslint-disable-line react-hooks/exhaustive-deps

  return { data, loading };
};
