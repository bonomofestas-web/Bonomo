/**
 * Regras puras das campanhas de follow-up (sem banco): formato do rascunho, validação, janela de envio,
 * intervalos e rodízio. Testadas em scripts/check-followup-engine.ts.
 */

export type Unit = 'min' | 'h' | 'd';
export interface Wait { wait: number; unit: Unit }
export interface Step extends Wait { guidance: string }
export interface Filters {
  stageIds: string[]; tags: string[]; temperatures: string[]; eventTypes: string[];
  eventFrom: string | null; eventTo: string | null;
  inactiveDays: number; includeLost: boolean; excludeScheduled: boolean;
}
export interface CampaignConfig {
  objective: string;
  filters: Filters;
  leadIds: string[];
  excludedLeadIds: string[];
  steps: Step[];
  repeatLast: Wait | null;
  numbers: { sourceIds: string[]; keepConversation: boolean; intervalMinSec: number; intervalMaxSec: number; dailyCap: number };
  window: { days: number[]; start: string; end: string };
  onReply: { mode: 'agent' | 'human'; stageId: string | null; tag: string | null; notifyManagers: boolean };
  onNoReply: { action: 'none' | 'stage' | 'tag' | 'task'; stageId: string | null; tag: string | null; waitHours: number };
  simulate: boolean;
}

export const DEFAULT_CONFIG: CampaignConfig = {
  objective: '',
  filters: { stageIds: [], tags: [], temperatures: [], eventTypes: [], eventFrom: null, eventTo: null, inactiveDays: 3, includeLost: false, excludeScheduled: true },
  leadIds: [], excludedLeadIds: [],
  steps: [], repeatLast: null,
  numbers: { sourceIds: [], keepConversation: true, intervalMinSec: 60, intervalMaxSec: 180, dailyCap: 80 },
  window: { days: [1, 2, 3, 4, 5, 6], start: '09:00', end: '20:00' },
  onReply: { mode: 'agent', stageId: null, tag: null, notifyManagers: false },
  onNoReply: { action: 'none', stageId: null, tag: null, waitHours: 24 },
  simulate: false,
};

const UNIT_MS: Record<Unit, number> = { min: 60_000, h: 3_600_000, d: 86_400_000 };
export const waitMs = (w: Wait) => w.wait * UNIT_MS[w.unit];

const int = (v: unknown, min: number, max: number, fallback: number) => {
  const n = Math.round(Number(v));
  return Number.isFinite(n) ? Math.min(Math.max(n, min), max) : fallback;
};
const list = (v: unknown, max = 200): string[] =>
  Array.isArray(v) ? Array.from(new Set(v.map(x => String(x ?? '').trim()).filter(Boolean))).slice(0, max) : [];
const text = (v: unknown, max: number) => String(v ?? '').trim().slice(0, max);
const day = (v: unknown) => (typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : null);
const hour = (v: unknown, fallback: string) => (typeof v === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(v) ? v : fallback);
const unit = (v: unknown): Unit => (v === 'min' || v === 'h' || v === 'd' ? v : 'h');

/** Junta o que veio (agente ou tela) com o rascunho atual. Cada bloco enviado substitui só os campos informados. */
export function mergeConfig(prev: Partial<CampaignConfig> | null | undefined, patch: any): CampaignConfig {
  const base: any = { ...DEFAULT_CONFIG, ...(prev || {}) };
  const p: any = patch && typeof patch === 'object' ? patch : {};
  const f = { ...DEFAULT_CONFIG.filters, ...base.filters, ...(p.filters || {}) };
  const n = { ...DEFAULT_CONFIG.numbers, ...base.numbers, ...(p.numbers || {}) };
  const w = { ...DEFAULT_CONFIG.window, ...base.window, ...(p.window || {}) };
  const r = { ...DEFAULT_CONFIG.onReply, ...base.onReply, ...(p.onReply || {}) };
  const e = { ...DEFAULT_CONFIG.onNoReply, ...base.onNoReply, ...(p.onNoReply || {}) };
  const steps: any[] = Array.isArray(p.steps) ? p.steps : base.steps || [];
  const repeat = p.repeatLast !== undefined ? p.repeatLast : base.repeatLast;
  const intervalMinSec = int(n.intervalMinSec, 20, 3600, 60);
  const days = (Array.isArray(w.days) ? w.days : []).map(Number).filter((d: number) => d >= 0 && d <= 6);
  return {
    objective: text(p.objective !== undefined ? p.objective : base.objective, 2000),
    filters: {
      stageIds: list(f.stageIds), tags: list(f.tags), temperatures: list(f.temperatures), eventTypes: list(f.eventTypes),
      eventFrom: day(f.eventFrom), eventTo: day(f.eventTo),
      inactiveDays: int(f.inactiveDays, 1, 3650, 3), includeLost: Boolean(f.includeLost), excludeScheduled: f.excludeScheduled !== false,
    },
    leadIds: list(p.leadIds !== undefined ? p.leadIds : base.leadIds, 5000),
    excludedLeadIds: list(p.excludedLeadIds !== undefined ? p.excludedLeadIds : base.excludedLeadIds, 5000),
    steps: steps.slice(0, 50).map(s => ({
      // a primeira mensagem pode ser "na hora"; as seguintes têm espera mínima de 5 minutos
      wait: int(s?.wait, 0, 9999, 0), unit: unit(s?.unit), guidance: text(s?.guidance, 2000),
    })).map((s, i) => (i > 0 && waitMs(s) < 5 * UNIT_MS.min ? { ...s, wait: 5, unit: 'min' as Unit } : s)),
    repeatLast: repeat && typeof repeat === 'object'
      ? { wait: int(repeat.wait, 1, 365, 7), unit: unit(repeat.unit) === 'min' ? 'h' : unit(repeat.unit) }
      : null,
    numbers: {
      sourceIds: list(n.sourceIds, 50), keepConversation: n.keepConversation !== false,
      intervalMinSec, intervalMaxSec: Math.max(int(n.intervalMaxSec, 20, 3600, 180), intervalMinSec), dailyCap: int(n.dailyCap, 1, 1000, 80),
    },
    window: { days: days.length ? Array.from(new Set<number>(days)).sort() : DEFAULT_CONFIG.window.days, start: hour(w.start, '09:00'), end: hour(w.end, '20:00') },
    onReply: { mode: r.mode === 'human' ? 'human' : 'agent', stageId: text(r.stageId, 80) || null, tag: text(r.tag, 60) || null, notifyManagers: Boolean(r.notifyManagers) },
    onNoReply: {
      action: ['stage', 'tag', 'task'].includes(e.action) ? e.action : 'none',
      stageId: text(e.stageId, 80) || null, tag: text(e.tag, 60) || null, waitHours: int(e.waitHours, 1, 720, 24),
    },
    simulate: Boolean(p.simulate !== undefined ? p.simulate : base.simulate),
  };
}

