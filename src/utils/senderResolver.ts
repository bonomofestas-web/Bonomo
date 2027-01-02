import { sourceServesFunnel } from './funnelFamily';
import type { LeadActivity } from '../types/admin';

// Regras de escolha do WhatsApp (instancia) para responder um lead, contrato ou cliente.
//  0. Cada numero pertence a UM funil. O historico acompanha o card, o envio sai pelo funil atual.
//     No funil so se liga/desliga o envio de cada numero.
//  1. Disponiveis = numeros do funil atual; sem nenhum, os ja usados pelo card e o do atendente.
//     Subfunil nao tem esse plano B: so os numeros dele ou os do principal ligados na configuracao.
//  2. Recomendada: (a) escolha manual, (b) numero do atendente, (c) ultima interacao, (d) ultima recebida,
//     (e) ultima enviada pelo sistema, (f) origem, (g) primeiro disponivel.
//  3. Chip desconectado nunca e trocado sozinho (a tela bloqueia e avisa).

interface SenderLike { id: string; type?: string; funnelId?: string; configuration?: any }

/** Ids das instancias DESABILITADAS para envio dentro do funil (o funil so liga/desliga o envio de cada numero). */
export const getSendDisabledIds = (funnel?: any): string[] =>
  (funnel?.sendDisabledSourceIds || funnel?.duplicateRuleConfig?._sendDisabledSourceIds || []) as string[];

/** A instancia atende o funil? Um numero pertence a UM funil (o da origem); subfunil so usa o do principal se ligado a mao. */
export const canSourceServeFunnel = (s: SenderLike, funnelId: string): boolean => sourceServesFunnel(s, funnelId);

/**
 * Numeros do funil atual, com envio habilitado. So quando o funil nao tem nenhum numero proprio valem os que o card
 * ja usou e o do atendente (`carriedIds`); em subfunil, nunca: vale apenas o que esta configurado nele.
 */
export function funnelSenders<T extends SenderLike>(
  sources: T[],
  funnel: { id: string; parentFunnelId?: string | null } | undefined,
  usable: (s: T) => boolean,
  carriedIds: string[] = [],
): T[] {
  if (!funnel?.id) return [];
  const disabled = getSendDisabledIds(funnel);
  const wa = sources.filter(s => s.type === 'whatsapp_api');
  const onlyConfigured = Boolean(funnel.parentFunnelId) || wa.some(s => canSourceServeFunnel(s, funnel.id));
  return wa.filter(s => (onlyConfigured ? canSourceServeFunnel(s, funnel.id) : carriedIds.includes(s.id))
    && usable(s) && !disabled.includes(s.id));
}

/** Numero (instancia) de uma mensagem: campo direto, depois o telefone gravado nos metadados. */
export function messageSourceId(a: any, sources: any[] = []): string {
  const meta = a?.metadata || {};
  const direct = a?.instanceId || meta.senderSourceId || meta.sourceId || meta.instanceId;
  if (direct) return String(direct);
  const owner = String(meta.messageId || a?.messageId || meta.waId || '');
  const candidates = [owner.includes(':') ? owner.split(':')[0] : '', meta.senderPhone, meta.instancePhone, meta.connectedPhone];
  for (const c of candidates) {
    const digits = String(c || '').replace(/\D/g, '');
    if (digits.length < 8) continue;
    const match = sources.find(s => {
      const p = String(s.configuration?.connectedPhone || s.configuration?.whatsappNumber || '').replace(/\D/g, '');
      return p && (p.includes(digits) || digits.includes(p));
    });
    if (match) return match.id;
  }
  return '';
}

/**
 * Subfunil de funil inteiro (pos-venda): o mesmo contrato aparece em varios, e cada um mostra so a conversa dos
 * numeros configurados nele. Sem numero configurado, nao mostra conversa nenhuma. null = sem restricao.
 * (Subfunil de etapa fica de fora: o lead muda de funil e o historico segue com ele.)
 */
