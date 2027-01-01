import { rankSdrs } from '../utils/sdrScore';
import { knownLossReasons, lossReasonKey } from '../utils/lossReasons';
import { buildSales, type Sale } from '../utils/sales';
import { fetchAllRows } from '../utils/fetchAllRows';
import { isSupabaseConfigured, supabase } from '../lib/supabase';
import { buildCommercialEvents, commitmentType, type CommercialEvent, type EventRow } from '../utils/commercialEvents';
import { useEffect, useMemo, useRef, useState, useDeferredValue } from 'react';
import { median, lastConversationAt, responseTimeService, summarizeResponsePairs, type ResponsePair } from '../services/responseTimeService';
import { agentIdsService } from '../services/agentIdsService';
import { appointmentCredit } from '../utils/supportCredit';
import { useSupportCredit } from './useSupportCredit';
import { jobRoleService } from '../services/jobRoleService';
import { useJobRoleCatalog } from './useJobRoleCatalog';
import { jobRoleLabels } from '../utils/collaboratorAssets';
import type { CustomJobRole } from '../utils/jobRoles';
import { useAdminState } from '../context/AdminStateContext';
import { goalsService, type VenueBaseline, type VenueGoalRecord } from '../services/goalsService';
import { usageService, USAGE_ONLINE_FROM, USAGE_PRODUCTIVE_FROM } from '../services/usageService';
import { isDemoMode } from '../demo/demoMode';
import { leadService } from '../services/leadService';
import { metricsService } from '../services/metricsService';
import { MQL_QUALIFIED_MIN } from '../utils/mqlScore';
import { buildJourneyCohort, commitmentDone, hasMql, isDisqualified, pctOf, wasAttended, wasScheduled } from '../utils/leadJourney';
import {
  goalPlanService, overlapDays, periodDays, toISO,
  type CollaboratorGoal, type GoalPeriod,
} from '../services/goalPlanService';
import { useGoalRollover } from './useGoalRollover';
import { getCommercialRolesInVenue, isCommercialCollaborator } from '../utils/funnelResponsibility';
import {
  bucketCount, bucketIndex, bucketLabel, inRange as baseInRange, pctDelta, pickGranularity, rangeDays, resolvePeriod,
  type DateRange, type PeriodSelection, type ResolvedPeriod,
} from '../utils/dashboardPeriod';
import type { Client, CollaboratorGoals, CommercialFunnel, Lead } from '../types/admin';
import type { DrillFn, DrillItem, DrillResult } from '../utils/dashboardDrill';
import { bySegment } from '../utils/segment';

/* ───────────── Tipos de saida ───────────── */

export interface WindowKpis {
  leadsCreated: number;
  closings: number;
  revenue: number;
  visits: number;     // Visitas comerciais realizadas
  tastings: number;   // Degustacoes realizadas
  booked: number;     // Visitas e degustacoes marcadas no periodo
  appointments: number;
  conversionRate: number;      // % de leads criados na janela que viraram contrato
  avgResponseMinutes: number | null;
}

export interface Delta {
  current: number;
  previous: number;
  pct: number | null; // null = sem base de comparacao
}

export interface EvolutionPoint {
  label: string;
  closings: number;
  closingsPrev: number;
  revenue: number;
  revenuePrev: number;
  visits: number;
  visitsPrev: number;
  tastings: number;
  tastingsPrev: number;
}

export interface FunnelStep {
  id: string;
  name: string;
  count: number;
  passRate: number | null; // % vindo da etapa anterior
}

export interface SourceRank { source: string; closings: number; revenue: number }

export interface CloserRank {
  id: string;
  name: string;
  revenue: number;
  closings: number;
  revenuePrev: number;
  closingsPrev: number;
  topSdrName: string | null;
  topSdrCount: number;
  avatarUrl?: string;
  isAgent?: boolean;
}

export interface SdrRank {
  id: string;
  name: string;
  visits: number;
  tastings: number;
  appointments: number;
  appointmentsPrev: number;
  booked: number;             // marcados no periodo (data em que marcou)
  bookedPrev: number;
  closingParticipations: number;
  isAgent?: boolean;          // agente de IA competindo com os humanos
  avatarUrl?: string;
  qualified: number;          // leads criados na janela dentro da base de qualificacao
  scheduledLeads: number;     // desses, quantos foram agendados
  attendedFinished: number;   // agendamentos finalizados (realizados, faltas, cancelados) na janela
  attendedDone: number;       // agendamentos realizados na janela
  qualToSchedRate: number | null;   // % qualificado -> agendado
  schedToAttendRate: number | null; // % agendado -> compareceu
  closingRate: number | null;       // % qualificado -> fechou (participacao em fechamento)
  score: number | null;       // nota 0-100 (null = sem dados suficientes)
  ranked: boolean;            // false = volume abaixo do minimo para disputar posicao
}

/** Esteira do lead (coorte: leads criados na janela). */
export interface LeadJourney {
  captured: Delta;
  mqlInUse: boolean;        // ha ao menos um lead com MQL respondido na coorte
  qualified: number;        // mqlScore >= MQL_QUALIFIED_MIN
  disqualified: number;     // mqlScore < MQL_QUALIFIED_MIN
  withoutMql: number;       // sem MQL respondido
  notDisqualified: number;  // captados - desqualificados
  scheduled: number;
  attended: number;
  won: number;
  lost: number;
  open: number;
  qualToSchedRate: number | null;
  schedToAttendRate: number | null;
  attendToWonRate: number | null;
  winRate: number | null;   // ganhos / captados
  lossRate: number | null;  // perdidos / captados
  dropoff: { stage: string; count: number }[]; // etapa em que os perdidos desistiram
}

export { MQL_QUALIFIED_MIN };

export { SDR_SCORE_WEIGHTS, SDR_SMOOTHING_K } from '../utils/sdrScore';

export interface CollaboratorRow {
  id: string;
  name: string;
  role: string;
  avatarUrl?: string;
  avgResponseMinutes: number | null; // 1a resposta (so comercial)
  avgReplyMinutes: number | null;    // media de qualquer mensagem respondida (so comercial)
  deliveries: number; // fechamentos (closer) ou agendamentos (sdr)
  deliveriesLabel: string;
  goals?: CollaboratorGoals;
  goalPct: number | null;
  responseTarget: number | null; // meta individual, ou do negócio como fallback
  activeMinutes: number | null;  // soma (ultima - primeira atividade) por dia
  activeDays: number;
  productiveMinutes: number | null;
  /** Médias do período: tempo produtivo por dia medido e % do online que foi produtivo (só dias com as duas medidas). */
  productivePerDay: number | null;
  productiveShare: number | null;
  messages: number;      // mensagens enviadas na janela
  conversations: number; // conversas distintas atendidas na janela
  deliveriesPrev: number;
  avgResponsePrev: number | null;
  goalDetail: string | null; // ex.: "R$ 12.000 de R$ 30.000"
  isAgent?: boolean;     // agente de IA: aparece junto com a equipe
  isSdr: boolean;
  isCloser: boolean;
  cargo: string;         // cargo(s) do cadastro
  isManager: boolean;
  stats: PersonStats;
}

/** Numeros de uma pessoa no periodo (aba Equipe). */
export interface PersonStats {
  booked: number; bookedLeads: number;          // SDR: agendamentos marcados no periodo
  attended: number; noShow: number; rebooked: number; // SDR: compromissos do periodo (rebooked = faltas remarcadas)
  closerAttended: number; closerSold: number;   // Closer: leads que compareceram e quantos deles compraram
  sales: number; revenue: number;
  lostToAgent: number;                          // SDR: leads que o agente assumiu por demora
}

export interface ApptOutcome { total: number; done: number; noShow: number; pending: number }

export interface DeepKpis {
  leads: Delta;
  avgTicket: Delta;
  salesCycleDays: { current: number | null; previous: number | null; pct: number | null };
  showRate: { current: number | null; previous: number | null; pct: number | null; sample: number };
  lossRate: Delta;
}

export interface PipelineSnapshot {
  openLeads: number;
  openValue: number;
  stalledLeads: number; // abertos sem interacao ha mais de 7 dias
  stalledValue: number;
}

export interface LossReasonRow { reason: string; count: number }

export interface SourceEfficiency { source: string; leads: number; closed: number; conversion: number; revenue: number }

export interface VenueRow {
  id: string;
  name: string;
  leads: number;
  closings: number;
  revenue: number;
  revenuePrev: number;
  conversion: number;
  avgTicket: number;
}

export interface DashboardFilters {
  sellerId?: string; source?: string; funnelId?: string;
  /** Liga as buscas que só Equipe e Comparativo mostram. */
  teamData?: boolean;
}

/** Visitas e degustacoes: marcadas, agendadas, realizadas, faltas, canceladas e remarcadas (periodo e dia de hoje). */
export interface ApptStats {
  booked: Delta;      // marcadas no periodo (quando foram marcadas)
  scheduled: Delta;   // compromissos com data no periodo, sem os cancelados e remarcados
  done: Delta;
  noShow: Delta;
  canceled: Delta;
  resched: Delta;
  noShowRate: { current: number | null; previous: number | null; pct: number | null }; // faltas / finalizados
  today: { scheduled: number; done: number; noShow: number; pending: number; canceled: number; resched: number };
  /** Periodo atual dividido: o que ficou no periodo, o que foi para depois e quem veio depois de remarcar */
  split: { bookedHere: number; bookedLater: number; movedHere: number; movedLater: number; movedNoDate: number; movedAttended: number; doneAfterResched: number; noShowAfterResched: number };
}
export type ApptKind = 'all' | 'tasting' | 'visit';

/** Recuperacao: lead parado ha mais de 72 h que voltou a conversar. */
export interface RecoveryData {
  total: number;          // retornos no periodo
  leads: number;          // leads distintos recuperados
  byTeam: number;         // com alguem (pessoa ou agente) que mandou mensagem nas 24 h antes
  alone: number;          // voltaram sem mensagem nossa recente
  advanced: number;       // andaram no funil depois de voltar
  scheduled: number;      // agendaram depois de voltar
  won: number;            // fecharam
  lost: number;           // foram para perdido (um nao tambem e resposta)
  open: number;           // ainda em aberto
  ranking: { id: string; name: string; isAgent: boolean; avatarUrl?: string; recoveries: number; scheduled: number; won: number; lost: number }[];
}

/** Agente de IA tratado como colaborador: o que fez e o que apoiou. */
export interface AgentRow {
  id: string; name: string; avatarUrl?: string;
  messages: number;     // mensagens enviadas no periodo
  leadsTalked: number;  // leads com quem conversou
  booked: number;       // agendamentos que ele marcou
  bookedDone: number;   // desses, quantos aconteceram
  participated: number; // leads em que atuou no periodo, em qualquer ponto da conversa
  sales: number;        // vendas do periodo em leads que ele atendeu
  revenue: number;      // valor dessas vendas
  apptsTotal: number;   // todos os agendamentos marcados no periodo
  all: ApptOutcome;     // participacao geral: os dele + os que ajudou
  own: ApptOutcome;     // marcados pelo agente: sao dele
  part: ApptOutcome;    // credito de outra pessoa, com mensagem do agente antes da marcacao
  firstMinutes: number | null; // tempo tipico da 1a resposta
  replyMinutes: number | null; // tempo tipico das demais respostas
  salesTotal: number;   // todas as vendas do periodo
}

/** Tempo entre a entrada do lead e o fechamento, para as vendas do periodo. */
export interface CloseTimes {
  n: number; median: number | null; mean: number | null; fastest: number | null; slowest: number | null;
  bands: { id: string; label: string; count: number }[];
  byCloser: { id: string; name: string; n: number; median: number }[];
  bySource: { label: string; n: number; median: number }[];
  scopedLeadIds: string[];
}

/** O que aconteceu no periodo, separado pela origem do lead (criado no periodo x criado antes). */
export interface OriginSplit {
  rows: { id: string; label: string; fromPeriod: number; fromBefore: number; noLead: number; money?: boolean; moneyPeriod?: number; moneyBefore?: number }[];
  base: { total: number; byMonth: { label: string; count: number }[] };
}

type UsageTotals = { seconds: number; productive: number; onDays: number; prDays: number; days: { day: string; online: number | null; productive: number | null }[] };
type CompareEvent = ReturnType<typeof buildCommercialEvents>[number];

export interface CommercialDashboardData {
  loading: boolean;
  loadingCredit: boolean;
  /** Tempo online, participação dos avatares e leads assumidos (Equipe e Comparativo) ainda chegando. */
  loadingTeam: boolean;
  appts: Record<ApptKind, ApptStats>;
  originSplit: OriginSplit;
  recovery: RecoveryData;
  agents: AgentRow[];
  /** Agendamentos marcados e vendas do período, para o comparativo medir participação. */
  compare: {
    bookings: { event: CompareEvent; leadId: string; bookedById: string; creditId: string; createdAt: number; withAi: boolean }[];
    canceled: { event: CompareEvent; creditId: string }[];
    rebooked: { event: CompareEvent; creditId: string }[];
    newLeads: { lead: Lead; sdrId: string; closerId: string; botId: string }[];
    sales: Sale[];
    responses: ResponsePair[];
    leadsTalked: Record<string, string[]>;
    leadById: (id: string) => Lead | undefined;
    lostToAgent: Record<string, Lead[]>;
    recoveries: { leadId: string; byId: string; at: string; scheduled: boolean; won: boolean }[];
    until: number;
    usageDays: Record<string, UsageTotals['days']>;
  };
  closeTimes: CloseTimes;
  /** Lista de itens que formou cada número (chave -> detalhe). */
  drill: DrillFn;
  /** Metas do periodo ativo, proporcionais a janela (null = sem meta). */
  targets: { closings: number | null; appointments: number | null; schedulingRate: number | null; attendanceRate: number | null; closingRate: number | null };
  responseTruncated: boolean; // leitura de conversas atingiu o limite: tempos de resposta podem estar incompletos
  closedWithoutDate: number; // contratos do periodo sem data de fechamento (usam a ultima edicao)
  baselineMissing: boolean;  // comparando com "Base do negócio", mas nenhuma casa do escopo tem base cadastrada
  presenceTruncated: boolean;
  /** Primeiro dia com tempo online medido (antes disso e indefinido). */
  usageStartDay: string | null;
  /** Tempo de uso: o que é indefinido no período (dias antes da medição confiável). */
  usageWindow: { onlineFrom: string; productiveFrom: string; onlineUndefined: boolean; productiveUndefined: boolean; onlinePartial: boolean; productivePartial: boolean };
  deep: DeepKpis;
  journey: LeadJourney;
  pipeline: PipelineSnapshot;
  lossReasons: LossReasonRow[];
  lostCount: number;
  heatmap: number[][]; // [diaDaSemana 0=dom..6=sab][faixa 0..3] leads criados
  sourceEfficiency: SourceEfficiency[];
  venueRows: VenueRow[];
  loadingPresence: boolean;
  loadingResponses: boolean;
  resolved: ResolvedPeriod;
  granularity: 'day' | 'week' | 'month';
  kpis: {
    closings: Delta;
    appointments: Delta;
    visits: Delta;
    tastings: Delta;
    /** Visitas e degustacoes MARCADAS no periodo (data em que foram agendadas, nao a do compromisso). */
    booked: Delta;
    conversion: Delta;
    response: { current: number | null; previous: number | null; pct: number | null; target: number | null };
    /** Tempo medio de resposta a QUALQUER mensagem (so comercial; "Conversa Encerrada" conta como respondida). */
    avgResponse: { current: number | null; previous: number | null; pct: number | null; target: number | null };
    revenue: Delta;
  };
  pacing: { revenue: number; target: number; expected: number; pct: number | null; expectedPct: number };
  /** Entrada no periodo: o que entrou em caixa (entradas/sinais pagos, liquido) e o contratado dos fechamentos do periodo */
  entry: { cash: Delta; contracted: Delta; hasCashData: boolean };
  funnel: FunnelStep[];
  evolution: EvolutionPoint[];
  sources: SourceRank[];
  closers: CloserRank[];
  sdrs: SdrRank[];
  collaborators: CollaboratorRow[];
  hasData: boolean;
  /** Dados já escopados, para os blocos da tela principal (utils/dashboardToday). */
  base: DashboardBase;
}

export interface DashboardBase {
  venueIds: string[];
  leads: Lead[];
  events: CommercialEvent[];
  sales: Sale[];
  commercialFunnelIds: Set<string>;
  isClosed: (l: Lead) => boolean;
  isLost: (l: Lead) => boolean;
  leadLabel: (l: Lead) => string;
  leadItem: (l: Lead, extra?: Partial<DrillItem>) => DrillItem;
  saleItem: (x: Sale) => DrillItem;
  recovered: Map<string, string>; // lead que voltou a responder no período -> quando voltou
  eventItem: (e: CommercialEvent) => DrillItem;
  nameOf: (id?: string, fallback?: string) => string;
  people: CollaboratorRow[];
  sdrRows: SdrRank[];
  agentIds: Set<string>;
  goalPeriods: GoalPeriod[];
  collabGoals: CollaboratorGoal[];
  venueGoals: VenueGoalRecord[];
  contactedLeadIds: Set<string>;
  responseAvg: number | null;
  replyTypical: number | null;
  activity: { messages: number; leadIds: Set<string> };
}

