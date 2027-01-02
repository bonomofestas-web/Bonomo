import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { createHash, randomUUID } from 'crypto';
import { waitUntil } from '@vercel/functions';
import { assignLead, cardClientIdOf, clientContractsOf, finishTurn, funnelRules, leadRules, handoffLead, leadPackage, pump, HANDOFF_TARGETS, type HandoffKind } from './agent-queue.js';
import { leadMissingForStage, leadMissingToLeave } from '../../src/utils/leadFieldCatalog.js';
import { buildInteractiveRequest, interactiveSummary, parseInteractive, InteractiveError, KIND_NAME, type InteractiveSpec } from '../../src/utils/interactiveMessage.js';
import { adOf, cleanMessageText, leadAdOrigin, mediaOf } from './agent-media.js';
import { openAd } from './agent-ad.js';
import { activeFollowup, audience, campaignContext, CampaignError, followupSent, loadCampaign, saveDraft, SKIP_LABELS } from './followup-engine.js';
import { DEFAULT_CONFIG, mergeConfig, missingToStart } from './followup-rules.js';
import { MediaError, isOurStorageUrl, ourStorageKey, mediaUploadLink, storeAgentMedia, type StoredMedia } from './agent-files.js';

/**
 * Camada de dados dos agentes de IA (MCP). ÚNICO lugar que acessa o banco em nome de um agente.
 *
 * Isolamento (regra suprema): toda leitura/escrita de lead aplica master_id = ctx.masterId E funnel_id ∈ funis do agente.
 * - O funil vem do banco (collaborators.agent_funnel_ids), nunca do agente: nenhuma função aceita funnel/venue/master como parâmetro.
 * - Ids recebidos são sempre revalidados contra esse filtro duplo; fora dele = "não encontrado".
 * - O client service role é privado deste módulo (não é exportado).
 */

const SUPABASE_URL = process.env.VITE_SUPABASE_URL || '';
const SERVICE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY || '';
export const UAZAPI_URL = String(process.env.UAZAPI_SERVER_URL || process.env.VITE_UAZAPI_SERVER_URL || '').trim().replace(/\/$/, '');

let client: SupabaseClient | null = null;
export const db = (): SupabaseClient => {
  if (!SUPABASE_URL || !SERVICE_KEY) throw new Error('Servidor sem configuração do banco.');
  if (!client) client = createClient(SUPABASE_URL, SERVICE_KEY, { auth: { persistSession: false, autoRefreshToken: false } });
  return client;
};

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const isUuid = (v: unknown): v is string => typeof v === 'string' && UUID.test(v);

export class AgentError extends Error {}
const notFound = () => new AgentError('Lead não encontrado no seu funil.');

export const ALL_SCOPES = ['leads:read', 'leads:write', 'activities:write', 'tasks:write', 'whatsapp:read', 'whatsapp:send', 'agenda:write'] as const;
export type Scope = typeof ALL_SCOPES[number];

export interface FunnelStage { id: string; name: string; hint?: string; order?: number; isLoss?: boolean; isWon?: boolean; allowedCollaboratorIds?: string[] }

export interface AgentCtx {
  keyId: string;
  masterId: string;
  agentId: string;
  agentName: string;
  agentAvatar: string;
  mode: 'comercial' | 'pos_venda';
  /** Avatar entregue pela Gestão e ainda não liberado pelo dono: só conversa e onboarding (nenhuma ferramenta de lead). */
  onboarding?: boolean;
  scopes: string[];
  config: { instructions?: string; max_messages_per_hour?: number };
  /** primeiro funil (unidade é a mesma em todos) */
  funnel: AgentFunnel;
  /** todos os funis do agente: mesma conta, unidade e área */
  funnels: AgentFunnel[];
  /** Passagem de bastão: subfunis onde é convidado, e só nos leads listados. */
  guestFunnels: AgentFunnel[];
  guestLeadIds: string[];
}

export interface AgentFunnel { id: string; name: string; venueId: string | null; stages: FunnelStage[]; sendDisabledIds: string[]; parentStages: FunnelStage[]; parentId: string | null; parentSourceIds: string[] }

export const funnelIdsOf = (ctx: AgentCtx) => ctx.funnels.map(f => f.id);
/**
 * Escopo de leads do agente: os funis dele e, na passagem de bastão, só os leads em que é convidado
 * num subfunil (agent_lead_state.guest_funnel_id).
 */
const leadScope = <Q extends { in: (c: string, v: string[]) => Q; or: (f: string) => Q }>(ctx: AgentCtx, q: Q): Q =>
  ctx.guestLeadIds.length === 0
    ? q.in('funnel_id', funnelIdsOf(ctx))
    : q.or(`funnel_id.in.(${funnelIdsOf(ctx).join(',')}),and(funnel_id.in.(${ctx.guestFunnels.map(f => f.id).join(',')}),id.in.(${ctx.guestLeadIds.join(',')}))`);
/** Funil do lead (um dos funis do agente, ou o subfunil em que ele é convidado naquele lead). */
export const funnelOf = (ctx: AgentCtx, lead: { funnel_id?: string | null }): AgentFunnel => {
  const f = ctx.funnels.find(x => x.id === lead.funnel_id) || ctx.guestFunnels.find(x => x.id === lead.funnel_id);
  if (!f) throw notFound();
  return f;
};

export const hashKey = (raw: string) => createHash('sha256').update(raw, 'utf8').digest('hex');

/* ───────────────────────────── Autenticação da chave ───────────────────────────── */

/** Resolve a chave f5_sk_... → contexto do agente. Qualquer inconsistência = null (401 sem detalhes). */
export async function resolveAgentByKey(rawKey: string): Promise<AgentCtx | null> {
  if (!/^f5_sk_[A-Za-z0-9_-]{20,}$/.test(rawKey)) return null;
  const { data: key } = await db()
    .from('collaborator_api_keys')
    .select('id, master_id, collaborator_id, scopes, expires_at, revoked_at, last_used_at')
    .eq('key_hash', hashKey(rawKey))
    .maybeSingle();
  if (!key || key.revoked_at) return null;
  if (key.expires_at && new Date(key.expires_at).getTime() < Date.now()) return null;

  const { data: agent } = await db()
    .from('collaborators')
    .select('id, name, avatar_url, role, master_id, active, is_agent, agent_funnel_ids, agent_config')
    .eq('id', key.collaborator_id)
    .eq('master_id', key.master_id)
    .maybeSingle();
  const wanted: string[] = (Array.isArray(agent?.agent_funnel_ids) ? agent!.agent_funnel_ids : []).filter(isUuid);
  if (!agent || !agent.is_agent || wanted.length === 0) return null;
  let onboarding = false;
  if (agent.active === false) {
    const { data: prep } = await db().from('account_avatars').select('id').eq('master_id', key.master_id).eq('agent_id', agent.id)
      .eq('status', 'configurado').is('released_at', null).maybeSingle();
    if (!prep) return null;
    onboarding = true;
  }
  if (agent.role !== 'comercial' && agent.role !== 'pos_venda') return null;

  const { data: rows } = await db()
    .from('commercial_funnels')
    .select('id, name, venue_id, master_id, is_post_sale, stages, duplicate_rule_config, parent_funnel_id')
    .in('id', wanted)
    .eq('master_id', key.master_id);
  // área do agente precisa bater com o tipo do funil; ordem = a da lista do agente
  const valid = wanted.map(id => (rows || []).find(f => f.id === id)).filter((f): f is NonNullable<typeof f> => !!f && (f.is_post_sale ? 'pos_venda' : 'comercial') === agent.role);
  // e todos da mesma unidade
  const funnelRows = valid.filter(f => String(f.venue_id || '') === String(valid[0]?.venue_id || ''));
  if (funnelRows.length === 0) return null;
  const mode = agent.role as 'comercial' | 'pos_venda';

  if (!key.last_used_at || Date.now() - new Date(key.last_used_at).getTime() > 60_000) {
    await db().from('collaborator_api_keys').update({ last_used_at: new Date().toISOString() }).eq('id', key.id);
  }

  // Subfunis: do subfunil se pode mover para o principal (por isso as etapas dele). O agente só enxerga e opera
  // os funis em que está configurado, e o subfunil só usa número do principal se ligado à mão.
  const { data: guestStates } = await db().from('agent_lead_state').select('lead_id, guest_funnel_id')
    .eq('master_id', key.master_id).eq('agent_id', agent.id).not('guest_funnel_id', 'is', null).limit(300);
  const guestIds = Array.from(new Set((guestStates || []).map((s: any) => s.guest_funnel_id as string))).filter(id => !funnelRows.some(f => f.id === id));
  const { data: guestRows } = guestIds.length
    ? await db().from('commercial_funnels').select('id, name, venue_id, stages, duplicate_rule_config, parent_funnel_id')
        .eq('master_id', key.master_id).eq('venue_id', funnelRows[0].venue_id).in('id', guestIds)
    : { data: [] as any[] };
  const guestLeadIds = (guestStates || []).filter((s: any) => (guestRows || []).some((f: any) => f.id === s.guest_funnel_id)).map((s: any) => s.lead_id as string);

  const parentIds = [...funnelRows, ...(guestRows || [])].map(f => f.parent_funnel_id).filter(Boolean) as string[];
  const { data: parents } = parentIds.length
    ? await db().from('commercial_funnels').select('id, stages').eq('master_id', key.master_id).in('id', parentIds)
    : { data: [] as Array<{ id: string; stages: unknown }> };
  const toStages = (list: unknown) => (Array.isArray(list) ? list : [])
    .filter((x: any) => x && typeof x.id === 'string')
    .map((x: any) => ({ id: x.id, name: String(x.name || x.id), hint: String(x.hints || '').trim(), order: x.order, isLoss: x.isLoss === true, isWon: x.isWon === true, allowedCollaboratorIds: Array.isArray(x.allowedCollaboratorIds) ? x.allowedCollaboratorIds : [] }));
  const toFunnel = (funnel: any): AgentFunnel => ({
    id: funnel.id,
    name: funnel.name,
    venueId: funnel.venue_id || null,
    stages: toStages(funnel.stages),
    parentStages: toStages((parents || []).find(r => r.id === funnel.parent_funnel_id)?.stages),
    parentId: funnel.parent_funnel_id || null,
    parentSourceIds: (funnel.duplicate_rule_config?._parentSourceIds || []) as string[],
    sendDisabledIds: (funnel.duplicate_rule_config?._sendDisabledSourceIds || []) as string[],
  });
  const funnels = funnelRows.map(toFunnel);

  return {
    keyId: key.id,
    masterId: key.master_id,
    agentId: agent.id,
    agentName: agent.name,
    agentAvatar: agent.avatar_url || '',
    mode,
    onboarding,
    scopes: Array.isArray(key.scopes) ? key.scopes : [],
    config: (agent.agent_config && typeof agent.agent_config === 'object') ? agent.agent_config : {},
    funnel: funnels[0],
    funnels,
    guestFunnels: (guestRows || []).map(toFunnel),
    guestLeadIds,
  };
}

export async function audit(ctx: AgentCtx, tool: string, args: unknown, status: 'ok' | 'error' | 'denied', error?: string, leadId?: string) {
  try {
    await db().from('agent_audit_log').insert({
      master_id: ctx.masterId,
      collaborator_id: ctx.agentId,
      api_key_id: ctx.keyId,
      tool,
      args: args ?? null,
      result_status: status,
      error: error ? error.slice(0, 500) : null,
      lead_id: isUuid(leadId) ? leadId : null,
    });
  } catch { /* auditoria nunca derruba a chamada */ }
}

/* ───────────────────────────── Leads do funil ───────────────────────────── */

const LEAD_LIST_COLS = 'id, code, name, phone, stage, temperature, unread_count, last_message_text, last_message_at, last_message_direction, event_date, is_archived';
const LEAD_DETAIL_COLS = `${LEAD_LIST_COLS}, email, primary_contact_role, event_type, estimated_guests, desired_period, interest_service, estimated_budget, profession, notes, tags, custom_field_values, created_at, venue_id, source_id, contact_id, sdr_id, sdr_name, closer_name, assigned_to, event_year, decision_makers, debutante_name, debutante_birth_date, party_date, contacts, visit_commitment, tasting_commitment, product_item_id`;

/** Lead do funil do agente (por UUID ou código LEAD-...). Fora do funil = erro "não encontrado". */
export async function loadLead(ctx: AgentCtx, leadRef: string, cols = 'id'): Promise<any> {
  const ref = String(leadRef || '').trim();
  if (!ref) throw notFound();
  const withFunnel = cols.split(',').some(c => c.trim() === 'funnel_id') ? cols : `${cols}, funnel_id`;
  let q = leadScope(ctx, db().from('leads').select(withFunnel).eq('master_id', ctx.masterId) as any) as any;
  const code = ref.toUpperCase();
  q = UUID.test(ref) ? q.eq('id', ref) : q.eq('code', code);
  const { data } = await q.maybeSingle();
  if (!data) throw notFound();
  return data;
}

/* ───────────────────────────── Posse do lead (bot x humano) ───────────────────────────── */

/** Janela fora do expediente aberta com varredura liberada: o agente pode organizar qualquer lead dos funis dele. */
async function sweepOpen(ctx: AgentCtx, leadId: string): Promise<boolean> {
  const { data: lead } = await db().from('leads').select('funnel_id').eq('id', leadId).eq('master_id', ctx.masterId).maybeSingle();
  if (!lead?.funnel_id || !funnelIdsOf(ctx).includes(lead.funnel_id)) return false;
  if ((await funnelRules(ctx.masterId, lead.funnel_id)).off_hours?.sweep === false) return false;
  const { data } = await db().rpc('f5_agent_off_hours', { p_funnel: lead.funnel_id });
  return data === true;
}

/**
 * Escrita/envio só no lead vinculado a ESTE bot e que não esteja com um humano.
 * allowStandby: organizar a ficha com a equipe atendendo. allowSweep: também vale na varredura fora do expediente.
 * claimFollowup: no envio, o agente pode pegar um follow-up vencido.
 */
async function delegatedNow(ctx: AgentCtx, leadId: string): Promise<boolean> {
  const { data } = await db().from('agent_queue').select('status, finished_at, task_id')
    .eq('master_id', ctx.masterId).eq('agent_id', ctx.agentId).eq('lead_id', leadId).eq('kind', 'task_due').in('status', ['active', 'done'])
    .order('started_at', { ascending: false, nullsFirst: false }).limit(1).maybeSingle();
  if (!data?.task_id || (data.status === 'done' && Date.now() - Date.parse(data.finished_at || '') > 10 * 60_000)) return false;
  const { data: task } = await db().from('admin_tasks').select('delegated_by, agent_wake, cancel_reason').eq('id', data.task_id).eq('master_id', ctx.masterId).maybeSingle();
  return Boolean((task?.delegated_by || task?.agent_wake) && !task.cancel_reason);
}

export async function assertOwnership(ctx: AgentCtx, leadId: string, allowTeamFollowup = false, allowStandby = false, allowSweep = allowStandby, claimFollowup = false) {
  // tarefa delegada por um gestor, em execução agora: libera o envio e a nota neste lead, sem mudar quem está com ele
  if (allowTeamFollowup && await delegatedNow(ctx, leadId)) return;
  const state = await assignLead(leadId);
  if (state && state.agent_id !== ctx.agentId) throw new AgentError('Este lead é atendido por outro agente deste funil.');
  // Um agente por lead: enquanto o resumidor trabalha no lead, nenhum outro agente opera nele
  const { data: lock } = await db().from('agent_lead_state').select('summarizing_until').eq('lead_id', leadId).eq('master_id', ctx.masterId).maybeSingle();
  if (lock?.summarizing_until && new Date(lock.summarizing_until).getTime() > Date.now()) throw new AgentError('O agente resumidor está resumindo este lead. Aguarde o resumo terminar para agir nele.');
  if (state?.owner === 'bot') return;
  // quem uma pessoa tirou do agente (state human) fica de fora em qualquer horário
  if (allowSweep && state?.state !== 'human' && await sweepOpen(ctx, leadId)) return;
  if (!state) throw new AgentError('Este lead não está vinculado a você. Fora do expediente ele pode ser organizado, e passa a ser seu quando o cliente escrever.');
  // Standby: a equipe conduz a conversa, mas, a pedido, o agente pode agir no lead (ficha, contatos, notas, tarefas, etapa, agendamento, encerrar, passar à equipe). Nunca envia mensagem ao cliente.
  if (allowStandby && state.state === 'standby') return;
  // follow-up da equipe: o F5 abriu uma janela para o agente ENVIAR a mensagem; o lead continua com a SDR
  if (allowTeamFollowup && state.state === 'standby') {
    if (state.followup_until && new Date(state.followup_until).getTime() > Date.now()) return;
    if (claimFollowup) {
      const { data } = await db().rpc('f5_agent_followup_claim', { p_lead: leadId, p_agent: ctx.agentId });
      if (data === true) return;
    }
  }
  if (state.state === 'standby') throw new AgentError('A equipe está atendendo este lead e você está em espera: o prazo da equipe (resposta ou follow-up) ainda não venceu.');
  throw new AgentError('Este lead está com uma pessoa da equipe. Não aja nele; só volta para você quando liberarem.');
}

