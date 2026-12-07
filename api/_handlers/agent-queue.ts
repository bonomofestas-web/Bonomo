import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { randomUUID } from 'crypto';
import { attempt, record, loadHooks, clearWebhookCache, type HookRow } from './agent-webhook.js';
import { cleanMessageText, mediaOf } from './agent-media.js';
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
const MAX_DELIVERY_ATTEMPTS = 3;

let client: SupabaseClient | null = null;
const db = (): SupabaseClient => {
  if (!client) client = createClient(SUPABASE_URL, SERVICE_KEY, { auth: { persistSession: false, autoRefreshToken: false } });
  return client;
};

export interface LeadAgentState {
  lead_id: string; master_id: string; agent_id: string; owner: 'bot' | 'human';
  state: string; reason: string | null; task_id: string | null; last_bot_send_at: string | null;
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

/** Responsável humano: Closer do lead, senão SDR, senão alguém do funil, senão o Master. Nunca um bot. */
async function pickHuman(masterId: string, lead: { funnel_id: string | null; sdr_id: string | null; closer_id: string | null }): Promise<string> {
  const { data: f } = await db().from('commercial_funnels')
    .select('closer_ids, assigned_sdr_ids, team_member_ids, allowed_collaborator_ids')
    .eq('id', lead.funnel_id as string).eq('master_id', masterId).maybeSingle();
  const ordered = [lead.closer_id, lead.sdr_id, ...((f as any)?.assigned_sdr_ids || []), ...((f as any)?.closer_ids || []), ...((f as any)?.team_member_ids || []), ...((f as any)?.allowed_collaborator_ids || [])]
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
export async function handoffLead(p: { masterId: string; agentId: string; leadId: string; reason: string; kind?: HandoffKind; summary?: string; dueDate?: string }) {
  const { data: state } = await db().from('agent_lead_state').select('state, task_id').eq('lead_id', p.leadId).eq('master_id', p.masterId).maybeSingle();
  if (state?.state === 'needs_human' && state.task_id) return { task_id: state.task_id as string, assigned_to: null as string | null, already: true };
  const { data: lead } = await db().from('leads').select('id, name, venue_id, funnel_id, sdr_id, closer_id').eq('id', p.leadId).eq('master_id', p.masterId).maybeSingle();
  if (!lead) throw new Error('Lead não encontrado.');
  const { data: agent } = await db().from('collaborators').select('name, avatar_url').eq('id', p.agentId).eq('master_id', p.masterId).maybeSingle();
  const kind = KIND[p.kind || 'atendimento'] ? (p.kind || 'atendimento') : 'atendimento';
  const assignee = await pickHuman(p.masterId, lead as any);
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

/** Entrega a vez: reserva o próximo da fila do bot (se ele estiver livre) e avisa a ferramenta externa. */
export async function pump(masterId: string, agentId: string, depth = 0): Promise<void> {
  await expireStale(agentId);
  const hook = (await loadHooks(masterId)).find(h => h.collaborator_id === agentId);
  if (!hook || !hook.enabled) return;
  const { data } = await db().rpc('f5_agent_claim', { p_agent: agentId });
  const item = Array.isArray(data) ? data[0] : data;
  if (!item?.id) return;
  const followup = item.kind === 'followup';
  const payload = followup ? await followupPayload(masterId, item.target_id) : await buildPayload(hook, item);
  if (!payload) {
    await closeItem(item.id, 'canceled');
    if (followup) await followupNotSent(masterId, item.target_id, 'fail', 'passo_cancelado');
    if (depth < 3) await pump(masterId, agentId, depth + 1);
    return;
  }
  const res = await attempt(hook, followup ? 'followup.requested' : 'message.received', payload as Record<string, unknown>);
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
export async function tick(): Promise<{ expired: number; agents: number }> {
  const expired = await expireStale();
  // campanhas: ações de quem respondeu e passos vencidos entram na fila antes da entrega
  await handleReplies().catch(e => console.error('[agent-queue] respostas de campanha', e));
  const released = await dispatchDue().catch(e => { console.error('[agent-queue] campanhas', e); return new Map<string, string>(); });
  const { data } = await db().from('agent_queue').select('master_id, agent_id').eq('status', 'queued').lte('available_at', new Date().toISOString()).limit(200);
  const agents = new Map<string, string>((data || []).map((x: any) => [x.agent_id, x.master_id]));
  for (const [agentId, masterId] of released) agents.set(agentId, masterId);
  for (const [agentId, masterId] of agents) await pump(masterId, agentId);
  return { expired, agents: agents.size };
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

/**
 * Lead devolvido ao agente (Reativar / Devolver / quem continua = agente): avisa a ferramenta externa com
 * o evento "lead.reactivated", para o agente retomar sem esperar nova mensagem do cliente. Nunca lança.
 */
export async function notifyReactivated(p: { masterId: string; leadId: string; by?: { id: string; name: string } | null }): Promise<{ sent: boolean; reason?: string }> {
  try {
    const { data: state } = await db().from('agent_lead_state').select('agent_id, owner, state, reason')
      .eq('lead_id', p.leadId).eq('master_id', p.masterId).maybeSingle();
    if (!state || state.owner !== 'bot') return { sent: false, reason: 'lead_sem_agente' };
    const hook = (await loadHooks(p.masterId)).find(h => h.collaborator_id === state.agent_id);
    if (!hook) return { sent: false, reason: 'agente_sem_webhook' };
    if (!hook.enabled) return { sent: false, reason: 'webhook_pausado' };
    const { data: lead } = await db().from('leads').select('id, code, name, stage, funnel_id, master_id, unread_count, created_at, source_name')
      .eq('id', p.leadId).eq('master_id', p.masterId).maybeSingle();
    if (!lead || !hook.funnelIds.includes(lead.funnel_id)) return { sent: false, reason: 'fora_do_funil' };
    const { data: funnel } = await db().from('commercial_funnels').select('name, stages').eq('id', lead.funnel_id).eq('master_id', lead.master_id).maybeSingle();
    const stageName = (Array.isArray(funnel?.stages) ? funnel!.stages : []).find((s: any) => s?.id === lead.stage)?.name || lead.stage;
    const { data: last } = await db().from('lead_activities').select('id, title, text, message_type, timestamp, metadata')
      .eq('lead_id', lead.id).eq('type', 'contact').order('timestamp', { ascending: false }).limit(1).maybeSingle();
    const res = await attempt(hook, 'lead.reactivated', {
      agent: { id: hook.collaborator_id, name: hook.agentName },
      lead: {
        id: lead.id, code: lead.code, name: lead.name, stage: lead.stage, stage_name: stageName, funnel_name: funnel?.name || null,
        unread_count: lead.unread_count ?? 0, created_at: lead.created_at, source_name: lead.source_name || null,
      },
      reactivated_by: p.by ? { id: p.by.id, name: p.by.name } : null,
      reactivated_at: new Date().toISOString(),
      last_message: last ? {
        id: last.id, direction: /enviad/i.test(last.title || '') ? 'outgoing' : 'incoming', type: last.message_type || 'text',
        text: cleanMessageText(last.text), at: last.timestamp, media: mediaOf(last.text, last.message_type, last.metadata),
      } : null,
    });
    await record(hook, res, lead.id);
    return res.ok ? { sent: true } : { sent: false, reason: res.error || 'falha_no_envio' };
  } catch (e) {
    console.error('[agent-queue] notifyReactivated falhou:', e);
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
    const state = await assignLead(lead.id);
    if (state && state.owner === 'human' && state.state === 'standby') { await notifyObserved(p.masterId, lead, act.id, state, hooks); return; }
    if (!state || state.owner !== 'bot') return; // lead com humano: o bot fica de fora
    const hook = hooks.find(h => h.collaborator_id === state.agent_id);
    if (!hook || !hook.funnelIds.includes(lead.funnel_id)) return; // bot sem webhook (consulta por conta própria)
    if (!hook.enabled) {
      await handoffLead({ masterId: p.masterId, agentId: state.agent_id, leadId: lead.id, reason: 'bot_fora', summary: 'O agente de IA está pausado e este cliente enviou mensagem.' });
      return;
    }
    await db().rpc('f5_agent_enqueue', { p_lead: lead.id, p_activity: act.id });
    await pump(p.masterId, state.agent_id);
  } catch (e) {
    console.error('[agent-queue] notifyAgents falhou:', e);
  }
}
