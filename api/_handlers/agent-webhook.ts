import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { createHmac, randomBytes, randomUUID } from 'crypto';
import { request as httpsRequest } from 'https';
import { request as httpRequest } from 'http';
import { lookup as dnsLookup } from 'dns/promises';
import { isIP } from 'net';
import { decryptSecret } from './agent-crypto.js';

/**
 * Webhook de saída dos agentes de IA: quando chega mensagem num lead do funil do agente, o F5 chama a URL do agente.
 *
 * Segurança:
 *  - SSRF: só https, sem credenciais na URL, porta 443, e o IP resolvido nunca pode ser interno (loopback, privado,
 *    link-local/metadata, CGNAT...). O IP é validado NA HORA do envio e a conexão é fixada nele (contra DNS rebinding);
 *    sem seguir redirecionamento.
 *  - Isolamento: só recebe o agente cujo agent_funnel_id é o funil do lead e que é do mesmo master_id do lead.
 *  - Assinatura no padrão Standard Webhooks: cabeçalhos webhook-id, webhook-timestamp (unix em segundos) e
 *    webhook-signature = "v1," + base64(HMAC-SHA256(chave, "<id>.<timestamp>.<corpo>")), com chave = o segredo whsec_...
 *    sem o prefixo e decodificado de base64. Assina exatamente os mesmos bytes enviados no corpo.
 * Gasto: cache em memória (30 s) dos webhooks ativos por master (conta sem webhook = nenhuma consulta extra); disjuntor
 * após 5 falhas seguidas; gravações limitadas (falhas, ping e no máximo 1 atualização de sucesso por minuto por webhook).
 */

const SUPABASE_URL = process.env.VITE_SUPABASE_URL || '';
const SERVICE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY || '';
const TIMEOUT_MS = 3000;
const RETRY_WAIT_MS = 2000;
const MAX_ATTEMPTS = 2;
const BREAKER_FAILURES = 5;
const CACHE_TTL_MS = 30_000;
const MAX_MESSAGE_AGE_MS = 10 * 60 * 1000;
const SUCCESS_WRITE_EVERY_MS = 60_000;

let client: SupabaseClient | null = null;
const db = (): SupabaseClient => {
  if (!client) client = createClient(SUPABASE_URL, SERVICE_KEY, { auth: { persistSession: false, autoRefreshToken: false } });
  return client;
};

/** Só fora da Vercel (desenvolvimento/teste local) aceita servidor local em http. */
const isLocalDev = () => !process.env.VERCEL;
const isLocalHost = (h: string) => h === 'localhost' || h === '127.0.0.1' || h === '::1' || h === '[::1]';

/* ───────────────────────────── Anti-SSRF ───────────────────────────── */

function blockedV4(ip: string): boolean {
  const p = ip.split('.').map(Number);
  if (p.length !== 4 || p.some(n => !Number.isInteger(n) || n < 0 || n > 255)) return true;
  const [a, b, c] = p;
  return (
    a === 0 || a === 10 || a === 127 ||
    (a === 100 && b >= 64 && b <= 127) ||    // CGNAT
    (a === 169 && b === 254) ||              // link-local e metadata de nuvem
    (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && b === 0 && c === 0) ||
    (a === 192 && b === 168) ||
    (a === 198 && (b === 18 || b === 19)) ||
    a >= 224                                 // multicast e reservado
  );
}

export function isBlockedIp(ip: string): boolean {
  const v = isIP(ip);
  if (v === 4) return blockedV4(ip);
  if (v === 6) {
    const x = ip.toLowerCase();
    // IPv4 embutido em IPv6: o Node normaliza "::ffff:127.0.0.1" para "::ffff:7f00:1" (forma hexadecimal)
    const mappedDotted = x.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/);
    if (mappedDotted) return blockedV4(mappedDotted[1]);
    const mappedHex = x.match(/^::ffff:([0-9a-f]{1,4}):([0-9a-f]{1,4})$/);
    if (mappedHex) {
      const hi = parseInt(mappedHex[1], 16);
      const lo = parseInt(mappedHex[2], 16);
      return blockedV4(`${hi >> 8}.${hi & 255}.${lo >> 8}.${lo & 255}`);
    }
    return (
      x === '::' || x === '::1' ||
      x.startsWith('::') ||                              // IPv4 compatível (obsoleto) e demais "::x"
      x.startsWith('2002:') || x.startsWith('2001:0:') || x.startsWith('2001::') || // 6to4 e Teredo (embutem IPv4)
      x.startsWith('fc') || x.startsWith('fd') ||        // fc00::/7
      /^fe[89ab]/.test(x) ||                             // fe80::/10
      x.startsWith('ff') ||                              // multicast
      x.startsWith('64:ff9b:')                           // NAT64
    );
  }
  return true;
}