async function ownershipOf(ctx: AgentCtx, leadIds: string[]) {
  if (leadIds.length === 0) return new Map<string, string>();
  const { data } = await db().from('agent_lead_state').select('lead_id, agent_id, owner, state').eq('master_id', ctx.masterId).in('lead_id', leadIds);
  return new Map<string, string>((data || []).map((s: any) => [s.lead_id,
    s.owner === 'human' ? (s.state === 'standby' && s.agent_id === ctx.agentId ? 'equipe_voce_em_espera' : 'humano') : s.agent_id === ctx.agentId ? 'voce' : 'outro_agente']));
}

const stageName = (ctx: AgentCtx, lead: { funnel_id?: string | null }, id?: string | null) =>
  ctx.funnels.find(f => f.id === lead.funnel_id)?.stages.find(s => s.id === id)?.name || id || '';

/** Etapa por id ou pelo nome (sem diferenciar maiúsculas/acentos), em qualquer funil do agente. */
const fold = (v: unknown) => String(v ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim().toLowerCase();
function stageIdsFor(ctx: AgentCtx, ref: string): string[] {
  const k = fold(ref);
  const ids = new Set<string>([String(ref)]);
  for (const f of ctx.funnels) for (const st of f.stages || []) if (fold(st.id) === k || fold(st.name) === k) ids.add(st.id);
  return Array.from(ids);
}

/** Data de entrada: "AAAA-MM-DD" = dia inteiro no horário de Brasília; data/hora ISO vale como está. */
const BR_OFFSET = '-03:00';
function entryBound(v: unknown, end: boolean): string | null {
  const raw = String(v ?? '').trim();
  if (!raw) return null;
  if (/^\d{4}-\d{2}-\d{2}$/.test(raw)) {
    const d = new Date(`${raw}T00:00:00${BR_OFFSET}`);
    if (Number.isNaN(d.getTime())) throw new AgentError(`Data inválida: ${raw}. Use AAAA-MM-DD.`);
    return new Date(d.getTime() + (end ? 86_400_000 : 0)).toISOString();
  }
  // Data com hora e sem fuso (AAAA-MM-DD HH:MM): vale o horario de Brasilia, nao o do servidor
  const naive = raw.match(/^(\d{4}-\d{2}-\d{2})[ T](\d{2}:\d{2})(:\d{2})?$/);
  const d = new Date(naive ? `${naive[1]}T${naive[2]}${naive[3] || ':00'}${BR_OFFSET}` : raw);
  if (Number.isNaN(d.getTime())) throw new AgentError(`Data inválida: ${raw}. Use AAAA-MM-DD ou AAAA-MM-DD HH:MM (horário de Brasília).`);
  return d.toISOString();
}
/** Hoje no horário de Brasília (AAAA-MM-DD). */
const todayBr = () => new Date(Date.now() - 3 * 3_600_000).toISOString().slice(0, 10);

type EntryFilter = { createdFrom?: string; createdTo?: string };
function applyEntry<Q extends { gte: (c: string, v: string) => Q; lt: (c: string, v: string) => Q }>(q: Q, p: EntryFilter): Q {
  const from = entryBound(p.createdFrom, false);
  const to = entryBound(p.createdTo, true);
  if (from) q = q.gte('created_at', from);
  if (to) q = q.lt('created_at', to);
  return q;
}

/** Anuncio que trouxe cada lead (primeira mensagem com anuncio): titulo do criativo e id do anuncio. So metadados do anuncio, nunca texto de conversa. */
async function adsOfLeads(ctx: AgentCtx, leadIds: string[]): Promise<Map<string, { ad_title: string | null; ad_id: string | null }>> {
  const out = new Map<string, { ad_title: string | null; ad_id: string | null }>();
  for (let i = 0; i < leadIds.length; i += 100) {
    const chunk = leadIds.slice(i, i + 100);
    const { data } = await db().from('lead_activities').select('lead_id, ad_title:metadata->adReferral->>title, ad_id:metadata->adReferral->>sourceId, timestamp')
      .in('lead_id', chunk).not('metadata->adReferral', 'is', null).order('timestamp', { ascending: true }).limit(5000);
    for (const r of data || []) if (!out.has((r as any).lead_id)) out.set((r as any).lead_id, { ad_title: (r as any).ad_title || null, ad_id: (r as any).ad_id || null });
  }
  return out;
}

export async function listLeads(ctx: AgentCtx, p: EntryFilter & { stageId?: string; search?: string; unreadOnly?: boolean; includeArchived?: boolean; orderBy?: string; attendance?: string; list?: string; compact?: boolean; limit?: number; offset?: number }) {
  const limit = Math.min(Math.max(Number(p.limit) || 25, 1), 200);
  const offset = Math.max(Number(p.offset) || 0, 0);
  let q = leadScope(ctx, db().from('leads').select(`${LEAD_LIST_COLS}, created_at, source_name, event_type, estimated_guests, desired_period, interest_service, sdr_name, funnel_id`).eq('master_id', ctx.masterId) as any) as any;
  if (!p.includeArchived) q = q.or('is_archived.is.null,is_archived.eq.false');
  if (p.stageId) q = q.in('stage', stageIdsFor(ctx, p.stageId));
  q = applyEntry(q, p);
  // Só os leads deste agente em um atendimento: "em_espera" (equipe atende, você acompanha) ou "voce" (você atende)
  if (p.attendance === 'em_espera' || p.attendance === 'voce') {
    let st = db().from('agent_lead_state').select('lead_id').eq('master_id', ctx.masterId).eq('agent_id', ctx.agentId);
    st = p.attendance === 'em_espera' ? st.eq('owner', 'human').eq('state', 'standby') : st.eq('owner', 'bot');
    const { data: mine } = await st.limit(1000);
    const ids = (mine || []).map((x: any) => x.lead_id as string);
    if (ids.length === 0) return [];
    q = q.in('id', ids);
  }
  if (p.unreadOnly) q = q.gt('unread_count', 0);
  // Listas prontas (calculadas pelo F5, para o agente não precisar descobrir)
  if (p.list === 'waiting_reply') q = q.eq('last_message_direction', 'incoming');
  if (p.list === 'incomplete') q = q.or('event_type.is.null,estimated_guests.is.null,desired_period.is.null');
  if (p.list === 'followup_due') {
    const due: string[] = [];
    for (const f of ctx.funnels) {
      const min = (await funnelRules(ctx.masterId, f.id)).followup_minutes;
      if (typeof min === 'number') due.push(`and(funnel_id.eq.${f.id},last_message_at.lte.${new Date(Date.now() - min * 60_000).toISOString()})`);
    }
    if (!due.length) return [];
    q = q.eq('last_message_direction', 'outgoing').or(due.join(','));
  }
  if (p.search) {
    const s = String(p.search).replace(/[%,()]/g, ' ').trim().slice(0, 60);
    if (s) q = q.or(`name.ilike.%${s}%,phone.ilike.%${s.replace(/\D/g, '') || s}%,code.ilike.%${s}%`);
  }
  const byEntry = p.orderBy === 'created_at';
  const { data, error } = await q.order(byEntry ? 'created_at' : 'last_message_at', { ascending: false, nullsFirst: false }).range(offset, offset + limit - 1);
  if (error) throw new AgentError('Falha ao listar leads.');
  // Prévia da última mensagem é conteúdo de WhatsApp: só com a permissão de leitura de conversas
  const canSeeChat = ctx.scopes.includes('whatsapp:read');
  const owners = await ownershipOf(ctx, (data || []).map((l: any) => l.id));
  const ads = await adsOfLeads(ctx, (data || []).map((l: any) => l.id));
  return (data || []).map((l: any) => {
    const row = { ...l, ad_title: ads.get(l.id)?.ad_title ?? null, ad_id: ads.get(l.id)?.ad_id ?? null, stage_name: stageName(ctx, l, l.stage), funnel_name: ctx.funnels.find(f => f.id === l.funnel_id)?.name, atendimento: owners.get(l.id) || 'sem_vinculo' };
    if (!canSeeChat) delete row.last_message_text;
    // lista pronta ou compact: só o essencial, para o agente ler barato
    if (p.compact ?? Boolean(p.list)) return { code: row.code, name: row.name, stage_name: row.stage_name, funnel_name: row.funnel_name, atendimento: row.atendimento, last_message_at: row.last_message_at };
    return row;
  });
}

/** Quantos leads entraram no funil do agente num período (padrão: hoje, horário de Brasília), por etapa e por origem. */
export async function countLeads(ctx: AgentCtx, p: EntryFilter & { stageId?: string; includeArchived?: boolean; includeLeads?: boolean; byAd?: boolean }) {
  // Com hora na data inicial e sem data final, conta ate agora; so com data, conta o dia
  const fromHasTime = /[ T]\d{2}:\d{2}/.test(String(p.createdFrom || ''));
  const range = { createdFrom: p.createdFrom || todayBr(), createdTo: p.createdTo || (fromHasTime ? new Date().toISOString() : p.createdFrom) || todayBr() };
  const rows: any[] = [];
  for (let from = 0; from < 20_000; from += 1000) {
    let q = db().from('leads').select('id, code, name, phone, stage, temperature, created_at, source_name, funnel_id').eq('master_id', ctx.masterId).in('funnel_id', funnelIdsOf(ctx));
    if (!p.includeArchived) q = q.or('is_archived.is.null,is_archived.eq.false');
    if (p.stageId) q = q.in('stage', stageIdsFor(ctx, p.stageId));
    q = applyEntry(q, range);
    const { data, error } = await q.order('created_at', { ascending: true }).range(from, from + 999);
    if (error) throw new AgentError('Falha ao contar leads.');
    rows.push(...(data || []));
    if (!data || data.length < 1000) break;
  }
  const tally = (key: (l: any) => string) => {
    const m = new Map<string, number>();
    for (const l of rows) m.set(key(l), (m.get(key(l)) || 0) + 1);
    return Array.from(m, ([name, total]) => ({ name, total })).sort((a, b) => b.total - a.total);
  };
  const ads = p.byAd ? await adsOfLeads(ctx, rows.map(l => l.id)) : null;
  let byAd: Array<{ ad_title: string; ad_id: string | null; total: number }> | undefined;
  if (ads) {
    const m = new Map<string, { ad_title: string; ad_id: string | null; total: number }>();
    for (const l of rows) {
      const a = ads.get(l.id);
      const key = a?.ad_id || a?.ad_title || '';
      const cur = m.get(key) || { ad_title: a ? (a.ad_title || 'Anúncio sem título') : 'Sem anúncio', ad_id: a?.ad_id || null, total: 0 };
      cur.total++; m.set(key, cur);
    }
    byAd = Array.from(m.values()).sort((x, y) => y.total - x.total);
  }
  return {
    period: { from: range.createdFrom, to: range.createdTo, timezone: 'America/Sao_Paulo' },
    total: rows.length,
    by_stage: tally(l => stageName(ctx, l, l.stage) || 'Sem etapa'),
    by_source: tally(l => l.source_name || 'Sem origem'),
    by_funnel: tally(l => ctx.funnels.find(f => f.id === l.funnel_id)?.name || 'Funil'),
    ...(byAd ? { by_ad: byAd } : {}),
    // lista para relatório lead a lead (abra cada um com get_lead / get_conversation pelo code)
    ...(p.includeLeads ? { leads: rows.slice(0, 500).map(l => ({ id: l.id, code: l.code, name: l.name, phone: l.phone, stage_name: stageName(ctx, l, l.stage), temperature: l.temperature, created_at: l.created_at, source_name: l.source_name || null, ...(ads ? { ad_title: ads.get(l.id)?.ad_title ?? null, ad_id: ads.get(l.id)?.ad_id ?? null } : {}) })) } : {}),
  };
}

export async function getLead(ctx: AgentCtx, leadRef: string) {
  const lead = await loadLead(ctx, leadRef, LEAD_DETAIL_COLS);
  const { data: acts } = await db()
    .from('lead_activities')
    .select('type, title, text, author_name, timestamp')
    .eq('lead_id', lead.id)
    .neq('type', 'contact')
    .is('metadata->>deletedAt', null) // nota apagada não orienta o avatar
    .order('timestamp', { ascending: false })
    .limit(15);
  const { data: tasks } = await db()
    .from('admin_tasks')
    .select('id, title, description, status, due_date, due_time, type, created_by_id, assigned_to_ids, agreed_with_lead:custom_properties->agreedWithLead')
    .eq('master_id', ctx.masterId)
    .eq('lead_id', lead.id)
    .neq('status', 'completed')
    .order('due_date', { ascending: true, nullsFirst: false })
    .limit(30);
  const owners = await ownershipOf(ctx, [lead.id]);
  // "Indicação Externa" é o valor de quando ninguém preencheu: para o agente, nome do aniversariante vazio
  if (lead.debutante_name === 'Indicação Externa') lead.debutante_name = null;
  const contracts = await clientContractsOf(ctx.masterId, lead).catch(() => []);
  // anúncio que trouxe o lead (link, título, texto): serve para personalizar o atendimento
  const adOrigin = await leadAdOrigin(db(), lead.id).catch(() => null);
  const gate = await stageGate(ctx, lead.id, lead.funnel_id, lead.stage);
  const { data: product } = lead.product_item_id
    ? await db().from('product_items').select('id, name').eq('id', lead.product_item_id).eq('master_id', ctx.masterId).maybeSingle()
    : { data: null };
  const out = {
    ...lead, ...(product ? { catalog_item: { catalog_item_id: product.id, name: product.name } } : {}), ...(gate ? { stage_gate: gate } : {}), stage_name: stageName(ctx, lead, lead.stage), funnel_name: funnelOf(ctx, lead).name, atendimento: owners.get(lead.id) || 'sem_vinculo',
    // já é cliente: contrato fechado com a casa (mesmo dado que aparece na ficha do lead)
    is_client: contracts.length > 0, client_contracts: contracts,
    ...(contracts.length ? { client_tip: 'Esta pessoa já é cliente: cumprimente pelo nome, como quem já conhece, cite a festa (aniversariante e data) e pergunte como pode ajudar. Ela pode querer outro setor (pós-venda, financeiro): entenda o pedido e use handoff_to_human se não for comercial.' } : {}),
    recent_history: acts || [], open_tasks: tasks || [],
    ad_origin: adOrigin,
  };
  if (!ctx.scopes.includes('whatsapp:read')) delete out.last_message_text;
  return out;
}

/** Etapa "Escrevendo": o agente começou a trabalhar o lead que o F5 acionou. */
async function markWriting(ctx: AgentCtx, leadId: string) {
  await db().from('agent_lead_state').update({ state: 'replying', updated_at: new Date().toISOString() })
    .eq('lead_id', leadId).eq('agent_id', ctx.agentId).eq('master_id', ctx.masterId).eq('owner', 'bot').eq('state', 'acionado');
}

/** Regras do agente em cada funil dele (para o whoami): prazo de Standby e para quem pode pedir ajuda. */
export async function agentRulesOf(ctx: AgentCtx) {
  const out: Record<string, { standby_minutes: number | null; new_lead_minutes: number | null; handoff_targets: string[]; handoff_default: string | null; takeover_stages: string[] | null; followup_minutes: number | null; followup_mode: string | null; stage_priority: Record<string, number> | null; followup_reply: string | null; followup_task_guard_hours: number | null; followup_task_late_minutes: number | null; off_hours: unknown | null }> = {};
  for (const f of ctx.funnels) {
    const r = await funnelRules(ctx.masterId, f.id);
    out[f.id] = {
      standby_minutes: typeof r.standby_minutes === 'number' ? r.standby_minutes : null,
      new_lead_minutes: typeof r.new_lead_minutes === 'number' ? r.new_lead_minutes : null,
      handoff_targets: (r.handoff_targets || []).filter(t => HANDOFF_TARGETS.includes(t)),
      handoff_default: r.handoff_default || null,
      takeover_stages: Array.isArray(r.takeover_stages) ? r.takeover_stages : null,
      followup_minutes: typeof r.followup_minutes === 'number' ? r.followup_minutes : null,
      followup_mode: r.followup_mode || null,
      followup_reply: r.followup_reply || null,
      followup_task_guard_hours: typeof r.followup_task_guard_hours === 'number' ? r.followup_task_guard_hours : null,
      followup_task_late_minutes: typeof r.followup_task_late_minutes === 'number' ? r.followup_task_late_minutes : null,
      stage_priority: r.stage_priority && typeof r.stage_priority === 'object' ? r.stage_priority : null,
      off_hours: r.off_hours && typeof r.off_hours === 'object' ? r.off_hours : null,
    };
  }
  return out;
}

export async function getConversation(ctx: AgentCtx, leadRef: string, p: { limit?: number; before?: string }) {
  const lead = await loadLead(ctx, leadRef, 'id, name, phone, contacts');
  await markWriting(ctx, lead.id);
  const limit = Math.min(Math.max(Number(p.limit) || 30, 1), 100);
  let q = db()
    .from('lead_activities')
    .select('id, title, text, author_name, author_id, timestamp, status, message_type, metadata')
    .eq('lead_id', lead.id)
    .eq('type', 'contact');
  if (p.before) q = q.lt('timestamp', p.before);
  const { data, error } = await q.order('timestamp', { ascending: false }).limit(limit);
  if (error) throw new AgentError('Falha ao ler a conversa.');
  return {
    lead_id: lead.id,
    lead_name: lead.name,
    // cópia "do celular" de um envio do próprio agente não pode parecer um humano respondendo
    messages: (data || []).filter((m: any) => !(!m.author_id && String(m.metadata?.track_id || '').startsWith('agent_'))).reverse().map((m: any) => ({
      id: m.id,
      at: m.timestamp,
      direction: /enviad/i.test(m.title || '') ? 'outgoing' : 'incoming',
      author: m.author_name,
      // número de um contato da ficha (não o do cliente): diz de quem é a mensagem
      ...(() => {
        const p = m.metadata?.fromPhone || m.metadata?.recipientPhone;
        const c = p && !samePhone(p, lead.phone) ? (Array.isArray(lead.contacts) ? lead.contacts : []).find((x: any) => x?.phone && samePhone(p, x.phone)) : null;
        return c ? { contact: c.name } : {};
      })(),
      type: m.message_type || 'text',
      text: cleanMessageText(m.text),
      media: mediaOf(m.text, m.message_type, m.metadata),
      ...(adOf(m.metadata) ? { ad: adOf(m.metadata) } : {}),
      status: m.status,
    })),
  };
}

/** Campos que o agente pode preencher. Nunca funil, unidade, Master, responsável nem dados de venda. */
const UPDATABLE: Record<string, string> = {
  name: 'name', email: 'email', event_type: 'event_type', event_date: 'event_date', estimated_guests: 'estimated_guests',
  desired_period: 'desired_period', interest_service: 'interest_service', estimated_budget: 'estimated_budget',
  profession: 'profession', temperature: 'temperature', notes: 'notes', tags: 'tags',
  // necessários para agendar visita/degustação
  event_year: 'event_year', decision_makers: 'decision_makers', debutante_name: 'debutante_name',
};

/** Relação do contato principal (o dono do número): aceita o valor gravado ou o nome em português. */
const MAIN_ROLES: Record<string, string> = {
  indefinido: 'indefinido', debutante: 'debutante', aniversariante: 'aniversariante', noivo: 'noivo', noiva: 'noivo', tio: 'tio', tia: 'tio',
  mae: 'mother', mother: 'mother', pai: 'father', father: 'father', responsavel: 'responsavel', 'responsavel legal': 'responsavel',
  dependente: 'dependent', dependent: 'dependent', outro: 'outro',
};

export async function updateLead(ctx: AgentCtx, leadRef: string, fields: Record<string, unknown>, customFields?: Record<string, unknown>) {
  const lead = await loadLead(ctx, leadRef, 'id, custom_field_values, contacts, venue_id, sdr_id, closer_id, sdr_name, closer_name');
  await assertOwnership(ctx, lead.id, false, true);
  const payload: Record<string, unknown> = {};
  const respLog: string[] = [];
  for (const [k, v] of Object.entries(fields || {})) {
    if (!(k in UPDATABLE) || v === undefined) continue;
    if (k === 'event_date' && v !== null && !/^\d{4}-\d{2}-\d{2}$/.test(String(v))) throw new AgentError('event_date deve ser AAAA-MM-DD.');
    if (k === 'tags' && v !== null && !Array.isArray(v)) throw new AgentError('tags deve ser uma lista de textos.');
    if (k === 'event_year' && v !== null && !/^\d{4}$/.test(String(v))) throw new AgentError('event_year deve ser o ano com 4 dígitos.');
    payload[UPDATABLE[k]] = typeof v === 'string' ? v.slice(0, 2000) : v;
  }
  if (fields && fields.sdr_id !== undefined && fields.sdr_id !== null) {
    // SDR: só quando a ficha ainda não tem um
    if (lead.sdr_id) throw new AgentError(`Este lead já tem SDR (${lead.sdr_name || lead.sdr_id}). Não altere.`);
    const p = await resolveFunnelPerson(ctx, lead.funnel_id, fields.sdr_id, 'sdr');
    payload.sdr_id = p.id; payload.sdr_name = p.name; respLog.push(`SDR definido: ${p.name}`);
  }
  if (fields && fields.closer_id !== undefined && fields.closer_id !== null) {
    // Closer: bloqueado enquanto o rodízio (split) da unidade estiver ligado
    if (await closerSplitActive(lead.venue_id)) throw new AgentError('O rodízio de closers (split) está ligado nesta unidade: o closer é definido pelo sistema no agendamento. Não defina closer.');
    const p = await resolveFunnelPerson(ctx, lead.funnel_id, fields.closer_id, 'closer');
    payload.closer_id = p.id; payload.closer_name = p.name; respLog.push(`Closer definido: ${p.name}`);
  }
  if (fields && fields.primary_contact_role !== undefined) {
    const wanted = String(fields.primary_contact_role || 'indefinido').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
    const role = MAIN_ROLES[wanted];
    if (!role) throw new AgentError('primary_contact_role inválido. Use: indefinido, debutante, aniversariante, noivo, mae, pai, responsavel, tio, dependente ou outro.');
    // no máximo um aniversariante/debutante por ficha (mesma regra da tela)
    if ((role === 'debutante' || role === 'aniversariante') && (Array.isArray(lead.contacts) ? lead.contacts : []).some((c: any) => c?.role === 'debutante' || c?.role === 'aniversariante')) {
      throw new AgentError('Já existe um aniversariante/debutante nos contatos desta ficha.');
    }
    payload.primary_contact_role = role;
  }
  if (customFields && typeof customFields === 'object') {
    const merged = { ...((lead.custom_field_values && typeof lead.custom_field_values === 'object') ? lead.custom_field_values : {}) };
    for (const [k, v] of Object.entries(customFields).slice(0, 30)) {
      if (k.length > 60) continue;
      if (v === null || ['string', 'number', 'boolean'].includes(typeof v)) merged[k] = typeof v === 'string' ? v.slice(0, 1000) : v;
    }
    payload.custom_field_values = merged;
  }
  if (Object.keys(payload).length === 0) throw new AgentError('Nenhum campo permitido para atualizar.');
  payload.updated_at = new Date().toISOString();
  const { error } = await db().from('leads').update(payload).eq('id', lead.id).eq('master_id', ctx.masterId).eq('funnel_id', lead.funnel_id);
  if (error) throw new AgentError('Falha ao atualizar o lead.');
  for (const text of respLog) await insertActivity(ctx, lead.id, { type: 'note', title: 'Responsável definido pelo Avatar de IA', text });
  return { lead_id: lead.id, updated: Object.keys(payload).filter(k => k !== 'updated_at') };
}

/* ───────────────────────────── Pessoas na ficha (debutante, pais, decisores) ───────────────────────────── */

const CONTACT_ROLES: Record<string, string> = {
  debutante: 'Debutante', aniversariante: 'Aniversariante', mae: 'Mãe', pai: 'Pai', tio: 'Tio(a)', noivo: 'Noivo(a)', responsavel: 'Responsável', outro: 'Outro',
};
const digits = (v: unknown) => String(v || '').replace(/\D/g, '');
const samePhone = (a: string, b: string) => {
  const x = digits(a).slice(-9);
  const y = digits(b).slice(-9);
  return x.length >= 8 && x === y;
};

/**
 * Adiciona uma pessoa à ficha do lead (o "+" da ficha): debutante/aniversariante, mãe, pai, responsável etc.
 * Mesmas regras da tela: telefone repetido no próprio lead é recusado; nascimento/data da festa só preenchem se vazios.
 */
export async function addLeadContact(ctx: AgentCtx, leadRef: string, p: { name: string; role: string; phone?: string; email?: string; birthDate?: string; eventDate?: string; isPrimaryDecisionMaker?: boolean }) {
  const name = String(p.name || '').trim().slice(0, 120);
  if (!name) throw new AgentError('Nome obrigatório.');
  const role = String(p.role || '').toLowerCase();
  if (!(role in CONTACT_ROLES)) throw new AgentError(`role deve ser um de: ${Object.keys(CONTACT_ROLES).join(', ')}.`);
  if (p.birthDate && !/^\d{4}-\d{2}-\d{2}$/.test(p.birthDate)) throw new AgentError('birth_date deve ser AAAA-MM-DD.');
  if (p.eventDate && !/^\d{4}-\d{2}-\d{2}$/.test(p.eventDate)) throw new AgentError('event_date deve ser AAAA-MM-DD.');
  const phone = String(p.phone || '').trim().slice(0, 30);
  const lead = await loadLead(ctx, leadRef, 'id, phone, contacts, birthday, debutante_birth_date, event_date, party_date');
  await assertOwnership(ctx, lead.id, false, true);
  const contacts: any[] = Array.isArray(lead.contacts) ? lead.contacts : [];
  if (contacts.some(c => String(c?.name || '').trim().toLowerCase() === name.toLowerCase() && c?.role === role)) {
    return { lead_id: lead.id, added: false, message: 'Essa pessoa já está na ficha.' };
  }
  if (phone && (samePhone(phone, lead.phone) || contacts.some(c => c?.phone && samePhone(phone, c.phone)))) {
    throw new AgentError('Esse telefone já está nesta ficha (cliente ou outra pessoa). Cada pessoa precisa de um número diferente; sem número, adicione sem telefone.');
  }
  const contact: Record<string, unknown> = {
    id: `cnt_${Date.now()}`,
    name,
    phone,
    role,
    isPrimaryDecisionMaker: p.isPrimaryDecisionMaker === true,
    ...(p.email ? { email: String(p.email).trim().slice(0, 160) } : {}),
    ...(p.birthDate ? { birthday: p.birthDate } : {}),
  };
  const patch: Record<string, unknown> = { contacts: [...contacts, contact], updated_at: new Date().toISOString() };
  if (role === 'debutante' || role === 'aniversariante') {
    if (p.birthDate && !lead.birthday && !lead.debutante_birth_date) { patch.birthday = p.birthDate; patch.debutante_birth_date = p.birthDate; }
    if (p.eventDate && !lead.event_date && !lead.party_date) { patch.event_date = p.eventDate; patch.party_date = p.eventDate; }
  }
  const { error } = await db().from('leads').update(patch).eq('id', lead.id).eq('master_id', ctx.masterId).eq('funnel_id', lead.funnel_id);
  if (error) throw new AgentError('Falha ao adicionar a pessoa na ficha.');
  await insertActivity(ctx, lead.id, {
    type: 'note',
    title: 'Contato Vinculado Adicionado',
    text: `Contato vinculado adicionado no dia ${new Date().toLocaleDateString('pt-BR', { timeZone: 'America/Sao_Paulo' })}, com o nome "${name}" (${CONTACT_ROLES[role]})${phone ? ` e telefone ${phone}` : ''} por ${ctx.agentName}.`,
  });
  return { lead_id: lead.id, added: true, contact: { id: contact.id, name, role: CONTACT_ROLES[role], phone: phone || null } };
}

export async function insertActivity(ctx: AgentCtx, leadId: string, a: { type: string; title: string; text: string; metadata?: Record<string, unknown>; status?: string; messageId?: string; messageType?: string }): Promise<string | undefined> {
  const row: Record<string, unknown> = {
    id: randomUUID(),
    lead_id: leadId,
    master_id: ctx.masterId,
    type: a.type,
    title: a.title,
    text: a.text,
    author_name: ctx.agentName,
    author_id: ctx.agentId,
    author_avatar_url: ctx.agentAvatar,
    timestamp: new Date().toISOString(),
    metadata: { ...(a.metadata || {}), via: 'ai_agent', ...(a.messageId ? { messageId: a.messageId } : {}) },
  };
  if (a.status) row.status = a.status;
  if (a.messageType) row.message_type = a.messageType;
  const { error } = await db().from('lead_activities').insert(row);
  if (error && a.messageId && error.code === '23505') {
    // O eco do webhook gravou primeiro: assume a autoria do agente na mesma mensagem
    await db().from('lead_activities')
      .update({ author_name: ctx.agentName, author_id: ctx.agentId, author_avatar_url: ctx.agentAvatar, title: a.title })
      .eq('lead_id', leadId).eq('metadata->>messageId', a.messageId);
    const { data: echo } = await db().from('lead_activities').select('id, metadata').eq('lead_id', leadId).eq('metadata->>messageId', a.messageId).limit(1).maybeSingle();
    // o eco não sabe que foi o agente: marca a mensagem para o chat identificar (selo "Agente de IA")
    if (echo?.id) await db().from('lead_activities').update({ metadata: { ...((echo.metadata as Record<string, unknown>) || {}), ...(row.metadata as Record<string, unknown>) } }).eq('id', echo.id);
    return echo?.id;
  }
  if (error) throw new AgentError('Falha ao registrar no histórico.');
  return row.id as string;
}

/** Funil (com herança do principal) e lead no formato da tela, para conferir o que cada etapa exige. */
async function gateContext(ctx: { masterId: string }, leadId: string, funnelId: string, stageId?: string) {
  const load = async (id: string) => {
    const { data, error } = await db().from('commercial_funnels').select('stages, custom_fields, parent_funnel_id, duplicate_rule_config')
      .eq('id', id).eq('master_id', ctx.masterId).maybeSingle();
    if (error) throw new AgentError('Falha ao conferir os dados exigidos pela etapa.');
    return data as any;
  };
  let funnel = await load(funnelId);
  // etapa herdada do funil principal (subfunil): a exigência é a de lá
  if (funnel?.parent_funnel_id && stageId && !(funnel.stages || []).some((s: any) => s.id === stageId)) funnel = await load(funnel.parent_funnel_id);
  const { data: row, error } = await db().from('leads').select('*').eq('id', leadId).eq('master_id', ctx.masterId).maybeSingle();
  if (error || !row) throw new AgentError('Falha ao conferir os dados exigidos pela etapa.');
  const extra: any = row.custom_field_values || {};
  const pick = (column: string, key: string) => row[column] ?? extra[key];
  const lead: any = {
    sdrId: row.sdr_id, sdrName: row.sdr_name, closerId: row.closer_id, closerName: row.closer_name,
    temperature: row.temperature, dealValue: Number(row.deal_value || 0),
    downPayment: Number(pick('down_payment', 'downPayment') || 0), installments: Number(pick('installments', 'installments') || 0),
    hasCreditCard: pick('has_credit_card', 'hasCreditCard'),
    eventType: pick('event_type', 'eventType'), estimatedGuests: Number(pick('estimated_guests', 'estimatedGuests') || 0),
    desiredPeriod: pick('desired_period', 'desiredPeriod'), packageSold: row.package_sold, interestService: row.interest_service,
    paymentMethod: pick('payment_method', 'paymentMethod'), eventDate: row.event_date, partyDate: row.party_date,
    eventYear: pick('event_year', 'eventYear') || (row.party_date ? String(row.party_date).slice(0, 4) : ''),
    urgencyLevel: pick('urgency_level', 'urgencyLevel'), decisionMakers: pick('decision_makers', 'decisionMakers'),
    neighborhood: pick('neighborhood', 'neighborhood'), profession: pick('profession', 'profession'),
    name: row.name, phone: row.phone, email: row.email, cpf: pick('cpf', 'cpf'), address: pick('address', 'address'),
    debutanteName: row.debutante_name,
    debutanteBirthDate: row.debutante_birth_date || row.birthday || extra.debutanteBirthDate || extra.birthday,
    customFieldValues: extra,
  };
  return { lead, gate: { stages: funnel?.stages || [], customFields: funnel?.custom_fields || [], duplicateRuleConfig: funnel?.duplicate_rule_config } };
}

/** Trava de entrada: dados que a etapa de destino exige (configurados no funil) e o lead ainda não tem. Mesma regra da tela. */
async function missingForStage(ctx: AgentCtx, leadId: string, funnelId: string, stageId: string) {
  const { lead, gate } = await gateContext(ctx, leadId, funnelId, stageId);
  return leadMissingForStage(lead, gate, stageId);
}

/** Trava de saída: dados que a etapa atual exige para o lead SAIR dela. Mesma regra da tela. */
async function missingToLeave(ctx: AgentCtx, leadId: string, funnelId: string, fromStage: string, toStage: string) {
  const { lead, gate } = await gateContext(ctx, leadId, funnelId, fromStage);
  return leadMissingToLeave(lead, gate, fromStage, toStage);
}

/**
 * O que o lead precisa para andar na esteira: o que falta para sair da etapa atual e, para cada outra etapa com exigência,
 * o que falta para entrar. Vai no pacote do aviso e no get_lead para o agente coletar o dado antes de tentar mover.
 */
export async function stageGate(ctx: { masterId: string }, leadId: string, funnelId: string, stageId: string) {
  try {
    const { lead, gate } = await gateContext(ctx, leadId, funnelId, stageId);
    const leave = leadMissingToLeave(lead, gate, stageId).map(m => m.label);
    const enter = (gate.stages as any[])
      .filter(st => st.id !== stageId && !st.isWon && !st.isLoss && st.id !== 'lost' && Array.isArray(st.requiredFieldKeys) && st.requiredFieldKeys.length)
      .map(st => ({ id: st.id, name: st.name, missing: leadMissingForStage(lead, gate, st.id).map(m => m.label) }))
      .filter(x => x.missing.length);
    if (!leave.length && !enter.length) return null;
    return {
      to_leave_current_stage: leave,
      to_enter_other_stages: enter,
      next: leave.length
        ? `O lead não sai desta etapa enquanto faltar: ${leave.join(', ')}. Pergunte ao cliente na conversa, grave com update_lead (ou custom_fields) e só então mova com move_lead_stage. O F5 bloqueia o movimento sem esses dados.`
        : 'Para entrar nas etapas listadas em to_enter_other_stages, o lead precisa ter os dados de "missing". Conduza a conversa para obtê-los, grave com update_lead e então mova.',
    };
  } catch { return null; }
}

export async function moveLeadStage(ctx: AgentCtx, leadRef: string, stageId: string, lossReason?: string) {
  const lead = await loadLead(ctx, leadRef, 'id, stage');
  await assertOwnership(ctx, lead.id, false, true);
  const own = funnelOf(ctx, lead);
  // num subfunil, as etapas do principal também valem: o banco leva o lead para lá
  const target = own.stages.find(s => s.id === stageId) || own.parentStages.find(s => s.id === stageId);
  if (!target) throw new AgentError('Etapa inexistente no seu funil. Use whoami para ver as etapas.');
  if (target.isWon === true || stageId === 'deal_closed') throw new AgentError('Ganho é só da equipe, pelo contrato. Anote o que aconteceu e peça ajuda (handoff_to_human).');
  // Agentes de IA enxergam e movem para todas as etapas do funil: a lista allowedCollaboratorIds vale só para pessoas.
  if (lead.stage === stageId) return { lead_id: lead.id, stage: stageId, stage_name: target.name, changed: false };
  const isLoss = target.isLoss === true || stageId === 'lost';
  // etapas do agente (regra do funil): fora delas só pode mover para perdido
  const rules = await funnelRules(ctx.masterId, lead.funnel_id);
  if (!isLoss && Array.isArray(rules.takeover_stages) && !rules.takeover_stages.includes(stageId) && !(await sweepOpen(ctx, lead.id))) {
    throw new AgentError(`A etapa "${target.name}" não é do agente neste funil. Você só move para as etapas liberadas ou para perdido; o resto é da equipe.`);
  }
  const reason = String(lossReason || '').trim().slice(0, 1000);
  if (isLoss && !reason) throw new AgentError('Para mover para uma etapa de perda, informe loss_reason com o motivo.');
  if (!isLoss) {
    const leaving = await missingToLeave(ctx, lead.id, lead.funnel_id, lead.stage, stageId);
    if (leaving.length) {
      throw new AgentError(`O lead não pode sair de "${stageName(ctx, lead, lead.stage)}": faltam ${leaving.map(m => m.label).join(', ')}. Pergunte ao cliente, preencha com update_lead e tente de novo; o que você não conseguir obter, deixe o lead onde está e peça ajuda (handoff_to_human).`);
    }
    const missing = await missingForStage(ctx, lead.id, lead.funnel_id, stageId);
    if (missing.length) {
      throw new AgentError(`O lead não pode entrar em "${target.name}": faltam ${missing.map(m => m.label).join(', ')}. Preencha com update_lead o que o cliente já informou e tente de novo; o que você não puder preencher, deixe o lead onde está e peça ajuda (handoff_to_human).`);
    }
  }
  const now = new Date().toISOString();
  const { error } = await db().from('leads').update({ stage: stageId, updated_at: now })
    .eq('id', lead.id).eq('master_id', ctx.masterId).eq('funnel_id', lead.funnel_id);
  if (error) throw new AgentError('Falha ao mover o lead.');
  if (isLoss) {
    const { error: lossError } = await db().from('leads').update({ loss_reason: reason, rejection_reason: reason })
      .eq('id', lead.id).eq('master_id', ctx.masterId);
    if (lossError) await db().from('leads').update({ rejection_reason: reason }).eq('id', lead.id).eq('master_id', ctx.masterId);
  }
  // Jornada do lead (mesma regra de leadService.recordStageChange)
  await db().from('lead_stage_history').update({ left_at: now }).eq('lead_id', lead.id).eq('master_id', ctx.masterId).is('left_at', null);
  await db().from('lead_stage_history').insert({
    master_id: ctx.masterId, lead_id: lead.id, funnel_id: lead.funnel_id, stage_id: stageId, stage_name: target.name,
    entered_at: now, moved_by_id: ctx.agentId, moved_by_name: ctx.agentName,
  });
  await insertActivity(ctx, lead.id, {
    type: 'status_change',
    title: 'Etapa alterada',
    text: `${stageName(ctx, lead, lead.stage)} → ${target.name}${isLoss ? `. Motivo da perda: ${reason}` : ''}`,
    metadata: { fromStage: lead.stage, toStage: stageId },
  });
  return { lead_id: lead.id, stage: stageId, stage_name: target.name, changed: true };
}

/** Mesmo registro do botão "Encerrar conversa" do Workspace: marca como respondida sem enviar nada. */
export async function closeConversation(ctx: AgentCtx, leadRef: string) {
  const lead = await loadLead(ctx, leadRef, 'id, phone');
  await assertOwnership(ctx, lead.id, false, true);
  await insertActivity(ctx, lead.id, {
    type: 'contact',
    title: 'Conversa Encerrada',
    text: `Atendimento encerrado por ${ctx.agentName}`,
    status: 'read',
    metadata: { isSessionEnd: true, closedById: ctx.agentId, closedByName: ctx.agentName, recipientPhone: lead.phone, phone: lead.phone, fromMe: true },
  });
  const { error } = await db().from('leads')
    .update({ unread_count: 0, last_message_direction: 'outgoing', updated_at: new Date().toISOString() })
    .eq('id', lead.id).eq('master_id', ctx.masterId);
  if (error) throw new AgentError('Falha ao encerrar a conversa.');
  await endTurn(ctx, lead.id);
  return { lead_id: lead.id, closed: true };
}

/** Devolve o lead à equipe: encerra a conversa, volta o SDR anterior e o lead fica em Standby da equipe. */
export async function returnToTeam(ctx: AgentCtx, leadRef: string, close = true) {
  const lead = await loadLead(ctx, leadRef, 'id, phone');
  await assertOwnership(ctx, lead.id);
  if (close) await closeConversation(ctx, lead.id);
  const { data, error } = await db().rpc('f5_agent_return_to_team', { p_lead: lead.id, p_agent: ctx.agentId });
  if (error || data === null) throw new AgentError('Não foi possível devolver o lead agora.');
  await endTurn(ctx, lead.id).catch(() => undefined);
  return { lead_id: lead.id, returned_to_team: true, sdr: data || null, conversation_closed: close };
}

export async function addNote(ctx: AgentCtx, leadRef: string, text: string) {
  const clean = String(text || '').trim().slice(0, 4000);
  if (!clean) throw new AgentError('Nota vazia.');
  const lead = await loadLead(ctx, leadRef);
  await assertOwnership(ctx, lead.id, true, true);
  await insertActivity(ctx, lead.id, { type: 'note', title: 'Nota do Avatar de IA', text: clean });
  return { lead_id: lead.id, saved: true };
}

/** Equipe que pode receber tarefas: o próprio agente e quem tem acesso ao funil do agente. */
export async function listTeam(ctx: AgentCtx, funnelId?: string | null) {
  const { data: rows } = await db().from('commercial_funnels')
    .select('allowed_collaborator_ids, team_member_ids, closer_ids, assigned_sdr_ids')
    .in('id', funnelId && funnelIdsOf(ctx).includes(funnelId) ? [funnelId] : funnelIdsOf(ctx)).eq('master_id', ctx.masterId);
  const ids = new Set<string>([ctx.agentId]);
  for (const f of rows || []) {
    for (const k of ['allowed_collaborator_ids', 'team_member_ids', 'closer_ids', 'assigned_sdr_ids'] as const) {
      for (const id of ((f as any)?.[k] || []) as string[]) if (isUuid(id)) ids.add(id);
    }
  }
  const { data } = await db().from('collaborators').select('id, name, role, is_agent, active')
    .eq('master_id', ctx.masterId).in('id', Array.from(ids));
  const roles = funnelRolesOf(rows || []);
  return (data || []).filter((c: any) => c.active !== false).map((c: any) => ({
    id: c.id, name: c.name, role: c.role, is_agent: !!c.is_agent,
    funnel_roles: [roles.sdr.has(c.id) ? 'sdr' : '', roles.closer.has(c.id) ? 'closer' : ''].filter(Boolean),
  }));
}

/** SDRs e Closers vinculados ao(s) funil(is): assigned_sdr_ids/closer_ids + equipe do funil (team_member_ids vale para os dois papéis). */
function funnelRolesOf(rows: any[]) {
  const sdr = new Set<string>();
  const closer = new Set<string>();
  for (const f of rows) {
    for (const id of (f?.assigned_sdr_ids || []) as string[]) if (isUuid(id)) sdr.add(id);
    for (const id of (f?.closer_ids || []) as string[]) if (isUuid(id)) closer.add(id);
    for (const id of (f?.team_member_ids || []) as string[]) if (isUuid(id)) { sdr.add(id); closer.add(id); }
  }
  return { sdr, closer };
}

/** Rodízio de closers (split) ligado na unidade do lead: o agente não define closer. */
async function closerSplitActive(venueId: string | null | undefined): Promise<boolean> {
  if (!venueId) return false;
  const { data: row } = await db().from('venue_agenda_configs').select('closer_distribution_mode, closer_ids, visits_rule').eq('venue_id', venueId).maybeSingle();
  if (!row) return false;
  const visits = (row.visits_rule && typeof row.visits_rule === 'object') ? row.visits_rule as any : {};
  const mode = row.closer_distribution_mode || visits.closerDistributionMode || 'round_robin';
  const ids = Array.isArray(row.closer_ids) ? row.closer_ids : (Array.isArray(visits.closerIds) ? visits.closerIds : []);
  return mode === 'round_robin' && ids.length > 0;
}

/** Valida e resolve uma pessoa (humana, ativa, do master) como SDR ou Closer do funil do lead. */
async function resolveFunnelPerson(ctx: AgentCtx, funnelId: string, id: unknown, role: 'sdr' | 'closer') {
  const ref = String(id || '').trim();
  if (!isUuid(ref)) throw new AgentError(`${role === 'sdr' ? 'sdr_id' : 'closer_id'} inválido. Use um id de list_team com funnel_roles "${role}".`);
  const { data: rows } = await db().from('commercial_funnels').select('team_member_ids, closer_ids, assigned_sdr_ids')
    .eq('id', funnelId).eq('master_id', ctx.masterId);
  if (!funnelRolesOf(rows || [])[role].has(ref)) throw new AgentError(`Essa pessoa não é ${role === 'sdr' ? 'SDR' : 'Closer'} vinculado ao funil do lead. Use list_team.`);
  const { data: person } = await db().from('collaborators').select('id, name, active, is_agent').eq('id', ref).eq('master_id', ctx.masterId).maybeSingle();
  if (!person || person.active === false || person.is_agent) throw new AgentError('Pessoa indisponível (inativa, Avatar de IA ou de outro Master).');
  return { id: person.id as string, name: String(person.name || '') };
}

export async function createTask(ctx: AgentCtx, leadRef: string, t: { title: string; description?: string; dueDate?: string; dueTime?: string; type?: string; priority?: string; assignToId?: string; assignToIds?: string[]; assignSdr?: boolean; assignCloser?: boolean; wakeMe?: boolean; cancelOn?: string[] ; agreedWithLead?: boolean}) {
  const lead = await loadLead(ctx, leadRef, 'id, venue_id, sdr_id, closer_id');
  await assertOwnership(ctx, lead.id, false, true);
  const title = String(t.title || '').trim().slice(0, 200);
  if (!title) throw new AgentError('Título obrigatório.');
  if (t.dueDate && !/^\d{4}-\d{2}-\d{2}$/.test(t.dueDate)) throw new AgentError('dueDate deve ser AAAA-MM-DD.');
  if (t.dueTime && !/^\d{2}:\d{2}$/.test(t.dueTime)) throw new AgentError('dueTime deve ser HH:MM.');
  const wanted: string[] = [];
  if (t.assignToId) wanted.push(String(t.assignToId));
  for (const id of Array.isArray(t.assignToIds) ? t.assignToIds.slice(0, 10) : []) wanted.push(String(id));
  // retomar contato é trabalho do próprio avatar: marcar o SDR ou o closer deixava a tarefa parada, sem ninguém avisar o avatar
  const ownFollowup = t.type === 'followup' && !wanted.length;
  if (t.assignSdr && !ownFollowup) {
    if (!lead.sdr_id) throw new AgentError('Este lead ainda não tem SDR. Defina com update_lead (sdr_id) ou tire assign_sdr.');
    wanted.push(lead.sdr_id);
  }
  if (t.assignCloser && !ownFollowup) {
    if (!lead.closer_id) throw new AgentError('Este lead ainda não tem closer. Ele é definido no agendamento (ou por update_lead quando não há split). Tire assign_closer.');
    wanted.push(lead.closer_id);
  }
  let assignees = [ctx.agentId];
  if (wanted.length) {
    const team = await listTeam(ctx, lead.funnel_id);
    for (const id of wanted) if (!team.some(m => m.id === id)) throw new AgentError('Responsável fora da equipe do seu funil. Use list_team.');
    assignees = Array.from(new Set(wanted));
  }
  const cardId = ctx.mode === 'pos_venda' ? (await cardClientIdOf(ctx.masterId, lead.id)).clientId : null;
  const assignee = assignees[0];
  const types = ['call', 'meeting', 'tasting', 'followup', 'document', 'general'];
  const priorities = ['none', 'low', 'normal', 'medium', 'high', 'urgent'];
  const id = randomUUID();
  // Tarefa só do próprio agente, com data e hora, acorda ele no prazo (padrão ligado). closed = lead ganho ou perdido, nunca conversa encerrada.
  const CANCEL_ON = ['replied', 'opt_out', 'closed', 'taken'];
  const wakes = t.wakeMe !== false && assignees.length === 1 && assignees[0] === ctx.agentId && Boolean(t.dueDate) && Boolean(t.dueTime);
  const cancelOn = Array.isArray(t.cancelOn) ? t.cancelOn.map(String).filter(x => CANCEL_ON.includes(x)) : CANCEL_ON;
  const { error } = await db().from('admin_tasks').insert({
    id,
    agent_wake: wakes,
    cancel_on: wakes ? cancelOn : [],
    master_id: ctx.masterId,
    lead_id: lead.id,
    venue_id: lead.venue_id || ctx.funnel.venueId,
    title,
    description: t.description ? String(t.description).slice(0, 4000) : null,
    due_date: t.dueDate || new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }).format(new Date()),
    due_time: t.dueTime || null,
    status: 'todo',
    priority: priorities.includes(String(t.priority)) ? t.priority : 'normal',
    type: types.includes(String(t.type)) ? t.type : 'general',
    created_by_id: ctx.agentId,
    created_by_name: ctx.agentName,
    assigned_to_ids: assignees,
    // pós-venda: a tarefa aparece dentro do card que o avatar recebeu
    custom_properties: {
      masterId: ctx.masterId, createdVia: 'ai_agent', ...(cardId ? { clientId: cardId, leadId: cardId } : {}),
      ...(t.type === 'followup' || t.agreedWithLead !== undefined ? { agreedWithLead: t.agreedWithLead === true } : {}),
    },
  });
  if (error) throw new AgentError('Falha ao criar a tarefa.');
  await insertActivity(ctx, lead.id, { type: 'task_created', title: 'Tarefa criada', text: title, metadata: { taskId: id } });
  // A tela só gera notificação com alguém logado: o servidor avisa os responsáveis (pessoas)
  for (const recipient of assignees.filter(a => a !== ctx.agentId)) {
    await db().from('notifications').upsert({
      master_id: ctx.masterId, venue_id: lead.venue_id || ctx.funnel.venueId, recipient_id: recipient, type: 'task', title: 'Nova tarefa',
      body: title, entity_type: 'task', entity_id: id, payload: { taskId: id, leadId: lead.id }, dedupe_key: `task:${id}`,
    }, { onConflict: 'recipient_id,dedupe_key', ignoreDuplicates: true });
  }
  return { task_id: id, lead_id: lead.id, assigned_to: assignees, ...(ownFollowup && (t.assignSdr || t.assignCloser) ? { note: 'Tarefa de follow-up fica com você: assign_sdr/assign_closer foram ignorados. Para pedir algo à equipe use outro type.' } : {}), wakes_you: wakes, ...(wakes ? { cancel_on: cancelOn } : {}) };
}

