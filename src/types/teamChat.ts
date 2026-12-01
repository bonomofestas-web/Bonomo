// Chat interno da equipe (aba Equipe). Espelha supabase/migrations/20261204100000_team_chat.sql

export type TeamConversationKind = 'direct' | 'group';
export type TeamMemberRole = 'owner' | 'admin' | 'member';
export type TeamMessageKind = 'text' | 'image' | 'file' | 'audio' | 'system';
export type TeamReactionKey = 'thumbs-up' | 'heart' | 'check' | 'laugh' | 'party' | 'eye';

export const TEAM_REACTION_KEYS: TeamReactionKey[] = ['thumbs-up', 'heart', 'check', 'laugh', 'party', 'eye'];

export interface TeamAttachment {
  url: string;
  name: string;
  mime: string;
  size: number;
  durationMs?: number;
  width?: number;
  height?: number;
}

export interface TeamConversationMember {
  collaboratorId: string;
  role: TeamMemberRole;
  lastReadAt: string | null;
}

export interface TeamConversation {
  id: string;
  kind: TeamConversationKind;
  title: string | null;
  avatarUrl: string | null;
  createdBy: string | null;
  createdAt: string;
  lastMessageAt: string | null;
  lastMessagePreview: string | null;
  lastMessageSenderId: string | null;
  myRole: TeamMemberRole;
  muted: boolean;
  pinned: boolean;
  lastReadAt: string | null;
  unreadCount: number;
  members: TeamConversationMember[];
}

export interface TeamReaction {
  collaboratorId: string;
  reaction: TeamReactionKey;
}

export interface TeamMessage {
  id: string;
  conversationId: string;
  senderId: string | null;
  kind: TeamMessageKind;
  body: string;
  attachments: TeamAttachment[];
  replyToId: string | null;
  editedAt: string | null;
  deletedAt: string | null;
  createdAt: string;
  reactions: TeamReaction[];
  /** Encaminhada de outra conversa */
  forwarded?: boolean;
  /** Mensagem local ainda não confirmada pelo banco */
  pending?: boolean;
  failed?: boolean;
}
