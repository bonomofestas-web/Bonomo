import { supabase } from '../lib/supabase';

/** Assinatura vista pelo dono da conta e contato de suporte. Tudo vem de funções do banco, escopadas pela sessão. */
export interface SupportContact { whatsapp: string | null; url: string | null; email: string | null }
export interface BillingOverview {
  account: { status: string; cycle: string; amount: number; next_due_date: string | null; plan_name: string | null; test_until: string | null } | null;
  billing: { state: 'ok' | 'warning' | 'blocked' | 'closed'; reason?: string; due_date?: string | null; block_on?: string | null; delete_on?: string | null };
  last_payment: { amount: number; paid_at: string; method: string } | null;
  payments: Array<{ id: string; amount: number; paid_at: string; method: string }>;
  charges: Array<{ id: string; due_date: string; amount: number; status: 'open' | 'paid'; paid_at: string | null }>;
  support: SupportContact | null;
}

const call = async <T,>(fn: string): Promise<T> => {
  const { data, error } = await supabase.rpc(fn);
  if (error) throw new Error(error.message);
  return data as T;
};

let supportCache: SupportContact | null = null;

export const billingService = {
  overview: () => call<BillingOverview>('my_billing_overview'),
  async supportContact(): Promise<SupportContact | null> {
    if (supportCache) return supportCache;
    try { supportCache = await call<SupportContact>('my_support_contact'); } catch { /* sem contato configurado */ }
    return supportCache;
  },
};

/** Abre o canal de suporte configurado pela Gestão; sem canal, devolve false para a tela cair no chamado interno. */
export async function contactSupport(message?: string): Promise<boolean> {
  const s = await billingService.supportContact();
  const text = encodeURIComponent(message || 'Olá, preciso de ajuda com a minha conta do F5 System.');
  const phone = s?.whatsapp?.replace(/\D/g, '');
  const target = phone ? `https://wa.me/${phone}?text=${text}` : s?.url || (s?.email ? `mailto:${s.email}?subject=${encodeURIComponent('Suporte F5 System')}&body=${text}` : '');
  if (!target) return false;
  window.open(target, '_blank', 'noopener');
  return true;
}

export interface UpgradePlan { id: string; code: string; name: string; price_monthly: number; limits: Record<string, number | null>; modules: Record<string, boolean> }
export interface UpgradeOptions { current_plan_id: string | null; plans: UpgradePlan[]; support: SupportContact | null }
export const upgradeService = {
  async options(): Promise<UpgradeOptions> {
    const { data, error } = await supabase.rpc('my_upgrade_options');
    if (error) throw new Error(error.message);
    return data as UpgradeOptions;
  },
};

export type FeedbackKind = 'bug' | 'idea' | 'praise' | 'question';
export interface FeedbackRow { id: string; kind: FeedbackKind; message: string; page: string | null; status: 'new' | 'seen' | 'done'; created_at: string; account: string | null; email: string | null }
export const FEEDBACK_KINDS: Array<{ id: FeedbackKind; label: string }> = [
  { id: 'bug', label: 'Algo não funcionou' }, { id: 'idea', label: 'Sugestão' }, { id: 'question', label: 'Dúvida' }, { id: 'praise', label: 'Elogio' },
];
export const feedbackService = {
  async send(kind: FeedbackKind, message: string): Promise<void> {
    const { error } = await supabase.rpc('beta_feedback_send', { p_kind: kind, p_message: message, p_page: window.location.pathname.slice(0, 120) });
    if (error) throw new Error(error.message);
  },
  async list(): Promise<FeedbackRow[]> {
    const { data, error } = await supabase.rpc('platform_beta_feedback', { p_limit: 200 });
    if (error) throw new Error(error.message);
    return (data || []) as FeedbackRow[];
  },
  async setStatus(id: string, status: FeedbackRow['status']): Promise<void> {
    const { error } = await supabase.rpc('platform_beta_feedback_set', { p_id: id, p_status: status });
    if (error) throw new Error(error.message);
  },
};

/** Conclusão da assinatura no fim do teste: dados de cobrança do dono da conta (a conta vem da sessão no banco). */
export interface SubscriptionAddress { cep: string; street: string; number: string; complement: string; district: string; city: string; state: string }
export interface SubscriptionState {
  name: string | null; email: string | null; document: string | null; phone: string | null;
  address: Partial<SubscriptionAddress>; requested_at: string | null;
  plan: { id: string | null; name: string | null; price_monthly: number | null };
}
export const subscriptionService = {
  async state(): Promise<SubscriptionState> {
    const { data, error } = await supabase.rpc('my_subscription_state');
    if (error) throw new Error(error.message);
    return data as SubscriptionState;
  },
  async complete(p: { name: string; document: string; phone: string; address: SubscriptionAddress; accepted: boolean }): Promise<void> {
    const { error } = await supabase.rpc('my_complete_subscription', { p });
    if (error) throw new Error(error.message);
  },
};
