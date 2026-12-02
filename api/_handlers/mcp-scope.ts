import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { createHash, randomUUID } from 'crypto';
import { waitUntil } from '@vercel/functions';
import { assignLead, finishTurn, handoffLead, pump, type HandoffKind } from './agent-queue.js';

/**
 * Camada de dados dos agentes de IA (MCP). ÚNICO lugar que acessa o banco em nome de um agente.
 *
 * Isolamento (regra suprema): toda leitura/escrita de lead aplica master_id = ctx.masterId E funnel_id = ctx.funnel.id.
 * - O funil vem do banco (collaborators.agent_funnel_id), nunca do agente: nenhuma função aceita funnel/venue/master como parâmetro.
 * - Ids recebidos são sempre revalidados contra esse filtro duplo; fora dele = "não encontrado".
 * - O client service role é privado deste módulo (não é exportado).
 */

const SUPABASE_URL = process.env.VITE_SUPABASE_URL || '';
const SERVICE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY || '';
const UAZAPI_URL = String(process.env.UAZAPI_SERVER_URL || process.env.VITE_UAZAPI_SERVER_URL || '').trim().replace(/\/$/, '');

let client: SupabaseClient | null = null;
const db = (): SupabaseClient => {
  if (!SUPABASE_URL || !SERVICE_KEY) throw new Error('Servidor sem configuração do banco.');
  if (!client) client = createClient(SUPABASE_URL, SERVICE_KEY, { auth: { persistSession: false, autoRefreshToken: false } });
  return client;
};

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const isUuid = (v: unknown): v is string => typeof v === 'string' && UUID.test(v);

export class AgentError extends Error {}
const notFound = () => new AgentError('Lead não encontrado no seu funil.');

export const ALL_SCOPES = ['leads:read', 'leads:write', 'activities:write', 'tasks:write', 'whatsapp:read', 'whatsapp:send'] as const;
export type Scope = typeof ALL_SCOPES[number];

export interface FunnelStage { id: string; name: string; order?: number; allowedCollaboratorIds?: string[] }

