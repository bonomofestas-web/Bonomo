import { supabase } from '../lib/supabase';

/** Item da lista "Em breve". O catálogo é da plataforma (tabela coming_soon_items); a Gestão edita. */
export interface ComingSoonItem {
  id: string; title: string; description: string; icon: string; status: 'em_breve' | 'em_teste'; active: boolean; sort_order: number;
  image_url: string | null; color: string | null;
}
const COLS = 'id, title, description, icon, status, active, sort_order, image_url, color';

export const comingSoonService = {
  async items(): Promise<ComingSoonItem[]> {
    const { data, error } = await supabase.from('coming_soon_items').select(COLS).order('sort_order').order('created_at');
    if (error) throw new Error('Não foi possível carregar a lista.');
    return (data || []) as ComingSoonItem[];
  },
  async platformItems(): Promise<ComingSoonItem[]> {
    const { data, error } = await supabase.rpc('platform_coming_soon_items');
    if (error) throw new Error(error.message);
    return (data as ComingSoonItem[]) || [];
  },
  async save(item: ComingSoonItem): Promise<void> {
    const { error } = await supabase.rpc('platform_coming_soon_save', { p: item });
    if (error) throw new Error(error.message);
  },
  async remove(id: string): Promise<void> {
    const { error } = await supabase.rpc('platform_coming_soon_delete', { p_id: id });
    if (error) throw new Error(error.message);
  },
};
