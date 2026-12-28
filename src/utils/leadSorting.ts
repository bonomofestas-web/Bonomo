import type { Lead, Client, SystemSlaConfig } from '../types/admin';
import { leadService } from '../services/leadService';
import { isBotName, isFromClientMessage } from './botAuthor';

/**
 * Utilitário Centralizado de Ordenação e Cálculo de Tempo de Espera de Leads
 */

/**
 * Hora REAL da última mensagem de chat da conversa (ms). Fonte única para a hora exibida na lista, a ordenação e o SLA.
 * Ordem: `lastMessageAt` persistido (gravado com a hora da própria mensagem) > maior timestamp das mensagens carregadas.
 * NUNCA usa updatedAt / createdAt / lastInteractionAt: eles mudam com edição, etapa, tarefa ou processamento e davam
 * a falsa impressão de conversa de hoje quando a mensagem era de dias atrás. Retorna 0 se não houver mensagem.
 */
// Chamada a cada comparação da ordenação: guarda o resultado enquanto o lead não mudar.
const conversationTimes = new WeakMap<Lead, { acts: Lead['activities']; count: number; last: Lead['lastMessageAt']; time: number }>();
export function getLeadConversationTime(lead: Lead): number {
  const hit = conversationTimes.get(lead);
  if (hit && hit.acts === lead.activities && hit.count === (lead.activities?.length || 0) && hit.last === lead.lastMessageAt) return hit.time;
  const time = computeConversationTime(lead);
  conversationTimes.set(lead, { acts: lead.activities, count: lead.activities?.length || 0, last: lead.lastMessageAt, time });
  return time;
}
function computeConversationTime(lead: Lead): number {
  const persisted = lead.lastMessageAt ? new Date(lead.lastMessageAt).getTime() : 0;
  let fromActivities = 0;
  const acts = lead.activities || [];
  for (const a of acts) {
    const isChat = a.type === 'contact' || (a.type === 'creation' && Boolean(a.text?.trim()));
    if (!isChat) continue;
    if ((a as any).metadata?.isViewAudit === true) continue;
    const t = new Date(a.timestamp || 0).getTime();
    if (Number.isFinite(t) && t > fromActivities) fromActivities = t;
  }
  const p = Number.isFinite(persisted) ? persisted : 0;
  return Math.max(p, fromActivities);
}

/**
 * Calcula o tempo de espera pendente (em milissegundos) que o cliente está aguardando resposta da equipe:
 * - Retorna -1 se não houver mensagens ou se a última mensagem foi enviada pela equipe/atendente (já respondido).
 * - Retorna -1 se a última mensagem foi enviada por automação / bot.
 * - Retorna > 0 (Date.now() - timestamp) se e somente se o lead tem mensagem do cliente pendente de resposta.
 */
/** Etapas de ganho e perda por funil ("funil:etapa"); o contexto atualiza quando os funis mudam. */
let finishedStageKeys = new Set<string>();
export function registerFinishedStages(funnels: Array<{ id: string; stages?: Array<{ id: string; isWon?: boolean; isLoss?: boolean }> }>): void {
  const keys = new Set<string>();
  funnels.forEach(f => (f.stages || []).forEach(st => { if (st.isWon || st.isLoss) keys.add(`${f.id}:${st.id}`); }));
  finishedStageKeys = keys;
}
/** Lead ganho ou perdido não fica "aguardando resposta": o tempo de espera não vale para ele. */
export function isLeadFinished(lead: Lead): boolean {
  const stage = String(lead.stage || '');
  return stage === 'lost' || stage === 'contract_signed' || stage === 'deal_closed' || finishedStageKeys.has(`${lead.funnelId}:${stage}`);
}

