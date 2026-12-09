import { supabase } from '../lib/supabase';

/**
 * Fiore Assistente. Toda gestão passa por /api/fiore?action=admin (servidor, service role): as tabelas fiore_* não têm
 * acesso pelo navegador. Os números cadastrados são sempre do Master de quem chama (o servidor decide, não o cliente).
 */
export interface FioreContact { id: string; name: string; phone: string; active: boolean; created_at: string }
export interface FioreTask {
  id: string; contact_id: string; title: string; instructions: string; run_time: string; weekdays: number[]; once: boolean;
  active: boolean; created_via: 'tela' | 'fiore'; next_run_at: string | null; last_run_at: string | null; last_error: string | null;
}
export interface FioreSettings {
  enabled: boolean; source_id: string | null; webhook_url: string | null; has_secret: boolean; unknown_reply: string;
  sources: Array<{ id: string; name: string; status: string }>;
}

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
  listContacts: () => call<{ contacts: FioreContact[]; enabled: boolean }>('contacts_list'),
  addContact: (name: string, phone: string) => call<{ ok: true }>('contact_add', { name, phone }),
  setContactActive: (id: string, active: boolean) => call<{ ok: true }>('contact_update', { id, active }),
  removeContact: (id: string) => call<{ ok: true }>('contact_remove', { id }),
  listTasks: () => call<{ tasks: FioreTask[] }>('tasks_list'),
  addTask: (t: { contact_id: string; title: string; instructions: string; time: string; weekdays: number[]; once: boolean }) => call<{ ok: true }>('task_add', t),
  setTaskActive: (id: string, active: boolean) => call<{ ok: true }>('task_update', { id, active }),
  removeTask: (id: string) => call<{ ok: true }>('task_remove', { id }),
  accessMe: () => call<{ allowed: boolean; manager: boolean }>('access_me'),
  accessList: () => call<{ team: Array<{ id: string; name: string; role: string; linked: boolean }> }>('access_list'),
  setAccess: (collaborator_id: string, linked: boolean) => call<{ ok: true }>('access_set', { collaborator_id, linked }),
  platformGet: () => call<FioreSettings>('platform_get'),
  platformSet: (patch: { enabled?: boolean; source_id?: string | null; webhook_url?: string; unknown_reply?: string; regenerate_secret?: boolean }) =>
    call<{ ok: true; secret: string | null }>('platform_set', patch),
};
