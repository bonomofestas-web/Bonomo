import type { Client, Contract, CommercialFunnel, FunnelCustomField } from '../types/admin';

/**
 * Ficha do cliente (pós-venda): campos que podem ser VINCULADOS ao contrato.
 * Um campo vinculado puxa o dado do contrato (ou do cadastro do cliente, que nasce do contrato) e nunca fica desatualizado.
 * Um campo manual é preenchido pela equipe e guardado em clients.funnel_field_values[funnelId][fieldId].
 */
export interface ClientContractFieldDef {
  key: string;
  label: string;
  /** Texto pronto para mostrar. Vazio = sem dado. */
  read: (client: Client, contract?: Contract | null) => string;
}

const brl = (v: unknown) => (typeof v === 'number' && isFinite(v) && v !== 0 ? v.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' }) : '');
const dateBr = (v?: string | null) => {
  if (!v) return '';
  const m = String(v).match(/^(\d{4})-(\d{2})-(\d{2})/);
  return m ? `${m[3]}/${m[2]}/${m[1]}` : String(v);
};
const str = (v: unknown) => (v === undefined || v === null ? '' : String(v).trim());

export const CLIENT_CONTRACT_FIELDS: ClientContractFieldDef[] = [
  { key: 'contractCode', label: 'Código do contrato', read: (_c, k) => str(k?.contractCode) },
  { key: 'eventDate', label: 'Data da festa', read: (c, k) => dateBr(c.eventDate || c.partyDate || k?.eventDate) },
  { key: 'eventTime', label: 'Horário da festa', read: c => str(c.eventTime) },
  { key: 'guestCount', label: 'Convidados', read: (c, k) => str(c.guestCount || k?.guestCount || '') },
  { key: 'eventType', label: 'Tipo do evento', read: (c, k) => str(c.eventType || k?.eventType) },
  { key: 'packageSold', label: 'Pacote', read: c => str(c.packageSold) },
  { key: 'dealValue', label: 'Valor total', read: (c, k) => brl(c.dealValue || k?.totalAmount) },
  { key: 'contractDownPayment', label: 'Entrada', read: c => brl(c.contractDownPayment) },
  { key: 'contractInstallmentsRemaining', label: 'Saldo a parcelar', read: c => brl(c.contractInstallmentsRemaining) },
  { key: 'paymentTerms', label: 'Condição de pagamento', read: c => str(c.paymentTerms) },
  { key: 'contractDate', label: 'Data do fechamento', read: c => dateBr(c.contractDate) },
  { key: 'contractSignedAt', label: 'Data da assinatura', read: c => dateBr(c.contractSignedAt) },
  { key: 'payerName', label: 'Contratante', read: c => str(c.payerName) },
  { key: 'birthdayPersonName', label: 'Aniversariante', read: c => str(c.birthdayPersonName || c.honoreeName) },
  { key: 'venueName', label: 'Negócio', read: c => str(c.venueName) },
  { key: 'sdrName', label: 'SDR', read: c => str(c.commercialHistory?.sdrName) },
  { key: 'closerName', label: 'Closer', read: c => str(c.commercialHistory?.closerName) },
  { key: 'successManager', label: 'Responsável de pós-venda', read: c => str(c.assignedSuccessManagerName) },
];

export const CLIENT_CONTRACT_FIELD_BY_KEY: Record<string, ClientContractFieldDef> = Object.fromEntries(CLIENT_CONTRACT_FIELDS.map(f => [f.key, f]));

/** Funil que define o bloco base do contrato: o principal (o subfunil herda do pai). */
export const clientBaseFunnelId = (funnel?: Pick<CommercialFunnel, 'id' | 'parentFunnelId'> | null): string | undefined =>
  funnel ? (funnel.parentFunnelId || funnel.id) : undefined;

export interface ClientSheetBlock {
  funnelId: string;
  title: string;
  fields: FunnelCustomField[];
}

/**
 * Blocos da ficha: primeiro o do funil principal (igual em todos os subfunis), depois os adicionais do subfunil aberto.
 */
export function clientSheetBlocks(funnels: CommercialFunnel[], openFunnelId?: string | null): ClientSheetBlock[] {
  const open = funnels.find(f => f.id === openFunnelId);
  if (!open) return [];
  const baseId = clientBaseFunnelId(open)!;
  const base = funnels.find(f => f.id === baseId && f.masterId === open.masterId) || open;
  const sorted = (fs?: FunnelCustomField[]) => [...(fs || [])].filter(f => f.section !== 'origin').sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
  const blocks: ClientSheetBlock[] = [{ funnelId: base.id, title: 'Dados do contrato', fields: sorted(base.customFields) }];
  if (open.id !== base.id) blocks.push({ funnelId: open.id, title: `Campos de ${open.name}`, fields: sorted(open.customFields) });
  return blocks.filter(b => b.fields.length > 0);
}
