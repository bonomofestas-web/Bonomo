// Ganhos das metas individuais: métricas de ganho de uma pessoa no período e o cálculo das regras
// (por unidade, faixas por casa, níveis, bônus ao bater meta, bônus por gatilho). É PREVISÃO: não gera conta a pagar.
import type { Client, CommercialFunnel, Lead } from '../types/admin';
import { windowBounds } from './goalActuals';
import { keepCredit, type CreditResolver } from './supportCredit';

export type EarningMetric =
  | 'scheduled' | 'attendances' | 'closings' | 'revenue' | 'entries'
  | 'upsell_revenue' | 'upsell_count' | 'team_revenue' | 'team_closings';

export const EARNING_METRIC_LABELS: Record<EarningMetric, string> = {
  scheduled: 'Agendamentos', attendances: 'Comparecimentos', closings: 'Contratos ganhos', revenue: 'Faturamento',
  entries: 'Entradas (sinal + entrada)', upsell_revenue: 'Upsell (valor)', upsell_count: 'Upsell (vendas)',
  team_revenue: 'Faturamento do time', team_closings: 'Contratos do time',
};
export const MONEY_METRICS: EarningMetric[] = ['revenue', 'entries', 'upsell_revenue', 'team_revenue'];

/** Valores do período: total e por unidade (para "faixas por casa"). */
export interface EarningActuals { total: Record<EarningMetric, number>; byVenue: Map<string, Record<EarningMetric, number>> }

const blank = (): Record<EarningMetric, number> => ({ scheduled: 0, attendances: 0, closings: 0, revenue: 0, entries: 0, upsell_revenue: 0, upsell_count: 0, team_revenue: 0, team_closings: 0 });
const inWin = (iso: string | null | undefined, s: number, e: number) => { if (!iso) return false; const t = new Date(iso.length === 10 ? `${iso}T12:00:00` : iso).getTime(); return !Number.isNaN(t) && t >= s && t <= e; };

export function computeEarningActuals(
  input: { leads: Lead[]; clients: Client[]; funnels: CommercialFunnel[]; credit?: CreditResolver },
  collaboratorId: string, venueIds: string[], startsOn: string, endsOn: string,
): EarningActuals {
  const { start, end } = windowBounds(startsOn, endsOn);
  const credit = input.credit || keepCredit;
  const venues = new Set(venueIds);
  const total = blank();
  const byVenue = new Map<string, Record<EarningMetric, number>>();
  const add = (venueId: string | undefined, m: EarningMetric, v: number) => {
    total[m] += v;
    if (!venueId) return;
    if (!byVenue.has(venueId)) byVenue.set(venueId, blank());
    byVenue.get(venueId)![m] += v;
  };
  const won = new Set<string>();
  input.funnels.forEach(f => (f.stages || []).forEach(s => { if (s.isWon) won.add(s.id); }));
  const isClosed = (l: Lead) => l.stage === 'contract_signed' || won.has(String(l.stage));
  const clientByLead = new Map<string, Client>();
  input.clients.forEach(c => { const k = c.commercialLeadId || c.originalLeadId; if (k) clientByLead.set(k, c); });

  for (const l of input.leads) {
    if (!venues.has(l.venueId) || l.isRemovedFromFunnel) continue;
    // agendamentos e comparecimentos (SDR do lead)
    if (l.sdrId) {
      [l.visitCommitment, l.tastingCommitment].forEach(c => {
        if (!c || credit(l.id, l.sdrId, c.scheduledAt || c.date) !== collaboratorId) return;
        if (c.status !== 'cancelled' && inWin(c.scheduledAt || c.date, start, end)) add(l.venueId, 'scheduled', 1);
        if (c.status === 'completed' && inWin(c.completedAt || c.date, start, end)) add(l.venueId, 'attendances', 1);
      });
    }
    // ganhos (contrato fechado na janela) — conta para o time e, se for dele, para ele
    if (isClosed(l)) {
      const c = clientByLead.get(l.id);
      const when = l.contractDate || c?.contractDate || l.updatedAt || l.createdAt;
      if (!inWin(when, start, end)) continue;
      const value = Number(c?.baseContractValue ?? c?.dealValue ?? l.dealValue ?? 0);
      const entry = Number((c as any)?.contractDownPayment ?? 0);
      add(l.venueId, 'team_revenue', value);
      add(l.venueId, 'team_closings', 1);
      const mine = l.closerId === collaboratorId || (!!l.sdrId && credit(l.id, l.sdrId, when) === collaboratorId);
      if (mine) { add(l.venueId, 'revenue', value); add(l.venueId, 'closings', 1); add(l.venueId, 'entries', entry); }
    }
  }
  // upsell do pós-venda (vendas extras em que a pessoa é a responsável)
  for (const c of input.clients) {
    if (!venues.has(c.venueId)) continue;
    for (const u of (c.upsellSales || [])) {
      if (u.responsibleId !== collaboratorId || !inWin(u.soldAt || u.saleDate, start, end)) continue;
      add(u.venueId || c.venueId, 'upsell_revenue', Number(u.value || 0));
      add(u.venueId || c.venueId, 'upsell_count', 1);
    }
  }
  return { total, byVenue };
}

