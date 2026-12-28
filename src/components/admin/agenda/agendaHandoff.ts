// "Ver no calendário": os filtros da tela de Agendamentos abrem a Agenda em Programação, sem gravar na preferência.
import { ME_KINDS, STATUS_FILTERS, type AgendaPrefs } from './agendaTypes';

export const AGENDA_HANDOFF_KEY = 'f5_agenda_from_schedule';

export interface AgendaHandoff {
  venueIds: string[];
  venueId?: string;
  type?: string;
  statuses?: string[];
  mine?: boolean;
  ownerId?: string;
  query?: string;
  date?: string;
}

const APPOINTMENT_KINDS = ['visit', 'tasting', 'appointment'];

export const readHandoff = (): AgendaHandoff | null => {
  try { return JSON.parse(sessionStorage.getItem(AGENDA_HANDOFF_KEY) || 'null'); } catch { return null; }
};

/** Só agendamentos, na Programação; o resto da Agenda fica desligado nesta abertura. */
export const handoffPrefs = (base: AgendaPrefs, h: AgendaHandoff): AgendaPrefs => ({
  ...base,
  view: 'schedule',
  showCompleted: true,
  showCanceled: true,
  statuses: h.statuses ? Object.fromEntries([...STATUS_FILTERS.map(f => f.key), 'completed'].map(k => [k, h.statuses!.includes(k)])) : undefined,
  calendars: Object.fromEntries([
    ...[...ME_KINDS.map(k => k.kind), 'deadline', 'closing'].map(k => [`me:${k}`, APPOINTMENT_KINDS.includes(k)]),
    ...h.venueIds.flatMap(id => [...APPOINTMENT_KINDS.map(k => [`venue:${id}:${k}`, true]), [`venue:${id}:deadline`, false], [`venue:${id}:closing`, false]]),
  ]),
  only: { venueId: h.venueId, type: h.type, mine: h.mine, ownerId: h.ownerId },
});
