import type { VercelRequest, VercelResponse } from '@vercel/node';
import { createClient } from '@supabase/supabase-js';
import { randomUUID } from 'node:crypto';
import { callShareOf, callScopeAllows, callServes, callFunnelOf, isCallShared, type CallFunnel } from '../../src/utils/callSharing.js';

/**
 * /api/calls?action=... — ligações de voz pelo F5 (Orkesio). Tudo escopado pelo Master de quem chama.
 * Ações (exigem a sessão do F5 em Authorization: Bearer):
 * - call-token { sourceId }  → token curto que só abre a ligação daquele número (o token da instância nunca vai ao navegador).
 * - call-plan { leadId?, phone }  → escolhe a linha (número da conversa, depois global livre) e reserva; sem linha livre entra na fila.
 * - call-queue-claim / call-queue-cancel / call-queue-mine  → fila de espera.
 * - call-incoming / call-answered / call-heartbeat / call-end  → ciclo da ligação (idempotente).
 * - call-recording-upload / call-recording-url  → gravação em bucket privado.
 * - call-settings-get / call-settings-set  → retenção e aviso (só gestão).
 * Não toca em mensagens: recebimento e envio seguem pelos caminhos de sempre.
 */

const SUPABASE_URL = process.env.VITE_SUPABASE_URL || '';
const ANON_KEY = process.env.VITE_SUPABASE_ANON_KEY || '';
const SERVICE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY || '';
const SERVER_URL = String(process.env.UAZAPI_SERVER_URL || process.env.VITE_UAZAPI_SERVER_URL || '').trim().replace(/\/$/, '');
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const TOKEN_RE = /^[A-Za-z0-9_-]{8,128}$/;
const INBOX_RE = /^[A-Za-z0-9_-]{4,80}$/;
const MANAGER_ROLES = new Set(['master', 'dev', 'admin', 'diretor', 'diretoria', 'gerencia']);

const send = (res: VercelResponse, status: number, payload: unknown) => {
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json');
  res.setHeader('Cache-Control', 'no-store');
  res.end(JSON.stringify(payload));
};

const body = (req: VercelRequest): Record<string, unknown> => {
  const b = req.body as unknown;
  if (!b) return {};
  if (typeof b === 'string') { try { return JSON.parse(b); } catch { return {}; } }
  return b as Record<string, unknown>;
};

/** Colaborador logado e seu Master, validados pelo próprio banco (mesmas funções do RLS). */
export async function callerOf(req: VercelRequest) {
  const header = String(req.headers.authorization || '');
  const token = header.startsWith('Bearer ') ? header.slice(7).trim() : '';
  if (!token) return null;
  const db = createClient(SUPABASE_URL, ANON_KEY, { auth: { persistSession: false, autoRefreshToken: false }, global: { headers: { Authorization: `Bearer ${token}` } } });
  const [{ data: me }, { data: master }] = await Promise.all([db.rpc('f5_current_collaborator_id'), db.rpc('f5_current_master_id')]);
  if (!me || !master) return null;
  const svc = createClient(SUPABASE_URL, SERVICE_KEY, { auth: { persistSession: false, autoRefreshToken: false } });
  const { data: row } = await svc.from('collaborators').select('role, is_dev, permissions, active').eq('id', String(me)).maybeSingle();
  const role = String(row?.role || '').toLowerCase();
  const perms: string[] = Array.isArray(row?.permissions) ? (row!.permissions as unknown[]).map(String) : [];
  // O que o plano libera vale aqui no servidor (esconder o botão no navegador não basta): módulo desligado ou conta em somente leitura = sem ligação
  const [{ data: ent }, { data: locked }] = await Promise.all([svc.rpc('f5_entitlements', { p_master: String(master) }), svc.rpc('f5_account_locked', { p_master: String(master) })]);
  const planAllows = (ent as any)?.modules?.ligacoes !== false && !locked;
  return {
    me: String(me), masterId: String(master), svc,
    active: row?.active !== false,
    isManager: Boolean(row?.is_dev) || MANAGER_ROLES.has(role) || perms.some(p => p === 'sector:gerencia' || p === 'sector:diretoria' || p === 'dept:diretoria' || p.startsWith('jobrole:diretoria:')),
    /** Qualquer pessoa ativa da conta pode ligar (quem liga para cada lead é decidido pelo acesso ao funil: mayCallLead); módulo desligado ou conta em somente leitura = ninguém. */
    canCall: planAllows,
  };
}
type Caller = NonNullable<Awaited<ReturnType<typeof callerOf>>>;

const sourceToken = (s: any): string => {
  const cfg = s?.configuration || {};
  return String(s?.whatsapp_instance_id || cfg.token || cfg.instanceToken || cfg.instanceKey || '').trim();
};

/** Origem de WhatsApp do próprio Master (pelo master_id da origem ou pela unidade dela). */
async function ownSource(who: Caller, sourceId: string) {
  const { data: s } = await who.svc.from('sources').select('id, master_id, venue_id, whatsapp_instance_id, configuration, type').eq('id', sourceId).maybeSingle();
  if (!s || s.type !== 'whatsapp_api') return null;
  if (s.master_id) return String(s.master_id) === who.masterId ? s : null;
  const { data: v } = await who.svc.from('venues').select('master_id').eq('id', String(s.venue_id)).maybeSingle();
  return v && String(v.master_id) === who.masterId ? s : null;
}