export interface AgentCtx {
  keyId: string;
  masterId: string;
  agentId: string;
  agentName: string;
  agentAvatar: string;
  mode: 'comercial' | 'pos_venda';
  scopes: string[];
  config: { instructions?: string; max_messages_per_hour?: number };
  funnel: { id: string; name: string; venueId: string | null; stages: FunnelStage[]; sendDisabledIds: string[] };
}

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
    .select('id, name, avatar_url, role, master_id, active, is_agent, agent_funnel_id, agent_config')
    .eq('id', key.collaborator_id)
    .eq('master_id', key.master_id)
    .maybeSingle();
  if (!agent || !agent.is_agent || agent.active === false || !isUuid(agent.agent_funnel_id)) return null;
  if (agent.role !== 'comercial' && agent.role !== 'pos_venda') return null;

  const { data: funnel } = await db()
    .from('commercial_funnels')
    .select('id, name, venue_id, master_id, is_post_sale, stages, duplicate_rule_config')
    .eq('id', agent.agent_funnel_id)
    .eq('master_id', key.master_id)
    .maybeSingle();
  if (!funnel) return null;
  const mode = funnel.is_post_sale ? 'pos_venda' : 'comercial';
  if (mode !== agent.role) return null; // área do agente precisa bater com o tipo do funil

  if (!key.last_used_at || Date.now() - new Date(key.last_used_at).getTime() > 60_000) {
    await db().from('collaborator_api_keys').update({ last_used_at: new Date().toISOString() }).eq('id', key.id);
  }

  const stages: FunnelStage[] = (Array.isArray(funnel.stages) ? funnel.stages : [])
    .filter((s: any) => s && typeof s.id === 'string')
    .map((s: any) => ({ id: s.id, name: String(s.name || s.id), order: s.order, allowedCollaboratorIds: Array.isArray(s.allowedCollaboratorIds) ? s.allowedCollaboratorIds : [] }));

  return {
    keyId: key.id,
    masterId: key.master_id,
    agentId: agent.id,
    agentName: agent.name,
    agentAvatar: agent.avatar_url || '',
    mode,
    scopes: Array.isArray(key.scopes) ? key.scopes : [],
    config: (agent.agent_config && typeof agent.agent_config === 'object') ? agent.agent_config : {},
    funnel: {
      id: funnel.id,
      name: funnel.name,
      venueId: funnel.venue_id || null,
      stages,
      sendDisabledIds: (funnel.duplicate_rule_config?._sendDisabledSourceIds || []) as string[],
    },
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
const LEAD_DETAIL_COLS = `${LEAD_LIST_COLS}, email, event_type, estimated_guests, desired_period, interest_service, estimated_budget, profession, notes, tags, custom_field_values, created_at, venue_id, source_id, contact_id, sdr_name, closer_name, assigned_to`;

/** Lead do funil do agente (por UUID ou código LEAD-...). Fora do funil = erro "não encontrado". */
async function loadLead(ctx: AgentCtx, leadRef: string, cols = 'id'): Promise<any> {
  const ref = String(leadRef || '').trim();
  if (!ref) throw notFound();
  let q = db().from('leads').select(cols).eq('master_id', ctx.masterId).eq('funnel_id', ctx.funnel.id);
  const code = ref.toUpperCase();
  q = UUID.test(ref) ? q.eq('id', ref) : q.eq('code', code);
  const { data } = await q.maybeSingle();
  if (!data) throw notFound();
  return data;
}

/* ───────────────────────────── Posse do lead (bot x humano) ───────────────────────────── */

/** Escrita/envio só no lead vinculado a ESTE bot e que não esteja com um humano. */
async function assertOwnership(ctx: AgentCtx, leadId: string) {
  const state = await assignLead(leadId);
  if (!state) return;
  if (state.agent_id !== ctx.agentId) throw new AgentError('Este lead é atendido por outro agente deste funil.');
  if (state.owner !== 'bot') throw new AgentError('Este lead está com uma pessoa da equipe. Não aja nele; só volta para você quando liberarem.');
}

/** Um cliente por vez: com outro lead em atendimento, só pode enviar para quem acabou de ser atendido (continuação). */
async function assertTurn(ctx: AgentCtx, leadId: string) {
  const { data: active } = await db().from('agent_queue').select('lead_id').eq('master_id', ctx.masterId).eq('agent_id', ctx.agentId).eq('status', 'active').maybeSingle();
  if (!active || active.lead_id === leadId) return;
  const { data: recent } = await db().from('agent_queue').select('id').eq('agent_id', ctx.agentId).eq('lead_id', leadId)
    .eq('status', 'done').gte('finished_at', new Date(Date.now() - 90_000).toISOString()).limit(1);
  if (recent?.length) return;
  throw new AgentError('Você está atendendo outro cliente agora. Responda ou chame finish_turn nele antes de falar com este.');
}

async function ownershipOf(ctx: AgentCtx, leadIds: string[]) {
  if (leadIds.length === 0) return new Map<string, string>();
  const { data } = await db().from('agent_lead_state').select('lead_id, agent_id, owner').eq('master_id', ctx.masterId).in('lead_id', leadIds);
  return new Map<string, string>((data || []).map((s: any) => [s.lead_id, s.owner === 'human' ? 'humano' : s.agent_id === ctx.agentId ? 'voce' : 'outro_agente']));
}

const stageName = (ctx: AgentCtx, id?: string | null) => ctx.funnel.stages.find(s => s.id === id)?.name || id || '';

export async function listLeads(ctx: AgentCtx, p: { stageId?: string; search?: string; unreadOnly?: boolean; includeArchived?: boolean; limit?: number; offset?: number }) {
  const limit = Math.min(Math.max(Number(p.limit) || 25, 1), 100);
  const offset = Math.max(Number(p.offset) || 0, 0);
  let q = db().from('leads').select(LEAD_LIST_COLS).eq('master_id', ctx.masterId).eq('funnel_id', ctx.funnel.id);
  if (!p.includeArchived) q = q.or('is_archived.is.null,is_archived.eq.false');
  if (p.stageId) q = q.eq('stage', p.stageId);
  if (p.unreadOnly) q = q.gt('unread_count', 0);
  if (p.search) {
    const s = String(p.search).replace(/[%,()]/g, ' ').trim().slice(0, 60);
    if (s) q = q.or(`name.ilike.%${s}%,phone.ilike.%${s.replace(/\D/g, '') || s}%,code.ilike.%${s}%`);
  }
  const { data, error } = await q.order('last_message_at', { ascending: false, nullsFirst: false }).range(offset, offset + limit - 1);
  if (error) throw new AgentError('Falha ao listar leads.');
  // Prévia da última mensagem é conteúdo de WhatsApp: só com a permissão de leitura de conversas
  const canSeeChat = ctx.scopes.includes('whatsapp:read');
  const owners = await ownershipOf(ctx, (data || []).map((l: any) => l.id));
  return (data || []).map((l: any) => {
    const row = { ...l, stage_name: stageName(ctx, l.stage), atendimento: owners.get(l.id) || 'sem_vinculo' };
    if (!canSeeChat) delete row.last_message_text;
    return row;
  });
}

export async function getLead(ctx: AgentCtx, leadRef: string) {
  const lead = await loadLead(ctx, leadRef, LEAD_DETAIL_COLS);
  const { data: acts } = await db()
    .from('lead_activities')
    .select('type, title, text, author_name, timestamp')
    .eq('lead_id', lead.id)
    .neq('type', 'contact')
    .order('timestamp', { ascending: false })
    .limit(15);
  const { data: tasks } = await db()
    .from('admin_tasks')
    .select('id, title, status, due_date, due_time, type')
    .eq('master_id', ctx.masterId)
    .eq('lead_id', lead.id)
    .neq('status', 'completed')
    .limit(10);
  const owners = await ownershipOf(ctx, [lead.id]);
  const out = { ...lead, stage_name: stageName(ctx, lead.stage), atendimento: owners.get(lead.id) || 'sem_vinculo', recent_history: acts || [], open_tasks: tasks || [] };
  if (!ctx.scopes.includes('whatsapp:read')) delete out.last_message_text;
  return out;
}

export async function getConversation(ctx: AgentCtx, leadRef: string, p: { limit?: number; before?: string }) {
  const lead = await loadLead(ctx, leadRef, 'id, name');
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
    messages: (data || []).reverse().map((m: any) => ({
      id: m.id,
      at: m.timestamp,
      direction: /enviad/i.test(m.title || '') ? 'outgoing' : 'incoming',
      author: m.author_name,
      type: m.message_type || 'text',
      text: String(m.text || '').replace(/^\[media:[^\]]*\]\s*/, '[mídia] ').slice(0, 4000),
      status: m.status,
    })),
  };
}

