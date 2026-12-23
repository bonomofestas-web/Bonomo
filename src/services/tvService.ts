// Modo TV (lado do portal): cadastro das telas e pre-visualizacao. Tudo escopado por master_id (e travado por RLS).
import { supabase, isSupabaseConfigured as isBackendConfigured } from '../lib/supabase';
import { isDemoAccount } from '../demo/demoMode';
/** Na conta de demonstração o "banco" é um simulador em memória (src/demo/demoRest.ts). */
const isSupabaseConfigured = isBackendConfigured || isDemoAccount;
import { mergeRules, type TvData, type TvFill, type TvRules, type TvScreenView, type TvSlide, type TvWaiting } from '../types/tv';

export interface TvScreen extends TvScreenView {
  id: string;
  masterId: string;
  venueIds: string[];
  shareToken: string;
  linkEnabled: boolean;
  position: number;
}

const COLUMNS = 'id, master_id, name, venue_ids, theme, slides, rules, audio_url, audio_volume, share_token, link_enabled, position';

const mapScreen = (r: any): TvScreen => ({
  id: r.id,
  masterId: r.master_id,
  name: r.name,
  venueIds: r.venue_ids || [],
  theme: r.theme === 'light' ? 'light' : 'dark',
  slides: Array.isArray(r.slides) ? r.slides : [],
  rules: mergeRules(r.rules),
  audioUrl: r.audio_url || undefined,
  audioVolume: r.audio_volume ?? 40,
  shareToken: r.share_token,
  linkEnabled: r.link_enabled !== false,
  position: r.position ?? 0,
});

export const tvLink = (screen: Pick<TvScreen, 'shareToken'>) => `${window.location.origin}/tv/${screen.shareToken}`;

const newToken = () => Array.from(crypto.getRandomValues(new Uint8Array(32)), b => b.toString(16).padStart(2, '0')).join('');

/** Audio guardado para os avisos. */
export interface TvMedia { id: string; name: string; url: string; duration?: number }

const mapMedia = (r: any): TvMedia => ({ id: r.id, name: r.name, url: r.url, duration: r.duration_seconds ?? undefined });

export const tvService = {
  async listMedia(masterId: string): Promise<TvMedia[]> {
    if (!isSupabaseConfigured || !masterId) return [];
    const { data, error } = await supabase.from('tv_media').select('id, name, url, duration_seconds').eq('master_id', masterId).order('created_at', { ascending: false });
    if (error) throw new Error(error.message);
    return (data || []).map(mapMedia);
  },

  async addMedia(masterId: string, media: Omit<TvMedia, 'id'>): Promise<TvMedia> {
    const { data, error } = await supabase.from('tv_media')
      .insert({ master_id: masterId, name: media.name, url: media.url, duration_seconds: media.duration ? Math.round(media.duration) : null })
      .select('id, name, url, duration_seconds').single();
    if (error) throw new Error(error.message);
    return mapMedia(data);
  },

  async deleteMedia(masterId: string, id: string): Promise<void> {
    const { error } = await supabase.from('tv_media').delete().eq('id', id).eq('master_id', masterId);
    if (error) throw new Error(error.message);
  },

  async listScreens(masterId: string): Promise<TvScreen[]> {
    if (!isSupabaseConfigured || !masterId) return [];
    const { data, error } = await supabase.from('tv_screens').select(COLUMNS).eq('master_id', masterId).order('position').order('created_at');
    if (error) throw new Error(error.message);
    return (data || []).map(mapScreen);
  },

  async saveScreen(screen: Omit<TvScreen, 'id' | 'shareToken' | 'linkEnabled'> & { id?: string }): Promise<TvScreen> {
    const row = {
      master_id: screen.masterId,
      name: screen.name,
      venue_ids: screen.venueIds,
      theme: screen.theme,
      slides: screen.slides,
      rules: screen.rules,
      audio_url: screen.audioUrl || null,
      audio_volume: screen.audioVolume,
      position: screen.position,
      updated_at: new Date().toISOString(),
    };
    const q = screen.id
      ? supabase.from('tv_screens').update(row).eq('id', screen.id).eq('master_id', screen.masterId)
      : supabase.from('tv_screens').insert({ ...row, share_token: newToken() });
    const { data, error } = await q.select(COLUMNS).single();
    if (error) throw new Error(error.message);
    return mapScreen(data);
  },

  /** Liga/desliga o link ou gera outro (o antigo para de funcionar). */
  async setLink(masterId: string, id: string, change: { enabled?: boolean; renew?: boolean }): Promise<TvScreen> {
    const patch: Record<string, unknown> = { updated_at: new Date().toISOString() };
    if (change.enabled !== undefined) patch.link_enabled = change.enabled;
    if (change.renew) patch.share_token = newToken();
    const { data, error } = await supabase.from('tv_screens').update(patch).eq('id', id).eq('master_id', masterId).select(COLUMNS).single();
    if (error) throw new Error(error.message);
    return mapScreen(data);
  },

  async deleteScreen(masterId: string, id: string): Promise<void> {
    const { error } = await supabase.from('tv_screens').delete().eq('id', id).eq('master_id', masterId);
    if (error) throw new Error(error.message);
  },

  /** Numeros reais para o editor, calculados pelo mesmo servidor que atende a TV. */
  async preview(venueIds: string[], slides: TvSlide[], rules: TvRules): Promise<{ data: TvData; waiting: TvWaiting[]; fills: TvFill[] }> {
    const { data: session } = await supabase.auth.getSession();
    const res = await fetch('/api/tv', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${session.session?.access_token || ''}` },
      body: JSON.stringify({ preview: { venueIds, slides, rules } }),
    });
    const body = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(body.error || 'Não foi possível carregar os números.');
    return body;
  },
};
