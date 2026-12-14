import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { randomUUID } from 'crypto';
import { attempt, record, loadHooks, clearWebhookCache, sendPing, type HookRow } from './agent-webhook.js';
import { adOf, cleanMessageText, leadAdOrigin, mediaOf } from './agent-media.js';
import { dispatchDue, followupNotSent, followupPayload, handleReplies } from './followup-engine.js';

/**
 * Operação dos bots: fila (uma conversa por vez por bot), entrega do aviso quando chega a vez, encerramento da vez,
 * passagem para humano (tarefa + notificação, sem avisar o cliente) e destravamento (tick).
 * A posse do lead (bot x humano) e a reserva da fila são atômicas no banco (migração 20261205130000_agent_operation.sql).
 */

const SUPABASE_URL = process.env.VITE_SUPABASE_URL || '';
const SERVICE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY || '';
const TURN_TIMEOUT_MS = 2 * 60 * 1000;
const MAX_MESSAGE_AGE_MS = 10 * 60 * 1000;
/** Espera para juntar mensagens seguidas do cliente num sinal so (o banco segura a fila por 20 s). */
const DEBOUNCE_MS = 21_000;
const MAX_DELIVERY_ATTEMPTS = 3;

let client: SupabaseClient | null = null;
const db = (): SupabaseClient => {
  if (!client) client = createClient(SUPABASE_URL, SERVICE_KEY, { auth: { persistSession: false, autoRefreshToken: false } });
  return client;
};

export interface LeadAgentState {
  lead_id: string; master_id: string; agent_id: string; owner: 'bot' | 'human';
  state: string; reason: string | null; task_id: string | null; last_bot_send_at: string | null; followup_until?: string | null;
}

/** Vincula o lead a um bot do funil (se ainda não tiver) e devolve o estado. null = funil sem bot ativo. */
export async function assignLead(leadId: string): Promise<LeadAgentState | null> {
  const { data, error } = await db().rpc('f5_agent_assign', { p_lead: leadId });
  if (error) throw new Error(error.message);
  const row = Array.isArray(data) ? data[0] : data;
  return row && row.lead_id ? (row as LeadAgentState) : null;
}

/* ───────────────────────────── Passagem para humano ───────────────────────────── */

export type HandoffKind = 'agendamento' | 'analise' | 'atendimento';
const KIND: Record<HandoffKind, { title: string; type: string }> = {
  agendamento: { title: 'Agendar', type: 'meeting' },
  analise: { title: 'Analisar', type: 'general' },
  atendimento: { title: 'Atender', type: 'followup' },
};

const todayBR = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }).format(new Date());

/** Regras do agente gravadas no funil (commercial_funnels.agent_rules). */
export interface AgentRules {
  new_lead_minutes?: number; standby_minutes?: number;
  handoff_targets?: HandoffTarget[]; handoff_default?: HandoffTarget; handoff_person_id?: string;
  intervener_roles?: string[]; intervener_ids?: string[];
  followup_minutes?: number; // tempo que a equipe tem para iniciar o follow-up (cliente sem responder, conversa aberta)
  followup_mode?: 'agent_takes' | 'agent_follows_up'; followup_reply?: 'sdr' | 'sdr_then_agent';
  distribution?: 'round_robin' | 'random' | 'balanced'; rebalance_new_agent?: boolean;
  takeover_stages?: string[]; // etapas em que o agente age (fora delas não assume nem move)
  stage_priority?: Record<string, number>; // peso de atendimento 0 a 100 por etapa (id da etapa); sem peso = 50
  off_hours?: {
    enabled: boolean; windows: Array<{ days: number[]; from: string; to: string }>; // atende fora do expediente da equipe sem tirar o SDR
    sweep?: boolean; // pode organizar qualquer lead do funil no periodo (padrao: sim)
  };
  takeover_limit?: { max_age_hours?: number; stages?: string[] }; // limite do que o prazo pode tomar no horario comercial
  followup_reply_stage?: string; // etapa para onde o agente move quem respondeu ao follow-up
  proactive_send_from?: string; proactive_send_until?: string; // HH:mm: mensagem por iniciativa propria (resposta nao tem limite)
}
export type HandoffTarget = 'lead_sdr' | 'agent_sdr' | 'person';
export const HANDOFF_TARGETS: HandoffTarget[] = ['lead_sdr', 'agent_sdr', 'person'];

export async function funnelRules(masterId: string, funnelId: string | null): Promise<AgentRules> {
  if (!funnelId) return {};
  const { data } = await db().from('commercial_funnels').select('agent_rules').eq('id', funnelId).eq('master_id', masterId).maybeSingle();
  return (data?.agent_rules && typeof data.agent_rules === 'object') ? data.agent_rules as AgentRules : {};
}

/**
 * Responsável humano. Com regra no funil: o destino pedido pelo agente (se permitido), senão o padrão do funil.
 * Sem regra (ou destino vazio): Closer do lead, senão SDR, senão alguém do funil, senão o Master. Nunca um bot.
 */
async function pickHuman(masterId: string, lead: { funnel_id: string | null; venue_id?: string | null; sdr_id: string | null; closer_id: string | null }, agentId?: string, target?: string): Promise<string> {
  const { data: f } = await db().from('commercial_funnels')
    .select('closer_ids, assigned_sdr_ids, team_member_ids, allowed_collaborator_ids, agent_rules, venue_distribution_config')
    .eq('id', lead.funnel_id as string).eq('master_id', masterId).maybeSingle();
  const rules: AgentRules = ((f as any)?.agent_rules && typeof (f as any).agent_rules === 'object') ? (f as any).agent_rules : {};
  const allowed = (Array.isArray(rules.handoff_targets) ? rules.handoff_targets : []).filter(t => HANDOFF_TARGETS.includes(t));
  const chosen = [target, rules.handoff_default].filter((t): t is HandoffTarget => !!t && allowed.includes(t as HandoffTarget));
  const agentSdr = agentId && lead.venue_id ? (f as any)?.venue_distribution_config?.[lead.venue_id]?.agentOwners?.[agentId] : null;
  const byTarget = (t: HandoffTarget) => (t === 'lead_sdr' ? lead.sdr_id : t === 'agent_sdr' ? agentSdr : rules.handoff_person_id) || null;
  const ordered = [...chosen.map(byTarget), ...allowed.map(byTarget), lead.closer_id, lead.sdr_id, ...((f as any)?.assigned_sdr_ids || []), ...((f as any)?.closer_ids || []), ...((f as any)?.team_member_ids || []), ...((f as any)?.allowed_collaborator_ids || [])]
    .filter(Boolean) as string[];
  if (ordered.length) {
    const { data } = await db().from('collaborators').select('id').eq('master_id', masterId).eq('is_agent', false).neq('active', false).in('id', Array.from(new Set(ordered)));
    const valid = new Set((data || []).map((c: any) => c.id));
    const first = ordered.find(id => valid.has(id));
    if (first) return first;
  }
  return masterId;
}

