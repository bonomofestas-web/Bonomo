import type { Lead } from '../types/admin';
import { isServices } from './segment';
import { LEAD_FIELD_BY_KEY, LEAD_FIELD_CATALOG, fichaValueKey, nativeKind, resolveSheetLayout, sheetFieldLabels, type NativeFieldKind } from './leadFieldCatalog';

export type ScheduleFieldKey = 'eventType' | 'estimatedGuests' | 'desiredPeriod' | 'eventYear' | 'decisionMakers' | 'debutanteName';
export type ScheduleValues = Record<ScheduleFieldKey, string>;

export const SCHEDULE_FIELD_LABELS: Record<ScheduleFieldKey, string> = {
  eventType: 'Tipo do evento',
  estimatedGuests: 'Número de convidados',
  desiredPeriod: 'Período desejado',
  eventYear: 'Ano do evento',
  decisionMakers: 'Decisor',
  debutanteName: 'Nome do aniversariante',
};

/** Venda de serviço não pede dados de festa para marcar reunião. */
export const scheduleFieldKeys = (): ScheduleFieldKey[] => (isServices() ? [] : Object.keys(SCHEDULE_FIELD_LABELS) as ScheduleFieldKey[]);

/**
 * Dados obrigatórios para marcar visita ou degustação, já preenchidos com o que existe na ficha
 * (inclusive o que se deduz dela: período/ano pela data da festa, decisor e aniversariante pelos contatos).
 */
export function getScheduleValues(lead: Partial<Lead> | null | undefined): ScheduleValues {
  const contacts = lead?.contacts || [];
  const date = String(lead?.eventDate || lead?.partyDate || '').slice(0, 10);
  const month = date ? new Date(`${date}T12:00:00`).toLocaleDateString('pt-BR', { month: 'long', year: 'numeric' }) : '';
  const debutante = String(lead?.debutanteName || '').trim();
  return {
    eventType: lead?.eventType || '',
    estimatedGuests: Number(lead?.estimatedGuests) > 0 ? String(lead?.estimatedGuests) : '',
    desiredPeriod: String(lead?.desiredPeriod || '').trim() || month,
    eventYear: String(lead?.eventYear || '').trim() || date.slice(0, 4),
    decisionMakers: String(lead?.decisionMakers || '').trim() || contacts.filter(c => c.isPrimaryDecisionMaker).map(c => c.name).join(', '),
    debutanteName: (debutante !== 'Indicação Externa' && debutante)
      || contacts.find(c => c.role === 'debutante' || c.role === 'aniversariante')?.name || '',
  };
}

/* ───────── Dados exigidos por funil ───────── */

/** 'visit', 'tasting' ou a chave de um tipo criado pelo negócio. */
export type ScheduleKind = string;
type FunnelLike = { customFields?: any[]; sheetLayout?: any; duplicateRuleConfig?: any } | null | undefined;

/** Padrão de quem nunca configurou: os seis dados de festa de antes. Configurado (mesmo vazio) vale o que o funil escolheu. */
export const LEGACY_SCHEDULE_KEYS: string[] = ['eventType', 'estimatedGuests', 'desiredPeriod', 'eventYear', 'decisionMakers', 'debutanteName'];

/** Campos que a pessoa pode preencher na hora de agendar (responsáveis e listas fixas do sistema ficam de fora). */
const isPickableKind = (k: NativeFieldKind) => k !== 'person' && k !== 'fixed_list';

export function savedScheduleKeys(funnel: FunnelLike, kind: ScheduleKind): string[] | null {
  const saved = funnel?.duplicateRuleConfig?._scheduleRequirements?.[kind];
  return Array.isArray(saved) ? saved.filter((k: unknown) => typeof k === 'string') : null;
}

/** Campos da ficha do funil que podem ser exigidos (o que foi apagado do funil não aparece). */
export function pickableScheduleFields(funnel: FunnelLike): Array<{ key: string; label: string }> {
  const labels = sheetFieldLabels(funnel as any);
  const layout = resolveSheetLayout(funnel as any);
  const out: Array<{ key: string; label: string }> = [];
  const seen = new Set<string>();
  layout.sections.forEach(sec => (sec.fields || []).forEach(f => {
    if (f.removed || seen.has(f.key)) return;
    if (f.key.startsWith('cf_')) {
      const cf = (funnel?.customFields || []).find((c: any) => `cf_${c.id}` === f.key);
      if (cf) { seen.add(f.key); out.push({ key: f.key, label: cf.label }); }
      return;
    }
    const def = LEAD_FIELD_BY_KEY[f.key];
    if (def && isPickableKind(nativeKind(f.key))) { seen.add(f.key); out.push({ key: f.key, label: labels[f.key] || def.label }); }
  }));
  LEAD_FIELD_CATALOG.filter(d => !d.inSheet && !['name', 'phone'].includes(d.key)).forEach(d => {
    if (!seen.has(d.key)) { seen.add(d.key); out.push({ key: d.key, label: labels[d.key] || d.label }); }
  });
  return out;
}