/** Campos que o agente pode preencher. Nunca funil, unidade, Master, responsável nem dados de venda. */
const UPDATABLE: Record<string, string> = {
  name: 'name', email: 'email', event_type: 'event_type', event_date: 'event_date', estimated_guests: 'estimated_guests',
  desired_period: 'desired_period', interest_service: 'interest_service', estimated_budget: 'estimated_budget',
  profession: 'profession', temperature: 'temperature', notes: 'notes', tags: 'tags',
};

export async function updateLead(ctx: AgentCtx, leadRef: string, fields: Record<string, unknown>, customFields?: Record<string, unknown>) {
  const lead = await loadLead(ctx, leadRef, 'id, custom_field_values');
  await assertOwnership(ctx, lead.id);
  const payload: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(fields || {})) {
    if (!(k in UPDATABLE) || v === undefined) continue;
    if (k === 'event_date' && v !== null && !/^\d{4}-\d{2}-\d{2}$/.test(String(v))) throw new AgentError('event_date deve ser AAAA-MM-DD.');
    if (k === 'tags' && v !== null && !Array.isArray(v)) throw new AgentError('tags deve ser uma lista de textos.');
    payload[UPDATABLE[k]] = typeof v === 'string' ? v.slice(0, 2000) : v;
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
  const { error } = await db().from('leads').update(payload).eq('id', lead.id).eq('master_id', ctx.masterId).eq('funnel_id', ctx.funnel.id);
  if (error) throw new AgentError('Falha ao atualizar o lead.');
  return { lead_id: lead.id, updated: Object.keys(payload).filter(k => k !== 'updated_at') };
}

