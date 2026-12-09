import type { VercelRequest, VercelResponse } from '@vercel/node';
import { createClient } from '@supabase/supabase-js';
import { createHash, createHmac, timingSafeEqual } from 'crypto';
import { db, isUuid, normalizeNumber, UAZAPI_URL } from './mcp-scope.js';
import { MediaError, storeAgentMedia } from './agent-files.js';
import { decryptSecret, encryptSecret } from './agent-crypto.js';
import { attempt, generateWebhookSecret, loadHooks, validateWebhookUrl, type HookRow } from './agent-webhook.js';

/**
 * Fiore Assistente: agente de WhatsApp que atende gestores/Masters por número cadastrado.
 * Fluxo: webhook da UAZAPI (source do Fiore) -> handleFioreMessage -> webhook do agente EXTERNO (assinado) ->
 * o agente responde chamando POST /api/fiore com o token de sessão (ferramentas abaixo).
 *
 * Isolamento (regra suprema): o token de sessão carrega o master_id do número cadastrado e TODA ferramenta filtra por ele.
 * Número não cadastrado nunca chega ao agente. O master_id nunca vem de parâmetro da ferramenta.
 */

const SUPABASE_URL = process.env.VITE_SUPABASE_URL || '';
const ANON_KEY = process.env.VITE_SUPABASE_ANON_KEY || '';
const UAZAPI_ADMIN_TOKEN = (process.env.UAZAPI_ADMIN_TOKEN || '').trim();
const WEBHOOK_SECRET = (process.env.WHATSAPP_WEBHOOK_SECRET || '').trim();
const PUBLIC_URL = (process.env.WEBHOOK_PUBLIC_URL || process.env.APP_URL || 'https://sistemaf5.com.br').trim().replace(/\/$/, '').replace(/\/api\/whatsapp-webhook.*$/, '');
const MANAGER_ROLES = ['master', 'diretor', 'admin', 'gerencia'];
const SESSION_TTL_MS = 6 * 3600_000;
/** Quanto tempo a fila de um agente espera depois que alguém pede para falar com ele pelo Fiore. */
export const HOLD_MS = 10 * 60_000;
/** Janela em que um agente com atividade recente conta como ocupado. */
const BUSY_WINDOW_MS = 10 * 60_000;
/** Endereço das ferramentas, entregue ao agente externo em cada evento. */
const FIORE_API_URL = `${(process.env.PUBLIC_APP_URL || 'https://sistemaf5.com.br').replace(/\/$/, '')}/api/fiore`;
const UNKNOWN_REPLY_EVERY_MS = 24 * 3600_000;

const send = (res: VercelResponse, status: number, body: unknown) => {
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json');
  res.setHeader('Cache-Control', 'no-store');
  res.end(JSON.stringify(body));
};

class FioreError extends Error {}

/* ───────────── Token de sessão (sem estado, assinado) ───────────── */

function signKey(): Buffer {
  const raw = process.env.AI_KEYS_ENCRYPTION_KEY || '';
  if (!raw) throw new Error('AI_KEYS_ENCRYPTION_KEY não configurada no servidor.');
  return createHmac('sha256', 'fiore-session-v1').update(raw).digest();
}
const b64 = (s: string) => Buffer.from(s, 'utf8').toString('base64url');

interface Session { m: string; p: string; c: string; exp: number }

export function issueSessionToken(s: { masterId: string; phone: string; contactId: string }): string {
  const body = b64(JSON.stringify({ m: s.masterId, p: s.phone, c: s.contactId, exp: Date.now() + SESSION_TTL_MS } satisfies Session));
  const sig = createHmac('sha256', signKey()).update(body).digest('base64url');
  return `fs1.${body}.${sig}`;
}

function readSessionToken(token: string): Session | null {
  const [v, body, sig] = token.split('.');
  if (v !== 'fs1' || !body || !sig) return null;
  const expected = createHmac('sha256', signKey()).update(body).digest('base64url');
  const a = Buffer.from(sig);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !timingSafeEqual(a, b)) return null;
  try {
    const s = JSON.parse(Buffer.from(body, 'base64url').toString('utf8')) as Session;
    return s.exp > Date.now() && isUuid(s.m) && isUuid(s.c) && s.p ? s : null;
  } catch { return null; }
}

/* ───────────── Configuração, instâncias e envio ───────────── */

async function settings() {
  const { data } = await db().from('fiore_settings').select('webhook_url, webhook_secret_ciphertext, enabled, unknown_reply, max_concurrent, queue_notice').eq('id', true).maybeSingle();
  return data;
}

const hashToken = (t: string) => createHash('sha256').update(t, 'utf8').digest('hex');
const INSTANCE_COLS = 'id, name, phone, status, token_ciphertext';

/** Instância do Fiore pelo token que a UAZAPI manda no webhook (números da F5, nunca origens de clientes). */
export async function findFioreInstance(token: string) {
  if (!token) return null;
  const { data } = await db().from('fiore_instances').select(INSTANCE_COLS).eq('token_hash', hashToken(token)).maybeSingle();
  return data;
}

/** Por qual número responder: o da última conversa do telefone; senão o primeiro conectado. */
async function instanceFor(phone: string) {
  const { data: sess } = await db().from('fiore_sessions').select('instance_id').eq('phone', phone).maybeSingle();
  if (sess?.instance_id) {
    const { data } = await db().from('fiore_instances').select(INSTANCE_COLS).eq('id', sess.instance_id).maybeSingle();
    if (data) return data;
  }
  const { data } = await db().from('fiore_instances').select(INSTANCE_COLS).eq('status', 'connected').order('created_at').limit(1).maybeSingle();
  return data;
}

async function messagingPaused(): Promise<boolean> {
  const { data } = await db().from('system_feature_flags').select('status').eq('feature_id', 'whatsapp_messaging').maybeSingle();
  return data?.status === 'disabled' || data?.status === 'coming_soon';
}

