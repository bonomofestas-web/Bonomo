import type { VercelRequest, VercelResponse } from '@vercel/node';
import { createClient } from '@supabase/supabase-js';
import { createHash, createHmac, randomBytes, timingSafeEqual } from 'crypto';
import { db, isUuid, normalizeNumber, UAZAPI_URL } from './mcp-scope.js';
import { MediaError, mediaUploadLink, storeAgentMedia } from './agent-files.js';
import { putMedia, removeMedia, storageConfigured } from './storage.js';
import { decryptSecret, encryptSecret } from './agent-crypto.js';
import { mediaPublicBase } from './storage.js';
import { ALERT_TYPES, AlertError, addAlert, alertCatalog, cleanupAlerts, processDigests, processSellerNotices, processFioreEvents, processGoalAlerts, catchUpWeekTastings, type AlertDeps } from './fiore-alerts.js';
import { DATASETS, DataError, describeData, findPerson, queryData, readRows } from './fiore-data.js';
import { describeDatabase, responseTime, runSql } from './fiore-sql.js';
import { BuilderError, describeConfig, handleApprovalReply, listChanges, listHistory, proposeActions, proposeChanges, requestUndo, undoChange, undoWarnings, requestPublish, type BuilderDeps } from './fiore-builder.js';
import { SiteError, checkPage, createPage, editPage, finishPage, getPage, listPages, savePhoto, siteCatalog } from './fiore-sites.js';
import { VERIFY_DAYS, auditDetail, isSensitive, isVerified, redactReport, type FioreLevel } from './fiore-access.js';
import { pump as pumpAgent } from './agent-queue.js';
import { attempt, generateWebhookSecret, loadHooks, validateWebhookUrl, type HookRow } from './agent-webhook.js';
import { askAgent as chatWithAgent, chatLevel, claimSession } from './followup-admin.js';
import { CampaignError } from './followup-engine.js';
import { directHelp, directStep, parseDirectCommand, toWhatsApp } from './fiore-direct-rules.js';
import { activeMasterId } from './require-user.js';
import { confirmIdentityCode, sendIdentityCode } from './fiore-identity.js';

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
const SESSION_TTL_MS = 3600_000;
/** Depois de uma mensagem do chat da tela, as respostas voltam para a tela por este tempo. */
const WEB_CHAT_TTL_MS = 15 * 60_000;
/** Quanto tempo a fila de um agente espera depois que alguém pede para falar com ele pelo Fiore. */
export const HOLD_MS = 10 * 60_000;
/** Teto da pausa do agente durante a conversa direta (mesmo limite da conversa). */
const DIRECT_HOLD_MS = 30 * 60_000;
/** Janela em que um agente com atividade recente conta como ocupado. */
const BUSY_WINDOW_MS = 10 * 60_000;
/** Endereço MCP do Fiore, entregue ao agente externo em cada evento. */
const FIORE_MCP_URL = `${(process.env.PUBLIC_APP_URL || 'https://sistemaf5.com.br').replace(/\/$/, '')}/api/fiore?action=mcp`;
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

interface Session { p: string; exp: number }

/** O token só identifica o TELEFONE; a conta (Master) vem da escolha gravada na sessão, nunca do token nem de parâmetro. */
export function issueSessionToken(phone: string): string {
  const body = b64(JSON.stringify({ p: phone, exp: Date.now() + SESSION_TTL_MS } satisfies Session));
  const sig = createHmac('sha256', signKey()).update(body).digest('base64url');
  return `fs2.${body}.${sig}`;
}

function readSessionToken(token: string): Session | null {
  const [v, body, sig] = token.split('.');
  if (v !== 'fs2' || !body || !sig) return null;
  const expected = createHmac('sha256', signKey()).update(body).digest('base64url');
  const a = Buffer.from(sig);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !timingSafeEqual(a, b)) return null;
  try {
    const s = JSON.parse(Buffer.from(body, 'base64url').toString('utf8')) as Session;
    return s.exp > Date.now() && s.p ? s : null;
  } catch { return null; }
}

/** A conta escolhida vale por 12 h sem mensagem do telefone. */
const SELECTION_TTL_MS = 12 * 3600_000;

interface Account { contact_id: string; master_id: string; name: string; account_name: string; collaborator_id: string | null; level: FioreLevel; verified_until: string | null }

/** Contas (Masters) em que este telefone está cadastrado e ativo. */
async function accountsOf(phone: string): Promise<Account[]> {
  const { data: contacts } = await db().from('fiore_contacts').select('id, master_id, name, collaborator_id, level, verified_until').eq('phone', phone).eq('active', true);
  const list = contacts || [];
  if (!list.length) return [];
  const { data: masters } = await db().from('collaborators').select('id, name').in('id', list.map((c: any) => c.master_id));
  return list.map((c: any) => ({ contact_id: c.id, master_id: c.master_id, name: c.name, account_name: (masters || []).find((m: any) => m.id === c.master_id)?.name || 'Conta', collaborator_id: c.collaborator_id || null, level: c.level, verified_until: c.verified_until }));
}

/** Conta escolhida na conversa: a única, ou a que a pessoa selecionou (dentro da validade). */
async function selectedAccount(phone: string): Promise<Account | null> {
  const accounts = await accountsOf(phone);
  if (accounts.length === 1) return accounts[0];
  const { data: sess } = await db().from('fiore_sessions').select('selected_contact_id, selected_at').eq('phone', phone).maybeSingle();
  if (!sess?.selected_contact_id || !sess.selected_at || Date.now() - new Date(sess.selected_at).getTime() > SELECTION_TTL_MS) return null;
  return accounts.find(a => a.contact_id === sess.selected_contact_id) || null;
}