export function getLeadPendingWaitingTime(lead: Lead, collaboratorIdSet?: Set<string>): number {
  if (isLeadFinished(lead)) return -1;
  const acts = (lead.activities && lead.activities.length > 0)
    ? lead.activities
    : leadService.getActivitiesFromCache(lead.id);

  if (!acts || acts.length === 0) {
    const dir = lead.lastMessageDirection as string | undefined;
    if (dir === 'incoming' || dir === 'inbound') {
      const msgTime = getLeadConversationTime(lead);
      if (msgTime > 0) {
        return Math.max(1, Date.now() - msgTime);
      }
      return 1;
    }

    if (dir === 'outgoing' || dir === 'outbound') {
      return -1;
    }

    // Se a direção não está explícita, checa contagem de não lidas
    const unread = Number(lead.unreadCount ?? (lead as any).unreadMessagesCount ?? 0);
    if (unread > 0) {
      const msgTime = getLeadConversationTime(lead);
      if (msgTime > 0) {
        return Math.max(1, Date.now() - msgTime);
      }
      return 1;
    }

    return -1;
  }

  // Filtra apenas atividades de mensagens reais no WhatsApp (exclui notas internas 'note', eventos de sistema e auditorias de visualização)
  const chatActivities = acts.filter(act => {
    const titleLower = (act.title || '').toLowerCase();
    const textLower = (act.text || '').toLowerCase();
    // Visualização de mensagem NUNCA conta como resposta e não zera o tempo de espera
    if (
      (act.type as string) === 'view' ||
      titleLower.includes('visualizou') ||
      titleLower.includes('visualizada') ||
      textLower.includes('visualizou esta mensagem') ||
      (act as any).metadata?.isViewAudit === true
    ) {
      return false;
    }

    if (act.type === 'contact') {
      return Boolean(act.text?.trim() || act.mediaUrl || act.mediaType);
    }
    if (act.type === 'creation' && act.text?.trim()) {
      return titleLower.includes('whatsapp') || titleLower.includes('mensagem') || titleLower.includes('recebid');
    }
    return false;
  });

  if (chatActivities.length === 0) {
    const dir = lead.lastMessageDirection as string | undefined;
    if (dir === 'incoming' || dir === 'inbound' || (Number(lead.unreadCount ?? (lead as any).unreadMessagesCount ?? 0) > 0)) {
      const msgTimeB = getLeadConversationTime(lead);
      if (msgTimeB > 0) {
        return Math.max(1, Date.now() - msgTimeB);
      }
    }
    return -1;
  }

  // Ordena as atividades cronologicamente por timestamp para pegar a última mensagem real
  const sortedChat = [...chatActivities].sort(
    (a, b) => new Date(a.timestamp || 0).getTime() - new Date(b.timestamp || 0).getTime()
  );
  const lastMsg = sortedChat[sortedChat.length - 1];

  const authorId = (lastMsg.authorId || '').toLowerCase();
  const authorName = (lastMsg.authorName || '').toLowerCase();
  const title = (lastMsg.title || '').toLowerCase();
  const metadata = (lastMsg as any).metadata;

  // 1. Verificação se a última mensagem foi enviada pela EQUIPE / ATENDENTE ou se a conversa foi ENCERRADA:
  const isSessionEnd = 
    metadata?.isSessionEnd === true ||
    title.includes('conversa encerrada') ||
    title.includes('atendimento finalizado') ||
    title.includes('sessão encerrada');

  const isFromTeam = 
    isSessionEnd ||
    title.includes('enviad') ||
    title.includes('outbound') ||
    title.includes('contato compartilhado') ||
    authorId === 'whatsapp_mobile' ||
    metadata?.fromMe === true ||
    metadata?.sentFromApp === true ||
    metadata?.isAppSender === true ||
    metadata?.isContactCard === true ||
    (collaboratorIdSet && lastMsg.authorId && collaboratorIdSet.has(lastMsg.authorId)) ||
    authorName.includes('equipe') ||
    authorName.includes('comercial') ||
    authorName.includes('gestor') ||
    authorName.includes('atendente') ||
    authorName.includes('closer') ||
    authorName.includes('sdr');

  if (isFromTeam && !isFromClientMessage(lastMsg)) {
    return -1;
  }

  // 2. Verificação se foi automação / bot da plataforma:
  const isBot = !isFromClientMessage(lastMsg) && (
    authorId === 'system_bot' ||
    isBotName(authorName) ||
    authorName.includes('automação') ||
    authorName.includes('sistema'));

  if (isBot) {
    return -1;
  }

  // 3. Verificação de mensagem recebida do CLIENTE / LEAD:
  const isFromClient = 
    authorId === 'lead' ||
    metadata?.fromMe === false ||
    title.includes('recebid') ||
    title.includes('inbound') ||
    authorName.includes('lead') ||
    authorName.includes('cliente') ||
    (!isFromTeam && !isBot);

  if (isFromClient) {
    const msgTime = new Date(lastMsg.timestamp || 0).getTime();
    if (msgTime > 0) {
      return Math.max(1, Date.now() - msgTime);
    }
    return 1;
  }

  return -1;
}

