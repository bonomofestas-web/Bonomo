import { supabase, isSupabaseConfigured } from '../lib/supabase';

/** Termos, privacidade, exportação e exclusão da conta. Tudo passa por funções do banco ou por /api/account. */
export interface LegalInfo { name: string | null; document: string | null; email: string | null; city: string | null; ready: boolean; updated_at?: string; trade_name?: string | null; address?: string | null; state_registration?: string | null; city_registration?: string | null; phone?: string | null; responsible?: string | null; support_whatsapp?: string | null; support_url?: string | null }
export interface AuditRow { id: number; at: string; actor_email: string | null; table_name: string; op: string; master_id: string | null; changes: Record<string, unknown> | null }
export interface DeletionStatus {
  is_owner: boolean;
  company: string | null;
  pending: { id: string; status: 'pending' | 'running'; requested_at: string; access_until?: string | null; scheduled_for: string } | null;
}
export interface DeletionRequestRow {
  id: string; master_id: string; company_name: string | null; requested_at: string; access_until?: string | null; scheduled_for: string;
  status: 'pending' | 'cancelled' | 'running' | 'done' | 'failed'; executed_at: string | null;
  receipt: {
    deleted?: Record<string, number>; retained?: string[]; files?: { found: number; removed: number; failed: number };
    whatsapp?: { removed: number; failed: number; skipped: number }; authUsersRemoved?: number;
    residual?: Record<string, number>; warnings?: string[]; error?: string;
  } | null;
}

const call = async <T,>(fn: string, args?: Record<string, unknown>): Promise<T> => {
  const { data, error } = await supabase.rpc(fn, args);
  if (error) throw new Error(error.message);
  return data as T;
};

async function api<T>(action: string, query: Record<string, string | number> = {}, body?: unknown): Promise<T> {
  const { data: session } = await supabase.auth.getSession();
  const qs = new URLSearchParams({ action, ...Object.fromEntries(Object.entries(query).map(([k, v]) => [k, String(v)])) });
  const r = await fetch(`/api/account?${qs}`, {
    method: body ? 'POST' : 'GET',
    headers: { Authorization: `Bearer ${session.session?.access_token || ''}`, ...(body ? { 'Content-Type': 'application/json' } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  const json = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(json?.error || json?.receipt?.error || 'Não foi possível concluir.');
  return json as T;
}

/** Exportar exige dupla verificação; enquanto ela não existir, os botões ficam desligados (o servidor também recusa). */
export const EXPORT_ENABLED: boolean = false;
export const EXPORT_LOCKED_NOTE = 'Disponível apenas com a dupla verificação ativa.';

export const privacyService = {
  legalPublic: async (): Promise<LegalInfo | null> => {
    if (!isSupabaseConfigured) return null;
    try { return await call<LegalInfo>('f5_legal_public'); } catch { return null; }
  },
  legalAdmin: () => call<LegalInfo>('platform_legal'),
  saveLegal: (p: { name: string; document: string; email: string; city: string; trade_name?: string; address?: string; state_registration?: string; city_registration?: string; phone?: string; responsible?: string; support_whatsapp?: string; support_url?: string }) => call<LegalInfo>('platform_save_legal', { p }),
  reactivate: (master: string) => call<void>('platform_reactivate_account', { p_master: master }),
  auditList: (master?: string) => call<AuditRow[]>('platform_audit_list', { p_master: master ?? null, p_limit: 150 }),
  deletionStatus: () => call<DeletionStatus>('account_deletion_status'),
  requestDeletion: (confirm: string) => call<DeletionStatus>('account_request_deletion', { p_confirm: confirm }),
  cancelDeletion: () => call<DeletionStatus>('account_cancel_deletion'),
  deletionRequests: () => call<DeletionRequestRow[]>('platform_deletion_requests'),
  runNow: (id: string) => api<{ ok: boolean }>('run-now', {}, { id }),

  /** Baixa todos os dados da empresa em um arquivo JSON (tabela por tabela, em páginas). */
  async exportAll(onProgress?: (text: string) => void): Promise<void> {
    const plan = await api<{ tables: Array<{ table: string; rows: number }> }>('export-plan');
    const out: Record<string, unknown[]> = {};
    for (const t of plan.tables) {
      const rows: unknown[] = [];
      for (let offset = 0; offset < t.rows; offset += 1000) {
        onProgress?.(`${t.table} (${Math.min(offset + 1000, t.rows)} de ${t.rows})`);
        const page = await api<{ rows: unknown[] }>('export-page', { table: t.table, offset });
        rows.push(...(page.rows || []));
      }
      out[t.table] = rows;
    }
    const blob = new Blob([JSON.stringify({ exported_at: new Date().toISOString(), tables: out }, null, 1)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `meus-dados-${new Date().toISOString().slice(0, 10)}.json`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  },
};
