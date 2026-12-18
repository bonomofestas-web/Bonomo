import type { VercelRequest, VercelResponse } from '@vercel/node';
import { createClient } from '@supabase/supabase-js';
import { sendNotification, setVapidDetails } from 'web-push';
import { requireUser } from './require-user.js';

/**
 * Notificações push (PWA).
 *   GET  ?action=key    chave pública para o aparelho se inscrever
 *   POST ?action=test   envia um aviso aos aparelhos de quem está logado
 *   POST ?action=event  chamado pelos gatilhos do banco (segredo do cofre): { kind: 'notification' | 'message' | 'lead', id }
 */

const db = () => createClient(
  process.env.VITE_SUPABASE_URL || process.env.SUPABASE_URL || '',
  process.env.SUPABASE_SERVICE_ROLE_KEY || '',
  { auth: { autoRefreshToken: false, persistSession: false } },
);

const publicKey = () => (process.env.VAPID_PUBLIC_KEY || '').trim();
const privateKey = () => (process.env.VAPID_PRIVATE_KEY || '').trim();
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MANAGER_ROLES = ['master', 'admin', 'gerencia'];

export interface PushContent {
  title: string;
  body: string;
  /** Avisos com a mesma etiqueta se substituem na tela do aparelho (um por conversa). */
  tag: string;
  data: Record<string, unknown>;
}
interface Delivery { masterId: string; recipients: string[]; type: string; content: PushContent }

export type Sender = (subscription: { endpoint: string; keys: { p256dh: string; auth: string } }, payload: string) => Promise<unknown>;

const webPushSender: Sender = (subscription, payload) => {
  setVapidDetails('https://sistemaf5.com.br', publicKey(), privateKey());
  return sendNotification(subscription, payload, { TTL: 60 * 60 * 12, urgency: 'high' });
};

const preview = (text: string): string => {
  const clean = String(text || '').replace(/^\[media:[^\]]*\]\s*/i, '').replace(/\s+/g, ' ').trim();
  return clean.length > 140 ? `${clean.slice(0, 139)}…` : clean || 'Mensagem recebida';
};

/** Donos do lead conforme a responsabilidade da etapa; sem dono, a gestão da conta. */
async function leadRecipients(lead: any): Promise<string[]> {
  const { data: funnel } = lead.funnel_id
    ? await db().from('commercial_funnels').select('stages').eq('id', lead.funnel_id).maybeSingle()
    : { data: null };
  const stage = (Array.isArray(funnel?.stages) ? funnel.stages : []).find((s: any) => s?.id === lead.stage);
  const resp = stage?.responsibility || 'both';
  const owners = [resp !== 'closer' && lead.sdr_id, resp !== 'sdr' && lead.closer_id].filter(Boolean) as string[];
  if (owners.length) return owners;
  const { data: managers } = await db().from('collaborators')
    .select('id').or(`id.eq.${lead.master_id},and(master_id.eq.${lead.master_id},role.in.(${MANAGER_ROLES.join(',')}))`);
  return (managers || []).map((m: any) => m.id);
}

const LEAD_COLS = 'id, name, master_id, sdr_id, closer_id, stage, funnel_id, source_name, created_at';

async function describe(kind: string, id: string): Promise<Delivery | null> {
  if (kind === 'notification') {
    const { data: n } = await db().from('notifications')
      .select('id, master_id, recipient_id, type, title, body, entity_type, entity_id, payload, read_at').eq('id', id).maybeSingle();
    if (!n || n.read_at) return null;
    return {
      masterId: n.master_id, recipients: [n.recipient_id], type: n.type,
      content: {
        title: n.title, body: n.body || '', tag: `n:${n.id}`,
        data: { notificationId: n.id, type: n.type, entityType: n.entity_type, entityId: n.entity_id, payload: n.payload || {} },
      },
    };
  }

  if (kind === 'message') {
    const { data: a } = await db().from('lead_activities').select('id, lead_id, master_id, text').eq('id', id).maybeSingle();
    if (!a?.lead_id) return null;
    const { data: lead } = await db().from('leads').select(LEAD_COLS).eq('id', a.lead_id).maybeSingle();
    if (!lead || (a.master_id && a.master_id !== lead.master_id)) return null;
    // Lead recém-criado: o aviso de "lead novo" já cobre a primeira mensagem
    if (Date.now() - new Date(lead.created_at).getTime() < 60_000) return null;
    return {
      masterId: lead.master_id, recipients: await leadRecipients(lead), type: 'message',
      content: {
        title: lead.name || 'Nova mensagem', body: preview(a.text), tag: `lead:${lead.id}`,
        data: { type: 'message', entityType: 'lead', entityId: lead.id, payload: { leadId: lead.id, funnelId: lead.funnel_id } },
      },
    };
  }

  if (kind === 'lead') {
    const { data: lead } = await db().from('leads').select(LEAD_COLS).eq('id', id).maybeSingle();
    if (!lead) return null;
    return {
      masterId: lead.master_id, recipients: await leadRecipients(lead), type: 'new_opportunity',
      content: {
        title: 'Novo lead para você', body: [lead.name, lead.source_name].filter(Boolean).join(' · '), tag: `lead:${lead.id}`,
        data: { type: 'new_opportunity', entityType: 'lead', entityId: lead.id, payload: { leadId: lead.id, funnelId: lead.funnel_id } },
      },
    };
  }
  return null;
}

