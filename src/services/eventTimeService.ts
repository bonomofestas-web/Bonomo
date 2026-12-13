// Horario da festa (ajuste pelo Pos-Venda) e historico de alteracoes do contrato. Sempre escopado por master_id.
import { supabase, isSupabaseConfigured } from '../lib/supabase';

export interface PartyRow {
  id: string; code: string; title: string; venueId: string; eventDate: string | null;
  start: string; end: string; guestCount: number; pending: boolean;
}

export interface ContractHistoryEntry {
  id: string; field: string; oldValue?: string; newValue?: string; reason?: string; authorName: string; createdAt: string;
}

export const eventTimeService = {
  /** Festas de uma janela. So dados da festa: nada de valores nem dados pessoais. */
  async listParties(masterId: string, venueIds: string[], fromDate: string, past: boolean): Promise<{ rows: PartyRow[]; error?: string }> {
    if (!isSupabaseConfigured || !masterId || !venueIds.length) return { rows: [] };
    let q = supabase.from('contracts')
      .select('id, contract_code, contract_title, event_title, venue_id, event_date, event_time, event_end_time, guest_count, approval_status')
      .eq('master_id', masterId).in('venue_id', venueIds)
      .in('approval_status', ['pending_approval', 'approved', 'completed']);
    q = past ? q.lt('event_date', fromDate) : q.gte('event_date', fromDate);
    const { data, error } = await q.order('event_date', { ascending: !past }).limit(500);
    if (error) return { rows: [], error: error.message };
    return {
      rows: (data || []).map((r: any) => ({
        id: r.id, code: r.contract_code || '', title: r.contract_title || r.event_title || r.contract_code || 'Festa',
        venueId: r.venue_id, eventDate: r.event_date, start: String(r.event_time || '').slice(0, 5), end: String(r.event_end_time || '').slice(0, 5),
        guestCount: Number(r.guest_count || 0), pending: r.approval_status === 'pending_approval',
      })),
    };
  },

  async setTime(contractId: string, start: string, end: string, reason: string): Promise<string | null> {
    if (!isSupabaseConfigured) return 'Banco não configurado.';
    const { error } = await supabase.rpc('f5_set_event_time', { p_contract: contractId, p_start: start, p_end: end || null, p_reason: reason });
    return error ? error.message : null;
  },

  async setSchedule(contractId: string, date: string, start: string, end: string, reason: string): Promise<string | null> {
    if (!isSupabaseConfigured) return 'Banco não configurado.';
    const { error } = await supabase.rpc('f5_set_event_schedule', { p_contract: contractId, p_date: date, p_start: start, p_end: end || null, p_reason: reason });
    return error ? error.message : null;
  },

  /** Historico do contrato: o que o banco registrou e os ajustes feitos na ficha do cliente. */
  async history(contractId: string, masterId: string): Promise<ContractHistoryEntry[]> {
    if (!isSupabaseConfigured || !contractId || !masterId) return [];
    const [audit, card] = await Promise.all([
      supabase.from('contract_audit_log').select('id, field, old_value, new_value, reason, author_name, created_at')
        .eq('contract_id', contractId).eq('master_id', masterId).order('created_at', { ascending: false }).limit(200),
      supabase.from('contract_card_changes').select('id, field, old_value, new_value, reason, author_name, created_at')
        .eq('contract_id', contractId).eq('master_id', masterId).in('field', ['guest_count', 'event_date']).order('created_at', { ascending: false }).limit(100),
    ]);
    const map = (r: any, prefix: string): ContractHistoryEntry => ({
      id: `${prefix}${r.id}`, field: prefix ? `card_${r.field}` : r.field, oldValue: r.old_value ?? undefined, newValue: r.new_value ?? undefined,
      reason: r.reason ?? undefined, authorName: r.author_name || 'Sistema', createdAt: r.created_at,
    });
    return [...(audit.data || []).map(r => map(r, '')), ...(card.data || []).map(r => map(r, 'c'))]
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  },
};