// ── Regras de ganho ──────────────────────────────────────────────────────────────────────────
export type RewardKind = 'per_unit' | 'unit_tiers' | 'percent_tiers' | 'levels' | 'goal_bonus' | 'trigger_bonus';

/** Faixa de valor por unidade: a partir de `from` unidades, cada unidade vale `amount`. */
export interface UnitTier { from: number; amount: number }

export interface Tier { from: number; to: number | null; rate: number }            // rate: 0.01 = 1%
export interface Level { name: string; from: number; to: number | null; rate: number }
export interface Trigger { at: number; bonus: number }

export interface RewardRule {
  id: string; name: string; kind: RewardKind; metric: EarningMetric; venueId: string | null; active: boolean;
  config: {
    amountPerUnit?: number;                  // per_unit
    unitTiers?: UnitTier[];                  // unit_tiers (ex.: 20 → R$ 2, 30 → R$ 3, 50 → R$ 4,50)
    mode?: 'all' | 'marginal';               // unit_tiers: 'all' = ao atingir a faixa TODAS valem o valor dela
    tiers?: Tier[];                          // percent_tiers (alíquota da faixa sobre o total, como nas planilhas)
    levels?: Level[];                        // levels
    target?: number; bonus?: number;         // goal_bonus
    triggers?: Trigger[];                    // trigger_bonus
  };
}

export interface RewardOutcome {
  rule: RewardRule;
  base: number;                 // valor da métrica usada
  earned: number;               // ganho previsto agora
  label: string;                // faixa/nível atual ou explicação
  next?: { label: string; missing: number; earnedAt: number; extra: number }; // próxima faixa/nível/gatilho
  progress?: number;            // 0..1 rumo ao próximo
}

const pickBand = <T extends { from: number; to: number | null }>(bands: T[], v: number) => {
  const sorted = [...bands].sort((a, b) => a.from - b.from);
  const idx = sorted.findIndex(b => v >= b.from && (b.to === null || v <= b.to));
  return { sorted, idx: idx < 0 ? (v < (sorted[0]?.from ?? 0) ? -1 : sorted.length - 1) : idx };
};

