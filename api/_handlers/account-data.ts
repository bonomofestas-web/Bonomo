import type { VercelRequest, VercelResponse } from '@vercel/node';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { requireUser } from './require-user.js';
import { storageClient } from './storage.js';

/**
 * /api/account — dados da conta do cliente (LGPD).
 * - action=export-plan  (Master da conta) → tabelas da conta e quantas linhas cada uma tem
 * - action=export-page  (Master da conta) → uma página de linhas de uma tabela da conta (segredos e senhas saem cortados)
 * - action=run-now      (admin da plataforma, POST) → executa agora o pedido de exclusão informado
 * A execução automática (runDuePurges) roda no cron diário já existente (r2-cleanup).
 * Dados de uma conta nunca saem para outra: a tabela pedida precisa estar no mapa da conta de quem chama.
 */

const SUPABASE_URL = process.env.VITE_SUPABASE_URL || process.env.SUPABASE_URL || '';
const ANON_KEY = process.env.VITE_SUPABASE_ANON_KEY || '';
const SERVICE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY || '';
const UAZAPI_URL = String(process.env.UAZAPI_SERVER_URL || process.env.VITE_UAZAPI_SERVER_URL || '').trim().replace(/\/$/, '');
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const BUCKETS = ['media', 'media-fallback'];
const PER_MASTER_FOLDERS = ['team-chat', 'agent-chat', 'whatsapp-stickers'];

// Exportar exige dupla verificação ativa. Ela ainda não existe, então ninguém exporta.
const DOUBLE_VERIFICATION_READY = false;
// Credenciais nunca saem no arquivo, nem dentro de campos aninhados
const EXPORT_SKIP = new Set(['password_reset_codes', 'fiore_identity_codes', 'collaborator_secrets', 'collaborator_api_keys', 'push_subscriptions']);
const SECRET_KEY = /(password|secret|ciphertext|_enc$|token|api_?key)/i;
const scrub = (value: unknown, table: string): unknown => {
  if (Array.isArray(value)) return value.map(v => scrub(v, table));
  if (!value || typeof value !== 'object') return value;
  return Object.fromEntries(Object.entries(value)
    // em `sources`, o id da instância é o próprio token do WhatsApp
    .filter(([k]) => !SECRET_KEY.test(k) && !(table === 'sources' && k === 'whatsapp_instance_id'))
    .map(([k, v]) => [k, scrub(v, table)]));
};

const send = (res: VercelResponse, status: number, body: unknown) => {
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json');
  res.setHeader('Cache-Control', 'no-store');
  res.end(JSON.stringify(body));
};

const service = (): SupabaseClient => createClient(SUPABASE_URL, SERVICE_KEY, { auth: { persistSession: false, autoRefreshToken: false } });

async function isPlatformAdmin(req: VercelRequest): Promise<boolean> {
  const header = String(req.headers.authorization || '');
  const token = header.startsWith('Bearer ') ? header.slice(7).trim() : '';
  if (!token || !SUPABASE_URL || !ANON_KEY) return false;
  const db = createClient(SUPABASE_URL, ANON_KEY, {
    auth: { persistSession: false, autoRefreshToken: false },
    global: { headers: { Authorization: `Bearer ${token}` } },
  });
  // apagar uma conta é ação marcada pessoa a pessoa na Gestão
  const { data, error } = await db.rpc('f5_platform_can', { p_area: 'privacy', p_action: 'delete_account' });
  return !error && data === true;
}

/** Lista todos os arquivos sob uma pasta do bucket (recursivo). */
async function listFolder(sb: SupabaseClient, bucket: string, prefix: string, out: string[], depth = 0): Promise<void> {
  if (depth > 6) return;
  for (let offset = 0; ; offset += 100) {
    const { data, error } = await sb.storage.from(bucket).list(prefix, { limit: 100, offset });
    if (error || !data?.length) return;
    for (const item of data) {
      const path = `${prefix}/${item.name}`;
      if (item.id) out.push(path);
      else await listFolder(sb, bucket, path, out, depth + 1);
    }
    if (data.length < 100) return;
  }
}

export interface PurgeReceipt {
  deleted: Record<string, number>;
  retained: string[];
  passes: number;
  blocked: string[];
  files: { found: number; removed: number; failed: number };
  whatsapp: { removed: number; failed: number; skipped: number };
  authUsersRemoved: number;
  residual: Record<string, number>;
  warnings: string[];
}