/* ───────────── Helpers puros ───────────── */

// Cache de parse de datas: evita reconverter a mesma string ISO a cada varredura.
const tsCache = new Map<string, number>();
const parseTs = (iso: string): number => {
  let t = tsCache.get(iso);
  if (t === undefined) {
    t = new Date(iso.length === 10 ? `${iso}T12:00:00` : iso).getTime();
    if (tsCache.size > 200000) tsCache.clear();
    tsCache.set(iso, t);
  }
  return t;
};
const inRange = (iso: string | undefined | null, range: DateRange): boolean => {
  if (!iso) return false;
  const t = parseTs(iso);
  return !Number.isNaN(t) && t >= range.start.getTime() && t <= range.end.getTime();
};
void baseInRange;


const mean = (values: number[]): number | null =>
  values.length === 0 ? null : values.reduce((s, v) => s + v, 0) / values.length;

const delta = (current: number, previous: number): Delta => ({ current, previous, pct: pctDelta(current, previous) });

/**
 * Meta de faturamento (venue_goals) prorrateada pelos dias de cada mes que a janela cobre.
 * Por unidade e mes vale uma unica meta (sem somar duplicatas): prefere a mensal; sem ela,
 * usa a trimestral (1/3) ou a anual (1/12) do ano.
 */
const targetForRange = (goals: VenueGoalRecord[], venueIds: string[], range: DateRange): number => {
  const monthlyTarget = (venueId: string, y: number, m: number): number => {
    const mine = goals.filter(g => g.venueId === venueId && g.year === y);
    const monthly = mine.filter(g => g.period === 'monthly' && g.month === m);
    if (monthly.length > 0) return Math.max(...monthly.map(g => g.revenueTarget));
    const quarterly = mine.filter(g => g.period === 'quarterly');
    if (quarterly.length > 0) return Math.max(...quarterly.map(g => g.revenueTarget)) / 3;
    const yearly = mine.filter(g => g.period === 'yearly');
    if (yearly.length > 0) return Math.max(...yearly.map(g => g.revenueTarget)) / 12;
    return 0;
  };
  let total = 0;
  const cursor = new Date(range.start.getFullYear(), range.start.getMonth(), 1);
  while (cursor <= range.end) {
    const y = cursor.getFullYear();
    const m = cursor.getMonth() + 1;
    const monthStart = new Date(y, m - 1, 1);
    const monthEnd = new Date(y, m, 0, 23, 59, 59, 999);
    const overlapStart = monthStart > range.start ? monthStart : range.start;
    const overlapEnd = monthEnd < range.end ? monthEnd : range.end;
    const overlapDays = Math.max(0, rangeDays({ start: overlapStart, end: overlapEnd }));
    const monthDays = new Date(y, m, 0).getDate();
    const monthly = venueIds.reduce((sum, id) => sum + monthlyTarget(id, y, m), 0);
    total += monthly * (overlapDays / monthDays);
    cursor.setMonth(cursor.getMonth() + 1);
  }
  return total;
};

/**
 * Quantos "meses" a janela representa, pelos dias reais de cada mes (meta mensal / dias do mes * dias da janela).
 * Ex.: meta de R$ 400 mil em um mes de 31 dias: janela de 7 dias = 7/31 da meta.
 */
const monthsEquivalent = (range: DateRange): number => {
  let total = 0;
  const cursor = new Date(range.start.getFullYear(), range.start.getMonth(), 1);
  while (cursor <= range.end) {
    const y = cursor.getFullYear();
    const m = cursor.getMonth() + 1;
    const monthStart = new Date(y, m - 1, 1);
    const monthEnd = new Date(y, m, 0, 23, 59, 59, 999);
    const overlapStart = monthStart > range.start ? monthStart : range.start;
    const overlapEnd = monthEnd < range.end ? monthEnd : range.end;
    total += Math.max(0, rangeDays({ start: overlapStart, end: overlapEnd })) / new Date(y, m, 0).getDate();
    cursor.setMonth(cursor.getMonth() + 1);
  }
  return total;
};

const clientLeadKey =(c: Client): string | undefined => c.commercialLeadId || c.originalLeadId;

/* ───────────── Hook ───────────── */