async function uazapi(inst: { token_ciphertext: string }, path: string, body: Record<string, unknown>): Promise<string | undefined> {
  if (!UAZAPI_URL) throw new FioreError('Servidor de WhatsApp não configurado.');
  if (await messagingPaused()) throw new FioreError('Envio de mensagens pausado no sistema.');
  const res = await fetch(`${UAZAPI_URL}${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', token: decryptSecret(inst.token_ciphertext) },
    body: JSON.stringify(body),
  });
  const out: any = await res.json().catch(() => ({}));
  if (!res.ok || out?.error || out?.status === 'error') {
    throw new FioreError(String(out?.message_ptbr || out?.message || out?.error || `Falha no envio (HTTP ${res.status}).`).slice(0, 300));
  }
  return String(out?.messageid || out?.messageId || out?.key?.id || out?.id || '') || undefined;
}

async function sendText(inst: { token_ciphertext: string }, phone: string, text: string) {
  const number = normalizeNumber(phone);
  if (!number) throw new FioreError('Telefone inválido.');
  return uazapi(inst, '/send/text', { number, text, readchat: true, delay: Math.min(5000, 1200 + text.length * 30), track_source: 'f5_fiore', track_id: `fiore_${Date.now()}` });
}

const MEDIA_TYPES = ['image', 'video', 'audio', 'voice', 'document'];

/* ───────────── Fila do Fiore ───────────── */

/** Uma conversa sem fim declarado é encerrada após este tempo para a fila andar. */
const TURN_TIMEOUT_MS = 3 * 60_000;
const MAX_DELIVERY_ATTEMPTS = 3;

function hookOf(st: any, masterId: string): HookRow {
  return { enabled: true, id: 'fiore', master_id: masterId, collaborator_id: 'fiore', url: st.webhook_url, secret_ciphertext: st.webhook_secret_ciphertext, consecutive_failures: 0, agentName: 'Fiore', funnelIds: [] };
}

/** Libera a vez de quem passou do tempo (o agente ainda pode responder depois; a fila só não trava). */
async function expireStale() {
  await db().from('fiore_queue').update({ status: 'done', finished_at: new Date().toISOString(), error: 'Vez encerrada por tempo.' })
    .eq('status', 'active').lt('started_at', new Date(Date.now() - TURN_TIMEOUT_MS).toISOString());
}

/** Entrega a vez aos próximos da fila enquanto houver vaga (max_concurrent conversas ao mesmo tempo). */
export async function pumpFiore(depth = 0): Promise<void> {
  const st = await settings();
  if (!st?.enabled || !st.webhook_url || !st.webhook_secret_ciphertext || depth > 20) return;
  await expireStale();
  const { count: active } = await db().from('fiore_queue').select('id', { count: 'exact', head: true }).eq('status', 'active');
  if ((active || 0) >= (st.max_concurrent || 1)) return;
  const { data: next } = await db().from('fiore_queue').select('id, master_id, contact_id, instance_id, phone, kind, payload, attempts')
    .eq('status', 'queued').lte('available_at', new Date().toISOString()).order('first_message_at').limit(1).maybeSingle();
  if (!next) return;
  // reserva: só quem trocar queued -> active executa (ticks simultâneos não duplicam)
  const { data: won } = await db().from('fiore_queue').update({ status: 'active', started_at: new Date().toISOString(), attempts: (next.attempts || 0) + 1 })
    .eq('id', next.id).eq('status', 'queued').select('id');
  if (!won?.length) return pumpFiore(depth + 1);
  const { data: contact } = await db().from('fiore_contacts').select('id, name, phone').eq('id', next.contact_id).eq('master_id', next.master_id).eq('active', true).maybeSingle();
  if (!contact) {
    await db().from('fiore_queue').update({ status: 'failed', finished_at: new Date().toISOString(), error: 'Número inativo ou removido.' }).eq('id', next.id);
    return pumpFiore(depth + 1);
  }
  const base = {
    session_token: issueSessionToken({ masterId: next.master_id, phone: contact.phone, contactId: contact.id }),
    api_url: FIORE_API_URL,
    contact: { name: contact.name, phone: contact.phone },
    queue_item_id: next.id,
  };
  const res = next.kind === 'task'
    ? await attempt(hookOf(st, next.master_id), 'fiore.task.due', { ...base, task: next.payload?.task })
    : await attempt(hookOf(st, next.master_id), 'fiore.message.received', { ...base, messages: next.payload?.messages || [] });
  if (!res.ok) {
    if (next.attempts + 1 < MAX_DELIVERY_ATTEMPTS) {
      const { error } = await db().from('fiore_queue').update({ status: 'queued', started_at: null, error: res.error || null, available_at: new Date(Date.now() + 60_000 * (next.attempts + 1)).toISOString() }).eq('id', next.id);
      if (error) await db().from('fiore_queue').update({ status: 'failed', finished_at: new Date().toISOString(), error: res.error || null }).eq('id', next.id);
    } else {
      await db().from('fiore_queue').update({ status: 'failed', finished_at: new Date().toISOString(), error: res.error || 'Agente não respondeu.' }).eq('id', next.id);
      if (next.kind === 'task' && next.payload?.task?.id) await db().from('fiore_tasks').update({ last_error: String(res.error || 'Agente não respondeu.').slice(0, 200) }).eq('id', next.payload.task.id);
    }
  }
  return pumpFiore(depth + 1);
}

/** Encerra a vez deste número (o agente terminou) e chama o próximo da fila. */
async function finishTurn(phone: string, masterId: string) {
  await db().from('fiore_queue').update({ status: 'done', finished_at: new Date().toISOString() }).eq('phone', phone).eq('master_id', masterId).eq('status', 'active');
  await db().from('fiore_sessions').update({ status: 'idle' }).eq('phone', phone).eq('master_id', masterId);
  await pumpFiore();
  return { finished: true };
}

/** Chamado pelo tick: destrava e entrega a vez. */
export async function tickFiore(): Promise<{ tasks: number }> {
  const tasks = await runDueFioreTasks();
  await pumpFiore();
  return { tasks };
}

/* ───────────── Entrada: mensagem recebida em um número do Fiore ───────────── */

export interface FioreInbound { phone: string; text: string; mediaUrl?: string | null; mediaType?: string | null; messageId?: string | null; pushName?: string | null }

/**
 * Trata a mensagem recebida por um número do Fiore. Nunca cria lead. Número cadastrado: entra na FILA do Fiore.
 * Desconhecido: resposta genérica no máximo 1 vez por dia por número (evita laço e spam).
 */
export async function handleFioreMessage(inst: { id: string; name: string; token_ciphertext: string }, m: FioreInbound): Promise<void> {
  const st = await settings();
  if (!st?.enabled) return;
  const phone = normalizeNumber(m.phone).replace(/@.*$/, '');
  if (!phone) return;
  const now = new Date().toISOString();

  const { data: contact } = await db().from('fiore_contacts').select('id, master_id, name').eq('phone', phone).eq('active', true).maybeSingle();
  if (!contact) {
    const key = `unk:${phone}`;
    if (Date.now() - (unknownSeen.get(key) || 0) < UNKNOWN_REPLY_EVERY_MS) return;
    unknownSeen.set(key, Date.now());
    if (st.unknown_reply?.trim()) await sendText(inst, phone, st.unknown_reply.trim()).catch(e => console.error('[fiore] resposta genérica', e?.message));
    return;
  }

  await db().from('fiore_sessions').upsert({
    phone, master_id: contact.master_id, contact_id: contact.id, instance_id: inst.id, last_message_at: now, status: 'waiting_agent',
  }, { onConflict: 'phone' });

  const message = { id: m.messageId || null, text: m.text, media_url: m.mediaUrl || null, media_type: m.mediaType || null, push_name: m.pushName || null, received_at: now };
  // mensagens do mesmo número que ainda esperam se juntam no mesmo item
  const { data: waiting } = await db().from('fiore_queue').select('id, payload').eq('phone', phone).eq('kind', 'message').eq('status', 'queued').maybeSingle();
  let itemId: string | undefined;
  if (waiting) {
    const list = Array.isArray(waiting.payload?.messages) ? waiting.payload.messages : [];
    await db().from('fiore_queue').update({ payload: { messages: [...list, message].slice(-20) } }).eq('id', waiting.id);
    itemId = waiting.id;
  } else {
    const { data: row, error } = await db().from('fiore_queue').insert({
      master_id: contact.master_id, contact_id: contact.id, instance_id: inst.id, phone, kind: 'message', payload: { messages: [message] },
    }).select('id').single();
    if (error) { console.error('[fiore] fila', error.message); return; }
    itemId = row.id;
  }

  await pumpFiore();

  // avisa uma vez quem ficou esperando (posição na fila)
  const { data: me } = await db().from('fiore_queue').select('id, status, first_message_at, notified_at').eq('id', itemId).maybeSingle();
  if (me?.status === 'queued' && !me.notified_at) {
    const { count: ahead } = await db().from('fiore_queue').select('id', { count: 'exact', head: true }).in('status', ['queued', 'active']).lt('first_message_at', me.first_message_at);
    await db().from('fiore_queue').update({ notified_at: now }).eq('id', me.id);
    const text = (st.queue_notice || '').trim() + ((ahead || 0) > 1 ? ` Há ${ahead} pessoas na sua frente.` : '');
    if (text) await sendText(inst, phone, text).catch(e => console.error('[fiore] aviso de fila', e?.message));
  }
}

/** Memória do processo: limita a resposta genérica por número (a Vercel pode reiniciar; o pior caso é 1 resposta a mais). */
const unknownSeen = new Map<string, number>();

/* ───────────── Ferramentas (escopo = master do número) ───────────── */

interface Ctx { masterId: string; phone: string; contactId: string }

const clampDays = (v: unknown, def = 1) => Math.min(90, Math.max(1, Math.floor(Number(v)) || def));
const sinceDays = (days: number) => {
  // "hoje" = desde 00:00 de Brasília (UTC-3); N dias = N períodos de calendário
  const nowBr = new Date(Date.now() - 3 * 3600_000);
  nowBr.setUTCHours(0, 0, 0, 0);
  return new Date(nowBr.getTime() + 3 * 3600_000 - (days - 1) * 86_400_000).toISOString();
};

async function venuesOf(masterId: string) {
  const { data } = await db().from('venues').select('id, name').eq('master_id', masterId);
  return data || [];
}

async function dayReport(ctx: Ctx, args: any) {
  const days = clampDays(args.days);
  const since = sinceDays(days);
  const head = (q: any) => q.eq('master_id', ctx.masterId).gte('created_at', since);
  const [newLeads, sent, received, tasksOpen] = await Promise.all([
    head(db().from('leads').select('id', { count: 'exact', head: true })),
    db().from('lead_activities').select('id', { count: 'exact', head: true }).eq('master_id', ctx.masterId).eq('type', 'contact').ilike('title', '%enviad%').gte('timestamp', since),
    db().from('lead_activities').select('id', { count: 'exact', head: true }).eq('master_id', ctx.masterId).eq('type', 'contact').ilike('title', '%recebid%').gte('timestamp', since),
    db().from('tasks').select('id', { count: 'exact', head: true }).eq('master_id', ctx.masterId).eq('status', 'pending'),
  ]);
  return {
    period_days: days, since,
    new_leads: newLeads.count ?? 0,
    messages_sent: sent.count ?? 0,
    messages_received: received.count ?? 0,
    open_tasks: tasksOpen.error ? null : tasksOpen.count ?? 0,
  };
}

async function sdrPerformance(ctx: Ctx, args: any) {
  const days = clampDays(args.days, 7);
  const since = sinceDays(days);
  const { data: leads } = await db().from('leads').select('id, sdr_name, stage').eq('master_id', ctx.masterId).gte('created_at', since).limit(5000);
  const by = new Map<string, { leads: number }>();
  for (const l of leads || []) {
    const k = String((l as any).sdr_name || 'Sem SDR');
    by.set(k, { leads: (by.get(k)?.leads || 0) + 1 });
  }
  const { data: acts } = await db().from('lead_activities').select('author_name').eq('master_id', ctx.masterId).eq('type', 'contact').ilike('title', '%enviad%').gte('timestamp', since).limit(20000);
  const sentBy = new Map<string, number>();
  for (const a of acts || []) { const k = String((a as any).author_name || 'Sistema'); sentBy.set(k, (sentBy.get(k) || 0) + 1); }
  const wanted = String(args.name || '').trim().toLowerCase();
  const names = new Set<string>([...by.keys(), ...sentBy.keys()]);
  const rows = [...names].filter(n => !wanted || n.toLowerCase().includes(wanted))
    .map(n => ({ name: n, new_leads: by.get(n)?.leads || 0, messages_sent: sentBy.get(n) || 0 }))
    .sort((a, b) => b.messages_sent - a.messages_sent).slice(0, 30);
  return { period_days: days, rows };
}

async function funnelsOverview(ctx: Ctx) {
  const venues = await venuesOf(ctx.masterId);
  const { data: funnels } = await db().from('commercial_funnels').select('id, name, venue_id, is_post_sale').eq('master_id', ctx.masterId);
  const { data: leads } = await db().from('leads').select('funnel_id').eq('master_id', ctx.masterId).limit(20000);
  const count = new Map<string, number>();
  for (const l of leads || []) count.set((l as any).funnel_id, (count.get((l as any).funnel_id) || 0) + 1);
  return {
    venues: venues.map((v: any) => v.name),
    funnels: (funnels || []).map((f: any) => ({ name: f.name, post_sale: !!f.is_post_sale, venue: venues.find((v: any) => v.id === f.venue_id)?.name || null, leads: count.get(f.id) || 0 })),
  };
}

async function sourcesOverview(ctx: Ctx, args: any) {
  const since = sinceDays(clampDays(args.days, 7));
  const { data } = await db().from('leads').select('source_name').eq('master_id', ctx.masterId).gte('created_at', since).limit(20000);
  const m = new Map<string, number>();
  for (const l of data || []) { const k = String((l as any).source_name || 'Sem origem'); m.set(k, (m.get(k) || 0) + 1); }
  return { rows: [...m.entries()].map(([source, leads]) => ({ source, leads })).sort((a, b) => b.leads - a.leads).slice(0, 30) };
}

/** Agentes da conta com disponibilidade: ocupado se tem vez ativa, atividade nos últimos 10 min ou alguém do Fiore o segurando. */
async function listAgents(ctx: Ctx) {
  const { data: agents } = await db().from('collaborators').select('id, name, role').eq('master_id', ctx.masterId).eq('is_agent', true).eq('active', true);
  const list = agents || [];
  if (!list.length) return { agents: [] };
  const ids = list.map((a: any) => a.id);
  const [{ data: active }, { data: recent }, { data: holds }] = await Promise.all([
    db().from('agent_queue').select('agent_id, lead_id').eq('master_id', ctx.masterId).eq('status', 'active').in('agent_id', ids),
    db().from('agent_audit_log').select('collaborator_id, lead_id, tool, created_at').eq('master_id', ctx.masterId).in('collaborator_id', ids)
      .gte('created_at', new Date(Date.now() - BUSY_WINDOW_MS).toISOString()).order('created_at', { ascending: false }).limit(200),
    db().from('fiore_sessions').select('agent_id, phone').eq('master_id', ctx.masterId).in('agent_id', ids).gt('agent_hold_until', new Date().toISOString()),
  ]);
  const leadIds = Array.from(new Set([...(active || []).map((x: any) => x.lead_id), ...(recent || []).map((x: any) => x.lead_id)].filter(Boolean)));
  const { data: leadRows } = leadIds.length ? await db().from('leads').select('id, name').eq('master_id', ctx.masterId).in('id', leadIds) : { data: [] as any[] };
  const leadName = (id: string) => (leadRows || []).find((l: any) => l.id === id)?.name || null;
  return {
    agents: list.map((a: any) => {
      const act = (active || []).find((x: any) => x.agent_id === a.id);
      const rec = (recent || []).find((x: any) => x.collaborator_id === a.id);
      const hold = (holds || []).find((x: any) => x.agent_id === a.id);
      const withName = leadName(act?.lead_id || rec?.lead_id);
      const busy = Boolean(act || rec || hold);
      return {
        agent_id: a.id, name: a.name, area: a.role, available: !busy,
        status: busy
          ? hold && !act && !rec ? 'Em conversa com outra pessoa pelo Fiore. Aguarde ele ficar disponível.'
            : `Conversando com ${withName || 'um cliente'} ${/whatsapp/.test(rec?.tool || '') || act ? 'pelo WhatsApp' : 'por dentro do sistema'}. Aguarde ele finalizar.`
          : 'Disponível',
      };
    }),
  };
}

/** Pede para falar com um agente: segura a fila dele (prioridade do Fiore) e avisa o webhook do agente. */
async function connectAgent(ctx: Ctx, args: any) {
  const agentId = String(args.agent_id || '');
  if (!isUuid(agentId)) throw new FioreError('agent_id inválido.');
  const { agents } = await listAgents(ctx);
  const agent = agents.find((a: any) => a.agent_id === agentId);
  if (!agent) throw new FioreError('Agente não encontrado nesta conta.');
  if (!agent.available) return { connected: false, reason: agent.status };
  const until = new Date(Date.now() + HOLD_MS).toISOString();
  await db().from('fiore_sessions').update({ agent_id: agentId, agent_hold_until: until }).eq('phone', ctx.phone).eq('master_id', ctx.masterId);
  const hook = (await loadHooks(ctx.masterId)).find(h => h.collaborator_id === agentId);
  if (hook?.enabled) {
    const { data: c } = await db().from('fiore_contacts').select('name').eq('id', ctx.contactId).maybeSingle();
    await attempt(hook, 'fiore.connection_requested', { contact: { name: c?.name || null, phone: ctx.phone }, hold_until: until });
  }
  return { connected: true, agent: agent.name, hold_until: until };
}

async function endConnection(ctx: Ctx) {
  await db().from('fiore_sessions').update({ agent_id: null, agent_hold_until: null }).eq('phone', ctx.phone).eq('master_id', ctx.masterId);
  return { ended: true };
}

async function replyText(ctx: Ctx, args: any) {
  const text = String(args.text || '').trim();
  if (!text) throw new FioreError('Mensagem vazia.');
  if (text.length > 4096) throw new FioreError('Mensagem acima de 4096 caracteres.');
  const inst = await instanceFor(ctx.phone);
  if (!inst) throw new FioreError('Nenhum número do Fiore conectado.');
  const messageId = await sendText(inst, ctx.phone, text);
  await db().from('fiore_sessions').update({ last_reply_at: new Date().toISOString(), status: 'idle' }).eq('phone', ctx.phone).eq('master_id', ctx.masterId);
  return { sent: true, message_id: messageId || null };
}

async function replyMedia(ctx: Ctx, args: any) {
  const type = String(args.type || '').toLowerCase();
  if (!MEDIA_TYPES.includes(type)) throw new FioreError(`type deve ser um de: ${MEDIA_TYPES.join(', ')}.`);
  const inst = await instanceFor(ctx.phone);
  if (!inst) throw new FioreError('Nenhum número do Fiore conectado.');
  let stored;
  try { stored = await storeAgentMedia(db(), `fiore_${inst.id}`, { url: args.url ? String(args.url) : undefined, base64: args.base64 ? String(args.base64) : undefined, fileName: args.file_name, contentType: args.content_type }); }
  catch (e) { throw e instanceof MediaError ? new FioreError(e.message) : e; }
  const caption = String(args.caption || '').trim().slice(0, 1024);
  const messageId = await uazapi(inst, '/send/media', {
    number: normalizeNumber(ctx.phone), type: type === 'voice' ? 'ptt' : type, file: stored.url,
    ...(caption && type !== 'voice' && type !== 'audio' ? { text: caption } : {}),
    ...(type === 'document' && stored.fileName ? { docName: stored.fileName } : {}),
    readchat: true, delay: type === 'voice' || type === 'audio' ? 3000 : 1500, track_source: 'f5_fiore', track_id: `fiore_${Date.now()}`,
  });
  await db().from('fiore_sessions').update({ last_reply_at: new Date().toISOString(), status: 'idle' }).eq('phone', ctx.phone).eq('master_id', ctx.masterId);
  return { sent: true, type, url: stored.url, message_id: messageId || null };
}


/* ───────────── Tarefas agendadas por número ───────────── */

const TIME_RE = /^([01][0-9]|2[0-3]):[0-5][0-9]$/;

/** Próxima execução (UTC) para HH:MM de Brasília (UTC-3), nos dias da semana indicados (0=domingo; vazio = todo dia). */
export function nextRun(time: string, weekdays: number[], from = new Date()): string {
  const [h, m] = time.split(':').map(Number);
  const br = new Date(from.getTime() - 3 * 3600_000);
  for (let i = 0; i < 8; i++) {
    const d = new Date(Date.UTC(br.getUTCFullYear(), br.getUTCMonth(), br.getUTCDate() + i, h, m));
    const at = new Date(d.getTime() + 3 * 3600_000);
    if (at.getTime() > from.getTime() + 1000 && (!weekdays.length || weekdays.includes(d.getUTCDay()))) return at.toISOString();
  }
  return new Date(from.getTime() + 86_400_000).toISOString();
}

function parseTask(a: any) {
  const title = String(a.title || '').trim().slice(0, 120);
  const instructions = String(a.instructions || '').trim().slice(0, 2000);
  const time = String(a.time || a.run_time || '').trim();
  if (!title || !instructions) throw new FioreError('Informe o nome e a descrição da tarefa.');
  if (!TIME_RE.test(time)) throw new FioreError('Horário inválido. Use HH:MM (ex.: 18:00, horário de Brasília).');
  const weekdays = Array.isArray(a.weekdays) ? Array.from(new Set(a.weekdays.map(Number).filter((n: number) => Number.isInteger(n) && n >= 0 && n <= 6))) as number[] : [];
  return { title, instructions, run_time: time, weekdays, once: !!a.once };
}

async function insertTask(masterId: string, contactId: string, a: any, via: 'tela' | 'fiore') {
  const t = parseTask(a);
  const { count } = await db().from('fiore_tasks').select('id', { count: 'exact', head: true }).eq('master_id', masterId).eq('contact_id', contactId).eq('active', true);
  if ((count || 0) >= 30) throw new FioreError('Limite de 30 tarefas ativas por número.');
  const { data, error } = await db().from('fiore_tasks')
    .insert({ master_id: masterId, contact_id: contactId, ...t, created_via: via, next_run_at: nextRun(t.run_time, t.weekdays) })
    .select('id, title, run_time, weekdays, once, next_run_at').single();
  if (error) throw new FioreError('Não consegui salvar a tarefa.');
  return data;
}

/** Única escrita do Fiore: criar tarefa para o PRÓPRIO número que está conversando. */
const createTask = (ctx: Ctx, args: any) => insertTask(ctx.masterId, ctx.contactId, args, 'fiore');

async function listTasks(ctx: Ctx) {
  const { data } = await db().from('fiore_tasks').select('id, title, instructions, run_time, weekdays, once, active, next_run_at, last_run_at')
    .eq('master_id', ctx.masterId).eq('contact_id', ctx.contactId).order('created_at', { ascending: false }).limit(50);
  return { tasks: data || [] };
}

/** Varredura (tick): coloca na FILA do Fiore as tarefas vencidas, cada uma para o número que a pediu. */
export async function runDueFioreTasks(): Promise<number> {
  const st = await settings();
  if (!st?.enabled || !st.webhook_url || !st.webhook_secret_ciphertext) return 0;
  const { data: due } = await db().from('fiore_tasks').select('id, master_id, contact_id, title, instructions, run_time, weekdays, once, next_run_at')
    .eq('active', true).lte('next_run_at', new Date().toISOString()).order('next_run_at').limit(20);
  let ran = 0;
  for (const t of due || []) {
    // reserva: só quem avançar o next_run_at (a partir do valor lido) executa; evita duplicar entre ticks simultâneos
    const upd = t.once ? { active: false, last_run_at: new Date().toISOString() } : { next_run_at: nextRun(t.run_time, t.weekdays || []), last_run_at: new Date().toISOString() };
    const { data: won } = await db().from('fiore_tasks').update({ ...upd, last_error: null }).eq('id', t.id).eq('next_run_at', t.next_run_at).select('id');
    if (!won?.length) continue;
    const { data: contact } = await db().from('fiore_contacts').select('id, name, phone').eq('id', t.contact_id).eq('master_id', t.master_id).eq('active', true).maybeSingle();
    if (!contact) { await db().from('fiore_tasks').update({ last_error: 'Número inativo ou removido.' }).eq('id', t.id); continue; }
    const { data: sess } = await db().from('fiore_sessions').select('instance_id').eq('phone', contact.phone).maybeSingle();
    const { error: qErr } = await db().from('fiore_queue').insert({
      master_id: t.master_id, contact_id: contact.id, instance_id: sess?.instance_id || null, phone: contact.phone, kind: 'task',
      payload: { task: { id: t.id, title: t.title, instructions: t.instructions } },
    });
    if (qErr) await db().from('fiore_tasks').update({ last_error: 'Não consegui colocar na fila.' }).eq('id', t.id);
    ran++;
  }
  return ran;
}

export const FIORE_TOOLS: Record<string, (ctx: Ctx, args: any) => Promise<unknown>> = {
  reply_text: replyText,
  reply_media: replyMedia,
  day_report: dayReport,
  sdr_performance: sdrPerformance,
  funnels_overview: (ctx) => funnelsOverview(ctx),
  sources_overview: sourcesOverview,
  list_agents: (ctx) => listAgents(ctx),
  connect_agent: connectAgent,
  end_connection: (ctx) => endConnection(ctx),
  finish: (ctx) => finishTurn(ctx.phone, ctx.masterId),
  create_task: createTask,
  list_tasks: (ctx) => listTasks(ctx),
};

/* ───────────── Administração (telas) ───────────── */

async function userClient(token: string) {
  return createClient(SUPABASE_URL, ANON_KEY, { auth: { persistSession: false, autoRefreshToken: false }, global: { headers: { Authorization: `Bearer ${token}` } } });
}

/** Quem chama: pessoa ativa da equipe (não agente). manager = Master/Gerência/Diretoria; linked = colaborador vinculado ao Assistente. */
async function resolveMember(token: string): Promise<{ id: string; masterId: string; manager: boolean; allowed: boolean } | null> {
  const { data: auth } = await db().auth.getUser(token);
  const user = auth?.user;
  if (!user) return null;
  const email = (user.email || '').trim().toLowerCase();
  const { data: rows } = await db().from('collaborators').select('id, role, master_id, is_dev, active, is_agent, permissions')
    .or(`id.eq.${user.id}${email ? `,email.eq.${email}` : ''}`).limit(5);
  const me = (rows || []).find((r: any) => !r.is_agent && r.active !== false);
  if (!me) return null;
  const masterId = me.master_id || me.id;
  if (!isUuid(masterId)) return null;
  const manager = MANAGER_ROLES.includes(String(me.role)) || !!me.is_dev
    || (Array.isArray(me.permissions) && me.permissions.some((p: unknown) => String(p).startsWith('jobrole:diretoria:')));
  let allowed = manager;
  if (!allowed) {
    const { data: link } = await db().from('fiore_access').select('id').eq('master_id', masterId).eq('collaborator_id', me.id).maybeSingle();
    allowed = !!link;
  }
  return { id: me.id, masterId, manager, allowed };
}

async function isPlatformAdmin(token: string): Promise<boolean> {
  const { data, error } = await (await userClient(token)).rpc('f5_is_platform_admin');
  return !error && data === true;
}

const cleanPhone = (v: unknown) => normalizeNumber(String(v || '')).replace(/@.*$/, '');

async function adminOp(req: VercelRequest, res: VercelResponse, token: string) {
  const body = (typeof req.body === 'string' ? JSON.parse(req.body || '{}') : req.body) || {};
  const op = String(body.op || '');

  // Operações da plataforma (só admin da plataforma)
  if (op.startsWith('platform_')) {
    if (!(await isPlatformAdmin(token))) return send(res, 404, { error: 'Not found' });
    if (op === 'platform_get') {
      const s = await settings();
      const { data: instances } = await db().from('fiore_instances').select('id, name, phone, status, created_at').order('created_at');
      const { count: queued } = await db().from('fiore_queue').select('id', { count: 'exact', head: true }).eq('status', 'queued');
      const { count: active } = await db().from('fiore_queue').select('id', { count: 'exact', head: true }).eq('status', 'active');
      return send(res, 200, {
        enabled: !!s?.enabled, webhook_url: s?.webhook_url || null, has_secret: !!s?.webhook_secret_ciphertext,
        unknown_reply: s?.unknown_reply || '', queue_notice: s?.queue_notice || '', max_concurrent: s?.max_concurrent || 1,
        instances: instances || [], queue: { queued: queued || 0, active: active || 0 },
      });
    }
    if (op === 'platform_set') {
      const patch: Record<string, unknown> = { updated_at: new Date().toISOString() };
      if ('enabled' in body) patch.enabled = !!body.enabled;
      if ('unknown_reply' in body) patch.unknown_reply = String(body.unknown_reply || '').slice(0, 500);
      if ('queue_notice' in body) patch.queue_notice = String(body.queue_notice || '').slice(0, 500);
      if ('max_concurrent' in body) patch.max_concurrent = Math.min(20, Math.max(1, Math.floor(Number(body.max_concurrent)) || 1));
      let newSecret: string | null = null;
      if ('webhook_url' in body) {
        const url = String(body.webhook_url || '').trim();
        if (url) {
          const err = await validateWebhookUrl(url);
          if (err) return send(res, 400, { error: err });
        }
        patch.webhook_url = url || null;
      }
      if (body.regenerate_secret) {
        newSecret = generateWebhookSecret();
        patch.webhook_secret_ciphertext = encryptSecret(newSecret);
      }
      const { error } = await db().from('fiore_settings').update(patch).eq('id', true);
      if (error) return send(res, 500, { error: 'Não consegui salvar.' });
      if (patch.enabled) void pumpFiore().catch(() => undefined);
      return send(res, 200, { ok: true, secret: newSecret }); // o segredo aparece uma única vez
    }
    // Números do Fiore (instâncias próprias da F5; nunca origens de clientes)
    if (op === 'instance_create') {
      const name = String(body.name || '').replace(/[^A-Za-z0-9_-]/g, '_').slice(0, 40);
      if (!name) return send(res, 400, { error: 'Dê um nome ao número.' });
      if (!UAZAPI_URL || !UAZAPI_ADMIN_TOKEN) return send(res, 500, { error: 'UAZAPI_SERVER_URL ou UAZAPI_ADMIN_TOKEN não configurados.' });
      const r = await fetch(`${UAZAPI_URL}/instance/create`, { method: 'POST', headers: { 'Content-Type': 'application/json', admintoken: UAZAPI_ADMIN_TOKEN }, body: JSON.stringify({ name: `fiore_${name}` }) });
      const d: any = await r.json().catch(() => ({}));
      const token = String(d.token || d.instance?.token || d.key || '').trim();
      if (!r.ok || !token) return send(res, 502, { error: d.message || d.error || 'A UAZAPI não criou a instância.' });
      const hookUrl = `${PUBLIC_URL}/api/whatsapp-webhook${WEBHOOK_SECRET ? `?k=${encodeURIComponent(WEBHOOK_SECRET)}` : ''}`;
      await fetch(`${UAZAPI_URL}/webhook`, {
        method: 'POST', headers: { 'Content-Type': 'application/json', token },
        body: JSON.stringify({ enabled: true, url: hookUrl, events: ['messages', 'connection'], excludeMessages: ['wasSentByApi'], addUrlEvents: false, addUrlTypesMessages: false }),
      }).catch(() => null);
      const { data: row, error } = await db().from('fiore_instances').insert({ name, token_hash: hashToken(token), token_ciphertext: encryptSecret(token) }).select('id').single();
      if (error) return send(res, 500, { error: 'Não consegui salvar o número.' });
      return send(res, 200, { ok: true, id: row.id });
    }
    if (op === 'instance_connect' || op === 'instance_status' || op === 'instance_remove') {
      if (!isUuid(body.id)) return send(res, 400, { error: 'Número inválido.' });
      const { data: inst } = await db().from('fiore_instances').select(INSTANCE_COLS).eq('id', body.id).maybeSingle();
      if (!inst) return send(res, 404, { error: 'Número não encontrado.' });
      const token = decryptSecret(inst.token_ciphertext);
      if (op === 'instance_remove') {
        await fetch(`${UAZAPI_URL}/instance/disconnect`, { method: 'POST', headers: { token } }).catch(() => null);
        if (UAZAPI_ADMIN_TOKEN) await fetch(`${UAZAPI_URL}/instance`, { method: 'DELETE', headers: { token } }).catch(() => null);
        await db().from('fiore_instances').delete().eq('id', inst.id);
        return send(res, 200, { ok: true });
      }
      const r = op === 'instance_connect'
        ? await fetch(`${UAZAPI_URL}/instance/connect`, { method: 'POST', headers: { 'Content-Type': 'application/json', token }, body: '{}' })
        : await fetch(`${UAZAPI_URL}/instance/status`, { headers: { token } });
      const d: any = await r.json().catch(() => ({}));
      const inn = d.instance || {};
      const st = d.status && typeof d.status === 'object' ? d.status : {};
      const connected = st.connected === true || d.connected === true || inn.status === 'connected' || d.status === 'connected';
      const phone = String(st?.jid?.user || inn.owner || d.phone || '').replace(/\D/g, '') || inst.phone || null;
      const status = connected ? 'connected' : 'connecting';
      await db().from('fiore_instances').update({ status, phone, updated_at: new Date().toISOString() }).eq('id', inst.id);
      return send(res, 200, { ok: true, connected, phone, qrcode: connected ? null : (inn.qrcode || d.qrcode || null), pairing_code: inn.paircode || d.paircode || null });
    }
    return send(res, 400, { error: 'Operação inválida.' });
  }

  // Operações do Master: números que o Fiore atende, sempre dentro do próprio Master
  const me = await resolveMember(token);
  if (!me) return send(res, 401, { error: 'Sem permissão.' });
  if (op === 'access_me') return send(res, 200, { allowed: me.allowed, manager: me.manager });
  if (!me.allowed) return send(res, 403, { error: 'Sem permissão.' });
  if (op.startsWith('access_')) {
    if (!me.manager) return send(res, 403, { error: 'Só Master, Gerência ou Diretoria vinculam colaboradores.' });
    if (op === 'access_list') {
      const { data: links } = await db().from('fiore_access').select('collaborator_id').eq('master_id', me.masterId);
      const { data: team } = await db().from('collaborators').select('id, name, role, is_agent, active').eq('master_id', me.masterId).eq('active', true).limit(500);
      const linked = new Set((links || []).map((l: any) => l.collaborator_id));
      return send(res, 200, { team: (team || []).filter((c: any) => !c.is_agent && c.id !== me.masterId).map((c: any) => ({ id: c.id, name: c.name, role: c.role, linked: linked.has(c.id) })) });
    }
    if (op === 'access_set') {
      if (!isUuid(body.collaborator_id)) return send(res, 400, { error: 'Colaborador inválido.' });
      const { data: c } = await db().from('collaborators').select('id').eq('id', body.collaborator_id).eq('master_id', me.masterId).eq('is_agent', false).maybeSingle();
      if (!c) return send(res, 400, { error: 'Colaborador não encontrado na sua conta.' });
      const q = body.linked
        ? db().from('fiore_access').upsert({ master_id: me.masterId, collaborator_id: c.id, created_by: me.id }, { onConflict: 'master_id,collaborator_id' })
        : db().from('fiore_access').delete().eq('master_id', me.masterId).eq('collaborator_id', c.id);
      const { error } = await q;
      return error ? send(res, 500, { error: 'Não consegui salvar.' }) : send(res, 200, { ok: true });
    }
    return send(res, 400, { error: 'Operação inválida.' });
  }
  if (op === 'contacts_list') {
    const { data } = await db().from('fiore_contacts').select('id, name, phone, active, created_at').eq('master_id', me.masterId).order('created_at', { ascending: false });
    const s = await settings();
    return send(res, 200, { contacts: data || [], enabled: !!s?.enabled });
  }
  if (op === 'contact_add') {
    const phone = cleanPhone(body.phone);
    const name = String(body.name || '').trim().slice(0, 120);
    if (!name || phone.length < 10) return send(res, 400, { error: 'Informe nome e telefone com DDD.' });
    const { error } = await db().from('fiore_contacts').insert({ master_id: me.masterId, phone, name, created_by: me.id });
    if (error) return send(res, error.code === '23505' ? 409 : 500, { error: error.code === '23505' ? 'Este telefone já está cadastrado.' : 'Não consegui salvar.' });
    return send(res, 200, { ok: true });
  }
  if (op === 'contact_update' || op === 'contact_remove') {
    if (!isUuid(body.id)) return send(res, 400, { error: 'Contato inválido.' });
    const q = op === 'contact_remove'
      ? db().from('fiore_contacts').delete().eq('id', body.id).eq('master_id', me.masterId)
      : db().from('fiore_contacts').update({ active: !!body.active }).eq('id', body.id).eq('master_id', me.masterId);
    const { error } = await q;
    return error ? send(res, 500, { error: 'Não consegui salvar.' }) : send(res, 200, { ok: true });
  }
  if (op === 'tasks_list') {
    const { data } = await db().from('fiore_tasks').select('id, contact_id, title, instructions, run_time, weekdays, once, active, created_via, next_run_at, last_run_at, last_error')
      .eq('master_id', me.masterId).order('created_at', { ascending: false }).limit(500);
    return send(res, 200, { tasks: data || [] });
  }
  if (op === 'task_add') {
    if (!isUuid(body.contact_id)) return send(res, 400, { error: 'Escolha o número.' });
    const { data: c } = await db().from('fiore_contacts').select('id').eq('id', body.contact_id).eq('master_id', me.masterId).maybeSingle();
    if (!c) return send(res, 400, { error: 'Número não encontrado.' });
    await insertTask(me.masterId, c.id, body, 'tela');
    return send(res, 200, { ok: true });
  }
  if (op === 'task_update' || op === 'task_remove') {
    if (!isUuid(body.id)) return send(res, 400, { error: 'Tarefa inválida.' });
    if (op === 'task_remove') {
      const { error } = await db().from('fiore_tasks').delete().eq('id', body.id).eq('master_id', me.masterId);
      return error ? send(res, 500, { error: 'Não consegui salvar.' }) : send(res, 200, { ok: true });
    }
    const patch: Record<string, unknown> = {};
    if ('active' in body) patch.active = !!body.active;
    if (body.active) {
      const { data: cur } = await db().from('fiore_tasks').select('run_time, weekdays').eq('id', body.id).eq('master_id', me.masterId).maybeSingle();
      if (cur) patch.next_run_at = nextRun(cur.run_time, cur.weekdays || []);
    }
    const { error } = await db().from('fiore_tasks').update(patch).eq('id', body.id).eq('master_id', me.masterId);
    return error ? send(res, 500, { error: 'Não consegui salvar.' }) : send(res, 200, { ok: true });
  }
  return send(res, 400, { error: 'Operação inválida.' });
}

/* ───────────── Rota /api/fiore ───────────── */

export default async function handler(req: VercelRequest, res: VercelResponse) {
  try {
    if (req.method !== 'POST') return send(res, 405, { error: 'Use POST.' });
    const header = String(req.headers.authorization || '');
    const token = header.startsWith('Bearer ') ? header.slice(7).trim() : '';
    if (!token) return send(res, 401, { error: 'Não autorizado.' });
    const action = String(Array.isArray(req.query.action) ? req.query.action[0] : req.query.action || '');

    if (action === 'admin') return await adminOp(req, res, token);

    // Ferramentas do agente: token de sessão assinado
    const session = token.startsWith('fs1.') ? readSessionToken(token) : null;
    if (!session) return send(res, 401, { error: 'Não autorizado.' });
    const st = await settings();
    if (!st?.enabled) return send(res, 403, { error: 'Fiore desligado.' });
    const { data: contact } = await db().from('fiore_contacts').select('id').eq('id', session.c).eq('master_id', session.m).eq('phone', session.p).eq('active', true).maybeSingle();
    if (!contact) return send(res, 401, { error: 'Contato não autorizado.' });

    const body = (typeof req.body === 'string' ? JSON.parse(req.body || '{}') : req.body) || {};
    const tool = String(body.tool || '');
    const fn = FIORE_TOOLS[tool];
    if (!fn) return send(res, 400, { error: `Ferramenta desconhecida. Use: ${Object.keys(FIORE_TOOLS).join(', ')}.` });
    const result = await fn({ masterId: session.m, phone: session.p, contactId: session.c }, body.args || {});
    return send(res, 200, { ok: true, result });
  } catch (err) {
    if (err instanceof FioreError) return send(res, 400, { error: err.message });
    console.error('[api/fiore]', err instanceof Error ? err.message : err);
    return send(res, 500, { error: 'Falha interna.' });
  }
}
