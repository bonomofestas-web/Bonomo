import { useEffect, useState } from 'react';
import { supabase, isSupabaseConfigured } from '../lib/supabase';
import { useAdminState } from '../context/AdminStateContext';

export interface Avatar { id: string; name: string; avatarUrl?: string; active: boolean; funnelIds: string[] }

const cache = new Map<string, { at: number; list: Promise<Avatar[]> }>();

const load = async (masterId: string): Promise<Avatar[]> => {
  const { data } = await supabase.from('collaborators').select('id, name, avatar_url, active, agent_funnel_ids, agent_config')
    .eq('master_id', masterId).eq('is_agent', true).order('name');
  // o resumidor não é um avatar de atendimento
  return (data || []).filter((a: any) => a.agent_config?.role !== 'summarizer')
    .map((a: any) => ({ id: a.id, name: a.name, avatarUrl: a.avatar_url || undefined, active: a.active !== false, funnelIds: a.agent_funnel_ids || [] }));
};

/** Avatares de IA da conta (eles não entram na lista de colaboradores). Cache curto compartilhado. */
export const useAvatars = (): Avatar[] => {
  const { currentUser } = useAdminState();
  const masterId = currentUser?.masterId || currentUser?.id || '';
  const [avatars, setAvatars] = useState<Avatar[]>([]);
  useEffect(() => {
    if (!isSupabaseConfigured || !masterId) return;
    let alive = true;
    let entry = cache.get(masterId);
    if (!entry || Date.now() - entry.at > 60_000) { entry = { at: Date.now(), list: load(masterId) }; cache.set(masterId, entry); }
    void entry.list.then(list => { if (alive) setAvatars(list); });
    return () => { alive = false; };
  }, [masterId]);
  return avatars;
};
