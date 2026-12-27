// Contas da tela principal do Dashboard: os cinco números, meta do mês, filas de ação, funil, origens e ranking.
import type { Lead } from '../types/admin';
import type { DashboardBase } from '../hooks/useCommercialDashboardData';
import type { DashboardProposal } from '../services/proposalService';
import { overlapDays, periodDays, toISO } from '../services/goalPlanService';
import { inRange, type DateRange, type ResolvedPeriod, type PeriodSelection, endOfDay, pctDelta } from './dashboardPeriod';
import { wasAttended, wasScheduled } from './leadJourney';
import type { DrillFn, DrillItem, DrillResult } from './dashboardDrill';
import { bySegment } from './segment';
import type { CohortRow } from './dashboardViews';

const DAY = 86_400_000;
const money = (v: number) => v.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL', maximumFractionDigits: 0 });
const addDays = (d: Date, n: number) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);
const ageText = (ms: number) => {
  const h = Math.floor(ms / 3_600_000);
  if (h < 1) return `${Math.max(1, Math.round(ms / 60_000))} min`;
  return h < 48 ? `${h} h` : `${Math.round(h / 24)} dias`;
};

/** Taxa que também existe como número inteiro: a pessoa escolhe qual dos dois fica em destaque. */
export interface KpiRate { count: number; total: number; countPrev: number; countPct: number | null; countSpark: number[]; countLabel: string; rateLabel: string }
export interface TodayKpi {
  rate?: KpiRate; spark: number[]; id: string; label: string; value: number | null; previous: number | null; pct: number | null; money?: number; previousMoney?: number }
export interface GoalRow { id: string; label: string; done: number; target: number; pct: number; expected: number; perDay: number; money: boolean; drill: string }
export interface Queue { id: string; label: string; count: number; value?: number }
export interface FunnelRow { id: string; label: string; count: number; passRate: number | null; worst: boolean; action: string }
export interface OriginRow { source: string; leads: number; scheduled: number; sales: number; conversion: number; revenue: number }
export interface DayPoint { label: string; leads: number; booked: number; sales: number }
export interface PacePoint { day: string; atual: number | null; anterior: number | null; meta: number | null }
export interface AlertItem { id: string; kind: 'noshow' | 'quote' | 'waiting' | 'stalled'; leadId?: string; title: string; detail: string; action: string }
export interface RankRow { isAgent?: boolean; goalDone: number; goalTarget: number; goalMoney: boolean; trend: number | null; id: string; name: string; avatarUrl?: string; booked: number; attended: number; sales: number; revenue: number; responseMinutes: number | null; goalPct: number | null }

export interface TodayData {
  comparedLabel: string;
  dailyAverage: boolean;
  kpis: TodayKpi[];
  /** Números extras que a pessoa pode escolher no lugar dos cinco padrão. */
  extraKpis: TodayKpi[];
  work: { messages: number; conversations: number; responseMinutes: number | null; replyMinutes: number | null };
  agentBooked: number;
  goals: GoalRow[];
  queues: Queue[];
  funnel: FunnelRow[];
  funnelUsesLast30: boolean;
  origins: OriginRow[];
  ranking: RankRow[];
  daily: DayPoint[];
  pace: { points: PacePoint[]; target: number; current: number; previousSameDay: number };
  hours: { hour: string; leads: number }[];
  heat: { days: string[]; hours: string[]; cells: number[][] };
  alerts: AlertItem[];
  drill: DrillFn;
  rows: CohortRow[];
  personGoals: Record<string, GoalRow[]>;
  proposals: DashboardProposal[];
  journey: JourneyPoint[];
  callStats: CallStats;
}

/** Ligação feita pelo F5 (tabela lead_calls), só o que o painel precisa. */
export interface DashCall { id: string; leadId: string | null; collaboratorId: string | null; venueId: string | null; direction: 'in' | 'out'; status: string; startedAt: string; durationSeconds: number }
export interface CallRow { id: string; count: number; answered: number; seconds: number }
export interface CallStats {
  made: number; received: number; answered: number; total: number; seconds: number; avgSeconds: number; unanswered: number;
  byPerson: CallRow[]; byFunnel: CallRow[];
}
export interface JourneyPoint { id: string; label: string; count: number; avgMs: number | null }

export interface TodayInput {
  base: DashboardBase;
  resolved: ResolvedPeriod;
  selection: PeriodSelection;
  proposals: DashboardProposal[];
  sellerId: string;
  source: string;
  funnelId?: string;
  calls?: DashCall[];
}

