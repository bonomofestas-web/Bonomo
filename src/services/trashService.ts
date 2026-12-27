import { supabase, isSupabaseConfigured } from '../lib/supabase';

/** Arquivados: leads e funis excluídos ficam 30 dias e podem voltar. O banco filtra pela conta. */
export interface TrashItem {
  id: string;
  kind: 'lead' | 'funnel';
  title: string | null;
  subtitle: string | null;
  source: 'app' | 'fiore';
  deleted_by_name: string | null;
  deleted_at: string;
  expires_at: string;
}

export const trashService = {
  async list(): Promise<TrashItem[]> {
    if (!isSupabaseConfigured) return [];
    const { data, error } = await supabase.rpc('f5_trash_list');
    if (error) throw new Error(error.message);
    return (data || []) as TrashItem[];
  },

  async restore(id: string): Promise<void> {
    const { error } = await supabase.rpc('f5_trash_restore', { p_id: id });
    if (error) throw new Error(error.message);
  },

  async purge(id: string): Promise<void> {
    const { error } = await supabase.rpc('f5_trash_purge', { p_id: id });
    if (error) throw new Error(error.message);
  },
};