/** Cria a tarefa para um humano, registra no histórico, avisa o responsável e tira o bot do lead. */
export async function handoffLead(p: { masterId: string; agentId: string; leadId: string; reason: string; kind?: HandoffKind; summary?: string; dueDate?: string; target?: string }) {
  const { data: state } = await db().from('agent_lead_state').select('state, task_id').eq('lead_id', p.leadId).eq('master_id', p.masterId).maybeSingle();
  if (state?.state === 'needs_human' && state.task_id) return { task_id: state.task_id as string, assigned_to: null as string | null, already: true };
  const { data: lead } = await db().from('leads').select('id, name, venue_id, funnel_id, sdr_id, closer_id').eq('id', p.leadId).eq('master_id', p.masterId).maybeSingle();
  if (!lead) throw new Error('Lead não encontrado.');
  const { data: agent } = await db().from('collaborators').select('name, avatar_url').eq('id', p.agentId).eq('master_id', p.masterId).maybeSingle();
  const kind = KIND[p.kind || 'atendimento'] ? (p.kind || 'atendimento') : 'atendimento';
  const assignee = await pickHuman(p.masterId, lead as any, p.agentId, p.target);
  const taskId = randomUUID();
  const title = `${KIND[kind].title}: ${lead.name || 'cliente'}`.slice(0, 200);
  const summary = String(p.summary || '').trim().slice(0, 4000) || 'O agente de IA não conseguiu seguir com este cliente. Leia a conversa e continue o atendimento.';
  const { error } = await db().from('admin_tasks').insert({
    id: taskId, master_id: p.masterId, lead_id: lead.id, venue_id: lead.venue_id, title, description: summary,
    due_date: p.dueDate && /^\d{4}-\d{2}-\d{2}$/.test(p.dueDate) ? p.dueDate : todayBR(),
    status: 'todo', priority: 'high', type: KIND[kind].type,
    created_by_id: p.agentId, created_by_name: agent?.name || 'Agente de IA', assigned_to_ids: [assignee],
    custom_properties: { masterId: p.masterId, createdVia: 'ai_agent', agentHandoff: { agentId: p.agentId, kind, reason: p.reason } },
  });
  if (error) throw new Error(`Falha ao criar a tarefa: ${error.message}`);
  await db().rpc('f5_agent_set_human', { p_lead: lead.id, p_reason: p.reason, p_needs: true, p_task: taskId });
  await db().from('lead_activities').insert({
    id: randomUUID(), lead_id: lead.id, master_id: p.masterId, type: 'note', title: 'Agente passou para a equipe', text: summary,
    author_name: agent?.name || 'Agente de IA', author_id: p.agentId, author_avatar_url: agent?.avatar_url || '',
    timestamp: new Date().toISOString(), metadata: { via: 'ai_agent', handoff: true, taskId },
  });
  // A tela só gera notificações com alguém logado: o servidor grava a do responsável
  await db().from('notifications').upsert({
    master_id: p.masterId, venue_id: lead.venue_id, recipient_id: assignee, type: 'task', title: `${agent?.name || 'Agente de IA'} precisa de você`,
    body: title, entity_type: 'task', entity_id: taskId, payload: { taskId, leadId: lead.id }, dedupe_key: `task:${taskId}`,
  }, { onConflict: 'recipient_id,dedupe_key', ignoreDuplicates: true });
  return { task_id: taskId, assigned_to: assignee, already: false };
}

/* ───────────────────────────── Fila ───────────────────────────── */


const closeItem = (id: string, status: 'done' | 'handoff' | 'failed' | 'canceled', error?: string) =>
  db().from('agent_queue').update({ status, finished_at: new Date().toISOString(), error: error || null }).eq('id', id).eq('status', 'active');

/**
 * Contratos que esta pessoa ja fechou com a rede (mesmo Master): pelo lead, pelo contato vinculado ou pelo celular
 * (ultimos 8 digitos, como a ficha do lead faz). Sem CPF, endereco ou contatos: so o que o agente precisa para
 * tratar a pessoa como cliente da casa. Cancelados/recusados ficam de fora.
 */
export async function clientContractsOf(masterId: string, lead: { id: string; contact_id?: string | null; phone?: string | null; venue_id?: string | null }) {
  const or = [`lead_id.eq.${lead.id}`, `origin_lead_id.eq.${lead.id}`];
  if (lead.contact_id && /^[0-9a-f-]{36}$/i.test(lead.contact_id)) or.push(`contact_id.eq.${lead.contact_id}`);
  const digits = String(lead.phone || '').includes('@lid') ? '' : String(lead.phone || '').replace(/\D/g, '');
  const k = digits.length >= 8 ? digits.slice(-8) : '';
  if (k) {
    or.push(`client_snapshot->>phone.ilike.%${k.slice(0, 4)}%${k.slice(4)}`);
    const { data: cs } = await db().from('contacts').select('id').eq('master_id', masterId)
      .or(`primary_phone.ilike.%${k.slice(0, 4)}%${k.slice(4)},secondary_phone.ilike.%${k.slice(0, 4)}%${k.slice(4)}`).limit(20);
    for (const c of cs || []) or.push(`contact_id.eq.${(c as any).id}`);
  }
  const { data } = await db().from('contracts')
    .select('contract_code, approval_status, venue_id, event_type, event_title, event_date, event_time, guest_count, package_name, client_snapshot, closed_at, venue:venues(name)')
    .eq('master_id', masterId).or(Array.from(new Set(or)).join(','))
    .not('approval_status', 'in', '(canceled,rejected)')
    .order('event_date', { ascending: false, nullsFirst: false }).limit(5);
  return (data || []).map((c: any) => ({
    contract_code: c.contract_code,
    status: c.approval_status,
    venue_name: c.venue?.name || null,
    same_venue: !!lead.venue_id && c.venue_id === lead.venue_id,
    event_type: c.event_type,
    event_title: c.event_title,
    event_date: c.event_date,
    event_time: c.event_time,
    guest_count: c.guest_count,
    package_name: c.package_name,
    birthday_person: c.client_snapshot?.birthdayPersonName || null,
    holder_name: c.client_snapshot?.payerName || c.client_snapshot?.name || null,
    closed_at: c.closed_at,
  }));
}

/** Resumo curto de cliente para o aviso de mensagem: a pessoa ja tem contrato com a casa? */
async function clientSummary(masterId: string, leadId: string) {
  const { data: l } = await db().from('leads').select('id, contact_id, phone, venue_id').eq('id', leadId).eq('master_id', masterId).maybeSingle();
  if (!l) return null;
  const list = await clientContractsOf(masterId, l as any);
  if (!list.length) return null;
  const c = list[0];
  return { contracts: list.length, contract_code: c.contract_code, birthday_person: c.birthday_person, holder_name: c.holder_name, event_type: c.event_type, event_date: c.event_date, venue_name: c.venue_name };
}