/**
 * Quantas mensagens do cliente seguem sem resposta da equipe (as ultimas, em sequencia). 0 quando nao ha espera.
 * Ao contrario de unreadCount, nao zera ao abrir a conversa: some so quando a equipe responde.
 */
export function getLeadPendingClientCount(lead: Lead, collaboratorIdSet?: Set<string>): number {
  if (getLeadPendingWaitingTime(lead, collaboratorIdSet) <= 0) return 0;
  const acts = (lead.activities && lead.activities.length > 0) ? lead.activities : leadService.getActivitiesFromCache(lead.id);
  const chat = (acts || []).filter(a => {
    const t = (a.title || '').toLowerCase();
    if ((a.type as string) === 'view' || t.includes('visualiz') || (a as any).metadata?.isViewAudit === true) return false;
    return a.type === 'contact' && Boolean(a.text?.trim() || a.mediaUrl || a.mediaType);
  }).sort((a, b) => new Date(a.timestamp || 0).getTime() - new Date(b.timestamp || 0).getTime());
  let n = 0;
  for (let i = chat.length - 1; i >= 0; i--) {
    const a = chat[i];
    const t = (a.title || '').toLowerCase();
    const m = (a as any).metadata;
    const fromTeam = m?.isSessionEnd === true || m?.fromMe === true || t.includes('enviad') || t.includes('encerrada') || (collaboratorIdSet && a.authorId && collaboratorIdSet.has(a.authorId));
    if (fromTeam) break;
    n++;
  }
  return Math.max(n, Number(lead.unreadCount || 0), 1);
}

/**
 * Retorna o timestamp da última atividade/mensagem relevante do lead
 */
export function getLastLeadMessageTime(l: Lead): number {
  return getLeadConversationTime(l);
}

/** Calcula uma vez por lead durante a ordenação (o comparador chama o mesmo lead muitas vezes). */
export function memoByLead<T>(fn: (lead: Lead) => T): (lead: Lead) => T {
  const cache = new Map<Lead, T>();
  return lead => {
    let value = cache.get(lead);
    if (value === undefined) { value = fn(lead); cache.set(lead, value); }
    return value;
  };
}

/**
 * Função Universal de Ordenação de Leads para CRM, Funil Kanban, Inbox e Lista
 */
