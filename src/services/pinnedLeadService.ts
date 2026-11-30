import { supabase, isSupabaseConfigured } from '../lib/supabase';

export type PinnedEntityType = 'lead' | 'client';

export interface UserPinnedLead {
  id: string;
  masterId: string;
  userId: string;
  leadId: string | null;
  clientId: string | null;
  targetId: string;
  entityType: PinnedEntityType;
  position: number;
  createdAt: string;
}

const SELECT_COLUMNS = 'id, master_id, user_id, lead_id, client_id, position, created_at';

const mapRow = (row: any): UserPinnedLead => {
  const leadId = row.lead_id || null;
  const clientId = row.client_id || null;
  const entityType: PinnedEntityType = clientId && !leadId ? 'client' : 'lead';
  return {
    id: row.id,
    masterId: row.master_id,
    userId: row.user_id,
    leadId,
    clientId,
    targetId: (clientId || leadId || '') as string,
    entityType,
    position: Number(row.position || 0),
    createdAt: row.created_at,
  };
};

export const pinnedLeadService = {
  async listPinned(masterId: string, userId: string): Promise<UserPinnedLead[]> {
    if (!isSupabaseConfigured || !masterId || !userId) return [];
    try {
      const { data, error } = await supabase
        .from('user_pinned_leads')
        .select(SELECT_COLUMNS)
        .eq('master_id', masterId)
        .eq('user_id', userId)
        .order('position', { ascending: true })
        .order('created_at', { ascending: false });
      if (error) return [];
      return (data || []).map(mapRow);
    } catch {
      return [];
    }
  },

  async pinItem(
    masterId: string,
    userId: string,
    targetId: string,
    entityType: PinnedEntityType = 'lead',
    position = 0
  ): Promise<UserPinnedLead | null> {
    if (!isSupabaseConfigured || !masterId || !userId || !targetId) return null;
    const isClient = entityType === 'client';
    const payload = {
      master_id: masterId,
      user_id: userId,
      lead_id: isClient ? null : targetId,
      client_id: isClient ? targetId : null,
      position,
    };
    const onConflict = isClient ? 'master_id,user_id,client_id' : 'master_id,user_id,lead_id';
    const { data, error } = await supabase
      .from('user_pinned_leads')
      .upsert(payload, { onConflict })
      .select(SELECT_COLUMNS)
      .single();
    if (error || !data) throw error || new Error('Falha ao adicionar ao Acesso Rápido.');
    return mapRow(data);
  },

  async unpinItem(
    masterId: string,
    userId: string,
    targetId: string,
    entityType?: PinnedEntityType
  ): Promise<void> {
    if (!isSupabaseConfigured || !masterId || !userId || !targetId) return;
    let query = supabase
      .from('user_pinned_leads')
      .delete()
      .eq('master_id', masterId)
      .eq('user_id', userId);
    if (entityType === 'client') {
      query = query.eq('client_id', targetId);
    } else if (entityType === 'lead') {
      query = query.eq('lead_id', targetId);
    } else {
      query = query.or(`lead_id.eq.${targetId},client_id.eq.${targetId}`);
    }
    await query;
  },

  async pinLead(masterId: string, userId: string, leadId: string, position = 0): Promise<UserPinnedLead | null> {
    return this.pinItem(masterId, userId, leadId, 'lead', position);
  },

  async unpinLead(masterId: string, userId: string, leadId: string): Promise<void> {
    return this.unpinItem(masterId, userId, leadId);
  },
};
