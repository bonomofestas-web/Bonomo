import type { VercelRequest, VercelResponse } from '@vercel/node';
import { createClient } from '@supabase/supabase-js';

/**
 * /api/uazapi-admin?action=... — operações da UAZAPI que NÃO podem rodar no navegador.
 *
 * Antes o token admin da UAZAPI (VITE_UAZAPI_ADMIN_TOKEN) ia dentro do JavaScript público do site: qualquer
 * pessoa listava todas as instâncias e seus tokens. Agora ele só existe aqui (UAZAPI_ADMIN_TOKEN, sem VITE_).
 *
 * Ações (todas exigem a sessão do F5 em Authorization: Bearer):
 * - create-instance { name }            → cria a instância (só gestão: master, admin, diretoria, gerência, dev).
 * - configure-webhooks { sourceIds? }   → aponta o webhook das instâncias do PRÓPRIO Master para
 *                                         /api/whatsapp-webhook?k=<segredo>, com os eventos necessários.
 */

const SUPABASE_URL = process.env.VITE_SUPABASE_URL || '';
const ANON_KEY = process.env.VITE_SUPABASE_ANON_KEY || '';
const SERVICE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY || '';
const ADMIN_TOKEN = (process.env.UAZAPI_ADMIN_TOKEN || '').trim();
const SERVER_URL = String(process.env.UAZAPI_SERVER_URL || process.env.VITE_UAZAPI_SERVER_URL || '').trim().replace(/\/$/, '');
const WEBHOOK_SECRET = (process.env.WHATSAPP_WEBHOOK_SECRET || '').trim();
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const TOKEN_RE = /^[A-Za-z0-9_-]{8,128}$/;
const MANAGER_ROLES = new Set(['master', 'dev', 'admin', 'diretor', 'diretoria', 'gerencia']);
/** Eventos que o webhook realmente usa (presence/chats saíram: cada "digitando…" virava uma chamada à toa). */
const WEBHOOK_EVENTS = ['messages', 'messages_update', 'connection'];

const send = (res: VercelResponse, status: number, payload: unknown) => {
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json');
  res.setHeader('Cache-Control', 'no-store');
  res.end(JSON.stringify(payload));
};

const body = (req: VercelRequest): Record<string, unknown> => {
  const b = req.body as unknown;
  if (!b) return {};
  if (typeof b === 'string') {
    try { return JSON.parse(b); } catch { return {}; }
  }
  return b as Record<string, unknown>;
};

const publicUrl = (req: VercelRequest) => {
  const fromEnv = (process.env.WEBHOOK_PUBLIC_URL || process.env.VITE_WEBHOOK_PUBLIC_URL || process.env.APP_URL || '').trim().replace(/\/$/, '');
  if (fromEnv) return fromEnv.replace(/\/api\/whatsapp-webhook.*$/, '');
  const proto = String(req.headers['x-forwarded-proto'] || 'https').split(',')[0];
  return `${proto}://${req.headers['x-forwarded-host'] || req.headers.host}`;
};

/** Colaborador logado e seu Master, validados pelo próprio banco (mesmas funções usadas pelo RLS). */
async function caller(req: VercelRequest) {
  const header = String(req.headers.authorization || '');
  const token = header.startsWith('Bearer ') ? header.slice(7).trim() : '';
  if (!token) return null;
  const db = createClient(SUPABASE_URL, ANON_KEY, {
    auth: { persistSession: false, autoRefreshToken: false },
    global: { headers: { Authorization: `Bearer ${token}` } },
  });
  const [{ data: me }, { data: master }] = await Promise.all([db.rpc('f5_current_collaborator_id'), db.rpc('f5_current_master_id')]);
  if (!me || !master) return null;
  const svc = createClient(SUPABASE_URL, SERVICE_KEY, { auth: { persistSession: false, autoRefreshToken: false } });
  const { data: row } = await svc.from('collaborators').select('role, is_dev, sectors, department').eq('id', String(me)).maybeSingle();
  const role = String(row?.role || '').toLowerCase();
  const sectors: string[] = Array.isArray(row?.sectors) ? row!.sectors : [];
  const isManager = Boolean(row?.is_dev) || MANAGER_ROLES.has(role) || sectors.includes('diretoria') || sectors.includes('gerencia')
    || row?.department === 'diretoria' || row?.department === 'gerencia';
  return { me: String(me), masterId: String(master), isManager, svc };
}

