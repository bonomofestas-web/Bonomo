import { supabase, isSupabaseConfigured } from '../lib/supabase';

/** Presença da equipe de UMA conta (Master) para o Início da gestão. Uma leitura leve, sem Realtime. */
export type TeamPresenceState = 'active' | 'away' | 'offline';
export interface TeamPresence { collaboratorId: string; state: TeamPresenceState; view: string | null; lastSeenAt: number; sessionStartedAt: number | null }

const ONLINE_WINDOW_MS = 3 * 60 * 1000;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
let legacy = false; // banco sem as colunas state/session_started_at

export const teamActivityService = {
  async listPresence(masterId: string): Promise<TeamPresence[]> {
    if (!isSupabaseConfigured || !UUID_RE.test(masterId)) return [];
    const cols = legacy ? 'collaborator_id, view, last_seen_at' : 'collaborator_id, view, last_seen_at, state, session_started_at';
    let { data, error }: { data: any[] | null; error: any } = await supabase.from('collaborator_presence').select(cols as '*').eq('master_id', masterId).limit(300);
    if (error && !legacy && /state|session_started_at/i.test(error.message || '')) {
      legacy = true;
      ({ data, error } = await supabase.from('collaborator_presence').select('collaborator_id, view, last_seen_at').eq('master_id', masterId).limit(300));
    }
    if (error || !data) return [];
    const now = Date.now();
    return (data as any[]).map(r => {
      const seen = new Date(r.last_seen_at).getTime();
      const fresh = now - seen < ONLINE_WINDOW_MS;
      const state: TeamPresenceState = !fresh || r.state === 'offline' ? 'offline' : r.state === 'away' ? 'away' : 'active';
      return { collaboratorId: r.collaborator_id, state, view: r.view || null, lastSeenAt: seen, sessionStartedAt: r.session_started_at ? new Date(r.session_started_at).getTime() : null };
    });
  },
};
