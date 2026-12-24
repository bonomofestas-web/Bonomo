import type { VercelRequest, VercelResponse } from '@vercel/node';
import { createClient } from '@supabase/supabase-js';
import { avatarConfiguringMail, avatarReadyMail, sendMail } from './mail.js';
import { sendAvatarReady } from './fiore.js';

/**
 * /api/avatar-ready: avisa o dono, em cada etapa do avatar, por e-mail (Resend), WhatsApp (Fiore) e mensagem no Suporte (#IMP).
 *   POST { avatarId, stage }  stage = 'em_configuracao' | 'configurado' (padrão). Só a Gestão (as funções exigem admin da plataforma).
 * Cada etapa é avisada uma vez; o resultado (e-mail e WhatsApp ok ou não) fica no histórico do #IMP.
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
  const stage: 'em_configuracao' | 'configurado' = body?.stage === 'em_configuracao' ? 'em_configuracao' : 'configurado';
  if (!UUID.test(avatarId)) return send(res, 400, { error: 'Avatar inválido.' });

  const asUser = createClient(url, anon, { global: { headers: { Authorization: `Bearer ${token}` } }, auth: { autoRefreshToken: false, persistSession: false } });
  const { data: info, error } = await asUser.rpc('platform_avatar_ready_info', { p_id: avatarId });
  if (error) return send(res, 403, { error: 'Somente a Gestão envia este aviso.' });
  const i: any = info;
  if (!i || i.status !== stage) return send(res, 400, { error: 'O avatar não está nesta etapa.' });
  if (Array.isArray(i.notified_stages) && i.notified_stages.includes(stage)) return send(res, 200, { already: true });

  const appUrl = (process.env.PUBLIC_APP_URL || 'https://sistemaf5.com.br').trim().replace(/\/$/, '');
  const name = String(i.name || 'Avatar');
  const mail = stage === 'em_configuracao' ? avatarConfiguringMail(name, String(i.owner_name || ''), appUrl) : avatarReadyMail(name, String(i.owner_name || ''), appUrl);
  const emailed = i.email ? await sendMail(String(i.email), mail.subject, mail.html) : false;
  const whatsapped = i.phone ? await sendAvatarReady(String(i.phone), String(i.owner_name || ''), name, String(i.brief || ''), stage) : false;
  if (i.ticket_id) {
    const text = stage === 'em_configuracao'
      ? `Recebemos as orientações do ${name}. O nosso time já está configurando e em breve ele estará disponível.`
      : `${name} está pronto para o treinamento. Ele já mandou uma mensagem para você nas Mensagens: responda por lá para concluir o treinamento.`;
    await asUser.rpc('platform_support_auto_message', { p_ticket: i.ticket_id, p_text: text });
  }
  const label = stage === 'em_configuracao' ? 'Em configuração' : 'Em treinamento';
  await asUser.rpc('platform_avatar_stage_notified', { p_id: avatarId, p_stage: stage,
    p_result: `Aviso "${label}": e-mail ${emailed ? 'enviado' : i.email ? 'não enviado' : 'sem e-mail cadastrado'}, WhatsApp ${whatsapped ? 'enviado' : i.phone ? 'não enviado' : 'sem telefone cadastrado'}, mensagem no Suporte ${i.ticket_id ? 'enviada' : 'sem chamado'}.` });
  return send(res, 200, { emailed, whatsapped });
}
