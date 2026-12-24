import type { VercelRequest, VercelResponse } from '@vercel/node';
import { createClient } from '@supabase/supabase-js';
import { avatarReadyMail, sendMail } from './mail.js';
import { sendAvatarReady } from './fiore.js';

/**
 * /api/avatar-ready: avisa o dono por e-mail e WhatsApp (Fiore) que o avatar ficou pronto.
 *   POST { avatarId }  só a Gestão (as funções do banco exigem admin da plataforma, com o token de quem chama).
 * Sem RESEND_API_KEY/RESEND_FROM não envia e devolve { emailed: false }; o aviso na tela do dono acontece de qualquer forma.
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
  const anon = process.env.VITE_SUPABASE_ANON_KEY || process.env.SUPABASE_ANON_KEY || '';
  const header = String(req.headers.authorization || '');
  const token = header.startsWith('Bearer ') ? header.slice(7).trim() : '';
  if (!url || !anon || !token) return send(res, 401, { error: 'Autenticação obrigatória.' });
  let body: any = req.body;
  if (typeof body === 'string') { try { body = JSON.parse(body); } catch { body = {}; } }
  const avatarId = String(body?.avatarId || '');
  if (!UUID.test(avatarId)) return send(res, 400, { error: 'Avatar inválido.' });

  const asUser = createClient(url, anon, { global: { headers: { Authorization: `Bearer ${token}` } }, auth: { autoRefreshToken: false, persistSession: false } });
  const { data: info, error } = await asUser.rpc('platform_avatar_ready_info', { p_id: avatarId });
  if (error) return send(res, 403, { error: 'Somente a Gestão envia este aviso.' });
  const i: any = info;
  if (!i || i.status !== 'configurado') return send(res, 400, { error: 'O avatar ainda não está configurado.' });
  if (i.notified) return send(res, 200, { emailed: false, already: true });

  const appUrl = (process.env.APP_URL || 'https://app.sistemaf5.com.br').trim();
  const mail = avatarReadyMail(String(i.name || 'Avatar'), String(i.owner_name || ''), appUrl);
  const emailed = i.email ? await sendMail(String(i.email), mail.subject, mail.html) : false;
  const whatsapped = i.phone ? await sendAvatarReady(String(i.phone), String(i.owner_name || ''), String(i.name || 'Avatar'), String(i.brief || '')) : false;
  await asUser.rpc('platform_avatar_mark_notified', { p_id: avatarId });
  return send(res, 200, { emailed, whatsapped });
}
