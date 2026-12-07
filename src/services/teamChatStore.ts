import { useSyncExternalStore } from 'react';
import type { RealtimeChannel } from '@supabase/supabase-js';
import { toast } from 'sonner';
import { supabase, isSupabaseConfigured } from '../lib/supabase';
import { playNotificationSound } from '../utils/notificationSound';
import { teamChatService, mapMessage } from './teamChatService';
import type { Collaborator } from '../types/admin';
import type {
  TeamAttachment, TeamConversation, TeamMessage, TeamMessageKind, TeamReactionKey,
} from '../types/teamChat';

/**
 * Estado global do chat da equipe (sem provider): 1 canal privado por pessoa (team-user:<id>)
 * recebe mensagens, edições, reações e leituras de todas as conversas. "Digitando" usa um canal
 * efêmero só da conversa aberta. Sem polling enquanto o canal está conectado.
 */

interface ThreadState {
  items: TeamMessage[];
  hasMore: boolean;
  loading: boolean;
  loaded: boolean;
}

export interface TeamChatState {
  started: boolean;
  myId: string | null;
  masterId: string | null;
  loadingInbox: boolean;
  connected: boolean;
  conversations: TeamConversation[];
  threads: Record<string, ThreadState>;
  activeConversationId: string | null;
  /** Janelas flutuantes (canto inferior direito), da mais antiga para a mais nova */
  floating: { id: string; minimized: boolean; peek?: boolean }[];
  /** conversationId -> collaboratorId -> expira em (ms) */
  typing: Record<string, Record<string, number>>;
  error: string | null;
}

const initialState: TeamChatState = {
  started: false,
  myId: null,
  masterId: null,
  loadingInbox: false,
  connected: false,
  conversations: [],
  threads: {},
  activeConversationId: null,
  floating: [],
  typing: {},
  error: null,
};

let state: TeamChatState = initialState;
const listeners = new Set<() => void>();
let userChannel: RealtimeChannel | null = null;
// Canais efêmeros ("digitando") das conversas visíveis: central + flutuantes abertas
const convChannels = new Map<string, RealtimeChannel>();
let fallbackTimer: ReturnType<typeof setInterval> | null = null;
let typingSweepTimer: ReturnType<typeof setInterval> | null = null;
const readTimers = new Map<string, ReturnType<typeof setTimeout>>();
const FLOATING_KEY = 'f5_team_floating';
const MAX_FLOATING_OPEN = 3;
let lastTypingSentAt = 0;
let startGeneration = 0;
// Central de Mensagens aberta na tela: mensagens novas não viram bolinha flutuante
let centralOpen = false;

/** Mensagem nova fora da Central: a conversa entra minimizada no canto (se ainda não estiver lá) */
const autoMinimize = (conversationId: string) => {
  if (centralOpen || state.floating.some(f => f.id === conversationId)) return;
  setState(s => ({ floating: [...s.floating, { id: conversationId, minimized: true }].slice(-8) }));
  persistFloating();
};
/**
 * Mensagem nova fora da Central: a janela abre sozinha por alguns segundos e, sem interação, recolhe para o canto.
 * Enquanto está só "espiando" não conta como lida. Devolve false quando não há janela para mostrar.
 */
const PEEK_MS = 4000;
const peekTimers = new Map<string, ReturnType<typeof setTimeout>>();
const stopPeekTimer = (id: string) => {
  const t = peekTimers.get(id);
  if (t) clearTimeout(t);
  peekTimers.delete(id);
};
const startPeekTimer = (id: string) => {
  stopPeekTimer(id);
  peekTimers.set(id, setTimeout(() => {
    peekTimers.delete(id);
    setState(s => ({ floating: s.floating.map(f => (f.id === id && f.peek ? { id, minimized: true } : f)) }));
    persistFloating();
  }, PEEK_MS));
};
const autoPeek = (conversationId: string): boolean => {
  if (centralOpen || typeof window === 'undefined' || window.innerWidth < 720) {
    autoMinimize(conversationId);
    return false;
  }
  const current = state.floating.find(f => f.id === conversationId);
  if (current && !current.minimized && !current.peek) return false; // já está aberta pela pessoa
  if (!current?.peek && state.floating.filter(f => !f.minimized).length >= MAX_FLOATING_OPEN) {
    autoMinimize(conversationId);
    return false;
  }
  setState(s => ({ floating: [...s.floating.filter(f => f.id !== conversationId), { id: conversationId, minimized: false, peek: true }].slice(-8) }));
  persistFloating();
  startPeekTimer(conversationId);
  void ensureThread(conversationId);
  return true;
};