async function insertActivity(ctx: AgentCtx, leadId: string, a: { type: string; title: string; text: string; metadata?: Record<string, unknown>; status?: string; messageId?: string }) {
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
  const { error } = await db().from('lead_activities').insert(row);
  if (error && a.messageId && error.code === '23505') {
    // O eco do webhook gravou primeiro: assume a autoria do agente na mesma mensagem
    await db().from('lead_activities')
      .update({ author_name: ctx.agentName, author_id: ctx.agentId, author_avatar_url: ctx.agentAvatar, title: a.title })
      .eq('lead_id', leadId).eq('metadata->>messageId', a.messageId);
    return;
  }
  if (error) throw new AgentError('Falha ao registrar no histórico.');
}

export async function moveLeadStage(ctx: AgentCtx, leadRef: string, stageId: string) {
  const lead = await loadLead(ctx, leadRef, 'id, stage');
  await assertOwnership(ctx, lead.id);
  const target = ctx.funnel.stages.find(s => s.id === stageId);
  if (!target) throw new AgentError('Etapa inexistente no seu funil. Use whoami para ver as etapas.');
  if (target.allowedCollaboratorIds?.length && !target.allowedCollaboratorIds.includes(ctx.agentId)) {
    throw new AgentError('Você não tem permissão para mover leads para esta etapa.');
  }
  if (lead.stage === stageId) return { lead_id: lead.id, stage: stageId, stage_name: target.name, changed: false };
  const now = new Date().toISOString();
  const { error } = await db().from('leads').update({ stage: stageId, updated_at: now })
    .eq('id', lead.id).eq('master_id', ctx.masterId).eq('funnel_id', ctx.funnel.id);
  if (error) throw new AgentError('Falha ao mover o lead.');
  // Jornada do lead (mesma regra de leadService.recordStageChange)
  await db().from('lead_stage_history').update({ left_at: now }).eq('lead_id', lead.id).eq('master_id', ctx.masterId).is('left_at', null);
  await db().from('lead_stage_history').insert({
    master_id: ctx.masterId, lead_id: lead.id, funnel_id: ctx.funnel.id, stage_id: stageId, stage_name: target.name,
    entered_at: now, moved_by_id: ctx.agentId, moved_by_name: ctx.agentName,
  });
  await insertActivity(ctx, lead.id, {
    type: 'status_change',
    title: 'Etapa alterada',
    text: `${stageName(ctx, lead.stage)} → ${target.name}`,
    metadata: { fromStage: lead.stage, toStage: stageId },
  });
  return { lead_id: lead.id, stage: stageId, stage_name: target.name, changed: true };
}

export async function addNote(ctx: AgentCtx, leadRef: string, text: string) {
  const clean = String(text || '').trim().slice(0, 4000);
  if (!clean) throw new AgentError('Nota vazia.');
  const lead = await loadLead(ctx, leadRef);
  await assertOwnership(ctx, lead.id);
  await insertActivity(ctx, lead.id, { type: 'note', title: 'Nota do agente de IA', text: clean });
  return { lead_id: lead.id, saved: true };
}

/** Equipe que pode receber tarefas: o próprio agente e quem tem acesso ao funil do agente. */
export async function listTeam(ctx: AgentCtx) {
  const { data: f } = await db().from('commercial_funnels')
    .select('allowed_collaborator_ids, team_member_ids, closer_ids, assigned_sdr_ids')
    .eq('id', ctx.funnel.id).eq('master_id', ctx.masterId).maybeSingle();
  const ids = new Set<string>([ctx.agentId]);
  for (const k of ['allowed_collaborator_ids', 'team_member_ids', 'closer_ids', 'assigned_sdr_ids'] as const) {
    for (const id of ((f as any)?.[k] || []) as string[]) if (isUuid(id)) ids.add(id);
  }
  const { data } = await db().from('collaborators').select('id, name, role, is_agent, active')
    .eq('master_id', ctx.masterId).in('id', Array.from(ids));
  return (data || []).filter((c: any) => c.active !== false).map((c: any) => ({ id: c.id, name: c.name, role: c.role, is_agent: !!c.is_agent }));
}

