import { useSyncExternalStore } from 'react';
import { supabase, isSupabaseConfigured } from '../../../lib/supabase';
import { fetchAllRows } from '../../../utils/fetchAllRows';
import { isDemoAccount } from '../../../demo/demoMode';
import { confirmAgent } from './agentPause';

/**
 * Estado dos bots por lead (quem atende: bot ou humano), compartilhado por cards, chat e ficha.
 * Uma única carga e um único canal Realtime (tabela pequena agent_lead_state; o RLS limita ao Master logado).
 * Ações do usuário passam pelas funções do banco f5_agent_take / f5_agent_release.
 */

export interface AgentLeadState {
  lead_id: string;
  agent_id: string;
  owner: 'bot' | 'human';
  state: 'queued' | 'acionado' | 'replying' | 'waiting' | 'needs_human' | 'human' | 'standby';
  reason: string | null;
  task_id: string | null;
  queued_at: string | null;
  taken_by: string | null;
  /** Standby com prazo do funil: quando o F5 passa o lead ao agente se a equipe não responder */
  takeover_due_at?: string | null;
  /** Agente em follow-up neste lead: sai quando o cliente responde ou uma pessoa fala com ele */
  followup_since?: string | null;
  /** Pós-venda: o avatar atende o cliente por este funil (a conversa é lead_id) */
  postsale_funnel_id?: string | null;
  postsale_client_id?: string | null;
}
export interface AgentInfo { id: string; name: string; funnelIds: string[]; active: boolean; avatarUrl: string; masterId: string }
export interface AgentSnapshot { states: Map<string, AgentLeadState>; agents: AgentInfo[] }

const BASE_COLS = 'lead_id, agent_id, owner, state, reason, task_id, queued_at, taken_by, takeover_due_at';
const COLS = `${BASE_COLS}, followup_since, postsale_funnel_id, postsale_client_id`;

/** Pós-venda: conversa (lead_id) em que o avatar atende o cliente. Índice refeito só quando os estados mudam. */
let psIndexFor: Map<string, AgentLeadState> | null = null;
let psIndex = new Map<string, string>();
export function postSaleLeadOf(states: Map<string, AgentLeadState>, clientId?: string | null, funnelId?: string | null): string | null {
  if (!clientId) return null;
  if (psIndexFor !== states) {
    psIndex = new Map();
    states.forEach(s => {
      if (!s.postsale_client_id) return;
      psIndex.set(s.postsale_client_id, s.lead_id);
      if (s.postsale_funnel_id) psIndex.set(`${s.postsale_client_id}|${s.postsale_funnel_id}`, s.lead_id);
    });
    psIndexFor = states;
  }
  return (funnelId ? psIndex.get(`${clientId}|${funnelId}`) : undefined) || psIndex.get(clientId) || null;
}
let snapshot: AgentSnapshot = { states: new Map(), agents: [] };
const listeners = new Set<() => void>();
let started = false;
let channel: ReturnType<typeof supabase.channel> | null = null;

const emit = (next: Partial<AgentSnapshot>) => { snapshot = { ...snapshot, ...next }; listeners.forEach(l => l()); };

const put = (row: AgentLeadState) => {
  pending.delete(row.lead_id);
  const states = new Map(snapshot.states);
  states.set(row.lead_id, row);
  emit({ states });
};

// Alterações em massa chegam uma a uma pelo Realtime: junta e redesenha a tela uma vez só
const pending = new Map<string, AgentLeadState>();
let flushTimer: ReturnType<typeof setTimeout> | null = null;
const putSoon = (row: AgentLeadState) => {
  pending.set(row.lead_id, row);
  flushTimer ??= setTimeout(() => {
    flushTimer = null;
    if (!pending.size) return;
    const states = new Map(snapshot.states);
    pending.forEach((r, id) => states.set(id, r));
    pending.clear();
    emit({ states });
  }, 300);
};

async function loadAgents() {
  const { data } = await supabase.from('collaborators').select('id, name, agent_funnel_ids, active, avatar_url, master_id').eq('is_agent', true);
  emit({ agents: (data || []).map((a: any) => ({ id: a.id, name: a.name, funnelIds: a.agent_funnel_ids || [], active: a.active !== false, avatarUrl: a.avatar_url || '', masterId: a.master_id || '' })) });
}

