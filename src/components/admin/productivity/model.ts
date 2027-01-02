// Contas do dia de uma pessoa: o que foi trabalho, onde houve parada e o que aconteceu em cada horário.
import { isSentMessage } from '../../../utils/sentMessage';
import type { ActionRow, CallEvent, Segment } from '../../../services/productivityService';

/** Tolerância sem ação: até 5 min é "online sem ação"; o que passar disso, com o sistema aberto, é inatividade. */
export const WAIT_MAX_MS = 5 * 60_000;
/** Falhas curtas no registro (troca de aba, recarga) não viram offline. */
const BLIP_MS = 2 * 60_000;
/** Dias antigos (sem registro de tela aberta): intervalo sem nada até aqui é online não produtivo; acima, offline. */
export const GAP_MAX_MS = 15 * 60_000;
/** Último dia calculado pelos horários; depois dele o sistema grava quando está aberto. Igual à migração 20270201160000. */
const DEDUCED_UNTIL = '2026-12-27';
export interface Span { from: number; to: number }

export const VIEW_LABELS: Record<string, string> = {
  home: 'Início', agenda: 'Agenda', tasks: 'Tarefas', 'team-calendar': 'Agenda da equipe', dashboard: 'Dashboard', crm: 'Funil comercial', contacts: 'Contatos', leads: 'Lista de leads',
  contracts: 'Contratos', followups: 'Follow-ups', whatsapp: 'Conversas (WhatsApp)', 'quick-messages': 'Mensagens rápidas', 'post-sale-crm': 'Funil de pós-venda', 'post-sale-clients': 'Clientes',
  'vip-journey': 'Jornada VIP', 'post-sale-appointments': 'Compromissos do pós-venda', 'post-sale-visits-tastings': 'Visitas e degustações', partners: 'Parceiros', catalog: 'Produtos e Serviços', 'post-sale-catalog': 'Produtos e Serviços (pós-venda)', 'venue-events': 'Agenda de eventos',
  team: 'Time', sources: 'Origens', mql: 'Qualificação', debutantes: 'Debutantes', 'venue-goals': 'Metas', 'my-goals': 'Minhas metas', 'tv-mode': 'Modo TV', surveys: 'Pesquisas',
  finance: 'Financeiro', 'finance-approval': 'Aprovação financeira', 'finance-calendar': 'Calendário financeiro', settings: 'Configurações', 'system-settings': 'Configurações do sistema',
  notifications: 'Notificações', assistente: 'Fiore', opentask: 'OpenTask', 'marketing-ads': 'Anúncios', sites: 'Site e páginas', 'master-dashboard': 'Dashboard da gerência', diretoria: 'Aplicativos', produtividade: 'Produtividade',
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
  estimated: boolean; // dia sem registro de tela aberta: entrada, saída e totais reais; blocos estimados pelas ações
  waitTotal: number; idleTotal: number;
  start: number | null; end: number | null;
  online: number; productive: number;
  lastWork: number | null;
  work: Span[];    // produtivo
  waiting: Span[]; // online sem ação: os primeiros 5 min de cada pausa
  idle: Span[];    // inativo: sistema aberto e nada feito além dos 5 min
  offline: Span[]; // sistema fechado (nos dias antigos: sem informação)
  offlineTotal: number;
  messages: number; leads: number; attended: number; // attended: leads que receberam mensagem (mesma conta do dashboard)
}

export interface DayUsage { firstSeen?: number | null; lastSeen?: number | null; onlineSeconds?: number; productiveSeconds: number }

