import { supabase } from '../lib/supabase';

/**
 * Agentes de IA (colaboradores is_agent). Toda gestão passa por /api/mcp?action=admin (servidor, service role),
 * porque as tabelas de chaves e credenciais não têm acesso pelo navegador.
 * A chave do F5 só é devolvida em createKey (uma única vez). A chave de IA do cliente nunca volta: só os 4 últimos.
 */

export type AgentArea = 'comercial' | 'pos_venda';
export type AiProvider = 'anthropic' | 'openai' | 'google';

export interface AgentApiKey {
  id: string;
  name: string;
  key_prefix: string;
  scopes: string[];
  created_at: string;
  last_used_at: string | null;
  revoked_at: string | null;
}

export interface AiAgent {
  id: string;
  name: string;
  role: AgentArea;
  active: boolean;
  agent_funnel_id: string | null;
  agent_funnel_ids?: string[] | null;
  venue_id?: string | null;
  agent_config: { role?: 'summarizer'; sector?: 'comercial' | 'pos_venda'; sectors?: Array<'comercial' | 'pos_venda'>; instructions?: string; company_info?: string; max_messages_per_hour?: number; setup_pending?: boolean; mode?: 'external' | 'internal'; wizard_step?: number; tool_scopes?: string[] };
  avatar_url?: string | null;
  created_at: string;
  updated_at?: string | null;
  keys: AgentApiKey[];
  aiCredential: { id: string; provider: AiProvider; model: string | null; key_last4: string; created_at: string } | null;
  webhook: AgentWebhook | null;
}

export interface AgentWebhook {
  url: string;
  enabled: boolean;
  secret_last4: string;
  consecutive_failures: number;
  last_status: number | null;
  last_delivery_at: string | null;
  last_error: string | null;
}

/** Dados do lead que aparecem na esteira do agente. */
export interface AgentLeadInfo {
  lead_id: string;
  lead_name: string;
  lead_code: string | null;
  phone: string | null;
  stage_name: string | null;
  unread_count: number;
  last_message_text: string | null;
  last_message_at: string | null;
  last_message_direction: 'incoming' | 'outgoing' | null;
}

export interface AgentOperationData {
  queue: Array<AgentLeadInfo & { status: 'queued' | 'active'; first_message_at: string; started_at: string | null }>;
  leads: Array<AgentLeadInfo & { owner: 'bot' | 'human'; state: string; reason: string | null; since: string; updated_at?: string }>;
  recent: Array<{ tool: string; result_status: string; error: string | null; lead_id: string | null; lead_name: string | null; created_at: string }>;
  stats: { sent_24h: number; booked_24h: number; handoffs_24h: number; with_bot: number };
}

export interface AgentAuditItem { tool: string; result_status: string; error: string | null; lead_id: string | null; created_at: string; lead_name?: string | null }

/** Gestão: chamadas feitas dentro de asAccount(...) agem na conta do cliente (o servidor confere se é admin da plataforma). */
let scopedMaster: string | null = null;
/** Escopo fixo enquanto uma tela da Gestão configura avatares de um cliente (limpo ao fechar a tela). */
let fixedMaster: string | null = null;
export const setAgentAccountScope = (masterId: string | null) => { fixedMaster = masterId; };
export const asAccount = async <T>(masterId: string, fn: () => Promise<T>): Promise<T> => {
  scopedMaster = masterId;
  try { return await fn(); } finally { scopedMaster = null; }
};

