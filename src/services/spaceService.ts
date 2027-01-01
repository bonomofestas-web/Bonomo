import { supabase } from '../lib/supabase';

/** Espaços de trabalho: uma pessoa pode ter vínculo com vários. O espaço ativo vai no token da sessão. */
export interface MySpace {
  spaceId: string; name: string; kind: 'company' | 'traffic_manager' | 'personal'; role: string;
  collaboratorId: string; isPriority: boolean; lastUsedAt: string | null; joinedAt: string; isActive: boolean;
}
export interface SpaceInvite { id: string; spaceId: string; spaceName: string; role: string; inviterName: string | null; createdAt: string }
export interface TrafficLink { id: string; managerName: string | null; requestedBy: string; status: 'pending' | 'active' | 'rejected' | 'revoked'; createdAt: string }
export interface MyClient { id: string; clientSpaceId: string; clientName: string; status: TrafficLink['status']; createdAt: string }

const ACTIVE_FLAG = 'f5_space_checked';

const rpc = async <T>(fn: string, args?: Record<string, unknown>): Promise<T> => {
  const { data, error } = await supabase.rpc(fn, args as any);
  if (error) throw new Error(error.message);
  return data as T;
};

/** Gestão (Central) ou o sistema do espaço: vale para a aba, também depois de recarregar. */
export const PLATFORM_MODE_KEY = 'f5_platform_mode';
/** Escolher um workspace pelo nome abre o sistema dele, nunca a Central de Gestão. */
export const preferSystem = () => { try { sessionStorage.setItem(PLATFORM_MODE_KEY, 'tests'); } catch { /* sem sessionStorage */ } };

export interface SpaceCard { total: number; logos: string[]; ownerName: string; ownerAvatar: string; isMine: boolean; isF5: boolean }

export const spaceService = {
  async mySpaces(): Promise<MySpace[]> {
    const rows = await rpc<any[]>('my_spaces');
    return (rows || []).map(r => ({
      spaceId: r.space_id, name: r.name, kind: r.kind, role: r.role, collaboratorId: r.collaborator_id,
      isPriority: Boolean(r.is_priority), lastUsedAt: r.last_used_at, joinedAt: r.joined_at, isActive: Boolean(r.is_active),
    }));
  },
  /** Por workspace: negócios que eu acesso, primeiras logos, dono e se é o espaço da F5. */
  async cards(): Promise<Record<string, SpaceCard>> {
    const rows = await rpc<any[]>('my_space_cards');
    return Object.fromEntries((rows || []).map(r => [r.space_id, { total: Number(r.total) || 0, logos: r.logos || [], ownerName: r.owner_name || '', ownerAvatar: r.owner_avatar || '', isMine: Boolean(r.is_mine), isF5: Boolean(r.is_f5) }]));
  },
  async myInvites(): Promise<SpaceInvite[]> {
    const rows = await rpc<any[]>('my_space_invites');
    return (rows || []).map(r => ({ id: r.id, spaceId: r.space_id, spaceName: r.space_name, role: r.role, inviterName: r.inviter_name, createdAt: r.created_at }));
  },
  async answerInvite(id: string, accept: boolean): Promise<string | null> {
    return rpc<string | null>('space_answer_invite', { p_invite: id, p_accept: accept });
  },
  async rename(spaceId: string, name: string): Promise<string> { return rpc<string>('space_rename', { p_space: spaceId, p_name: name }); },
  /** Negócios do espaço (só o responsável principal enxerga a lista). */
  async units(spaceId: string): Promise<Array<{ id: string; name: string }>> {
    const rows = await rpc<any[]>('space_units', { p_space: spaceId });
    return (rows || []).map(r => ({ id: r.id, name: r.name }));
  },
  async setPriority(spaceId: string, on: boolean): Promise<void> {
    await rpc('space_set_priority', { p_space: spaceId, p_on: on });
    if (on) await rpc('space_set_login_ask', { p_on: false });
  },
  /** Perguntar o workspace a cada entrada, em vez de abrir o principal ou o mais antigo. */
  async askOnLogin(): Promise<boolean> { return Boolean(await rpc<boolean>('space_login_ask')); },
  async setAskOnLogin(on: boolean): Promise<void> { await rpc('space_set_login_ask', { p_on: on }); },
  async canCreate(): Promise<boolean> { return Boolean(await rpc<boolean>('space_can_create')); },

  /** Troca o espaço ativo: o servidor grava no token, a sessão é renovada e a tela recarrega do zero (sem sobras do espaço anterior). */
  /** system: a pessoa escolheu o workspace pelo nome (abre o sistema, não a Central). */
  /** keepUrl: só na entrada automática, para não perder o link aberto. Numa troca pedida, começa do início. */
  async switchTo(spaceId: string, purge: () => void, system = false, keepUrl = false): Promise<void> {
    const { data } = await supabase.auth.getSession();
    const token = data.session?.access_token;
    if (!token) throw new Error('Sessão expirada. Entre de novo.');
    const resp = await fetch('/api/spaces', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({ spaceId }),
    });
    const body = await resp.json().catch(() => ({}));
    if (!resp.ok) throw new Error(body?.error || 'Não foi possível trocar de espaço.');
    const { error } = await supabase.auth.refreshSession();
    if (error) throw new Error('Não foi possível renovar a sessão.');
    void supabase.rpc('space_touch', { p_space: spaceId });
    purge();
    if (system) preferSystem(); // depois da limpeza, que zera a sessionStorage
    try { sessionStorage.setItem(ACTIVE_FLAG, '1'); } catch { /* sem sessionStorage */ }
    // tela, funil e conversa abertos eram do espaço anterior
    if (keepUrl) window.location.reload();
    else window.location.replace(window.location.pathname);
  },
  wasChecked(): boolean { try { return sessionStorage.getItem(ACTIVE_FLAG) === '1'; } catch { return false; } },
  markChecked(): void { try { sessionStorage.setItem(ACTIVE_FLAG, '1'); } catch { /* sem sessionStorage */ } },
  clearChecked(): void { try { sessionStorage.removeItem(ACTIVE_FLAG); } catch { /* sem sessionStorage */ } },

  // Gestor de tráfego
  async myClientCode(): Promise<string | null> { return (await rpc<string | null>('my_space_client_code')) || null; },
  async requestLink(code: string): Promise<void> { await rpc('tm_request_link', { p_code: code }); },
  async answerLink(id: string, accept: boolean): Promise<void> { await rpc('tm_answer_link', { p_link: id, p_accept: accept }); },
  async revokeLink(id: string): Promise<void> { await rpc('tm_revoke_link', { p_link: id }); },
  async clientLinks(): Promise<TrafficLink[]> {
    const rows = await rpc<any[]>('tm_client_links');
    return (rows || []).map(r => ({ id: r.id, managerName: r.manager_name, requestedBy: r.requested_by, status: r.status, createdAt: r.created_at }));
  },
  async myClients(): Promise<MyClient[]> {
    const rows = await rpc<any[]>('tm_my_clients');
    return (rows || []).map(r => ({ id: r.id, clientSpaceId: r.client_space_id, clientName: r.client_name, status: r.status, createdAt: r.created_at }));
  },
};