let nameResolver: (id: string | null) => string = () => 'Equipe';

const emit = () => listeners.forEach(l => l());
const setState = (patch: Partial<TeamChatState> | ((s: TeamChatState) => Partial<TeamChatState>)) => {
  const next = typeof patch === 'function' ? patch(state) : patch;
  state = { ...state, ...next };
  emit();
};

const sortConversations = (list: TeamConversation[]) =>
  [...list].sort((a, b) => {
    if (a.pinned !== b.pinned) return a.pinned ? -1 : 1;
    const ta = a.lastMessageAt || a.createdAt;
    const tb = b.lastMessageAt || b.createdAt;
    return tb.localeCompare(ta);
  });

const upsertConversation = (conv: TeamConversation) => {
  setState(s => {
    const others = s.conversations.filter(c => c.id !== conv.id);
    return { conversations: sortConversations([...others, conv]) };
  });
};

const patchConversation = (id: string, fn: (c: TeamConversation) => TeamConversation) => {
  setState(s => ({ conversations: sortConversations(s.conversations.map(c => (c.id === id ? fn(c) : c))) }));
};

const patchThread = (id: string, fn: (t: ThreadState) => ThreadState) => {
  setState(s => {
    const current = s.threads[id] || { items: [], hasMore: true, loading: false, loaded: false };
    return { threads: { ...s.threads, [id]: fn(current) } };
  });
};

const previewOf = (kind: TeamMessageKind, body: string) => {
  if (kind === 'image' && !body.trim()) return 'Imagem';
  if (kind === 'audio') return 'Áudio';
  if (kind === 'file' && !body.trim()) return 'Arquivo';
  return body.replace(/\s+/g, ' ').slice(0, 140);
};

const visibleConversationIds = (s: TeamChatState = state): string[] => {
  const ids = s.floating.filter(f => !f.minimized && !f.peek).map(f => f.id);
  if (s.activeConversationId) ids.push(s.activeConversationId);
  return [...new Set(ids)];
};

const isViewing = (conversationId: string) =>
  visibleConversationIds().includes(conversationId) && typeof document !== 'undefined' && document.visibilityState === 'visible';

const persistFloating = () => {
  try { localStorage.setItem(`${FLOATING_KEY}_${state.myId}`, JSON.stringify(state.floating.map(f => (f.peek ? { id: f.id, minimized: true } : f)))); } catch { /* ignora */ }
};

// ---------------------------------------------------------------------------
// Notificações do navegador
// ---------------------------------------------------------------------------
const notifyBrowser = (conv: TeamConversation | undefined, msg: TeamMessage, peeked = false) => {
  if (typeof window === 'undefined') return;
  if (conv?.muted) return;
  const sender = nameResolver(msg.senderId);
  const title = conv?.kind === 'group' ? `${conv.title || 'Grupo'}` : sender;
  const body = (conv?.kind === 'group' ? `${sender}: ` : '') + previewOf(msg.kind, msg.body);

  // Aviso dentro do sistema: som + cartão com "Responder aqui" (janela flutuante) ou "Abrir" (Central)
  playNotificationSound('team');
  // com a janela aberta sozinha, o cartão de aviso é dispensável
  if (!peeked) toast(title, {
    id: `team-chat-${msg.conversationId}`,
    description: body,
    duration: 7000,
    action: { label: 'Responder aqui', onClick: () => { void teamChatStore.openFloating(msg.conversationId); } },
    cancel: { label: 'Abrir', onClick: () => teamChatStore.requestOpen({ conversationId: msg.conversationId }) },
  });

  // Aviso do navegador só com a aba em segundo plano (com a aba à vista, o cartão acima basta)
  if (!('Notification' in window) || Notification.permission !== 'granted') return;
  if (document.visibilityState === 'visible') return;
  try {
    const n = new Notification(title, { body, tag: `team-chat-${msg.conversationId}`, silent: false });
    n.onclick = () => {
      window.focus();
      teamChatStore.requestOpen({ conversationId: msg.conversationId });
      n.close();
    };
  } catch {
    // alguns navegadores móveis não aceitam Notification fora do service worker
  }
};