/** O que ainda impede de iniciar (vazio = pronta). */
export function missingToStart(c: CampaignConfig): string[] {
  const out: string[] = [];
  if (!c.objective) out.push('Objetivo da campanha');
  if (c.steps.length === 0) out.push('Ao menos uma mensagem na sequência');
  if (c.steps.some(s => !s.guidance)) out.push('Orientação em todas as mensagens');
  if (c.numbers.sourceIds.length === 0) out.push('Número de WhatsApp');
  if (c.window.start >= c.window.end) out.push('Horário de envio (início antes do fim)');
  if (c.onNoReply.action === 'stage' && !c.onNoReply.stageId) out.push('Etapa para quem não responder');
  if (c.onNoReply.action === 'tag' && !c.onNoReply.tag) out.push('Tag para quem não responder');
  return out;
}

/* ───────────── Janela de envio (America/Sao_Paulo, UTC-3 sem horário de verão) ───────────── */

const SP_OFFSET_MS = 3 * 3_600_000;
const minutes = (hhmm: string) => Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3, 5));
export const spDay = (d: Date) => new Date(d.getTime() - SP_OFFSET_MS).toISOString().slice(0, 10);

/** `at` se está dentro da janela; senão o próximo horário de abertura. */
export function nextInWindow(at: Date, w: CampaignConfig['window']): Date {
  const local = new Date(at.getTime() - SP_OFFSET_MS); // campos UTC = relógio de São Paulo
  const nowMin = local.getUTCHours() * 60 + local.getUTCMinutes();
  for (let i = 0; i <= 7; i++) {
    const d = new Date(Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), local.getUTCDate() + i));
    if (!w.days.includes(d.getUTCDay())) continue;
    if (i === 0) {
      if (nowMin >= minutes(w.start) && nowMin < minutes(w.end)) return at;
      if (nowMin >= minutes(w.end)) continue;
    }
    return new Date(d.getTime() + minutes(w.start) * 60_000 + SP_OFFSET_MS);
  }
  return at;
}

/** Espera até o passo `index` (0 = primeira). null = a sequência acabou. */
export function stepAt(c: CampaignConfig, index: number): Step | null {
  if (index < c.steps.length) return c.steps[index];
  const last = c.steps[c.steps.length - 1];
  return c.repeatLast && last ? { ...c.repeatLast, guidance: last.guidance } : null;
}

export const pacingDelayMs = (c: CampaignConfig, rand = Math.random()) =>
  (c.numbers.intervalMinSec + Math.floor(rand * (c.numbers.intervalMaxSec - c.numbers.intervalMinSec + 1))) * 1000;

/**
 * Número do próximo envio. O do lead (já usado na sequência) é fixo; senão o da conversa (se marcado e na lista);
 * senão o que está livre há mais tempo. null = nenhum livre agora.
 */
export function pickNumber(p: {
  usable: string[]; fixed?: string | null; conversation?: string | null; keepConversation: boolean;
  freeAt: Record<string, number>; sentToday: Record<string, number>; dailyCap: number; now: number;
}): string | null {
  const free = (id: string) => (p.freeAt[id] || 0) <= p.now && (p.sentToday[id] || 0) < p.dailyCap;
  if (p.fixed && p.usable.includes(p.fixed)) return free(p.fixed) ? p.fixed : null;
  if (p.keepConversation && p.conversation && p.usable.includes(p.conversation)) return free(p.conversation) ? p.conversation : null;
  const open = p.usable.filter(free).sort((a, b) => (p.sentToday[a] || 0) - (p.sentToday[b] || 0) || (p.freeAt[a] || 0) - (p.freeAt[b] || 0));
  return open[0] || null;
}

export const phoneKey = (phone: string | null | undefined): string | null => {
  const d = String(phone || '').replace(/\D/g, '');
  if (d.length < 8) return null;
  const local = d.startsWith('55') && d.length >= 12 ? d.slice(2) : d;
  // DDD + 8 finais: com e sem o nono dígito são o mesmo telefone
  return local.length >= 10 ? local.slice(0, 2) + local.slice(-8) : local.slice(-8);
};
