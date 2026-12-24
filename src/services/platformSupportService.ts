import { supabase } from '../lib/supabase';
import type { Attachment, AvatarStatus } from './avatarService';

/** Suporte da Gestão: chamados (#TKT) e implementações (#IMP). Tudo por funções que exigem admin da plataforma. */
export type SupportKind = 'ticket' | 'implementation';
export type SupportStatus = 'new' | 'in_progress' | 'resolved';
export type ImpStage = AvatarStatus | 'pronto';

export interface SupportRow {
  id: string; code: string; kind: SupportKind; title: string; status: SupportStatus; stage: ImpStage | null; tags: string[]; module: string;
  master_id: string | null; account: string | null; user_name: string; created_at: string; last_at: string; last_text: string | null; unread: boolean;
}
export interface SupportMessage { id: string; sender_name: string; sender_role: string; message: string; created_at: string }
export interface SupportEvent { id: string; kind: 'note' | 'status' | 'system'; author_name: string | null; text: string; created_at: string }
export interface SupportAvatar {
  id: string; name: string; photo_url: string | null; brief: string | null; status: AvatarStatus; agent_id: string | null; area: 'comercial' | 'pos_venda' | null;
  venue_id: string | null; venue_name: string | null; request_form: Record<string, any>; attachments: Attachment[]; is_custom: boolean; released_at: string | null;
  notified_stages: string[]; template_id: string | null;
}
export interface SupportDetail {
  ticket: Record<string, any> & { id: string; ticket_code: string; kind: SupportKind; status: SupportStatus; stage: ImpStage | null; tags: string[]; master_id: string | null; account: string | null; description: string; attachments: Attachment[]; image_url?: string | null; video_url?: string | null };
  messages: SupportMessage[]; events: SupportEvent[]; avatar: SupportAvatar | null;
}

export const SUPPORT_STATUS: Record<SupportStatus, string> = { new: 'Novo', in_progress: 'Em andamento', resolved: 'Resolvido' };
export const IMP_STAGES: Array<{ id: ImpStage; label: string }> = [
  { id: 'pendente', label: 'Solicitado' }, { id: 'em_configuracao', label: 'Em configuração' }, { id: 'configurado', label: 'Em treinamento' }, { id: 'pronto', label: 'Pronto' },
];

const rpc = async <T>(fn: string, args?: Record<string, unknown>): Promise<T> => {
  const { data, error } = await supabase.rpc(fn, args as any);
  if (error) throw new Error(error.message);
  return data as T;
};

export const platformSupportService = {
  list: () => rpc<SupportRow[]>('platform_support_list'),
  detail: (id: string) => rpc<SupportDetail>('platform_support_detail', { p_id: id }),
  setStatus: (id: string, status: SupportStatus) => rpc<void>('platform_support_set_status', { p_id: id, p_status: status }),
  setTags: (id: string, tags: string[]) => rpc<void>('platform_support_set_tags', { p_id: id, p_tags: tags }),
  note: (id: string, text: string) => rpc<void>('platform_support_note', { p_id: id, p_text: text, p_kind: 'note' }),
  send: (id: string, text: string) => rpc<void>('platform_support_send', { p_id: id, p_text: text }),
};