async function call<T>(op: string, payload: Record<string, unknown> = {}): Promise<T> {
  const scope = scopedMaster || fixedMaster;
  if (scope) payload = { ...payload, asMaster: scope };
  const { data } = await supabase.auth.getSession();
  const token = data.session?.access_token;
  if (!token) throw new Error('Sessão expirada. Entre novamente.');
  const res = await fetch('/api/mcp?action=admin', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', authorization: `Bearer ${token}` },
    body: JSON.stringify({ op, ...payload }),
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(body?.error || `Falha (HTTP ${res.status}).`);
  return body as T;
}

export const SCOPE_LABELS: Record<string, string> = {
  'leads:read': 'Ver leads do funil',
  'leads:write': 'Preencher dados e mover etapa',
  'activities:write': 'Registrar notas no histórico',
  'tasks:write': 'Criar tarefas',
  'whatsapp:read': 'Ler conversas de WhatsApp',
  'whatsapp:send': 'Enviar mensagens e mídias de WhatsApp (real)',
  'agenda:write': 'Agendar visita e degustação',
};

export const agentService = {
  list: () => call<{ scopes: string[]; agents: AiAgent[] }>('list'),
  accountStructure: () => call<{ venues: Array<{ id: string; name: string }>; funnels: Array<{ id: string; name: string; venue_id: string | null; is_post_sale: boolean | null }> }>('account_structure'),
  operation: (agentId: string) => call<AgentOperationData>('operation', { agentId }),
  updateKeyScopes: (keyId: string, scopes: string[]) => call<{ ok: true }>('update_key_scopes', { keyId, scopes }),
  create: (p: { name: string; area: AgentArea; funnelIds: string[]; instructions?: string; companyInfo?: string; maxMessagesPerHour?: number; mode?: 'external' | 'internal'; active?: boolean; avatarUrl?: string; wizardStep?: number; toolScopes?: string[] }) =>
    call<{ id: string }>('create_agent', p),
  update: (p: { agentId: string; summaryVenueIds?: string[]; sector?: 'comercial' | 'pos_venda'; sectors?: Array<'comercial' | 'pos_venda'>; name?: string; area?: AgentArea; funnelIds?: string[]; instructions?: string; companyInfo?: string; maxMessagesPerHour?: number; active?: boolean; mode?: 'external' | 'internal'; avatarUrl?: string; wizardStep?: number; toolScopes?: string[] }) =>
    call<{ ok: true }>('update_agent', p),
  /** Agente só de resumir, para a conta inteira (sem funil e sem lead próprio). */
  createSummarizer: (p: { name: string; summaryMinMessages?: number; summaryIdleMinutes?: number; summaryMinInterval?: number }) =>
    call<{ id: string }>('create_agent', { ...p, summarizer: true, area: 'comercial', funnelIds: [] }),
  /** Botão da ficha: pede o resumo de um lead. */
  requestLeadSummary: (leadId: string) => call<{ sent: boolean }>('request_lead_summary', { leadId }),
  /** Pede ao resumidor que resuma leads da conta (período e funil opcionais). */
  requestSummaries: (p: { agentId: string; by?: 'created' | 'last_message'; from?: string; to?: string; funnel?: string; note?: string }) =>
    call<{ sent: boolean }>('request_summaries', p),
  /** Histórico de pedidos de resumo feitos a este resumidor. */
  summaryRequests: (agentId: string) =>
    call<{ items: Array<{ id: string; requested_by_name: string | null; period_by: 'created' | 'last_message'; from_date: string | null; to_date: string | null; funnel_name: string | null; lead_count: number | null; status: 'sent' | 'failed'; error: string | null; created_at: string }> }>('summary_requests', { agentId }),
  removeFromFunnel: (agentId: string, funnelId: string) => call<{ ok: true }>('remove_funnel', { agentId, funnelId }),
  createKey: (p: { agentId: string; name: string; scopes: string[] }) => call<{ id: string; key: string }>('create_key', p),
  revokeKey: (keyId: string) => call<{ ok: true }>('revoke_key', { keyId }),
  saveAiCredential: (p: { agentId: string; provider: AiProvider; model?: string; apiKey: string }) =>
    call<{ ok: true; key_last4: string }>('save_ai_credential', p),
  revokeAiCredential: (agentId: string) => call<{ ok: true }>('revoke_ai_credential', { agentId }),
  testAiCredential: (agentId: string) => call<{ ok: boolean; status: number }>('test_ai_credential', { agentId }),
  /** Cadastra/troca a URL. `secret` só vem na criação ou na rotação (uma única vez); depois nunca mais. */
  saveWebhook: (p: { agentId: string; url: string; rotateSecret?: boolean }) => call<{ ok: true; secret: string | null }>('save_webhook', p),
  toggleWebhook: (agentId: string, enabled: boolean) => call<{ ok: true }>('toggle_webhook', { agentId, enabled }),
  deleteWebhook: (agentId: string) => call<{ ok: true }>('delete_webhook', { agentId }),
  testWebhook: (agentId: string) => call<{ ok: boolean; status: number; error?: string }>('test_webhook', { agentId }),
  summaryQueue: (agentId: string) => call<{ in_progress: number; working?: Array<{ lead_id: string; code: string | null; name: string | null; at: string }>; queue: Array<{ lead_id: string; code: string | null; name: string | null; basis_at: string; new_count: number }>; failed: Array<{ lead_id: string; code: string | null; name: string | null; at: string; error: string | null }>; done: Array<{ lead_id: string; code: string | null; name: string | null; updated_at: string; text: string }> }>('summary_queue', { agentId }),
  audit: (agentId: string) => call<{ items: AgentAuditItem[] }>('audit', { agentId }),
};