export function buildToday({ base, resolved, selection, proposals, sellerId, source, funnelId, calls = [] }: TodayInput): TodayData {
  // meta é da unidade ou da pessoa: com filtro de origem ou de funil ela não se aplica
  const noGoals = Boolean(source || funnelId);
  const { events, sales, leads, isClosed, isLost, leadItem, saleItem, eventItem } = base;
  const now = new Date();
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const current = resolved.current;
  // dia escolhido em "Hoje" (as setas mudam o dia); as metas continuam olhando o mês real
  const refDay = selection.preset === 'today' ? current.start : today;

  // Em "Hoje", o comparado é a média diária dos 30 dias anteriores: mostra se o time está acima do próprio normal
  const daily = selection.preset === 'today' && selection.compareMode === 'auto';
  const previous: DateRange = daily ? { start: addDays(refDay, -30), end: endOfDay(addDays(refDay, -1)) } : resolved.compared;
  const div = daily ? 30 : 1;
  const comparedLabel = daily ? 'média diária dos últimos 30 dias' : resolved.comparedLabel;

  const leadById = new Map(leads.map(l => [l.id, l]));
  const commercial = (l: Lead) => !l.funnelId || base.commercialFunnelIds.has(l.funnelId);
  const commercialLeads = leads.filter(commercial);
  const myProposals = proposals.filter(p => base.venueIds.includes(p.venueId)
    && (!sellerId || p.closerId === sellerId || p.sdrId === sellerId) && (!noGoals || leadById.has(p.leadId)));

  /* ───── Cinco números ───── */
  const newLeads = (r: DateRange) => commercialLeads.filter(l => inRange(l.createdAt, r));
  const booked = (r: DateRange) => events.filter(e => e.booked && inRange(e.createdAt, r));
  const finished = (r: DateRange) => events.filter(e => (e.done || e.status === 'no_show') && inRange(e.date, r));
  const quotes = (r: DateRange) => myProposals.filter(p => inRange(p.createdAt, r));
  const sold = (r: DateRange) => sales.filter(x => inRange(x.day, r));
  const sum = <T,>(list: T[], pick: (x: T) => number) => list.reduce((a, x) => a + pick(x), 0);
  const attendance = (r: DateRange) => { const f = finished(r); return f.length ? (f.filter(e => e.done).length / f.length) * 100 : null; };
  const counted = (id: string, label: string, cur: number, prev: number): TodayKpi => ({ id, label, value: cur, previous: prev / div, pct: pctDelta(cur, prev / div), spark: [] });
  const attendedCount = (r: DateRange) => finished(r).filter(e => e.done).length;
  const rates: { k: TodayKpi; cnt: (r: DateRange) => number; tot: (r: DateRange) => number }[] = [];
  const rk = (id: string, rateLabel: string, countLabel: string, cnt: (r: DateRange) => number, tot: (r: DateRange) => number): TodayKpi => {
    const rate = (r: DateRange) => (tot(r) ? (cnt(r) / tot(r)) * 100 : null);
    const c = rate(current); const pv = rate(previous);
    const k: TodayKpi = {
      spark: [], id, label: rateLabel, value: c, previous: pv, pct: c !== null && pv !== null ? pctDelta(c, pv) : null,
      rate: { count: cnt(current), total: tot(current), countPrev: cnt(previous) / div, countPct: pctDelta(cnt(current), cnt(previous) / div), countSpark: [], countLabel, rateLabel },
    };
    rates.push({ k, cnt, tot });
    return k;
  };
  const kpis: TodayKpi[] = [
    counted('leads', 'Leads novos', newLeads(current).length, newLeads(previous).length),
    counted('booked', 'Agendamentos marcados', booked(current).length, booked(previous).length),
    rk('attendance', 'Comparecimento', 'Compareceram', attendedCount, r => finished(r).length),
    { ...counted('quotes', 'Orçamentos enviados', quotes(current).length, quotes(previous).length), money: sum(quotes(current), p => p.total), previousMoney: sum(quotes(previous), p => p.total) / div },
    { ...counted('sales', 'Vendas fechadas', sold(current).length, sold(previous).length), money: sum(sold(current), x => x.total), previousMoney: sum(sold(previous), x => x.total) / div },
  ];
  const dayRange = (d: Date): DateRange => ({ start: d, end: endOfDay(d) });
  const dayLabel = (d: Date) => d.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' });
  // últimos 14 dias de cada número, para o mini gráfico do cartão
  const last14 = Array.from({ length: 14 }, (_, i) => dayRange(addDays(refDay, i - 13)));
  const sparks: Record<string, number[]> = {
    leads: last14.map(r => newLeads(r).length), booked: last14.map(r => booked(r).length), attendance: last14.map(r => attendance(r) ?? 0),
    quotes: last14.map(r => quotes(r).length), sales: last14.map(r => sold(r).length),
  };
  kpis.forEach(k => { if (sparks[k.id]) k.spark = sparks[k.id]; });
  rates.forEach(({ k, cnt, tot }) => { k.spark = last14.map(r => (tot(r) ? (cnt(r) / tot(r)) * 100 : 0)); k.rate!.countSpark = last14.map(cnt); });
  const rev = (r: DateRange) => sum(sold(r), x => x.total);
  const ticket = (r: DateRange) => { const n = sold(r).length; return n ? rev(r) / n : null; };
  const noShow = (r: DateRange) => finished(r).filter(e => !e.done).length;
  const ratio = (id: string, label: string, f: (r: DateRange) => number | null, avgPrev: boolean): TodayKpi => {
    const c = f(current); const pv = f(previous);
    return { id, label, value: c, previous: pv, pct: c !== null && pv !== null ? pctDelta(c, avgPrev ? pv / div : pv) : null, spark: last14.map(r => f(r) ?? 0) };
  };
  // Ligações do F5: respeitam a unidade, o vendedor e o funil escolhidos
  const funnelSet = funnelId ? new Set(funnelId.split(',')) : null;
  // ligação que deu erro (linha não conectou) não conta como ligação nos números
  const myCalls = calls.filter(c => c.status !== 'failed' && (!c.venueId || base.venueIds.includes(c.venueId))
    && (!sellerId || c.collaboratorId === sellerId)
    && (!funnelSet || (c.leadId && funnelSet.has(leadById.get(c.leadId)?.funnelId || ''))));
  const callsIn = (r: DateRange) => myCalls.filter(c => inRange(c.startedAt, r));
  const callAnswered = (r: DateRange) => callsIn(r).filter(c => c.status === 'ended');
  const callMinutes = (r: DateRange) => Math.round(sum(callAnswered(r), c => c.durationSeconds) / 60);
  const extraKpis: TodayKpi[] = [
    { ...counted('calls', 'Ligações', callsIn(current).length, callsIn(previous).length), spark: last14.map(r => callsIn(r).length) },
    { ...counted('callMinutes', 'Minutos de ligação', callMinutes(current), callMinutes(previous)), spark: last14.map(r => callMinutes(r)) },
    rk('callAnswerRate', 'Ligações atendidas', 'Atendidas', r => callAnswered(r).length, r => callsIn(r).length),
    { ...counted('attended', 'Compareceram', attendedCount(current), attendedCount(previous)), spark: last14.map(r => attendedCount(r)) },
    { ...counted('noshow', 'Faltas', noShow(current), noShow(previous)), spark: last14.map(r => noShow(r)) },
    { ...counted('revenue', 'Faturamento', rev(current), rev(previous)), spark: last14.map(r => rev(r)) },
    ratio('ticket', 'Ticket médio', ticket, false),
    rk('conversion', 'Taxa de conversão', 'Vendas', r => sold(r).length, r => newLeads(r).length),
    rk('bookrate', 'Taxa de agendamento', 'Agendamentos', r => booked(r).length, r => newLeads(r).length),
    rk('closing', 'Taxa de fechamento', 'Vendas', r => sold(r).length, r => quotes(r).length),
  ];
  const cur = callsIn(current);
  const done = cur.filter(c => c.status === 'ended');
  const rowsBy = (key: (c: DashCall) => string | null): CallRow[] => {
    const m = new Map<string, CallRow>();
    cur.forEach(c => { const k = key(c); if (!k) return; const r = m.get(k) || { id: k, count: 0, answered: 0, seconds: 0 }; r.count += 1; if (c.status === 'ended') { r.answered += 1; r.seconds += c.durationSeconds; } m.set(k, r); });
    return [...m.values()].sort((a, b) => b.count - a.count);
  };
  const callStats: CallStats = {
    made: cur.filter(c => c.direction === 'out').length, received: cur.filter(c => c.direction === 'in').length, total: cur.length,
    answered: done.length, unanswered: cur.length - done.length, seconds: sum(done, c => c.durationSeconds),
    avgSeconds: done.length ? Math.round(sum(done, c => c.durationSeconds) / done.length) : 0,
    byPerson: rowsBy(c => c.collaboratorId), byFunnel: rowsBy(c => (c.leadId ? leadById.get(c.leadId)?.funnelId || null : null)),
  };
  // movimento por dia: o período escolhido quando dá para ler (7 a 62 dias); senão os últimos 30
  const span = Math.round((current.end.getTime() - current.start.getTime()) / DAY);
  const chartStart = span >= 7 && span <= 62 ? current.start : addDays(refDay, -29);
  const chartDays = span >= 7 && span <= 62 ? span : 30;
  const daily_: DayPoint[] = Array.from({ length: chartDays }, (_, i) => addDays(chartStart, i)).filter(d => d <= today)
    .map(d => ({ label: dayLabel(d), leads: newLeads(dayRange(d)).length, booked: booked(dayRange(d)).length, sales: sold(dayRange(d)).length }));
  const agentBooked = booked(current).filter(e => e.bookedById && base.agentIds.has(e.bookedById)).length;

  /* ───── Meta do mês (independe do período escolhido) ───── */
  const y = now.getFullYear();
  const m = now.getMonth() + 1;
  const month: DateRange = { start: new Date(y, m - 1, 1), end: endOfDay(new Date(y, m, 0)) };
  const untilYesterday: DateRange = { start: month.start, end: endOfDay(addDays(today, -1)) };
  const daysInMonth = month.end.getDate();
  const daysLeft = daysInMonth - today.getDate() + 1;
  const expected = (today.getDate() / daysInMonth) * 100;

  // id do crédito do agendamento: agente de IA que marcou leva; senão o SDR gravado
  const creditOf = (e: (typeof events)[number]) => (e.bookedById && base.agentIds.has(e.bookedById) ? e.bookedById : e.sdrId);
  const doneEvents = events.filter(e => e.done);

  type Metric = 'closings' | 'revenue' | 'appointments';
  // meta de um mês (o atual, por padrão): o gráfico de evolução pede também os meses do período escolhido
  const boundsOf = (yy: number, mm: number) => ({ start: toISO(new Date(yy, mm - 1, 1)), end: toISO(new Date(yy, mm, 0)) });
  const venueTarget = (metric: Metric, yy = y, mm = m): number => base.venueIds.reduce((total, vid) => {
    const b = boundsOf(yy, mm);
    const mine = base.goalPeriods.filter(p => p.venueId === vid && overlapDays(p, b.start, b.end) > 0);
    const field = metric === 'closings' ? 'closingsTarget' : metric === 'revenue' ? 'revenueTarget' : 'appointmentsTarget';
    if (mine.length) return total + mine.reduce((a, p) => a + p[field] * (overlapDays(p, b.start, b.end) / periodDays(p)), 0);
    const legacy = base.venueGoals.find(g => g.venueId === vid && g.year === yy && g.month === mm && g.period === 'monthly');
    if (!legacy) return total;
    return total + (metric === 'closings' ? legacy.salesTarget : metric === 'revenue' ? legacy.revenueTarget : legacy.appointmentsTarget || 0);
  }, 0);

  const personTarget = (id: string, metric: Metric, yy = y, mm = m): number => {
    const b = boundsOf(yy, mm);
    const plan = base.collabGoals.filter(g => g.collaboratorId === id && g.metric === metric && base.venueIds.includes(g.venueId))
      .reduce((a, g) => { const p = base.goalPeriods.find(x => x.id === g.periodId); return p && overlapDays(p, b.start, b.end) > 0 ? a + g.targetValue * (overlapDays(p, b.start, b.end) / periodDays(p)) : a; }, 0);
    if (plan > 0) return plan;
    const g = base.people.find(x => x.id === id)?.goals;
    if (!g) return 0;
    const raw = metric === 'revenue' ? g.revenueTarget : metric === 'closings' ? g.closingsTarget : g.leadsTarget;
    return (raw || 0) * (g.cycle === 'weekly' ? new Date(yy, mm, 0).getDate() / 7 : 1);
  };

  const personDone = (id: string, metric: Metric, r: DateRange): number => {
    if (metric === 'appointments') return doneEvents.filter(e => creditOf(e) === id && inRange(e.date, r)).length;
    const mine = sold(r).filter(x => x.closerId === id);
    return metric === 'closings' ? mine.length : sum(mine, x => x.total);
  };

  const teamDone = (metric: Metric, r: DateRange): number => metric === 'appointments'
    ? doneEvents.filter(e => inRange(e.date, r)).length
    : metric === 'closings' ? sold(r).length : sum(sold(r), x => x.total);

  const metrics: { id: Metric; label: string; money: boolean; drill: string }[] = [
    { id: 'closings', label: 'Vendas', money: false, drill: 'd|month|closings' },
    { id: 'revenue', label: 'Faturamento', money: true, drill: 'd|month|closings' },
    { id: 'appointments', label: 'Agendamentos realizados', money: false, drill: 'd|month|appointments' },
  ];
  // Com filtro de origem não há meta: ela é da unidade ou da pessoa
  const goals: GoalRow[] = noGoals ? [] : metrics.flatMap(mt => {
    const target = sellerId ? personTarget(sellerId, mt.id) : venueTarget(mt.id);
    if (target <= 0) return [];
    const done = sellerId ? personDone(sellerId, mt.id, month) : teamDone(mt.id, month);
    const before = today.getDate() === 1 ? 0 : sellerId ? personDone(sellerId, mt.id, untilYesterday) : teamDone(mt.id, untilYesterday);
    return [{ id: mt.id, label: mt.label, money: mt.money, drill: mt.drill, done, target, pct: (done / target) * 100, expected, perDay: Math.max(0, target - before) / daysLeft }];
  });

  /* ───── Fazer agora ───── */
  const open = commercialLeads.filter(l => !isClosed(l) && !isLost(l) && !l.isClient);
  const lastTouch = (l: Lead) => new Date(l.lastInteractionAt || l.updatedAt || l.createdAt).getTime();
  const waitingSince = (l: Lead) => l.awaitingReplySince ? new Date(l.awaitingReplySince).getTime()
    : l.lastMessageDirection === 'incoming' ? lastTouch(l) : 0;
  // pendências "em aberto agora" só fazem sentido no dia de hoje; em outro dia vale o próprio dia
  const allPending = selection.preset === 'today' && !selection.dayOffset;
  const inPeriod = (t: number) => t >= current.start.getTime() && t <= current.end.getTime();
  const waiting = open.filter(l => { const t = waitingSince(l); return t > 0 && (allPending ? now.getTime() - t < 30 * DAY : inPeriod(t)); })
    .sort((a, b) => waitingSince(a) - waitingSince(b));
  const noShows = events.filter(e => e.status === 'no_show' && inRange(e.date, allPending ? { start: addDays(today, -30), end: endOfDay(today) } : current))
    .filter(e => {
      const lead = leadById.get(e.leadId);
      return lead && !isClosed(lead) && !isLost(lead)
        && !events.some(o => o !== e && o.leadId === e.leadId && !/cancel/i.test(o.status) && String(o.date) > String(e.date));
    });
  const todayIso = toISO(today);
  const stale = myProposals.filter(p => {
    const lead = leadById.get(p.leadId);
    if (lead && (isClosed(lead) || isLost(lead))) return false;
    if (!allPending && !inRange(p.updatedAt, current)) return false;
    if (p.status === 'expired') return true;
    return p.status === 'active' && ((p.validUntil && p.validUntil < todayIso) || now.getTime() - new Date(p.updatedAt).getTime() > 3 * DAY);
  });
  // parados há mais de 7 dias (até 90: antes disso é base fria, não negócio em andamento)
  const stalled = open.filter(l => { const age = now.getTime() - lastTouch(l); return age > 7 * DAY && (allPending ? age < 90 * DAY : inPeriod(lastTouch(l))); })
    .sort((a, b) => Number(b.dealValue || 0) - Number(a.dealValue || 0) || lastTouch(b) - lastTouch(a));
  const queues: Queue[] = [
    { id: 'waiting', label: 'Leads sem resposta', count: waiting.length },
    { id: 'noshow', label: 'Faltas sem remarcação', count: noShows.length },
    { id: 'quotes', label: 'Orçamentos vencidos ou parados há mais de 3 dias', count: stale.length, value: sum(stale, p => p.total) },
    { id: 'stalled', label: 'Negócios parados há mais de 7 dias', count: stalled.length, value: sum(stalled, l => Number(l.dealValue || 0)) },
  ];

  /* ───── Funil e origens (leads que entraram no período; em "Hoje", nos últimos 30 dias) ───── */
  const funnelUsesLast30 = selection.preset === 'today';
  const cohortRange: DateRange = funnelUsesLast30 ? { start: addDays(refDay, -29), end: endOfDay(refDay) } : current;
  const cohort = newLeads(cohortRange);
  const byLead = <T extends { leadId: string }>(list: T[]) => new Set(list.map(x => x.leadId));
  const eventLeads = byLead(events.filter(e => e.booked || e.done));
  const doneLeads = byLead(doneEvents);
  const quoteLeads = byLead(myProposals);
  const salesByLead = new Map<string, number>();
  sales.forEach(x => { if (x.leadId) salesByLead.set(x.leadId, (salesByLead.get(x.leadId) || 0) + x.total); });
  const won = (l: Lead) => isClosed(l) || salesByLead.has(l.id);
  const attended = (l: Lead) => won(l) || doneLeads.has(l.id) || wasAttended(l);
  const scheduled = (l: Lead) => attended(l) || eventLeads.has(l.id) || wasScheduled(l);
  const quoted = (l: Lead) => won(l) || (attended(l) && quoteLeads.has(l.id));

  // Padrão de venda, igual para qualquer funil: entra, agenda, comparece, recebe orçamento e compra
  const steps: { id: string; label: string; test: (l: Lead) => boolean; action: string }[] = [
    { id: 'lead', label: 'Lead', test: () => true, action: '' },
    { id: 'scheduled', label: 'Agendou', test: scheduled, action: 'O lead entra e não agenda: responder mais rápido e revisar o convite.' },
    { id: 'attended', label: 'Compareceu', test: attended, action: 'Marca e não vem: confirmar na véspera e remarcar as faltas.' },
    { id: 'quote', label: 'Orçamento', test: quoted, action: 'Vem e sai sem orçamento: enviar a proposta no mesmo dia.' },
    { id: 'sale', label: 'Comprou', test: won, action: 'Orçamento não vira compra: retomar as propostas e revisar as condições.' },
  ];
  const stepLeads = new Map(steps.map(s => [s.id, cohort.filter(s.test)]));
  const funnel: FunnelRow[] = steps.map((s, i) => {
    const count = stepLeads.get(s.id)!.length;
    const prev = i ? stepLeads.get(steps[i - 1].id)!.length : 0;
    return { id: s.id, label: s.label, count, passRate: i && prev ? (count / prev) * 100 : null, worst: false, action: s.action };
  });
  // maior perda: menor passagem entre os degraus com volume suficiente para significar algo
  const worst = funnel.filter((f, i) => i > 0 && funnel[i - 1].count >= 5 && f.passRate !== null)
    .sort((a, b) => a.passRate! - b.passRate!)[0];
  if (worst) worst.worst = true;

  const originMap = new Map<string, OriginRow>();
  cohort.forEach(l => {
    const key = String(l.source || 'nao_informada');
    const row = originMap.get(key) || { source: key, leads: 0, scheduled: 0, sales: 0, conversion: 0, revenue: 0 };
    row.leads += 1;
    if (scheduled(l)) row.scheduled += 1;
    if (won(l)) { row.sales += 1; row.revenue += salesByLead.get(l.id) || 0; }
    originMap.set(key, row);
  });
  const origins = [...originMap.values()].map(r => ({ ...r, conversion: (r.sales / r.leads) * 100 }))
    .sort((a, b) => b.leads - a.leads).slice(0, 8);

  /* ───── Ranking do time (SDR e Closer) ───── */
  // os agentes de IA entram no ranking junto do time (sem meta)
  const contenders = [...base.people, ...base.sdrRows.filter(r => r.isAgent && !base.people.some(p => p.id === r.id))
    .map(r => ({ id: r.id, name: r.name, avatarUrl: r.avatarUrl, avgResponseMinutes: null as number | null, isAgent: true }))];
  const ranking: RankRow[] = contenders.filter(p => !sellerId || p.id === sellerId).map(p => {
    const sdr = base.sdrRows.find(r => r.id === p.id);
    const mine = sold(current).filter(x => x.closerId === p.id);
    // % da meta do mês: faturamento, senão vendas, senão agendamentos
    const metric = noGoals ? undefined : (['revenue', 'closings', 'appointments'] as const).find(k => personTarget(p.id, k) > 0);
    return {
      id: p.id, name: p.name, avatarUrl: p.avatarUrl, isAgent: base.agentIds.has(p.id), booked: sdr?.booked ?? 0, attended: sdr?.attendedDone ?? 0,
      sales: mine.length, revenue: sum(mine, x => x.total), responseMinutes: p.avgResponseMinutes,
      goalPct: metric ? (personDone(p.id, metric, month) / personTarget(p.id, metric)) * 100 : null,
      goalDone: metric ? personDone(p.id, metric, month) : 0, goalTarget: metric ? personTarget(p.id, metric) : 0, goalMoney: metric === 'revenue',
      // evolução: faturamento de quem fecha, agendamentos de quem marca, contra o período comparado
      trend: mine.length || sold(previous).some(x => x.closerId === p.id)
        ? pctDelta(sum(mine, x => x.total), sum(sold(previous).filter(x => x.closerId === p.id), x => x.total) / div)
        : pctDelta(sdr?.booked ?? 0, (sdr?.bookedPrev ?? 0)),
    };
  }).sort((a, b) => b.revenue - a.revenue || b.sales - a.sales || b.booked - a.booked);

  /* ───── Metas individuais do mês, uma linha por indicador que a pessoa tem ───── */
  const personGoals: Record<string, GoalRow[]> = Object.fromEntries((noGoals ? [] : base.people).map(p => [p.id, metrics.flatMap(mt => {
    const target = personTarget(p.id, mt.id);
    if (target <= 0) return [];
    const done = personDone(p.id, mt.id, month);
    const before = today.getDate() === 1 ? 0 : personDone(p.id, mt.id, untilYesterday);
    return [{ id: mt.id, label: mt.label, money: mt.money, drill: `d|person|${p.id}`, done, target, pct: (done / target) * 100, expected, perDay: Math.max(0, target - before) / daysLeft }];
  })]));

  /* ───── Jornada média geral: quanto tempo entre um passo e o seguinte ───── */
  const DAY_OF = (v?: string) => (v ? new Date(v.length === 10 ? `${v}T12:00:00` : v).getTime() : NaN);
  const earliest = (list: number[]) => list.filter(Number.isFinite).sort((a, b) => a - b)[0];
  const stepTime = (l: Lead): (number | undefined)[] => {
    const own = events.filter(e => e.leadId === l.id);
    return [
      DAY_OF(l.createdAt),
      earliest(own.filter(e => e.booked).map(e => DAY_OF(e.createdAt))),
      earliest(own.filter(e => e.done).map(e => DAY_OF(e.date))),
      earliest(myProposals.filter(q => q.leadId === l.id).map(q => DAY_OF(q.createdAt))),
      earliest(sales.filter(x => x.leadId === l.id).map(x => DAY_OF(x.day))),
    ];
  };
  const times = cohort.map(stepTime);
  const journey: JourneyPoint[] = funnel.map((f, i) => {
    const gaps = i ? times.flatMap(t => (t[i] !== undefined && t[i - 1] !== undefined ? [Math.max(0, t[i]! - t[i - 1]!)] : [])) : [];
    return { id: f.id, label: f.label, count: f.count, avgMs: gaps.length ? gaps.reduce((a, b) => a + b, 0) / gaps.length : null };
  });

  /* ───── Faturamento acumulado no período escolhido, contra o período comparado e o ritmo da meta ───── */
  // em "Hoje" um dia só não desenha evolução: mostra o mês até aqui
  const paceRange: DateRange = selection.preset === 'today' ? { start: month.start, end: month.end } : current;
  const paceBefore: DateRange = selection.preset === 'today' ? { start: new Date(y, m - 2, 1), end: endOfDay(new Date(y, m - 1, 0)) } : resolved.compared;
  const dayCount = (r: DateRange) => Math.max(1, Math.round((new Date(r.end.getFullYear(), r.end.getMonth(), r.end.getDate()).getTime() - new Date(r.start.getFullYear(), r.start.getMonth(), r.start.getDate()).getTime()) / DAY) + 1);
  const paceDays = Math.min(400, dayCount(paceRange));
  const beforeDays = dayCount(paceBefore);
  const targetCache = new Map<string, number>();
  const dayTarget = (d: Date) => {
    const yy = d.getFullYear();
    const mm = d.getMonth() + 1;
    const key = `${yy}-${mm}`;
    if (!targetCache.has(key)) targetCache.set(key, noGoals ? 0 : (sellerId ? personTarget(sellerId, 'revenue', yy, mm) : venueTarget('revenue', yy, mm)) / new Date(yy, mm, 0).getDate());
    return targetCache.get(key)!;
  };
  let acc = 0;
  let accPrev = 0;
  let accTarget = 0;
  let lastReal = 0;
  let lastPrev = 0;
  const points: PacePoint[] = Array.from({ length: paceDays }, (_, i) => {
    const d = addDays(paceRange.start, i);
    acc += sum(sold(dayRange(d)), x => x.total);
    if (i < beforeDays) accPrev += sum(sold(dayRange(addDays(paceBefore.start, i))), x => x.total);
    accTarget += dayTarget(d);
    const past = d <= today;
    if (past) { lastReal = acc; lastPrev = accPrev; }
    return { day: dayLabel(d), atual: past ? acc : null, anterior: i < beforeDays ? accPrev : null, meta: accTarget ? accTarget : null };
  });
  const pace = { points, target: accTarget, current: lastReal, previousSameDay: lastPrev };

  /* ───── Quando os leads chegam (hora e dia da semana) ───── */
  const HOURS = Array.from({ length: 24 }, (_, i) => i); // madrugada aparece na madrugada
  const slot = (iso: string) => new Date(iso).getHours();
  const cells = Array.from({ length: 7 }, () => HOURS.map(() => 0));
  cohort.forEach(l => { cells[(new Date(l.createdAt).getDay() + 6) % 7][slot(l.createdAt)] += 1; });
  const hours = HOURS.map((h, i) => ({ hour: `${String(h).padStart(2, '0')}h`, leads: cells.reduce((a, row) => a + row[i], 0) }));
  const heat = { days: ['Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb', 'Dom'], hours: hours.map(h => h.hour), cells };

  /* ───── Alertas: os primeiros casos de cada fila, já com a ação ───── */
  const nameFor = (l: Lead) => base.leadLabel(l);
  const alerts: AlertItem[] = [
    ...noShows.slice(0, 3).map((e): AlertItem => { const l = leadById.get(e.leadId)!; return { id: `n${e.leadId}${e.date}`, kind: 'noshow', leadId: l.id, title: 'Faltou e não remarcou', detail: `${nameFor(l)} · ${String(e.date).slice(8, 10)}/${String(e.date).slice(5, 7)}`, action: 'Reagendar' }; }),
    ...stale.slice(0, 3).map((p): AlertItem => { const l = leadById.get(p.leadId); return { id: `q${p.id}`, kind: 'quote', leadId: l?.id, title: 'Orçamento parado', detail: `${l ? nameFor(l) : p.title} · ${money(p.total)} · há ${ageText(now.getTime() - new Date(p.updatedAt).getTime())}`, action: 'Cobrar' }; }),
    ...waiting.slice(0, 4).map((l): AlertItem => ({ id: `w${l.id}`, kind: 'waiting', leadId: l.id, title: 'Cliente esperando resposta', detail: `${nameFor(l)} · há ${ageText(now.getTime() - waitingSince(l))}`, action: 'Chamar' })),
    ...stalled.slice(0, 2).map((l): AlertItem => ({ id: `s${l.id}`, kind: 'stalled', leadId: l.id, title: 'Negócio parado', detail: `${nameFor(l)}${l.dealValue ? ` · ${money(Number(l.dealValue))}` : ''} · há ${ageText(now.getTime() - lastTouch(l))}`, action: 'Retomar' })),
  ];

  /* ───── Listas que abrem no clique ───── */
  const mk = (title: string, items: DrillItem[], extra: Partial<DrillResult> = {}): DrillResult => ({ title, items, ...extra });
  const quoteItem = (p: DashboardProposal): DrillItem => {
    const l = leadById.get(p.leadId);
    return { id: p.id, leadId: l?.id, name: l ? base.leadLabel(l) : p.title, detail: p.status === 'expired' || (p.validUntil && p.validUntil < todayIso && p.status === 'active') ? 'Vencido' : p.status === 'converted' ? 'Virou contrato' : p.status === 'lost' ? 'Perdido' : 'Em aberto', when: p.createdAt, who: base.nameOf(p.closerId || p.sdrId, '') || undefined, value: p.total };
  };
  const drill: DrillFn = (key) => {
    const [, kind, arg] = key.split('|');
    switch (kind) {
      case 'leads': return mk('Leads novos no período', newLeads(current).map(l => leadItem(l)));
      case 'booked': return mk(bySegment('Visitas e degustações marcadas no período', 'Reuniões e visitas marcadas no período'), booked(current).map(e => ({ ...eventItem(e), when: e.createdAt })));
      case 'attendance': return mk('Realizados e faltas do período', finished(current).map(e => { const it = eventItem(e); return { ...it, detail: `${it.detail} · ${e.done ? 'compareceu' : 'não compareceu'}` }; }));
      case 'quotes': return mk('Orçamentos enviados no período', quotes(current).map(quoteItem), { sumValue: true });
      case 'sales': return mk('Vendas fechadas no período', sold(current).map(saleItem), { sumValue: true });
      case 'month': {
        if (arg === 'appointments') return mk('Agendamentos realizados no mês', doneEvents.filter(e => inRange(e.date, month) && (!sellerId || creditOf(e) === sellerId)).map(eventItem));
        return mk('Vendas do mês', sold(month).filter(x => !sellerId || x.closerId === sellerId).map(saleItem), { sumValue: true });
      }
      case 'queue': {
        if (arg === 'waiting') return mk('Leads sem resposta', waiting.map(l => leadItem(l, { detail: `esperando há ${ageText(now.getTime() - waitingSince(l))}`, hideWhen: true })), { note: allPending ? 'Mais antigo primeiro. Últimos 30 dias.' : 'Mais antigo primeiro. Do período escolhido.' });
        if (arg === 'noshow') return mk('Faltas sem remarcação', noShows.map(eventItem), { note: allPending ? 'Faltas dos últimos 30 dias sem novo horário.' : 'Faltas do período sem novo horário.' });
        if (arg === 'quotes') return mk('Orçamentos para retomar', stale.map(quoteItem), { sumValue: true });
        return mk('Negócios parados há mais de 7 dias', stalled.map(l => leadItem(l, { detail: `sem contato há ${ageText(now.getTime() - lastTouch(l))}`, value: l.dealValue ? Number(l.dealValue) : undefined, hideWhen: true })), { note: `${allPending ? 'Parados entre 7 e 90 dias' : 'Último contato no período, há mais de 7 dias'}. Total: ${money(sum(stalled, l => Number(l.dealValue || 0)))}.` });
      }
      case 'calls': {
        const [mode, id] = (arg || 'all').split(':');
        const pick = cur.filter(c => mode === 'made' ? c.direction === 'out' : mode === 'received' ? c.direction === 'in' : mode === 'answered' ? c.status === 'ended'
          : mode === 'person' ? c.collaboratorId === id : mode === 'funnel' ? (c.leadId ? leadById.get(c.leadId)?.funnelId === id : false) : true);
        const titleOf = (c: DashCall) => c.status === 'ended' ? (c.direction === 'out' ? 'Ligação realizada' : 'Ligação recebida') : c.status === 'failed' ? 'Não conectou' : c.direction === 'out' ? 'Ligação não atendida' : 'Ligação perdida';
        const label = mode === 'made' ? 'Ligações feitas' : mode === 'received' ? 'Ligações recebidas' : mode === 'answered' ? 'Ligações atendidas' : 'Ligações do período';
        return mk(label, pick.map(c => {
          const l = c.leadId ? leadById.get(c.leadId) : undefined;
          const mm = c.status === 'ended' ? ` · ${String(Math.floor(c.durationSeconds / 60)).padStart(2, '0')}:${String(c.durationSeconds % 60).padStart(2, '0')}` : '';
          return { id: c.id, leadId: l?.id, name: l ? base.leadLabel(l) : 'Contato sem ficha', detail: titleOf(c) + mm, when: c.startedAt, who: base.nameOf(c.collaboratorId || undefined, '') || undefined };
        }));
      }
      case 'funnel': return mk(`Funil: ${steps.find(s => s.id === arg)?.label || ''}`, (stepLeads.get(arg) || []).map(l => leadItem(l)));
      case 'origin': return mk(`Leads da origem ${arg}`, cohort.filter(l => String(l.source || 'nao_informada') === arg).map(l => leadItem(l)));
      case 'person': return mk(`Vendas de ${base.nameOf(arg)}`, sold(current).filter(x => x.closerId === arg).map(saleItem), { sumValue: true });
      default: return null;
    }
  };

  const rows: CohortRow[] = cohort.map(l => ({ lead: l, scheduled: scheduled(l), attended: attended(l), quoted: quoted(l), won: won(l), revenue: salesByLead.get(l.id) || 0 }));

  return {
    personGoals, proposals: myProposals, journey, rows, daily: daily_, pace, hours, heat, alerts, comparedLabel, dailyAverage: daily, kpis, extraKpis, callStats, agentBooked, goals, queues, funnel, funnelUsesLast30, origins, ranking, drill,
    work: { messages: base.activity.messages, conversations: base.activity.leadIds.size, responseMinutes: base.responseAvg, replyMinutes: base.replyTypical },
  };
}
