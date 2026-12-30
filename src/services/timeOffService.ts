import { supabase, isSupabaseConfigured } from '../lib/supabase';

import { isDemoMode } from '../demo/demoMode';

export interface TimeOff { id: string; collaboratorId: string; coverId: string; startDate: string; endDate: string; }

/** Hoje no fuso de São Paulo (AAAA-MM-DD). */
export const todayBR = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }).format(new Date());

// Cópia em memória para a distribuição na tela, que é síncrona.
let cache: { masterId: string; rows: TimeOff[] } = { masterId: '', rows: [] };

export const isOnLeave = (collaboratorId: string, date: string = todayBR()) =>
  cache.rows.some(r => r.collaboratorId === collaboratorId && r.startDate <= date && date <= r.endDate);

// Demonstração: sem banco, as folgas ficam só na memória da aba
let demo: TimeOff[] = [];

export const timeOffService = {
  /** Folgas em andamento ou futuras da conta. */
  async list(masterId: string): Promise<TimeOff[]> {
    if (isDemoMode) { cache = { masterId, rows: demo }; return demo; }
    if (!isSupabaseConfigured || !masterId) return [];
    const { data, error } = await supabase.from('collaborator_time_off')
      .select('id, collaborator_id, cover_id, start_date, end_date')
      .eq('master_id', masterId).gte('end_date', todayBR()).order('start_date');
    if (error) throw error;
    const rows = (data || []).map(r => ({ id: r.id, collaboratorId: r.collaborator_id, coverId: r.cover_id, startDate: r.start_date, endDate: r.end_date }));
    cache = { masterId, rows };
    return rows;
  },
  async add(masterId: string, collaboratorId: string, coverId: string, startDate: string, endDate: string) {
    if (isDemoMode) { demo = [...demo, { id: crypto.randomUUID(), collaboratorId, coverId, startDate, endDate }]; return; }
    const { error } = await supabase.from('collaborator_time_off')
      .insert({ master_id: masterId, collaborator_id: collaboratorId, cover_id: coverId, start_date: startDate, end_date: endDate });
    if (error) throw error;
  },
  async remove(masterId: string, id: string) {
    if (isDemoMode) { demo = demo.filter(r => r.id !== id); return; }
    const { error } = await supabase.from('collaborator_time_off').delete().eq('id', id).eq('master_id', masterId);
    if (error) throw error;
  },
};