async function buildPayload(hook: HookRow, item: any) {
  const { data: lead } = await db().from('leads').select('id, code, name, stage, funnel_id, master_id, unread_count')
    .eq('id', item.lead_id).eq('master_id', hook.master_id).maybeSingle();
  if (!lead || !hook.funnelIds.includes(lead.funnel_id)) return null;
  const { data: act } = await db().from('lead_activities').select('id, text, message_type, timestamp, metadata').eq('id', item.activity_id).eq('lead_id', lead.id).maybeSingle();
  if (!act) return null;
  const { data: funnel } = await db().from('commercial_funnels').select('stages').eq('id', lead.funnel_id).eq('master_id', lead.master_id).maybeSingle();
  const stageName = (Array.isArray(funnel?.stages) ? funnel!.stages : []).find((s: any) => s?.id === lead.stage)?.name || lead.stage;
  return {
    agent: { id: hook.collaborator_id, name: hook.agentName },
    lead: { id: lead.id, code: lead.code, name: lead.name, stage: lead.stage, stage_name: stageName, unread_count: lead.unread_count ?? 0 },
    // já é cliente da casa (contrato fechado): fale como quem já conhece a pessoa; detalhes em get_lead / get_contract
    client: await clientSummary(lead.master_id, lead.id),
    // anúncio que trouxe o lead (link, título e texto), para personalizar a conversa; também em get_lead (ad_origin)
    ad: adOf(act.metadata) || await leadAdOrigin(db(), lead.id).catch(() => null),
    // mídia (imagem, áudio, voz, vídeo, documento) vai por link em `media`; `text` traz só a legenda
    message: { id: act.id, type: act.message_type || 'text', text: cleanMessageText(act.text), received_at: act.timestamp, media: mediaOf(act.text, act.message_type, act.metadata) },
  };
}

/** Vez aberta há mais de 2 min: encerra a vez para a fila andar. O lead NUNCA passa para humano por isso: continua com o agente. */
export async function expireStale(agentId?: string): Promise<number> {
  let q = db().from('agent_queue').select('id, master_id, agent_id, lead_id, started_at, kind, target_id').eq('status', 'active')
    .lt('started_at', new Date(Date.now() - TURN_TIMEOUT_MS).toISOString()).limit(50);
  if (agentId) q = q.eq('agent_id', agentId);
  const { data } = await q;
  for (const item of data || []) {
    const { data: st } = await db().from('agent_lead_state').select('last_bot_send_at').eq('lead_id', item.lead_id).maybeSingle();
    if (st?.last_bot_send_at && st.last_bot_send_at >= item.started_at) {
      await finishTurn(item.master_id, item.lead_id, false);
    } else if (item.kind === 'followup') {
      // passo de campanha: tenta mais tarde, sem virar tarefa para a equipe
      await closeItem(item.id, 'failed', 'Sem resposta do agente em 2 minutos.');
      await followupNotSent(item.master_id, item.target_id, 'fail', 'sem_resposta_do_agente');
      await db().from('agent_lead_state').update({ state: 'waiting', updated_at: new Date().toISOString() }).eq('lead_id', item.lead_id).eq('owner', 'bot');
    } else {
      // sem resposta no prazo: só libera a vez (o agente ainda pode responder depois); nada de tarefa nem humano
      await closeItem(item.id, 'done', 'Vez encerrada sem resposta do agente.');
      await db().from('agent_lead_state').update({ state: 'waiting', queued_at: null, updated_at: new Date().toISOString() }).eq('lead_id', item.lead_id).eq('owner', 'bot');
    }
  }
  return (data || []).length;
}

/** Nivel de alerta do peso de prioridade (0 a 100). */
export const priorityLevel = (p: number): 'critica' | 'alta' | 'media' | 'baixa' => (p >= 80 ? 'critica' : p >= 50 ? 'alta' : p >= 25 ? 'media' : 'baixa');
const priorityOf = async (leadId: string): Promise<number> => {
  const { data } = await db().rpc('f5_agent_lead_priority', { p_lead: leadId });
  return typeof data === 'number' ? data : 50;
};

/** O basico em todo sinal: de quem e o atendimento e, se o cliente respondeu a um follow-up, para onde mover. */
async function signalContext(masterId: string, leadId: string) {
  const { data: st } = await db().from('agent_lead_state').select('owner, state, followup_replied_at').eq('lead_id', leadId).eq('master_id', masterId).maybeSingle();
  if (!st) return {};
  const replied = st.followup_replied_at && Date.now() - Date.parse(st.followup_replied_at) < 15 * 60_000;
  let moveTo: string | null = null;
  if (replied) {
    const { data: lead } = await db().from('leads').select('funnel_id').eq('id', leadId).eq('master_id', masterId).maybeSingle();
    moveTo = (await funnelRules(masterId, lead?.funnel_id || null)).followup_reply_stage || null;
  }
  return {
    attendance: { yours: st.owner === 'bot', standby: st.owner === 'human' && st.state === 'standby' },
    ...(replied ? { follow_up_reply: { was_follow_up: true, move_to_stage: moveTo, next: moveTo ? 'O cliente respondeu ao seu follow-up: mova o lead para move_to_stage (move_lead_stage) e responda.' : 'O cliente respondeu ao seu follow-up: responda e ajuste a etapa se for o caso.' } } : {}),
  };
}

/**
 * Agente ocupado: se o PROXIMO da fila mudou (entrou lead de maior prioridade, ou o proximo foi atendido), avisa no meio do atendimento
 * com queue.next_changed ("continue o que esta fazendo; o proximo e o lead X, prioridade Y%"). So avisa quando o proximo muda.
 */
async function announceNext(masterId: string, agentId: string, hook: HookRow): Promise<void> {
  const { data: active } = await db().from('agent_queue').select('lead_id').eq('agent_id', agentId).eq('status', 'active').limit(1).maybeSingle();
  if (!active) return;
  const { data: headRows } = await db().rpc('f5_agent_queue_head', { p_agent: agentId });
  const head = Array.isArray(headRows) ? headRows[0] : headRows;
  const { data: marker } = await db().from('agent_queue_marker').select('head_id').eq('agent_id', agentId).maybeSingle();
  if (!head?.id) { if (marker?.head_id) await db().from('agent_queue_marker').upsert({ agent_id: agentId, master_id: masterId, head_id: null, announced_at: new Date().toISOString() }); return; }
  if (marker?.head_id === head.id) return;
  const [{ data: lead }, { data: cur }] = await Promise.all([
    db().from('leads').select('id, code, name, stage, funnel_id').eq('id', head.lead_id).eq('master_id', masterId).maybeSingle(),
    db().from('leads').select('id, code, name').eq('id', active.lead_id).eq('master_id', masterId).maybeSingle(),
  ]);
  if (!lead) return;
  const { data: funnel } = await db().from('commercial_funnels').select('stages').eq('id', lead.funnel_id).eq('master_id', masterId).maybeSingle();
  const stageName = (Array.isArray(funnel?.stages) ? funnel!.stages : []).find((x: any) => x?.id === lead.stage)?.name || lead.stage;
  const level = priorityLevel(head.priority);
  const res = await attempt(hook, 'queue.next_changed', {
    agent: { id: hook.collaborator_id, name: hook.agentName },
    current: cur ? { lead_code: cur.code, lead_name: cur.name } : null,
    next: { lead_id: lead.id, lead_code: lead.code, lead_name: lead.name, stage: lead.stage, stage_name: stageName, kind: head.kind, priority: { percent: head.priority, level }, waiting_since: head.first_message_at },
    queue: { waiting: head.waiting },
    instruction: `Continue o atendimento atual. O seu PRÓXIMO atendimento passou a ser ${lead.name || lead.code} (${stageName}), com prioridade ${head.priority}% (${level}). Ele será entregue assim que você encerrar a vez atual.`,
  });
  await record(hook, res);
  if (res.ok) await db().from('agent_queue_marker').upsert({ agent_id: agentId, master_id: masterId, head_id: head.id, announced_at: new Date().toISOString() });
}