/** O id da instância (o "inboxid" das rotas novas) vem de /access/me e fica guardado na configuração da origem. */
async function inboxIdOf(who: Caller, source: any, token: string, fresh = false): Promise<string | null> {
  const saved = String(source?.configuration?.inbox_id || '');
  if (!fresh && INBOX_RE.test(saved)) return saved;
  const r = await fetch(`${SERVER_URL}/access/me`, { signal: AbortSignal.timeout(20_000), headers: { token } }).catch(() => null);
  const j: any = r && r.ok ? await r.json().catch(() => null) : null;
  const id = String(j?.inbox_id || j?.inboxes?.[0]?.inbox_id || '');
  if (!INBOX_RE.test(id)) return null;
  await who.svc.from('sources').update({ configuration: { ...(source.configuration || {}), inbox_id: id } }).eq('id', source.id);
  return id;
}


/**
 * Pede a linha de ligação do número. O id guardado fica velho quando o número é reconectado no servidor
 * ("Este token não abre a inbox"): na recusa, busca o id atual e tenta mais uma vez.
 */
async function openLine(who: Caller, source: any, token: string, ttl: number) {
  const ask = async (inboxId: string) => {
    const r = await fetch(`${SERVER_URL}/calls/token`, { signal: AbortSignal.timeout(20_000), method: 'POST', headers: { 'Content-Type': 'application/json', token, inboxid: inboxId }, body: JSON.stringify({ ttl_seconds: ttl }) }).catch(() => null);
    const j: any = r ? await r.json().catch(() => ({})) : {};
    return { inboxId, r, j, ok: Boolean(r && r.ok && j?.url) };
  };
  const saved = await inboxIdOf(who, source, token);
  if (!saved) return null;
  const first = await ask(saved);
  if (first.ok || !first.r || first.r.status === 429) return first;
  const current = await inboxIdOf(who, source, token, true);
  return current && current !== saved ? ask(current) : first;
}

const BUCKET = 'call-recordings';
const STALE_MS = 75_000;
const LIVE = ['ringing', 'active'];
const digits = (v: unknown) => String(v || '').replace(/\D/g, '');
const phoneKey = (v: unknown) => { const d = digits(v); return d.length > 11 && d.startsWith('55') ? d.slice(2) : d; };

/** Números (origens WhatsApp) do Master de quem chama. */
async function masterSources(who: Caller) {
  const { data: vs } = await who.svc.from('venues').select('id, name').eq('master_id', who.masterId);
  const venueNames = new Map((vs || []).map((v: any) => [String(v.id), String(v.name || '')]));
  const venueIds = (vs || []).map((v: any) => String(v.id));
  const cols = 'id, master_id, venue_id, funnel_id, name, status, whatsapp_instance_id, configuration, type, calls_enabled';
  const [a, b] = await Promise.all([
    who.svc.from('sources').select(cols).eq('type', 'whatsapp_api').eq('master_id', who.masterId),
    venueIds.length ? who.svc.from('sources').select(cols).eq('type', 'whatsapp_api').is('master_id', null).in('venue_id', venueIds) : Promise.resolve({ data: [] as any[] }),
  ]);
  const seen = new Set<string>();
  return [...(a.data || []), ...((b as any).data || [])].filter((s: any) => {
    if (seen.has(s.id)) return false; seen.add(s.id);
    return s.status !== 'inactive' && s.calls_enabled !== false && TOKEN_RE.test(sourceToken(s));
  }).map((s: any) => ({ ...s, venueName: venueNames.get(String(s.venue_id)) || '' }));
}

/** Solta linhas presas (sem sinal do navegador) e itens vencidos da fila. */
async function sweep(who: Caller) {
  const now = new Date().toISOString();
  const cutoff = new Date(Date.now() - STALE_MS).toISOString();
  await who.svc.from('lead_calls').update({ status: 'failed', ended_at: now, end_reason: 'sem_sinal' })
    .eq('master_id', who.masterId).in('status', LIVE).lt('heartbeat_at', cutoff);
  await who.svc.from('call_queue').update({ status: 'expired' })
    .eq('master_id', who.masterId).in('status', ['waiting', 'ready']).lt('expires_at', now);
}

/** Reserva a linha: o índice único do banco só deixa uma ligação ativa por número. */
async function reserve(who: Caller, source: any, lead: any, phone: string, viaPool: boolean) {
  const { data, error } = await who.svc.from('lead_calls').insert({
    id: randomUUID(), master_id: who.masterId, venue_id: source.venue_id, source_id: source.id,
    lead_id: lead?.id || null, contact_id: lead?.contact_id || null, collaborator_id: who.me,
    direction: 'out', phone, status: 'ringing', via_pool: viaPool,
  }).select('id').single();
  if (error) { if ((error as any).code === '23505') return null; throw error; }
  return data as { id: string };
}

async function liveByName(who: Caller, sourceIds: string[]) {
  if (!sourceIds.length) return [];
  const { data } = await who.svc.from('lead_calls').select('source_id, collaborator_id, lead_id, started_at, answered_at')
    .eq('master_id', who.masterId).in('source_id', sourceIds).in('status', LIVE);
  const ids = Array.from(new Set((data || []).map((r: any) => r.collaborator_id).filter(Boolean)));
  const names = new Map<string, string>();
  if (ids.length) {
    const { data: cs } = await who.svc.from('collaborators').select('id, name').in('id', ids);
    (cs || []).forEach((c: any) => names.set(String(c.id), String(c.name || '')));
  }
  return (data || []).map((r: any) => ({ sourceId: r.source_id, name: names.get(String(r.collaborator_id)) || 'Alguém', startedAt: r.answered_at || r.started_at }));
}

