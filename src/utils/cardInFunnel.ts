import { isPhoneMatch } from '../services/leadService';
import { clientPhones, linkedClientIdOf } from './contractContactLink';
import type { Client, CommercialFunnel, Lead } from '../types/admin';

/** O card desta pessoa no funil de destino: o mesmo (contrato/lead) ou outro cadastro com o mesmo telefone. */
export function findCardInFunnel(
  cardId: string,
  targetFunnelId: string,
  data: { funnels: CommercialFunnel[]; leads: Lead[]; clients: Client[]; placements?: Map<string, Map<string, unknown>> },
): string | null {
  const { funnels, leads, clients, placements } = data;
  // o quadro do funil mostra também os subfunis de etapa dele
  const scope = new Set([targetFunnelId, ...funnels.filter(f => f.parentFunnelId === targetFunnelId && f.parentStageId).map(f => f.id)]);
  const placed = placements?.get(targetFunnelId);
  const inTarget = (x: { id: string; funnelId?: string }) => Boolean(placed?.has(x.id)) || Boolean(x.funnelId && scope.has(x.funnelId));

  if (placed?.has(cardId)) return cardId;
  const client = clients.find(c => c.id === cardId);
  const lead = leads.find(l => l.id === cardId);
  const card = client || lead;
  if (!card) return null;
  if (card.funnelId && scope.has(card.funnelId)) return cardId;

  const phones = client ? clientPhones(client) : lead?.phone ? [lead.phone] : [];
  if (phones.length === 0) return null;
  const masterId = card.masterId;
  const sameMaster = (x: { masterId?: string }) => !masterId || !x.masterId || x.masterId === masterId;
  const shares = (others: string[]) => others.some(o => phones.some(p => isPhoneMatch(p, o)));

  const otherClient = clients.find(c => inTarget(c) && sameMaster(c) && (c.stage as string) !== 'archived' && shares(clientPhones(c)));
  if (otherClient) return otherClient.id;
  return leads.find(l => inTarget(l) && sameMaster(l) && !l.linkedParentId && !linkedClientIdOf(l) && Boolean(l.phone) && shares([l.phone]))?.id || null;
}
