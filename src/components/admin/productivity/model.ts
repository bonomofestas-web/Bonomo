// Contas do dia de uma pessoa: o que foi trabalho, onde houve parada e o que aconteceu em cada horário.
import type { ActionRow, CallEvent, Segment } from '../../../services/productivityService';

/** Tolerância sem ação: até 5 min é "online sem ação"; o que passar disso é inatividade, até a pessoa voltar. */
export const WAIT_MAX_MS = 5 * 60_000;
export interface Span { from: number; to: number }

export const VIEW_LABELS: Record<string, string> = {
  home: 'Início', agenda: 'Agenda', tasks: 'Tarefas', 'team-calendar': 'Agenda da equipe', dashboard: 'Dashboard', crm: 'Funil comercial', contacts: 'Contatos', leads: 'Lista de leads',
  contracts: 'Contratos', followups: 'Follow-ups', whatsapp: 'Conversas (WhatsApp)', 'quick-messages': 'Mensagens rápidas', 'post-sale-crm': 'Funil de pós-venda', 'post-sale-clients': 'Clientes',
  'vip-journey': 'Jornada VIP', 'post-sale-appointments': 'Compromissos do pós-venda', 'post-sale-visits-tastings': 'Visitas e degustações', partners: 'Parceiros', 'venue-events': 'Agenda de eventos',
  team: 'Time', sources: 'Origens', mql: 'Qualificação', debutantes: 'Debutantes', 'venue-goals': 'Metas', 'my-goals': 'Minhas metas', 'tv-mode': 'Modo TV', surveys: 'Pesquisas',
  finance: 'Financeiro', 'finance-approval': 'Aprovação financeira', 'finance-calendar': 'Calendário financeiro', settings: 'Configurações', 'system-settings': 'Configurações do sistema',
  notifications: 'Notificações', assistente: 'Fiore', opentask: 'OpenTask', 'marketing-ads': 'Anúncios', 'master-dashboard': 'Dashboard da gerência', diretoria: 'Aplicativos', produtividade: 'Produtividade',
};
export const viewLabel = (v: string) => VIEW_LABELS[v] || v || 'Sistema';

export const union = (spans: Span[]): Span[] => {
  const out: Span[] = [];
  [...spans].filter(s => s.to > s.from).sort((a, b) => a.from - b.from).forEach(s => {
    const last = out[out.length - 1];
    if (last && s.from <= last.to + 1000) last.to = Math.max(last.to, s.to);
    else out.push({ ...s });
  });
  return out;
};
export const total = (spans: Span[]) => spans.reduce((a, s) => a + s.to - s.from, 0);

/** Tempo produtivo por tela sem repetir o período quando há dois aparelhos ao mesmo tempo. */
export function productiveByView(segments: Segment[]): Map<string, number> {
  const out = new Map<string, number>();
  let covered = 0;
  segments.filter(s => s.productive).sort((a, b) => a.from - b.from).forEach(s => {
    const fresh = s.to - Math.max(s.from, covered);
    if (fresh > 0) out.set(s.view, (out.get(s.view) || 0) + fresh);
    covered = Math.max(covered, s.to);
  });
  return out;
}

export interface PersonDay {
  segments: Segment[]; actions: ActionRow[]; calls: CallEvent[];
  hasTimeline: boolean;
  estimated: boolean; // dia sem linha do tempo gravada: entrada, saída e totais reais, posição dos blocos pelas ações
  waitTotal: number; idleTotal: number;
  start: number | null; end: number | null;
  online: number; productive: number;
  lastWork: number | null;
  work: Span[];    // produtivo
  waiting: Span[]; // online sem ação: os primeiros 5 min de cada pausa
  idle: Span[];    // inativo: o que passou dos 5 min
  messages: number; leads: number;
}

export interface DayUsage { firstSeen?: number | null; lastSeen?: number | null; productiveSeconds: number }

/** Online é da entrada à saída. `keepLead` limita as ações ao negócio escolhido; o tempo é da pessoa e conta inteiro. */
export function buildPersonDay(segments: Segment[], allActions: ActionRow[], allCalls: CallEvent[], usage?: DayUsage, keepLead?: (leadId: string) => boolean): PersonDay {
  // "visualizada" pode ser registrada sozinha quando chega mensagem com a conversa aberta: não vale como trabalho
  const actions = allActions.filter(a => !(a.type === 'contact' && a.title === 'Mensagem Visualizada'));
  const hasTimeline = segments.length > 0;
  const window = usage?.firstSeen && usage.lastSeen ? { from: usage.firstSeen, to: usage.lastSeen } : null;
  const estimated = !hasTimeline && Boolean(window);
  const callSpans = allCalls.map(c => ({ from: c.from, to: c.to }));
  // ligação conta como trabalho mesmo sem mouse ou teclado; cada ação marca ao menos um minuto
  const work = union([...segments.filter(s => s.productive), ...callSpans, ...actions.map(a => ({ from: a.at - 30_000, to: a.at + 30_000 }))]);
  const all = [...segments, ...callSpans, ...actions.map(a => ({ from: a.at, to: a.at })), ...(window ? [window] : [])];
  const start = all.length ? Math.min(...all.map(s => s.from)) : null;
  const end = all.length ? Math.max(...all.map(s => s.to)) : null;
  const waiting: Span[] = [];
  const idle: Span[] = [];
  if ((hasTimeline || estimated) && start !== null && end !== null) {
    let cursor = start;
    [...work, { from: end, to: end }].forEach(x => {
      if (x.from - cursor > 1000) {
        waiting.push({ from: cursor, to: Math.min(x.from, cursor + WAIT_MAX_MS) });
        if (x.from - cursor > WAIT_MAX_MS) idle.push({ from: cursor + WAIT_MAX_MS, to: x.from });
      }
      cursor = Math.max(cursor, x.to);
    });
  }
  const online = start !== null && end !== null ? end - start : 0;
  const productive = estimated ? Math.min(online, (usage?.productiveSeconds || 0) * 1000) : total(work);
  const shown = keepLead ? actions.filter(x => keepLead(x.leadId)) : actions;
  const calls = keepLead ? allCalls.filter(c => keepLead(c.leadId)) : allCalls;
  return {
    segments, actions: shown, calls, hasTimeline, estimated, start, end, idle, waiting, work,
    lastWork: work.length ? work[work.length - 1].to : null,
    online, productive,
    // no dia estimado só existem os dois totais reais: produtivo e o restante, que é inatividade
    waitTotal: estimated ? 0 : total(waiting), idleTotal: estimated ? online - productive : total(idle),
    messages: shown.filter(a => a.type === 'contact' && /enviad/i.test(a.title)).length,
    leads: new Set([...shown.map(a => a.leadId), ...calls.map(c => c.leadId), ...segments.filter(s => (s.entityType === 'lead' || s.entityType === 'client') && (!keepLead || keepLead(s.entityId))).map(s => s.entityId)].filter(Boolean)).size,
  };
}
