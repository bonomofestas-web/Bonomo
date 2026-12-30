import { supabase } from '../lib/supabase';

/** Avatares entregues pela Gestão e central de solicitações. Tudo passa por funções do banco (sem gravação direta). */
export type AvatarStatus = 'pendente' | 'em_configuracao' | 'configurado';
export type RequestKind = 'avatar_padrao' | 'avatar_personalizado' | 'configurar_conta' | 'marketplace' | 'outro';
export type RequestStatus = 'aberto' | 'em_andamento' | 'concluido' | 'recusado';

export interface AccountAvatar {
  id: string; template_id: string | null; is_custom: boolean; name: string; photo_url: string | null; brief: string | null;
  status: AvatarStatus; agent_id: string | null; created_at: string; role_title?: string | null; notes?: string | null; requested_by?: string | null;
  due_at?: string | null; first_contact_at?: string | null; onboarding_done_at?: string | null; released_at?: string | null;
}
export interface AvatarOverview { custom_limit: number | null; custom_used: number; items: AccountAvatar[] }
export interface AvatarTemplate { id: string; name: string; role_title: string; description: string; photo_url: string | null; area: 'comercial' | 'pos_venda'; active: boolean; sort_order: number }
export interface Attachment { name: string; url: string }
export interface CatalogItem { id: string; name: string; role_title: string; description: string; photo_url: string | null; area: 'comercial' | 'pos_venda'; requested: boolean }
export interface AvatarCatalog { limit: number; used: number; items: CatalogItem[] }
export interface MyRequest { attachments?: Attachment[]; id: string; kind: RequestKind; title: string; body: string | null; status: RequestStatus; response: string | null; created_at: string }
export interface PlatformRequest extends MyRequest {
  master_id: string; account_name: string | null; ref_id: string | null; requested_by_name: string | null; requested_by_email: string | null; handled_by: string | null; handled_at: string | null;
}

export const AVATAR_STATUS: Record<AvatarStatus, string> = { pendente: 'Solicitado', em_configuracao: 'Em configuração', configurado: 'Em treinamento' };
export const REQUEST_STATUS: Record<RequestStatus, string> = { aberto: 'Aberto', em_andamento: 'Em andamento', concluido: 'Concluído', recusado: 'Recusado' };
export const REQUEST_KIND: Record<RequestKind, string> = {
  avatar_padrao: 'Avatar padrão', avatar_personalizado: 'Avatar personalizado', configurar_conta: 'Configurar conta', marketplace: 'Marketplace', outro: 'Outro',
};

const rpc = async <T>(fn: string, args?: Record<string, unknown>): Promise<T> => {
  const { data, error } = await supabase.rpc(fn, args as any);
  if (error) throw new Error(error.message);
  return data as T;
};

export const avatarService = {
  // Dono da conta
  overview: () => rpc<AvatarOverview>('my_avatar_overview'),
  requestCustom: (name: string, photo: string, brief: string, files: Attachment[] = [], form?: Record<string, unknown>) => rpc<string>('avatar_request_custom', form
    ? { p_name: name, p_photo: photo, p_brief: brief, p_files: files, p_form: form }
    : { p_name: name, p_photo: photo, p_brief: brief, p_files: files }),
  catalog: () => rpc<AvatarCatalog>('avatar_catalog'),
  requestTemplate: (template: string, venueId: string, funnelIds: string[]) => rpc<string>('avatar_request_template', { p_template: template, p_venue: venueId, p_funnels: funnelIds }),
  rename: (id: string, name: string) => rpc<void>('avatar_rename', { p_id: id, p_name: name }),
  markContact: (id: string) => rpc<void>('avatar_mark_contact', { p_id: id }),
  release: (id: string) => rpc<void>('avatar_release', { p_id: id }),
  setDue: (id: string, due: string) => rpc<void>('platform_avatar_set_due', { p_id: id, p_due: due }),
  /** Gestão: avisa o dono por e-mail que o avatar ficou pronto (só envia se o Resend estiver configurado no servidor). */
  async notifyReady(id: string, stage: 'em_configuracao' | 'configurado' = 'configurado'): Promise<boolean> {
    const { data: { session } } = await supabase.auth.getSession();
    const r = await fetch('/api/avatar-ready', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${session?.access_token || ''}` }, body: JSON.stringify({ avatarId: id, stage }) });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(j.error || 'Não foi possível avisar o dono.');
    return Boolean(j.emailed);
  },
  setEnabled: (id: string, on: boolean) => rpc<void>('avatar_set_enabled', { p_id: id, p_on: on }),
  requestAccount: (kind: 'configurar_conta' | 'outro', title: string, body: string) => rpc<string>('account_request_create', { p_kind: kind, p_title: title, p_body: body }),
  async myRequests(): Promise<MyRequest[]> {
    const { data, error } = await supabase.from('platform_requests').select('id, kind, title, body, status, response, created_at').order('created_at', { ascending: false }).limit(50);
    if (error) throw new Error(error.message);
    return (data || []) as MyRequest[];
  },
  // Central de Gestão
  templates: () => rpc<AvatarTemplate[]>('platform_avatar_templates'),
  saveTemplate: (p: AvatarTemplate) => rpc<void>('platform_avatar_template_save', { p }),
  deleteTemplate: (id: string) => rpc<void>('platform_avatar_template_delete', { p_id: id }),
  accountAvatars: (master: string) => rpc<{ custom_limit: number | null; items: AccountAvatar[] }>('platform_account_avatars', { p_master: master }),
  addTemplate: (master: string, template: string) => rpc<string | null>('platform_avatar_add_template', { p_master: master, p_template: template }),
  provision: (id: string) => rpc<string>('platform_avatar_provision', { p_id: id }),
  setStatus: (id: string, status: AvatarStatus, notes: string | null) => rpc<void>('platform_avatar_set_status', { p_id: id, p_status: status, p_notes: notes }),
  requests: (status?: RequestStatus) => rpc<PlatformRequest[]>('platform_requests_list', { p_status: status ?? null }),
  updateRequest: (id: string, status: RequestStatus, response: string | null) => rpc<void>('platform_request_update', { p_id: id, p_status: status, p_response: response }),
};