/** Entrega a vez: reserva o próximo da fila do bot (se ele estiver livre) e avisa a ferramenta externa. */
export async function pump(masterId: string, agentId: string, depth = 0): Promise<void> {
  await expireStale(agentId);
  const hook = (await loadHooks(masterId)).find(h => h.collaborator_id === agentId);
  if (!hook || !hook.enabled) return;
  // Prioridade do Fiore: alguém pediu para falar com este agente; a fila dele espera (o tick retoma quando o prazo acaba)
  const { count: held } = await db().from('fiore_sessions').select('phone', { count: 'exact', head: true })
    .eq('agent_id', agentId).gt('agent_hold_until', new Date().toISOString());
  if (held) return;
  const { data } = await db().rpc('f5_agent_claim', { p_agent: agentId });
  const item = Array.isArray(data) ? data[0] : data;
  if (!item?.id) { await announceNext(masterId, agentId, hook).catch(e => console.error('[agent-queue] proximo', e?.message)); return; }
  await db().from('agent_queue_marker').update({ head_id: null }).eq('agent_id', agentId).then(() => undefined, () => undefined);
  const followup = item.kind === 'followup';
  const leadEvent = LEAD_EVENT[item.kind as string];
  const payload = followup ? await followupPayload(masterId, item.target_id) : leadEvent ? await leadEventPayload(hook, item) : await buildPayload(hook, item);
  if (!payload) {
    await closeItem(item.id, 'canceled');
    if (followup) await followupNotSent(masterId, item.target_id, 'fail', 'passo_cancelado');
    if (depth < 3) await pump(masterId, agentId, depth + 1);
    return;
  }
  // nivel de prioridade do atendimento (peso da etapa em que o lead esta agora) chega junto com o aviso
  const prio = await priorityOf(item.lead_id);
  const context = followup ? {} : await signalContext(masterId, item.lead_id);
  const res = await attempt(hook, followup ? 'followup.requested' : leadEvent || 'message.received', { ...(payload as Record<string, unknown>), ...context, priority: { percent: prio, level: priorityLevel(prio) } }, item.id);
  const paused = await record(hook, res, item.lead_id);
  if (res.ok) return; // fica em atendimento até o bot responder, encerrar a vez ou estourar o tempo
  if (!paused && item.attempts < MAX_DELIVERY_ATTEMPTS) {
    const { error } = await db().from('agent_queue').update({ status: 'queued', started_at: null, error: res.error || null, available_at: new Date(Date.now() + 60_000 * item.attempts).toISOString() }).eq('id', item.id);
    if (error) await closeItem(item.id, 'failed', res.error); // já há outra mensagem do mesmo cliente na fila
    else await db().from('agent_lead_state').update({ state: 'queued', updated_at: new Date().toISOString() }).eq('lead_id', item.lead_id).eq('owner', 'bot');
  } else if (followup) {
    await closeItem(item.id, 'failed', res.error);
    await followupNotSent(masterId, item.target_id, 'fail', res.error);
    if (paused) await releaseAgentLeads(masterId, agentId, 'bot_fora');
  } else {
    await closeItem(item.id, 'failed', res.error);
    await handoffLead({ masterId, agentId, leadId: item.lead_id, reason: 'bot_com_erro', summary: `O agente de IA está sem comunicação (${res.error || 'erro'}). Continue o atendimento.` });
    if (paused) await releaseAgentLeads(masterId, agentId, 'bot_fora');
  }
  if (depth < 3) await pump(masterId, agentId, depth + 1);
}

/** Encerra a vez do bot neste lead (respondeu ou não há o que responder) e chama o próximo. */
export async function finishTurn(masterId: string, leadId: string, pumpNext = true): Promise<{ finished: boolean; agentId?: string }> {
  const { data } = await db().from('agent_queue').update({ status: 'done', finished_at: new Date().toISOString() })
    .eq('lead_id', leadId).eq('master_id', masterId).eq('status', 'active').select('agent_id, kind, target_id');
  // encerrou sem enviar um passo de campanha (o envio já teria avançado o alvo antes de chegar aqui)
  if (data?.[0]?.kind === 'followup' && data[0].target_id) await followupNotSent(masterId, data[0].target_id, 'skip');
  const agentId = data?.[0]?.agent_id as string | undefined;
  if (!agentId) return { finished: false };
  const { data: pending } = await db().from('agent_queue').select('first_message_at').eq('lead_id', leadId).eq('status', 'queued').limit(1);
  await db().from('agent_lead_state').update({ state: pending?.length ? 'queued' : 'waiting', queued_at: pending?.[0]?.first_message_at || null, updated_at: new Date().toISOString() }).eq('lead_id', leadId).eq('owner', 'bot');
  if (pumpNext) await pump(masterId, agentId);
  return { finished: true, agentId };
}

/** Bot fora do ar: quem esperava resposta vira tarefa; os demais ficam marcados "precisa de humano". Nenhum outro bot assume. */
export async function releaseAgentLeads(masterId: string, agentId: string, reason: string, onlyLeadIds?: string[]): Promise<number> {
  if (onlyLeadIds && onlyLeadIds.length === 0) return 0;
  const { data: pending } = await db().from('agent_queue').select('lead_id').eq('master_id', masterId).eq('agent_id', agentId).eq('kind', 'reply').in('status', ['queued', 'active']).limit(200);
  const waiting = Array.from(new Set((pending || []).map((x: any) => x.lead_id as string))).filter(id => !onlyLeadIds || onlyLeadIds.includes(id));
  for (const leadId of waiting) {
    await handoffLead({ masterId, agentId, leadId, reason, summary: 'O agente de IA ficou indisponível com este cliente aguardando resposta.' });
  }
  let q = db().from('agent_lead_state').update({ owner: 'human', state: 'needs_human', reason, updated_at: new Date().toISOString(), since: new Date().toISOString() })
    .eq('master_id', masterId).eq('agent_id', agentId).eq('owner', 'bot');
  if (onlyLeadIds) q = q.in('lead_id', onlyLeadIds);
  await q;
  clearWebhookCache(masterId);
  return waiting.length;
}

