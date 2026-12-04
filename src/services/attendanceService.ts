import { useEffect, useState } from 'react';
import { supabase, isSupabaseConfigured } from '../lib/supabase';

/** Número prioritário por atendente, esteira de agentes do funil e comparativo humano x agente. */

export interface AttendanceConfig { wheel: string[]; onMove: 'keep' | 'reroll' | 'agent'; onMoveAgent: string }
export interface AttendanceReportRow {
  starter: 'human' | 'agent'; agent_name: string | null; leads: number; replied: number;
  visits: number; contracts: number; handoffs: number; first_reply_minutes: number | null;
}

// funil -> (atendente -> número). A RLS já limita ao Master logado.
const cache = new Map<string, Record<string, string>>();
const pending = new Map<string, Promise<Record<string, string>>>();

async function loadNumbers(funnelId: string, force = false): Promise<Record<string, string>> {
  if (!isSupabaseConfigured || !funnelId) return {};
  if (!force && cache.has(funnelId)) return cache.get(funnelId)!;
  if (!force && pending.has(funnelId)) return pending.get(funnelId)!;
  const p = (async () => {
    const { data, error } = await supabase.from('funnel_attendant_numbers').select('collaborator_id, source_id').eq('funnel_id', funnelId);
    pending.delete(funnelId);
    if (error) return {};
    const map = Object.fromEntries((data || []).map((r: any) => [r.collaborator_id, r.source_id])) as Record<string, string>;
    cache.set(funnelId, map);
    return map;
  })();
  pending.set(funnelId, p);
  return p;
}

type LeadRef = { funnelId?: string; sdrId?: string; closerId?: string } | null | undefined;

/** Usuário logado (se for responsável pelo lead), senão SDR, senão Closer. */
function pick(map: Record<string, string>, lead: LeadRef, userId?: string): string | undefined {
  const responsible = [lead?.sdrId, lead?.closerId].filter(Boolean) as string[];
  const order = userId && responsible.includes(userId) ? [userId, ...responsible] : responsible;
  return order.map(id => map[id]).find(Boolean);
}

export function cachedAttendantSourceId(lead: LeadRef, userId?: string): string | undefined {
  if (!lead?.funnelId) return undefined;
  void loadNumbers(lead.funnelId);
  return pick(cache.get(lead.funnelId) || {}, lead, userId);
}

export function useAttendantSourceId(lead: LeadRef, userId?: string): string | undefined {
  const funnelId = lead?.funnelId || '';
  const [loaded, setLoaded] = useState<{ funnelId: string; map: Record<string, string> }>({ funnelId: '', map: {} });
  useEffect(() => {
    let alive = true;
    void loadNumbers(funnelId).then(map => { if (alive) setLoaded({ funnelId, map }); });
    return () => { alive = false; };
  }, [funnelId]);
  return loaded.funnelId === funnelId ? pick(loaded.map, lead, userId) : undefined;
}

export const attendanceService = {
  numbers: (funnelId: string) => loadNumbers(funnelId, true),

  async setNumber(masterId: string, funnelId: string, collaboratorId: string, sourceId: string) {
    const q = sourceId
      ? supabase.from('funnel_attendant_numbers').upsert({ master_id: masterId, funnel_id: funnelId, collaborator_id: collaboratorId, source_id: sourceId, updated_at: new Date().toISOString() })
      : supabase.from('funnel_attendant_numbers').delete().eq('funnel_id', funnelId).eq('collaborator_id', collaboratorId);
    const { error } = await q;
    if (error) throw error;
    cache.delete(funnelId);
  },

  /** Pessoas e agentes ativos do Master (agentes não aparecem na lista de equipe do app). */
  async people(masterId: string) {
    const { data, error } = await supabase.from('collaborators')
      .select('id, name, role, active, is_agent, agent_funnel_ids, venue_id, avatar_url').or(`master_id.eq.${masterId},id.eq.${masterId}`).order('name');
    if (error) throw error;
    return (data || []).filter((c: any) => c.active !== false) as { id: string; name: string; is_agent?: boolean; agent_funnel_ids?: string[]; venue_id?: string | null; avatar_url?: string | null }[];
  },

  async config(funnelId: string, venueId: string): Promise<AttendanceConfig> {
    const { data, error } = await supabase.from('funnel_attendance_config')
      .select('wheel, on_move, on_move_agent').eq('funnel_id', funnelId).eq('venue_id', venueId).maybeSingle();
    if (error) throw error;
    return { wheel: data?.wheel || [], onMove: data?.on_move || 'keep', onMoveAgent: data?.on_move_agent || '' };
  },

  async saveConfig(masterId: string, funnelId: string, venueId: string, c: AttendanceConfig) {
    const { error } = await supabase.from('funnel_attendance_config').upsert({
      master_id: masterId, funnel_id: funnelId, venue_id: venueId, wheel: c.wheel,
      on_move: c.onMove, on_move_agent: c.onMoveAgent || null, updated_at: new Date().toISOString(),
    });
    if (error) throw error;
  },

  async report(funnelId: string, venueId: string, days: number): Promise<AttendanceReportRow[]> {
    const { data, error } = await supabase.rpc('f5_attendance_report', { p_funnel: funnelId, p_venue: venueId, p_days: days });
    if (error) throw error;
    return (data || []) as AttendanceReportRow[];
  },
};