/** Executa a exclusão completa de uma conta. O pedido precisa estar pendente (ou ser forçado pela gestão). */
export async function runPurge(requestId: string, opts: { force?: boolean } = {}): Promise<{ ok: boolean; receipt?: PurgeReceipt; error?: string }> {
  const db = service();
  const claim = db.from('saas_deletion_requests').update({ status: 'running' }).eq('id', requestId).eq('status', 'pending');
  const { data: claimed, error: claimError } = await (opts.force ? claim : claim.lte('scheduled_for', new Date().toISOString())).select('id, master_id, company_name');
  if (claimError) return { ok: false, error: claimError.message };
  const request = claimed?.[0];
  if (!request) return { ok: false, error: 'Pedido não está pendente ou ainda está dentro do prazo.' };

  const master = String(request.master_id);
  const warnings: string[] = [];
  const fail = async (message: string) => {
    await db.from('saas_deletion_requests').update({ status: 'failed', executed_at: new Date().toISOString(), receipt: { error: message, warnings } }).eq('id', requestId);
    return { ok: false, error: message };
  };

  try {
    // 1) Levantar tudo o que precisa de limpeza externa ANTES de apagar as linhas que apontam para isso
    const { data: team } = await db.from('collaborators').select('id, email').or(`id.eq.${master},master_id.eq.${master}`);
    const people = (team || []) as Array<{ id: string; email: string | null }>;
    const emails = people.map(p => String(p.email || '').toLowerCase()).filter(Boolean);

    const { data: sources } = await db.from('sources').select('id, whatsapp_instance_id, configuration, type').eq('master_id', master);
    const tokens = ((sources || []) as any[])
      .filter(s => s.type === 'whatsapp_api')
      .map(s => String(s.whatsapp_instance_id || s.configuration?.token || s.configuration?.instanceToken || s.configuration?.instanceKey || '').trim())
      .filter(Boolean);

    const files = new Map<string, Set<string>>(BUCKETS.map(b => [b, new Set<string>()]));
    const { data: cited, error: filesError } = await db.rpc('f5_account_files', { p_master: master });
    if (filesError) return await fail(`Falha ao levantar arquivos: ${filesError.message}`);
    for (const row of (cited || []) as Array<{ bucket: string; file_key: string }>) {
      try { files.get(row.bucket)?.add(decodeURIComponent(row.file_key)); } catch { files.get(row.bucket)?.add(row.file_key); }
    }
    const sb = storageClient();
    if (sb) {
      for (const folder of PER_MASTER_FOLDERS) {
        const found: string[] = [];
        await listFolder(sb, 'media', `${folder}/${master}`, found);
        found.forEach(f => files.get('media')!.add(f));
      }
    } else warnings.push('Armazenamento não configurado: arquivos não foram removidos.');

    // 2) Apagar o banco (a parte que não tem volta)
    const { data: purged, error: purgeError } = await db.rpc('f5_account_purge', { p_master: master });
    if (purgeError) return await fail(`Falha ao apagar o banco: ${purgeError.message}`);
    const blocked = ((purged as any)?.blocked || []) as string[];
    if (blocked.length) warnings.push(`Tabelas que não esvaziaram: ${blocked.join(', ')}`);

    // 3) Conexões de WhatsApp
    const whatsapp = { removed: 0, failed: 0, skipped: 0 };
    for (const token of tokens) {
      if (!UAZAPI_URL) { whatsapp.skipped += 1; continue; }
      try {
        const r = await fetch(`${UAZAPI_URL}/instance`, { signal: AbortSignal.timeout(20_000), method: 'DELETE', headers: { token } });
        if (r.ok || r.status === 404) whatsapp.removed += 1; else { whatsapp.failed += 1; }
      } catch { whatsapp.failed += 1; }
    }
    if (whatsapp.skipped) warnings.push('UAZAPI_SERVER_URL ausente: instâncias de WhatsApp não foram removidas no provedor.');
    if (whatsapp.failed) warnings.push(`${whatsapp.failed} instância(s) de WhatsApp não puderam ser removidas no provedor.`);

    // 4) Arquivos
    const fileStats = { found: 0, removed: 0, failed: 0 };
    if (sb) {
      for (const [bucket, keys] of files) {
        const list = [...keys];
        fileStats.found += list.length;
        for (let i = 0; i < list.length; i += 100) {
          const chunk = list.slice(i, i + 100);
          const { error } = await sb.storage.from(bucket).remove(chunk);
          if (error) fileStats.failed += chunk.length; else fileStats.removed += chunk.length;
        }
      }
    }
    if (fileStats.failed) warnings.push(`${fileStats.failed} arquivo(s) não puderam ser removidos.`);

    // 5) Logins da equipe
    let authUsersRemoved = 0;
    for (const p of people) {
      const { error } = await db.auth.admin.deleteUser(p.id);
      if (!error || /not found/i.test(error.message)) authUsersRemoved += 1;
      else warnings.push(`Login ${p.id} não removido: ${error.message}`);
    }

    // 6) Conferência: procura qualquer rastro restante
    const ids = [master, ...people.map(p => p.id)];
    const { data: residue } = await db.rpc('f5_account_residue', { p_ids: ids, p_emails: emails });
    const residual = (residue || {}) as Record<string, number>;
    if (Object.keys(residual).length) warnings.push('Ainda há rastros no banco; veja "residual".');

    const receipt: PurgeReceipt = {
      deleted: (purged as any)?.deleted || {},
      retained: (purged as any)?.retained || [],
      passes: Number((purged as any)?.passes || 0),
      blocked,
      files: fileStats,
      whatsapp,
      authUsersRemoved,
      residual,
      warnings,
    };
    const clean = !blocked.length && !Object.keys(residual).length;
    await db.from('saas_deletion_requests').update({ status: clean ? 'done' : 'failed', executed_at: new Date().toISOString(), receipt }).eq('id', requestId);
    return { ok: clean, receipt, error: clean ? undefined : 'Exclusão concluída com pendências.' };
  } catch (err) {
    return await fail(err instanceof Error ? err.message : 'Falha inesperada.');
  }
}

