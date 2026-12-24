import type { VercelRequest, VercelResponse } from '@vercel/node';
import { createHash, randomBytes, randomInt, timingSafeEqual } from 'node:crypto';
import { db } from './mcp-scope.js';

/**
 * /api/qr-login: entrar no computador autorizando pelo celular (QR Code).
 *   POST ?action=start  → cria a sessão; devolve { id, secret, code }. O QR leva só o id; o segredo fica no computador.
 *   POST ?action=poll   { id, secret } → { status }
 *   POST ?action=claim  { id, secret } → { token_hash } (uma única vez, só depois de aprovada pelo celular logado)
 * A aprovação é feita no banco (qr_login_approve, exige celular logado e o número certo). Tudo vale 2 minutos.
 */
const TTL_MS = 2 * 60_000;
const send = (res: VercelResponse, status: number, body: unknown) => {
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json');
  res.setHeader('Cache-Control', 'no-store');
  res.end(JSON.stringify(body));
};
const sha = (v: string) => createHash('sha256').update(v).digest('hex');
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const ipOf = (req: VercelRequest) => String(req.headers['x-forwarded-for'] || '').split(',')[0].trim().slice(0, 64) || 'desconhecido';

async function body(req: VercelRequest): Promise<any> {
  if (req.body && typeof req.body === 'object') return req.body;
  let raw = typeof req.body === 'string' ? req.body : '';
  if (!raw) for await (const chunk of req) raw += chunk;
  try { return JSON.parse(raw || '{}'); } catch { return {}; }
}

const agentOf = (ua: string) => {
  const os = /Windows/i.test(ua) ? 'Windows' : /Mac OS|Macintosh/i.test(ua) ? 'Mac' : /Linux/i.test(ua) ? 'Linux' : 'computador';
  const br = /Edg\//i.test(ua) ? 'Edge' : /Chrome\//i.test(ua) ? 'Chrome' : /Firefox\//i.test(ua) ? 'Firefox' : /Safari\//i.test(ua) ? 'Safari' : 'navegador';
  return `${br} no ${os}`;
};

export default async function handler(req: VercelRequest, res: VercelResponse) {
  if (req.method !== 'POST') return send(res, 405, { error: 'Use POST.' });
  const action = String(Array.isArray(req.query.action) ? req.query.action[0] : req.query.action || '');
  const admin = db();
  try {
    if (action === 'start') {
      // freio por endereço: no máximo 8 pedidos a cada 10 minutos
      const ip = ipOf(req);
      const { count } = await admin.from('login_qr_sessions').select('id', { count: 'exact', head: true }).eq('req_ip', ip).gte('created_at', new Date(Date.now() - 10 * 60_000).toISOString());
      if ((count || 0) >= 8) return send(res, 429, { error: 'Muitos pedidos. Aguarde alguns minutos.' });
      const secret = randomBytes(32).toString('hex');
      const code = randomInt(10, 100);
      const decoys: number[] = [];
      while (decoys.length < 2) { const d = randomInt(10, 100); if (d !== code && !decoys.includes(d)) decoys.push(d); }
      const { data, error } = await admin.from('login_qr_sessions').insert({
        secret_hash: sha(secret), code, decoys, req_ip: ip, req_agent: agentOf(String(req.headers['user-agent'] || '')), expires_at: new Date(Date.now() + TTL_MS).toISOString(),
      }).select('id').single();
      if (error || !data) return send(res, 500, { error: 'Não foi possível gerar o QR Code.' });
      return send(res, 200, { id: data.id, secret, code, expires_in: TTL_MS / 1000 });
    }

    if (action === 'poll' || action === 'claim') {
      const b = await body(req);
      const id = String(b.id || ''), secret = String(b.secret || '');
      if (!UUID.test(id) || !/^[0-9a-f]{64}$/.test(secret)) return send(res, 400, { error: 'Pedido inválido.' });
      const { data: s } = await admin.from('login_qr_sessions').select('id, secret_hash, status, approved_email, expires_at').eq('id', id).maybeSingle();
      const a = Buffer.from(sha(secret)), c = Buffer.from(String(s?.secret_hash || '0'.repeat(64)));
      if (!s || a.length !== c.length || !timingSafeEqual(a, c)) return send(res, 404, { error: 'Sessão não encontrada.' });
      const expired = new Date(s.expires_at).getTime() < Date.now();
      if (action === 'poll') return send(res, 200, { status: expired && s.status !== 'claimed' ? 'expired' : s.status });
      if (expired || s.status !== 'approved' || !s.approved_email) return send(res, 409, { error: 'Ainda não autorizado ou vencido.' });
      // retirada única: só quem muda de "approved" para "claimed" recebe a sessão
      const { data: taken } = await admin.from('login_qr_sessions').update({ status: 'claimed' }).eq('id', id).eq('status', 'approved').select('approved_email').maybeSingle();
      if (!taken?.approved_email) return send(res, 409, { error: 'Esta sessão já foi usada.' });
      const { data: collab } = await admin.from('collaborators').select('id').ilike('email', String(taken.approved_email).replace(/[\\%_]/g, '\\$&')).eq('active', true).limit(1);
      if (!collab?.length) return send(res, 403, { error: 'Acesso bloqueado.' });
      const { data: link, error: linkErr } = await admin.auth.admin.generateLink({ type: 'magiclink', email: taken.approved_email });
      const tokenHash = (link as any)?.properties?.hashed_token;
      if (linkErr || !tokenHash) return send(res, 500, { error: 'Não foi possível entrar. Tente de novo.' });
      return send(res, 200, { token_hash: tokenHash });
    }
    return send(res, 404, { error: 'Rota não encontrada.' });
  } catch (e: any) {
    console.error('[qr-login]', e?.message);
    return send(res, 500, { error: 'Erro interno.' });
  }
}