/** Tarefa deste agente (criada por ele ou só com ele), em qualquer situação, de lead do funil dele e do mesmo Master. */
async function ownTask(ctx: AgentCtx, taskId: unknown) {
  const id = String(taskId || '').trim();
  if (!UUID.test(id)) throw new AgentError('task_id inválido. Veja list_tasks.');
  const { data: task } = await db().from('admin_tasks').select('*').eq('id', id).eq('master_id', ctx.masterId).maybeSingle();
  if (!task || !task.lead_id) throw new AgentError('Tarefa não encontrada.');
  if (!isOwnTask(ctx, task)) throw new AgentError('Você só edita ou apaga tarefas que criou ou que estão só com você.');
  const { data: lead } = await (leadScope(ctx, db().from('leads').select('id').eq('id', task.lead_id).eq('master_id', ctx.masterId) as any) as any).maybeSingle();
  if (!lead) throw new AgentError('Tarefa não encontrada.');
  return task;
}

const isOwnTask = (ctx: AgentCtx, task: { created_by_id?: string | null; assigned_to_ids?: string[] | null }) =>
  task.created_by_id === ctx.agentId || (task.assigned_to_ids?.length === 1 && task.assigned_to_ids[0] === ctx.agentId);

/** Todas as tarefas do lead (inclusive concluídas e canceladas), para o agente revisar. */
export async function listTasks(ctx: AgentCtx, leadRef: string, status?: string) {
  const lead = await loadLead(ctx, leadRef, 'id, venue_id');
  const cardId = ctx.mode === 'pos_venda' ? (await cardClientIdOf(ctx.masterId, lead.id)).clientId : null;
  let q: any = db().from('admin_tasks')
    .select('id, title, description, status, type, priority, due_date, due_time, created_by_id, created_by_name, assigned_to_ids, mandatory_feedback, custom_properties')
    .eq('master_id', ctx.masterId);
  q = cardId && UUID.test(cardId) ? q.or(`lead_id.eq.${lead.id},custom_properties->>clientId.eq.${cardId}`) : q.eq('lead_id', lead.id);
  if (status === 'open') q = q.in('status', ['todo', 'in_progress', 'waiting']);
  else if (status === 'completed' || status === 'cancelled') q = q.eq('status', status);
  const { data, error } = await q.order('due_date', { ascending: false, nullsFirst: false }).limit(50);
  if (error) throw new AgentError('Falha ao listar as tarefas.');
  return {
    lead_id: lead.id,
    tasks: (data || []).map(({ custom_properties, mandatory_feedback, ...t }: any) => ({
      ...t, resolution: custom_properties?.resolution || mandatory_feedback || null, can_edit: isOwnTask(ctx, t),
      agreed_with_lead: custom_properties?.agreedWithLead ?? null,
    })),
  };
}

