// Dashboard do jeito de cada um: quais blocos, em que ordem, com que largura, e as visualizações criadas pela pessoa.
import type { CommercialFunnel, Lead, Venue } from '../types/admin';
import type { DrillItem, DrillResult } from './dashboardDrill';
import { leadBairro } from './rioNeighborhoods';

export type ViewMeasure = 'leads' | 'scheduled' | 'attended' | 'quoted' | 'won' | 'revenue' | 'conversion';
export interface CustomView { title: string; field: string; measure: ViewMeasure; chart: 'bars' | 'columns' | 'donut' | 'table' | 'number' }
export type BlockWidth = 3 | 4 | 6 | 8 | 12;
export type KpiStyle = 'bars' | 'line' | 'plain';
export interface KpiCardConfig { metric: string; style: KpiStyle; icon: string; focus?: KpiFocus }
/** `style` vale para o bloco dos cinco números; `kpi` é um número solto; `view` é um gráfico criado pela pessoa. */
/** `focus`: nos números que são taxa, o que fica grande: a porcentagem ou o número inteiro. */
export type KpiFocus = 'rate' | 'count';
export interface KpiSlot { metric: string; icon: string; focus?: KpiFocus }
export const RATE_METRICS = ['attendance', 'conversion', 'bookrate', 'closing', 'callAnswerRate'];
/** `slots` são os números do bloco dos cinco números; `items` são os itens do bloco do que o time trabalhou. */
export interface DashBlock { id: string; w: BlockWidth; view?: CustomView; kpi?: KpiCardConfig; style?: KpiStyle; slots?: KpiSlot[]; items?: string[] }
export const KPI_SLOTS = 5;
export const DEFAULT_SLOTS: KpiSlot[] = [{ metric: 'leads', icon: 'lead' }, { metric: 'booked', icon: 'calendar' }, { metric: 'attendance', icon: 'percent' }, { metric: 'quotes', icon: 'file' }, { metric: 'sales', icon: 'trophy' }];
export const WORK_ITEMS: { id: string; label: string }[] = [
  { id: 'messages', label: 'Mensagens enviadas' }, { id: 'conversations', label: 'Conversas atendidas' }, { id: 'response', label: '1ª resposta' },
  { id: 'reply', label: 'Tempo de resposta' }, { id: 'appointments', label: 'Compromissos de hoje' }, { id: 'agent', label: 'Agendado pelo Avatar de IA' },
];
export const KPI_STYLES: { id: KpiStyle; label: string }[] = [{ id: 'bars', label: 'Com barras por dia' }, { id: 'line', label: 'Com linha por dia' }, { id: 'plain', label: 'Só o número' }];
export const KPI_METRICS = [
  { id: 'leads', label: 'Leads novos' }, { id: 'booked', label: 'Agendamentos marcados' }, { id: 'attendance', label: 'Comparecimento' },
  { id: 'quotes', label: 'Orçamentos enviados' }, { id: 'sales', label: 'Vendas fechadas' },
  { id: 'attended', label: 'Compareceram' }, { id: 'noshow', label: 'Faltas' }, { id: 'revenue', label: 'Faturamento' },
  { id: 'ticket', label: 'Ticket médio' }, { id: 'conversion', label: 'Taxa de conversão (lead em venda)' },
  { id: 'calls', label: 'Ligações' }, { id: 'callMinutes', label: 'Minutos de ligação' }, { id: 'callAnswerRate', label: 'Ligações atendidas (taxa)' },
  { id: 'bookrate', label: 'Taxa de agendamento' }, { id: 'closing', label: 'Taxa de fechamento (orçamento em venda)' },
];

