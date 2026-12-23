import type { VercelRequest, VercelResponse } from '@vercel/node';
import { createClient } from '@supabase/supabase-js';

/**
 * /api/spaces: troca do espaço de trabalho ativo da sessão.
 *   POST { spaceId }  confere que quem chama tem ficha ATIVA naquele espaço e grava o espaço no token
 *                     (app_metadata.active_space_id, só o servidor escreve). O app renova a sessão em seguida.
 * O banco revalida o espaço a cada requisição (f5_active_space): token velho ou adulterado nunca dá acesso.
 */
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const send = (res: VercelResponse, status: number, body: unknown) => {
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json');
  res.setHeader('Cache-Control', 'no-store');
  res.end(JSON.stringify(body));
};

export default async function handler(req: VercelRequest, res: VercelResponse) {
  if (req.method !== 'POST') return send(res, 405, { error: 'Use POST.' });
  const url = process.env.VITE_SUPABASE_URL || process.env.SUPABASE_URL || '';
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY || '';
  const header = String(req.headers.authorization || '');
  const token = header.startsWith('Bearer ') ? header.slice(7).trim() : '';
  if (!url || !key || !token) return send(res, 401, { error: 'Autenticação obrigatória.' });

  let body: any = req.body;
  if (typeof body === 'string') { try { body = JSON.parse(body); } catch { body = {}; } }
  const spaceId = String(body?.spaceId || '');
  if (!UUID.test(spaceId)) return send(res, 400, { error: 'Espaço inválido.' });

  const db = createClient(url, key, { auth: { autoRefreshToken: false, persistSession: false } });
  const { data, error } = await db.auth.getUser(token);
  const user = data?.user;
  const email = user?.email?.trim().toLowerCase();
  if (error || !user || !email) return send(res, 401, { error: 'Sessão inválida.' });

  const { data: rows } = await db.from('collaborators').select('id, master_id, active').ilike('email', email.replace(/[\\%_]/g, '\\$&')).limit(100);
  const member = (rows || []).some((r: any) => r.active !== false && (r.master_id || r.id) === spaceId);
  const { data: space } = await db.from('spaces').select('id').eq('id', spaceId).maybeSingle();
  if (!member || !space) return send(res, 403, { error: 'Você não faz parte deste espaço.' });

  const { error: upErr } = await db.auth.admin.updateUserById(user.id, {
    app_metadata: { ...(user.app_metadata || {}), active_space_id: spaceId },
  });
  if (upErr) return send(res, 500, { error: 'Não foi possível trocar de espaço.' });
  return send(res, 200, { ok: true, spaceId });
}