interface SafeTarget { url: URL; address: string; family: 4 | 6 }

/** Valida a URL e devolve o IP que será usado na conexão. Lança Error com mensagem em português. */
async function resolveSafe(rawUrl: string): Promise<SafeTarget> {
  let url: URL;
  try { url = new URL(String(rawUrl || '').trim()); } catch { throw new Error('URL inválida.'); }
  if (url.username || url.password) throw new Error('A URL não pode ter usuário e senha.');
  const host = url.hostname.replace(/^\[|\]$/g, '');
  const local = isLocalDev() && isLocalHost(url.hostname.toLowerCase());
  if (!local) {
    if (url.protocol !== 'https:') throw new Error('A URL precisa ser https.');
    if (url.port && url.port !== '443') throw new Error('Use a porta padrão 443 do https.');
  } else if (url.protocol !== 'https:' && url.protocol !== 'http:') {
    throw new Error('URL inválida.');
  }
  if (isIP(host)) {
    if (!local && isBlockedIp(host)) throw new Error('Endereço interno não é permitido.');
    return { url, address: host, family: isIP(host) === 6 ? 6 : 4 };
  }
  let addrs: Array<{ address: string; family: number }>;
  try { addrs = await dnsLookup(host, { all: true }); } catch { throw new Error('Não foi possível resolver o endereço.'); }
  if (addrs.length === 0) throw new Error('Não foi possível resolver o endereço.');
  if (!local && addrs.some(a => isBlockedIp(a.address))) throw new Error('Endereço interno não é permitido.');
  // Todos os endereços já foram validados acima; prefere IPv4 quando o nome tem os dois
  const pick = addrs.find(a => a.family === 4) || addrs[0];
  return { url, address: pick.address, family: pick.family === 6 ? 6 : 4 };
}

/** Para a tela ao salvar: null = ok, senão a mensagem de erro. */
export async function validateWebhookUrl(rawUrl: string): Promise<string | null> {
  try { await resolveSafe(rawUrl); return null; } catch (e: any) { return e.message || 'URL inválida.'; }
}

/** Segredo no formato Standard Webhooks: whsec_ + base64 (padrão, não url-safe) de 32 bytes. */
export const generateWebhookSecret = () => `whsec_${randomBytes(32).toString('base64')}`;

/* ───────────────────────────── Envio ───────────────────────────── */

function post(target: SafeTarget, body: string, headers: Record<string, string>): Promise<number> {
  return new Promise((resolve, reject) => {
    const isHttps = target.url.protocol === 'https:';
    const req = (isHttps ? httpsRequest : httpRequest)({
      host: target.url.hostname.replace(/^\[|\]$/g, ''),
      port: target.url.port || (isHttps ? 443 : 80),
      path: `${target.url.pathname}${target.url.search}`,
      method: 'POST',
      headers: { ...headers, 'Content-Length': Buffer.byteLength(body).toString() },
      // Conexão fixada no IP já validado (a resolução de nome não roda de novo)
      // No Node 20+ o lookup pode vir com { all: true } e então espera uma LISTA de endereços
      lookup: (_h: string, opts: { all?: boolean } | undefined, cb: (...a: any[]) => void) =>
        (opts && opts.all ? cb(null, [{ address: target.address, family: target.family }]) : cb(null, target.address, target.family)),
      ...(isHttps ? { servername: target.url.hostname } : {}),
    } as any, res => {
      res.resume();
      resolve(res.statusCode || 0);
    });
    const timer = setTimeout(() => req.destroy(new Error('Tempo esgotado (3 s).')), TIMEOUT_MS);
    req.on('error', err => { clearTimeout(timer); reject(err); });
    req.on('close', () => clearTimeout(timer));
    req.write(body);
    req.end();
  });
}

/** Chave HMAC: o segredo sem o prefixo "whsec_", decodificado de base64 (o Node também aceita a forma url-safe dos segredos antigos). */
const keyFromSecret = (secret: string) => Buffer.from(secret.replace(/^whsec_/, ''), 'base64');

/** Valor do cabeçalho webhook-signature: "v1," + base64(HMAC-SHA256(chave, `${id}.${timestamp}.${corpo}`)). */
export const signWebhook = (secret: string, id: string, ts: number | string, body: string) =>
  `v1,${createHmac('sha256', keyFromSecret(secret)).update(`${id}.${ts}.${body}`).digest('base64')}`;

/** Tenta de novo só o que pode passar sozinho: falha de rede/tempo, 408, 425, 429 e 5xx. 4xx (ex.: 401 assinatura, 400 corpo) não adianta repetir. */
const retryable = (status: number) => status === 0 || status === 408 || status === 425 || status === 429 || status >= 500;