export function subfunnelMessageFilter(
  funnel: { id: string; parentFunnelId?: string | null; parentStageId?: string | null } | undefined,
  sources: any[],
  funnels: Array<{ id: string; parentFunnelId?: string | null; parentStageId?: string | null }> = [],
): ((a: any) => boolean) | null {
  if (!funnel) return null;
  // o que a equipe enviou desta tela continua nela, mesmo saindo por outro numero do pos-venda
  const sentHere = (a: any) => a?.metadata?.fromFunnelId === funnel.id;
  if (!funnel.parentFunnelId) {
    // Funil principal: não mostra a conversa dos números que são só de um subfunil (ex.: Financeiro no Pós)
    const subs = funnels.filter(f => f.parentFunnelId === funnel.id && !f.parentStageId);
    const theirs = new Set((sources || []).filter(s => s.type === 'whatsapp_api' && !sourceServesFunnel(s, funnel.id) && subs.some(f => sourceServesFunnel(s, f.id))).map(s => s.id));
    if (!theirs.size) return null;
    return (a: any) => (a?.type !== 'contact' && a?.type !== 'whatsapp') || sentHere(a) || !theirs.has(messageSourceId(a, sources) || '');
  }
  if (funnel.parentStageId) return null;
  const mine = new Set((sources || []).filter(s => s.type === 'whatsapp_api' && sourceServesFunnel(s, funnel.id)).map(s => s.id));
  return (a: any) => {
    if (a?.type !== 'contact' && a?.type !== 'whatsapp') return true;
    if (sentHere(a)) return true;
    if (mine.size === 0) return false;
    const id = messageSourceId(a, sources);
    return !id || mine.has(id);
  };
}

/** Ids das instancias que o lead ja usou: origem do lead + chip de cada mensagem (senderSourceId/sourceId/instanceId). */
export function leadCarriedSourceIds(lead?: { sourceId?: string; source_id?: string } | null, activities?: LeadActivity[]): string[] {
  const ids = new Set<string>();
  const origin = lead?.sourceId || lead?.source_id;
  if (origin) ids.add(origin);
  for (const a of activities || []) {
    const meta: any = a.metadata || {};
    const id = a.instanceId || meta.senderSourceId || meta.instanceId || meta.sourceId;
    if (id) ids.add(id);
  }
  return Array.from(ids);
}

const SENT_BY_PHONE = 'whatsapp_mobile';

/** Chip da ultima mensagem ENVIADA PELO SISTEMA (ignora o que foi digitado direto no celular e o que o cliente mandou). */
export function lastSystemSentSourceId(activities?: LeadActivity[]): string | undefined {
  let best: { at: number; id: string } | null = null;
  for (const a of activities || []) {
    if (a.type !== 'contact' || !/enviad/i.test(a.title || '')) continue;
    if (!a.authorId || a.authorId === 'lead' || a.authorId === SENT_BY_PHONE) continue;
    const meta: any = a.metadata || {};
    const id = a.instanceId || meta.senderSourceId || meta.instanceId || meta.sourceId;
    if (!id) continue;
    const at = new Date(a.timestamp || 0).getTime();
    if (!best || at > best.at) best = { at, id };
  }
  return best?.id;
}

/** Numero (chip) da ULTIMA mensagem RECEBIDA do cliente: e por onde ele acabou de falar. */
export function lastIncomingSourceId(activities?: LeadActivity[]): string | undefined {
  let best: { at: number; id: string } | null = null;
  for (const a of activities || []) {
    if (a.type !== 'contact' || a.authorId !== 'lead') continue;
    const meta: any = a.metadata || {};
    const id = a.instanceId || meta.senderSourceId || meta.instanceId || meta.sourceId;
    if (!id) continue;
    const at = new Date(a.timestamp || 0).getTime();
    if (!best || at > best.at) best = { at, id };
  }
  return best?.id;
}

/**
 * Chip da ULTIMA INTERAÇÃO da conversa (independente se enviada pelo sistema, enviada pelo celular ou recebida do cliente).
 * Garante que se a última mensagem foi trocada por uma instância conectada, ela é automaticamente selecionada como recomendada.
 */
export function lastInteractionSourceId(activities?: LeadActivity[]): string | undefined {
  let best: { at: number; id: string } | null = null;
  for (const a of activities || []) {
    if (a.type !== 'contact') continue;
    const meta: any = a.metadata || {};
    const id = a.instanceId || meta.senderSourceId || meta.instanceId || meta.sourceId;
    if (!id) continue;
    const at = new Date(a.timestamp || 0).getTime();
    if (!best || at > best.at) best = { at, id };
  }
  return best?.id;
}

export type SenderReason = 'manual' | 'attendant' | 'last_interaction' | 'last_incoming' | 'last_sent' | 'origin' | 'first';

