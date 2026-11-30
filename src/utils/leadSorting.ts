import type { Lead, Client, SystemSlaConfig } from '../types/admin';
import { leadService } from '../services/leadService';

/**
 * Utilitário Centralizado de Ordenação e Cálculo de Tempo de Espera de Leads
 */

/**
 * Hora REAL da última mensagem de chat da conversa (ms). Fonte única para a hora exibida na lista, a ordenação e o SLA.
 * Ordem: `lastMessageAt` persistido (gravado com a hora da própria mensagem) > maior timestamp das mensagens carregadas.
 * NUNCA usa updatedAt / createdAt / lastInteractionAt: eles mudam com edição, etapa, tarefa ou processamento e davam
 * a falsa impressão de conversa de hoje quando a mensagem era de dias atrás. Retorna 0 se não houver mensagem.
 */
export function getLeadConversationTime(lead: Lead): number {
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
export function getLeadPendingWaitingTime(lead: Lead, collaboratorIdSet?: Set<string>): number {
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

  if (isFromTeam) {
    return -1;
  }

  // 2. Verificação se foi automação / bot da plataforma:
  const isBot = 
    authorId === 'system_bot' ||
    authorName.includes('bot') ||
    authorName.includes('robô') ||
    authorName.includes('roleta') ||
    authorName.includes('automação') ||
    authorName.includes('sistema');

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
 * Retorna o timestamp da última atividade/mensagem relevante do lead
 */
export function getLastLeadMessageTime(l: Lead): number {
  return getLeadConversationTime(l);
}

/**
 * Função Universal de Ordenação de Leads para CRM, Funil Kanban, Inbox e Lista
 */
export function sortLeadsByCriteria(
  leads: Lead[],
  sortBy: string = 'waiting_time',
  collaboratorIdSet?: Set<string>
): Lead[] {
  return [...leads].sort((a, b) => {
    // 1. Padrão Absoluto: Tempo de Espera (Prioridade Máxima)
    if (sortBy === 'waiting_time' || !sortBy) {
      const waitA = getLeadPendingWaitingTime(a, collaboratorIdSet);
      const waitB = getLeadPendingWaitingTime(b, collaboratorIdSet);

      const hasPendingA = waitA > 0;
      const hasPendingB = waitB > 0;

      // Leads com mensagem pendente do cliente ficam no topo absoluto (quem espera há mais tempo primeiro)
      if (hasPendingA && hasPendingB) {
        return waitB - waitA;
      }
      if (hasPendingA && !hasPendingB) return -1;
      if (!hasPendingA && hasPendingB) return 1;

      // Leads SEM pendência: ordenados pela mensagem/atividade mais recente
      return getLastLeadMessageTime(b) - getLastLeadMessageTime(a);
    }

    if (sortBy === 'recent') {
      return new Date(b.createdAt || 0).getTime() - new Date(a.createdAt || 0).getTime();
    }
    if (sortBy === 'oldest') {
      return new Date(a.createdAt || 0).getTime() - new Date(b.createdAt || 0).getTime();
    }
    if (sortBy === 'message_recent') {
      return getLastLeadMessageTime(b) - getLastLeadMessageTime(a);
    }
    if (sortBy === 'message_oldest') {
      return getLastLeadMessageTime(a) - getLastLeadMessageTime(b);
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
    const isBot = authorId === 'system_bot' || authorName.includes('bot') || authorName.includes('robô') || authorName.includes('sistema');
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

    if (!isFromTeam) {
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

/**
 * Retorna o timestamp da mensagem mais recente trocada com QUALQUER membro da família do contrato de Pós-Venda:
 * Se o card possuir 3 WhatsApps (Mãe, Pai e Filha), busca as conversas de todos eles e elege a mensagem mais recente.
 * Caso nenhum membro tenha trocado mensagem ainda, utiliza como fallback a data de entrada no funil ou criação.
 */
export function getClientFamilyLatestMessageTime(client: Client, leadsList: Lead[]): number {
  let latestTime = 0;

  // 1. Coleta todos os telefones de contato da família vinculados ao card
  const phones: string[] = [];
  if (client.payerPhone) phones.push(client.payerPhone);
  if (Array.isArray(client.contacts)) {
    client.contacts.forEach(c => {
      if (c && c.phone) phones.push(c.phone);
    });
  }

  // 2. Normaliza os 8 últimos dígitos para busca rápida
  const digitSets = phones
    .map(p => (p || '').replace(/\D/g, '').slice(-8))
    .filter(d => d.length === 8);

  // 3. Ids conhecidos associados ao cliente
  const directLeadIds = new Set<string>();
  if (client.id) directLeadIds.add(client.id);
  if (client.commercialLeadId) directLeadIds.add(client.commercialLeadId);

  // 4. Varre os leads para encontrar todos os que pertencem a esta família
  for (const l of (leadsList || [])) {
    let matches = false;
    if (directLeadIds.has(l.id)) {
      matches = true;
    } else if ((l as any).associated_contract_id === client.id) {
      matches = true;
    } else if (l.phone) {
      const lDigits = l.phone.replace(/\D/g, '').slice(-8);
      if (lDigits.length === 8 && digitSets.includes(lDigits)) {
        matches = true;
      }
    }

    if (matches) {
      const msgTime = getLeadConversationTime(l);
      if (msgTime > latestTime) {
        latestTime = msgTime;
      }
    }
  }

  // Fallback: se nenhum membro trocou mensagem ainda, usa a data de entrada no funil ou criação
  if (latestTime === 0) {
    const fallbackDate = client.funnelEnteredAt || client.contractDate || client.createdAt;
    if (fallbackDate) {
      const t = new Date(fallbackDate).getTime();
      if (Number.isFinite(t)) latestTime = t;
    }
  }

  return latestTime;
}