export function sortLeadsByCriteria(
  leads: Lead[],
  sortBy: string = 'waiting_time',
  collaboratorIdSet?: Set<string>
): Lead[] {
  const waitOf = memoByLead(l => getLeadPendingWaitingTime(l, collaboratorIdSet));
  const lastOf = memoByLead(getLastLeadMessageTime);
  return [...leads].sort((a, b) => {
    // 1. Padrão Absoluto: Tempo de Espera (Prioridade Máxima)
    if (sortBy === 'waiting_time' || !sortBy) {
      const waitA = waitOf(a);
      const waitB = waitOf(b);

      const hasPendingA = waitA > 0;
      const hasPendingB = waitB > 0;

      // Leads com mensagem pendente do cliente ficam no topo absoluto (quem espera há mais tempo primeiro)
      if (hasPendingA && hasPendingB) {
        return waitB - waitA;
      }
      if (hasPendingA && !hasPendingB) return -1;
      if (!hasPendingA && hasPendingB) return 1;

      // Leads SEM pendência: ordenados pela mensagem/atividade mais recente
      return lastOf(b) - lastOf(a);
    }

    if (sortBy === 'recent') {
      return new Date(b.createdAt || 0).getTime() - new Date(a.createdAt || 0).getTime();
    }
    if (sortBy === 'oldest') {
      return new Date(a.createdAt || 0).getTime() - new Date(b.createdAt || 0).getTime();
    }
    if (sortBy === 'message_recent') {
      return lastOf(b) - lastOf(a);
    }
    if (sortBy === 'message_oldest') {
      return lastOf(a) - lastOf(b);
    }
    if (sortBy === 'name_asc' || sortBy === 'alphabetical') {
      return (a.name || '').localeCompare(b.name || '');
    }
    if (sortBy === 'name_desc') {
      return (b.name || '').localeCompare(a.name || '');
    }
    if (sortBy === 'highest_value') {
      return (b.dealValue || 0) - (a.dealValue || 0);
    }
    if (sortBy === 'party_date') {
      const timeA = (a.partyDate || a.eventDate) ? new Date((a.partyDate || a.eventDate) + 'T12:00:00').getTime() : 9999999999999;
      const timeB = (b.partyDate || b.eventDate) ? new Date((b.partyDate || b.eventDate) + 'T12:00:00').getTime() : 9999999999999;
      return timeA - timeB;
    }

    // Fallback para mais recente
    return new Date(b.createdAt || 0).getTime() - new Date(a.createdAt || 0).getTime();
  });
}

/**
 * Formata milissegundos em tempo de espera amigável (ex: '8m', '1h 15m', '2d 4h')
 */
export function formatWaitTime(ms: number): string {
  if (ms <= 0) return '';
  const mins = Math.floor(ms / (1000 * 60));
  if (mins < 1) return '< 1m';
  if (mins < 60) return `${mins}m`;
  const hours = Math.floor(mins / 60);
  const remMins = mins % 60;
  if (hours < 24) {
    return remMins > 0 ? `${hours}h ${remMins}m` : `${hours}h`;
  }
  const days = Math.floor(hours / 24);
  const remHours = hours % 24;
  return remHours > 0 ? `${days}d ${remHours}h` : `${days}d`;
}

export interface WaitTimeSla {
  level: 'none' | 'ideal' | 'recent' | 'warning' | 'yellow' | 'orange' | 'critical' | 'red';
  label: string;
  formattedTime: string;
  color: string;
  bg: string;
  border: string;
  cardBg: string;
  cardBorder: string;
}

/**
 * Retorna as propriedades visuais de SLA configuráveis:
 * - Ideal: elapsed <= idealMinutes -> tom azul claro suave (#38BDF8)
 * - Preocupante: idealMinutes < elapsed <= criticalMinutes -> tom amarelo (#F59E0B)
 * - Alarmante: elapsed > criticalMinutes -> tom vermelho (#EF4444)
 */