/** Funis da conta no formato da regra de alcance dos números. */
async function funnelsById(who: Caller, ids: unknown[]) {
  const list = Array.from(new Set(ids.map(v => String(v || '')).filter(v => UUID_RE.test(v))));
  const out = new Map<string, CallFunnel>();
  if (!list.length) return out;
  const { data } = await who.svc.from('commercial_funnels').select('id, is_post_sale').eq('master_id', who.masterId).in('id', list);
  (data || []).forEach((f: any) => out.set(String(f.id), callFunnelOf(f)!));
  return out;
}

/** Escolha da linha: a da conversa (a que o chat usa), depois a do lead, depois as globais que ligaram há mais tempo. */
async function pickLine(who: Caller, lead: any, usePool = true, preferredId?: string) {
  const sources = await masterSources(who);
  const funnel = lead ? (await funnelsById(who, [lead.funnel_id])).get(String(lead.funnel_id)) || null : null;
  const chosen = (preferredId && sources.find((s: any) => s.id === preferredId && (!lead || callScopeAllows(s.configuration, funnel))))
    || (lead ? (sources.find((s: any) => s.id === lead.source_id) || sources.find((s: any) => lead.funnel_id && String(s.funnel_id) === String(lead.funnel_id))) : null);
  // Número compartilhado só entra para o contato de um negócio marcado nele (ligação avulsa, sem contato: qualquer compartilhado)
  const serves = (s: any) => (lead ? callServes(s.configuration, lead.venue_id, funnel) : isCallShared(s.configuration));
  const pref = chosen;
  const pool = usePool ? sources.filter((s: any) => serves(s) && s.id !== pref?.id) : [];
  const { data: recent } = await who.svc.from('lead_calls').select('source_id, started_at').eq('master_id', who.masterId)
    .in('source_id', pool.map((s: any) => s.id).concat(pref ? [pref.id] : [])).order('started_at', { ascending: false }).limit(300);
  const last = new Map<string, string>();
  (recent || []).forEach((r: any) => { if (!last.has(r.source_id)) last.set(r.source_id, r.started_at); });
  pool.sort((a: any, b: any) => (last.get(a.id) || '').localeCompare(last.get(b.id) || ''));
  return { pref: pref || null, pool, ordered: [...(pref ? [pref] : []), ...pool] };
}

async function leadOf(who: Caller, id: unknown) {
  if (!id || !UUID_RE.test(String(id))) return null;
  const { data } = await who.svc.from('leads').select('id, master_id, venue_id, funnel_id, source_id, contact_id, sdr_id, closer_id').eq('id', String(id)).maybeSingle();
  return data && (!data.master_id || String(data.master_id) === who.masterId) ? data : null;
}

/** Regra: liga para o lead quem tem acesso ao funil dele (funil sem lista de pessoas = toda a equipe), quem responde por ele (SDR/Closer) e a gestão. */
async function mayCallLead(who: Caller, lead: { sdr_id?: unknown; closer_id?: unknown; funnel_id?: unknown } | null): Promise<boolean> {
  if (!lead || who.isManager) return true;
  if (String(lead.sdr_id || '') === who.me || String(lead.closer_id || '') === who.me) return true;
  if (!lead.funnel_id) return false;
  const { data: f } = await who.svc.from('commercial_funnels').select('allowed_collaborator_ids, master_id').eq('id', String(lead.funnel_id)).maybeSingle();
  if (!f || (f.master_id && String(f.master_id) !== who.masterId)) return false;
  const allowed: string[] = Array.isArray(f.allowed_collaborator_ids) ? f.allowed_collaborator_ids.map(String) : [];
  return allowed.length === 0 || allowed.includes(who.me);
}

async function queuePosition(who: Caller, row: any) {
  const { count } = await who.svc.from('call_queue').select('id', { count: 'exact', head: true })
    .eq('master_id', who.masterId).eq('status', 'waiting').lte('created_at', row.created_at);
  return count || 1;
}

/** Linha liberou: chama o primeiro da fila que pode usá-la. */
async function promoteQueue(who: Caller, freedSource: any) {
  const { data: items } = await who.svc.from('call_queue').select('id, lead_id, preferred_source_id, use_pool')
    .eq('master_id', who.masterId).eq('status', 'waiting').order('created_at', { ascending: true }).limit(50);
  const leadIds = Array.from(new Set((items || []).map((i: any) => i.lead_id).filter(Boolean)));
  const venueByLead = new Map<string, string>();
  const funnelByLead = new Map<string, string>();
  let funnels = new Map<string, CallFunnel>();
  if (leadIds.length && isCallShared(freedSource?.configuration)) {
    const { data: ls } = await who.svc.from('leads').select('id, venue_id, funnel_id').eq('master_id', who.masterId).in('id', leadIds);
    (ls || []).forEach((l: any) => { venueByLead.set(String(l.id), String(l.venue_id || '')); funnelByLead.set(String(l.id), String(l.funnel_id || '')); });
    funnels = await funnelsById(who, Array.from(funnelByLead.values()));
  }
  const serves = (i: any) => (i.lead_id ? callServes(freedSource?.configuration, venueByLead.get(String(i.lead_id)), funnels.get(funnelByLead.get(String(i.lead_id)) || '')) : isCallShared(freedSource?.configuration));
  const next = (items || []).find((i: any) => i.preferred_source_id === freedSource.id || (i.use_pool && serves(i)));
  if (!next) return;
  await who.svc.from('call_queue').update({ status: 'ready', chosen_source_id: freedSource.id, ready_at: new Date().toISOString(), expires_at: new Date(Date.now() + 10 * 60_000).toISOString() })
    .eq('id', next.id).eq('status', 'waiting');
}