// ---------------------------------------------------------------------------
// Eventos em tempo real
// ---------------------------------------------------------------------------
const handleIncomingMessage = async (raw: any) => {
  const msg = mapMessage(raw);
  const conv = state.conversations.find(c => c.id === msg.conversationId);
  if (!conv) {
    // conversa nova para mim (DM recém-aberta por outra pessoa ou fui adicionado a um grupo)
    try {
      const [fresh] = await teamChatService.inbox(msg.conversationId);
      if (fresh) upsertConversation(fresh);
      if (fresh && msg.senderId !== state.myId && msg.kind !== 'system') {
        notifyBrowser(fresh, msg, !fresh.muted && autoPeek(fresh.id));
      }
    } catch { /* recarrega no próximo inbox */ }
    return;
  }

  const fromMe = msg.senderId === state.myId;
  const viewing = isViewing(msg.conversationId);
  patchConversation(conv.id, c => ({
    ...c,
    lastMessageAt: msg.createdAt,
    lastMessagePreview: previewOf(msg.kind, msg.body),
    lastMessageSenderId: msg.senderId,
    unreadCount: fromMe || viewing || msg.kind === 'system' ? c.unreadCount : c.unreadCount + 1,
  }));

  const thread = state.threads[conv.id];
  if (thread?.loaded) {
    patchThread(conv.id, t => {
      const idx = t.items.findIndex(m => m.id === msg.id);
      if (idx >= 0) {
        const items = [...t.items];
        items[idx] = { ...msg, reactions: items[idx].reactions };
        return { ...t, items };
      }
      return { ...t, items: [...t.items, msg] };
    });
  }

  if (!fromMe && msg.kind !== 'system') {
    // quem enviou parou de digitar
    setState(s => {
      const map = { ...(s.typing[conv.id] || {}) };
      if (msg.senderId) delete map[msg.senderId];
      return { typing: { ...s.typing, [conv.id]: map } };
    });
    if (viewing) scheduleMarkRead(conv.id);
    else {
      notifyBrowser(conv, msg, !conv.muted && autoPeek(conv.id));
    }
  }
};

const handleUpdatedMessage = (raw: any) => {
  const msg = mapMessage(raw);
  if (state.threads[msg.conversationId]?.loaded) {
    patchThread(msg.conversationId, t => ({
      ...t,
      items: t.items.map(m => (m.id === msg.id ? { ...msg, reactions: msg.deletedAt ? [] : m.reactions } : m)),
    }));
  }
  const conv = state.conversations.find(c => c.id === msg.conversationId);
  if (conv && conv.lastMessageAt === msg.createdAt) {
    patchConversation(conv.id, c => ({ ...c, lastMessagePreview: msg.deletedAt ? 'Mensagem apagada' : previewOf(msg.kind, msg.body) }));
  }
};

const handleReaction = (p: any) => {
  const conversationId = p.conversation_id as string;
  if (!state.threads[conversationId]?.loaded) return;
  patchThread(conversationId, t => ({
    ...t,
    items: t.items.map(m => {
      if (m.id !== p.message_id) return m;
      const rest = m.reactions.filter(r => !(r.collaboratorId === p.collaborator_id && r.reaction === p.reaction));
      return { ...m, reactions: p.op === 'insert' ? [...rest, { collaboratorId: p.collaborator_id, reaction: p.reaction }] : rest };
    }),
  }));
};

const handleRead = (p: any) => {
  patchConversation(p.conversation_id, c => ({
    ...c,
    lastReadAt: p.collaborator_id === state.myId ? p.last_read_at : c.lastReadAt,
    unreadCount: p.collaborator_id === state.myId ? 0 : c.unreadCount,
    members: c.members.map(m => (m.collaboratorId === p.collaborator_id ? { ...m, lastReadAt: p.last_read_at } : m)),
  }));
};