/** Cancela (como na tela, com motivo) uma tarefa em aberto que o agente criou ou que está só com ele. Fica no histórico. */
export async function cancelTask(ctx: AgentCtx, taskId: string, reason: unknown) {
  const id = String(taskId || '').trim();
  if (!UUID.test(id)) throw new AgentError('task_id inválido. Veja open_tasks em get_lead.');
  const why = String(reason || '').trim().slice(0, 500);
  if (why.length < 3) throw new AgentError('Informe reason: por que a tarefa está sendo cancelada.');
  const { data: task } = await db().from('admin_tasks').select('id, title, lead_id, status, created_by_id, assigned_to_ids, custom_properties')
    .eq('id', id).eq('master_id', ctx.masterId).maybeSingle();
  if (!task || !task.lead_id) throw new AgentError('Tarefa não encontrada.');
  const mine = task.created_by_id === ctx.agentId || (task.assigned_to_ids?.length === 1 && task.assigned_to_ids[0] === ctx.agentId);
  if (!mine) throw new AgentError('Você só cancela tarefas que criou ou que estão com você.');
  const { data: lead } = await (leadScope(ctx, db().from('leads').select('id').eq('id', task.lead_id).eq('master_id', ctx.masterId) as any) as any).maybeSingle();
  if (!lead) throw new AgentError('Tarefa não encontrada.');
  if (!['todo', 'in_progress', 'waiting'].includes(task.status)) throw new AgentError('Esta tarefa já foi encerrada.');
  const { error } = await db().from('admin_tasks').update({
    status: 'cancelled', agent_wake: false, mandatory_feedback: why, custom_properties: { ...(task.custom_properties || {}), resolution: why },
  }).eq('id', task.id).eq('master_id', ctx.masterId);
  if (error) throw new AgentError('Falha ao cancelar a tarefa.');
  await insertActivity(ctx, task.lead_id, { type: 'note', title: 'Tarefa cancelada pelo Avatar de IA', text: `${task.title}. Motivo: ${why}`, metadata: { taskId: task.id } });
  return { task_id: task.id, cancelled: true };
}

