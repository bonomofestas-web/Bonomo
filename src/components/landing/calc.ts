// Cálculos dos simuladores da landing (funções puras). Retornam null quando a entrada não permite calcular.

/** Aceita "5.000.000", "12,5" ou "R$ 10.000". Vazio, texto inválido e negativo viram null. */
export function parseNumber(text: string): number | null {
  const clean = text.replace(/[R$%\s.]/g, '').replace(',', '.');
  if (!/^\d+(\.\d*)?$|^\.\d+$/.test(clean)) return null;
  const n = Number(clean);
  return Number.isFinite(n) ? n : null;
}

const inRange = (n: number | null, min: number, max: number): n is number => n !== null && n >= min && n <= max;
const positive = (n: number | null): n is number => n !== null && n > 0;
const nonNegative = (n: number | null): n is number => n !== null && n >= 0;

export function growth(revenue: number | null, ticket: number | null, percent: number | null, period: 'mensal' | 'anual') {
  if (!nonNegative(revenue) || !positive(ticket) || !nonNegative(percent)) return null;
  const g = percent / 100;
  const projected = revenue * (1 + g);
  const other = (v: number) => (period === 'anual' ? v / 12 : v * 12);
  return {
    projected,
    extra: revenue * g,
    sales: revenue / ticket,
    projectedSales: projected / ticket,
    extraSales: (revenue * g) / ticket,
    targetSales: Math.ceil(projected / ticket - 1e-9),
    otherRevenue: other(revenue),
    otherProjected: other(projected),
  };
}

export function conversion(leads: number | null, ticket: number | null, current: number | null, target: number | null) {
  if (!nonNegative(leads) || !positive(ticket) || !inRange(current, 0, 100) || !inRange(target, 0, 100)) return null;
  const sales = (leads * current) / 100;
  const projectedSales = (leads * target) / 100;
  const revenue = sales * ticket;
  const projected = projectedSales * ticket;
  return {
    sales,
    projectedSales,
    revenue,
    projected,
    monthlyDiff: projected - revenue,
    yearlyDiff: (projected - revenue) * 12,
    relative: revenue > 0 ? (projected / revenue - 1) * 100 : null,
    points: target - current,
  };
}

// A folga evita que erro de ponto flutuante empurre um resultado exato para o inteiro seguinte.
const ceil = (v: number) => Math.ceil(v - 1e-9);

export interface FunnelRates {
  appointment: number | null;
  attendance: number | null;
  proposal: number | null;
  contract: number | null;
}

/** Taxa de etapa desativada deve chegar como 100. */
export function funnel(goal: number | null, ticket: number | null, rates: FunnelRates) {
  const { appointment, attendance, proposal, contract } = rates;
  if (!nonNegative(goal) || !positive(ticket)) return null;
  if (![appointment, attendance, proposal, contract].every(r => inRange(r, 0, 100))) return null;
  if (!appointment || !attendance || !proposal || !contract) return { reachable: false as const };
  const contracts = ceil(goal / ticket);
  const proposals = ceil(contracts / (contract / 100));
  const shows = ceil(proposals / (proposal / 100));
  const appointments = ceil(shows / (attendance / 100));
  const leads = ceil(appointments / (appointment / 100));
  return { reachable: true as const, leads, appointments, shows, proposals, contracts };
}

export function coverage(hours: number | null, days: number | null) {
  if (!inRange(hours, 0, 24) || !inRange(days, 0, 7)) return null;
  const current = hours * days;
  return { current, total: 168, diff: 168 - current, relative: current > 0 ? (168 / current - 1) * 100 : null };
}

export function payback(extra: number | null, margin: number | null, saving: number | null, cost: number | null, setup: number | null) {
  if (!nonNegative(extra) || !inRange(margin, 0, 100) || !nonNegative(saving) || !nonNegative(cost) || !nonNegative(setup)) return null;
  const gain = (extra * margin) / 100 + saving;
  const net = gain - cost;
  const invested = 12 * cost + setup;
  return {
    net,
    yearly: 12 * net - setup,
    months: net > 0 ? setup / net : null,
    roi: invested > 0 ? ((12 * gain - invested) / invested) * 100 : null,
  };
}

export const money = (v: number) => new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL', maximumFractionDigits: Number.isInteger(v) ? 0 : 2 }).format(v);
export const num = (v: number) => new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 2 }).format(v);
export const signed = (v: number, format: (n: number) => string) => `${v > 0 ? '+' : ''}${format(v)}`;