/** Chip recomendado entre os disponiveis (ids na ordem de cadastro). */
export function recommendSender(
  allowedIds: string[],
  opts: { manualId?: string; attendantId?: string; lastInteractionId?: string; lastIncomingId?: string; lastSentId?: string; originId?: string },
): { id: string; reason: SenderReason } | null {
  const has = (id?: string) => Boolean(id && allowedIds.includes(id));
  if (has(opts.manualId)) return { id: opts.manualId as string, reason: 'manual' };
  if (has(opts.attendantId)) return { id: opts.attendantId as string, reason: 'attendant' };
  // Prioriza o chip da última interação real trocada nesta conversa
  if (has(opts.lastInteractionId)) return { id: opts.lastInteractionId as string, reason: 'last_interaction' };
  if (has(opts.lastIncomingId)) return { id: opts.lastIncomingId as string, reason: 'last_incoming' };
  if (has(opts.lastSentId)) return { id: opts.lastSentId as string, reason: 'last_sent' };
  if (has(opts.originId)) return { id: opts.originId as string, reason: 'origin' };
  if (allowedIds.length > 0) return { id: allowedIds[0], reason: 'first' };
  return null;
}

const manualKey = (leadId: string) => `f5_wa_sender_${leadId}`;

export const readManualSender = (leadId: string): string | undefined => {
  try { return localStorage.getItem(manualKey(leadId)) || undefined; } catch { return undefined; }
};

export const saveManualSender = (leadId: string, sourceId: string) => {
  try { localStorage.setItem(manualKey(leadId), sourceId); } catch { /* sem armazenamento */ }
};

// ── Cliente e parceiro (pos-venda): responde por qualquer numero do pos-venda do negocio. ──
// O numero comercial so entra quando foi por ele que a pessoa falou por ultimo, e so depois de confirmar.

export const PARTNER_FUNNEL = 'Colaboradores e Fornecedores';

const isPostSaleFunnelRow = (f?: any): boolean => Boolean(f && (f.isPostSale || f.category === 'Pós-Venda' || f.category === 'pos_venda'));

/** Card de pos-venda (cliente ou parceiro)? */
export const isPostSaleCard = (lead: { isClient?: boolean; funnelId?: string } | null | undefined, funnels: any[]): boolean => {
  if (!lead) return false;
  const home = funnels.find(f => f.id === lead.funnelId);
  return home ? isPostSaleFunnelRow(home) : Boolean(lead.isClient);
};

/** Numeros dos funis de pos-venda das casas informadas, com envio ligado no funil deles. */
export function postSaleSenders<T extends SenderLike & { venueId?: string }>(sources: T[], funnels: any[], venueIds: string[], usable: (s: T) => boolean): T[] {
  return sources.filter(s => {
    if (s.type !== 'whatsapp_api' || !venueIds.includes(s.venueId || '') || !usable(s)) return false;
    const f = funnels.find(x => x.id === s.funnelId);
    return isPostSaleFunnelRow(f) && f.name !== PARTNER_FUNNEL && !getSendDisabledIds(f).includes(s.id);
  });
}

/** O numero informado, se for de um funil comercial de uma das casas. */
export function commercialSenderOf<T extends SenderLike & { venueId?: string }>(sourceId: string | undefined, sources: T[], funnels: any[], venueIds: string[], usable: (s: T) => boolean): T | null {
  const s = sources.find(x => x.id === sourceId);
  if (!s || s.type !== 'whatsapp_api' || !venueIds.includes(s.venueId || '') || !usable(s)) return null;
  const f = funnels.find(x => x.id === s.funnelId);
  return f && !isPostSaleFunnelRow(f) && !getSendDisabledIds(f).includes(s.id) ? s : null;
}

/** Casas do card: a do lead ou, sem ela, a do funil. */
export const cardVenueIds = (lead: { venueId?: string; funnelId?: string } | null | undefined, funnels: any[]): string[] => {
  const v = lead?.venueId && lead.venueId !== 'all' && lead.venueId !== 'multi' ? lead.venueId : funnels.find(f => f.id === lead?.funnelId)?.venueId;
  return v ? [v] : [];
};

/** Assinatura nas conversas com parceiro: varias pessoas usam o mesmo numero. */
export const signForPartner = (text: string, lead: { funnelId?: string } | null | undefined, funnels: any[], senderName?: string): string => {
  const partner = funnels.find(f => f.id === lead?.funnelId)?.name === PARTNER_FUNNEL;
  const name = (senderName || '').trim();
  return partner && name && text.trim() && !text.startsWith(`*${name}:*`) ? `*${name}:*\n${text}` : text;
};

/** Card de lead criado de um colaborador ou fornecedor. */
export const PROMOTED_SOURCE_NAME = 'Parceiro transformado em lead';
export const isPromotedPartner = (lead?: { customFieldValues?: Record<string, any>; sourceName?: string } | null) =>
  Boolean(lead?.customFieldValues?.partnerPromoted || lead?.sourceName === PROMOTED_SOURCE_NAME);
export const PARTNER_REMOVAL_WARNING = 'Ao remover como lead, as próximas mensagens desta pessoa para estes números voltam a cair em Parceiros. Ela continua colaborador ou fornecedor nos Contatos.';
