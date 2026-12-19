import { supabase, isSupabaseConfigured } from '../lib/supabase';
import { specialistSlotsForDay } from '../utils/agendaSlots';

export interface AvailabilityWindow { from: string; to: string }
export type SpecialistKind = 'visit' | 'tasting';

export interface SpecialistAvailability {
  id?: string;
  masterId: string;
  userId: string;
  venueId: string;
  kind: SpecialistKind;
  active: boolean;
  weekly: Record<string, AvailabilityWindow[]>;
  blockedDates: string[];
  slotMinutes: number;
  bufferMinutes: number;
  /** Pessoas por família (convidados juntos) */
  maxPeople: number;
  /** Famílias atendidas ao mesmo tempo no horário */
  maxFamilies: number;
}

const COLUMNS = 'id, master_id, user_id, venue_id, kind, active, weekly, blocked_dates, slot_minutes, buffer_minutes, max_people, max_families';

const mapRow = (r: any): SpecialistAvailability => ({
  id: r.id, masterId: r.master_id, userId: r.user_id, venueId: r.venue_id, kind: r.kind, active: r.active !== false,
  weekly: r.weekly || {}, blockedDates: r.blocked_dates || [], slotMinutes: r.slot_minutes, bufferMinutes: r.buffer_minutes, maxPeople: r.max_people, maxFamilies: r.max_families || 1,
});

/** Horários de início de cada atendimento num dia da semana (regra única em utils/agendaSlots). */
export const slotsForDay = specialistSlotsForDay;

/** Cópia em memória das agendas da conta, para o cálculo de horários do modo livre sem consulta a cada tela. */
let cache: SpecialistAvailability[] = [];
export const cachedSpecialistAvailability = (): SpecialistAvailability[] => cache;

export const specialistAvailabilityService = {
  /** Disponibilidades da conta (todas as pessoas): serve para o agendamento escolher o especialista. */
  async list(masterId: string, venueId?: string): Promise<SpecialistAvailability[]> {
    if (!isSupabaseConfigured || !masterId) return [];
    let q = supabase.from('specialist_availability').select(COLUMNS).eq('master_id', masterId);
    if (venueId) q = q.eq('venue_id', venueId);
    const { data, error } = await q;
    if (error) { console.warn('[specialistAvailability] list', error.message); if (!venueId) (window as any).__f5SpecLoaded = true; return []; }
    const rows = (data || []).map(mapRow);
    if (!venueId) { cache = rows; (window as any).__f5SpecLoaded = true; window.dispatchEvent(new CustomEvent('f5:specialist-availability')); }
    return rows;
  },

  async save(cfg: SpecialistAvailability): Promise<void> {
    const { error } = await supabase.from('specialist_availability').upsert({
      master_id: cfg.masterId, user_id: cfg.userId, venue_id: cfg.venueId, kind: cfg.kind, active: cfg.active, weekly: cfg.weekly,
      blocked_dates: cfg.blockedDates, slot_minutes: cfg.slotMinutes, buffer_minutes: cfg.bufferMinutes, max_people: cfg.maxPeople, max_families: cfg.maxFamilies,
      updated_at: new Date().toISOString(),
    }, { onConflict: 'user_id,venue_id,kind' });
    if (error) throw new Error(error.message);
    cache = [...cache.filter(c => !(c.userId === cfg.userId && c.venueId === cfg.venueId && c.kind === cfg.kind)), cfg];
    window.dispatchEvent(new CustomEvent('f5:specialist-availability'));
    window.dispatchEvent(new Event('f5:agenda-log-changed'));
  },

  /** Tira a agenda da pessoa das unidades que ela desmarcou. */
  async removeFrom(userId: string, venueIds: string[]): Promise<void> {
    if (!venueIds.length) return;
    const { error } = await supabase.from('specialist_availability').delete().eq('user_id', userId).in('venue_id', venueIds);
    if (error) throw new Error(error.message);
    cache = cache.filter(c => !(c.userId === userId && venueIds.includes(c.venueId)));
    window.dispatchEvent(new CustomEvent('f5:specialist-availability'));
    window.dispatchEvent(new Event('f5:agenda-log-changed'));
  },
};
