import { supabase, isSupabaseConfigured } from '../lib/supabase';
import { isDemoMode } from '../demo/demoMode';
import { generateBase36Code } from './contactService';
import type { EventShift, Proposal, ProposalStatus } from '../types/admin';
import { fallbackEventType } from '../utils/contractForm';

const COLUMNS = 'id, master_id, proposal_code, venue_id, lead_id, contact_id, title, event_type, event_date, guest_count, package_name, total_amount, payment_summary, client_snapshot, file_url, attachments, notes, closer_id, closer_name, sdr_id, sdr_name, status, product_item_id, valid_until, event_shift, event_time, hold_date, payment_plan, replaces_proposal_id, expired_at, lost_reason, converted_contract_id, converted_at, source, proposal_date, created_by_id, created_by_name, created_at, updated_at';

const mapRow = (r: any): Proposal => ({
  id: r.id,
  masterId: r.master_id,
  proposalCode: r.proposal_code,
  venueId: r.venue_id,
  leadId: r.lead_id,
  contactId: r.contact_id,
  title: r.title,
  eventType: r.event_type,
  eventDate: r.event_date,
  guestCount: r.guest_count,
  packageName: r.package_name,
  productItemId: r.product_item_id,
  totalAmount: Number(r.total_amount || 0),
  paymentSummary: r.payment_summary,
  clientSnapshot: r.client_snapshot || {},
  fileUrl: r.file_url,
  attachments: Array.isArray(r.attachments) ? r.attachments : [],
  notes: r.notes,
  closerId: r.closer_id,
  closerName: r.closer_name,
  sdrId: r.sdr_id,
  sdrName: r.sdr_name,
  status: r.status as ProposalStatus,
  validUntil: r.valid_until,
  eventShift: r.event_shift || 'noite',
  replacesProposalId: r.replaces_proposal_id,
  eventTime: r.event_time,
  holdDate: r.hold_date !== false,
  paymentPlan: r.payment_plan,
  expiredAt: r.expired_at,
  lostReason: r.lost_reason,
  convertedContractId: r.converted_contract_id,
  convertedAt: r.converted_at,
  source: r.source,
  proposalDate: r.proposal_date,
  createdById: r.created_by_id,
  createdByName: r.created_by_name,
  createdAt: r.created_at,
  updatedAt: r.updated_at,
});

export interface CreateProposalParams {
  masterId: string;
  venueId: string;
  leadId?: string | null;
  contactId?: string | null;
  title: string;
  eventType?: string;
  eventDate?: string | null;
  guestCount?: number | null;
  packageName?: string | null;
  productItemId?: string | null;
  totalAmount: number;
  paymentSummary?: string | null;
  clientSnapshot?: Record<string, any>;
  fileUrl?: string | null;
  notes?: string | null;
  closerId?: string | null;
  closerName?: string | null;
  sdrId?: string | null;
  sdrName?: string | null;
  source?: string;
  proposalDate?: string | null;
  createdByName?: string | null;
  createdById?: string | null;
  /** Validade da oferta (AAAA-MM-DD): com data da festa, pré-reserva o dia até esta data */
  validUntil?: string | null;
  eventShift?: EventShift;
  replacesProposalId?: string | null;
  eventTime?: string | null;
  holdDate?: boolean;
  paymentPlan?: Proposal['paymentPlan'];
  attachments?: Proposal['attachments'];
}

/** Propostas comerciais: ativo documental do comercial (lead/contato) que, ao evoluir, vira contrato. Sempre escopado por master_id. */
/** Orçamento enxuto para o Dashboard (sem anexos nem snapshot). */
export interface DashboardProposal {
  id: string; venueId: string; leadId: string; title: string; total: number; status: string;
  validUntil: string; createdAt: string; updatedAt: string; closerId: string; sdrId: string;
}

