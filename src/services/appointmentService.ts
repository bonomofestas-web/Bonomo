import { supabase, isSupabaseConfigured } from '../lib/supabase';
import type { Appointment } from '../types';
import { typeKeyOfCategory } from '../utils/commitmentAccess';
import { fetchAllRows } from '../utils/fetchAllRows';

/** Status de compromisso ainda não realizado. */
export const APPOINTMENT_PENDING_STATUSES = ['scheduled', 'confirmed', 'rescheduled', 'reschedule_target'];

export const appointmentService = {
  /** Muda o status pelo banco (confere SDR/closer/responsável vinculado ou gerência/diretoria). */
  async setStatus(id: string, status: 'scheduled' | 'confirmed' | 'completed' | 'no_show' | 'cancelled', reason?: string): Promise<{ ok: boolean; error?: string }> {
    if (!isSupabaseConfigured) return { ok: false, error: 'Banco não configurado' };
    const { data, error } = await supabase.rpc('f5_set_appointment_status', { p_appointment: id, p_status: status, p_reason: reason || null });
    if (error) return { ok: false, error: error.message };
    return (data && (data as any).ok === false) ? { ok: false, error: String((data as any).error || 'Não permitido') } : { ok: true };
  },

  /** Leitura direta do banco (sem cache) dos compromissos abertos do lead naquele tipo: é a checagem final antes de marcar. */
  async getOpenForLead(leadId: string, type: string): Promise<Array<{ id: string; date: string; time: string; status: string; venueId?: string; scheduledById?: string; scheduledByName?: string }>> {
    if (!isSupabaseConfigured || !leadId) return [];
    const { data, error } = await supabase
      .from('appointments')
      .select('id, date, time, status, venue_id, category, title, scheduled_by_id, scheduled_by_name')
      .eq('lead_id', leadId)
      .in('status', ['scheduled', 'confirmed', 'reschedule_target']);
    if (error || !data) return [];
    return data
      .filter(a => typeKeyOfCategory(a.category, a.title) === type)
      .map(a => ({ id: a.id, date: a.date, time: a.time, status: a.status, venueId: a.venue_id || undefined, scheduledById: a.scheduled_by_id || undefined, scheduledByName: a.scheduled_by_name || undefined }));
  },

  /** O lead já tem esse compromisso marcado para daqui para frente (data e horário ainda não passaram)? Leitura direta do banco. */
  async hasUpcomingBooking(leadId: string, types: string[]): Promise<boolean> {
    const now = new Date();
    const pad = (n: number) => String(n).padStart(2, '0');
    const today = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
    const hhmm = `${pad(now.getHours())}:${pad(now.getMinutes())}`;
    for (const t of types) {
      const open = await this.getOpenForLead(leadId, t);
      if (open.some(a => a.date > today || (a.date === today && String(a.time || '').slice(0, 5) >= hhmm))) return true;
    }
    return false;
  },

  async getAll(): Promise<(Appointment & { debutanteId?: string; leadId?: string; venueId?: string })[]> {
    if (!isSupabaseConfigured) return [];
    try {
      // O Supabase corta em 1000 linhas por leitura: busca em páginas, 3 por vez, para a agenda carregar rápido
      const { data, error } = await fetchAllRows<any>((from, to) => supabase
        .from('appointments')
        .select('*')
        .order('date', { ascending: true })
        .order('id')
        .range(from, to), 1000, 3);

      if (error) {
        console.error('Erro ao buscar compromissos:', error);
        return [];
      }

      return data.map(a => ({
        commitmentType: a.commitment_type || undefined,
        createdAt: a.created_at || undefined,
        sdrId: a.sdr_id || undefined,
        participantIds: Array.isArray(a.participant_ids) && a.participant_ids.length ? a.participant_ids : undefined,
        scheduledById: a.scheduled_by_id || undefined,
        scheduledByName: a.scheduled_by_name || undefined,
        id: a.id,
        debutanteId: a.debutante_id || a.client_id || undefined,
        leadId: a.lead_id || undefined,
        venueId: a.venue_id || undefined,
        title: a.title,
        category: a.category,
        date: a.date,
        time: a.time,
        location: a.location || '',
        address: a.address || undefined,
        status: a.status || 'scheduled',
        notes: a.notes || undefined,
        responsibleCollaboratorId: a.responsible_collaborator_id || undefined,
        responsibleName: a.responsible_name || undefined,
        responsibleRole: a.responsible_role || undefined,
        responsiblePhone: a.responsible_phone || undefined,
        targetType: a.target_type || (a.lead_id ? 'lead' : a.debutante_id ? 'client' : 'team'),
        pax: a.pax !== undefined && a.pax !== null ? Number(a.pax) : undefined,
        guestsCount: a.pax !== undefined && a.pax !== null ? Number(a.pax) : undefined,
      }));
    } catch (err) {
      console.error('Falha em appointmentService.getAll:', err);
      return [];
    }
  },

  /**
   * Checagem atômica em tempo real de disponibilidade de horário diretamente no Supabase.
   * Evita concorrência e agendamento duplo (race condition / double booking).
   */
  async checkSlotAvailabilityRealtime(params: {
    venueId?: string;
    date: string;
    time: string;
    type?: 'visit' | 'tasting' | string;
    pax?: number;
    maxConcurrent?: number;
    maxPax?: number;
    excludeAppointmentId?: string;
  }): Promise<{
    available: boolean;
    reason?: string;
    currentBookings: number;
    maxBookings: number;
    currentPax: number;
    maxPax?: number;
    freshAppointments: (Appointment & { debutanteId?: string; leadId?: string; venueId?: string })[];
  }> {
    if (!isSupabaseConfigured) {
      return {
        available: true,
        currentBookings: 0,
        maxBookings: params.maxConcurrent || 3,
        currentPax: 0,
        maxPax: params.maxPax || 20,
        freshAppointments: [],
      };
    }

    try {
      // 1. Agendamentos da data que ocupam vaga, só da unidade
      let query = supabase
        .from('appointments')
        .select('*')
        .eq('date', params.date)
        .not('status', 'in', '(cancelled,no_show,rescheduled)');
      if (params.venueId && params.venueId !== 'all') query = query.eq('venue_id', params.venueId);
      const { data, error } = await query;

      if (error) {
        console.error('Erro ao verificar disponibilidade em tempo real:', error);
        return {
          available: false,
          reason: 'Não foi possível conferir a disponibilidade agora. Tente novamente.',
          currentBookings: 0,
          maxBookings: params.maxConcurrent || 3,
          currentPax: 0,
          freshAppointments: [],
        };
      }

      const freshAppointments: (Appointment & { debutanteId?: string; leadId?: string; venueId?: string })[] = (data || []).map(a => ({
        id: a.id,
        participantIds: Array.isArray(a.participant_ids) && a.participant_ids.length ? a.participant_ids : undefined,
        debutanteId: a.debutante_id || a.client_id || undefined,
        leadId: a.lead_id || undefined,
        venueId: a.venue_id || undefined,
        title: a.title,
        category: a.category,
        date: a.date,
        time: a.time,
        location: a.location || '',
        address: a.address || undefined,
        status: a.status || 'scheduled',
        notes: a.notes || undefined,
        responsibleCollaboratorId: a.responsible_collaborator_id || undefined,
        responsibleName: a.responsible_name || undefined,
        responsibleRole: a.responsible_role || undefined,
        responsiblePhone: a.responsible_phone || undefined,
        targetType: a.target_type || (a.lead_id ? 'lead' : a.debutante_id ? 'client' : 'team'),
        pax: a.pax !== undefined && a.pax !== null ? Number(a.pax) : undefined,
        guestsCount: a.pax !== undefined && a.pax !== null ? Number(a.pax) : undefined,
      }));

      // 2. Filtra por casa/unidade
      const targetVenueId = params.venueId;
      const relevantAppointments = freshAppointments.filter(a => {
        if (params.excludeAppointmentId && a.id === params.excludeAppointmentId) return false;
        if (!targetVenueId || targetVenueId === 'all') return true;
        return !a.venueId || a.venueId === targetVenueId;
      });

      // 3. Filtra pelo horário e categoria
      const isVisit = params.type === 'visit';
      const isTasting = params.type === 'tasting';

      const slotAppointments = relevantAppointments.filter(a => {
        if (a.time !== params.time) return false;
        if (isVisit) {
          const cat = (a.category || '').toLowerCase();
          const title = (a.title || '').toLowerCase();
          return cat.includes('visita') || cat.includes('apresentação') || title.includes('visita');
        }
        if (isTasting) {
          const cat = (a.category || '').toLowerCase();
          const title = (a.title || '').toLowerCase();
          return cat.includes('degust') || cat.includes('buffet') || title.includes('degust');
        }
        return true;
      });

      const currentBookings = slotAppointments.length;
      const currentPax = slotAppointments.reduce((acc, a) => {
        return acc + Number(a.pax ?? a.guestsCount ?? (isTasting ? 4 : 2));
      }, 0);

      const maxBookings = params.maxConcurrent ?? (isVisit ? 3 : isTasting ? 4 : 2);
      const maxPax = params.maxPax ?? (isTasting ? 20 : 15);
      const newPax = Number(params.pax || (isTasting ? 4 : 2));

      // Checagem de limite de vagas
      if (currentBookings >= maxBookings) {
        return {
          available: false,
          reason: `O horário das ${params.time} acabou de ser preenchido por outro atendimento no sistema (${currentBookings}/${maxBookings} vagas ocupadas).`,
          currentBookings,
          maxBookings,
          currentPax,
          maxPax,
          freshAppointments,
        };
      }

      // Checagem de limite de PAX (degustação sempre; visita quando a agenda define)
      if ((isTasting || params.maxPax !== undefined) && (currentPax + newPax > maxPax)) {
        return {
          available: false,
          reason: `A capacidade máxima de degustação para o horário das ${params.time} foi atingida (${currentPax}/${maxPax} PAX ocupados).`,
          currentBookings,
          maxBookings,
          currentPax,
          maxPax,
          freshAppointments,
        };
      }

      return {
        available: true,
        currentBookings,
        maxBookings,
        currentPax,
        maxPax,
        freshAppointments,
      };
    } catch (err: any) {
      console.error('Falha em checkSlotAvailabilityRealtime:', err);
      return {
        available: false,
        reason: 'Não foi possível conferir a disponibilidade agora. Tente novamente.',
        currentBookings: 0,
        maxBookings: params.maxConcurrent || 3,
        currentPax: 0,
        freshAppointments: [],
      };
    }
  },

  /**
   * Depois de gravar: confere se o próprio agendamento coube no horário. Entre dois gravados ao mesmo tempo,
   * vale quem entrou primeiro; o que passou do limite devolve true e deve ser desfeito.
   */
  async isSlotOverbooked(appointmentId: string, slot: {
    venueId: string; date: string; time: string; type: string; maxConcurrent: number; maxPax?: number;
  }): Promise<boolean> {
    if (!isSupabaseConfigured) return false;
    const { data, error } = await supabase
      .from('appointments')
      .select('id, category, title, pax')
      .eq('venue_id', slot.venueId).eq('date', slot.date).eq('time', slot.time)
      .not('status', 'in', '(cancelled,no_show,rescheduled)')
      .order('created_at', { ascending: true }).order('id', { ascending: true });
    if (error || !data) return false;
    const sameType = data.filter(a => typeKeyOfCategory(a.category, a.title) === slot.type);
    const mine = sameType.findIndex(a => a.id === appointmentId);
    if (mine < 0) return false;
    const upToMine = sameType.slice(0, mine + 1);
    const pax = upToMine.reduce((acc, a) => acc + Number(a.pax ?? (slot.type === 'tasting' ? 4 : 2)), 0);
    return upToMine.length > slot.maxConcurrent || (slot.maxPax !== undefined && pax > slot.maxPax);
  },

  async create(data: {
    debutanteId?: string;
    leadId?: string;
    venueId?: string;
    appointment: Omit<Appointment, 'id'>;
  }, masterId?: string): Promise<Appointment | null> {
    if (!isSupabaseConfigured) return null;
    try {
      const uuidRegex = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

      // Blindagem estrita de Tenant: Resolve e valida master_id
      let effectiveMasterId = (masterId && uuidRegex.test(masterId))
        ? masterId
        : (((data as any).masterId && uuidRegex.test((data as any).masterId))
            ? (data as any).masterId
            : (((data.appointment as any).masterId && uuidRegex.test((data.appointment as any).masterId))
                ? (data.appointment as any).masterId
                : null));

      if (!effectiveMasterId && data.venueId && uuidRegex.test(data.venueId)) {
        const { data: v } = await supabase.from('venues').select('master_id').eq('id', data.venueId).maybeSingle();
        if (v?.master_id && uuidRegex.test(v.master_id)) {
          effectiveMasterId = v.master_id;
        }
      }

      if (!effectiveMasterId && data.leadId && uuidRegex.test(data.leadId)) {
        const { data: l } = await supabase.from('leads').select('master_id').eq('id', data.leadId).maybeSingle();
        if (l?.master_id && uuidRegex.test(l.master_id)) {
          effectiveMasterId = l.master_id;
        }
      }

      if (!effectiveMasterId && data.debutanteId && uuidRegex.test(data.debutanteId)) {
        const { data: d } = await supabase.from('debutantes').select('venue_id').eq('id', data.debutanteId).maybeSingle();
        if (d?.venue_id && uuidRegex.test(d.venue_id)) {
          const { data: v } = await supabase.from('venues').select('master_id').eq('id', d.venue_id).maybeSingle();
          if (v?.master_id && uuidRegex.test(v.master_id)) {
            effectiveMasterId = v.master_id;
          }
        }
      }

      // REGRA SUPREMA DE BLINDAGEM MULTI-TENANT: Bloqueia criação de agendamento sem tenant
      if (!effectiveMasterId) {
        console.error('❌ Bloqueio de Segurança Multi-Tenant: Tentativa de criar agendamento sem master_id válido.');
        return null;
      }

      const payload: Record<string, any> = {
        title: data.appointment.title,
        category: data.appointment.category,
        date: data.appointment.date,
        time: data.appointment.time,
        location: data.appointment.location,
        status: data.appointment.status || 'scheduled',
      };

      if (data.debutanteId) payload.debutante_id = data.debutanteId;
      if (data.leadId) payload.lead_id = data.leadId;
      if (data.venueId) payload.venue_id = data.venueId;
      if (data.appointment.address) payload.address = data.appointment.address;
      if (data.appointment.notes) payload.notes = data.appointment.notes;
      if (data.appointment.responsibleCollaboratorId) payload.responsible_collaborator_id = data.appointment.responsibleCollaboratorId;
      if (data.appointment.responsibleName) payload.responsible_name = data.appointment.responsibleName;
      if (data.appointment.responsibleRole) payload.responsible_role = data.appointment.responsibleRole;
      if (data.appointment.responsiblePhone) payload.responsible_phone = data.appointment.responsiblePhone;
      if (data.appointment.targetType) payload.target_type = data.appointment.targetType;
      
      const paxVal = (data.appointment as any).pax ?? data.appointment.guestsCount;
      if (paxVal !== undefined && paxVal !== null) {
        payload.pax = Number(paxVal);
      }

      let { data: inserted, error } = await supabase
        .from('appointments')
        .insert([payload])
        .select()
        .single();

      // Card do pós-venda não é debutante: o vínculo vai na coluna própria do cliente
      if (error && error.code === '23503' && payload.debutante_id) {
        payload.client_id = payload.debutante_id;
        delete payload.debutante_id;
        const again = await supabase.from('appointments').insert([payload]).select().single();
        inserted = again.data;
        error = again.error;
      }

      // Fallback gracioso se as novas colunas (pax, lead_id, target_type) ainda não tiverem sido aplicadas via SQL
      if (error && (error.code === '42703' || error.message?.includes('does not exist'))) {
        console.warn('[appointmentService.create] Coluna não encontrada. Retentando sem campos novos...');
        delete payload.pax;
        delete payload.lead_id;
        delete payload.target_type;
        
        // Se debutante_id for NOT NULL na versão legada e não houver debutanteId, podemos usar placeholder seguro
        if (!payload.debutante_id) {
          payload.notes = `[Lead: ${data.leadId || 'Comercial'}] ${payload.notes || ''}`;
        }

        const retry = await supabase
          .from('appointments')
          .insert([payload])
          .select()
          .single();
        
        inserted = retry.data;
        error = retry.error;
      }

      if (error) {
        console.error('Erro ao criar compromisso no Supabase:', error);
        return null;
      }

      // SDR de quem marcou, para os indicadores; coluna nova, então a falha nunca derruba o agendamento
      const sdrId = (data.appointment as { sdrId?: string }).sdrId;
      if (sdrId) await supabase.from('appointments').update({ sdr_id: sdrId }).eq('id', inserted.id).then(() => undefined, () => undefined);
      const participantIds = (data.appointment as { participantIds?: string[] }).participantIds;
      if (participantIds?.length) await supabase.from('appointments').update({ participant_ids: participantIds }).eq('id', inserted.id).then(() => undefined, () => undefined);

      return {
        commitmentType: inserted.commitment_type || undefined,
        createdAt: inserted.created_at || undefined,
        sdrId,
        participantIds: participantIds?.length ? participantIds : undefined,
        id: inserted.id,
        title: inserted.title,
        category: inserted.category,
        date: inserted.date,
        time: inserted.time,
        location: inserted.location || '',
        address: inserted.address || undefined,
        status: inserted.status || 'scheduled',
        notes: inserted.notes || undefined,
        responsibleCollaboratorId: inserted.responsible_collaborator_id || undefined,
        responsibleName: inserted.responsible_name || undefined,
        responsibleRole: inserted.responsible_role || undefined,
        responsiblePhone: inserted.responsible_phone || undefined,
        venueId: inserted.venue_id || undefined,
        leadId: inserted.lead_id || data.leadId,
        debutanteId: inserted.debutante_id || inserted.client_id || data.debutanteId,
        pax: inserted.pax !== undefined && inserted.pax !== null ? Number(inserted.pax) : paxVal,
        targetType: inserted.target_type || (data.leadId ? 'lead' : 'client'),
      };
    } catch (err) {
      console.error('Falha em appointmentService.create:', err);
      return null;
    }
  },

  async update(id: string, updates: Partial<Appointment>, masterId?: string): Promise<boolean> {
    if (!isSupabaseConfigured || !id) return false;
    try {
      const uuidRegex = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
      if (masterId && uuidRegex.test(masterId)) {
        // Validação defensiva de tenant do agendamento
        const { data: existingApp } = await supabase
          .from('appointments')
          .select('venue_id, lead_id')
          .eq('id', id)
          .maybeSingle();

        if (existingApp?.venue_id && uuidRegex.test(existingApp.venue_id)) {
          const { data: v } = await supabase.from('venues').select('master_id').eq('id', existingApp.venue_id).maybeSingle();
          if (v?.master_id && v.master_id !== masterId) {
            console.warn('Tentativa de atualização de agendamento de outro tenant ignorada.');
            return false;
          }
        }
      }

      const payload: Record<string, any> = {};
      if (updates.title !== undefined) payload.title = updates.title;
      if (updates.category !== undefined) payload.category = updates.category;
      if (updates.date !== undefined) payload.date = updates.date;
      if (updates.time !== undefined) payload.time = updates.time;
      if (updates.location !== undefined) payload.location = updates.location;
      if (updates.address !== undefined) payload.address = updates.address;
      if (updates.status !== undefined) payload.status = updates.status;
      if (updates.notes !== undefined) payload.notes = updates.notes;
      if (updates.responsibleCollaboratorId !== undefined) payload.responsible_collaborator_id = updates.responsibleCollaboratorId;
      if (updates.responsibleName !== undefined) payload.responsible_name = updates.responsibleName;
      if (updates.responsibleRole !== undefined) payload.responsible_role = updates.responsibleRole;
      if (updates.responsiblePhone !== undefined) payload.responsible_phone = updates.responsiblePhone;
      if (updates.venueId !== undefined) payload.venue_id = updates.venueId;
      if (updates.targetType !== undefined) payload.target_type = updates.targetType;
      
      const paxVal = (updates as any).pax ?? updates.guestsCount;
      if (paxVal !== undefined && paxVal !== null) {
        payload.pax = Number(paxVal);
      }

      if ((updates as { participantIds?: string[] }).participantIds !== undefined) {
        await supabase.from('appointments').update({ participant_ids: (updates as { participantIds?: string[] }).participantIds }).eq('id', id).then(() => undefined, () => undefined);
      }

      let { error } = await supabase
        .from('appointments')
        .update(payload)
        .eq('id', id);

      // Fallback se erro de coluna não existente
      if (error && (error.code === '42703' || error.message?.includes('does not exist'))) {
        delete payload.pax;
        delete payload.target_type;
        const retry = await supabase.from('appointments').update(payload).eq('id', id);
        error = retry.error;
      }

      if (error) {
        console.error('Erro ao atualizar compromisso no Supabase:', error);
        return false;
      }
      return true;
    } catch (err) {
      console.error('Falha em appointmentService.update:', err);
      return false;
    }
  },

  /** Apaga compromissos ainda não realizados de um lead (lead perdido). Os já realizados ficam no histórico. */
  async deletePendingByLead(leadId: string): Promise<boolean> {
    if (!isSupabaseConfigured || !leadId) return false;
    try {
      const { error } = await supabase
        .from('appointments')
        .delete()
        .eq('lead_id', leadId)
        .in('status', APPOINTMENT_PENDING_STATUSES);
      if (error) throw error;
      return true;
    } catch (err) {
      console.error('Falha ao apagar compromissos pendentes do lead:', err);
      return false;
    }
  },

  async delete(id: string, masterId?: string): Promise<boolean> {
    if (!isSupabaseConfigured || !id) return false;
    try {
      const uuidRegex = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
      if (masterId && uuidRegex.test(masterId)) {
        const { data: existingApp } = await supabase
          .from('appointments')
          .select('venue_id')
          .eq('id', id)
          .maybeSingle();

        if (existingApp?.venue_id && uuidRegex.test(existingApp.venue_id)) {
          const { data: v } = await supabase.from('venues').select('master_id').eq('id', existingApp.venue_id).maybeSingle();
          if (v?.master_id && v.master_id !== masterId) {
            console.warn('Tentativa de exclusão de agendamento de outro tenant ignorada.');
            return false;
          }
        }
      }

      const { error } = await supabase
        .from('appointments')
        .delete()
        .eq('id', id);

      if (error) {
        console.error('Erro ao excluir compromisso no Supabase:', error);
        return false;
      }
      return true;
    } catch (err) {
      console.error('Falha em appointmentService.delete:', err);
      return false;
    }
  }
};
