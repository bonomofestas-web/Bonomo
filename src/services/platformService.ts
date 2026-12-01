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

export type PresenceState = 'active' | 'away' | 'offline';

export interface PlatformOnline {
  id: string; name: string; email: string; role: string; account_id: string; account_name: string | null;
  avatar_url?: string | null; view: string | null; last_seen_at: string; session_started_at?: string | null;
  state?: PresenceState;
}

export interface PlatformUser {
  id: string; name: string; email: string; avatar_url: string | null;
  role: string; job_title: string | null; department: string | null;
  account_id: string; account_name: string | null; venue_names: string[];
  active: boolean; is_dev: boolean; is_platform: boolean;
  created_at: string | null; activated_at: string | null; last_login_at: string | null;
  state: PresenceState; last_seen_at: string | null; session_started_at: string | null; view: string | null;
}

export interface PlatformAccountDetail {
  account: { id: string; name: string; email: string; avatar_url: string | null; active: boolean; created_at: string } | null;
  venues: Array<{
    id: string; name: string; created_at: string; collaborators: number; contacts: number; leads: number; clients: number;
    contracts: number; messages_30d: number; instances: Array<{ name: string; status: string | null }>;
  }>;
  users: PlatformUser[];
}

export interface PlatformDay { day: string; received: number; sent: number; leads: number; contracts: number; logins: number }

export interface DbHealth {
  db_bytes: number; pg_version: string; max_connections: number;
  connections: Record<string, number>; connections_total: number;
  cache_hit_table: number | null; cache_hit_index: number | null;
  tables: Array<{ name: string; total_bytes: number; table_bytes: number; index_bytes: number; rows: number; dead_rows: number; seq_scans: number; idx_scans: number; last_autovacuum: string | null }>;
  unused_indexes: Array<{ table: string; index: string; bytes: number }>;
  auth_users: number; mau: number; realtime_subscriptions: number | null;
  storage_buckets: Array<{ name: string; files: number; bytes: number }>;
  cron: Array<{ name: string; schedule: string; active: boolean; last_run: string | null; last_status: string | null; failures_24h: number; runs_24h: number }> | null;
  inbox: { pending: number; errors_24h: number; oldest_pending: string | null; received_24h: number };
  queries: Array<{ query: string; calls: number; total_ms: number; mean_ms: number; rows: number }>;
  measured_at: string;
}

export interface PlatformProfile { id: string; name: string; email: string; avatar_url: string | null }

export interface UsageSnapshot<T = Record<string, unknown>> { data: T; taken_at: string; cached?: boolean }

export interface NotConfigured { configured: false; missing?: string[] }

export interface R2Usage {
  configured: boolean; missing?: string[]; bucket?: string; total_bytes?: number; files?: number; partial?: boolean;
  by_folder?: Record<string, { bytes: number; files: number }>;
  by_account?: Record<string, { bytes: number; files: number }>;
  by_type?: Record<string, { bytes: number; files: number }>;
  largest_folders?: Array<{ key: string; bytes: number }>;
  operations?: {
    configured: boolean; missing?: string[]; error?: string; period_start?: string; period_end?: string;
    class_a?: number; class_b?: number; free_ops?: number;
    by_action?: Record<string, number>; by_status?: Record<string, number>;
    buckets?: Array<{ bucket: string; objects: number; bytes: number; uploads_in_progress: number }>;
  };
}

export interface LogResult<T> { rows?: T[]; start?: string; end?: string; error?: string }

export interface SupabaseUsage {
  configured: boolean; missing?: string[]; ref?: string;
  project?: { name?: string; region?: string; status?: string; created_at?: string; db_version?: string; error?: string };
  health?: Array<{ name: string; healthy: boolean; status: string; error?: string }> | { error: string };
  api_counts_7d?: { result?: Array<Record<string, number | string>>; error?: string };
  routes_24h?: LogResult<{ path: string; requests: number; bytes: number | null; errors: number }>;
  hourly_24h?: LogResult<{ hour: string | number; requests: number; bytes: number | null }>;
  statuses_24h?: LogResult<{ status: number; requests: number }>;
  dashboard_usage_url?: string;
}