async function ownCall(who: Caller, callId: string, own = true) {
  if (!UUID_RE.test(callId)) return null;
  const { data } = await who.svc.from('lead_calls').select('*').eq('id', callId).eq('master_id', who.masterId).maybeSingle();
  if (!data) return null;
  if (own && !who.isManager && data.collaborator_id && data.collaborator_id !== who.me) return null;
  return data as any;
}

/** Cartão da ligação na conversa. */
async function writeActivity(who: Caller, call: any, upd: { status: string; duration: number; hasRecording: boolean }, sourceName: string) {
  if (!call.lead_id) return;
  const { data: me } = await who.svc.from('collaborators').select('name, avatar_url').eq('id', call.collaborator_id || who.me).maybeSingle();
  const out = call.direction === 'out';
  const title = upd.status === 'ended' ? (out ? 'Ligação realizada' : 'Ligação recebida') : upd.status === 'failed' ? 'Não foi possível ligar' : upd.status === 'rejected' ? (out ? 'Ligação cancelada' : 'Ligação recusada') : (out ? 'Ligação não atendida' : 'Ligação perdida');
  await who.svc.from('lead_activities').insert({
    id: randomUUID(), lead_id: call.lead_id, master_id: who.masterId, type: 'note', title,
    text: title, author_name: me?.name || 'Equipe', author_id: call.collaborator_id || who.me, author_avatar_url: me?.avatar_url || null,
    timestamp: new Date().toISOString(),
    metadata: { via: 'call', inChat: true, call: { id: call.id, direction: call.direction, status: upd.status, durationSeconds: upd.duration, viaPool: !!call.via_pool, sourceName, hasRecording: upd.hasRecording } },
  });
}


/** Ligação conta como mensagem: sobe o lead em "recentes" e marca quem agiu por último (igual a uma mensagem enviada). */
async function touchLead(who: Caller, call: any, status: string, duration: number) {
  if (!call.lead_id || status === 'failed') return;
  const out = call.direction === 'out';
  const mm = `${String(Math.floor(duration / 60)).padStart(2, '0')}:${String(duration % 60).padStart(2, '0')}`;
  const text = status === 'ended' ? `${out ? 'Ligação realizada' : 'Ligação recebida'} (${mm})` : status === 'rejected' ? (out ? 'Ligação cancelada' : 'Ligação recusada') : out ? 'Ligação não atendida' : 'Ligação perdida';
  const iso = new Date().toISOString();
  // ligação perdida do cliente não é resposta nossa: segue como última do cliente, sem mexer nas não lidas
  const fromUs = status === 'ended' || out;
  await who.svc.from('leads').update({
    last_interaction_at: iso, last_message_at: iso, last_message_direction: fromUs ? 'outgoing' : 'incoming', last_message_text: text, updated_at: iso,
    ...(fromUs ? { unread_count: 0 } : {}),
  }).eq('id', call.lead_id).eq('master_id', who.masterId);
}


/** Quem deve saber de uma ligação perdida: donos do lead (conforme a etapa) ou, sem dono, a equipe do funil do número. */
async function notifyMissed(who: Caller, call: any, src: any) {
  if (call.direction !== 'in') return;
  let lead: any = null;
  if (call.lead_id) { const { data } = await who.svc.from('leads').select('id, name, funnel_id, stage, sdr_id, closer_id').eq('id', call.lead_id).maybeSingle(); lead = data; }
  const funnelId = lead?.funnel_id || src?.funnel_id || null;
  let funnel: any = null;
  if (funnelId) { const { data } = await who.svc.from('commercial_funnels').select('stages, team_member_ids, assigned_sdr_ids, closer_ids').eq('id', funnelId).maybeSingle(); funnel = data; }
  const resp = (Array.isArray(funnel?.stages) ? funnel.stages.find((x: any) => x.id === lead?.stage) : null)?.responsibility || 'both';
  const ids = new Set<string>();
  if (lead && resp !== 'closer' && lead.sdr_id) ids.add(String(lead.sdr_id));
  if (lead && resp !== 'sdr' && lead.closer_id) ids.add(String(lead.closer_id));
  if (!ids.size && funnel) {
    const arr = (v: unknown) => (Array.isArray(v) ? v.map(String) : []);
    [...arr(funnel.team_member_ids), ...arr(funnel.assigned_sdr_ids), ...arr(funnel.closer_ids)].forEach(i => ids.add(i));
  }
  // número só de ligação não tem funil: avisa a equipe dos negócios marcados nele
  if (!ids.size && src?.configuration?.role === 'calls') {
    const share = callShareOf(src.configuration);
    if (share === 'all' || share.length) {
      const q = who.svc.from('commercial_funnels').select('id, is_post_sale, team_member_ids, assigned_sdr_ids, closer_ids').eq('master_id', who.masterId);
      const { data: fs } = await (share === 'all' ? q : q.in('venue_id', share));
      (fs || []).filter((f: any) => callScopeAllows(src.configuration, callFunnelOf(f))).forEach((f: any) => [f.team_member_ids, f.assigned_sdr_ids, f.closer_ids].forEach(v => Array.isArray(v) && v.forEach((i: unknown) => ids.add(String(i)))));
    }
  }
  if (!ids.size) return;
  const { data: people } = await who.svc.from('collaborators').select('id, active').in('id', Array.from(ids));
  const rows = (people || []).filter((p: any) => p.active !== false).map((p: any) => ({
    master_id: who.masterId, venue_id: call.venue_id || null, recipient_id: p.id, type: 'message',
    title: 'Ligação perdida', body: `${lead?.name || call.phone || 'Número desconhecido'} ligou para ${src?.name || 'o número da empresa'} e não foi atendido.`,
    entity_type: lead ? 'lead' : null, entity_id: lead?.id || null, payload: { callId: call.id, kind: 'missed_call' }, dedupe_key: `missed-call:${call.id}`,
  }));
  if (rows.length) await who.svc.from('notifications').upsert(rows, { onConflict: 'recipient_id,dedupe_key', ignoreDuplicates: true });
}

