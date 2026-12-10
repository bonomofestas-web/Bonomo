import { supabase, isSupabaseConfigured } from '../lib/supabase';

/** Visualização personalizada do Kanban de um funil. Só filtra/ordena etapas; nunca libera lead ou etapa. */
export interface FunnelView {
  id: string;
  funnelId: string;
  ownerId: string;
  name: string;
  stageIds: string[];
  filters: Record<string, unknown>;
  visibility: 'private' | 'shared';
  isDefault: boolean;
  position: number;
}

const COLS = 'id, funnel_id, owner_id, name, stage_ids, filters, visibility, is_default, position';
const map = (r: any): FunnelView => ({
  id: r.id, funnelId: r.funnel_id, ownerId: r.owner_id, name: r.name,
  stageIds: Array.isArray(r.stage_ids) ? r.stage_ids.map(String) : [],
  filters: r.filters && typeof r.filters === 'object' ? r.filters : {},
  visibility: r.visibility === 'shared' ? 'shared' : 'private', isDefault: Boolean(r.is_default), position: Number(r.position) || 0,
});

export const funnelViewService = {
  async list(funnelId: string): Promise<FunnelView[]> {
    if (!isSupabaseConfigured || !funnelId) return [];
    const { data, error } = await supabase.from('funnel_views').select(COLS).eq('funnel_id', funnelId).order('position').order('created_at');
    if (error) return []; // tabela ainda não migrada
    return (data || []).map(map);
  },
  async save(masterId: string, ownerId: string, v: { id?: string; funnelId: string; name: string; stageIds: string[]; visibility: 'private' | 'shared'; isDefault?: boolean; position?: number; filters?: Record<string, unknown> }): Promise<FunnelView> {
    const row: Record<string, unknown> = {
      master_id: masterId, owner_id: ownerId, funnel_id: v.funnelId, name: v.name.trim().slice(0, 40), stage_ids: v.stageIds, filters: v.filters || {},
      visibility: v.visibility, is_default: Boolean(v.isDefault && v.visibility === 'shared'), updated_at: new Date().toISOString(),
    };
    if (v.position !== undefined) row.position = v.position;
    if (row.is_default) {
      // só uma padrão por funil
      await supabase.from('funnel_views').update({ is_default: false }).eq('funnel_id', v.funnelId).eq('is_default', true).neq('id', v.id || '00000000-0000-0000-0000-000000000000');
    }
    const q = v.id
      ? supabase.from('funnel_views').update(row).eq('id', v.id).select(COLS).single()
      : supabase.from('funnel_views').insert(row).select(COLS).single();
    const { data, error } = await q;
    if (error) throw new Error(/row-level security/i.test(error.message) ? 'Sem permissão para compartilhar esta visualização com a equipe.' : error.message);
    return map(data);
  },
  async remove(id: string): Promise<void> {
    const { error } = await supabase.from('funnel_views').delete().eq('id', id);
    if (error) throw new Error(error.message);
  },
};
