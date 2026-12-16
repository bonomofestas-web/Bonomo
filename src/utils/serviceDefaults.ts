// Padrões de funil e campos para conta de venda de serviço (sem nada de festa).
import type { FunnelCustomField, FunnelStageConfig } from '../types/admin';

export const SERVICE_STAGES: Array<[string, string, string]> = [
  ['new_lead', 'NOVO', '#EF4444'], ['in_negotiation', 'EM CONTATO', '#3B82F6'], ['scheduled', 'REUNIÃO AGENDADA', '#EAB308'],
  ['decision', 'PROPOSTA', '#F97316'], ['deal_closed', 'GANHO', '#10B981'], ['lost', 'PERDIDO', '#EF4444'],
];
export const SERVICE_POST_SALE_STAGES: Array<[string, string, string]> = [
  ['onboarding', 'ENTRADA', '#3B82F6'], ['in_negotiation', 'IMPLANTAÇÃO', '#F59E0B'], ['scheduled', 'ACOMPANHAMENTO', '#8B5CF6'],
  ['deal_closed', 'CONCLUÍDO', '#10B981'], ['lost', 'CANCELADO', '#EF4444'],
];

export const serviceStages = (list: Array<[string, string, string]>): FunnelStageConfig[] => list.map(([id, name, color], order) => ({
  id, name, color, order,
  isFixed: order === 0 || id === 'deal_closed' || id === 'lost',
  ...(id === 'deal_closed' ? { isWon: true, icon: 'dollar' } : {}),
  ...(id === 'lost' ? { isLoss: true } : {}),
}));

export const serviceCustomFields = (): FunnelCustomField[] => [
  { id: 'empresa', label: 'Empresa', type: 'text' as FunnelCustomField['type'], order: 0 },
  { id: 'observacoes', label: 'Observações', type: 'text' as FunnelCustomField['type'], order: 1 },
];