export const useCommercialDashboardData = (selection: PeriodSelection, venueScope: string[] = [], filters: DashboardFilters = {}): CommercialDashboardData => {
  const sellerId = filters.sellerId || '';
  const sourceFilter = filters.source || '';
  const funnelFilter = filters.funnelId || '';
  const teamData = Boolean(filters.teamData);
  const { acrossVenues, collaborators, venues, currentUser, isInitialSyncComplete, hasCachedData, loadPeriodLeads } = useAdminState();
  // o portal abre só com os leads em uso: os números precisam da base inteira
  const [fullBaseOf, setFullBaseOf] = useState('');
  const { dashboardLeads: liveLeads, clients: liveClients, appointments, funnels } = acrossVenues;
  // Cálculos pesados com prioridade baixa: o carregamento das conversas em segundo plano (que atualiza leads a cada lote)
  // não trava mais a tela do Dashboard; ela recalcula quando o navegador está livre.
  const leads = useDeferredValue(liveLeads);
  const clients = useDeferredValue(liveClients);
  const masterId = currentUser?.masterId || currentUser?.id || '';

  // Venues no escopo: dados de `venues` ja vem isolados por Master no contexto.
  // venueScope e o filtro proprio do dashboard (vazio = todos os permitidos) e vale por cima do seletor do topo.
  const scopeIdsKey = venueScope.join(',');
  const venueIds = useMemo(() => {
    const all = venues.map(v => v.id);
    const picked = all.filter(id => scopeIdsKey.split(',').includes(id));
    return picked.length ? picked : all;
  }, [venues, scopeIdsKey]);

  // Metricas base das casas (comparacao "Base da unidade")
  const [baselines, setBaselines] = useState<VenueBaseline[]>([]);
  const wantsBaseline = selection.compareMode === 'baseline';
  useEffect(() => {
    let cancelled = false;
    if (!masterId || !wantsBaseline) return;
    goalsService.listVenueBaselines(masterId)
      .then(rows => { if (!cancelled) setBaselines(rows); })
      .catch(() => { if (!cancelled) setBaselines([]); });
    return () => { cancelled = true; };
  }, [masterId, wantsBaseline]);

  const resolved = useMemo(() => resolvePeriod(selection), [selection]);

  // Metas de unidade (venue_goals) reais, para o termometro de meta
  const [venueGoals, setVenueGoals] = useState<VenueGoalRecord[]>([]);
  const [loadingGoals, setLoadingGoals] = useState(true);
  const goalYear = resolved.goalRange.start.getFullYear();
  const goalEndYear = resolved.goalRange.end.getFullYear();

  // Tempo real: contrato criado/aprovado/cancelado (evento do AdminStateContext) refaz a busca das metas
  const [realtimeTick, setRealtimeTick] = useState(0);
  useEffect(() => {
    const onChanged = () => setRealtimeTick(t => t + 1);
    window.addEventListener('f5:contracts-changed', onChanged);
    return () => window.removeEventListener('f5:contracts-changed', onChanged);
  }, []);

  // Contratos fechados (data de fechamento) e entradas pagas: alimentam faturamento sem lead e a metrica de entrada
  const [contractFacts, setContractFacts] = useState<Awaited<ReturnType<typeof metricsService.getClosedContractFacts>>>([]);
  const [entryCashFacts, setEntryCashFacts] = useState<Array<{ date: string; net: number; venueId: string }>>([]);
  const venueIdsKey = venueIds.join(',');
  const [factsKey, setFactsKey] = useState<string | null>(null); // negócios cujos contratos ja chegaram
  useEffect(() => {
    let cancelled = false;
    if (!masterId) return;
    Promise.all([metricsService.getClosedContractFacts(masterId, venueIds), metricsService.getEntryCashFacts(masterId, venueIds)])
      .then(([c, e]) => { if (!cancelled) { setContractFacts(c); setEntryCashFacts(e); setFactsKey(venueIdsKey); } })
      .catch(() => { if (!cancelled) { setContractFacts([]); setEntryCashFacts([]); setFactsKey(venueIdsKey); } });
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [masterId, venueIdsKey, realtimeTick]);

  useEffect(() => {
    let cancelled = false;
    if (!masterId) {
      setLoadingGoals(false);
      return;
    }
    // Skeleton so na primeira carga; trocas de periodo atualizam as metas sem apagar a tela.
    goalsService.listVenueGoals(masterId)
      .then(rows => {
        if (cancelled) return;
        setVenueGoals(rows.filter(r => r.year >= goalYear && r.year <= goalEndYear));
      })
      .catch(() => { if (!cancelled) setVenueGoals([]); })
      .finally(() => { if (!cancelled) setLoadingGoals(false); });
    return () => { cancelled = true; };
  }, [masterId, goalYear, goalEndYear, realtimeTick]);

  // Metas por periodo (novo modelo): metas da unidade e metas individuais ATIVAS que tocam a janela
  const [goalPeriods, setGoalPeriods] = useState<GoalPeriod[]>([]);
  const [collabGoals, setCollabGoals] = useState<CollaboratorGoal[]>([]);
  const [goalsTick, setGoalsTick] = useState(0);
  useGoalRollover(() => setGoalsTick(t => t + 1)); // virada de periodo: grava resultado e abre o proximo
  const planStart = toISO(resolved.goalRange.start < resolved.current.start ? resolved.goalRange.start : resolved.current.start);
  const planEnd = toISO(resolved.goalRange.end > resolved.current.end ? resolved.goalRange.end : resolved.current.end);
  useEffect(() => {
    let cancelled = false;
    if (!masterId) return;
    goalPlanService.listPeriods(masterId, { statuses: ['active'], overlapStart: planStart, overlapEnd: planEnd })
      .then(async ps => {
        if (cancelled) return;
        setGoalPeriods(ps);
        const gs = await goalPlanService.listCollaboratorGoals(masterId, { periodIds: ps.map(p => p.id) });
        if (!cancelled) setCollabGoals(gs.filter(g => g.status === 'active'));
      })
      .catch(() => { if (!cancelled) { setGoalPeriods([]); setCollabGoals([]); } });
    return () => { cancelled = true; };
  }, [masterId, planStart, planEnd, realtimeTick, goalsTick]);

  // Tempo de resposta (so COMERCIAL): pares "mensagem do cliente -> resposta da equipe ou Conversa Encerrada".
  // Leads de funis de pos-venda nunca entram (4 em cada 5 conversas do banco local sao de pos-venda).
  const commercialFunnelIds = useMemo(() => new Set(funnels.filter(f => !f.isPostSale).map(f => f.id)), [funnels]);
  const responseInput = useMemo(() => {
    const ids: string[] = [];
    const created = new Map<string, number>();
    const owner = new Map<string, string>();
    const lastMsg = new Map<string, number>();
    leads.forEach(l => {
      if (!venueIds.includes(l.venueId) || l.isRemovedFromFunnel) return;
      if (sourceFilter && String(l.source || 'nao_informada') !== sourceFilter) return;
      if (funnelFilter && !funnelFilter.split(',').includes(l.funnelId || '')) return;
      if (sellerId && l.sdrId !== sellerId && l.closerId !== sellerId) return;
      if (l.funnelId && !commercialFunnelIds.has(l.funnelId)) return; // funil de pos-venda (ou fora do escopo): fora
      ids.push(l.id);
      lastMsg.set(l.id, lastConversationAt(l));
      created.set(l.id, new Date(l.createdAt).getTime());
      const o = l.sdrId || l.closerId;
      if (o) owner.set(l.id, o);
    });
    return { ids, created, owner, lastMsg };
  }, [leads, venueIds, commercialFunnelIds, sellerId, sourceFilter, funnelFilter]);
  const responseInputRef = useRef(responseInput);
  responseInputRef.current = responseInput;
  const collaboratorsRef = useRef(collaborators);
  collaboratorsRef.current = collaborators;

  const [agentIds, setAgentIds] = useState<string[]>([]);
  useEffect(() => {
    let cancelled = false;
    void agentIdsService.list().then(ids => { if (!cancelled) setAgentIds(ids); });
    return () => { cancelled = true; };
  }, [masterId]);

  const { aliases: roleAliases } = useJobRoleCatalog(masterId || undefined);
  const [customRoles, setCustomRoles] = useState<CustomJobRole[]>([]);
  useEffect(() => {
    let cancelled = false;
    void jobRoleService.list(masterId).then(r => { if (!cancelled) setCustomRoles(r); });
    return () => { cancelled = true; };
  }, [masterId]);

  // Só o que teve movimento no período escolhido (e no comparado): a base inteira não é baixada
  const periodSince = new Date(Math.min(resolved.current.start.getTime(), resolved.compared.start.getTime())).toISOString();
  const baseKey = `${masterId}|${periodSince}`;
  useEffect(() => {
    if (!masterId) return;
    let cancelled = false;
    void loadPeriodLeads(periodSince).then(() => { if (!cancelled) setFullBaseOf(`${masterId}|${periodSince}`); });
    return () => { cancelled = true; };
  }, [masterId, periodSince, loadPeriodLeads]);

  const [responsePairs, setResponsePairs] = useState<ResponsePair[]>([]);
  const [responseTruncated, setResponseTruncated] = useState(false);
  const [responsesOf, setResponsesOf] = useState('');
  const respStart = Math.min(resolved.current.start.getTime(), resolved.compared.start.getTime());
  const respEnd = Math.max(resolved.current.end.getTime(), resolved.compared.end.getTime());
  const respScope = `${masterId}|${fullBaseOf}|${venueIds.join(',')}|${sellerId}|${sourceFilter}|${funnelFilter}|${respStart}|${respEnd}`;
  const respKey = `${respScope}|${responseInput.ids.length}`;
  const loadingResponses = responsesOf !== respScope;
  useEffect(() => {
    let cancelled = false;
    const { ids: allIds, owner, lastMsg } = responseInputRef.current;
    // conversa sem mensagem desde o inicio do periodo nao tem resposta a medir
    const ids = allIds.filter(id => (lastMsg.get(id) || 0) >= respStart);
    if (!masterId || ids.length === 0) {
      setResponsePairs([]);
      setResponseTruncated(false);
      setResponsesOf(respScope);
      return;
    }
    responseTimeService
      .fetchPairs({
        leadIds: ids, startMs: respStart, endMs: respEnd, ownerByLead: owner,
        collaboratorIds: new Set(collaboratorsRef.current.map(c => c.id)),
      })
      .then(r => { if (!cancelled) { setResponsePairs(r.pairs); setResponseTruncated(r.truncated); } })
      .catch(() => { if (!cancelled) { setResponsePairs([]); setResponseTruncated(false); } })
      .finally(() => { if (!cancelled) setResponsesOf(respScope); });
    return () => { cancelled = true; };
    // respKey ja resume escopo, janela e quantidade de leads; os dados em si vem pelos refs
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [respKey]);

  // Presenca: primeira e ultima atividade (lead_activities) de cada colaborador por dia, na janela atual.
  const [presence, setPresence] = useState<Record<string, { minutes: number; days: number; messages: number; conversations: number; leadIds?: string[] }>>({});
  const [loadingPresence, setLoadingPresence] = useState(true);
  const collabIdsKey = useMemo(
    () => collaborators.filter(c => c.active && isCommercialCollaborator(c)).map(c => c.id).sort().join(','),
    [collaborators],
  );
  const presenceStart = resolved.current.start.getTime();
  const presenceEnd = resolved.current.end.getTime();

  const [presenceTruncated, setPresenceTruncated] = useState(false);

  useEffect(() => {
    let cancelled = false;
    const ids = [...new Set([...(collabIdsKey ? collabIdsKey.split(',') : []), ...agentIds])];
    if (!masterId || ids.length === 0) {
      setPresence({});
      setPresenceTruncated(false);
      setLoadingPresence(false);
      return;
    }
    setLoadingPresence(true);
    leadService
      .getAuthorActivityPresence(ids, new Date(presenceStart).toISOString(), new Date(presenceEnd).toISOString(),
        // com todos os negócios não precisa filtrar
        venueIdsKey && venueIdsKey.split(',').length < venues.length ? { masterId, venueIds: venueIdsKey.split(',') } : undefined)
      .then(r => {
        if (cancelled) return;
        setPresence(r.presence);
        setPresenceTruncated(r.truncated);
      })
      .catch(() => { if (!cancelled) { setPresence({}); setPresenceTruncated(false); } })
      .finally(() => { if (!cancelled) setLoadingPresence(false); });
    return () => { cancelled = true; };
  }, [masterId, collabIdsKey, agentIds, presenceStart, presenceEnd, venueIdsKey, venues.length]);

  // Recuperados (lead de antes do periodo, sem escrever ha 7 dias ou mais, que voltou): vem do banco, escopado pelo Master e pelas unidades
  const [recRows, setRecRows] = useState<Array<{ lead_id: string; returned_at: string; gap_hours: number; by_id: string | null; by_name: string | null; moved_after: boolean; prompted: boolean }>>([]);
  useEffect(() => {
    let cancelled = false;
    if (!masterId || !isSupabaseConfigured) { setRecRows([]); return; }
    const ids = venueIdsKey ? venueIdsKey.split(',') : [];
    void (async () => {
      const rows: typeof recRows = [];
      for (let at = 0; at < 20_000; at += 1000) { // o banco devolve no maximo 1000 por vez
        const { data, error } = await supabase.rpc('f5_recoveries', { p_from: new Date(presenceStart).toISOString(), p_to: new Date(presenceEnd).toISOString(), p_venues: ids.length ? ids : null, p_gap_hours: 168 }).range(at, at + 999);
        if (error) { console.error('[dashboard] recuperados', error); break; }
        rows.push(...((data || []) as typeof recRows));
        if ((data?.length || 0) < 1000) break;
      }
      if (!cancelled) setRecRows(rows);
    })().catch(() => { if (!cancelled) setRecRows([]); });
    return () => { cancelled = true; };
  }, [masterId, venueIdsKey, presenceStart, presenceEnd]);

  // Agentes de IA como colaboradores: numeros do periodo vindos do banco (escopo do Master e das unidades pelo servidor)
  const [agentStats, setAgentStats] = useState<Array<{ agent_id: string; agent_name: string; messages: number; leads_talked: number; booked: number; booked_done: number }>>([]);
  useEffect(() => {
    let cancelled = false;
    if (!masterId || !isSupabaseConfigured) { setAgentStats([]); return; }
    const ids = venueIdsKey ? venueIdsKey.split(',') : [];
    Promise.resolve(supabase.rpc('f5_agent_dashboard', { p_from: new Date(presenceStart).toISOString(), p_to: new Date(presenceEnd).toISOString(), p_venues: ids.length ? ids : null }))
      .then(({ data, error }) => { if (!cancelled) setAgentStats(error ? [] : (data || [])); })
      .catch(() => { if (!cancelled) setAgentStats([]); });
    return () => { cancelled = true; };
  }, [masterId, venueIdsKey, presenceStart, presenceEnd]);

  // Fotos dos agentes: eles nao vem na lista de colaboradores carregada pelo portal
  const [agentPhotos, setAgentPhotos] = useState<Record<string, string>>({});
  // agentes que não são avatares (ex.: resumidor) não entram na equipe nem no comparativo
  const [notAvatars, setNotAvatars] = useState<Set<string>>(new Set());
  const { resolve: creditFor, loading: loadingCredit } = useSupportCredit();
  useEffect(() => {
    let cancelled = false;
    if (!masterId || !isSupabaseConfigured) { setAgentPhotos({}); return; }
    Promise.resolve(supabase.from('collaborators').select('id, avatar_url, agent_role:agent_config->>role').eq('master_id', masterId).eq('is_agent', true))
      .then(({ data }) => {
        if (cancelled) return;
        setAgentPhotos(Object.fromEntries((data || []).filter(r => r.avatar_url).map(r => [r.id, r.avatar_url])));
        setNotAvatars(new Set((data || []).filter(r => (r as { agent_role?: string }).agent_role === 'summarizer').map(r => r.id)));
      });
    return () => { cancelled = true; };
  }, [masterId]);

  // Onde o agente atuou (mesmo sem agendar) e os leads que estão com ele agora: sempre só do próprio Master
  const [agentTouch, setAgentTouch] = useState<{ part: { lead_id: string; agent_id: string; first_at: string; last_at: string }[]; bot: Map<string, string> }>({ part: [], bot: new Map() });
  useEffect(() => {
    let cancelled = false;
    if (!masterId || !isSupabaseConfigured) { setAgentTouch({ part: [], bot: new Map() }); return; }
    const all = async <T,>(page: (from: number, to: number) => PromiseLike<{ data: unknown; error: unknown }>): Promise<T[]> => {
      const out: T[] = [];
      for (let i = 0; i < 20; i++) {
        const { data, error } = await page(i * 1000, i * 1000 + 999);
        if (error || !data) break;
        out.push(...(data as T[]));
        if ((data as T[]).length < 1000) break;
      }
      return out;
    };
    Promise.all([
      all<{ lead_id: string; agent_id: string; first_at: string; last_at: string }>((a, b) => supabase.from('agent_lead_participation').select('lead_id, agent_id, first_at, last_at').eq('master_id', masterId).order('lead_id').order('agent_id').range(a, b)),
      all<{ lead_id: string; agent_id: string }>((a, b) => supabase.from('agent_lead_state').select('lead_id, agent_id').eq('master_id', masterId).eq('owner', 'bot').order('lead_id').range(a, b)),
    ]).then(([part, bot]) => { if (!cancelled) setAgentTouch({ part, bot: new Map(bot.map(r => [r.lead_id, r.agent_id])) }); })
      .catch(() => { if (!cancelled) setAgentTouch({ part: [], bot: new Map() }); });
    return () => { cancelled = true; };
  }, [masterId]);

  // Tempo online REAL (medidor de uso). Nao ha estimativa por mensagens: sem medicao fica indefinido.
  const [usage, setUsage] = useState<{ byId: Record<string, UsageTotals>; firstDay: string | null }>({ byId: {}, firstDay: null });
  const usageWindow = useMemo(() => {
    const day = (t: number) => new Date(t).toLocaleDateString('sv-SE');
    const from = day(presenceStart), to = day(presenceEnd);
    const flags = (cut: string) => ({ undef: !isDemoMode && to < cut, partial: !isDemoMode && from < cut && to >= cut });
    const on = flags(USAGE_ONLINE_FROM), pr = flags(USAGE_PRODUCTIVE_FROM);
    return { onlineFrom: USAGE_ONLINE_FROM, productiveFrom: USAGE_PRODUCTIVE_FROM, onlineUndefined: on.undef, productiveUndefined: pr.undef, onlinePartial: on.partial, productivePartial: pr.partial };
  }, [presenceStart, presenceEnd]);
  const [usageOf, setUsageOf] = useState('');
  const usageKey = `${masterId}|${presenceStart}|${presenceEnd}`;
  useEffect(() => {
    let cancelled = false;
    if (!masterId) { setUsage({ byId: {}, firstDay: null }); return; }
    if (!teamData) return;
    const day = (t: number) => new Date(t).toLocaleDateString('sv-SE');
    Promise.all([usageService.list(masterId, day(presenceStart), day(presenceEnd)), usageService.firstDay(masterId)]).then(([rows, firstDay]) => {
      if (cancelled) return;
      const byId: Record<string, UsageTotals> = {};
      // Dias de antes da medição confiável ficam de fora (indefinido), cada indicador com a sua data
      rows.forEach(r => {
        const okOn = isDemoMode || r.day >= USAGE_ONLINE_FROM;
        const okPr = isDemoMode || r.day >= USAGE_PRODUCTIVE_FROM;
        if (!okOn && !okPr) return;
        const cur: UsageTotals = byId[r.collaboratorId] || { seconds: 0, productive: 0, onDays: 0, prDays: 0, days: [] };
        cur.days.push({ day: r.day, online: okOn ? r.onlineSeconds : null, productive: okPr ? r.productiveSeconds : null });
        if (okOn) { cur.seconds += r.onlineSeconds; cur.onDays += 1; }
        if (okPr) { cur.productive += r.productiveSeconds; cur.prDays += 1; }
        byId[r.collaboratorId] = cur;
      });
      setUsage({ byId, firstDay });
      setUsageOf(usageKey);
    }).catch(() => { if (!cancelled) { setUsage({ byId: {}, firstDay: null }); setUsageOf(usageKey); } });
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [masterId, presenceStart, presenceEnd, teamData]);

  // Primeira mensagem de cada agente nos leads agendados: define a participacao em agendamento de outra pessoa
  const [agentFirst, setAgentFirst] = useState<Map<string, number>>(new Map()); // `${agente}|${lead}` -> ms
  const apptLeadKey = useMemo(() => [...new Set(appointments.map(a => a.leadId).filter(Boolean) as string[])].sort().join(','), [appointments]);
  const [agentFirstOf, setAgentFirstOf] = useState<string | null>(null);
  useEffect(() => {
    let cancelled = false;
    const ids = apptLeadKey ? apptLeadKey.split(',') : [];
    if (!masterId || !isSupabaseConfigured || !ids.length) { setAgentFirst(new Map()); setAgentFirstOf(teamData ? masterId : null); return; }
    if (!teamData) return;
    // em pedaços e em paralelo: uma consulta única com todos os leads demora vários segundos
    const chunks: string[][] = [];
    for (let i = 0; i < ids.length; i += 200) chunks.push(ids.slice(i, i + 200));
    const results: { data: unknown }[] = [];
    let next = 0;
    const worker = async () => { while (next < chunks.length && !cancelled) results.push(await supabase.rpc('f5_agent_first_message', { p_leads: chunks[next++] })); };
    void Promise.all([worker(), worker(), worker(), worker()])
      .then(() => {
        if (cancelled) return;
        const map = new Map<string, number>();
        results.forEach(r => ((r.data || []) as { lead_id: string; agent_id: string; first_at: string }[]).forEach(x => map.set(`${x.agent_id}|${x.lead_id}`, new Date(x.first_at).getTime())));
        setAgentFirst(map);
        setAgentFirstOf(masterId);
      })
      .catch(() => { if (!cancelled) { setAgentFirst(new Map()); setAgentFirstOf(masterId); } });
    return () => { cancelled = true; };
  }, [masterId, apptLeadKey, teamData]);

  // Leads que o agente assumiu por demora (fora do expediente nao conta), com o SDR de quem eram
  const [takeovers, setTakeovers] = useState<Array<{ leadId: string; sdrId: string }>>([]);
  const [takeoversOf, setTakeoversOf] = useState('');
  useEffect(() => {
    let cancelled = false;
    if (!masterId || !isSupabaseConfigured) { setTakeovers([]); setTakeoversOf(usageKey); return; }
    if (!teamData) return;
    fetchAllRows<any>((from, to) => supabase.from('lead_activities').select('lead_id, sdr:metadata->>prevSdrId')
      .eq('master_id', masterId).eq('type', 'note').eq('title', 'Agente de IA assumiu o atendimento')
      .gte('timestamp', new Date(presenceStart).toISOString()).lte('timestamp', new Date(presenceEnd).toISOString())
      .order('timestamp', { ascending: false }).order('id').range(from, to))
      .then(({ data }) => { if (!cancelled) { setTakeovers((data as Array<{ lead_id: string; sdr: string | null }>).filter(r => r.sdr).map(r => ({ leadId: r.lead_id, sdrId: r.sdr! }))); setTakeoversOf(usageKey); } })
      .catch(() => { if (!cancelled) { setTakeovers([]); setTakeoversOf(usageKey); } });
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [masterId, presenceStart, presenceEnd, teamData]);

  const loadingTeam = teamData && Boolean(masterId) && (usageOf !== usageKey || takeoversOf !== usageKey || agentFirstOf !== masterId);

  return useMemo<CommercialDashboardData>(() => {
    const { current, compared } = resolved;

    const venueLeads = leads.filter(l => venueIds.includes(l.venueId) && !l.isRemovedFromFunnel);
    const sourceLeads = venueLeads.filter(l => (!sourceFilter || String(l.source || 'nao_informada') === sourceFilter) && (!funnelFilter || funnelFilter.split(',').includes(l.funnelId || '')));
    const scopedLeads = sellerId ? sourceLeads.filter(l => l.sdrId === sellerId || l.closerId === sellerId) : sourceLeads;
    const allLeadById = new Map(leads.map(l => [l.id, l]));
    const clientByLead = new Map<string, Client>();
    clients.forEach(c => {
      const key = clientLeadKey(c);
      if (key && venueIds.includes(c.venueId)) clientByLead.set(key, c);
    });

    // Etapas ganhas configuradas nos funis comerciais do escopo
    const commercialFunnels: CommercialFunnel[] = funnels.filter(f => !f.isPostSale && (venueIds.includes(f.venueId) || (f.sharedVenueIds || []).some(id => venueIds.includes(id))));
    const wonStageIds = new Set<string>();
    commercialFunnels.forEach(f => (f.stages || []).forEach(s => { if (s.isWon) wonStageIds.add(s.id); }));

    const isClosed = (l: Lead): boolean => l.stage === 'contract_signed' || wonStageIds.has(String(l.stage));

    const valueOf = (l: Lead): number => {
      const client = clientByLead.get(l.id);
      return Number(client?.baseContractValue ?? client?.dealValue ?? l.dealValue ?? 0);
    };

    const closedLeads = sourceLeads.filter(isClosed);

    // Vendas (contratos aprovados + leads ganhos sem contrato). Sem data de fechamento não entra em período nenhum.
    const built = buildSales(contractFacts, closedLeads.map(l => ({
      id: l.id, venueId: l.venueId, contactId: l.contactId, phone: l.phone, value: valueOf(l), closerId: l.closerId, sdrId: l.sdrId,
      date: l.contractDate || clientByLead.get(l.id)?.contractDate,
    })));
    built.sales = built.sales.map(x => ({ ...x, sdrId: creditFor(x.leadId, x.sdrId, x.day) || x.sdrId }));
    const sourceLeadIds = new Set(sourceLeads.map(l => l.id));
    const sales = built.sales.filter(x => ((!sourceFilter && !funnelFilter) || sourceLeadIds.has(x.leadId)) && (!sellerId || x.closerId === sellerId || x.sdrId === sellerId));
    const undated = built.undated;
    const leadById = new Map(sourceLeads.map(l => [l.id, l]));
    const scopedLeadIds = new Set(scopedLeads.map(l => l.id));
    const salesIn = (range: DateRange, list: Sale[] = sales) => list.filter(s => inRange(s.day, range));
    const sumSales = (list: Sale[]) => list.reduce((a, s) => a + s.total, 0);
    const contractDay = (c: { closedAt: string }) => `${c.closedAt}T12:00:00`;

    const lossStageIds = new Set<string>();
    commercialFunnels.forEach(f => (f.stages || []).forEach(s => { if (s.isLoss) lossStageIds.add(s.id); }));
    const isLost = (l: Lead): boolean => !isClosed(l) && (lossStageIds.has(String(l.stage)) || l.stage === 'lost' || (lossStageIds.size === 0 && !!l.lossReason));

    // Visitas e degustações: cada agendamento da agenda (a ficha do lead só complementa o que não está lá)
    const eventRows: EventRow[] = [];
    appointments.forEach(a => {
      const type = commitmentType(a.category, a.commitmentType);
      if (type && a.leadId) eventRows.push({ leadId: a.leadId, type, status: a.status, date: a.date, createdAt: a.createdAt || a.date, sdrId: a.sdrId || '', bookedById: a.scheduledById || '' });
    });
    const events = buildCommercialEvents(eventRows, sourceLeads.map(l => ({ id: l.id, sdrId: l.sdrId, visit: l.visitCommitment, tasting: l.tastingCommitment })))
      .map(e => ({ ...e, sdrId: appointmentCredit(e, creditFor) }))
      .filter(e => !sellerId || e.sdrId === sellerId || e.bookedById === sellerId)
      .filter(e => (!sourceFilter && !funnelFilter) || sourceLeads.some(l => l.id === e.leadId));

    /* Visitas e degustacoes: marcadas, agendadas, realizadas, faltas, canceladas e remarcadas */
    const todayISO = toISO(selection.preset === 'today' ? current.start : new Date());
    const isCanc = (e: (typeof events)[number]) => /cancel/i.test(e.status);
    const isResched = (e: (typeof events)[number]) => e.moved || /resched/i.test(e.status);
    const isNoShow = (e: (typeof events)[number]) => e.status === 'no_show';
    const apptList = (kind: ApptKind) => events.filter(e => kind === 'all' || e.type === (kind === 'tasting' ? 'tasting' : 'visit'));
    const apptStatsFor = (kind: ApptKind): ApptStats => {
      const list = apptList(kind);
      const count = (r: DateRange) => {
        const inDate = list.filter(e => inRange(e.date, r));
        const finished = inDate.filter(e => e.finished).length;
        const noShow = inDate.filter(isNoShow).length;
        return {
          booked: list.filter(e => e.booked && inRange(e.createdAt, r)).length,
          scheduled: inDate.filter(e => !isCanc(e) && !isResched(e)).length,
          done: inDate.filter(e => e.done).length,
          noShow, canceled: inDate.filter(e => isCanc(e) && !e.moved).length, resched: inDate.filter(isResched).length,
          rate: finished > 0 ? (noShow / finished) * 100 : null,
        };
      };
      const c = count(current);
      const p = count(compared);
      const end = toISO(current.end);
      const later = (date?: string) => String(date || '').slice(0, 10) > end;
      const bookedNow = list.filter(e => e.booked && inRange(e.createdAt, current));
      const movedNow = list.filter(e => inRange(e.date, current) && isResched(e));
      const attendedChains = new Set(list.filter(e => e.done).map(e => e.chain));
      const split = {
        bookedHere: bookedNow.filter(e => !later(e.bookedFor)).length,
        bookedLater: bookedNow.filter(e => later(e.bookedFor)).length,
        movedHere: movedNow.filter(e => e.movedTo && !later(e.movedTo)).length,
        movedLater: movedNow.filter(e => later(e.movedTo)).length,
        movedNoDate: movedNow.filter(e => !e.movedTo).length,
        movedAttended: new Set(movedNow.filter(e => attendedChains.has(e.chain)).map(e => e.chain)).size,
        doneAfterResched: list.filter(e => e.done && e.afterResched && inRange(e.date, current)).length,
        noShowAfterResched: list.filter(e => isNoShow(e) && e.afterResched && inRange(e.date, current)).length,
      };
      const day = list.filter(e => String(e.date || '').slice(0, 10) === todayISO);
      return {
        split,
        booked: delta(c.booked, p.booked), scheduled: delta(c.scheduled, p.scheduled), done: delta(c.done, p.done),
        noShow: delta(c.noShow, p.noShow), canceled: delta(c.canceled, p.canceled), resched: delta(c.resched, p.resched),
        noShowRate: { current: c.rate, previous: p.rate, pct: c.rate !== null && p.rate !== null ? pctDelta(c.rate, p.rate) : null },
        today: {
          scheduled: day.filter(e => !isCanc(e) && !isResched(e)).length, done: day.filter(e => e.done).length, noShow: day.filter(isNoShow).length,
          pending: day.filter(e => !e.finished && !isCanc(e) && !isResched(e)).length, canceled: day.filter(e => isCanc(e) && !e.moved).length, resched: day.filter(isResched).length,
        },
      };
    };
    const appts: Record<ApptKind, ApptStats> = { all: apptStatsFor('all'), tasting: apptStatsFor('tasting'), visit: apptStatsFor('visit') };

    /* KPIs por janela */
    const kpisFor = (range: DateRange): WindowKpis => {
      const created = scopedLeads.filter(l => inRange(l.createdAt, range));
      const sold = salesIn(range);
      const cohortClosed = created.filter(isClosed).length;
      const doneIn = events.filter(e => e.done && inRange(e.date, range));
      const visits = doneIn.filter(e => e.type === 'visit').length;
      const tastings = doneIn.length - visits;
      const booked = events.filter(e => e.booked && inRange(e.createdAt, range)).length;
      return {
        leadsCreated: created.length,
        closings: sold.length,
        revenue: sumSales(sold),
        visits,
        tastings,
        appointments: visits + tastings,
        booked,
        conversionRate: created.length > 0 ? (cohortClosed / created.length) * 100 : 0,
        avgResponseMinutes: null, // preenchido abaixo com o tempo real de 1a resposta (responseTimeService)
      };
    };

    const cur = kpisFor(current);
    const prevPeriod = kpisFor(compared);

    // Tempo de resposta real (so comercial): 1a resposta e media de qualquer mensagem
    // media so do time comercial (pessoas e agentes de IA); resposta de outro setor nao entra
    const teamIds = new Set([...collaborators.filter(isCommercialCollaborator).map(c => c.id), ...agentIds]);
    const teamPairs = responsePairs.filter(p => !p.responderId || teamIds.has(p.responderId));
    const respCur = summarizeResponsePairs(teamPairs, { start: current.start.getTime(), end: current.end.getTime() }, responseInput.created);
    const respPrev = summarizeResponsePairs(teamPairs, { start: compared.start.getTime(), end: compared.end.getTime() }, responseInput.created);
    cur.avgResponseMinutes = respCur.total.avgFirst;
    prevPeriod.avgResponseMinutes = respPrev.total.avgFirst;

    /* Base da unidade: agrega as metricas-base das casas do escopo (absolutos somados, taxas ponderadas por leads/mes) */
    const myBaselines = wantsBaseline ? baselines.filter(b => venueIds.includes(b.venueId)) : [];
    const baselineMissing = wantsBaseline && myBaselines.length === 0;
    const sumOf = (pick: (b: VenueBaseline) => number | null): number | null => {
      const vals = myBaselines.map(pick).filter((v): v is number => v !== null);
      return vals.length ? vals.reduce((a, b) => a + b, 0) : null;
    };
    const weighted = (pick: (b: VenueBaseline) => number | null, weight: (b: VenueBaseline) => number | null): number | null => {
      const rows = myBaselines.map(b => ({ v: pick(b), w: weight(b) })).filter((r): r is { v: number; w: number | null } => r.v !== null);
      if (rows.length === 0) return null;
      const totalW = rows.reduce((s, r) => s + (r.w ?? 0), 0);
      return totalW > 0 ? rows.reduce((s, r) => s + r.v * (r.w ?? 0), 0) / totalW : mean(rows.map(r => r.v));
    };
    const byLeads = (b: VenueBaseline) => b.leadsPerMonth;
    const monthScale = monthsEquivalent(current); // base e mensal; proporcional aos dias reais do periodo
    const scaled = (v: number | null): number => (v === null ? 0 : v * monthScale);
    const bl = wantsBaseline ? {
      leads: sumOf(b => b.leadsPerMonth),
      appointments: sumOf(b => b.appointmentsPerMonth),
      contracts: sumOf(b => b.contractsPerMonth),
      revenue: sumOf(b => b.monthlyRevenue ?? (b.contractsPerMonth !== null && b.avgTicket !== null ? b.contractsPerMonth * b.avgTicket : null)),
      conversion: weighted(b => b.conversionRate, byLeads),
      ticket: weighted(b => b.avgTicket, b => b.contractsPerMonth),
      response: weighted(b => b.responseTimeMinutes, byLeads),
      avgResponse: weighted(b => b.avgResponseMinutes, byLeads),
      show: weighted(b => b.schedToAttendRate, b => b.appointmentsPerMonth),
      loss: weighted(b => b.lossRate, byLeads),
    } : null;
    const prev: WindowKpis = bl
      ? {
          ...prevPeriod,
          leadsCreated: scaled(bl.leads),
          closings: scaled(bl.contracts),
          revenue: scaled(bl.revenue),
          appointments: scaled(bl.appointments),
          visits: 0,
          tastings: 0,
          booked: 0,
          conversionRate: bl.conversion ?? 0,
          avgResponseMinutes: bl.response,
        }
      : prevPeriod;

    // Meta do tempo medio de resposta (qualquer mensagem), dos periodos ativos do novo modelo
    const avgResponseTarget = (() => {
      const curStartISO = toISO(current.start);
      const curEndISO = toISO(current.end);
      const t = goalPeriods
        .filter(p => venueIds.includes(p.venueId) && p.avgResponseTargetMinutes > 0 && overlapDays(p, curStartISO, curEndISO) > 0)
        .map(p => p.avgResponseTargetMinutes);
      return t.length ? Math.round(t.reduce((a, b) => a + b, 0) / t.length) : null;
    })();

    // Meta de tempo de resposta: media das metas das unidades no escopo nos meses que o periodo cobre.
    const responseTarget = (() => {
      const curStartISO = toISO(current.start);
      const curEndISO = toISO(current.end);
      const planTargets = goalPeriods
        .filter(p => venueIds.includes(p.venueId) && p.responseTimeTargetMinutes > 0 && overlapDays(p, curStartISO, curEndISO) > 0)
        .map(p => p.responseTimeTargetMinutes);
      if (planTargets.length) return Math.round(planTargets.reduce((a, b) => a + b, 0) / planTargets.length);
      const targets = venueGoals
        .filter(g => {
          if (!venueIds.includes(g.venueId) || g.responseTimeTargetMinutes <= 0) return false;
          if (g.period !== 'monthly') return true;
          const monthStart = new Date(g.year, g.month - 1, 1);
          const monthEnd = new Date(g.year, g.month, 0, 23, 59, 59, 999);
          return monthStart <= current.end && monthEnd >= current.start;
        })
        .map(g => g.responseTimeTargetMinutes);
      return targets.length ? Math.round(targets.reduce((a, b) => a + b, 0) / targets.length) : null;
    })();

    // Metas de volume (contratos, leads, agendamentos) proporcionais aos dias da janela; taxas = media dos periodos ativos
    const curS = toISO(current.start);
    const curE = toISO(current.end);
    const prorated = (pick: (p: GoalPeriod) => number): number | null => {
      const mine = goalPeriods.filter(p => venueIds.includes(p.venueId) && overlapDays(p, curS, curE) > 0);
      const total = mine.reduce((s, p) => s + pick(p) * (overlapDays(p, curS, curE) / periodDays(p)), 0);
      return total > 0 ? total : null;
    };
    const rateTarget = (pick: (p: GoalPeriod) => number): number | null => {
      const t = goalPeriods.filter(p => venueIds.includes(p.venueId) && pick(p) > 0 && overlapDays(p, curS, curE) > 0).map(pick);
      return t.length ? t.reduce((a, b) => a + b, 0) / t.length : null;
    };
    const targets = {
      closings: prorated(p => p.closingsTarget),
      appointments: prorated(p => p.appointmentsTarget),
      schedulingRate: rateTarget(p => p.schedulingRateTarget),
      attendanceRate: rateTarget(p => p.attendanceRateTarget),
      closingRate: rateTarget(p => p.closingRateTarget),
    };

    /* Pacing (termometro) */
    // Meta de faturamento: periodos ativos do novo modelo (proporcional aos dias da janela); sem periodo, usa a meta antiga
    const goalStartISO = toISO(resolved.goalRange.start);
    const goalEndISO = toISO(resolved.goalRange.end);
    const target = venueIds.reduce((sum, vid) => {
      const mine = goalPeriods.filter(p => p.venueId === vid && overlapDays(p, goalStartISO, goalEndISO) > 0);
      if (mine.length === 0) return sum + targetForRange(venueGoals, [vid], resolved.goalRange);
      return sum + mine.reduce((s, p) => s + p.revenueTarget * (overlapDays(p, goalStartISO, goalEndISO) / periodDays(p)), 0);
    }, 0);
    const expected = target * resolved.elapsedFraction;
    const pacing = {
      revenue: cur.revenue,
      target,
      expected,
      pct: target > 0 ? Math.round((cur.revenue / target) * 100) : null,
      expectedPct: Math.round(resolved.elapsedFraction * 100),
    };

    /* Evolucao alinhada por bucket */
    const granularity = pickGranularity(rangeDays(current));
    const n = Math.max(bucketCount(current, granularity), bucketCount(compared, granularity));
    const evo: EvolutionPoint[] = Array.from({ length: n }, (_, i) => ({
      label: bucketLabel(i, current, granularity),
      closings: 0, closingsPrev: 0, revenue: 0, revenuePrev: 0,
      visits: 0, visitsPrev: 0, tastings: 0, tastingsPrev: 0,
    }));
    events.forEach(e => {
      if (!e.done) return;
      const kind = e.type === 'visit' ? 'visits' : 'tastings';
      const ci = bucketIndex(e.date, current, granularity);
      if (ci >= 0 && ci < n) evo[ci][kind] += 1;
      const pi = bucketIndex(e.date, compared, granularity);
      if (pi >= 0 && pi < n) evo[pi][kind === 'visits' ? 'visitsPrev' : 'tastingsPrev'] += 1;
    });
    sales.forEach(x => {
      const ci = bucketIndex(x.day, current, granularity);
      if (ci >= 0 && ci < n) { evo[ci].closings += 1; evo[ci].revenue += x.total; }
      const pi = bucketIndex(x.day, compared, granularity);
      if (pi >= 0 && pi < n) { evo[pi].closingsPrev += 1; evo[pi].revenuePrev += x.total; }
    });
    // Nao exibe buckets futuros do periodo atual (ex.: dias que ainda nao aconteceram)
    const now = Date.now();
    const visibleEvo = evo.filter((_, i) => {
      const startOfBucket = new Date(current.start);
      startOfBucket.setDate(startOfBucket.getDate() + (granularity === 'day' ? i : granularity === 'week' ? i * 7 : 0));
      return granularity === 'month' ? true : startOfBucket.getTime() <= now;
    });

    /* Funil: coorte de leads criados na janela, volume que alcancou cada etapa */
    const cohort = scopedLeads.filter(l => inRange(l.createdAt, current));
    // subfunil conta no funil principal
    const rootOf = (id: string) => funnels.find(f => f.id === id)?.parentFunnelId || id;
    const dominantFunnel = (() => {
      const counts = new Map<string, number>();
      cohort.forEach(l => { if (l.funnelId) counts.set(rootOf(l.funnelId), (counts.get(rootOf(l.funnelId)) || 0) + 1); });
      const topId = [...counts.entries()].sort((a, b) => b[1] - a[1])[0]?.[0];
      return commercialFunnels.find(f => f.id === topId) || commercialFunnels[0];
    })();
    const funnelStages = (dominantFunnel?.stages || []).filter(s => !s.isLoss);
    const funnelSteps: FunnelStep[] = [];
    const funnelStepLeads = new Map<string, Lead[]>();
    if (dominantFunnel && funnelStages.length > 0) {
      const ordered = [...funnelStages].sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
      const wonIdx = ordered.findIndex(s => s.isWon || s.id === 'contract_signed');
      const lastIdx = wonIdx >= 0 ? wonIdx : ordered.length - 1;
      const steps = ordered.slice(0, lastIdx + 1);
      const orderOf = new Map(steps.map((s, i) => [s.id, i]));
      const funnelCohort = cohort.filter(l => !l.funnelId || rootOf(l.funnelId) === dominantFunnel.id);
      // Sem historico de etapas: um lead perdido que teve visita/degustacao realizada
      // e contado ao menos ate a primeira etapa de reuniao.
      const meetingIdx = steps.findIndex(s => s.isMeetingStage);
      const reachedIdx = (l: Lead): number => {
        if (isClosed(l)) return steps.length - 1;
        const idx = orderOf.get(String(l.stage));
        if (idx !== undefined) return idx;
        const hadMeeting = commitmentDone(l.visitCommitment) || commitmentDone(l.tastingCommitment);
        return isLost(l) && hadMeeting && meetingIdx >= 0 ? meetingIdx : 0;
      };
      steps.forEach((s, i) => {
        const reached = funnelCohort.filter(l => reachedIdx(l) >= i);
        funnelStepLeads.set(s.id, i === 0 ? funnelCohort : reached);
        const count = reached.length;
        funnelSteps.push({ id: s.id, name: s.name, count: i === 0 ? funnelCohort.length : count, passRate: null });
      });
      funnelSteps.forEach((st, i) => {
        st.passRate = i === 0 ? null : funnelSteps[i - 1].count > 0 ? (st.count / funnelSteps[i - 1].count) * 100 : null;
      });
    }

    /* Origens que geraram contratos fechados */
    const sourceMap = new Map<string, SourceRank>();
    salesIn(current).forEach(x => {
      const key = String(leadById.get(x.leadId)?.source || 'nao_informada');
      const row = sourceMap.get(key) || { source: key, closings: 0, revenue: 0 };
      row.closings += 1;
      row.revenue += x.total;
      sourceMap.set(key, row);
    });
    const sources = [...sourceMap.values()].sort((a, b) => b.closings - a.closings || b.revenue - a.revenue);

    /* ───── Indicadores aprofundados ───── */
    const DAY_MS = 86400000;

    const deepFor = (range: DateRange) => {
      const created = scopedLeads.filter(l => inRange(l.createdAt, range));
      const sold = salesIn(range);
      const revenue = sumSales(sold);
      const cycles = sold
        .map(x => { const l = leadById.get(x.leadId); return l ? (parseTs(x.day) - new Date(l.createdAt).getTime()) / DAY_MS : NaN; })
        .filter(v => Number.isFinite(v) && v >= 0);
      const finished = events.filter(e => e.finished && inRange(e.date, range));
      const total = finished.length;
      const done = finished.filter(e => e.done).length;
      return {
        leads: created.length,
        avgTicket: sold.length > 0 ? revenue / sold.length : 0,
        cycle: mean(cycles),
        show: total > 0 ? (done / total) * 100 : null,
        showSample: total,
        lossRate: created.length > 0 ? (created.filter(isLost).length / created.length) * 100 : 0,
      };
    };
    const dCur = deepFor(current);
    const dPrevPeriod = deepFor(compared);
    const dPrev: typeof dPrevPeriod = bl
      ? {
          leads: scaled(bl.leads),
          avgTicket: bl.ticket ?? 0,
          cycle: null,
          show: bl.show,
          showSample: dPrevPeriod.showSample,
          lossRate: bl.loss ?? 0,
        }
      : dPrevPeriod;
    const nullableDelta = (a: number | null, b: number | null) => ({
      current: a, previous: b, pct: a !== null && b !== null ? pctDelta(a, b) : null,
    });
    const deep: DeepKpis = {
      leads: delta(dCur.leads, dPrev.leads),
      avgTicket: delta(dCur.avgTicket, dPrev.avgTicket),
      salesCycleDays: nullableDelta(dCur.cycle, dPrev.cycle),
      showRate: { ...nullableDelta(dCur.show, dPrev.show), sample: dCur.showSample },
      lossRate: delta(dCur.lossRate, dPrev.lossRate),
    };

    /* ───── Esteira do lead (coorte criada na janela) ───── */
    // Regras da esteira compartilhadas com as metas: src/utils/leadJourney.ts
    const rate = pctOf;
    const journeyFor = (range: DateRange) =>
      buildJourneyCohort(scopedLeads.filter(l => inRange(l.createdAt, range)), isClosed, isLost);
    const jCur = journeyFor(current);
    const jPrev = journeyFor(compared);
    const dropMap = new Map<string, number>();
    const bumpDrop = (k: string) => dropMap.set(k, (dropMap.get(k) || 0) + 1);
    jCur.lost.forEach(l => {
      if (isDisqualified(l)) bumpDrop('Desqualificado pelo MQL');
      else if (wasAttended(l)) bumpDrop('Compareceu, não fechou');
      else if (wasScheduled(l)) bumpDrop('Agendado, não compareceu');
      else bumpDrop('Antes do agendamento');
    });
    const journey: LeadJourney = {
      captured: delta(jCur.coh.length, jPrev.coh.length),
      mqlInUse: jCur.mqlInUse,
      qualified: jCur.mqlInUse ? jCur.base.length : 0,
      disqualified: jCur.coh.filter(isDisqualified).length,
      withoutMql: jCur.mqlInUse ? jCur.coh.filter(l => !hasMql(l)).length : jCur.coh.length,
      notDisqualified: jCur.coh.length - jCur.coh.filter(isDisqualified).length,
      scheduled: jCur.scheduled.length,
      attended: jCur.attended.length,
      won: jCur.won.length,
      lost: jCur.lost.length,
      open: jCur.coh.length - jCur.won.length - jCur.lost.length,
      qualToSchedRate: rate(jCur.scheduled.length, jCur.base.length),
      schedToAttendRate: rate(jCur.attended.length, jCur.scheduled.length),
      attendToWonRate: rate(jCur.wonFromAttended.length, jCur.attended.length),
      winRate: rate(jCur.won.length, jCur.coh.length),
      lossRate: rate(jCur.lost.length, jCur.coh.length),
      dropoff: [...dropMap.entries()].map(([stage, count]) => ({ stage, count })).sort((a, b) => b.count - a.count),
    };

    // Pipeline aberto hoje (nao depende do periodo)
    const nowMs = Date.now();
    const openLeads = scopedLeads.filter(l => !isClosed(l) && !isLost(l));
    const stalled = openLeads.filter(l => {
      const last = new Date(l.lastInteractionAt || l.updatedAt || l.createdAt).getTime();
      return Number.isFinite(last) && nowMs - last > 7 * DAY_MS;
    });
    const sumDeal = (arr: Lead[]) => arr.reduce((s, l) => s + Number(l.dealValue || 0), 0);
    const pipeline: PipelineSnapshot = {
      openLeads: openLeads.length,
      openValue: sumDeal(openLeads),
      stalledLeads: stalled.length,
      stalledValue: sumDeal(stalled),
    };

    // Motivos de perda (coorte do periodo)
    const lostCohort = cohort.filter(isLost);
    const knownReasons = knownLossReasons(funnels);
    const reasonMap = new Map<string, number>();
    lostCohort.forEach(l => {
      const key = lossReasonKey(l.lossReason || '', knownReasons);
      reasonMap.set(key, (reasonMap.get(key) || 0) + 1);
    });
    const lossReasons = [...reasonMap.entries()].map(([reason, count]) => ({ reason, count })).sort((a, b) => b.count - a.count);

    // Mapa de calor: leads criados por dia da semana x faixa horaria
    const heatmap = Array.from({ length: 7 }, () => [0, 0, 0, 0]);
    cohort.forEach(l => {
      const d = new Date(l.createdAt);
      if (Number.isNaN(d.getTime())) return;
      heatmap[d.getDay()][Math.min(3, Math.floor(d.getHours() / 6))] += 1;
    });

    // Eficiencia por origem (coorte)
    const effMap = new Map<string, SourceEfficiency>();
    cohort.forEach(l => {
      const key = String(l.source || 'nao_informada');
      const row = effMap.get(key) || { source: key, leads: 0, closed: 0, conversion: 0, revenue: 0 };
      row.leads += 1;
      if (isClosed(l)) { row.closed += 1; row.revenue += valueOf(l); }
      effMap.set(key, row);
    });
    const sourceEfficiency = [...effMap.values()]
      .map(r => ({ ...r, conversion: r.leads > 0 ? (r.closed / r.leads) * 100 : 0 }))
      .sort((a, b) => b.leads - a.leads);

    // Comparativo entre unidades
    const venueRows: VenueRow[] = venueIds.length > 1
      ? venueIds.map(id => {
          const vLeads = scopedLeads.filter(l => l.venueId === id);
          const created = vLeads.filter(l => inRange(l.createdAt, current));
          const vSales = sales.filter(x => x.venueId === id);
          const soldCur = salesIn(current, vSales);
          const revenue = sumSales(soldCur);
          const closingsTotal = soldCur.length;
          return {
            id,
            name: venues.find(v => v.id === id)?.name || 'Negócio',
            leads: created.length,
            closings: closingsTotal,
            revenue,
            revenuePrev: sumSales(salesIn(compared, vSales)),
            conversion: created.length > 0 ? (created.filter(isClosed).length / created.length) * 100 : 0,
            avgTicket: closingsTotal > 0 ? revenue / closingsTotal : 0,
          };
        }).sort((a, b) => b.revenue - a.revenue)
      : [];

    /* Podio de Closers (+ SDR parceiro) */
    const agentNames = new Map(agentStats.map(a => [a.agent_id, a.agent_name]));
    const nameOf = (id?: string, fallback?: string) => collaborators.find(c => c.id === id)?.name || agentNames.get(id || '') || fallback || 'Sem nome';
    // avatar de IA não vem na lista de colaboradores do portal: a foto e a marca de IA saem daqui
    const isBot = (id?: string) => !!id && (agentNames.has(id) || agentIds.includes(id));
    const photoOf = (id?: string) => (id ? agentPhotos[id] || collaborators.find(c => c.id === id)?.avatarUrl : undefined);
    const closerMap = new Map<string, CloserRank & { partners: Map<string, number> }>();
    const ensureCloser = (id: string, name: string) => {
      let row = closerMap.get(id);
      if (!row) {
        row = { id, name, revenue: 0, closings: 0, revenuePrev: 0, closingsPrev: 0, topSdrName: null, topSdrCount: 0, partners: new Map() };
        closerMap.set(id, row);
      }
      return row;
    };
    sales.forEach(x => {
      if (!x.closerId) return;
      const inCur = inRange(x.day, current);
      const inPrev = inRange(x.day, compared);
      if (!inCur && !inPrev) return;
      const row = ensureCloser(x.closerId, nameOf(x.closerId, leadById.get(x.leadId)?.closerName));
      if (inCur) {
        row.closings += 1;
        row.revenue += x.total;
        if (x.sdrId && x.sdrId !== x.closerId) row.partners.set(x.sdrId, (row.partners.get(x.sdrId) || 0) + 1);
      }
      if (inPrev) { row.closingsPrev += 1; row.revenuePrev += x.total; }
    });
    const closers: CloserRank[] = [...closerMap.values()]
      .map(({ partners, ...row }) => {
        const top = [...partners.entries()].sort((a, b) => b[1] - a[1])[0];
        return {
          ...row, topSdrName: top ? nameOf(top[0]) : null, topSdrCount: top ? top[1] : 0,
          avatarUrl: photoOf(row.id), isAgent: isBot(row.id),
        };
      })
      .filter(r => r.closings > 0)
      .sort((a, b) => b.revenue - a.revenue || b.closings - a.closings);

    /* Podio de SDRs */
    const sdrMap = new Map<string, SdrRank>();
    const ensureSdr = (id: string, name: string) => {
      let row = sdrMap.get(id);
      if (!row) {
        row = {
          id, name, visits: 0, tastings: 0, appointments: 0, appointmentsPrev: 0, booked: 0, bookedPrev: 0, closingParticipations: 0,
          qualified: 0, scheduledLeads: 0, attendedFinished: 0, attendedDone: 0,
          qualToSchedRate: null, schedToAttendRate: null, closingRate: null, score: null, ranked: false,
        };
        sdrMap.set(id, row);
      }
      return row;
    };
    salesIn(current).forEach(x => {
      if (x.sdrId && collaborators.some(c => c.id === x.sdrId)) ensureSdr(x.sdrId, nameOf(x.sdrId)).closingParticipations += 1;
    });
    // Marcados e realizados: creditados ao SDR gravado no agendamento
    events.forEach(e => {
      // o agente de IA que marcou leva o credito; o SDR humano fica de apoio
      const creditId = e.bookedById && agentNames.has(e.bookedById) ? e.bookedById : e.sdrId;
      if (!creditId || !(collaborators.some(c => c.id === creditId) || agentNames.has(creditId))) return;
      const row = () => ensureSdr(creditId, nameOf(creditId));
      if (e.booked && inRange(e.createdAt, current)) row().booked += 1;
      if (e.booked && inRange(e.createdAt, compared)) row().bookedPrev += 1;
      if (e.done && inRange(e.date, current)) { const r = row(); r[e.type === 'visit' ? 'visits' : 'tastings'] += 1; r.appointments += 1; }
      if (e.done && inRange(e.date, compared)) row().appointmentsPrev += 1;
      if (e.finished && inRange(e.date, current)) { const r = row(); r.attendedFinished += 1; if (e.done) r.attendedDone += 1; }
    });
    // Qualificados e agendados: coorte de leads do SDR criados na janela
    jCur.base.forEach(l => {
      if (!l.sdrId) return;
      const owner = creditFor(l.id, l.sdrId);
      const r = ensureSdr(owner, nameOf(owner, owner === l.sdrId ? l.sdrName : undefined));
      r.qualified += 1;
      if (wasScheduled(l)) r.scheduledLeads += 1;
    });
    // Nota do SDR (regra unica com o Modo TV, em utils/sdrScore). Fica no calculo, nao e exibida.
    const sdrs = rankSdrs([...sdrMap.values()])
      .map(r => ({ ...r, isAgent: isBot(r.id), avatarUrl: photoOf(r.id) }));

    /* Linhas por colaborador (TMA, entregas, progresso da meta individual) */
    const inVenueScope = (c: (typeof collaborators)[number]): boolean =>
      !c.venueId || c.venueId === 'all' || venueIds.includes(c.venueId) || (c.venueIds || []).some(id => venueIds.includes(id));
    // Quem a equipe dos funis comerciais da unidade aponta como SDR ou Closer sempre conta, seja qual for o cargo no cadastro
    const scopeFunnels = funnels.filter(f => !f.isPostSale && venueIds.some(v => f.venueId === v || (f.sharedVenueIds || []).includes(v)));
    const sdrLinked = new Set(scopeFunnels.flatMap(f => [...(f.teamMemberIds || []), ...(f.assignedSdrIds || []), ...Object.values(f.venueDistributionConfig || {}).flatMap(v => v?.assignedSdrIds || [])]));
    const closerLinked = new Set(scopeFunnels.flatMap(f => f.closerIds || []));
    const linkedIds = new Set([...sdrLinked, ...closerLinked]);
    // O cargo no cadastro e generico (crm, admin...): SDR e Closer vem da equipe dos funis comerciais da unidade
    const roleFlags = (c: (typeof collaborators)[number]) => {
      const base = venueIds.reduce(
        (acc, vid) => { const r = getCommercialRolesInVenue(funnels, vid, c); return { sdr: acc.sdr || r.sdr, closer: acc.closer || r.closer }; },
        { sdr: false, closer: false },
      );
      return { sdr: base.sdr || sdrLinked.has(c.id), closer: base.closer || closerLinked.has(c.id) };
    };
    // Só entra na Equipe quem está vinculado a um funil comercial das unidades do escopo (quando os funis definem equipe)
    const scopedCollabs = collaborators.filter(c => {
      if (!c.active || !inVenueScope(c)) return false;
      if (linkedIds.size > 0 && !linkedIds.has(c.id)) return false;
      const f = roleFlags(c);
      return f.sdr || f.closer;
    });
    const leadsByCloser = new Map<string, Lead[]>();
    const leadsBySdr = new Map<string, Lead[]>();
    scopedLeads.forEach(l => {
      if (l.closerId) { const a = leadsByCloser.get(l.closerId); if (a) a.push(l); else leadsByCloser.set(l.closerId, [l]); }
      const sdr = l.sdrId ? creditFor(l.id, l.sdrId) : '';
      if (sdr) { const a = leadsBySdr.get(sdr); if (a) a.push(l); else leadsBySdr.set(sdr, [l]); }
    });
    const commercialIds = new Set(scopedCollabs.map(c => c.id));
    const agentIdSet = new Set(agentStats.map(a => a.agent_id));
    const leadOf = new Map(scopedLeads.map(l => [l.id, l]));
    const soldLeads = new Set(salesIn(current).map(x => x.leadId));
    const lostBy = (id: string) => [...new Set(takeovers.filter(t => t.sdrId === id).map(t => t.leadId))].map(x => leadOf.get(x)).filter(Boolean) as Lead[];
    const personLists = (id: string) => {
      // o agendamento marcado pelo agente e dele, nao do SDR de apoio
      const own = events.filter(e => (e.bookedById && agentIdSet.has(e.bookedById) ? e.bookedById : e.sdrId) === id);
      const noShow = own.filter(e => e.status === 'no_show' && inRange(e.date, current));
      return {
        booked: own.filter(e => e.booked && inRange(e.createdAt, current)),
        attended: own.filter(e => e.done && inRange(e.date, current)),
        noShow,
        rebooked: noShow.filter(n => events.some(o => o !== n && o.leadId === n.leadId && !/cancel/i.test(o.status) && String(o.date) > String(n.date))),
        closerAttended: [...new Set(events.filter(e => e.done && inRange(e.date, current) && leadOf.get(e.leadId)?.closerId === id).map(e => e.leadId))],
        closerSold: [...new Set(events.filter(e => e.done && inRange(e.date, current) && leadOf.get(e.leadId)?.closerId === id && soldLeads.has(e.leadId)).map(e => e.leadId))],
      };
    };
    const collabRows: CollaboratorRow[] = scopedCollabs.map(c => {
      const flags = roleFlags(c);
      const isCloser = flags.closer && (!flags.sdr || (leadsByCloser.get(c.id)?.length || 0) >= (leadsBySdr.get(c.id)?.length || 0));
      const mySales = sales.filter(x => x.closerId === c.id);
      const closedMine = salesIn(current, mySales);
      const deliveries = isCloser
        ? closedMine.length
        : (sdrMap.get(c.id)?.appointments ?? 0);
      const deliveriesPrev = isCloser
        ? salesIn(compared, mySales).length
        : (sdrMap.get(c.id)?.appointmentsPrev ?? 0);
      const g = c.goals;
      let goalPct: number | null = null;
      let goalDetail: string | null = null;
      const money = (v: number) => v.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL', maximumFractionDigits: 0 });

      // Metas do novo modelo: uma pessoa em varias unidades vira um unico card (soma das metas de cada unidade,
      // proporcionais aos dias da janela em cada periodo).
      const plan = { revenue: 0, closings: 0, appointments: 0, response: [] as number[] };
      collabGoals.forEach(cg => {
        if (cg.collaboratorId !== c.id || !venueIds.includes(cg.venueId)) return;
        const p = goalPeriods.find(x => x.id === cg.periodId);
        if (!p) return;
        const od = overlapDays(p, toISO(current.start), toISO(current.end));
        if (od <= 0) return;
        const share = od / periodDays(p);
        if (cg.metric === 'revenue') plan.revenue += cg.targetValue * share;
        else if (cg.metric === 'closings') plan.closings += cg.targetValue * share;
        else if (cg.metric === 'appointments') plan.appointments += cg.targetValue * share;
        else plan.response.push(cg.targetValue);
      });
      const hasPlan = plan.revenue > 0 || plan.closings > 0 || plan.appointments > 0;
      const planResponse = plan.response.length ? Math.round(plan.response.reduce((a, b) => a + b, 0) / plan.response.length) : null;
      if (hasPlan) {
        const revenueMine = sumSales(closedMine);
        if (plan.revenue > 0) {
          goalPct = Math.round((revenueMine / plan.revenue) * 100);
          goalDetail = `${money(revenueMine)} de ${money(plan.revenue)}`;
        } else if (plan.closings > 0) {
          goalPct = Math.round((closedMine.length / plan.closings) * 100);
          goalDetail = `${closedMine.length} de ${Math.round(plan.closings * 10) / 10} contratos`;
        } else {
          goalPct = Math.round((deliveries / plan.appointments) * 100);
          goalDetail = `${deliveries} de ${Math.round(plan.appointments * 10) / 10} agendamentos`;
        }
      } else if (g) {
        const revenueMine = sumSales(closedMine);
        // Metas individuais mensais dividem pelos dias reais de cada mes; semanais por 7 dias.
        const scale = Math.max(g.cycle === 'weekly' ? rangeDays(current) / 7 : monthsEquivalent(current), 0.0001);
        if (g.revenueTarget) {
          goalPct = Math.round((revenueMine / (g.revenueTarget * scale)) * 100);
          goalDetail = `${money(revenueMine)} de ${money(g.revenueTarget * scale)}`;
        } else if (g.closingsTarget) {
          goalPct = Math.round((closedMine.length / (g.closingsTarget * scale)) * 100);
          goalDetail = `${closedMine.length} de ${Math.round(g.closingsTarget * scale * 10) / 10} contratos`;
        } else if (g.leadsTarget) {
          goalPct = Math.round((deliveries / (g.leadsTarget * scale)) * 100);
          goalDetail = `${deliveries} de ${Math.round(g.leadsTarget * scale * 10) / 10} agendamentos`;
        }
      }
      return {
        id: c.id,
        name: c.name,
        role: c.role,
        avatarUrl: c.avatarUrl,
        avgResponseMinutes: respCur.byResponder.get(c.id)?.avgFirst ?? null,
        avgReplyMinutes: respCur.byResponder.get(c.id)?.avgAll ?? null,
        deliveries,
        deliveriesLabel: isCloser ? 'fechamentos' : 'agendamentos',
        goals: g,
        goalPct,
        responseTarget: planResponse || g?.responseTimeTargetMinutes || responseTarget,
        activeMinutes: usage.byId[c.id]?.onDays ? usage.byId[c.id].seconds / 60 : null,
        activeDays: usage.byId[c.id]?.onDays ?? 0,
        productiveMinutes: usage.byId[c.id]?.prDays ? usage.byId[c.id].productive / 60 : null,
        productivePerDay: usage.byId[c.id]?.prDays ? usage.byId[c.id].productive / 60 / usage.byId[c.id].prDays : null,
        productiveShare: (() => {
          const both = (usage.byId[c.id]?.days || []).filter(d => d.online !== null && d.productive !== null);
          const online = both.reduce((a, d) => a + (d.online || 0), 0);
          return online ? Math.min(100, (both.reduce((a, d) => a + (d.productive || 0), 0) / online) * 100) : null;
        })(),
        messages: presence[c.id]?.messages ?? 0,
        conversations: presence[c.id]?.conversations ?? 0,
        deliveriesPrev,
        avgResponsePrev: respPrev.byResponder.get(c.id)?.avgFirst ?? null,
        goalDetail,
        isSdr: flags.sdr,
        isCloser: flags.closer,
        cargo: jobRoleLabels(c, customRoles, roleAliases).join(' · '),
        isManager: (c.jobRoles || []).some(r => r.includes(':gerente')),
        stats: (() => {
          const p = personLists(c.id);
          const mine = salesIn(current, mySales);
          return {
            booked: p.booked.length, bookedLeads: new Set(p.booked.map(e => e.leadId)).size,
            attended: p.attended.length, noShow: p.noShow.length, rebooked: p.rebooked.length,
            closerAttended: p.closerAttended.length, closerSold: p.closerSold.length,
            sales: mine.length, revenue: sumSales(mine),
            lostToAgent: lostBy(c.id).length,
          };
        })(),
      };
    });

    /* ───── Detalhe de cada número (mesmas listas e regras usadas acima) ───── */
    const stageLabel = (l: Lead): string => {
      const f = funnels.find(x => x.id === l.funnelId);
      return f?.stages?.find(st => st.id === l.stage)?.name || String(l.stage || '');
    };
    // nome do lead (nunca o campo do aniversariante, que vem como "Indicação Externa" quando ninguém preencheu)
    const leadLabel = (l: Lead) => {
      const pick = [l.name, l.debutanteName].map(v => (v || '').trim()).find(v => v && !/^(indica[cç][aã]o externa|whatsapp direto|sem indica[cç][aã]o|direto|teste)$/i.test(v));
      return pick || l.phone || 'Lead sem nome';
    };
    const face = (id?: string) => {
      const name = id ? nameOf(id, '') : '';
      return name ? { photo: photoOf(id), photoName: name, ai: isBot(id) } : {};
    };
    // responsável pelo lead: o agente, quando o atendimento está com ele (o SDR fica de apoio); senão SDR ou Closer
    const responsibleOf = (l?: Lead) => (l ? agentTouch.bot.get(l.id) || l.sdrId || l.closerId : undefined);
    const leadItem = (l: Lead, extra: Partial<DrillItem> = {}): DrillItem => ({
      id: l.id, leadId: l.id, name: leadLabel(l), detail: [stageLabel(l), l.source ? String(l.source) : ''].filter(Boolean).join(' · '),
      when: l.createdAt, who: nameOf(responsibleOf(l), '') || l.sdrName || undefined, ...face(responsibleOf(l)), ...extra,
    });
    const saleItem = (x: Sale): DrillItem => {
      const l = allLeadById.get(x.leadId);
      // o nome vem do lead; contrato criado direto no sistema nao tem lead, entao vale o nome do cadastro do contrato
      const seller = x.closerId || l?.closerId || x.sdrId || l?.sdrId;
      return { id: x.key, leadId: l?.id, name: (l ? leadLabel(l) : '') || x.name || 'Contrato sem nome', detail: l ? 'Contrato fechado' : 'Contrato fechado · sem lead vinculado', when: x.day, who: nameOf(seller, '') || undefined, value: x.total, ...face(seller) };
    };
    const timeByAppt = new Map<string, string>();
    appointments.forEach(a => { const type = commitmentType(a.category, a.commitmentType); if (type && a.leadId && a.time) timeByAppt.set(`${a.leadId}|${type}|${a.date}`, a.time); });
    const shortDay = (v?: string) => { if (!v) return ''; const d = new Date(v.length <= 10 ? `${v}T12:00:00` : v); return Number.isNaN(d.getTime()) ? '' : d.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' }); };
    const eventItem = (e: (typeof events)[number]): DrillItem => {
      const l = allLeadById.get(e.leadId);
      const byId = e.bookedById || e.sdrId || l?.sdrId || '';
      const by = nameOf(byId, '');
      const time = timeByAppt.get(`${e.leadId}|${e.type}|${e.date}`);
      return {
        id: `${e.leadId}|${e.type}|${e.date}|${e.createdAt}`, leadId: l?.id, name: l ? leadLabel(l) : 'Lead não encontrado',
        detail: [e.type === 'visit' ? 'Visita comercial' : 'Degustação', `para ${shortDay(e.date)}${time ? ` às ${time.slice(0, 5)}` : ''}`,
          `marcado em ${shortDay(e.createdAt)}${by && by !== 'Sem nome' ? ` por ${by}` : ''}`].join(' · '),
        when: e.date, hideWhen: true, ...face(byId),
      };
    };
    const byWhenDesc = (a: DrillItem, b: DrillItem) => String(b.when || '').localeCompare(String(a.when || ''));
    const mk = (title: string, items: DrillItem[], extra: Partial<DrillResult> = {}): DrillResult => ({ title, items: [...items].sort(byWhenDesc), ai: items.length > 0 && items.every(i => i.ai), ...extra });
    const doneCur = events.filter(e => e.done && inRange(e.date, current));
    // Periodo x origem: o que aconteceu no periodo, conforme o lead tenha sido criado dentro ou antes dele
    const originOf = (leadId?: string): 'in' | 'before' | 'none' => {
      const l = leadId ? allLeadById.get(leadId) : undefined;
      if (!l) return 'none';
      return inRange(l.createdAt, current) ? 'in' : (new Date(l.createdAt).getTime() < current.start.getTime() ? 'before' : 'none');
    };
    const salesCur = salesIn(current);
    const originMetrics: { id: string; label: string; ev?: (e: (typeof events)[number]) => boolean; sale?: boolean; money?: boolean }[] = [
      { id: 'booked', label: bySegment('Visitas e degustações marcadas', 'Reuniões e visitas marcadas'), ev: e => e.booked && inRange(e.createdAt, current) },
      { id: 'scheduled', label: 'Agendadas no período', ev: e => inRange(e.date, current) && !isCanc(e) && !isResched(e) },
      { id: 'done', label: 'Realizadas', ev: e => e.done && inRange(e.date, current) },
      { id: 'closings', label: 'Contratos fechados', sale: true },
      { id: 'revenue', label: 'Faturamento', sale: true, money: true },
    ];
    const originRows = originMetrics.map(m => {
      const list: { leadId?: string; value: number }[] = m.sale ? salesCur.map(x => ({ leadId: x.leadId, value: x.total || 0 })) : events.filter(m.ev!).map(e => ({ leadId: e.leadId, value: 0 }));
      const pick = (o: string) => list.filter(x => originOf(x.leadId) === o);
      const inP = pick('in'); const bef = pick('before');
      return { id: m.id, label: m.label, fromPeriod: inP.length, fromBefore: bef.length, noLead: list.length - inP.length - bef.length, money: m.money, moneyPeriod: inP.reduce((a, x) => a + x.value, 0), moneyBefore: bef.reduce((a, x) => a + x.value, 0) };
    });
    // Base trabalhada: leads de antes do periodo com algum movimento nele (conversa, agendamento ou venda)
    const touchedBefore = new Set<string>();
    Object.entries(presence).filter(([id]) => !agentIds.includes(id)).forEach(([, p]) => (p.leadIds || []).forEach(id => { if (originOf(id) === 'before') touchedBefore.add(id); }));
    events.filter(e => (e.booked && inRange(e.createdAt, current)) || inRange(e.date, current)).forEach(e => { if (originOf(e.leadId) === 'before') touchedBefore.add(e.leadId); });
    salesCur.forEach(x => { if (x.leadId && originOf(x.leadId) === 'before') touchedBefore.add(x.leadId); });
    const monthName = (iso: string) => { const d = new Date(iso); return Number.isNaN(d.getTime()) ? 'Sem data' : d.toLocaleDateString('pt-BR', { month: 'short', year: '2-digit' }).replace('.', ''); };
    const byMonthMap = new Map<string, { label: string; count: number; key: string }>();
    touchedBefore.forEach(id => { const l = allLeadById.get(id); if (!l) return; const key = String(l.createdAt).slice(0, 7); const cur = byMonthMap.get(key) || { label: monthName(l.createdAt), count: 0, key }; cur.count += 1; byMonthMap.set(key, cur); });
    // Jornada: dias da entrada do lead ate o fechamento (a base e o lead ganho: contrato nao guarda o lead de origem)
    const closeRows = salesCur.map(x => {
      const l = x.leadId ? allLeadById.get(x.leadId) : undefined;
      if (!l) return null;
      const days = Math.max(0, (Date.parse(`${String(x.day).slice(0, 10)}T12:00:00`) - Date.parse(l.createdAt)) / 86400000);
      return Number.isFinite(days) ? { x, l, days: Math.round(days * 10) / 10 } : null;
    }).filter(Boolean) as { x: Sale; l: Lead; days: number }[];
    const medianOf = (arr: number[]) => { if (!arr.length) return null; const t = [...arr].sort((p, q) => p - q); const m = Math.floor(t.length / 2); return t.length % 2 ? t[m] : (t[m - 1] + t[m]) / 2; };
    const BANDS: { id: string; label: string; test: (d: number) => boolean }[] = [
      { id: 'b7', label: 'Até 7 dias', test: d => d <= 7 }, { id: 'b30', label: '8 a 30 dias', test: d => d > 7 && d <= 30 },
      { id: 'b90', label: '31 a 90 dias', test: d => d > 30 && d <= 90 }, { id: 'b91', label: 'Mais de 90 dias', test: d => d > 90 },
    ];
    const groupMedian = <K extends string>(keyOf: (r: { x: Sale; l: Lead }) => K) => {
      const m = new Map<K, number[]>(); closeRows.forEach(r => { const k = keyOf(r); m.set(k, [...(m.get(k) || []), r.days]); });
      return [...m.entries()].map(([k, v]) => ({ k, n: v.length, median: Math.round((medianOf(v) || 0) * 10) / 10 })).sort((p, q) => q.n - p.n);
    };
    const closeTimes: CloseTimes = {
      n: closeRows.length,
      median: medianOf(closeRows.map(r => r.days)),
      mean: closeRows.length ? closeRows.reduce((a, r) => a + r.days, 0) / closeRows.length : null,
      fastest: closeRows.length ? Math.min(...closeRows.map(r => r.days)) : null,
      slowest: closeRows.length ? Math.max(...closeRows.map(r => r.days)) : null,
      bands: BANDS.map(b => ({ id: b.id, label: b.label, count: closeRows.filter(r => b.test(r.days)).length })),
      byCloser: groupMedian(r => (r.x.closerId || r.l.closerId || '') as string).filter(g => g.k).slice(0, 8).map(g => ({ id: g.k, name: nameOf(g.k), n: g.n, median: g.median })),
      bySource: groupMedian(r => String(r.l.source || 'nao_informada')).slice(0, 8).map(g => ({ label: g.k, n: g.n, median: g.median })),
      scopedLeadIds: scopedLeads.map(l => l.id),
    };
    const originSplit: OriginSplit = { rows: originRows, base: { total: touchedBefore.size, byMonth: [...byMonthMap.values()].sort((a, b) => b.key.localeCompare(a.key)).slice(0, 12).map(({ label, count }) => ({ label, count })) } };
    const leadsIn = (list: Lead[], title: string, note?: string) => mk(title, list.map(l => leadItem(l)), { note });
    // tempo de resposta separado pelo horario em que o cliente escreveu
    const bandPairs = (band: 'biz' | 'off') => teamPairs.filter(p => {
      const hour = new Date(p.clientAt).getHours();
      return p.replyAt >= current.start.getTime() && p.replyAt <= current.end.getTime() && (band === 'biz') === (hour >= 8 && hour < 20);
    });
    // pop-up sobre um avatar de IA: cabeçalho roxo
    const drill: DrillFn = (key) => {
      const result = drillOf(key);
      if (!result) return null;
      const [kind, id] = key.split('|');
      const who = kind === 'rec' ? id?.replace(/^p:/, '') : id;
      return kind === 'agent' || isBot(who) ? { ...result, ai: true } : result;
    };
    const drillOf: DrillFn = (key) => {
      const [kind, a, b, c] = key.split('|');
      switch (kind) {
        case 'ev': {
          // ev|<tipo>|<o que>|<periodo ou hoje>
          const list = apptList((a as ApptKind) || 'all');
          const today = c === 'today';
          const inScope = (e: (typeof events)[number]) => today ? String(e.date || '').slice(0, 10) === todayISO : inRange(e.date, current);
          const label = a === 'tasting' ? 'Degustações' : a === 'visit' ? bySegment('Visitas', 'Reuniões e visitas') : bySegment('Visitas e degustações', 'Reuniões e visitas');
          const when = today ? 'de hoje' : 'do período';
          const statusText = (e: (typeof events)[number]) => isResched(e) ? `${isNoShow(e) ? `não compareceu${e.afterResched ? ' após remarcação' : ''}, ` : ''}remarcado${e.movedTo ? ` para ${e.movedTo.slice(0, 10).split('-').reverse().slice(0, 2).join('/')}` : ''}` : isNoShow(e) ? (e.afterResched ? 'não compareceu após remarcação' : 'não compareceu') : isCanc(e) ? 'cancelado' : e.done ? (e.afterResched ? 'compareceu após remarcação' : 'realizado') : 'agendado';
          const withStatus = (e: (typeof events)[number]): DrillItem => { const it = eventItem(e); return { ...it, detail: `${it.detail} · ${statusText(e)}` }; };
          const pick: Record<string, [string, (e: (typeof events)[number]) => boolean]> = {
            scheduled: ['agendadas', e => inScope(e) && !isCanc(e) && !isResched(e)],
            done: ['realizadas', e => inScope(e) && e.done],
            noshow: ['sem comparecimento', e => inScope(e) && isNoShow(e)],
            canceled: ['canceladas', e => inScope(e) && isCanc(e) && !e.moved],
            resched: ['remarcadas', e => inScope(e) && isResched(e)],
            pending: ['ainda por acontecer', e => inScope(e) && !e.finished && !isCanc(e) && !isResched(e)],
          };
          if (b === 'booked') return mk(`${label} marcadas no período`, list.filter(e => e.booked && inRange(e.createdAt, current)).map(e => ({ ...withStatus(e), when: e.createdAt })), { note: 'Data = quando foi marcado.' });
          const hit = pick[b];
          if (!hit) return null;
          return mk(`${label} ${hit[0]} ${when}`, list.filter(hit[1]).map(withStatus));
        }
        case 'org': {
          // org|<metrica>|<in ou before>
          const m = originMetrics.find(x => x.id === a);
          if (!m) return null;
          const which = b === 'in' ? 'in' : 'before';
          const title = `${m.label} de leads ${which === 'in' ? 'criados no período' : 'de meses anteriores'}`;
          if (m.sale) return mk(title, salesCur.filter(x => originOf(x.leadId) === which).map(saleItem), { sumValue: true });
          return mk(title, events.filter(m.ev!).filter(e => originOf(e.leadId) === which).map(eventItem));
        }
        case 'jt': {
          const band = BANDS.find(x => x.id === a);
          const rows = band ? closeRows.filter(r => band.test(r.days)) : closeRows;
          return mk(band ? `Fechados em ${band.label.toLowerCase()}` : 'Vendas e tempo até fechar', rows.map(r => ({ ...saleItem(r.x), detail: `${r.days.toLocaleString('pt-BR')} dias da entrada ao fechamento` })), { sumValue: true, note: 'Dias entre a criação do lead e o fechamento.' });
        }
        case 'rec': {
          // rec|<todos, equipe, sozinho, andou, agendou, ganho, perdido, aberto, pessoa:<id>>
          const pickers: Record<string, [string, (r: (typeof recDetail)[number]) => boolean]> = {
            all: ['Leads recuperados no período', () => true], team: ['Voltaram depois de mensagem nossa', r => r.prompted], alone: ['Voltaram por conta própria', r => !r.prompted],
            moved: ['Recuperados que andaram no funil', r => r.moved_after], sched: ['Recuperados que agendaram', r => r.scheduledAfter],
            won: ['Recuperados que fecharam', r => r.status === 'won'], lost: ['Recuperados que foram para perdido', r => r.status === 'lost'], open: ['Recuperados ainda em aberto', r => r.status === 'open'],
          };
          const byPerson = a.startsWith('p:') ? a.slice(2) : '';
          const hit = byPerson ? [`Recuperados por ${nameOf(byPerson)}`, (r: (typeof recDetail)[number]) => r.byId === byPerson] as [string, (r: (typeof recDetail)[number]) => boolean] : pickers[a];
          if (!hit) return null;
          return mk(hit[0], recDetail.filter(hit[1]).map(r => leadItem(r.lead as Lead, { when: r.returned_at, detail: `voltou após ${r.gap_hours >= 48 ? `${Math.round(r.gap_hours / 24)} dias` : `${r.gap_hours} h`} sem falar${r.byId ? ` · ${nameOf(r.byId, r.by_name || undefined)}` : ''}` })), { note: 'Recuperação = lead parado há mais de 72 horas que voltou a conversar. Data = quando voltou.' });
        }
        case 'base': return leadsIn([...touchedBefore].map(id => allLeadById.get(id)).filter(Boolean) as Lead[], 'Base trabalhada: leads de meses anteriores com movimento no período', 'Conversa enviada, agendamento ou venda dentro do período.');
        case 'leads': return leadsIn(cohort, 'Leads criados no período');
        case 'closings': return mk('Contratos fechados no período', salesIn(current).map(saleItem), { sumValue: true });
        case 'revenue': return mk('Faturamento: contratos fechados no período', salesIn(current).map(saleItem), { sumValue: true });
        case 'avgTicket': return mk('Contratos usados no ticket médio', salesIn(current).map(saleItem), { sumValue: true });
        case 'cycle': return mk('Contratos usados no ciclo de venda', salesIn(current).map(saleItem), { sumValue: true, note: 'Ciclo = dias entre a criação do lead e o fechamento.' });
        case 'appointments': return mk('Agendamentos realizados', doneCur.map(eventItem));
        case 'visits': return mk('Visitas realizadas', doneCur.filter(e => e.type === 'visit').map(eventItem));
        case 'tastings': return mk('Degustações realizadas', doneCur.filter(e => e.type === 'tasting').map(eventItem));
        case 'booked': return mk(bySegment('Visitas e degustações marcadas no período', 'Reuniões e visitas marcadas no período'), events.filter(e => e.booked && inRange(e.createdAt, current)).map(e => ({ ...eventItem(e), when: e.createdAt })), { note: 'Data = quando foi marcado.' });
        case 'show': return mk('Compromissos finalizados (realizados, faltas e cancelados)', events.filter(e => e.finished && inRange(e.date, current)).map(e => ({ ...eventItem(e), detail: `${e.type === 'visit' ? 'Visita' : 'Degustação'} · ${e.done ? 'realizado' : 'não realizado'}` })));
        case 'conversion': return leadsIn(cohort, 'Leads criados no período', `${cohort.filter(isClosed).length} deles viraram contrato.`);
        case 'response': {
          const fmt = (m: number | null | undefined) => m === null || m === undefined ? '—' : m >= 60 ? `${Math.floor(m / 60)}h ${Math.round(m % 60)}min` : `${Math.round(m)}min`;
          const inCur = (p: ResponsePair) => p.replyAt >= current.start.getTime() && p.replyAt <= current.end.getTime();
          const both = (list: ResponsePair[]) => `1ª resposta ${fmt(median(list.filter(p => p.isFirst).map(p => p.minutes)))} · tempo de resposta ${fmt(median(list.filter(p => !p.isFirst).map(p => p.minutes)))} · ${list.length} respostas`;
          const isAgentPair = (p: ResponsePair) => agentIds.includes(p.responderId || '');
          const groups: DrillItem[] = [
            { id: 'who:people', name: 'Pessoas', detail: both(teamPairs.filter(p => inCur(p) && !isAgentPair(p))) },
            { id: 'who:agents', name: 'Avatares de IA', ai: true, detail: both(teamPairs.filter(p => inCur(p) && isAgentPair(p))) },
            { id: 'band:biz', name: 'Cliente escreveu das 8h às 20h', detail: both(bandPairs('biz')), drill: 'band|biz' },
            { id: 'band:off', name: 'Cliente escreveu das 20h às 8h', detail: both(bandPairs('off')), drill: 'band|off' },
            { id: 'slow', name: 'Respostas que passaram de 1h', detail: `${teamPairs.filter(p => inCur(p) && p.minutes > 60).length} no período`, drill: 'slow' },
          ];
          const items: DrillItem[] = [...respCur.byResponder.entries()].map(([id, r]) => {
            const row = collabRows.find(x => x.id === id);
            const target = row?.responseTarget ? ` · meta ${fmt(row.responseTarget)}` : '';
            const isPerson = collaborators.some(c => c.id === id);
            return { id: `resp:${id}`, ...face(id), ai: isBot(id), name: isPerson ? nameOf(id) : agentNames.get(id) || 'Avatar de IA', detail: `1ª resposta ${fmt(r.avgFirst)} · tempo de resposta ${fmt(r.avgAll)} · ${r.pairs} respostas${target}`, drill: `resp|${id}`, sort: r.avgFirst ?? 1e9 } as DrillItem & { sort: number };
          }).sort((a: any, b: any) => a.sort - b.sort);
          return { title: 'Tempo de resposta (típico)', items: [...groups, ...items], note: `Tempo típico (mediana). Pessoas: só das 8h às 20h. Avatares de IA: tempo real.` };
        }
        case 'slow': {
          const mins = (m: number) => `${Math.floor(m / 60)}h ${Math.round(m % 60)}min`;
          const items = teamPairs.filter(p => p.minutes > 60 && p.replyAt >= current.start.getTime() && p.replyAt <= current.end.getTime())
            .map((p, i) => { const l = allLeadById.get(p.leadId); return l ? { ...leadItem(l, { detail: `levou ${mins(p.minutes)} · ${nameOf(p.responderId, '')}`, when: new Date(p.clientAt).toISOString() }), id: `slow:${p.leadId}:${i}` } : null; }).filter(Boolean) as DrillItem[];
          return mk('Respostas que passaram de 1h', items);
        }
        case 'tm': {
          const [, person, what] = key.split('|');
          const p = personLists(person);
          if (what === 'lost') return leadsIn(lostBy(person), 'Leads que o avatar assumiu por demora', 'Conversa parada ou follow-up não feito no prazo. Fora do expediente não conta.');
          if (what === 'closerAttended' || what === 'closerSold') return leadsIn(p[what].map(id => leadOf.get(id)).filter(Boolean) as Lead[], what === 'closerSold' ? 'Compareceram e compraram' : 'Atendidos que compareceram');
          const names = { booked: 'Agendamentos marcados', attended: 'Compareceram', noShow: 'Não compareceram', rebooked: 'Faltas remarcadas' } as const;
          return mk(names[what as keyof typeof names] || '', (p[what as keyof typeof names] || []).map(eventItem));
        }
        case 'band': {
          const mins = (m: number) => m >= 60 ? `${Math.floor(m / 60)}h ${Math.round(m % 60)}min` : `${Math.round(m)}min`;
          const byLead = new Map<string, number[]>();
          bandPairs(a as 'biz' | 'off').forEach(p => { const list = byLead.get(p.leadId); if (list) list.push(p.minutes); else byLead.set(p.leadId, [p.minutes]); });
          const items = [...byLead.entries()].map(([leadId, list]) => ({ leadId, avg: median(list) || 0, n: list.length }))
            .sort((x, y) => y.avg - x.avg)
            .map(x => { const l = allLeadById.get(x.leadId); return l ? leadItem(l, { detail: `típico de ${mins(x.avg)} em ${x.n} respostas` }) : null; }).filter(Boolean) as DrillItem[];
          return mk(a === 'biz' ? 'Conversas no horário comercial' : 'Conversas fora do expediente', items);
        }
        case 'resp': {
          const mins = (m: number) => m >= 60 ? `${Math.floor(m / 60)}h ${Math.round(m % 60)}min` : `${Math.round(m)}min`;
          const mine = responsePairs.filter(p => p.responderId === a && p.isFirst && p.replyAt >= current.start.getTime() && p.replyAt <= current.end.getTime());
          const byLead = new Map<string, number>();
          mine.forEach(p => { if (!byLead.has(p.leadId) || p.minutes < (byLead.get(p.leadId) as number)) byLead.set(p.leadId, p.minutes); });
          const items = [...byLead.entries()].map(([leadId, m]) => { const l = allLeadById.get(leadId); return l ? leadItem(l, { detail: `1ª resposta em ${mins(m)}` }) : null; }).filter(Boolean) as DrillItem[];
          return mk(`Conversas medidas de ${collaborators.some(c => c.id === a) ? nameOf(a) : 'Avatar de IA'}`, items);
        }
        case 'conv': case 'msgs': {
          const ids = presence[a]?.leadIds || [];
          const items = ids.map(id => allLeadById.get(id)).filter(Boolean).map(l => leadItem(l as Lead));
          return mk(kind === 'conv' ? `Conversas atendidas por ${nameOf(a)}` : `Conversas com mensagens enviadas por ${nameOf(a)}`, items, { note: kind === 'msgs' ? `${presence[a]?.messages || 0} mensagens ao todo nestas conversas.` : undefined });
        }
        case 'loss': return leadsIn(lostCohort, 'Leads perdidos do período');
        case 'j': {
          const map: Record<string, [string, Lead[]]> = {
            captured: ['Leads captados', jCur.coh],
            qualified: ['Leads qualificados', jCur.mqlInUse ? jCur.base : []],
            disqualified: ['Desqualificados pelo MQL', jCur.coh.filter(isDisqualified)],
            withoutMql: ['Sem MQL respondido', jCur.mqlInUse ? jCur.coh.filter(l => !hasMql(l)) : jCur.coh],
            scheduled: ['Leads que agendaram', jCur.scheduled],
            attended: ['Leads que compareceram', jCur.attended],
            won: ['Leads que fecharam', jCur.won],
            lost: ['Leads perdidos', jCur.lost],
            open: ['Leads em aberto', jCur.coh.filter(l => !isClosed(l) && !isLost(l))],
          };
          const hit = map[a];
          return hit ? leadsIn(hit[1], hit[0]) : null;
        }
        case 'drop': {
          const pick = (l: Lead) => isDisqualified(l) ? 'Desqualificado pelo MQL' : wasAttended(l) ? 'Compareceu, não fechou' : wasScheduled(l) ? 'Agendado, não compareceu' : 'Antes do agendamento';
          return leadsIn(jCur.lost.filter(l => pick(l) === a), `Perdidos: ${a}`);
        }
        case 'pipe': return a === 'stalled' ? leadsIn(stalled, 'Leads abertos sem interação há mais de 7 dias') : leadsIn(openLeads, 'Leads em aberto agora');
        case 'lossReason': return leadsIn(lostCohort.filter(l => lossReasonKey(l.lossReason || '', knownLossReasons(funnels)) === a), `Perdidos: ${a}`);
        case 'src': return mk(`Contratos da origem ${a}`, salesIn(current).filter(x => String(leadById.get(x.leadId)?.source || 'nao_informada') === a).map(saleItem), { sumValue: true });
        case 'eff': return leadsIn(cohort.filter(l => String(l.source || 'nao_informada') === a), `Leads da origem ${a}`);
        case 'venue': {
          const vLeads = scopedLeads.filter(l => l.venueId === a);
          if (b === 'closings') return mk(`Contratos: ${venues.find(v => v.id === a)?.name || 'Negócio'}`, salesIn(current, sales.filter(x => x.venueId === a)).map(saleItem), { sumValue: true });
          return leadsIn(vLeads.filter(l => inRange(l.createdAt, current)), `Leads: ${venues.find(v => v.id === a)?.name || 'Negócio'}`);
        }
        case 'closer': return mk(`Contratos de ${nameOf(a)}`, salesIn(current, sales.filter(x => x.closerId === a)).map(saleItem), { sumValue: true });
        case 'agent': {
          const row = agents.find(x => x.id === a);
          if (!row) return null;
          const bot = face(a);
          // participação: foto do responsável com a do agente por cima; se é só do agente, só a dele
          const shared = <T extends DrillItem>(it: T, humanId?: string): DrillItem => (humanId && humanId !== a
            ? { ...it, ...face(humanId), overlay: bot.photo, overlayName: row.name, overlayAi: true } : { ...it, ...bot });
          if (b === 'sales' || b === 'revenue') return mk(`Vendas com participação de ${row.name}`, agentSales(a!).map(x => shared(saleItem(x), x.closerId || x.sdrId)), { sumValue: true });
          if (b === 'first' || b === 'reply') {
            // mesma separacao do calculo (summarizeResponsePairs): 1a resposta de lead criado no periodo x demais respostas
            const inWin = (t: number) => t >= current.start.getTime() && t <= current.end.getTime();
            const isFirstOfPeriod = (p: ResponsePair) => p.isFirst && inWin(responseInput.created.get(p.leadId) ?? p.clientAt);
            const mine = teamPairs.filter(p => p.responderId === a && (b === 'first' ? isFirstOfPeriod(p) : inWin(p.replyAt) && !isFirstOfPeriod(p)));
            const byLead = new Map<string, ResponsePair[]>();
            mine.forEach(p => { const list = byLead.get(p.leadId); if (list) list.push(p); else byLead.set(p.leadId, [p]); });
            const mins = (m: number) => m >= 60 ? `${Math.floor(m / 60)}h ${Math.round(m % 60)}min` : m < 1 ? 'menos de 1 min' : `${Math.round(m)} min`;
            const items = [...byLead.entries()]
              .map(([leadId, list]) => ({ leadId, list, typical: median(list.map(p => p.minutes)) || 0 }))
              .sort((x, y) => y.typical - x.typical)
              .map(x => {
                const l = allLeadById.get(x.leadId);
                if (!l) return null;
                const detail = b === 'first' ? `1ª resposta em ${mins(x.typical)}` : `${mins(x.typical)} em ${x.list.length} ${x.list.length === 1 ? 'resposta' : 'respostas'}`;
                return { ...leadItem(l, { detail, when: new Date(x.list[0].clientAt).toISOString() }), ...bot };
              }).filter(Boolean) as DrillItem[];
            return mk(`${b === 'first' ? '1ª resposta' : 'Tempo de resposta'}: ${row.name}`, items, { note: 'Do mais demorado para o mais rápido.' });
          }
          const split = apptSplit(a!);
          if (b && split[b]) {
            const [title, list] = split[b];
            const together = !b.startsWith('own');
            return mk(`${title}: ${row.name}`, list.map(e => { const it = together ? shared(eventItem(e), e.bookedById || e.sdrId) : { ...eventItem(e), ...bot }; return { ...it, detail: `${it.detail} · ${e.done ? 'compareceu' : e.status === 'no_show' ? 'não compareceu' : 'sem resultado'}` }; }));
          }
          if (b === 'participated' || b === 'talked') return mk(`Leads com participação de ${row.name}`, agentLeads(a!).map(l => shared(leadItem(l), agentTouch.bot.get(l.id) || l.sdrId || l.closerId)));
          const booked = agentBooked(a!).filter(e => b !== 'done' || e.done);
          return mk(b === 'done' ? `Realizados, marcados por ${row.name}` : `Marcados por ${row.name}`, booked.map(e => ({ ...eventItem(e), ...bot })));
        }
        case 'sdr': {
          const mine = events.filter(e => (e.bookedById && agentNames.has(e.bookedById) ? e.bookedById : e.sdrId) === a);
          if (b === 'booked') return mk(`Marcados por ${nameOf(a)}`, mine.filter(e => e.booked && inRange(e.createdAt, current)).map(e => ({ ...eventItem(e), when: e.createdAt })));
          if (b === 'closings') return mk(`Contratos com ${nameOf(a)}`, salesIn(current, sales.filter(x => x.sdrId === a)).map(saleItem), { sumValue: true });
          return mk(`Realizados por ${nameOf(a)}`, mine.filter(e => e.done && inRange(e.date, current)).map(eventItem));
        }
        case 'funnel': return funnelStepLeads.has(a) ? leadsIn(funnelStepLeads.get(a) || [], `Leads que chegaram em ${funnelSteps.find(st => st.id === a)?.name || 'esta etapa'}`) : null;
        case 'heat': return leadsIn(cohort.filter(l => { const d = new Date(l.createdAt); return !Number.isNaN(d.getTime()) && d.getDay() === Number(a) && Math.min(3, Math.floor(d.getHours() / 6)) === Number(b); }), 'Leads criados neste dia e faixa de horário');
        case 'evo': {
          const i = Number(a);
          const inBucket = (d: string) => bucketIndex(d, current, granularity) === i;
          const label = evo[i]?.label || '';
          if (b === 'closings' || b === 'revenue') return mk(`Contratos em ${label}`, sales.filter(x => inBucket(x.day)).map(saleItem), { sumValue: true });
          return mk(`${b === 'visits' ? 'Visitas' : 'Degustações'} em ${label}`, events.filter(e => e.done && e.type === (b === 'visits' ? 'visit' : 'tasting') && inBucket(e.date)).map(eventItem));
        }
        default: return null;
      }
    };

    // Recuperacao: o que aconteceu com cada lead depois de voltar
    const apptByLead = new Map<string, string[]>();
    appointments.forEach(a => { if (a.leadId && a.createdAt && commitmentType(a.category, a.commitmentType)) apptByLead.set(a.leadId, [...(apptByLead.get(a.leadId) || []), a.createdAt]); });
    const recDetail = recRows.map(r => {
      const l = allLeadById.get(r.lead_id);
      const scheduledAfter = (apptByLead.get(r.lead_id) || []).some(t => t >= r.returned_at);
      const status: 'won' | 'lost' | 'open' = l ? (isClosed(l) ? 'won' : isLost(l) ? 'lost' : 'open') : 'open';
      // ninguem escreveu antes nem depois: o lead conta para o SDR dele
      return { ...r, lead: l, scheduledAfter, status, byId: r.by_id || (l?.sdrId ? creditFor(l.id, l.sdrId) : '') };
    }).filter(r => r.lead && (!(sellerId || sourceFilter) || scopedLeadIds.has(r.lead_id)));
    const rankMap = new Map<string, RecoveryData['ranking'][number]>();
    recDetail.forEach(r => {
      if (!r.byId) return;
      const cur = rankMap.get(r.byId) || { id: r.byId, name: nameOf(r.byId, r.by_name || undefined), isAgent: isBot(r.byId), avatarUrl: photoOf(r.byId), recoveries: 0, scheduled: 0, won: 0, lost: 0 };
      cur.recoveries += 1; if (r.scheduledAfter) cur.scheduled += 1; if (r.status === 'won') cur.won += 1; if (r.status === 'lost') cur.lost += 1;
      rankMap.set(r.byId, cur);
    });
    const recovery: RecoveryData = {
      total: recDetail.length, leads: new Set(recDetail.map(r => r.lead_id)).size,
      byTeam: recDetail.filter(r => r.prompted).length, alone: recDetail.filter(r => !r.prompted).length,
      advanced: recDetail.filter(r => r.moved_after).length, scheduled: recDetail.filter(r => r.scheduledAfter).length,
      won: recDetail.filter(r => r.status === 'won').length, lost: recDetail.filter(r => r.status === 'lost').length, open: recDetail.filter(r => r.status === 'open').length,
      ranking: [...rankMap.values()].sort((a, b) => b.recoveries - a.recoveries).slice(0, 12),
    };
    const creditOf = (e: (typeof events)[number]) => (e.bookedById && agentIds.includes(e.bookedById) ? e.bookedById : e.sdrId);
    const agentBooked = (id: string) => events.filter(e => e.booked && creditOf(e) === id && inRange(e.createdAt, current));
    const scopedById = new Map(scopedLeads.map(l => [l.id, l]));
    const touched = (id: string, until: Date, from?: Date) => agentTouch.part.filter(r => r.agent_id === id
      && new Date(r.first_at) <= until && (!from || new Date(r.last_at) >= from));
    const agentLeads = (id: string) => {
      const ids = new Set([...touched(id, current.end, current.start).map(r => r.lead_id), ...agentBooked(id).map(e => e.leadId)]);
      return [...ids].map(x => scopedById.get(x)).filter(Boolean) as Lead[];
    };
    const agentSales = (id: string) => {
      const ids = new Set([...touched(id, current.end).map(r => r.lead_id), ...events.filter(e => e.bookedById === id).map(e => e.leadId)]);
      return salesIn(current).filter(x => ids.has(x.leadId));
    };
    // agendamentos da casa no periodo (mesma regra de "marcados"). O que o agente marca e dele; participacao e o credito
    // de outra pessoa em lead que o agente ja tinha mandado mensagem
    const periodAppts = events.filter(e => e.booked && inRange(e.createdAt, current));
    const apptSplit = (id: string) => {
      const own = periodAppts.filter(e => creditOf(e) === id);
      const part = periodAppts.filter(e => creditOf(e) !== id && (agentFirst.get(`${id}|${e.leadId}`) ?? Infinity) <= new Date(e.createdAt).getTime() + 300_000);
      const by = (list: typeof own) => ({ done: list.filter(e => e.done), noshow: list.filter(e => e.status === 'no_show'), pending: list.filter(e => !e.done && e.status !== 'no_show') });
      const o = by(own); const p = by(part);
      const all = periodAppts.filter(e => own.includes(e) || part.includes(e));
      const t = by(all);
      return {
        all: ['Participação geral', all], 'all-done': ['Participação geral: compareceram', t.done], 'all-noshow': ['Participação geral: não compareceram', t.noshow], 'all-pending': ['Participação geral: sem resultado', t.pending],
        own: ['Agendamentos do avatar', own], 'own-done': ['Do avatar: compareceram', o.done], 'own-noshow': ['Do avatar: não compareceram', o.noshow], 'own-pending': ['Do avatar: sem resultado', o.pending],
        part: ['Participação em agendamentos', part], 'part-done': ['Participação: compareceram', p.done], 'part-noshow': ['Participação: não compareceram', p.noshow], 'part-pending': ['Participação: sem resultado', p.pending],
      } as Record<string, [string, typeof own]>;
    };
    const outcome = (split: ReturnType<typeof apptSplit>, key: 'all' | 'own' | 'part') => ({
      total: split[key][1].length, done: split[`${key}-done`][1].length, noShow: split[`${key}-noshow`][1].length, pending: split[`${key}-pending`][1].length,
    });
    const agents: AgentRow[] = agentStats.filter(a => !notAvatars.has(a.agent_id)).map(a => {
      const split = apptSplit(a.agent_id);
      const booked = agentBooked(a.agent_id);
      const sold = agentSales(a.agent_id);
      // Participação: base = só as unidades onde o avatar atua (mesmo percentual em "todas" e na unidade dele)
      const myVenues = new Set<string>();
      agentTouch.part.forEach(r => { if (r.agent_id === a.agent_id) { const v = scopedById.get(r.lead_id)?.venueId; if (v) myVenues.add(v); } });
      booked.forEach(e => { const v = scopedById.get(e.leadId)?.venueId; if (v) myVenues.add(v); });
      const baseAppts = myVenues.size ? periodAppts.filter(e => { const v = scopedById.get(e.leadId)?.venueId; return !v || myVenues.has(v); }) : periodAppts;
      const baseSales = myVenues.size ? salesIn(current).filter(x => !x.venueId || myVenues.has(x.venueId)) : salesIn(current);
      return {
        id: a.agent_id, name: a.agent_name, avatarUrl: agentPhotos[a.agent_id] || collaborators.find(c => c.id === a.agent_id)?.avatarUrl,
        messages: presence[a.agent_id]?.messages ?? 0, leadsTalked: presence[a.agent_id]?.conversations ?? 0, booked: booked.length, bookedDone: booked.filter(e => e.done).length,
        participated: agentLeads(a.agent_id).length, sales: sold.length, revenue: sumSales(sold),
        apptsTotal: baseAppts.length, salesTotal: baseSales.length,
        all: outcome(split, 'all'), own: outcome(split, 'own'), part: outcome(split, 'part'),
        firstMinutes: respCur.byResponder.get(a.agent_id)?.avgFirst ?? null, replyMinutes: respCur.byResponder.get(a.agent_id)?.avgAll ?? null,
      };
    });
    const closedWithoutDate = undated.length;
    const avatarIds = agentIds.filter(id => !notAvatars.has(id));

    return {
      // numeros so aparecem completos: antes disso a tela mostraria o cache antigo ou parcial
      loading: loadingGoals || (isSupabaseConfigured && !isInitialSyncComplete && !hasCachedData) || (Boolean(masterId) && (factsKey !== venueIdsKey || fullBaseOf !== baseKey)),
      // o crédito do SDR de apoio consulta o banco por segundos: os totais não dependem dele
      loadingCredit,
      loadingTeam,
      drill,
      appts,
      originSplit,
      recovery,
      agents,
      compare: {
        bookings: periodAppts.map(e => ({
          event: e, leadId: e.leadId, bookedById: e.bookedById || '', creditId: creditOf(e) || '', createdAt: new Date(e.createdAt).getTime(),
          withAi: avatarIds.some(id => e.bookedById === id || (agentFirst.get(`${id}|${e.leadId}`) ?? Infinity) <= new Date(e.createdAt).getTime() + 300_000),
        })),
        canceled: events.filter(e => (e.moved || /cancel|resched/i.test(e.status)) && inRange(e.date, current)).map(e => ({ event: e, creditId: creditOf(e) || '' })),
        rebooked: events.filter(e => e.status === 'no_show' && inRange(e.date, current))
          .filter(n => events.some(o => o !== n && o.leadId === n.leadId && !/cancel/i.test(o.status) && String(o.date) > String(n.date)))
          .map(e => ({ event: e, creditId: creditOf(e) || '' })),
        newLeads: scopedLeads.filter(l => inRange(l.createdAt, current)).map(l => ({ lead: l, sdrId: l.sdrId ? creditFor(l.id, l.sdrId) : '', closerId: l.closerId || '', botId: agentTouch.bot.get(l.id) || '' })),
        sales: salesIn(current),
        responses: responsePairs.flatMap(p => {
          const isFirst = p.isFirst && inRange(new Date(responseInput.created.get(p.leadId) ?? p.clientAt).toISOString(), current);
          return p.responderId && (isFirst || (p.replyAt >= current.start.getTime() && p.replyAt <= current.end.getTime())) ? [{ ...p, isFirst }] : [];
        }),
        leadsTalked: Object.fromEntries([
          ...scopedCollabs.map(c => [c.id, presence[c.id]?.leadIds || []]),
          ...agents.map(a => [a.id, presence[a.id]?.leadIds || []]),
        ]) as Record<string, string[]>,
        leadById: (id: string) => allLeadById.get(id),
        lostToAgent: Object.fromEntries(scopedCollabs.map(c => [c.id, lostBy(c.id)])) as Record<string, Lead[]>,
        recoveries: recDetail.map(r => ({ leadId: r.lead_id, byId: r.byId, at: r.returned_at, scheduled: Boolean(r.scheduledAfter), won: r.status === 'won' })),
        until: current.end.getTime(),
        usageDays: Object.fromEntries(Object.entries(usage.byId).map(([id, u]) => [id, u.days || []])),
      },
      closeTimes,
      responseTruncated,
      targets,
      closedWithoutDate,
      presenceTruncated,
      usageStartDay: usage.firstDay,
      usageWindow: usageWindow,
      baselineMissing,
      deep,
      journey,
      pipeline,
      lossReasons,
      lostCount: lostCohort.length,
      heatmap,
      sourceEfficiency,
      venueRows,
      loadingPresence,
      loadingResponses,
      resolved,
      granularity,
      kpis: {
        closings: delta(cur.closings, prev.closings),
        appointments: delta(cur.appointments, prev.appointments),
        visits: delta(cur.visits, prev.visits),
        tastings: delta(cur.tastings, prev.tastings),
        booked: delta(cur.booked, prev.booked),
        conversion: delta(cur.conversionRate, prev.conversionRate),
        response: {
          current: cur.avgResponseMinutes,
          previous: prev.avgResponseMinutes,
          pct: cur.avgResponseMinutes !== null && prev.avgResponseMinutes !== null
            ? pctDelta(cur.avgResponseMinutes, prev.avgResponseMinutes)
            : null,
          target: responseTarget,
        },
        avgResponse: (() => {
          const previous = bl ? bl.avgResponse : respPrev.total.avgAll;
          return {
            current: respCur.total.avgAll,
            previous,
            pct: respCur.total.avgAll !== null && previous !== null ? pctDelta(respCur.total.avgAll, previous) : null,
            target: avgResponseTarget,
          };
        })(),
        revenue: delta(cur.revenue, prev.revenue),
      },
      pacing,
      entry: (() => {
        const cashIn = (r: DateRange) => entryCashFacts.filter(t => inRange(`${t.date}T12:00:00`, r)).reduce((a, t) => a + t.net, 0);
        const contractedIn = (r: DateRange) => contractFacts.filter(c => inRange(contractDay(c), r)).reduce((a, c) => a + c.entry, 0);
        return { cash: delta(cashIn(current), cashIn(compared)), contracted: delta(contractedIn(current), contractedIn(compared)), hasCashData: entryCashFacts.length > 0 };
      })(),
      funnel: funnelSteps,
      evolution: visibleEvo,
      sources,
      closers: closers.filter(c => commercialIds.has(c.id)),
      sdrs: sdrs.filter(r => commercialIds.has(r.id) || r.isAgent),
      collaborators: collabRows,
      base: {
        venueIds, leads: scopedLeads, events, sales, commercialFunnelIds: new Set(commercialFunnels.map(f => f.id)),
        isClosed, isLost, leadLabel, leadItem, saleItem, eventItem, nameOf,
        recovered: new Map([...recDetail].sort((a, b) => b.returned_at.localeCompare(a.returned_at)).map(r => [r.lead_id, r.returned_at])),
        people: collabRows, sdrRows: sdrs.filter(r => commercialIds.has(r.id) || r.isAgent), agentIds: new Set(agentNames.keys()),
        goalPeriods, collabGoals, venueGoals,
        contactedLeadIds: new Set(responsePairs.map(p => p.leadId)),
        responseAvg: respCur.total.avgFirst, replyTypical: respCur.total.avgAll,
        activity: scopedCollabs.filter(c => !sellerId || c.id === sellerId).reduce((acc, c) => {
          acc.messages += presence[c.id]?.messages ?? 0;
          (presence[c.id]?.leadIds || []).forEach(id => acc.leadIds.add(id));
          return acc;
        }, { messages: 0, leadIds: new Set<string>() }),
      },
      hasData: scopedLeads.length > 0,
    };
  }, [resolved, leads, clients, appointments, collaborators, funnels, venueIds, venueGoals, loadingGoals, presence, usage, usageWindow, agentStats, recRows, agentTouch, presenceTruncated, loadingPresence, wantsBaseline, baselines, goalPeriods, collabGoals, responsePairs, responseInput, responseTruncated, contractFacts, entryCashFacts, isInitialSyncComplete, hasCachedData, factsKey, venueIdsKey, masterId, sellerId, sourceFilter, funnelFilter, agentIds, customRoles, roleAliases, agentFirst, takeovers, agentPhotos, notAvatars, creditFor, loadingCredit, loadingTeam, loadingResponses, fullBaseOf]);
};
