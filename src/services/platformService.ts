import { supabase, isSupabaseConfigured } from '../lib/supabase';
import type { BillingState, Entitlements } from '../utils/entitlements';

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
  venues: number; venue_names: string[] | null; is_dev: boolean; users: number; agents: number; online_now: number; last_login_at: string | null;
  contacts: number; leads: number; clients: number; contracts: number; messages_30d: number; whatsapp_instances: number;
  db_bytes_approx: number;
  space_name?: string | null; space_kind?: string | null; blocked?: boolean; blocked_reason?: string | null;
}

export type PresenceState = 'active' | 'away' | 'offline';

export interface PlatformOnline {
  id: string; name: string; email: string; role: string; account_id: string; account_name: string | null;
  avatar_url?: string | null; view: string | null; last_seen_at: string; session_started_at?: string | null;
  state?: PresenceState;
}

export interface PlatformAccess { space?: string; owner: boolean; full: boolean; areas: string[]; actions: string[] }
export interface PlatformMember { id: string; name: string; email: string; director: boolean; allowed: boolean; areas: string[]; actions: string[] }
export const hasPlatformArea = (a: PlatformAccess | null, area: string) => Boolean(a && (a.owner || a.full || a.areas.includes(area)));

export interface PlatformUser {
  id: string; name: string; email: string; avatar_url: string | null;
  role: string; job_title: string | null; department: string | null;
  account_id: string; account_name: string | null; venue_names: string[];
  active: boolean; is_dev: boolean; is_platform: boolean; is_agent: boolean;
  created_at: string | null; activated_at: string | null; last_login_at: string | null;
  state: PresenceState; last_seen_at: string | null; session_started_at: string | null; view: string | null;
  /** Conta completa (tem espaço próprio) x convidado (só entra em espaços de outras pessoas). */
  own_space?: boolean; spaces_count?: number; space_name?: string | null; account_blocked?: boolean; is_owner?: boolean;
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

export type SaasStatus = 'trial' | 'active' | 'overdue' | 'suspended' | 'canceled';
export type SaasCycle = 'monthly' | 'semiannual' | 'annual';
/** Como a conta pode começar neste plano: modos liberados, o padrão e os prazos (a Gestão ainda pode mudar por conta). */
export type PlanStartOptions = { modes?: StartMode[]; default?: StartMode; trial_days?: number; refund_days?: number };
export type PlanFeatures = { modules?: Record<string, boolean>; limits?: Record<string, number | null>; start?: PlanStartOptions; upgrade_visible?: boolean };

export interface SaasPlan {
  id: string; code: string; name: string; description: string | null; price_monthly: number; price_semiannual: number | null; price_annual: number | null;
  white_label: boolean; active: boolean; accounts: number; features?: PlanFeatures;
}
export type CouponType = 'percent' | 'fixed' | 'free';
export interface SaasCoupon {
  id: string; code: string; description: string | null; discount_type: CouponType; discount_value: number; plan_ids: string[] | null; cycles: SaasCycle[] | null;
  valid_from: string | null; valid_until: string | null; max_redemptions: number | null; redemptions_count: number; active: boolean; created_at: string;
}
/** Resposta do banco para um cupom no checkout (a conta é sempre feita lá). */
export interface ClientLookup {
  person: { name: string | null; phone: string | null } | null;
  own_space: { master_id: string; name: string; client_code: string | null; plan_name: string | null; status: string | null; cycle: string | null; amount: number | null; has_account: boolean; has_plan: boolean } | null;
  member_of: Array<{ space_name: string; role: string; active: boolean }>;
  documents: Array<{ company_name: string; plan_name: string | null; status: string; cycle: string; amount: number; created_at: string; next_due_date: string | null; owner_name: string | null; owner_email: string | null; same_email: boolean }>;
}

export interface CouponQuote { valid: boolean; reason?: string; code?: string; description?: string | null; list_price: number; discount?: number; final_price?: number; discount_type?: CouponType; discount_value?: number }

export type SaasChargeStatus = 'open' | 'paid' | 'canceled';
export interface SaasCharge { id: string; due_date: string; amount: number; status: SaasChargeStatus; paid_at: string | null }
export interface SaasPayment { id: string; amount: number; paid_at: string; method: string; notes: string | null; created_by: string | null }
export interface SaasClient {
  master_id: string; name: string; email: string; registered: boolean; created_at: string; last_login_at: string | null;
  company_name: string | null; document: string | null; phone: string | null; plan_id: string | null; plan_name: string | null;
  niche: string | null; status: SaasStatus | null; cycle: SaasCycle | null; amount: number | null; next_due_date: string | null;
  discount_pct: number | null; billing_start: string | null; billing: BillingState | null; charges: SaasCharge[]; contract_url: string | null; seller_name: string | null; referrer_name: string | null; notes: string | null;
  payments: SaasPayment[];
}

export interface SaasEntry {
  id: string; month: string; direction: 'in' | 'out'; kind: 'fixed' | 'variable'; expense_id: string | null; frequency: 'monthly' | 'annual' | null;
  name: string; category: string; account_label: string | null; amount: number | null; currency: 'BRL' | 'USD'; approx_brl: number | null;
  due_date: string | null; paid_at: string | null; paid_brl: number | null; payment_method: string | null; notes: string | null;
}
export interface SaasRevenue { id: string; name: string; amount: number; date: string }
export interface SaasFinanceSheet { entries: SaasEntry[]; received: SaasRevenue[]; expected: SaasRevenue[] }
export interface SaasFinanceLine { month: number; group: 'income' | 'fixed' | 'variable'; category: string; planned: number; done: number }
export interface SaasFinanceMonth { month: string; income: number; expense: number; new_clients: number; canceled: number; reactivated: number }
export interface SaasFinance {
  clients: { total: number; active: number; trial: number; overdue: number; suspended: number; canceled: number; mrr: number };
  months: SaasFinanceMonth[]; balance_total: number;
}
export interface PlatformErrorDay { day: string; send: number; inbox: number }

export interface ClientAccess {
  plan_features: PlanFeatures;
  features: PlanFeatures;
  /** Plano congelado na compra (todos menos o Fundador). */
  frozen?: boolean;
  trial_features?: PlanFeatures | null;
  trial_until?: string | null;
  brand_name: string | null; brand_logo_url: string | null;
  usage: Record<string, number>;
}

export type StartMode = 'pay_now' | 'free_trial' | 'card_trial' | 'paid_trial';
export interface StartState {
  mode: StartMode; trial_days: number | null; first_charge_on: string | null; refund_until: string | null; refund_open: boolean;
  refunded_at: string | null; refund_amount: number | null; card_on_file: boolean; card_brand: string | null; card_last4: string | null;
}
export interface TestState { until: string; days_left: number; expired: boolean }

export type FioreMode = 'plano' | 'sem' | 'analista' | 'construtor';
export interface FioreModeState { mode: FioreMode; effective: Exclude<FioreMode, 'plano'> }

/** Gravações da Central: o erro do banco chega à tela. */
const mutate = async (fn: string, args: Record<string, unknown>): Promise<void> => {
  const { error } = await supabase.rpc(fn, args);
  if (error) throw new Error(error.message);
};

export const platformService = {
  finance: () => rpc<SaasFinance>('platform_finance'),
  messageErrors: async (days = 30) => (await rpc<PlatformErrorDay[]>('platform_message_errors', { p_days: days })) || [],
  financeMonth: (month: string) => rpc<SaasFinanceSheet>('platform_finance_month', { p_month: month }),
  financeYear: (year: number) => rpc<SaasFinanceLine[]>('platform_finance_year', { p_year: year }),
  saveEntry: (entry: Record<string, unknown>, scope: 'month' | 'future') => mutate('platform_save_entry', { p: entry, p_scope: scope }),
  payEntry: (id: string, payment: Record<string, unknown>) => mutate('platform_pay_entry', { p_id: id, p: payment }),
  deleteEntry: (id: string, scope: 'month' | 'future') => mutate('platform_delete_entry', { p_id: id, p_scope: scope }),
  clientAccess: (masterId: string) => rpc<ClientAccess>('platform_client_access', { p_master_id: masterId }),
  saveClientAccess: (masterId: string, access: Record<string, unknown>) => mutate('platform_save_client_access', { p_master_id: masterId, p: access }),
  /** Privar a conta (espaço) com efeito em cascata, ou liberar de novo. */
  setSpaceBlocked: (spaceId: string, blocked: boolean, reason: string) => mutate('platform_set_space_blocked', { p_space: spaceId, p_blocked: blocked, p_reason: reason }),
  setSpaceName: (spaceId: string, name: string) => mutate('platform_set_space_name', { p_space: spaceId, p_name: name }),
  setUserActive: (id: string, active: boolean) => mutate('platform_set_user_active', { p_id: id, p_active: active }),
  /** Teste do cliente: data final (null = conta ativa, fora de teste). Só o admin da plataforma grava. */
  setTest: (masterId: string, until: string | null) => mutate('platform_set_test', { p_master: masterId, p_until: until }),
  testState: (masterId: string) => rpc<TestState>('platform_test_state', { p_master: masterId }),
  /** Modo de início do plano (paga já, teste grátis, teste com cartão, teste pago com reembolso). Sem gateway: só registra. */
  startState: (masterId: string) => rpc<StartState>('platform_start_state', { p_master: masterId }),
  setStart: (masterId: string, p: { mode: StartMode; days?: number; refund_days?: number; card_brand?: string; card_last4?: string }) => mutate('platform_set_start', { p_master: masterId, p }),
  startConvert: (masterId: string) => mutate('platform_start_convert', { p_master: masterId }),
  refund: (masterId: string, amount: number | null, notes: string) => mutate('platform_refund', { p_master: masterId, p_amount: amount, p_notes: notes }),
  /** Do próprio usuário logado. null = banco sem a função (tudo liberado). */
  myEntitlements: () => rpc<Entitlements>('my_entitlements'),
  plans: async () => (await rpc<SaasPlan[]>('platform_plans')) || [],
  clients: async () => (await rpc<SaasClient[]>('platform_clients')) || [],
  async savePlan(plan: Partial<SaasPlan>): Promise<string> {
    const { data, error } = await supabase.rpc('platform_save_plan', { p: plan });
    if (error) throw new Error(error.message);
    return data as string;
  },
  coupons: async () => (await rpc<SaasCoupon[]>('platform_coupons')) || [],
  saveCoupon: async (c: Record<string, unknown>): Promise<string> => {
    const { data, error } = await supabase.rpc('platform_save_coupon', { p: c });
    if (error) throw new Error(error.message);
    return data as string;
  },
  /** Confere o cupom no banco e devolve o preço. Não grava. */
  couponQuote: async (code: string, planId: string, cycle: SaasCycle): Promise<CouponQuote> => {
    const { data, error } = await supabase.rpc('platform_coupon_quote', { p_code: code, p_plan: planId, p_cycle: cycle });
    if (error) throw new Error(error.message);
    return data as CouponQuote;
  },
  /** Checkout do cadastro: o banco calcula o preço, confere o cupom de novo e o consome. Um cupom por cadastro. */
  checkoutClient: async (masterId: string, p: Record<string, unknown>) => {
    const { data, error } = await supabase.rpc('platform_checkout_client', { p_master: masterId, p });
    if (error) throw new Error(error.message);
    return data as { list_price: number; discount: number; final_price: number; coupon: boolean };
  },
  saveClient: (masterId: string, client: Record<string, unknown>) => mutate('platform_save_client', { p_master_id: masterId, p: client }),
  addPayment: (masterId: string, payment: Record<string, unknown>) => mutate('platform_add_payment', { p_master_id: masterId, p: payment }),
  deletePayment: (id: string) => mutate('platform_delete_payment', { p_id: id }),
  payCharge: (id: string, payment: Record<string, unknown>) => mutate('platform_pay_charge', { p_charge_id: id, p: payment }),
  updateCharge: (id: string, charge: Record<string, unknown>) => mutate('platform_update_charge', { p_charge_id: id, p: charge }),
  async createClient(input: { email: string; name: string; company_name: string; plan_id: string; niche: string; phone?: string; kind?: 'client' | 'beta'; trial_days?: number }): Promise<string> {
    const { data } = await supabase.auth.getSession();
    const r = await fetch('/api/platform?action=create-client', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${data.session?.access_token || ''}` },
      body: JSON.stringify(input),
    });
    const body = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(body.error || 'Não foi possível criar a conta.');
    return body.master_id as string;
  },
  /** Consulta o e-mail e o CPF/CNPJ antes de cadastrar: pessoa já existente, espaços onde é convidada, plano atual e histórico do documento. */
  lookupClient: async (email: string, document: string): Promise<ClientLookup> => {
    const { data, error } = await supabase.rpc('platform_lookup_client', { p_email: email, p_document: document });
    if (error) throw new Error(error.message);
    return data as ClientLookup;
  },
  /** Pessoa que já tem acesso como convidada: cria o espaço próprio dela (ou devolve o que já existe) para o plano ser contratado. */
  async createOwnSpace(input: { email: string; name: string; company_name: string }): Promise<{ master_id: string; existing: boolean }> {
    const { data } = await supabase.auth.getSession();
    const r = await fetch('/api/platform?action=create-own-space', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${data.session?.access_token || ''}` },
      body: JSON.stringify(input),
    });
    const body = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(body.error || 'Não foi possível criar o espaço.');
    return body as { master_id: string; existing: boolean };
  },
  /** Colaboradores da minha conta com acesso à Central de Gestão; null = não tenho permissão para gerir isso. */
  async accessList(): Promise<string[] | null> {
    const r = await rpc<string[]>('f5_platform_access_list');
    return Array.isArray(r) ? r : null;
  },
  async setAccess(collaboratorId: string, on: boolean): Promise<void> {
    const { error } = await supabase.rpc('f5_set_platform_access', { p_collaborator: collaboratorId, p_on: on });
    if (error) throw new Error(error.message);
  },
  /** O meu acesso à Gestão (áreas e ações). null = não tenho. */
  async me(): Promise<PlatformAccess | null> {
    return (await rpc<PlatformAccess>('f5_platform_me')) || null;
  },
  /** Equipe da conta de Gestão com o acesso de cada um (só o dono recebe linhas). */
  async team(): Promise<PlatformMember[]> {
    return (await rpc<PlatformMember[]>('f5_platform_team')) || [];
  },
  async saveAccess(collaboratorId: string, on: boolean, areas: string[], actions: string[]): Promise<void> {
    const { error } = await supabase.rpc('f5_platform_access_save', { p_collaborator: collaboratorId, p_on: on, p_areas: areas, p_actions: actions });
    if (error) throw new Error(error.message);
  },
  overview: () => rpc<PlatformOverview>('platform_overview'),
  /** null = a consulta falhou (a tela avisa em vez de parecer vazia). */
  accounts: () => rpc<PlatformAccount[]>('platform_accounts'),
  online: async () => (await rpc<PlatformOnline[]>('platform_online')) || [],
  users: () => rpc<PlatformUser[]>('platform_users'),
  fioreMode: (masterId: string) => rpc<FioreModeState>('platform_fiore_mode', { p_master: masterId }),
  setFioreMode: async (masterId: string, mode: FioreMode): Promise<FioreModeState> => {
    const { data, error } = await supabase.rpc('platform_set_fiore_mode', { p_master: masterId, p_mode: mode });
    if (error) throw new Error(error.message);
    return data as FioreModeState;
  },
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