/** Chaves exigidas para agendar este tipo neste funil. Campo apagado do funil deixa de ser exigido. */
export function scheduleRequiredKeys(funnel: FunnelLike, kind: ScheduleKind): string[] {
  // tipo criado que nunca foi configurado segue o que o funil pede para visita
  const saved = savedScheduleKeys(funnel, kind) ?? (kind !== 'visit' && kind !== 'tasting' ? savedScheduleKeys(funnel, 'visit') : null);
  const raw = saved ?? (isServices() ? [] : LEGACY_SCHEDULE_KEYS);
  const valid = new Set(pickableScheduleFields(funnel).map(f => f.key));
  // os dados de festa legados continuam valendo mesmo se o funil não os desenha, desde que não tenham sido apagados
  const layout = resolveSheetLayout(funnel as any);
  const removed = new Set(layout.sections.flatMap(sec => sec.fields || []).filter(f => f.removed).map(f => f.key));
  return raw.filter(k => !removed.has(k) && (valid.has(k) || (saved === null && LEGACY_SCHEDULE_KEYS.includes(k))));
}

export function scheduleFieldLabel(funnel: FunnelLike, key: string): string {
  return pickableScheduleFields(funnel).find(f => f.key === key)?.label || SCHEDULE_FIELD_LABELS[key as ScheduleFieldKey] || LEAD_FIELD_BY_KEY[key]?.label || key;
}

export type ScheduleInputKind = 'select_event' | 'number' | 'date' | 'yesno' | 'select' | 'text';
export function scheduleInput(funnel: FunnelLike, key: string): { kind: ScheduleInputKind; options?: string[] } {
  if (key.startsWith('cf_')) {
    const cf = (funnel?.customFields || []).find((c: any) => `cf_${c.id}` === key);
    if (cf?.type === 'number') return { kind: 'number' };
    if (cf?.type === 'date') return { kind: 'date' };
    if ((cf?.type === 'select') && cf.options?.length) return { kind: 'select', options: cf.options };
    return { kind: 'text' };
  }
  if (key === 'eventType') return { kind: 'select_event' };
  const k = nativeKind(key);
  return { kind: k === 'number' || k === 'money' ? 'number' : k === 'date' ? 'date' : k === 'yesno' ? 'yesno' : 'text' };
}

/** Valor atual do campo na ficha (com o que se deduz dela para os dados de festa). */
export function getScheduleFieldValue(lead: Partial<Lead> | null | undefined, key: string): string {
  if (!lead) return '';
  if ((LEGACY_SCHEDULE_KEYS as string[]).includes(key)) return getScheduleValues(lead)[key as ScheduleFieldKey];
  if (key.startsWith('cf_')) { const v = (lead.customFieldValues || {})[key.slice(3)]; return Array.isArray(v) ? v.join(', ') : v === undefined || v === null ? '' : String(v); }
  if (key === 'eventDate') return String(lead.eventDate || lead.partyDate || '').slice(0, 10);
  const raw = (lead as any)[key];
  if (typeof raw === 'boolean') return raw ? 'sim' : 'nao';
  const own = raw === undefined || raw === null ? '' : String(raw);
  return own || String((lead.customFieldValues || {})[fichaValueKey(key)] ?? '');
}

export const isScheduleValueFilled = (key: string, funnel: FunnelLike, value: string): boolean => {
  const v = String(value ?? '').trim();
  if (!v) return false;
  return scheduleInput(funnel, key).kind === 'number' ? Number(v) > 0 : true;
};

/** Alterações para gravar na ficha com o que foi preenchido no agendamento. */
export function buildSchedulePatch(lead: Partial<Lead>, funnel: FunnelLike, values: Record<string, string>): Record<string, any> {
  const patch: Record<string, any> = {};
  const cfValues: Record<string, any> = { ...(lead.customFieldValues || {}) };
  let cfChanged = false;
  Object.entries(values).forEach(([key, raw]) => {
    const value = String(raw ?? '').trim();
    if (value === getScheduleFieldValue(lead, key)) return;
    const input = scheduleInput(funnel, key);
    if (key.startsWith('cf_')) { cfValues[key.slice(3)] = input.kind === 'number' ? Number(value) : value; cfChanged = true; return; }
    patch[key] = input.kind === 'number' ? Number(value) : input.kind === 'yesno' ? value === 'sim' : value;
  });
  if (cfChanged) patch.customFieldValues = cfValues;
  return patch;
}
