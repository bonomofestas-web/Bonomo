import { supabase, isSupabaseConfigured } from '../lib/supabase';
import type { 
  VenueAgendaConfig, 
  CommercialCommitmentType,
  VenueEvent
} from '../types/admin';
import type { Appointment } from '../types';
import { isUuid, generateUuid } from '../utils/uuid';
import { safeLocalStorageSet } from '../utils/mediaStorage';
import { cachedSpecialistAvailability } from './specialistAvailabilityService';
import { appointmentTypeService } from './appointmentTypeService';
import { computeAvailableSlots, isCommitmentTypeConfigured, DEFAULT_VISITS_RULE, DEFAULT_TASTINGS_RULE, type AvailabilityResult } from '../utils/agendaSlots';

const STORAGE_KEY_AGENDA_CONFIGS = 'bonomo_venue_agenda_configs';

export {
  generateSlotsFromRange,
  DEFAULT_DAY_SCHEDULES_VISITS,
  DEFAULT_DAY_SCHEDULES_TASTINGS,
  DEFAULT_VISITS_RULE,
  DEFAULT_TASTINGS_RULE,
} from '../utils/agendaSlots';
export type { CalculatedSlot, AvailabilityResult } from '../utils/agendaSlots';

export const agendaAvailabilityService = {
  getDefaultConfig(venueId: string): VenueAgendaConfig {
    return {
      id: isUuid(venueId) ? venueId : generateUuid(),
      venueId,
      visitsRule: { ...DEFAULT_VISITS_RULE },
      tastingsRule: { ...DEFAULT_TASTINGS_RULE },
      blockRules: [],
      dateOverrides: [],
      updatedAt: new Date().toISOString(),
    };
  },

  async getAll(): Promise<VenueAgendaConfig[]> {
    if (!isSupabaseConfigured) {
      try {
        const stored = localStorage.getItem(STORAGE_KEY_AGENDA_CONFIGS);
        return stored ? JSON.parse(stored) : [];
      } catch {
        return [];
      }
    }

    try {
      const { data, error } = await supabase
        .from('venue_agenda_configs')
        .select('*');

      if (error) {
        console.warn('⚠️ Erro ao buscar venue_agenda_configs no Supabase (usando localStorage):', error.message);
        const stored = localStorage.getItem(STORAGE_KEY_AGENDA_CONFIGS);
        return stored ? JSON.parse(stored) : [];
      }

      const typeRows = await appointmentTypeService.list();
      return (data || []).map((row: any) => {
        const customRules: Record<string, any> = {};
        typeRows.filter(t => t.venueId === row.venue_id && t.isActive && t.rule && t.key !== 'visit' && t.key !== 'tasting').forEach(t => { customRules[t.key] = t.rule; });
        const blackout = row.blackout_dates || [];
        const dateOverrides = Array.isArray(blackout) 
          ? blackout.filter((item: any) => item && !item.startDate)
          : [];
        const rawBlocks = (row.visits_rule as any)?.blockRules || 
          (Array.isArray(blackout) ? blackout.filter((item: any) => item && item.startDate && item.endDate) : []);

        const rawCloserMode = row.closer_distribution_mode || (row.visits_rule as any)?.closerDistributionMode || 'round_robin';
        const rawCloserIds = Array.isArray(row.closer_ids)
          ? row.closer_ids
          : (Array.isArray((row.visits_rule as any)?.closerIds) ? (row.visits_rule as any).closerIds : []);
        const rawCloserNextIdx = typeof row.closer_next_index === 'number'
          ? row.closer_next_index
          : (typeof (row.visits_rule as any)?.closerNextIndex === 'number' ? (row.visits_rule as any).closerNextIndex : 0);
        const rawCloserAutoNotify = row.closer_auto_notify !== undefined
          ? Boolean(row.closer_auto_notify)
          : ((row.visits_rule as any)?.closerAutoNotify !== undefined ? Boolean((row.visits_rule as any).closerAutoNotify) : true);

        return {
          id: row.id,
          venueId: row.venue_id,
          visitsRule: {
            ...DEFAULT_VISITS_RULE,
            ...(row.visits_rule || {}),
          },
          tastingsRule: {
            ...DEFAULT_TASTINGS_RULE,
            ...(row.tastings_rule || {}),
          },
          customRules,
          blockRules: rawBlocks || [],
          dateOverrides,
          closerDistributionMode: rawCloserMode,
          closerIds: rawCloserIds,
          closerNextIndex: rawCloserNextIdx,
          closerAutoNotify: rawCloserAutoNotify,
          updatedAt: row.updated_at,
        };
      });
    } catch (err) {
      console.error('Falha em agendaAvailabilityService.getAll:', err);
      return [];
    }
  },

  async getAllConfigs(): Promise<VenueAgendaConfig[]> {
    return this.getAll();
  },

  async upsert(config: VenueAgendaConfig): Promise<boolean> {
    try {
      // Salva no LocalStorage imediatamente
      const stored = localStorage.getItem(STORAGE_KEY_AGENDA_CONFIGS);
      const list: VenueAgendaConfig[] = stored ? JSON.parse(stored) : [];
      const updated = list.filter(c => c.venueId !== config.venueId);
      updated.push(config);
      safeLocalStorageSet(STORAGE_KEY_AGENDA_CONFIGS, JSON.stringify(updated));

      if (!isSupabaseConfigured) return true;

      // Preserva blockRules e configurações de split de closers embutidos em visits_rule JSONB para retrocompatibilidade
      const enrichedVisitsRule = {
        ...config.visitsRule,
        blockRules: config.blockRules || [],
        closerDistributionMode: config.closerDistributionMode || 'round_robin',
        closerIds: config.closerIds || [],
        closerNextIndex: typeof config.closerNextIndex === 'number' ? config.closerNextIndex : 0,
        closerAutoNotify: config.closerAutoNotify !== false,
      };

      const payload: any = {
        venue_id: isUuid(config.venueId) ? config.venueId : null,
        visits_rule: enrichedVisitsRule,
        tastings_rule: config.tastingsRule,
        blackout_dates: [
          ...(config.dateOverrides || []),
          ...(config.blockRules || []).map(b => ({ ...b, isBlockRule: true }))
        ],
        closer_distribution_mode: config.closerDistributionMode || 'round_robin',
        closer_ids: config.closerIds || [],
        closer_next_index: typeof config.closerNextIndex === 'number' ? config.closerNextIndex : 0,
        closer_auto_notify: config.closerAutoNotify !== false,
        updated_at: new Date().toISOString(),
      };

      if (config.id && isUuid(config.id)) {
        payload.id = config.id;
      }

      let { data, error } = await supabase
        .from('venue_agenda_configs')
        .upsert(payload, { onConflict: 'venue_id' })
        .select('id');

      if (error && (error.message?.includes('column') || error.code === 'PGRST204' || error.code === '42703')) {
        const strippedPayload = { ...payload };
        delete strippedPayload.closer_distribution_mode;
        delete strippedPayload.closer_ids;
        delete strippedPayload.closer_next_index;
        delete strippedPayload.closer_auto_notify;
        const retry = await supabase
          .from('venue_agenda_configs')
          .upsert(strippedPayload, { onConflict: 'venue_id' })
          .select('id');
        data = retry.data;
        error = retry.error;
      }

      if (error) {
        console.warn('⚠️ Falha ao salvar venue_agenda_configs no Supabase (persistido localmente):', error.message);
        return false;
      }

      // Grades dos tipos criados pela unidade ficam na própria linha do tipo
      if (config.customRules && isUuid(config.venueId)) {
        const types = (await appointmentTypeService.list()).filter(t => t.venueId === config.venueId);
        for (const t of types) {
          const rule = config.customRules[t.key];
          if (rule && t.key !== 'visit' && t.key !== 'tasting') await appointmentTypeService.update(t.id, { rule });
        }
      }

      window.dispatchEvent(new Event('f5:agenda-log-changed'));
      return Boolean(data && data.length > 0);
    } catch (err) {
      console.error('Falha em agendaAvailabilityService.upsert:', err);
      return false;
    }
  },

  async saveConfig(config: VenueAgendaConfig): Promise<boolean> {
    return this.upsert(config);
  },

  /**
   * Verifica se o compromisso (visita ou degustação) está efetivamente configurado e habilitado para a casa de festas
   */
  isCommitmentTypeConfigured(
    config: VenueAgendaConfig | null | undefined,
    type: CommercialCommitmentType
  ): boolean {
    return isCommitmentTypeConfigured(config, type);
  },

  /**
   * Verifica se a casa possui datas e horários disponíveis nos próximos dias/semanas.
   * Retorna { available: boolean, reason?: string }
   */
  hasUpcomingAvailableSlots(
    config: VenueAgendaConfig | null | undefined,
    type: CommercialCommitmentType,
    appointments: Appointment[] = [],
    venueEvents: VenueEvent[] = []
  ): { available: boolean; reason?: string } {
    if (!config || !this.isCommitmentTypeConfigured(config, type)) {
      return {
        available: false,
        reason: 'Não é possível fazer agendamento pois não há datas e nem horários disponíveis. Acesse a central de planejamento ou fale com seu gestor.',
      };
    }

    // Verifica disponibilidade nos próximos 30 dias
    const today = new Date();
    let foundAvailableSlot = false;

    // Inclui HOJE (antes começava amanhã: unidade com horário só hoje dava "sem datas") e usa a data local, não UTC
    const pad = (n: number) => String(n).padStart(2, '0');
    // Degustação no dia: até 1 h antes do horário (regra máxima); visita: qualquer horário que ainda não passou
    const cut = type === 'tasting' ? new Date(today.getTime() + 60 * 60 * 1000) : today;
    const nowTime = cut.getDate() !== today.getDate() ? '23:59' : `${pad(cut.getHours())}:${pad(cut.getMinutes())}`;
    for (let i = 0; i <= 30; i++) {
      const nextDate = new Date(today);
      nextDate.setDate(today.getDate() + i);
      const dateStr = `${nextDate.getFullYear()}-${pad(nextDate.getMonth() + 1)}-${pad(nextDate.getDate())}`;

      const avail = this.getAvailableSlots(dateStr, type, config.venueId, appointments, config, venueEvents);
      if (avail.isDayAvailable && avail.slots.some(s => s.isAvailable && (i > 0 || s.time >= nowTime))) {
        foundAvailableSlot = true;
        break;
      }
    }

    if (!foundAvailableSlot) {
      return {
        available: false,
        reason: 'Não é possível fazer agendamento pois não há datas e nem horários disponíveis. Acesse a central de planejamento ou fale com seu gestor.',
      };
    }

    return { available: true };
  },

  /**
   * Calcula a disponibilidade de horários com PRECEDÊNCIA:
   * (Festa na unidade NAO bloqueia visitas/degustacoes: a UI apenas avisa. Ver utils/venueEventDay.ts)
   * 1º: AgendaDateOverride (bloqueio ou ajuste pontual do dia)
   * 2º: AgendaBlockRule (regra por período de datas que suspende a regra semanal)
   * 3º: AgendaRecurringRule (regra base semanal por dia da semana)
   */
  getAvailableSlots(
    arg1: any,
    arg2: any,
    arg3?: any,
    arg4?: any,
    arg5?: any,
    _arg6?: any
  ): AvailabilityResult {
    let config: VenueAgendaConfig | null = null;
    let dateStr: string = '';
    let type: CommercialCommitmentType = 'visit';
    let existingAppointments: Appointment[] = [];
    let targetVenueId: string = '';

    // Checa assinatura: se arg1 for string ('2026-09-18'), é (dateStr, type, venueId, appointments, config, venueEvents)
    if (typeof arg1 === 'string') {
      dateStr = arg1;
      type = (arg2 as CommercialCommitmentType) || 'visit';
      targetVenueId = typeof arg3 === 'string' ? arg3 : '';
      existingAppointments = Array.isArray(arg4) ? arg4 : [];
      config = (arg5 as VenueAgendaConfig) || null;
    } else {
      // Assinatura: (config, dateStr, type, existingAppointments, venueEvents)
      config = (arg1 as VenueAgendaConfig) || null;
      targetVenueId = config?.venueId || '';
      dateStr = String(arg2 || '');
      type = (arg3 as CommercialCommitmentType) || 'visit';
      existingAppointments = Array.isArray(arg4) ? arg4 : [];
    }

    return computeAvailableSlots(config, dateStr, type, existingAppointments, targetVenueId, cachedSpecialistAvailability());
  },

  /**
   * Checagem rápida se uma data está aberta para visitas ou degustações
   */
  checkDayAvailability(config: VenueAgendaConfig | null, dateStr: string, type: CommercialCommitmentType): boolean {
    if (!config || !dateStr) return false;
    const res = this.getAvailableSlots(config, dateStr, type, []);
    return !res.isBlocked && res.slots.length > 0;
  },

  /**
   * Filtra blocos ativos (oculta blocos passados onde endDate < todayStr)
   */
  filterActiveBlocks(blocks: import('../types/admin').AgendaBlockRule[] = [], todayStr?: string): import('../types/admin').AgendaBlockRule[] {
    const today = todayStr || new Date().toISOString().split('T')[0];
    return blocks.filter(b => !b.endDate || b.endDate >= today);
  }
};