/** Chamado pelo pg_cron (só quando há pendência): destrava itens presos e entrega a vez dos que esperam. */
export async function tick(): Promise<{ expired: number; agents: number; taken: number }> {
  const expired = await expireStale().catch(e => { console.error('[agent-queue] expireStale', e); return 0; });
  await reviveHooks().catch(e => console.error('[agent-queue] religar webhook', e));
  await announceShifts().catch(e => console.error('[agent-queue] expediente', e));
  // fora do expediente da equipe: devolve o que acabou e arma a passagem imediata do que chegou (so funis com a regra ligada)
  await db().rpc('f5_agent_off_hours_tick').then(({ error }) => { if (error) console.error('[agent-queue] fora do expediente', error.message); });
  const taken = await autoTakeovers().catch(e => { console.error('[agent-queue] standby vencido', e); return new Map<string, string>(); });
  // campanhas: ações de quem respondeu e passos vencidos entram na fila antes da entrega
  await handleReplies().catch(e => console.error('[agent-queue] respostas de campanha', e));
  const released = await dispatchDue().catch(e => { console.error('[agent-queue] campanhas', e); return new Map<string, string>(); });
  const { data } = await db().from('agent_queue').select('master_id, agent_id').eq('status', 'queued').lte('available_at', new Date().toISOString()).limit(200);
  const agents = new Map<string, string>((data || []).map((x: any) => [x.agent_id, x.master_id]));
  for (const [agentId, masterId] of released) agents.set(agentId, masterId);
  for (const [agentId, masterId] of taken) agents.set(agentId, masterId);
  for (const [agentId, masterId] of agents) await pump(masterId, agentId);
  return { expired, agents: agents.size, taken: taken.size };
}

/** Webhook desligado por falhas seguidas: testa de novo a cada 10 min e religa quando responder. */
async function reviveHooks(): Promise<void> {
  const { data } = await db().from('agent_webhooks').select('id, master_id, collaborator_id').eq('enabled', false)
    .gte('consecutive_failures', 5).lt('last_delivery_at', new Date(Date.now() - 10 * 60_000).toISOString()).limit(5);
  for (const h of data || []) {
    const res = await sendPing(h.master_id, h.collaborator_id);
    if (!res.ok) continue;
    await db().from('agent_webhooks').update({ enabled: true, consecutive_failures: 0, last_error: null }).eq('id', h.id).eq('master_id', h.master_id);
    clearWebhookCache(h.master_id);
  }
}

/** Totais das listas que o agente pode puxar neste funil. */
async function listTotals(masterId: string, funnelId: string, rules: AgentRules) {
  const base = () => db().from('leads').select('id', { count: 'exact', head: true }).eq('master_id', masterId).eq('funnel_id', funnelId).or('is_archived.is.null,is_archived.eq.false');
  const [waiting, followup, incomplete] = await Promise.all([
    base().eq('last_message_direction', 'incoming'),
    typeof rules.followup_minutes === 'number'
      ? base().eq('last_message_direction', 'outgoing').lte('last_message_at', new Date(Date.now() - rules.followup_minutes * 60_000).toISOString())
      : Promise.resolve({ count: 0 }),
    base().or('event_type.is.null,estimated_guests.is.null,desired_period.is.null'),
  ]);
  return { waiting_reply: waiting.count || 0, followup_due: followup.count || 0, incomplete: incomplete.count || 0 };
}

/** Um aviso quando o horario fora do expediente comeca (shift.started) e um quando termina (shift.ended). */
async function announceShifts(): Promise<void> {
  const { data: funnels, error } = await db().from('commercial_funnels').select('id, master_id, name, agent_rules, agent_shift_open')
    .or('agent_shift_open.eq.true,agent_rules->off_hours->>enabled.eq.true').limit(100);
  if (error) throw new Error(error.message);
  for (const f of funnels || []) {
    const rules: AgentRules = f.agent_rules && typeof f.agent_rules === 'object' ? f.agent_rules as AgentRules : {};
    const { data: open } = await db().rpc('f5_agent_off_hours', { p_funnel: f.id });
    if (Boolean(open) === Boolean(f.agent_shift_open)) continue;
    // marca antes de enviar, de forma condicional: dois ticks nao mandam o aviso duas vezes
    const { data: mine } = await db().from('commercial_funnels').update({ agent_shift_open: Boolean(open) })
      .eq('id', f.id).eq('agent_shift_open', Boolean(f.agent_shift_open)).select('id');
    if (!mine?.length) continue;
    const hooks = (await loadHooks(f.master_id)).filter(h => h.enabled && h.funnelIds.includes(f.id));
    if (!hooks.length) continue;
    const totals = open ? await listTotals(f.master_id, f.id, rules) : null;
    for (const hook of hooks) {
      const res = await attempt(hook, open ? 'shift.started' : 'shift.ended', {
        agent: { id: hook.collaborator_id, name: hook.agentName },
        funnel: { id: f.id, name: f.name },
        ...(open ? {
          permissions: { reply_any_time: true, organize_any_lead: rules.off_hours?.sweep !== false, mark_won: false, proactive_send_from: rules.proactive_send_from || null, proactive_send_until: rules.proactive_send_until || null },
          lists: totals,
          next: 'Fora do expediente da equipe. Puxe as listas com list_leads (list = waiting_reply, followup_due ou incomplete) e trabalhe no seu ritmo.',
        } : { next: 'O horário da equipe voltou. Atue só nos leads que são seus.' }),
      });
      await record(hook, res);
    }
  }
}

/**
 * Standby vencido (cliente sem resposta da equipe pelo prazo do funil): o F5 passa o lead ao agente, troca o SDR
 * pelo SDR do agente e coloca na fila com o evento "lead.auto_assumed" (tudo atômico em f5_agent_auto_takeover).
 */
/** Quantos leads novos um agente aceita por vez (na fila ou conversando) antes de a passagem automatica esperar. */
const TAKEOVER_MAX_PENDING = 3;

