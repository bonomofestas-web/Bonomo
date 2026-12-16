import type { Lead } from '../types/admin';
import { isServices } from './segment';

export type ScheduleFieldKey = 'eventType' | 'estimatedGuests' | 'desiredPeriod' | 'eventYear' | 'decisionMakers' | 'debutanteName';
export type ScheduleValues = Record<ScheduleFieldKey, string>;

export const SCHEDULE_FIELD_LABELS: Record<ScheduleFieldKey, string> = {
  eventType: 'Tipo do evento',
  estimatedGuests: 'Número de convidados',
  desiredPeriod: 'Período desejado',
  eventYear: 'Ano do evento',
  decisionMakers: 'Decisor',
  debutanteName: 'Nome do aniversariante',
};

/** Venda de serviço não pede dados de festa para marcar reunião. */
export const scheduleFieldKeys = (): ScheduleFieldKey[] => (isServices() ? [] : Object.keys(SCHEDULE_FIELD_LABELS) as ScheduleFieldKey[]);

/**
 * Dados obrigatórios para marcar visita ou degustação, já preenchidos com o que existe na ficha
 * (inclusive o que se deduz dela: período/ano pela data da festa, decisor e aniversariante pelos contatos).
 */
export function getScheduleValues(lead: Partial<Lead> | null | undefined): ScheduleValues {
  const contacts = lead?.contacts || [];
  const date = String(lead?.eventDate || lead?.partyDate || '').slice(0, 10);
  const month = date ? new Date(`${date}T12:00:00`).toLocaleDateString('pt-BR', { month: 'long', year: 'numeric' }) : '';
  const debutante = String(lead?.debutanteName || '').trim();
  return {
    eventType: lead?.eventType || '',
    estimatedGuests: Number(lead?.estimatedGuests) > 0 ? String(lead?.estimatedGuests) : '',
    desiredPeriod: String(lead?.desiredPeriod || '').trim() || month,
    eventYear: String(lead?.eventYear || '').trim() || date.slice(0, 4),
    decisionMakers: String(lead?.decisionMakers || '').trim() || contacts.filter(c => c.isPrimaryDecisionMaker).map(c => c.name).join(', '),
    debutanteName: (debutante !== 'Indicação Externa' && debutante)
      || contacts.find(c => c.role === 'debutante' || c.role === 'aniversariante')?.name || '',
  };
}