/** Online é o sistema aberto; fechado é offline. `keepLead` limita as ações ao negócio escolhido; o tempo é da pessoa e conta inteiro. */
export function buildPersonDay(segments: Segment[], allActions: ActionRow[], allCalls: CallEvent[], usage?: DayUsage, keepLead?: (leadId: string) => boolean, day?: string): PersonDay {
  // "visualizada" pode ser registrada sozinha quando chega mensagem com a conversa aberta: não vale como trabalho
  const actions = allActions.filter(a => !(a.type === 'contact' && a.title === 'Mensagem Visualizada'));
  const hasTimeline = segments.length > 0;
  const window = usage?.firstSeen && usage.lastSeen ? { from: usage.firstSeen, to: usage.lastSeen } : null;
  const callSpans = allCalls.map(c => ({ from: c.from, to: c.to }));
  // ligação conta como trabalho mesmo sem mouse ou teclado; cada ação marca ao menos um minuto
  const work = union([...segments.filter(s => s.productive), ...callSpans, ...actions.map(a => ({ from: a.at - 30_000, to: a.at + 30_000 }))]);
  const all = [...segments, ...callSpans, ...actions.map(a => ({ from: a.at, to: a.at })), ...(window ? [window] : [])];
  const estimated = day ? day <= DEDUCED_UNTIL && all.length > 0 : false;
  const start = all.length ? Math.min(...all.map(s => s.from)) : null;
  const end = all.length ? Math.max(...all.map(s => s.to)) : null;
  // quando o sistema estava aberto: os intervalos gravados (ou, nos dias antigos, o que as ações permitem afirmar)
  const open: Span[] = [];
  // nos dias antigos, todo horário registrado é prova de presença (entrada e saída inclusive)
  const marks = estimated && window ? [window.from, window.to].map(at => ({ from: at, to: at + 1 })) : [];
  union([...segments, ...work, ...marks]).forEach(x => {
    const last = open[open.length - 1];
    if (last && x.from - last.to <= (estimated ? GAP_MAX_MS : BLIP_MS)) last.to = Math.max(last.to, x.to);
    else open.push({ ...x });
  });
  const waiting: Span[] = [];
  const idle: Span[] = [];
  const offline: Span[] = [];
  if ((hasTimeline || estimated) && start !== null && end !== null) {
    let closedSince = start;
    [...open, { from: end, to: end }].forEach(o => {
      if (o.from - closedSince > 1000) offline.push({ from: closedSince, to: o.from });
      closedSince = Math.max(closedSince, o.to);
      let cursor = o.from;
      [...work.filter(w => w.to > o.from && w.from < o.to), { from: o.to, to: o.to }].forEach(x => {
        if (x.from - cursor > 1000) {
          waiting.push({ from: cursor, to: Math.min(x.from, cursor + WAIT_MAX_MS) });
          if (x.from - cursor > WAIT_MAX_MS) idle.push({ from: cursor + WAIT_MAX_MS, to: x.from });
        }
        cursor = Math.max(cursor, x.to);
      });
    });
  }
  // dia antigo: o produtivo é o medido na época (quando existe) e o online sai dos horários
  const productive = estimated && usage?.productiveSeconds ? usage.productiveSeconds * 1000 : total(work);
  // o contador guardado (mesmo número do dashboard) inclui uso sem ação registrada, como leitura e navegação
  const online = estimated ? Math.max(total(open), productive, (usage?.onlineSeconds || 0) * 1000) : total(open);
  const span = start !== null && end !== null ? end - start : 0;
  const shown = keepLead ? actions.filter(x => keepLead(x.leadId)) : actions;
  const calls = keepLead ? allCalls.filter(c => keepLead(c.leadId)) : allCalls;
  return {
    segments, actions: shown, calls, hasTimeline, estimated, start, end, idle: estimated ? [] : idle, waiting: estimated ? [...waiting, ...idle] : waiting, work, offline,
    lastWork: work.length ? work[work.length - 1].to : null,
    online, productive,
    // no dia antigo não há como separar espera de inatividade: tudo que não foi produtivo é "sem ação"
    waitTotal: estimated ? online - productive : total(waiting), idleTotal: estimated ? 0 : total(idle),
    offlineTotal: Math.max(0, span - online),
    messages: shown.filter(a => isSentMessage(a.type, a.title)).length,
    attended: new Set(shown.filter(a => isSentMessage(a.type, a.title)).map(a => a.leadId).filter(Boolean)).size,
    leads: new Set([...shown.map(a => a.leadId), ...calls.map(c => c.leadId), ...segments.filter(s => (s.entityType === 'lead' || s.entityType === 'client') && (!keepLead || keepLead(s.entityId))).map(s => s.entityId)].filter(Boolean)).size,
  };
}
