import { supabase, isSupabaseConfigured } from '../lib/supabase';
import { cloudflareR2Service } from '../lib/cloudflareR2';
import type {
  TeamAttachment, TeamConversation, TeamMessage, TeamMessageKind, TeamReaction, TeamReactionKey,
} from '../types/teamChat';

/**
 * Chat interno da equipe. Toda regra de acesso (mesmo Master, unidade compartilhada, Diretoria)
 * é garantida no banco por RLS e RPCs; aqui só persistência e mapeamento.
 */

export const TEAM_CHAT_PAGE_SIZE = 50;
const MESSAGE_COLUMNS = 'id, conversation_id, sender_id, kind, body, attachments, reply_to_id, edited_at, deleted_at, created_at';

const asArray = <T,>(v: unknown): T[] => (Array.isArray(v) ? (v as T[]) : []);

export const mapConversation = (r: any): TeamConversation => ({
  id: r.id,
  kind: r.kind,
  title: r.title ?? null,
  avatarUrl: r.avatar_url ?? null,
  createdBy: r.created_by ?? null,
  createdAt: r.created_at,
  lastMessageAt: r.last_message_at ?? null,
  lastMessagePreview: r.last_message_preview ?? null,
  lastMessageSenderId: r.last_message_sender_id ?? null,
  myRole: r.my_role || 'member',
  muted: Boolean(r.muted),
  pinned: Boolean(r.pinned),
  lastReadAt: r.last_read_at ?? null,
  unreadCount: Number(r.unread_count || 0),
  members: asArray<any>(r.members).map(m => ({
    collaboratorId: m.collaborator_id,
    role: m.role,
    lastReadAt: m.last_read_at ?? null,
  })),
});

export const mapMessage = (r: any, reactions: TeamReaction[] = []): TeamMessage => ({
  id: r.id,
  conversationId: r.conversation_id,
  senderId: r.sender_id ?? null,
  kind: r.kind,
  body: r.body || '',
  attachments: asArray<TeamAttachment>(r.attachments),
  replyToId: r.reply_to_id ?? null,
  editedAt: r.edited_at ?? null,
  deletedAt: r.deleted_at ?? null,
  createdAt: r.created_at,
  reactions,
});

const fail = (error: { message?: string } | null, fallback: string): never => {
  throw new Error(error?.message || fallback);
};