interface HookRow {
  id: string; master_id: string; collaborator_id: string; url: string; secret_ciphertext: string;
  consecutive_failures: number; agentName: string; funnelId: string | null;
}

/** Entrega com até 2 tentativas. Retorna o resultado final (nunca lança). */
async function attempt(hook: HookRow, event: string, payload: Record<string, unknown>): Promise<{ ok: boolean; status: number; error?: string }> {
  const deliveryId = randomUUID();
  // "type" na raiz (Standard Webhooks). O mesmo texto é assinado e enviado: nunca reserializar depois de assinar.
  const body = JSON.stringify({ type: event, delivery_id: deliveryId, occurred_at: new Date().toISOString(), ...payload });
  let secret: string;
  try { secret = decryptSecret(hook.secret_ciphertext); } catch { return { ok: false, status: 0, error: 'Segredo ilegível no servidor.' }; }
  let last: { ok: boolean; status: number; error?: string } = { ok: false, status: 0, error: 'Sem tentativa.' };
  for (let i = 0; i < MAX_ATTEMPTS; i++) {
    if (i > 0) await new Promise(r => setTimeout(r, RETRY_WAIT_MS));
    try {
      const target = await resolveSafe(hook.url); // revalida o IP a cada envio
      const ts = Math.floor(Date.now() / 1000); // segundos, não milissegundos
      const status = await post(target, body, {
        'Content-Type': 'application/json',
        'User-Agent': 'F5-System-Webhook/1',
        'X-F5-Event': event,
        'webhook-id': deliveryId,
        'webhook-timestamp': String(ts),
        'webhook-signature': signWebhook(secret, deliveryId, ts, body),
      });
      if (status >= 200 && status < 300) return { ok: true, status }; // 202 = aceito, 200 = duplicado
      last = { ok: false, status, error: `O servidor respondeu HTTP ${status}.` };
      if (!retryable(status)) break;
    } catch (e: any) {
      last = { ok: false, status: 0, error: String(e?.message || 'Falha de conexão.').slice(0, 200) };
      if (/não é permitido|precisa ser https|inválida|resolver/i.test(last.error || '')) break; // URL recusada pela proteção: não repete
    }
  }
  return last;
}

/* ───────────────────────────── Cache e registro ───────────────────────────── */

const cache = new Map<string, { at: number; hooks: HookRow[] }>();
const lastSuccessWrite = new Map<string, number>();

export const clearWebhookCache = (masterId?: string) => { if (masterId) cache.delete(masterId); else cache.clear(); };

async function loadHooks(masterId: string): Promise<HookRow[]> {
  const hit = cache.get(masterId);
  if (hit && Date.now() - hit.at < CACHE_TTL_MS) return hit.hooks;
  const { data: hooks } = await db().from('agent_webhooks')
    .select('id, master_id, collaborator_id, url, secret_ciphertext, consecutive_failures')
    .eq('master_id', masterId).eq('enabled', true);
  let rows: HookRow[] = [];
  if (hooks && hooks.length) {
    const { data: agents } = await db().from('collaborators')
      .select('id, name, agent_funnel_id')
      .eq('master_id', masterId).eq('is_agent', true).neq('active', false).in('id', hooks.map((h: any) => h.collaborator_id));
    rows = hooks.flatMap((h: any) => {
      const a = (agents || []).find((x: any) => x.id === h.collaborator_id);
      return a ? [{ ...h, agentName: a.name, funnelId: a.agent_funnel_id || null } as HookRow] : [];
    });
  }
  cache.set(masterId, { at: Date.now(), hooks: rows });
  return rows;
}

async function logAudit(hook: HookRow, tool: string, status: 'ok' | 'error', error?: string, leadId?: string) {
  try {
    await db().from('agent_audit_log').insert({
      master_id: hook.master_id, collaborator_id: hook.collaborator_id, tool, args: null,
      result_status: status, error: error ? error.slice(0, 300) : null, lead_id: leadId || null,
    });
  } catch { /* auditoria nunca derruba a entrega */ }
}

/** Atualiza o estado do webhook. Sucesso: no máx. 1x/min. Falha: contador + disjuntor (pausa na 5ª seguida). */
async function record(hook: HookRow, res: { ok: boolean; status: number; error?: string }, leadId?: string) {
  try {
    const now = new Date().toISOString();
    if (res.ok) {
      const lastWrite = lastSuccessWrite.get(hook.id) || 0;
      if (hook.consecutive_failures > 0 || Date.now() - lastWrite > SUCCESS_WRITE_EVERY_MS) {
        lastSuccessWrite.set(hook.id, Date.now());
        hook.consecutive_failures = 0;
        await db().from('agent_webhooks').update({ consecutive_failures: 0, last_status: res.status, last_delivery_at: now, last_error: null }).eq('id', hook.id);
      }
      return;
    }
    const { data: cur } = await db().from('agent_webhooks').select('consecutive_failures').eq('id', hook.id).maybeSingle();
    const failures = (cur?.consecutive_failures ?? hook.consecutive_failures) + 1;
    hook.consecutive_failures = failures;
    const pause = failures >= BREAKER_FAILURES;
    await db().from('agent_webhooks').update({
      consecutive_failures: failures, last_status: res.status || null, last_delivery_at: now, last_error: res.error || null,
      ...(pause ? { enabled: false } : {}),
    }).eq('id', hook.id);
    if (pause) clearWebhookCache(hook.master_id);
    await logAudit(hook, 'webhook.message.received', 'error', pause ? `Pausado após ${failures} falhas seguidas: ${res.error}` : res.error, leadId);
  } catch { /* nunca derruba o webhook de entrada */ }
}