export async function updateTask(ctx: AgentCtx, taskId: string, t: { title?: string; description?: string | null; dueDate?: string; dueTime?: string; resolution?: string; agreedWithLead?: boolean }) {
  const task = await ownTask(ctx, taskId);
  const patch: Record<string, unknown> = {};
  if (t.title !== undefined) {
    const title = String(t.title || '').trim().slice(0, 200);
    if (!title) throw new AgentError('Título não pode ficar vazio.');
    patch.title = title;
  }
  if (t.description !== undefined) patch.description = t.description === null ? null : String(t.description).slice(0, 4000);
  if (t.dueDate !== undefined) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(t.dueDate)) throw new AgentError('due_date deve ser AAAA-MM-DD.');
    patch.due_date = t.dueDate;
  }
  if (t.dueTime !== undefined) {
    if (!/^\d{2}:\d{2}$/.test(t.dueTime)) throw new AgentError('due_time deve ser HH:MM.');
    patch.due_time = t.dueTime;
  }
  if (t.resolution !== undefined) {
    const why = String(t.resolution || '').trim().slice(0, 500);
    patch.mandatory_feedback = why || null;
    patch.custom_properties = { ...(task.custom_properties || {}), resolution: why || null };
  }
  if (t.agreedWithLead !== undefined) patch.custom_properties = { ...((patch.custom_properties as object) || task.custom_properties || {}), agreedWithLead: t.agreedWithLead === true };
  if (Object.keys(patch).length === 0) throw new AgentError('Informe title, description, due_date, due_time, resolution ou agreed_with_lead.');
  // tarefa em aberto remarcada volta a avisar no novo horário; concluída só tem o registro corrigido
  if ((patch.due_date || patch.due_time) && task.agent_wake && ['todo', 'in_progress'].includes(task.status)) patch.agent_notified_at = null;
  const { error } = await db().from('admin_tasks').update(patch).eq('id', task.id).eq('master_id', ctx.masterId);
  if (error) throw new AgentError('Falha ao editar a tarefa.');
  await insertActivity(ctx, task.lead_id, { type: 'note', title: 'Tarefa editada pelo Avatar de IA', text: String(patch.title || task.title), metadata: { taskId: task.id } });
  return { task_id: task.id, updated: Object.keys(patch).filter(k => k !== 'agent_notified_at' && k !== 'custom_properties') };
}

/**
 * Troca o(s) responsável(is) de qualquer tarefa de lead do funil do agente (de qualquer autor e data, inclusive
 * atrasada ou concluída). Novos responsáveis precisam estar na equipe do funil (list_team). Avisa quem entrou.
 */
export async function reassignTask(ctx: AgentCtx, taskId: string, t: { assignToIds?: string[]; assignSdr?: boolean; assignCloser?: boolean; reason?: string }) {
  const id = String(taskId || '').trim();
  if (!UUID.test(id)) throw new AgentError('task_id inválido. Veja open_tasks em get_lead.');
  const { data: task } = await db().from('admin_tasks').select('id, title, lead_id, venue_id, assigned_to_ids')
    .eq('id', id).eq('master_id', ctx.masterId).maybeSingle();
  if (!task || !task.lead_id) throw new AgentError('Tarefa não encontrada.');
  const { data: lead } = await db().from('leads').select('id, funnel_id, venue_id, sdr_id, closer_id')
    .eq('id', task.lead_id).eq('master_id', ctx.masterId).in('funnel_id', funnelIdsOf(ctx)).maybeSingle();
  if (!lead) throw new AgentError('Tarefa não encontrada (o lead não está no seu funil).');

  const wanted: string[] = (Array.isArray(t.assignToIds) ? t.assignToIds.slice(0, 10) : []).map(String);
  if (t.assignSdr) {
    if (!lead.sdr_id) throw new AgentError('Este lead ainda não tem SDR. Defina com update_lead (sdr_id) ou tire assign_sdr.');
    wanted.push(lead.sdr_id);
  }
  if (t.assignCloser) {
    if (!lead.closer_id) throw new AgentError('Este lead ainda não tem closer. Tire assign_closer.');
    wanted.push(lead.closer_id);
  }
  if (!wanted.length) throw new AgentError('Informe assign_to_ids (ids de list_team), assign_sdr ou assign_closer.');
  const team = await listTeam(ctx, lead.funnel_id);
  for (const pid of wanted) if (!team.some(m => m.id === pid)) throw new AgentError('Responsável fora da equipe do seu funil. Use list_team.');
  const assignees = Array.from(new Set(wanted));
  const before: string[] = Array.isArray(task.assigned_to_ids) ? task.assigned_to_ids : [];

  const { error } = await db().from('admin_tasks').update({ assigned_to_ids: assignees })
    .eq('id', task.id).eq('master_id', ctx.masterId);
  if (error) throw new AgentError('Falha ao trocar o responsável da tarefa.');

  const known = new Map<string, string>(team.map(m => [m.id, String(m.name || '')]));
  const unknown = before.filter(i => !known.has(i) && isUuid(i));
  if (unknown.length) {
    const { data: ppl } = await db().from('collaborators').select('id, name').eq('master_id', ctx.masterId).in('id', unknown);
    for (const p of ppl || []) known.set(p.id, String(p.name || ''));
  }
  const names = (ids: string[]) => ids.map(i => known.get(i) || 'outra pessoa').join(', ') || 'ninguém';
  const reason = t.reason ? String(t.reason).trim().slice(0, 300) : '';
  await insertActivity(ctx, task.lead_id, {
    type: 'note', title: 'Responsável da tarefa alterado pelo Avatar de IA',
    text: `${task.title}: ${names(before)} → ${names(assignees)}${reason ? `. Motivo: ${reason}` : ''}`,
    metadata: { taskId: task.id, from: before, to: assignees },
  });
  for (const recipient of assignees.filter(a => a !== ctx.agentId && !before.includes(a))) {
    await db().from('notifications').upsert({
      master_id: ctx.masterId, venue_id: task.venue_id || lead.venue_id || ctx.funnel.venueId, recipient_id: recipient, type: 'task', title: 'Tarefa atribuída a você',
      body: task.title, entity_type: 'task', entity_id: task.id, payload: { taskId: task.id, leadId: lead.id }, dedupe_key: `task:${task.id}:assign:${recipient}`,
    }, { onConflict: 'recipient_id,dedupe_key', ignoreDuplicates: true });
  }
  return { task_id: task.id, lead_id: lead.id, assigned_to: assignees, previous: before };
}

export async function deleteTask(ctx: AgentCtx, taskId: string) {
  const task = await ownTask(ctx, taskId);
  const { error } = await db().from('admin_tasks').delete().eq('id', task.id).eq('master_id', ctx.masterId);
  if (error) throw new AgentError('Falha ao apagar a tarefa.');
  // cópia no histórico: é o que sobra para conferir ou refazer uma tarefa apagada
  await insertActivity(ctx, task.lead_id, { type: 'note', title: 'Tarefa apagada pelo Avatar de IA', text: task.title, metadata: { taskId: task.id, task } });
  return { task_id: task.id, deleted: true };
}

/** Contrato do lead (somente leitura; contrato aprovado é imutável). Só para agente de pós-venda. */
export async function getContract(ctx: AgentCtx, leadRef: string) {
  const lead = await loadLead(ctx, leadRef, 'id, contact_id, phone, venue_id');
  return { lead_id: lead.id, contracts: await clientContractsOf(ctx.masterId, lead) };
}

/* ───────────────────────────── WhatsApp ───────────────────────────── */

async function messagingPaused(): Promise<boolean> {
  const { data } = await db().from('system_feature_flags').select('status').eq('feature_id', 'whatsapp_messaging').maybeSingle();
  return data?.status === 'disabled' || data?.status === 'coming_soon';
}

export const tokenOf = (s: any): string =>
  String(s?.whatsapp_instance_id || s?.configuration?.instanceToken || s?.configuration?.token || s?.configuration?.instanceKey || '').trim();
export const isFinance = (s: any) => s?.configuration?.role === 'financeiro' || String(s?.name || '').startsWith('Financeiro • ');

export function normalizeNumber(phone: string): string {
  const t = String(phone || '').trim();
  if (t.includes('@lid')) return t;
  const clean = t.replace(/@.*$/, '').replace(/\D/g, '');
  if (!clean) return '';
  if (clean.length >= 14 && clean.startsWith('15')) return `${clean}@lid`;
  // estrangeiro (ex.: +1 EUA): 11 dígitos sem o 9 depois do DDD não é celular brasileiro; vai como está
  if (t.startsWith('+') && !t.startsWith('+55') && clean.length >= 8) return clean;
  if (clean.length === 11 && clean[2] !== '9') return clean;
  if (clean.length === 10 || clean.length === 11) return `55${clean}`;
  return clean;
}

export async function countRecentSends(ctx: AgentCtx): Promise<number> {
  const { count } = await db().from('agent_audit_log').select('id', { count: 'exact', head: true })
    .eq('master_id', ctx.masterId).eq('collaborator_id', ctx.agentId).in('tool', ['send_whatsapp_text', 'send_whatsapp_media', 'send_whatsapp_interactive']).eq('result_status', 'ok')
    .gte('created_at', new Date(Date.now() - 3600_000).toISOString());
  return count || 0;
}

/**
 * Prepara um envio ao lead pelo WhatsApp do PRÓPRIO funil do agente (regra do senderResolver: a instância pertence a
 * um funil). O número sai do lead, nunca de parâmetro. Só para quem já tem conversa (sem prospecção fria).
 * Travas comuns a texto e mídia: pausa geral, limite por hora, posse, vez na fila.
 */
