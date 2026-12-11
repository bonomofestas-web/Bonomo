import type { FunnelView } from '../../../services/funnelViewService';

/** Filtros que uma visualização guarda e aplica sozinha (janela móvel, ordem fixa, responsável, degustação, visita). */
export interface ViewFilters {
  period?: 'today' | '7d' | '30d' | 'this_week' | 'this_month' | 'custom';
  customStartDate?: string;
  customEndDate?: string;
  sortBy?: string;
  collaboratorId?: string;
  tasting?: 'scheduled' | 'none' | 'done';
  visit?: 'scheduled' | 'none' | 'done';
}

export const VIEW_PERIOD_OPTIONS = [
  { id: 'all', label: 'Sem filtro de período' },
  { id: 'today', label: 'Hoje' },
  { id: '7d', label: 'Sempre os últimos 7 dias' },
  { id: '30d', label: 'Sempre os últimos 30 dias' },
  { id: 'this_week', label: 'Sempre só esta semana' },
  { id: 'this_month', label: 'Sempre só este mês' },
  { id: 'custom', label: 'Período fixo (de/até)' },
];

export const VIEW_SORT_OPTIONS = [
  { id: 'default', label: 'Ordem do filtro do funil' },
  { id: 'message_recent', label: 'Mensagem mais recente' },
  { id: 'waiting_time', label: 'Tempo de espera (prioridade)' },
  { id: 'recent', label: 'Mais recentes (entrada no funil)' },
  { id: 'oldest', label: 'Mais antigos (data)' },
  { id: 'message_oldest', label: 'Mensagem mais antiga' },
  { id: 'name_asc', label: 'Alfabética (A-Z)' },
  { id: 'name_desc', label: 'Alfabética (Z-A)' },
];

export const COMMITMENT_FILTER_OPTIONS = [
  { id: 'all', label: 'Todos' },
  { id: 'scheduled', label: 'Com agendamento' },
  { id: 'done', label: 'Já realizada' },
  { id: 'none', label: 'Sem agendamento' },
];

/** Pessoas anexadas a uma visualização da equipe (vazio = toda a equipe do funil). */
export function viewPeopleOf(view: FunnelView | null): string[] {
  const p = view?.filters?.people;
  return Array.isArray(p) ? p.map(String) : [];
}

export function viewFiltersOf(view: FunnelView | null): ViewFilters {
  const f = (view?.filters || {}) as Record<string, unknown>;
  const out: ViewFilters = {};
  const s = (k: string) => (typeof f[k] === 'string' && f[k] ? (f[k] as string) : undefined);
  if (s('period')) out.period = s('period') as ViewFilters['period'];
  if (s('customStartDate')) out.customStartDate = s('customStartDate');
  if (s('customEndDate')) out.customEndDate = s('customEndDate');
  if (s('sortBy')) out.sortBy = s('sortBy');
  if (s('collaboratorId')) out.collaboratorId = s('collaboratorId');
  if (s('tasting')) out.tasting = s('tasting') as ViewFilters['tasting'];
  if (s('visit')) out.visit = s('visit') as ViewFilters['visit'];
  return out;
}

/** Remove chaves vazias antes de gravar. */
export function cleanViewFilters(f: ViewFilters): Record<string, string> {
  const out: Record<string, string> = {};
  (Object.keys(f) as (keyof ViewFilters)[]).forEach(k => { const v = f[k]; if (v && v !== 'all' && v !== 'default') out[k] = v; });
  if (out.period !== 'custom') { delete out.customStartDate; delete out.customEndDate; }
  return out;
}

const ymd = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

/** Data do lead (AAAA-MM-DD, horário local) cabe na janela? A janela anda sozinha: semana/mês viram e "zeram". */
export function periodMatches(period: string, createdAt: string | undefined, start?: string, end?: string, now = new Date()): boolean {
  if (!period || period === 'all') return true;
  const d = new Date(createdAt || now.getTime());
  if (Number.isNaN(d.getTime())) return false;
  const day = ymd(d);
  const today = ymd(now);
  if (period === 'today') return day === today;
  if (period === '7d' || period === '30d') {
    const from = new Date(now); from.setDate(from.getDate() - (period === '7d' ? 6 : 29));
    return day >= ymd(from) && day <= today;
  }
  if (period === 'this_week') {
    const from = new Date(now); from.setDate(from.getDate() - from.getDay()); // domingo
    return day >= ymd(from) && day <= today;
  }
  if (period === 'this_month') return d.getMonth() === now.getMonth() && d.getFullYear() === now.getFullYear();
  if (period === 'custom') {
    if (!start || !end) return true;
    return day >= start && day <= end;
  }
  return true;
}

type Commitment = { status?: string } | undefined;
export function commitmentMatches(mode: string | undefined, c: Commitment): boolean {
  if (!mode || mode === 'all') return true;
  const st = c?.status;
  if (mode === 'scheduled') return st === 'scheduled' || st === 'in_progress' || st === 'rescheduled';
  if (mode === 'done') return st === 'completed';
  if (mode === 'none') return !st || st === 'not_scheduled' || st === 'cancelled' || st === 'no_show';
  return true;
}