async function storeSelection(phone: string, a: Account) {
  await db().from('fiore_sessions').upsert({ phone, master_id: a.master_id, contact_id: a.contact_id, selected_contact_id: a.contact_id, selected_at: new Date().toISOString() }, { onConflict: 'phone' });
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
  const res = await fetch(`${UAZAPI_URL}${path}`, { signal: AbortSignal.timeout(30_000),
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

/**
 * Aviso automático de conta liberada: foto da F5, texto e botão "Fazer meu acesso agora" (UAZAPI /send/menu, type button, file + choices com URL).
 * Sai pelo número do Fiore, só de ida (não é conversa). Se o botão falhar, manda o mesmo texto com o link. Nunca derruba quem chamou.
 */
export async function sendAccountWelcome(phone: string, name: string, opts: { beta?: boolean; days?: number } = {}): Promise<boolean> {
  try {
    const number = normalizeNumber(phone);
    if (!number) return false;
    const { data: inst } = await db().from('fiore_instances').select(INSTANCE_COLS).eq('status', 'connected').order('created_at').limit(1).maybeSingle();
    if (!inst) return false;
    const base = (process.env.PUBLIC_APP_URL || 'https://sistemaf5.com.br').trim().replace(/\/$/, '');
    const link = `${base}/primeiro-acesso`;
    const first = String(name || '').trim().split(/\s+/)[0];
    const period = opts.days && opts.days > 0 ? `nos próximos ${opts.days} dias, que é o tempo de acesso gratuito que você ganhou` : 'nos próximos dias';
    const text = opts.beta
      ? `*O reset que seu comercial precisa.*\n\n${first ? `${first}, você` : 'Você'} foi selecionado para ser beta tester do F5 System.\n\nO nosso app está em desenvolvimento e contamos com a sua presença para nos ajudar a melhorá-lo ${period}.\n\nToque no botão abaixo para fazer o seu acesso.`
      : `Parabéns${first ? `, ${first}` : ''}! A sua conta no F5 System foi liberada pelo nosso time.\n\nToque no botão abaixo para fazer o seu acesso.`;
    const footer = 'Mensagem automática, não responda.';
    const track = { track_source: 'f5_account_welcome', track_id: `welcome_${Date.now()}` };
    try {
      await uazapi(inst, '/send/menu', { number, type: 'button', text, footerText: footer, file: `${base}/og-f5.jpg`, mimetype: 'image', choices: [`Fazer meu acesso agora|${link}`], ...track });
    } catch (e: any) {
      console.error('[fiore] boas-vindas com botão falhou, enviando texto', e?.message);
      await uazapi(inst, '/send/text', { number, text: `${text}\n${link}\n\n_${footer}_`, ...track });
    }
    return true;
  } catch (e: any) {
    console.error('[fiore] boas-vindas não enviada', e?.message);
    return false;
  }
}

/** Aviso por WhatsApp (pelo número do Fiore) de que o avatar da conta entrou em treinamento; o botão leva ao login. */
export async function sendAvatarReady(phone: string, ownerName: string, avatarName: string, brief: string, stage: 'em_configuracao' | 'configurado' = 'configurado'): Promise<boolean> {
  try {
    const number = normalizeNumber(phone);
    if (!number) return false;
    const { data: inst } = await db().from('fiore_instances').select(INSTANCE_COLS).eq('status', 'connected').order('created_at').limit(1).maybeSingle();
    if (!inst) return false;
    const base = (process.env.PUBLIC_APP_URL || 'https://sistemaf5.com.br').trim().replace(/\/$/, '');
    const link = `${base}/`;
    const first = String(ownerName || '').trim().split(/\s+/)[0];
    const what = String(brief || '').trim().slice(0, 300);
    const text = stage === 'em_configuracao'
      ? `${first ? `${first}, r` : 'R'}ecebemos as orientações do seu avatar *${avatarName}*. O nosso time já está configurando e em breve ele estará disponível.`
      : `${first ? `${first}, o` : 'O'} seu avatar *${avatarName}* está pronto para o treinamento.${what ? `\n\nO que ele vai fazer: ${what}` : ''}\n\nAcesse o F5: ele já mandou uma mensagem para você nas Mensagens. Finalize o treinamento para colocá-lo para trabalhar.`;
    const footer = 'Mensagem automática, não responda.';
    const track = { track_source: 'f5_avatar_ready', track_id: `avatar_${Date.now()}` };
    try {
      await uazapi(inst, '/send/menu', { number, type: 'button', text, footerText: footer, file: `${base}/og-f5.jpg`, mimetype: 'image', choices: [`Acessar o F5|${link}`], ...track });
    } catch {
      await uazapi(inst, '/send/text', { number, text: `${text}\n${link}\n\n_${footer}_`, ...track });
    }
    return true;
  } catch (e: any) {
    console.error('[fiore] aviso de avatar não enviado', e?.message);
    return false;
  }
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

/** O que o agente pode oferecer ao se apresentar, conforme o nível da pessoa. */
const FIORE_CAN: Record<FioreLevel, string[]> = {
  analista: ['relatórios e números do dia, da equipe e dos funis', 'análises e comparações com sugestões do próximo passo', 'consultar leads, conversas, contratos e financeiro', 'rotinas e avisos automáticos neste WhatsApp', 'falar com os avatares de IA da conta'],
  construtor: ['tudo o que o analista faz', 'criar e ajustar funis, etapas e fichas', 'configurar o avatar no funil, a distribuição de leads e o dashboard', 'aplicar só depois da aprovação da pessoa, com opção de desfazer por 7 dias'],
};

/** Entrega a vez aos próximos da fila enquanto houver vaga (max_concurrent conversas ao mesmo tempo). */
/** Campos comuns de todo evento entregue ao agente (sessão, contas, conta escolhida e o item da fila). */
function buildBase(phone: string, accounts: Account[], chosen: Account | null, itemId: string) {
  return {
    session_token: issueSessionToken(phone),
    mcp_url: FIORE_MCP_URL,
    contact: { name: (chosen || accounts[0]).name, phone },
    accounts: accounts.map(a => ({ contact_id: a.contact_id, account_name: a.account_name })),
    selected: chosen ? { contact_id: chosen.contact_id, account_name: chosen.account_name } : null,
    queue_item_id: itemId,
  };
}

/**
 * A pessoa mandou outra mensagem enquanto o Fiore já conversa com ela: vai direto ao agente como continuação da mesma
 * conversa (follow_up), sem entrar na fila e sem aviso de "estou atendendo outra pessoa". Devolve false se não houver
 * conversa ativa ou a entrega falhar (aí a mensagem segue o caminho normal da fila).
 */
async function deliverFollowUp(phone: string, message: Record<string, unknown>): Promise<boolean> {
  const { data: act } = await db().from('fiore_queue').select('id').eq('phone', phone).eq('status', 'active').order('started_at', { ascending: false }).limit(1).maybeSingle();
  if (!act) return false;
  const st = await settings();
  if (!st?.enabled || !st.webhook_url || !st.webhook_secret_ciphertext) return false;
  const accounts = await accountsOf(phone);
  if (!accounts.length) return false;
  const chosen = await selectedAccount(phone);
  const res = await attempt(hookOf(st, chosen?.master_id || ''), 'fiore.message.received', { ...buildBase(phone, accounts, chosen, act.id), follow_up: true, messages: [message] });
  if (!res.ok) return false;
  // a conversa continua viva: renova o prazo de espera do agente
  await db().from('fiore_queue').update({ started_at: new Date().toISOString() }).eq('id', act.id).eq('status', 'active');
  return true;
}

export async function pumpFiore(depth = 0): Promise<void> {
  const st = await settings();
  if (!st?.enabled || !st.webhook_url || !st.webhook_secret_ciphertext || depth > 20) return;
  await expireStale();
  const { count: active } = await db().from('fiore_queue').select('id', { count: 'exact', head: true }).eq('status', 'active');
  if ((active || 0) >= (st.max_concurrent || 1)) return;
  const { data: next } = await db().from('fiore_queue').select('id, master_id, contact_id, instance_id, phone, kind, payload, attempts')
    .eq('status', 'queued').lte('available_at', new Date().toISOString()).order('first_message_at').limit(1).maybeSingle();
  if (!next) return;
  // em conversa direta com um agente: tarefas e boas-vindas esperam o Fiore voltar
  if (await directSession(next.phone)) {
    await db().from('fiore_queue').update({ available_at: new Date(Date.now() + 5 * 60_000).toISOString() }).eq('id', next.id);
    return pumpFiore(depth + 1);
  }
  // reserva: só quem trocar queued -> active executa (ticks simultâneos não duplicam)
  const { data: won } = await db().from('fiore_queue').update({ status: 'active', started_at: new Date().toISOString(), attempts: (next.attempts || 0) + 1 })
    .eq('id', next.id).eq('status', 'queued').select('id');
  if (!won?.length) return pumpFiore(depth + 1);
  const accounts = await accountsOf(next.phone);
  if (!accounts.length) {
    await db().from('fiore_queue').update({ status: 'failed', finished_at: new Date().toISOString(), error: 'Número inativo ou removido.' }).eq('id', next.id);
    return pumpFiore(depth + 1);
  }
  // tarefa: a conta é a de quem a pediu; mensagem: a única conta ou a já escolhida (senão o agente pergunta)
  let chosen: Account | null = null;
  if (next.kind === 'task' || next.kind === 'welcome') chosen = accounts.find(a => a.contact_id === next.contact_id) || null;
  else chosen = await selectedAccount(next.phone);
  if (chosen) await storeSelection(next.phone, chosen);
  const base = buildBase(next.phone, accounts, chosen, next.id);
  let welcome: Record<string, unknown> | undefined;
  if (next.kind === 'welcome' && chosen) {
    const scope = await venueScopeOf(chosen.master_id, chosen.collaborator_id).catch(() => null);
    const { data: vs } = scope ? await db().from('venues').select('name').in('id', scope) : { data: null };
    const { data: ent } = await db().rpc('f5_entitlements', { p_master: chosen.master_id });
    // nível que vale de verdade: Construtor só com a pessoa nesse nível E o plano da conta incluindo
    const level: FioreLevel = chosen.level === 'construtor' && (ent as any)?.modules?.fiore_construtor === true ? 'construtor' : 'analista';
    welcome = { account_name: chosen.account_name, person_name: chosen.name, scope: scope ? (vs || []).map((v: any) => v.name) : 'todas as unidades da conta', linked_user: !!chosen.collaborator_id, level, can_build: level === 'construtor', can: FIORE_CAN[level] };
  }
  // tarefas e boas-vindas sempre saem pelo WhatsApp
  if (next.kind === 'task' || next.kind === 'welcome') await db().from('fiore_sessions').update({ reply_channel: 'whatsapp' }).eq('phone', next.phone);
  const res = next.kind === 'welcome'
    ? await attempt(hookOf(st, chosen?.master_id || ''), 'fiore.welcome', { ...base, welcome })
    : next.kind === 'task'
    ? await attempt(hookOf(st, chosen?.master_id || ''), 'fiore.task.due', { ...base, task: next.payload?.task })
    : await attempt(hookOf(st, chosen?.master_id || ''), 'fiore.message.received', { ...base, messages: next.payload?.messages || [] });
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
async function finishTurn(phone: string) {
  await db().from('fiore_queue').update({ status: 'done', finished_at: new Date().toISOString() }).eq('phone', phone).eq('status', 'active');
  await db().from('fiore_sessions').update({ status: 'idle' }).eq('phone', phone);
  await pumpFiore();
  return { finished: true };
}

/** Chamado pelo tick: destrava e entrega a vez. */
export async function tickFiore(): Promise<{ tasks: number }> {
  // Mais de um job do relogio do banco chama o tick ao mesmo tempo: so um roda (senao o aviso sai em dobro).
  // Se a trava nao existir ainda no banco, segue sem ela.
  const { data: locked } = await db().rpc('f5_tick_lock', { p_name: 'fiore-tick', p_seconds: 45 });
  if (locked === false) return { tasks: 0 };
  const tasks = await runDueFioreTasks();
  await pumpFiore();
  await cleanupFioreMedia().catch(e => console.error('[fiore] limpeza', e?.message));
  // avisos por evento: instantâneos todo minuto; resumos e metas a cada 5 min; limpeza a cada hora
  await processDirect().catch(e => console.error('[fiore] conversa direta', e?.message));
  const deps = alertDeps();
  await processSellerNotices(deps).catch(e => console.error('[fiore] vendedor', e?.message));
  await catchUpWeekTastings(deps).catch(e => console.error('[fiore] recuperação', e?.message));
  await processFioreEvents(deps).catch(e => console.error('[fiore] avisos', e?.message));
  const minute = new Date().getUTCMinutes();
  if (minute % 5 === 0) {
    await processDigests(deps).catch(e => console.error('[fiore] resumos', e?.message));
    await processGoalAlerts(deps).catch(e => console.error('[fiore] metas', e?.message));
  }
  if (minute === 7) await cleanupAlerts().catch(e => console.error('[fiore] limpeza avisos', e?.message));
  return { tasks };
}

/** Dependências do motor de avisos (evita import circular com fiore-alerts.ts). */
const alertDeps = (): AlertDeps => ({ instanceFor: (phone) => instanceFor(phone), sendText: (inst, phone, text) => sendText(inst, phone, text), venueScopeOf });

/* ───────────── Entrada: mensagem recebida em um número do Fiore ───────────── */

export interface FioreInbound { phone: string; text: string; mediaUrl?: string | null; mediaType?: string | null; messageId?: string | null; messageIds?: string[]; pushName?: string | null }

const MEDIA_TTL_MS = 30 * 86_400_000;
const MAX_INBOUND_BYTES = 100 * 1024 * 1024;
const IN_EXT: Record<string, string> = {
  'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'image/gif': 'gif', 'video/mp4': 'mp4', 'video/quicktime': 'mov', 'video/webm': 'webm', 'video/3gpp': '3gp',
  'audio/ogg': 'ogg', 'audio/mpeg': 'mp3', 'audio/mp4': 'm4a', 'audio/aac': 'aac', 'application/pdf': 'pdf', 'application/zip': 'zip', 'text/plain': 'txt',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document': 'docx', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': 'xlsx',
};
const kindOfMedia = (type: string, mime: string) => {
  const t = `${type} ${mime}`.toLowerCase();
  if (/sticker/.test(t)) return 'sticker';
  if (/ptt|voice/.test(t)) return 'voice';
  if (/audio/.test(t)) return 'audio';
  if (/video/.test(t)) return 'video';
  if (/image/.test(t)) return 'image';
  return 'document';
};

interface InboundMedia { url: string | null; kind: string; mime: string | null; name: string | null; size: number | null; transcription: string | null; error: string | null; media_id: string | null }

/** Baixa a mídia recebida na UAZAPI (o link do WhatsApp não é aberto por ninguém) e guarda no Supabase Storage com link próprio. */
async function ingestInboundMedia(inst: { id: string; token_ciphertext: string }, phone: string, masterId: string | null, m: FioreInbound): Promise<InboundMedia> {
  const kind0 = kindOfMedia(String(m.mediaType || ''), '');
  const base: InboundMedia = { url: null, kind: kind0, mime: null, name: null, size: null, transcription: null, error: null, media_id: null };
  const ids = [...new Set([...(m.messageIds || []), m.messageId || ''].filter(Boolean))];
  const fail = async (error: string) => {
    const { data } = await db().from('fiore_media').insert({ master_id: masterId, instance_id: inst.id, phone, direction: 'in', kind: base.kind, message_id: ids[0] || null, error }).select('id').single();
    return { ...base, error, media_id: data?.id || null };
  };
  if (!UAZAPI_URL || !storageConfigured() || !ids.length) return fail('Não foi possível baixar o arquivo recebido.');
  const abort = new AbortController();
  const timer = setTimeout(() => abort.abort(), 90_000);
  try {
    let body: any = null;
    for (const id of ids) {
      const res = await fetch(`${UAZAPI_URL}/message/download`, {
        method: 'POST', headers: { 'Content-Type': 'application/json', token: decryptSecret(inst.token_ciphertext) }, signal: abort.signal,
        body: JSON.stringify({ id, generate_mp3: true, ...(/audio|voice|ptt/i.test(String(m.mediaType || '')) ? { transcribe: true } : {}) }),
      });
      if (res.ok) { body = await res.json().catch(() => null); if (body?.fileURL) break; }
    }
    if (!body?.fileURL) return fail('Arquivo não disponível no WhatsApp.');
    const file = await fetch(body.fileURL, { signal: abort.signal });
    if (!file.ok) return fail('Falha ao baixar o arquivo.');
    const buf = Buffer.from(await file.arrayBuffer());
    if (!buf.length) return fail('Arquivo vazio.');
    if (buf.length > MAX_INBOUND_BYTES) return fail('Arquivo acima de 100 MB: não foi guardado.');
    const mime = String(body.mimetype || file.headers.get('content-type') || 'application/octet-stream').split(';')[0].trim().toLowerCase();
    const ext = IN_EXT[mime] || (String(body.fileName || '').split('.').pop() || 'bin').replace(/[^A-Za-z0-9]/g, '').slice(0, 5) || 'bin';
    const name = String(body.fileName || '').split(/[/\\]/).pop()?.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^A-Za-z0-9._-]+/g, '_').slice(0, 100) || `arquivo.${ext}`;
    const key = `whatsapp/fiore_${inst.id}/${new Date().toISOString().slice(0, 7)}/in_${Date.now()}_${name.includes('.') ? name : `${name}.${ext}`}`;
    const url = await putMedia(key, buf, mime);
    const kind = kindOfMedia(String(m.mediaType || ''), mime);
    const transcription = typeof body.transcription === 'string' && body.transcription.trim() ? body.transcription.trim().slice(0, 8000) : null;
    const { data } = await db().from('fiore_media').insert({
      master_id: masterId, instance_id: inst.id, phone, direction: 'in', kind, mime, file_name: name, size_bytes: buf.length, storage_key: key, url, caption: m.text || null,
      transcription, message_id: ids[0], expires_at: new Date(Date.now() + MEDIA_TTL_MS).toISOString(),
    }).select('id').single();
    return { url, kind, mime, name, size: buf.length, transcription, error: null, media_id: data?.id || null };
  } catch (e: any) {
    console.error('[fiore] mídia recebida', e?.message);
    return fail(e?.name === 'AbortError' ? 'Tempo esgotado ao baixar o arquivo.' : 'Falha ao guardar o arquivo.');
  } finally { clearTimeout(timer); }
}

/** Apaga arquivos e registros de mídia vencidos (temporários). */
async function cleanupFioreMedia(): Promise<void> {
  const { data } = await db().from('fiore_media').select('id, storage_key').lt('expires_at', new Date().toISOString()).limit(200);
  if (!data?.length) return;
  const keys = data.map((r: any) => r.storage_key).filter(Boolean) as string[];
  if (keys.length) await removeMedia(keys).catch(e => console.error('[fiore] limpeza de mídia', e?.message));
  await db().from('fiore_media').delete().in('id', data.map((r: any) => r.id));
}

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

  const accounts = await accountsOf(phone);
  if (!accounts.length) {
    const key = `unk:${phone}`;
    if (Date.now() - (unknownSeen.get(key) || 0) < UNKNOWN_REPLY_EVERY_MS) return;
    unknownSeen.set(key, Date.now());
    if (st.unknown_reply?.trim()) await sendText(inst, phone, st.unknown_reply.trim()).catch(e => console.error('[fiore] resposta genérica', e?.message));
    return;
  }
  const only = accounts.length === 1 ? accounts[0] : null;

  // resposta a uma proposta do construtor: o F5 lê e executa, o agente nunca vê
  if (!m.mediaType && await handleApprovalReply(phone, m.text, builderDeps)) return;

  await db().from('fiore_sessions').upsert({
    phone, instance_id: inst.id, last_message_at: now, status: 'waiting_agent', reply_channel: 'whatsapp',
    ...(only ? { master_id: only.master_id, contact_id: only.contact_id, selected_contact_id: only.contact_id, selected_at: now } : {}),
  }, { onConflict: 'phone' });

  // mídia: baixa e guarda no Supabase para o agente poder abrir/ouvir pelo link (o link do WhatsApp não abre)
  const hasMedia = !!(m.mediaType && m.mediaType !== 'text') || !!m.mediaUrl;
  const media = hasMedia ? await ingestInboundMedia(inst, phone, only?.master_id || null, m) : null;
  const message = {
    id: m.messageId || null, text: m.text, push_name: m.pushName || null, received_at: now,
    media_url: media?.url || null, media_type: media ? media.kind : null,
    ...(media ? { media: { url: media.url, type: media.kind, mime: media.mime, file_name: media.name, size_bytes: media.size, transcription: media.transcription, available: !!media.url, ...(media.error ? { error: media.error } : {}) } } : {}),
  };
  // conversa direta com um agente: o Fiore fica de fora
  if (await routeDirect(phone, accounts, message, media)) return;
  await mirrorToBuild(phone, 'user', [m.text, media?.kind === 'image' && media.url ? `[foto] ${media.url}` : ''].filter(Boolean).join('\n'));
  // já está conversando com o Fiore: a mensagem continua a mesma conversa (nunca vira "fila")
  if (await deliverFollowUp(phone, message).catch(() => false)) return;
  // mensagens do mesmo número que ainda esperam se juntam no mesmo item
  const { data: waiting } = await db().from('fiore_queue').select('id, payload').eq('phone', phone).eq('kind', 'message').eq('status', 'queued').maybeSingle();
  let itemId: string | undefined;
  if (waiting) {
    const list = Array.isArray(waiting.payload?.messages) ? waiting.payload.messages : [];
    await db().from('fiore_queue').update({ payload: { messages: [...list, message].slice(-20) } }).eq('id', waiting.id);
    itemId = waiting.id;
  } else {
    const { data: row, error } = await db().from('fiore_queue').insert({
      master_id: only?.master_id || null, contact_id: only?.contact_id || null, instance_id: inst.id, phone, kind: 'message', payload: { messages: [message] },
    }).select('id').single();
    if (error) { console.error('[fiore] fila', error.message); return; }
    itemId = row.id;
  }

  await pumpFiore();

  // avisa uma vez quem ficou esperando (posição na fila)
  const { data: me } = await db().from('fiore_queue').select('id, status, first_message_at, notified_at').eq('id', itemId).maybeSingle();
  if (me?.status === 'queued' && !me.notified_at) {
    const { count: ahead } = await db().from('fiore_queue').select('id', { count: 'exact', head: true }).in('status', ['queued', 'active']).neq('phone', phone).lt('first_message_at', me.first_message_at);
    await db().from('fiore_queue').update({ notified_at: now }).eq('id', me.id);
    const text = (st.queue_notice || '').trim() + ((ahead || 0) > 1 ? ` Há ${ahead} pessoas na sua frente.` : '');
    if (text) await sendText(inst, phone, text).catch(e => console.error('[fiore] aviso de fila', e?.message));
  }
}

/** Enquanto há uma página sendo construída, o que passa pelo WhatsApp também aparece no painel do construtor. */
async function mirrorToBuild(phone: string, role: 'user' | 'assistant', text: string) {
  if (!text) return;
  try {
    const acct = await selectedAccount(phone);
    if (!acct) return;
    const { data } = await db().from('landing_pages').select('id').eq('master_id', acct.master_id).eq('builder_contact_id', acct.contact_id).not('builder', 'is', null)
      .gt('builder_seen_at', new Date(Date.now() - 2 * 3600_000).toISOString()).limit(1);
    if (data?.length) await db().from('fiore_web_messages').insert({ master_id: acct.master_id, contact_id: acct.contact_id, role, text: text.slice(0, 4000) });
  } catch (e) { console.error('[fiore] espelho da conversa', (e as Error).message); }
}

/** Memória do processo: limita a resposta genérica por número (a Vercel pode reiniciar; o pior caso é 1 resposta a mais). */
const unknownSeen = new Map<string, number>();

/* ───────────── Conversa direta: o telefone fala com um agente pelo número do Fiore ───────────── */

interface Direct {
  phone: string; master_id: string; contact_id: string | null; direct_agent_id: string; direct_user_id: string;
  direct_started_at: string; direct_activity_at: string; direct_warned_at: string | null; direct_pending: boolean;
}
const DIRECT_COLS = 'phone, master_id, contact_id, direct_agent_id, direct_user_id, direct_started_at, direct_activity_at, direct_warned_at, direct_pending';
const DIRECT_CLOSED = (name: string) => `Sua conversa com ${name} foi encerrada, mas eu estou aqui para te ajudar.`;

async function directSession(phone: string): Promise<Direct | null> {
  const { data } = await db().from('fiore_sessions').select(DIRECT_COLS).eq('phone', phone).not('direct_agent_id', 'is', null).maybeSingle();
  return (data as Direct) || null;
}

async function agentFirstName(masterId: string, agentId: string): Promise<string> {
  const { data } = await db().from('collaborators').select('name').eq('id', agentId).eq('master_id', masterId).maybeSingle();
  return String(data?.name || 'Agente').split(' ')[0];
}

async function say(phone: string, text: string) {
  const inst = await instanceFor(phone);
  if (!inst) throw new FioreError('Nenhum número do Fiore conectado.');
  return sendText(inst, phone, text.slice(0, 4096));
}

/** Fecha a conversa direta uma única vez, devolve o agente à operação e avisa a pessoa. */
async function endDirect(s: Direct, notice: string | null) {
  const { data: won } = await db().from('fiore_sessions')
    .update({ direct_agent_id: null, direct_user_id: null, direct_started_at: null, direct_activity_at: null, direct_warned_at: null, direct_pending: false, agent_id: null, agent_hold_until: null })
    .eq('phone', s.phone).eq('direct_agent_id', s.direct_agent_id).select('phone');
  if (!won?.length) return;
  await db().from('agent_chat_sessions').delete().eq('master_id', s.master_id).eq('agent_id', s.direct_agent_id).eq('user_id', s.direct_user_id);
  if (notice) await say(s.phone, notice).catch(e => console.error('[fiore] aviso de encerramento', e?.message));
  try { await pumpAgent(s.master_id, s.direct_agent_id); } catch { /* o tick retoma */ }
}

/** Entrega a mensagem ao agente (mesmo evento do chat interno). Devolve false se não houver conversa direta. */
async function routeDirect(phone: string, accounts: Account[], message: any, media: InboundMedia | null): Promise<boolean> {
  const s = await directSession(phone);
  if (!s) return false;
  const account = accounts.find(a => a.contact_id === s.contact_id && a.master_id === s.master_id && a.collaborator_id === s.direct_user_id);
  if (!account) { await endDirect(s, null); return false; }
  const name = await agentFirstName(s.master_id, s.direct_agent_id);
  const written = String(message.text || '');
  const command = parseDirectCommand(written, name);
  if (command.kind === 'exit') { await endDirect(s, DIRECT_CLOSED(name)); return true; }
  await db().from('fiore_sessions').update({ direct_activity_at: new Date().toISOString(), direct_warned_at: null, direct_pending: true }).eq('phone', phone);
  const caller = { id: s.direct_user_id, name: account.name, masterId: s.master_id };
  try {
    if (command.kind === 'help') {
      await say(phone, directHelp(await chatLevel(caller, s.direct_agent_id)));
      await db().from('fiore_sessions').update({ direct_pending: false }).eq('phone', phone);
      return true;
    }
    const transcript = media?.transcription ? `[áudio transcrito] ${media.transcription}` : '';
    const text = [command.text, transcript].filter(Boolean).join('\n').slice(0, 8000);
    const files = media?.url ? [{ url: media.url, name: media.name || 'arquivo', mime: media.mime || 'application/octet-stream', size: media.size || 0 }] : [];
    if (!text && !files.length) return true;
    const result = await chatWithAgent(caller, s.direct_agent_id, text, files, 'whatsapp');
    if (!result.delivered) await db().from('fiore_sessions').update({ direct_pending: false }).eq('phone', phone);
    for (const note of result.notes) await say(phone, note);
  } catch (e: any) {
    console.error('[fiore] conversa direta', e?.message);
    await db().from('fiore_sessions').update({ direct_pending: false }).eq('phone', phone);
    await say(phone, e instanceof CampaignError ? e.message : 'Não consegui entregar essa mensagem. Tente de novo.').catch(() => undefined);
  }
  return true;
}

/** Resposta do agente no chat: se a pessoa está com ele pelo WhatsApp, sai pelo número do Fiore. */
export async function forwardDirectReply(masterId: string, agentId: string, agentName: string, userId: string, text: string, options: string[], hasCampaign: boolean): Promise<boolean> {
  const { data } = await db().from('fiore_sessions').select(DIRECT_COLS).eq('master_id', masterId).eq('direct_agent_id', agentId).eq('direct_user_id', userId).maybeSingle();
  const s = data as Direct | null;
  if (!s) return false;
  const extra = (options.length ? `\n\n${options.map((o, i) => `${i + 1}. ${o}`).join('\n')}` : '')
    + (hasCampaign ? '\n\n_O cartão da campanha aparece no chat do agente, dentro do sistema._' : '');
  await say(s.phone, `*${agentName.split(' ')[0]}:* ${toWhatsApp(text)}${extra}`);
  await db().from('fiore_sessions').update({ direct_activity_at: new Date().toISOString(), direct_warned_at: null, direct_pending: false }).eq('phone', s.phone).eq('direct_agent_id', agentId);
  return true;
}

/** Relógio: avisa quem ficou em silêncio e encerra. */
export async function processDirect(): Promise<void> {
  const { data } = await db().from('fiore_sessions').select(DIRECT_COLS).not('direct_agent_id', 'is', null).limit(100);
  for (const s of (data || []) as Direct[]) {
    const step = directStep({ startedAt: Date.parse(s.direct_started_at), activityAt: Date.parse(s.direct_activity_at), warnedAt: s.direct_warned_at ? Date.parse(s.direct_warned_at) : null, pending: s.direct_pending }, Date.now());
    if (step === 'none') continue;
    const name = await agentFirstName(s.master_id, s.direct_agent_id);
    if (step === 'warn') {
      const { data: won } = await db().from('fiore_sessions').update({ direct_warned_at: new Date().toISOString() })
        .eq('phone', s.phone).eq('direct_agent_id', s.direct_agent_id).is('direct_warned_at', null).select('phone');
      if (won?.length) await say(s.phone, `Em 5 minutos ${name} voltará para as operações normais. Responda se quiser continuar.`).catch(e => console.error('[fiore] aviso', e?.message));
      continue;
    }
    await endDirect(s, step === 'close_limit' ? `A conversa com ${name} chegou ao limite de 30 minutos e foi encerrada. Se precisar, é só me pedir de novo.` : DIRECT_CLOSED(name));
  }
}

/* ───────────── Ferramentas (escopo = master do número) ───────────── */

/** venueIds: unidades que a pessoa pode ver (null = todas as da conta). Número sem usuário vinculado enxerga a conta toda. */
interface Ctx { masterId: string; phone: string; contactId: string; venueIds: string[] | null }

/** Unidades de quem está vinculado ao número (mesma regra do app: sem unidade definida = todas as da conta). */
async function venueScopeOf(masterId: string, collaboratorId: string | null): Promise<string[] | null> {
  if (!collaboratorId) return null;
  const { data: c } = await db().from('collaborators').select('role, venue_ids, venue_id, master_id, active').eq('id', collaboratorId).maybeSingle();
  if (!c || c.active === false || (c.master_id && c.master_id !== masterId && collaboratorId !== masterId)) throw new FioreError('Usuário vinculado indisponível.');
  if (c.role === 'master') return null;
  const mine = Array.isArray(c.venue_ids) && c.venue_ids.length ? c.venue_ids : (c.venue_id && c.venue_id !== 'all' ? [c.venue_id] : []);
  if (!mine.length) return null;
  const { data: venues } = await db().from('venues').select('id').eq('master_id', masterId).in('id', mine);
  const ids = (venues || []).map((v: any) => String(v.id));
  return ids.length ? ids : null;
}

/** Leads da conta, já restritos às unidades da pessoa. */
function leadsQ(ctx: Ctx, cols: string, head = false) {
  let q = db().from('leads').select(cols, head ? { count: 'exact', head: true } : undefined).eq('master_id', ctx.masterId);
  if (ctx.venueIds) q = q.in('venue_id', ctx.venueIds);
  return q;
}

/** Conta atividades de contato (enviadas/recebidas) no período, só dos leads das unidades da pessoa. */
async function countContacts(ctx: Ctx, like: string, since: string): Promise<number> {
  const base = () => db().from('lead_activities').select('id', { count: 'exact', head: true }).eq('master_id', ctx.masterId).eq('type', 'contact').ilike('title', like).gte('timestamp', since);
  if (!ctx.venueIds) return (await base()).count ?? 0;
  const { data: ids } = await db().from('leads').select('id').eq('master_id', ctx.masterId).in('venue_id', ctx.venueIds).limit(20000);
  const list = (ids || []).map((l: any) => l.id as string);
  let total = 0;
  for (let i = 0; i < list.length; i += 400) total += (await base().in('lead_id', list.slice(i, i + 400))).count ?? 0;
  return total;
}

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
  const [newLeads, sent, received, tasksOpen] = await Promise.all([
    leadsQ(ctx, 'id', true).gte('created_at', since),
    countContacts(ctx, '%enviad%', since),
    countContacts(ctx, '%recebid%', since),
    // tarefas da equipe não têm unidade: para quem vê só algumas unidades, o número não é informado
    ctx.venueIds ? Promise.resolve(null) : db().from('admin_tasks').select('id', { count: 'exact', head: true }).eq('master_id', ctx.masterId).neq('status', 'completed'),
  ]);
  return {
    period_days: days, since,
    scope: ctx.venueIds ? 'unidades do usuário' : 'todas as unidades',
    new_leads: (newLeads as any).count ?? 0,
    messages_sent: sent,
    messages_received: received,
    open_tasks: tasksOpen && !(tasksOpen as any).error ? (tasksOpen as any).count ?? 0 : null,
  };
}

async function sdrPerformance(ctx: Ctx, args: any) {
  const days = clampDays(args.days, 7);
  const since = sinceDays(days);
  const { data: leads } = await leadsQ(ctx, 'id, sdr_name, stage').gte('created_at', since).limit(5000);
  const by = new Map<string, { leads: number }>();
  for (const l of leads || []) {
    const k = String((l as any).sdr_name || 'Sem SDR');
    by.set(k, { leads: (by.get(k)?.leads || 0) + 1 });
  }
  let actsQ = db().from('lead_activities').select('author_name, lead_id').eq('master_id', ctx.masterId).eq('type', 'contact').ilike('title', '%enviad%').gte('timestamp', since).limit(20000);
  let { data: acts } = await actsQ;
  if (ctx.venueIds) {
    const { data: vl } = await leadsQ(ctx, 'id').limit(20000);
    const ok = new Set((vl || []).map((l: any) => l.id));
    acts = (acts || []).filter((a: any) => ok.has(a.lead_id));
  }
  const sentBy = new Map<string, number>();
  for (const a of acts || []) { const k = String((a as any).author_name || 'Sistema'); sentBy.set(k, (sentBy.get(k) || 0) + 1); }
  const wanted = String(args.name || '').trim().toLowerCase();
  const names = new Set<string>([...by.keys(), ...sentBy.keys()]);
  const rows = [...names].filter(n => !wanted || n.toLowerCase().includes(wanted))
    .map(n => ({ name: n, new_leads: by.get(n)?.leads || 0, messages_sent: sentBy.get(n) || 0 }))
    .sort((a, b) => b.messages_sent - a.messages_sent).slice(0, 30);
  return { period_days: days, rows };
}

/** Relatório do dia de UMA unidade, já somado: o Fiore só redige a mensagem (nunca recalcula). Sempre escopado por master e pelas unidades da pessoa. */
async function teamDayReport(ctx: Ctx, args: any) {
  const venues = (await venuesOf(ctx.masterId)).filter((v: any) => !ctx.venueIds || ctx.venueIds.includes(v.id));
  const want = String(args.unit || '').trim().toLowerCase();
  let unit: any = null;
  if (want) unit = venues.find((v: any) => v.id === args.unit) || venues.find((v: any) => String(v.name).toLowerCase() === want) || venues.find((v: any) => String(v.name).toLowerCase().includes(want));
  else if (venues.length === 1) unit = venues[0];
  if (!unit) throw new FioreError(`Informe a unidade (unit). Disponíveis: ${venues.map((v: any) => v.name).join(', ') || 'nenhuma'}.`);

  // dia em Brasília (UTC-3): início e fim da janela; "ontem" vai até a mesma hora
  const todayBr = new Date(Date.now() - 3 * 3600_000).toISOString().slice(0, 10);
  const dateStr = /^\d{4}-\d{2}-\d{2}$/.test(String(args.date || '')) ? String(args.date) : todayBr;
  const startMs = Date.parse(`${dateStr}T00:00:00Z`) + 3 * 3600_000;
  const endMs = dateStr === todayBr ? Date.now() : startMs + 86_400_000;
  const win = (shift: number) => ({ from: new Date(startMs - shift).toISOString(), to: new Date(endMs - shift).toISOString() });
  const cur = win(0), prev = win(86_400_000);
  const yest = new Date(Date.parse(`${dateStr}T00:00:00Z`) - 86_400_000).toISOString().slice(0, 10);

  // Área do relatório: comercial (padrão) ou pós-venda. Cada uma só enxerga os leads/conversas do seu lado.
  const area: 'comercial' | 'pos_venda' = /p[oó]s/i.test(String(args.area || '')) ? 'pos_venda' : 'comercial';
  const { data: postFunnels } = await db().from('commercial_funnels').select('id, name').eq('master_id', ctx.masterId).eq('venue_id', unit.id).eq('is_post_sale', true);
  const postFunnelIds = new Set((postFunnels || []).map((f: any) => String(f.id)));
  const { data: leadRows } = await db().from('leads').select('id, funnel_id, is_client').eq('master_id', ctx.masterId).eq('venue_id', unit.id).limit(30000);
  const isPostLead = (l: any) => Boolean(l.is_client) || (l.funnel_id && postFunnelIds.has(String(l.funnel_id)));
  const leadSet = new Set((leadRows || []).filter((l: any) => (area === 'pos_venda') === isPostLead(l)).map((l: any) => String(l.id)));
  const inUnit = (r: any) => r.venue_id === unit.id || (r.lead_id && leadSet.has(String(r.lead_id)));

  const { data: collabs } = await db().from('collaborators').select('id, name, role, active, venue_ids, venue_id, is_agent, sectors').eq('master_id', ctx.masterId);
  const nameOf = new Map<string, string>((collabs || []).map((c: any) => [String(c.id), String(c.name)]));

  const sentIn = async (w: { from: string; to: string }) => {
    const { data } = await db().from('lead_activities').select('lead_id, author_id, author_name, metadata').eq('master_id', ctx.masterId).eq('type', 'contact').ilike('title', '%enviad%').gte('timestamp', w.from).lt('timestamp', w.to).limit(30000);
    return (data || []).filter((a: any) => leadSet.has(String(a.lead_id)));
  };
  const [acts, actsPrev] = await Promise.all([sentIn(cur), sentIn(prev)]);

  type P = { name: string; messages: number; leads: Set<string>; appointments: number; tasks_created: number; tasks_done: number };
  const people = new Map<string, P>();
  const person = (id: string, name?: string) => {
    let p = people.get(id);
    if (!p) { p = { name: name || nameOf.get(id) || 'Sem nome', messages: 0, leads: new Set(), appointments: 0, tasks_created: 0, tasks_done: 0 }; people.set(id, p); }
    return p;
  };
  const off = { messages: 0, leads: new Set<string>(), by_source: new Map<string, number>() };
  let inSystem = 0; const inSystemLeads = new Set<string>();
  for (const a of acts as any[]) {
    const md = a.metadata || {};
    if (a.author_id && md.sentFromApp) {
      const p = person(String(a.author_id), a.author_name); p.messages++; p.leads.add(String(a.lead_id)); inSystem++; inSystemLeads.add(String(a.lead_id));
    } else if (!a.author_id && md.messageId && !md.sentFromApp && md.via !== 'ai_agent') {
      off.messages++; off.leads.add(String(a.lead_id));
      const src = String(md.senderSourceName || md.sourceName || 'Celular'); off.by_source.set(src, (off.by_source.get(src) || 0) + 1);
    }
  }
  const prevInSystem = (actsPrev as any[]).filter(a => a.author_id && a.metadata?.sentFromApp).length;
  const prevOff = (actsPrev as any[]).filter(a => !a.author_id && a.metadata?.messageId && !a.metadata?.sentFromApp && a.metadata?.via !== 'ai_agent').length;

  // agendamentos: marcados no período (por quem marcou) e os do dia
  const apCols = 'id, title, lead_id, lead_name, venue_id, time, date, status, commitment_type, category, scheduled_by_id, scheduled_by_name, created_at';
  const [{ data: made }, { data: madePrev }, { data: today }] = await Promise.all([
    db().from('appointments').select(apCols).eq('venue_id', unit.id).gte('created_at', cur.from).lt('created_at', cur.to).limit(5000),
    db().from('appointments').select('id').eq('venue_id', unit.id).gte('created_at', prev.from).lt('created_at', prev.to).limit(5000),
    db().from('appointments').select(apCols).eq('venue_id', unit.id).eq('date', dateStr).order('time').limit(500),
  ]);
  for (const a of (made || []) as any[]) if (a.status !== 'cancelled') person(String(a.scheduled_by_id || `n:${a.scheduled_by_name || ''}`), a.scheduled_by_name || undefined).appointments++;
  const isTasting = (a: any) => a.commitment_type === 'tasting' || /degusta/i.test(a.category || '');
  const isVisit = (a: any) => a.commitment_type === 'visit' || /visita/i.test(a.category || '');
  const count = (list: any[]) => { const o: Record<string, number> = {}; for (const a of list) o[a.status] = (o[a.status] || 0) + 1; return o; };
  const line = (a: any) => ({ time: String(a.time || '').slice(0, 5), name: a.lead_name || a.title, status: a.status, by: a.scheduled_by_name || null });
  const tastings = ((today || []) as any[]).filter(isTasting), visits = ((today || []) as any[]).filter(a => isVisit(a) && !isTasting(a));

  // tarefas (da unidade ou de leads da unidade): criadas e concluídas por pessoa
  const taskCols = 'id, venue_id, lead_id, created_by_id, created_by_name, assigned_to_ids, created_at, completed_at, status';
  const [{ data: tCreated }, { data: tDone }] = await Promise.all([
    db().from('admin_tasks').select(taskCols).eq('master_id', ctx.masterId).gte('created_at', cur.from).lt('created_at', cur.to).limit(5000),
    db().from('admin_tasks').select(taskCols).eq('master_id', ctx.masterId).gte('completed_at', cur.from).lt('completed_at', cur.to).limit(5000),
  ]);
  for (const t of ((tCreated || []) as any[]).filter(inUnit)) if (t.created_by_id) person(String(t.created_by_id), t.created_by_name || undefined).tasks_created++;
  for (const t of ((tDone || []) as any[]).filter(inUnit)) for (const id of (t.assigned_to_ids || [])) person(String(id)).tasks_done++;

  // equipe da unidade sem atividade aparece com zeros (agentes de IA só se tiveram atividade)
  for (const c of (collabs || []) as any[]) {
    if (c.active === false || c.is_agent) continue;
    const secs: string[] = Array.isArray(c.sectors) ? c.sectors : [];
    const belongs = area === 'pos_venda' ? (c.role === 'pos_venda' || secs.includes('pos_venda')) : c.role === 'crm';
    if (!belongs) continue;
    const mine = Array.isArray(c.venue_ids) && c.venue_ids.length ? c.venue_ids : (c.venue_id && c.venue_id !== 'all' ? [c.venue_id] : []);
    if (!mine.length || mine.includes(unit.id)) person(String(c.id), c.name);
  }

  // vendas e orçamentos
  const [{ data: sold }, { data: soldPrev }, { data: props }, { data: propsPrev }] = await Promise.all([
    db().from('contracts').select('total_amount, sdr_name, closer_name, venue_id').eq('master_id', ctx.masterId).eq('venue_id', unit.id).in('approval_status', ['approved', 'completed']).gte('approved_at', cur.from).lt('approved_at', cur.to).limit(2000),
    db().from('contracts').select('total_amount').eq('master_id', ctx.masterId).eq('venue_id', unit.id).in('approval_status', ['approved', 'completed']).gte('approved_at', prev.from).lt('approved_at', prev.to).limit(2000),
    db().from('proposals').select('total_amount, created_by_name').eq('master_id', ctx.masterId).eq('venue_id', unit.id).gte('created_at', cur.from).lt('created_at', cur.to).limit(2000),
    db().from('proposals').select('total_amount').eq('master_id', ctx.masterId).eq('venue_id', unit.id).gte('created_at', prev.from).lt('created_at', prev.to).limit(2000),
  ]);
  const sum = (l: any[] | null) => (l || []).reduce((t, r) => t + (Number(r.total_amount) || 0), 0);
  const byWho = (l: any[] | null, key: string) => { const m = new Map<string, { count: number; amount: number }>(); for (const r of l || []) { const k = String(r[key] || 'Sem responsável'); const e = m.get(k) || { count: 0, amount: 0 }; e.count++; e.amount += Number(r.total_amount) || 0; m.set(k, e); } return [...m].map(([name, v]) => ({ name, ...v })); };

  // festa do dia
  const { data: parties } = await db().from('event_schedules').select('title, event_type, shift, start_time, guest_count, status').eq('master_id', ctx.masterId).eq('venue_id', unit.id).eq('event_date', dateStr).neq('status', 'cancelled').limit(50);

  // funil do dia
  const [{ data: newLeads }, { data: newPrev }, { data: moves }, { data: movesPrev }] = await Promise.all([
    db().from('leads').select('id, first_attendant_at').eq('master_id', ctx.masterId).eq('venue_id', unit.id).gte('created_at', cur.from).lt('created_at', cur.to).limit(5000),
    db().from('leads').select('id').eq('master_id', ctx.masterId).eq('venue_id', unit.id).gte('created_at', prev.from).lt('created_at', prev.to).limit(5000),
    db().from('lead_stage_history').select('lead_id, stage_name').eq('master_id', ctx.masterId).gte('entered_at', cur.from).lt('entered_at', cur.to).limit(30000),
    db().from('lead_stage_history').select('lead_id').eq('master_id', ctx.masterId).gte('entered_at', prev.from).lt('entered_at', prev.to).limit(30000),
  ]);
  const myMoves = ((moves || []) as any[]).filter(m => leadSet.has(String(m.lead_id)));
  const lostIds = [...new Set(myMoves.filter(m => /perd/i.test(m.stage_name || '')).map(m => String(m.lead_id)))];
  const reasons = new Map<string, number>();
  if (lostIds.length) {
    const { data: lost } = await db().from('leads').select('loss_reason').eq('master_id', ctx.masterId).in('id', lostIds.slice(0, 400));
    for (const l of (lost || []) as any[]) { const k = String(l.loss_reason || 'Sem motivo').split(':')[0].trim() || 'Sem motivo'; reasons.set(k, (reasons.get(k) || 0) + 1); }
  }
  const top = [...reasons].sort((a, b) => b[1] - a[1]).slice(0, 3).map(([reason, n]) => ({ reason, count: n }));

  const rows = [...people.values()].map(p => ({ name: p.name, messages: p.messages, leads_reached: p.leads.size, appointments: p.appointments, tasks_created: p.tasks_created, tasks_done: p.tasks_done }))
    .filter(r => r.name && r.name !== 'Sem nome' || r.messages || r.appointments || r.tasks_created || r.tasks_done)
    .sort((a, b) => b.messages - a.messages || b.appointments - a.appointments || a.name.localeCompare(b.name, 'pt-BR'));
  const appointmentsMade = (made || []).filter((a: any) => a.status !== 'cancelled').length;
  const newLeadsArea = ((newLeads || []) as any[]).filter(l => leadSet.has(String(l.id)));
  const newCount = newLeadsArea.length;
  const advanced = new Set(myMoves.map(m => String(m.lead_id))).size;
  const advancedPrev = new Set(((movesPrev || []) as any[]).filter(m => leadSet.has(String(m.lead_id))).map(m => String(m.lead_id))).size;
  const d = (a: number, b: number) => a - b;

  if (area === 'pos_venda') {
    const postIds = [...postFunnelIds];
    const nameOfFunnel = new Map<string, string>((postFunnels || []).map((f: any) => [String(f.id), String(f.name)]));
    const [{ data: placed }, { data: unread }, { data: upcoming }] = await Promise.all([
      postIds.length
        ? db().from('contract_funnel_placements').select('funnel_id, status, created_at, completed_at, assigned_to').eq('master_id', ctx.masterId).in('funnel_id', postIds).limit(20000)
        : Promise.resolve({ data: [] as any[] }),
      db().from('leads').select('id, name, funnel_id, unread_count, is_client').eq('master_id', ctx.masterId).eq('venue_id', unit.id).gt('unread_count', 0).limit(2000),
      db().from('event_schedules').select('title, event_type, shift, event_date, guest_count, status').eq('master_id', ctx.masterId).eq('venue_id', unit.id).gte('event_date', dateStr).lte('event_date', new Date(Date.parse(`${dateStr}T00:00:00Z`) + 7 * 86_400_000).toISOString().slice(0, 10)).neq('status', 'cancelled').order('event_date').limit(60),
    ]);
    const inWin = (iso: any, w: { from: string; to: string }) => Boolean(iso) && String(iso) >= w.from && String(iso) < w.to;
    const byFunnel = new Map<string, { funnel: string; open: number; entered_today: number; completed_today: number }>();
    for (const r of (placed || []) as any[]) {
      const f = String(r.funnel_id);
      const e = byFunnel.get(f) || { funnel: nameOfFunnel.get(f) || 'Funil', open: 0, entered_today: 0, completed_today: 0 };
      if (r.status === 'in_progress') e.open++;
      if (inWin(r.created_at, cur)) e.entered_today++;
      if (inWin(r.completed_at, cur)) e.completed_today++;
      byFunnel.set(f, e);
    }
    const waiting = ((unread || []) as any[]).filter(l => leadSet.has(String(l.id)));
    const peopleRows = rows.map(r => ({ name: r.name, messages: r.messages, leads_reached: r.leads_reached, tasks_created: r.tasks_created, tasks_done: r.tasks_done }))
      .filter(r => r.messages || r.tasks_created || r.tasks_done || rows.length <= 12);
    return {
      area: 'pos_venda', unit: unit.name, date: dateStr, until: dateStr === todayBr ? new Date(endMs - 3 * 3600_000).toISOString().slice(11, 16).replace(':', 'h') : 'fim do dia', compared_with: yest,
      note: 'Horário de Brasília. Só pós-venda: conversas de clientes (funis de pós-venda e clientes) e contratos nos funis de pós-venda. Comparação com ontem até a mesma hora. "No sistema" = enviadas pelo F5 (inclui Avatares de IA); "fora do sistema" = pelo celular/WhatsApp Web.',
      people: peopleRows,
      off_system: { messages: off.messages, leads_reached: off.leads.size, by_source: [...off.by_source].map(([source, messages]) => ({ source, messages })) },
      contracts_in_post_sale: [...byFunnel.values()],
      new_contracts_today: { count: (sold || []).length, amount: sum(sold) },
      waiting_reply: { count: waiting.length, oldest: waiting.slice(0, 5).map(l => ({ name: l.name, unread: l.unread_count })) },
      parties_today: ((parties || []) as any[]).map(p => ({ title: p.title, type: p.event_type, shift: p.shift, start: p.start_time, guests: p.guest_count, status: p.status })),
      parties_next_7_days: ((upcoming || []) as any[]).filter(p => p.event_date !== dateStr).map(p => ({ date: p.event_date, title: p.title, type: p.event_type, shift: p.shift, guests: p.guest_count })),
      totals: { messages_in_system: inSystem, leads_reached: inSystemLeads.size, messages_off_system: off.messages, tasks_created: rows.reduce((t, r) => t + r.tasks_created, 0), tasks_done: rows.reduce((t, r) => t + r.tasks_done, 0), new_contracts: (sold || []).length },
      vs_yesterday: { messages_in_system: d(inSystem, prevInSystem), messages_off_system: d(off.messages, prevOff), new_contracts: d((sold || []).length, (soldPrev || []).length) },
    };
  }

  return {
    area: 'comercial', unit: unit.name, date: dateStr, until: dateStr === todayBr ? new Date(endMs - 3 * 3600_000).toISOString().slice(11, 16).replace(':', 'h') : 'fim do dia', compared_with: yest,
    note: 'Horário de Brasília. Comparação com ontem até a mesma hora. Mensagens "no sistema" = enviadas pelo F5 (inclui Avatares de IA); "fora do sistema" = enviadas pelo celular/WhatsApp Web, sem autor.',
    people: rows,
    off_system: { messages: off.messages, leads_reached: off.leads.size, by_source: [...off.by_source].map(([source, messages]) => ({ source, messages })) },
    tastings_today: { total: tastings.length, by_status: count(tastings), list: tastings.map(line) },
    visits_today: { total: visits.length, by_status: count(visits), list: visits.map(line) },
    no_show_today: ((today || []) as any[]).filter(a => a.status === 'no_show').map(line),
    parties_today: ((parties || []) as any[]).map(p => ({ title: p.title, type: p.event_type, shift: p.shift, start: p.start_time, guests: p.guest_count, status: p.status })),
    sales: { count: (sold || []).length, amount: sum(sold), by_person: byWho(sold, 'closer_name') },
    proposals: { count: (props || []).length, amount: sum(props), by_person: byWho(props, 'created_by_name') },
    funnel: { new_leads: newCount, new_without_first_reply: newLeadsArea.filter((l: any) => !l.first_attendant_at).length, leads_moved: advanced, lost: lostIds.length, lost_top_reasons: top },
    totals: { messages_in_system: inSystem, leads_reached: inSystemLeads.size, messages_off_system: off.messages, appointments_made: appointmentsMade, sales: (sold || []).length, sales_amount: sum(sold), proposals: (props || []).length, proposals_amount: sum(props), new_leads: newCount },
    vs_yesterday: { messages_in_system: d(inSystem, prevInSystem), messages_off_system: d(off.messages, prevOff), appointments_made: d(appointmentsMade, (madePrev || []).length), sales: d((sold || []).length, (soldPrev || []).length), sales_amount: d(sum(sold), sum(soldPrev)), proposals: d((props || []).length, (propsPrev || []).length), new_leads: d(newCount, (newPrev || []).length), leads_moved: d(advanced, advancedPrev) },
  };
}

async function funnelsOverview(ctx: Ctx) {
  const venues = (await venuesOf(ctx.masterId)).filter((v: any) => !ctx.venueIds || ctx.venueIds.includes(v.id));
  let fq = db().from('commercial_funnels').select('id, name, venue_id, is_post_sale').eq('master_id', ctx.masterId);
  if (ctx.venueIds) fq = fq.in('venue_id', ctx.venueIds);
  const { data: funnels } = await fq;
  const { data: leads } = await leadsQ(ctx, 'funnel_id').limit(20000);
  const count = new Map<string, number>();
  for (const l of leads || []) count.set((l as any).funnel_id, (count.get((l as any).funnel_id) || 0) + 1);
  return {
    venues: venues.map((v: any) => v.name),
    funnels: (funnels || []).map((f: any) => ({ name: f.name, post_sale: !!f.is_post_sale, venue: venues.find((v: any) => v.id === f.venue_id)?.name || null, leads: count.get(f.id) || 0 })),
  };
}

async function sourcesOverview(ctx: Ctx, args: any) {
  const since = sinceDays(clampDays(args.days, 7));
  const { data } = await leadsQ(ctx, 'source_name').gte('created_at', since).limit(20000);
  const m = new Map<string, number>();
  for (const l of data || []) { const k = String((l as any).source_name || 'Sem origem'); m.set(k, (m.get(k) || 0) + 1); }
  return { rows: [...m.entries()].map(([source, leads]) => ({ source, leads })).sort((a, b) => b.leads - a.leads).slice(0, 30) };
}

/** Agentes da conta com disponibilidade: ocupado se tem vez ativa, atividade nos últimos 10 min ou alguém do Fiore o segurando. */
async function listAgents(ctx: Ctx) {
  let aq = db().from('collaborators').select('id, name, role, venue_id').eq('master_id', ctx.masterId).eq('is_agent', true).eq('active', true);
  if (ctx.venueIds) aq = aq.in('venue_id', ctx.venueIds);
  const { data: agents } = await aq;
  const list = agents || [];
  if (!list.length) return { agents: [] };
  const ids = list.map((a: any) => a.id);
  const [{ data: active }, { data: recent }, { data: holds }] = await Promise.all([
    db().from('agent_queue').select('agent_id, lead_id').eq('master_id', ctx.masterId).eq('status', 'active').in('agent_id', ids),
    db().from('agent_audit_log').select('collaborator_id, lead_id, tool, created_at').eq('master_id', ctx.masterId).in('collaborator_id', ids)
      .gte('created_at', new Date(Date.now() - BUSY_WINDOW_MS).toISOString()).order('created_at', { ascending: false }).limit(200),
    db().from('fiore_sessions').select('agent_id, phone').eq('master_id', ctx.masterId).in('agent_id', ids).gt('agent_hold_until', new Date().toISOString()),
  ]);
  const otherHold = (id: string) => (holds || []).find((x: any) => x.agent_id === id && x.phone !== ctx.phone);
  const leadIds = Array.from(new Set([...(active || []).map((x: any) => x.lead_id), ...(recent || []).map((x: any) => x.lead_id)].filter(Boolean)));
  const { data: leadRows } = leadIds.length ? await db().from('leads').select('id, name').eq('master_id', ctx.masterId).in('id', leadIds) : { data: [] as any[] };
  const leadName = (id: string) => (leadRows || []).find((l: any) => l.id === id)?.name || null;
  return {
    agents: list.map((a: any) => {
      const act = (active || []).find((x: any) => x.agent_id === a.id);
      const rec = (recent || []).find((x: any) => x.collaborator_id === a.id);
      const hold = (holds || []).find((x: any) => x.agent_id === a.id);
      const withName = leadName(act?.lead_id || rec?.lead_id);
      const mine = (holds || []).some((x: any) => x.agent_id === a.id && x.phone === ctx.phone);
      const busy = Boolean(act || rec || hold) && !(mine && !act);
      // Humano da equipe falando com ele (pelo Fiore) nunca é interrompido; atendimento de funil sim
      const blocked = Boolean(otherHold(a.id));
      return {
        agent_id: a.id, name: a.name, area: a.role, available: !busy, interruptible: busy && !blocked, blocked_by_team_member: blocked,
        status: busy
          ? blocked ? 'Em conversa com outra pessoa da equipe pelo Fiore. Peça para a pessoa aguardar ele ficar disponível.'
            : `Conversando com ${withName || 'um cliente'} ${/whatsapp/.test(rec?.tool || '') || act ? 'pelo WhatsApp' : 'por dentro do sistema'}. Pergunte se a pessoa quer que ele pare o atendimento para falar com ela (connect_agent com force=true).`
          : 'Disponível',
      };
    }),
  };
}

/** Coloca o telefone em conversa direta com o agente: ele responde pelo número do Fiore até a pessoa sair ou o prazo acabar. */
async function connectAgent(ctx: Ctx, args: any) {
  const agentId = String(args.agent_id || '');
  if (!isUuid(agentId)) throw new FioreError('agent_id inválido.');
  const account = await selectedAccount(ctx.phone);
  if (!account?.collaborator_id) return { connected: false, reason: 'Este número não está ligado a um usuário do sistema, então não pode conversar direto com agentes.' };
  const { agents } = await listAgents(ctx);
  const agent = agents.find((a: any) => a.agent_id === agentId);
  if (!agent) throw new FioreError('Agente não encontrado nesta conta.');
  const force = args.force === true;
  if (agent.blocked_by_team_member) return { connected: false, can_interrupt: false, reason: agent.status };
  if (!agent.available && !force) return { connected: false, can_interrupt: true, reason: agent.status, ask: 'Pergunte à pessoa se quer que o agente pare o atendimento atual para falar com ela. Se sim, chame connect_agent de novo com force=true.' };
  const hook = (await loadHooks(ctx.masterId)).find(h => h.collaborator_id === agentId);
  if (!hook?.enabled) return { connected: false, reason: 'Este agente não tem webhook ativo, então não consigo conectar.' };
  const caller = { id: account.collaborator_id, name: account.name, masterId: ctx.masterId };
  let level: Awaited<ReturnType<typeof chatLevel>>;
  try {
    level = await chatLevel(caller, agentId);
    await claimSession(caller, agentId); // uma pessoa por vez, contando o chat de dentro do sistema
  } catch (e) {
    if (e instanceof CampaignError) return { connected: false, reason: e.message };
    throw e;
  }
  const previous = await directSession(ctx.phone);
  if (previous && previous.direct_agent_id !== agentId) await endDirect(previous, null);
  let interrupted = 0;
  if (!agent.available && force) {
    // Atendimento de funil sai da frente: volta para a fila e retoma quando a conversa acabar
    const { data: act } = await db().from('agent_queue').select('id').eq('master_id', ctx.masterId).eq('agent_id', agentId).eq('status', 'active');
    for (const it of act || []) {
      const { error } = await db().from('agent_queue').update({ status: 'queued', started_at: null, available_at: new Date().toISOString() }).eq('id', it.id).eq('status', 'active');
      if (error) await db().from('agent_queue').update({ status: 'canceled', finished_at: new Date().toISOString(), error: 'Interrompido pelo Fiore.' }).eq('id', it.id).eq('status', 'active');
      interrupted++;
    }
  }
  const now = new Date();
  const { error } = await db().from('fiore_sessions').update({
    master_id: ctx.masterId, contact_id: ctx.contactId, agent_id: agentId, agent_hold_until: new Date(now.getTime() + DIRECT_HOLD_MS).toISOString(),
    direct_agent_id: agentId, direct_user_id: caller.id, direct_started_at: now.toISOString(), direct_activity_at: now.toISOString(), direct_warned_at: null, direct_pending: false,
  }).eq('phone', ctx.phone);
  if (error) return { connected: false, reason: 'O agente acabou de ser chamado por outra pessoa. Tente daqui a pouco.' };
  const name = agent.name.split(' ')[0];
  await say(ctx.phone, `*${name} entrou na conversa.*\nEscreva ou mande áudio: vai direto para essa conversa.\n\n${directHelp(level)}`);
  await finishTurn(ctx.phone);
  const question = String(args.message || '').trim();
  if (question) {
    await db().from('fiore_sessions').update({ direct_pending: true }).eq('phone', ctx.phone);
    await chatWithAgent(caller, agentId, question.slice(0, 8000), [], 'whatsapp');
  }
  return { connected: true, direct: true, agent: agent.name, interrupted_attendances: interrupted, next: `A conversa agora é direta entre a pessoa e ${name}. O sistema já avisou a pessoa. NÃO envie mais nada e não chame reply_text: encerre a sua vez.` };
}

/** Pergunta a um agente de IA (mesmo Master e mesmas unidades da pessoa), pelo webhook dele. Espera a resposta por ate ~40 s. */
async function askAgent(ctx: Ctx, args: any) {
  const agentId = String(args.agent_id || '');
  const question = String(args.question || '').trim();
  if (!isUuid(agentId)) throw new FioreError('agent_id inválido.');
  if (question.length < 5) throw new FioreError('Escreva a pergunta com o que precisa (período, funil, dados).');
  if (question.length > 4000) throw new FioreError('Pergunta acima de 4000 caracteres.');
  const { agents } = await listAgents(ctx);
  const agent = agents.find((a: any) => a.agent_id === agentId);
  if (!agent) throw new FioreError('Agente não encontrado nesta conta.');
  const hook = (await loadHooks(ctx.masterId)).find(h => h.collaborator_id === agentId);
  if (!hook?.enabled) return { asked: false, reason: 'Este agente não tem webhook ativo, então não consigo perguntar a ele.' };
  const { data: row, error } = await db().from('fiore_agent_requests').insert({ master_id: ctx.masterId, agent_id: agentId, phone: ctx.phone, question }).select('id').single();
  if (error || !row) throw new FioreError('Não consegui registrar a pergunta.');
  const { data: c } = await db().from('fiore_contacts').select('name').eq('id', ctx.contactId).maybeSingle();
  const sent = await attempt(hook, 'fiore.agent_question', {
    question_id: row.id, question, asked_by: { name: c?.name || null, via: 'Fiore' },
    instruction: 'Responda a esta pergunta do Fiore com os dados do seu funil (use list_leads, count_leads, get_lead...) e envie o resultado pela ferramenta answer_fiore (question_id + answer). Isto não é um lead: nada deve ser enviado a clientes.',
  });
  if (!sent.ok) {
    await db().from('fiore_agent_requests').update({ status: 'failed', error: sent.error || `HTTP ${sent.status}` }).eq('id', row.id);
    return { asked: false, reason: 'O agente não recebeu a pergunta (webhook fora do ar).' };
  }
  const deadline = Date.now() + 40_000;
  while (Date.now() < deadline) {
    await new Promise(r => setTimeout(r, 2000));
    const { data: r } = await db().from('fiore_agent_requests').select('status, answer').eq('id', row.id).maybeSingle();
    if (r?.status === 'answered') return { asked: true, answered: true, agent: agent.name, answer: r.answer };
  }
  return { asked: true, answered: false, question_id: row.id, agent: agent.name, note: 'O agente ainda não respondeu. Avise a pessoa que está aguardando e chame get_agent_answer com o question_id em instantes.' };
}

async function getAgentAnswer(ctx: Ctx, args: any) {
  const id = String(args.question_id || '');
  if (!isUuid(id)) throw new FioreError('question_id inválido.');
  const { data: r } = await db().from('fiore_agent_requests').select('status, answer, error, agent_id').eq('id', id).eq('master_id', ctx.masterId).eq('phone', ctx.phone).maybeSingle();
  if (!r) throw new FioreError('Pergunta não encontrada.');
  return r.status === 'answered' ? { answered: true, answer: r.answer } : { answered: false, status: r.status, ...(r.error ? { error: r.error } : {}) };
}

async function endConnection(ctx: Ctx) {
  const direct = await directSession(ctx.phone);
  if (direct && direct.master_id === ctx.masterId) {
    await endDirect(direct, DIRECT_CLOSED(await agentFirstName(ctx.masterId, direct.direct_agent_id)));
    return { ended: true, resumed: true };
  }
  const { data: ses } = await db().from('fiore_sessions').select('agent_id').eq('phone', ctx.phone).eq('master_id', ctx.masterId).maybeSingle();
  await db().from('fiore_sessions').update({ agent_id: null, agent_hold_until: null }).eq('phone', ctx.phone).eq('master_id', ctx.masterId);
  // Autorizado: o agente retoma a fila de atendimentos
  if (ses?.agent_id) { try { await pumpAgent(ctx.masterId, ses.agent_id); } catch { /* o tick retoma */ } }
  return { ended: true, resumed: Boolean(ses?.agent_id) };
}

async function replyText(ctx: Ctx, args: any) {
  const text = String(args.text || '').trim();
  if (!text) throw new FioreError('Mensagem vazia.');
  if (text.length > 4096) throw new FioreError('Mensagem acima de 4096 caracteres.');
  if (await directSession(ctx.phone)) throw new FioreError('A pessoa está conversando direto com um agente. Não envie nada até essa conversa encerrar.');
  // Conversa começada no chat da tela: a resposta volta para a tela, não para o WhatsApp
  const { data: web } = await db().from('fiore_sessions').select('reply_channel, web_at').eq('phone', ctx.phone).maybeSingle();
  if (web?.reply_channel === 'web' && web.web_at && Date.now() - new Date(web.web_at).getTime() < WEB_CHAT_TTL_MS) {
    const { error } = await db().from('fiore_web_messages').insert({ master_id: ctx.masterId, contact_id: ctx.contactId, role: 'assistant', text });
    if (error) throw new FioreError('Não consegui entregar a resposta na tela.');
    await db().from('fiore_sessions').update({ last_reply_at: new Date().toISOString(), status: 'idle' }).eq('phone', ctx.phone);
    return { sent: true, channel: 'web' };
  }
  const inst = await instanceFor(ctx.phone);
  if (!inst) throw new FioreError('Nenhum número do Fiore conectado.');
  const messageId = await sendText(inst, ctx.phone, text);
  await mirrorToBuild(ctx.phone, 'assistant', text);
  await db().from('fiore_sessions').update({ last_reply_at: new Date().toISOString(), status: 'idle' }).eq('phone', ctx.phone);
  return { sent: true, message_id: messageId || null };
}

/** Link para o agente enviar arquivo grande (vídeo, PDF pesado) direto ao Storage; depois usa a url em reply_media. */
async function mediaLink(ctx: Ctx, args: any) {
  const inst = await instanceFor(ctx.phone);
  if (!inst) throw new FioreError('Nenhum número do Fiore conectado.');
  try { return await mediaUploadLink(`fiore_${inst.id}`, { fileName: args.file_name, contentType: args.content_type }); }
  catch (e) { throw e instanceof MediaError ? new FioreError(e.message) : e; }
}

/** Mídias recentes desta pessoa (recebidas e enviadas) com link para ouvir/ver. Só deste telefone. */
async function listMedia(ctx: Ctx, args: any) {
  const limit = Math.min(30, Math.max(1, Math.floor(Number(args.limit)) || 10));
  let q = db().from('fiore_media').select('direction, kind, mime, file_name, size_bytes, url, caption, transcription, error, created_at, expires_at').eq('phone', ctx.phone).not('url', 'is', null).gt('expires_at', new Date().toISOString()).order('created_at', { ascending: false }).limit(limit);
  if (args.direction === 'in' || args.direction === 'out') q = q.eq('direction', args.direction);
  if (args.kind) q = q.eq('kind', String(args.kind));
  const { data } = await q;
  return { media: data || [] };
}

async function replyMedia(ctx: Ctx, args: any) {
  const type = String(args.type || '').toLowerCase();
  if (!MEDIA_TYPES.includes(type)) throw new FioreError(`type deve ser um de: ${MEDIA_TYPES.join(', ')}.`);
  const inst = await instanceFor(ctx.phone);
  if (!inst) throw new FioreError('Nenhum número do Fiore conectado.');
  let stored;
  const rawUrl = args.url ? String(args.url).trim() : '';
  const ownPrefix = `${mediaPublicBase()}/whatsapp/fiore_${inst.id}/`;
  if (rawUrl && !args.base64 && rawUrl.startsWith(ownPrefix)) {
    // arquivo grande enviado por get_media_upload_link (ou mídia já guardada deste número): usa direto, sem baixar de novo
    stored = { url: rawUrl, r2Key: rawUrl.slice(mediaPublicBase().length + 1).split('?')[0], mimetype: String(args.content_type || ''), fileName: String(args.file_name || ''), sizeBytes: 0 };
  } else {
    try { stored = await storeAgentMedia(db(), `fiore_${inst.id}`, { url: rawUrl || undefined, base64: args.base64 ? String(args.base64) : undefined, fileName: args.file_name, contentType: args.content_type }); }
    catch (e) { throw e instanceof MediaError ? new FioreError(e.message) : e; }
  }
  const caption = String(args.caption || '').trim().slice(0, 1024);
  const messageId = await uazapi(inst, '/send/media', {
    number: normalizeNumber(ctx.phone), type: type === 'voice' ? 'ptt' : type, file: stored.url,
    ...(caption && type !== 'voice' && type !== 'audio' ? { text: caption } : {}),
    ...(type === 'document' && stored.fileName ? { docName: stored.fileName } : {}),
    readchat: true, delay: type === 'voice' || type === 'audio' ? 3000 : 1500, track_source: 'f5_fiore', track_id: `fiore_${Date.now()}`,
  });
  await db().from('fiore_sessions').update({ last_reply_at: new Date().toISOString(), status: 'idle' }).eq('phone', ctx.phone);
  await db().from('fiore_media').insert({
    master_id: ctx.masterId || null, instance_id: inst.id, phone: ctx.phone, direction: 'out', kind: type, mime: stored.mimetype || null, file_name: stored.fileName || null,
    size_bytes: stored.sizeBytes || null, storage_key: stored.r2Key, url: stored.url, caption: caption || null, message_id: messageId || null, expires_at: new Date(Date.now() + MEDIA_TTL_MS).toISOString(),
  }).then(() => undefined, (e: any) => console.error('[fiore] registro de mídia', e?.message));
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


/* ───────────── Registros (memória de consulta por número) ───────────── */

const SUMMARY_MAX = 2000;

/** Fecha a conversa: salva um resumo do que aconteceu e encerra a vez. O registro é do número e da conta escolhida. */
async function closeConversation(ctx: Ctx, args: any) {
  const summary = String(args.summary || '').trim().slice(0, SUMMARY_MAX);
  let saved = false;
  if (summary && ctx.contactId && ctx.masterId) {
    const { data: item } = await db().from('fiore_queue').select('first_message_at, started_at').eq('phone', ctx.phone).eq('status', 'active').order('started_at', { ascending: false }).limit(1).maybeSingle();
    const started = item?.first_message_at || item?.started_at || null;
    const minutes = started ? Math.max(1, Math.round((Date.now() - new Date(started).getTime()) / 60000)) : null;
    const { error } = await db().from('fiore_records').insert({ master_id: ctx.masterId, contact_id: ctx.contactId, summary, started_at: started, duration_minutes: minutes });
    saved = !error;
    // mantém só os 100 registros mais recentes por número
    if (saved) {
      const { data: old } = await db().from('fiore_records').select('id').eq('master_id', ctx.masterId).eq('contact_id', ctx.contactId).order('ended_at', { ascending: false }).range(100, 400);
      if (old?.length) await db().from('fiore_records').delete().in('id', old.map((r: any) => r.id));
    }
  }
  return { ...(await finishTurn(ctx.phone)), record_saved: saved };
}

/** Registros anteriores deste número (só leitura; o Fiore consulta quando precisar de contexto). */
async function listRecords(ctx: Ctx, args: any) {
  const limit = Math.min(20, Math.max(1, Math.floor(Number(args.limit)) || 5));
  const { data } = await db().from('fiore_records').select('summary, ended_at, duration_minutes')
    .eq('master_id', ctx.masterId).eq('contact_id', ctx.contactId).order('ended_at', { ascending: false }).limit(limit);
  return { records: data || [] };
}

/** Avisos por evento (só da própria pessoa, nas unidades que ela enxerga). */
const alertTool = (fn: (ctx: Ctx, args: any) => Promise<unknown>) => async (ctx: Ctx, args: any) => {
  try { return await fn(ctx, args); } catch (e) { throw e instanceof AlertError ? new FioreError(e.message) : e; }
};

async function listAlertTypesTool() {
  return { types: alertCatalog(), note: 'Só estes avisos existem. Se o pedido não couber em nenhum, diga que ainda não é possível e chame request_alert_type.' };
}

async function listAlertsTool(ctx: Ctx) {
  const { data } = await db().from('fiore_alerts').select('id, event_type, name, filters, mode, digest_at, active, last_sent_at, sent_count, last_error').eq('master_id', ctx.masterId).eq('contact_id', ctx.contactId).order('created_at');
  return { alerts: (data || []).map((a: any) => ({ ...a, label: ALERT_TYPES[a.event_type]?.label || a.event_type })) };
}

async function createAlertTool(ctx: Ctx, args: any) {
  const out = await addAlert(ctx.masterId, ctx.venueIds, { contact_id: ctx.contactId, event_type: String(args.event_type || ''), name: args.name, filters: args.filters, mode: args.mode, digest_at: args.digest_at, created_via: 'fiore' });
  return { created: true, ...out, note: 'Pronto: o aviso já está ativo e chega neste WhatsApp.' };
}

async function updateAlertTool(ctx: Ctx, args: any) {
  if (!isUuid(args.alert_id)) throw new FioreError('alert_id inválido.');
  const patch: Record<string, unknown> = {};
  if ('active' in args) patch.active = !!args.active;
  if (!Object.keys(patch).length) throw new FioreError('Informe active (true/false).');
  const { data, error } = await db().from('fiore_alerts').update(patch).eq('id', args.alert_id).eq('master_id', ctx.masterId).eq('contact_id', ctx.contactId).select('id');
  if (error || !data?.length) throw new FioreError('Aviso não encontrado.');
  return { updated: true };
}

async function removeAlertTool(ctx: Ctx, args: any) {
  if (!isUuid(args.alert_id)) throw new FioreError('alert_id inválido.');
  const { data, error } = await db().from('fiore_alerts').delete().eq('id', args.alert_id).eq('master_id', ctx.masterId).eq('contact_id', ctx.contactId).select('id');
  if (error || !data?.length) throw new FioreError('Aviso não encontrado.');
  return { removed: true };
}

async function requestAlertTypeTool(ctx: Ctx, args: any) {
  const request = String(args.request || '').trim().slice(0, 500);
  if (request.length < 5) throw new FioreError('Descreva o aviso pedido.');
  await db().from('fiore_alert_requests').insert({ master_id: ctx.masterId, contact_id: ctx.contactId, request });
  return { recorded: true, note: 'Pedido registrado para a equipe do F5. Diga à pessoa que esse aviso ainda não existe.' };
}

/** Ferramentas de dados: erros de validação viram mensagem para o agente corrigir a consulta. */
const dataTool = (fn: (c: { masterId: string; venueIds: string[] | null }, a: any) => unknown) => async (ctx: Ctx, args: any) => {
  try { return await fn({ masterId: ctx.masterId, venueIds: ctx.venueIds }, args); }
  catch (e) { throw e instanceof DataError ? new FioreError(e.message) : e; }
};

/** Envio das propostas do construtor: sempre pelo WhatsApp, mesmo quando a conversa veio da tela. */
const builderDeps: BuilderDeps = {
  send: (phone, text) => say(phone, text),
  menu: async (phone, text, choices) => {
    const inst = await instanceFor(phone);
    if (!inst) throw new FioreError('Nenhum número do Fiore conectado.');
    await uazapi(inst, '/send/menu', { number: normalizeNumber(phone), type: 'button', text, choices });
  },
};
const builderTool = (fn: (c: Ctx, a: any) => Promise<unknown>) => async (ctx: Ctx, args: any) => {
  try { return await fn(ctx, args); }
  catch (e) { throw e instanceof BuilderError ? new FioreError(e.message) : e; }
};

const siteTool = (fn: (c: Ctx, a: any) => Promise<unknown>) => async (ctx: Ctx, args: any) => {
  try { return await fn(ctx, args); }
  catch (e) { throw e instanceof SiteError || e instanceof BuilderError ? new FioreError(e.message) : e; }
};

export const FIORE_TOOLS: Record<string, (ctx: Ctx, args: any) => Promise<unknown>> = {
  reply_text: replyText,
  reply_media: replyMedia,
  day_report: dayReport,
  sdr_performance: sdrPerformance,
  team_day_report: teamDayReport,
  funnels_overview: (ctx) => funnelsOverview(ctx),
  sources_overview: sourcesOverview,
  list_agents: (ctx) => listAgents(ctx),
  connect_agent: connectAgent,
  end_connection: (ctx) => endConnection(ctx),
  ask_agent: askAgent,
  get_agent_answer: getAgentAnswer,
  list_accounts: (ctx) => listAccounts(ctx),
  select_account: selectAccount,
  send_identity_code: (ctx) => sendIdentityCode(ctx),
  confirm_identity: (ctx, args) => confirmIdentityCode(ctx, args?.code),
  finish: closeConversation,
  list_records: listRecords,
  list_media: listMedia,
  list_alert_types: () => listAlertTypesTool(),
  list_alerts: alertTool(listAlertsTool),
  create_alert: alertTool(createAlertTool),
  update_alert: alertTool(updateAlertTool),
  remove_alert: alertTool(removeAlertTool),
  request_alert_type: alertTool(requestAlertTypeTool),
  get_media_upload_link: mediaLink,
  create_task: createTask,
  list_tasks: (ctx) => listTasks(ctx),
  describe_data: dataTool(describeData),
  query_data: dataTool(queryData),
  read_rows: dataTool(readRows),
  find_person: dataTool(findPerson),
  describe_database: dataTool(describeDatabase),
  run_sql: dataTool(runSql),
  response_time: dataTool(responseTime),
  describe_config: builderTool(describeConfig),
  propose_changes: builderTool((ctx, args) => proposeChanges(ctx, args, builderDeps)),
  list_changes: builderTool((ctx) => listChanges(ctx)),
  propose_actions: builderTool((ctx, args) => proposeActions(ctx, args, builderDeps)),
  request_undo: builderTool((ctx, args) => requestUndo(ctx, args, builderDeps)),
  site_catalog: siteTool((ctx) => siteCatalog(ctx)),
  list_pages: siteTool((ctx) => listPages(ctx)),
  get_page: siteTool(getPage),
  create_page: siteTool(createPage),
  edit_page: siteTool(editPage),
  save_photo: siteTool(savePhoto),
  check_page: siteTool(checkPage),
  finish_page: siteTool(finishPage),
  request_publish: siteTool((ctx, args) => requestPublish(ctx, args, builderDeps)),
};


/** Contas do telefone e a escolhida. Com mais de uma conta, o agente pergunta e chama select_account. */
async function listAccounts(ctx: Ctx) {
  const accounts = await accountsOf(ctx.phone);
  const sel = await selectedAccount(ctx.phone);
  return { accounts: accounts.map(a => ({ contact_id: a.contact_id, account_name: a.account_name, selected: sel?.contact_id === a.contact_id })), selected: !!sel };
}

async function selectAccount(ctx: Ctx, args: any) {
  const id = String(args.contact_id || '');
  if (!isUuid(id)) throw new FioreError('contact_id inválido.');
  const a = (await accountsOf(ctx.phone)).find(x => x.contact_id === id);
  if (!a) throw new FioreError('Esta conta não está liberada para este telefone.');
  await storeSelection(ctx.phone, a);
  return { selected: { contact_id: a.contact_id, account_name: a.account_name } };
}

/** Ferramentas que funcionam antes de a pessoa escolher a conta. */
const NO_ACCOUNT = new Set(['list_accounts', 'select_account', 'reply_text', 'reply_media', 'get_media_upload_link', 'list_media', 'finish']); // finish funciona sem conta (só não grava o registro)

const str = (description: string) => ({ type: 'string', description });
const num = (description: string) => ({ type: 'number', description });
const def = (name: string, description: string, properties: Record<string, unknown> = {}, required: string[] = []) => ({
  name, description,
  inputSchema: { type: 'object', properties: { session: str('session_token recebido no evento do webhook (identifica o telefone que está conversando).'), ...properties }, required: ['session', ...required] },
});

export const FIORE_TOOL_DEFS = [
  def('list_accounts', 'Contas (empresas) a que o telefone tem acesso. Se houver mais de uma e nenhuma estiver selecionada, pergunte à pessoa sobre qual quer falar e chame select_account.'),
  def('send_identity_code', 'Envia ao e-mail cadastrado da pessoa o código que confirma a identidade dela. Use quando um dado protegido for recusado e a pessoa quiser confirmar.'),
  def('confirm_identity', 'Confere o código de 6 números que a pessoa respondeu. Nunca invente nem adivinhe o código.', { code: str('os 6 números que a pessoa mandou') }, ['code']),
  def('select_account', 'Escolhe a conta da conversa (vale por 12 h sem mensagem). Só aceita contas de list_accounts.', { contact_id: str('contact_id da conta escolhida') }, ['contact_id']),
  def('reply_text', 'Envia uma mensagem de texto ao telefone que está conversando.', { text: str('Texto da mensagem (até 4096 caracteres)') }, ['text']),
  def('reply_media', 'Envia imagem, vídeo, áudio, nota de voz ou documento ao telefone.', {
    type: { type: 'string', enum: MEDIA_TYPES, description: 'Tipo da mídia (voice = nota de voz)' }, url: str('Link https público do arquivo'), base64: str('Arquivo em base64 (até 3 MB)'),
    caption: str('Legenda'), file_name: str('Nome do arquivo'), content_type: str('MIME, ex.: application/pdf'),
  }, ['type']),
  def('get_media_upload_link', 'Link para enviar arquivo grande (vídeo, PDF pesado, até o limite do armazenamento) direto ao F5. Faça PUT do arquivo no upload_url com o header indicado e depois chame reply_media com url = url devolvida.', { file_name: str('Nome do arquivo com extensão'), content_type: str('MIME, ex.: video/mp4') }),
  def('list_media', 'Mídias recentes deste telefone (recebidas direction=in e enviadas out) com link para ouvir/ver, transcrição de áudio e validade (30 dias).', { direction: str('in ou out'), kind: str('image, video, audio, voice, document, sticker'), limit: num('Quantas (padrão 10, máximo 30)') }),
  def('list_alert_types', 'Catálogo dos avisos por evento que o F5 sabe enviar (lead novo, agendamento marcado, orçamento, venda fechada, etapa do lead, meta). CONSULTE antes de prometer qualquer aviso: responda "posso" ou "ainda não posso".'),
  def('list_alerts', 'Avisos que esta pessoa já tem ativos na conta escolhida.'),
  def('create_alert', 'Cria um aviso para esta pessoa: o F5 manda uma mensagem pronta neste WhatsApp quando o evento acontecer (com SDR, closer, dia, horário, valor). Só tipos de list_alert_types; só nas unidades que a pessoa enxerga.', {
    event_type: str('Tipo de list_alert_types, ex.: appointment.created'), name: str('Nome curto do aviso (opcional)'), filters: { type: 'object', description: 'Filtros do aviso (use só os que o tipo aceita em list_alert_types): units (nomes de unidade), sources, sdr, closer, kinds (tasting/visit), statuses (completed/canceled), stage, metric (revenue/closings/appointments), thresholds (ex.: [50, 80, 100]).' },
    mode: str('instant (padrão, em até 1 minuto) ou digest (um resumo por dia)'), digest_at: str('Horário do resumo HH:MM (Brasília), só no modo digest'),
  }, ['event_type']),
  def('update_alert', 'Liga ou desliga um aviso desta pessoa.', { alert_id: str('alert_id de list_alerts'), active: { type: 'boolean', description: 'true liga, false desliga' } }, ['alert_id', 'active']),
  def('remove_alert', 'Apaga um aviso desta pessoa.', { alert_id: str('alert_id de list_alerts') }, ['alert_id']),
  def('request_alert_type', 'Registra para a equipe do F5 um aviso que a pessoa pediu e NÃO existe em list_alert_types. Depois diga que ainda não é possível.', { request: str('O que a pessoa quer ser avisada, com as palavras dela') }, ['request']),
  def('day_report', 'Atalho rápido: leads novos, mensagens e tarefas abertas dos últimos dias. Para qualquer análise mais específica use query_data.', { days: num('Dias (padrão 1 = hoje, máximo 90)') }),
  def('sdr_performance', 'Leads novos e mensagens enviadas por SDR/autor na conta escolhida.', { days: num('Dias (padrão 7)'), name: str('Filtrar por nome') }),
  def('team_day_report', 'Relatório do dia de UMA unidade, já somado: por pessoa (mensagens enviadas pelo sistema, leads alcançados, agendamentos, tarefas criadas e concluídas), mensagens fora do sistema, degustações, visitas, no-show, festa do dia, vendas, orçamentos, funil e comparação com ontem. Use nas rotinas de relatório; não recalcule os números.', { unit: str('Nome ou id da unidade (obrigatório se a pessoa vê mais de uma)'), area: str('comercial (padrão) ou pos_venda: cada área só traz os números do seu lado'), date: str('Dia YYYY-MM-DD (padrão hoje, Brasília)') }),
  def('funnels_overview', 'Unidades, funis e quantidade de leads da conta escolhida.'),
  def('sources_overview', 'Leads por origem na conta escolhida.', { days: num('Dias (padrão 7)') }),
  def('describe_data', 'Catálogo dos dados da conta: conjuntos (leads, agendamentos, mensagens, contratos, propostas, tarefas, financeiro...) e suas colunas. Chame antes de consultar um conjunto novo.', { dataset: str('Nome do conjunto para ver as colunas; vazio lista todos') }),
  def('query_data', 'Consulta analítica no servidor (contagens, somas, médias, taxas), com filtros, agrupamento e comparativo. Use para números: o servidor calcula, não some linhas você mesmo.', {
    dataset: str('Conjunto (describe_data)'),
    period: str('hoje, ontem, semana, semana_passada, mes, mes_passado, ano, ano_passado, ultimos_N_dias, tudo (padrão ultimos_30_dias). Ou use from/to.'),
    from: str('Data inicial AAAA-MM-DD'), to: str('Data final AAAA-MM-DD (inclusive)'),
    date_field: str('Campo de data usado no período (padrão: o do conjunto; ex.: leads por entrada = created_at, agendamentos por data marcada = created_at, por data do compromisso = date)'),
    metric: str('count (padrão), count_distinct, sum, avg, min, max'), field: str('Campo numérico/alvo da métrica'),
    metrics: { type: 'array', description: 'Várias métricas: [{name, op, field, where}]. op ratio = fatia que cumpre where / total (taxa de conversão).', items: { type: 'object' } },
    group_by: { type: 'array', items: { type: 'string' }, description: 'Até 3: colunas (sdr_name, source_name, unit, funnel, stage_name, responsible_name...) ou tempo ("time:day", "time:week", "time:month", "time:year", "time:weekday", "time:hour")' },
    filters: { type: 'array', description: 'Filtros: [{field, op, value}]. op: eq, neq, in, gt, gte, lt, lte, contains, is_null, not_null. Também aceita field "unit" (nome da unidade), "funnel" e "stage_name" com o NOME.', items: { type: 'object' } }, compare: str('previous_period (período anterior) ou previous_year (mesmo período do ano anterior)'),
    order_by: str('Nome da métrica para ordenar'), order: str('desc (padrão) ou asc'), limit: num('Máximo de grupos (padrão 100)'),
  }, ['dataset']),
  def('read_rows', 'Lê linhas brutas de um conjunto (máx. 200), com as colunas e filtros escolhidos. Use para listar casos específicos. Para texto de conversas, use run_sql.', {
    dataset: str('Conjunto (describe_data)'), columns: { type: 'array', items: { type: 'string' }, description: 'Colunas desejadas (até 25)' },
    period: str('Igual a query_data'), from: str('AAAA-MM-DD ou AAAA-MM-DD HH:MM (Brasília)'), to: str('AAAA-MM-DD ou AAAA-MM-DD HH:MM (Brasília)'), date_field: str('Campo de data do período'),
    filters: { type: 'array', description: 'Filtros: [{field, op, value}]. op: eq, neq, in, gt, gte, lt, lte, contains, is_null, not_null. Também aceita field "unit" (nome da unidade), "funnel" e "stage_name" com o NOME.', items: { type: 'object' } }, order_by: str('Coluna para ordenar'), order: str('desc (padrão) ou asc'), limit: num('Linhas (padrão 50, máximo 200)'),
  }, ['dataset']),
  def('find_person', 'Procura leads por nome, telefone ou código (LEAD-XXXX) e mostra unidade, etapa, SDR, closer, origem e valores.', { query: str('Nome, telefone ou código (mín. 3 caracteres)') }, ['query']),
  def('describe_database', 'Tabelas que você pode consultar com run_sql. Sem parâmetros lista todas; com "table" mostra as colunas.', { table: str('Nome da tabela (opcional)') }),
  def('run_sql', 'Consulta PostgreSQL (só SELECT ou WITH, uma por vez, sem ponto e vírgula) sobre a conta, inclusive o texto das conversas, contratos e financeiro. Junte tabelas, compare períodos e calcule no banco. Até 500 linhas e 8 segundos: agregue e filtre por período.', { sql: str('A consulta. Use os nomes de describe_database, sem prefixo de schema.') }, ['sql']),
  def('response_time', 'Tempo de primeira resposta e de resposta do comercial, com a mesma regra do dashboard (mediana; pessoas das 8h às 20h). Use sempre esta ferramenta para esse número: não calcule por SQL.', { from: str('AAAA-MM-DD (padrão: 7 dias atrás)'), to: str('AAAA-MM-DD (padrão: hoje)'), unit: str('Nome da unidade (opcional)') }),
  def('describe_config', 'Fiore Construtor: o que dá para configurar, as opções e as perguntas a fazer antes de propor. Chame antes de propor qualquer mudança.', { area: str('funil, etapas, campos, agente, distribuicao ou dashboard'), funnel: str('Nome ou id do funil, para ver a configuração atual') }),
  def('propose_changes', 'Fiore Construtor: propõe mudanças no sistema. O F5 valida, escreve o resumo, envia no WhatsApp da pessoa e só aplica quando ELA aprovar. Você não aplica nada.', { operations: { type: 'array', description: 'Operações de describe_config (create_funnel, update_funnel, set_stages, set_fields, set_sheet_layout, set_agent, set_distribution, set_dashboard, archive_funnel), cada uma com "op".', items: { type: 'object' } } }, ['operations']),
  def('propose_actions', 'Fiore Construtor: executa pedidos do dia a dia. O F5 resolve quem será afetado, envia o resumo no WhatsApp e só executa quando a pessoa aprovar. Ações: {"action":"create_lead","name","phone","funnel","avatar"?,"instructions"?,"in_minutes"?} | {"action":"activate_avatar","leads","avatar"?} | {"action":"avatar_task","leads","instructions","avatar"?,"in_minutes"? ou "date"+"time"} | {"action":"reassign_appointments","date":"AAAA-MM-DD","to","from"?,"unit"?} | {"action":"update_leads","leads","stage"?,"sdr"?,"closer"?} | {"action":"cancel_avatar_tasks","leads"}. "leads" é {"refs":["nome, telefone ou código"]} ou um filtro {"funnel"?,"unit"?,"stage"?,"created_last_days"?}. Para mandar mensagem a muitos leads use avatar_task com filtro (máximo 200, o F5 espaça os envios).', { actions: { type: 'array', items: { type: 'object' }, description: 'Até 10 ações' } }, ['actions']),
  def('list_changes', 'Alterações feitas pelo Fiore nos últimos 7 dias nesta conta.'),
  def('request_undo', 'Pede para desfazer uma alteração do Fiore. O F5 mostra o que se perde e só desfaz com a confirmação da pessoa.', { change_id: str('id de list_changes; vazio = a mais recente') }),
  def('site_catalog', 'Fiore Construtor de páginas: perguntas para entrevistar, negócios, formulários, modelos, seções, elementos e operações. Chame antes de criar ou mexer numa página.'),
  def('list_pages', 'Páginas do site da conta (rascunhos e publicadas).'),
  def('get_page', 'Estrutura atual de uma página, com os ids de cada item e as fotos que faltam.', { page_id: str('page_id de list_pages') }, ['page_id']),
  def('create_page', 'Cria uma página vazia em rascunho e passa a construção para você. A pessoa vê ao vivo em Site e páginas.', { venue: str('Nome ou id do negócio'), name: str('Nome da página'), path: str('Caminho no endereço (opcional)'), model: str('id de um modelo, para herdar cores e fonte (opcional)'), primary: str('Cor principal #RRGGBB (opcional)') }, ['name']),
  def('edit_page', 'Monta o rascunho da página, um passo por vez (a tela da pessoa mostra o cursor Fiore fazendo cada um). Mande poucas operações por chamada, de cima para baixo.', { page_id: str('page_id'), operations: { type: 'array', description: 'Operações de site_catalog (add_section, add_container, add_element, update, set_background, set_photo, move, remove, set_page), cada uma com "op".', items: { type: 'object' } } }, ['page_id', 'operations']),
  def('save_photo', 'Guarda em definitivo uma foto que a pessoa mandou, para usar na página.', { media_url: str('url da foto recebida (evento ou list_media)') }, ['media_url']),
  def('check_page', 'Confere o que ainda falta na página (fotos, formulário, descrição).', { page_id: str('page_id') }, ['page_id']),
  def('finish_page', 'Conclui a construção e devolve a página à pessoa para revisar (continua rascunho).', { page_id: str('page_id') }, ['page_id']),
  def('request_publish', 'Pede para publicar. O F5 manda o código de aprovação no WhatsApp da pessoa; você não publica.', { page_id: str('page_id') }, ['page_id']),
  def('list_agents', 'Avatares de IA da conta escolhida com disponibilidade (livre ou conversando).'),
  def('connect_agent', 'Passa a conversa para um agente: a partir daqui a pessoa fala DIRETO com ele neste mesmo WhatsApp (o sistema faz a ponte, você não repassa nada) até ela escrever /sair ou ficar sem responder. Use quando ela pedir para falar com o agente. Depois de connected:true não envie mais nada. Se ele estiver em atendimento de funil, devolve can_interrupt=true: pergunte à pessoa antes e use force=true.', { agent_id: str('agent_id de list_agents'), force: { type: 'boolean', description: 'true só depois de a pessoa confirmar que o agente deve parar o atendimento atual de funil. Nunca funciona se ele estiver com outro membro da equipe.' }, message: str('Opcional: pergunta ou pedido que a pessoa já fez, para o agente receber logo ao entrar') }, ['agent_id']),
  def('ask_agent', 'Pergunta a um Avatar de IA (ex.: o responsável por um funil) por dados que você não tem, por dentro do sistema, sem conectar a pessoa a ele. Escreva a pergunta completa (período com data e hora, funil, o que precisa). Espera até 40 s pela resposta; se não vier, devolve question_id para get_agent_answer. Monte a resposta à pessoa com o que o agente devolveu e cite que veio dele.', { agent_id: str('agent_id (list_agents)'), question: str('Pergunta completa e objetiva') }, ['agent_id', 'question']),
  def('get_agent_answer', 'Busca a resposta de uma pergunta feita com ask_agent que ainda estava pendente.', { question_id: str('question_id devolvido por ask_agent') }, ['question_id']),
  def('end_connection', 'Encerra a conversa direta ou libera o agente: ele retoma os atendimentos que estavam na fila.'),
  def('list_tasks', 'Tarefas agendadas deste telefone na conta escolhida.'),
  def('create_task', 'Cria uma rotina SUA para este telefone (ex.: relatório todo dia). Tarefa para um avatar de IA ou qualquer mudança no sistema é por propose_actions ou propose_changes.', {
    title: str('Nome da tarefa'), instructions: str('Descrição exata do que entregar'), time: str('Horário HH:MM (Brasília)'),
    weekdays: { type: 'array', items: { type: 'number' }, description: 'Dias da semana 0-6 (domingo=0); vazio = todos' }, once: { type: 'boolean', description: 'Só uma vez' },
  }, ['title', 'instructions', 'time']),
  def('list_records', 'Registros (resumos) de conversas anteriores com este telefone na conta escolhida. Consulte quando precisar de contexto.', { limit: num('Quantos (padrão 5, máximo 20)') }),
  def('finish', 'Fecha a conversa: salva o resumo do que aconteceu (registro) e chama o próximo da fila. Chame sempre ao terminar, com um resumo curto.', { summary: str('Resumo do que foi pedido e respondido (até 2000 caracteres). Sem dados sensíveis desnecessários.') }),
];

const FINANCE_DATASETS = new Set(Object.entries(DATASETS).filter(([, d]) => d.finance).map(([k]) => k));
const VERIFY_URL = `${(process.env.PUBLIC_APP_URL || 'https://sistemaf5.com.br').replace(/\/$/, '')}/?tab=assistente`;

/** Plano e situação da conta, conferidos a cada ferramenta. */
async function planBlock(masterId: string): Promise<string | null> {
  const [{ data: ent }, { data: locked }] = await Promise.all([db().rpc('f5_entitlements', { p_master: masterId }), db().rpc('f5_account_locked', { p_master: masterId })]);
  if ((ent as any)?.modules?.assistente === false) return 'O plano desta conta não inclui o Fiore.';
  return locked ? String(locked) : null;
}

/** Executa uma ferramenta: o telefone vem do token de sessão, a conta da escolha gravada (nunca de parâmetro). */
async function runTool(session: Session, name: string, args: any): Promise<unknown> {
  const fn = FIORE_TOOLS[name];
  if (!fn) throw new FioreError('Ferramenta desconhecida.');
  // número removido ou desativado perde o acesso na hora, mesmo com token ainda válido
  if (!(await accountsOf(session.p)).length) throw new FioreError('Este número não tem mais acesso ao Fiore.');
  const acct = await selectedAccount(session.p);
  if (!NO_ACCOUNT.has(name) && !acct) throw new FioreError('Nenhuma conta escolhida. Use list_accounts e select_account.');

  const audit = async (outcome: 'ok' | 'blocked' | 'error') => {
    if (!acct) return;
    const { data: sess } = await db().from('fiore_sessions').select('reply_channel').eq('phone', session.p).maybeSingle();
    const { error } = await db().from('fiore_audit').insert({ master_id: acct.master_id, contact_id: acct.contact_id, phone: session.p, tool: name, detail: auditDetail(args), channel: sess?.reply_channel || null, outcome });
    if (error) console.error('[fiore] registro de uso', error.message);
  };
  const refuse = async (message: string): Promise<never> => { await audit('blocked'); throw new FioreError(message); };

  if (acct && !NO_ACCOUNT.has(name)) {
    const blocked = await planBlock(acct.master_id);
    if (blocked) await refuse(blocked);
  }
  const verified = isVerified(acct?.verified_until);
  if (acct && !verified && isSensitive(name, args, FINANCE_DATASETS)) {
    await refuse(`Informação protegida: a pessoa precisa confirmar a identidade (vale ${VERIFY_DAYS} dias). Ofereça enviar um código para o e-mail dela (send_identity_code) e confira com confirm_identity. Se preferir a senha, o link é ${VERIFY_URL}`);
  }

  const venueIds = acct ? await venueScopeOf(acct.master_id, acct.collaborator_id) : null;
  try {
    const out = await fn({ phone: session.p, masterId: acct?.master_id || '', contactId: acct?.contact_id || '', venueIds }, args);
    await audit('ok');
    return name === 'team_day_report' && !verified ? redactReport(out) : out;
  } catch (e) {
    await audit('error');
    throw e;
  }
}

/* ───────────── Administração (telas) ───────────── */

async function userClient(token: string) {
  return createClient(SUPABASE_URL, ANON_KEY, { auth: { persistSession: false, autoRefreshToken: false }, global: { headers: { Authorization: `Bearer ${token}` } } });
}

/** Cargos que podem ser vinculados a um número do Fiore (acesso de direção/gerência). */
const LINKABLE_ROLES = ['master', 'diretor', 'diretoria', 'gerencia'];
const realEmail = (v: unknown) => { const e = String(v || '').trim().toLowerCase(); return e.includes('@') && !e.endsWith('.local'); };
const isLinkable = (r: any) => LINKABLE_ROLES.includes(String(r?.role)) || (Array.isArray(r?.permissions) && r.permissions.some((p: unknown) => String(p).startsWith('jobrole:diretoria:')));

/**
 * Quem chama: pessoa ativa da equipe (não agente).
 * isMaster = só o Master configura o acesso ao Fiore. contactIds = números vinculados a esta pessoa (dão acesso à aba Assistente).
 */
async function resolveMember(token: string): Promise<{ id: string; masterId: string; isMaster: boolean; contactIds: string[] } | null> {
  const { data: auth } = await db().auth.getUser(token);
  const user = auth?.user;
  if (!user) return null;
  const email = (user.email || '').trim().toLowerCase();
  const { data: rows } = await db().from('collaborators').select('id, role, master_id, active, is_agent')
    .or(`id.eq.${user.id}${email ? `,email.eq.${email}` : ''}`).limit(100);
  const space = await activeMasterId(token);
  const me = (rows || []).find((r: any) => !r.is_agent && r.active !== false && (r.master_id || r.id) === space);
  if (!me) return null;
  const masterId = me.master_id || me.id;
  if (!isUuid(masterId)) return null;
  const isMaster = String(me.role) === 'master' && masterId === me.id;
  const { data: linked } = await db().from('fiore_contacts').select('id').eq('master_id', masterId).eq('collaborator_id', me.id);
  return { id: me.id, masterId, isMaster, contactIds: (linked || []).map((c: any) => c.id as string) };
}

async function isPlatformAdmin(token: string): Promise<boolean> {
  const { data, error } = await (await userClient(token)).rpc('f5_platform_can', { p_area: 'product' });
  return !error && data === true;
}

const cleanPhone = (v: unknown) => normalizeNumber(String(v || '')).replace(/@.*$/, '');

async function currentKey() {
  const { data } = await db().from('fiore_api_keys').select('key_prefix, created_at, last_used_at').is('revoked_at', null).order('created_at', { ascending: false }).limit(1).maybeSingle();
  return data || null;
}

/**
 * Fim do cadastro (onboarding): o Fiore se apresenta uma única vez. Só quando o plano inclui o Fiore.
 * O Master ganha o número cadastrado sozinho (telefone da ficha); os demais só se o Master já os vinculou.
 */
async function introduceAfterOnboarding(me: { id: string; masterId: string; isMaster: boolean }): Promise<boolean> {
  const st = await settings();
  if (!st?.enabled) return false;
  const [{ data: ent }, { data: locked }, { data: person }] = await Promise.all([
    db().rpc('f5_entitlements', { p_master: me.masterId }),
    db().rpc('f5_account_locked', { p_master: me.masterId }),
    db().from('collaborators').select('name, phone, tour_seen_at').eq('id', me.id).maybeSingle(),
  ]);
  const modules = (ent as any)?.modules;
  if (modules?.assistente === false || locked || !person?.tour_seen_at) return false;

  const { data: linked } = await db().from('fiore_contacts').select('id, phone, welcomed_at').eq('master_id', me.masterId).eq('collaborator_id', me.id).eq('active', true).limit(1).maybeSingle();
  let contact = linked;
  if (!contact && me.isMaster) {
    const phone = cleanPhone(person.phone);
    if (phone.length < 10) return false;
    // número já cadastrado nesta conta (de outra pessoa ou desativado) não é tocado
    const { data: row } = await db().from('fiore_contacts').insert({
      master_id: me.masterId, phone, name: String(person.name || 'Responsável').slice(0, 120), created_by: me.id, collaborator_id: me.id,
      level: modules?.fiore_construtor === true ? 'construtor' : 'analista',
    }).select('id, phone, welcomed_at').single();
    contact = row;
  }
  if (!contact || contact.welcomed_at) return false;
  // marca antes de enfileirar: duas chamadas juntas não geram duas apresentações
  const { data: won } = await db().from('fiore_contacts').update({ welcomed_at: new Date().toISOString() }).eq('id', contact.id).eq('master_id', me.masterId).is('welcomed_at', null).select('id');
  if (!won?.length) return false;
  await db().from('fiore_queue').insert({ master_id: me.masterId, contact_id: contact.id, phone: contact.phone, kind: 'welcome', payload: {} });
  await pumpFiore().catch(e => console.error('[fiore] apresentação', e?.message));
  return true;
}

async function adminOp(req: VercelRequest, res: VercelResponse, token: string) {
  const body = (typeof req.body === 'string' ? JSON.parse(req.body || '{}') : req.body) || {};
  const op = String(body.op || '');

  // Operações da plataforma (só admin da plataforma)
  if (op.startsWith('platform_') || op.startsWith('instance_')) {
    if (!(await isPlatformAdmin(token))) return send(res, 404, { error: 'Not found' });
    if (op === 'platform_alert_requests') {
      const { data } = await db().from('fiore_alert_requests').select('id, request, created_at').order('created_at', { ascending: false }).limit(100);
      return send(res, 200, { requests: data || [] });
    }
    if (op === 'platform_get') {
      const s = await settings();
      const { data: instances } = await db().from('fiore_instances').select('id, name, phone, status, created_at').order('created_at');
      const { count: queued } = await db().from('fiore_queue').select('id', { count: 'exact', head: true }).eq('status', 'queued');
      const { count: active } = await db().from('fiore_queue').select('id', { count: 'exact', head: true }).eq('status', 'active');
      return send(res, 200, {
        enabled: !!s?.enabled, webhook_url: s?.webhook_url || null, has_secret: !!s?.webhook_secret_ciphertext,
        unknown_reply: s?.unknown_reply || '', queue_notice: s?.queue_notice || '', max_concurrent: s?.max_concurrent || 1,
        instances: instances || [], queue: { queued: queued || 0, active: active || 0 },
        key: await currentKey(), mcp_url: FIORE_MCP_URL,
      });
    }
    // Fila do Fiore: só identificação e tempos, nunca o conteúdo das mensagens (Central de Gestão não lê conteúdo de clientes)
    if (op === 'platform_queue') {
      const { data: rows } = await db().from('fiore_queue').select('id, master_id, contact_id, instance_id, phone, kind, payload, status, attempts, error, first_message_at, started_at, finished_at')
        .order('first_message_at', { ascending: false }).limit(60);
      const list = rows || [];
      const contactIds = Array.from(new Set(list.map((r: any) => r.contact_id).filter(Boolean)));
      const instIds = Array.from(new Set(list.map((r: any) => r.instance_id).filter(Boolean)));
      const masterIds = Array.from(new Set(list.map((r: any) => r.master_id).filter(Boolean)));
      const [{ data: cs }, { data: is }, { data: ms }, { data: ss }] = await Promise.all([
        contactIds.length ? db().from('fiore_contacts').select('id, name').in('id', contactIds) : Promise.resolve({ data: [] as any[] }),
        instIds.length ? db().from('fiore_instances').select('id, name').in('id', instIds) : Promise.resolve({ data: [] as any[] }),
        masterIds.length ? db().from('collaborators').select('id, name').in('id', masterIds) : Promise.resolve({ data: [] as any[] }),
        db().from('fiore_sessions').select('phone, selected_contact_id').in('phone', Array.from(new Set(list.map((r: any) => r.phone)))),
      ]);
      const pending = list.filter((r: any) => r.status === 'queued' || r.status === 'active').sort((a: any, b: any) => +new Date(a.first_message_at) - +new Date(b.first_message_at));
      const items = list.map((r: any) => ({
        id: r.id, kind: r.kind, status: r.status, attempts: r.attempts, error: r.error,
        person: (cs || []).find((c: any) => c.id === r.contact_id)?.name || 'Aguardando escolher a conta',
        account: (ms || []).find((m: any) => m.id === r.master_id)?.name || null,
        number: (is || []).find((i: any) => i.id === r.instance_id)?.name || null,
        phone_tail: String(r.phone || '').slice(-4),
        messages: Array.isArray(r.payload?.messages) ? r.payload.messages.length : null,
        position: r.status === 'queued' ? pending.findIndex((x: any) => x.id === r.id) + 1 : null,
        first_message_at: r.first_message_at, started_at: r.started_at, finished_at: r.finished_at,
      }));
      void ss;
      return send(res, 200, { items });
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
    // Chave de liberação do Fiore (f5_fk_): só o hash fica no banco, a chave em claro aparece uma única vez
    if (op === 'platform_key_create') {
      const raw = `f5_fk_${randomBytes(32).toString('base64url')}`;
      await db().from('fiore_api_keys').update({ revoked_at: new Date().toISOString() }).is('revoked_at', null);
      const { error } = await db().from('fiore_api_keys').insert({ key_prefix: raw.slice(0, 12), key_hash: hashKey(raw) });
      if (error) return send(res, 500, { error: 'Não consegui gerar a chave.' });
      return send(res, 200, { ok: true, key: raw, mcp_url: FIORE_MCP_URL });
    }
    if (op === 'platform_test') {
      const s = await settings();
      if (!s?.webhook_url || !s.webhook_secret_ciphertext) return send(res, 400, { error: 'Salve a URL e gere o segredo antes de testar.' });
      const r = await attempt(hookOf(s, ''), 'ping', { source: 'fiore', message: 'Teste de conexão do Fiore.' });
      return send(res, 200, { ok: r.ok, status: r.status, error: r.error || null });
    }
    // Números do Fiore (instâncias próprias da F5; nunca origens de clientes)
    if (op === 'instance_create') {
      const name = String(body.name || '').replace(/[^A-Za-z0-9_-]/g, '_').slice(0, 40);
      if (!name) return send(res, 400, { error: 'Dê um nome ao número.' });
      if (!UAZAPI_URL || !UAZAPI_ADMIN_TOKEN) return send(res, 500, { error: 'UAZAPI_SERVER_URL ou UAZAPI_ADMIN_TOKEN não configurados.' });
      const r = await fetch(`${UAZAPI_URL}/instance/create`, { signal: AbortSignal.timeout(30_000), method: 'POST', headers: { 'Content-Type': 'application/json', admintoken: UAZAPI_ADMIN_TOKEN }, body: JSON.stringify({ name: `fiore_${name}` }) });
      const d: any = await r.json().catch(() => ({}));
      const token = String(d.token || d.instance?.token || d.key || '').trim();
      if (!r.ok || !token) return send(res, 502, { error: d.message || d.error || 'A UAZAPI não criou a instância.' });
      const hookUrl = `${PUBLIC_URL}/api/whatsapp-webhook${WEBHOOK_SECRET ? `?k=${encodeURIComponent(WEBHOOK_SECRET)}` : ''}`;
      await fetch(`${UAZAPI_URL}/webhook`, { signal: AbortSignal.timeout(30_000),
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
        await fetch(`${UAZAPI_URL}/instance/disconnect`, { signal: AbortSignal.timeout(30_000), method: 'POST', headers: { token } }).catch(() => null);
        if (UAZAPI_ADMIN_TOKEN) await fetch(`${UAZAPI_URL}/instance`, { signal: AbortSignal.timeout(30_000), method: 'DELETE', headers: { token } }).catch(() => null);
        await db().from('fiore_instances').delete().eq('id', inst.id);
        return send(res, 200, { ok: true });
      }
      const r = op === 'instance_connect'
        ? await fetch(`${UAZAPI_URL}/instance/connect`, { signal: AbortSignal.timeout(30_000), method: 'POST', headers: { 'Content-Type': 'application/json', token }, body: '{}' })
        : await fetch(`${UAZAPI_URL}/instance/status`, { signal: AbortSignal.timeout(30_000), headers: { token } });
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
  const linkedOnly = !me.isMaster; // usuário vinculado: só os próprios números e tarefas
  if (op === 'access_me') return send(res, 200, { master: me.isMaster, allowed: me.isMaster || me.contactIds.length > 0 });
  if (!me.isMaster && !me.contactIds.length) return send(res, 403, { error: 'Sem permissão.' });
  const masterOnly = () => (me.isMaster ? null : send(res, 403, { error: 'Só o Master configura o acesso ao Fiore.' }));
  const builderInPlan = async () => ((await db().rpc('f5_entitlements', { p_master: me.masterId })).data as any)?.modules?.fiore_construtor === true;

  if (op === 'onboarding_done') return send(res, 200, { introduced: await introduceAfterOnboarding(me) });

  // Histórico do construtor (só o Master): ver o que mudou e voltar
  if (op.startsWith('history_')) {
    const denied = masterOnly();
    if (denied !== null) return denied;
    try {
      if (op === 'history_list') return send(res, 200, { changes: await listHistory(me.masterId) });
      if (!isUuid(body.id) || !(await listHistory(me.masterId)).some((c: any) => c.id === body.id && !c.undone_at)) return send(res, 404, { error: 'Alteração não encontrada ou já desfeita.' });
      const { data: change } = await db().from('fiore_changes').select('*').eq('id', body.id).eq('master_id', me.masterId).single();
      if (op === 'history_preview') return send(res, 200, { warnings: await undoWarnings(me.masterId, change) });
      if (op === 'history_undo') {
        const { data: who } = await db().from('collaborators').select('name').eq('id', me.id).maybeSingle();
        await undoChange(me.masterId, body.id, who?.name || 'Master');
        return send(res, 200, { ok: true });
      }
    } catch (e) {
      if (e instanceof BuilderError) return send(res, 409, { error: e.message });
      throw e;
    }
  }

  // Confirmação de identidade: quem está logado prova a senha de novo. Cada um confirma o próprio número;
  // número sem usuário vinculado só o Master confirma.
  if (op === 'identity_confirm' || op === 'identity_revoke') {
    if (!isUuid(body.id)) return send(res, 400, { error: 'Contato inválido.' });
    const { data: contact } = await db().from('fiore_contacts').select('id, collaborator_id, active').eq('id', body.id).eq('master_id', me.masterId).maybeSingle();
    if (!contact) return send(res, 404, { error: 'Contato não encontrado.' });
    const own = contact.collaborator_id === me.id;
    if (op === 'identity_revoke') {
      if (!me.isMaster && !own) return send(res, 403, { error: 'Sem permissão.' });
      const { error } = await db().from('fiore_contacts').update({ verified_until: null, verified_by: null }).eq('id', contact.id).eq('master_id', me.masterId);
      return error ? send(res, 500, { error: 'Não consegui salvar.' }) : send(res, 200, { ok: true });
    }
    if (!contact.active || !(own || (me.isMaster && !contact.collaborator_id))) return send(res, 403, { error: 'Só a própria pessoa confirma este número.' });
    const password = String(body.password || '');
    const { data: auth } = await db().auth.getUser(token);
    if (!password || !auth?.user?.email) return send(res, 400, { error: 'Informe a sua senha.' });
    const probe = createClient(SUPABASE_URL, ANON_KEY, { auth: { persistSession: false, autoRefreshToken: false } });
    const captchaToken = typeof body.captcha === 'string' ? body.captcha : undefined;
    const { data: signed, error: signErr } = await probe.auth.signInWithPassword({ email: auth.user.email, password, options: { captchaToken } });
    if (signErr || signed.user?.id !== auth.user.id) return send(res, 401, { error: 'Senha incorreta ou verificação recusada.' });
    await probe.auth.signOut({ scope: 'local' }).catch(() => {});
    const until = new Date(Date.now() + VERIFY_DAYS * 86_400_000).toISOString();
    const { error } = await db().from('fiore_contacts').update({ verified_until: until, verified_by: me.id }).eq('id', contact.id).eq('master_id', me.masterId);
    return error ? send(res, 500, { error: 'Não consegui salvar.' }) : send(res, 200, { ok: true, verified_until: until });
  }

  // Chat da tela: a mensagem entra na mesma fila do WhatsApp e a resposta do Fiore volta para a tela
  if (op === 'web_send' || op === 'web_poll') {
    // O plano vale aqui no servidor: Fiore desligado ou conta em somente leitura não conversa
    const [{ data: ent }, { data: locked }] = await Promise.all([db().rpc('f5_entitlements', { p_master: me.masterId }), db().rpc('f5_account_locked', { p_master: me.masterId })]);
    if ((ent as any)?.modules?.assistente === false) return send(res, 403, { error: 'O plano desta conta não inclui o Fiore.' });
    if (locked) return send(res, 403, { error: String(locked) });
    const contactId = me.contactIds[0];
    if (!contactId) return send(res, 403, { error: 'Vincule o seu número ao Fiore em Configurações para conversar por aqui.' });
    const { data: contact } = await db().from('fiore_contacts').select('id, phone, master_id, active').eq('id', contactId).eq('master_id', me.masterId).maybeSingle();
    if (!contact || !contact.active) return send(res, 403, { error: 'Seu acesso ao Fiore está desativado.' });
    const phone = String(contact.phone);
    if (op === 'web_poll') {
      const after = typeof body.after === 'string' && !Number.isNaN(Date.parse(body.after)) ? body.after : new Date(Date.now() - 6 * 3600_000).toISOString();
      const { data: msgs } = await db().from('fiore_web_messages').select('id, role, text, created_at').eq('contact_id', contact.id).eq('master_id', me.masterId).gt('created_at', after).order('created_at').limit(50);
      const { data: waiting } = await db().from('fiore_queue').select('id, status').eq('phone', phone).in('status', ['queued', 'active']).limit(1);
      return send(res, 200, { messages: msgs || [], busy: !!waiting?.length });
    }
    const photo = typeof body.photo === 'string' ? body.photo : '';
    if (photo && !(photo.includes(`/sites/${me.masterId}/`) && /^https:\/\//.test(photo) && !photo.includes('..'))) return send(res, 400, { error: 'Foto inválida.' });
    const text = [String(body.text || '').trim().slice(0, 2000), photo ? `[foto] ${photo}` : ''].filter(Boolean).join('\n');
    if (!text) return send(res, 400, { error: 'Escreva uma mensagem.' });
    const st = await settings();
    if (!st?.enabled) return send(res, 503, { error: 'O Fiore está desligado no momento.' });
    const now = new Date().toISOString();
    await db().from('fiore_web_messages').delete().eq('contact_id', contact.id).lt('created_at', new Date(Date.now() - 24 * 3600_000).toISOString());
    const { data: saved, error: saveErr } = await db().from('fiore_web_messages').insert({ master_id: me.masterId, contact_id: contact.id, role: 'user', text }).select('id, role, text, created_at').single();
    if (saveErr) return send(res, 500, { error: 'Não consegui enviar a mensagem.' });
    await db().from('fiore_sessions').upsert({ phone, master_id: me.masterId, contact_id: contact.id, selected_contact_id: contact.id, selected_at: now, last_message_at: now, status: 'waiting_agent', reply_channel: 'web', web_at: now }, { onConflict: 'phone' });
    // foto do painel já está na pasta das páginas: o agente usa a url direto, sem save_photo
    const message = { id: null, text, push_name: null, received_at: now, media_url: photo || null, media_type: photo ? 'image' : null, channel: 'web' };
    if (!(await deliverFollowUp(phone, message).catch(() => false))) {
      const { data: waiting } = await db().from('fiore_queue').select('id, payload').eq('phone', phone).eq('kind', 'message').eq('status', 'queued').maybeSingle();
      if (waiting) {
        const list = Array.isArray(waiting.payload?.messages) ? waiting.payload.messages : [];
        await db().from('fiore_queue').update({ payload: { messages: [...list, message].slice(-20) } }).eq('id', waiting.id);
      } else {
        const { error } = await db().from('fiore_queue').insert({ master_id: me.masterId, contact_id: contact.id, instance_id: null, phone, kind: 'message', payload: { messages: [message] } });
        if (error) return send(res, 500, { error: 'Não consegui colocar na fila do Fiore.' });
      }
      await pumpFiore();
    }
    return send(res, 200, { message: saved });
  }

  if (op === 'contacts_list') {
    let q = db().from('fiore_contacts').select('id, name, phone, active, collaborator_id, level, verified_until, created_at').eq('master_id', me.masterId).order('created_at', { ascending: false });
    if (linkedOnly) q = q.in('id', me.contactIds);
    const { data } = await q;
    const s = await settings();
    return send(res, 200, { contacts: data || [], enabled: !!s?.enabled, builder_available: await builderInPlan() });
  }
  if (op === 'team_list') {
    const denied = masterOnly(); if (denied) return denied;
    const { data: team } = await db().from('collaborators').select('id, name, role, phone, email, permissions, is_agent, active').eq('master_id', me.masterId).eq('active', true).limit(500);
    const { data: self } = await db().from('collaborators').select('id, name, role, phone').eq('id', me.masterId).maybeSingle();
    // sem e-mail de verdade não há como confirmar a identidade, então não pode ser vinculado
    const others = (team || []).filter((c: any) => !c.is_agent && isLinkable(c) && c.id !== me.masterId && realEmail(c.email)).map((c: any) => ({ id: c.id, name: c.name, role: c.role, phone: c.phone || null, self: false }));
    // o próprio Master pode se vincular a qualquer número (inclusive um diferente do que está no cadastro dele)
    return send(res, 200, { team: [...(self ? [{ id: self.id, name: self.name, role: self.role, phone: self.phone || null, self: true }] : []), ...others] });
  }
  // vínculo obrigatório: só diretor/gerente com e-mail (ou o Master) da própria conta
  const LINK_ERROR = 'Escolha um usuário da sua conta (Master, diretor ou gerente) com e-mail cadastrado.';
  const checkLink = async (id: unknown): Promise<string | 'invalid'> => {
    if (!isUuid(id)) return 'invalid';
    if (id === me.masterId) return me.masterId; // o próprio Master
    const { data: c } = await db().from('collaborators').select('id, role, email, permissions, is_agent, active').eq('id', id).eq('master_id', me.masterId).maybeSingle();
    return c && !c.is_agent && c.active !== false && isLinkable(c) && realEmail(c.email) ? c.id : 'invalid';
  };
  if (op === 'contact_add') {
    const denied = masterOnly(); if (denied) return denied;
    const phone = cleanPhone(body.phone);
    const name = String(body.name || '').trim().slice(0, 120);
    if (!name || phone.length < 10) return send(res, 400, { error: 'Informe nome e telefone com DDD.' });
    const link = await checkLink(body.collaborator_id);
    if (link === 'invalid') return send(res, 400, { error: LINK_ERROR });
    const { data: linkedUser } = await db().from('collaborators').select('tour_seen_at').eq('id', link).maybeSingle();
    const waitsOnboarding = !!linkedUser && !linkedUser.tour_seen_at;
    const { data: row, error } = await db().from('fiore_contacts').insert({ master_id: me.masterId, phone, name, created_by: me.id, collaborator_id: link, welcomed_at: waitsOnboarding ? null : new Date().toISOString() }).select('id').single();
    if (error) return send(res, error.code === '23505' ? 409 : 500, { error: error.code === '23505' ? 'Este telefone já está cadastrado.' : 'Não consegui salvar.' });
    // boas-vindas: acontece uma única vez (no cadastro do número, ou quando a pessoa vinculada terminar o cadastro dela)
    if (!waitsOnboarding) {
      await db().from('fiore_queue').insert({ master_id: me.masterId, contact_id: row.id, phone, kind: 'welcome', payload: {} });
      await pumpFiore().catch(e => console.error('[fiore] boas-vindas', e?.message));
    }
    return send(res, 200, { ok: true });
  }
  if (op === 'contact_update' || op === 'contact_remove') {
    const denied = masterOnly(); if (denied) return denied;
    if (!isUuid(body.id)) return send(res, 400, { error: 'Contato inválido.' });
    if (op === 'contact_remove') {
      const { error } = await db().from('fiore_contacts').delete().eq('id', body.id).eq('master_id', me.masterId);
      return error ? send(res, 500, { error: 'Não consegui salvar.' }) : send(res, 200, { ok: true });
    }
    const patch: Record<string, unknown> = {};
    if ('active' in body) patch.active = !!body.active;
    if ('level' in body) {
      if (body.level !== 'analista' && body.level !== 'construtor') return send(res, 400, { error: 'Nível inválido.' });
      if (body.level === 'construtor' && !(await builderInPlan())) return send(res, 403, { error: 'O plano desta conta não inclui o Fiore Construtor.' });
      patch.level = body.level;
    }
    if ('collaborator_id' in body) {
      const link = await checkLink(body.collaborator_id);
      if (link === 'invalid') return send(res, 400, { error: LINK_ERROR });
      patch.collaborator_id = link;
    }
    // desativar ou trocar o usuário derruba a confirmação
    if (patch.active === false || 'collaborator_id' in patch) Object.assign(patch, { verified_until: null, verified_by: null });
    const { error } = await db().from('fiore_contacts').update(patch).eq('id', body.id).eq('master_id', me.masterId);
    return error ? send(res, 500, { error: 'Não consegui salvar.' }) : send(res, 200, { ok: true });
  }
  if (op === 'tasks_list') {
    let q = db().from('fiore_tasks').select('id, contact_id, title, instructions, run_time, weekdays, once, active, created_via, next_run_at, last_run_at, last_error')
      .eq('master_id', me.masterId).order('created_at', { ascending: false }).limit(500);
    if (linkedOnly) q = q.in('contact_id', me.contactIds);
    const { data } = await q;
    return send(res, 200, { tasks: data || [] });
  }
  if (op === 'records_list') {
    if (!isUuid(body.contact_id) || !(me.isMaster || me.contactIds.includes(body.contact_id))) return send(res, 404, { error: 'Número não encontrado.' });
    const { data } = await db().from('fiore_records').select('id, summary, ended_at, duration_minutes').eq('master_id', me.masterId).eq('contact_id', body.contact_id).order('ended_at', { ascending: false }).limit(50);
    return send(res, 200, { records: data || [] });
  }
  const mayUse = (contactId: string) => me.isMaster || me.contactIds.includes(contactId);
  if (op === 'task_add') {
    if (!isUuid(body.contact_id) || !mayUse(body.contact_id)) return send(res, 400, { error: 'Escolha o número.' });
    const { data: c } = await db().from('fiore_contacts').select('id').eq('id', body.contact_id).eq('master_id', me.masterId).maybeSingle();
    if (!c) return send(res, 400, { error: 'Número não encontrado.' });
    await insertTask(me.masterId, c.id, body, 'tela');
    return send(res, 200, { ok: true });
  }
  if (op === 'task_update' || op === 'task_remove') {
    if (!isUuid(body.id)) return send(res, 400, { error: 'Tarefa inválida.' });
    const { data: cur } = await db().from('fiore_tasks').select('contact_id, run_time, weekdays').eq('id', body.id).eq('master_id', me.masterId).maybeSingle();
    if (!cur || !mayUse(cur.contact_id)) return send(res, 404, { error: 'Tarefa não encontrada.' });
    if (op === 'task_remove') {
      const { error } = await db().from('fiore_tasks').delete().eq('id', body.id).eq('master_id', me.masterId);
      return error ? send(res, 500, { error: 'Não consegui salvar.' }) : send(res, 200, { ok: true });
    }
    const patch: Record<string, unknown> = {};
    if ('active' in body) patch.active = !!body.active;
    if (body.active) patch.next_run_at = nextRun(cur.run_time, cur.weekdays || []);
    const { error } = await db().from('fiore_tasks').update(patch).eq('id', body.id).eq('master_id', me.masterId);
    return error ? send(res, 500, { error: 'Não consegui salvar.' }) : send(res, 200, { ok: true });
  }
  if (op === 'alert_types') return send(res, 200, { types: alertCatalog() });
  if (op === 'alerts_list') {
    let q = db().from('fiore_alerts').select('id, contact_id, event_type, name, filters, mode, digest_at, active, created_via, last_sent_at, sent_count, last_error, created_at')
      .eq('master_id', me.masterId).order('created_at', { ascending: false }).limit(500);
    if (linkedOnly) q = q.in('contact_id', me.contactIds);
    const { data } = await q;
    return send(res, 200, { alerts: data || [] });
  }
  if (op === 'alert_add') {
    if (!isUuid(body.contact_id) || !mayUse(body.contact_id)) return send(res, 400, { error: 'Escolha o número.' });
    const { data: c } = await db().from('fiore_contacts').select('id, collaborator_id').eq('id', body.contact_id).eq('master_id', me.masterId).maybeSingle();
    if (!c) return send(res, 400, { error: 'Número não encontrado.' });
    try {
      const scope = await venueScopeOf(me.masterId, c.collaborator_id);
      await addAlert(me.masterId, scope, { contact_id: c.id, event_type: String(body.event_type || ''), name: body.name, filters: body.filters, mode: body.mode, digest_at: body.digest_at, created_via: 'tela' });
      return send(res, 200, { ok: true });
    } catch (e) {
      if (e instanceof AlertError || e instanceof FioreError) return send(res, 400, { error: e.message });
      throw e;
    }
  }
  if (op === 'alert_update' || op === 'alert_remove') {
    if (!isUuid(body.id)) return send(res, 400, { error: 'Aviso inválido.' });
    const { data: cur } = await db().from('fiore_alerts').select('contact_id').eq('id', body.id).eq('master_id', me.masterId).maybeSingle();
    if (!cur || !mayUse(cur.contact_id)) return send(res, 404, { error: 'Aviso não encontrado.' });
    const { error } = op === 'alert_remove'
      ? await db().from('fiore_alerts').delete().eq('id', body.id).eq('master_id', me.masterId)
      : await db().from('fiore_alerts').update({ active: !!body.active }).eq('id', body.id).eq('master_id', me.masterId);
    return error ? send(res, 500, { error: 'Não consegui salvar.' }) : send(res, 200, { ok: true });
  }
  return send(res, 400, { error: 'Operação inválida.' });
}

/* ───────────── Rota /api/fiore ───────────── */

const PROTOCOL_VERSIONS = ['2025-06-18', '2025-03-26', '2024-11-05'];
const rpcError = (id: unknown, code: number, message: string) => ({ jsonrpc: '2.0', id: id ?? null, error: { code, message } });
const hashKey = (raw: string) => createHash('sha256').update(raw, 'utf8').digest('hex');

async function resolveFioreKey(raw: string): Promise<boolean> {
  if (!/^f5_fk_[A-Za-z0-9_-]{20,}$/.test(raw)) return false;
  const { data } = await db().from('fiore_api_keys').select('id, revoked_at').eq('key_hash', hashKey(raw)).maybeSingle();
  if (!data || data.revoked_at) return false;
  void db().from('fiore_api_keys').update({ last_used_at: new Date().toISOString() }).eq('id', data.id);
  return true;
}

async function handleMcpMessage(msg: any): Promise<unknown | null> {
  if (!msg || msg.jsonrpc !== '2.0' || typeof msg.method !== 'string') return rpcError(msg?.id, -32600, 'Requisição inválida');
  if (msg.id === undefined || msg.id === null) return null;
  const id = msg.id;
  switch (msg.method) {
    case 'initialize': {
      const asked = String(msg.params?.protocolVersion || '');
      return {
        jsonrpc: '2.0', id,
        result: {
          protocolVersion: PROTOCOL_VERSIONS.includes(asked) ? asked : PROTOCOL_VERSIONS[0],
          capabilities: { tools: { listChanged: false } },
          serverInfo: { name: 'f5-fiore', version: '1.0.0' },
          instructions: 'Você é o Fiore, assistente do F5 System no WhatsApp. Toda ferramenta pede o "session" recebido no evento. Se a pessoa tiver mais de uma conta, pergunte qual e chame select_account.',
        },
      };
    }
    case 'ping': return { jsonrpc: '2.0', id, result: {} };
    case 'tools/list': return { jsonrpc: '2.0', id, result: { tools: FIORE_TOOL_DEFS } };
    case 'tools/call': {
      const name = String(msg.params?.name || '');
      const args = (msg.params?.arguments && typeof msg.params.arguments === 'object') ? msg.params.arguments : {};
      const fail = (text: string) => ({ jsonrpc: '2.0', id, result: { isError: true, content: [{ type: 'text', text }] } });
      const session = readSessionToken(String(args.session || ''));
      if (!session) return fail('Sessão inválida ou expirada. Use o session_token do evento mais recente.');
      try {
        const out = await runTool(session, name, args);
        return { jsonrpc: '2.0', id, result: { content: [{ type: 'text', text: JSON.stringify(out) }] } };
      } catch (err) {
        if (err instanceof FioreError) return fail(err.message);
        console.error('[fiore] tool', name, err instanceof Error ? err.message : err);
        return fail('Erro interno ao executar a ferramenta.');
      }
    }
    default: return rpcError(id, -32601, `Método não suportado: ${msg.method}`);
  }
}

export default async function handler(req: VercelRequest, res: VercelResponse) {
  try {
    if (req.method !== 'POST') return send(res, 405, { error: 'Use POST.' });
    const header = String(req.headers.authorization || '');
    const token = header.startsWith('Bearer ') ? header.slice(7).trim() : '';
    if (!token) return send(res, 401, { error: 'Não autorizado.' });
    const action = String(Array.isArray(req.query.action) ? req.query.action[0] : req.query.action || '');

    if (action === 'admin') return await adminOp(req, res, token);

    if (action === 'mcp') {
      if (!(await resolveFioreKey(token))) return send(res, 401, rpcError(null, -32001, 'Chave do Fiore inválida ou revogada.'));
      const st = await settings();
      if (!st?.enabled) return send(res, 403, rpcError(null, -32002, 'Fiore desligado.'));
      let body: any = req.body;
      if (typeof body === 'string') { try { body = JSON.parse(body); } catch { return send(res, 400, rpcError(null, -32700, 'JSON inválido')); } }
      if (Array.isArray(body)) {
        const out = (await Promise.all(body.slice(0, 20).map(handleMcpMessage))).filter(Boolean);
        return out.length ? send(res, 200, out) : send(res, 202, undefined);
      }
      const out = await handleMcpMessage(body);
      return out ? send(res, 200, out) : send(res, 202, undefined);
    }
    return send(res, 404, { error: 'Not found' });
  } catch (err) {
    console.error('[api/fiore]', err instanceof Error ? err.message : err);
    return send(res, 500, { error: 'Falha interna.' });
  }
}