const handleConversationEvent = async (p: any) => {
  const id = p.conversation_id as string;
  if (p.removed) {
    setState(s => ({
      conversations: s.conversations.filter(c => c.id !== id),
      activeConversationId: s.activeConversationId === id ? null : s.activeConversationId,
      floating: s.floating.filter(f => f.id !== id),
    }));
    syncConversationChannels();
    return;
  }
  try {
    const [fresh] = await teamChatService.inbox(id);
    if (fresh) upsertConversation(fresh);
  } catch { /* ignora */ }
};

const subscribeUserChannel = async () => {
  if (!state.myId) return;
  try { await supabase.realtime.setAuth(); } catch { /* usa o token atual */ }
  const channel = supabase.channel(`team-user:${state.myId}`, { config: { private: true } });
  channel
    .on('broadcast', { event: 'message' }, ({ payload }) => { void handleIncomingMessage(payload); })
    .on('broadcast', { event: 'message_updated' }, ({ payload }) => handleUpdatedMessage(payload))
    .on('broadcast', { event: 'reaction' }, ({ payload }) => handleReaction(payload))
    .on('broadcast', { event: 'read' }, ({ payload }) => handleRead(payload))
    .on('broadcast', { event: 'conversation' }, ({ payload }) => { void handleConversationEvent(payload); })
    .subscribe(status => {
      const ok = status === 'SUBSCRIBED';
      const wasConnected = state.connected;
      setState({ connected: ok });
      // reconectou: busca o que perdeu
      if (ok && !wasConnected && state.conversations.length > 0) void teamChatStore.refreshInbox();
    });
  userChannel = channel;
};

const syncConversationChannels = () => {
  const wanted = new Set(visibleConversationIds());
  for (const [id, ch] of convChannels) {
    if (!wanted.has(id)) {
      void supabase.removeChannel(ch);
      convChannels.delete(id);
    }
  }
  for (const conversationId of wanted) {
    if (convChannels.has(conversationId)) continue;
    const channel = supabase.channel(`team-conv:${conversationId}`, { config: { private: true, broadcast: { self: false } } });
    channel.on('broadcast', { event: 'typing' }, ({ payload }) => {
      const who = payload?.collaborator_id as string | undefined;
      if (!who || who === state.myId) return;
      setState(s => ({
        typing: { ...s.typing, [conversationId]: { ...(s.typing[conversationId] || {}), [who]: Date.now() + 5000 } },
      }));
    }).subscribe();
    convChannels.set(conversationId, channel);
  }
};

const ensureThread = async (conversationId: string) => {
  if (!state.threads[conversationId]?.loaded) await teamChatStore.loadOlder(conversationId);
  scheduleMarkRead(conversationId);
};

const scheduleMarkRead = (conversationId: string) => {
  const prev = readTimers.get(conversationId);
  if (prev) clearTimeout(prev);
  readTimers.set(conversationId, setTimeout(() => {
    readTimers.delete(conversationId);
    const conv = state.conversations.find(c => c.id === conversationId);
    if (!conv || !state.myId || !isViewing(conversationId)) return;
    const at = conv.lastMessageAt || new Date().toISOString();
    if (conv.lastReadAt && conv.lastReadAt >= at && conv.unreadCount === 0) return;
    patchConversation(conversationId, c => ({ ...c, unreadCount: 0, lastReadAt: at }));
    void teamChatService.markRead(conversationId, state.myId, at);
  }, 1200));
};

const onVisibility = () => {
  if (document.visibilityState === 'visible') visibleConversationIds().forEach(scheduleMarkRead);
};

// ---------------------------------------------------------------------------
// Pedido de abertura vindo de outras telas (Pessoas, perfil, notificação)
// ---------------------------------------------------------------------------
export const TEAM_CHAT_OPEN_EVENT = 'f5:open-team-chat';
type OpenRequest = { collaboratorId?: string; conversationId?: string };
let pendingOpen: OpenRequest | null = null;