export interface VercelUsage {
  configured: boolean; missing?: string[];
  functions: string[]; functions_limit: number; crons: Array<{ path: string; schedule: string }>;
  project?: { name?: string; framework?: string; node_version?: string; region?: string; domains?: string[]; created_at?: number; updated_at?: number; error?: string };
  deployments?: Array<{ id: string; url: string; state: string; target: string | null; created_at: number; ready_at?: number; building_at?: number; author?: string; commit: string | null; sha: string | null }> | { error: string };
  billing?: { services?: Record<string, { quantity: number; unit: string; cost: number }>; total_cost?: number; period_start?: string; error?: string };
  dashboard_usage_url?: string;
}

/**
 * Limites dos planos atuais. Ajuste aqui se o plano mudar.
 * Supabase Pro / Cloudflare R2 (faixa gratuita) / Vercel Hobby.
 */
export const PLATFORM_LIMITS = {
  supabaseDbBytes: 8 * 1024 ** 3,        // banco incluído
  supabaseStorageBytes: 100 * 1024 ** 3, // arquivos (Storage)
  supabaseEgressBytes: 250 * 1024 ** 3,  // tráfego/mês
  supabaseMau: 100_000,                  // usuários ativos/mês
  supabaseRealtimeConnections: 500,      // conexões simultâneas
  r2Bytes: 10 * 1024 ** 3,               // 10 GB gratuitos
  r2ClassA: 1_000_000,                   // operações Classe A/mês gratuitas
  r2ClassB: 10_000_000,                  // operações Classe B/mês gratuitas
  vercelFunctions: 12,
  vercelTransferBytes: 100 * 1024 ** 3,  // transferência/mês (Hobby)
  vercelEdgeRequests: 1_000_000,
  vercelInvocations: 1_000_000,
};

/** Preços usados na projeção de custo (US$). */
export const PLATFORM_PRICES = {
  r2PerGbMonth: 0.015,
  r2PerMillionA: 4.5,
  r2PerMillionB: 0.36,
  supabaseEgressPerGb: 0.09,
  supabaseDbPerGb: 0.125,
};

const rpc = async <T,>(fn: string, args?: Record<string, unknown>): Promise<T | null> => {
  if (!isSupabaseConfigured) return null;
  const { data, error } = await supabase.rpc(fn, args);
  if (error) {
    console.error(`[platformService] ${fn}:`, error.message);
    return null;
  }
  return data as T;
};

type Kind = 'r2' | 'supabase' | 'vercel';

const measure = async <T,>(action: Kind, force: boolean): Promise<UsageSnapshot<T> | null> => {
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
  users: async () => (await rpc<PlatformUser[]>('platform_users')) || [],
  accountDetail: (masterId: string) => rpc<PlatformAccountDetail>('platform_account_detail', { p_master_id: masterId }),
  timeseries: async (days = 30) => (await rpc<PlatformDay[]>('platform_timeseries', { p_days: days })) || [],
  dbHealth: () => rpc<DbHealth>('platform_db_health'),
  myProfile: () => rpc<PlatformProfile>('platform_my_profile'),
  async updateMyProfile(name: string, avatarUrl: string | null): Promise<PlatformProfile> {
    const { data, error } = await supabase.rpc('platform_update_my_profile', { p_name: name, p_avatar_url: avatarUrl || '' });
    if (error) throw new Error(error.message);
    return data as PlatformProfile;
  },
  latestUsage: () => rpc<{ r2: UsageSnapshot<R2Usage> | null; supabase: UsageSnapshot<SupabaseUsage> | null; vercel?: UsageSnapshot<VercelUsage> | null }>('platform_latest_usage'),
  measureR2: (force = false) => measure<R2Usage>('r2', force),
  measureSupabase: (force = false) => measure<SupabaseUsage>('supabase', force),
  measureVercel: (force = false) => measure<VercelUsage>('vercel', force),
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

/** Projeção até o fim do mês: consumo até hoje ÷ dias corridos × dias do mês. */
export const projectMonth = (usedSoFar: number): number => {
  const now = new Date();
  const day = Math.max(1, now.getDate());
  const daysInMonth = new Date(now.getFullYear(), now.getMonth() + 1, 0).getDate();
  return (usedSoFar / day) * daysInMonth;
};
