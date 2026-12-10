import { useSyncExternalStore } from 'react';
import { supabase, isSupabaseConfigured } from '../lib/supabase';

/**
 * Chat com agentes de IA: agentes da conta, avisos não lidos e janelas na lateral.
 * A conversa é individual (RLS por pessoa); escrever passa pelo servidor (só Diretoria/Master).
 */

export interface ChatAgent { id: string; name: string; avatarUrl: string | null; active: boolean; external: boolean }
export interface ChatFile { url: string; name: string; mime: string; size: number }
export interface Knowledge { id: string; title: string; content: string; attachments: ChatFile[]; taught_by_name: string | null; updated_at: string }
export interface AgentChatMessage {
  attachments: ChatFile[];
  id: string; author: 'user' | 'agent' | 'system'; author_name: string | null; text: string; options: string[] | null;
  campaign_id: string | null; kind: 'chat' | 'notice'; lead_id: string | null; created_at: string;
  leads: { name: string | null; code: string | null } | null;
}
export interface AgentChatSession { user_id: string; user_name: string; mode: 'chat' | 'plan' | 'train'; last_activity_at: string }
export type ChatLevel = 'chat' | 'train';
export const SESSION_IDLE_MS = 10 * 60_000;

interface State {
  masterId: string; myId: string;
  agents: ChatAgent[];
  /** agentes que a Diretoria liberou para mim */
  access: Record<string, ChatLevel>;
  unread: Record<string, number>;
  /** agentes que já me mandaram algo */
  contacted: string[];
  floating: { id: string; minimized: boolean }[];
  version: number;
}

let state: State = { masterId: '', myId: '', agents: [], access: {}, unread: {}, contacted: [], floating: [], version: 0 };
const listeners = new Set<() => void>();
const set = (patch: Partial<State>) => {
  state = { ...state, ...patch };
  if (patch.floating && state.myId) {
    try { localStorage.setItem(`f5_agent_floating_${state.myId}`, JSON.stringify(state.floating)); } catch { /* ignora */ }
  }
  listeners.forEach(l => l());
};
export const useAgentChat = () => useSyncExternalStore(l => { listeners.add(l); return () => { listeners.delete(l); }; }, () => state);

async function refresh() {
  const { masterId, myId } = state;
  if (!masterId || !myId) return;
  const [{ data: agents }, { data: rows }, { data: mine }] = await Promise.all([
    supabase.from('collaborators').select('id, name, avatar_url, active, agent_config').eq('master_id', masterId).eq('is_agent', true).order('name'),
    supabase.from('agent_chat_messages').select('agent_id, author, read_at').eq('master_id', masterId).eq('thread_user_id', myId)
      .order('created_at', { ascending: false }).limit(300),
    supabase.from('agent_chat_access').select('agent_id, level').eq('master_id', masterId).eq('user_id', myId),
  ]);
  if (state.myId !== myId) return;
  const unread: Record<string, number> = {};
  for (const r of rows || []) if (r.author !== 'user' && !r.read_at) unread[r.agent_id] = (unread[r.agent_id] || 0) + 1;
  set({
    agents: (agents || []).map((a: any) => ({ id: a.id, name: a.name, avatarUrl: a.avatar_url, active: a.active !== false, external: a.agent_config?.mode !== 'internal' })),
    access: Object.fromEntries((mine || []).map(r => [r.agent_id as string, r.level as ChatLevel])),
    unread, contacted: [...new Set((rows || []).map(r => r.agent_id as string))],
  });
}