async function autoTakeovers(): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  // follow-up da equipe: cliente sem responder depois da SDR; o agente age sem assumir o lead
  // (isolado: um erro aqui nao pode impedir a passagem do Standby vencido ao agente)
  try {
    const { data: fups } = await db().from('agent_lead_state').select('lead_id, master_id').lte('followup_due_at', new Date().toISOString()).order('followup_due_at', { ascending: true }).limit(200);
    for (const row of fups || []) {
      const { data: fAgent, error: fErr } = await db().rpc('f5_agent_followup', { p_lead: row.lead_id });
      if (fErr) { console.error('[agent-queue] followup', row.lead_id, fErr.message); continue; }
      if (!fAgent) continue;
      const hook = (await loadHooks(row.master_id)).find(h => h.collaborator_id === fAgent);
      if (!hook || !hook.enabled) {
        await db().from('agent_queue').update({ status: 'canceled', finished_at: new Date().toISOString(), error: 'agente_sem_webhook' })
          .eq('lead_id', row.lead_id).eq('master_id', row.master_id).eq('status', 'queued');
        continue;
      }
      out.set(fAgent as string, row.master_id);
    }
  } catch (e) { console.error('[agent-queue] follow-up da equipe', e); }
  // passagem de bastão vencida no follow-up (o banco escolhe e limita quantos passam por vez)
  try {
    const { data: passed, error } = await db().rpc('f5_baton_run');
    if (error) console.error('[agent-queue] bastao', error.message);
    for (const p of (passed || []) as { agent_id: string; master_id: string }[]) out.set(p.agent_id, p.master_id);
  } catch (e) { console.error('[agent-queue] bastao', e); }
  // Prazo vencido num lead que nao esta em Standby da equipe nem com o agente nunca e processado (a funcao devolve nulo sem limpar):
  // limpa para nao ocupar as vagas da varredura e travar os leads que realmente venceram.
  await db().from('agent_lead_state').update({ takeover_due_at: null }).lte('takeover_due_at', new Date().toISOString()).eq('owner', 'human').neq('state', 'standby');
  const { data } = await db().from('agent_lead_state').select('lead_id, master_id, agent_id, reason').lte('takeover_due_at', new Date().toISOString()).order('takeover_due_at', { ascending: true }).limit(400);
  // Gradual: cada agente so recebe novos leads quando tem folga (ate TAKEOVER_MAX_PENDING na fila ou conversando); o resto espera o proximo minuto
  const pending = new Map<string, number>();
  const agentIds = Array.from(new Set((data || []).map((r: any) => r.agent_id as string).filter(Boolean)));
  if (agentIds.length) {
    // conta so o que esta de fato na fila: estado preso (aviso cancelado) nao pode ocupar vaga para sempre
    const { data: busy } = await db().from('agent_queue').select('agent_id').in('agent_id', agentIds).in('status', ['queued', 'active']).limit(5000);
    for (const b of busy || []) pending.set((b as any).agent_id, (pending.get((b as any).agent_id) || 0) + 1);
  }
  const handleRow = async (row: any) => {
    const { data: agentId, error } = await db().rpc('f5_agent_auto_takeover', { p_lead: row.lead_id });
    if (agentId) pending.set((row as any).agent_id, (pending.get((row as any).agent_id) || 0) + 1);
    if (error) {
      console.error('[agent-queue] auto_takeover', row.lead_id, error.message);
      // lead que da erro nao pode ocupar a varredura todo minuto e travar os outros: tenta de novo em 15 min
      await db().from('agent_lead_state').update({ takeover_due_at: new Date(Date.now() + 15 * 60_000).toISOString() }).eq('lead_id', row.lead_id).lte('takeover_due_at', new Date().toISOString());
      return;
    }
    if (!agentId) return;
    const hook = (await loadHooks(row.master_id)).find(h => h.collaborator_id === agentId);
    if (!hook || !hook.enabled) {
      // agente sem aviso ativo: o lead fica com ele (consulta por conta própria), sem item preso na fila
      await db().from('agent_queue').update({ status: 'canceled', finished_at: new Date().toISOString(), error: 'agente_sem_webhook' })
        .eq('lead_id', row.lead_id).eq('master_id', row.master_id).eq('status', 'queued');
      await db().from('agent_lead_state').update({ state: 'waiting', queued_at: null, updated_at: new Date().toISOString() }).eq('lead_id', row.lead_id).eq('owner', 'bot');
      return;
    }
    out.set(agentId as string, row.master_id);
  };
  // fora do expediente: todos os leads de uma vez (em lotes paralelos), sem esperar vaga; o resto segue gradual
  const offRows = (data || []).filter((r: any) => r.reason === 'fora_do_expediente');
  for (let i = 0; i < offRows.length; i += 10) await Promise.all(offRows.slice(i, i + 10).map(handleRow));
  for (const row of (data || []).filter((r: any) => r.reason !== 'fora_do_expediente')) {
    if ((pending.get((row as any).agent_id) || 0) >= TAKEOVER_MAX_PENDING) continue;
    await handleRow(row);
  }
  return out;
}

/**
 * Agente em espera (a equipe atende): avisa cada mensagem do cliente com "message.observed", fora da fila e sem
 * prazo de 2 minutos. O agente decide se a equipe deslizou e, se sim, assume com a tool take_over.
 */
async function notifyObserved(masterId: string, lead: { id: string; funnel_id: string }, activityId: string, state: LeadAgentState, hooks: HookRow[]) {
  const hook = hooks.find(h => h.collaborator_id === state.agent_id);
  if (!hook || !hook.enabled || !hook.funnelIds.includes(lead.funnel_id)) return;
  const payload = await buildPayload(hook, { lead_id: lead.id, activity_id: activityId });
  if (!payload) return;
  const { data: st } = await db().from('agent_lead_state').select('since, taken_by').eq('lead_id', lead.id).maybeSingle();
  const { data: who } = st?.taken_by ? await db().from('collaborators').select('name').eq('id', st.taken_by).eq('master_id', masterId).maybeSingle() : { data: null };
  const { data: lastTeam } = await db().from('lead_activities').select('timestamp').eq('lead_id', lead.id).eq('type', 'contact')
    .ilike('title', '%enviad%').order('timestamp', { ascending: false }).limit(1).maybeSingle();
  const res = await attempt(hook, 'message.observed', {
    ...payload,
    standby: { since: st?.since || null, team_member: who?.name || null, last_team_reply_at: lastTeam?.timestamp || null },
  } as Record<string, unknown>);
  await record(hook, res, lead.id);
}