export const BUILTIN_BLOCKS: { id: string; label: string; w: BlockWidth }[] = [
  { id: 'kpis', label: 'Cinco números', w: 12 },
  { id: 'work', label: 'O que o time trabalhou', w: 12 },
  { id: 'pace', label: 'Avanço do faturamento no mês', w: 6 },
  { id: 'goals', label: 'Meta do mês', w: 6 },
  { id: 'funnel', label: 'Funil de vendas', w: 6 },
  { id: 'alerts', label: 'Alertas de ação rápida', w: 6 },
  { id: 'ranking', label: 'Ranking e metas do time', w: 12 },
  { id: 'closers', label: 'Pódio de Closers', w: 6 },
  { id: 'sdrs', label: 'Pódio de SDRs', w: 6 },
  { id: 'daily', label: 'Movimento por dia', w: 6 },
  { id: 'origins', label: 'Origens', w: 6 },
  { id: 'hours', label: 'Horário de chegada dos leads', w: 6 },
  { id: 'heat', label: 'Mapa de calor', w: 6 },
];
export const defaultBlocks = (): DashBlock[] => BUILTIN_BLOCKS.map(b => ({ id: b.id, w: b.w }));

export const WIDTHS: { w: BlockWidth; label: string }[] = [{ w: 3, label: 'Um quarto' }, { w: 4, label: 'Um terço' }, { w: 6, label: 'Metade' }, { w: 8, label: 'Dois terços' }, { w: 12, label: 'Linha inteira' }];
export const MEASURES: { id: ViewMeasure; label: string }[] = [
  { id: 'leads', label: 'Leads' }, { id: 'scheduled', label: 'Agendaram' }, { id: 'attended', label: 'Compareceram' },
  { id: 'quoted', label: 'Receberam orçamento' }, { id: 'won', label: 'Compraram' }, { id: 'revenue', label: 'Faturamento' }, { id: 'conversion', label: 'Conversão (%)' },
];

/* A escolha fica no navegador, separada por conta e por pessoa. */
const storageKey = (masterId: string, userId: string) => `f5_dash_layout_${masterId}_${userId}`;
export const loadBlocks = (masterId: string, userId: string): DashBlock[] => {
  try {
    const saved = JSON.parse(localStorage.getItem(storageKey(masterId, userId)) || 'null');
    if (Array.isArray(saved) && saved.every(b => b && typeof b.id === 'string' && (b.view || b.kpi || BUILTIN_BLOCKS.some(x => x.id === b.id)))) return saved;
  } catch { /* sem armazenamento */ }
  return defaultBlocks();
};
export const saveBlocks = (masterId: string, userId: string, blocks: DashBlock[] | null) => {
  try {
    if (blocks) localStorage.setItem(storageKey(masterId, userId), JSON.stringify(blocks));
    else localStorage.removeItem(storageKey(masterId, userId));
  } catch { /* sem armazenamento */ }
};

/* ───── Campos pelos quais dá para agrupar ───── */
export interface FieldContext { funnels: CommercialFunnel[]; venues: Venue[]; sourceLabel: (raw: string) => string; nameOf: (id?: string, fallback?: string) => string }
export interface CohortRow { lead: Lead; scheduled: boolean; attended: boolean; quoted: boolean; won: boolean; revenue: number }

const BASE_FIELDS = [
  ['source', 'Origem'], ['neighborhood', 'Bairro'], ['eventType', 'Tipo de evento'], ['guests', 'Quantidade de convidados'], ['eventMonth', 'Mês da festa'],
  ['temperature', 'Temperatura'], ['stage', 'Etapa atual'], ['funnel', 'Funil'], ['venue', 'Negócio'], ['sdr', 'SDR'], ['closer', 'Closer'], ['tags', 'Etiquetas'], ['lossReason', 'Motivo de perda'],
] as const;

/** Campos fixos mais os campos personalizados que a empresa criou na ficha (um por nome). */
export const viewFields = (funnels: CommercialFunnel[]): { id: string; label: string }[] => {
  const out: { id: string; label: string }[] = BASE_FIELDS.map(([id, label]) => ({ id, label }));
  const seen = new Set(out.map(f => f.label.toLowerCase()));
  funnels.forEach(f => (f.customFields || []).forEach(c => {
    const key = c.label.trim().toLowerCase();
    if (!key || seen.has(key)) return;
    seen.add(key);
    out.push({ id: `cf:${c.label.trim()}`, label: c.label.trim() });
  }));
  return out;
};

const TEMPERATURE: Record<string, string> = { hot: 'Quente', warm: 'Morno', cold: 'Frio' };
const tidy = (v: unknown): string => {
  const t = String(v ?? '').trim();
  return t ? t.charAt(0).toUpperCase() + t.slice(1) : '';
};

