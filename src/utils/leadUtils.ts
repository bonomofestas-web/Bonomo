import { isReferralsOn } from './segment';
import { generateUuid } from './uuid';
import type { LeadActivity, Lead, ClientActivity } from '../types/admin';

/**
 * Utilitários para gestão de Leads no F5 System
 */

/**
 * Gera o Código Único Oficial do Lead no formato 'LEAD-XXXXXX'
 * Exemplo: LEAD-7K9F2A
 */
export const generateLeadCode = (): string => {
  // Caracteres limpos e de fácil leitura (sem 0, O, 1, I para evitar ambiguidade)
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let randomPart = '';
  for (let i = 0; i < 6; i++) {
    const randomIndex = Math.floor(Math.random() * alphabet.length);
    randomPart += alphabet[randomIndex];
  }
  return `LEAD-${randomPart}`;
};

/**
 * Gera o Código Único Oficial do Cliente no formato 'CLI-XXXXXX'
 * Exemplo: CLI-8W3K9P
 */
export const generateClientCode = (): string => {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let randomPart = '';
  for (let i = 0; i < 6; i++) {
    const randomIndex = Math.floor(Math.random() * alphabet.length);
    randomPart += alphabet[randomIndex];
  }
  return `CLI-${randomPart}`;
};

export const CRM_STAGE_LABELS: Record<string, string> = {
  new_lead: 'Novo Lead',
  contacted: 'Primeiro Contato',
  scheduled: 'Agendado',
  negotiation: 'Em Negociação',
  contract_signed: 'Contrato Fechado',
  deal_closed: 'Venda Fechada',
  lost: 'Perdido',
  onboarding: 'Onboarding',
  planning: 'Planejamento',
  production: 'Produção',
  final_adjustments: 'Ajustes Finais',
  party_completed: 'Festa Realizada',
  post_party: 'Pós-Festa',
  renewal: 'Renovação / Indicação',
  festa_realizada: 'Festa Realizada',
  archived: 'Arquivado',
};

export const getLeadStageLabel = (
  stage?: string,
  funnels?: Array<{ id: string; name?: string; stages?: Array<{ id: string; name: string }> }>,
  funnelId?: string
): string => {
  if (!stage) return '';
  if (funnels && funnelId) {
    const f = funnels.find(fun => fun.id === funnelId || fun.name === funnelId);
    const matched = f?.stages?.find(s => s.id === stage);
    if (matched?.name) return matched.name;
  }
  if (funnels) {
    for (const f of funnels) {
      const matched = f.stages?.find(s => s.id === stage);
      if (matched?.name) return matched.name;
    }
  }
  return CRM_STAGE_LABELS[stage] || stage.replace(/_/g, ' ').replace(/\b\w/g, c => c.toUpperCase());
};

/**
 * Constrói a atividade oficial de Passagem de Bastão do Comercial para o Pós-Venda
 */