export const proposalService = {
  /** Em aberto (qualquer data) e criadas desde `sinceIso`, só do Master e das unidades informadas. */
  async listForDashboard(masterId: string, venueIds: string[], sinceIso: string): Promise<DashboardProposal[]> {
    if (isDemoMode) return JSON.parse(localStorage.getItem('f5_demo_proposals') || '[]');
    if (!masterId || !venueIds.length || !isSupabaseConfigured) return [];
    const { data, error } = await supabase.from('proposals')
      .select('id, venue_id, lead_id, title, total_amount, status, valid_until, created_at, updated_at, closer_id, sdr_id')
      .eq('master_id', masterId).in('venue_id', venueIds)
      .or(`status.in.(active,expired),created_at.gte.${sinceIso}`)
      .order('created_at', { ascending: false }).limit(1000);
    if (error) return [];
    return (data || []).map((r: any) => ({
      id: r.id, venueId: r.venue_id, leadId: r.lead_id || '', title: r.title || 'Orçamento', total: Number(r.total_amount || 0),
      status: r.status, validUntil: r.valid_until || '', createdAt: r.created_at, updatedAt: r.updated_at || r.created_at,
      closerId: r.closer_id || '', sdrId: r.sdr_id || '',
    }));
  },
  async list(params: { masterId: string; status?: ProposalStatus; leadId?: string; contactId?: string }): Promise<Proposal[]> {
    if (!isSupabaseConfigured || !params.masterId) return [];
    let q = supabase.from('proposals').select(COLUMNS).eq('master_id', params.masterId).order('created_at', { ascending: false }).limit(500);
    if (params.status) q = q.eq('status', params.status);
    if (params.leadId) q = q.eq('lead_id', params.leadId);
    if (params.contactId) q = q.eq('contact_id', params.contactId);
    const { data, error } = await q;
    if (error) { console.error('[proposalService.list]', error); return []; }
    return (data || []).map(mapRow);
  },

  async create(params: CreateProposalParams): Promise<Proposal> {
    if (!isSupabaseConfigured) throw new Error('Supabase não configurado.');
    let lastError: any = null;
    for (let tries = 0; tries < 5; tries++) {
      const { data, error } = await supabase.from('proposals').insert({
        master_id: params.masterId,
        proposal_code: generateBase36Code('PROP', 8),
        venue_id: params.venueId,
        lead_id: params.leadId || null,
        contact_id: params.contactId || null,
        title: params.title,
        event_type: params.eventType || fallbackEventType('15_anos'),
        event_date: params.eventDate || null,
        guest_count: params.guestCount ?? null,
        package_name: params.packageName || null,
        product_item_id: params.productItemId || null,
        total_amount: params.totalAmount || 0,
        payment_summary: params.paymentSummary || null,
        client_snapshot: params.clientSnapshot || {},
        file_url: params.fileUrl || null,
        notes: params.notes || null,
        closer_id: params.closerId || null,
        closer_name: params.closerName || null,
        sdr_id: params.sdrId || null,
        sdr_name: params.sdrName || null,
        source: params.source || 'manual',
        proposal_date: params.proposalDate || new Date().toLocaleDateString('en-CA'),
        created_by_id: params.createdById || null,
        created_by_name: params.createdByName || null,
        valid_until: params.validUntil || null,
        event_shift: params.eventShift || 'noite',
        replaces_proposal_id: params.replacesProposalId || null,
        event_time: params.eventTime || null,
        hold_date: params.holdDate ?? true,
        payment_plan: params.paymentPlan || null,
        attachments: params.attachments || [],
      }).select(COLUMNS).single();
      if (!error && data) return mapRow(data);
      lastError = error;
      if (error?.code !== '23505') break; // so repete se o codigo colidiu
    }
    throw new Error(lastError?.message || 'Não foi possível salvar a proposta.');
  },

  async update(id: string, masterId: string, patch: Partial<Pick<CreateProposalParams, 'venueId' | 'title' | 'eventType' | 'eventDate' | 'guestCount' | 'packageName' | 'productItemId' | 'totalAmount' | 'paymentSummary' | 'clientSnapshot' | 'fileUrl' | 'notes' | 'closerId' | 'closerName' | 'sdrId' | 'sdrName' | 'validUntil' | 'eventShift' | 'eventTime' | 'holdDate' | 'paymentPlan' | 'attachments'>>): Promise<Proposal> {
    const row: Record<string, any> = { updated_at: new Date().toISOString() };
    if (patch.venueId !== undefined) row.venue_id = patch.venueId;
    if (patch.title !== undefined) row.title = patch.title;
    if (patch.eventType !== undefined) row.event_type = patch.eventType;
    if (patch.eventDate !== undefined) row.event_date = patch.eventDate || null;
    if (patch.guestCount !== undefined) row.guest_count = patch.guestCount;
    if (patch.packageName !== undefined) row.package_name = patch.packageName || null;
    if (patch.productItemId !== undefined) row.product_item_id = patch.productItemId || null;
    if (patch.totalAmount !== undefined) row.total_amount = patch.totalAmount;
    if (patch.paymentSummary !== undefined) row.payment_summary = patch.paymentSummary || null;
    if (patch.clientSnapshot !== undefined) row.client_snapshot = patch.clientSnapshot;
    if (patch.fileUrl !== undefined) row.file_url = patch.fileUrl || null;
    if (patch.notes !== undefined) row.notes = patch.notes || null;
    if (patch.closerId !== undefined) { row.closer_id = patch.closerId || null; row.closer_name = patch.closerName || null; }
    if (patch.sdrId !== undefined) { row.sdr_id = patch.sdrId || null; row.sdr_name = patch.sdrName || null; }
    if (patch.validUntil !== undefined) row.valid_until = patch.validUntil || null;
    if (patch.eventShift !== undefined) row.event_shift = patch.eventShift;
    if (patch.eventTime !== undefined) row.event_time = patch.eventTime || null;
    if (patch.holdDate !== undefined) row.hold_date = patch.holdDate;
    if (patch.paymentPlan !== undefined) row.payment_plan = patch.paymentPlan || null;
    if (patch.attachments !== undefined) row.attachments = patch.attachments;
    const { data, error } = await supabase.from('proposals').update(row).eq('id', id).eq('master_id', masterId).eq('status', 'active').select(COLUMNS).single();
    if (error || !data) throw new Error(error?.message || 'Proposta não encontrada ou já encerrada.');
    return mapRow(data);
  },

  /** Cancela a proposta (ativa ou vencida): a pré-reserva da data cai pelo gatilho do banco. */
  async markLost(id: string, masterId: string, reason?: string): Promise<void> {
    const { error } = await supabase.from('proposals').update({ status: 'lost', lost_reason: reason || null, updated_at: new Date().toISOString() }).eq('id', id).eq('master_id', masterId).in('status', ['active', 'expired']);
    if (error) throw new Error(error.message);
  },

  /** Estende a oferta (ativa ou vencida): nova validade e a data volta a ficar pré-reservada. */
  async extend(id: string, masterId: string, validUntil: string): Promise<void> {
    const { data, error } = await supabase.from('proposals').update({ status: 'active', valid_until: validUntil, expired_at: null, updated_at: new Date().toISOString() })
      .eq('id', id).eq('master_id', masterId).in('status', ['active', 'expired']).select('id');
    if (error) throw new Error(error.message);
    if (!data?.length) throw new Error('Proposta não encontrada ou já encerrada.');
  },

  async reopen(id: string, masterId: string): Promise<void> {
    const { error } = await supabase.from('proposals').update({ status: 'active', lost_reason: null, updated_at: new Date().toISOString() }).eq('id', id).eq('master_id', masterId).eq('status', 'lost');
    if (error) throw new Error(error.message);
  },

  /** A proposta "morre" ao virar contrato: fica registrada como convertida, ligada ao contrato que nasceu dela. */
  async markConverted(id: string, masterId: string, contractId: string): Promise<void> {
    const { error } = await supabase.from('proposals').update({ status: 'converted', converted_contract_id: contractId, converted_at: new Date().toISOString(), updated_at: new Date().toISOString() }).eq('id', id).eq('master_id', masterId).eq('status', 'active');
    if (error) throw new Error(error.message);
  },
};