async function call(op: string, payload: Record<string, unknown>) {
  const { data } = await supabase.auth.getSession();
  const token = data.session?.access_token;
  if (!token) throw new Error('Sessão expirada. Entre novamente.');
  const res = await fetch('/api/mcp?action=admin', {
    method: 'POST', headers: { 'Content-Type': 'application/json', authorization: `Bearer ${token}` }, body: JSON.stringify({ op, ...payload }),
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(body?.error || `Falha (HTTP ${res.status}).`);
}

export const agentChatStore = {
  /** Liga o tempo real das minhas conversas. Devolve a função que desliga. */
  start(masterId: string, myId: string) {
    if (!isSupabaseConfigured || !masterId || !myId) return () => undefined;
    let saved: State['floating'] = [];
    try { saved = JSON.parse(localStorage.getItem(`f5_agent_floating_${myId}`) || '[]'); } catch { /* ignora */ }
    set({ masterId, myId, agents: [], access: {}, unread: {}, contacted: [], floating: Array.isArray(saved) ? saved : [] });
    void refresh();
    const channel = supabase.channel(`agent-chat-me-${myId}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'agent_chat_messages', filter: `thread_user_id=eq.${myId}` }, payload => {
        const row = payload.new as { agent_id?: string; kind?: string };
        // aviso novo do agente: aparece na lateral
        if (payload.eventType === 'INSERT' && row.kind === 'notice' && row.agent_id && !state.floating.some(f => f.id === row.agent_id)) {
          set({ floating: [...state.floating, { id: row.agent_id, minimized: true }] });
        }
        set({ version: state.version + 1 });
        void refresh();
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'agent_chat_sessions', filter: `master_id=eq.${masterId}` }, () => set({ version: state.version + 1 }))
      .subscribe();
    return () => { void supabase.removeChannel(channel); };
  },
  async messages(agentId: string): Promise<AgentChatMessage[]> {
    const { data, error } = await supabase.from('agent_chat_messages')
      .select('id, author, author_name, text, attachments, options, campaign_id, kind, lead_id, created_at, leads(name, code)')
      .eq('master_id', state.masterId).eq('thread_user_id', state.myId).eq('agent_id', agentId).order('created_at', { ascending: false }).limit(100);
    if (error) throw new Error('Não foi possível carregar a conversa.');
    return ((data || []) as unknown as AgentChatMessage[]).reverse();
  },
  async session(agentId: string): Promise<AgentChatSession | null> {
    const { data } = await supabase.from('agent_chat_sessions').select('user_id, user_name, mode, last_activity_at')
      .eq('master_id', state.masterId).eq('agent_id', agentId).maybeSingle();
    return data && Date.now() - new Date(data.last_activity_at).getTime() < SESSION_IDLE_MS ? data as AgentChatSession : null;
  },
  async knowledge(agentId: string): Promise<Knowledge[]> {
    const { data, error } = await supabase.from('agent_knowledge').select('id, title, content, attachments, taught_by_name, updated_at')
      .eq('master_id', state.masterId).eq('agent_id', agentId).order('updated_at', { ascending: false }).limit(300);
    if (error) throw new Error('Não foi possível carregar a memória.');
    return (data || []) as Knowledge[];
  },
  /** Diretoria: quem pode conversar com este agente (a leitura é protegida por RLS). */
  async accessOf(masterId: string, agentId: string): Promise<Record<string, ChatLevel>> {
    const { data, error } = await supabase.from('agent_chat_access').select('user_id, level').eq('master_id', masterId).eq('agent_id', agentId);
    if (error) throw new Error('Não foi possível carregar os acessos.');
    return Object.fromEntries((data || []).map(r => [r.user_id as string, r.level as ChatLevel]));
  },
  setAccess: (agentId: string, userId: string, level: ChatLevel | '') => call('agent_chat_access_save', { agentId, userId, level }),
  forget: (knowledgeId: string) => call('agent_chat_forget', { knowledgeId }),
  async send(agentId: string, text: string, attachments: ChatFile[] = []) { await call('agent_chat_send', { agentId, text, attachments }); set({ version: state.version + 1 }); void refresh(); },
  async release(agentId: string) { await call('agent_chat_close', { agentId }); set({ version: state.version + 1 }); },
  async markRead(agentId: string) {
    if (!state.unread[agentId]) return;
    set({ unread: { ...state.unread, [agentId]: 0 } });
    await supabase.rpc('f5_agent_chat_mark_read', { p_agent: agentId });
  },
  dock(agentId: string, minimized = false) { set({ floating: [...state.floating.filter(f => f.id !== agentId), { id: agentId, minimized }] }); },
  minimize(agentId: string) { set({ floating: state.floating.map(f => f.id === agentId ? { ...f, minimized: true } : f) }); },
  close(agentId: string) { set({ floating: state.floating.filter(f => f.id !== agentId) }); },
};
