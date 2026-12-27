import { isDemoMode } from '../demo/demoMode';
import { supabase, isSupabaseConfigured } from '../lib/supabase';

export interface UsageDay {
  collaboratorId: string;
  day: string;              // yyyy-mm-dd
  onlineSeconds: number;
  productiveSeconds: number;
  byView: Record<string, number>; // segundos produtivos por tela
  /** Entrada e saída do dia (ms). */
  firstSeen?: number | null; lastSeen?: number | null;
}

/**
 * Antes destes dias o tempo de uso nao e confiavel e aparece como "indefinido" no dashboard (nada e apagado do banco).
 * Conferido nos dados de producao em 21/12/2026:
 * - produtivo: a medicao entrou em producao em 13/12 as 17h46 (dia parcial); de 14/12 em diante vale.
 * - online: ate 19/12 a aba esquecida aberta contava (ha registros desde 00h) e a aba em segundo plano perdia tempo;
 *   as regras atuais (parada de 15 min, aba em segundo plano) foram ao ar em 19/12 as 14h20, entao o 1o dia inteiro e 20/12.
 */
/** Intervalo de uso: f/t = início e fim (ISO), p = produtivo, v = tela, et/ei/el = registro aberto. */
export interface ActivitySegment { f: string; t: string; p: boolean; v: string; et: string; ei: string | null; el: string | null }

export const USAGE_PRODUCTIVE_FROM = '2026-12-14';
export const USAGE_ONLINE_FROM = '2026-12-20';

/** Tempo de uso: gravacao so pela funcao do banco (usa o usuario logado); leitura filtrada pelo Master. */
export const usageService = {
  /** O banco soma no total do dia so o pedaco que nenhum outro aparelho da pessoa ja contou. */
  async addSegments(segments: ActivitySegment[], device: string, me: string): Promise<boolean> {
    if (!isSupabaseConfigured || !segments.length) return true;
    const { error } = await supabase.rpc('f5_activity_add', { p_segments: segments, p_device: device, p_now: new Date().toISOString(), p_me: me });
    return !error;
  },

  /** Primeiro dia com medicao no Master (antes disso o tempo online e indefinido). */
  async firstDay(masterId: string): Promise<string | null> {
    if (isDemoMode) return (JSON.parse(localStorage.getItem('f5_demo_usage') || '[]') as UsageDay[]).map(r => r.day).sort()[0] || null;
    if (!isSupabaseConfigured || !masterId) return null;
    const { data } = await supabase.from('collaborator_usage_daily').select('day').eq('master_id', masterId).order('day', { ascending: true }).limit(1);
    return data?.[0]?.day || null;
  },

  async list(masterId: string, fromDay: string, toDay: string): Promise<UsageDay[]> {
    if (isDemoMode) return (JSON.parse(localStorage.getItem('f5_demo_usage') || '[]') as UsageDay[]).filter(r => r.day >= fromDay && r.day <= toDay);
    if (!isSupabaseConfigured || !masterId) return [];
    const { data, error } = await supabase
      .from('collaborator_usage_daily')
      .select('collaborator_id, day, online_seconds, productive_seconds, by_view, first_seen_at, last_seen_at')
      .eq('master_id', masterId)
      .gte('day', fromDay)
      .lte('day', toDay)
      .order('day', { ascending: false })
      .limit(5000);
    if (error) return [];
    return (data || []).map((r: any) => ({
      collaboratorId: r.collaborator_id, day: r.day, onlineSeconds: r.online_seconds || 0,
      productiveSeconds: r.productive_seconds || 0, byView: r.by_view || {},
      firstSeen: r.first_seen_at ? Date.parse(r.first_seen_at) : null, lastSeen: r.last_seen_at ? Date.parse(r.last_seen_at) : null,
    }));
  },
};