async function prepareSend(ctx: AgentCtx, leadRef: string, numberId?: string, listOnly = false) {
  if (await messagingPaused()) throw new AgentError('Envio de mensagens pausado no sistema.');
  const max = Number(ctx.config.max_messages_per_hour) > 0 ? Number(ctx.config.max_messages_per_hour) : 30;
  if (await countRecentSends(ctx) >= max) throw new AgentError(`Limite de ${max} mensagens por hora atingido.`);
  const lead = await loadLead(ctx, leadRef, 'id, phone, contacts, source_id, venue_id, followup_opt_out_at');
  // passo de campanha: o número é o da campanha; em simulação nada é enviado nem muda a posse do lead
  const followup = await activeFollowup(ctx.masterId, ctx.agentId, lead.id);
  // sem trava de vez: o agente envia a qualquer momento para quem é dele (a fila só ordena os avisos)
  if (!followup?.simulate) await assertOwnership(ctx, lead.id, true, false, false, !listOnly);
  if (!lead.phone) throw new AgentError('Lead sem telefone.');

  const { data: convo } = await db().from('lead_activities').select('metadata, title, timestamp')
    .eq('lead_id', lead.id).eq('type', 'contact').order('timestamp', { ascending: false }).limit(50);
  // conversa parada (última mensagem foi nossa há mais de 1 h) = follow-up; sem conversa = primeiro contato
  const last: any = convo?.[0];
  const isFollowup = Boolean(followup) || Boolean(last && /enviad/i.test(last.title || '') && Date.now() - Date.parse(last.timestamp) > 3600_000);
  if (!listOnly && !followup && (isFollowup || !last)) {
    const rules = await leadRules(ctx.masterId, lead);
    if (rules.proactive_send_until) {
      const hm = new Intl.DateTimeFormat('pt-BR', { timeZone: 'America/Sao_Paulo', hour: '2-digit', minute: '2-digit' }).format(new Date());
      const from = rules.proactive_send_from || '08:00';
      if (hm < from || hm >= rules.proactive_send_until) throw new AgentError(`Fora do horário de mensagem por iniciativa própria neste funil (${from} às ${rules.proactive_send_until}). Respostas ao cliente continuam liberadas.`);
    }
  }
  // o agente pode iniciar conversa; quem pediu para não ser contatado continua protegido
  if (!convo?.length && lead.followup_opt_out_at) throw new AgentError('Este contato pediu para não receber mensagens.');

  // Instâncias da conta (unidades do Master) → as do funil do agente, habilitadas para envio
  const { data: venues } = await db().from('venues').select('id').eq('master_id', ctx.masterId);
  const venueIds = (venues || []).map((v: any) => String(v.id));
  if (venueIds.length === 0) throw new AgentError('Nenhuma instância de WhatsApp disponível.');
  const { data: srcs } = await db().from('sources')
    .select('id, name, type, funnel_id, venue_id, whatsapp_instance_id, configuration, status')
    .eq('type', 'whatsapp_api').in('venue_id', venueIds);
  const wa = (srcs || []).filter((s: any) => !isFinance(s) && s.configuration?.role !== 'calls' && s.status !== 'inactive' && tokenOf(s) && !funnelOf(ctx, lead).sendDisabledIds.includes(s.id));
  const { data: mine } = await db().from('funnel_attendant_numbers').select('source_id')
    .eq('master_id', ctx.masterId).eq('funnel_id', lead.funnel_id).eq('collaborator_id', ctx.agentId).maybeSingle();
  const carried = new Set<string>([lead.source_id, ...(convo || []).map((a: any) => a.metadata?.senderSourceId || a.metadata?.instanceId || a.metadata?.sourceId)].filter(Boolean));
  const own = funnelOf(ctx, lead);
  const serves = (s: any) => s.funnel_id === lead.funnel_id || (s.funnel_id === own.parentId && own.parentSourceIds.includes(s.id));
  const funnelHasOrigin = (srcs || []).some(serves);
  let usable = wa.filter((s: any) => funnelHasOrigin ? serves(s) : (carried.has(s.id) || s.id === mine?.source_id));
  // Subfunil de etapa: número configurado para o follow-up. Agente convidado (bastão) usa o da conversa.
  const [{ data: sub }, { data: st }] = await Promise.all([
    db().from('commercial_funnels').select('subfunnel_rules').eq('id', lead.funnel_id).eq('master_id', ctx.masterId).maybeSingle(),
    db().from('agent_lead_state').select('guest_funnel_id').eq('lead_id', lead.id).eq('agent_id', ctx.agentId).eq('master_id', ctx.masterId).maybeSingle(),
  ]);
  const inConvo = wa.filter((s: any) => carried.has(s.id));
  const chosenNumber: string = st?.guest_funnel_id === lead.funnel_id ? 'same'
    : String((convo?.length ? sub?.subfunnel_rules?.number_with_chat : sub?.subfunnel_rules?.number_new) || '');
  if (chosenNumber === 'same') { if (inConvo.length) usable = inConvo; }
  else if (chosenNumber) {
    usable = wa.filter((s: any) => s.id === chosenNumber);
    if (usable.length === 0 && !followup) throw new AgentError('O número configurado para o follow-up deste subfunil está indisponível.');
  }
  if (usable.length === 0 && !followup) throw new AgentError('Seu funil não tem número de WhatsApp habilitado para envio.');
  if (!UAZAPI_URL && !followup?.simulate) throw new AgentError('Servidor de WhatsApp não configurado.');
  // Preferência: número do agente neste funil; senão o número pelo qual o cliente falou por último
  const lastIncoming = (convo || []).find((a: any) => !/enviad/i.test(a.title || '') && (a.metadata?.senderSourceId || a.metadata?.instanceId));
  const prefId = lastIncoming ? (lastIncoming.metadata.senderSourceId || lastIncoming.metadata.instanceId) : undefined;
  let source = usable.find((s: any) => s.id === mine?.source_id) || usable.find((s: any) => s.id === prefId) || usable[0];
  if (followup) {
    const chosen = wa.find((s: any) => s.id === followup.sourceId);
    if (!chosen) throw new AgentError('O número escolhido para esta campanha está indisponível.');
    source = chosen;
  }
  // o agente pode escolher qualquer número habilitado do funil do lead (inclusive durante uma campanha)
  const options = followup && !usable.some((s: any) => s.id === source.id) ? [source, ...usable] : usable;
  if (numberId) {
    const picked = options.find((s: any) => s.id === numberId);
    if (!picked) throw new AgentError(`Número indisponível neste funil. Opções: ${options.map((s: any) => `${s.name} (${s.id})`).join(', ')}.`);
    source = picked;
  }
  if (listOnly) return { lead, source, number: '', followup, isFollowup, options };

  // resposta vai para quem escreveu por último: o cliente ou um contato da ficha
  const writer = (convo || []).find((a: any) => !/enviad/i.test(a.title || ''))?.metadata?.fromPhone;
  const contact = writer && !followup && !samePhone(writer, lead.phone)
    ? (Array.isArray(lead.contacts) ? lead.contacts : []).find((c: any) => c?.phone && samePhone(writer, c.phone))
    : undefined;
  if (contact) lead.phone = contact.phone;
  const number = normalizeNumber(lead.phone);
  if (!number) throw new AgentError('Telefone do lead inválido.');
  return { lead, source, number, followup, isFollowup, options };
}

/** Números pelos quais o agente pode falar com este lead. */
export async function listNumbers(ctx: AgentCtx, leadRef: string) {
  const { lead, source, options } = await prepareSend(ctx, leadRef, undefined, true);
  return {
    lead_id: lead.id,
    numbers: options.map((s: any) => ({ number_id: s.id, name: s.name, phone: s.configuration?.connectedPhone || s.configuration?.whatsappNumber || null, status: s.status, default: s.id === source.id })),
  };
}

/** Simulação de campanha: guarda o texto no painel e encerra a vez, sem WhatsApp e sem tocar na conversa. */
async function simulateSend(ctx: AgentCtx, leadId: string, targetId: string, text: string) {
  await followupSent(ctx.masterId, targetId, text);
  waitUntil(finishTurn(ctx.masterId, leadId).then(() => undefined).catch(e => console.error('[mcp] finishTurn', e)));
  return { lead_id: leadId, sent: true, simulation: true, message_id: null };
}

/** Chama a UAZAPI (marca o envio do bot ANTES: o eco do webhook não pode parecer um humano no celular). */
async function postUazapi(ctx: AgentCtx, leadId: string, source: any, path: string, body: Record<string, unknown>) {
  // Plano da conta: conversas e mensagens do agente no mês (banco sem a função = sem limite)
  const { data: blocked } = await db().rpc('f5_agent_consume', { p_master: ctx.masterId, p_lead: leadId });
  if (blocked) throw new AgentError(String(blocked));
  await markWriting(ctx, leadId);
  await db().from('agent_lead_state').update({ last_bot_send_at: new Date().toISOString() }).eq('lead_id', leadId).eq('agent_id', ctx.agentId);
  const res = await fetch(`${UAZAPI_URL}${path}`, { signal: AbortSignal.timeout(45_000),
    method: 'POST',
    headers: { 'Content-Type': 'application/json', token: tokenOf(source) },
    body: JSON.stringify(body),
  });
  const out: any = await res.json().catch(() => ({}));
  if (!res.ok || out?.error || out?.status === 'error') {
    throw new AgentError(String(out?.message_ptbr || out?.message || out?.error || `Falha no envio (HTTP ${res.status}).`).slice(0, 300));
  }
  return String(out?.messageid || out?.messageId || out?.key?.id || out?.id || '') || undefined;
}

/** Registra o envio no histórico e no lead e encerra a vez (chama o próximo da fila). */
async function recordSend(ctx: AgentCtx, lead: any, source: any, p: { text: string; preview: string; messageId?: string; messageType?: string; metadata?: Record<string, unknown>; followup?: boolean }) {
  const activityId = await insertActivity(ctx, lead.id, {
    type: 'contact',
    title: 'Mensagem enviada via WhatsApp',
    text: p.text,
    status: 'sent',
    messageId: p.messageId,
    messageType: p.messageType,
    metadata: { sentFromApp: true, instanceId: source.id, senderSourceId: source.id, senderSourceName: source.name, recipientPhone: lead.phone, ...(p.metadata || {}) },
  });
  const now = new Date().toISOString();
  await db().from('leads').update({
    last_interaction_at: now, last_message_at: now, last_message_direction: 'outgoing',
    last_message_text: p.preview.slice(0, 200), unread_count: 0, updated_at: now,
  }).eq('id', lead.id).eq('master_id', ctx.masterId).eq('funnel_id', lead.funnel_id);
  // Card e conversa mostram "Em follow-up" até o cliente responder ou uma pessoa assumir
  if (p.followup) {
    await db().from('agent_lead_state').update({ followup_since: now, followup_replied_at: null, updated_at: now })
      .eq('lead_id', lead.id).eq('master_id', ctx.masterId).is('followup_since', null);
  }
  // Respondeu: encerra a vez e chama o próximo da fila (sem segurar a resposta da ferramenta)
  waitUntil(finishTurn(ctx.masterId, lead.id).then(() => undefined).catch(e => console.error('[mcp] finishTurn', e)));
  return activityId;
}

export async function sendWhatsAppText(ctx: AgentCtx, leadRef: string, text: string, numberId?: string) {
  const body = String(text || '').trim();
  if (!body) throw new AgentError('Mensagem vazia.');
  if (body.length > 4096) throw new AgentError('Mensagem acima de 4096 caracteres.');
  const { lead, source, number, followup, isFollowup } = await prepareSend(ctx, leadRef, numberId);
  if (followup?.simulate) return simulateSend(ctx, lead.id, followup.targetId, body);
  // delay (ms): a UAZAPI mostra "digitando" nesse tempo. Proporcional ao texto (1,5 a 6 s) para a resposta não parecer robótica
  const messageId = await postUazapi(ctx, lead.id, source, '/send/text', {
    number, text: body, readchat: true, delay: Math.min(6000, 1500 + body.length * 40), track_source: 'f5_system', track_id: `agent_${Date.now()}`,
  });
  if (followup) await followupSent(ctx.masterId, followup.targetId, body);
  await recordSend(ctx, lead, source, { text: body, preview: body, messageId, followup: isFollowup });
  return { lead_id: lead.id, sent: true, message_id: messageId || null, via: source.name };
}

/**
 * Mensagem em formato especial (botões, lista, enquete, carrossel, chave PIX). Mesmas travas do texto.
 * Imagens e arquivos passam pelo nosso armazenamento, para continuarem abrindo na conversa.
 */
export async function sendWhatsAppInteractive(ctx: AgentCtx, leadRef: string, message: unknown, numberId?: string) {
  let spec: InteractiveSpec;
  try { spec = parseInteractive(message); }
  catch (e) { throw e instanceof InteractiveError ? new AgentError(e.message) : e; }
  const { lead, source, number, followup, isFollowup } = await prepareSend(ctx, leadRef, numberId);
  const summary = interactiveSummary(spec);
  if (followup?.simulate) return simulateSend(ctx, lead.id, followup.targetId, summary);
  const keep = async (url: string) => {
    if (isOurStorageUrl(url)) return url;
    try { return (await storeAgentMedia(db(), source.id, { url })).url; }
    catch (e) { throw asAgentError(e); }
  };
  if (spec.kind === 'buttons' && spec.media) spec.media.url = await keep(spec.media.url);
  if (spec.kind === 'carousel') for (const card of spec.cards) card.image = await keep(card.image);
  const req = buildInteractiveRequest(spec);
  const messageId = await postUazapi(ctx, lead.id, source, req.path, {
    ...req.body, number, readchat: true, delay: 2000, track_source: 'f5_system', track_id: `agent_${Date.now()}`,
  });
  if (followup) await followupSent(ctx.masterId, followup.targetId, summary);
  await recordSend(ctx, lead, source, { text: summary, preview: `${KIND_NAME[spec.kind]}: ${summary}`, messageId, metadata: { interactive: spec }, followup: isFollowup });
  return { lead_id: lead.id, sent: true, format: spec.kind, message_id: messageId || null, via: source.name };
}

const MEDIA_TYPES = ['image', 'video', 'audio', 'voice', 'document'] as const;
const MEDIA_LABEL: Record<(typeof MEDIA_TYPES)[number], string> = { image: 'Imagem', video: 'Vídeo', audio: 'Áudio', voice: 'Áudio', document: 'Documento' };

const asAgentError = (e: unknown) => (e instanceof MediaError ? new AgentError(e.message) : e);

/**
 * Envia mídia ao lead com o F5 de intermediário: o agente manda o arquivo (url https ou base64), o F5 guarda no
 * padrão das mídias do chat (whatsapp/{número}/{AAAA-MM}), anexa na conversa e dispara pela UAZAPI com o NOSSO link.
 * Voz (`voice`) vai como nota de voz. Mesmas travas do texto; cada mídia conta no limite por hora.
 */