/** Envia aos aparelhos dos destinatários DA CONTA, respeitando o que cada um silenciou. */
async function deliver({ masterId, recipients, type, content }: Delivery, send: Sender): Promise<number> {
  const ids = Array.from(new Set(recipients));
  if (!masterId || ids.length === 0) return 0;
  const [{ data: subs }, { data: prefs }, { data: people }] = await Promise.all([
    db().from('push_subscriptions').select('id, collaborator_id, endpoint, p256dh, auth').eq('master_id', masterId).in('collaborator_id', ids),
    db().from('notification_prefs').select('collaborator_id, muted_types').eq('master_id', masterId).in('collaborator_id', ids),
    db().from('collaborators').select('id, active').in('id', ids),
  ]);
  const off = new Set([
    ...(prefs || []).filter((p: any) => (p.muted_types || []).includes(type)).map((p: any) => p.collaborator_id),
    ...(people || []).filter((p: any) => p.active === false).map((p: any) => p.id),
  ]);
  const payload = JSON.stringify(content);
  let sent = 0;
  await Promise.all((subs || []).filter((s: any) => !off.has(s.collaborator_id)).map(async (s: any) => {
    try {
      await send({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, payload);
      sent++;
    } catch (e: any) {
      // 404/410: o aparelho não existe mais (app removido ou permissão revogada)
      if (e?.statusCode === 404 || e?.statusCode === 410) await db().from('push_subscriptions').delete().eq('id', s.id);
      else console.error('[push] envio falhou', e?.statusCode || e?.message);
    }
  }));
  return sent;
}

export async function dispatchEvent(kind: string, id: string, send: Sender = webPushSender): Promise<number> {
  if (!UUID.test(id)) return 0;
  const delivery = await describe(kind, id);
  return delivery ? deliver(delivery, send) : 0;
}

async function cronAllowed(req: VercelRequest): Promise<boolean> {
  const header = String(req.headers.authorization || '');
  if (!header.startsWith('Bearer ')) return false;
  const secret = (process.env.CRON_SECRET || '').trim();
  if (secret && header === `Bearer ${secret}`) return true;
  const { data } = await db().rpc('f5_cron_secret_ok', { p_secret: header.slice(7).trim() });
  return data === true;
}

export default async function push(req: VercelRequest, res: VercelResponse) {
  const action = String(req.query.action || '');
  const ready = Boolean(publicKey() && privateKey());

  if (action === 'key' && req.method === 'GET') return res.status(200).json({ publicKey: ready ? publicKey() : '' });
  if (req.method !== 'POST') return res.status(405).json({ error: 'Método não suportado.' });

  if (action === 'test') {
    const user = await requireUser(req);
    if (!user) return res.status(401).json({ error: 'Sessão inválida. Entre novamente.' });
    if (!ready) return res.status(503).json({ error: 'As notificações ainda não foram configuradas no servidor.' });
    const sent = await deliver({
      masterId: user.masterId, recipients: [user.id], type: 'test',
      content: { title: 'F5 System', body: 'Notificações ativadas neste aparelho.', tag: 'test', data: {} },
    }, webPushSender);
    return res.status(200).json({ sent });
  }

  if (action === 'event') {
    if (!(await cronAllowed(req))) return res.status(404).json({ error: 'Not found' });
    if (!ready) return res.status(200).json({ sent: 0 });
    const body = typeof req.body === 'string' ? JSON.parse(req.body || '{}') : req.body || {};
    return res.status(200).json({ sent: await dispatchEvent(String(body.kind || ''), String(body.id || '')) });
  }
  return res.status(404).json({ error: 'Rota não encontrada.' });
}