export async function createTask(ctx: AgentCtx, leadRef: string, t: { title: string; description?: string; dueDate?: string; dueTime?: string; type?: string; priority?: string; assignToId?: string }) {
  const lead = await loadLead(ctx, leadRef, 'id, venue_id');
  await assertOwnership(ctx, lead.id);
  const title = String(t.title || '').trim().slice(0, 200);
  if (!title) throw new AgentError('Título obrigatório.');
  if (t.dueDate && !/^\d{4}-\d{2}-\d{2}$/.test(t.dueDate)) throw new AgentError('dueDate deve ser AAAA-MM-DD.');
  if (t.dueTime && !/^\d{2}:\d{2}$/.test(t.dueTime)) throw new AgentError('dueTime deve ser HH:MM.');
  let assignee = ctx.agentId;
  if (t.assignToId) {
    const team = await listTeam(ctx);
    if (!team.some(m => m.id === t.assignToId)) throw new AgentError('Responsável fora da equipe do seu funil. Use list_team.');
    assignee = t.assignToId;
  }
  const types = ['call', 'meeting', 'tasting', 'followup', 'document', 'general'];
  const priorities = ['none', 'low', 'normal', 'medium', 'high', 'urgent'];
  const id = randomUUID();
  const { error } = await db().from('admin_tasks').insert({
    id,
    master_id: ctx.masterId,
    lead_id: lead.id,
    venue_id: lead.venue_id || ctx.funnel.venueId,
    title,
    description: t.description ? String(t.description).slice(0, 4000) : null,
    due_date: t.dueDate || null,
    due_time: t.dueTime || null,
    status: 'todo',
    priority: priorities.includes(String(t.priority)) ? t.priority : 'normal',
    type: types.includes(String(t.type)) ? t.type : 'general',
    created_by_id: ctx.agentId,
    created_by_name: ctx.agentName,
    assigned_to_ids: [assignee],
    custom_properties: { masterId: ctx.masterId, createdVia: 'ai_agent' },
  });
  if (error) throw new AgentError('Falha ao criar a tarefa.');
  await insertActivity(ctx, lead.id, { type: 'task_created', title: 'Tarefa criada', text: title, metadata: { taskId: id } });
  // A tela só gera notificação com alguém logado: o servidor avisa o responsável (se for uma pessoa)
  if (assignee !== ctx.agentId) {
    await db().from('notifications').upsert({
      master_id: ctx.masterId, venue_id: lead.venue_id || ctx.funnel.venueId, recipient_id: assignee, type: 'task', title: 'Nova tarefa',
      body: title, entity_type: 'task', entity_id: id, payload: { taskId: id, leadId: lead.id }, dedupe_key: `task:${id}`,
    }, { onConflict: 'recipient_id,dedupe_key', ignoreDuplicates: true });
  }
  return { task_id: id, lead_id: lead.id, assigned_to: assignee };
}

/** Contrato do lead (somente leitura; contrato aprovado é imutável). Só para agente de pós-venda. */
export async function getContract(ctx: AgentCtx, leadRef: string) {
  const lead = await loadLead(ctx, leadRef, 'id');
  const { data } = await db().from('contracts')
    .select('contract_code, approval_status, event_type, event_title, event_date, event_time, guest_count, package_name, handover_notes, closed_at')
    .eq('master_id', ctx.masterId)
    .or(`lead_id.eq.${lead.id},origin_lead_id.eq.${lead.id}`)
    .neq('approval_status', 'canceled')
    .order('created_at', { ascending: false })
    .limit(3);
  return { lead_id: lead.id, contracts: data || [] };
}

/* ───────────────────────────── WhatsApp ───────────────────────────── */

async function messagingPaused(): Promise<boolean> {
  const { data } = await db().from('system_feature_flags').select('status').eq('feature_id', 'whatsapp_messaging').maybeSingle();
  return data?.status === 'disabled' || data?.status === 'coming_soon';
}