/** Limpeza por prazo: só nos Masters que escolheram apagar; o registro fica, só o áudio sai. */
export async function purgeExpiredRecordings() {
  if (!SUPABASE_URL || !SERVICE_KEY) return { removed: 0 };
  const svc = createClient(SUPABASE_URL, SERVICE_KEY, { auth: { persistSession: false, autoRefreshToken: false } });
  const { data: cfgs } = await svc.from('call_settings').select('master_id, retention_days').not('retention_days', 'is', null);
  let removed = 0;
  for (const c of cfgs || []) {
    const cutoff = new Date(Date.now() - Number(c.retention_days) * 86_400_000).toISOString();
    const { data: old } = await svc.from('lead_calls').select('id, recording_path').eq('master_id', c.master_id)
      .not('recording_path', 'is', null).lt('started_at', cutoff).limit(200);
    const paths = (old || []).map((r: any) => String(r.recording_path)).filter((p: string) => p.startsWith(`${c.master_id}/`));
    if (!paths.length) continue;
    await svc.storage.from(BUCKET).remove(paths);
    await svc.from('lead_calls').update({ recording_path: null }).eq('master_id', c.master_id).in('id', (old || []).map((r: any) => r.id));
    removed += paths.length;
  }
  return { removed };
}

async function settingsOf(who: Caller) {
  const { data } = await who.svc.from('call_settings').select('retention_days, beep').eq('master_id', who.masterId).maybeSingle();
  return { retentionDays: data?.retention_days ?? null, beep: data?.beep === true };
}