/** Eventos de lead que o F5 gera e entrega pela fila (na vez do agente). */
/** Regras do funil em texto simples, para o agente atualizar o que sabe (evento funnel.rules_updated). */
export function describeRules(rules: AgentRules, funnelName: string, stageNames: Record<string, string>): string[] {
  const mins = (m: number) => (m >= 60 && m % 60 === 0 ? `${m / 60} h` : `${m} min`);
  const out: string[] = [`Funil: ${funnelName}.`];
  out.push(typeof rules.new_lead_minutes === 'number' && rules.new_lead_minutes > 0
    ? `Lead novo: entra com você em Standby; se a equipe não responder em ${mins(rules.new_lead_minutes)}, o lead passa para você.`
    : 'Lead novo: você é acionado na hora.');
  out.push(typeof rules.standby_minutes === 'number'
    ? `Standby: cliente sem resposta da equipe por ${mins(rules.standby_minutes)} com a conversa aberta, o F5 passa o lead para você (SDR de apoio: o seu). Conversa encerrada não é assumida.`
    : 'Standby sem prazo: você só acompanha e decide sozinho.');
  const sp = rules.stage_priority && typeof rules.stage_priority === 'object' ? Object.entries(rules.stage_priority).filter(([, v]) => typeof v === 'number') : [];
  if (sp.length) out.push(`Prioridade de atendimento por etapa (0 a 100%, sem peso = 50%): ${sp.map(([id, v]) => `${stageNames[id] || id} ${v}%`).join(', ')}. Quanto maior o peso, antes você atende; o aviso chega com "priority" e, no meio de um atendimento, queue.next_changed diz quem passou a ser o próximo.`);
  if (typeof rules.followup_minutes === 'number') {
    out.push(`Follow-up: a equipe tem ${mins(rules.followup_minutes)} para iniciar o follow-up quando a última mensagem foi da equipe e o cliente não respondeu (conversa aberta).`);
    out.push(rules.followup_mode === 'agent_takes'
      ? 'Se a equipe não iniciar o follow-up no tempo, o lead passa para você (o lead é seu, SDR de apoio o seu) e chega o evento lead.auto_assumed com reason followup_pendente.'
      : `Se a equipe não iniciar o follow-up no tempo, você faz o follow-up (evento lead.follow_up) e o lead continua com o SDR. ${rules.followup_reply === 'sdr' ? 'Se o cliente responder, o lead volta ao SDR e não passa para você.' : 'Se o cliente responder, o SDR tem o prazo do Standby; se ele não responder, o lead passa para você.'}`);
  } else out.push('Follow-up: sem tempo definido; vale só o prazo do Standby.');
  const oh = rules.off_hours;
  if (oh?.enabled && Array.isArray(oh.windows) && oh.windows.length) {
    const dn = ['dom', 'seg', 'ter', 'qua', 'qui', 'sex', 'sáb'];
    out.push(`Fora do expediente da equipe (${oh.windows.map(w => `${(w.days || []).map(d => dn[d]).join(', ')} ${w.from === w.to ? 'o dia todo' : `das ${w.from} às ${w.to}`}`).join('; ')}, horário de Brasília): quem está esperando resposta passa para você e a mensagem chega na hora; lead novo é distribuído só entre agentes. O SDR dos leads que já eram da equipe não muda e eles voltam ao fim do horário. Follow-up e organização: puxe as listas com list_leads; o lead só vira seu quando você age. Chegam os eventos shift.started e shift.ended.${oh.sweep !== false ? ' No período você pode preencher ficha, anotar, criar tarefa e mover etapa (inclusive perdido, nunca ganho) em qualquer lead do funil.' : ''}`);
  }
  out.push(Array.isArray(rules.takeover_stages)
    ? `Etapas em que você atua: ${rules.takeover_stages.map(id => stageNames[id] || id).join(', ')}. Fora delas não aja; mover para perdido é sempre permitido.`
    : 'Etapas em que você atua: todas, menos ganho e perdido.');
  if (rules.proactive_send_until) out.push(`Mensagem por iniciativa própria só das ${rules.proactive_send_from || '08:00'} às ${rules.proactive_send_until}. Resposta a cliente não tem limite de horário.`);
  if (rules.followup_reply_stage) out.push(`Quem responder ao seu follow-up vai para a etapa ${stageNames[rules.followup_reply_stage] || rules.followup_reply_stage} (você move).`);
  out.push(`Vários agentes no funil: divisão ${rules.distribution === 'random' ? 'aleatória' : rules.distribution === 'balanced' ? 'equilibrada (quem tem menos leads)' : 'em sequência'}.`);
  return out;
}

/** "Enviar para o agente": entrega o aviso funnel.rules_updated (regras em texto + estruturadas) a cada agente do funil. */
export async function publishFunnelRules(masterId: string, funnelId: string): Promise<{ sent: string[]; failed: string[] }> {
  const { data: funnel } = await db().from('commercial_funnels').select('id, name, stages, agent_rules').eq('id', funnelId).eq('master_id', masterId).maybeSingle();
  if (!funnel) return { sent: [], failed: [] };
  const rules: AgentRules = (funnel.agent_rules && typeof funnel.agent_rules === 'object') ? funnel.agent_rules as AgentRules : {};
  const stageNames = Object.fromEntries((Array.isArray(funnel.stages) ? funnel.stages : []).map((s: any) => [s?.id, s?.name]));
  const sent: string[] = []; const failed: string[] = [];
  for (const hook of (await loadHooks(masterId)).filter(h => h.enabled && h.funnelIds.includes(funnelId))) {
    const res = await attempt(hook, 'funnel.rules_updated', {
      agent: { id: hook.collaborator_id, name: hook.agentName },
      funnel: { id: funnel.id, name: funnel.name },
      rules_text: describeRules(rules, funnel.name, stageNames),
      rules,
      updated_at: new Date().toISOString(),
    });
    await record(hook, res);
    (res.ok ? sent : failed).push(hook.agentName);
  }
  return { sent, failed };
}

const LEAD_EVENT: Record<string, string> = { activated: 'lead.reactivated', auto_takeover: 'lead.auto_assumed', team_followup: 'lead.follow_up' };

/** Aviso de lead (ativado pela equipe ou assumido por falta de resposta): dados do lead e a última mensagem. */
async function leadEventPayload(hook: HookRow, item: any) {
  const { data: lead } = await db().from('leads').select('id, code, name, stage, funnel_id, master_id, unread_count, created_at, source_name, sdr_id, sdr_name')
    .eq('id', item.lead_id).eq('master_id', hook.master_id).maybeSingle();
  if (!lead || !hook.funnelIds.includes(lead.funnel_id)) return null;
  const { data: funnel } = await db().from('commercial_funnels').select('name, stages, agent_rules').eq('id', lead.funnel_id).eq('master_id', lead.master_id).maybeSingle();
  const stageName = (Array.isArray(funnel?.stages) ? funnel!.stages : []).find((s: any) => s?.id === lead.stage)?.name || lead.stage;
  const { data: last } = await db().from('lead_activities').select('id, title, text, message_type, timestamp, metadata')
    .eq('lead_id', lead.id).eq('type', 'contact').order('timestamp', { ascending: false }).limit(1).maybeSingle();
  const { data: by } = item.requested_by
    ? await db().from('collaborators').select('id, name').eq('id', item.requested_by).eq('master_id', hook.master_id).maybeSingle()
    : { data: null };
  const rules: AgentRules = (funnel?.agent_rules && typeof funnel.agent_rules === 'object') ? funnel.agent_rules as AgentRules : {};
  const { data: st } = await db().from('agent_lead_state').select('reason').eq('lead_id', lead.id).maybeSingle();
  const idle = st?.reason === 'conversa_parada';
  const noFollowup = st?.reason === 'sem_followup';
  const offHours = st?.reason === 'fora_do_expediente';
  return {
    agent: { id: hook.collaborator_id, name: hook.agentName },
    lead: {
      id: lead.id, code: lead.code, name: lead.name, stage: lead.stage, stage_name: stageName, funnel_name: funnel?.name || null,
      unread_count: lead.unread_count ?? 0, created_at: lead.created_at, source_name: lead.source_name || null,
      sdr: lead.sdr_id ? { id: lead.sdr_id, name: lead.sdr_name || null } : null,
    },
    ...(item.kind === 'team_followup'
      ? { follow_up: { silent_minutes: rules.followup_minutes ?? null, at: new Date().toISOString(), next: 'O lead continua com a SDR. Leia get_conversation e envie UM follow-up natural retomando o assunto. Não mova o lead, não troque a SDR e não use return_to_team. Se o cliente responder e a SDR não atender no prazo, o F5 passa o lead a você.' } }
      : item.kind === 'auto_takeover'
      ? { auto_assumed: offHours
          ? { reason: 'fora_do_expediente', at: new Date().toISOString(), sdr_kept: true, pending_reply: last ? !/enviad/i.test(last.title || '') : null, next: 'Fora do expediente da equipe: você recebeu TODOS os leads do funil com conversa aberta (pending_reply true = cliente aguardando resposta; false = candidato a follow-up). O lead continua com o SDR responsável (não troque o SDR) e você atende em colaboração, com prioridade total, na ordem da sua fila. Leia get_conversation, atenda dentro das regras do funil e decida se vale recuperar o lead; se não vale, use return_to_team. Quando o expediente da equipe voltar, o lead retorna ao SDR automaticamente.' }
          : noFollowup
          ? { reason: 'followup_pendente', minutes: rules.followup_minutes ?? null, at: new Date().toISOString(), next: 'A equipe não iniciou o follow-up no tempo do funil e o lead agora é seu (o SDR de apoio é o seu). Leia get_conversation e faça o follow-up retomando o assunto.' }
          : idle
          // conversa sua parada: decida se dá andamento (follow-up) ou devolve com return_to_team
          ? { reason: 'conversa_parada', minutes: rules.standby_minutes ?? null, at: new Date().toISOString(), next: 'Leia get_conversation. Se o cliente depende de resposta ou cabe follow-up, continue. Se não, use return_to_team (devolve ao SDR anterior e encerra a conversa).' }
          : { reason: 'equipe_sem_interacao', minutes: rules.standby_minutes ?? rules.new_lead_minutes ?? null, at: new Date().toISOString() } }
      : { reactivated_by: by ? { id: by.id, name: by.name } : null, reactivated_at: new Date().toISOString() }),
    last_message: last ? {
      id: last.id, direction: /enviad/i.test(last.title || '') ? 'outgoing' : 'incoming', type: last.message_type || 'text',
      text: cleanMessageText(last.text), at: last.timestamp, media: mediaOf(last.text, last.message_type, last.metadata),
    } : null,
  };
}