export const teamChatService = {
  async inbox(conversationId?: string): Promise<TeamConversation[]> {
    if (!isSupabaseConfigured) return [];
    const { data, error } = await supabase.rpc('team_chat_inbox', conversationId ? { p_conversation: conversationId } : {});
    if (error) fail(error, 'Não foi possível carregar as conversas');
    return asArray<any>(data).map(mapConversation);
  },

  /** Página de mensagens (mais novas primeiro no banco; devolve em ordem cronológica) */
  async listMessages(conversationId: string, before?: string): Promise<{ messages: TeamMessage[]; hasMore: boolean }> {
    let q = supabase
      .from('team_messages')
      .select(MESSAGE_COLUMNS)
      .eq('conversation_id', conversationId)
      .order('created_at', { ascending: false })
      .limit(TEAM_CHAT_PAGE_SIZE);
    if (before) q = q.lt('created_at', before);
    const { data, error } = await q;
    if (error) fail(error, 'Não foi possível carregar as mensagens');
    const rows = (data || []) as any[];
    const ids = rows.map(r => r.id);
    const byMessage = new Map<string, TeamReaction[]>();
    if (ids.length > 0) {
      const { data: rx } = await supabase
        .from('team_message_reactions')
        .select('message_id, collaborator_id, reaction')
        .in('message_id', ids);
      for (const r of (rx || []) as any[]) {
        const list = byMessage.get(r.message_id) || [];
        list.push({ collaboratorId: r.collaborator_id, reaction: r.reaction });
        byMessage.set(r.message_id, list);
      }
    }
    return {
      messages: rows.map(r => mapMessage(r, byMessage.get(r.id) || [])).reverse(),
      hasMore: rows.length === TEAM_CHAT_PAGE_SIZE,
    };
  },

  async getMessage(id: string): Promise<TeamMessage | null> {
    const { data } = await supabase.from('team_messages').select(MESSAGE_COLUMNS).eq('id', id).maybeSingle();
    return data ? mapMessage(data) : null;
  },

  async openDirect(otherCollaboratorId: string): Promise<string> {
    const { data, error } = await supabase.rpc('team_chat_open_direct', { p_other: otherCollaboratorId });
    if (error) fail(error, 'Não foi possível abrir a conversa');
    return data as string;
  },

  async createGroup(title: string, memberIds: string[]): Promise<string> {
    const { data, error } = await supabase.rpc('team_chat_create_group', { p_title: title, p_members: memberIds });
    if (error) fail(error, 'Não foi possível criar o grupo');
    return data as string;
  },

  async updateGroup(conversationId: string, changes: { title?: string; add?: string[]; remove?: string[] }): Promise<void> {
    const { error } = await supabase.rpc('team_chat_update_group', {
      p_conversation: conversationId,
      p_title: changes.title ?? null,
      p_add: changes.add && changes.add.length ? changes.add : null,
      p_remove: changes.remove && changes.remove.length ? changes.remove : null,
    });
    if (error) fail(error, 'Não foi possível atualizar o grupo');
  },

  async setAdmin(conversationId: string, memberId: string, isAdmin: boolean): Promise<void> {
    const { error } = await supabase.rpc('team_chat_set_admin', { p_conversation: conversationId, p_member: memberId, p_admin: isAdmin });
    if (error) fail(error, 'Não foi possível alterar o papel');
  },

  async leaveGroup(conversationId: string): Promise<void> {
    const { error } = await supabase.rpc('team_chat_leave', { p_conversation: conversationId });
    if (error) fail(error, 'Não foi possível sair do grupo');
  },

  async sendMessage(params: {
    id: string;
    conversationId: string;
    senderId: string;
    kind: Exclude<TeamMessageKind, 'system'>;
    body: string;
    attachments?: TeamAttachment[];
    replyToId?: string | null;
  }): Promise<TeamMessage> {
    const { data, error } = await supabase
      .from('team_messages')
      .insert({
        id: params.id,
        conversation_id: params.conversationId,
        sender_id: params.senderId,
        kind: params.kind,
        body: params.body,
        attachments: params.attachments || [],
        reply_to_id: params.replyToId || null,
      })
      .select(MESSAGE_COLUMNS)
      .single();
    if (error) fail(error, 'Mensagem não enviada');
    return mapMessage(data);
  },

  async editMessage(id: string, body: string): Promise<void> {
    const { error } = await supabase.from('team_messages').update({ body }).eq('id', id);
    if (error) fail(error, 'Não foi possível editar');
  },

  async deleteMessage(message: TeamMessage): Promise<void> {
    const { error } = await supabase.from('team_messages').update({ deleted_at: new Date().toISOString() }).eq('id', message.id);
    if (error) fail(error, 'Não foi possível apagar');
    // Arquivos saem do R2 junto (melhor esforço)
    for (const a of message.attachments) {
      const idx = a.url.indexOf('team-chat/');
      if (idx < 0 || a.url.includes('/storage/v1/')) continue; // só objetos do R2 deste chat
      const key = decodeURIComponent(a.url.slice(idx).split('?')[0]);
      void cloudflareR2Service.deleteFile(key).catch(() => undefined);
    }
  },

  async toggleReaction(messageId: string, reaction: TeamReactionKey, mine: boolean, myId: string): Promise<void> {
    if (mine) {
      const { error } = await supabase.from('team_message_reactions').delete()
        .eq('message_id', messageId).eq('collaborator_id', myId).eq('reaction', reaction);
      if (error) fail(error, 'Não foi possível remover a reação');
    } else {
      const { error } = await supabase.from('team_message_reactions').insert({ message_id: messageId, collaborator_id: myId, reaction });
      if (error && error.code !== '23505') fail(error, 'Não foi possível reagir');
    }
  },

  async markRead(conversationId: string, myId: string, at: string): Promise<void> {
    await supabase.from('team_conversation_members')
      .update({ last_read_at: at })
      .eq('conversation_id', conversationId)
      .eq('collaborator_id', myId);
  },

  async setMemberFlags(conversationId: string, myId: string, flags: { muted?: boolean; pinned?: boolean }): Promise<void> {
    const { error } = await supabase.from('team_conversation_members').update(flags)
      .eq('conversation_id', conversationId).eq('collaborator_id', myId);
    if (error) fail(error, 'Não foi possível salvar');
  },

  async uploadAttachment(file: File | Blob, masterId: string, conversationId: string, onProgress?: (pct: number) => void): Promise<string> {
    return cloudflareR2Service.uploadFile(file, `team-chat/${masterId}/${conversationId}`, p => onProgress?.(p.percentage));
  },
};