export async function sendWhatsAppMedia(ctx: AgentCtx, leadRef: string, p: { type: string; url?: string; base64?: string; caption?: string; fileName?: string; contentType?: string; numberId?: string }, fromCatalog = false) {
  const type = String(p.type || '').toLowerCase() as (typeof MEDIA_TYPES)[number];
  if (!MEDIA_TYPES.includes(type)) throw new AgentError(`type deve ser um de: ${MEDIA_TYPES.join(', ')}.`);
  const rawUrl = String(p.url || '').trim();
  if (!rawUrl && !p.base64) throw new AgentError('Mande o arquivo em url (link https) ou base64.');
  if (rawUrl && (!/^https:\/\//i.test(rawUrl) || rawUrl.length > 2000)) throw new AgentError('url deve ser um link https público do arquivo.');
  const caption = String(p.caption || '').trim().slice(0, 1024);
  const { lead, source, number, followup, isFollowup } = await prepareSend(ctx, leadRef, p.numberId);
  if (followup?.simulate) return simulateSend(ctx, lead.id, followup.targetId, `[${MEDIA_LABEL[type]}] ${caption}`.trim());

  // Já está no nosso armazenamento (ex.: enviado por get_media_upload_link)? Usa direto; senão guarda antes de enviar.
  let stored: StoredMedia;
  if (fromCatalog) {
    // arquivo do catálogo vai pelo próprio endereço (sem cópia) e sem chave, para a limpeza de conversas nunca apagá-lo
    stored = { url: rawUrl, r2Key: null, mimetype: String(p.contentType || ''), fileName: String(p.fileName || 'arquivo'), sizeBytes: 0 };
  } else if (rawUrl && !p.base64 && isOurStorageUrl(rawUrl)) {
    const name = decodeURIComponent(rawUrl.split('?')[0].split('/').pop() || '').replace(/^agent_\d+_/, '');
    stored = { url: rawUrl, r2Key: ourStorageKey(rawUrl), mimetype: String(p.contentType || ''), fileName: name, sizeBytes: 0 };
  } else {
    try { stored = await storeAgentMedia(db(), source.id, { url: rawUrl || undefined, base64: p.base64, fileName: p.fileName, contentType: p.contentType }); }
    catch (e) { throw asAgentError(e); }
  }
  const fileName = String(p.fileName || '').trim().slice(0, 120) || stored.fileName;

  const messageId = await postUazapi(ctx, lead.id, source, '/send/media', {
    number,
    type: type === 'voice' ? 'ptt' : type,
    file: stored.url,
    ...(caption && type !== 'voice' && type !== 'audio' ? { text: caption } : {}),
    ...(type === 'document' && fileName ? { docName: fileName } : {}),
    readchat: true,
    delay: type === 'voice' || type === 'audio' ? 3000 : 1500,
    track_source: 'f5_system',
    track_id: `agent_${Date.now()}`,
  });
  // mesmo formato das mídias do sistema: a tela mostra o arquivo no chat
  const storedType = type === 'voice' ? 'audio' : type;
  const text = `[media:${stored.url}|${storedType}]${caption ? ` ${caption}` : ''}`;
  if (followup) await followupSent(ctx.masterId, followup.targetId, caption || `[${MEDIA_LABEL[type]}]`);
  const activityId = await recordSend(ctx, lead, source, {
    followup: isFollowup,
    text, preview: caption || MEDIA_LABEL[type], messageId, messageType: type === 'voice' ? 'voice' : type,
    metadata: { permanentR2Url: stored.url, needsManualDownload: false, ...(stored.mimetype ? { mediaMime: stored.mimetype } : {}), ...(fileName ? { mediaFileName: fileName } : {}) },
  });
  // Registro de controle (medidor de uso e limpeza sazonal), igual às mídias do chat
  try {
    await db().from('whatsapp_media').insert({
      master_id: ctx.masterId, venue_id: source.venue_id || null, source_id: source.id, lead_id: lead.id, activity_id: activityId || null,
      message_id: messageId || null, kind: storedType, mimetype: stored.mimetype || null, file_name: fileName || null,
      size_bytes: stored.sizeBytes || null, r2_key: stored.r2Key, public_url: stored.url, status: 'stored', failure_reason: null,
    });
  } catch { /* registro de controle nunca derruba o envio */ }
  return { lead_id: lead.id, sent: true, type, url: stored.url, message_id: messageId || null, via: source.name };
}

/** Arquivo grande (acima de 25 MB): link de envio direto para o nosso armazenamento; depois send_whatsapp_media com o "url". */
/** Foto de perfil do WhatsApp do lead, em resolução cheia, guardada no nosso armazenamento (o link do WhatsApp expira). */
/** Anúncio que trouxe o lead, aberto pelo F5: texto da página, imagem e vídeo guardados. Enriquece na hora quando ainda não foi aberto. */
export async function getAd(ctx: AgentCtx, leadRef: string) {
  const lead = await loadLead(ctx, leadRef, 'id, master_id');
  return adForLead(lead.id);
}

/** Abre o anúncio de um lead já conferido (conta e acesso) por quem chama. */
export async function adForLead(leadId: string) {
  const lead = { id: leadId };
  const { data: acts } = await db().from('lead_activities').select('id, metadata, timestamp').eq('lead_id', lead.id)
    .not('metadata->adReferral', 'is', null).order('timestamp', { ascending: true }).limit(1);
  const act = acts?.[0];
  if (!act) return { lead_id: lead.id, has_ad: false, note: 'Este lead não veio de um anúncio registrado.' };
  const meta: Record<string, any> = { ...(act.metadata || {}) };
  const ad: Record<string, any> = { ...(meta.adReferral || {}) };
  if (!ad.page && !ad.storedVideoUrl) {
    const opened = await openAd(ad, String(meta.senderSourceId || meta.sourceId || 'default'), String(act.id)).catch(() => ({} as Record<string, unknown>));
    if (Object.keys(opened).length) {
      Object.assign(ad, opened);
      await db().from('lead_activities').update({ metadata: { ...meta, adReferral: ad } }).eq('id', act.id).eq('lead_id', lead.id);
    }
  }
  const out = adOf({ adReferral: ad });
  return { lead_id: lead.id, has_ad: true, first_message_at: act.timestamp, ad: out, ...(out && !out.opened ? { warning: 'Não consegui abrir a página do anúncio (pode exigir login). Use título, texto e imagem recebidos.' } : {}) };
}

export async function getProfilePhoto(ctx: AgentCtx, leadRef: string) {
  const lead = await loadLead(ctx, leadRef, 'id, phone, source_id, custom_field_values');
  const values = (lead.custom_field_values || {}) as Record<string, any>;
  const saved = values.profilePhoto as { url?: string; at?: string } | undefined;
  if (saved?.url && Date.now() - new Date(saved.at || 0).getTime() < 7 * 86_400_000) {
    return { lead_id: lead.id, available: true, url: saved.url, fetched_at: saved.at };
  }
  const number = normalizeNumber(lead.phone);
  if (!number) throw new AgentError('Lead sem telefone válido.');
  if (!UAZAPI_URL) throw new AgentError('Servidor de WhatsApp não configurado.');
  // só números de WhatsApp da própria conta
  const { data: venues } = await db().from('venues').select('id').eq('master_id', ctx.masterId);
  const { data: srcs } = await db().from('sources')
    .select('id, name, type, funnel_id, whatsapp_instance_id, configuration, status')
    .eq('type', 'whatsapp_api').in('venue_id', (venues || []).map((v: any) => String(v.id)));
  const usable = (srcs || []).filter((s: any) => !isFinance(s) && s.configuration?.role !== 'calls' && s.status !== 'inactive' && tokenOf(s));
  const source: any = usable.find((s: any) => s.id === lead.source_id) || usable.find((s: any) => s.funnel_id === lead.funnel_id);
  if (!source) throw new AgentError('Nenhum número de WhatsApp disponível para consultar a foto.');

  const res = await fetch(`${UAZAPI_URL}/chat/details`, { signal: AbortSignal.timeout(15_000),
    method: 'POST',
    headers: { 'Content-Type': 'application/json', token: tokenOf(source) },
    body: JSON.stringify({ number, preview: false }),
  });
  const out: any = await res.json().catch(() => ({}));
  const original = String(out?.image || out?.imagePreview || '');
  if (!res.ok || !/^https:\/\//i.test(original)) {
    return { lead_id: lead.id, available: false, reason: 'O contato não tem foto de perfil ou ela é privada.' };
  }
  let media: StoredMedia;
  try { media = await storeAgentMedia(db(), source.id, { url: original, contentType: 'image/jpeg', fileName: `perfil_${lead.id}.jpg` }); }
  catch (e) { throw asAgentError(e); }
  const at = new Date().toISOString();
  await db().from('leads').update({ custom_field_values: { ...values, profilePhoto: { url: media.url, at } } })
    .eq('id', lead.id).eq('master_id', ctx.masterId);
  return { lead_id: lead.id, available: true, url: media.url, size_bytes: media.sizeBytes, fetched_at: at };
}

export async function getMediaUploadLink(ctx: AgentCtx, leadRef: string, p: { fileName?: string; contentType?: string }) {
  const { lead, source } = await prepareSend(ctx, leadRef);
  try { return { lead_id: lead.id, ...(await mediaUploadLink(source.id, p)), next: 'Envie o arquivo com PUT no upload_url (mesmo Content-Type). Depois chame send_whatsapp_media com este "url".' }; }
  catch (e) { throw asAgentError(e); }
}

/** Não há o que responder agora: libera a vez para o próximo da fila. */
export async function endTurn(ctx: AgentCtx, leadRef: string) {
  const lead = await loadLead(ctx, leadRef);
  const { data: active } = await db().from('agent_queue').select('id').eq('agent_id', ctx.agentId).eq('lead_id', lead.id).eq('status', 'active').maybeSingle();
  if (!active) return { lead_id: lead.id, finished: true, already: true, reason: 'Sua vez neste cliente já estava encerrada (enviar mensagem encerra a vez).' };
  const r = await finishTurn(ctx.masterId, lead.id);
  return { lead_id: lead.id, finished: r.finished };
}

const COMPLETE_TURN_DONE = new Map<string, { at: number; result: unknown }>();
const COMPLETE_TURN_PAUSE_MS = 1500;
const sleep = (ms: number) => new Promise(r => setTimeout(r, ms));

/**
 * Fechamento do atendimento em UMA chamada: envia os blocos de mensagem (um a um, com pausa), atualiza ficha, contexto e nota,
 * move a etapa, cria a próxima tarefa e encerra (conversa ou só a sua vez). Cada parte confere o próprio escopo e funil.
 * abort_if_new_message: se o cliente escreveu depois do que você já leu, não envia e devolve o pacote atualizado.
 * Idempotente por idempotency_key (10 min). Uma parte que falha interrompe as seguintes: o resultado diz o que já foi feito.
 */
export async function completeTurn(ctx: AgentCtx, leadRef: string, p: {
  messages?: Array<{ type?: string; text?: string; url?: string; caption?: string; fileName?: string; contentType?: string }>;
  fields?: Record<string, unknown>; customFields?: Record<string, unknown>; agentContext?: string; note?: string;
  moveToStage?: string; lossReason?: string; nextTask?: any; close?: boolean; abortIfNewMessage?: boolean; idempotencyKey?: string; numberId?: string;
}) {
  const lead = await loadLead(ctx, leadRef, 'id');
  const memoKey = p.idempotencyKey ? `${ctx.agentId}:${lead.id}:${String(p.idempotencyKey).slice(0, 80)}` : '';
  const now = Date.now();
  for (const [k, v] of COMPLETE_TURN_DONE) if (now - v.at > 10 * 60_000) COMPLETE_TURN_DONE.delete(k);
  if (memoKey && COMPLETE_TURN_DONE.has(memoKey)) return { ...(COMPLETE_TURN_DONE.get(memoKey)!.result as object), repeated: true };

  const need = (scope: string, part: string) => { if (!ctx.scopes.includes(scope)) throw new AgentError(`Sem permissão para ${part} (escopo ${scope}).`); };
  const steps: Array<{ part: string; ok: boolean; detail?: unknown; error?: string }> = [];
  const result: Record<string, unknown> = { lead_id: lead.id, steps };
  const run = async (part: string, scope: string | null, fn: () => Promise<unknown>) => {
    try {
      if (scope) need(scope, part);
      steps.push({ part, ok: true, detail: await fn() });
      return true;
    } catch (e) {
      steps.push({ part, ok: false, error: e instanceof Error ? e.message : 'Falha.' });
      return false;
    }
  };
  const newIncoming = async () => {
    const { data: st } = await db().from('agent_lead_state').select('read_through_at').eq('lead_id', lead.id).eq('master_id', ctx.masterId).maybeSingle();
    if (!st?.read_through_at) return false;
    const { data } = await db().from('lead_activities').select('id').eq('lead_id', lead.id).eq('type', 'contact').ilike('title', '%recebid%').gt('timestamp', st.read_through_at).limit(1);
    return Boolean(data?.length);
  };

  const blocks = (Array.isArray(p.messages) ? p.messages : []).slice(0, 8);
  let aborted = false;
  for (let i = 0; i < blocks.length; i++) {
    if (p.abortIfNewMessage !== false && await newIncoming()) {
      aborted = true;
      result.aborted = { reason: 'novas_mensagens_do_cliente', sent: i, skipped: blocks.length - i };
      const pack = await leadPackage(ctx.masterId, lead.id, ctx.agentId).catch(() => null);
      if (pack) {
        result.package = pack.package;
        if (pack.cursor) await db().from('agent_lead_state').update({ read_through_at: pack.cursor }).eq('lead_id', lead.id).eq('master_id', ctx.masterId);
      }
      break;
    }
    if (i > 0) await sleep(COMPLETE_TURN_PAUSE_MS);
    const b = blocks[i] || {};
    const ok = b.url || b.type && b.type !== 'text'
      ? await run(`mensagem ${i + 1}`, 'whatsapp:send', () => sendWhatsAppMedia(ctx, lead.id, { type: String(b.type || 'image'), url: b.url, caption: b.caption || b.text, fileName: b.fileName, contentType: b.contentType, numberId: p.numberId }))
      : await run(`mensagem ${i + 1}`, 'whatsapp:send', () => sendWhatsAppText(ctx, lead.id, String(b.text || ''), p.numberId));
    if (!ok) { result.stopped_at = `mensagem ${i + 1}`; break; }
  }
  if (aborted || result.stopped_at) { result.done = false; return result; }

  const steady = async (part: string, scope: string | null, fn: () => Promise<unknown>) => { if (!result.stopped_at && !(await run(part, scope, fn))) result.stopped_at = part; };
  if (p.fields && Object.keys(p.fields).length || p.customFields) await steady('ficha', 'leads:write', () => updateLead(ctx, lead.id, p.fields || {}, p.customFields));
  if (typeof p.agentContext === 'string' && p.agentContext.trim()) {
    await steady('contexto_do_agente', 'leads:write', async () => {
      const { error } = await db().from('lead_agent_context').upsert({ lead_id: lead.id, agent_id: ctx.agentId, master_id: ctx.masterId, text: p.agentContext!.trim().slice(0, 4000), updated_at: new Date().toISOString() }, { onConflict: 'lead_id,agent_id' });
      if (error) throw new AgentError('Não foi possível salvar o seu contexto.');
      return { saved: true };
    });
  }
  if (p.note && String(p.note).trim()) await steady('nota', 'activities:write', () => addNote(ctx, lead.id, String(p.note)));
  if (p.moveToStage) await steady('etapa', 'leads:write', () => moveLeadStage(ctx, lead.id, p.moveToStage!, p.lossReason));
  if (p.nextTask && typeof p.nextTask === 'object') {
    const t = p.nextTask;
    await steady('proxima_tarefa', 'tasks:write', () => createTask(ctx, lead.id, { title: t.title, description: t.description, dueDate: t.due_date, dueTime: t.due_time, type: t.type, priority: t.priority, wakeMe: t.wake_me, cancelOn: t.cancel_on, agreedWithLead: t.agreed_with_lead }));
  }
  if (!result.stopped_at) {
    if (p.close) await steady('encerrar_conversa', 'activities:write', () => closeConversation(ctx, lead.id));
    else await steady('encerrar_vez', null, () => endTurn(ctx, lead.id));
  }
  result.done = !result.stopped_at;
  if (memoKey && result.done) COMPLETE_TURN_DONE.set(memoKey, { at: Date.now(), result });
  return result;
}

/** Em espera: a equipe atende, mas demorou ou deixou o cliente sem resposta. O agente assume e passa a responder. */
export async function takeOver(ctx: AgentCtx, leadRef: string, reason?: string) {
  const lead = await loadLead(ctx, leadRef);
  const motivo = String(reason || '').trim().slice(0, 300);
  if (!motivo) throw new AgentError('Informe o motivo (ex.: cliente sem resposta há 6 minutos).');
  const { data: st } = await db().from('agent_lead_state').select('agent_id, owner, state').eq('lead_id', lead.id).eq('master_id', ctx.masterId).maybeSingle();
  if (st?.owner === 'bot' && st.agent_id === ctx.agentId) return { lead_id: lead.id, taken_over: true, already: true };
  if (!st || st.agent_id !== ctx.agentId) throw new AgentError('Você não está vinculado a este lead.');
  if (st.state !== 'standby') throw new AgentError('A equipe tirou você deste lead. Só volta quando reativarem.');
  const rules = await leadRules(ctx.masterId, lead);
  if (typeof rules.standby_minutes === 'number') {
    throw new AgentError(`Neste funil quem decide é o F5: se a equipe deixar o cliente sem resposta por ${rules.standby_minutes} min, o lead passa para você e chega o evento "lead.auto_assumed". Até lá, não aja.`);
  }
  const { data, error } = await db().rpc('f5_agent_take_over', { p_lead: lead.id, p_agent: ctx.agentId, p_reason: 'assumiu_espera' });
  const row = Array.isArray(data) ? data[0] : data;
  if (error || !row?.lead_id) throw new AgentError('Não foi possível assumir agora. Tente de novo.');
  await insertActivity(ctx, lead.id, { type: 'note', title: 'Agente de IA assumiu o atendimento', text: motivo });
  return { lead_id: lead.id, taken_over: true, next: 'Leia get_conversation e responda o cliente.' };
}

/** Passa para a equipe: cria tarefa e para de agir no lead. O cliente não é avisado. */
export async function handoffToHuman(ctx: AgentCtx, leadRef: string, p: { kind?: string; summary?: string; dueDate?: string; target?: string }) {
  const lead = await loadLead(ctx, leadRef);
  await assertOwnership(ctx, lead.id, false, true);
  if (!String(p.summary || '').trim()) throw new AgentError('Informe um resumo do que a equipe precisa fazer.');
  if (p.target) {
    const allowed = (await leadRules(ctx.masterId, lead)).handoff_targets || [];
    if (!allowed.includes(p.target as any)) throw new AgentError(`Destino "${p.target}" não liberado neste funil. Liberados: ${allowed.join(', ') || 'nenhum (use sem target)'}.`);
  }
  const r = await handoffLead({ masterId: ctx.masterId, agentId: ctx.agentId, leadId: lead.id, reason: 'agente_pediu', kind: p.kind as HandoffKind, summary: p.summary, dueDate: p.dueDate, target: p.target });
  waitUntil(pump(ctx.masterId, ctx.agentId).catch(e => console.error('[mcp] pump', e)));
  return { lead_id: lead.id, task_id: r.task_id, handed_off: true };
}

/* ───────────────────────────── Campanhas de follow-up (conversa com o gestor) ─────────────────────────────
 * O agente monta o rascunho; quem inicia é sempre a pessoa, na tela (não existe ferramenta para iniciar).
 * Só campanhas do próprio agente, na própria conta e nos funis dele.
 */

async function ownCampaign(ctx: AgentCtx, id: string) {
  if (!isUuid(id)) throw new AgentError('Campanha inválida.');
  const campaign = await loadCampaign(ctx.masterId, id).catch(() => null);
  if (!campaign || campaign.agent_id !== ctx.agentId || !funnelIdsOf(ctx).includes(campaign.funnel_id)) throw new AgentError('Campanha não encontrada.');
  return campaign;
}

const campaignSafe = async <T>(run: () => Promise<T>): Promise<T> => {
  try { return await run(); } catch (e) { throw e instanceof CampaignError ? new AgentError(e.message) : e; }
};

export const getCampaignContext = (ctx: AgentCtx, campaignId: string) => campaignSafe(async () => {
  const campaign = await ownCampaign(ctx, campaignId);
  return {
    campaign: { id: campaign.id, name: campaign.name, status: campaign.status, draft: campaign.config, missing: missingToStart(campaign.config) },
    ...(await campaignContext(campaign)),
    draft_format: DEFAULT_CONFIG,
  };
});

export const previewAudience = (ctx: AgentCtx, campaignId: string, filters: unknown) => campaignSafe(async () => {
  const campaign = await ownCampaign(ctx, campaignId);
  const config = mergeConfig(campaign.config, filters ? { filters } : {});
  const out = await audience(campaign, config);
  return {
    total: out.eligible.length,
    left_out: Object.entries(out.skipped).map(([k, n]) => ({ reason: SKIP_LABELS[k] || k, total: n })),
    sample: out.eligible.slice(0, 15).map(l => ({ id: l.id, code: l.code, name: l.name, stage: l.stage, last_message_at: l.last_message_at })),
  };
});

export const saveCampaignDraft = (ctx: AgentCtx, campaignId: string, draft: unknown, name?: string) => campaignSafe(async () => {
  await assertNotPlanning(ctx);
  const campaign = await ownCampaign(ctx, campaignId);
  // quem restringe o público a leads escolhidos na tela é a pessoa; o agente só pode retirar
  const patch: any = draft && typeof draft === 'object' ? { ...(draft as any) } : {};
  delete patch.leadIds;
  const config = await saveDraft(campaign, patch, name);
  const out = await audience(campaign, config);
  return { saved: true, draft: config, audience_total: out.eligible.length, missing: missingToStart(config), next: 'Quem inicia é a pessoa, pelo botão "Iniciar campanha" na tela.' };
});

/** Conversa em que a resposta entra: a da sessão informada; sem ela, a de quem está com a vez ou falou por último. */
async function chatThread(ctx: AgentCtx, session?: string): Promise<{ userId: string; sessionId: string | null }> {
  const base = () => db().from('agent_chat_messages').select('thread_user_id, session_id').eq('master_id', ctx.masterId).eq('agent_id', ctx.agentId)
    .eq('author', 'user').order('created_at', { ascending: false }).limit(1);
  if (session) {
    if (!isUuid(session)) throw new AgentError('Sessão inválida.');
    const { data } = await base().eq('session_id', session);
    if (!data?.[0]?.thread_user_id) throw new AgentError('Essa conversa foi encerrada ou apagada. Não responda a ela.');
    return { userId: data[0].thread_user_id, sessionId: session };
  }
  const { data: live } = await db().from('agent_chat_sessions').select('user_id, session_id').eq('master_id', ctx.masterId).eq('agent_id', ctx.agentId).maybeSingle();
  if (live) return { userId: live.user_id, sessionId: live.session_id };
  const { data } = await base();
  if (!data?.[0]?.thread_user_id) throw new AgentError('Não há conversa aberta. Para avisar alguém use notify_collaborator.');
  return { userId: data[0].thread_user_id, sessionId: data[0].session_id };
}

async function assertNotPlanning(ctx: AgentCtx) {
  const { data } = await db().from('agent_chat_sessions').select('user_id, mode, last_activity_at').eq('master_id', ctx.masterId).eq('agent_id', ctx.agentId).maybeSingle();
  if (data && Date.now() - new Date(data.last_activity_at).getTime() < 10 * 60_000) {
    // quem foi liberado pela Diretoria só conversa e treina
    const { data: guest } = await db().from('agent_chat_access').select('level').eq('master_id', ctx.masterId).eq('agent_id', ctx.agentId).eq('user_id', data.user_id).maybeSingle();
    if (guest) throw new AgentError('Pedido de uma pessoa da equipe: campanhas são só da Diretoria.');
  }
  if (data && data.mode !== 'chat' && Date.now() - new Date(data.last_activity_at).getTime() < 10 * 60_000) {
    throw new AgentError('Conversa em modo plano ou treino: não execute. A pessoa precisa sair do modo antes.');
  }
}

/** Resposta à Diretoria no chat do agente. `campaign` anexa o cartão da campanha à mensagem. */
export async function replyChat(ctx: AgentCtx, text: string, options?: unknown, campaignId?: string, session?: string) {
  const body = String(text || '').trim().slice(0, 4000);
  if (!body) throw new AgentError('Mensagem vazia.');
  const campaign = campaignId ? await ownCampaign(ctx, campaignId) : null;
  const chips = Array.isArray(options) ? options.map(o => String(o ?? '').trim().slice(0, 80)).filter(Boolean).slice(0, 12) : [];
  const thread = await chatThread(ctx, session);
  const { error } = await db().from('agent_chat_messages').insert({
    master_id: ctx.masterId, agent_id: ctx.agentId, author: 'agent', author_name: ctx.agentName, text: body,
    options: chips.length ? chips : null, campaign_id: campaign?.id || null, thread_user_id: thread.userId, session_id: thread.sessionId,
  });
  if (error) throw new AgentError('Falha ao responder no chat.');
  // enquanto o agente responde, a vez continua com a mesma pessoa
  await db().from('agent_chat_sessions').update({ last_activity_at: new Date().toISOString() })
    .eq('master_id', ctx.masterId).eq('agent_id', ctx.agentId).eq('user_id', thread.userId);
  // conversa direta pelo WhatsApp: a mesma resposta sai pelo número do Fiore (import tardio evita ciclo entre os módulos)
  const { forwardDirectReply } = await import('./fiore.js');
  const whatsapp = await forwardDirectReply(ctx.masterId, ctx.agentId, ctx.agentName, thread.userId, body, chips, Boolean(campaign))
    .catch((e: any) => { console.error('[fiore] conversa direta', e?.message); return false; });
  return { sent: true, ...(whatsapp ? { delivered_to_whatsapp: true } : {}) };
}

/* ───────────── Memória do agente ───────────── */

/** A memória só muda enquanto alguém da Diretoria está em modo treino: mensagem de cliente não ensina o agente. */
async function trainingSession(ctx: AgentCtx) {
  const { data } = await db().from('agent_chat_sessions').select('mode, user_name, session_id, last_activity_at')
    .eq('master_id', ctx.masterId).eq('agent_id', ctx.agentId).maybeSingle();
  if (!data || data.mode !== 'train' || Date.now() - new Date(data.last_activity_at).getTime() >= 10 * 60_000) {
    throw new AgentError('A memória só pode ser alterada no modo treino (/treino), no chat com a Diretoria.');
  }
  return data;
}

export async function getKnowledge(ctx: AgentCtx, search?: string) {
  const { data, error } = await db().from('agent_knowledge').select('id, title, content, attachments, updated_at')
    .eq('master_id', ctx.masterId).eq('agent_id', ctx.agentId).order('updated_at', { ascending: false }).limit(300);
  if (error) throw new AgentError('Falha ao ler a memória.');
  const term = String(search || '').trim().toLowerCase();
  return (data || []).filter((k: any) => !term || `${k.title}\n${k.content}`.toLowerCase().includes(term));
}

export async function saveKnowledge(ctx: AgentCtx, k: { id?: string; title?: string; content?: string; files?: unknown }) {
  const session = await trainingSession(ctx);
  const title = String(k.title || '').trim().slice(0, 160);
  const content = String(k.content || '').trim().slice(0, 20_000);
  if (!title || !content) throw new AgentError('Informe title e content.');
  // só anexos que a pessoa mandou no chat deste agente
  const wanted = Array.isArray(k.files) ? k.files.map(String) : [];
  let attachments: unknown[] | undefined;
  if (wanted.length) {
    const { data } = await db().from('agent_chat_messages').select('attachments').eq('master_id', ctx.masterId).eq('agent_id', ctx.agentId)
      .eq('session_id', session.session_id).eq('author', 'user');
    attachments = (data || []).flatMap((m: any) => m.attachments || []).filter((f: any) => wanted.includes(f.url)).slice(0, 10);
  }
  const row = { title, content, taught_by_name: session.user_name, updated_at: new Date().toISOString(), ...(attachments ? { attachments } : {}) };
  if (k.id) {
    if (!isUuid(k.id)) throw new AgentError('Registro inválido.');
    const { data } = await db().from('agent_knowledge').update(row).eq('id', k.id).eq('master_id', ctx.masterId).eq('agent_id', ctx.agentId).select('id').maybeSingle();
    if (!data) throw new AgentError('Registro não encontrado.');
    return { saved: data.id };
  }
  const { count } = await db().from('agent_knowledge').select('id', { count: 'exact', head: true }).eq('master_id', ctx.masterId).eq('agent_id', ctx.agentId);
  if ((count || 0) >= 300) throw new AgentError('Memória cheia: atualize um registro existente.');
  const { data, error } = await db().from('agent_knowledge').insert({ ...row, master_id: ctx.masterId, agent_id: ctx.agentId }).select('id').single();
  if (error || !data) throw new AgentError('Falha ao guardar.');
  return { saved: data.id };
}

export async function forgetKnowledge(ctx: AgentCtx, id: string) {
  await trainingSession(ctx);
  if (!isUuid(id)) throw new AgentError('Registro inválido.');
  await db().from('agent_knowledge').delete().eq('id', id).eq('master_id', ctx.masterId).eq('agent_id', ctx.agentId);
  return { forgotten: id };
}

/** Pessoas da conta que o agente pode avisar. */
export async function listCollaborators(ctx: AgentCtx) {
  const { data } = await db().from('collaborators').select('id, name, role, active, is_agent')
    .or(`master_id.eq.${ctx.masterId},id.eq.${ctx.masterId}`).order('name').limit(500);
  return (data || []).filter((c: any) => !c.is_agent && c.active !== false).map((c: any) => ({ id: c.id, name: c.name, role: c.role }));
}

/** Aviso do agente para um colaborador: aparece como conversa dele, que não pode responder (só Diretoria/Master). */
export async function notifyCollaborator(ctx: AgentCtx, collaboratorId: string, text: string, leadRef?: string) {
  const body = String(text || '').trim().slice(0, 2000);
  if (!body) throw new AgentError('Mensagem vazia.');
  const person = isUuid(collaboratorId) ? (await listCollaborators(ctx)).find(p => p.id === collaboratorId) : null;
  if (!person) throw new AgentError('Colaborador não encontrado. Use list_collaborators (ou sdr_id do lead).');
  const lead = leadRef ? await loadLead(ctx, leadRef, 'id') : null;
  const { count } = await db().from('agent_chat_messages').select('id', { count: 'exact', head: true })
    .eq('master_id', ctx.masterId).eq('agent_id', ctx.agentId).eq('kind', 'notice').gt('created_at', new Date(Date.now() - 3_600_000).toISOString());
  if ((count || 0) >= 40) throw new AgentError('Limite de avisos por hora atingido.');
  const { error } = await db().from('agent_chat_messages').insert({
    master_id: ctx.masterId, agent_id: ctx.agentId, author: 'agent', author_name: ctx.agentName, text: body,
    kind: 'notice', thread_user_id: person.id, lead_id: lead?.id || null,
  });
  if (error) throw new AgentError('Falha ao enviar o aviso.');
  return { sent: true, to: person.name };
}

export const createCampaign = (ctx: AgentCtx, funnelId: string, name?: string) => campaignSafe(async () => {
  await assertNotPlanning(ctx);
  const funnel = ctx.funnels.find(f => f.id === funnelId);
  if (!funnel) throw new AgentError('Escolha um dos seus funis (ids em whoami).');
  if (ctx.mode !== 'comercial') throw new AgentError('Campanhas estão disponíveis só nos funis comerciais.');
  const { data, error } = await db().from('followup_campaigns').insert({
    master_id: ctx.masterId, funnel_id: funnel.id, agent_id: ctx.agentId, created_by_name: ctx.agentName,
    name: String(name || '').trim().slice(0, 120) || 'Nova campanha',
    // na branch de testes os números são reais: começa em simulação
    config: mergeConfig(DEFAULT_CONFIG, { simulate: (process.env.VITE_SUPABASE_URL || '').includes('zwozhktkapedthteckai') }),
  }).select('id').single();
  if (error || !data) throw new AgentError('Falha ao criar a campanha.');
  // sem conversa aberta, o rascunho fica listado mesmo assim
  await replyChat(ctx, `Abri o rascunho da campanha no funil "${funnel.name}".`, undefined, data.id).catch(() => undefined);
  return { campaign: data.id, next: 'Use get_campaign_context e vá perguntando ao gestor com reply_chat.' };
});

export async function listCampaigns(ctx: AgentCtx) {
  const { data } = await db().from('followup_campaigns').select('id, name, status, pause_reason, funnel_id, created_at')
    .eq('master_id', ctx.masterId).eq('agent_id', ctx.agentId).in('funnel_id', funnelIdsOf(ctx)).order('created_at', { ascending: false }).limit(20);
  const ids = (data || []).map((c: any) => c.id);
  const { data: targets } = ids.length ? await db().from('followup_targets').select('campaign_id, status, steps_sent').eq('master_id', ctx.masterId).in('campaign_id', ids).limit(10000) : { data: [] as any[] };
  return (data || []).map((c: any) => {
    const mine = (targets || []).filter((t: any) => t.campaign_id === c.id);
    return {
      ...c, leads: mine.length, messages_sent: mine.reduce((n: number, t: any) => n + t.steps_sent, 0),
      replied: mine.filter((t: any) => t.status === 'replied').length, waiting: mine.filter((t: any) => t.status === 'waiting' || t.status === 'queued').length,
    };
  });
}

export async function registerOptOut(ctx: AgentCtx, leadRef: string, reason?: string) {
  const lead = await loadLead(ctx, leadRef, 'id');
  const why = String(reason || 'Pediu para não receber mais mensagens').trim().slice(0, 300);
  await db().from('leads').update({ followup_opt_out_at: new Date().toISOString(), followup_opt_out_reason: why }).eq('id', lead.id).eq('master_id', ctx.masterId);
  await db().from('followup_targets').update({ status: 'exited', reason: 'opt_out', next_at: null, updated_at: new Date().toISOString() })
    .eq('lead_id', lead.id).eq('master_id', ctx.masterId).in('status', ['waiting', 'queued']);
  await insertActivity(ctx, lead.id, { type: 'note', title: 'Cliente pediu para não ser contatado', text: why });
  return { lead_id: lead.id, opt_out: true };
}

/**
 * Guia de campos: o que cada campo da ficha significa (descrição escrita pela empresa no editor de ficha).
 * Escopado aos funis do próprio agente (e ao funil principal de cada um, de onde vêm os campos herdados).
 */
export async function getFieldGuide(ctx: AgentCtx, funnelRef?: string) {
  const own = funnelIdsOf(ctx);
  if (funnelRef && !own.includes(funnelRef)) throw new AgentError('Escolha um dos seus funis (ids em whoami).');
  const ids = funnelRef ? [funnelRef] : own;
  const { data, error } = await db().from('commercial_funnels')
    .select('id, name, parent_funnel_id, custom_fields, duplicate_rule_config')
    .in('id', ids).eq('master_id', ctx.masterId);
  if (error) throw new AgentError('Não consegui ler o guia de campos agora.');
  const parentIds = [...new Set((data || []).map((f: any) => f.parent_funnel_id).filter((p: any) => p && !ids.includes(p)))];
  const parents: any[] = parentIds.length
    ? ((await db().from('commercial_funnels').select('id, name, custom_fields, duplicate_rule_config').in('id', parentIds as string[]).eq('master_id', ctx.masterId)).data || [])
    : [];
  const describe = (f: any) => {
    const layout = f?.duplicate_rule_config?._sheetLayout;
    const custom = (f?.custom_fields || []).filter((c: any) => c.section !== 'origin').map((c: any) => ({
      key: c.id, label: c.label, type: c.type,
      ...(c.options?.length ? { options: c.options } : {}),
      ...(c.required ? { required: true } : {}),
      ...(c.source === 'contract' ? { linked_to_contract: true, read_only: true, contract_data: c.contractKey } : {}),
      description: c.description || null,
    }));
    // campos do sistema: só os que a empresa renomeou ou descreveu
    const native = (layout?.sections || []).flatMap((s: any) => s.fields || [])
      .filter((x: any) => !String(x.key).startsWith('cf_') && !x.removed && (x.description || x.label))
      .map((x: any) => ({ key: x.key, label: x.label || null, description: x.description || null }));
    return { custom_fields: custom, system_fields: native };
  };
  return {
    how_to_use: 'Cada campo traz "description" (para que serve, escrita pela empresa). Leia antes de preencher. Campos personalizados são gravados com update_lead.custom_fields usando a "key". Campo com linked_to_contract vem do contrato e não é editado.',
    funnels: (data || []).map((f: any) => ({
      id: f.id, name: f.name, ...describe(f),
      ...(f.parent_funnel_id ? { inherited_from: parents.find(p => p.id === f.parent_funnel_id) ? { id: f.parent_funnel_id, name: parents.find(p => p.id === f.parent_funnel_id).name, ...describe(parents.find(p => p.id === f.parent_funnel_id)) } : null } : {}),
    })),
  };
}
