import { supabase, isSupabaseConfigured } from '../lib/supabase';

/** Módulos que o Master ativa por unidade (seção Diretoria). */
export type VenueModuleId = 'projetos';

export interface VenueModule {
  venueId: string;
  moduleId: VenueModuleId;
  enabled: boolean;
}

export const venueModuleService = {
  /** Módulos das unidades do Master (RLS: só o próprio tenant). */
  async list(masterId: string): Promise<VenueModule[]> {
    if (!isSupabaseConfigured || !masterId) return [];
    const { data, error } = await supabase
      .from('venue_modules')
      .select('venue_id, module_id, enabled')
      .eq('master_id', masterId);
    if (error) {
      console.error('[venueModuleService] list:', error.message);
      return [];
    }
    return (data ?? []).map((r) => ({ venueId: String(r.venue_id), moduleId: r.module_id as VenueModuleId, enabled: Boolean(r.enabled) }));
  },

  /** Ativa/desativa um módulo numa unidade (RLS: só o Master). O master_id é preenchido pelo banco a partir da unidade. */
  async set(masterId: string, venueId: string, moduleId: VenueModuleId, enabled: boolean): Promise<{ ok: boolean; error?: string }> {
    if (!isSupabaseConfigured || !masterId || !venueId) return { ok: false, error: 'Dados inválidos.' };
    const { error } = await supabase
      .from('venue_modules')
      .upsert({ master_id: masterId, venue_id: venueId, module_id: moduleId, enabled }, { onConflict: 'venue_id,module_id' });
    if (error) {
      console.error('[venueModuleService] set:', error.message);
      return { ok: false, error: 'Não foi possível salvar. Só o Master pode alterar os módulos.' };
    }
    return { ok: true };
  },
};