/** Chamado pelo cron diário: executa os pedidos cujo prazo de desistência acabou. */
export async function runDuePurges(): Promise<{ checked: number; done: number; failed: number }> {
  if (!SUPABASE_URL || !SERVICE_KEY) return { checked: 0, done: 0, failed: 0 };
  const db = service();
  const { data } = await db.from('saas_deletion_requests').select('id').eq('status', 'pending').lte('scheduled_for', new Date().toISOString()).limit(5);
  let done = 0, failed = 0;
  for (const row of data || []) {
    const r = await runPurge(String(row.id));
    if (r.ok) done += 1; else failed += 1;
  }
  return { checked: (data || []).length, done, failed };
}

export default async function handler(req: VercelRequest, res: VercelResponse) {
  try {
    const raw = req.query.action;
    const action = String(Array.isArray(raw) ? raw[0] : raw || '');

    if (action === 'run-now') {
      if (req.method !== 'POST') return send(res, 405, { error: 'Método não permitido.' });
      if (!(await isPlatformAdmin(req))) return send(res, 404, { error: 'Not found' });
      const body = typeof req.body === 'string' ? JSON.parse(req.body || '{}') : (req.body || {});
      const id = String(body.id || '');
      if (!UUID.test(id)) return send(res, 400, { error: 'Pedido inválido.' });
      const out = await runPurge(id, { force: true });
      return send(res, out.ok ? 200 : 422, out);
    }

    if (action === 'export-plan' || action === 'export-page') {
      const user = await requireUser(req);
      if (!user) return send(res, 401, { error: 'Entre na sua conta para continuar.' });
      // Só o responsável principal (Master) leva os dados da empresa
      if (user.id !== user.masterId) return send(res, 403, { error: 'Só o responsável principal da conta pode exportar os dados.' });
      if (!DOUBLE_VERIFICATION_READY) return send(res, 403, { error: 'A exportação só é liberada com a dupla verificação ativa.' });
      const db = service();

      if (action === 'export-plan') {
        const [{ data: tables, error: e1 }, { data: counts, error: e2 }] = await Promise.all([
          db.rpc('f5_account_tables', { p_master: user.masterId }),
          db.rpc('f5_account_counts', { p_master: user.masterId }),
        ]);
        if (e1 || e2) return send(res, 500, { error: 'Não foi possível montar o mapa dos seus dados.' });
        const c = (counts || {}) as Record<string, number>;
        return send(res, 200, { tables: ((tables || []) as Array<{ table_name: string }>).map(t => ({ table: t.table_name, rows: Number(c[t.table_name] || 0) })).filter(t => t.rows > 0 && !EXPORT_SKIP.has(t.table)) });
      }

      const table = String(Array.isArray(req.query.table) ? req.query.table[0] : req.query.table || '');
      const offset = Math.max(0, parseInt(String(req.query.offset || '0'), 10) || 0);
      const { data: tables } = await db.rpc('f5_account_tables', { p_master: user.masterId });
      if (EXPORT_SKIP.has(table) || !((tables || []) as Array<{ table_name: string }>).some(t => t.table_name === table)) return send(res, 404, { error: 'Tabela não encontrada.' });
      const { data, error } = await db.rpc('f5_account_export_page', { p_master: user.masterId, p_table: table, p_offset: offset, p_limit: 1000 });
      if (error) return send(res, 500, { error: 'Falha ao ler a tabela.' });
      return send(res, 200, { rows: scrub(data || [], table), next: offset + 1000 });
    }

    return send(res, 404, { error: 'Not found' });
  } catch (err) {
    console.error('[api/account]', err instanceof Error ? err.message : err);
    return send(res, 500, { error: 'Falha ao processar.' });
  }
}