async function handleMore(who: Caller, action: string, b: Record<string, unknown>, req: VercelRequest, res: VercelResponse): Promise<boolean> {
  if (action === 'call-settings-get') { send(res, 200, await settingsOf(who)); return true; }
  if (action === 'call-settings-set') {
    if (!who.isManager) { send(res, 403, { error: 'Só a gestão altera isso.' }); return true; }
    const days = b.retentionDays === null || b.retentionDays === '' || b.retentionDays === undefined ? null : Math.floor(Number(b.retentionDays));
    if (days !== null && (!Number.isFinite(days) || days < 1 || days > 3650)) { send(res, 400, { error: 'Prazo inválido.' }); return true; }
    await who.svc.from('call_settings').upsert({ master_id: who.masterId, retention_days: days, beep: b.beep === true, updated_at: new Date().toISOString() });
    send(res, 200, { ok: true }); return true;
  }

  // Tudo abaixo exige a permissão de ligar
  if (!who.canCall) { send(res, 403, { error: 'Você não tem permissão para ligar.' }); return true; }

  if (action === 'call-check') {
    // Diagnóstico de um número: o servidor de WhatsApp aceita abrir a linha de ligação dele?
    const sourceId = String(b.sourceId || '');
    if (!UUID_RE.test(sourceId)) { send(res, 400, { error: 'Número inválido.' }); return true; }
    const source = await ownSource(who, sourceId);
    if (!source) { send(res, 404, { error: 'Número não encontrado.' }); return true; }
    const token = sourceToken(source);
    if (!TOKEN_RE.test(token)) { send(res, 200, { ok: false, message: 'Número sem conexão configurada.' }); return true; }
    const line = await openLine(who, source, token, 30);
    if (!line) { send(res, 200, { ok: false, message: 'O servidor de WhatsApp não reconheceu este número (desconectado?).' }); return true; }
    const { r, j } = line;
    send(res, 200, { ok: Boolean(r && r.ok && j?.url), status: r?.status || 0, message: String(j?.message || j?.error || '').slice(0, 200) });
    return true;
  }

  if (action === 'call-refresh') {
    // Número reconectado ganha outro id no servidor: busca o atual e guarda (um número ou todos os da conta)
    const one = String(b.sourceId || '');
    if (one && !UUID_RE.test(one)) { send(res, 400, { error: 'Número inválido.' }); return true; }
    const list = one ? [await ownSource(who, one)] : await masterSources(who);
    let updated = 0;
    await Promise.all(list.map(async (source: any) => {
      const before = String(source?.configuration?.inbox_id || '');
      const token = sourceToken(source);
      // sem id guardado não há o que envelhecer: ele é buscado na primeira ligação
      if (!before || !TOKEN_RE.test(token)) return;
      const now = await inboxIdOf(who, source, token, true);
      if (now && now !== before) updated += 1;
    }));
    send(res, 200, { updated });
    return true;
  }

  if (action === 'call-lines') {
    await sweep(who);
    const lead = await leadOf(who, b.leadId);
    if (!(await mayCallLead(who, lead))) { send(res, 403, { error: 'Você não tem acesso ao funil deste lead.' }); return true; }
    const { pref, ordered } = await pickLine(who, lead, true, typeof b.preferredSourceId === 'string' ? b.preferredSourceId : undefined);
    const busy = await liveByName(who, ordered.map((s: any) => s.id));
    send(res, 200, { lines: ordered.map((s: any) => ({
      id: s.id, name: s.name, phone: String(s.configuration?.connectedPhone || ''), conversation: s.id === pref?.id, pool: isCallShared(s.configuration), venueName: s.venueName,
      busyBy: busy.find((x: any) => x.sourceId === s.id)?.name || null, busySince: busy.find((x: any) => x.sourceId === s.id)?.startedAt || null,
    })) });
    return true;
  }

  if (action === 'call-plan') {
    await sweep(who);
    const phone = digits(b.phone);
    if (phone.length < 10) { send(res, 400, { error: 'Telefone inválido.' }); return true; }
    if (b.leadId && !(await leadOf(who, b.leadId))) { send(res, 404, { error: 'Lead não encontrado.' }); return true; }
    const lead = await leadOf(who, b.leadId);
    if (!(await mayCallLead(who, lead))) { send(res, 403, { error: 'Você não tem acesso ao funil deste lead.' }); return true; }
    const { pref, pool, ordered } = await pickLine(who, lead, true, typeof b.preferredSourceId === 'string' ? b.preferredSourceId : undefined);
    // escolha manual de um número: só ele (ou a fila dele)
    let candidates = ordered;
    if (b.sourceId) {
      const forced = ordered.find((s: any) => s.id === String(b.sourceId));
      if (!forced) { send(res, 404, { error: 'Número não disponível para ligar.' }); return true; }
      candidates = [forced];
    }
    // quem já está em ligação não abre outra (nem entra na fila atrás de si mesmo)
    const { data: own } = await who.svc.from('lead_calls').select('id').eq('master_id', who.masterId).eq('collaborator_id', who.me).in('status', LIVE).limit(1).maybeSingle();
    if (own) { send(res, 409, { error: 'Você já está em uma ligação.' }); return true; }
    // quem já está na fila não entra de novo
    const { data: mine } = await who.svc.from('call_queue').select('id, created_at, status').eq('master_id', who.masterId).eq('collaborator_id', who.me).in('status', ['waiting', 'ready']).maybeSingle();
    if (!candidates.length) { send(res, 409, { error: 'Nenhum número disponível para ligar. Peça à gestão para compartilhar um número com este negócio, em Configurações > Ligações.' }); return true; }
    for (const src of candidates) {
      const row = await reserve(who, src, lead, phone, src.id !== pref?.id);
      if (row) {
        if (mine) await who.svc.from('call_queue').update({ status: 'started' }).eq('id', mine.id);
        send(res, 200, { queued: false, callId: row.id, sourceId: src.id, sourceName: src.name, viaPool: src.id !== pref?.id, settings: await settingsOf(who) });
        return true;
      }
    }
    const busy = await liveByName(who, candidates.map((s: any) => s.id));
    let q = mine;
    if (!q) {
      const forcedId = b.sourceId ? String(b.sourceId) : null;
      const { data } = await who.svc.from('call_queue').insert({ master_id: who.masterId, collaborator_id: who.me, lead_id: lead?.id || null, phone, preferred_source_id: forcedId || pref?.id || null, use_pool: !forcedId && pool.length > 0 })
        .select('id, created_at, status').single();
      q = data;
    }
    send(res, 200, { queued: true, queueId: q!.id, position: await queuePosition(who, q), busy });
    return true;
  }

  if (action === 'call-queue-mine') {
    await sweep(who);
    const { data: q } = await who.svc.from('call_queue').select('id, lead_id, phone, preferred_source_id, status, chosen_source_id, created_at').eq('master_id', who.masterId).eq('collaborator_id', who.me).in('status', ['waiting', 'ready']).maybeSingle();
    if (!q) { send(res, 200, { item: null }); return true; }
    const queued = await leadOf(who, q.lead_id);
    const { pref, ordered } = await pickLine(who, queued ? { ...queued, source_id: q.preferred_source_id } : null);
    const busy = await liveByName(who, ordered.map((s: any) => s.id));
    send(res, 200, { item: { ...q, position: await queuePosition(who, q), busy, prefId: pref?.id || null } });
    return true;
  }

  if (action === 'call-queue-cancel') {
    await who.svc.from('call_queue').update({ status: 'cancelled' }).eq('master_id', who.masterId).eq('collaborator_id', who.me).in('status', ['waiting', 'ready']);
    send(res, 200, { ok: true }); return true;
  }

  if (action === 'call-queue-claim') {
    await sweep(who);
    const { data: q } = await who.svc.from('call_queue').select('*').eq('master_id', who.masterId).eq('collaborator_id', who.me).eq('status', 'ready').maybeSingle();
    if (!q || !q.chosen_source_id) { send(res, 409, { error: 'Sua vez já passou.' }); return true; }
    const sources = await masterSources(who);
    const src = sources.find((s: any) => s.id === q.chosen_source_id);
    let lead: any = null;
    if (q.lead_id) { const { data } = await who.svc.from('leads').select('id, master_id, venue_id, funnel_id, source_id, contact_id').eq('id', q.lead_id).maybeSingle(); lead = data; }
    const row = src ? await reserve(who, src, lead, q.phone, src.id !== lead?.source_id) : null;
    if (!row) {
      await who.svc.from('call_queue').update({ status: 'waiting', chosen_source_id: null }).eq('id', q.id);
      send(res, 409, { error: 'A linha foi ocupada. Você continua na fila.' }); return true;
    }
    await who.svc.from('call_queue').update({ status: 'started' }).eq('id', q.id);
    send(res, 200, { queued: false, callId: row.id, sourceId: src.id, sourceName: src.name, phone: q.phone, leadId: q.lead_id, viaPool: src.id !== lead?.source_id, settings: await settingsOf(who) });
    return true;
  }

  if (action === 'call-origin') {
    // Retorno de ligação: o contato é o da última ligação que saiu deste número para este telefone,
    // mesmo que o número seja de outro negócio e o telefone também tenha ficha nele
    const sourceId = String(b.sourceId || '');
    const tail = digits(b.phone).slice(-8);
    if (!UUID_RE.test(sourceId) || tail.length < 8) { send(res, 200, { origin: null }); return true; }
    const since = new Date(Date.now() - 30 * 86_400_000).toISOString();
    const { data: last } = await who.svc.from('lead_calls').select('lead_id').eq('master_id', who.masterId).eq('source_id', sourceId).eq('direction', 'out')
      .not('lead_id', 'is', null).like('phone', `%${tail}`).gte('started_at', since).order('started_at', { ascending: false }).limit(1).maybeSingle();
    let origin = null;
    if (last?.lead_id) {
      const { data: l } = await who.svc.from('leads').select('id, master_id, name, sdr_id, closer_id').eq('id', String(last.lead_id)).maybeSingle();
      if (l && (!l.master_id || String(l.master_id) === who.masterId)) origin = { leadId: l.id, name: l.name || '', sdrId: l.sdr_id || '', closerId: l.closer_id || '' };
    }
    send(res, 200, { origin }); return true;
  }

  if (action === 'call-incoming') {
    const sourceId = String(b.sourceId || '');
    if (!UUID_RE.test(sourceId)) { send(res, 400, { error: 'Número inválido.' }); return true; }
    const sources = await masterSources(who);
    const src = sources.find((s: any) => s.id === sourceId);
    if (!src) { send(res, 404, { error: 'Número não encontrado.' }); return true; }
    const providerId = String(b.providerCallId || '').slice(0, 120);
    if (providerId) {
      const { data: ex } = await who.svc.from('lead_calls').select('id').eq('source_id', sourceId).eq('provider_call_id', providerId).maybeSingle();
      if (ex) { send(res, 200, { callId: ex.id }); return true; }
    }
    await sweep(who);
    const phone = digits(b.phone);
    let lead: any = null;
    if (b.leadId && UUID_RE.test(String(b.leadId))) {
      const { data } = await who.svc.from('leads').select('id, master_id, venue_id, contact_id').eq('id', String(b.leadId)).maybeSingle();
      if (data && (!data.master_id || String(data.master_id) === who.masterId)) lead = data;
    }
    const { data, error } = await who.svc.from('lead_calls').insert({
      id: randomUUID(), master_id: who.masterId, venue_id: src.venue_id, source_id: sourceId, lead_id: lead?.id || null, contact_id: lead?.contact_id || null,
      collaborator_id: null, direction: 'in', phone, status: 'ringing', provider_call_id: providerId || null,
    }).select('id').single();
    if (error) {
      // outro aparelho do time registrou primeiro
      const { data: ex } = await who.svc.from('lead_calls').select('id').eq('source_id', sourceId).in('status', LIVE).maybeSingle();
      send(res, 200, { callId: ex?.id || null }); return true;
    }
    send(res, 200, { callId: data.id }); return true;
  }

  if (action === 'call-answered') {
    const call = await ownCall(who, String(b.callId || ''), false);
    if (!call) { send(res, 404, { error: 'Ligação não encontrada.' }); return true; }
    const patch: Record<string, unknown> = { status: 'active', answered_at: new Date().toISOString(), heartbeat_at: new Date().toISOString() };
    if (b.providerCallId && !call.provider_call_id) patch.provider_call_id = String(b.providerCallId).slice(0, 120);
    // ligação recebida: quem atendeu fica com ela; saída: só quem ligou
    if (call.direction === 'in') patch.collaborator_id = who.me;
    else if (call.collaborator_id !== who.me) { send(res, 403, { error: 'Ligação de outra pessoa.' }); return true; }
    const { data } = await who.svc.from('lead_calls').update(patch).eq('id', call.id).in('status', LIVE).select('id').maybeSingle();
    send(res, 200, { ok: !!data }); return true;
  }

  if (action === 'call-heartbeat') {
    const call = await ownCall(who, String(b.callId || ''));
    if (call) await who.svc.from('lead_calls').update({ heartbeat_at: new Date().toISOString(), ...(b.providerCallId && !call.provider_call_id ? { provider_call_id: String(b.providerCallId).slice(0, 120) } : {}) }).eq('id', call.id).in('status', LIVE);
    send(res, 200, { ok: !!call }); return true;
  }

  if (action === 'call-end') {
    const call = await ownCall(who, String(b.callId || ''), false);
    if (!call) { send(res, 404, { error: 'Ligação não encontrada.' }); return true; }
    if (call.direction === 'out' && call.collaborator_id !== who.me) { send(res, 403, { error: 'Ligação de outra pessoa.' }); return true; }
    const answered = b.answered === true;
    const reason = String(b.reason || '').slice(0, 60);
    // cancelada por quem ligou ou recusada por quem recebeu: "rejected"; o resto sem atender é "missed"
    const status = answered ? 'ended' : reason === 'failed' ? 'failed'
      : ((reason === 'hangup' && call.direction === 'out') || (reason === 'rejected' && call.direction === 'in')) ? 'rejected' : 'missed';
    const duration = answered ? Math.max(0, Math.min(86_400, Math.floor(Number(b.durationSeconds) || 0))) : 0;
    const path = typeof b.recordingPath === 'string' && b.recordingPath.startsWith(`${who.masterId}/`) && b.recordingPath.includes(call.id) ? b.recordingPath : null;
    const { data: done } = await who.svc.from('lead_calls').update({
      status, ended_at: new Date().toISOString(), duration_seconds: duration, end_reason: reason || null,
      ...(path ? { recording_path: path, recording_bytes: Math.max(0, Math.floor(Number(b.recordingBytes) || 0)) } : {}),
      ...(call.direction === 'in' && answered ? { collaborator_id: who.me } : {}),
    }).eq('id', call.id).in('status', LIVE).select('id').maybeSingle();
    if (done) {
      const sources = await masterSources(who);
      const src = sources.find((s: any) => s.id === call.source_id);
      await writeActivity(who, call, { status, duration, hasRecording: !!path }, String(src?.name || ''));
      await touchLead(who, call, status, duration);
      if (status === 'missed') await notifyMissed(who, call, src).catch(() => {});
      if (src) await promoteQueue(who, src);
    }
    send(res, 200, { ok: true }); return true;
  }

  if (action === 'call-recording-upload') {
    const call = await ownCall(who, String(b.callId || ''));
    if (!call) { send(res, 404, { error: 'Ligação não encontrada.' }); return true; }
    const d = new Date();
    const path = `${who.masterId}/${d.getUTCFullYear()}/${String(d.getUTCMonth() + 1).padStart(2, '0')}/${call.id}.webm`;
    const { data, error } = await who.svc.storage.from(BUCKET).createSignedUploadUrl(path, { upsert: true });
    if (error || !data) { send(res, 502, { error: 'Não foi possível preparar o envio da gravação.' }); return true; }
    send(res, 200, { path, signedUrl: data.signedUrl }); return true;
  }

  if (action === 'call-recording-url') {
    const call = await ownCall(who, String(b.callId || ''), false);
    if (!call || !call.recording_path) { send(res, 404, { error: 'Gravação não encontrada.' }); return true; }
    // quem ouve é quem enxerga o lead: a leitura passa pela sessão do próprio usuário (RLS)
    if (call.lead_id) {
      const header = String(req.headers.authorization || '');
      const userDb = createClient(SUPABASE_URL, ANON_KEY, { auth: { persistSession: false, autoRefreshToken: false }, global: { headers: { Authorization: header } } });
      const { data: seen } = await userDb.from('leads').select('id').eq('id', call.lead_id).maybeSingle();
      if (!seen) { send(res, 403, { error: 'Você não tem acesso a este lead.' }); return true; }
    } else if (!who.isManager && call.collaborator_id !== who.me) { send(res, 403, { error: 'Sem acesso.' }); return true; }
    const { data, error } = await who.svc.storage.from(BUCKET).createSignedUrl(call.recording_path, 300);
    if (error || !data) { send(res, 502, { error: 'Gravação indisponível.' }); return true; }
    send(res, 200, { url: data.signedUrl }); return true;
  }
  return false;
}

