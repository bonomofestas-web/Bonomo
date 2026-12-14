import { isPhoneMatch } from '../services/leadService';
import type { Client, CommercialFunnel, Lead } from '../types/admin';

// No pós-venda, "card de contrato x contato avulso com o mesmo número" não é duplicidade:
// é o mesmo contato esperando ser vinculado ao contrato.

export interface ContractContactPair {
  contract: Client;
  loose: { id: string; name: string; code?: string; phone: string; kind: 'lead' | 'client' };
}

/** Id do contrato-card ao qual o lead avulso foi vinculado. */
export const linkedClientIdOf = (lead: { customFieldValues?: Record<string, unknown> } | null | undefined): string =>
  String(lead?.customFieldValues?.linkedClientId || '');

export const isContractClient = (c: { id: string; code?: string }, contractClientIds: Set<string>): boolean =>
  contractClientIds.has(c.id) || Boolean(c.code?.startsWith('CTR-'));

export const clientPhones = (c: Client): string[] =>
  [c.payerPhone, ...(Array.isArray(c.contacts) ? c.contacts.map(ct => ct?.phone) : [])].filter((p): p is string => Boolean(p));

/** Pares (contrato, contato avulso) do mesmo funil que têm um número em comum com o card aberto. */
export function findContractContactPairs(
  current: Lead,
  leads: Lead[],
  clients: Client[],
  funnels: CommercialFunnel[],
  contractClientIds: Set<string> | null,
): ContractContactPair[] {
  if (!contractClientIds || !current.funnelId) return [];
  const rootOf = (id?: string) => funnels.find(f => f.id === id)?.parentFunnelId || id;
  const root = rootOf(current.funnelId);
  if (!funnels.find(f => f.id === current.funnelId)?.isPostSale) return [];
  const sameScope = (x: { funnelId?: string; masterId?: string }) =>
    rootOf(x.funnelId) === root && (!x.masterId || !current.masterId || x.masterId === current.masterId);
  const shares = (phones: string[], phone?: string) => Boolean(phone) && phones.some(p => isPhoneMatch(p, phone!));
  const isOpenLoose = (l: Lead) => !linkedClientIdOf(l) && !l.linkedParentId;

  /** Todas as fichas soltas que têm um número do contrato. */
  const pairsOf = (contract: Client): ContractContactPair[] => {
    const phones = clientPhones(contract);
    return [
      ...leads.filter(l => l.id !== contract.id && sameScope(l) && isOpenLoose(l) && shares(phones, l.phone))
        .map(l => ({ contract, loose: { id: l.id, name: l.name, code: l.code, phone: l.phone, kind: 'lead' as const } })),
      ...clients.filter(c => c.id !== contract.id && sameScope(c) && !isContractClient(c, contractClientIds) && c.stage !== ('archived' as Client['stage']) && shares(phones, c.payerPhone))
        .map(c => ({ contract, loose: { id: c.id, name: c.name, code: c.code, phone: c.payerPhone, kind: 'client' as const } })),
    ];
  };

  const own = clients.find(c => c.id === current.id);
  if (own && isContractClient(own, contractClientIds)) return pairsOf(own);

  // aberto numa ficha solta: mostra o contrato dela e todas as fichas soltas dele, não só a aberta
  if (linkedClientIdOf(current) || !current.phone) return [];
  return clients
    .filter(c => sameScope(c) && isContractClient(c, contractClientIds) && shares(clientPhones(c), current.phone))
    .flatMap(pairsOf);
}
