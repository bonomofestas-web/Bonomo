import { supabase, isSupabaseConfigured } from '../lib/supabase';
import { isOnLeave, todayBR } from './timeOffService';
import { isDemoMode } from '../demo/demoMode';

/** [] não trabalha; [entrada, saída] ou [entrada, saída p/ almoço, volta, saída]. */
export type Periods = string[];
export type Regime = 'clt' | 'pj';
export interface WorkSchedule { collaboratorId: string; regime: Regime; weekly: Record<string, Periods>; }
export interface ScheduleDay { collaboratorId: string; day: string; periods: Periods; }

// Cópia em memória (hoje e próximos dias) para a distribuição na tela, que é síncrona.
let weeklyCache = new Map<string, Record<string, Periods>>();
let daysCache = new Map<string, Periods>();
let enforced = false; // escala desligada: ninguém é pulado por horário

const shift = (date: string, days: number) => { const d = new Date(`${date}T12:00:00Z`); d.setUTCDate(d.getUTCDate() + days); return d.toISOString().slice(0, 10); };
export const weekdayOf = (date: string) => new Date(`${date}T12:00:00Z`).getUTCDay();

/** Mesma regra de f5_on_duty no banco: sem escala = no horário; turno pode virar a noite. */
export const isOnDuty = (collaboratorId: string, date: string = todayBR(), time: string = new Intl.DateTimeFormat('en-GB', { timeZone: 'America/Sao_Paulo', hour: '2-digit', minute: '2-digit' }).format(new Date())) => {
  const weekly = weeklyCache.get(collaboratorId);
  const periodsOf = (day: string) => daysCache.get(`${collaboratorId}|${day}`)
    ?? (weekly && Object.keys(weekly).length ? weekly[String(weekdayOf(day))] ?? [] : null);
  const today = enforced ? periodsOf(date) : null;
  if (today === null) return true;
  const covers = (periods: Periods, overnightOnly: boolean) => periods.some((a, i) => {
    if (i % 2) return false;
    const b = periods[i + 1];
    return overnightOnly ? b <= a && time < b : time >= a && (b <= a || time < b);
  });
  return covers(today, false) || covers(periodsOf(shift(date, -1)) ?? [], true);
};

/** Quem pode receber agora: sem folga e no horário; se ninguém estiver no horário, só tira quem está de folga. */
export const availableNow = <T extends { id: string }>(people: T[], date?: string, time?: string): T[] => {
  const working = people.filter(p => !isOnLeave(p.id, date));
  const onDuty = working.filter(p => isOnDuty(p.id, date, time));
  return onDuty.length ? onDuty : working;
};

// Demonstração: sem banco, a escala fica só na memória da aba
const demo = { schedules: [] as WorkSchedule[], days: [] as ScheduleDay[], enforce: false };

export const workScheduleService = {
  async list(masterId: string, from: string, to: string): Promise<{ schedules: WorkSchedule[]; days: ScheduleDay[] }> {
    if (isDemoMode) return { schedules: [...demo.schedules], days: demo.days.filter(d => d.day >= from && d.day <= to) };
    if (!isSupabaseConfigured || !masterId) return { schedules: [], days: [] };
    const [s, d] = await Promise.all([
      supabase.from('work_schedules').select('collaborator_id, regime, weekly').eq('master_id', masterId),
      supabase.from('work_schedule_days').select('collaborator_id, day, periods').eq('master_id', masterId).gte('day', from).lte('day', to).limit(5000),
    ]);
    if (s.error) throw s.error;
    if (d.error) throw d.error;
    return {
      schedules: (s.data || []).map(r => ({ collaboratorId: r.collaborator_id, regime: r.regime, weekly: r.weekly || {} })),
      days: (d.data || []).map(r => ({ collaboratorId: r.collaborator_id, day: r.day, periods: r.periods || [] })),
    };
  },
  async isEnforced(masterId: string): Promise<boolean> {
    if (isDemoMode) return demo.enforce;
    if (!isSupabaseConfigured || !masterId) return false;
    const { data, error } = await supabase.from('work_schedule_settings').select('enforce').eq('master_id', masterId).maybeSingle();
    if (error) throw error;
    return Boolean(data?.enforce);
  },
  async setEnforced(masterId: string, enforce: boolean) {
    if (isDemoMode) { demo.enforce = enforce; return; }
    const { error } = await supabase.from('work_schedule_settings').upsert({ master_id: masterId, enforce, updated_at: new Date().toISOString() });
    if (error) throw error;
  },
  /** Atualiza a cópia usada pela distribuição na tela. */
  async refreshCache(masterId: string) {
    const today = todayBR();
    const [{ schedules, days }, enforce] = await Promise.all([this.list(masterId, shift(today, -1), shift(today, 60)), this.isEnforced(masterId)]);
    enforced = enforce;
    weeklyCache = new Map(schedules.map(s => [s.collaboratorId, s.weekly]));
    daysCache = new Map(days.map(d => [`${d.collaboratorId}|${d.day}`, d.periods]));
  },
  async save(masterId: string, s: WorkSchedule) {
    if (isDemoMode) { demo.schedules = [...demo.schedules.filter(x => x.collaboratorId !== s.collaboratorId), s]; return; }
    const { error } = await supabase.from('work_schedules')
      .upsert({ collaborator_id: s.collaboratorId, master_id: masterId, regime: s.regime, weekly: s.weekly, updated_at: new Date().toISOString() });
    if (error) throw error;
  },
  async clear(masterId: string, collaboratorId: string) {
    if (isDemoMode) { demo.schedules = demo.schedules.filter(x => x.collaboratorId !== collaboratorId); return; }
    const { error } = await supabase.from('work_schedules').delete().eq('master_id', masterId).eq('collaborator_id', collaboratorId);
    if (error) throw error;
  },
  /** periods null = o dia volta a seguir a semana padrão. */
  async setDay(masterId: string, collaboratorId: string, day: string, periods: Periods | null) {
    if (isDemoMode) {
      demo.days = demo.days.filter(x => x.collaboratorId !== collaboratorId || x.day !== day);
      if (periods !== null) demo.days.push({ collaboratorId, day, periods });
      return;
    }
    const { error } = periods === null
      ? await supabase.from('work_schedule_days').delete().eq('master_id', masterId).eq('collaborator_id', collaboratorId).eq('day', day)
      : await supabase.from('work_schedule_days').upsert({ collaborator_id: collaboratorId, day, master_id: masterId, periods });
    if (error) throw error;
  },
};