export function getLeadWaitTimeSla(pendingWaitMs: number, slaConfig?: SystemSlaConfig): WaitTimeSla {
  if (pendingWaitMs <= 0) {
    return {
      level: 'none',
      label: 'Respondido',
      formattedTime: '',
      color: '#64748B',
      bg: 'rgba(100, 116, 139, 0.08)',
      border: 'rgba(100, 116, 139, 0.20)',
      cardBg: 'transparent',
      cardBorder: 'transparent',
    };
  }

  const formattedTime = formatWaitTime(pendingWaitMs);
  const idealMinutes = slaConfig?.idealMinutes ?? 10;
  const criticalMinutes = slaConfig?.criticalMinutes ?? 60;
  const idealMs = idealMinutes * 60 * 1000;
  const criticalMs = criticalMinutes * 60 * 1000;

  // Nível 3: Alarmante (Vermelho > criticalMinutes)
  if (pendingWaitMs > criticalMs) {
    const critLabel = criticalMinutes >= 60 ? `${Math.round(criticalMinutes / 60)}h` : `${criticalMinutes}m`;
    return {
      level: 'critical',
      label: `Alarmante (> ${critLabel})`,
      formattedTime,
      color: '#DC2626',
      bg: 'rgba(239, 68, 68, 0.14)',
      border: 'rgba(239, 68, 68, 0.40)',
      cardBg: 'rgba(239, 68, 68, 0.08)',
      cardBorder: 'rgba(239, 68, 68, 0.55)',
    };
  }

  // Nível 2: Preocupante (Amarelo idealMinutes < tempo <= criticalMinutes)
  if (pendingWaitMs > idealMs) {
    return {
      level: 'warning',
      label: `Preocupante (> ${idealMinutes}m)`,
      formattedTime,
      color: '#D97706',
      bg: 'rgba(245, 158, 11, 0.14)',
      border: 'rgba(245, 158, 11, 0.38)',
      cardBg: 'rgba(245, 158, 11, 0.06)',
      cardBorder: 'rgba(245, 158, 11, 0.45)',
    };
  }

  // Nível 1: Ideal (Azul Claro Suave <= idealMinutes)
  return {
    level: 'ideal',
    label: `Ideal (≤ ${idealMinutes}m)`,
    formattedTime,
    color: '#0284C7',
    bg: 'rgba(56, 189, 248, 0.14)',
    border: 'rgba(56, 189, 248, 0.35)',
    cardBg: 'rgba(56, 189, 248, 0.08)',
    cardBorder: 'rgba(56, 189, 248, 0.35)',
  };
}

export interface LeadResponseMetrics {
  averageResponseTimeMs: number;
  averageResponseTimeMinutes: number;
  responseCount: number;
  lastResponseTimeMs: number;
  lastResponseTimeMinutes: number;
}

/**
 * Calcula os tempos de resposta históricos de um lead,
 * considerando cada resposta do atendente ou encerramento de conversa como resolução de ciclo.
 */
export function calculateLeadResponseMetrics(lead: Lead, collaboratorIdSet?: Set<string>): LeadResponseMetrics {
  const acts = (lead.activities || []).filter(act => {
    const titleLower = (act.title || '').toLowerCase();
    const textLower = (act.text || '').toLowerCase();
    if (
      (act.type as string) === 'view' ||
      titleLower.includes('visualizou') ||
      titleLower.includes('visualizada') ||
      textLower.includes('visualizou esta mensagem') ||
      (act as any).metadata?.isViewAudit === true
    ) {
      return false;
    }
    if (act.type === 'contact') return Boolean(act.text?.trim() || act.mediaUrl || act.mediaType || (act as any).metadata?.isSessionEnd);
    if (act.type === 'creation' && act.text?.trim()) {
      return titleLower.includes('whatsapp') || titleLower.includes('mensagem') || titleLower.includes('recebid');
    }
    return false;
  }).sort((a, b) => new Date(a.timestamp || 0).getTime() - new Date(b.timestamp || 0).getTime());

  if (acts.length < 2) {
    return {
      averageResponseTimeMs: 0,
      averageResponseTimeMinutes: 0,
      responseCount: 0,
      lastResponseTimeMs: 0,
      lastResponseTimeMinutes: 0,
    };
  }

  const responseDurationsMs: number[] = [];
  let pendingClientMsgTime: number | null = null;

  for (const act of acts) {
    const authorId = (act.authorId || '').toLowerCase();
    const authorName = (act.authorName || '').toLowerCase();
    const title = (act.title || '').toLowerCase();
    const metadata = (act as any).metadata;
    const isBot = !isFromClientMessage(act) && (authorId === 'system_bot' || isBotName(authorName) || authorName.includes('sistema'));
    if (isBot) continue;

    const isFromTeam = 
      metadata?.isSessionEnd === true ||
      title.includes('conversa encerrada') ||
      title.includes('atendimento finalizado') ||
      title.includes('sessão encerrada') ||
      title.includes('enviad') ||
      title.includes('outbound') ||
      authorId === 'whatsapp_mobile' ||
      metadata?.fromMe === true ||
      (collaboratorIdSet && act.authorId && collaboratorIdSet.has(act.authorId)) ||
      authorName.includes('equipe') ||
      authorName.includes('comercial') ||
      authorName.includes('gestor') ||
      authorName.includes('atendente') ||
      authorName.includes('closer') ||
      authorName.includes('sdr');

    const msgTime = new Date(act.timestamp || 0).getTime();
    if (!msgTime) continue;

    if (!isFromTeam || isFromClientMessage(act)) {
      if (pendingClientMsgTime === null) {
        pendingClientMsgTime = msgTime;
      }
    } else {
      if (pendingClientMsgTime !== null) {
        const diff = Math.max(0, msgTime - pendingClientMsgTime);
        responseDurationsMs.push(diff);
        pendingClientMsgTime = null;
      }
    }
  }

  if (responseDurationsMs.length === 0) {
    return {
      averageResponseTimeMs: 0,
      averageResponseTimeMinutes: 0,
      responseCount: 0,
      lastResponseTimeMs: 0,
      lastResponseTimeMinutes: 0,
    };
  }

  const sum = responseDurationsMs.reduce((acc, val) => acc + val, 0);
  const avg = Math.round(sum / responseDurationsMs.length);
  const last = responseDurationsMs[responseDurationsMs.length - 1];

  return {
    averageResponseTimeMs: avg,
    averageResponseTimeMinutes: Math.round(avg / 60000),
    responseCount: responseDurationsMs.length,
    lastResponseTimeMs: last,
    lastResponseTimeMinutes: Math.round(last / 60000),
  };
}

