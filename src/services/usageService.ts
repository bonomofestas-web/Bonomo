import { isDemoMode } from '../demo/demoMode';
import { supabase, isSupabaseConfigured } from '../lib/supabase';

export interface UsageDay {
  collaboratorId: string;
  day: string;              // yyyy-mm-dd
  onlineSeconds: number;
  productiveSeconds: number;
  byView: Record<string, number>; // segundos produtivos por tela
}

/** Tempo de uso: gravacao so pela funcao do banco (usa o usuario logado); leitura filtrada pelo Master. */
export const usageService = {
  async add(view: string, onlineSeconds: number, productiveSeconds: number): Promise<boolean> {
    if (!isSupabaseConfigured || onlineSeconds <= 0) return true;
    const { error } = await supabase.rpc('f5_usage_add', { p_online: Math.round(onlineSeconds), p_productive: Math.round(productiveSeconds), p_view: view });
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
      .select('collaborator_id, day, online_seconds, productive_seconds, by_view')
      .eq('master_id', masterId)
      .gte('day', fromDay)
      .lte('day', toDay)
      .order('day', { ascending: false })
      .limit(5000);
    if (error) return [];
    return (data || []).map((r: any) => ({
      collaboratorId: r.collaborator_id, day: r.day, onlineSeconds: r.online_seconds || 0,
      productiveSeconds: r.productive_seconds || 0, byView: r.by_view || {},
    }));
  },
};