const sourceToken = (s: any): string => {
  const cfg = s?.configuration || {};
  return String(s?.whatsapp_instance_id || cfg.token || cfg.instanceToken || cfg.instanceKey || '').trim();
};

export default async function handler(req: VercelRequest, res: VercelResponse) {
  if (req.method !== 'POST') return send(res, 405, { error: 'Use POST.' });
  if (!SUPABASE_URL || !ANON_KEY || !SERVICE_KEY) return send(res, 500, { error: 'Servidor sem configuração do banco.' });
  if (!SERVER_URL) return send(res, 500, { error: 'UAZAPI_SERVER_URL não configurada.' });

  try {
    const who = await caller(req);
    if (!who) return send(res, 401, { error: 'Sessão inválida. Entre novamente.' });
    const action = String(req.query.action || '');
    const b = body(req);

    if (action === 'create-instance') {
      if (!who.isManager) return send(res, 403, { error: 'Só a gestão pode criar instâncias de WhatsApp.' });
      if (!ADMIN_TOKEN) return send(res, 500, { error: 'UAZAPI_ADMIN_TOKEN não configurado no servidor.' });
      const name = String(b.name || '').replace(/[^A-Za-z0-9_-]/g, '_').slice(0, 64);
      if (!name) return send(res, 400, { error: 'Nome da instância inválido.' });
      const r = await fetch(`${SERVER_URL}/instance/create`, { signal: AbortSignal.timeout(30_000),
        method: 'POST',
        headers: { 'Content-Type': 'application/json', admintoken: ADMIN_TOKEN },
        body: JSON.stringify({ name }),
      });
      const data: any = await r.json().catch(() => ({}));
      if (!r.ok) return send(res, 502, { error: data.message || data.error || `Erro HTTP ${r.status} ao criar instância.` });
      const token = data.token || data.instance?.token || data.key || data.id;
      if (!token) return send(res, 502, { error: 'A UAZAPI não devolveu o token da instância.' });
      return send(res, 200, { success: true, token });
    }

    if (action === 'configure-webhooks') {
      // Só origens do Master de quem chama (pelo master_id da origem ou da unidade dela)
      const { data: venues } = await who.svc.from('venues').select('id').eq('master_id', who.masterId);
      const venueIds = (venues || []).map((v: any) => v.id);
      let q = who.svc.from('sources').select('id, master_id, venue_id, whatsapp_instance_id, configuration, status').eq('type', 'whatsapp_api');
      q = venueIds.length ? q.or(`master_id.eq.${who.masterId},venue_id.in.(${venueIds.join(',')})`) : q.eq('master_id', who.masterId);
      const { data: sources } = await q;
      const wanted = Array.isArray(b.sourceIds) ? new Set((b.sourceIds as unknown[]).map(String).filter((id) => UUID_RE.test(id))) : null;
      const url = `${publicUrl(req)}/api/whatsapp-webhook${WEBHOOK_SECRET ? `?k=${encodeURIComponent(WEBHOOK_SECRET)}` : ''}`;
      const results: Array<{ sourceId: string; ok: boolean }> = [];
      for (const s of sources || []) {
        if (wanted && !wanted.has(s.id)) continue;
        const token = sourceToken(s);
        if (!TOKEN_RE.test(token)) continue;
        const r = await fetch(`${SERVER_URL}/webhook`, { signal: AbortSignal.timeout(30_000),
          method: 'POST',
          headers: { 'Content-Type': 'application/json', token },
          body: JSON.stringify({ enabled: true, url, events: WEBHOOK_EVENTS, excludeMessages: ['wasSentByApi'], addUrlEvents: false, addUrlTypesMessages: false }),
        }).catch(() => null);
        results.push({ sourceId: s.id, ok: Boolean(r?.ok) });
      }
      return send(res, 200, { success: true, configured: results.filter((r) => r.ok).length, total: results.length, secured: Boolean(WEBHOOK_SECRET) });
    }

    return send(res, 404, { error: 'Ação desconhecida.' });
  } catch (err: any) {
    console.error('[api/uazapi-admin]', err?.message || err);
    return send(res, 500, { error: 'Erro no servidor.' });
  }
}
