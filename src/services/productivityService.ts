import { supabase, isSupabaseConfigured } from '../lib/supabase';

export interface Segment { collaboratorId: string; from: number; to: number; productive: boolean; view: string; entityType: string; entityId: string; entityLabel: string; mobile: boolean }
export interface ActionRow { id: string; collaboratorId: string; leadId: string; at: number; type: string; title: string; text: string }
export interface CallEvent { id: string; collaboratorId: string; leadId: string; from: number; to: number; direction: 'in' | 'out'; status: string }
export interface DayData { segments: Segment[]; actions: ActionRow[]; calls: CallEvent[]; truncated: boolean }

const PAGE = 1000;
async function paged<T>(query: (from: number, to: number) => PromiseLike<{ data: unknown; error: unknown }>, max = 30): Promise<{ rows: T[]; truncated: boolean }> {
  const rows: T[] = [];
  for (let i = 0; i < max; i++) {
    const { data, error } = await query(i * PAGE, i * PAGE + PAGE - 1);
    if (error) throw error;
    rows.push(...((data || []) as T[]));
    if (((data as T[]) || []).length < PAGE) return { rows, truncated: false };
  }
  return { rows, truncated: true };
}

/** O dia da equipe: intervalos de uso, ações registradas e ligações. Sempre filtrado pelo Master (e pela RLS). */
export const productivityService = {
  async day(masterId: string, ids: string[], start: Date, end: Date): Promise<DayData> {
    if (!isSupabaseConfigured || !masterId || !ids.length) return { segments: [], actions: [], calls: [], truncated: false };
    const from = start.toISOString();
    const to = end.toISOString();
    const [seg, act, call] = await Promise.all([
      paged<any>((a, b) => supabase.from('collaborator_activity_segments')
        .select('collaborator_id, started_at, ended_at, productive, view, entity_type, entity_id, entity_label, device')
        .eq('master_id', masterId).in('collaborator_id', ids).gte('started_at', from).lte('started_at', to).order('started_at').order('id').range(a, b)),
      paged<any>((a, b) => supabase.from('lead_activities')
        .select('id, lead_id, author_id, timestamp, type, title, text')
        .eq('master_id', masterId).in('author_id', ids).gte('timestamp', from).lte('timestamp', to).order('timestamp').order('id').range(a, b)),
      paged<any>((a, b) => supabase.from('lead_calls')
        .select('id, lead_id, collaborator_id, direction, status, started_at, duration_seconds')
        .eq('master_id', masterId).in('collaborator_id', ids).gte('started_at', from).lte('started_at', to).order('started_at').order('id').range(a, b)),
    ]);
    return {
      segments: seg.rows.map(r => ({
        collaboratorId: r.collaborator_id, from: new Date(r.started_at).getTime(), to: new Date(r.ended_at).getTime(), productive: r.productive,
        view: r.view || '', entityType: r.entity_type || 'none', entityId: r.entity_id || '', entityLabel: r.entity_label || '', mobile: String(r.device || '').startsWith('m-'),
      })),
      actions: act.rows.map(r => ({ id: r.id, collaboratorId: r.author_id, leadId: r.lead_id || '', at: new Date(r.timestamp).getTime(), type: r.type || '', title: r.title || '', text: String(r.text || '').slice(0, 160) })),
      calls: call.rows.map(r => {
        const at = new Date(r.started_at).getTime();
        return { id: r.id, collaboratorId: r.collaborator_id, leadId: r.lead_id || '', from: at, to: at + (r.duration_seconds || 0) * 1000, direction: r.direction, status: r.status };
      }),
      truncated: seg.truncated || act.truncated || call.truncated,
    };
  },

  /** Negócio de cada lead, sempre dentro do Master. */
  async leadVenues(masterId: string, ids: string[]): Promise<Record<string, string>> {
    const out: Record<string, string> = {};
    if (!isSupabaseConfigured || !masterId) return out;
    for (let i = 0; i < ids.length; i += 200) {
      const { data } = await supabase.from('leads').select('id, venue_id').eq('master_id', masterId).in('id', ids.slice(i, i + 200));
      (data || []).forEach(r => { out[r.id as string] = (r.venue_id as string) || ''; });
    }
    // conversas do pós-venda ficam no cadastro de cliente
    const rest = ids.filter(id => out[id] === undefined);
    for (let i = 0; i < rest.length; i += 200) {
      const { data } = await supabase.from('clients').select('id, venue_id').eq('master_id', masterId).in('id', rest.slice(i, i + 200));
      (data || []).forEach(r => { out[r.id as string] = (r.venue_id as string) || ''; });
    }
    return out;
  },

  /** Nomes dos leads que não estão carregados na tela. */
  async leadNames(masterId: string, ids: string[]): Promise<Record<string, string>> {
    const out: Record<string, string> = {};
    if (!isSupabaseConfigured || !masterId) return out;
    for (let i = 0; i < ids.length; i += 200) {
      const { data } = await supabase.from('leads').select('id, name').eq('master_id', masterId).in('id', ids.slice(i, i + 200));
      (data || []).forEach(r => { out[r.id as string] = (r.name as string) || ''; });
    }
    // atendimento de pós-venda: o cadastro é de cliente
    const rest = ids.filter(id => !out[id]);
    for (let i = 0; i < rest.length; i += 200) {
      const { data } = await supabase.from('clients').select('id, name').eq('master_id', masterId).in('id', rest.slice(i, i + 200));
      (data || []).forEach(r => { out[r.id as string] = (r.name as string) || ''; });
    }
    return out;
  },
};
