import { isDemoMode } from '../demo/demoMode';
import { supabase, isSupabaseConfigured } from '../lib/supabase';

const TTL_MS = 5 * 60_000;
let cache: { at: number; value: Promise<string[]> } | null = null;

/** Agentes de IA do Master logado (o banco escopa pelo proprio login). */
export const agentIdsService = {
  list(): Promise<string[]> {
    if (isDemoMode || !isSupabaseConfigured) return Promise.resolve([]);
    if (cache && Date.now() - cache.at < TTL_MS) return cache.value;
    const value = Promise.resolve(supabase.rpc('f5_agent_ids')).then(({ data, error }) => {
      if (error) { cache = null; return []; }
      return (data || []) as string[];
    });
    cache = { at: Date.now(), value };
    return value;
  },
};