async function start() {
  if (isDemoAccount) {
    // Conta de demonstração: o Avatar e seus leads vêm do cadastro fictício, sem banco
    if (started) return;
    started = true;
    try {
      const d = JSON.parse(localStorage.getItem('f5_demo_agent') || 'null');
      if (d?.agent) emit({ agents: [d.agent], states: new Map((d.states || []).map((r: AgentLeadState) => [r.lead_id, r])) });
    } catch { /* sem cadastro de demonstração */ }
    return;
  }
  if (started || !isSupabaseConfigured) return;
  started = true;
  await loadAgents();
  if (snapshot.agents.length === 0) return; // conta sem bot: nada de lista nem canal
  const load = (cols: string) => fetchAllRows<AgentLeadState>((from, to) => supabase.from('agent_lead_state').select(cols).order('lead_id').range(from, to) as any);
  let { data, error } = await load(COLS);
  if (error) ({ data } = await load(BASE_COLS)); // banco ainda sem a migration 20261231190000
  emit({ states: new Map((data || []).map(r => [r.lead_id, r])) });
  channel = supabase.channel('f5-agent-lead-state')
    .on('postgres_changes', { event: '*', schema: 'public', table: 'agent_lead_state' }, (p: any) => {
      if (p.eventType === 'DELETE') {
        const states = new Map(snapshot.states);
        states.delete(p.old?.lead_id);
        pending.delete(p.old?.lead_id);
        emit({ states });
        return;
      }
      if (p.new?.lead_id) {
        putSoon(p.new as AgentLeadState);
        if (!snapshot.agents.some(a => a.id === p.new.agent_id)) void loadAgents();
      }
    })
    .subscribe();
}

if (isSupabaseConfigured) {
  supabase.auth.onAuthStateChange(event => {
    if (event !== 'SIGNED_OUT' && event !== 'SIGNED_IN') return;
    if (event === 'SIGNED_IN' && started && snapshot.agents.length) return;
    if (channel) void supabase.removeChannel(channel);
    channel = null;
    started = false;
    pending.clear();
    emit({ states: new Map(), agents: [] });
    if (event === 'SIGNED_IN' && listeners.size) void start();
  });
}

const subscribe = (l: () => void) => {
  listeners.add(l);
  void start();
  return () => { listeners.delete(l); };
};

/** Posição do cliente na fila do agente (1 = próximo). 0 quando não está na fila. */
export function queuePosition(states: Map<string, AgentLeadState>, s?: AgentLeadState): number {
  if (!s || s.owner !== 'bot' || s.state !== 'queued' || !s.queued_at) return 0;
  let ahead = 0;
  states.forEach(o => { if (o.agent_id === s.agent_id && o.owner === 'bot' && o.state === 'queued' && o.queued_at && o.queued_at < s.queued_at!) ahead++; });
  return ahead + 1;
}

/** Quem atende o lead agora, para checagens fora da tela (a carga vem de quem usa o hook). */
export const agentOwnerOf = (leadId: string) => snapshot.states.get(leadId)?.owner;

/** Demonstração: o simulador muda o estado visual do avatar (escrevendo, aguardando) sem banco. */
export function demoSetAgentState(leadId: string, patch: Partial<AgentLeadState>) {
  const cur = snapshot.states.get(leadId);
  if (!cur) return;
  const states = new Map(snapshot.states);
  states.set(leadId, { ...cur, ...patch });
  emit({ states });
}
export const agentStateOf = (leadId: string) => snapshot.states.get(leadId);
export const agentInfoOfDemo = () => snapshot.agents[0];

export const useAgentSnapshot = (): AgentSnapshot => useSyncExternalStore(subscribe, () => snapshot, () => snapshot);

/** Depois de criar ou editar um bot na tela. */
export async function refreshAgentStore() {
  if (channel) await supabase.removeChannel(channel);
  channel = null;
  started = false;
  await start();
}

/** Demonstração: mesmas transições do banco (assumir = Standby com a pessoa, ativar = volta ao Avatar, desativar = sai), só em memória. */
function demoRpc(fn: string, args: Record<string, unknown>) {
  const leadId = String(args.p_lead || '');
  const agentId = snapshot.agents[0]?.id || '';
  const states = new Map(snapshot.states);
  const prev = states.get(leadId);
  const base = { lead_id: leadId, agent_id: prev?.agent_id || agentId, task_id: null, queued_at: null, taken_by: null, takeover_due_at: null, followup_since: null };
  if (fn === 'f5_agent_stop') states.delete(leadId);
  else if (fn === 'f5_agent_take') states.set(leadId, { ...base, owner: 'human', state: 'standby', reason: 'assumido_manual' });
  else if (fn === 'f5_agent_standby') states.set(leadId, { ...base, owner: 'human', state: 'standby', reason: 'standby_equipe' });
  else if (fn === 'f5_agent_standby_wait') states.set(leadId, { ...base, owner: 'human', state: 'standby', reason: 'standby_aguardando' });
  else states.set(leadId, { ...base, owner: 'bot', state: 'waiting', reason: null });
  emit({ states });
  if (fn === 'f5_agent_release') window.dispatchEvent(new CustomEvent('f5-demo-agent-released', { detail: { leadId } }));
}