/**
 * Agente ativado pela equipe (Ativar / Reativar / Devolver): o F5 coloca o lead na fila do agente e entrega o evento
 * "lead.reactivated" quando chegar a vez dele (um cliente por vez). Nunca lança.
 */
export async function activateLead(p: { masterId: string; leadId: string; by?: { id: string; name: string } | null }): Promise<{ sent: boolean; queued?: boolean; reason?: string }> {
  try {
    const { data: state } = await db().from('agent_lead_state').select('agent_id, owner')
      .eq('lead_id', p.leadId).eq('master_id', p.masterId).maybeSingle();
    if (!state || state.owner !== 'bot') return { sent: false, reason: 'lead_sem_agente' };
    const hook = (await loadHooks(p.masterId)).find(h => h.collaborator_id === state.agent_id);
    if (!hook) return { sent: false, reason: 'agente_sem_webhook' };
    if (!hook.enabled) return { sent: false, reason: 'webhook_pausado' };
    const { data: ok, error } = await db().rpc('f5_agent_enqueue_event', { p_lead: p.leadId, p_kind: 'activated' });
    if (error || !ok) return { sent: false, reason: error?.message || 'fora_da_fila' };
    if (p.by?.id) await db().from('agent_queue').update({ requested_by: p.by.id }).eq('lead_id', p.leadId).eq('master_id', p.masterId).eq('status', 'queued');
    await pump(p.masterId, state.agent_id);
    return { sent: true, queued: true };
  } catch (e) {
    console.error('[agent-queue] activateLead falhou:', e);
    return { sent: false, reason: 'erro' };
  }
}

/* ───────────────────────────── Entrada (webhook do WhatsApp) ───────────────────────────── */

/**
 * Mensagem recebida: vincula o lead a um bot, coloca na fila dele e entrega se ele estiver livre.
 * Chamar DEPOIS do insert bem-sucedido (não duplicado), fora de histórico/replay. Nunca lança.
 */
export async function notifyAgents(p: { masterId?: string | null; leadId: string; activityId: string }): Promise<void> {
  try {
    if (!p.masterId || !SUPABASE_URL || !SERVICE_KEY) return;
    const hooks = await loadHooks(p.masterId);
    if (hooks.length === 0) return; // conta sem bot com webhook: nada além do cache

    const { data: lead } = await db().from('leads').select('id, funnel_id, master_id').eq('id', p.leadId).eq('master_id', p.masterId).maybeSingle();
    if (!lead || !lead.funnel_id || !hooks.some(h => h.funnelIds.includes(lead.funnel_id))) return;

    const { data: act } = await db().from('lead_activities').select('id, title, timestamp').eq('id', p.activityId).eq('lead_id', lead.id).maybeSingle();
    if (!act || /enviad/i.test(act.title || '')) return;
    if (!(Date.now() - new Date(act.timestamp).getTime() < MAX_MESSAGE_AGE_MS)) return; // nunca empurra mensagem velha

    await handleReplies(); // quem respondeu a uma campanha pode ter de ir para a equipe antes do bot ver
    let state = await assignLead(lead.id);
    if (!state || state.owner !== 'bot') {
      // fora do expediente o lead passa ao agente na mesma hora (a funcao confere a janela do funil)
      const { data: claimed, error } = await db().rpc('f5_agent_off_hours_claim', { p_lead: lead.id });
      if (error) console.error('[agent-queue] fora do expediente', error.message);
      if (claimed) state = await assignLead(lead.id);
    }
    if (state && state.owner === 'human' && state.state === 'standby') {
      // funil com prazo de Standby: quem decide assumir é o F5 (tick), o agente não é chamado para observar
      if ((await funnelRules(p.masterId, lead.funnel_id)).standby_minutes == null) await notifyObserved(p.masterId, lead, act.id, state, hooks);
      return;
    }
    if (!state || state.owner !== 'bot') return; // lead com humano: o bot fica de fora
    const hook = hooks.find(h => h.collaborator_id === state.agent_id);
    if (!hook || !hook.funnelIds.includes(lead.funnel_id)) return; // bot sem webhook (consulta por conta própria)
    if (!hook.enabled) {
      await handoffLead({ masterId: p.masterId, agentId: state.agent_id, leadId: lead.id, reason: 'bot_fora', summary: 'O agente de IA está pausado e este cliente enviou mensagem.' });
      return;
    }
    await db().rpc('f5_agent_enqueue', { p_lead: lead.id, p_activity: act.id });
    await new Promise(r => setTimeout(r, DEBOUNCE_MS)); // mensagens seguidas chegam num sinal so; o agendador cobre se isto falhar
    await pump(p.masterId, state.agent_id);
  } catch (e) {
    console.error('[agent-queue] notifyAgents falhou:', e);
  }
}