/**
 * Calcula o Tempo Médio de Atendimento (TMA) da equipe ou de uma lista de leads.
 */
export function calculateTeamAverageResponseTimeMinutes(leads: Lead[], collaboratorIdSet?: Set<string>): number {
  const allDurations: number[] = [];
  for (const lead of leads) {
    const metrics = calculateLeadResponseMetrics(lead, collaboratorIdSet);
    if (metrics.responseCount > 0) {
      allDurations.push(metrics.averageResponseTimeMs);
    }
  }
  if (allDurations.length === 0) return 0;
  const total = allDurations.reduce((a, b) => a + b, 0);
  return Math.round((total / allDurations.length) / 60000);
}

/** Última mensagem por lead, contrato e telefone: montado uma vez para ordenar sem varrer os leads a cada comparação. */
export function buildFamilyMessageIndex(leadsList: Lead[]) {
  const byId = new Map<string, number>();
  const byContract = new Map<string, number>();
  const byPhone = new Map<string, number>();
  const keep = (map: Map<string, number>, key: string, time: number) => { if (time > (map.get(key) || 0)) map.set(key, time); };
  for (const l of leadsList || []) {
    const time = getLeadConversationTime(l);
    if (time <= 0) continue;
    keep(byId, l.id, time);
    const contractId = (l as any).associated_contract_id;
    if (contractId) keep(byContract, contractId, time);
    const digits = (l.phone || '').replace(/\D/g, '').slice(-8);
    if (digits.length === 8) keep(byPhone, digits, time);
  }
  return { byId, byContract, byPhone };
}

/**
 * Última mensagem trocada com qualquer membro da família do card (titular e contatos vinculados).
 * Sem nenhuma mensagem, usa a data de entrada no funil ou de criação.
 */
export function getClientFamilyLatestMessageTime(client: Client, index: ReturnType<typeof buildFamilyMessageIndex>): number {
  let latestTime = Math.max(
    index.byId.get(client.id) || 0,
    index.byContract.get(client.id) || 0,
    (client.commercialLeadId && index.byId.get(client.commercialLeadId)) || 0,
  );
  const phones = [client.payerPhone, ...(Array.isArray(client.contacts) ? client.contacts.map(c => c?.phone) : [])];
  for (const phone of phones) {
    const digits = (phone || '').replace(/\D/g, '').slice(-8);
    if (digits.length === 8) latestTime = Math.max(latestTime, index.byPhone.get(digits) || 0);
  }
  if (latestTime === 0) {
    const fallbackDate = client.funnelEnteredAt || client.contractDate || client.createdAt;
    const t = fallbackDate ? new Date(fallbackDate).getTime() : NaN;
    if (Number.isFinite(t)) latestTime = t;
  }
  return latestTime;
}