/** Valores do campo para um lead (lista de múltipla escolha conta em cada opção). */
export const fieldValues = (lead: Lead, field: string, ctx: FieldContext): string[] => {
  const one = (v: unknown) => [tidy(v) || 'Não informado'];
  if (field.startsWith('cf:')) {
    const label = field.slice(3).toLowerCase();
    const ids = ctx.funnels.flatMap(f => f.customFields || []).filter(c => c.label.trim().toLowerCase() === label).map(c => c.id);
    const raw = ids.map(id => (lead.customFieldValues || {})[id]).find(v => v !== undefined && v !== null && v !== '');
    if (Array.isArray(raw)) return raw.length ? raw.map(tidy) : ['Não informado'];
    return one(typeof raw === 'boolean' ? (raw ? 'Sim' : 'Não') : raw);
  }
  switch (field) {
    case 'source': return [ctx.sourceLabel(String(lead.source || 'nao_informada'))];
    case 'neighborhood': return one(leadBairro(lead) || lead.neighborhood || (lead.customFieldValues || {}).neighborhood);
    case 'eventType': return one(String(lead.eventType || '').replace(/_/g, ' '));
    case 'guests': {
      const n = Number(lead.estimatedGuests || 0);
      return [!n ? 'Não informado' : n <= 50 ? 'Até 50' : n <= 100 ? '51 a 100' : n <= 150 ? '101 a 150' : n <= 200 ? '151 a 200' : 'Mais de 200'];
    }
    case 'eventMonth': {
      const d = lead.eventDate ? new Date(`${String(lead.eventDate).slice(0, 10)}T12:00:00`) : null;
      return one(d && !Number.isNaN(d.getTime()) ? d.toLocaleDateString('pt-BR', { month: 'long', year: 'numeric' }) : '');
    }
    case 'temperature': return one(TEMPERATURE[String(lead.temperature)]);
    case 'stage': return one(ctx.funnels.find(f => f.id === lead.funnelId)?.stages?.find(s => s.id === lead.stage)?.name);
    case 'funnel': return one(ctx.funnels.find(f => f.id === lead.funnelId)?.name);
    case 'venue': return one(ctx.venues.find(v => v.id === lead.venueId)?.name);
    case 'sdr': return one(lead.sdrId ? ctx.nameOf(lead.sdrId, lead.sdrName) : '');
    case 'closer': return one(lead.closerId ? ctx.nameOf(lead.closerId, lead.closerName) : '');
    case 'tags': return lead.tags?.length ? lead.tags.map(tidy) : ['Sem etiqueta'];
    case 'lossReason': return one(lead.lossReason);
    default: return ['Não informado'];
  }
};

export interface ViewRow { name: string; leads: number; scheduled: number; attended: number; quoted: number; won: number; revenue: number; conversion: number }

export const groupRows = (rows: CohortRow[], field: string, ctx: FieldContext): ViewRow[] => {
  const map = new Map<string, ViewRow>();
  rows.forEach(r => fieldValues(r.lead, field, ctx).forEach(name => {
    const g = map.get(name) || { name, leads: 0, scheduled: 0, attended: 0, quoted: 0, won: 0, revenue: 0, conversion: 0 };
    g.leads += 1;
    if (r.scheduled) g.scheduled += 1;
    if (r.attended) g.attended += 1;
    if (r.quoted) g.quoted += 1;
    if (r.won) { g.won += 1; g.revenue += r.revenue; }
    map.set(name, g);
  }));
  return [...map.values()].map(g => ({ ...g, conversion: (g.won / g.leads) * 100 }));
};

/** Lista que abre ao clicar numa linha de uma visualização criada: chave `v|campo|valor`. */
export const viewDrill = (key: string, rows: CohortRow[], ctx: FieldContext, item: (l: Lead) => DrillItem): DrillResult => {
  const [, field, ...rest] = key.split('|');
  const value = rest.join('|');
  return { title: value, items: rows.filter(r => fieldValues(r.lead, field, ctx).includes(value)).map(r => item(r.lead)) };
};