async function rpc(fn: 'f5_agent_take' | 'f5_agent_stop' | 'f5_agent_release' | 'f5_agent_standby' | 'f5_agent_standby_wait', args: Record<string, unknown>) {
  if (isDemoAccount) { demoRpc(fn, args); return; }
  const { data, error } = await supabase.rpc(fn, args);
  if (error) throw new Error(error.message);
  const row = (Array.isArray(data) ? data[0] : data) as AgentLeadState | null;
  if (row?.lead_id) put(row);
  if (fn === 'f5_agent_release' && row?.lead_id && row.owner === 'bot') void announceReactivation(row.lead_id);
}

/** Ativou o agente: o servidor (F5) coloca o lead na fila dele e envia o webhook "lead.reactivated" na vez dele. Falha aqui não desfaz a ativação. */
async function announceReactivation(leadId: string) {
  try {
    const { data } = await supabase.auth.getSession();
    const token = data.session?.access_token;
    if (!token) return;
    await fetch('/api/mcp?action=admin', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', authorization: `Bearer ${token}` },
      body: JSON.stringify({ op: 'agent_reactivated', lead_id: leadId }),
    });
  } catch { /* o avatar ainda recebe a próxima mensagem do cliente normalmente */ }
}
/** Visita/degustação cancelada ou não compareceu: o servidor avisa o agente dono do lead para recuperar e remarcar. Falha não atrapalha o cancelamento. */
export async function signalCommitmentRecovery(leadId: string) {
  try {
    const { data } = await supabase.auth.getSession();
    const token = data.session?.access_token;
    if (!token) return;
    await fetch('/api/mcp?action=admin', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', authorization: `Bearer ${token}` },
      body: JSON.stringify({ op: 'commitment_closed', lead_id: leadId }),
    });
  } catch { /* sem sinal, o avatar ainda recebe a próxima mensagem do cliente */ }
}
/** Assumir: a pessoa conduz e o agente fica em Standby (acompanha e assume se a equipe não responder no prazo do funil). */
export const assumeAgent = (leadId: string) => rpc('f5_agent_take', { p_lead: leadId });
/** Tarefa do avatar segura o lead em Standby: para tirá-lo é preciso cancelar a tarefa, e a pessoa confirma antes. */
async function releaseAgentTasks(leadId: string, confirmed: boolean) {
  if (isDemoAccount) return;
  const { data } = await supabase.rpc('f5_agent_pending_tasks', { p_lead: leadId });
  const tasks = (data || []) as { title: string; due_date: string; due_time: string | null }[];
  if (!tasks.length) return;
  const names = tasks.map(t => `"${t.title}" (${t.due_date.slice(8, 10)}/${t.due_date.slice(5, 7)}${t.due_time ? ` às ${t.due_time.slice(0, 5)}` : ''})`).join(', ');
  const one = tasks.length === 1;
  if (!confirmed && !await confirmAgent(one ? 'Cancelar a tarefa do avatar?' : 'Cancelar as tarefas do avatar?', `Ao tirar o avatar do Standby, ${one ? 'a tarefa' : 'as tarefas'} ${names} ${one ? 'será cancelada' : 'serão canceladas'}.`, 'Cancelar e tirar')) {
    throw new Error('Nada mudou: a tarefa continua agendada e o avatar segue em Standby.');
  }
  const { error } = await supabase.rpc('f5_agent_cancel_tasks', { p_lead: leadId });
  if (error) throw new Error(error.message);
}
/** Desativar: tira o agente do lead de vez. */
export async function stopAgent(leadId: string, tasksConfirmed = false) {
  await releaseAgentTasks(leadId, tasksConfirmed);
  await rpc('f5_agent_stop', { p_lead: leadId });
}
/** Standby (Master/Gerência): o agente fica vinculado e acompanha, sem webhook nem fila. */
export const standbyAgent = (leadId: string, agentId?: string) => rpc('f5_agent_standby', { p_lead: leadId, p_agent: agentId || null });
/** Standby que só começa a valer na próxima ação da equipe no lead. */
export const standbyWaitAgent = (leadId: string) => rpc('f5_agent_standby_wait', { p_lead: leadId });
export const reactivateAgent = (leadId: string, agentId?: string) => rpc('f5_agent_release', { p_lead: leadId, p_agent: agentId || null });
/** Pós-venda: ativa (ou tira) o avatar do cliente por este funil; daí em diante valem as regras do funil do pós-venda. */
export async function setClientAgent(leadId: string, clientId: string, funnelId: string, on: boolean, agentId?: string) {
  if (isDemoAccount) { demoRpc(on ? 'f5_agent_release' : 'f5_agent_stop', { p_lead: leadId, p_agent: agentId || null }); return; }
  if (!on) await releaseAgentTasks(leadId, false);
  const { data, error } = await supabase.rpc('f5_postsale_manual', { p_client: clientId, p_funnel: funnelId, p_agent: agentId || null, p_on: on });
  if (error) throw new Error(error.message);
  const row = (Array.isArray(data) ? data[0] : data) as AgentLeadState | null;
  if (row?.lead_id) put(row);
}