// ---------------------------------------------------------------------------
// API pública
// ---------------------------------------------------------------------------
export const teamChatStore = {
  getState: () => state,
  subscribe(listener: () => void) {
    listeners.add(listener);
    return () => { listeners.delete(listener); };
  },

  setNameResolver(fn: (id: string | null) => string) {
    nameResolver = fn;
  },

  async start(myId: string, masterId: string) {
    if (!isSupabaseConfigured || !myId || !masterId) return;
    if (state.started && state.myId === myId) return;
    teamChatStore.stop();
    const gen = ++startGeneration;
    setState({ ...initialState, started: true, myId, masterId });
    await teamChatStore.refreshInbox();
    if (gen !== startGeneration) return; // parado ou reiniciado durante a carga
    await subscribeUserChannel();
    if (gen !== startGeneration) {
      if (userChannel) void supabase.removeChannel(userChannel);
      userChannel = null;
      return;
    }
    // Janelas flutuantes da última sessão (só conversas que ainda existem)
    try {
      const saved = JSON.parse(localStorage.getItem(`${FLOATING_KEY}_${myId}`) || '[]') as TeamChatState['floating'];
      const known = new Set(state.conversations.map(c => c.id));
      const floating = (Array.isArray(saved) ? saved : []).filter(f => f && known.has(f.id));
      if (floating.length) {
        setState({ floating });
        syncConversationChannels();
        floating.filter(f => !f.minimized).forEach(f => { void ensureThread(f.id); });
      }
    } catch { /* ignora */ }
    document.addEventListener('visibilitychange', onVisibility);
    // Rede de segurança: canal fora do ar → atualiza a caixa a cada 60 s (só com a aba visível)
    fallbackTimer = setInterval(() => {
      if (!state.connected && document.visibilityState === 'visible') void teamChatStore.refreshInbox();
    }, 60000);
    typingSweepTimer = setInterval(() => {
      const now = Date.now();
      let changed = false;
      const next: TeamChatState['typing'] = {};
      for (const [cid, map] of Object.entries(state.typing)) {
        const kept: Record<string, number> = {};
        for (const [who, exp] of Object.entries(map)) {
          if (exp > now) kept[who] = exp; else changed = true;
        }
        next[cid] = kept;
      }
      if (changed) setState({ typing: next });
    }, 2000);
  },

  stop() {
    startGeneration++;
    if (userChannel) void supabase.removeChannel(userChannel);
    convChannels.forEach(ch => void supabase.removeChannel(ch));
    convChannels.clear();
    userChannel = null;
    if (fallbackTimer) clearInterval(fallbackTimer);
    if (typingSweepTimer) clearInterval(typingSweepTimer);
    readTimers.forEach(t => clearTimeout(t));
    readTimers.clear();
    fallbackTimer = null;
    typingSweepTimer = null;
    if (typeof document !== 'undefined') document.removeEventListener('visibilitychange', onVisibility);
    state = initialState;
    emit();
  },

  async refreshInbox() {
    const owner = state.myId;
    if (!owner) return;
    setState({ loadingInbox: state.conversations.length === 0 });
    try {
      const list = await teamChatService.inbox();
      if (state.myId !== owner) return;
      setState({ conversations: sortConversations(list), loadingInbox: false, error: null });
    } catch (e) {
      if (state.myId !== owner) return;
      setState({ loadingInbox: false, error: e instanceof Error ? e.message : 'Erro ao carregar conversas' });
    }
  },

  async setActive(conversationId: string | null) {
    setState({ activeConversationId: conversationId });
    syncConversationChannels();
    if (!conversationId) return;
    await ensureThread(conversationId);
  },

  async loadOlder(conversationId: string) {
    const t = state.threads[conversationId];
    if (t?.loading || (t?.loaded && !t.hasMore)) return;
    patchThread(conversationId, x => ({ ...x, loading: true }));
    try {
      const before = t?.loaded && t.items.length > 0 ? t.items[0].createdAt : undefined;
      const page = await teamChatService.listMessages(conversationId, before);
      patchThread(conversationId, x => {
        const known = new Set(x.items.map(m => m.id));
        const older = page.messages.filter(m => !known.has(m.id));
        return { items: [...older, ...x.items], hasMore: page.hasMore, loading: false, loaded: true };
      });
    } catch (e) {
      patchThread(conversationId, x => ({ ...x, loading: false, loaded: true }));
      setState({ error: e instanceof Error ? e.message : 'Erro ao carregar mensagens' });
    }
  },

  /** Abre (ou cria) a conversa direta com um colaborador e a torna ativa */
  async openDirect(collaboratorId: string): Promise<string | null> {
    const existing = state.conversations.find(c =>
      c.kind === 'direct' && c.members.some(m => m.collaboratorId === collaboratorId));
    if (existing) {
      await teamChatStore.setActive(existing.id);
      return existing.id;
    }
    const id = await teamChatService.openDirect(collaboratorId);
    const [fresh] = await teamChatService.inbox(id);
    if (fresh) upsertConversation(fresh);
    await teamChatStore.setActive(id);
    return id;
  },

  async createGroup(title: string, memberIds: string[]): Promise<string> {
    const id = await teamChatService.createGroup(title, memberIds);
    const [fresh] = await teamChatService.inbox(id);
    if (fresh) upsertConversation(fresh);
    await teamChatStore.setActive(id);
    return id;
  },

  async reloadConversation(id: string) {
    const [fresh] = await teamChatService.inbox(id);
    if (fresh) upsertConversation(fresh);
    else setState(s => ({ conversations: s.conversations.filter(c => c.id !== id) }));
  },

  async leaveGroup(id: string) {
    await teamChatService.leaveGroup(id);
    setState(s => ({
      conversations: s.conversations.filter(c => c.id !== id),
      activeConversationId: s.activeConversationId === id ? null : s.activeConversationId,
      floating: s.floating.filter(f => f.id !== id),
    }));
    persistFloating();
    syncConversationChannels();
  },

  async setFlags(id: string, flags: { muted?: boolean; pinned?: boolean }) {
    if (!state.myId) return;
    patchConversation(id, c => ({ ...c, ...flags }));
    try {
      await teamChatService.setMemberFlags(id, state.myId, flags);
    } catch (e) {
      void teamChatStore.reloadConversation(id);
      throw e;
    }
  },

  async send(conversationId: string, input: {
    kind: Exclude<TeamMessageKind, 'system'>;
    body: string;
    attachments?: TeamAttachment[];
    replyToId?: string | null;
    forwarded?: boolean;
  }) {
    if (!state.myId) return;
    const id = crypto.randomUUID();
    const optimistic: TeamMessage = {
      id,
      conversationId,
      senderId: state.myId,
      kind: input.kind,
      body: input.body,
      attachments: input.attachments || [],
      replyToId: input.replyToId || null,
      editedAt: null,
      deletedAt: null,
      createdAt: new Date().toISOString(),
      reactions: [],
      forwarded: Boolean(input.forwarded),
      pending: true,
    };
    patchThread(conversationId, t => ({ ...t, items: [...t.items, optimistic] }));
    try {
      const saved = await teamChatService.sendMessage({ ...input, id, conversationId, senderId: state.myId });
      patchThread(conversationId, t => ({ ...t, items: t.items.map(m => (m.id === id ? { ...saved, reactions: m.reactions } : m)) }));
      patchConversation(conversationId, c => ({
        ...c,
        lastMessageAt: saved.createdAt,
        lastMessagePreview: previewOf(saved.kind, saved.body),
        lastMessageSenderId: saved.senderId,
      }));
    } catch {
      patchThread(conversationId, t => ({ ...t, items: t.items.map(m => (m.id === id ? { ...m, pending: false, failed: true } : m)) }));
    }
  },

  async retry(message: TeamMessage) {
    patchThread(message.conversationId, t => ({ ...t, items: t.items.filter(m => m.id !== message.id) }));
    await teamChatStore.send(message.conversationId, {
      kind: message.kind === 'system' ? 'text' : message.kind,
      body: message.body,
      attachments: message.attachments,
      replyToId: message.replyToId,
    });
  },

  discardFailed(message: TeamMessage) {
    patchThread(message.conversationId, t => ({ ...t, items: t.items.filter(m => m.id !== message.id) }));
  },

  async edit(message: TeamMessage, body: string) {
    const trimmed = body.trim();
    if (!trimmed || trimmed === message.body) return;
    patchThread(message.conversationId, t => ({
      ...t,
      items: t.items.map(m => (m.id === message.id ? { ...m, body: trimmed, editedAt: new Date().toISOString() } : m)),
    }));
    try {
      await teamChatService.editMessage(message.id, trimmed);
    } catch (e) {
      patchThread(message.conversationId, t => ({ ...t, items: t.items.map(m => (m.id === message.id ? message : m)) }));
      throw e;
    }
  },

  async remove(message: TeamMessage) {
    patchThread(message.conversationId, t => ({
      ...t,
      items: t.items.map(m => (m.id === message.id ? { ...m, body: '', attachments: [], reactions: [], deletedAt: new Date().toISOString() } : m)),
    }));
    try {
      await teamChatService.deleteMessage(message);
    } catch (e) {
      patchThread(message.conversationId, t => ({ ...t, items: t.items.map(m => (m.id === message.id ? message : m)) }));
      throw e;
    }
  },

  async toggleReaction(message: TeamMessage, reaction: TeamReactionKey) {
    const myId = state.myId;
    if (!myId) return;
    const mine = message.reactions.some(r => r.collaboratorId === myId && r.reaction === reaction);
    handleReaction({
      op: mine ? 'delete' : 'insert',
      message_id: message.id,
      conversation_id: message.conversationId,
      collaborator_id: myId,
      reaction,
    });
    try {
      await teamChatService.toggleReaction(message.id, reaction, mine, myId);
    } catch {
      handleReaction({
        op: mine ? 'insert' : 'delete',
        message_id: message.id,
        conversation_id: message.conversationId,
        collaborator_id: myId,
        reaction,
      });
    }
  },

  /** Encaminha uma mensagem (texto e anexos) para conversas existentes e/ou pessoas (abre a DM se precisar) */
  async forward(message: TeamMessage, target: { conversationIds: string[]; collaboratorIds: string[] }): Promise<number> {
    const ids = new Set(target.conversationIds);
    for (const collaboratorId of target.collaboratorIds) {
      const existing = state.conversations.find(c =>
        c.kind === 'direct' && c.members.some(m => m.collaboratorId === collaboratorId));
      if (existing) { ids.add(existing.id); continue; }
      const id = await teamChatService.openDirect(collaboratorId);
      const [fresh] = await teamChatService.inbox(id);
      if (fresh) upsertConversation(fresh);
      ids.add(id);
    }
    const kind = message.kind === 'system' ? 'text' : message.kind;
    for (const conversationId of ids) {
      await teamChatStore.send(conversationId, {
        kind, body: message.body, attachments: message.attachments, forwarded: true,
      });
    }
    return ids.size;
  },

  /** "Digitando": no máximo 1 aviso a cada 3 s, sem gravar no banco */
  notifyTyping(conversationId: string) {
    const convChannel = convChannels.get(conversationId);
    if (!convChannel || !state.myId) return;
    const now = Date.now();
    if (now - lastTypingSentAt < 3000) return;
    lastTypingSentAt = now;
    void convChannel.send({ type: 'broadcast', event: 'typing', payload: { collaborator_id: state.myId } });
  },

  /** Abre a conversa numa janela flutuante (máx. 3 abertas; as mais antigas minimizam) */
  async openFloating(conversationId: string) {
    setState(s => {
      const rest = s.floating.filter(f => f.id !== conversationId);
      let next = [...rest, { id: conversationId, minimized: false }];
      const open = next.filter(f => !f.minimized);
      if (open.length > MAX_FLOATING_OPEN) {
        const toMin = new Set(open.slice(0, open.length - MAX_FLOATING_OPEN).map(f => f.id));
        next = next.map(f => (toMin.has(f.id) ? { ...f, minimized: true } : f));
      }
      return {
        floating: next.slice(-8),
        activeConversationId: s.activeConversationId === conversationId ? null : s.activeConversationId,
      };
    });
    persistFloating();
    syncConversationChannels();
    await ensureThread(conversationId);
  },

  async openDirectFloating(collaboratorId: string) {
    const existing = state.conversations.find(c =>
      c.kind === 'direct' && c.members.some(m => m.collaboratorId === collaboratorId));
    let id = existing?.id;
    if (!id) {
      id = await teamChatService.openDirect(collaboratorId);
      const [fresh] = await teamChatService.inbox(id);
      if (fresh) upsertConversation(fresh);
    }
    await teamChatStore.openFloating(id);
  },

  /** A pessoa interagiu com a janela que abriu sozinha: ela fica aberta e passa a contar como lida */
  engageFloating(conversationId: string) {
    stopPeekTimer(conversationId);
    if (!state.floating.some(f => f.id === conversationId && f.peek)) return;
    setState(s => ({ floating: s.floating.map(f => (f.id === conversationId ? { id: f.id, minimized: false } : f)) }));
    persistFloating();
    syncConversationChannels();
    scheduleMarkRead(conversationId);
  },

  /** Mouse em cima segura a janela; ao sair, a contagem recomeça */
  holdFloating(conversationId: string, hold: boolean) {
    if (!state.floating.some(f => f.id === conversationId && f.peek)) return;
    if (hold) stopPeekTimer(conversationId);
    else startPeekTimer(conversationId);
  },

  toggleFloatingMinimized(conversationId: string) {
    const f = state.floating.find(x => x.id === conversationId);
    if (!f) return;
    if (f.minimized) { void teamChatStore.openFloating(conversationId); return; }
    stopPeekTimer(conversationId);
    setState(s => ({ floating: s.floating.map(x => (x.id === conversationId ? { id: x.id, minimized: true } : x)) }));
    persistFloating();
    syncConversationChannels();
  },

  closeFloating(conversationId: string) {
    setState(s => ({ floating: s.floating.filter(x => x.id !== conversationId) }));
    persistFloating();
    syncConversationChannels();
  },

  setCentralOpen(open: boolean) {
    centralOpen = open;
  },

  requestOpen(req: OpenRequest) {
    pendingOpen = req;
    window.dispatchEvent(new CustomEvent(TEAM_CHAT_OPEN_EVENT));
    emit();
  },

  takePendingOpen(): OpenRequest | null {
    const r = pendingOpen;
    pendingOpen = null;
    return r;
  },

  hasPendingOpen: () => pendingOpen !== null,
};

