import { supabase, isSupabaseConfigured } from '../lib/supabase';

/** Central de Gestão: números da plataforma (só admin da plataforma; o banco recusa os demais). */
export interface PlatformOverview {
  masters_active: number; masters_inactive: number; venues: number; collaborators: number; auth_users: number;
  online_now: number; logins_24h: number; logins_7d: number;
  contacts: number; leads: number; clients: number; contracts: number; messages: number; messages_30d: number;
  tasks: number; whatsapp_instances: number; support_open: number;
  db_bytes: number;
  top_tables: Array<{ name: string; bytes: number; rows: number }> | null;
  storage_buckets: Array<{ name: string; files: number; bytes: number }> | null;
  measured_at: string;
}

export interface PlatformAccount {
  id: string; name: string; email: string; active: boolean; created_at: string; is_platform: boolean;
  venues: number; venue_names: string[] | null; collaborators: number; online_now: number; last_login_at: string | null;
  contacts: number; leads: number; clients: number; contracts: number; messages_30d: number; whatsapp_instances: number;
  db_bytes_approx: number;
}

export interface PlatformOnline {
  id: string; name: string; email: string; role: string; account_id: string; account_name: string | null;
  view: string | null; last_seen_at: string;
}

export interface UsageSnapshot<T = Record<string, unknown>> { data: T; taken_at: string; cached?: boolean }

export interface R2Usage {
  configured: boolean; bucket?: string; total_bytes?: number; files?: number; partial?: boolean;
  by_folder?: Record<string, { bytes: number; files: number }>;
  by_account?: Record<string, { bytes: number; files: number }>;
}

/** Limites usados nos alertas (planos atuais). Ajuste aqui se o plano mudar. */
export const PLATFORM_LIMITS = {
  supabaseDbBytes: 8 * 1024 ** 3,       // Supabase Pro: 8 GB de banco incluídos
  supabaseStorageBytes: 100 * 1024 ** 3, // Supabase Pro: 100 GB de arquivos
  supabaseEgressBytes: 250 * 1024 ** 3,  // Supabase Pro: 250 GB de tráfego/mês
  r2Bytes: 10 * 1024 ** 3,               // Cloudflare R2: 10 GB gratuitos
};

const rpc = async <T,>(fn: string): Promise<T | null> => {
  if (!isSupabaseConfigured) return null;
  const { data, error } = await supabase.rpc(fn);
  if (error) {
    console.error(`[platformService] ${fn}:`, error.message);
    return null;
  }
  return data as T;
};

const measure = async <T,>(action: 'r2' | 'supabase', force: boolean): Promise<UsageSnapshot<T> | null> => {
  const { data } = await supabase.auth.getSession();
  const token = data.session?.access_token;
  if (!token) return null;
  const r = await fetch(`/api/platform?action=${action}${force ? '&force=1' : ''}`, { headers: { Authorization: `Bearer ${token}` } });
  if (!r.ok) return null;
  return (await r.json()) as UsageSnapshot<T>;
};

export const platformService = {
  async isPlatformAdmin(): Promise<boolean> {
    return (await rpc<boolean>('f5_is_platform_admin')) === true;
  },
  overview: () => rpc<PlatformOverview>('platform_overview'),
  accounts: async () => (await rpc<PlatformAccount[]>('platform_accounts')) || [],
  online: async () => (await rpc<PlatformOnline[]>('platform_online')) || [],
  latestUsage: () => rpc<{ r2: UsageSnapshot<R2Usage> | null; supabase: UsageSnapshot | null }>('platform_latest_usage'),
  measureR2: (force = false) => measure<R2Usage>('r2', force),
  measureSupabase: (force = false) => measure<Record<string, unknown>>('supabase', force),
};

export const formatBytes = (n: number | null | undefined): string => {
  const v = Number(n || 0);
  if (v < 1024) return `${v} B`;
  const units = ['KB', 'MB', 'GB', 'TB'];
  let x = v / 1024;
  let i = 0;
  while (x >= 1024 && i < units.length - 1) { x /= 1024; i++; }
  return `${x.toFixed(x >= 100 ? 0 : x >= 10 ? 1 : 2)} ${units[i]}`;
};