const tokenOf = (s: any): string =>
  String(s?.whatsapp_instance_id || s?.configuration?.instanceToken || s?.configuration?.token || s?.configuration?.instanceKey || '').trim();
const isFinance = (s: any) => s?.configuration?.role === 'financeiro' || String(s?.name || '').startsWith('Financeiro • ');

function normalizeNumber(phone: string): string {
  const t = String(phone || '').trim();
  if (t.includes('@lid')) return t;
  const clean = t.replace(/@.*$/, '').replace(/\D/g, '');
  if (!clean) return '';
  if (clean.length >= 14 && clean.startsWith('15')) return `${clean}@lid`;
  if (clean.length === 10 || clean.length === 11) return `55${clean}`;
  return clean;
}

export async function countRecentSends(ctx: AgentCtx): Promise<number> {
  const { count } = await db().from('agent_audit_log').select('id', { count: 'exact', head: true })
    .eq('master_id', ctx.masterId).eq('collaborator_id', ctx.agentId).eq('tool', 'send_whatsapp_text').eq('result_status', 'ok')
    .gte('created_at', new Date(Date.now() - 3600_000).toISOString());
  return count || 0;
}

/**
 * Envia texto ao lead pelo WhatsApp do PRÓPRIO funil do agente (regra do senderResolver: a instância pertence a um funil).
 * O número sai do lead, nunca de parâmetro. Só para quem já tem conversa (sem prospecção fria).
 */
export async function sendWhatsAppText(ctx: AgentCtx, leadRef: string, text: string) {
  const body = String(text || '').trim();
  if (!body) throw new AgentError('Mensagem vazia.');
  if (body.length > 4096) throw new AgentError('Mensagem acima de 4096 caracteres.');
  if (await messagingPaused()) throw new AgentError('Envio de mensagens pausado no sistema.');
  const max = Number(ctx.config.max_messages_per_hour) > 0 ? Number(ctx.config.max_messages_per_hour) : 30;
  if (await countRecentSends(ctx) >= max) throw new AgentError(`Limite de ${max} mensagens por hora atingido.`);
  const lead = await loadLead(ctx, leadRef, 'id, phone, source_id, venue_id');
  await assertOwnership(ctx, lead.id);
  await assertTurn(ctx, lead.id);
  if (!lead.phone) throw new AgentError('Lead sem telefone.');

  const { data: convo } = await db().from('lead_activities').select('metadata, title, timestamp')
    .eq('lead_id', lead.id).eq('type', 'contact').order('timestamp', { ascending: false }).limit(50);
  if (!convo || convo.length === 0) throw new AgentError('Lead sem conversa iniciada: o agente só responde conversas existentes.');

  // Instâncias da conta (unidades do Master) → as do funil do agente, habilitadas para envio
  const { data: venues } = await db().from('venues').select('id').eq('master_id', ctx.masterId);
  const venueIds = (venues || []).map((v: any) => String(v.id));
  if (venueIds.length === 0) throw new AgentError('Nenhuma instância de WhatsApp disponível.');
  const { data: srcs } = await db().from('sources')
    .select('id, name, type, funnel_id, venue_id, whatsapp_instance_id, configuration, status')
    .eq('type', 'whatsapp_api').in('venue_id', venueIds);
  const wa = (srcs || []).filter((s: any) => !isFinance(s) && s.status !== 'inactive' && tokenOf(s) && !ctx.funnel.sendDisabledIds.includes(s.id));
  const funnelHasOrigin = wa.some((s: any) => s.funnel_id === ctx.funnel.id);
  const carried = new Set<string>([lead.source_id, ...convo.map((a: any) => a.metadata?.senderSourceId || a.metadata?.instanceId || a.metadata?.sourceId)].filter(Boolean));
  const usable = funnelHasOrigin ? wa.filter((s: any) => s.funnel_id === ctx.funnel.id) : wa.filter((s: any) => carried.has(s.id));
  if (usable.length === 0) throw new AgentError('Seu funil não tem número de WhatsApp habilitado para envio.');
  if (!UAZAPI_URL) throw new AgentError('Servidor de WhatsApp não configurado.');
  // Preferência: número pelo qual o cliente falou por último
  const lastIncoming = convo.find((a: any) => !/enviad/i.test(a.title || '') && (a.metadata?.senderSourceId || a.metadata?.instanceId));
  const prefId = lastIncoming ? (lastIncoming.metadata.senderSourceId || lastIncoming.metadata.instanceId) : undefined;
  const source = usable.find((s: any) => s.id === prefId) || usable[0];

  const number = normalizeNumber(lead.phone);
  if (!number) throw new AgentError('Telefone do lead inválido.');
  // Marca o envio ANTES: o eco do webhook não pode ser confundido com um humano no celular
  await db().from('agent_lead_state').update({ last_bot_send_at: new Date().toISOString() }).eq('lead_id', lead.id).eq('agent_id', ctx.agentId);
  const res = await fetch(`${UAZAPI_URL}/send/text`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', token: tokenOf(source) },
    // delay (ms): a UAZAPI mostra "digitando" nesse tempo. Proporcional ao texto (1,5 a 6 s) para a resposta não parecer robótica
    body: JSON.stringify({ number, text: body, readchat: true, delay: Math.min(6000, 1500 + body.length * 40), track_source: 'f5_system', track_id: `agent_${Date.now()}` }),
  });
  const out: any = await res.json().catch(() => ({}));
  if (!res.ok || out?.error || out?.status === 'error') {
    throw new AgentError(String(out?.message_ptbr || out?.message || out?.error || `Falha no envio (HTTP ${res.status}).`).slice(0, 300));
  }
  const messageId = String(out?.messageid || out?.messageId || out?.key?.id || out?.id || '') || undefined;
  await insertActivity(ctx, lead.id, {
    type: 'contact',
    title: 'Mensagem enviada via WhatsApp',
    text: body,
    status: 'sent',
    messageId,
    metadata: { sentFromApp: true, instanceId: source.id, senderSourceId: source.id, senderSourceName: source.name, recipientPhone: lead.phone },
  });
  const now = new Date().toISOString();
  await db().from('leads').update({
    last_interaction_at: now, last_message_at: now, last_message_direction: 'outgoing',
    last_message_text: body.slice(0, 200), unread_count: 0, updated_at: now,
  }).eq('id', lead.id).eq('master_id', ctx.masterId).eq('funnel_id', ctx.funnel.id);
  // Respondeu: encerra a vez e chama o próximo da fila (sem segurar a resposta da ferramenta)
  waitUntil(finishTurn(ctx.masterId, lead.id).then(() => undefined).catch(e => console.error('[mcp] finishTurn', e)));
  return { lead_id: lead.id, sent: true, message_id: messageId || null, via: source.name };
}