export function evaluateRule(rule: RewardRule, actuals: EarningActuals): RewardOutcome {
  const base = rule.venueId ? (actuals.byVenue.get(rule.venueId)?.[rule.metric] || 0) : actuals.total[rule.metric];
  const c = rule.config || {};
  switch (rule.kind) {
    case 'per_unit': {
      const per = Number(c.amountPerUnit || 0);
      return { rule, base, earned: base * per, label: `${base} × ${per.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })}` };
    }
    case 'unit_tiers': {
      const tiers = [...(c.unitTiers || [])].filter(t => Number(t.from) > 0).sort((a, b) => a.from - b.from);
      if (!tiers.length) return { rule, base, earned: 0, label: 'Sem faixas' };
      const mode = c.mode === 'marginal' ? 'marginal' : 'all';
      const earnedAt = (qty: number) => {
        if (mode === 'all') {
          const cur = [...tiers].reverse().find(t => qty >= t.from);
          return cur ? qty * Number(cur.amount || 0) : 0;
        }
        // marginal: cada unidade vale o valor da faixa em que caiu (antes da 1ª faixa, nada)
        let total = 0;
        tiers.forEach((t, i) => {
          const hi = i + 1 < tiers.length ? tiers[i + 1].from - 1 : Infinity;
          const units = Math.max(0, Math.min(qty, hi) - t.from + 1);
          total += units * Number(t.amount || 0);
        });
        return total;
      };
      const earned = earnedAt(base);
      const idx = [...tiers].reverse().findIndex(t => base >= t.from);
      const curIdx = idx < 0 ? -1 : tiers.length - 1 - idx;
      const cur = curIdx >= 0 ? tiers[curIdx] : null;
      const nxt = tiers[curIdx + 1];
      const brlS = (v: number) => v.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
      return {
        rule, base, earned,
        label: cur ? `Faixa ${curIdx + 1}: ${brlS(Number(cur.amount))} cada` : `Faltam ${tiers[0].from - base} para a 1ª faixa`,
        next: nxt ? { label: `${brlS(Number(nxt.amount))} cada`, missing: Math.max(0, nxt.from - base), earnedAt: earnedAt(nxt.from), extra: Math.max(0, earnedAt(nxt.from) - earned) } : undefined,
        progress: nxt ? Math.max(0, Math.min(1, (base - (cur?.from || 0)) / Math.max(1, nxt.from - (cur?.from || 0)))) : 1,
      };
    }
    case 'percent_tiers':
    case 'levels': {
      const bands = (rule.kind === 'levels' ? c.levels : c.tiers) || [];
      if (!bands.length) return { rule, base, earned: 0, label: 'Sem faixas' };
      const { sorted, idx } = pickBand(bands as Array<Tier | Level>, base);
      const cur = idx >= 0 ? sorted[idx] : null;
      const earned = cur ? base * Number(cur.rate || 0) : 0;
      const nxt = sorted[idx + 1];
      const label = rule.kind === 'levels' ? ((cur as Level | null)?.name || 'Abaixo do primeiro nível') : cur ? `Faixa ${idx + 1} · ${(Number(cur.rate) * 100).toLocaleString('pt-BR')}%` : 'Abaixo da primeira faixa';
      const next = nxt ? {
        label: rule.kind === 'levels' ? (nxt as Level).name : `Faixa ${idx + 2} · ${(Number(nxt.rate) * 100).toLocaleString('pt-BR')}%`,
        missing: Math.max(0, nxt.from - base),
        earnedAt: nxt.from * Number(nxt.rate || 0),
        extra: Math.max(0, nxt.from * Number(nxt.rate || 0) - earned),
      } : undefined;
      const lo = cur ? cur.from : 0;
      const progress = nxt ? Math.max(0, Math.min(1, (base - lo) / Math.max(1, nxt.from - lo))) : 1;
      return { rule, base, earned, label, next, progress };
    }
    case 'goal_bonus': {
      const target = Number(c.target || 0);
      const hit = target > 0 && base >= target;
      return {
        rule, base, earned: hit ? Number(c.bonus || 0) : 0, label: hit ? 'Meta batida' : `Meta: ${target}`,
        next: hit ? undefined : { label: 'Bater a meta', missing: Math.max(0, target - base), earnedAt: Number(c.bonus || 0), extra: Number(c.bonus || 0) },
        progress: target > 0 ? Math.min(1, base / target) : 0,
      };
    }
    case 'trigger_bonus': {
      const triggers = [...(c.triggers || [])].sort((a, b) => a.at - b.at);
      const reached = triggers.filter(t => base >= t.at);
      const earned = reached.reduce((a, t) => a + Number(t.bonus || 0), 0);
      const nxt = triggers.find(t => base < t.at);
      return {
        rule, base, earned, label: `${reached.length} de ${triggers.length} gatilhos`,
        next: nxt ? { label: `Gatilho ${triggers.indexOf(nxt) + 1}`, missing: nxt.at - base, earnedAt: earned + nxt.bonus, extra: nxt.bonus } : undefined,
        progress: nxt ? Math.min(1, base / nxt.at) : 1,
      };
    }
  }
}

export const evaluateAll = (rules: RewardRule[], actuals: EarningActuals) => {
  const outcomes = rules.filter(r => r.active).map(r => evaluateRule(r, actuals));
  return { outcomes, total: outcomes.reduce((a, o) => a + o.earned, 0) };
};