/* ───────────────────────────── API usada pelo webhook de entrada e pela tela ───────────────────────────── */

const cleanText = (t: unknown) => String(t || '').replace(/^\[media:[^\]]*\]\s*/, '[mídia] ').replace(/^\[failed:[^\]]*\]\s*/, '').slice(0, 4000);

/**
 * Avisa os agentes do funil do lead sobre a mensagem recebida. Chamar DEPOIS do insert bem-sucedido (não duplicado),
 * só para mensagem recebida, nova e fora de histórico/replay. Nunca lança.
 */
export async function notifyAgents(p: { masterId?: string | null; leadId: string; activityId: string }): Promise<void> {
  try {
    if (!p.masterId || !SUPABASE_URL || !SERVICE_KEY) return;
    const all = await loadHooks(p.masterId);
    if (all.length === 0) return; // conta sem webhook: nada além do cache

    const { data: lead } = await db().from('leads')
      .select('id, code, name, stage, funnel_id, master_id, unread_count')
      .eq('id', p.leadId).eq('master_id', p.masterId).maybeSingle();
    if (!lead || !lead.funnel_id) return;
    const targets = all.filter(h => h.funnelId === lead.funnel_id && h.master_id === lead.master_id);
    if (targets.length === 0) return;

    const { data: act } = await db().from('lead_activities')
      .select('id, text, title, message_type, timestamp')
      .eq('id', p.activityId).eq('lead_id', lead.id).maybeSingle();
    if (!act || /enviad/i.test(act.title || '')) return;
    const age = Date.now() - new Date(act.timestamp).getTime();
    if (!(age < MAX_MESSAGE_AGE_MS)) return; // nunca empurra mensagem velha (replay, sincronização)

    const { data: funnel } = await db().from('commercial_funnels').select('stages').eq('id', lead.funnel_id).eq('master_id', lead.master_id).maybeSingle();
    const stageName = (Array.isArray(funnel?.stages) ? funnel!.stages : []).find((s: any) => s?.id === lead.stage)?.name || lead.stage;

    await Promise.all(targets.map(async hook => {
      const res = await attempt(hook, 'message.received', {
        agent: { id: hook.collaborator_id, name: hook.agentName },
        lead: { id: lead.id, code: lead.code, name: lead.name, stage: lead.stage, stage_name: stageName, unread_count: lead.unread_count ?? 0 },
        message: { id: act.id, type: act.message_type || 'text', text: cleanText(act.text), received_at: act.timestamp },
      });
      await record(hook, res, lead.id);
    }));
  } catch (e) {
    console.error('[agent-webhook] notifyAgents falhou:', e);
  }
}

/** Botão "Testar" da tela: envia um ping (mesmo desativado) e registra o resultado. */
export async function sendPing(masterId: string, collaboratorId: string): Promise<{ ok: boolean; status: number; error?: string }> {
  const { data: h } = await db().from('agent_webhooks')
    .select('id, master_id, collaborator_id, url, secret_ciphertext, consecutive_failures')
    .eq('master_id', masterId).eq('collaborator_id', collaboratorId).maybeSingle();
  if (!h) return { ok: false, status: 0, error: 'Webhook não cadastrado.' };
  const { data: a } = await db().from('collaborators').select('name, agent_funnel_id').eq('id', collaboratorId).eq('master_id', masterId).maybeSingle();
  const hook: HookRow = { ...(h as any), agentName: a?.name || '', funnelId: a?.agent_funnel_id || null };
  const res = await attempt(hook, 'ping', { agent: { id: collaboratorId, name: hook.agentName } });
  await db().from('agent_webhooks').update({
    last_status: res.status || null, last_delivery_at: new Date().toISOString(), last_error: res.ok ? null : (res.error || null),
    ...(res.ok ? { consecutive_failures: 0 } : {}),
  }).eq('id', hook.id);
  await logAudit(hook, 'webhook.ping', res.ok ? 'ok' : 'error', res.error);
  return res;
}