/** Não há o que responder agora: libera a vez para o próximo da fila. */
export async function endTurn(ctx: AgentCtx, leadRef: string) {
  const lead = await loadLead(ctx, leadRef);
  const { data: active } = await db().from('agent_queue').select('id').eq('agent_id', ctx.agentId).eq('lead_id', lead.id).eq('status', 'active').maybeSingle();
  if (!active) return { lead_id: lead.id, finished: false };
  const r = await finishTurn(ctx.masterId, lead.id);
  return { lead_id: lead.id, finished: r.finished };
}

/** Passa para a equipe: cria tarefa e para de agir no lead. O cliente não é avisado. */
export async function handoffToHuman(ctx: AgentCtx, leadRef: string, p: { kind?: string; summary?: string; dueDate?: string }) {
  const lead = await loadLead(ctx, leadRef);
  await assertOwnership(ctx, lead.id);
  if (!String(p.summary || '').trim()) throw new AgentError('Informe um resumo do que a equipe precisa fazer.');
  const r = await handoffLead({ masterId: ctx.masterId, agentId: ctx.agentId, leadId: lead.id, reason: 'agente_pediu', kind: p.kind as HandoffKind, summary: p.summary, dueDate: p.dueDate });
  waitUntil(pump(ctx.masterId, ctx.agentId).catch(e => console.error('[mcp] pump', e)));
  return { lead_id: lead.id, task_id: r.task_id, handed_off: true };
}
