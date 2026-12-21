import { isSupabaseConfigured, supabase } from '../lib/supabase';

/** Personalização dos dashboards, por conta (master), pessoa e tela. Guarda no banco; o navegador só acelera a abertura. */
const cacheKey = (m: string, u: string, s: string) => `f5_dash_pref_${m}_${u}_${s}`;

export const dashboardPrefsService = {
  readCache<T>(masterId: string, userId: string, scope: string): T | null {
    try { const raw = localStorage.getItem(cacheKey(masterId, userId, scope)); return raw ? (JSON.parse(raw) as T) : null; } catch { return null; }
  },
  writeCache(masterId: string, userId: string, scope: string, value: unknown) {
    try { if (value === null) localStorage.removeItem(cacheKey(masterId, userId, scope)); else localStorage.setItem(cacheKey(masterId, userId, scope), JSON.stringify(value)); } catch { /* sem armazenamento */ }
  },
  async load<T>(masterId: string, userId: string, scope: string): Promise<T | null | undefined> {
    if (!isSupabaseConfigured || !masterId || !userId) return undefined;
    const { data, error } = await supabase.from('dashboard_prefs').select('config').eq('master_id', masterId).eq('user_id', userId).eq('scope', scope).maybeSingle();
    if (error) return undefined;
    return data ? ((data.config as { v?: T }).v ?? null) : null;
  },
  async save(masterId: string, userId: string, scope: string, value: unknown) {
    if (!isSupabaseConfigured || !masterId || !userId) return;
    if (value === null) { await supabase.from('dashboard_prefs').delete().eq('master_id', masterId).eq('user_id', userId).eq('scope', scope); return; }
    await supabase.from('dashboard_prefs').upsert({ master_id: masterId, user_id: userId, scope, config: { v: value }, updated_at: new Date().toISOString() });
  },
};