export default async function handler(req: VercelRequest, res: VercelResponse) {
  if (req.method !== 'POST') return send(res, 405, { error: 'Use POST.' });
  if (!SUPABASE_URL || !ANON_KEY || !SERVICE_KEY || !SERVER_URL) return send(res, 500, { error: 'Servidor sem configuração.' });
  const action = String(req.query.action || '');
  try {
    const who = await callerOf(req);
    if (!who || !who.active) return send(res, 401, { error: 'Sessão inválida.' });
    const b = body(req);

    if (action !== 'call-token' && await handleMore(who, action, b, req, res)) return;

    if (action === 'call-token') {
      if (!who.canCall) return send(res, 403, { error: 'Você não tem permissão para ligar.' });
      const sourceId = String(b.sourceId || '');
      if (!UUID_RE.test(sourceId)) return send(res, 400, { error: 'Número inválido.' });
      const source = await ownSource(who, sourceId);
      if (!source) return send(res, 404, { error: 'Número não encontrado.' });
      const token = sourceToken(source);
      if (!TOKEN_RE.test(token)) return send(res, 409, { error: 'Número sem conexão configurada.' });
      const line = await openLine(who, source, token, 600);
      if (!line) return send(res, 502, { error: 'Não foi possível identificar o número no servidor de WhatsApp.' });
      const { r, j, inboxId } = line;
      if (!r) return send(res, 502, { error: 'Servidor de WhatsApp não respondeu.' });
      if (!r.ok || !j?.url) return send(res, r.status === 429 ? 429 : 502, { error: `Não foi possível abrir a linha de ligação deste número${j?.message ? `: ${String(j.message).slice(0, 160)}` : ' agora'}.` });
      // só a URL curta e o prazo seguem para o navegador
      return send(res, 200, { url: String(j.url), expiresAt: j.expires_at || null, inboxId, server: SERVER_URL });
    }

    return send(res, 404, { error: 'Ação desconhecida.' });
  } catch (err: any) {
    console.error('[api/calls]', err?.message || err);
    return send(res, 500, { error: 'Erro no servidor.' });
  }
}
