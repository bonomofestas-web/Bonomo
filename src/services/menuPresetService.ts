import { supabase, isSupabaseConfigured } from '../lib/supabase';

/** Seções do menu lateral que podem ser reordenadas/escondidas por preset. */
export type MenuSectionId = 'workspace' | 'communication' | 'comercial' | 'pos_venda' | 'financeiro' | 'gerencia' | 'marketing' | 'diretoria';

export const MENU_SECTION_LABELS: Record<MenuSectionId, string> = {
  workspace: 'Workspace', communication: 'Comunicação', comercial: 'Comercial', pos_venda: 'Pós-Venda',
  financeiro: 'Financeiro', gerencia: 'Gerência', marketing: 'Marketing', diretoria: 'Diretoria',
};

export const ALL_MENU_SECTIONS: MenuSectionId[] = ['workspace', 'communication', 'comercial', 'pos_venda', 'financeiro', 'gerencia', 'marketing', 'diretoria'];

export interface MenuPreset { id: string; name: string; sections: MenuSectionId[]; hidden: MenuSectionId[]; builtIn?: boolean }

/** Presets prontos. `sections` = ordem; o que não está na lista fica escondido. */
export const BUILT_IN_MENU_PRESETS: MenuPreset[] = [
  { id: 'geral', name: 'Geral', sections: ALL_MENU_SECTIONS, hidden: [], builtIn: true },
  { id: 'comercial', name: 'Comercial', sections: ['workspace', 'communication', 'comercial'], hidden: [], builtIn: true },
  { id: 'pos_venda', name: 'Pós-venda', sections: ['workspace', 'communication', 'pos_venda'], hidden: [], builtIn: true },
  { id: 'marketing', name: 'Marketing', sections: ['workspace', 'marketing'], hidden: [], builtIn: true },
  { id: 'financeiro', name: 'Financeiro', sections: ['workspace', 'financeiro', 'communication'], hidden: [], builtIn: true },
  { id: 'gerencia', name: 'Diretoria e Gerência', sections: ['workspace', 'gerencia', 'comercial', 'pos_venda', 'financeiro', 'communication', 'marketing', 'diretoria'], hidden: [], builtIn: true },
];

const activeKey = (userId: string) => `f5_menu_preset_${userId}`;
const cacheKey = (userId: string) => `f5_menu_presets_cache_${userId}`;
const isSection = (v: unknown): v is MenuSectionId => ALL_MENU_SECTIONS.includes(v as MenuSectionId);

const fromRow = (r: any): MenuPreset => ({
  id: r.id, name: r.name,
  sections: (Array.isArray(r.sections) ? r.sections : []).filter(isSection),
  hidden: (Array.isArray(r.hidden) ? r.hidden : []).filter(isSection),
});

export const menuPresetService = {
  getActiveId(userId: string): string {
    try { return localStorage.getItem(activeKey(userId)) || 'geral'; } catch { return 'geral'; }
  },
  setActiveId(userId: string, id: string) {
    try { localStorage.setItem(activeKey(userId), id); } catch { /* sem armazenamento local */ }
    // avisa as outras telas (ex.: Início) para se adaptarem ao preset
    try { window.dispatchEvent(new CustomEvent('f5:menu-preset-changed')); } catch { /* ignore */ }
  },
  /** Seções do preset ativo (prontos ou pessoais do cache). Geral = todas. */
  getActiveSections(userId: string): MenuSectionId[] {
    const id = this.getActiveId(userId);
    const preset = BUILT_IN_MENU_PRESETS.find(p => p.id === id) || this.getCached(userId).find(p => p.id === id);
    return preset?.sections?.length ? preset.sections : ALL_MENU_SECTIONS;
  },
  getCached(userId: string): MenuPreset[] {
    try { return (JSON.parse(localStorage.getItem(cacheKey(userId)) || '[]') as any[]).map(fromRow); } catch { return []; }
  },
  async list(userId: string): Promise<MenuPreset[]> {
    if (!isSupabaseConfigured || !userId) return [];
    const { data, error } = await supabase.from('user_menu_presets').select('id, name, sections, hidden').eq('user_id', userId).order('created_at');
    if (error) return this.getCached(userId); // tabela ainda não migrada: usa o cache
    try { localStorage.setItem(cacheKey(userId), JSON.stringify(data || [])); } catch { /* ignore */ }
    try { window.dispatchEvent(new CustomEvent('f5:menu-preset-changed')); } catch { /* ignore */ }
    return (data || []).map(fromRow);
  },
  async save(masterId: string, userId: string, preset: { id?: string; name: string; sections: MenuSectionId[] }): Promise<MenuPreset> {
    const row = { master_id: masterId, user_id: userId, name: preset.name.trim().slice(0, 40), sections: preset.sections, updated_at: new Date().toISOString() };
    const q = preset.id
      ? supabase.from('user_menu_presets').update(row).eq('id', preset.id).select('id, name, sections, hidden').single()
      : supabase.from('user_menu_presets').insert(row).select('id, name, sections, hidden').single();
    const { data, error } = await q;
    if (error) throw new Error(error.message);
    return fromRow(data);
  },
  async remove(id: string): Promise<void> {
    const { error } = await supabase.from('user_menu_presets').delete().eq('id', id);
    if (error) throw new Error(error.message);
  },
};