export const useTeamChat = (): TeamChatState =>
  useSyncExternalStore(teamChatStore.subscribe, teamChatStore.getState, teamChatStore.getState);

export const useTeamChatUnreadTotal = (): number => {
  const s = useTeamChat();
  return s.conversations.reduce((sum, c) => sum + (c.muted ? 0 : c.unreadCount), 0);
};

// ---------------------------------------------------------------------------
// Regras de alcance (espelho do banco: f5_team_can_reach / f5_team_is_director)
// ---------------------------------------------------------------------------
export const isTeamChatDirector = (c: Pick<Collaborator, 'role' | 'isDev' | 'department' | 'sectors'> | null | undefined): boolean => {
  if (!c) return false;
  const role = String(c.role || '').toLowerCase();
  return role === 'master' || role === 'diretor' || role === 'diretoria' || Boolean(c.isDev)
    || String(c.department || '').toLowerCase() === 'diretoria'
    || (c.sectors || []).includes('diretoria');
};

const venueSet = (c: Pick<Collaborator, 'venueIds' | 'venueId'>) => {
  const set = new Set<string>(c.venueIds || []);
  if (c.venueId && c.venueId !== 'all') set.add(c.venueId);
  return set;
};

export const canTeamChatReach = (me: Collaborator | undefined, other: Collaborator | undefined): boolean => {
  if (!me || !other || me.id === other.id || !other.active) return false;
  if (isTeamChatDirector(me) || isTeamChatDirector(other)) return true;
  const mine = venueSet(me);
  for (const v of venueSet(other)) if (mine.has(v)) return true;
  return false;
};