/** Modelos prontos (referências das planilhas). A diretoria ajusta tudo depois. */
export const REWARD_TEMPLATES: Array<{ id: string; title: string; hint: string; make: () => Omit<RewardRule, 'id'> }> = [
  { id: 'sdr_scheduled_tiers', title: 'Agendamento por faixa (SDR)', hint: 'Quanto mais agenda, mais vale cada agendamento', make: () => ({ name: 'Agendamentos por faixa', kind: 'unit_tiers', metric: 'scheduled', venueId: null, active: true, config: { unitTiers: [{ from: 20, amount: 2 }, { from: 30, amount: 3 }, { from: 50, amount: 4.5 }], mode: 'all' } }) },
  { id: 'sdr_scheduled', title: 'Por agendamento (valor fixo)', hint: 'Valor fixo por agendamento feito', make: () => ({ name: 'Agendamentos', kind: 'per_unit', metric: 'scheduled', venueId: null, active: true, config: { amountPerUnit: 3 } }) },
  { id: 'contract_pct', title: '% do valor de cada contrato', hint: 'Ex.: 0,5% do valor de cada contrato fechado', make: () => ({ name: '% dos contratos fechados', kind: 'percent_tiers', metric: 'revenue', venueId: null, active: true, config: { tiers: [{ from: 0, to: null, rate: 0.005 }] } }) },
  { id: 'sdr_attendance', title: 'Por comparecimento (SDR)', hint: 'Valor fixo por visita/degustação realizada', make: () => ({ name: 'Comparecimentos', kind: 'per_unit', metric: 'attendances', venueId: null, active: true, config: { amountPerUnit: 30 } }) },
  { id: 'per_closing', title: 'Por contrato ganho', hint: 'Valor fixo por contrato fechado', make: () => ({ name: 'Contratos ganhos', kind: 'per_unit', metric: 'closings', venueId: null, active: true, config: { amountPerUnit: 100 } }) },
  { id: 'tiers_revenue', title: 'Faixas sobre faturamento (por negócio)', hint: 'Alíquota da faixa sobre o faturamento do negócio', make: () => ({ name: 'Comissão sobre faturamento', kind: 'percent_tiers', metric: 'revenue', venueId: null, active: true, config: { tiers: [{ from: 0, to: 100000, rate: 0.002 }, { from: 100000.01, to: 160000, rate: 0.004 }, { from: 160000.01, to: 280000, rate: 0.006 }, { from: 280000.01, to: null, rate: 0.01 }] } }) },
  { id: 'tiers_entries', title: 'Faixas sobre entradas (por negócio)', hint: 'Alíquota da faixa sobre sinal + entrada', make: () => ({ name: 'Comissão sobre entradas', kind: 'percent_tiers', metric: 'entries', venueId: null, active: true, config: { tiers: [{ from: 0, to: 40000, rate: 0.01 }, { from: 40000.01, to: 70000, rate: 0.015 }, { from: 70000.01, to: 120000, rate: 0.02 }, { from: 120000.01, to: null, rate: 0.03 }] } }) },
  { id: 'levels', title: 'Níveis (Aquecimento → Legend)', hint: 'Nível pelo faturamento do mês, cada um com alíquota', make: () => ({ name: 'Game de performance', kind: 'levels', metric: 'revenue', venueId: null, active: true, config: { levels: [
    { name: 'Aquecimento', from: 0, to: 250000, rate: 0 }, { name: 'Iniciante', from: 250000, to: 400000, rate: 0.003 }, { name: 'Pro', from: 400000, to: 600000, rate: 0.01 },
    { name: 'Master', from: 600000, to: 900000, rate: 0.012 }, { name: 'Legend', from: 900000, to: null, rate: 0.015 }] } }) },
  { id: 'trigger_entries', title: 'Bônus por gatilho', hint: 'Bônus fixo ao passar de cada valor', make: () => ({ name: 'Bônus de entradas', kind: 'trigger_bonus', metric: 'entries', venueId: null, active: true, config: { triggers: [{ at: 40000, bonus: 500 }, { at: 70000, bonus: 500 }, { at: 120000, bonus: 1000 }] } }) },
  { id: 'goal_bonus', title: 'Bônus ao bater a meta', hint: 'Valor fixo ao atingir o alvo', make: () => ({ name: 'Bônus da meta', kind: 'goal_bonus', metric: 'closings', venueId: null, active: true, config: { target: 5, bonus: 500 } }) },
  { id: 'upsell', title: 'Upsell (pós-venda)', hint: 'Percentual sobre o valor de upsell', make: () => ({ name: 'Comissão de upsell', kind: 'percent_tiers', metric: 'upsell_revenue', venueId: null, active: true, config: { tiers: [{ from: 0, to: null, rate: 0.05 }] } }) },
  { id: 'team', title: 'Resultado do grupo (gerente)', hint: '% sobre o faturamento dos negócios que ele gerencia', make: () => ({ name: 'Resultado do grupo', kind: 'percent_tiers', metric: 'team_revenue', venueId: null, active: true, config: { tiers: [{ from: 0, to: null, rate: 0.002 }] } }) },
];

/** Sugestão de modelos por cargo. */
export const suggestedTemplates = (jobRoles: string[], role: string): string[] => {
  const j = new Set(jobRoles);
  if (j.has('comercial:gerente') || role === 'gerencia' || jobRoles.some(r => r.startsWith('gerencia:'))) return ['team'];
  if (j.has('comercial:sdr') && !j.has('comercial:closer')) return ['sdr_scheduled_tiers', 'sdr_attendance'];
  if (j.has('comercial:closer')) return ['contract_pct', 'levels'];
  if (jobRoles.some(r => r.startsWith('pos_venda:')) || role === 'pos_venda') return ['upsell'];
  return [];
};
