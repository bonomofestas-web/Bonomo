import { supabase } from '../lib/supabase';

/**
 * Fiore Assistente. Toda gestão passa por /api/fiore?action=admin (servidor, service role): as tabelas fiore_* não têm
 * acesso pelo navegador. Os números cadastrados são sempre do Master de quem chama (o servidor decide, não o cliente).
 */
export interface FioreChange { id: string; kind: string; description: string; actor_name: string | null; created_at: string; undone_at: string | null; undone_by: string | null }
export interface FioreContact { id: string; name: string; phone: string; active: boolean; collaborator_id: string | null; level: 'analista' | 'construtor'; verified_until: string | null; created_at: string }
export interface FioreTeamMember { id: string; name: string; role: string; phone: string | null; self: boolean }
export interface FioreTask {
  id: string; contact_id: string; title: string; instructions: string; run_time: string; weekdays: number[]; once: boolean;
  active: boolean; created_via: 'tela' | 'fiore'; next_run_at: string | null; last_run_at: string | null; last_error: string | null;
}
export interface FioreAlertFilters { units?: string[]; sources?: string[]; sdr?: string; closer?: string; kinds?: string[]; statuses?: string[]; stage?: string; metric?: string; thresholds?: number[] }
export interface FioreAlert {
  id: string; contact_id: string; event_type: string; name: string; filters: FioreAlertFilters; mode: 'instant' | 'digest'; digest_at: string | null; active: boolean;
  created_via: string; last_sent_at: string | null; sent_count: number; last_error: string | null; created_at: string;
}
export interface FioreAlertType { type: string; label: string; description: string; filters: string[]; example: string }
export interface FioreAlertRequest { id: string; request: string; created_at: string }
export interface FioreInstance { id: string; name: string; phone: string | null; status: string; created_at: string }
export interface FioreRecord { id: string; summary: string; ended_at: string; duration_minutes: number | null }
export interface FioreSettings {
  enabled: boolean; webhook_url: string | null; has_secret: boolean; unknown_reply: string; queue_notice: string; max_concurrent: number;
  instances: FioreInstance[]; queue: { queued: number; active: number };
  key: { key_prefix: string; created_at: string; last_used_at: string | null } | null; mcp_url: string;
}
export interface FioreQueueItem {
  id: string; kind: 'message' | 'task' | 'welcome'; status: 'queued' | 'active' | 'done' | 'failed'; attempts: number; error: string | null;
  person: string; account: string | null; number: string | null; phone_tail: string; messages: number | null; position: number | null;
  first_message_at: string; started_at: string | null; finished_at: string | null;
}
export interface FioreConnectResult { ok: true; connected: boolean; phone: string | null; qrcode: string | null; pairing_code: string | null }

async function call<T>(op: string, payload: Record<string, unknown> = {}): Promise<T> {
  const { data } = await supabase.auth.getSession();
  const token = data.session?.access_token;
  if (!token) throw new Error('Sessão expirada. Entre novamente.');
  const res = await fetch('/api/fiore?action=admin', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', authorization: `Bearer ${token}` },
    body: JSON.stringify({ op, ...payload }),
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(body?.error || `Falha (HTTP ${res.status}).`);
  return body as T;
}

export const fioreService = {
  /** Fim do cadastro: o servidor decide se o Fiore se apresenta (plano, número e uma única vez). */
  onboardingDone: () => call<{ introduced: boolean }>('onboarding_done'),
  listContacts: () => call<{ contacts: FioreContact[]; enabled: boolean; builder_available: boolean }>('contacts_list'),
  history: () => call<{ changes: FioreChange[] }>('history_list'),
  historyPreview: (id: string) => call<{ warnings: string[] }>('history_preview', { id }),
  historyUndo: (id: string) => call<{ ok: true }>('history_undo', { id }),
  confirmIdentity: (id: string, password: string, captcha?: string) => call<{ ok: true; verified_until: string }>('identity_confirm', { id, password, captcha }),
  revokeIdentity: (id: string) => call<{ ok: true }>('identity_revoke', { id }),
  setContactLevel: (id: string, level: FioreContact['level']) => call<{ ok: true }>('contact_update', { id, level }),
  addContact: (name: string, phone: string, collaborator_id?: string | null) => call<{ ok: true }>('contact_add', { name, phone, collaborator_id: collaborator_id || null }),
  setContactActive: (id: string, active: boolean) => call<{ ok: true }>('contact_update', { id, active }),
  setContactUser: (id: string, collaborator_id: string | null) => call<{ ok: true }>('contact_update', { id, collaborator_id }),
  removeContact: (id: string) => call<{ ok: true }>('contact_remove', { id }),
  teamList: () => call<{ team: FioreTeamMember[] }>('team_list'),
  listRecords: (contact_id: string) => call<{ records: FioreRecord[] }>('records_list', { contact_id }),
  listTasks: () => call<{ tasks: FioreTask[] }>('tasks_list'),
  addTask: (t: { contact_id: string; title: string; instructions: string; time: string; weekdays: number[]; once: boolean }) => call<{ ok: true }>('task_add', t),
  setTaskActive: (id: string, active: boolean) => call<{ ok: true }>('task_update', { id, active }),
  removeTask: (id: string) => call<{ ok: true }>('task_remove', { id }),
  alertTypes: () => call<{ types: FioreAlertType[] }>('alert_types'),
  listAlerts: () => call<{ alerts: FioreAlert[] }>('alerts_list'),
  addAlert: (a: { contact_id: string; event_type: string; filters: FioreAlertFilters; mode: 'instant' | 'digest'; digest_at?: string; name?: string }) => call<{ ok: true }>('alert_add', a),
  setAlertActive: (id: string, active: boolean) => call<{ ok: true }>('alert_update', { id, active }),
  removeAlert: (id: string) => call<{ ok: true }>('alert_remove', { id }),
  alertRequests: () => call<{ requests: FioreAlertRequest[] }>('platform_alert_requests'),
  accessMe: () => call<{ master: boolean; allowed: boolean }>('access_me'),
  platformGet: () => call<FioreSettings>('platform_get'),
  platformSet: (patch: { enabled?: boolean; webhook_url?: string; unknown_reply?: string; queue_notice?: string; max_concurrent?: number; regenerate_secret?: boolean }) =>
    call<{ ok: true; secret: string | null }>('platform_set', patch),
  queue: () => call<{ items: FioreQueueItem[] }>('platform_queue'),
  createKey: () => call<{ ok: true; key: string; mcp_url: string }>('platform_key_create'),
  testWebhook: () => call<{ ok: boolean; status: number; error: string | null }>('platform_test'),
  createInstance: (name: string) => call<{ ok: true; id: string }>('instance_create', { name }),
  connectInstance: (id: string) => call<FioreConnectResult>('instance_connect', { id }),
  instanceStatus: (id: string) => call<FioreConnectResult>('instance_status', { id }),
  removeInstance: (id: string) => call<{ ok: true }>('instance_remove', { id }),
};

/** Chat do Fiore na tela: a mensagem entra na mesma fila do WhatsApp e a resposta volta para cá. */
export interface FioreChatMessage { id: string; role: 'user' | 'assistant'; text: string; created_at: string }
export const fioreChat = {
  send: (text: string, photo?: string) => call<{ message: FioreChatMessage }>('web_send', { text, ...(photo ? { photo } : {}) }),
  poll: (after?: string) => call<{ messages: FioreChatMessage[]; busy: boolean }>('web_poll', after ? { after } : {}),
};
