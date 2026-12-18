// Blocos de disponibilidade de visita e degustação por unidade e dia (só para o intervalo visível).
import { computeAvailableSlots } from '../../../utils/agendaSlots';
import { cachedSpecialistAvailability } from '../../../services/specialistAvailabilityService';
import { AGENDA_KIND_COLORS, type AgendaItem } from './agendaTypes';

const toMin = (t: string) => { const [h, m] = t.split(':').map(Number); return h * 60 + m; };
const fromMin = (n: number) => `${String(Math.floor(n / 60) % 24).padStart(2, '0')}:${String(n % 60).padStart(2, '0')}`;

export const buildAvailabilityBlocks = (
  dates: string[],
  venueId: string,
  type: 'visit' | 'tasting',
  config: any,
  appointments: any[],
  partyBlocksDay: (date: string) => boolean,
): AgendaItem[] => {
  if (!config) return [];
  const out: AgendaItem[] = [];
  const label = type === 'tasting' ? 'Degustação' : 'Visitas';
  for (const date of dates) {
    const r = computeAvailableSlots(config, date, type, appointments, venueId, cachedSpecialistAvailability());
    const base = { kind: 'availability' as const, date, allDay: false, venueId, ownerIds: [], calendarId: `venue:${venueId}`, source: { type: 'event' as const, id: '' } };
    if (r.isBlocked || !r.isDayAvailable) {
      // Só marca "Indisponível" quando há regra de bloqueio explícita (não polui dias fora da rotina semanal).
      if (r.isBlocked && r.blockReason && !/não configurada/i.test(r.blockReason) && r.appliedMode) {
        out.push({ ...base, id: `blk:${venueId}:${type}:${date}`, title: `${label} indisponível`, allDay: true, color: '#EF4444', blockOf: 'blocked' });
      }
      continue;
    }
    if (!r.slots.length) continue;
    const start = toMin(r.slots[0].time);
    const last = r.slots[r.slots.length - 1];
    const end = toMin(last.time) + (last.durationMinutes || 60);
    const total = r.slots.reduce((a, s) => a + (s.maxBookings || 0), 0);
    const booked = r.slots.reduce((a, s) => a + (s.currentBookings || 0), 0);
    const conflict = partyBlocksDay(date);
    out.push({
      ...base, id: `blk:${venueId}:${type}:${date}`,
      title: `${label} disponível${conflict ? ' (dia com festa)' : ''}`,
      startTime: fromMin(start), endTime: fromMin(end),
      color: AGENDA_KIND_COLORS[type], blockOf: type, occupancy: total ? `${booked}/${total}` : undefined,
    });
  }
  return out;
};
