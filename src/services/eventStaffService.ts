import { supabase, isSupabaseConfigured } from '../lib/supabase';

/** Escala das festas: quem trabalha em cada contrato (equipe do sistema ou freelancer da base de contatos). */
export interface EventStaff {
  id: string;
  contractId: string;
  contactId?: string;
  collaboratorId?: string;
  personName: string;
  role?: string;
  sector?: string;
  partyTitle: string;
  partyDate?: string;
}

export interface Party { id: string; title: string; date?: string }

const partyTitle = (c: any) => c?.event_title || c?.contract_title || c?.client_snapshot?.name || c?.contract_code || 'Festa';

const mapRow = (r: any): EventStaff => ({
  id: r.id, contractId: r.contract_id, contactId: r.contact_id || undefined, collaboratorId: r.collaborator_id || undefined,
  personName: r.person_name, role: r.role || undefined, sector: r.sector || undefined, partyTitle: partyTitle(r.contracts), partyDate: r.contracts?.event_date || undefined,
});

const SELECT = 'id, contract_id, contact_id, collaborator_id, person_name, role, sector, contracts(event_title, contract_title, contract_code, event_date, client_snapshot)';
const PARTY = 'id, event_title, contract_title, contract_code, event_date, client_snapshot';

export const eventStaffService = {
  async listByContract(masterId: string, contractId: string): Promise<EventStaff[]> {
    if (!isSupabaseConfigured || !masterId || !contractId) return [];
    const { data, error } = await supabase.from('event_staff').select(SELECT).eq('master_id', masterId).eq('contract_id', contractId).order('created_at');
    if (error) console.warn('[eventStaffService.listByContract]', error.message);
    return (data || []).map(mapRow);
  },

  async listByPerson(masterId: string, person: { contactId?: string; collaboratorId?: string }): Promise<EventStaff[]> {
    const or = [person.contactId && `contact_id.eq.${person.contactId}`, person.collaboratorId && `collaborator_id.eq.${person.collaboratorId}`].filter(Boolean).join(',');
    if (!isSupabaseConfigured || !masterId || !or) return [];
    const { data, error } = await supabase.from('event_staff').select(SELECT).eq('master_id', masterId).or(or).limit(200);
    if (error) console.warn('[eventStaffService.listByPerson]', error.message);
    return (data || []).map(mapRow).sort((a, b) => (a.partyDate || '').localeCompare(b.partyDate || ''));
  },

  /** Festas da unidade que ainda podem receber escala (as de hoje em diante). */
  async upcomingParties(masterId: string, venueId: string): Promise<Party[]> {
    if (!isSupabaseConfigured || !masterId || !venueId) return [];
    const today = new Date().toLocaleDateString('en-CA');
    const { data } = await supabase.from('contracts').select(PARTY).eq('master_id', masterId).eq('venue_id', venueId)
      .neq('approval_status', 'canceled').gte('event_date', today).order('event_date').limit(300);
    return (data || []).map((c: any) => ({ id: c.id, title: partyTitle(c), date: c.event_date || undefined }));
  },

  /** Freelancers: contatos marcados como colaborador na unidade. */
  async freelancers(masterId: string, venueId: string): Promise<{ contactId: string; name: string; collaboratorId?: string }[]> {
    if (!isSupabaseConfigured || !masterId || !venueId) return [];
    const { data } = await supabase.from('contacts').select('id, name, collaborator_id, contact_venue_access!inner(venue_id)')
      .eq('master_id', masterId).eq('is_collaborator', true).is('deleted_at', null).eq('contact_venue_access.venue_id', venueId).order('name').limit(500);
    return (data || []).map((c: any) => ({ contactId: c.id, name: c.name, collaboratorId: c.collaborator_id || undefined }));
  },

  async add(params: { masterId: string; venueId?: string; contractId: string; contactId?: string; collaboratorId?: string; personName: string; role?: string; sector?: string; createdByName?: string }): Promise<'ok' | 'repeated' | 'error'> {
    if (!isSupabaseConfigured) return 'error';
    const { error } = await supabase.from('event_staff').insert({
      master_id: params.masterId, venue_id: params.venueId || null, contract_id: params.contractId, contact_id: params.contactId || null,
      collaborator_id: params.collaboratorId || null, person_name: params.personName, role: params.role?.trim() || null, sector: params.sector?.trim() || null, created_by_name: params.createdByName || null,
    });
    if (!error) return 'ok';
    if (error.code === '23505') return 'repeated';
    console.warn('[eventStaffService.add]', error.message);
    return 'error';
  },

  async remove(masterId: string, id: string): Promise<boolean> {
    if (!isSupabaseConfigured) return false;
    const { error } = await supabase.from('event_staff').delete().eq('id', id).eq('master_id', masterId);
    return !error;
  },
};