export const buildHandoverActivity = (
  lead: Lead,
  clientCode: string,
  fromFunnelName?: string,
  toFunnelName?: string,
  authorName?: string,
  authorId?: string
): LeadActivity & ClientActivity => {
  const now = new Date().toISOString();
  const payer = (lead as any).payerName || (lead.contacts?.find(c => !c.phoneOf)?.name) || lead.name;
  const payerPhone = (lead as any).payerPhone || (lead.contacts?.find(c => !c.phoneOf)?.phone) || lead.phone;
  const dealValFormatted = (lead.dealValue || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
  const eventDateFormatted = lead.partyDate ? lead.partyDate.split('-').reverse().join('/') : (lead.eventDate || 'A definir');

  const text = [
    `PASSAGEM DE BASTÃO • COMERCIAL ➔ PÓS-VENDA`,
    `• Código do Cliente: ${clientCode}`,
    `• Cliente / Debutante: ${lead.name}`,
    `• Responsável Pagante: ${payer} (${payerPhone})`,
    `• Casa de Festa: ${lead.venueName || 'Negócio'}`,
    `• Data do Evento: ${eventDateFormatted} | Convidados: ${lead.estimatedGuests || (lead as any).guestCount || 150}`,
    `• Pacote Fechado: ${lead.packageSold || 'Pacote Padrão'} | Valor: ${dealValFormatted}`,
    lead.closerName ? `• Closer / Vendedor: ${lead.closerName}` : (lead.assignedTo ? `• Responsável Comercial: ${lead.assignedTo}` : null),
    lead.sdrName ? `• SDR: ${lead.sdrName}` : null,
    lead.notes ? `• Observações Comerciais: ${lead.notes}` : null,
  ].filter(Boolean).join('\n');

  return {
    id: generateUuid(),
    leadId: lead.id,
    clientId: lead.id,
    timestamp: now,
    createdAt: now,
    createdBy: authorName || 'Sistema F5 • Passagem de Bastão',
    description: text,
    type: 'contact',
    title: 'Passagem de Bastão Comercial ➔ Pós-Venda',
    text,
    authorName: authorName || 'Sistema F5 • Passagem de Bastão',
    authorId: authorId || 'system_handover',
    status: 'sent',
    metadata: {
      isHandover: true,
      clientCode,
      clientName: lead.name,
      payerName: payer,
      payerPhone: payerPhone,
      venueName: lead.venueName,
      eventDate: eventDateFormatted,
      packageSold: lead.packageSold,
      dealValue: lead.dealValue,
      fromFunnel: fromFunnelName,
      toFunnel: toFunnelName,
    },
  };
};



/** Lead que veio de indicação de verdade (formulário/app da debutante). O nome do(a) aniversariante do
 *  próprio lead (preenchido pela equipe ou pelo agente de IA) NÃO conta como indicação. */
export const isRealReferralLead = (lead: { source?: string | null; sourceName?: string | null; debutanteId?: string | null; isValidated?: boolean | null }): boolean =>
  isReferralsOn() && Boolean((lead.debutanteId && lead.debutanteId !== 'none') || lead.source === 'indicacao' || lead.sourceName === 'indicacao' || lead.isValidated);

/** Quem marcou o compromisso (pessoa ou avatar de IA): a marcação continua sendo de quem marcou, mesmo que outra
 *  pessoa gere ou envie o comprovante depois. Procura o compromisso aberto do lead naquele dia e horário. */
export const scheduledByNameOf = (
  appointments: Array<{ id?: string; leadId?: string; date?: string; time?: string; status?: string; createdAt?: string; scheduledById?: string; scheduledByName?: string }>,
  collaborators: Array<{ id: string; name?: string }>,
  leadId: string,
  date?: string,
  time?: string,
  appointmentId?: string,
): string | undefined => {
  const hhmm = (t?: string) => (t || '').slice(0, 5);
  const found = appointments
    .filter(a => a.leadId === leadId && !['cancelled', 'rescheduled'].includes(a.status || '') &&
      ((appointmentId && a.id === appointmentId) || (a.date === date && hhmm(a.time) === hhmm(time))))
    .sort((x, y) => String(x.createdAt || '').localeCompare(String(y.createdAt || '')))[0];
  if (!found) return undefined;
  return collaborators.find(c => c.id === found.scheduledById)?.name || found.scheduledByName || undefined;
};

/** Valores de preenchimento que o sistema grava no campo de nome: não são pessoas. */
const NOT_A_PERSON = /^(indica[cç][aã]o externa|whatsapp direto|sem indica[cç][aã]o|direto|lead sem nome|teste|protagonista)$/i;
export const realName = (value?: string | null): string => {
  const name = (value || '').trim();
  return NOT_A_PERSON.test(name) ? '' : name;
};
/** Nome do lead: o da ficha; o do aniversariante só quando é de verdade; sem nenhum, o telefone. */
export const leadPersonName = (lead: { name?: string | null; debutanteName?: string | null; phone?: string | null }): string =>
  realName(lead.name) || realName(lead.debutanteName) || lead.phone || '';
