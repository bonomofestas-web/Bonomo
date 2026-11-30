import { supabase, isSupabaseConfigured } from '../lib/supabase';
import type { ShareResource, VenueShareMembership, VenueShareChange } from '../types/admin';

/** Ordem de exibição e de liberação (cada recurso depende dos anteriores indicados em SHARE_RESOURCE_DEPS). */
export const SHARE_RESOURCES: ShareResource[] = ['contacts', 'clients', 'suppliers', 'contracts', 'connections'];

/** Mesma regra da função public.share_resource_deps no banco. */
export const SHARE_RESOURCE_DEPS: Record<ShareResource, ShareResource[]> = {
  contacts: [],
  clients: ['contacts'],
  suppliers: ['contacts'],
  contracts: ['clients'],
  connections: ['contacts'],
};

export const SHARE_RESOURCE_LABELS: Record<ShareResource, { label: string; description: string }> = {
  contacts: { label: 'Contatos', description: 'Base de contatos e leads: busca, ficha e preenchimento automático.' },
  clients: { label: 'Clientes', description: 'Clientes de pós-venda das outras unidades.' },
  suppliers: { label: 'Fornecedores e colaboradores', description: 'Fornecedores e colaboradores cadastrados na base.' },
  contracts: { label: 'Contratos', description: 'Contratos fechados pelas outras unidades.' },
  connections: { label: 'Conexões (WhatsApp, Facebook)', description: 'Usar as instâncias e conexões das outras unidades para conversar.' },
};

export interface VenueSharingResult {
  ok: boolean;
  noop?: boolean;
  dry_run?: boolean;
  blocked_by?: ShareResource;
  merge?: number;
  move?: number;
  split?: number;
  copies?: number;
  cascade?: ShareResource[];
  isolated?: ShareResource[];
}

export const venueSharingService = {
  /** Grupos de compartilhamento das unidades do Master (RLS: só o próprio Master). */
  async getMembership(masterId: string): Promise<VenueShareMembership[]> {
    if (!isSupabaseConfigured || !masterId) return [];
    const { data, error } = await supabase
      .from('venue_share_membership')
      .select('master_id, venue_id, resource, group_id')
      .eq('master_id', masterId);
    if (error) {
      // Tabela ainda não migrada neste banco: segue sem compartilhamento (cada unidade isolada)
      if (error.code !== 'PGRST205' && error.code !== '42P01') console.warn('[venueSharingService.getMembership]', error.message);
      return [];
    }
    return (data || []).map((r: any) => ({
      masterId: r.master_id,
      venueId: r.venue_id,
      resource: r.resource,
      groupId: r.group_id,
    }));
  },

  /** Histórico de mudanças (só Master/dev enxerga pela RLS). */
  async getChanges(masterId: string, limit = 30): Promise<VenueShareChange[]> {
    if (!isSupabaseConfigured || !masterId) return [];
    const { data, error } = await supabase
      .from('venue_share_changes')
      .select('id, resource, venue_id, action, affected_count, details, changed_by, changed_at')
      .eq('master_id', masterId)
      .order('changed_at', { ascending: false })
      .limit(limit);
    if (error) return [];
    return (data || []).map((r: any) => ({
      id: r.id,
      resource: r.resource,
      venueId: r.venue_id,
      action: r.action,
      affectedCount: r.affected_count || 0,
      details: r.details,
      changedBy: r.changed_by,
      changedAt: r.changed_at,
    }));
  },

  /**
   * Compartilha `resource` da unidade com a unidade alvo, ou isola (target = null).
   * `dryRun` só calcula o efeito para o modal de confirmação. A validação (Master, dependências, mesmo Master) é no banco.
   */
  async setSharing(venueId: string, resource: ShareResource, targetVenueId: string | null, dryRun: boolean): Promise<VenueSharingResult> {
    const { data, error } = await supabase.rpc('set_venue_sharing', {
      p_venue_id: venueId,
      p_resource: resource,
      p_target_venue_id: targetVenueId,
      p_dry_run: dryRun,
    });
    if (error) throw new Error(error.message);
    return (data || { ok: false }) as VenueSharingResult;
  },
};

/** Unidades que compartilham `resource` com cada unidade informada (inclui as próprias). */
export function expandSharedVenueIds(
  membership: VenueShareMembership[],
  venueIds: string[],
  resource: ShareResource
): string[] {
  const groups = new Set(
    membership.filter(m => m.resource === resource && venueIds.includes(m.venueId)).map(m => m.groupId)
  );
  const shared = membership.filter(m => m.resource === resource && groups.has(m.groupId)).map(m => m.venueId);
  return Array.from(new Set([...venueIds, ...shared]));
}
