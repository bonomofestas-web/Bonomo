import { useEffect, useState } from 'react';
import { supabase } from '../lib/supabase';

/** Estado dos limites do plano da conta ativa (só os que têm limite). Quem calcula é o banco (my_limit_state). */
export type LimitState = Record<string, { limit: number; used: number }>;
export const LIMITS_REFRESH_EVENT = 'f5:limits-refresh';
export const refreshLimits = () => window.dispatchEvent(new Event(LIMITS_REFRESH_EVENT));

export const LIMIT_NAMES: Record<string, string> = {
  users: 'colaboradores', venues: 'negócios', funnels: 'funis', whatsapp: 'números de WhatsApp', agents: 'avatares', leads: 'leads', contacts: 'contatos',
  conversations: 'conversas do mês', call_numbers: 'números para ligação', workspaces: 'espaços de trabalho',
};

/** Limite 0 = o plano não contempla o recurso: isso não é limite estourado (não avisa nem bloqueia como tal). */
export const limitReached = (s: LimitState | null, key: string) => Boolean(s?.[key] && s[key].limit > 0 && s[key].used >= s[key].limit);

let cache: LimitState | null = null;
const load = async (): Promise<LimitState | null> => {
  const { data, error } = await supabase.rpc('my_limit_state');
  if (error || !data) return cache;
  cache = data as LimitState;
  return cache;
};

/** Lê o estado dos limites e renova a cada 3 minutos (ou ao receber f5:limits-refresh). */
export const useLimitState = (): LimitState | null => {
  const [state, setState] = useState<LimitState | null>(cache);
  useEffect(() => {
    let on = true;
    const run = () => { void load().then(s => { if (on) setState(s ? { ...s } : s); }); };
    run();
    const t = window.setInterval(run, 3 * 60_000);
    window.addEventListener(LIMITS_REFRESH_EVENT, run);
    return () => { on = false; window.clearInterval(t); window.removeEventListener(LIMITS_REFRESH_EVENT, run); };
  }, []);
  return state;
};

export type HeldLeads = { count: number; overage_pct: number; items: { id: string; name: string | null; phone: string | null; preview: string | null; created_at: string }[] };
export const heldLeadsService = {
  async get(): Promise<HeldLeads | null> {
    const { data, error } = await supabase.rpc('my_held_leads');
    return error ? null : (data as HeldLeads);
  },
  async release(): Promise<number> {
    const { data, error } = await supabase.rpc('held_leads_release');
    if (error) throw new Error(error.message);
    refreshLimits();
    return Number(data) || 0;
  },
  async discard(): Promise<number> {
    const { data, error } = await supabase.rpc('held_leads_discard');
    if (error) throw new Error(error.message);
    return Number(data) || 0;
  },
};
