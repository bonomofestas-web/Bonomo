import { canDeleteNote } from '../utils/accessPermissions';
import { isPromotedPartner } from '../utils/senderResolver';
import { playNotificationSound } from '../utils/notificationSound';
import { callShareOf, isCallsOnlySource } from '../utils/callSharing';
import { setPhoneHidden } from '../utils/phoneFormatter';
import { serviceCustomFields } from '../utils/serviceDefaults';
import { setContractForm } from '../utils/contractForm';
import { isAppOnScreen, isChatOpen } from '../utils/openChat';
import { playCue } from '../utils/notificationSound';
import { askAgentPause } from '../components/admin/aiAgents/agentPause';
import { bySegment, isServices, setSegment, setReferralsOn, isReferralsOn } from '../utils/segment';
import { isDemoAccount } from '../demo/demoMode';
import { proposalService } from '../services/proposalService';
import { getCaptchaToken } from '../utils/turnstile';
import { toLocalDateStr } from '../utils/dateUtils';
import { formatEventType } from '../utils/roleLabels';
import { buildVenueAccentMap } from '../utils/venueColors';
import { isUserDirector, sectorAccess, funnelVenueIds, SECTOR_LABELS, type AccessSector, type SectorAccessLevel, canActOnAnyLead, canManageCommercial, canUndoSale, canDeleteAppointment } from '../utils/accessPermissions';
import { hasJobRole } from '../utils/jobRoles';
import { agentOwnerOf, signalCommitmentRecovery } from '../components/admin/aiAgents/agentStore';
import { toast } from 'sonner';
import { planSignalEntry } from '../utils/paymentPlan';
import { canSeeTask } from '../utils/taskSector';
import { buildContractTitle } from '../utils/contractTitle';
import { ShieldAlert } from 'lucide-react';
import React, { createContext, useContext, useState, useEffect, useMemo, useCallback, useRef } from 'react';
import type {
  AdminUser,
  Collaborator,
  Venue,
  DebutanteAccount,
  Lead,
  CrmStage,
  LeadActivity,
  LeadTask,
  LeadParticipant,
  JourneyTemplate,
  BenefitCatalogItem,
  VipRewardCatalogItem,
  AdminRole,
  ThemeMode,
  AdminTask,
  TaskStatus,
  CommercialFunnel,
  MqlQuestion,
  MqlSnapshot,
  LeadMqlLevel,
  FeatureFlagId,
  FeatureFlagStatus,
  SystemAnnouncement,
  AnnouncementReadReceipt,
  SupportTicket,
  SupportTicketStatus,
  Client,
  ClientStage,
  ClientDocument,
  ClientActivity,
  VenueAgendaConfig,
  AppointmentTypeDef,
  CommercialCommitment,
  DeletedLeadRecord,
  DuplicateResolutionAction,
  LeadContact,
  SystemSlaConfig,
  QuickMessage,
  VenueEvent,
} from '../types/admin';
import type { Source } from '../types/sources';
import type { ShareResource, VenueShareMembership } from '../types/admin';
import { venueSharingService, expandSharedVenueIds } from '../services/venueSharingService';
import { platformService, type PlatformAccess } from '../services/platformService';
import { PLATFORM_MODE_KEY } from '../services/spaceService';
import { ALL_ACCESS, type Entitlements, isModuleEnabled } from '../utils/entitlements';
import { postSaleModeService, type PostSaleMode } from '../services/postSaleModeService';
import type {
  Milestone,
  VipReward,
  Appointment
} from '../types';
import {
  mockMilestones,
  mockVipRewards
} from '../data/mockData';
import { safeLocalStorageSet, safeLocalStorageGet } from '../utils/mediaStorage';
import { supabase, isSupabaseConfigured } from '../lib/supabase';
import { isDemoMode, isTourSandbox } from '../demo/demoMode';
import { venueService } from '../services/venueService';
import { funnelService } from '../services/funnelService';
import { timeOffService } from '../services/timeOffService';
import { workScheduleService, availableNow } from '../services/workScheduleService';
import { getDefaultPostSaleFunnelId } from '../utils/funnelUtils';
import { leadService, isPhoneMatch, mergeAndSortActivities, findMatchingLead, isGenericOrFamilyNickname, formatActivityFromDb, formatLeadFromDb, normalizeMessageId, isLiveLeadRow, type ColdLeadQuery, type LeadCountQuery } from '../services/leadService';
import { sourceService } from '../services/sourceService';
import { debutanteService, taskService } from '../services/debutanteService';
import { appointmentService, APPOINTMENT_PENDING_STATUSES } from '../services/appointmentService';
import { TASK_CLOSED_STATUSES } from '../services/taskService';
import { agendaAvailabilityService, DEFAULT_VISITS_RULE } from '../services/agendaAvailabilityService';
import { appointmentTypeService, FACTORY_TYPES } from '../services/appointmentTypeService';
import { STANDARD_TYPE_KEY } from '../utils/agendaSlots';
import { isStandardKey, standardLabel } from '../utils/standardFormats';
import { getCommitment, commitmentPatch, categoryForType, typeKeyOfCategory, isPresenceTooEarly, PRESENCE_TOO_EARLY_MESSAGE } from '../utils/commitmentAccess';
import { venueEventService, STORAGE_KEY_VENUE_EVENTS } from '../services/venueEventService';
import { catalogService } from '../services/catalogService';
import { collaboratorService, featureFlagService, mapCollaboratorRow, buildPermissions } from '../services/collaboratorService';
import { journeyTemplateService } from '../services/journeyTemplateService';
import { contactService, getContactBaseIds, clearContactBaseCache } from '../services/contactService';
import { quickMessageService } from '../services/quickMessageService';
import { mqlService } from '../services/mqlService';
import { supportService } from '../services/supportService';
import { clientService } from '../services/clientService';
import { contractService } from '../services/contractService';
import { uazapiService, PAUSED_SESSION_MSG } from '../services/uazapiService';
import { whatsappMediaService, MediaPendingError } from '../services/whatsappMediaService';
import { mediaStorageService } from '../services/mediaStorageService';
import { uazapiSseService, isLidIdentifier } from '../services/uazapiSseService';
import { ensureMessagingEnabled, refreshMessagingPause, setMessagingPausedFromFlag } from '../utils/messagingPause';
import { chatCache } from '../utils/chatCache';
import { leadRowCache } from '../utils/leadRowCache';
import { createMonogramAvatar } from '../utils/avatarUtils';
import { generateLeadCode, generateClientCode, buildHandoverActivity } from '../utils/leadUtils';
import { leadCarriedSourceIds } from '../utils/senderResolver';

/** Endereço onde o webhook de produção NÃO chega (localhost, rede local, preview *.vercel.app). */
const isNonProductionHostname = (host: string): boolean => !host ||
  host === 'localhost' || host.endsWith('.localhost') || host === '0.0.0.0' || host === '[::1]' ||
  /^(127\.|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(host) ||
  host.endsWith('.vercel.app') || host.endsWith('.local');

/**
 * Ordem de busca do card para uma mensagem num numero do funil F (mesma regra de public.wa_find_lead):
 * 1o quem ESTA em F, 2o quem NASCEU em F, 3o quem ja conversou pelo numero e esta em funil sem numero proprio.
 */
const leadLookupPools = (pool: Lead[], funnelId: string, srcs: Source[], funnelList: any[], sourceId?: string): Lead[][] => {
  const hasOwnNumber = (id?: string) => srcs.some(s => s.type === 'whatsapp_api' && s.funnelId === id)
    || Boolean(funnelList.find(f => f.id === id)?.postSaleChannels?.some((c: any) => c.instanceId));
  const recent = (list: Lead[]) => [...list].sort((a, b) =>
    new Date((b as any).lastInteractionAt || b.createdAt || 0).getTime() - new Date((a as any).lastInteractionAt || a.createdAt || 0).getTime());
  // Cada unidade tem a sua base: funil de uma unidade só procura card dessa unidade (mesmo número em outra unidade é outra ficha)
  const target = funnelList.find(f => f.id === funnelId);
  const onlyVenue = target?.venueId && target.venueId !== 'all' && (target.sharedVenueIds?.length || 0) <= 1 ? String(target.venueId) : '';
  if (onlyVenue) pool = pool.filter(l => !l.venueId || l.venueId === onlyVenue);
  return [
    recent(pool.filter(l => sameFunnelFamily(l.funnelId, funnelId))),
    recent(pool.filter(l => sameFunnelFamily(l.entryFunnelId, funnelId))),
    sourceId ? recent(pool.filter(l => !hasOwnNumber(l.funnelId) && leadCarriedSourceIds(l as any, l.activities).includes(sourceId))) : [],
  ];
};
import { isUuid } from '../utils/uuid';
import { registerFunnelFamilies, sameFunnelFamily, resolveFamilyMove } from '../utils/funnelFamily';
import { getLeadPendingWaitingTime, registerFinishedStages } from '../utils/leadSorting';
import { specialistAvailabilityService } from '../services/specialistAvailabilityService';
import { leadMissingForStage, leadMissingToLeave } from '../utils/leadFieldCatalog';
import { notificationService, type NewNotification } from '../services/notificationService';
import { logNotif } from '../utils/notificationDiag';
import { getLeadNotificationRecipientIds } from '../utils/funnelResponsibility';
import { eventsOnDay, VENUE_DAY_TAKEN } from '../utils/venueEventDay';
import { buildContractNotifications, buildTaskNotifications, buildAppointmentNotifications } from '../utils/notificationEngine';
import { disablePush } from '../utils/push';
import { WA_LABEL, isAudioLabel } from '../utils/whatsappMediaLabels';

const STORAGE_KEY_USER = 'bonomo_admin_user_v7';
const STORAGE_KEY_COLLABORATORS = 'bonomo_admin_collaborators_v7';
const STORAGE_KEY_VENUES = 'bonomo_admin_venues_v7';
const STORAGE_KEY_DEBUTANTES = 'bonomo_admin_debutantes_v7';
const STORAGE_KEY_CLIENTS = 'bonomo_admin_clients_v9';
const STORAGE_KEY_AGENDA_CONFIGS = 'bonomo_admin_agenda_configs_v1';
const STORAGE_KEY_APPOINTMENTS = 'bonomo_admin_appointments_v1';
const STORAGE_KEY_LEADS = LEADS_CACHE_KEY;

/**
 * Gravação dos leads no navegador com espera e em horário ocioso.
 * Antes cada mudança serializava TODOS os leads com TODAS as mensagens de forma síncrona (travava cliques).
 * Agora junta as mudanças, grava no máximo a cada ~30s e guarda só as 20 mensagens mais recentes de cada lead
 * (as conversas completas ficam no cache local de conversas).
 */
let leadsPersistTimer: ReturnType<typeof setTimeout> | null = null;
let pendingLeadsToPersist: Lead[] | null = null;
let leadsPersistBlocked = false; // ligado no logout: nada volta para o navegador até a página recarregar
const LEADS_PERSIST_DELAY_MS = 30_000; // a gravação trava a tela, por isso é espaçada (e acontece ao sair da página)
const persistLeadsSoon = (list: Lead[]) => {
  if (leadsPersistBlocked) return;
  pendingLeadsToPersist = list;
  if (leadsPersistTimer !== null) return;
  leadsPersistTimer = setTimeout(() => flushLeadsPersist(true), LEADS_PERSIST_DELAY_MS);
};
const flushLeadsPersist = (whenIdle: boolean) => {
    if (leadsPersistTimer !== null) { clearTimeout(leadsPersistTimer); leadsPersistTimer = null; }
    const data = pendingLeadsToPersist;
    pendingLeadsToPersist = null;
    if (!data) return;
    const run = () => {
      const tsOf = (a: any) => new Date(a?.timestamp || 0).getTime() || 0;
      // Com servidor, a cópia local é só para abrir rápido: leads mais recentes, até o teto de espaço
      const recency = (l: Lead) => tsOf({ timestamp: (l as any).lastInteractionAt || l.updatedAt || l.createdAt });
      const ordered = isSupabaseConfigured ? [...data].sort((a, b) => recency(b) - recency(a)) : data;
      const perLead = isSupabaseConfigured ? 5 : 20;
      const parts: string[] = [];
      let size = 2;
      for (const l of ordered) {
        const acts = l.activities || [];
        const json = JSON.stringify(acts.length <= perLead ? l : { ...l, activities: [...acts].sort((a, b) => tsOf(b) - tsOf(a)).slice(0, perLead) });
        if (isSupabaseConfigured && size + json.length > LEADS_CACHE_MAX_CHARS) break;
        parts.push(json);
        size += json.length + 1;
      }
      safeLocalStorageSet(STORAGE_KEY_LEADS, `[${parts.join(',')}]`);
    };
    const ric = (globalThis as any).requestIdleCallback as undefined | ((cb: () => void, o?: { timeout: number }) => void);
    if (ric && whenIdle) ric(run, { timeout: 3000 }); else run();
};
if (typeof window !== 'undefined') window.addEventListener('pagehide', () => flushLeadsPersist(false));

/**
 * Recargas "leves" de leads trazem só as últimas ~5 atividades por lead. Para não apagar o
 * histórico já carregado em memória (conversa aberta), mescla por id/messageId em vez de substituir.
 */
const mergeLeadsKeepingActivities = (fresh: Lead[], current: Lead[]): Lead[] => {
  const currentById = new Map(current.map(l => [l.id, l]));
  return fresh.map(freshLead => {
    const currentActs = currentById.get(freshLead.id)?.activities;
    if (!currentActs || currentActs.length === 0) return freshLead;
    const freshActs = freshLead.activities || [];
    if (freshActs.length === 0) return { ...freshLead, activities: currentActs };
    return { ...freshLead, activities: mergeAndSortActivities(currentActs, freshActs, freshLead.id) };
  });
};
/** Perdidos parados buscados sob demanda não somem quando a lista ativa é recarregada. */
const keepOnDemand = (fresh: Lead[], current: Lead[], ids: Set<string>): Lead[] => {
  if (!ids.size) return fresh;
  const have = new Set(fresh.map(l => l.id));
  const kept = current.filter(l => ids.has(l.id) && !have.has(l.id));
  return kept.length ? [...fresh, ...kept] : fresh;
};
const STORAGE_KEY_SOURCES = 'bonomo_admin_sources_v1';
const STORAGE_KEY_TEMPLATES = 'bonomo_admin_templates_v7';
const STORAGE_KEY_QUICK_MESSAGES = 'f5_admin_quick_messages_v1';
const STORAGE_KEY_ACTIVE_VENUE = 'bonomo_admin_active_venue_v7';
const STORAGE_KEY_BENEFITS = 'bonomo_admin_benefits_catalog_v7';
const STORAGE_KEY_VIP_CATALOG = 'bonomo_admin_vip_catalog_v7';
const STORAGE_KEY_THEME = 'bonomo_admin_theme_v7';
const STORAGE_KEY_TASKS = 'bonomo_admin_tasks_v7';
const STORAGE_KEY_FUNNELS = 'bonomo_admin_funnels_v7';
const STORAGE_KEY_LEAD_GOAL = 'bonomo_admin_lead_goal';
const STORAGE_KEY_FEATURE_FLAGS = 'bonomo_system_feature_flags';
const STORAGE_KEY_FEATURE_DESCRIPTIONS = 'bonomo_system_feature_descriptions';
const STORAGE_KEY_ANNOUNCEMENTS = 'bonomo_system_announcements';
const STORAGE_KEY_MQL_QUESTIONS = 'bonomo_admin_mql_questions_v1';
const STORAGE_KEY_SUPPORT_TICKETS = 'bonomo_support_tickets_v1';
const STORAGE_KEY_DELETED_LEADS = 'bonomo_admin_deleted_leads_v1';
const STORAGE_KEY_SLA_CONFIG = 'bonomo_admin_sla_config_v1';

const DEFAULT_SYSTEM_SLA_CONFIG: SystemSlaConfig = {
  idealMinutes: 10,
  warningMinutes: 30,
  criticalMinutes: 60,
};

export const purgeAllTenantStorage = () => {
  try {
    localStorage.removeItem(STORAGE_KEY_USER);
    localStorage.removeItem('bonomo_admin_user_v7');
    localStorage.removeItem('bonomo_admin_user_v6');
    localStorage.removeItem('bonomo_admin_user_v5');
    localStorage.removeItem('f5_system_user');
    localStorage.removeItem('bonomo_admin_active_tab');
    localStorage.removeItem('bonomo_impersonating_master');
    localStorage.removeItem(STORAGE_KEY_COLLABORATORS);
    localStorage.removeItem(STORAGE_KEY_VENUES);
    localStorage.removeItem(STORAGE_KEY_DEBUTANTES);
    localStorage.removeItem(STORAGE_KEY_CLIENTS);
    localStorage.removeItem(STORAGE_KEY_AGENDA_CONFIGS);
    localStorage.removeItem(STORAGE_KEY_APPOINTMENTS);
    // Cancela gravação pendente para não regravar leads de quem saiu
    if (leadsPersistTimer !== null) { clearTimeout(leadsPersistTimer); leadsPersistTimer = null; }
    pendingLeadsToPersist = null;
    localStorage.removeItem(STORAGE_KEY_LEADS);
    localStorage.removeItem('bonomo_admin_leads_v7');
    localStorage.removeItem('f5_admin_leads_v8');
    localStorage.removeItem(STORAGE_KEY_SOURCES);
    localStorage.removeItem(STORAGE_KEY_TEMPLATES);
    localStorage.removeItem(STORAGE_KEY_ACTIVE_VENUE);
    localStorage.removeItem(STORAGE_KEY_BENEFITS);
    localStorage.removeItem(STORAGE_KEY_VIP_CATALOG);
    localStorage.removeItem(STORAGE_KEY_TASKS);
    localStorage.removeItem(STORAGE_KEY_FUNNELS);
    localStorage.removeItem(STORAGE_KEY_LEAD_GOAL);
    localStorage.removeItem(STORAGE_KEY_MQL_QUESTIONS);
    localStorage.removeItem(STORAGE_KEY_SUPPORT_TICKETS);
    // A escolha "sistema ou Gestão" e o espaço já conferido sobrevivem à limpeza: na troca de espaço ela
    // também roda depois da escolha (renovação da sessão) e jogava a pessoa na Gestão. Saem no logout.
    const kept = [PLATFORM_MODE_KEY, 'f5_space_checked'].map(k => [k, sessionStorage.getItem(k)] as const);
    sessionStorage.clear();
    kept.forEach(([k, v]) => { if (v !== null) sessionStorage.setItem(k, v); });
  } catch { }
  void chatCache.clearAll(); // cache local de conversas (IndexedDB) tambem sai no logout/troca de Master
  void leadRowCache.clearAll();
};

export const createDefaultMqlQuestionsForVenue = (venueId: string): MqlQuestion[] => [
  {
    id: `mql_q1_${venueId}`,
    venueId,
    title: 'Qual a previsão de contratação / fechamento da festa?',
    description: 'Avalia a urgência e janela de oportunidade comercial',
    weight: 1,
    order: 0,
    options: [
      { id: 'opt_1_1', label: 'Imediata (próximos 7 a 15 dias)', points: 100 },
      { id: 'opt_1_2', label: 'Em até 30 a 60 dias', points: 75 },
      { id: 'opt_1_3', label: 'Em até 6 meses', points: 50 },
      { id: 'opt_1_4', label: 'Apenas pesquisando sem prazo definido', points: 15 },
    ],
  },
  {
    id: `mql_q2_${venueId}`,
    venueId,
    title: 'O orçamento / investimento estimado está alinhado?',
    description: 'Verifica poder de investimento e alinhamento com pacotes da casa',
    weight: 1,
    order: 1,
    options: [
      { id: 'opt_2_1', label: 'Orçamento totalmente aprovado e com recurso disponível', points: 100 },
      { id: 'opt_2_2', label: 'Orçamento pré-definido dentro da média dos pacotes', points: 70 },
      { id: 'opt_2_3', label: 'Buscando menor preço / sem orçamento definido', points: 30 },
    ],
  },
  {
    id: `mql_q3_${venueId}`,
    venueId,
    title: 'Os decisores financeiros principais estão no contato?',
    description: 'Mede o nível de acesso aos reais tomadores de decisão',
    weight: 1,
    order: 2,
    options: [
      { id: 'opt_3_1', label: 'Sim, o decisor financeiro principal está diretamente na conversa', points: 100 },
      { id: 'opt_3_2', label: 'Sim, o decisor está ciente e participará da visita/reunião', points: 75 },
      { id: 'opt_3_3', label: 'Não, anfitrião(ã) ainda não alinhou com os responsáveis', points: 20 },
    ],
  },
  {
    id: `mql_q4_${venueId}`,
    venueId,
    title: 'A data do evento já está definida?',
    description: 'Identifica a maturidade da contratação da data',
    weight: 1,
    order: 3,
    options: [
      { id: 'opt_4_1', label: 'Data fixa definida e inegociável', points: 100 },
      { id: 'opt_4_2', label: 'Mês ou semestre já escolhido com opções flexíveis', points: 70 },
      { id: 'opt_4_3', label: 'Sem previsão ou data ainda incerta', points: 25 },
    ],
  },
];

export const generateUuid = (): string => {
  if (typeof crypto !== 'undefined' && crypto.randomUUID) {
    return crypto.randomUUID();
  }
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    const v = c === 'x' ? r : (r & 0x3) | 0x8;
    return v.toString(16);
  });
};

// ── Default Seed Data ─────────────────────────────────────────────────────────

// 100% clean — Zero mock collaborators. Collaborators are fetched directly from Supabase.
const DEFAULT_COLLABORATORS: Collaborator[] = [];

const DEFAULT_FEATURE_FLAGS: Record<FeatureFlagId, FeatureFlagStatus> = {
  master_dashboard: 'active',
  commercial_dashboard: 'active',
  goals: 'active',
  team_presence: 'active',
  whatsapp_messaging: 'active',
  chat_local_cache: 'active',
  finance: 'disabled',
  birthday_app: 'active',
};

const DEFAULT_ADMIN_USER: AdminUser | null = null;

// 100% clean — Zero mock venues in production. User registers their own venues.
const DEFAULT_VENUES: Venue[] = [];

const DEFAULT_TEMPLATES: JourneyTemplate[] = [];

const DEFAULT_BENEFITS_CATALOG: BenefitCatalogItem[] = [];

const DEFAULT_VIP_CATALOG: VipRewardCatalogItem[] = [];

// Leads start empty in production — no mocked leads
const DEFAULT_LEADS: Lead[] = [];

// Debutantes start empty in production — zero mocked debutantes
const DEFAULT_DEBUTANTES: DebutanteAccount[] = [];

// ── Context Interface ─────────────────────────────────────────────────────────

export interface PartnerMessage { id: string; at: string; sourceId: string }
export type InviteData = Omit<Collaborator, 'id' | 'createdAt' | 'name' | 'phone' | 'avatarUrl'>;
export interface InviteResult { success: boolean; message: string; collabId?: string; pendingInvite?: boolean; isNewPerson?: boolean; }

export interface AdminContextType {
  currentUser: AdminUser | null;
  scopedMasterId: string | null;
  /** Compartilhamento entre unidades definido pelo Master (por recurso). */
  venueShareMembership: VenueShareMembership[];
  /** Negócios do usuário + unidades que compartilham `resource` com elas. */
  scopedVenueIdsFor: (resource: ShareResource) => string[];
  /** Recarrega o compartilhamento (após o Master alterar). */
  refreshVenueSharing: () => Promise<void>;
  /** Módulos ativados pelo Master por unidade (Diretoria). */
  /** Admin da plataforma (Central de Gestão). Só o banco decide (f5_is_platform_admin). */
  isPlatformAdmin: boolean;
  /** O espaço aberto é o da própria F5 (acesso à Gestão é da pessoa e vale em qualquer espaço) */
  isF5Space: boolean;
  /** Áreas e ações liberadas na Gestão. null = sem acesso. */
  platformAccess: PlatformAccess | null;
  collaborators: Collaborator[];
  venues: Venue[];
  /** Módulos, limites e marca do plano da conta. */
  entitlements: Entitlements;
  /** Formato de venda e pós-venda do espaço (vale para todas as unidades). */
  postSaleMode: PostSaleMode;
  setPostSaleMode: (mode: PostSaleMode) => void;
  debutantes: DebutanteAccount[];
  leads: Lead[];
  /** Leads das unidades do usuário sem a trava de etapa: só para os totais do Dashboard. */
  dashboardLeads: Lead[];
  /** Todos os negócios permitidos, sem o seletor do topo: telas com filtro próprio de negócios. */
  acrossVenues: { dashboardLeads: Lead[]; funnels: CommercialFunnel[]; clients: Client[]; tasks: AdminTask[]; appointments: Appointment[] };
  templates: JourneyTemplate[];
  benefitsCatalog: BenefitCatalogItem[];
  vipCatalog: VipRewardCatalogItem[];
  funnels: CommercialFunnel[];
  allFunnels: CommercialFunnel[];
  userPinnedFunnelIds: string[];
  togglePinFunnel: (funnelId: string) => void;
  reorderPinnedFunnels: (reorderedIds: string[]) => void;
  isFunnelPinned: (funnelId: string) => boolean;
  sources: Source[];
  /** Números para ligação: os do usuário e os compartilhados com os negócios dele, sem o filtro do topo (ligação toca em qualquer tela). */
  callSources: Source[];
  activeVenueId: string | null;
  activeDebutanteId: string | null;
  theme: ThemeMode;
  setTheme: (theme: ThemeMode) => void;

  // Sources & Lead Tracking Module
  addSource: (data: Omit<Source, 'id' | 'createdAt' | 'updatedAt'>) => Promise<string>;
  updateSource: (id: string, data: Partial<Source>) => Promise<void>;
  deleteSource: (id: string) => Promise<void>;
  toggleSourceStatus: (id: string, active: boolean) => Promise<void>;
  hasUnconfiguredSources: boolean;
  unconfiguredSourcesCount: number;

  // Auth & Roles
  login: (email: string, pass: string, optUser?: Partial<AdminUser>) => Promise<boolean> | boolean;
  logout: (next?: unknown) => void;
  switchUserRoleDemo: (role: AdminRole) => void;
  switchCollaborator: (collab: Collaborator) => void;
  impersonatingMaster: AdminUser | null;
  startImpersonation: (collab: Collaborator) => void;
  stopImpersonation: () => void;
  viewingAsCollaborator: Collaborator | null;
  setViewingAsCollaborator: (collab: Collaborator | null) => void;
  updateCurrentUserProfile: (data: Partial<AdminUser>) => void;
  refreshAllData: () => Promise<void>;
  isRefreshing: boolean;

  // Collaborators
  addCollaborator: (data: Omit<Collaborator, 'id' | 'createdAt'>) => string;
  updateCollaborator: (id: string, data: Partial<Collaborator>) => void;
  deleteCollaborator: (id: string, reassignToId?: string | null, opts?: { roulette?: boolean }) => void;
  /** Nível de acesso do usuário efetivo ao setor: 'none' | 'view' (só vê) | 'act' (interage pelo cargo) */
  sectorAccessOf: (sector: AccessSector) => SectorAccessLevel;
  activateCollabFirstAccess: (collabIdOrEmail: string, password: string, fallbackEmail?: string, invite?: { exp: number; sig: string }) => Promise<{ success: boolean; message?: string }>;
  showSystemAlert: (message: string, title?: string, type?: 'error' | 'warning' | 'info' | 'success') => void;

  // Venue Management
  setActiveVenueId: (id: string | null) => void;
  addVenue: (venueData: Omit<Venue, 'id' | 'createdAt'>) => string;
  updateVenue: (id: string, venueData: Partial<Venue>) => void;
  deleteVenue: (id: string) => Promise<{ success: boolean; message?: string; activeDebutantesCount?: number }>;
  updateVenueDistribution: (venueId: string, mode: 'queue' | 'round_robin', sdrIds: string[]) => void;

  // Debutante Management (App de Convidados)
  setActiveDebutanteId: (id: string | null) => void;
  addDebutanteAccount: (data: {
    venueId: string;
    name: string;
    partyDate: string;
    phone: string;
    email?: string;
    avatarUrl?: string;
    baseGuestLimit?: number;
    hasJourneyEnabled?: boolean;
    welcomeVideoUrl?: string;
    journeyTemplateId?: string;
  }) => DebutanteAccount;
  updateDebutanteAccount: (id: string, data: Partial<DebutanteAccount>) => void;
  deleteDebutanteAccount: (id: string) => Promise<void> | void;
  setDebutanteStatus: (id: string, status: 'active' | 'inactive') => void;
  toggleDebutanteStatus: (id: string) => void;
  updateDebutanteModuleToggle: (id: string, hasJourneyEnabled: boolean) => void;
  updateDebutanteMilestones: (id: string, milestones: Milestone[]) => void;
  updateDebutanteVipRewards: (id: string, vipRewards: VipReward[]) => void;
  linkDebutanteJourney: (debutanteId: string, templateId: string) => void;
  markWelcomeVideoSeen: (slugOrId: string) => void;

  // Clientes & Pós-Venda (F5 System)
  clients: Client[];
  allClients: Client[];
  addClient: (clientData: Partial<Client>) => string;
  updateClient: (id: string, updates: Partial<Client>) => void;
  deleteClient: (id: string) => void;
  deleteMultipleClients: (ids: string[]) => Promise<void>;
  updateClientStage: (id: string, stage: ClientStage) => void;
  addClientNote: (id: string, noteText: string) => void;
  addClientDocument: (id: string, doc: Omit<ClientDocument, 'id' | 'uploadedAt'>) => void;
  linkClientDebutante: (clientId: string, debutanteId: string | null) => void;
  addClientUpsellSale: (clientId: string, sale: Omit<import('../types/admin').ClientUpsellSale, 'id' | 'clientId' | 'createdAt'>) => void;
  updateClientUpsellSale: (clientId: string, saleId: string, updates: Partial<import('../types/admin').ClientUpsellSale>) => void;
  deleteClientUpsellSale: (clientId: string, saleId: string) => void;

  // Funnel Management
  addFunnel: (data: Omit<CommercialFunnel, 'id' | 'createdAt'>) => string;
  updateFunnel: (id: string, data: Partial<CommercialFunnel>) => Promise<boolean>;
  deleteFunnel: (id: string) => void;
  deleteFunnelWithLeadMigration: (
    funnelId: string,
    destinationFunnelId: string,
    stageMapping: Record<string, string>
  ) => Promise<{ success: boolean; migratedLeadsCount: number; updatedSourcesCount: number }>;
  duplicateFunnel: (funnelId: string, targetVenueId?: string) => string;
  reorderFunnels: (orderedFunnels: CommercialFunnel[]) => Promise<void>;
  markLeadAsRead: (leadId: string) => void;
  markLeadsAsReadBulk: (leadIds: string[]) => Promise<number>;
  loadOlderLeadActivities: (leadId: string, beforeTimestamp: string, limit?: number) => Promise<number>;
  loadLeadConversation: (leadId: string) => Promise<boolean>;
  loadLeadHistory: (leadId: string) => Promise<boolean>;
  /** Perdidos parados não vêm na carga: busca por funil, texto ou todos (`all`, para relatórios). */
  loadColdLeads: (opts?: ColdLeadQuery & { all?: boolean }) => Promise<number>;
  /** Só o que teve movimento desde a data (painel do período). */
  loadPeriodLeads: (since: string) => Promise<boolean>;
  countColdLeads: (funnelIds: string[], venueIds?: string[]) => Promise<number>;
  loadFunnelLeads: (funnelIds: string[], venueIds?: string[]) => Promise<boolean>;
  loadOlderConversations: () => Promise<boolean>;
  loadContactLeads: (contactId: string) => Promise<void>;
  loadMyLeads: (userId: string) => Promise<void>;
  loadWonLeads: () => Promise<void>;
  countLeads: (opts: LeadCountQuery) => Promise<number | null>;
  ensureLeads: (ids: Array<string | null | undefined>) => Promise<void>;
  ensureLead: (leadId: string) => Promise<boolean>;
  /** Pré-carrega as últimas mensagens de várias conversas de uma vez (WhatsApp abre sem "carregando"). */
  prefetchLeadConversations: (leadIds: string[], perLead?: number) => Promise<void>;

  // CRM Leads — Stage & Assignment
  unindexedLeadsCount: number;
  reassignLeadFunnel: (leadId: string, destinationFunnelId: string, stageId?: string) => Promise<boolean>;
  reassignMultipleLeadsFunnel: (leadIds: string[], destinationFunnelId: string, stageId?: string) => Promise<{ successCount: number; failedCount: number }>;
  updateLeadStage: (leadId: string, newStage: CrmStage, lossReason?: string, boardFunnelId?: string) => void;
  addLeadNote: (leadId: string, noteText: string) => void;
  deleteNote: (leadId: string, activityId: string, onlyChat?: boolean) => Promise<boolean>;
  findPartnerHistory: (partnerLeadIds: string[]) => Promise<PartnerMessage[]>;
  carryPartnerHistory: (activityIds: string[], toLeadId: string) => Promise<boolean>;
  validateLead: (leadId: string) => void;
  invalidateLead: (leadId: string) => void;
  createLeadFromReferral: (data: {
    debutanteId: string;
    debutanteName: string;
    debutanteSlug: string;
    venueId: string;
    name: string;
    phone: string;
    age: number;
    group: string;
    notes?: string;
  }) => string;
  createLeadFromWhatsApp: (data: {
    venueId: string;
    phone: string;
    name?: string;
    firstMessage?: string;
    sourceId?: string;
    avatarUrl?: string;
    fromMe?: boolean;
    mediaUrl?: string;
    mediaType?: 'text' | 'image' | 'video' | 'audio' | 'document' | 'sticker';
    initialFunnelId?: string;
    initialStage?: CrmStage;
    /** Hora REAL da (primeira) mensagem. Sincronização usa a da primeira mensagem puxada: o lead nunca "entra hoje". */
    messageTimestamp?: string;
    /** wamid da mensagem: deduplica com a atividade gravada pelo webhook */
    messageId?: string;
  }) => Promise<string>;
  createLead: (data: {
    name: string;
    phone: string;
    email?: string;
    venueId: string;
    funnelId: string;
    stage?: CrmStage;
    source?: import('../types/admin').LeadSource;
    sourceId?: string;
    sourceName?: string;
    subSource?: string;
    eventType?: import('../types/admin').LeadEventType;
    eventDate?: string;
    estimatedGuests?: number;
    estimatedBudget?: number;
    temperature?: import('../types/admin').LeadTemperature;
    sdrId?: string;
    sdrName?: string;
    closerId?: string;
    closerName?: string;
    notes?: string;
    debutanteBirthDate?: string;
    customFieldValues?: Record<string, any>;
    tags?: string[];
    createdBy?: string;
    createdByName?: string;
    createdByAvatar?: string;
  }) => Promise<string>;
  rejectLead: (leadId: string, reason: string) => void;
  deleteLead: (leadId: string, reason?: string) => void;
  removeLeadFromFunnel: (leadId: string, reason: string) => Promise<boolean>;
  restoreLeadToFunnel: (leadId: string) => Promise<boolean>;
  deleteMultipleLeads: (leadIds: string[], reason?: string) => Promise<void>;
  moveLeadToClient: (leadId: string, targetFunnelId: string, targetStageId?: string, transferHistoryAndMessages?: boolean) => Promise<boolean>;
  moveMultipleLeadsToClient: (leadIds: string[], targetFunnelId: string, targetStageId?: string, transferHistoryAndMessages?: boolean, onProgress?: (current: number, total: number) => void) => Promise<boolean>;
  moveClientToLead: (clientId: string, targetFunnelId: string, targetStageId?: string) => Promise<boolean>;
  moveMultipleClientsToLead: (clientIds: string[], targetFunnelId: string, targetStageId?: string) => Promise<boolean>;
  archiveLead: (leadId: string, reason?: string) => Promise<boolean>;
  unarchiveLead: (leadId: string, funnelId?: string, stageId?: string) => Promise<boolean>;
  deletedLeadsHistory: DeletedLeadRecord[];
  mergeLeads: (primaryLeadId: string, secondaryLeadId: string) => Promise<boolean>;
  /** Vincula dois leads do mesmo funil (o dependente vira contato do principal). Devolve null se deu certo, ou a mensagem de erro. */
  linkLeads: (parentLeadId: string, childLeadId: string, fields?: Record<string, string>) => Promise<string | null>;
  unlinkLead: (childLeadId: string) => Promise<string | null>;
  resolveDuplicateLeads: (action: DuplicateResolutionAction, currentLeadId: string, duplicateLeadId: string) => Promise<boolean>;
  consolidateAllDuplicateLeads: () => Promise<{ mergedCount: number }>;
  syncWhatsAppHistoryGap: (options?: {
    sourceId?: string;
    instanceToken?: string;
    timeWindowMinutes?: number;
    startTimestamp?: number;
    endTimestamp?: number;
    createMissingLeads?: boolean;
  }) => Promise<{ recoveredCount: number; newLeadsCount: number; updatedLeadsCount: number }>;
  closeLeadSale: (leadId: string) => void;
  /** Move o lead para Ganho quando o contrato já foi criado por outro caminho (proposta virou contrato). */
  markLeadWon: (leadId: string, sale: { dealValue: number; packageSold?: string; eventDate: string; eventType?: string; guestCount?: number }) => void;
  closeLeadSaleWithValue: (
    leadId: string,
    dealValue: number,
    packageSold: string,
    contractDate?: string,
    closerNotes?: string,
    extraOptions?: {
      contractTitle?: string;
      contractFileUrl?: string;
      paymentFileUrl?: string;
      paymentFileName?: string;
      downPayment?: number;
      installmentsCount?: number;
      paymentPlan?: import('../utils/paymentPlan').PaymentPlan;
      hasCreditCard?: boolean;
      contractSignedFileUrl?: string;
      contractSignedFileName?: string;
      guestCount?: number;
      eventYear?: number | string;
      updateExistingClient?: boolean;
      existingClientId?: string;
      createNewClient?: boolean;
      targetStageId?: string;
      birthdayPersonName?: string;
      birthdayPersonPhone?: string;
      birthdayPersonBirthdate?: string;
      payerName?: string;
      payerPhone?: string;
      payerEmail?: string;
      payerCpf?: string;
      payerAddress?: string;
      payerNeighborhood?: string;
      paymentTerms?: string;
      promises?: string;
      specialConditions?: { financeiro?: string; decoracao?: string; outros?: string };
    }
  ) => void;
  updateLeadData: (leadId: string, data: Partial<Lead>) => void;
  updateLeadActivity: (leadId: string, activityId: string, updates: Partial<LeadActivity>) => void;
  assignLead: (leadId: string, assigneeName: string) => void;
  claimLeadIfUnassigned: (leadId: string, claimantName?: string) => void;

  // SDR / Closer — Dual Responsibility
  assignLeadSdr: (leadId: string, sdrId: string) => void;
  assignLeadCloser: (leadId: string, closerId: string) => void;
  removeLeadCloser: (leadId: string) => void;
  removeLeadSdr: (leadId: string) => void;

  // Lead Distribution (Round Robin)
  distributeLeadRoundRobin: (venueId: string) => Collaborator | null;

  // Lead Tasks & Activities
  addLeadTask: (leadId: string, task: Omit<LeadTask, 'id' | 'leadId' | 'createdAt' | 'status'>) => string;
  updateLeadTask: (leadId: string, taskId: string, updates: Partial<LeadTask>) => void;
  completeLeadTask: (leadId: string, taskId: string) => void;
  deleteLeadTask: (leadId: string, taskId: string) => void;
  addLeadActivity: (leadId: string, activity: Omit<LeadActivity, 'id' | 'timestamp' | 'leadId'>) => void;

  // Query Helpers
  getLeadsByCollaborator: (collaboratorId: string) => Lead[];
  getTasksByCollaborator: (collaboratorId: string) => (LeadTask & { leadName: string; leadId: string })[];
  getDebutanteBySlug: (slug: string) => DebutanteAccount | undefined;
  getVenueById: (venueId: string) => Venue | undefined;
  getCollaboratorById: (id: string) => Collaborator | undefined;

  // Benefits & VIP Catalogs
  addBenefitCatalogItem: (data: Omit<BenefitCatalogItem, 'id' | 'createdAt'>) => string;
  updateBenefitCatalogItem: (id: string, data: Partial<BenefitCatalogItem>) => void;
  deleteBenefitCatalogItem: (id: string) => void;
  addVipCatalogItem: (data: Omit<VipRewardCatalogItem, 'id' | 'createdAt'>) => string;
  updateVipCatalogItem: (id: string, data: Partial<VipRewardCatalogItem>) => void;
  deleteVipCatalogItem: (id: string) => void;

  // Journey Templates
  addTemplate: (data: Omit<JourneyTemplate, 'id' | 'createdAt'>) => string;
  updateTemplate: (id: string, data: Partial<JourneyTemplate>) => void;
  deleteTemplate: (id: string) => void;
  applyTemplateToDebutante: (debutanteId: string, templateId: string) => void;
  shareJourneyTemplateToVenue: (templateId: string, targetVenueId: string) => void;
  shareCatalogItemToVenue: (type: 'benefit' | 'vip', itemId: string, targetVenueId: string) => void;

  // WhatsApp Quick Messages (Mensagens Rápidas com '/')
  quickMessages: QuickMessage[];
  /** Busca de novo as mensagens rápidas (as de outras pessoas não chegam em tempo real) */
  refreshQuickMessages: () => Promise<void>;
  addQuickMessage: (data: Omit<QuickMessage, 'id' | 'createdAt' | 'updatedAt'>) => Promise<string>;
  updateQuickMessage: (id: string, data: Partial<QuickMessage>) => Promise<void>;
  deleteQuickMessage: (id: string) => Promise<void>;
  toggleQuickMessageActive: (id: string, active: boolean) => Promise<void>;

  // Appointments & Unified Agenda
  appointments: Appointment[];
  addAppointmentForDebutante: (debutanteId: string, appData: Omit<Appointment, 'id'>) => void;
  updateAppointmentForDebutante: (debutanteId: string, appId: string, appData: Partial<Appointment>) => void;
  deleteAppointmentForDebutante: (debutanteId: string, appId: string) => void;
  addAppointment: (appData: Omit<Appointment, 'id'>) => Promise<Appointment | null>;
  updateAppointment: (appId: string, appData: Partial<Appointment>) => Promise<boolean>;
  deleteAppointment: (appId: string) => Promise<boolean>;
  refreshAppointments: () => Promise<Appointment[]>;

  // Motor de Disponibilidade de Agenda & Compromissos Comerciais (Visitas e Degustações)
  venueAgendaConfigs: VenueAgendaConfig[];
  updateVenueAgendaConfig: (config: VenueAgendaConfig) => Promise<boolean>;
  /** Tipos de agendamento de todas as unidades do escopo (visita, degustação e os criados pelo usuário). */
  appointmentTypes: AppointmentTypeDef[];
  /** Tipos ativos de uma unidade; sem cadastro ainda, visita e degustação de fábrica. */
  typesForVenue: (venueId?: string | null) => AppointmentTypeDef[];
  /** Nome do tipo (ex.: 'Visita comercial'); chave desconhecida volta como veio. */
  appointmentTypeLabel: (key: string, venueId?: string | null) => string;
  createAppointmentType: (venueId: string, label: string, opts?: { color?: string; area?: 'comercial' | 'pos_venda'; participantMode?: 'closer' | 'team' }) => Promise<AppointmentTypeDef | null>;
  updateAppointmentType: (id: string, patch: Partial<Pick<AppointmentTypeDef, 'label' | 'color' | 'area' | 'participantMode' | 'isActive' | 'cover' | 'settings'>>) => Promise<boolean>;
  getNextCloserRoundRobinPreview: (venueId: string, date?: string, time?: string) => Collaborator | null;
  consumeCloserRoundRobinSlot: (venueId: string, date?: string, time?: string) => Promise<Collaborator | null>;
  updateCommercialCommitment: (leadId: string, type: string, patch: { time: string; pax: number; responsibleCollaboratorId?: string; responsibleName?: string; notes?: string; date?: string; status?: CommercialCommitment['status'] }) => Promise<boolean>;
  deleteCommercialCommitment: (leadId: string, type: string) => Promise<boolean>;
  scheduleCommercialCommitment: (leadId: string, type: string, commitmentData: {
    date: string;
    time: string;
    durationMinutes?: number;
    pax: number;
    responsibleCollaboratorId?: string;
    responsibleName?: string;
    notes?: string;
    venueId?: string;
  }) => Promise<boolean>;
  completeCommercialCommitment: (leadId: string, type: string, feedback?: string) => Promise<boolean>;
  /** Registra como foi a visita/degustação (compareceu ou não compareceu), só depois do dia e horário marcados. */
  recordCommitmentResult: (leadId: string, type: string, result: 'completed' | 'no_show', note?: string) => Promise<boolean>;
  cancelCommercialCommitment: (leadId: string, type: string, reason?: string, statusOverride?: 'cancelled' | 'no_show') => Promise<boolean>;

  // Agenda de Eventos da Negócio (Trava de Data Compartilhada)
  venueEvents: VenueEvent[];
  addVenueEvent: (eventData: Omit<VenueEvent, 'id' | 'masterId' | 'createdAt' | 'updatedAt'>) => Promise<VenueEvent | null>;
  updateVenueEvent: (eventId: string, updates: Partial<VenueEvent>) => Promise<boolean>;
  deleteVenueEvent: (eventId: string) => Promise<boolean>;


  // General & Personal Tasks (Home / CRM)
  tasks: AdminTask[];
  addTask: (data: Omit<AdminTask, 'id' | 'createdAt'>) => string;
  updateTask: (id: string, data: Partial<AdminTask>) => void;
  deleteTask: (id: string) => void;
  toggleTaskStatus: (id: string) => void;
  addTaskComment: (taskId: string, text: string) => void;
  completeTaskWithFeedback: (taskId: string, feedback: string, customFinalStatus?: TaskStatus) => void;

  // MQL (Marketing Qualified Lead) System
  mqlQuestions: MqlQuestion[];
  addMqlQuestion: (data: Omit<MqlQuestion, 'id'>) => string;
  updateMqlQuestion: (id: string, data: Partial<MqlQuestion>) => void;
  deleteMqlQuestion: (id: string) => void;
  saveLeadMqlAnswers: (leadId: string, answers: Record<string, string>, score: number, level: LeadMqlLevel, snapshot?: MqlSnapshot) => void;
  resetVenueLeadsMql: (venueId: string) => void;

  // Commercial Funnel Lead Goal
  leadGoal: import('../types/admin').LeadGoal;
  setLeadGoal: (goal: import('../types/admin').LeadGoal) => void;

  // Feature Flags (Developer Controlled)
  featureFlags: Record<FeatureFlagId, FeatureFlagStatus>;
  updateFeatureFlag: (featureId: FeatureFlagId, status: FeatureFlagStatus, comingSoonMessage?: string) => void;
  getFeatureStatus: (featureId: FeatureFlagId) => FeatureFlagStatus;
  featureDescriptions: Record<FeatureFlagId, string>;
  updateFeatureComingSoonMessage: (flagId: FeatureFlagId, message: string) => void;
  isFlagsLoaded: boolean;

  // Support Tickets & Bug Reports (Audio 3)
  supportTickets: SupportTicket[];
  createSupportTicket: (ticket: Omit<SupportTicket, 'id' | 'ticketCode' | 'createdAt' | 'updatedAt' | 'messages'>) => Promise<SupportTicket | null>;
  updateSupportTicketStatus: (ticketId: string, status: SupportTicketStatus) => Promise<boolean>;
  sendSupportMessage: (ticketId: string, message: string) => Promise<boolean>;

  // System Announcements (Developer Broadcast & Read Receipts)
  announcements: SystemAnnouncement[];
  createAnnouncement: (data: Omit<SystemAnnouncement, 'id' | 'createdAt' | 'readReceipts' | 'authorId'>) => Promise<string>;
  markAnnouncementAsRead: (announcementId: string) => Promise<void>;
  reactivateAnnouncement: (announcementId: string) => Promise<void>;

  // Multi-Tenant & Developer Management
  allCollaborators: Collaborator[];
  allVenues: Venue[];
  allDebutantes: DebutanteAccount[];
  allLeads: Lead[];
  allTasks: AdminTask[];
  allSources: Source[];
  allMqlQuestions: MqlQuestion[];
  addMasterAccount: (name: string, email: string) => string;
  toggleMasterAccountStatus: (masterId: string, active: boolean) => void;
  isInitialSyncComplete: boolean;
  /** A busca das unidades falhou: não é conta vazia. */
  dataLoadFailed: boolean;
  hasCachedData: boolean;
  sendCollaboratorInvite: (
    email: string,
    name?: string,
    role?: string,
    extra?: {
      masterId?: string;
      venueId?: string;
      venueIds?: string[];
      sectors?: string[];
      department?: string;
      permissions?: string[];
    }
  ) => Promise<InviteResult>;
  /** Convida só pelo e-mail: nome, telefone e foto são preenchidos pela própria pessoa. */
  inviteCollaborator: (data: InviteData) => Promise<InviteResult>;
  systemSlaConfig: SystemSlaConfig;
  updateSystemSlaConfig: (config: Partial<SystemSlaConfig>) => Promise<void>;
  forceLogout: (reason?: string) => void;
}

import { LEADS_CACHE_KEY, LEADS_CACHE_MAX_CHARS } from '../utils/storageGuard';
import { setConnectionFromStatus } from '../utils/connectionState';
import { AdminLostReasonModal } from '../components/admin/AdminLostReasonModal';
import { lossReasonsOf } from '../utils/lossReasons';
const AdminStateContext = createContext<AdminContextType | undefined>(undefined);

export const AdminStateProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [currentUser, setCurrentUser] = useState<AdminUser | null>(() => {
    const saved = localStorage.getItem(STORAGE_KEY_USER);
    if (saved) {
      try {
        const u = JSON.parse(saved);
        if (u) {
          const isUserDev = Boolean(u.isDev || u.email?.toLowerCase() === 'patrickcouto.oficial@gmail.com');
          return { ...u, isDev: isUserDev };
        }
      } catch { }
    }
    return DEFAULT_ADMIN_USER;
  });

  const [collaborators, setCollaborators] = useState<Collaborator[]>(() => {
    const saved = localStorage.getItem(STORAGE_KEY_COLLABORATORS);
    return saved ? JSON.parse(saved) : DEFAULT_COLLABORATORS;
  });

  const [venues, setVenues] = useState<Venue[]>(() => {
    const saved = localStorage.getItem(STORAGE_KEY_VENUES);
    return saved ? JSON.parse(saved) : DEFAULT_VENUES;
  });

  const [debutantes, setDebutantes] = useState<DebutanteAccount[]>(() => {
    const saved = localStorage.getItem(STORAGE_KEY_DEBUTANTES);
    return saved ? JSON.parse(saved) : DEFAULT_DEBUTANTES;
  });

  const [clients, setClients] = useState<Client[]>(() => {
    const saved = localStorage.getItem(STORAGE_KEY_CLIENTS);
    if (saved) {
      try {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed) && parsed.length > 0) return parsed;
      } catch { }
    }
    return [];
  });

  const [systemSlaConfig, setSystemSlaConfig] = useState<SystemSlaConfig>(() => {
    try {
      const saved = localStorage.getItem(STORAGE_KEY_SLA_CONFIG);
      if (saved) {
        const parsed = JSON.parse(saved);
        if (parsed && typeof parsed.idealMinutes === 'number') return parsed;
      }
    } catch { }
    return DEFAULT_SYSTEM_SLA_CONFIG;
  });

  const updateSystemSlaConfig = useCallback(async (newConfig: Partial<SystemSlaConfig>) => {
    setSystemSlaConfig(prev => {
      const updated = { ...prev, ...newConfig };
      try {
        localStorage.setItem(STORAGE_KEY_SLA_CONFIG, JSON.stringify(updated));
      } catch { }
      return updated;
    });
  }, []);

  // Conjuntos de proteção anti-flicker para exclusões recentes
  const deletedDebutanteIdsRef = React.useRef<Set<string>>(new Set());
  const deletedLeadIdsRef = React.useRef<Set<string>>(new Set());
  // Mudancas de etapa de cliente ainda em gravacao: o Realtime nao pode sobrescrever com o valor antigo (card "voltando")
  const pendingClientStageRef = React.useRef<Map<string, string>>(new Map());
  // Conversas de contrato (pos-venda) vivem em clients.activities: gravacao com debounce por cliente.
  // Enquanto ha gravacao pendente, o Realtime nao pode substituir as atividades locais.
  const clientChatPersistTimersRef = React.useRef<Map<string, ReturnType<typeof setTimeout>>>(new Map());
  const persistClientChat = (clientId: string) => {
    const timers = clientChatPersistTimersRef.current;
    const prevTimer = timers.get(clientId);
    if (prevTimer) clearTimeout(prevTimer);
    timers.set(clientId, setTimeout(() => {
      timers.delete(clientId);
      const c = clientsRef.current.find(x => x.id === clientId);
      if (!c) return;
      const activeMaster = currentUserRef.current?.masterId || currentUserRef.current?.id;
      clientService.upsert(c, c.masterId || activeMaster || undefined)
        .catch(err => console.error('[persistClientChat] Falha ao gravar conversa do contrato:', err));
    }, 700));
  };
  const deletedTaskIdsRef = React.useRef<Set<string>>(new Set());
  const deletedCollabIdsRef = React.useRef<Set<string>>(new Set());

  // Refs para acesso ao vivo dentro de callbacks SSE sem re-registrar listeners
  const currentUserRef = React.useRef<AdminUser | null>(currentUser);
  currentUserRef.current = currentUser;
  const leadsRef = React.useRef<Lead[]>([]);
  const clientsRef = React.useRef<Client[]>([]);
  const sourcesRef = React.useRef<Source[]>([]);
  const venuesRef = React.useRef<Venue[]>([]);
  const funnelsRef = React.useRef<CommercialFunnel[]>([]);
  const collaboratorsRef = React.useRef<Collaborator[]>([]);
  const recentLiveLeadAlertRef = React.useRef<Map<string, number>>(new Map());

  // Gera notificacoes (idempotente por dedupeKey) apenas com dados do Master ativo.
  // So usa refs: seguro dentro dos handlers Realtime registrados uma unica vez.
  const emitNotifications = (
    build: (ctx: { masterId: string; collaborators: Collaborator[]; funnels: CommercialFunnel[] }) => NewNotification[],
  ) => {
    try {
      const user = currentUserRef.current;
      const masterId = user?.masterId || user?.id;
      if (!masterId) return;
      const collaborators = collaboratorsRef.current.filter(c => c.id === masterId || c.masterId === masterId);
      const funnels = funnelsRef.current.filter(f => !f.masterId || f.masterId === masterId);
      const rows = build({ masterId, collaborators, funnels });
      if (rows.length === 0) { logNotif('gerar', 'Evento sem destinatários (verifique responsáveis e equipe)', false); return; }
      void notificationService.createMany(rows);
    } catch (err) {
      console.error('[notifications] emit', err);
    }
  };

  // Aviso AO VIVO de mensagem recebida / lead novo: pop-up + som para quem esta com o sistema aberto, sem gravar no banco.
  // O indicador que permanece e o contador de nao lidas do proprio WhatsApp. So avisa o dono do lead (ou quem poderia ser).
  const emitLiveAlert = (kind: 'message' | 'new_opportunity', lead: Lead, text: string, key: string) => {
    try {
      const user = currentUserRef.current;
      if (!user) return;
      // conversa aberta: quem está nela ouve a resposta, seja ou não o responsável (vale para cliente do pós-venda)
      const chatOpen = kind === 'message' && isChatOpen(lead.id, lead.phone);
      if (chatOpen && (isAppOnScreen() || lead.isClient)) { playCue('message_open'); return; }
      if (lead.isClient) return;
      const masterId = user.masterId || user.id;
      const collaborators = collaboratorsRef.current.filter(c => c.id === masterId || c.masterId === masterId);
      const funnel = funnelsRef.current.find(f => f.id === lead.funnelId && (!f.masterId || f.masterId === masterId));
      const stage = funnel?.stages?.find(s => s.id === lead.stage);
      const recipients = getLeadNotificationRecipientIds(funnel, stage, lead, collaborators, { masterId });
      // conversa fechada: avisa só o responsável; aberta em segundo plano, quem não é responsável ouve o toque discreto
      if (!recipients.includes(user.id)) {
        if (chatOpen) { playCue('message_open'); return; }
        const noTeam = recipients.length === 0 && !lead.sdrId && !lead.closerId && funnel
          && !(funnel.teamMemberIds?.length || funnel.assignedSdrIds?.length || funnel.closerIds?.length);
        logNotif('detectar', `${kind === 'message' ? 'Mensagem' : 'Lead novo'} de ${lead.name}: ${noTeam ? 'funil sem equipe configurada' : `não é para você (${recipients.length} destinatário(s))`}`);
        return;
      }
      const now = Date.now();
      const recentOppAt = recentLiveLeadAlertRef.current.get(lead.id);
      if (kind === 'new_opportunity') {
        recentLiveLeadAlertRef.current.set(lead.id, now);
        if (recentLiveLeadAlertRef.current.size > 200) {
          recentLiveLeadAlertRef.current.delete(recentLiveLeadAlertRef.current.keys().next().value as string);
        }
      }
      const isFreshOppMessage = kind === 'message' && Boolean(recentOppAt && now - recentOppAt < 6000);
      const preview = (text || '').replace(/^\[media:[^\]]*\]\s*/i, '').replace(/\s+/g, ' ').trim();
      const title = kind === 'new_opportunity'
        ? 'Nova oportunidade'
        : (isFreshOppMessage ? `Nova oportunidade · ${lead.name || 'Contato'}` : (lead.name || 'Nova mensagem'));
      window.dispatchEvent(new CustomEvent('f5:live-alert', {
        detail: {
          id: `live:${key}`,
          masterId,
          recipientId: user.id,
          type: isFreshOppMessage ? 'new_opportunity' : kind,
          title,
          body: kind === 'message' ? (preview.length > 110 ? `${preview.slice(0, 109)}…` : preview) || 'Mensagem recebida' : [lead.name, lead.sourceName].filter(Boolean).join(' · '),
          entityType: 'lead',
          entityId: lead.id,
          payload: { leadId: lead.id, leadName: lead.name, avatarUrl: lead.avatarUrl, funnelId: lead.funnelId },
          dedupeKey: `live:${key}`,
          deliveryStatus: 'delivered',
          createdAt: new Date().toISOString(),
        },
      }));
    } catch (err) {
      console.error('[notifications] aviso ao vivo', err);
    }
  };

  // leads buscados sob demanda (funil aberto, conversa antiga, perdido parado...)
  const onDemandIds = useRef(new Set<string>());
  const allColdLoaded = useRef<Promise<number> | null>(null);
  const allLeadsLoaded = useRef(false);
  const funnelLoads = useRef(new Map<string, Promise<boolean>>());
  const loadedFunnelIds = useRef(new Set<string>());
  const askedLeadIds = useRef(new Set<string>());
  const olderCursor = useRef<{ before: string; done: boolean; running: Promise<boolean> | null }>({ before: '', done: false, running: null });
  const resetOnDemand = () => {
    onDemandIds.current.clear(); allColdLoaded.current = null; allLeadsLoaded.current = false;
    funnelLoads.current.clear(); loadedFunnelIds.current.clear(); askedLeadIds.current.clear();
    olderCursor.current = { before: '', done: false, running: null };
  };
  const [leads, setLeads] = useState<Lead[]>(() => {
    try {
      localStorage.removeItem('bonomo_admin_leads_v7');
      localStorage.removeItem('f5_admin_leads_v8');
    } catch { }
    const saved = localStorage.getItem(STORAGE_KEY_LEADS);
    const parsed: Lead[] = saved ? JSON.parse(saved) : DEFAULT_LEADS;
    const mapped = parsed.map(lead => {
      const code = lead.code || generateLeadCode();
      const name = (!lead.name || lead.name.trim() === '' || lead.name === 'Sem nome' || lead.name === 'Lead Sem Nome')
        ? code
        : lead.name;
      const phone = lead.phone;
      const avatarUrl = lead.avatarUrl;
      return { ...lead, code, name, phone, avatarUrl };
    });

    // ── Consolidação e merge automático de duplicados por telefone ──────────
    // Unifica múltiplos leads do mesmo telefone, preservando e ordenando todas as mensagens
    const groups: Lead[][] = [];
    for (const lead of mapped) {
      const cleanPhone = (lead.phone || '').replace(/\D/g, '');
      if (cleanPhone.length < 8) {
        groups.push([lead]);
        continue;
      }
      const matchedGroup = groups.find(g => g.some(existing => {
        // REGRA DE OURO: Leads de funis diferentes NUNCA devem ser consolidados/apagados entre si!
        if (existing.funnelId && lead.funnelId && existing.funnelId !== lead.funnelId) return false;
        // REGRA DE OURO: Um Lead do CRM e um Cliente de Pós-Venda nunca devem ser mesclados
        if (Boolean(existing.isClient) !== Boolean(lead.isClient)) return false;
        // REGRA DE CLIENTE + CONTRATO: clientes com contratos distintos permanecem separados
        if (existing.isClient || lead.isClient) {
          const cA = existing.contractId || existing.associated_contract_id || (existing as any).migratedToContractId || '';
          const cB = lead.contractId || lead.associated_contract_id || (lead as any).migratedToContractId || '';
          if (cA && cB && cA !== cB) return false;
          if ((cA && !cB) || (!cA && cB)) return false;
        }
        return isPhoneMatch(existing.phone, lead.phone);
      }));
      if (matchedGroup) {
        matchedGroup.push(lead);
      } else {
        groups.push([lead]);
      }
    }

    const consolidated: Lead[] = [];
    for (const group of groups) {
      if (group.length === 1) {
        consolidated.push(group[0]);
        continue;
      }

      // Eleger o lead Master
      group.sort((a, b) => {
        const hasCustomNameA = a.name && !a.name.startsWith('LEAD-') && !a.name.startsWith('LD-') && a.name !== 'Sem nome';
        const hasCustomNameB = b.name && !b.name.startsWith('LEAD-') && !b.name.startsWith('LD-') && b.name !== 'Sem nome';
        if (hasCustomNameA && !hasCustomNameB) return -1;
        if (!hasCustomNameA && hasCustomNameB) return 1;

        const actsA = a.activities?.length || 0;
        const actsB = b.activities?.length || 0;
        if (actsB !== actsA) return actsB - actsA;

        // Prioriza o lead mais recente se ambos forem equivalentes
        return new Date(b.updatedAt || b.createdAt || 0).getTime() - new Date(a.updatedAt || a.createdAt || 0).getTime();
      });

      const master = { ...group[0] };
      for (const secondary of group.slice(1)) {
        master.activities = mergeAndSortActivities(master.activities || [], secondary.activities || [], master.id);
        if ((!master.name || master.name.startsWith('LEAD-') || master.name === 'Sem nome') && secondary.name && !secondary.name.startsWith('LEAD-')) {
          master.name = secondary.name;
        }
        if (!master.avatarUrl && secondary.avatarUrl) master.avatarUrl = secondary.avatarUrl;
        if (!master.email && secondary.email) master.email = secondary.email;
        if (!master.eventDate && secondary.eventDate) master.eventDate = secondary.eventDate;
      }
      consolidated.push(master);
    }
    // ────────────────────────────────────────────────────────────────────
    return consolidated;
  });

  const [mqlQuestions, setMqlQuestions] = useState<MqlQuestion[]>(() => {
    const saved = localStorage.getItem(STORAGE_KEY_MQL_QUESTIONS);
    if (saved) {
      try {
        return JSON.parse(saved);
      } catch {
        return [];
      }
    }
    return [];
  });

  const [deletedLeadsHistory, setDeletedLeadsHistory] = useState<DeletedLeadRecord[]>(() => {
    const saved = localStorage.getItem(STORAGE_KEY_DELETED_LEADS);
    if (saved) {
      try {
        return JSON.parse(saved);
      } catch {
        return [];
      }
    }
    return [];
  });

  const [templates, setTemplates] = useState<JourneyTemplate[]>(() => {
    const saved = localStorage.getItem(STORAGE_KEY_TEMPLATES);
    return saved ? JSON.parse(saved) : DEFAULT_TEMPLATES;
  });

  const [quickMessages, setQuickMessages] = useState<QuickMessage[]>(() => {
    const saved = localStorage.getItem(STORAGE_KEY_QUICK_MESSAGES);
    // descarta os antigos exemplos de fábrica que ficaram guardados no navegador
    return saved ? (JSON.parse(saved) as QuickMessage[]).filter(m => !String(m.id).startsWith('qm_')) : [];
  });

  const [benefitsCatalog, setBenefitsCatalog] = useState<BenefitCatalogItem[]>(() => {
    const saved = localStorage.getItem(STORAGE_KEY_BENEFITS);
    return saved ? JSON.parse(saved) : DEFAULT_BENEFITS_CATALOG;
  });

  const [vipCatalog, setVipCatalog] = useState<VipRewardCatalogItem[]>(() => {
    const saved = localStorage.getItem(STORAGE_KEY_VIP_CATALOG);
    return saved ? JSON.parse(saved) : DEFAULT_VIP_CATALOG;
  });

  const [tasks, setTasks] = useState<AdminTask[]>(() => {
    const saved = localStorage.getItem(STORAGE_KEY_TASKS);
    return saved ? JSON.parse(saved) : [];
  });

  const [appointmentTypes, setAppointmentTypes] = useState<AppointmentTypeDef[]>([]);
  const [venueAgendaConfigs, setVenueAgendaConfigs] = useState<VenueAgendaConfig[]>(() => {
    const saved = localStorage.getItem(STORAGE_KEY_AGENDA_CONFIGS);
    return saved ? JSON.parse(saved) : [];
  });

  const [appointments, setAppointments] = useState<Appointment[]>(() => {
    const saved = localStorage.getItem(STORAGE_KEY_APPOINTMENTS);
    return saved ? JSON.parse(saved) : [];
  });

  const [venueEvents, setVenueEvents] = useState<VenueEvent[]>(() => {
    const saved = safeLocalStorageGet(STORAGE_KEY_VENUE_EVENTS);
    return saved ? JSON.parse(saved) : [];
  });

  const [funnels, setFunnels] = useState<CommercialFunnel[]>(() => {
    const saved = localStorage.getItem(STORAGE_KEY_FUNNELS);
    if (!saved) return [];
    try {
      const parsed: CommercialFunnel[] = JSON.parse(saved);
      return parsed.filter(f =>
        f.id !== 'indicacao' &&
        f.id !== 'trafego' &&
        f.id !== 'parcerias'
      );
    } catch {
      return [];
    }
  });

  const [theme, setThemeState] = useState<ThemeMode>(() => {
    const saved = localStorage.getItem(STORAGE_KEY_THEME) as ThemeMode | null;
    return saved || 'light'; // Default to light SaaS theme as requested
  });

  const [leadGoal, setLeadGoalState] = useState<import('../types/admin').LeadGoal>(() => {
    const saved = localStorage.getItem(STORAGE_KEY_LEAD_GOAL);
    if (saved) {
      try { return JSON.parse(saved); } catch { }
    }
    const endOfMonth = new Date(new Date().getFullYear(), new Date().getMonth() + 1, 0).toISOString().split('T')[0];
    return { target: 30, deadline: endOfMonth, title: 'Meta Mensal de Leads' };
  });

  const setLeadGoal = (goal: import('../types/admin').LeadGoal) => {
    setLeadGoalState(goal);
    safeLocalStorageSet(STORAGE_KEY_LEAD_GOAL, JSON.stringify(goal));
  };

  const [featureFlags, setFeatureFlags] = useState<Record<FeatureFlagId, FeatureFlagStatus>>(() => {
    const saved = localStorage.getItem(STORAGE_KEY_FEATURE_FLAGS);
    if (saved) {
      try { return { ...DEFAULT_FEATURE_FLAGS, ...JSON.parse(saved) }; } catch { }
    }
    return DEFAULT_FEATURE_FLAGS;
  });

  // Pausa geral de mensagens (chave remota whatsapp_messaging): espelha no modulo usado pelos servicos
  useEffect(() => {
    setMessagingPausedFromFlag(featureFlags.whatsapp_messaging);
  }, [featureFlags.whatsapp_messaging]);
  useEffect(() => { void refreshMessagingPause(); }, []);
  useEffect(() => { registerFinishedStages(funnels); }, [funnels]);

  // Cache local de conversas (IndexedDB): liga/desliga pela chave remota chat_local_cache
  useEffect(() => {
    const on = featureFlags.chat_local_cache !== 'disabled' && featureFlags.chat_local_cache !== 'coming_soon';
    chatCache.setEnabled(on);
  }, [featureFlags.chat_local_cache]);

  // Abre o cache do usuario e preenche as conversas ja vistas (a tela mostra as mensagens antes do banco responder)
  useEffect(() => {
    if (!currentUser) return;
    let cancelled = false;
    const scope = `${currentUser.masterId || currentUser.id}:${currentUser.id}`;
    chatCache.init(scope).then(() => {
      if (cancelled) return;
      setLeads(prev => prev.map(lead => {
        const cached = chatCache.get(lead.id);
        if (!cached || cached.length === 0) return lead;
        const current = lead.activities || [];
        const ids = new Set(current.map(a => a.id));
        if (!cached.some(a => !ids.has(a.id))) return lead;
        return { ...lead, activities: mergeAndSortActivities(current, cached, lead.id) };
      }));
    });
    return () => { cancelled = true; };
  }, [currentUser?.id, currentUser?.masterId]); // eslint-disable-line react-hooks/exhaustive-deps

  // Ao ocultar/fechar a aba, guarda no cache as conversas que ja estavam no cache (inclui o que chegou em tempo real)
  useEffect(() => {
    const persist = () => {
      const now = Date.now();
      leadsRef.current.forEach(l => {
        if (l.activities && l.activities.length > 0 && chatCache.has(l.id)) chatCache.save(l.id, l.activities, now);
      });
      chatCache.flush();
    };
    const onVisibility = () => { if (document.visibilityState === 'hidden') persist(); };
    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('pagehide', persist);
    return () => {
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('pagehide', persist);
    };
  }, []);

  const [featureDescriptions, setFeatureDescriptions] = useState<Record<FeatureFlagId, string>>(() => {
    const saved = localStorage.getItem(STORAGE_KEY_FEATURE_DESCRIPTIONS);
    if (saved) {
      try { return JSON.parse(saved); } catch { }
    }
    return {} as Record<FeatureFlagId, string>;
  });

  const [isFlagsLoaded, setIsFlagsLoaded] = useState<boolean>(isDemoMode);
  const [isInitialSyncComplete, setIsInitialSyncComplete] = useState<boolean>(isDemoMode); // demonstração: não há banco para esperar
  const [dataLoadFailed, setDataLoadFailed] = useState(false);
  // Lista completa da última visita já na tela: dashboard e funis não esperam o banco
  const [hasCachedData, setHasCachedData] = useState<boolean>(false);

  const [supportTickets, setSupportTickets] = useState<SupportTicket[]>(() => {
    const saved = localStorage.getItem(STORAGE_KEY_SUPPORT_TICKETS);
    if (saved) {
      try { return JSON.parse(saved); } catch { }
    }
    return [];
  });

  const updateFeatureComingSoonMessage = (flagId: FeatureFlagId, message: string) => {
    setFeatureDescriptions(prev => {
      const updated = { ...prev, [flagId]: message };
      safeLocalStorageSet(STORAGE_KEY_FEATURE_DESCRIPTIONS, JSON.stringify(updated));
      return updated;
    });

    try {
      window.dispatchEvent(new CustomEvent('bonomo_feature_flag_changed', {
        detail: { featureId: flagId, status: featureFlags[flagId] || 'coming_soon', comingSoonMessage: message }
      }));
    } catch { }

    featureFlagService.update(flagId, featureFlags[flagId] || 'coming_soon', message);
  };

  const createSupportTicket = async (ticketData: Omit<SupportTicket, 'id' | 'ticketCode' | 'createdAt' | 'updatedAt' | 'messages'>): Promise<SupportTicket | null> => {
    const randomCode = Math.floor(10000 + Math.random() * 90000);
    const ticketCode = `#TKT-${randomCode}`;
    const newTicket = await supportService.createTicket({
      ...ticketData,
      ticketCode,
    });
    if (newTicket) {
      setSupportTickets(prev => {
        const updated = [newTicket, ...prev.filter(t => t.id !== newTicket.id)];
        safeLocalStorageSet(STORAGE_KEY_SUPPORT_TICKETS, JSON.stringify(updated));
        return updated;
      });
      return newTicket;
    }
    return null;
  };

  const updateSupportTicketStatus = async (ticketId: string, status: SupportTicketStatus): Promise<boolean> => {
    setSupportTickets(prev => {
      const updated = prev.map(t => t.id === ticketId ? { ...t, status, updatedAt: new Date().toISOString() } : t);
      safeLocalStorageSet(STORAGE_KEY_SUPPORT_TICKETS, JSON.stringify(updated));
      return updated;
    });
    return await supportService.updateStatus(ticketId, status);
  };

  const sendSupportMessage = async (ticketId: string, message: string): Promise<boolean> => {
    if (!currentUser || !message.trim()) return false;
    const msg = await supportService.addMessage({
      ticketId,
      senderId: currentUser.id,
      senderName: currentUser.name,
      senderRole: currentUser.role,
      message: message.trim(),
    });
    if (msg) {
      setSupportTickets(prev => {
        const updated = prev.map(t => {
          if (t.id === ticketId) {
            return {
              ...t,
              updatedAt: new Date().toISOString(),
              messages: [...(t.messages || []), msg],
            };
          }
          return t;
        });
        safeLocalStorageSet(STORAGE_KEY_SUPPORT_TICKETS, JSON.stringify(updated));
        return updated;
      });
      return true;
    }
    return false;
  };

  const [announcements, setAnnouncements] = useState<SystemAnnouncement[]>(() => {
    const saved = localStorage.getItem(STORAGE_KEY_ANNOUNCEMENTS);
    if (saved) {
      try { return JSON.parse(saved); } catch { }
    }
    return [];
  });

  const createAnnouncement = async (data: Omit<SystemAnnouncement, 'id' | 'createdAt' | 'readReceipts' | 'authorId'>): Promise<string> => {
    const id = generateUuid();
    const newAnn: SystemAnnouncement = {
      ...data,
      id,
      createdAt: new Date().toISOString(),
      authorId: currentUser?.id || 'dev',
      readReceipts: [],
    };
    setAnnouncements(prev => {
      const updated = [newAnn, ...prev];
      safeLocalStorageSet(STORAGE_KEY_ANNOUNCEMENTS, JSON.stringify(updated));
      return updated;
    });

    if (isSupabaseConfigured) {
      Promise.resolve(
        supabase.from('system_broadcast_announcements').insert({
          id,
          title: newAnn.title,
          content: newAnn.content,
          type: newAnn.type,
          media_type: newAnn.mediaType,
          media_url: newAnn.mediaUrl,
          target_roles: newAnn.targetRoles,
          author_id: newAnn.authorId,
          read_receipts: [],
          ...(newAnn.repeatHours ? { repeat_hours: newAnn.repeatHours } : {}),
        })
      ).catch(err => console.warn('Falha ao salvar broadcast no Supabase:', err));
    }

    return id;
  };

  /** Reinicia a janela de repetição de um aviso repetido (por exemplo, toda semana). */
  const reactivateAnnouncement = async (announcementId: string): Promise<void> => {
    const now = new Date().toISOString();
    setAnnouncements(prev => {
      const updated = prev.map(a => (a.id === announcementId ? { ...a, createdAt: now } : a));
      safeLocalStorageSet(STORAGE_KEY_ANNOUNCEMENTS, JSON.stringify(updated));
      return updated;
    });
    if (isSupabaseConfigured) {
      await Promise.resolve(supabase.from('system_broadcast_announcements').update({ created_at: now }).eq('id', announcementId))
        .catch((err: any) => console.warn('Falha ao reativar aviso:', err));
    }
  };

  const markAnnouncementAsRead = async (announcementId: string): Promise<void> => {
    if (!currentUser) return;
    setAnnouncements(prev => {
      const updated = prev.map(a => {
        if (a.id === announcementId) {
          const alreadyRead = a.readReceipts.some(r => r.userId === currentUser.id);
          if (alreadyRead) return a;
          const newReceipt = {
            userId: currentUser.id,
            userName: currentUser.name || 'Usuário',
            userEmail: currentUser.email || '',
            userRole: currentUser.role || 'master',
            readAt: new Date().toISOString(),
          };
          return {
            ...a,
            readReceipts: [...a.readReceipts, newReceipt],
          };
        }
        return a;
      });
      safeLocalStorageSet(STORAGE_KEY_ANNOUNCEMENTS, JSON.stringify(updated));
      return updated;
    });

    if (isSupabaseConfigured) {
      supabase.from('system_broadcast_announcements')
        .select('read_receipts')
        .eq('id', announcementId)
        .single()
        .then(({ data }) => {
          const receipts = (data?.read_receipts || []) as AnnouncementReadReceipt[];
          if (!receipts.some(r => r.userId === currentUser.id)) {
            const newReceipt = {
              userId: currentUser.id,
              userName: currentUser.name || 'Usuário',
              userEmail: currentUser.email || '',
              userRole: currentUser.role || 'master',
              readAt: new Date().toISOString(),
            };
            supabase.from('system_broadcast_announcements')
              .update({ read_receipts: [...receipts, newReceipt] })
              .eq('id', announcementId)
              .then(() => { }, (err: any) => console.warn('Falha ao atualizar recibo de leitura:', err));
          }
        }, () => { });
    }
  };

  const updateFeatureFlag = (featureId: FeatureFlagId, status: FeatureFlagStatus, comingSoonMessage?: string) => {
    setFeatureFlags(prev => {
      const updated = { ...prev, [featureId]: status };
      safeLocalStorageSet(STORAGE_KEY_FEATURE_FLAGS, JSON.stringify(updated));
      return updated;
    });

    if (comingSoonMessage !== undefined) {
      updateFeatureComingSoonMessage(featureId, comingSoonMessage);
    }

    // Disparar sincronização instantânea em tempo real para toda a aplicação
    try {
      window.dispatchEvent(new CustomEvent('bonomo_feature_flag_changed', {
        detail: { featureId, status, comingSoonMessage }
      }));
    } catch { }

    const msg = comingSoonMessage !== undefined ? comingSoonMessage : featureDescriptions[featureId];
    featureFlagService.update(featureId, status, msg);
  };

  const getFeatureStatus = (featureId: FeatureFlagId): FeatureFlagStatus => {
    // Usuários com isDev = true possuem acesso a todas as features
    if (currentUser?.isDev) return 'active';
    // Financeiro ativo em modo leitura/desenvolvimento
    return featureFlags[featureId] || 'active';
  };

  const [activeVenueId, setActiveVenueIdState] = useState<string | null>(() => {
    return localStorage.getItem(STORAGE_KEY_ACTIVE_VENUE) || null;
  });

  const [activeDebutanteId, setActiveDebutanteId] = useState<string | null>(null);

  // ── Sync to localStorage ────────────────────────────────────────────────────

  const setTheme = (newTheme: ThemeMode) => {
    setThemeState(newTheme);
    safeLocalStorageSet(STORAGE_KEY_THEME, newTheme);
    if (currentUser?.id || currentUser?.email) {
      collaboratorService.upsert({
        id: currentUser.id,
        email: currentUser.email,
        theme: newTheme,
      });
      setCollaborators(prev => prev.map(c => c.id === currentUser.id ? { ...c, theme: newTheme } : c));
      setCurrentUser(prev => prev ? { ...prev, theme: newTheme } : prev);
    }
  };

  useEffect(() => {
    if (currentUser) {
      safeLocalStorageSet(STORAGE_KEY_USER, JSON.stringify(currentUser));
    } else {
      localStorage.removeItem(STORAGE_KEY_USER);
    }
  }, [currentUser]);

  useEffect(() => {
    safeLocalStorageSet(STORAGE_KEY_COLLABORATORS, JSON.stringify(collaborators));
    collaboratorsRef.current = collaborators;
  }, [collaborators]);

  useEffect(() => {
    funnelsRef.current = funnels;
  }, [funnels]);

  useEffect(() => {
    safeLocalStorageSet(STORAGE_KEY_VENUES, JSON.stringify(venues));
    venuesRef.current = venues;
  }, [venues]);

  useEffect(() => {
    safeLocalStorageSet(STORAGE_KEY_DEBUTANTES, JSON.stringify(debutantes));
  }, [debutantes]);

  useEffect(() => {
    persistLeadsSoon(leads);
    leadsRef.current = leads;
  }, [leads]);

  useEffect(() => {
    safeLocalStorageSet(STORAGE_KEY_TEMPLATES, JSON.stringify(templates));
  }, [templates]);

  useEffect(() => {
    safeLocalStorageSet(STORAGE_KEY_QUICK_MESSAGES, JSON.stringify(quickMessages));
  }, [quickMessages]);

  useEffect(() => {
    safeLocalStorageSet(STORAGE_KEY_BENEFITS, JSON.stringify(benefitsCatalog));
  }, [benefitsCatalog]);

  useEffect(() => {
    safeLocalStorageSet(STORAGE_KEY_VIP_CATALOG, JSON.stringify(vipCatalog));
  }, [vipCatalog]);

  useEffect(() => {
    safeLocalStorageSet(STORAGE_KEY_TASKS, JSON.stringify(tasks));
  }, [tasks]);

  const [sources, setSources] = useState<Source[]>(() => {
    const saved = localStorage.getItem(STORAGE_KEY_SOURCES);
    if (saved) {
      try { return JSON.parse(saved); } catch { }
    }
    return [];
  });

  useEffect(() => {
    safeLocalStorageSet(STORAGE_KEY_SOURCES, JSON.stringify(sources));
    sourcesRef.current = sources;
  }, [sources]);

  useEffect(() => {
    safeLocalStorageSet(STORAGE_KEY_FUNNELS, JSON.stringify(funnels));
  }, [funnels]);

  useEffect(() => {
    if (currentUser) {
      safeLocalStorageSet(STORAGE_KEY_USER, JSON.stringify(currentUser));
    } else {
      localStorage.removeItem(STORAGE_KEY_USER);
    }
  }, [currentUser]);



  // ── Supabase Initial Fetch & Realtime Synchronizer ──────────────────────────
  const refreshDataRef = useRef<() => Promise<void>>(() => Promise.resolve());
  const [isRefreshing, setIsRefreshing] = useState(false);

  const refreshAllData = useCallback(async () => {
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('f5_app_refresh', { detail: { timestamp: Date.now() } }));
    }
    setIsRefreshing(true);
    const startTime = Date.now();
    try {
      await refreshDataRef.current();
    } finally {
      const elapsed = Date.now() - startTime;
      const remaining = Math.max(0, 600 - elapsed);
      setTimeout(() => {
        setIsRefreshing(false);
      }, remaining);
    }
  }, []);

  useEffect(() => {
    if (!isSupabaseConfigured) return;

    let isMounted = true;

    const loadLiveSupabaseData = async () => {
      refreshDataRef.current = loadLiveSupabaseData;
      try {
        const activeMaster = currentUser?.masterId || currentUser?.id;
        // Duas levas: o que a primeira tela precisa (casas, funis, leads, equipe, origens, clientes, agenda) aparece
        // assim que chega; o restante já está baixando em paralelo e entra em seguida.
        const settled = <T,>(request: Promise<T>): Promise<PromiseSettledResult<T>> =>
          request.then(value => ({ status: 'fulfilled' as const, value }), reason => ({ status: 'rejected' as const, reason }));
        const warnFailed = (entries: [string, PromiseSettledResult<unknown>][]) => entries.forEach(([name, res]) => {
          if (res.status === 'rejected') console.warn(`[Supabase Sync] Falha ao carregar ${name}:`, res.reason);
        });

        // Primeiro o que já está no aparelho (só o Master e o usuário atuais); o banco corrige em seguida
        let freshLeadsArrived = false;
        if (activeMaster) {
          void leadService.getCached(activeMaster).then(cached => {
            if (!isMounted || freshLeadsArrived || !cached.length) return;
            const merged = keepOnDemand(mergeLeadsKeepingActivities(cached, leadsRef.current), leadsRef.current, onDemandIds.current);
            leadsRef.current = merged;
            setLeads(merged);
            setHasCachedData(true);
          });
        }

        // uma segunda tentativa antes de avisar que não carregou
        const venuesReq = settled(venueService.getAll().catch(() => new Promise(r => setTimeout(r, 2500)).then(() => venueService.getAll())));
        // as casas entram assim que chegam: o menu e as telas dependem delas, sem esperar os leads
        void venuesReq.then(res => { if (isMounted && res.status === 'fulfilled' && res.value.length) setVenues(res.value); });
        const funnelsReq = settled(funnelService.getAll());
        const leadsReq = settled(leadService.getAll({ includeActivities: false, activeOnly: true, masterId: activeMaster || undefined })); // blindado por master_id
        const collabsReq = settled(collaboratorService.getAll());
        const sourcesReq = settled(sourceService.getAll());
        const clientsReq = settled(clientService.getAll(activeMaster || undefined)); // blindado por master_id
        const appointmentsReq = settled(appointmentService.getAll());
        const debutantesReq = settled(debutanteService.getAll());
        const tasksReq = settled(taskService.getAll());
        const benefitsReq = settled(catalogService.getAllBenefits());
        const vipReq = settled(catalogService.getAllVipRewards());
        const templatesReq = settled(journeyTemplateService.getAll());
        const mqlReq = settled(mqlService.getAll());
        const agendaReq = settled(agendaAvailabilityService.getAllConfigs());
        void specialistAvailabilityService.list(activeMaster || ''); // agendas dos especialistas/closers (modo livre)
        const quickReq = settled(quickMessageService.getAll());
        const eventsReq = settled(venueEventService.getAll());

        const [venuesRes, funnelsRes, leadsRes, collabsRes, sourcesRes, clientsRes, appointmentsRes] = await Promise.all([
          venuesReq, funnelsReq, leadsReq, collabsReq, sourcesReq, clientsReq, appointmentsReq,
        ]);
        freshLeadsArrived = true;
        const dbVenues = venuesRes.status === 'fulfilled' ? venuesRes.value : [];
        const dbFunnels = funnelsRes.status === 'fulfilled' ? funnelsRes.value : [];
        const dbLeads = leadsRes.status === 'fulfilled' ? leadsRes.value : [];
        const dbCollabs = collabsRes.status === 'fulfilled' ? collabsRes.value : [];
        const dbSources = sourcesRes.status === 'fulfilled' ? sourcesRes.value : [];
        const dbClients = clientsRes.status === 'fulfilled' ? clientsRes.value : [];
        const dbAppointments = appointmentsRes.status === 'fulfilled' ? appointmentsRes.value : [];
        warnFailed([['venues', venuesRes], ['funnels', funnelsRes], ['leads', leadsRes], ['collaborators', collabsRes], ['sources', sourcesRes], ['clients', clientsRes], ['appointments', appointmentsRes]]);

        if (isMounted) {
          setDataLoadFailed(venuesRes.status === 'rejected');
          const syncedFunnels = dbFunnels;
          const syncedSources: Source[] = dbSources;
          if (dbVenues.length > 0) {
            setVenues(dbVenues);
            safeLocalStorageSet(STORAGE_KEY_VENUES, JSON.stringify(dbVenues));
          }
          if (dbFunnels.length > 0) {
            setFunnels(dbFunnels);
            safeLocalStorageSet(STORAGE_KEY_FUNNELS, JSON.stringify(dbFunnels));
          }
          if (dbSources.length > 0) {
            setSources(dbSources);
            safeLocalStorageSet(STORAGE_KEY_SOURCES, JSON.stringify(dbSources));
          }

          if (leadsRes.status === 'fulfilled' && Array.isArray(dbLeads)) {
            const funnelNameMap = new Map<string, string>();
            syncedFunnels.forEach(f => {
              funnelNameMap.set(f.name.toLowerCase().trim(), f.id);
            });

            // ── Auto-Alinhamento de Leads com o Funil de Destino de sua Origem ──
            const sourceFunnelMap = new Map<string, string>();
            const sourceIsPostSaleMap = new Map<string, boolean>();
            (syncedSources || []).forEach((s: Source) => {
              if (s.funnelId && isUuid(s.funnelId)) {
                sourceFunnelMap.set(s.id, s.funnelId);
                const f = syncedFunnels.find(fn => fn.id === s.funnelId);
                sourceIsPostSaleMap.set(s.id, Boolean(f?.isPostSale || f?.category === 'Pós-Venda' || f?.category === 'pos_venda'));
              }
            });

            // Índices do que já está na tela (procurar lead a lead custava dezenas de milhões de comparações)
            const localById = new Map(leadsRef.current.map(l => [l.id, l]));
            const localByCode = new Map(leadsRef.current.filter(l => l.code).map(l => [l.code, l]));
            const enrichedLeads = dbLeads.map(l => {
              const code = l.code || generateLeadCode();
              const name = (!l.name || l.name.trim() === '' || l.name === 'Sem nome' || l.name === 'Lead Sem Nome')
                ? code
                : l.name;
              let funnelId = l.funnelId;
              let isClient = l.isClient;
              let group = l.group;
              let tags = Array.isArray(l.tags) ? [...l.tags] : [];

              // Se a origem do lead estiver vinculada a um funil e o lead estiver com outro funil ou sem funil,
              // alinha o lead imediatamente para o funil da sua origem de WhatsApp!
              if (l.sourceId && sourceFunnelMap.has(l.sourceId)) {
                const targetFId = sourceFunnelMap.get(l.sourceId)!;
                const isTargetPostSale = Boolean(sourceIsPostSaleMap.get(l.sourceId));
                const hasValidCurrentFunnel = Boolean(funnelId && syncedFunnels.some(f => f.id === funnelId));
                if (syncedFunnels.length > 0 && (!hasValidCurrentFunnel || (!isTargetPostSale && (isClient || group === 'Pós-Venda')))) {
                  funnelId = targetFId;
                  const updates: Partial<Lead> = { funnelId: targetFId };
                  if (!isTargetPostSale) {
                    isClient = false;
                    group = 'WhatsApp';
                    tags = tags.filter(t => t.toLowerCase() !== 'cliente');
                    updates.isClient = false;
                    updates.group = 'WhatsApp';
                    updates.tags = tags;
                  }
                  if (isSupabaseConfigured) {
                    leadService.update(l.id, updates).catch(() => { });
                  }
                }
              }

              // Proteção genérica: lead com código comercial (LEAD-) preso em funil de Pós-Venda retorna ao funil comercial da unidade
              const leadCodeStr = String(l.code || l.name || '').toUpperCase();
              const isCommercialCodeStuckInPostSale = leadCodeStr.startsWith('LEAD-') && (group === 'Pós-Venda' || isClient);

              const sdrId = l.sdrId;
              const sdrName = l.sdrName;
              const assignedTo = l.assignedTo;
              let venueId = l.venueId;

              if (isCommercialCodeStuckInPostSale) {
                const currentF = syncedFunnels.find(f => f.id === funnelId);
                const isCurrentFPostSale = Boolean(currentF && (currentF.isPostSale || currentF.category === 'Pós-Venda' || currentF.category === 'pos_venda'));

                if (isCurrentFPostSale) {
                  const commFunnels = syncedFunnels.filter(f => !f.isPostSale && f.category !== 'Pós-Venda' && f.category !== 'pos_venda');
                  const targetCommFunnel = commFunnels.find(f => f.venueId === l.venueId || (Array.isArray(f.sharedVenueIds) && f.sharedVenueIds.includes(l.venueId)))
                    || commFunnels[0]
                    || syncedFunnels[0];

                  if (targetCommFunnel) {
                    funnelId = targetCommFunnel.id;
                    isClient = false;
                    group = 'WhatsApp';
                    tags = tags.filter(t => t.toLowerCase() !== 'cliente');
                    const fixedCode = l.code?.startsWith('CLI-') ? l.code.replace('CLI-', 'LEAD-') : l.code;
                    if (targetCommFunnel.venueId && targetCommFunnel.venueId !== 'all') {
                      venueId = targetCommFunnel.venueId;
                    }
                    if (isSupabaseConfigured) {
                      leadService.update(l.id, {
                        funnelId: targetCommFunnel.id,
                        venueId,
                        isClient: false,
                        group: 'WhatsApp',
                        tags,
                        code: fixedCode,
                      }).catch(() => { });
                    }
                  }
                }
              }

              // Reconciliação: se o lead tinha salvo o nome do funil ao invés do ID, remapeia para o ID oficial
              if (funnelId && funnelNameMap.has(funnelId.toLowerCase().trim())) {
                funnelId = funnelNameMap.get(funnelId.toLowerCase().trim())!;
              }
              const localMatch = localById.get(l.id) || localByCode.get(code);
              const phone = l.phone || localMatch?.phone || '';
              const avatarUrl = l.avatarUrl || (l.customFieldValues as any)?.avatarUrl || localMatch?.avatarUrl;
              return { ...l, code, name, funnelId, venueId, phone, avatarUrl, isClient, group, tags, sdrId, sdrName, assignedTo };
            });

            // Consolidação automática desligada: rodava a cada carga, no navegador, sobre lista parcial e APAGAVA leads
            // (inclusive card de recompra no mesmo funil). Duplicados reais se resolvem pelo modal de duplicidade.
            const consolidatedLeads = enrichedLeads;
            // Refresh manual não pode apagar o histórico já carregado na conversa aberta
            const cu = currentUserRef.current;
            if (cu) await chatCache.init(`${cu.masterId || cu.id}:${cu.id}`);
            // Lead que nao existe mais no banco (apagado/reset) sai do cache local; so poda com lista valida (nao vazia)
            if (consolidatedLeads.length > 0) chatCache.prune(new Set(consolidatedLeads.map(l => l.id)));
            const keptLeads = keepOnDemand(mergeLeadsKeepingActivities(consolidatedLeads, leadsRef.current), leadsRef.current, onDemandIds.current).map(lead => {
              const cached = chatCache.get(lead.id);
              if (!cached || cached.length === 0) return lead;
              const current = lead.activities || [];
              const ids = new Set(current.map(a => a.id));
              if (!cached.some(a => !ids.has(a.id))) return lead;
              return { ...lead, activities: mergeAndSortActivities(current, cached, lead.id) };
            });
            leadsRef.current = keptLeads;
            setLeads(keptLeads);
            persistLeadsSoon(keptLeads);

            // Auto-cura assíncrona de leads que ainda possuam LID temporário no campo de telefone
            setTimeout(() => {
              const activeWa = sourcesRef.current.find(s => s.type === 'whatsapp_api' && s.status === 'active' && s.whatsappInstanceId);
              const instToken = activeWa?.whatsappInstanceId;
              if (instToken) {
                const lidsToHeal = consolidatedLeads.filter(l => isLidIdentifier(l.phone));
                for (const lead of lidsToHeal) {
                  const lidClean = lead.phone.replace(/\D/g, '');
                  uazapiService.resolveContactPhoneAndProfile(instToken, lidClean).then(async (resolved) => {
                    if (resolved.phone && !isLidIdentifier(resolved.phone) && resolved.phone.length <= 13) {
                      const cleanReal = resolved.phone.replace(/\D/g, '');
                      console.log(`[Auto-Healing JID/LID] Lead ${lead.code} (${lead.name}) teve telefone real recuperado: ${cleanReal}`);
                      const current = leadsRef.current;
                      const matchedByPhone = current.filter(l => l.id !== lead.id && isPhoneMatch(l.phone, cleanReal));
                      if (matchedByPhone.length > 0) {
                        await leadService.consolidateDuplicatesInDatabase([...matchedByPhone, { ...lead, phone: cleanReal, whatsappLid: lidClean }]);
                      } else {
                        updateLeadData(lead.id, {
                          phone: cleanReal,
                          whatsappLid: lidClean,
                          name: (!lead.name || isGenericOrFamilyNickname(lead.name) || lead.name.startsWith('LEAD-')) && resolved.name && !isGenericOrFamilyNickname(resolved.name) ? resolved.name : lead.name,
                          avatarUrl: lead.avatarUrl || resolved.avatarUrl,
                        });
                        if (isSupabaseConfigured) {
                          leadService.update(lead.id, { phone: cleanReal, whatsappLid: lidClean }).catch(() => { });
                        }
                      }
                    }
                  }).catch(() => { });
                }
              }
            }, 3000);
          }

          if (clientsRes.status === 'fulfilled' && Array.isArray(dbClients)) {
            setClients(dbClients);
            safeLocalStorageSet(STORAGE_KEY_CLIENTS, JSON.stringify(dbClients));
          }

          if (collabsRes.status === 'fulfilled' && Array.isArray(dbCollabs)) {
            setCollaborators(dbCollabs);
            safeLocalStorageSet(STORAGE_KEY_COLLABORATORS, JSON.stringify(dbCollabs));
            const activeEmail = currentUser?.email;
            if (activeEmail) {
              const matched = dbCollabs.find(c => c.email.toLowerCase() === activeEmail.toLowerCase());
              if (matched) {
                if (matched.theme) {
                  setThemeState(matched.theme as ThemeMode);
                  safeLocalStorageSet(STORAGE_KEY_THEME, matched.theme);
                }
                if (matched.pinnedFunnelIds && matched.pinnedFunnelIds.length > 0) {
                  setUserPinnedFunnelIds(matched.pinnedFunnelIds);
                  safeLocalStorageSet(`f5_pinned_funnels_${matched.id}`, JSON.stringify(matched.pinnedFunnelIds));
                }
                // Sincroniza currentUser com os dados mais recentes do banco (Single Source of Truth)
                setCurrentUser(prev => {
                  if (!prev) return null;
                  const updatedUser: AdminUser = {
                    ...prev,
                    id: matched.id,
                    name: matched.name || prev.name,
                    role: matched.role || prev.role,
                    avatarUrl: matched.avatarUrl !== undefined ? matched.avatarUrl : prev.avatarUrl,
                    phone: matched.phone !== undefined ? matched.phone : prev.phone,
                    venueIds: (matched.venueIds && matched.venueIds.length > 0) ? matched.venueIds : (matched.venueId === 'all' ? [] : [matched.venueId]),
                    isFirstAccess: Boolean(matched.isFirstAccess),
                    masterId: matched.masterId || prev.masterId,
                    permissions: matched.permissions || (prev as any).permissions,
                    theme: (matched.theme as ThemeMode) || prev.theme,
                  };
                  safeLocalStorageSet(STORAGE_KEY_USER, JSON.stringify(updatedUser));
                  return updatedUser;
                });
              }
            }
          }
          if (Array.isArray(dbAppointments)) {
            setAppointments(dbAppointments);
            safeLocalStorageSet(STORAGE_KEY_APPOINTMENTS, JSON.stringify(dbAppointments));
          }

          const [debutantesRes, tasksRes, benefitsRes, vipRes, templatesRes, mqlRes, agendaRes, quickRes, eventsRes] = await Promise.all([
            debutantesReq, tasksReq, benefitsReq, vipReq, templatesReq, mqlReq, agendaReq, quickReq, eventsReq,
          ]);
          if (!isMounted) return;
          const dbDebutantes = debutantesRes.status === 'fulfilled' ? debutantesRes.value : [];
          const dbTasks = tasksRes.status === 'fulfilled' ? tasksRes.value : [];
          const dbBenefits = benefitsRes.status === 'fulfilled' ? benefitsRes.value : [];
          const dbVip = vipRes.status === 'fulfilled' ? vipRes.value : [];
          const dbTemplates = templatesRes.status === 'fulfilled' ? templatesRes.value : [];
          const dbMql = mqlRes.status === 'fulfilled' ? mqlRes.value : [];
          const dbAgendaConfigs = agendaRes.status === 'fulfilled' ? agendaRes.value : [];
          const dbQuickMessages = quickRes.status === 'fulfilled' ? quickRes.value : [];
          const dbVenueEvents = eventsRes.status === 'fulfilled' ? eventsRes.value : [];
          warnFailed([['debutantes', debutantesRes], ['tasks', tasksRes], ['benefits', benefitsRes], ['vip', vipRes], ['templates', templatesRes], ['mql', mqlRes], ['agendaConfigs', agendaRes], ['quickMessages', quickRes], ['venueEvents', eventsRes]]);

          if (mqlRes.status === 'fulfilled') {
            setMqlQuestions(dbMql);
            safeLocalStorageSet(STORAGE_KEY_MQL_QUESTIONS, JSON.stringify(dbMql));
          }

          if (debutantesRes.status === 'fulfilled' && Array.isArray(dbDebutantes)) {
            setDebutantes(dbDebutantes);
            safeLocalStorageSet(STORAGE_KEY_DEBUTANTES, JSON.stringify(dbDebutantes));
          }

          if (tasksRes.status === 'fulfilled' && Array.isArray(dbTasks)) {
            setTasks(dbTasks);
            safeLocalStorageSet(STORAGE_KEY_TASKS, JSON.stringify(dbTasks));
          }

          if (dbBenefits.length > 0) setBenefitsCatalog(dbBenefits);
          if (dbVip.length > 0) setVipCatalog(dbVip);
          if (dbTemplates.length > 0) {
            setTemplates(dbTemplates);
          } else {
            // Seed Supabase with local templates if empty
            templates.forEach(t => journeyTemplateService.upsert(t));
          }

          void appointmentTypeService.list().then(setAppointmentTypes);
          if (Array.isArray(dbAgendaConfigs) && dbAgendaConfigs.length > 0) {
            setVenueAgendaConfigs(dbAgendaConfigs);
            safeLocalStorageSet(STORAGE_KEY_AGENDA_CONFIGS, JSON.stringify(dbAgendaConfigs));
          }

          if (Array.isArray(dbVenueEvents)) {
            setVenueEvents(dbVenueEvents);
            safeLocalStorageSet(STORAGE_KEY_VENUE_EVENTS, JSON.stringify(dbVenueEvents));
          }

          if (Array.isArray(dbQuickMessages) && dbQuickMessages.length > 0) {
            setQuickMessages(dbQuickMessages);
            safeLocalStorageSet(STORAGE_KEY_QUICK_MESSAGES, JSON.stringify(dbQuickMessages));
          }

          // Realtime sync of system feature flags from Supabase
          const { data: dbFlags } = await supabase.from('system_feature_flags').select('*');
          if (dbFlags && dbFlags.length > 0) {
            const mappedFlags: Record<string, FeatureFlagStatus> = {};
            const mappedDescriptions: Record<string, string> = {};
            dbFlags.forEach((row: any) => {
              mappedFlags[row.feature_id] = row.status;
              if (row.coming_soon_message) {
                mappedDescriptions[row.feature_id] = row.coming_soon_message;
              }
            });
            setFeatureFlags(prev => {
              const next = { ...prev, ...mappedFlags };
              safeLocalStorageSet(STORAGE_KEY_FEATURE_FLAGS, JSON.stringify(next));
              return next;
            });
            setFeatureDescriptions(prev => {
              const next = { ...prev, ...mappedDescriptions };
              safeLocalStorageSet(STORAGE_KEY_FEATURE_DESCRIPTIONS, JSON.stringify(next));
              return next;
            });
          }
          setIsFlagsLoaded(true);
          setIsInitialSyncComplete(true);

          // Manutenção em segundo plano: funil padrão, origem de indicação e conexão do Financeiro de cada casa
          if (dbVenues.length > 0 && funnelsRes.status === 'fulfilled') {
            void (async () => {
              const ensured = await funnelService.ensureDefaultFunnels(dbVenues, dbFunnels);
              if (isMounted && ensured.length > dbFunnels.length) {
                setFunnels(ensured);
                safeLocalStorageSet(STORAGE_KEY_FUNNELS, JSON.stringify(ensured));
              }
              await sourceService.ensureDefaultReferralSources(dbVenues, ensured);
              await sourceService.ensureFinanceSources(dbVenues);
              const freshSources = await sourceService.getAll();
              if (isMounted && freshSources.length > dbSources.length) {
                setSources(freshSources);
                safeLocalStorageSet(STORAGE_KEY_SOURCES, JSON.stringify(freshSources));
              }
            })().catch(e => console.warn('[Supabase Sync] Falha na manutenção de funis e origens:', e));
          }

          // Load support tickets
          const dbTickets = await supportService.getAll();
          if (dbTickets && isMounted) {
            setSupportTickets(dbTickets);
            safeLocalStorageSet(STORAGE_KEY_SUPPORT_TICKETS, JSON.stringify(dbTickets));
          }
        }
      } catch (err) {
        console.warn('Falha na sincronização inicial do Supabase:', err);
      } finally {
        if (isMounted) {
          setIsFlagsLoaded(true);
          setIsInitialSyncComplete(true);
        }
      }
    };

    loadLiveSupabaseData();

    // Checa se a navegação atual é um retorno de link de recuperação/convite do Supabase
    const isRecoveryNavigation = typeof window !== 'undefined' && (
      window.location.hash.includes('type=recovery') ||
      window.location.search.includes('type=recovery') ||
      window.location.hash.includes('type=invite') ||
      window.location.search.includes('type=invite')
    );

    // Sincroniza sessão do Supabase Auth com o registro real do colaborador na tabela collaborators
    const syncUserFromSession = async (u: any) => {
      if (!u?.email || !isMounted) return;
      const cleanEmail = u.email.toLowerCase().trim();

      const checkAndHandleTenantSwitch = (newMasterId: string) => {
        try {
          const previousSavedUser = localStorage.getItem(STORAGE_KEY_USER);
          if (previousSavedUser) {
            const prev = JSON.parse(previousSavedUser);
            const prevMasterId = prev.masterId || prev.id;
            if (prevMasterId && prevMasterId !== newMasterId) {
              console.log('[Tenant Switch] Master mudou de', prevMasterId, 'para', newMasterId, '- Purgando cache local.');
              purgeAllTenantStorage();
              setLeads([]);
              resetOnDemand();
              setVenues([]);
              setCollaborators([]);
              setFunnels([]);
              setSources([]);
              setClients([]);
              setDebutantes([]);
              setTasks([]);
              setActiveVenueIdState(null);
            }
          }
        } catch { }
      };

      // 1. Tenta localizar na lista local de colaboradores já carregada
      const local = collaborators.find(c => c.email.toLowerCase() === cleanEmail);
      if (local && isMounted) {
        const isUserDev = Boolean(local.isDev || cleanEmail === 'patrickcouto.oficial@gmail.com');
        const fullUser: AdminUser = {
          id: local.id,
          name: local.name,
          email: local.email,
          role: local.role as any,
          avatarUrl: local.avatarUrl,
          phone: local.phone,
          // Sem negócio principal o registro chega como 'all': vale a lista de negócios liberados
          venueIds: local.venueIds?.length ? local.venueIds : (local.venueId === 'all' ? [] : [local.venueId]),
          // Setores e cargos decidem o menu (sem eles a pessoa caía no Comercial)
          sectors: local.sectors,
          department: local.department,
          jobRoles: (local as any).jobRoles,
          isFirstAccess: Boolean(local.isFirstAccess),
          lastLoginAt: local.lastLoginAt,
          masterId: local.masterId,
          isDev: isUserDev,
        };
        checkAndHandleTenantSwitch(fullUser.masterId || fullUser.id);
        setCurrentUser(fullUser);
        safeLocalStorageSet(STORAGE_KEY_USER, JSON.stringify(fullUser));
        return;
      }

      // 2. Busca direto no Supabase caso ainda não esteja na memória
      try {
        const { data: dbRow } = await supabase
          .from('collaborators')
          .select('*')
          .eq('email', cleanEmail)
          .maybeSingle();

        if (dbRow && isMounted) {
          const isUserDev = Boolean(dbRow.is_dev || cleanEmail === 'patrickcouto.oficial@gmail.com');
          const mapped = mapCollaboratorRow(dbRow);
          const fullUser: AdminUser = {
            sectors: mapped.sectors,
            department: mapped.department,
            jobRoles: (mapped as any).jobRoles,
            id: dbRow.id,
            name: dbRow.name || u.user_metadata?.name || cleanEmail.split('@')[0],
            email: dbRow.email,
            role: (dbRow.role as any) || 'sdr',
            avatarUrl: dbRow.avatar_url || u.user_metadata?.avatar_url,
            phone: dbRow.phone,
            venueIds: dbRow.venue_id === 'all' ? [] : (dbRow.venue_ids || [dbRow.venue_id]),
            isFirstAccess: Boolean(dbRow.is_first_access),
            lastLoginAt: dbRow.last_login_at,
            masterId: dbRow.master_id,
            isDev: isUserDev,
          };
          checkAndHandleTenantSwitch(fullUser.masterId || fullUser.id);
          setCurrentUser(fullUser);
          safeLocalStorageSet(STORAGE_KEY_USER, JSON.stringify(fullUser));
          return;
        }
      } catch (err) {
        console.warn('Erro ao restaurar colaborador da sessão:', err);
      }

      // 3. Fallback estrito apenas se não existir em collaborators (ex: super admin dev)
      if (isMounted) {
        setCurrentUser(prev => {
          if (prev && prev.email.toLowerCase() === cleanEmail) {
            const isUserDev = Boolean(prev.isDev || cleanEmail === 'patrickcouto.oficial@gmail.com');
            if (prev.isDev !== isUserDev) return { ...prev, isDev: isUserDev };
            return prev;
          }
          const fallbackUser: AdminUser = {
            id: u.id,
            name: u.user_metadata?.name || u.email?.split('@')[0] || 'Usuário',
            email: u.email || '',
            role: (u.user_metadata?.role as any) || 'master',
            avatarUrl: u.user_metadata?.avatar_url,
            venueIds: [],
            isFirstAccess: false,
            isDev: cleanEmail === 'patrickcouto.oficial@gmail.com',
          };
          checkAndHandleTenantSwitch(fallbackUser.masterId || fallbackUser.id);
          safeLocalStorageSet(STORAGE_KEY_USER, JSON.stringify(fallbackUser));
          return fallbackUser;
        });
      }
    };

    // Usuário da sessão já carregada: login novo (outro usuário ou vindo da tela de login) recarrega os dados,
    // porque a carga inicial roda antes do login, sem sessão, e as tabelas do painel exigem usuário autenticado.
    let lastAuthUserId: string | null = null;

    // Check and restore Supabase Auth session if active (apenas se NÃO for link de recuperação/convite)
    if (!isRecoveryNavigation) {
      supabase.auth.getSession().then(({ data: { session } }) => {
        if (session?.user) lastAuthUserId = session.user.id;
        if (isMounted && session?.user) {
          syncUserFromSession(session.user);
        } else if (isMounted && isSupabaseConfigured) {
          // Sem sessão válida no Supabase não há acesso aos dados (o banco exige login): pede para entrar de novo
          // em vez de mostrar o sistema vazio para quem estava "logado" só no navegador.
          try { localStorage.removeItem(STORAGE_KEY_USER); } catch { }
          setCurrentUser(null);
        }
      });
    }

    const { data: authListener } = supabase.auth.onAuthStateChange((event, session) => {
      if (event === 'SIGNED_OUT') {
        lastAuthUserId = null;
        if (isMounted) setCurrentUser(null);
      } else if (session?.user && isMounted) {
        if (event === 'SIGNED_IN' && lastAuthUserId !== session.user.id) {
          lastAuthUserId = session.user.id;
          // o que foi lido antes do login veio vazio: até recarregar, é carregamento (não "conta sem unidade")
          setIsInitialSyncComplete(false);
          setTimeout(() => { if (isMounted) refreshDataRef.current(); }, 0);
        }
        if (event === 'PASSWORD_RECOVERY' || isRecoveryNavigation || (typeof window !== 'undefined' && (window.location.hash.includes('type=recovery') || window.location.search.includes('type=recovery')))) {
          console.log('[Auth] Evento de recuperação/convite detectado no onAuthStateChange. Mantendo tela de nova senha ativa.');
          return;
        }

        syncUserFromSession(session.user);
      }
    });

    // Setup Realtime WebSocket Listener with Debounce
    // Um timer por tipo de evento: um evento de outra tabela não cancela a sincronização pendente de leads.
    const debounceTimers = new Map<string, any>();
    const triggerDebouncedSync = (fn: () => Promise<void>, key: string = 'default', waitMs = 150) => {
      clearTimeout(debounceTimers.get(key));
      debounceTimers.set(key, setTimeout(() => {
        debounceTimers.delete(key);
        if (isMounted) fn();
      }, waitMs));
    };

    // Atualizações de lead chegam em rajada: juntas, recriam a lista (e redesenham as telas) uma vez só
    const pendingLeadUpdates = new Map<string, Lead>();
    let leadUpdatesTimer: ReturnType<typeof setTimeout> | null = null;
    const applyLeadUpdates = () => {
      leadUpdatesTimer = null;
      const batch = new Map(pendingLeadUpdates);
      pendingLeadUpdates.clear();
      if (!isMounted || batch.size === 0) return;
      setLeads(prev => {
        const updated = prev.map(currentLead => {
          const fresh = batch.get(currentLead.id);
          if (!fresh) return currentLead;
          return {
            ...fresh,
            activities: currentLead.activities || [],
            tasks: currentLead.tasks || [],
            participants: currentLead.participants || [],
          };
        });
        leadsRef.current = updated;
        persistLeadsSoon(updated);
        return updated;
      });
    };

    const realtimeChannel = supabase
      .channel(`bonomo-admin-realtime-v2-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'venues' }, async () => {
        const updated = await venueService.getAll().catch(() => []);
        if (isMounted && updated.length > 0) setVenues(updated);
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'commercial_funnels' }, async () => {
        const updated = await funnelService.getAll();
        if (isMounted && updated.length > 0) setFunnels(updated);
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'leads' }, async (payload: any) => {
        if (!isMounted) return;
        const eventType = payload?.eventType;
        const newRow = payload?.new;
        const oldRow = payload?.old;

        // BLINDAGEM SUPREMA DE EGRESS: Atualização cirúrgica em memória (evita download de ~3.5MB de dados)
        if (eventType === 'UPDATE' && newRow?.id) {
          if (deletedLeadIdsRef.current.has(newRow.id)) return;
          // Lead que não está na lista (outro Master/unidade): ignora sem recriar a lista inteira (evita re-render de 12 mil cards)
          if (!leadsRef.current.some(l => l.id === newRow.id)) {
            // perdido parado que voltou a ficar ativo (mensagem nova, saiu de Perdido): entra na lista, só do próprio Master
            const master = currentUserRef.current?.masterId || currentUserRef.current?.id;
            if (!master || newRow.master_id !== master) return;
            // só entra o que está em uso, ou o que pertence a um funil já aberto
            if (!isLiveLeadRow(newRow) && !allLeadsLoaded.current && !loadedFunnelIds.current.has(newRow.funnel_id)) return;
            const revived = formatLeadFromDb(newRow);
            setLeads(prev => {
              if (prev.some(l => l.id === revived.id)) return prev;
              const updated = [revived, ...prev];
              leadsRef.current = updated;
              persistLeadsSoon(updated);
              return updated;
            });
            return;
          }
          pendingLeadUpdates.set(newRow.id, formatLeadFromDb(newRow));
          if (leadUpdatesTimer === null) leadUpdatesTimer = setTimeout(applyLeadUpdates, 300);
          return;
        }

        if (eventType === 'DELETE' && oldRow?.id) {
          pendingLeadUpdates.delete(oldRow.id);
          setLeads(prev => {
            const updated = prev.filter(l => l.id !== oldRow.id);
            leadsRef.current = updated;
            persistLeadsSoon(updated);
            return updated;
          });
          return;
        }

        if (eventType === 'INSERT' && newRow?.id) {
          if (deletedLeadIdsRef.current.has(newRow.id)) return;
          // Isolamento entre Masters: o canal Realtime não é filtrado, então lead novo de outra rede é descartado aqui.
          const activeMasterForInsert = currentUserRef.current?.masterId || currentUserRef.current?.id;
          if (activeMasterForInsert && newRow.master_id && newRow.master_id !== activeMasterForInsert) return;
          const freshLead = formatLeadFromDb(newRow);
          setLeads(prev => {
            if (prev.some(l => l.id === freshLead.id)) return prev;
            const updated = [freshLead, ...prev];
            leadsRef.current = updated;
            persistLeadsSoon(updated);
            return updated;
          });
          // Lead novo que chegou por mensagem do cliente (historico importado nasce com 0 nao lidas e nao notifica)
          if ((freshLead.unreadCount || 0) > 0) {
            emitLiveAlert('new_opportunity', freshLead, '', `opp:${freshLead.id}`);
          }
          return;
        }

        // Fallback defensivo com payload leve caso o evento venha sem dados completos
        triggerDebouncedSync(async () => {
          const activeMaster = currentUserRef.current?.masterId || currentUserRef.current?.id;
          const updated = await leadService.getAll({ includeActivities: false, activeOnly: true, masterId: activeMaster || undefined });
          if (isMounted) {
            const filtered = updated.filter(l => !deletedLeadIdsRef.current.has(l.id));
            const merged = keepOnDemand(mergeLeadsKeepingActivities(filtered, leadsRef.current), leadsRef.current, onDemandIds.current);
            leadsRef.current = merged;
            setLeads(merged);
            persistLeadsSoon(merged);
          }
        }, 'leads');
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'debutantes' }, () => {
        triggerDebouncedSync(async () => {
          const updated = await debutanteService.getAll();
          if (isMounted) {
            const filtered = updated.filter(d => !deletedDebutanteIdsRef.current.has(d.id) && !deletedDebutanteIdsRef.current.has(d.slug));
            setDebutantes(filtered);
            safeLocalStorageSet(STORAGE_KEY_DEBUTANTES, JSON.stringify(filtered));
          }
        }, 'debutantes-full', 1500);
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'referrals' }, async () => {
        // Debutante cadastrou indicação -> atualiza debutantes e leads em tempo real
        triggerDebouncedSync(async () => {
          const activeMaster = currentUserRef.current?.masterId || currentUserRef.current?.id;
          const [updatedDebs, updatedLeads] = await Promise.all([
            debutanteService.getAll(),
            leadService.getAll({ includeActivities: false, activeOnly: true, masterId: activeMaster || undefined }),
          ]);
          if (isMounted) {
            const filteredDebs = updatedDebs.filter(d => !deletedDebutanteIdsRef.current.has(d.id) && !deletedDebutanteIdsRef.current.has(d.slug));
            const filteredLeads = updatedLeads.filter(l => !deletedLeadIdsRef.current.has(l.id));
            const mergedLeads = keepOnDemand(mergeLeadsKeepingActivities(filteredLeads, leadsRef.current), leadsRef.current, onDemandIds.current);
            leadsRef.current = mergedLeads;
            setDebutantes(filteredDebs);
            setLeads(mergedLeads);
            safeLocalStorageSet(STORAGE_KEY_DEBUTANTES, JSON.stringify(filteredDebs));
            persistLeadsSoon(mergedLeads);
          }
        }, 'referrals', 1500);
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'guests' }, async () => {
        // Convidado confirmou -> atualiza lista de convidados em tempo real
        triggerDebouncedSync(async () => {
          const updatedDebs = await debutanteService.getAll();
          if (isMounted) {
            const filteredDebs = updatedDebs.filter(d => !deletedDebutanteIdsRef.current.has(d.id) && !deletedDebutanteIdsRef.current.has(d.slug));
            setDebutantes(filteredDebs);
            safeLocalStorageSet(STORAGE_KEY_DEBUTANTES, JSON.stringify(filteredDebs));
          }
        }, 'guests', 1500);
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'appointments' }, async (payload: any) => {
        if (!isMounted) return;
        if (payload?.new?.id && (payload.eventType === 'INSERT' || payload.eventType === 'UPDATE')) {
          emitNotifications(ctx => buildAppointmentNotifications(payload.new, ctx));
        }
        // Agendamento criado, atualizado ou cancelado (visitas e degustações)
        triggerDebouncedSync(async () => {
          const [updatedApps, updatedDebs] = await Promise.all([
            appointmentService.getAll(),
            debutanteService.getAll(),
          ]);
          if (isMounted) {
            setAppointments(updatedApps);
            safeLocalStorageSet(STORAGE_KEY_APPOINTMENTS, JSON.stringify(updatedApps));

            const filteredDebs = updatedDebs.filter(d => !deletedDebutanteIdsRef.current.has(d.id) && !deletedDebutanteIdsRef.current.has(d.slug));
            setDebutantes(filteredDebs);
            safeLocalStorageSet(STORAGE_KEY_DEBUTANTES, JSON.stringify(filteredDebs));
          }
        }, 'appointments', 1000);
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'venue_agenda_configs' }, async () => {
        // Horários, bloqueios e novas datas criadas na agenda da unidade
        triggerDebouncedSync(async () => {
          const updatedConfigs = await agendaAvailabilityService.getAll();
          if (isMounted) {
            setVenueAgendaConfigs(updatedConfigs);
            safeLocalStorageSet(STORAGE_KEY_AGENDA_CONFIGS, JSON.stringify(updatedConfigs));
          }
        });
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'venue_events' }, async () => {
        // Eventos da unidade (travas de dia compartilhadas entre Pós-Venda e Comercial)
        triggerDebouncedSync(async () => {
          const updatedEvents = await venueEventService.getAll();
          if (isMounted) {
            setVenueEvents(updatedEvents);
            safeLocalStorageSet(STORAGE_KEY_VENUE_EVENTS, JSON.stringify(updatedEvents));
          }
        });
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'admin_tasks' }, async (payload: any) => {
        if (!isMounted) return;
        if (payload?.new?.id && (payload.eventType === 'INSERT' || payload.eventType === 'UPDATE')) {
          emitNotifications(ctx => buildTaskNotifications(payload.new, ctx));
        }
        // várias tarefas mudando juntas recarregam a lista uma vez só
        triggerDebouncedSync(async () => {
          const updated = await taskService.getAll();
          if (isMounted) {
            const filtered = updated.filter(t => !deletedTaskIdsRef.current.has(t.id));
            setTasks(filtered);
            safeLocalStorageSet(STORAGE_KEY_TASKS, JSON.stringify(filtered));
          }
        }, 'tasks', 800);
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'lead_activities' }, async (payload: any) => {
        if (!isMounted) return;
        const eventType = payload.eventType; // 'INSERT', 'UPDATE', 'DELETE'
        const newRow = payload.new;
        const oldRow = payload.old;
        const targetLeadId = newRow?.lead_id || oldRow?.lead_id;

        // Isolamento: atividade de outro Master nunca entra no estado (além do RLS). Dev vê tudo por suporte.
        const rowMasterId = newRow?.master_id || oldRow?.master_id;
        const viewerMasterId = scopedMasterIdRef.current;
        if (rowMasterId && viewerMasterId && rowMasterId !== viewerMasterId && !currentUserRef.current?.isDev) return;

        // Mensagem recebida do cliente. Historico importado tem horario antigo e fica de fora.
        if (eventType === 'INSERT' && newRow && newRow.type === 'contact' && /recebid/i.test(newRow.title || '')) {
          // Mensagem antiga (historico, sincronizacao) nao avisa: so o que acabou de chegar
          const ageMs = Date.now() - new Date(newRow.timestamp || Date.now()).getTime();
          const targetLead = leadsRef.current.find(l => l.id === newRow.lead_id);
          if (ageMs < 2 * 60 * 1000) {
            if (!targetLead) {
              logNotif('detectar', 'Mensagem recebida de um lead que não está carregado neste navegador', false);
            } else {
              const rawWaId = newRow.metadata?.messageId || newRow.metadata?.waId || newRow.message_id;
              const normalizedWaId = normalizeMessageId(rawWaId);
              const messageKey = normalizedWaId || (rawWaId ? String(rawWaId).split(':').pop() as string : newRow.id);
              emitLiveAlert('message', targetLead, newRow.text || '', `msg:${messageKey}`);
            }
          }
        }

        if (!targetLeadId && eventType === 'DELETE' && oldRow?.id) {
          setLeads(prev => prev.some(l => l.activities?.some(x => x.id === oldRow.id))
            ? prev.map(l => l.activities?.some(x => x.id === oldRow.id) ? { ...l, activities: l.activities.filter(x => x.id !== oldRow.id) } : l)
            : prev);
        }

        if (targetLeadId) {
          setLeads(prev => {
            let found = false;
            const updated = prev.map(lead => {
              if (lead.id !== targetLeadId) return lead;
              found = true;
              const currentActs = lead.activities || [];

              if (eventType === 'INSERT' && newRow) {
                const formatted = formatActivityFromDb(newRow);
                const isMatchingAct = (a: LeadActivity) => {
                  if (a.id === formatted.id) return true;
                  const aMsgId = normalizeMessageId(a.messageId || (a.metadata as any)?.messageId);
                  const fMsgId = normalizeMessageId(formatted.messageId || (formatted.metadata as any)?.messageId);
                  if (aMsgId && fMsgId) return aMsgId === fMsgId;
                  const actBothAudio = (formatted.mediaType === 'audio' || isAudioLabel(formatted.text)) &&
                    (a.mediaType === 'audio' || isAudioLabel(a.text));
                  if ((a.text === formatted.text || actBothAudio) &&
                    Math.abs(new Date(a.timestamp).getTime() - new Date(formatted.timestamp).getTime()) < 8000) {
                    return true;
                  }
                  return false;
                };

                const exists = currentActs.some(isMatchingAct);
                const acts = exists
                  ? currentActs.map(a => {
                    if (!isMatchingAct(a)) return a;
                    return {
                      ...formatted,
                      mediaUrl: formatted.mediaUrl || a.mediaUrl,
                      mediaType: formatted.mediaType || a.mediaType,
                      text: (a.text && a.text.includes('(')) ? a.text : formatted.text,
                    };
                  })
                  : [...currentActs, formatted];
                return {
                  ...lead,
                  activities: acts.sort((a, b) => new Date(a.timestamp).getTime() - new Date(b.timestamp).getTime()),
                  lastInteractionAt: formatted.timestamp || lead.lastInteractionAt,
                };
              } else if (eventType === 'UPDATE' && newRow) {
                const formatted = formatActivityFromDb(newRow);
                const acts = currentActs.map(a => a.id === formatted.id ? formatted : a);
                return { ...lead, activities: acts };
              } else if (eventType === 'DELETE' && oldRow?.id) {
                const acts = currentActs.filter(a => a.id !== oldRow.id);
                return { ...lead, activities: acts };
              }
              return lead;
            });

            if (!found) {
              // EGRESS SHIELD: Busca exclusivamente o lead pontual via ID em vez de recarregar todos os leads e 3000 mensagens
              triggerDebouncedSync(async () => {
                const singleLead = await leadService.getById(targetLeadId);
                // Só entra no estado lead do Master que está sendo visto
                const viewMaster = scopedMasterIdRef.current;
                if (singleLead && viewMaster && singleLead.masterId && singleLead.masterId !== viewMaster && !currentUserRef.current?.isDev) return;
                if (singleLead && isMounted) {
                  setLeads(current => {
                    if (current.some(l => l.id === singleLead.id)) return current;
                    const merged = [singleLead, ...current];
                    leadsRef.current = merged;
                    persistLeadsSoon(merged);
                    return merged;
                  });
                }
              }, `lead-single-${targetLeadId}`);
              return prev;
            }

            leadsRef.current = updated;
            return updated;
          });

          // Sincroniza também no estado de clientes se o targetLeadId for um cliente do pós-venda
          setClients(prevClients => {
            let clientFound = false;
            const updatedClients = prevClients.map(c => {
              if (c.id !== targetLeadId) return c;
              clientFound = true;
              const currentActs = (c as any).activities || [];

              if (eventType === 'INSERT' && newRow) {
                const formatted = formatActivityFromDb(newRow);
                const isMatchingAct = (a: LeadActivity) => {
                  if (a.id === formatted.id) return true;
                  const aMsgId = normalizeMessageId(a.messageId || (a.metadata as any)?.messageId);
                  const fMsgId = normalizeMessageId(formatted.messageId || (formatted.metadata as any)?.messageId);
                  if (aMsgId && fMsgId) return aMsgId === fMsgId;
                  const actBothAudio = (formatted.mediaType === 'audio' || isAudioLabel(formatted.text)) &&
                    (a.mediaType === 'audio' || isAudioLabel(a.text));
                  if ((a.text === formatted.text || actBothAudio) &&
                    Math.abs(new Date(a.timestamp).getTime() - new Date(formatted.timestamp).getTime()) < 8000) {
                    return true;
                  }
                  return false;
                };

                const exists = currentActs.some(isMatchingAct);
                const acts = exists
                  ? currentActs.map((a: any) => isMatchingAct(a) ? { ...formatted, mediaUrl: formatted.mediaUrl || a.mediaUrl } : a)
                  : [...currentActs, formatted];
                return {
                  ...c,
                  activities: acts.sort((a: any, b: any) => new Date(a.timestamp).getTime() - new Date(b.timestamp).getTime()),
                };
              } else if (eventType === 'UPDATE' && newRow) {
                const formatted = formatActivityFromDb(newRow);
                const acts = currentActs.map((a: any) => a.id === formatted.id ? formatted : a);
                return { ...c, activities: acts };
              } else if (eventType === 'DELETE' && oldRow?.id) {
                const acts = currentActs.filter((a: any) => a.id !== oldRow.id);
                return { ...c, activities: acts };
              }
              return c;
            });
            if (clientFound) {
              clientsRef.current = updatedClients;
            }
            return clientFound ? updatedClients : prevClients;
          });
        }
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'lead_participants' }, async (payload: any) => {
        // Só os participantes do lead que mudou (antes: baixava TODOS os leads de novo a cada mudança, de qualquer conta)
        const changedLeadId: string | undefined = payload?.new?.lead_id || payload?.old?.lead_id;
        if (changedLeadId) {
          if (!leadsRef.current.some(l => l.id === changedLeadId)) return; // lead de outro Master ou fora da lista
          const { data: partRows } = await supabase
            .from('lead_participants')
            .select('id, lead_id, collaborator_id, collaborator_name, collaborator_role, action, timestamp')
            .eq('lead_id', changedLeadId)
            .order('timestamp', { ascending: false });
          if (!isMounted || !partRows) return;
          const parts = partRows.map((p: any) => ({
            id: p.id, collaboratorId: p.collaborator_id, collaboratorName: p.collaborator_name,
            collaboratorRole: p.collaborator_role, action: p.action, timestamp: p.timestamp,
          }));
          const merged = leadsRef.current.map(l => (l.id === changedLeadId ? { ...l, participants: parts } : l));
          leadsRef.current = merged;
          setLeads(merged);
          return;
        }
        triggerDebouncedSync(async () => {
          const activeMaster = currentUserRef.current?.masterId || currentUserRef.current?.id;
          const updated = await leadService.getAll({ includeActivities: false, activeOnly: true, masterId: activeMaster || undefined });
          if (isMounted && updated.length > 0) {
            const filtered = updated.filter(l => !deletedLeadIdsRef.current.has(l.id));
            const merged = keepOnDemand(mergeLeadsKeepingActivities(filtered, leadsRef.current), leadsRef.current, onDemandIds.current);
            leadsRef.current = merged;
            setLeads(merged);
          }
        }, 'participants');
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'clients' }, async (payload: any) => {
        // Cliente de outro Master: ignora (antes recarregava TODOS os clientes a cada mudança de qualquer conta)
        const rowMaster = payload?.new?.master_id || payload?.old?.master_id;
        if (rowMaster && scopedMasterIdRef.current && rowMaster !== scopedMasterIdRef.current && !currentUserRef.current?.isDev) return;
        triggerDebouncedSync(async () => {
          const activeMaster = currentUserRef.current?.masterId || currentUserRef.current?.id;
          const fetched = await clientService.getAll(activeMaster || undefined);
          // Preserva etapas ainda em gravacao (evita o card voltar para a entrada / animacao vai-e-volta)
          const pending = pendingClientStageRef.current;
          const chatPending = clientChatPersistTimersRef.current;
          const localById = chatPending.size > 0 ? new Map(clientsRef.current.map(c => [c.id, c])) : null;
          const updated = (pending.size === 0 && chatPending.size === 0)
            ? fetched
            : fetched.map(c => {
              let next = c;
              if (pending.has(c.id)) next = { ...next, stage: pending.get(c.id) as ClientStage };
              // Conversa ainda nao gravada: mantem as atividades locais (evita a mensagem enviada sumir)
              if (chatPending.has(c.id) && localById?.get(c.id)) {
                next = { ...next, activities: (localById.get(c.id) as Client).activities };
              }
              return next;
            });
          if (isMounted) {
            setClients(updated);
            safeLocalStorageSet(STORAGE_KEY_CLIENTS, JSON.stringify(updated));
          }
        }, 'clients-full', 1500);
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'contracts' }, (payload: any) => {
        if (!isMounted) return;
        // Tempo real de contratos: telas (Contratos, Dashboard) refazem a busca silenciosamente
        window.dispatchEvent(new CustomEvent('f5:contracts-changed'));
        if (payload?.new?.id && (payload.eventType === 'INSERT' || payload.eventType === 'UPDATE')) {
          emitNotifications(ctx => buildContractNotifications(payload.new, ctx));
        }
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'contract_funnel_placements' }, () => {
        window.dispatchEvent(new CustomEvent('f5:contracts-changed'));
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'collaborators' }, () => {
        triggerDebouncedSync(async () => {
          const updated = await collaboratorService.getAll();
          if (isMounted) {
            const filtered = updated.filter(c => !deletedCollabIdsRef.current.has(c.id));
            setCollaborators(filtered);
            safeLocalStorageSet(STORAGE_KEY_COLLABORATORS, JSON.stringify(filtered));
            setCurrentUser(prev => {
              if (!prev) return null;
              const me = updated.find(c => c.id === prev.id || c.email.toLowerCase() === prev.email.toLowerCase());
              if (me) {
                if (me.active === false) {
                  setTimeout(() => {
                    logout();
                    toast.warning('Seu acesso foi bloqueado. Entre em contato com o suporte para mais informações.');
                  }, 50);
                  return null;
                }
                safeLocalStorageSet(STORAGE_KEY_USER, JSON.stringify(me));
                return me;
              }
              return prev;
            });
          }
        }, 'collaborators-full', 1500);
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'benefit_catalog_items' }, async () => {
        const updated = await catalogService.getAllBenefits();
        if (isMounted && updated.length > 0) setBenefitsCatalog(updated);
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'vip_reward_catalog_items' }, async () => {
        const updated = await catalogService.getAllVipRewards();
        if (isMounted && updated.length > 0) setVipCatalog(updated);
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'system_broadcast_announcements' }, async () => {
        if (isSupabaseConfigured) {
          const { data } = await supabase.from('system_broadcast_announcements').select('*').order('created_at', { ascending: false });
          if (data && data.length > 0 && isMounted) {
            const mapped: SystemAnnouncement[] = data.map(row => ({
              id: row.id,
              title: row.title,
              content: row.content,
              type: row.type || 'feature',
              mediaType: row.media_type || 'none',
              mediaUrl: row.media_url || undefined,
              targetRoles: row.target_roles || ['master'],
              targetAudience: row.target_roles?.length >= 5 ? 'all' : (row.target_roles?.length === 1 && row.target_roles[0] === 'master' ? 'masters' : 'custom'),
              createdAt: row.created_at || new Date().toISOString(),
              authorId: row.author_id || 'dev',
              readReceipts: row.read_receipts || [],
              repeatHours: row.repeat_hours || undefined,
            }));
            setAnnouncements(mapped);
            safeLocalStorageSet(STORAGE_KEY_ANNOUNCEMENTS, JSON.stringify(mapped));
          }
        }
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'sources' }, () => {
        triggerDebouncedSync(async () => {
          const updated = await sourceService.getAll();
          if (isMounted && updated.length > 0) setSources(updated);
        }, 'sources-full', 1500);
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'system_feature_flags' }, async () => {
        const { flags, descriptions } = await featureFlagService.getAll();
        if (isMounted) {
          if (Object.keys(flags).length > 0) {
            setFeatureFlags(prev => {
              const next = { ...prev, ...flags };
              safeLocalStorageSet(STORAGE_KEY_FEATURE_FLAGS, JSON.stringify(next));
              return next;
            });
          }
          if (Object.keys(descriptions).length > 0) {
            setFeatureDescriptions(prev => {
              const next = { ...prev, ...descriptions };
              safeLocalStorageSet(STORAGE_KEY_FEATURE_DESCRIPTIONS, JSON.stringify(next));
              return next;
            });
          }
        }
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'support_tickets' }, async () => {
        const updated = await supportService.getAll();
        if (isMounted) {
          setSupportTickets(updated);
          safeLocalStorageSet(STORAGE_KEY_SUPPORT_TICKETS, JSON.stringify(updated));
        }
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'support_ticket_messages' }, async (payload: any) => {
        // Resposta da equipe do F5 no chamado: sino do suporte
        if (payload?.eventType === 'INSERT' && payload.new?.sender_role === 'dev') playNotificationSound('support');
        const updated = await supportService.getAll();
        if (isMounted) {
          setSupportTickets(updated);
          safeLocalStorageSet(STORAGE_KEY_SUPPORT_TICKETS, JSON.stringify(updated));
        }
      })
      .subscribe((status: string) => {
        // Reconexao do tempo real: o que chegou enquanto estava fora nao volta sozinho, entao busca o intervalo perdido
        if (status === 'SUBSCRIBED') {
          if (realtimeWasDown) { realtimeWasDown = false; void resyncRecentActivities(); }
        } else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT' || status === 'CLOSED') {
          realtimeWasDown = true;
        }
      });

    // Recupera mensagens e notas gravadas pelo servidor (agente de IA, webhook) que o tempo real nao entregou.
    // Janela curta a partir da ultima recuperacao (teto de 3 h), sempre limitada ao Master visto.
    let realtimeWasDown = false;
    let lastActivitySyncAt = Date.now();
    let resyncRunning = false;
    const resyncRecentActivities = async () => {
      const masterId = scopedMasterIdRef.current || currentUserRef.current?.masterId || currentUserRef.current?.id;
      if (!isMounted || resyncRunning || !masterId) return;
      resyncRunning = true;
      const startedAt = Date.now();
      try {
        const since = new Date(Math.max(lastActivitySyncAt - 60_000, startedAt - 3 * 3600_000)).toISOString();
        const { data, error } = await supabase.from('lead_activities').select('*')
          .eq('master_id', masterId).gt('timestamp', since).order('timestamp', { ascending: true }).limit(500);
        if (error || !data || !isMounted) return;
        lastActivitySyncAt = startedAt;
        if (data.length === 0) return;
        const byLead = new Map<string, LeadActivity[]>();
        data.forEach((row: any) => {
          const list = byLead.get(row.lead_id) || [];
          list.push(formatActivityFromDb(row));
          byLead.set(row.lead_id, list);
        });
        const mergeInto = <T extends { id: string; activities?: LeadActivity[] }>(list: T[]): T[] => list.map(item => {
          const incoming = byLead.get(item.id);
          if (!incoming) return item;
          const current = item.activities || [];
          const known = new Set(current.map(a => a.id));
          const knownMsg = new Set(current.map(a => normalizeMessageId(a.messageId || (a.metadata as any)?.messageId)).filter(Boolean));
          const fresh = incoming.filter(a => !known.has(a.id) && !knownMsg.has(normalizeMessageId(a.messageId || (a.metadata as any)?.messageId)));
          if (fresh.length === 0) return item;
          const acts = [...current, ...fresh].sort((a, b) => new Date(a.timestamp).getTime() - new Date(b.timestamp).getTime());
          return { ...item, activities: acts, lastInteractionAt: acts[acts.length - 1]?.timestamp || (item as any).lastInteractionAt };
        });
        setLeads(prev => { const next = mergeInto(prev as any[]) as typeof prev; leadsRef.current = next; return next; });
        setClients(prev => mergeInto(prev as any[]) as typeof prev);
      } catch { /* tenta de novo na proxima volta */ } finally { resyncRunning = false; }
    };
    const onBackOnline = () => { if (document.visibilityState === 'visible') void resyncRecentActivities(); };
    document.addEventListener('visibilitychange', onBackOnline);
    window.addEventListener('online', onBackOnline);

    const handleLocalFlagChanged = (e: any) => {
      if (e.detail?.flags) {
        setFeatureFlags(prev => ({ ...prev, ...e.detail.flags }));
      }
      if (e.detail?.descriptions) {
        setFeatureDescriptions(prev => ({ ...prev, ...e.detail.descriptions }));
      }
    };
    window.addEventListener('bonomo_feature_flag_changed', handleLocalFlagChanged);

    // Sincronização sob demanda ao retornar à aba protegida por Throttling estrito de 5 minutos
    let lastFocusSyncTime = Date.now();
    const handleWindowFocus = () => {
      void resyncRecentActivities();
      const now = Date.now();
      // Se o usuário alternou de aba há menos de 5 minutos, NÃO faz download (WebSocket Realtime já cuida de tudo)
      if (now - lastFocusSyncTime < 10 * 60 * 1000) return; // Realtime já mantém tudo em dia; recarga completa no máximo a cada 10 min
      if (document.visibilityState === 'visible' && isMounted) {
        const changedSince = new Date(lastFocusSyncTime - 60_000).toISOString();
        lastFocusSyncTime = now;
        const activeMaster = currentUserRef.current?.masterId || currentUserRef.current?.id;
        Promise.all([
          leadService.getAll({ includeActivities: false, activeOnly: true, masterId: activeMaster || undefined }),
          debutanteService.getAll(),
          clientService.getAll(activeMaster || undefined),
          supportService.getAll(),
        ]).then(([updatedLeads, updatedDebs, updatedClients, updatedTickets]) => {
          if (isMounted) {
            if (updatedLeads.length > 0) {
              setLeads(prev => {
                const merged = keepOnDemand(mergeLeadsKeepingActivities(updatedLeads, prev), prev, onDemandIds.current);
                leadsRef.current = merged;
                persistLeadsSoon(merged);
                return merged;
              });
            }
            if (onDemandIds.current.size && activeMaster) void leadService.getChangedSince(activeMaster, changedSince).then(changed => {
              if (!isMounted || !changed.length) return;
              const byId = new Map(changed.map(l => [l.id, l]));
              setLeads(prev => {
                const next = prev.map(l => { const c = byId.get(l.id); return c ? mergeLeadsKeepingActivities([c], [l])[0] : l; });
                leadsRef.current = next;
                return next;
              });
            });
            if (updatedDebs.length > 0) setDebutantes(updatedDebs);
            if (updatedClients && updatedClients.length > 0) {
              setClients(updatedClients);
              safeLocalStorageSet(STORAGE_KEY_CLIENTS, JSON.stringify(updatedClients));
            }
            if (updatedTickets && updatedTickets.length > 0) {
              setSupportTickets(prev => {
                const prevStr = JSON.stringify(prev.map(t => ({ id: t.id, s: t.status, m: t.messages?.length })));
                const nextStr = JSON.stringify(updatedTickets.map(t => ({ id: t.id, s: t.status, m: t.messages?.length })));
                if (prevStr !== nextStr) {
                  safeLocalStorageSet(STORAGE_KEY_SUPPORT_TICKETS, JSON.stringify(updatedTickets));
                  return updatedTickets;
                }
                return prev;
              });
            }
          }
        }).catch(() => { });
      }
    };
    window.addEventListener('focus', handleWindowFocus);

    return () => {
      isMounted = false;
      debounceTimers.forEach(t => clearTimeout(t));
      debounceTimers.clear();
      if (leadUpdatesTimer !== null) clearTimeout(leadUpdatesTimer);
      window.removeEventListener('focus', handleWindowFocus);
      document.removeEventListener('visibilitychange', onBackOnline);
      window.removeEventListener('online', onBackOnline);
      window.removeEventListener('bonomo_feature_flag_changed', handleLocalFlagChanged);
      supabase.removeChannel(realtimeChannel);
      authListener?.subscription?.unsubscribe();
    };
  }, []);

  // Reconcile and clean up funnels associated with deleted venues
  useEffect(() => {
    setFunnels(prev => {
      const validVenueIds = new Set(venues.map(v => v.id));
      const filtered = prev.filter(f =>
        f.id !== 'indicacao' &&
        f.id !== 'trafego' &&
        f.id !== 'parcerias' &&
        (f.venueId === 'all' || validVenueIds.has(f.venueId))
      );

      if (filtered.length !== prev.length) {
        safeLocalStorageSet(STORAGE_KEY_FUNNELS, JSON.stringify(filtered));
        return filtered;
      }
      return prev;
    });
  }, [venues]);

  const setActiveVenueId = (id: string | null) => {
    setActiveVenueIdState(id);
    if (id) {
      safeLocalStorageSet(STORAGE_KEY_ACTIVE_VENUE, id);
    } else {
      localStorage.removeItem(STORAGE_KEY_ACTIVE_VENUE);
    }
  };

  // ── Auth Methods (Strict Password Validation) ──────────────────────────────

  const login = async (email: string, pass: string, optUser?: Partial<AdminUser> & { password?: string }): Promise<boolean> => {
    const cleanEmail = email.trim().toLowerCase();
    const cleanPass = pass.trim();

    if (!cleanPass) return false;

    // As três esperas de rede do início (status, sessão aberta e verificação da Cloudflare) andam juntas
    const statusReq = isSupabaseConfigured ? Promise.resolve(supabase.rpc('collaborator_login_status', { p_email: cleanEmail })) : null;
    const sessionReq = isSupabaseConfigured ? supabase.auth.getSession() : null;
    const captchaReq = isSupabaseConfigured ? getCaptchaToken('login') : undefined;
    void statusReq?.catch(() => undefined); void sessionReq?.catch(() => undefined); void Promise.resolve(captchaReq).catch(() => undefined);

    // 1. Status mínimo do colaborador (função do banco; a tela de login não lê mais a tabela collaborators)
    let status: { exists?: boolean; active?: boolean; is_first_access?: boolean; has_password?: boolean; role?: string } | null = null;
    if (isSupabaseConfigured) {
      try {
        const { data } = await statusReq!;
        status = (data as any) || null;
      } catch (err) {
        console.warn('Erro ao consultar status do colaborador:', err);
      }
    }
    if (status && status.exists === false) {
      throw new Error('Esse e-mail não está cadastrado no nosso sistema. Entre em contato com seu gestor.');
    }
    if (status && status.active === false) {
      throw new Error('Seu acesso foi bloqueado. Entre em contato com o suporte para mais informações.');
    }
    if (status && !status.has_password && status.is_first_access && status.role !== 'master') {
      throw new Error('Sua conta ainda não possui uma senha definitiva cadastrada. Utilize o link oficial de primeiro acesso enviado pela gerência ou acesse "Esqueci minha senha".');
    }

    // 2. A senha é conferida SÓ pelo Supabase Auth (nunca no navegador). Se a conta do Auth estiver
    //    dessincronizada, o servidor confere o hash da senha e sincroniza (/api/activate-collaborator).
    let foundCollab: Collaborator | undefined;
    if (isSupabaseConfigured) {
      // Quem entra na tela de login não pode continuar com a sessão de outra conta aberta por baixo: sai dela antes
      try {
        const { data: current } = await sessionReq!;
        if (current.session?.user?.email && current.session.user.email.toLowerCase() !== cleanEmail) await supabase.auth.signOut({ scope: 'local' });
      } catch { /* segue para o login */ }
      let { error: authSignErr } = await supabase.auth.signInWithPassword({ email: cleanEmail, password: cleanPass, options: { captchaToken: await captchaReq } });
      // Só sincroniza conta que JÁ tem senha (o servidor confere o hash). Conta sem senha nunca é ativada pelo login.
      if (authSignErr && cleanPass.length >= 6 && status?.has_password) {
        try {
          const syncResp = await fetch('/api/activate-collaborator', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ email: cleanEmail, password: cleanPass, turnstileToken: await getCaptchaToken('first_access') }),
          });
          if (syncResp.ok) {
            const retry = await supabase.auth.signInWithPassword({ email: cleanEmail, password: cleanPass, options: { captchaToken: await getCaptchaToken('login') } });
            authSignErr = retry.error;
          }
        } catch { /* segue com o erro original */ }
      }
      if (authSignErr) {
        throw new Error(/captcha/i.test(authSignErr.message)
          ? 'Não foi possível confirmar que você é uma pessoa. Recarregue a página e tente de novo.'
          : 'E-mail ou senha incorreta.');
      }

      // 3. Com a sessão válida, carrega a ficha do colaborador
      foundCollab = collaborators.find(c => c.email.toLowerCase() === cleanEmail);
      if (!foundCollab) {
        const { data: dbRow } = await supabase.from('collaborators').select('*').ilike('email', cleanEmail).maybeSingle();
        if (dbRow) {
          // Mesmo leitor da lista de colaboradores: traz setores, departamento e cargos
          foundCollab = mapCollaboratorRow(dbRow);
          setCollaborators(prev => [foundCollab!, ...prev.filter(c => c.id !== foundCollab!.id)]);
        }
      }
    } else {
      // Modo sem banco (demonstração local): só aceita colaborador já carregado
      foundCollab = collaborators.find(c => c.email.toLowerCase() === cleanEmail);
      if (!foundCollab || !(optUser?.password && optUser.password === cleanPass)) {
        throw new Error('E-mail ou senha incorreta.');
      }
    }

    if (!foundCollab) {
      await supabase.auth.signOut().catch(() => {});
      throw new Error('Esse e-mail não está cadastrado no nosso sistema. Entre em contato com seu gestor.');
    }
    if (!foundCollab.active) {
      await supabase.auth.signOut().catch(() => {});
      throw new Error('Seu acesso foi bloqueado. Entre em contato com o suporte para mais informações.');
    }

    // 5. Criação do AdminUser: se logou com sucesso, desativa a flag de primeiro acesso
    const nowIso = new Date().toISOString();
    const isFirst = false;

    const user: AdminUser = {
      id: optUser?.id || foundCollab.id,
      name: optUser?.name || foundCollab.name,
      email: foundCollab.email,
      role: (optUser?.role || foundCollab.role) as any,
      avatarUrl: optUser?.avatarUrl !== undefined ? optUser.avatarUrl : foundCollab.avatarUrl,
      phone: foundCollab.phone,
      venueIds: (foundCollab.venueIds && foundCollab.venueIds.length > 0) ? foundCollab.venueIds : (foundCollab.venueId === 'all' ? [] : [foundCollab.venueId]),
      sectors: foundCollab.sectors,
      jobRoles: (foundCollab as any).jobRoles,
      department: foundCollab.department,
      isFirstAccess: isFirst,
      lastLoginAt: nowIso,
      masterId: foundCollab.masterId,
      isDev: Boolean(optUser?.isDev !== undefined ? optUser.isDev : foundCollab.isDev),
    };

    // Atualiza estado local de colaboradores para refletir imediatamente o último acesso
    setCollaborators(prev => prev.map(c => c.id === foundCollab!.id ? { ...c, lastLoginAt: nowIso, isFirstAccess: isFirst } : c));

    // Persiste no banco Supabase
    if (isSupabaseConfigured) {
      void supabase.from('collaborators').update({
        last_login_at: nowIso,
        is_first_access: isFirst,
      }).eq('id', foundCollab.id);
    }

    const newMasterId = user.masterId || user.id;
    const previousSavedUser = localStorage.getItem(STORAGE_KEY_USER);
    if (previousSavedUser) {
      try {
        const prev = JSON.parse(previousSavedUser);
        const prevMasterId = prev.masterId || prev.id;
        if (prevMasterId && prevMasterId !== newMasterId) {
          purgeAllTenantStorage();
          setLeads([]);
          resetOnDemand();
          setVenues([]);
          setCollaborators([]);
          setFunnels([]);
          setSources([]);
          setClients([]);
          setDebutantes([]);
          setTasks([]);
          setActiveVenueIdState(null);
        }
      } catch { }
    }

    setCurrentUser(user);
    safeLocalStorageSet(STORAGE_KEY_USER, JSON.stringify(user));
    if (foundCollab.venueIds && foundCollab.venueIds.length > 1) {
      const savedVenue = localStorage.getItem(STORAGE_KEY_ACTIVE_VENUE);
      if (savedVenue && foundCollab.venueIds.includes(savedVenue)) {
        setActiveVenueId(savedVenue);
      } else {
        setActiveVenueId(null);
      }
    } else if (foundCollab.venueId && foundCollab.venueId !== 'all') {
      setActiveVenueId(foundCollab.venueId);
    } else {
      setActiveVenueId(null);
    }
    return true;
  };

  const logout = (next?: unknown) => {
    try { sessionStorage.removeItem('f5_space_checked'); sessionStorage.removeItem(PLATFORM_MODE_KEY); } catch { /* sem sessionStorage */ }
    // Cobre a tela na hora: a pessoa vê "Saindo..." em vez da tela de login piscando antes de a página recarregar
    try {
      if (!document.getElementById('f5-logout-cover')) {
        const cover = document.createElement('div');
        cover.id = 'f5-logout-cover';
        cover.setAttribute('role', 'status');
        cover.style.cssText = 'position:fixed;inset:0;z-index:2147483646;display:flex;align-items:center;justify-content:center;gap:12px;background:#0B090E;color:#fff;font:600 0.95rem Inter,system-ui,sans-serif';
        cover.innerHTML = '<span style="width:18px;height:18px;border-radius:50%;border:2px solid rgba(255,255,255,0.25);border-top-color:#14A9D7;animation:f5logoutspin .8s linear infinite"></span><span>Saindo...</span><style>@keyframes f5logoutspin{to{transform:rotate(360deg)}}</style>';
        document.body.appendChild(cover);
      }
    } catch { /* sem DOM: segue com a saída */ }
    leadsPersistBlocked = true;
    setCurrentUser(null);
    setImpersonatingMaster(null);
    purgeAllTenantStorage();
    setLeads([]);
    resetOnDemand();
    setVenues([]);
    setCollaborators([]);
    setFunnels([]);
    setSources([]);
    setClients([]);
    setDebutantes([]);
    setTasks([]);
    setActiveVenueIdState(null);
    // O aparelho deixa de receber notificações ANTES de a sessão acabar (nunca segura a saída por mais de 3s)
    void Promise.race([disablePush(), new Promise(resolve => setTimeout(resolve, 1500))]).finally(async () => {
      if (isSupabaseConfigured) {
        // Espera a sessão acabar de verdade: se a página recarregar antes, o navegador ainda guarda o login e a pessoa volta logada
        await Promise.race([
          supabase.auth.signOut({ scope: 'local' }).catch(() => { }),
          new Promise(resolve => setTimeout(resolve, 1500)),
        ]);
        supabase.auth.signOut().catch(() => { }); // encerra também no servidor, sem segurar a saída
        try {
          Object.keys(localStorage).filter(k => /^sb-.*-auth-token/.test(k)).forEach(k => localStorage.removeItem(k));
        } catch { /* sem armazenamento */ }
      }
      window.location.replace(window.location.origin + (typeof next === 'string' ? next : '/'));
    });
  };

  const switchUserRoleDemo = (_role: AdminRole) => {
    // Desativado permanentemente: não altera credenciais de sessão do usuário
    console.warn('[F5 System Security] switchUserRoleDemo desativado para garantir isolamento e integridade de sessão.');
  };

  // Modo seguro de visualização com os olhos de um colaborador (SEM alterar sessão/currentUser)
  const [viewingAsCollaborator, setViewingAsCollaboratorState] = useState<Collaborator | null>(() => {
    const saved = sessionStorage.getItem('f5_viewing_as_collaborator');
    if (saved) {
      try { return JSON.parse(saved); } catch { }
    }
    return null;
  });

  const setViewingAsCollaborator = (collab: Collaborator | null) => {
    setViewingAsCollaboratorState(collab);
    if (collab) {
      // Guarda a casa que o Master estava visualizando antes de entrar na visão do colaborador
      if (!sessionStorage.getItem('f5_pre_spectator_venue')) {
        sessionStorage.setItem('f5_pre_spectator_venue', activeVenueId || 'all');
      }
      sessionStorage.setItem('f5_viewing_as_collaborator', JSON.stringify(collab));

      // Se o colaborador possui casas atribuídas, ajusta activeVenueId com inteligência multiunidade
      const userVids = Array.isArray(collab.venueIds) && collab.venueIds.length > 0
        ? collab.venueIds
        : (collab.venueId && collab.venueId !== 'all' ? [collab.venueId] : []);
      if (userVids.length === 1) {
        setActiveVenueIdState(userVids[0]);
        safeLocalStorageSet(STORAGE_KEY_ACTIVE_VENUE, userVids[0]);
      } else if (userVids.length > 1) {
        // Colaborador com múltiplas casas: se já estiver em uma de suas casas permitidas, mantém;
        // caso contrário, mantém null para permitir a Visão Geral de todas as suas unidades autorizadas.
        if (activeVenueId && !userVids.includes(activeVenueId)) {
          setActiveVenueIdState(null);
          localStorage.removeItem(STORAGE_KEY_ACTIVE_VENUE);
        }
      }
      if (typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent('f5_spectator_mode_changed', { detail: { isSpectator: true, collaborator: collab } }));
      }
    } else {
      sessionStorage.removeItem('f5_viewing_as_collaborator');
      // Restaura a casa original que o Master estava antes de inspecionar
      const preVenue = sessionStorage.getItem('f5_pre_spectator_venue') || 'all';
      sessionStorage.removeItem('f5_pre_spectator_venue');
      setActiveVenueIdState(preVenue);
      safeLocalStorageSet(STORAGE_KEY_ACTIVE_VENUE, preVenue);
      if (typeof window !== 'undefined') {
        if (window.location.hash) {
          try {
            window.history.replaceState(null, '', window.location.pathname + window.location.search);
          } catch { }
        }
        window.dispatchEvent(new CustomEvent('f5_spectator_mode_changed', { detail: { isSpectator: false } }));
      }
    }
  };

  // Sempre sincroniza a visão simulada com as atualizações mais recentes do colaborador (ex: setores alterados)
  const effectiveViewingAsCollaborator = useMemo(() => {
    if (!viewingAsCollaborator) return null;
    const fresh = collaborators.find(c => c.id === viewingAsCollaborator.id);
    return fresh ? { ...viewingAsCollaborator, ...fresh } : viewingAsCollaborator;
  }, [viewingAsCollaborator, collaborators]);

  // Usuário efetivo: prioriza o colaborador simulado no modo "Olhar com Olhos", senão o usuário autenticado enriquecido com seus dados reais da base
  const effectiveUser = useMemo(() => {
    if (effectiveViewingAsCollaborator) return effectiveViewingAsCollaborator;
    if (!currentUser) return null;
    const fresh = collaborators.find(c =>
      c.id === currentUser.id ||
      (currentUser.email && c.email?.toLowerCase() === currentUser.email.toLowerCase())
    );
    if (!fresh) return currentUser;
    const mergedVenueIds = (fresh.venueIds && fresh.venueIds.length > 0)
      ? fresh.venueIds
      : (fresh.venueId && fresh.venueId !== 'all' ? [fresh.venueId] : (currentUser.venueIds || []));
    return {
      ...currentUser,
      role: fresh.role || currentUser.role,
      venueIds: mergedVenueIds,
      sectors: fresh.sectors,
      jobRoles: (fresh as any).jobRoles,
      department: fresh.department,
    };
  }, [effectiveViewingAsCollaborator, currentUser, collaborators]);

  // ── Acesso por setor: setor marcado = vê; cargo no setor = interage (ver sectorAccess em accessPermissions) ──
  const lastReadOnlyToastRef = useRef(0);
  // Ocultar telefone: configuração por colaborador (permissão 'hide_phone'); o dono da conta nunca tem a trava
  setPhoneHidden(Boolean(effectiveUser && (effectiveUser as any).role !== 'master' && Array.isArray((effectiveUser as any).permissions) && (effectiveUser as any).permissions.includes('hide_phone')));
  const sectorAccessOf = (sector: AccessSector): SectorAccessLevel => sectorAccess(effectiveUser as any, sector);
  const leadSectorOf = (leadId: string): AccessSector => {
    const l: any = leadsRef.current.find(x => x.id === leadId) || clientsRef.current.find((x: any) => x.id === leadId);
    const f = l?.funnelId ? funnels.find(x => x.id === l.funnelId) : null;
    const isPostSale = Boolean(f?.isPostSale || f?.category === 'Pós-Venda' || l?.isClient || l?.group === 'Pós-Venda' || clientsRef.current.some((c: any) => c.id === leadId));
    return isPostSale ? 'pos_venda' : 'comercial';
  };
  /** Bloqueia alteração para quem só visualiza o setor. silent: sem aviso (atualizações automáticas). */
  const canWriteSector = (sector: AccessSector, silent = false): boolean => {
    if (sectorAccessOf(sector) === 'act') return true;
    if (!silent && Date.now() - lastReadOnlyToastRef.current > 3000) {
      lastReadOnlyToastRef.current = Date.now();
      toast.warning(`Somente visualização: você não tem cargo no setor ${SECTOR_LABELS[sector]}, então pode ver mas não alterar.`);
    }
    return false;
  };
  const canWriteLead = (leadId: string, silent = false): boolean => canWriteSector(leadSectorOf(leadId), silent);
  /**
   * Responsáveis (SDR/Closer): só Diretoria, gerência e gerente do setor trocam livremente. Os demais podem
   * apenas assumir uma posição vazia para si ou sair da própria; nunca colocar um colega.
   */
  const canAssignLead = (leadId: string, slot: 'sdrId' | 'closerId', targetId: string | null): boolean => {
    const me = effectiveUser as any;
    if (canActOnAnyLead(me, leadSectorOf(leadId))) return true;
    const lead: any = leadsRef.current.find(x => x.id === leadId) || clientsRef.current.find((x: any) => x.id === leadId);
    const current = lead?.[slot] || null;
    const ok = targetId ? targetId === me?.id && (!current || current === me?.id) : current === me?.id;
    if (ok) return true;
    // Liberação por funil: SDR troca o responsável, menos enquanto o agente de IA atende o lead
    const funnel: any = funnelsRef.current.find(f => f.id === lead?.funnelId);
    const isSdr = String(me?.role || '').toLowerCase() === 'sdr' || hasJobRole(me, 'comercial:sdr');
    if (isSdr && funnel && !funnel.isPostSale && funnel.duplicateRuleConfig?._sdrCanReassign) {
      if (agentOwnerOf(leadId) !== 'bot') return true;
      toast.warning('O Avatar de IA está atendendo este lead. O responsável não pode ser trocado agora.');
      return false;
    }
    toast.warning('Só o gerente do setor pode trocar o responsável de outra pessoa.');
    return false;
  };

  // Proteção / Autocorreção: se houver resquício de impersonação antiga no localStorage, limpa e restaura
  const [impersonatingMaster, setImpersonatingMaster] = useState<AdminUser | null>(() => {
    const saved = localStorage.getItem('bonomo_impersonating_master');
    if (saved) {
      try {
        const parsed = JSON.parse(saved);
        // Restaura o usuário master original e remove a chave antiga
        localStorage.removeItem('bonomo_impersonating_master');
        safeLocalStorageSet(STORAGE_KEY_USER, JSON.stringify(parsed));
        return null;
      } catch { }
    }
    return null;
  });

  const startImpersonation = (c: Collaborator) => {
    // Redireciona para visualização segura com sincronização de unidade imediata
    setViewingAsCollaborator(c);
    const userVids = Array.isArray(c.venueIds) && c.venueIds.length > 0
      ? c.venueIds
      : (c.venueId && c.venueId !== 'all' ? [c.venueId] : []);
    if (userVids.length === 1) {
      setActiveVenueIdState(userVids[0]);
      safeLocalStorageSet(STORAGE_KEY_ACTIVE_VENUE, userVids[0]);
    } else if (userVids.length > 1) {
      if (activeVenueId && !userVids.includes(activeVenueId)) {
        setActiveVenueIdState(null);
        localStorage.removeItem(STORAGE_KEY_ACTIVE_VENUE);
      }
    }
  };

  const stopImpersonation = () => {
    setViewingAsCollaborator(null);
    if (impersonatingMaster) {
      setCurrentUser(impersonatingMaster);
      setImpersonatingMaster(null);
      localStorage.removeItem('bonomo_impersonating_master');
    }
  };

  const switchCollaborator = (c: Collaborator) => {
    setViewingAsCollaborator(c);
  };

  const updateCurrentUserProfile = (data: Partial<AdminUser>) => {
    const activeId = currentUser?.id || 'collab_master_1';
    const effectiveName = data.name !== undefined ? data.name : (currentUser?.name || 'Administrador');
    const effectiveEmail = (data.email !== undefined ? data.email : (currentUser?.email || '')).toLowerCase().trim();
    const effectivePhone = data.phone !== undefined ? data.phone : (currentUser?.phone || '');
    const effectiveAvatarUrl = data.avatarUrl !== undefined ? data.avatarUrl : (currentUser?.avatarUrl || '');

    setCurrentUser(prev => {
      if (!prev) return null;
      const updated: AdminUser = {
        ...prev,
        name: data.name !== undefined ? data.name : prev.name,
        email: data.email !== undefined ? data.email : prev.email,
        phone: data.phone !== undefined ? data.phone : prev.phone,
        avatarUrl: data.avatarUrl !== undefined ? data.avatarUrl : prev.avatarUrl,
        theme: data.theme !== undefined ? data.theme : prev.theme,
      };
      safeLocalStorageSet(STORAGE_KEY_USER, JSON.stringify(updated));
      return updated;
    });

    const userEmail = effectiveEmail;

    // Sincroniza na lista de colaboradores para que reflita imediatamente em todas as telas
    setCollaborators(prev => {
      const exists = prev.some(c => c.id === activeId || (userEmail && c.email.toLowerCase().trim() === userEmail) || (currentUser?.role === 'master' && c.role === 'master'));
      let updated: Collaborator[];
      if (exists) {
        updated = prev.map(c => {
          const matches = c.id === activeId || (userEmail && c.email.toLowerCase().trim() === userEmail) || (currentUser?.role === 'master' && c.role === 'master');
          if (matches) {
            return {
              ...c,
              name: effectiveName,
              email: effectiveEmail,
              avatarUrl: effectiveAvatarUrl,
              phone: effectivePhone,
            };
          }
          return c;
        });
      } else {
        const newCollab: Collaborator = {
          id: activeId,
          name: effectiveName,
          email: userEmail || '',
          role: currentUser?.role || 'master',
          avatarUrl: effectiveAvatarUrl,
          phone: effectivePhone || '',
          venueId: 'all',
          active: true,
          createdAt: new Date().toISOString().split('T')[0],
        };
        updated = [newCollab, ...prev];
      }
      safeLocalStorageSet(STORAGE_KEY_COLLABORATORS, JSON.stringify(updated));
      return updated;
    });

    // Sincroniza em tempo real com a tabela public.collaborators no Supabase por ID e EMAIL
    collaboratorService.upsert({
      id: activeId,
      name: effectiveName,
      email: effectiveEmail || '',
      avatarUrl: effectiveAvatarUrl,
      phone: effectivePhone,
    });

    if (isSupabaseConfigured) {
      supabase.auth.updateUser({
        data: {
          name: effectiveName,
          avatar_url: effectiveAvatarUrl,
          phone: effectivePhone,
        }
      }).catch(err => console.warn('Falha ao atualizar metadata no Supabase Auth:', err));
    }
  };

  // ── Scoped Tenant Master ID & Isolation ─────────────────────────────────────
  // O Desenvolvedor usa seu próprio tenant isolado (currentUser.id) para testes.
  // O Master usa seu próprio tenant (currentUser.id).
  // ── Scoped Tenant Master ID & Isolation (Estrito LGPD) ─────────────────────
  // Todo usuário (inclusive desenvolvedores) opera estritamente em seu próprio tenant isolado.
  // Colaboradores subordinados operam estritamente no tenant do seu master proprietário.
  const scopedMasterId = useMemo(() => {
    if (!currentUser) return null;
    return currentUser.masterId || currentUser.id;
  }, [currentUser]);

  // Casas de Festa do Tenant Ativo (Estritamente isoladas por masterId e respeitando a role do usuário efetivo)
  const scopedVenues = useMemo(() => {
    if (!effectiveUser || !scopedMasterId) return [];

    // Filtra as casas pertencentes ao tenant do master ativo
    const masterVenues = venues.filter(v => v.masterId === scopedMasterId);

    // Se for o próprio master nativo (e NÃO estiver no modo de olhar com olhos de colaborador), vê todas as casas do seu tenant
    const isMasterNative = effectiveUser.role === 'master' && !effectiveViewingAsCollaborator;
    if (isMasterNative || (!effectiveUser.masterId && !effectiveViewingAsCollaborator)) {
      return masterVenues;
    }

    // Colaborador subordinado (ou Master no modo "Olhar com Olhos"):
    // Vê estritamente as casas atribuídas a ele dentro do tenant
    const userVids = Array.isArray(effectiveUser.venueIds) && effectiveUser.venueIds.length > 0
      ? effectiveUser.venueIds
      : ((effectiveUser as any).venueId && (effectiveUser as any).venueId !== 'all' ? [(effectiveUser as any).venueId] : []);

    if (userVids.length === 0) return masterVenues;
    const assigned = masterVenues.filter(v => userVids.includes(v.id));
    return assigned.length > 0 ? assigned : masterVenues;
  }, [venues, scopedMasterId, effectiveUser, effectiveViewingAsCollaborator]);

  // Folgas e escala: a distribuição na tela pula quem não está disponível
  useEffect(() => {
    if (!scopedMasterId) return;
    const load = () => {
      timeOffService.list(scopedMasterId).catch(() => {});
      workScheduleService.refreshCache(scopedMasterId).catch(() => {});
    };
    load();
    const timer = window.setInterval(load, 5 * 60_000);
    return () => window.clearInterval(timer);
  }, [scopedMasterId]);

  // ── Compartilhamento entre unidades (definido pelo Master) ─────────────────
  const [venueShareMembership, setVenueShareMembership] = useState<VenueShareMembership[]>([]);
  const refreshVenueSharing = useCallback(async () => {
    clearContactBaseCache();
    if (!scopedMasterId || !isSupabaseConfigured) {
      setVenueShareMembership([]);
      return;
    }
    setVenueShareMembership(await venueSharingService.getMembership(scopedMasterId));
  }, [scopedMasterId]);
  useEffect(() => {
    void refreshVenueSharing();
  }, [refreshVenueSharing]);
  // ── Módulos por unidade (ativados pelo Master em Diretoria) ─────────────
  // Central de Gestão: o banco diz se o usuário logado é admin da plataforma (nada fica no cliente)
  const [platformAccess, setPlatformAccess] = useState<PlatformAccess | null>(null);
  const isPlatformAdmin = platformAccess !== null;
  // Telas e rótulos da F5 valem só dentro do espaço dela; numa casa, quem tem Gestão vê o mesmo que o cliente
  const isF5Space = Boolean(platformAccess?.space) && platformAccess?.space === scopedMasterId;
  useEffect(() => {
    if (!currentUser || !isSupabaseConfigured) {
      setPlatformAccess(null);
      return;
    }
    let cancelled = false;
    void platformService.me().then(v => { if (!cancelled) setPlatformAccess(v); });
    return () => { cancelled = true; };
  }, [currentUser?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  // O que o plano da conta libera (módulos, limites e marca). Sem resposta = tudo liberado.
  const [entitlements, setEntitlements] = useState<Entitlements>(ALL_ACCESS);
  useEffect(() => {
    setSegment(null);
    setReferralsOn(false);
    setContractForm(null);
    setEntitlements(ALL_ACCESS);
    // passeio guiado: sempre a ficha padrão de empresa, sem nada de casa de festas
    if (isTourSandbox) { setSegment('servicos'); setEntitlements({ ...ALL_ACCESS, segment: 'servicos' }); return; }
    if (isDemoAccount) { void supabase.rpc('my_contract_form').then(({ data }) => { if (data) setContractForm(data); }); void appointmentTypeService.list().then(setAppointmentTypes); return; }
    if (!currentUser || !isSupabaseConfigured) return;
    let cancelled = false;
    // A conta da própria F5 (administração da plataforma) não é casa de festas: ficha sem Evento, convidados e data da festa
    const read = () => void platformService.myEntitlements().then(v => { if (!cancelled && v) { const seg = isF5Space ? 'servicos' : v.segment; setSegment(seg); setReferralsOn(isModuleEnabled(v, 'aniversariantes')); setEntitlements({ ...v, segment: seg }); } });
    read();
    // formulário de contrato da conta (sem resposta, vale a base do segmento)
    void supabase.rpc('my_contract_form').then(({ data }) => { if (!cancelled && data) setContractForm(data); });
    // baixa, suspensão ou troca de plano valem sem precisar recarregar
    const timer = window.setInterval(() => { if (document.visibilityState === 'visible') read(); }, 10 * 60 * 1000);
    return () => { cancelled = true; window.clearInterval(timer); };
  }, [currentUser?.id, isF5Space]); // eslint-disable-line react-hooks/exhaustive-deps


  // Formato de venda e pós-venda do espaço ativo (padrão: contrato e pós-venda juntos, como sempre foi)
  const [postSaleMode, setPostSaleMode] = useState<PostSaleMode>('parallel');
  useEffect(() => {
    setPostSaleMode('parallel');
    if (!currentUser || !isSupabaseConfigured || isTourSandbox) return;
    let cancelled = false;
    void postSaleModeService.mine().then(m => { if (!cancelled) setPostSaleMode(m); });
    return () => { cancelled = true; };
  }, [currentUser?.id, isTourSandbox]); // eslint-disable-line react-hooks/exhaustive-deps

  const scopedVenueIdsFor = useCallback(
    (resource: ShareResource) => expandSharedVenueIds(venueShareMembership, scopedVenues.map(v => v.id), resource),
    [venueShareMembership, scopedVenues]
  );

  // Auto-ajuste de activeVenueId para o tenant atual (evita vazamento de seleção entre contas)
  useEffect(() => {
    if (scopedVenues.length === 0) return;
    const isMasterNative = effectiveUser?.role === 'master' && !effectiveViewingAsCollaborator;
    if (!isMasterNative) {
      // Colaborador de unidade única: fixa estritamente em sua única casa atribuída
      if (scopedVenues.length === 1) {
        if (activeVenueId !== scopedVenues[0].id) {
          const fallback = scopedVenues[0].id;
          setActiveVenueIdState(fallback);
          safeLocalStorageSet(STORAGE_KEY_ACTIVE_VENUE, fallback);
        }
      } else {
        // Colaborador multiunidade (scopedVenues.length > 1):
        // Tem direito à Visão Geral (null / 'all') de todas as suas unidades autorizadas.
        // Se estiver apontando para uma casa externa que NÃO pertence às suas unidades atribuídas:
        if (activeVenueId && activeVenueId !== 'all' && activeVenueId !== 'multi' && !scopedVenues.some(v => v.id === activeVenueId)) {
          setActiveVenueIdState(null);
          localStorage.removeItem(STORAGE_KEY_ACTIVE_VENUE);
        }
      }
    } else if (activeVenueId && activeVenueId !== 'all' && activeVenueId !== 'multi') {
      const existsInScoped = scopedVenues.some(v => v.id === activeVenueId);
      if (!existsInScoped) {
        const fallback = scopedVenues.length > 0 ? scopedVenues[0].id : null;
        setActiveVenueIdState(fallback);
        if (fallback) {
          safeLocalStorageSet(STORAGE_KEY_ACTIVE_VENUE, fallback);
        } else {
          localStorage.removeItem(STORAGE_KEY_ACTIVE_VENUE);
        }
      }
    }
  }, [scopedVenues, activeVenueId, effectiveUser, effectiveViewingAsCollaborator]);

  // Auto-cura de integridade de tenant: purga do cache local e da memória qualquer lead que pertença a outro master
  useEffect(() => {
    if (!scopedMasterId || scopedVenues.length === 0) return;
    const masterVenueIds = new Set(scopedVenues.map(v => v.id));

    setLeads(prev => {
      const cleaned = prev.filter(l => {
        if (l.masterId && l.masterId !== scopedMasterId) return false;
        if (l.venueId && !masterVenueIds.has(l.venueId)) return false;
        return true;
      });
      if (cleaned.length !== prev.length) {
        console.log(`[Auto-Cura Multi-Tenant] ${prev.length - cleaned.length} lead(s) de outro tenant foram expurgados.`);
        persistLeadsSoon(cleaned);
      }
      return cleaned;
    });
  }, [scopedMasterId, scopedVenues]);

  // Colaboradores da Equipe do Tenant Ativo (Isolamento Absoluto por Master)
  const scopedCollaborators = useMemo(() => {
    if (!currentUser || !scopedMasterId) return [];
    const tenantVenueIds = new Set(
      venues.filter(v => !v.masterId || v.masterId === scopedMasterId).map(v => v.id)
    );
    const masterVenueIds = new Set([...scopedVenues.map(v => v.id), ...tenantVenueIds]);

    return collaborators.filter(c => {
      // Bloqueio absoluto: colaborador pertencente a outro Master NUNCA aparece
      if (c.masterId && c.masterId !== scopedMasterId) return false;
      // 1. O próprio master
      if (c.id === scopedMasterId) return true;
      // 2. Colaborador vinculado diretamente ao master
      if (c.masterId && c.masterId === scopedMasterId) return true;
      // 3. Fallback de resiliência apenas para legados sem masterId cuja unidade pertence ao mesmo Master
      if (c.venueId && c.venueId !== 'all' && masterVenueIds.has(c.venueId)) return true;
      if (Array.isArray(c.venueIds) && c.venueIds.length > 0 && c.venueIds.some(vid => masterVenueIds.has(vid))) return true;
      return false;
    });
  }, [collaborators, scopedMasterId, scopedVenues, venues, currentUser]);

  // Leads do Tenant Ativo (pertencem estritamente às casas ou master do tenant)
  // Regra de visibilidade do lead. stageGate = false ignora só a trava de etapa (totais do Dashboard: mesmo número
  // para quem vê a mesma unidade). Master e unidades continuam valendo sempre.
  const leadScope = useMemo((): ((l: Lead, stageGate: boolean, anyVenue?: boolean) => boolean) => {
    if (!effectiveUser || !scopedMasterId) return () => false;

    // Todas as casas físicas pertencentes à rede do Master
    const tenantVenues = venues.filter(v => !v.masterId || v.masterId === scopedMasterId);
    const tenantVenueIds = new Set(tenantVenues.map(v => v.id));

    // Permissões do usuário efetivo (se for colaborador não-master ou master no modo olhar com olhos)
    const isMasterNative = effectiveUser.role === 'master' && !effectiveViewingAsCollaborator;
    const isManagerOrMaster = Boolean(
      effectiveUser.role === 'master' ||
      effectiveUser.role === 'admin' ||
      (effectiveUser as any).role === 'gerencia' ||
      (effectiveUser as any).role === 'gerente' ||
      (effectiveUser as any).department === 'gerencia' ||
      (effectiveUser as any).department === 'diretoria' ||
      (effectiveUser as any).sectors?.includes('gerencia') ||
      (effectiveUser as any).sectors?.includes('diretoria') ||
      ((effectiveUser as any).roleTitle || '').toLowerCase().includes('geren') ||
      ((effectiveUser as any).roleTitle || '').toLowerCase().includes('direto') ||
      (effectiveUser as any).isDev
    );
    const userAllowedVenueIds = !isMasterNative && Array.isArray(effectiveUser.venueIds) && effectiveUser.venueIds.length > 0
      ? new Set(effectiveUser.venueIds)
      : (!isMasterNative && (effectiveUser as any).venueId && (effectiveUser as any).venueId !== 'all' ? new Set([(effectiveUser as any).venueId]) : null);

    // Negócio ativa efetiva para o usuário atual (caso activeVenueId ainda esteja apontando para uma casa que ele não tem acesso)
    const effectiveActiveVenue = (userAllowedVenueIds && activeVenueId && activeVenueId !== 'all' && activeVenueId !== 'multi' && !userAllowedVenueIds.has(activeVenueId))
      ? (Array.from(userAllowedVenueIds)[0] || null)
      : activeVenueId;

    return (l, stageGate, anyVenue) => {
      // REGRA SUPREMA E INEGOCIÁVEL: ISOLAMENTO TOTAL ENTRE MASTERS (VAZAMENTO ZERO)
      // 1. Se o lead possui masterId explícito, ele DEVE pertencer estritamente ao scopedMasterId
      if (l.masterId && l.masterId !== scopedMasterId) {
        return false;
      }

      // 2. Se o lead possui uma casa vinculada, essa casa DEVE pertencer ao tenant!
      if (l.venueId && !tenantVenueIds.has(l.venueId)) {
        return false;
      }

      // 3. REGRA CRÍTICA DE ISOLAMENTO DE COLABORADOR (MESMO EM FUNIS COMPARTILHADOS):
      // Colaborador restrito à Casa A NUNCA pode ver lead da Casa B!
      if (userAllowedVenueIds && l.venueId && !userAllowedVenueIds.has(l.venueId)) {
        return false;
      }

      // 3.1. REGRA CRÍTICA DE ISOLAMENTO POR ETAPA DE FUNIL (STAGE-LEVEL ACCESS CONTROL):
      // Gerentes e Masters possuem acesso total irrestrito a todas as etapas.
      // Colaboradores comuns só visualizam o lead se a etapa atual do lead NÃO for restrita
      // OU se o ID do colaborador estiver explicitamente listado em allowedCollaboratorIds da etapa!
      if (stageGate && !isManagerOrMaster && !isUserDirector(effectiveUser) && effectiveUser.id) {
        const rawFunnelId = l.funnelId ? l.funnelId.toLowerCase().trim() : '';
        const leadFunnel = rawFunnelId
          ? funnels.find(f => f.id === l.funnelId || f.name.toLowerCase().trim() === rawFunnelId)
          : funnels[0];

        if (leadFunnel && Array.isArray(leadFunnel.stages) && leadFunnel.stages.length > 0) {
          const rawStage = String(l.stage || '').trim().toLowerCase();

          const matchedStage = leadFunnel.stages.find(st => {
            const sId = String(st.id || '').trim().toLowerCase();
            const sKey = String((st as any).key || '').trim().toLowerCase();
            const sName = String(st.name || '').trim().toLowerCase();
            if (sId === rawStage || sKey === rawStage || sName === rawStage) return true;
            if ((!rawStage || rawStage === 'new_lead' || rawStage === 'onboarding' || rawStage.includes('entrada') || rawStage.includes('novo lead')) &&
              (sId === 'new_lead' || sId === 'onboarding' || sName.includes('entrada') || sName.includes('novo lead') || (st as any).isFixed)) {
              return true;
            }
            if ((rawStage.includes('conectad') || rawStage.includes('negocia') || rawStage === 'in_negotiation' || rawStage === 'qualificacao') &&
              (sId === 'in_negotiation' || sId === 'qualificacao' || sName.includes('conectad') || sName.includes('negocia'))) {
              return true;
            }
            if ((rawStage.includes('agendad') || rawStage.includes('visita') || rawStage === 'scheduled' || rawStage === 'meeting_scheduled') &&
              (sId === 'scheduled' || sId === 'meeting_scheduled' || Boolean(st.isMeetingStage) || sName.includes('agendad') || sName.includes('visita'))) {
              return true;
            }
            if ((rawStage.includes('degusta') || rawStage.includes('decis') || rawStage === 'decision' || rawStage === 'degustacao') &&
              (sId === 'decision' || sId === 'degustacao' || sName.includes('degusta') || sName.includes('decis'))) {
              return true;
            }
            if ((rawStage.includes('fechad') || rawStage.includes('ganho') || rawStage === 'deal_closed' || rawStage === 'contract_signed') &&
              (Boolean(st.isWon) || sId === 'deal_closed' || sId === 'contract_signed' || sName.includes('fechad') || sName.includes('ganho'))) {
              return true;
            }
            if ((rawStage.includes('perdid') || rawStage.includes('recusad') || rawStage.includes('cancelad') || rawStage === 'lost') &&
              (Boolean(st.isLoss) || sId === 'lost' || sName.includes('perdid') || sName.includes('recusad') || sName.includes('cancelad'))) {
              return true;
            }
            return false;
          }) || (!rawStage ? leadFunnel.stages[0] : undefined);

          if (matchedStage && Array.isArray(matchedStage.allowedCollaboratorIds) && matchedStage.allowedCollaboratorIds.length > 0) {
            if (!matchedStage.allowedCollaboratorIds.includes(effectiveUser.id)) {
              return false; // BLOQUEIO TOTAL: O colaborador não tem permissão para esta etapa do funil
            }
          }
        }
      }

      // 4. Se o lead não tem casa vinculada mas possui origem, verifica se a origem pertence ao tenant e às casas permitidas
      if (!l.venueId && l.sourceId) {
        const src = sources.find(s => s.id === l.sourceId);
        if (src && src.venueId && (!tenantVenueIds.has(src.venueId) || (userAllowedVenueIds && !userAllowedVenueIds.has(src.venueId)))) {
          return false;
        }
      }

      // 5. Se o lead não possui casa nem masterId, descarta
      if (!l.venueId && !l.masterId) {
        return false;
      }

      // 6. Se o lead não possui casa vinculada, deve pertencer ao masterId
      if (!l.venueId) {
        if (l.masterId !== scopedMasterId) return false;
      }

      // 7. Filtro por unidade ativa (effectiveActiveVenue)
      if (!anyVenue && effectiveActiveVenue && effectiveActiveVenue !== 'all' && effectiveActiveVenue !== 'multi') {
        if (!tenantVenueIds.has(effectiveActiveVenue)) return false;

        if (l.venueId === effectiveActiveVenue) return true;

        // Se o lead pertence a um funil compartilhado com a unidade ativa:
        // Apenas é visível se a unidade do lead pertencer à unidade ativa (ou sem unidade e do master)
        if (l.funnelId) {
          const funnel = funnels.find(f => f.id === l.funnelId);
          if (funnel) {
            const linkedVenueIds = new Set([
              funnel.venueId,
              ...(funnel.sharedVenueIds || []),
              ...((funnel as any).shared_venue_ids || []),
            ]);
            if (linkedVenueIds.has(effectiveActiveVenue)) {
              return l.venueId === effectiveActiveVenue;
            }
          }
        }
        return false;
      }

      return l.venueId ? tenantVenueIds.has(l.venueId) : l.masterId === scopedMasterId;
    };
  }, [sources, scopedMasterId, venues, activeVenueId, effectiveUser, effectiveViewingAsCollaborator, funnels]);

  const scopedLeads = useMemo(() => leads.filter(l => leadScope(l, true)), [leads, leadScope]);
  const dashboardLeads = useMemo(() => leads.filter(l => leadScope(l, false)), [leads, leadScope]);

  // Histórico de leads excluídos escopado estritamente por Conta Master (Vazamento Zero)
  const scopedDeletedLeadsHistory = useMemo(() => {
    if (!scopedMasterId) return deletedLeadsHistory;
    return deletedLeadsHistory.filter(r => !r.masterId || r.masterId === scopedMasterId);
  }, [deletedLeadsHistory, scopedMasterId]);

  // Mapa de casas conectadas dinamicamente a cada funil através das origens ativas E leads existentes E casas compartilhadas
  // Negócios de cada funil: SÓ a configuração do funil (unidade dona + compartilhadas).
  // Nunca inferir por leads, clientes ou origens dentro dele: um cliente de outra casa num funil
  // de pós-venda fazia o funil aparecer para quem só tem acesso àquela outra casa.
  const funnelConnectedVenueIds = useMemo(() => {
    const map = new Map<string, Set<string>>();
    funnels.forEach(f => {
      const set = new Set<string>();
      if (f.venueId && f.venueId !== 'all') set.add(f.venueId);
      const shared = ([] as string[]).concat(
        Array.isArray(f.sharedVenueIds) ? f.sharedVenueIds : [],
        Array.isArray((f as any).shared_venue_ids) ? (f as any).shared_venue_ids : [],
      );
      shared.forEach(vid => { if (vid && vid !== 'all') set.add(vid); });
      // unidade desligada no funil não enxerga o funil
      if (Array.isArray(f.disabledVenueIds)) f.disabledVenueIds.forEach(vid => set.delete(vid));
      map.set(f.id, set);
    });
    return map;
  }, [funnels]);

  // Funis do Tenant Ativo (Estritamente isolados por masterId e casas do Master)
  // Antes de tudo que filtra por funil: principal e subfunis valem como um só
  useMemo(() => registerFunnelFamilies(funnels), [funnels]);

  const funnelsOf = useCallback((activeVenueId: string | null) => {
    if (!effectiveUser || !scopedMasterId) return [];

    const masterVenueIds = new Set(scopedVenues.map(v => v.id));
    const isMasterNative = effectiveUser.role === 'master' && !effectiveViewingAsCollaborator;
    const userVenueIds = new Set(
      Array.isArray(effectiveUser.venueIds) && effectiveUser.venueIds.length > 0
        ? effectiveUser.venueIds
        : ((effectiveUser as any).venueId && (effectiveUser as any).venueId !== 'all' ? [(effectiveUser as any).venueId] : [])
    );

    return funnels.filter(f => {
      if (f.isHidden) return false;
      // 1. ISOLAMENTO ESTRITO DE TENANT:
      if (f.masterId && f.masterId !== scopedMasterId) {
        return false;
      }

      // Se o funil não tem masterId explícito, ele só pode ser do tenant se sua venueId direta ou compartilhada pertencer às casas do master
      if (!f.masterId) {
        const belongsToMasterVenues = (f.venueId && masterVenueIds.has(f.venueId)) ||
          (Array.isArray(f.sharedVenueIds) && f.sharedVenueIds.some(vid => masterVenueIds.has(vid))) ||
          (Array.isArray((f as any).shared_venue_ids) && (f as any).shared_venue_ids.some((vid: string) => masterVenueIds.has(vid))) ||
          (!f.venueId || f.venueId === 'all');
        if (!belongsToMasterVenues) {
          return false;
        }
      }

      const connectedVenues = funnelConnectedVenueIds.get(f.id) || new Set<string>();

      // Se for colaborador subordinado (ou master no modo olhar com olhos),
      // o funil deve estar conectado a pelo menos uma das casas do colaborador
      // Funil "de todas as casas" do Master: sem unidade dona ou marcado 'all'.
      const isAllVenuesFunnel = !f.venueId || f.venueId === 'all'
        || (Array.isArray(f.sharedVenueIds) && f.sharedVenueIds.includes('all'));

      if (!isMasterNative && userVenueIds.size > 0) {
        const matchesUserVenues = isAllVenuesFunnel || Array.from(connectedVenues).some(vid => userVenueIds.has(vid));
        if (!matchesUserVenues) return false;
      }

      // Se uma casa específica estiver selecionada no filtro global do topo (activeVenueId)
      if (activeVenueId && activeVenueId !== 'all' && activeVenueId !== 'multi') {
        if (!masterVenueIds.has(activeVenueId)) return false;

        // Se a unidade estiver explicitamente desabilitada para este funil
        if (Array.isArray(f.disabledVenueIds) && f.disabledVenueIds.includes(activeVenueId)) {
          return false;
        }

        // Lista de compartilhamento vazia NÃO significa "todas": vale só a unidade dona.
        const isLinkedToActive = connectedVenues.has(activeVenueId) || isAllVenuesFunnel;

        return isLinkedToActive;
      }

      return true;
    });
  }, [funnels, funnelConnectedVenueIds, scopedMasterId, scopedVenues, effectiveUser, effectiveViewingAsCollaborator]);
  const scopedFunnelsRaw = useMemo(() => funnelsOf(activeVenueId), [funnelsOf, activeVenueId]);

  // Cor do funil = cor da unidade (padronizado em todo o sistema: Kanban, caixa de entrada, selos e icones). Funil sem unidade mantem a propria.
  const scopedFunnels = useMemo(() => {
    const accents = buildVenueAccentMap(venues.filter(v => !scopedMasterId || !v.masterId || v.masterId === scopedMasterId));
    return scopedFunnelsRaw.map(f => {
      const color = f.venueId ? accents.get(f.venueId)?.color : undefined;
      return color && f.badgeColor !== color ? { ...f, badgeColor: color } : f;
    });
  }, [scopedFunnelsRaw, venues, scopedMasterId]);

  // Debutantes do Tenant Ativo
  const scopedDebutantes = useMemo(() => {
    if (!currentUser || !scopedMasterId) return [];
    if (activeVenueId && activeVenueId !== 'all') {
      return debutantes.filter(d => d.venueId === activeVenueId);
    }
    const masterVenueIds = new Set(scopedVenues.map(v => v.id));
    return debutantes.filter(d => masterVenueIds.has(d.venueId));
  }, [debutantes, scopedVenues, activeVenueId, currentUser, scopedMasterId]);

  // Clientes de Pós-Venda do Tenant Ativo
  const clientsOf = useCallback((activeVenueId: string | null) => {
    if (!currentUser || !scopedMasterId) return [];
    // Negócios do usuário + as que compartilham Clientes com elas (definido pelo Master)
    const allowedVenueIds = new Set(scopedVenueIdsFor('clients'));
    const isNetworkViewer = Boolean(currentUser.isDev || (currentUser.role === 'master' && !viewingAsCollaborator));
    if (activeVenueId && activeVenueId !== 'all') {
      const activeShared = new Set(expandSharedVenueIds(venueShareMembership, [activeVenueId], 'clients'));
      return clients.filter(c => Boolean(c.venueId) && activeShared.has(c.venueId) && allowedVenueIds.has(c.venueId));
    }
    return clients.filter(c => (c.venueId && allowedVenueIds.has(c.venueId)) || (isNetworkViewer && !c.venueId && (c as any).masterId === scopedMasterId));
  }, [clients, scopedMasterId, scopedVenueIdsFor, venueShareMembership, currentUser, viewingAsCollaborator]);
  const scopedClients = useMemo(() => clientsOf(activeVenueId), [clientsOf, activeVenueId]);

  // Origens do Tenant Ativo
  const scopedSources = useMemo(() => {
    if (!currentUser || !scopedMasterId) return [];
    // Conexões (WhatsApp, Facebook...): unidades do usuário + as que compartilham Conexões com elas
    const allowedVenueIds = new Set(scopedVenueIdsFor('connections'));
    const shown = isReferralsOn() ? sources : sources.filter(s => s.type !== 'referral' && !(s.configuration as any)?.systemManaged);
    if (activeVenueId && activeVenueId !== 'all') {
      const activeShared = new Set(expandSharedVenueIds(venueShareMembership, [activeVenueId], 'connections'));
      return shown.filter(s => activeShared.has(s.venueId) && allowedVenueIds.has(s.venueId) && (!s.masterId || s.masterId === scopedMasterId));
    }
    // Isolamento: além da unidade, a origem precisa ser do Master aberto (dev enxerga todas pela RLS)
    return shown.filter(s => allowedVenueIds.has(s.venueId) && (!s.masterId || s.masterId === scopedMasterId));
  }, [sources, scopedVenueIdsFor, venueShareMembership, activeVenueId, currentUser, scopedMasterId, entitlements]);

  const callSources = useMemo(() => {
    if (!currentUser || !scopedMasterId) return [];
    const allowed = new Set(scopedVenueIdsFor('connections'));
    const masterVenueIds = new Set(scopedVenues.map(v => v.id));
    return sources.filter(s => {
      if (s.masterId && s.masterId !== scopedMasterId) return false; // isolamento entre Masters
      if (allowed.has(s.venueId)) return true;
      // compartilhado só entre negócios do mesmo Master
      const share = callShareOf(s.configuration);
      return !!s.masterId && (share === 'all' || share.some(id => allowed.has(id) && masterVenueIds.has(id)));
    });
  }, [sources, scopedVenueIdsFor, scopedVenues, currentUser, scopedMasterId]);

  // Perguntas ICP do Tenant Ativo
  const scopedMqlQuestions = useMemo(() => {
    if (!currentUser || !scopedMasterId) return [];
    const masterVenueIds = new Set(scopedVenues.map(v => v.id));
    const masterFunnelIds = new Set(scopedFunnels.map(f => f.id));

    if (activeVenueId && activeVenueId !== 'all') {
      return mqlQuestions.filter(q => (q.venueId === activeVenueId || (q.venueIds && q.venueIds.includes(activeVenueId))) && masterVenueIds.has(activeVenueId));
    }
    return mqlQuestions.filter(q => {
      if (q.venueId && masterVenueIds.has(q.venueId)) return true;
      if (q.venueIds && q.venueIds.some(id => masterVenueIds.has(id))) return true;
      if (q.funnelId && masterFunnelIds.has(q.funnelId)) return true;
      if (q.funnelIds && q.funnelIds.some(id => masterFunnelIds.has(id))) return true;
      if ((q as any).masterId && (q as any).masterId === scopedMasterId) return true;
      return false;
    });
  }, [mqlQuestions, scopedVenues, scopedFunnels, scopedMasterId, activeVenueId, currentUser]);

  // Modelos de Jornada do Tenant Ativo (estritamente isolados por casa ativa / tenant)
  const scopedTemplates = useMemo(() => {
    if (!currentUser || !scopedMasterId) return [];
    const masterVenueIds = new Set(scopedVenues.map(v => v.id));
    if (activeVenueId && activeVenueId !== 'all') {
      return templates.filter(t => t.venueId === activeVenueId && masterVenueIds.has(t.venueId));
    }
    return templates.filter(t => Boolean(t.venueId && masterVenueIds.has(t.venueId)));
  }, [templates, scopedVenues, activeVenueId, currentUser, scopedMasterId]);

  // Mensagens Rápidas do Tenant Ativo (estritamente isoladas por master_id e unidade ativa)
  const scopedQuickMessages = useMemo(() => {
    if (!currentUser) return [];
    const isNetworkUser = Boolean(currentUser.isDev || (currentUser.role === 'master' && !viewingAsCollaborator));
    const myVenueIds = new Set<string>([
      ...(Array.isArray(currentUser.venueIds) ? currentUser.venueIds : []),
      ...(((currentUser as any).venueId && (currentUser as any).venueId !== 'all') ? [(currentUser as any).venueId as string] : []),
    ]);
    return quickMessages.filter(qm => {
      if (!qm.masterId || (scopedMasterId && qm.masterId !== scopedMasterId)) return false;
      if (activeVenueId && activeVenueId !== 'all' && qm.venueId && qm.venueId !== activeVenueId) return false;
      // Mensagem de uma unidade só aparece para quem tem acesso a ela (inclusive na visão "todas as unidades")
      if (!isNetworkUser && qm.venueId && !myVenueIds.has(qm.venueId)) return false;
      if (qm.visibility === 'private' && qm.ownerId !== currentUser.id) return false; // privada: só quem criou
      return true;
    });
  }, [quickMessages, scopedMasterId, activeVenueId, currentUser, viewingAsCollaborator]);

  // Catálogo de Benefícios do Tenant Ativo
  const scopedBenefitsCatalog = useMemo(() => {
    if (!currentUser || !scopedMasterId) return [];
    const masterVenueIds = new Set(scopedVenues.map(v => v.id));
    if (activeVenueId && activeVenueId !== 'all') {
      return benefitsCatalog.filter(b => b.venueId === activeVenueId && masterVenueIds.has(b.venueId));
    }
    return benefitsCatalog.filter(b => Boolean(b.venueId && masterVenueIds.has(b.venueId)));
  }, [benefitsCatalog, scopedVenues, activeVenueId, currentUser, scopedMasterId]);

  // Catálogo VIP do Tenant Ativo
  const scopedVipCatalog = useMemo(() => {
    if (!currentUser || !scopedMasterId) return [];
    const masterVenueIds = new Set(scopedVenues.map(v => v.id));
    if (activeVenueId && activeVenueId !== 'all') {
      return vipCatalog.filter(v => v.venueId === activeVenueId && masterVenueIds.has(v.venueId));
    }
    return vipCatalog.filter(v => Boolean(v.venueId && masterVenueIds.has(v.venueId)));
  }, [vipCatalog, scopedVenues, activeVenueId, currentUser, scopedMasterId]);

  // Tarefas do Tenant Ativo (Estritamente isoladas por casas do tenant e master)
  const tasksOf = useCallback((activeVenueId: string | null) => {
    if (!currentUser || !scopedMasterId) return [];
    const masterVenueIds = new Set(scopedVenues.map(v => v.id));
    return tasks.filter(t => {
      // 0. Tarefa de outro setor nao aparece (ex.: ajuste de contrato do pos-venda nao chega ao comercial)
      if (!canSeeTask(currentUser, t)) return false;
      // 1. Se uma casa específica estiver selecionada no filtro global
      if (activeVenueId && activeVenueId !== 'all' && activeVenueId !== 'multi') {
        if (!masterVenueIds.has(activeVenueId)) return false;
        if (t.venueId) return t.venueId === activeVenueId;
        if (t.leadId) {
          const l = leads.find(lead => lead.id === t.leadId);
          return l?.venueId === activeVenueId;
        }
        if (t.clientId) {
          const c = clients.find(cli => cli.id === t.clientId);
          return c?.venueId === activeVenueId;
        }
        // Tarefas sem casa vinculada mas pertencentes ao master ativo
        return t.masterId === scopedMasterId || t.createdById === currentUser.id;
      }
      // 2. Se estiver em 'all' ou 'multi', deve pertencer às casas do tenant
      if (t.venueId) return masterVenueIds.has(t.venueId);
      if (t.leadId) {
        const l = leads.find(lead => lead.id === t.leadId);
        return l && (l.masterId === scopedMasterId || (l.venueId && masterVenueIds.has(l.venueId)));
      }
      if (t.clientId) {
        const c = clients.find(cli => cli.id === t.clientId);
        return c && ((c as any).masterId === scopedMasterId || (c.venueId && masterVenueIds.has(c.venueId)));
      }
      return t.masterId === scopedMasterId || t.createdById === currentUser.id;
    });
  }, [tasks, scopedVenues, scopedMasterId, leads, clients, currentUser]);
  const scopedTasks = useMemo(() => tasksOf(activeVenueId), [tasksOf, activeVenueId]);

  // Agendamentos / Visitas do Tenant Ativo (Vazamento zero: nunca expõe agendamentos órfãos a terceiros)
  const appointmentsOf = useCallback((activeVenueId: string | null) => {
    if (!currentUser || !scopedMasterId) return [];
    const masterVenueIds = new Set(scopedVenues.map(v => v.id));
    return appointments.filter(a => {
      if (activeVenueId && activeVenueId !== 'all' && activeVenueId !== 'multi') {
        if (!masterVenueIds.has(activeVenueId)) return false;
        return a.venueId === activeVenueId;
      }
      if (a.venueId) return masterVenueIds.has(a.venueId);
      if (a.leadId) {
        const l = leads.find(lead => lead.id === a.leadId);
        return Boolean(l && (l.masterId === scopedMasterId || (l.venueId && masterVenueIds.has(l.venueId))));
      }
      return (a as any).masterId === scopedMasterId;
    });
  }, [appointments, scopedVenues, scopedMasterId, leads, currentUser]);
  const scopedAppointments = useMemo(() => appointmentsOf(activeVenueId), [appointmentsOf, activeVenueId]);

  // Dashboard: todos os negócios a que a pessoa tem acesso (Master e permissões valem; só o seletor do topo não)
  const acrossVenues = useMemo(() => ({
    dashboardLeads: leads.filter(l => leadScope(l, false, true)),
    funnels: funnelsOf(null),
    clients: clientsOf(null),
    tasks: tasksOf(null),
    appointments: appointmentsOf(null),
  }), [leads, leadScope, funnelsOf, clientsOf, tasksOf, appointmentsOf]);

  // Agenda de Eventos da Negócio (Vazamento zero: isolamento estrito por master_id e unidades vinculadas)
  const scopedVenueEvents = useMemo(() => {
    if (!currentUser || !scopedMasterId) return [];
    const masterVenueIds = new Set(scopedVenues.map(v => v.id));
    return venueEvents.filter(ev => {
      if (ev.masterId && ev.masterId !== scopedMasterId) return false;
      if (activeVenueId && activeVenueId !== 'all' && activeVenueId !== 'multi') {
        if (!masterVenueIds.has(activeVenueId)) return false;
        return ev.venueId === activeVenueId;
      }
      if (ev.venueId) return masterVenueIds.has(ev.venueId);
      return ev.masterId === scopedMasterId;
    });
  }, [venueEvents, scopedVenues, scopedMasterId, activeVenueId, currentUser]);

  // ── Developer Exclusive Methods ─────────────────────────────────────────────
  const addMasterAccount = (name: string, email: string): string => {
    const id = generateUuid();
    const cleanEmail = email.trim().toLowerCase();
    const newMaster: Collaborator = {
      id,
      name,
      email: cleanEmail,
      role: 'master',
      venueId: 'all',
      venueIds: [],
      active: true,
      isFirstAccess: true,
      createdAt: new Date().toISOString().split('T')[0],
    };

    setCollaborators(prev => [newMaster, ...prev]);
    collaboratorService.upsert(newMaster);
    return id;
  };

  const toggleMasterAccountStatus = (masterId: string, active: boolean) => {
    // 1. Atualiza no estado local o Master e aplica desativação/ativação em cascata para seus colaboradores
    setCollaborators(prev => prev.map(c => {
      if (c.id === masterId) {
        return { ...c, active };
      }
      if (c.masterId === masterId) {
        return { ...c, active };
      }
      return c;
    }));

    // 2. Persiste no Supabase (o trigger PostgreSQL trg_cascade_master_deactivation também reforça no banco)
    if (isSupabaseConfigured) {
      Promise.resolve(supabase.from('collaborators').update({ active }).eq('id', masterId))
        .catch((err: any) => console.warn('Erro ao atualizar status do master:', err));
      Promise.resolve(supabase.from('collaborators').update({ active }).eq('master_id', masterId))
        .catch((err: any) => console.warn('Erro ao atualizar status dos subordinados:', err));
    }
  };

  // ── Collaborators CRUD ──────────────────────────────────────────────────────

  const sendCollaboratorInvite = async (
    email: string,
    name?: string,
    role?: string,
    extra?: {
      masterId?: string;
      venueId?: string;
      venueIds?: string[];
      sectors?: string[];
      department?: string;
      permissions?: string[];
    }
  ): Promise<InviteResult> => {
    const origin = typeof window !== 'undefined' ? window.location.origin : '';
    const cleanEmail = email.trim().toLowerCase();
    const finalRedirectTo = `${origin}/?admin=true&type=recovery`;

    try {
      const { data: inviteSession } = await supabase.auth.getSession();
      const inviteToken = inviteSession?.session?.access_token;
      const response = await fetch('/api/invite-collaborator', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(inviteToken ? { Authorization: `Bearer ${inviteToken}` } : {}),
        },
        body: JSON.stringify({
          email: cleanEmail,
          name,
          role,
          masterId: extra?.masterId || scopedMasterId || currentUser?.id,
          venueId: extra?.venueId,
          venueIds: extra?.venueIds,
          sectors: extra?.sectors,
          department: extra?.department,
          permissions: extra?.permissions,
          invitedByName: currentUser?.name || 'Administração F5 System',
          redirectTo: finalRedirectTo,
          captchaToken: await getCaptchaToken('password_reset'),
        }),
      });

      const data = await response.json().catch(() => null);
      if (response.ok && data?.success) {
        return { success: true, message: data.message || 'Convite enviado.', collabId: data.collabId || undefined, pendingInvite: Boolean(data.pendingInvite), isNewPerson: Boolean(data.isNewPerson) };
      }
      return { success: false, message: data?.error || 'Não foi possível enviar o convite.' };
    } catch (err) {
      console.warn('[Auth] /api/invite-collaborator indisponível:', err);
      return { success: false, message: 'Não foi possível enviar o convite. Tente de novo.' };
    }
  };

  const inviteCollaborator = async (data: InviteData): Promise<InviteResult> => {
    const name = data.email.split('@')[0];
    // demonstração (sem banco): a pessoa entra direto na lista, só na memória
    if (!isSupabaseConfigured) {
      const collabId = addCollaborator({ ...data, name, isFirstAccess: true });
      return { success: true, message: 'Convite registrado.', collabId, isNewPerson: true };
    }
    const result = await sendCollaboratorInvite(data.email, undefined, data.role, {
      masterId: scopedMasterId || currentUser?.id,
      venueId: data.venueId,
      venueIds: data.venueIds,
      sectors: data.sectors,
      department: data.department,
      permissions: buildPermissions(data),
    });
    if (result.success && result.collabId && !result.pendingInvite) {
      const { data: row } = await supabase.from('collaborators').select('*').eq('id', result.collabId).maybeSingle();
      if (row) setCollaborators(prev => [mapCollaboratorRow(row), ...prev.filter(c => c.id !== row.id)]);
    }
    return result;
  };

  const addCollaborator = (data: Omit<Collaborator, 'id' | 'createdAt'>): string => {
    // RBAC: Gerentes (admin/gerencia) não podem criar outros gerentes, masters ou devs
    const isManager = currentUser?.role === 'admin' || currentUser?.role === 'gerencia';
    if (isManager) {
      if (['admin', 'gerencia', 'master', 'dev'].includes(data.role)) {
        toast.warning('Acesso Negado: Gerentes não possuem permissão para cadastrar outros gerentes ou administradores.');
        throw new Error('Acesso Negado: Gerentes não podem criar outros gerentes.');
      }
    }

    const id = generateUuid();
    const targetVenue = venuesRef.current.find(v => v.id === data.venueId || (data.venueIds && data.venueIds.includes(v.id)));
    const resolvedMasterId = (data.masterId ||
      (currentUser?.role === 'master' ? currentUser.id : currentUser?.masterId) ||
      targetVenue?.masterId ||
      scopedMasterId) || undefined;
    const tenantVenueIds = venuesRef.current
      .filter(v => !resolvedMasterId || v.masterId === resolvedMasterId)
      .map(v => v.id);
    const resolvedVenueIds = (Array.isArray(data.venueIds) && data.venueIds.length > 0)
      ? data.venueIds
      : (data.venueId && data.venueId !== 'all' ? [data.venueId] : tenantVenueIds);
    const newCollab: Collaborator = {
      ...data,
      id,
      masterId: resolvedMasterId,
      venueIds: resolvedVenueIds,
      createdAt: new Date().toISOString().split('T')[0],
      isFirstAccess: data.isFirstAccess !== undefined ? data.isFirstAccess : true,
    };
    setCollaborators(prev => {
      const updated = [newCollab, ...prev];
      safeLocalStorageSet(STORAGE_KEY_COLLABORATORS, JSON.stringify(updated));
      return updated;
    });

    collaboratorService.upsert(newCollab);

    return id;
  };

  const [systemAlert, setSystemAlert] = useState<{
    isOpen: boolean;
    title: string;
    message: string;
    type: 'error' | 'warning' | 'info' | 'success';
  }>({
    isOpen: false,
    title: '',
    message: '',
    type: 'error',
  });

  const showSystemAlert = (message: string, title?: string, type: 'error' | 'warning' | 'info' | 'success' = 'error') => {
    setSystemAlert({
      isOpen: true,
      title: title || (type === 'error' ? 'Atenção' : (type === 'warning' ? 'Aviso' : (type === 'success' ? 'Sucesso' : 'Informação'))),
      message,
      type,
    });
  };

  const activateCollabFirstAccess = async (collabIdOrEmail: string, newPassword: string, fallbackEmail?: string, invite?: { exp: number; sig: string }): Promise<{ success: boolean; message?: string }> => {
    try {
      const cleanTarget = (collabIdOrEmail || '').trim().toLowerCase();
      const cleanFallback = (fallbackEmail || '').trim().toLowerCase();
      const cleanPassword = (newPassword || '').trim();

      if (!cleanPassword || cleanPassword.length < 6) {
        return { success: false, message: 'A senha deve conter no mínimo 6 caracteres.' };
      }

      if (!cleanTarget && !cleanFallback) {
        return { success: false, message: 'Identificador ou e-mail do colaborador não fornecido.' };
      }

      // 1. Tenta acionar a API de ativação com Service Role (Vercel ou Dev Server)
      try {
        const { data: firstAccessSession } = await supabase.auth.getSession();
        const firstAccessToken = firstAccessSession?.session?.access_token;
        const resp = await fetch('/api/activate-collaborator', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            ...(firstAccessToken ? { Authorization: `Bearer ${firstAccessToken}` } : {}),
          },
          body: JSON.stringify({
            email: cleanFallback || (cleanTarget.includes('@') ? cleanTarget : ''),
            collabId: !cleanTarget.includes('@') ? cleanTarget : '',
            password: cleanPassword,
            invite,
            turnstileToken: await getCaptchaToken('first_access'),
          }),
        });

        // Recusa do servidor é final: não tenta gravar pelo navegador
        if (resp.status === 400 || resp.status === 403) {
          const refused = await resp.json().catch(() => null);
          return { success: false, message: refused?.error || 'Não foi possível ativar o acesso.' };
        }

        if (resp.ok) {
          const json = await resp.json();
          if (json.success) {
            const effEmail = (json.email || cleanFallback || cleanTarget).trim().toLowerCase();

            // Autentica a sessão client-side no Supabase Auth
            if (isSupabaseConfigured) {
              try {
                await supabase.auth.signInWithPassword({
                  email: effEmail,
                  password: cleanPassword,
                  options: { captchaToken: await getCaptchaToken('login') },
                });
              } catch (signInErr) {
                console.warn('[FirstAccess] Sessão client auth:', signInErr);
              }
            }

            // Recarrega colaboradores do banco
            const freshList = await collaboratorService.getAll();
            setCollaborators(freshList);
            safeLocalStorageSet(STORAGE_KEY_COLLABORATORS, JSON.stringify(freshList));

            const activated = freshList.find(c =>
              c.id === json.collabId ||
              c.email.toLowerCase().trim() === effEmail
            );

            if (activated) {
              const userPayload: AdminUser = {
                id: activated.id,
                name: activated.name,
                email: activated.email,
                role: activated.role,
                venueIds: activated.venueIds || (activated.venueId && activated.venueId !== 'all' ? [activated.venueId] : []),
                avatarUrl: activated.avatarUrl,
                isDev: activated.isDev,
                masterId: activated.masterId,
                theme: activated.theme || 'light',
              };

              setCurrentUser(userPayload);
              safeLocalStorageSet(STORAGE_KEY_USER, JSON.stringify(userPayload));
              safeLocalStorageSet('f5_current_user', JSON.stringify(userPayload));
              safeLocalStorageSet('f5_active_role', userPayload.role);
              if (userPayload.masterId) {
                safeLocalStorageSet('f5_scoped_master_id', userPayload.masterId);
              }
            }

            return { success: true };
          } else if (json.error) {
            console.warn('[FirstAccess] API retornou erro:', json.error);
          }
        }
      } catch (apiErr) {
        console.warn('[FirstAccess] Falha na chamada da API /api/activate-collaborator, acionando fallback direto:', apiErr);
      }

      // 2. Fallback direto (Client-Side)
      let target = collaborators.find(c =>
        c.id === collabIdOrEmail ||
        c.email.toLowerCase().trim() === cleanTarget ||
        (cleanFallback && c.email.toLowerCase().trim() === cleanFallback)
      );

      if (!target && isSupabaseConfigured) {
        const freshList = await collaboratorService.getAll();
        target = freshList.find(c =>
          c.id === collabIdOrEmail ||
          c.email.toLowerCase().trim() === cleanTarget ||
          (cleanFallback && c.email.toLowerCase().trim() === cleanFallback)
        );
      }

      if (!target) {
        return { success: false, message: 'Colaborador não encontrado na base de dados. Verifique a digitação do e-mail ou contate a gerência.' };
      }

      if (target.active === false) {
        return { success: false, message: 'Esta conta de colaborador foi suspensa ou desativada pela gerência.' };
      }

      const updatedPayload: Partial<Collaborator> = {
        password: cleanPassword,
        isFirstAccess: false,
        active: true,
        activatedAt: new Date().toISOString(),
        lastLoginAt: new Date().toISOString(),
      };

      if (isSupabaseConfigured) {
        await collaboratorService.upsert({
          id: target.id,
          email: target.email,
          ...updatedPayload,
        });

        try {
          const { error: signUpErr } = await supabase.auth.signUp({
            email: target.email.toLowerCase().trim(),
            password: cleanPassword,
            options: {
              captchaToken: await getCaptchaToken('login'),
              data: {
                name: target.name,
                role: target.role,
                master_id: target.masterId,
              }
            }
          });
          if (signUpErr) {
            await supabase.auth.signInWithPassword({
              email: target.email.toLowerCase().trim(),
              password: cleanPassword,
              options: { captchaToken: await getCaptchaToken('login') },
            });
          }
        } catch (authErr) {
          console.warn('[FirstAccess] Aviso na sincronização do Supabase Auth:', authErr);
        }
      }

      const fullUpdatedCollab: Collaborator = {
        ...target,
        ...updatedPayload,
      };

      setCollaborators(prev => {
        const next = prev.map(c => c.id === target!.id ? fullUpdatedCollab : c);
        safeLocalStorageSet(STORAGE_KEY_COLLABORATORS, JSON.stringify(next));
        return next;
      });

      const userPayload: AdminUser = {
        id: fullUpdatedCollab.id,
        name: fullUpdatedCollab.name,
        email: fullUpdatedCollab.email,
        role: fullUpdatedCollab.role,
        venueIds: fullUpdatedCollab.venueIds || (fullUpdatedCollab.venueId && fullUpdatedCollab.venueId !== 'all' ? [fullUpdatedCollab.venueId] : []),
        avatarUrl: fullUpdatedCollab.avatarUrl,
        isDev: fullUpdatedCollab.isDev,
        masterId: fullUpdatedCollab.masterId,
        theme: fullUpdatedCollab.theme || 'light',
      };

      setCurrentUser(userPayload);
      safeLocalStorageSet(STORAGE_KEY_USER, JSON.stringify(userPayload));
      safeLocalStorageSet('f5_current_user', JSON.stringify(userPayload));
      safeLocalStorageSet('f5_active_role', userPayload.role);
      if (userPayload.masterId) {
        safeLocalStorageSet('f5_scoped_master_id', userPayload.masterId);
      }

      return { success: true };
    } catch (err: any) {
      console.error('[FirstAccess] Erro ao ativar primeiro acesso:', err);
      return { success: false, message: err.message || 'Erro ao registrar a senha de acesso.' };
    }
  };

  const updateCollaborator = (id: string, data: Partial<Collaborator>) => {
    // Trava de tenant: apenas colaboradores do próprio tenant podem ser editados
    const targetCollab = scopedCollaborators.find(c => c.id === id) || (currentUser?.id === id ? (currentUser as any) : null);
    if (!targetCollab) {
      toast.warning('Acesso Negado: O colaborador selecionado não pertence à sua rede.');
      return;
    }

    // RBAC: Gerentes não podem editar o próprio cargo/permissões na lista nem perfis de outros gerentes/superiores
    const isManager = currentUser?.role === 'admin' || currentUser?.role === 'gerencia';
    if (isManager) {
      if (id === currentUser?.id) {
        const isChangingPrivileges = data.role !== undefined || data.active !== undefined || (data as any).permissions !== undefined;
        if (isChangingPrivileges) {
          toast.warning('Acesso Negado: Gerentes não podem alterar seu próprio cargo ou permissões na equipe.');
          return;
        }
      } else {
        if (['master', 'admin', 'gerencia', 'dev'].includes(targetCollab.role)) {
          toast.warning('Acesso Negado: Gerentes não podem editar outros gerentes ou superiores.');
          return;
        }
      }
      if (data.role && ['master', 'admin', 'gerencia', 'dev'].includes(data.role)) {
        toast.warning('Acesso Negado: Gerentes não podem promover colaboradores para cargos de gerência.');
        return;
      }
    }

    setCollaborators(prev => {
      const updated = prev.map(c => c.id === id ? { ...c, ...data } : c);
      safeLocalStorageSet(STORAGE_KEY_COLLABORATORS, JSON.stringify(updated));
      return updated;
    });
    collaboratorService.upsert({ id, ...data });
    if (currentUser?.id === id || (currentUser?.role === 'master' && id.includes('master'))) {
      setCurrentUser(prev => {
        if (!prev) return null;
        const updated = { ...prev, ...data };
        safeLocalStorageSet(STORAGE_KEY_USER, JSON.stringify(updated));
        return updated;
      });
    }
  };

  const deleteCollaborator = (id: string, reassignToId?: string | null, opts?: { roulette?: boolean }) => {
    // Trava de tenant: apenas colaboradores do próprio tenant podem ser excluídos
    const targetCollab = scopedCollaborators.find(c => c.id === id);
    if (!targetCollab) {
      toast.warning('Acesso Negado: O colaborador selecionado não pertence à sua rede.');
      return;
    }

    if (reassignToId) {
      const isAssigneeInTenant = scopedCollaborators.some(c => c.id === reassignToId);
      if (!isAssigneeInTenant) {
        toast.warning('Acesso Negado: O colaborador de destino não pertence à sua rede.');
        return;
      }
    }

    deletedCollabIdsRef.current.add(id);
    const targetName = targetCollab?.name;
    const targetCleanEmail = targetCollab?.email?.toLowerCase().trim();
    const newCollabFixed = reassignToId ? scopedCollaborators.find(c => c.id === reassignToId) : null;
    const newCollab = newCollabFixed;

    // Roleta: cada lead do colaborador volta para a roleta do próprio funil/unidade (nunca para quem está saindo).
    // Ponteiro local por funil para não mandar todos para a mesma pessoa; o ponteiro final é salvo no funil.
    const roulettePointer = new Map<string, number>();
    const rouletteFor = (lead: Lead): Collaborator | null => {
      if (!opts?.roulette) return null;
      const funnel = funnels.find(f => f.id === lead.funnelId);
      if (!funnel || funnel.isPostSale) return null;
      const venueCfg = lead.venueId ? funnel.venueDistributionConfig?.[lead.venueId] : undefined;
      let ids: string[] = [];
      if (venueCfg?.distributionMode === 'round_robin' && venueCfg.assignedSdrIds?.length) ids = venueCfg.assignedSdrIds;
      else if (venueCfg?.distributionMode === 'manual') ids = [];
      else if (funnel.distributionMode === 'round_robin' && funnel.assignedSdrIds?.length) ids = funnel.assignedSdrIds;
      const eligible = availableNow(ids.map(cid => scopedCollaborators.find(c => c.id === cid && c.active !== false && c.id !== id)).filter((c): c is Collaborator => Boolean(c)));
      if (eligible.length === 0) return null;
      const idx = roulettePointer.has(funnel.id) ? roulettePointer.get(funnel.id)! : (funnel.roundRobinNextIndex || 0);
      roulettePointer.set(funnel.id, (idx + 1) % eligible.length);
      return eligible[idx % eligible.length];
    };

    // 1. PRESERVAÇÃO COMERCIAL: Reatribui ou desvincula LEADS
    setLeads(prev => {
      const updated = prev.map(lead => {
        let changed = false;
        const rouletteCollab = (lead.sdrId === id || lead.closerId === id) ? rouletteFor(lead) : null;
        const newCollab = rouletteCollab || newCollabFixed;
        let sdrId = lead.sdrId;
        let sdrName = lead.sdrName;
        let closerId = lead.closerId;
        let closerName = lead.closerName;
        let assignedTo = lead.assignedTo;

        const matchesTarget = (val?: string) => Boolean(val && (val === id || (targetName && val.toLowerCase() === targetName.toLowerCase())));

        if (matchesTarget(lead.sdrId) || matchesTarget(lead.sdrName)) {
          changed = true;
          if (newCollab) {
            sdrId = newCollab.id;
            sdrName = newCollab.name;
          } else {
            sdrId = undefined;
            sdrName = undefined;
          }
        }

        if (matchesTarget(lead.closerId) || matchesTarget(lead.closerName)) {
          changed = true;
          if (newCollab) {
            closerId = newCollab.id;
            closerName = newCollab.name;
          } else {
            closerId = undefined;
            closerName = undefined;
          }
        }

        if (matchesTarget(lead.assignedTo)) {
          changed = true;
          assignedTo = newCollab ? newCollab.name : 'Sem responsável';
        }

        const moveCommitment = (cm?: Lead['visitCommitment']) => {
          if (!cm) return cm;
          const owner = cm.responsibleId || cm.responsibleCollaboratorId;
          if (owner !== id) return cm;
          changed = true;
          return { ...cm, responsibleId: newCollab?.id, responsibleCollaboratorId: newCollab?.id, responsibleName: newCollab?.name };
        };
        const visitCommitment = moveCommitment(lead.visitCommitment);
        const tastingCommitment = moveCommitment(lead.tastingCommitment);

        if (changed) {
          const updatedLead = {
            ...lead,
            sdrId,
            sdrName,
            closerId,
            closerName,
            assignedTo,
            visitCommitment,
            tastingCommitment,
          };
          leadService.upsert(updatedLead).catch((e: any) => console.warn('Falha ao persistir lead reatribuído no Supabase:', e));
          if (rouletteCollab) {
            leadService.addActivity(lead.id, {
              leadId: lead.id, timestamp: new Date().toISOString(), type: 'status_change', title: 'Distribuição Automática',
              text: `Lead devolvido à Roleta Comercial do funil e distribuído para ${rouletteCollab.name} (${targetName || 'colaborador'} saiu da equipe).`,
              authorName: 'Robô F5 Automações', authorId: 'system_bot', authorAvatarUrl: '/logo_f5.png',
            } as Omit<LeadActivity, 'id'>).catch(() => { });
          }
          return updatedLead;
        }

        return lead;
      });

      persistLeadsSoon(updated);
      return updated;
    });

    // ponteiro da roleta de cada funil usado
    if (roulettePointer.size > 0) {
      setFunnels(prev => prev.map(f => (roulettePointer.has(f.id) ? { ...f, roundRobinNextIndex: roulettePointer.get(f.id)! } : f)));
      roulettePointer.forEach((idx, fid) => { funnelService.upsert({ id: fid, roundRobinNextIndex: idx }).catch(() => { }); });
    }

    // 2. TAREFAS:
    // - Remove apenas tarefas particulares sem lead nem debutante associados criadas exclusivamente pelo colaborador
    // - Tarefas vinculadas a leads ou compartilhadas são transferidas para o novo colaborador ou desvinculadas
    setTasks(prev => {
      const remaining: AdminTask[] = [];

      for (const task of prev) {
        const isParticularTask = (task.createdById === id || (targetName && task.createdByName === targetName))
          && !task.leadId
          && !task.debutanteId
          && (!task.assignedToIds || task.assignedToIds.length <= 1);

        if (isParticularTask) {
          taskService.delete(task.id).catch((e: any) => console.warn('Erro ao deletar tarefa particular:', e));
          continue;
        }

        let assignedToIds = task.assignedToIds || [];
        if (assignedToIds.includes(id)) {
          if (newCollab) {
            assignedToIds = assignedToIds.map(aId => (aId === id ? newCollab.id : aId));
          } else {
            assignedToIds = assignedToIds.filter(aId => aId !== id);
          }
          const updatedTask = { ...task, assignedToIds };
          taskService.upsert(updatedTask).catch((e: any) => console.warn('Erro ao atualizar tarefa transferida:', e));
          remaining.push(updatedTask);
        } else {
          remaining.push(task);
        }
      }

      safeLocalStorageSet(STORAGE_KEY_TASKS, JSON.stringify(remaining));
      return remaining;
    });

    // 2b. POS-VENDA: contratos administrados e vendas adicionais (uma gravacao por contrato afetado)
    setClients(prev => {
      let touched = false;
      const updated = prev.map(c => {
        const managed = c.assignedSuccessManagerId === id;
        const hasUpsell = (c.upsellSales || []).some(u => u.responsibleId === id);
        if (!managed && !hasUpsell) return c;
        touched = true;
        const next: Client = {
          ...c,
          ...(managed ? { assignedSuccessManagerId: newCollab?.id, assignedSuccessManagerName: newCollab?.name } : {}),
          ...(hasUpsell ? { upsellSales: (c.upsellSales || []).map(u => (u.responsibleId === id ? { ...u, responsibleId: newCollab?.id, responsibleName: newCollab?.name } : u)) } : {}),
        };
        clientService.upsert(next).catch((e: any) => console.warn('Falha ao persistir contrato reatribuido:', e));
        return next;
      });
      return touched ? updated : prev;
    });

    // 2c. COMPROMISSOS (calendario unificado)
    appointments.filter(a => a.responsibleCollaboratorId === id).forEach(a => {
      void updateAppointment(a.id, { responsibleCollaboratorId: (newCollab?.id ?? null) as any, responsibleName: newCollab?.name ?? '' });
    });

    // 3. Remove colaborador da lista e do banco de dados
    setCollaborators(prev => {
      const updated = prev.filter(c => c.id !== id && (targetCleanEmail ? c.email.toLowerCase().trim() !== targetCleanEmail : true));
      safeLocalStorageSet(STORAGE_KEY_COLLABORATORS, JSON.stringify(updated));
      return updated;
    });

    collaboratorService.delete(id);
  };

  // ── Venue Methods ───────────────────────────────────────────────────────────

  const addVenue = (venueData: Omit<Venue, 'id' | 'createdAt'>): string => {
    const id = generateUuid();
    const newVenue: Venue = {
      ...venueData,
      bannerImageUrl: venueData.bannerImageUrl || venueData.ballroomImageUrl || '',
      ballroomImageUrl: venueData.ballroomImageUrl || '',
      id,
      masterId: venueData.masterId || scopedMasterId || currentUser?.id,
      leadDistributionMode: 'queue',
      leadDistributionSdrIds: [],
      roundRobinNextIndex: 0,
      createdAt: new Date().toISOString().split('T')[0],
    };

    setVenues(prev => {
      const updated = [...prev, newVenue];
      safeLocalStorageSet(STORAGE_KEY_VENUES, JSON.stringify(updated));
      return updated;
    });

    // 1. Funil Comercial:
    // Contas possuem 1 funil comercial padrão criado no onboarding.
    // 1. Funil Padrão: Se a conta não tem funil, cria o "Funil de Atendimento" desatrelado de unidade fixa
    let targetFunnelId = '';
    let newlyCreatedFunnel: CommercialFunnel | null = null;

    if (funnels.length === 0) {
      const defaultFunnelId = generateUuid();
      newlyCreatedFunnel = {
        id: defaultFunnelId,
        name: 'Funil de Atendimento',
        category: 'Vendas & Atendimento',
        description: 'Funil padrão de captação, atendimento e conversão de leads.',
        venueId: 'all',
        sharedVenueIds: [],
        allowedCollaboratorIds: [],
        badge: 'Atendimento',
        badgeColor: '#D4AF37',
        icon: 'target',
        stagesCount: bySegment(5, 6),
        stages: [
          { id: 'new_lead', name: bySegment('Novo Lead', 'Novo'), color: '#3B82F6', isFixed: true, order: 0 },
          { id: 'qualificacao', name: bySegment('Qualificação / Primeiro Contato', 'Em contato'), color: '#F59E0B', isFixed: false, order: 1 },
          { id: 'visita_agendada', name: bySegment('Visita / Degustação Agendada', 'Reunião agendada'), color: '#8B5CF6', isFixed: false, order: 2 },
          ...(isServices() ? [{ id: 'proposta', name: 'Proposta', color: '#F97316', isFixed: false, order: 3 }] : []),
          { id: 'deal_closed', name: bySegment('Venda Fechada (Ganho)', 'Ganho'), color: '#10B981', isFixed: true, isWon: true, order: bySegment(3, 4) },
          { id: 'lost', name: bySegment('Perdido / Não Realizado', 'Perdido'), color: '#EF4444', isFixed: true, isLoss: true, order: bySegment(4, 5) },
        ],
        ...(isServices() ? { customFields: serviceCustomFields() } : {}),
        isPrimary: true,
        isDemo: false,
        createdAt: newVenue.createdAt,
      };

      setFunnels(prev => {
        const updated = [...prev, newlyCreatedFunnel!];
        safeLocalStorageSet(STORAGE_KEY_FUNNELS, JSON.stringify(updated));
        return updated;
      });
      targetFunnelId = defaultFunnelId;
    } else {
      // Sempre vincula ao funil principal (Funil de Atendimento ou primário) sem deixar pendência
      const primaryFunnel = funnels.find(f => f.isPrimary) || funnels[0];
      targetFunnelId = primaryFunnel.id;
    }

    // 2. Criar automaticamente a Origem Nativa de Indicação para esta unidade
    const defaultReferralSource: Source = {
      id: generateUuid(),
      venueId: id,
      name: `Indicações • ${newVenue.name}`,
      type: 'referral',
      funnelId: targetFunnelId,
      status: 'active',
      configuration: {
        systemManaged: true,
      },
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };

    // Conexão fixa do Financeiro desligada: o Financeiro ainda não está pronto

    setSources(prev => {
      const updated = [...prev, defaultReferralSource];
      safeLocalStorageSet(STORAGE_KEY_SOURCES, JSON.stringify(updated));
      return updated;
    });

    // 3. MQL: Zero mock questions! O ICP inicia 100% em branco para o usuário configurar.

    // Async sync with Supabase (garantindo sequência referencial estrita)
    (async () => {
      try {
        const saved = await venueService.upsert(newVenue);
        if (!saved && isSupabaseConfigured) {
          // Recusada pelo banco (ex.: limite de unidades do plano): não pode continuar na tela como se existisse
          setVenues(prev => {
            const updated = prev.filter(v => v.id !== id);
            safeLocalStorageSet(STORAGE_KEY_VENUES, JSON.stringify(updated));
            return updated;
          });
          setSources(prev => {
            const updated = prev.filter(x => x.venueId !== id);
            safeLocalStorageSet(STORAGE_KEY_SOURCES, JSON.stringify(updated));
            return updated;
          });
          if (newlyCreatedFunnel) {
            const refused = newlyCreatedFunnel.id;
            setFunnels(prev => {
              const updated = prev.filter(x => x.id !== refused);
              safeLocalStorageSet(STORAGE_KEY_FUNNELS, JSON.stringify(updated));
              return updated;
            });
          }
          return;
        }
        if (newlyCreatedFunnel) {
          await funnelService.upsert(newlyCreatedFunnel);
        }
        await sourceService.upsert(defaultReferralSource);
      } catch (err) {
        console.error('Falha ao sincronizar nova casa, funil e origem com Supabase:', err);
      }
    })();

    return id;
  };

  // MQL Questions Management
  const addMqlQuestion = (data: Omit<MqlQuestion, 'id'>): string => {
    const id = generateUuid();
    const newQuestion: MqlQuestion = {
      ...data,
      id,
      order: data.order ?? mqlQuestions.filter(q => q.venueId === data.venueId).length,
    };
    setMqlQuestions(prev => {
      const updated = [...prev, newQuestion];
      safeLocalStorageSet(STORAGE_KEY_MQL_QUESTIONS, JSON.stringify(updated));
      return updated;
    });
    mqlService.upsert(newQuestion);
    return id;
  };

  const updateMqlQuestion = (id: string, data: Partial<MqlQuestion>) => {
    setMqlQuestions(prev => {
      const updated = prev.map(q => {
        if (q.id === id) {
          const merged = { ...q, ...data };
          mqlService.upsert(merged);
          return merged;
        }
        return q;
      });
      safeLocalStorageSet(STORAGE_KEY_MQL_QUESTIONS, JSON.stringify(updated));
      return updated;
    });
  };

  const deleteMqlQuestion = (id: string) => {
    setMqlQuestions(prev => {
      const updated = prev.filter(q => q.id !== id);
      safeLocalStorageSet(STORAGE_KEY_MQL_QUESTIONS, JSON.stringify(updated));
      return updated;
    });
    mqlService.delete(id);
  };

  const saveLeadMqlAnswers = (leadId: string, answers: Record<string, string>, score: number, level: LeadMqlLevel, snapshot?: MqlSnapshot) => {
    updateLeadData(leadId, {
      mqlAnswers: answers,
      mqlScore: score,
      mqlLevel: level,
      ...(snapshot ? { mqlSnapshot: snapshot } : {}),
    });
  };

  const resetVenueLeadsMql = (venueId: string) => {
    setLeads(prev => {
      const updated = prev.map(lead => {
        if (lead.venueId === venueId) {
          const resetLead: Lead = {
            ...lead,
            mqlAnswers: {},
            mqlScore: 0,
            mqlLevel: undefined,
            updatedAt: new Date().toISOString().split('T')[0],
          };
          if (isSupabaseConfigured) {
            leadService.upsert({
              id: lead.id,
              mqlAnswers: {},
              mqlScore: 0,
              mqlLevel: null as any,
            }).catch(err => console.error('Erro ao resetar MQL do lead:', err));
          }
          return resetLead;
        }
        return lead;
      });
      persistLeadsSoon(updated);
      return updated;
    });
  };

  const updateVenue = async (id: string, venueData: Partial<Venue>) => {
    const venue = scopedVenues.find(v => v.id === id);
    if (!venue) {
      toast.warning('Acesso Negado: Este negócio não pertence à sua rede.');
      return;
    }

    setVenues(prev => {
      const updated = prev.map(v => v.id === id ? { ...v, ...venueData } : v);
      safeLocalStorageSet(STORAGE_KEY_VENUES, JSON.stringify(updated));
      return updated;
    });

    // O funil comercial é soberano e independente do nome das casas de festa (não altera nome de funil)
    await venueService.upsert({ id, ...venueData });
  };

  const deleteVenue = async (id: string): Promise<{ success: boolean; message?: string; activeDebutantesCount?: number }> => {
    const venue = scopedVenues.find(v => v.id === id);
    if (!venue) {
      return { success: false, message: 'Acesso Negado: Este negócio não pertence à sua rede ou não foi encontrado.' };
    }

    // REGRA DE SEGURANÇA 1: Não podem existir debutantes com jornadas ativas vinculadas a esta casa
    const activeDebutantesWithJourneys = debutantes.filter(d =>
      d.venueId === id &&
      d.status !== 'inactive' &&
      d.hasJourneyEnabled &&
      (d.journeyCycle?.journeyStatus === 'active' || !d.journeyCycle)
    );

    if (activeDebutantesWithJourneys.length > 0) {
      const count = activeDebutantesWithJourneys.length;
      return {
        success: false,
        activeDebutantesCount: count,
        message: `Esta casa de festas possui ${count} debutante(s) com jornada ativa vinculada. Não é possível excluí-la para proteger as fotos, convites e acessos das famílias.`,
      };
    }

    // PRESERVAÇÃO COMERCIAL: Congelar nome histórico da casa em todos os leads associados a ela
    const venueName = venue.name;
    setLeads(prev => {
      const updated = prev.map(l => {
        if (l.venueId === id) {
          return {
            ...l,
            venueId: '', // Desvincula para não quebrar após a remoção da casa
            venueName: l.venueName || venueName,
            masterId: l.masterId || venue.masterId || currentUser?.id,
          };
        }
        return l;
      });
      persistLeadsSoon(updated);
      return updated;
    });

    // Atualiza os leads no Supabase com o venue_name congelado antes da remoção
    if (isSupabaseConfigured) {
      try {
        await supabase
          .from('leads')
          .update({ venue_name: venueName })
          .eq('venue_id', id);
      } catch (err) {
        console.warn('Erro ao congelar venue_name dos leads no Supabase:', err);
      }
    }

    // Remove a unidade do estado de casas
    setVenues(prev => {
      const updated = prev.filter(v => v.id !== id);
      safeLocalStorageSet(STORAGE_KEY_VENUES, JSON.stringify(updated));
      return updated;
    });

    // Remove funis associados
    setFunnels(prev => {
      const updated = prev.filter(f => f.venueId !== id);
      safeLocalStorageSet(STORAGE_KEY_FUNNELS, JSON.stringify(updated));
      return updated;
    });

    if (activeVenueId === id) {
      setActiveVenueId(null);
    }

    const success = await venueService.delete(id);
    return { success };
  };

  const updateVenueDistribution = (venueId: string, mode: 'queue' | 'round_robin', sdrIds: string[]) => {
    setVenues(prev => prev.map(v => v.id === venueId ? {
      ...v,
      leadDistributionMode: mode,
      leadDistributionSdrIds: sdrIds,
      roundRobinNextIndex: 0,
    } : v));
  };

  // ── Lead Distribution Round Robin ───────────────────────────────────────────

  const distributeLeadRoundRobin = (venueId: string): Collaborator | null => {
    const venue = venues.find(v => v.id === venueId);
    if (!venue || venue.leadDistributionMode !== 'round_robin') return null;

    const activeSdrIds = availableNow((venue.leadDistributionSdrIds || []).map(id => ({ id }))).map(p => p.id);
    if (activeSdrIds.length === 0) return null;

    const currentIndex = venue.roundRobinNextIndex || 0;
    const sdrId = activeSdrIds[currentIndex % activeSdrIds.length];
    const sdr = collaborators.find(c => c.id === sdrId);

    // Advance the queue index
    setVenues(prev => prev.map(v => v.id === venueId ? {
      ...v,
      roundRobinNextIndex: (currentIndex + 1) % activeSdrIds.length,
    } : v));

    return sdr || null;
  };

  // ── Debutante Methods ───────────────────────────────────────────────────────

  const generateSlug = (name: string, date: string): string => {
    const cleanName = name
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[^a-z0-9]/g, '-')
      .replace(/-+/g, '-')
      .replace(/^-|-$/g, '') || 'debutante';
    const year = date ? (date.split('-')[0] || '2027') : '2027';
    const randomHex = Math.random().toString(36).substring(2, 6);
    let baseSlug = `${cleanName}-${year}-${randomHex}`;
    let slug = baseSlug;
    let count = 1;
    while (debutantes.some(d => d.slug === slug)) {
      count++;
      slug = `${cleanName}-${year}-${randomHex}${count}`;
    }
    return slug;
  };

  const addDebutanteAccount = (data: {
    venueId: string;
    name: string;
    partyDate: string;
    phone: string;
    email?: string;
    avatarUrl?: string;
    baseGuestLimit?: number;
    hasJourneyEnabled?: boolean;
    welcomeVideoUrl?: string;
    journeyTemplateId?: string;
  }): DebutanteAccount => {
    const id = generateUuid();
    const slug = generateSlug(data.name, data.partyDate);
    const partyTime = new Date(data.partyDate).getTime();
    const nowTime = new Date().getTime();
    const daysLeft = Math.max(0, Math.ceil((partyTime - nowTime) / (1000 * 60 * 60 * 24)));

    const isJourneyActive = data.hasJourneyEnabled ?? true;
    const isPending = isJourneyActive && (!data.journeyTemplateId || data.journeyTemplateId === 'pending' || data.journeyTemplateId === '');
    const selectedTemplate = (!isPending && data.journeyTemplateId) ? templates.find(t => t.id === data.journeyTemplateId) : null;
    const venueObj = venues.find(v => v.id === data.venueId);

    const newAccount: DebutanteAccount = {
      id,
      venueId: data.venueId,
      name: data.name.trim(),
      slug,
      status: 'active',
      partyDate: data.partyDate,
      partyDaysLeft: daysLeft,
      avatarUrl: data.avatarUrl || createMonogramAvatar(data.name.trim()),
      phone: data.phone.trim(),
      email: data.email?.trim(),
      hasJourneyEnabled: isJourneyActive,
      isJourneyPending: isPending,
      welcomeVideoUrl: data.welcomeVideoUrl || venueObj?.welcomeVideoUrl || '',
      hasSeenWelcomeVideo: false,
      journeyTemplateId: selectedTemplate?.id,
      baseGuestLimit: data.baseGuestLimit || 250,
      extraGuestsUnlocked: 0,
      currentGuestLimit: data.baseGuestLimit || 250,
      validReferrals: 0,
      totalTargetReferrals: 30,
      journeyProgressPercentage: 0,
      convertedReferralSales: 0,
      journeyCycle: {
        journeyStartDate: new Date().toISOString(),
        journeyMaximumEndDate: new Date(Date.now() + 180 * 24 * 60 * 60 * 1000).toISOString(),
        currentCycleStartDate: new Date().toISOString(),
        currentCycleEndDate: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString(),
        cycleRenewalTarget: 3,
        cycleRenewalProgress: 0,
        journeyStatus: 'active',
      },
      milestones: selectedTemplate ? selectedTemplate.milestones : (isPending ? [] : mockMilestones),
      vipRewards: selectedTemplate ? selectedTemplate.vipRewards : (isPending ? [] : mockVipRewards),
      guests: [],
      referrals: [],
      appointments: [],
      createdAt: new Date().toISOString().split('T')[0],
      updatedAt: new Date().toISOString().split('T')[0],
    };

    setDebutantes(prev => {
      const updated = [newAccount, ...prev];
      safeLocalStorageSet(STORAGE_KEY_DEBUTANTES, JSON.stringify(updated));
      return updated;
    });

    debutanteService.upsert(newAccount);

    return newAccount;
  };

  const updateDebutanteAccount = (id: string, data: Partial<DebutanteAccount>) => {
    setDebutantes(prev => {
      const updated = prev.map(d => (d.id === id || d.slug === id) ? { ...d, ...data, updatedAt: new Date().toISOString().split('T')[0] } : d);
      safeLocalStorageSet(STORAGE_KEY_DEBUTANTES, JSON.stringify(updated));
      return updated;
    });

    debutanteService.upsert({ id, ...data });
  };

  const linkDebutanteJourney = (debutanteId: string, templateId: string) => {
    const template = templates.find(t => t.id === templateId);
    if (!template) return;
    updateDebutanteAccount(debutanteId, {
      hasJourneyEnabled: true,
      isJourneyPending: false,
      journeyTemplateId: template.id,
      milestones: template.milestones || [],
      vipRewards: template.vipRewards || [],
    });
  };

  // ── Funis Fixados por Usuário (Escopo Individual / Não Global) ─────────────
  const [userPinnedFunnelIds, setUserPinnedFunnelIds] = useState<string[]>(() => {
    const userId = currentUser?.id || 'default';
    const stored = safeLocalStorageGet(`f5_pinned_funnels_${userId}`);
    if (stored) {
      try {
        return JSON.parse(stored);
      } catch (e) {
        return [];
      }
    }
    return [];
  });

  useEffect(() => {
    if (!currentUser?.id) return;
    const currentCollab = collaborators.find(c => c.id === currentUser.id);
    if (currentCollab?.pinnedFunnelIds && currentCollab.pinnedFunnelIds.length > 0) {
      setUserPinnedFunnelIds(currentCollab.pinnedFunnelIds);
      safeLocalStorageSet(`f5_pinned_funnels_${currentUser.id}`, JSON.stringify(currentCollab.pinnedFunnelIds));
      return;
    }
    const stored = safeLocalStorageGet(`f5_pinned_funnels_${currentUser.id}`);
    if (stored) {
      try {
        setUserPinnedFunnelIds(JSON.parse(stored));
      } catch (e) {
        setUserPinnedFunnelIds([]);
      }
    }
  }, [currentUser?.id, collaborators]);

  const togglePinFunnel = (funnelId: string) => {
    // No modo "Ver como...", a função de fixar/desafixar fica desabilitada para evitar confusão/bugs visuais
    if (viewingAsCollaborator) return;

    const userId = currentUser?.id || 'default';
    setUserPinnedFunnelIds(prev => {
      const next = prev.includes(funnelId)
        ? prev.filter(id => id !== funnelId)
        : [...prev, funnelId];
      safeLocalStorageSet(`f5_pinned_funnels_${userId}`, JSON.stringify(next));

      // Persistência direta no banco de dados (zero perda entre dispositivos)
      if (isSupabaseConfigured && currentUser?.id) {
        void supabase.from('collaborators').update({ pinned_funnel_ids: next }).eq('id', currentUser.id);
        setCollaborators(prevCollabs =>
          prevCollabs.map(c => c.id === currentUser.id ? { ...c, pinnedFunnelIds: next } : c)
        );
      }
      return next;
    });
  };

  const reorderPinnedFunnels = (reorderedIds: string[]) => {
    if (viewingAsCollaborator) return;

    const userId = currentUser?.id || 'default';
    setUserPinnedFunnelIds(reorderedIds);
    safeLocalStorageSet(`f5_pinned_funnels_${userId}`, JSON.stringify(reorderedIds));
    if (isSupabaseConfigured && currentUser?.id) {
      void supabase.from('collaborators').update({ pinned_funnel_ids: reorderedIds }).eq('id', currentUser.id);
      setCollaborators(prevCollabs =>
        prevCollabs.map(c => c.id === currentUser.id ? { ...c, pinnedFunnelIds: reorderedIds } : c)
      );
    }
  };

  const isFunnelPinned = (funnelId: string): boolean => {
    if (viewingAsCollaborator) return false;
    return userPinnedFunnelIds.includes(funnelId);
  };

  // ── Funnels CRUD ───────────────────────────────────────────────────────────

  const addFunnel = (data: Omit<CommercialFunnel, 'id' | 'createdAt'>): string => {
    const id = generateUuid();
    // Funil é solto por padrão (pertence ao Master e atende às casas de suas origens)
    const effectiveVenueId = (data.venueId && data.venueId !== 'all') ? data.venueId : 'all';
    const targetVenue = venues.find(v => v.id === effectiveVenueId);
    const resolvedMasterId = data.masterId || targetVenue?.masterId || (targetVenue as any)?.master_id || scopedMasterId || currentUser?.id;

    const newFunnel: CommercialFunnel = {
      ...data,
      id,
      venueId: effectiveVenueId,
      sharedVenueIds: data.sharedVenueIds || [],
      masterId: resolvedMasterId,
      createdAt: new Date().toISOString().split('T')[0],
    };
    setFunnels(prev => {
      const updated = prev.some(f => f.id === newFunnel.id) ? prev : [...prev, newFunnel];
      safeLocalStorageSet(STORAGE_KEY_FUNNELS, JSON.stringify(updated));
      return updated;
    });

    funnelService.upsert(newFunnel).catch(e => console.error('Erro ao salvar funil no Supabase:', e));

    return id;
  };

  const updateFunnel = async (id: string, data: Partial<CommercialFunnel>) => {
    const existingFunnel = funnels.find(f => f.id === id);
    const oldName = existingFunnel?.name;

    const payloadWithPinned: Partial<CommercialFunnel> = { ...data };
    if (data.isPinned === true && !data.pinnedAt && !existingFunnel?.pinnedAt) {
      payloadWithPinned.pinnedAt = new Date().toISOString();
    } else if (data.isPinned === false) {
      payloadWithPinned.pinnedAt = undefined;
    }

    setFunnels(prev => {
      const updated = prev.map(f => f.id === id ? { ...f, ...payloadWithPinned } : f);
      safeLocalStorageSet(STORAGE_KEY_FUNNELS, JSON.stringify(updated));
      return updated;
    });

    // Se o funil foi renomeado, assegura que nenhum lead ou origem perca o vínculo
    if (oldName && data.name && oldName.trim() !== data.name.trim()) {
      setLeads(prev => {
        let hasChanges = false;
        const updated = prev.map(l => {
          if (l.funnelId === oldName || l.funnelId === id) {
            hasChanges = true;
            return { ...l, funnelId: id };
          }
          return l;
        });
        if (hasChanges) {
          persistLeadsSoon(updated);
        }
        return updated;
      });

      setSources(prev => {
        let hasChanges = false;
        const updated = prev.map(s => {
          if (s.funnelId === oldName || s.funnelId === id) {
            hasChanges = true;
            return { ...s, funnelId: id };
          }
          return s;
        });
        if (hasChanges) {
          safeLocalStorageSet(STORAGE_KEY_SOURCES, JSON.stringify(updated));
        }
        return updated;
      });

      if (isSupabaseConfigured && scopedMasterId) {
        supabase
          .from('leads')
          .update({ funnel_id: id })
          .eq('master_id', scopedMasterId)
          .or(`funnel_id.eq.${id},funnel_id.eq.${oldName}`)
          .then(({ error }) => {
            if (error) console.warn('[updateFunnel] Erro ao sincronizar leads com novo nome do funil:', error);
          });
      }
    }

    const ok = await funnelService.upsert({ id, ...data });
    if (!ok && funnelService.lastError) toast.error(`O funil não foi salvo: ${funnelService.lastError}`, { duration: 15000 });
    return ok || !funnelService.lastError;
  };

  const deleteFunnel = (id: string) => {
    // 1. Trava estrita de tenant: impede que um usuário exclua funis de outra rede
    const targetFunnel = scopedFunnels.find(f => f.id === id);
    if (!targetFunnel) {
      toast.warning("Acesso Negado: Você não possui permissão para excluir funis que pertencem a outra rede.");
      return;
    }

    // 2. Validação de proteção: proibido excluir se houver apenas 1 funil ativo na conta do tenant
    if (scopedFunnels.length <= 1) {
      toast.warning("Você não pode excluir este funil, pois é obrigatório ter ao menos um funil ativo na sua conta.");
      return;
    }

    setFunnels(prev => {
      const updated = prev.filter(f => f.id !== id);
      safeLocalStorageSet(STORAGE_KEY_FUNNELS, JSON.stringify(updated));
      return updated;
    });

    // Se houver origens apontando para este funil excluído, desconfigura e inativa para alertar o usuário
    setSources(prev => {
      const updated = prev.map(s => {
        if (s.funnelId === id) {
          const unconfigured = { ...s, funnelId: '', status: 'inactive' as const, updatedAt: new Date().toISOString() };
          return unconfigured;
        }
        return s;
      });
      safeLocalStorageSet(STORAGE_KEY_SOURCES, JSON.stringify(updated));
      return updated;
    });

    // Arquiva antes de desligar as origens: a cópia precisa guardar quais apontavam para o funil
    const orphanSources = sources.filter(s => s.funnelId === id);
    funnelService.delete(id).then(ok => {
      if (ok) orphanSources.forEach(s => sourceService.upsert({ ...s, funnelId: '', status: 'inactive' as const, updatedAt: new Date().toISOString() }));
    });
  };

  const deleteFunnelWithLeadMigration = async (
    funnelId: string,
    destinationFunnelId: string,
    stageMapping: Record<string, string>
  ): Promise<{ success: boolean; migratedLeadsCount: number; updatedSourcesCount: number }> => {
    // 1. Trava estrita de tenant: impede que um usuário exclua funis de outra rede
    const funnelToDelete = scopedFunnels.find(f => f.id === funnelId);
    if (!funnelToDelete) {
      toast.warning("Acesso Negado: Você não possui permissão para excluir funis que pertencem a outra rede.");
      return { success: false, migratedLeadsCount: 0, updatedSourcesCount: 0 };
    }

    if (scopedFunnels.length <= 1) {
      toast.warning("Você não pode excluir este funil, pois é obrigatório ter ao menos um funil ativo na sua conta.");
      return { success: false, migratedLeadsCount: 0, updatedSourcesCount: 0 };
    }

    const isUnassigned = destinationFunnelId === 'unassigned' || !destinationFunnelId;
    const destFunnel = isUnassigned ? null : scopedFunnels.find(f => f.id === destinationFunnelId);
    if (!isUnassigned && !destFunnel) {
      toast.warning("Acesso Negado: O funil de destino da migração não pertence à sua rede.");
      return { success: false, migratedLeadsCount: 0, updatedSourcesCount: 0 };
    }

    const deletedFunnelName = funnelToDelete.name;
    const destFunnelName = isUnassigned ? 'Sem Funil (Desatribuído)' : destFunnel!.name;

    const now = new Date().toISOString();
    const today = now.split('T')[0];
    const destDefaultFirstStage = destFunnel?.stages?.[0]?.id || 'in_analysis';

    const updatedLeadsList: Lead[] = [];

    // 1. Migrate leads
    setLeads(prev => {
      const updated = prev.map(lead => {
        if (lead.funnelId !== funnelId) return lead;

        let targetStage: any = lead.stage;

        if (isUnassigned) {
          // Desatribui mantendo histórico
          targetStage = lead.stage || 'new_lead';
        } else if (lead.stage === 'contract_signed' || (lead.stage as string) === 'deal_closed') {
          targetStage = 'contract_signed';
        } else if (lead.stage === 'lost') {
          targetStage = 'lost';
        } else if (lead.stage === 'new_lead') {
          targetStage = destFunnel!.isEntryStageActive ? 'new_lead' : destDefaultFirstStage;
        } else if (stageMapping[lead.stage]) {
          targetStage = stageMapping[lead.stage];
        } else {
          targetStage = destDefaultFirstStage;
        }

        const migrationActivity: LeadActivity = {
          id: generateUuid(),
          leadId: lead.id,
          timestamp: now,
          type: 'status_change',
          title: 'Migração de Funil',
          text: isUnassigned
            ? `Lead desatribuído do funil "${deletedFunnelName}" devido à exclusão do funil de origem.`
            : `Lead migrado do funil "${deletedFunnelName}" para o funil "${destFunnelName}" (etapa: "${targetStage}") devido à exclusão do funil de origem.`,
          authorName: currentUser?.name || 'Sistema F5',
          authorId: currentUser?.id || 'system_bot',
          authorAvatarUrl: currentUser?.avatarUrl || '/logo_f5.png',
        };

        const modifiedLead: Lead = {
          ...lead,
          funnelId: isUnassigned ? undefined : destinationFunnelId,
          stage: targetStage,
          activities: [migrationActivity, ...(lead.activities || [])],
          updatedAt: today,
        };

        updatedLeadsList.push(modifiedLead);
        return modifiedLead;
      });

      persistLeadsSoon(updated);
      return updated;
    });

    // Supabase update for migrated leads
    if (isSupabaseConfigured && updatedLeadsList.length > 0) {
      for (const mLead of updatedLeadsList) {
        leadService.upsert({
          id: mLead.id,
          funnelId: isUnassigned ? null as any : destinationFunnelId,
          stage: mLead.stage,
        }).catch(err => console.error('Erro ao migrar lead no Supabase:', err));

        leadService.addActivity(mLead.id, {
          leadId: mLead.id,
          timestamp: now,
          type: 'status_change',
          title: 'Migração de Funil',
          text: isUnassigned
            ? `Lead desatribuído do funil "${deletedFunnelName}" devido à exclusão do funil de origem.`
            : `Lead migrado do funil "${deletedFunnelName}" para o funil "${destFunnelName}" (etapa: "${mLead.stage}") devido à exclusão do funil de origem.`,
          authorName: currentUser?.name || 'Sistema F5',
          authorId: currentUser?.id,
          authorAvatarUrl: currentUser?.avatarUrl,
        }).catch(err => console.error('Erro ao adicionar atividade no Supabase:', err));
      }
    }

    // 2. Re-route sources
    let updatedSourcesCount = 0;
    setSources(prev => {
      const updated = prev.map(s => {
        if (s.funnelId === funnelId) {
          updatedSourcesCount++;
          const rerouted = {
            ...s,
            funnelId: isUnassigned ? '' : destinationFunnelId,
            status: isUnassigned ? ('inactive' as const) : s.status,
            updatedAt: now
          };
          if (isSupabaseConfigured) {
            sourceService.upsert(rerouted).catch(err => console.error('Erro ao re-rotear fonte:', err));
          }
          return rerouted;
        }
        return s;
      });
      safeLocalStorageSet(STORAGE_KEY_SOURCES, JSON.stringify(updated));
      return updated;
    });


    // 3. Delete funnel
    setFunnels(prev => {
      const updated = prev.filter(f => f.id !== funnelId);
      safeLocalStorageSet(STORAGE_KEY_FUNNELS, JSON.stringify(updated));
      return updated;
    });

    await funnelService.delete(funnelId);

    return {
      success: true,
      migratedLeadsCount: updatedLeadsList.length,
      updatedSourcesCount,
    };
  };

  const duplicateFunnel = (funnelId: string, targetVenueId?: string): string => {
    const source = funnels.find(f => f.id === funnelId);
    if (!source) return '';
    const newId = generateUuid();

    // Clonagem profunda de estágios
    const clonedStages = source.stages ? JSON.parse(JSON.stringify(source.stages)) : undefined;

    // Clonagem profunda de regras e configurações
    const clonedDuplicateRuleConfig = source.duplicateRuleConfig
      ? JSON.parse(JSON.stringify(source.duplicateRuleConfig))
      : undefined;

    const clonedCustomFields = source.customFields
      ? JSON.parse(JSON.stringify(source.customFields))
      : [];

    const clonedVenueDistConfig = source.venueDistributionConfig
      ? JSON.parse(JSON.stringify(source.venueDistributionConfig))
      : undefined;

    const clonedFunnel: CommercialFunnel = {
      ...source,
      id: newId,
      name: `${source.name} (Cópia)`,
      category: source.category || (source.isPostSale ? 'Pós-Venda' : 'Vendas & Atendimento'),
      description: source.description || '',
      isPostSale: Boolean(source.isPostSale || source.category === 'Pós-Venda'),
      venueId: targetVenueId || source.venueId,
      sharedVenueIds: source.sharedVenueIds ? [...source.sharedVenueIds] : (source.venueId && source.venueId !== 'all' ? [source.venueId] : []),
      masterId: source.masterId || scopedMasterId || currentUser?.masterId || 'default',
      isPrimary: false,
      isPinned: false,
      pinnedAt: undefined,
      createdAt: new Date().toISOString().split('T')[0],
      stages: clonedStages,
      stagesCount: clonedStages ? clonedStages.length : (source.stagesCount || 0),
      isEntryStageActive: Boolean(source.isEntryStageActive),
      isWonStageEnabled: source.isWonStageEnabled !== false,
      detectDuplicates: source.detectDuplicates !== false,
      duplicateRuleConfig: clonedDuplicateRuleConfig,
      customFields: clonedCustomFields,
      predefinedTags: source.predefinedTags ? [...source.predefinedTags] : [],
      lossReasons: source.lossReasons ? [...source.lossReasons] : undefined,
      allowCollaboratorsCreateTags: Boolean(source.allowCollaboratorsCreateTags),
      packageOptions: source.packageOptions ? [...source.packageOptions] : [],
      paymentOptions: source.paymentOptions ? [...source.paymentOptions] : [],
      allowedRoles: source.allowedRoles ? [...source.allowedRoles] : [],
      allowedCollaboratorIds: source.allowedCollaboratorIds ? [...source.allowedCollaboratorIds] : [],
      venueDistributionConfig: clonedVenueDistConfig,
      // CORREÇÃO: funil duplicado NÃO herda referências de origens WhatsApp do funil original.
      // Cada instância de WhatsApp pertence à sua origem configurada pelo gestor (source.funnelId),
      // e o gestor deve vincular a instância desejada a este novo funil manualmente.
      defaultWhatsAppSourceId: undefined,
      priorityWhatsappPerVenue: undefined,
      disabledVenueIds: source.disabledVenueIds ? [...source.disabledVenueIds] : [],
      icon: source.icon,
      badge: source.badge,
      badgeColor: source.badgeColor,
    };

    // Clonar perguntas MQL específicas deste funil (se houver)
    const sourceQuestions = mqlQuestions.filter(q =>
      q.funnelId === source.id || (q.funnelIds && q.funnelIds.includes(source.id))
    );
    if (sourceQuestions.length > 0) {
      const clonedQuestions: MqlQuestion[] = sourceQuestions.map(sq => {
        const qId = generateUuid();
        const clonedQ: MqlQuestion = {
          ...JSON.parse(JSON.stringify(sq)),
          id: qId,
          funnelId: newId,
          funnelIds: [newId],
        };
        mqlService.upsert(clonedQ);
        return clonedQ;
      });
      setMqlQuestions(prev => {
        const updated = [...prev, ...clonedQuestions];
        safeLocalStorageSet(STORAGE_KEY_MQL_QUESTIONS, JSON.stringify(updated));
        return updated;
      });
    }

    setFunnels(prev => {
      const updated = [...prev, clonedFunnel];
      safeLocalStorageSet(STORAGE_KEY_FUNNELS, JSON.stringify(updated));
      return updated;
    });

    funnelService.upsert(clonedFunnel).catch(err => {
      console.error('Erro ao persistir funil duplicado no Supabase:', err);
    });

    return newId;
  };

  const reorderFunnels = async (orderedFunnels: CommercialFunnel[]): Promise<void> => {
    const withUpdatedOrder = orderedFunnels.map((f, idx) => ({ ...f, order: idx }));
    setFunnels(withUpdatedOrder);
    safeLocalStorageSet(STORAGE_KEY_FUNNELS, JSON.stringify(withUpdatedOrder));
    await funnelService.reorderFunnels(withUpdatedOrder);
  };

  // Recibos de visualizacao ja reservados (lead|usuario|ciclo): trava imediata contra chamadas em sequencia
  const viewReceiptKeysRef = React.useRef<Set<string>>(new Set());

  // Persistência dos leads com espera (ver persistLeadsSoon no topo do arquivo)
  const scheduleLeadsPersist = (list: Lead[]) => persistLeadsSoon(list);

  const markLeadAsRead = (leadId: string) => {
    const targetLead = leads.find(l => l.id === leadId);
    if (!targetLead) return;

    const hasUnread = (targetLead.unreadCount || 0) > 0;
    const isPendingResponse = getLeadPendingWaitingTime(targetLead) > 0;

    // Verifica se a conversa está encerrada
    const recentActs = targetLead.activities || [];
    const isSessionEnded = recentActs.some(a => {
      const meta = (a as any).metadata;
      const titleLower = (a.title || '').toLowerCase();
      return meta?.isSessionEnd === true || titleLower.includes('conversa encerrada') || titleLower.includes('atendimento finalizado');
    });

    // Se NÃO está pendente de resposta da equipe ou a conversa está encerrada:
    // Apenas zera o unreadCount se houver e NUNCA gera auditoria de visualização!
    if (!isPendingResponse || isSessionEnded) {
      if (hasUnread) {
        setLeads(prev => {
          const updated = prev.map(l => l.id === leadId ? { ...l, unreadCount: 0 } : l);
          scheduleLeadsPersist(updated);
          return updated;
        });
        if (isSupabaseConfigured) {
          leadService.update(leadId, { unreadCount: 0 }).catch(() => { });
        }
      }
      return;
    }

    // Recibo de visualização só na PRIMEIRA vez que o colaborador vê a mensagem pendente (sem interação).
    // Se ele já tem recibo posterior à última mensagem de chat, reabrir a conversa não grava outro:
    // o ciclo só recomeça quando a equipe responde (pendência some) e o cliente escreve de novo.
    const author = currentUser?.name || 'Equipe';
    const isViewAuditAct = (a: LeadActivity) => {
      const t = (a.title || '').toLowerCase();
      return (a as any).metadata?.isViewAudit === true || t.includes('visualizada') || (a.text || '').includes('visualizou esta mensagem');
    };
    const tsOf = (a: LeadActivity) => new Date(a.timestamp || 0).getTime() || 0;
    const lastChatTs = recentActs.reduce((max, a) => {
      if (isViewAuditAct(a)) return max;
      const isChat = a.type === 'contact' || (a.type === 'creation' && !!a.text?.trim());
      return isChat ? Math.max(max, tsOf(a)) : max;
    }, 0);
    // Ciclo = desde a ultima mensagem do lead. Usa tambem o horario da ultima mensagem gravado no proprio lead, que
    // sempre vem carregado (as atividades antigas podem ainda nao ter chegado quando a conversa abre).
    const leadLastMsgTs = new Date((targetLead as any).lastMessageAt || targetLead.lastInteractionAt || 0).getTime() || 0;
    const cycleTs = Math.max(lastChatTs, leadLastMsgTs);
    const alreadyViewedByMe = !!currentUser?.id && recentActs.some(a =>
      isViewAuditAct(a) && a.authorId === currentUser.id && tsOf(a) >= cycleTs
    );
    if (alreadyViewedByMe) {
      if (hasUnread) {
        setLeads(prev => {
          const updated = prev.map(l => l.id === leadId ? { ...l, unreadCount: 0 } : l);
          scheduleLeadsPersist(updated);
          return updated;
        });
        if (isSupabaseConfigured) {
          leadService.update(leadId, { unreadCount: 0 }).catch(() => { });
        }
      }
      return;
    }

    // Reserva o recibo deste usuario neste ciclo na hora: a 2a chamada (ex.: clique na lista + abertura da conversa) sai aqui
    const receiptKey = `${leadId}|${currentUser?.id || author}|${cycleTs}`;
    if (viewReceiptKeysRef.current.has(receiptKey)) {
      if (hasUnread) {
        setLeads(prev => {
          const updated = prev.map(l => l.id === leadId ? { ...l, unreadCount: 0 } : l);
          scheduleLeadsPersist(updated);
          return updated;
        });
        if (isSupabaseConfigured) leadService.update(leadId, { unreadCount: 0 }).catch(() => { });
      }
      return;
    }
    viewReceiptKeysRef.current.add(receiptKey);

    const now = new Date();
    const timeStr = now.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    const auditText = `👁️ ${author} visualizou esta mensagem às ${timeStr}`;

    const newAct: LeadActivity = {
      id: generateUuid(),
      leadId,
      timestamp: now.toISOString(),
      type: 'note',
      title: 'Mensagem Visualizada',
      text: auditText,
      authorName: author,
      authorId: currentUser?.id,
      authorAvatarUrl: currentUser?.avatarUrl,
      metadata: { isViewAudit: true },
    } as any;

    const commitReceipt = () => {
      setLeads(prev => {
        const updated = prev.map(l => {
          if (l.id === leadId) {
            const merged = mergeAndSortActivities(l.activities || [], [newAct], leadId);
            return { ...l, unreadCount: 0, activities: merged };
          }
          return l;
        });
        scheduleLeadsPersist(updated);
        return updated;
      });
      if (isSupabaseConfigured) {
        leadService.addActivity(leadId, newAct).catch(err => {
          console.warn('Erro ao salvar auditoria de visualização no Supabase:', err);
        });
      }
    };

    // O contador de nao lidas zera na hora; o recibo so e gravado se o banco confirmar que este usuario ainda nao viu neste ciclo
    if (isSupabaseConfigured) {
      leadService.update(leadId, { unreadCount: 0 }).catch(err => {
        console.warn('Erro ao zerar unreadCount no Supabase:', err);
      });
      void leadService.hasViewReceiptSince(leadId, currentUser?.id || '', cycleTs).then(already => {
        if (already) {
          setLeads(prev => prev.map(l => (l.id === leadId ? { ...l, unreadCount: 0 } : l)));
        } else {
          commitReceipt();
        }
      });
    } else {
      commitReceipt();
    }
  };

  /**
   * Marca múltiplos leads como lidos em lote (zera unread_count em estado local e Supabase sem auditoria nem egress extra)
   */
  const markLeadsAsReadBulk = async (leadIds: string[]): Promise<number> => {
    const cleanIds = Array.from(new Set((leadIds || []).filter(Boolean)));
    if (cleanIds.length === 0) return 0;

    const idSet = new Set(cleanIds);
    const leadsToClear = leads
      .filter(l => idSet.has(l.id) && (l.unreadCount || 0) > 0)
      .map(l => l.id);
    if (leadsToClear.length === 0) return 0;

    const clearSet = new Set(leadsToClear);
    setLeads(prev => {
      const updated = prev.map(l => (clearSet.has(l.id) ? { ...l, unreadCount: 0 } : l));
      persistLeadsSoon(updated);
      return updated;
    });

    if (isSupabaseConfigured) {
      try {
        for (let i = 0; i < leadsToClear.length; i += 100) {
          const batch = leadsToClear.slice(i, i + 100);
          let query = supabase
            .from('leads')
            .update({ unread_count: 0 })
            .in('id', batch);
          if (scopedMasterId) {
            query = query.eq('master_id', scopedMasterId);
          }
          await query;
        }
      } catch (err) {
        console.error('Erro ao marcar leads como lidos em lote:', err);
      }
    }

    return leadsToClear.length;
  };

  /**
   * Carrega mensagens históricas anteriores de um lead específico sob demanda (rolagem para o passado)
   */
  const loadOlderLeadActivities = useCallback(async (
    leadId: string,
    beforeTimestamp: string,
    limit: number = 40
  ): Promise<number> => {
    if (!leadId) return 0;
    try {
      const olderActs = await leadService.getOlderActivitiesForLead(leadId, beforeTimestamp, limit, true);
      if (!olderActs || olderActs.length === 0) return 0;

      const mergeOlder = <T extends { id: string; activities?: LeadActivity[] }>(item: T): T => {
        if (item.id !== leadId) return item;
        const currentActs = item.activities || [];
        const existingIds = new Set(currentActs.map(a => a.id));
        const newActs = olderActs.filter(a => !existingIds.has(a.id));
        if (newActs.length === 0) return item;
        const merged = [...newActs, ...currentActs].sort(
          (a, b) => new Date(a.timestamp).getTime() - new Date(b.timestamp).getTime()
        );
        return { ...item, activities: merged };
      };
      setLeads(prev => prev.map(mergeOlder));
      // Conversas de cliente (pós-venda) também vêm de `clients`: antes "anteriores" não aparecia nelas
      setClients(prev => {
        if (!prev.some(c => c.id === leadId)) return prev;
        const updated = prev.map(c => mergeOlder(c as any)) as typeof prev;
        clientsRef.current = updated;
        return updated;
      });

      // Conta só mensagens/notas (recibos "Mensagem Visualizada" vêm junto e não indicam que há mais)
      return olderActs.filter(a => a.title !== 'Mensagem Visualizada').length;
    } catch (err) {
      console.error('Erro em loadOlderLeadActivities:', err);
      return 0;
    }
  }, []);

  // Conversas já pré-carregadas nesta sessão (evita repetir a consulta ao rolar a lista)
  const prefetchedLeadIdsRef = useRef<Set<string>>(new Set());
  const prefetchBackoffUntilRef = useRef(0); // apos erro, espera 60 s antes de tentar de novo
  const prefetchLeadConversations = useCallback(async (leadIds: string[], perLead: number = 20): Promise<void> => {
    if (Date.now() < prefetchBackoffUntilRef.current) return;
    const pending = Array.from(new Set(leadIds || [])).filter(id => id && !prefetchedLeadIdsRef.current.has(id));
    if (pending.length === 0) return;
    pending.forEach(id => prefetchedLeadIdsRef.current.add(id));
    // Lotes de 40 conversas por rodada. Conversas JA no cache local buscam so o DELTA (mais novo que a ultima sincronizacao)
    for (let i = 0; i < pending.length; i += 40) {
      const chunk = pending.slice(i, i + 40);
      const startedAt = Date.now();
      const cachedIds = chunk.filter(id => chatCache.has(id));
      const freshIds = chunk.filter(id => !chatCache.has(id));
      const sinceIso = cachedIds.length > 0
        ? new Date(Math.min(...cachedIds.map(id => chatCache.syncedAt(id))) - 2 * 60 * 1000).toISOString()
        : undefined;
      const [freshRes, deltaRes] = await Promise.all([
        freshIds.length > 0 ? leadService.getRecentActivitiesForLeads(freshIds, perLead) : Promise.resolve(new Map<string, LeadActivity[]>()),
        cachedIds.length > 0 ? leadService.getRecentActivitiesForLeads(cachedIds, perLead, sinceIso) : Promise.resolve(new Map<string, LeadActivity[]>()),
      ]);
      if (freshRes === null || deltaRes === null) {
        // Erro (ex.: funcao SQL ainda nao criada): libera para tentar de novo depois
        chunk.forEach(id => prefetchedLeadIdsRef.current.delete(id));
        prefetchBackoffUntilRef.current = Date.now() + 60_000;
        return;
      }
      const resolved = new Map<string, LeadActivity[]>();
      freshIds.forEach(id => resolved.set(id, freshRes.get(id) || []));
      cachedIds.forEach(id => {
        const delta = deltaRes.get(id) || [];
        // Delta cheio (>= limite): pode haver buraco entre o cache e o novo; usa so o recente e descarta o antigo
        resolved.set(id, delta.length >= perLead ? delta : mergeAndSortActivities(chatCache.get(id), delta, id));
      });
      // Só troca a lista quando algum lead/cliente realmente ganhou mensagem nova: lote sem novidade não redesenha o app
      setLeads(prev => {
        let changed = false;
        const next = prev.map(lead => {
          const fetched = resolved.get(lead.id);
          if (!fetched) return lead;
          const current = lead.activities || [];
          const merged = mergeAndSortActivities(current, fetched, lead.id);
          chatCache.save(lead.id, merged, startedAt);
          const existingIds = new Set(current.map(a => a.id));
          if (!fetched.some(a => !existingIds.has(a.id))) return lead;
          changed = true;
          return { ...lead, activities: merged };
        });
        return changed ? next : prev;
      });

      setClients(prev => {
        let changed = false;
        const next = prev.map(client => {
          const fetched = resolved.get(client.id);
          if (!fetched) return client;
          const current = (client.activities || []) as unknown as LeadActivity[];
          const merged = mergeAndSortActivities(current, fetched, client.id);
          chatCache.save(client.id, merged, startedAt);
          const existingIds = new Set(current.map(a => a.id));
          if (!fetched.some(a => !existingIds.has(a.id))) return client;
          changed = true;
          return { ...client, activities: merged as unknown as ClientActivity[] };
        });
        return changed ? next : prev;
      });
    }
  }, []);

  // ── Leads sob demanda (não vêm na carga inicial) ──
  const coldMaster = () => currentUserRef.current?.masterId || currentUserRef.current?.id || '';

  const mergeOnDemand = useCallback((found: Lead[]) => {
    if (!found.length) return;
    found.forEach(l => onDemandIds.current.add(l.id));
    setLeads(prev => {
      const have = new Set(prev.map(l => l.id));
      const add = found.filter(l => !have.has(l.id) && !deletedLeadIdsRef.current.has(l.id));
      if (!add.length) return prev;
      const next = [...prev, ...add];
      leadsRef.current = next;
      return next;
    });
  }, []);

  // `all`: a base inteira, para relatórios e listas completas
  const loadColdLeads = useCallback(async (opts: ColdLeadQuery & { all?: boolean } = {}): Promise<number> => {
    const master = coldMaster();
    if (!master) return 0;
    const run = async () => {
      const [open, cold] = await Promise.all([opts.all ? leadService.getOpen(master) : Promise.resolve([] as Lead[]), leadService.getCold(master, opts.all ? {} : opts)]);
      if (coldMaster() !== master) return 0; // trocou de conta no meio
      if (!open) throw new Error('carga incompleta');
      mergeOnDemand([...open, ...cold]);
      if (opts.all) allLeadsLoaded.current = true;
      return open.length + cold.length;
    };
    if (!opts.all) return run();
    if (!allColdLoaded.current) allColdLoaded.current = run().catch(() => { allColdLoaded.current = null; return 0; });
    return allColdLoaded.current;
  }, [mergeOnDemand]);

  // Painel: só o período. O que já foi buscado desde uma data anterior não é pedido de novo
  const periodLoaded = useRef<{ master: string; since: string; pending: Promise<boolean> } | null>(null);
  const loadPeriodLeads = useCallback((since: string): Promise<boolean> => {
    const master = coldMaster();
    if (isDemoMode || !master || allLeadsLoaded.current) return Promise.resolve(true);
    const done = periodLoaded.current;
    if (done && done.master === master && done.since <= since) return done.pending;
    const entry = {
      master, since,
      pending: leadService.getMoved(master, since).then(found => {
        if (coldMaster() !== master) return false;
        if (!found) { periodLoaded.current = null; return false; }
        mergeOnDemand(found);
        return true;
      }),
    };
    periodLoaded.current = entry;
    return entry.pending;
  }, [mergeOnDemand]);

  const loadFunnelLeads = useCallback((funnelIds: string[], venueIds?: string[]): Promise<boolean> => {
    const master = coldMaster();
    if (isDemoMode || !master || !funnelIds.length || allLeadsLoaded.current) return Promise.resolve(true);
    const key = `${master}|${[...funnelIds].sort().join(',')}|${(venueIds || []).join(',')}`;
    let pending = funnelLoads.current.get(key);
    if (!pending) {
      pending = leadService.getOpen(master, { funnelIds, venueIds }).then(found => {
        if (coldMaster() !== master) return false;
        if (!found) { funnelLoads.current.delete(key); return false; }
        funnelIds.forEach(id => loadedFunnelIds.current.add(id));
        mergeOnDemand(found);
        return true;
      });
      funnelLoads.current.set(key, pending);
    }
    return pending;
  }, [mergeOnDemand]);

  /** Mais um bloco de conversas anteriores; devolve se ainda há mais. */
  const loadOlderConversations = useCallback((): Promise<boolean> => {
    const master = coldMaster();
    const cursor = olderCursor.current;
    if (isDemoMode || !master || cursor.done || allLeadsLoaded.current) return Promise.resolve(false);
    if (cursor.running) return cursor.running;
    const before = cursor.before || new Date(Date.now() - 7 * 24 * 60 * 60 * 1000).toISOString();
    cursor.running = leadService.getOlderConversations(master, before, 200).then(found => {
      cursor.running = null;
      if (coldMaster() !== master) return false;
      if (!found) return true;
      mergeOnDemand(found);
      cursor.before = found[found.length - 1]?.lastMessageAt || before;
      cursor.done = found.length < 200;
      return !cursor.done;
    });
    return cursor.running;
  }, [mergeOnDemand]);

  const countColdLeads = useCallback((funnelIds: string[], venueIds?: string[]) => leadService.countCold(coldMaster(), funnelIds, venueIds), []);
  const countLeads = useCallback((opts: LeadCountQuery) => leadService.count(coldMaster(), opts), []);

  /** Leads citados por id (tarefas, agenda, fixados) que não estão na tela. */
  const ensureLeads = useCallback(async (ids: Array<string | null | undefined>): Promise<void> => {
    const have = new Set(leadsRef.current.map(l => l.id));
    const missing = [...new Set(ids.filter((id): id is string => Boolean(id) && /^[0-9a-f-]{36}$/i.test(id as string)))]
      .filter(id => !have.has(id) && !askedLeadIds.current.has(id));
    if (!missing.length) return;
    missing.forEach(id => askedLeadIds.current.add(id));
    mergeOnDemand(await leadService.getByIds(coldMaster(), missing));
  }, [mergeOnDemand]);

  const ensureLead = useCallback(async (leadId: string): Promise<boolean> => {
    if (leadsRef.current.some(l => l.id === leadId)) return true;
    const found = await leadService.getByIds(coldMaster(), [leadId]);
    mergeOnDemand(found);
    return found.length > 0;
  }, [mergeOnDemand]);

  const loadContactLeads = useCallback(async (contactId: string) => {
    mergeOnDemand(await leadService.getByContact(coldMaster(), contactId));
  }, [mergeOnDemand]);

  const loadMyLeads = useCallback(async (userId: string) => {
    mergeOnDemand(await leadService.getMine(coldMaster(), userId));
  }, [mergeOnDemand]);

  const loadWonLeads = useCallback(async () => {
    const found = await leadService.getWon(coldMaster());
    if (found) mergeOnDemand(found);
  }, [mergeOnDemand]);

  // tarefas em aberto e agenda próxima: traz os leads citados que não vieram na carga
  useEffect(() => {
    if (!isInitialSyncComplete) return;
    const from = new Date(Date.now() - 2 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
    void ensureLeads([
      ...(tasks as any[]).filter(t => t.status !== 'completed').map(t => t.leadId),
      ...(appointments as any[]).filter(a => String(a.date || '') >= from).map(a => a.leadId),
    ]);
  }, [isInitialSyncComplete, tasks, appointments, ensureLeads]);

  const loadLeadHistory = useCallback(async (leadId: string): Promise<boolean> => {
    const history = await leadService.getLeadHistory(leadId);
    if (!history) return false;
    const applyHistory = <T extends { id: string; activities?: unknown[] }>(prev: T[]): T[] => {
      let changed = false;
      const next = prev.map(item => {
        if (item.id !== leadId) return item;
        const current = (item.activities || []) as LeadActivity[];
        const known = new Set(current.map(a => a.id));
        if (!history.some(a => !known.has(a.id))) return item;
        changed = true;
        return { ...item, activities: mergeAndSortActivities(current, history, item.id) };
      });
      return changed ? next : prev;
    };
    setLeads(prev => applyHistory(prev));
    setClients(prev => applyHistory(prev));
    return true;
  }, []);

  const loadLeadConversation = useCallback(async (leadId: string): Promise<boolean> => {
    if (!leadId) return false;
    try {
      // 1. Verificação instantânea do cache em LocalStorage (0ms)
      const cached = leadService.getActivitiesFromCache(leadId);
      if (cached && cached.length > 0) {
        setLeads(prev => {
          let changed = false;
          const next = prev.map(lead => {
            if (lead.id !== leadId) return lead;
            const currentActs = lead.activities || [];
            if (currentActs.length >= cached.length) return lead;
            const existingIds = new Set(currentActs.map(a => a.id));
            const newActs = cached.filter(a => !existingIds.has(a.id));
            if (newActs.length === 0) return lead;
            changed = true;
            return {
              ...lead,
              activities: [...currentActs, ...newActs].sort(
                (a, b) => new Date(a.timestamp).getTime() - new Date(b.timestamp).getTime()
              ),
            };
          });
          return changed ? next : prev;
        });
      }

      // 2. Busca do Supabase as mensagens mais recentes do lead de forma rápida e otimizada
      let res = await leadService.getLatestConversation(leadId);
      if (res?.error) {
        // Falha transitória (rede/timeout): uma nova tentativa antes de desistir
        await new Promise(r => setTimeout(r, 800));
        res = await leadService.getLatestConversation(leadId);
      }
      if (!res || !res.activities || res.activities.length === 0) return false;
      // Copia local para a próxima abertura (junta com o que já tinha sido visto, salvo se houver buraco)
      const known = leadService.getActivitiesFromCache(leadId);
      const knownIds = new Set(known.map(a => a.id));
      const latestChat = res.activities.filter(a => a.type === 'contact');
      const hole = res.hasOlder && latestChat.length > 0 && !latestChat.some(a => knownIds.has(a.id));
      leadService.saveActivitiesToCache(leadId, hole ? res.activities : mergeAndSortActivities(known, res.activities, leadId));

      // Vale para lead e para cliente (pós-venda): a conversa aberta pode estar em qualquer uma das duas listas
      const applyPage = <T extends { id: string; activities?: unknown[] }>(prev: T[]): T[] => {
        // Devolve a MESMA referência quando nada muda: um array novo a cada chamada re-renderiza o app inteiro
        // e realimenta os efeitos que dependem de `leads` (loop de requisições a lead_activities).
        let changed = false;
        const next = prev.map(lead => {
          if (lead.id !== leadId) return lead;
          const currentActs = (lead.activities || []) as LeadActivity[];
          const existingById = new Map(currentActs.map(a => [a.id, a]));
          const hasNew = res.activities.some(a => !existingById.has(a.id));
          // A carga leve da lista traz atividades sem metadados (telefone de quem falou etc.): precisa completar mesmo sem mensagem nova
          const needsEnrich = res.activities.some(a => {
            const e = existingById.get(a.id);
            return Boolean(e && (!e.metadata || Object.keys(e.metadata).length === 0) && a.metadata && Object.keys(a.metadata).length > 0);
          });
          if (!hasNew && !needsEnrich) return lead;

          changed = true;
          // Página nova que não encosta no que já estava aberto deixaria um buraco no meio: fica só a página nova,
          // e o anterior volta pela rolagem
          const chat = res.activities.filter(a => a.type === 'contact');
          const gap = res.hasOlder && chat.length > 0 && !chat.some(a => existingById.has(a.id));
          const since = gap ? new Date(chat[0].timestamp).getTime() : 0;
          const kept = gap ? currentActs.filter(a => a.type !== 'contact' || new Date(a.timestamp).getTime() >= since) : currentActs;
          const merged = mergeAndSortActivities(kept, res.activities, lead.id);
          return {
            ...lead,
            activities: merged,
          };
        });
        return changed ? next : prev;
      };
      setLeads(prev => applyPage(prev));
      setClients(prev => applyPage(prev));
      return true;
    } catch (err) {
      console.error('Erro em loadLeadConversation:', err);
      return false;
    }
  }, []);

  useEffect(() => {
    const onPurged = (e: Event) => {
      const detail = (e as CustomEvent)?.detail || {};
      const ids: string[] = Array.isArray(detail.deletedLeadIds) ? detail.deletedLeadIds : (Array.isArray(detail.leadIds) ? detail.leadIds : []);
      const clientIds: string[] = Array.isArray(detail.deletedClientIds) ? detail.deletedClientIds : [];
      const closedIds: string[] = Array.isArray(detail.closedLeadIds) ? detail.closedLeadIds : [];
      if (closedIds.length > 0) {
        const closedSet = new Set(closedIds);
        setTasks(prev => prev.filter(t => !(t.leadId && closedSet.has(t.leadId)) || TASK_CLOSED_STATUSES.includes(String(t.status))));
        setAppointments(prev => prev.filter(a => !(a.leadId && closedSet.has(a.leadId)) || !APPOINTMENT_PENDING_STATUSES.includes(String(a.status))));
      }
      if (ids.length === 0 && clientIds.length === 0) return;
      const idSet = new Set(ids);
      const clientSet = new Set(clientIds);
      if (idSet.size > 0) {
        setLeads(prev => {
          const next = prev.filter(l => !idSet.has(l.id));
          leadsRef.current = next;
          persistLeadsSoon(next);
          return next;
        });
      }
      if (clientSet.size > 0) setClients(prev => prev.filter(c => !clientSet.has(c.id)));
      setTasks(prev => prev.filter(t => !(t.leadId && idSet.has(t.leadId)) && !(t.debutanteId && clientSet.has(t.debutanteId))));
      setAppointments(prev => prev.filter(a => !(a.leadId && idSet.has(a.leadId)) && !(a.debutanteId && clientSet.has(a.debutanteId))));
    };
    window.addEventListener('f5:extra-assets-purged', onPurged);
    return () => window.removeEventListener('f5:extra-assets-purged', onPurged);
  }, []);

  // ── Leads Desindexados & Realocação de Funil ────────────────────────────────
  const unindexedLeadsCount = useMemo(() => {
    const validFunnelIds = new Set(scopedFunnels.map(f => f.id));
    return scopedLeads.filter(l => !l.isRemovedFromFunnel && (!l.funnelId || !validFunnelIds.has(l.funnelId))).length;
  }, [scopedLeads, scopedFunnels]);

  const reassignLeadFunnel = async (leadId: string, destinationFunnelId: string, stageId?: string): Promise<boolean> => {
    if (!canWriteLead(leadId)) return false;
    const targetLead = scopedLeads.find(l => l.id === leadId);
    const destFunnel = scopedFunnels.find(f => f.id === destinationFunnelId);
    if (!targetLead || !destFunnel) return false;

    const defaultStage = (stageId || destFunnel.stages?.[0]?.id || 'in_analysis') as CrmStage;
    if (destFunnel.stages?.find(s => s.id === defaultStage)?.isLoss || defaultStage === 'lost') {
      toast.warning('Mova o lead para outra etapa deste funil e depois marque como perdido, informando o motivo.');
      return false;
    }
    // Mudar de unidade só pela transferência: aqui o funil precisa atender a unidade do lead
    const destVenueIds = funnelVenueIds(destFunnel);
    const leadVenueId = targetLead.venueId && targetLead.venueId !== 'all' ? targetLead.venueId : undefined;
    if (leadVenueId && destVenueIds.length > 0 && !destVenueIds.includes(leadVenueId)) {
      toast.warning('Esse funil é de outro negócio. Para mudar de negócio, use Transferir negócio na ficha do lead.');
      return false;
    }
    // funil compartilhado não troca a unidade do lead
    const nextVenueId = leadVenueId || (destFunnel.venueId !== 'all' ? destFunnel.venueId : undefined);

    const oldFunnel = funnels.find(f => f.id === targetLead.funnelId);
    const oldFunnelName = oldFunnel ? oldFunnel.name : 'Sem Funil (Desindexado)';
    const now = new Date().toISOString();
    const today = now.split('T')[0];

    const activity: LeadActivity = {
      id: generateUuid(),
      leadId,
      timestamp: now,
      type: 'status_change',
      title: 'Realocação de Funil',
      text: `Lead realocado de "${oldFunnelName}" para "${destFunnel.name}" (etapa: "${defaultStage}").`,
      authorName: currentUser?.name || 'Sistema F5',
      authorId: currentUser?.id,
      authorAvatarUrl: currentUser?.avatarUrl,
    };

    const isDestPostSale = Boolean(
      destFunnel.isPostSale ||
      destFunnel.category === 'Pós-Venda' ||
      destFunnel.category === 'pos_venda'
    );

    // Bloqueio Estrito Setorial: usuário estritamente comercial não pode enviar lead diretamente para o Pós-Venda
    if (isDestPostSale) {
      const actor = viewingAsCollaborator || currentUser;
      const role = String(actor?.role || '').toLowerCase();
      const sectors: string[] = Array.isArray((actor as any)?.sectors) ? (actor as any).sectors : [];
      const canSendToPostSale = Boolean(
        role === 'master' || role === 'diretor' || role === 'diretoria' || role === 'admin' || role === 'gerencia' ||
        role === 'pos_venda' || (actor as any)?.isDev ||
        sectors.includes('gerencia') || sectors.includes('diretoria') || sectors.includes('pos_venda')
      );
      if (!canSendToPostSale) {
        console.warn('[reassignLeadFunnel] Bloqueado: usuário comercial não pode mover lead diretamente para Pós-Venda.');
        return false;
      }
    }

    const cleanTags = isDestPostSale
      ? (targetLead.tags || [])
      : (targetLead.tags || []).filter(t => t.toLowerCase() !== 'cliente');

    let fixedCode = targetLead.code;
    if (!isDestPostSale && fixedCode?.startsWith('CLI-')) {
      fixedCode = fixedCode.replace('CLI-', 'LEAD-');
    } else if (isDestPostSale && fixedCode?.startsWith('LEAD-')) {
      fixedCode = fixedCode.replace('LEAD-', 'CLI-');
    }

    setLeads(prev => {
      const updated = prev.map(l => l.id === leadId ? {
        ...l,
        funnelId: destinationFunnelId,
        stage: defaultStage,
        venueId: nextVenueId || l.venueId,
        group: isDestPostSale ? 'Pós-Venda' : 'Comercial',
        isClient: isDestPostSale ? true : false,
        tags: cleanTags,
        code: fixedCode,
        activities: [activity, ...(l.activities || [])],
        updatedAt: today,
      } : l);
      persistLeadsSoon(updated);
      return updated;
    });

    if (isDestPostSale) {
      const targetVenueId = nextVenueId || targetLead.venueId;
      const targetVenue = venues.find(v => v.id === targetVenueId);
      const clientCode = (targetLead.code && targetLead.code.startsWith('CLI-')) ? targetLead.code : generateClientCode();
      const handoverAct = buildHandoverActivity(targetLead, clientCode, oldFunnelName, destFunnel.name, currentUser?.name, currentUser?.id);
      const postSaleClient: Client = {
        id: targetLead.id,
        masterId: (targetLead.masterId || targetVenue?.masterId || scopedMasterId) || undefined,
        code: clientCode,
        name: targetLead.name,
        payerName: (targetLead as any).payerName || targetLead.name,
        payerPhone: targetLead.phone,
        birthdayPersonName: (targetLead as any).birthdayPersonName || targetLead.name,
        eventType: targetLead.eventType || '',
        eventDate: targetLead.partyDate || (targetLead as any).eventDate || today,
        guestCount: (targetLead as any).guestCount || targetLead.estimatedGuests || 150,
        packageSold: (targetLead as any).packageSold || 'Pacote Padrão',
        dealValue: targetLead.dealValue || 0,
        contractDate: (targetLead as any).contractDate || today,
        stage: (defaultStage as any) || 'onboarding',
        venueId: targetVenueId || targetLead.venueId || '',
        venueName: targetVenue?.name || targetLead.venueName || '',
        commercialLeadId: targetLead.id,
        contractStatus: 'contrato_assinado',
        activities: [handoverAct],
        createdAt: targetLead.createdAt || now,
        updatedAt: today,
      };
      setClients(prev => {
        const idx = prev.findIndex(c => c.id === targetLead.id || c.commercialLeadId === targetLead.id);
        if (idx >= 0) {
          const copy = [...prev];
          copy[idx] = { ...copy[idx], stage: (defaultStage as any) || copy[idx].stage };
          return copy;
        }
        return [postSaleClient, ...prev];
      });
      clientService.upsert(postSaleClient).catch(err => console.error('Erro ao sincronizar cliente pós-venda:', err));
      if (isSupabaseConfigured) {
        leadService.addActivity(postSaleClient.id, handoverAct).catch(() => { });
      }
    }

    if (isSupabaseConfigured) {
      await leadService.upsert({
        id: leadId,
        funnelId: destinationFunnelId,
        stage: defaultStage,
        venueId: nextVenueId,
        group: isDestPostSale ? 'Pós-Venda' : 'Comercial',
        isClient: isDestPostSale ? true : false,
        tags: cleanTags,
        code: fixedCode,
      }).catch(err => console.error('Erro ao realocar lead no Supabase:', err));

      leadService.addActivity(leadId, activity).catch(err => console.error('Erro ao registrar atividade:', err));
      // Jornada do lead: a troca de funil também é uma passagem de etapa
      const masterId = targetLead.masterId || scopedMasterId;
      if (masterId) {
        leadService.recordStageChange({
          masterId,
          leadId,
          funnelId: destinationFunnelId,
          stageId: defaultStage,
          stageName: destFunnel.stages?.find(s => s.id === defaultStage)?.name,
          movedById: currentUser?.id,
          movedByName: currentUser?.name,
        }).catch(() => { });
      }
    }
    return true;
  };

  const reassignMultipleLeadsFunnel = async (
    leadIds: string[],
    destinationFunnelId: string,
    stageId?: string
  ): Promise<{ successCount: number; failedCount: number }> => {
    let successCount = 0;
    let failedCount = 0;

    for (const id of leadIds) {
      const ok = await reassignLeadFunnel(id, destinationFunnelId, stageId);
      if (ok) successCount++;
      else failedCount++;
    }
    return { successCount, failedCount };
  };

  // ── Unconfigured Sources Warning ───────────────────────────────────────────
  const unconfiguredSources = useMemo(() => {
    const validFunnelIds = new Set(scopedFunnels.map(f => f.id));
    return scopedSources.filter(s => {
      if (s.status === 'inactive' || isCallsOnlySource(s)) return false;
      // Se estiver filtrado por casa, verifica apenas as origens dessa casa
      if (activeVenueId && activeVenueId !== 'all' && activeVenueId !== 'multi' && s.venueId && s.venueId !== activeVenueId) {
        return false;
      }
      return !s.funnelId || s.funnelId === '' || !validFunnelIds.has(s.funnelId);
    });
  }, [scopedSources, scopedFunnels, activeVenueId]);

  const hasUnconfiguredSources = unconfiguredSources.length > 0;
  const unconfiguredSourcesCount = unconfiguredSources.length;

  // ── Sources CRUD ───────────────────────────────────────────────────────────

  const addSource = async (data: Omit<Source, 'id' | 'createdAt' | 'updatedAt'>): Promise<string> => {
    const id = generateUuid();
    const effectiveVenueId = (data.venueId && data.venueId !== 'all')
      ? data.venueId
      : (activeVenueId && activeVenueId !== 'all' ? activeVenueId : (scopedVenues[0]?.id || ''));

    // Funil na Origem é OPCIONAL
    const isValidUuid = (v?: string | null) => Boolean(v && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v));
    const resolvedFunnelId = (data.funnelId && isValidUuid(data.funnelId)) ? data.funnelId : '';

    const newSource: Source = {
      ...data,
      id,
      venueId: effectiveVenueId,
      funnelId: resolvedFunnelId,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };

    setSources(prev => {
      const updated = [newSource, ...prev];
      safeLocalStorageSet(STORAGE_KEY_SOURCES, JSON.stringify(updated));
      return updated;
    });

    await sourceService.upsert(newSource);

    // Regra F5: Ao vincular uma origem a um funil de Pós-Venda, ativa automaticamente a etapa de Entrada do Cliente
    if (resolvedFunnelId) {
      const targetF = funnels.find(f => f.id === resolvedFunnelId);
      const isPostSale = targetF?.isPostSale || targetF?.category === 'Pós-Venda' || targetF?.category === 'pos_venda';
      if (isPostSale && targetF && targetF.isEntryStageActive === false) {
        updateFunnel(targetF.id, { isEntryStageActive: true });
      }
    }

    return id;
  };

  const updateSource = async (id: string, data: Partial<Source>) => {
    setSources(prev => {
      const updated = prev.map(s => s.id === id ? { ...s, ...data, updatedAt: new Date().toISOString() } : s);
      safeLocalStorageSet(STORAGE_KEY_SOURCES, JSON.stringify(updated));
      return updated;
    });

    const target = sources.find(s => s.id === id);
    if (target) {
      await sourceService.upsert({ ...target, ...data, id });
    }

    // Regra F5: Ao vincular/alterar origem para um funil de Pós-Venda, ativa automaticamente a entrada
    const effectiveFunnelId = data.funnelId || target?.funnelId;
    if (effectiveFunnelId) {
      const targetF = funnels.find(f => f.id === effectiveFunnelId);
      const isPostSale = targetF?.isPostSale || targetF?.category === 'Pós-Venda' || targetF?.category === 'pos_venda';
      if (isPostSale && targetF && targetF.isEntryStageActive === false) {
        updateFunnel(targetF.id, { isEntryStageActive: true });
      }
    }
  };

  const deleteSource = async (id: string) => {
    const targetSource = sources.find(s => s.id === id);
    if (targetSource) {
      const config = (targetSource.configuration as any) || {};
      const instanceToken = targetSource.whatsappInstanceId || config.instanceToken || config.token || config.instanceKey;
      if (instanceToken && (targetSource.type === 'whatsapp_api' || (targetSource as any).type === 'whatsapp')) {
        if (await uazapiService.isSessionPaused(instanceToken, config.sessionPaused)) throw new Error(PAUSED_SESSION_MSG);
        try {
          await uazapiService.deleteInstance(instanceToken);
          console.log(`[deleteSource] Instância do WhatsApp removida com sucesso na UAZAPI: ${instanceToken}`);
        } catch (err) {
          console.warn(`[deleteSource] Falha ao excluir instância do WhatsApp na UAZAPI (${instanceToken}):`, err);
        }
      }
    }

    setSources(prev => {
      const updated = prev.filter(s => s.id !== id);
      safeLocalStorageSet(STORAGE_KEY_SOURCES, JSON.stringify(updated));
      return updated;
    });

    await sourceService.delete(id);
  };

  const toggleSourceStatus = async (id: string, active: boolean) => {
    await updateSource(id, { status: active ? 'active' : 'inactive' });
  };

  const deleteDebutanteAccount = async (idOrSlug: string): Promise<void> => {
    // Somente gerentes da casa (admin) e diretoria master têm permissão para excluir aniversariantes
    const canDelete = isUserDirector(currentUser) || currentUser?.role === 'admin';
    if (!canDelete) {
      toast.warning('Apenas gerentes e diretoria master possuem permissão para excluir aniversariantes.');
      return;
    }

    const targetDeb = debutantes.find(d => d.id === idOrSlug || d.slug === idOrSlug);
    const targetName = targetDeb?.name;

    // Registra imediatamente no conjunto anti-flicker
    if (targetDeb) {
      deletedDebutanteIdsRef.current.add(targetDeb.id);
      deletedDebutanteIdsRef.current.add(targetDeb.slug);
    }
    deletedDebutanteIdsRef.current.add(idOrSlug);

    // PRESERVAÇÃO COMERCIAL: Mantém os leads e indicações no CRM com o nome da debutante indicadora preservado
    setLeads(prev => {
      const updated = prev.map(l => {
        if (l.debutanteId === idOrSlug || (targetDeb && l.debutanteId === targetDeb.id) || l.debutanteSlug === idOrSlug) {
          return {
            ...l,
            debutanteId: '',
            debutanteName: l.debutanteName || targetName || 'Aniversariante',
          };
        }
        return l;
      });
      persistLeadsSoon(updated);
      return updated;
    });

    setDebutantes(prev => {
      const updated = prev.filter(d => d.id !== idOrSlug && d.slug !== idOrSlug);
      safeLocalStorageSet(STORAGE_KEY_DEBUTANTES, JSON.stringify(updated));
      return updated;
    });

    await debutanteService.delete(idOrSlug);
  };

  const setDebutanteStatus = (idOrSlug: string, status: 'active' | 'inactive') => {
    setDebutantes(prev => {
      const updated = prev.map(d => (d.id === idOrSlug || d.slug === idOrSlug) ? { ...d, status } : d);
      safeLocalStorageSet(STORAGE_KEY_DEBUTANTES, JSON.stringify(updated));
      return updated;
    });

    debutanteService.setStatus(idOrSlug, status);
  };

  const toggleDebutanteStatus = (idOrSlug: string) => {
    const current = debutantes.find(d => d.id === idOrSlug || d.slug === idOrSlug);
    const nextStatus = (current?.status === 'inactive') ? 'active' : 'inactive';
    setDebutanteStatus(idOrSlug, nextStatus);
  };

  const updateDebutanteModuleToggle = (id: string, hasJourneyEnabled: boolean) => {
    updateDebutanteAccount(id, { hasJourneyEnabled });
  };

  const updateDebutanteMilestones = (id: string, milestones: Milestone[]) => {
    updateDebutanteAccount(id, { milestones });
  };

  const updateDebutanteVipRewards = (id: string, vipRewards: VipReward[]) => {
    updateDebutanteAccount(id, { vipRewards });
  };

  const markWelcomeVideoSeen = (slugOrId: string) => {
    setDebutantes(prev => prev.map(d => {
      if (d.slug === slugOrId || d.id === slugOrId) {
        return { ...d, hasSeenWelcomeVideo: true };
      }
      return d;
    }));
  };

  // ── Clientes & Pós-Venda (F5 System) ────────────────────────────────────────

  const addClient = (clientData: Partial<Client>): string => {
    const id = clientData.id || generateUuid();
    const code = clientData.code || generateClientCode();
    const payerName = clientData.payerName?.trim() || '';
    const birthdayPersonName = clientData.birthdayPersonName?.trim() || clientData.name?.trim() || '';
    const formattedClientName = (payerName && birthdayPersonName && payerName.toLowerCase() !== birthdayPersonName.toLowerCase())
      ? `${payerName} • ${birthdayPersonName}`
      : (birthdayPersonName || payerName || 'Novo Cliente');
    const targetVenueId = clientData.venueId || activeVenueId || venues[0]?.id || '';
    const venueObj = venues.find(v => v.id === targetVenueId);

    const newClient: Client = {
      id,
      code,
      name: formattedClientName,
      payerName: payerName || (birthdayPersonName ? `${birthdayPersonName} (Responsável)` : 'Responsável'),
      payerRelationship: clientData.payerRelationship || 'mother',
      payerCpf: clientData.payerCpf || '',
      payerPhone: clientData.payerPhone || '',
      payerEmail: clientData.payerEmail || '',
      payerAddress: clientData.payerAddress || '',
      payerNeighborhood: clientData.payerNeighborhood || '',
      payerCity: clientData.payerCity || '',
      masterId: (clientData.masterId || venueObj?.masterId || (venueObj as any)?.master_id || scopedMasterId) || undefined,
      birthdayPersonName: birthdayPersonName || payerName,
      birthdayPersonAge: Number(clientData.birthdayPersonAge) || 0,
      birthdayPersonBirthdate: clientData.birthdayPersonBirthdate || '',
      eventType: clientData.eventType || '',
      eventDate: clientData.eventDate || '',
      eventTime: clientData.eventTime || '',
      guestCount: Number(clientData.guestCount) || 0,
      venueId: targetVenueId,
      venueName: venueObj?.name || 'Negócio Principal',
      packageSold: clientData.packageSold || '',
      dealValue: clientData.dealValue || 0,
      contractDate: clientData.contractDate || new Date().toISOString().split('T')[0],
      paymentTerms: clientData.paymentTerms || '',
      paymentStatus: clientData.paymentStatus || 'up_to_date',
      funnelId: clientData.funnelId,
      stage: clientData.stage || 'onboarding',
      assignedSuccessManagerId: clientData.assignedSuccessManagerId || currentUser?.id,
      assignedSuccessManagerName: clientData.assignedSuccessManagerName || currentUser?.name,
      debutanteId: clientData.debutanteId || null,
      debutanteSlug: clientData.debutanteSlug || null,
      commercialLeadId: clientData.commercialLeadId,
      commercialLeadCode: clientData.commercialLeadCode,
      commercialHistory: clientData.commercialHistory,
      contractTitle: clientData.contractTitle,
      contractId: clientData.contractId,
      migratedToContractId: clientData.migratedToContractId || (clientData as any).migrated_to_contract_id,
      contacts: clientData.contacts || [],
      notes: clientData.notes || '',
      documents: clientData.documents || [],
      activities: clientData.activities || [
        {
          id: generateUuid(),
          type: 'status_change',
          description: 'Cliente cadastrado no Pós-Venda.',
          createdAt: new Date().toISOString(),
          createdBy: currentUser?.name || 'Administrador',
        }
      ],
      createdAt: new Date().toISOString().split('T')[0],
      updatedAt: new Date().toISOString().split('T')[0],
    };

    setClients(prev => {
      const updated = [newClient, ...prev];
      safeLocalStorageSet(STORAGE_KEY_CLIENTS, JSON.stringify(updated));
      return updated;
    });

    clientService.upsert(newClient);
    return id;
  };

  const updateClient = (id: string, updates: Partial<Client>) => {
    if (!canWriteSector('pos_venda')) return;
    // Campos conectados ao contrato: replica nos outros cards do mesmo contrato, no contato, na agenda e no titulo
    const linkedMaster = currentUserRef.current?.masterId || currentUserRef.current?.id || '';
    if (linkedMaster && isUuid(id)) {
      contractService.syncLinkedCardFields({ masterId: linkedMaster, clientId: id, updates: updates as Record<string, any> }).then(res => {
        if (res.siblingIds.length === 0) return;
        const sibs = new Set(res.siblingIds);
        const patchCamel: Partial<Client> = {};
        for (const k of ['birthdayPersonName', 'payerName', 'payerPhone', 'payerEmail', 'payerCpf', 'payerAddress', 'eventDate', 'eventTime', 'guestCount', 'eventType', 'packageSold', 'contractTitle'] as const) {
          if ((updates as any)[k] !== undefined) (patchCamel as any)[k] = (updates as any)[k];
        }
        if (updates.birthdayPersonName) patchCamel.name = updates.birthdayPersonName;
        if (res.patch.contract_title) patchCamel.contractTitle = res.patch.contract_title;
        setClients(prev => {
          const next = prev.map(c => (sibs.has(c.id) ? { ...c, ...patchCamel } : c));
          safeLocalStorageSet(STORAGE_KEY_CLIENTS, JSON.stringify(next));
          return next;
        });
        window.dispatchEvent(new Event('f5:contracts-changed'));
      }).catch(() => { });
    }
    setClients(prev => {
      const updated = prev.map(c => {
        if (c.id === id) {
          const mod: Client = {
            ...c,
            ...updates,
            name: updates.birthdayPersonName || updates.name || c.name,
            updatedAt: new Date().toISOString().split('T')[0],
          };
          void clientService.upsert(mod).then(ok => { if (!ok) toast.error('A alteração não foi salva no banco. Recarregue a página e tente de novo.', { id: 'ficha-save' }); });
          return mod;
        }
        return c;
      });
      safeLocalStorageSet(STORAGE_KEY_CLIENTS, JSON.stringify(updated));
      return updated;
    });
  };

  const deleteClient = (id: string) => {
    if (!canWriteSector('pos_venda')) return;
    setClients(prev => {
      const updated = prev.filter(c => c.id !== id);
      safeLocalStorageSet(STORAGE_KEY_CLIENTS, JSON.stringify(updated));
      return updated;
    });
    setDebutantes(prev => {
      const updated = prev.filter(d => d.id !== id);
      safeLocalStorageSet(STORAGE_KEY_DEBUTANTES, JSON.stringify(updated));
      return updated;
    });
    setLeads(prev => {
      const updated = prev.filter(l => l.id !== id);
      persistLeadsSoon(updated);
      return updated;
    });
    clientService.delete(id);
    debutanteService.delete(id).catch(() => { });
    leadService.delete(id).catch(() => { });
  };

  const deleteMultipleClients = async (clientIds: string[]) => {
    if (!clientIds || clientIds.length === 0) return;
    const isMasterOrAdmin = isUserDirector(currentUser) || currentUser?.role === 'admin' || currentUser?.isDev || currentUser?.role === 'pos_venda';
    if (!isMasterOrAdmin) {
      toast.warning('Permissão negada: apenas responsáveis autorizados podem excluir clientes.');
      return;
    }

    const idSet = new Set(clientIds);
    setClients(prev => {
      const updated = prev.filter(c => !idSet.has(c.id));
      safeLocalStorageSet(STORAGE_KEY_CLIENTS, JSON.stringify(updated));
      return updated;
    });
    setDebutantes(prev => {
      const updated = prev.filter(d => !idSet.has(d.id));
      safeLocalStorageSet(STORAGE_KEY_DEBUTANTES, JSON.stringify(updated));
      return updated;
    });
    setLeads(prev => {
      const updated = prev.filter(l => !idSet.has(l.id));
      persistLeadsSoon(updated);
      return updated;
    });

    for (const id of clientIds) {
      clientService.delete(id);
      debutanteService.delete(id).catch(() => { });
      leadService.delete(id).catch(() => { });
    }
  };

  const updateClientStage = (id: string, stage: ClientStage) => {
    if (!canWriteSector('pos_venda')) return;
    let clientFound = false;
    setClients(prev => {
      const updated = prev.map(c => {
        if (c.id === id) {
          clientFound = true;
          const stageLabels: Record<ClientStage, string> = {
            new_lead: 'Entrada do Cliente',
            entry: 'Entrada do Cliente',
            onboarding: 'Onboarding & Boas-Vindas',
            planning: 'Planejamento & Cronograma',
            suppliers: 'Definição de Fornecedores',
            final_alignment: 'Alinhamento Final',
            party_day: 'Semana do Evento',
            completed: 'Festa Realizada',
            archived: 'Arquivado',
            lost: 'Cancelado / Perdido',
          };
          const newActivity: ClientActivity = {
            id: generateUuid(),
            type: 'status_change',
            description: `Avançou para a etapa "${stageLabels[stage] || stage}".`,
            createdAt: new Date().toISOString(),
            createdBy: currentUser?.name || 'Administrador',
          };
          const mod: Client = {
            ...c,
            stage,
            activities: [newActivity, ...(c.activities || [])],
            updatedAt: new Date().toISOString().split('T')[0],
          };
          if (pendingClientStageRef.current.get(id) !== stage) {
            pendingClientStageRef.current.set(id, stage);
            clientService.upsert(mod)
              .then(() => {
                // Alinha a esteira do contrato (somente a colocacao deste funil)
                contractService.syncPlacementFromClient({
                  clientId: id,
                  commercialLeadId: c.commercialLeadId,
                  funnelId: c.funnelId,
                  stageId: stage,
                  masterId: c.masterId || currentUserRef.current?.masterId || currentUserRef.current?.id || '',
                });
                // Mantem o valor otimista por um instante para o evento Realtime desta propria gravacao nao reverter
                setTimeout(() => {
                  if (pendingClientStageRef.current.get(id) === stage) pendingClientStageRef.current.delete(id);
                }, 2500);
              })
              .catch(err => {
                pendingClientStageRef.current.delete(id);
                console.error('[updateClientStage] Falha ao gravar etapa:', err);
                toast.error('Nao foi possivel salvar a mudanca de etapa. O card sera restaurado.');
                const activeMaster = currentUserRef.current?.masterId || currentUserRef.current?.id;
                clientService.getAll(activeMaster || undefined).then(fresh => setClients(fresh)).catch(() => { });
              });
          }
          return mod;
        }
        return c;
      });
      if (clientFound) {
        safeLocalStorageSet(STORAGE_KEY_CLIENTS, JSON.stringify(updated));
      }
      return updated;
    });

    // Se não for encontrado na tabela de clientes, pode ser um lead alocado em funil pós-venda
    if (!clientFound) {
      const lead = leads.find(l => l.id === id);
      if (lead) {
        updateLeadData(id, { stage: stage as any });
        leadService.update(id, { stage: stage as any }).catch(err => {
          console.warn('[updateClientStage] Erro ao sincronizar estágio do lead de pós-venda:', err);
        });
      }
    }
  };

  const addClientNote = (id: string, noteText: string) => {
    if (!canWriteSector('pos_venda')) return;
    if (!noteText.trim()) return;
    setClients(prev => {
      const updated = prev.map(c => {
        if (c.id === id) {
          const newActivity: ClientActivity = {
            id: generateUuid(),
            type: 'note',
            description: noteText.trim(),
            createdAt: new Date().toISOString(),
            createdBy: currentUser?.name || 'Equipe de Sucesso',
          };
          const mod: Client = {
            ...c,
            activities: [newActivity, ...c.activities],
            updatedAt: new Date().toISOString().split('T')[0],
          };
          clientService.upsert(mod);
          return mod;
        }
        return c;
      });
      safeLocalStorageSet(STORAGE_KEY_CLIENTS, JSON.stringify(updated));
      return updated;
    });
  };

  const addClientDocument = (id: string, doc: Omit<ClientDocument, 'id' | 'uploadedAt'>) => {
    if (!canWriteSector('pos_venda')) return;
    setClients(prev => {
      const updated = prev.map(c => {
        if (c.id === id) {
          const newDoc: ClientDocument = {
            ...doc,
            id: generateUuid(),
            uploadedAt: new Date().toISOString().split('T')[0],
          };
          const newActivity: ClientActivity = {
            id: generateUuid(),
            type: 'document_uploaded',
            description: `Documento anexado: ${doc.title}`,
            createdAt: new Date().toISOString(),
            createdBy: currentUser?.name || 'Administrador',
          };
          const mod: Client = {
            ...c,
            documents: [newDoc, ...(c.documents || [])],
            activities: [newActivity, ...c.activities],
            updatedAt: new Date().toISOString().split('T')[0],
          };
          clientService.upsert(mod);
          return mod;
        }
        return c;
      });
      safeLocalStorageSet(STORAGE_KEY_CLIENTS, JSON.stringify(updated));
      return updated;
    });
  };

  const linkClientDebutante = (clientId: string, debutanteId: string | null) => {
    let debSlug: string | null = null;
    if (debutanteId) {
      const targetDeb = debutantes.find(d => d.id === debutanteId);
      debSlug = targetDeb?.slug || null;
    }

    setClients(prev => {
      const updated = prev.map(c => {
        if (c.id === clientId) {
          const newActivity: ClientActivity = {
            id: generateUuid(),
            type: 'debutante_linked',
            description: debutanteId
              ? `Vinculado ao App de Lista de Convidados (/app/${debSlug || debutanteId}).`
              : 'Desvinculado do App de Lista de Convidados.',
            createdAt: new Date().toISOString(),
            createdBy: currentUser?.name || 'Administrador',
          };
          const mod: Client = {
            ...c,
            debutanteId,
            debutanteSlug: debSlug,
            activities: [newActivity, ...c.activities],
            updatedAt: new Date().toISOString().split('T')[0],
          };
          clientService.upsert(mod);
          return mod;
        }
        return c;
      });
      safeLocalStorageSet(STORAGE_KEY_CLIENTS, JSON.stringify(updated));
      return updated;
    });
  };

  const addClientUpsellSale = (clientId: string, sale: Omit<import('../types/admin').ClientUpsellSale, 'id' | 'clientId' | 'createdAt'>) => {
    // Venda no pós-venda (upsell) respeita o processo de venda do espaço: vira um registro de contrato em nome de quem vendeu,
    // sem criar novo cartão no pós-venda (o cliente já está lá)
    const baseClient = clients.find(c => c.id === clientId);
    const upsellMaster = baseClient?.masterId || scopedMasterId || currentUser?.masterId || currentUser?.id;
    const upsellVenue = sale.venueId || baseClient?.venueId;
    if (isSupabaseConfigured && baseClient && upsellMaster && upsellVenue && Number(sale.value) > 0) {
      const sellerId = sale.responsibleId || currentUser?.id;
      const sellerName = sale.responsibleName || currentUser?.name || 'Equipe de Sucesso';
      const total = Number(sale.value) || 0;
      const title = `${baseClient.contractTitle || baseClient.name} – ${sale.title}`.trim();
      void contractService.createContract({
        masterId: upsellMaster,
        clientId,
        venueId: upsellVenue,
        venueName: baseClient.venueName,
        contractTitle: title,
        title,
        eventTitle: title,
        eventType: baseClient.eventType || undefined,
        eventDate: baseClient.eventDate || baseClient.partyDate || undefined,
        closedAt: sale.saleDate || new Date().toISOString().split('T')[0],
        packageName: sale.title,
        dealValue: total,
        totalAmount: total,
        balanceAmount: total,
        paymentTerms: sale.paymentMethod || 'Venda adicional (upsell)',
        approvalStatus: 'pending_approval',
        targetPosSaleFunnelIds: [],
        closerId: sellerId && isUuid(sellerId) ? sellerId : undefined,
        closerName: sellerName,
        clientSnapshot: { name: baseClient.payerName || baseClient.name, phone: baseClient.payerPhone, email: baseClient.payerEmail, cpf: baseClient.payerCpf, capturedAt: new Date().toISOString() },
        commercialFieldsSnapshot: { upsell: { clientId, title: sale.title, category: sale.category }, capturedAt: new Date().toISOString() },
      } as any).then(async created => {
        if (created && postSaleMode === 'client_only') {
          await contractService.finalizeContract({ contractId: created.id, masterId: upsellMaster, plan: null }).catch(() => { });
        }
      }).catch(err => {
        console.error('Erro ao registrar o contrato do upsell:', err);
        toast.error('A venda adicional foi registrada, mas o contrato dela não. Avise o suporte.');
      });
    }
    setClients(prev => {
      const updated = prev.map(c => {
        if (c.id === clientId) {
          const now = new Date();
          const resolvedDate = sale.saleDate || now.toISOString().split('T')[0];
          const resolvedTime = sale.saleTime || `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
          const resolvedSoldAt = sale.soldAt || `${resolvedDate}T${resolvedTime}:00`;
          const resolvedSellerId = sale.responsibleId || currentUser?.id;
          const resolvedSellerName = sale.responsibleName || currentUser?.name || 'Equipe de Sucesso';

          const newUpsell: import('../types/admin').ClientUpsellSale = {
            ...sale,
            id: generateUuid(),
            clientId,
            venueId: sale.venueId || c.venueId,
            saleDate: resolvedDate,
            saleTime: resolvedTime,
            soldAt: resolvedSoldAt,
            responsibleId: resolvedSellerId,
            responsibleName: resolvedSellerName,
            createdAt: now.toISOString(),
          };
          const baseContract = c.baseContractValue !== undefined ? c.baseContractValue : (c.dealValue || 0);
          const currentUpsells = c.upsellSales || [];
          const newUpsells = [newUpsell, ...currentUpsells];
          const totalUpsellValue = newUpsells.reduce((acc, s) => acc + (Number(s.value) || 0), 0);
          const newTotalDealValue = baseContract + totalUpsellValue;

          const formattedVal = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(sale.value);
          const newActivity: ClientActivity = {
            id: generateUuid(),
            type: 'upsell_added',
            description: `Venda adicional (Upsell) registrada às ${resolvedTime} por ${resolvedSellerName}: "${sale.title}" no valor de ${formattedVal}.`,
            createdAt: now.toISOString(),
            createdBy: resolvedSellerName,
          };

          const mod: Client = {
            ...c,
            baseContractValue: baseContract,
            upsellSales: newUpsells,
            dealValue: newTotalDealValue,
            activities: [newActivity, ...c.activities],
            updatedAt: new Date().toISOString().split('T')[0],
          };
          clientService.upsert(mod);
          return mod;
        }
        return c;
      });
      safeLocalStorageSet(STORAGE_KEY_CLIENTS, JSON.stringify(updated));
      return updated;
    });
  };

  const updateClientUpsellSale = (clientId: string, saleId: string, updates: Partial<import('../types/admin').ClientUpsellSale>) => {
    setClients(prev => {
      const updated = prev.map(c => {
        if (c.id === clientId) {
          const currentUpsells = c.upsellSales || [];
          const newUpsells = currentUpsells.map(s => s.id === saleId ? { ...s, ...updates } : s);
          const baseContract = c.baseContractValue !== undefined ? c.baseContractValue : (c.dealValue || 0);
          const totalUpsellValue = newUpsells.reduce((acc, s) => acc + (Number(s.value) || 0), 0);
          const newTotalDealValue = baseContract + totalUpsellValue;

          const mod: Client = {
            ...c,
            baseContractValue: baseContract,
            upsellSales: newUpsells,
            dealValue: newTotalDealValue,
            updatedAt: new Date().toISOString().split('T')[0],
          };
          clientService.upsert(mod);
          return mod;
        }
        return c;
      });
      safeLocalStorageSet(STORAGE_KEY_CLIENTS, JSON.stringify(updated));
      return updated;
    });
  };

  const deleteClientUpsellSale = (clientId: string, saleId: string) => {
    setClients(prev => {
      const updated = prev.map(c => {
        if (c.id === clientId) {
          const currentUpsells = c.upsellSales || [];
          const targetUpsell = currentUpsells.find(s => s.id === saleId);
          const newUpsells = currentUpsells.filter(s => s.id !== saleId);
          const baseContract = c.baseContractValue !== undefined ? c.baseContractValue : (c.dealValue || 0);
          const totalUpsellValue = newUpsells.reduce((acc, s) => acc + (Number(s.value) || 0), 0);
          const newTotalDealValue = baseContract + totalUpsellValue;

          const newActivity: ClientActivity = {
            id: generateUuid(),
            type: 'upsell_removed',
            description: `Venda adicional (Upsell) removida: "${targetUpsell?.title || 'Serviço'}".`,
            createdAt: new Date().toISOString(),
            createdBy: currentUser?.name || 'Equipe de Sucesso',
          };

          const mod: Client = {
            ...c,
            baseContractValue: baseContract,
            upsellSales: newUpsells,
            dealValue: newTotalDealValue,
            activities: [newActivity, ...c.activities],
            updatedAt: new Date().toISOString().split('T')[0],
          };
          clientService.upsert(mod);
          return mod;
        }
        return c;
      });
      safeLocalStorageSet(STORAGE_KEY_CLIENTS, JSON.stringify(updated));
      return updated;
    });
  };

  const addParticipantToLead = (
    lead: Lead,
    collaboratorId: string,
    collaboratorName: string,
    collaboratorRole: AdminRole,
    collaboratorAvatarUrl: string | undefined,
    action: string
  ): LeadParticipant[] => {
    const participant: LeadParticipant = {
      id: `part_${Date.now()}_${Math.random().toString(36).substr(2, 6)}`,
      collaboratorId,
      collaboratorName,
      collaboratorRole,
      collaboratorAvatarUrl,
      action,
      timestamp: new Date().toISOString(),
    };
    return [...(lead.participants || []), participant];
  };

  const syncDebutanteLeadStats = (debutanteId: string, currentUpdatedLeads?: Lead[]) => {
    if (!debutanteId) return;
    setDebutantes(prev => prev.map(d => {
      if (d.id !== debutanteId) return d;

      const leadSource = currentUpdatedLeads || leads;
      const debLeads = leadSource.filter(l => l.debutanteId === debutanteId);
      const validCount = debLeads.filter(l => l.isValidated).length;
      const salesCount = debLeads.filter(l => {
        const s = l.stage as string;
        return s === 'contract_signed' || s === 'deal_closed' || s === 'contrato_fechado';
      }).length;
      const progress = d.totalTargetReferrals > 0
        ? Math.min(100, Math.round((validCount / d.totalTargetReferrals) * 100))
        : 0;

      // Update matching referrals inside the debutante account
      const updatedReferrals = (d.referrals || []).map(ref => {
        const matchingLead = debLeads.find(l =>
          l.id === ref.id ||
          (l.phone && ref.phone && l.phone.replace(/\D/g, '') === ref.phone.replace(/\D/g, '')) ||
          (l.name && ref.name && l.name.toLowerCase() === ref.name.toLowerCase())
        );
        if (matchingLead) {
          const s = matchingLead.stage as string;
          const isSale = s === 'contract_signed' || s === 'deal_closed' || s === 'contrato_fechado';
          return {
            ...ref,
            status: (isSale || matchingLead.isValidated) ? ('validated' as const) : ref.status,
            pointsGranted: (isSale || matchingLead.isValidated) ? 1 : ref.pointsGranted,
            convertedToSale: isSale,
            saleValue: isSale ? matchingLead.dealValue : undefined,
          };
        }
        return ref;
      });

      const updatedAccount: DebutanteAccount = {
        ...d,
        validReferrals: validCount,
        convertedReferralSales: salesCount,
        journeyProgressPercentage: progress,
        referrals: updatedReferrals,
      };

      try {
        const stored = localStorage.getItem(STORAGE_KEY_DEBUTANTES);
        if (stored) {
          const parsed = JSON.parse(stored);
          const next = parsed.map((item: any) => item.id === d.id ? updatedAccount : item);
          safeLocalStorageSet(STORAGE_KEY_DEBUTANTES, JSON.stringify(next));
        }
      } catch (e) {
        // ignore
      }

      if (isSupabaseConfigured) {
        debutanteService.upsert({
          id: d.id,
          validReferrals: validCount,
          convertedReferralSales: salesCount,
          journeyProgressPercentage: progress,
          referrals: updatedReferrals,
        }).catch(err => console.error('Erro ao sincronizar debutante no Supabase:', err));
      }

      return updatedAccount;
    }));
  };

  // Lead perdido/recusado: apaga tarefas e compromissos ainda em aberto (os concluídos ficam como histórico).
  const purgePendingWorkForLead = (leadId: string) => {
    setTasks(prev => prev.filter(t => t.leadId !== leadId || TASK_CLOSED_STATUSES.includes(String(t.status))));
    setAppointments(prev => prev.filter(a => a.leadId !== leadId || !APPOINTMENT_PENDING_STATUSES.includes(String(a.status))));
    if (isSupabaseConfigured && scopedMasterId) {
      void taskService.deletePendingByLead(leadId, scopedMasterId);
      void appointmentService.deletePendingByLead(leadId);
    }
  };

  // Perda exige motivo por escrito: sem ele, a etapa não muda e o pedido entra nesta fila
  const [lossPrompts, setLossPrompts] = useState<Array<{ leadId: string; stage: CrmStage }>>([]);

  const isLossStage = (lead: Lead | undefined, stageId: string): boolean => {
    const funnel = funnels.find(f => f.id === lead?.funnelId || f.name === lead?.funnelId);
    return funnel?.stages?.find(s => s.id === stageId)?.isLoss === true
      || ['lost', 'recusado', 'perdido', 'cancelado'].includes(stageId);
  };

  const isCommercialWonStage = (lead: Lead, stageId: string): boolean => {
    const funnel = funnels.find(f => f.id === lead.funnelId || f.name === lead.funnelId);
    if (funnel?.isPostSale) return false;
    return funnel?.stages?.find(s => s.id === stageId)?.isWon === true
      || ['contract_signed', 'deal_closed', 'contrato_fechado', 'ganho'].includes(stageId);
  };

  // Contrato excluído em fechamento: a tela acompanha o banco na hora, sem depender do aviso em tempo real
  useEffect(() => {
    const onSaleUndone = (event: Event) => {
      const { leadId, stageId, funnelId } = (event as CustomEvent<{ leadId?: string; stageId?: string; funnelId?: string }>).detail || {};
      if (leadId && stageId && funnelId) {
        setLeads(prev => {
          const list = prev.map(l => {
            if (l.id !== leadId) return l;
            const customFieldValues = { ...(l.customFieldValues || {}) } as Record<string, any>;
            delete customFieldValues.closingStatus;
            return { ...l, stage: stageId as CrmStage, funnelId, customFieldValues };
          });
          leadsRef.current = list;
          persistLeadsSoon(list);
          return list;
        });
      }
      const masterId = currentUser?.masterId || currentUser?.id;
      void clientService.getAll(masterId || undefined).then(list => {
        if (list.length === 0) return;
        setClients(list);
        safeLocalStorageSet(STORAGE_KEY_CLIENTS, JSON.stringify(list));
      });
    };
    window.addEventListener('f5:sale-undone', onSaleUndone);
    return () => window.removeEventListener('f5:sale-undone', onSaleUndone);
  }, [currentUser?.id, currentUser?.masterId]);

  // Especialista do contrato é o marcado no lead; quem clicou só vale quando o lead não tem especialista
  const contractSpecialist = (lead: Lead) => {
    if (!lead.closerId) return { closerId: currentUser?.id || undefined, closerName: currentUser?.name || 'Administrador', closerEmail: currentUser?.email || undefined };
    const person = collaborators.find(c => c.id === lead.closerId);
    return { closerId: lead.closerId, closerName: lead.closerName || person?.name || 'Especialista', closerEmail: person?.email || undefined };
  };

  // Venda desfeita pelo funil: leads liberados para sair do Ganho e a versão atual da mudança de etapa
  const releasedSalesRef = React.useRef<Set<string>>(new Set());
  const updateLeadStageRef = React.useRef<((leadId: string, newStage: CrmStage, lossReason?: string, boardFunnelId?: string) => void) | null>(null);

  // Tirar do Ganho desfaz a venda: o pré-contrato é excluído junto. Contrato já aprovado não sai por aqui.
  const undoSaleAndMove = async (lead: Lead, newStage: CrmStage, lossReason?: string, boardFunnelId?: string) => {
    const masterId = lead.masterId || currentUser?.masterId || currentUser?.id || '';
    const sales = await contractService.getSaleContractsByLead(lead.id, masterId);
    if (!sales) { toast.error('Não consegui conferir o contrato deste lead. Tente de novo.'); return; }
    const approved = sales.find(c => c.approved);
    if (approved) {
      toast.warning(`Este lead tem o contrato ${approved.code} já aprovado. Para desfazer, cancele o contrato na Central de Contratos.`);
      return;
    }
    if (sales.length > 0) {
      if (!canUndoSale(currentUser)) {
        toast.warning('Este lead tem um pré-contrato. Somente gerente, diretor ou master pode desfazer a venda.');
        return;
      }
      const codes = sales.map(c => c.code).join(', ');
      if (!window.confirm(`Desfazer a venda? O pré-contrato ${codes} será excluído.`)) return;
      for (const sale of sales) {
        const res = await contractService.deleteClosingContract({
          contractId: sale.id,
          masterId,
          reason: 'Venda desfeita no funil',
          actor: { id: currentUser?.id || '', name: currentUser?.name || 'Gerência', role: String(currentUser?.role) === 'master' ? 'master' : 'diretor' },
        });
        if (!res.success) { toast.error(res.message || 'Não foi possível desfazer a venda.'); return; }
        void leadService.addActivity(lead.id, { leadId: lead.id, timestamp: new Date().toISOString(), type: 'status_change', title: 'Venda desfeita', text: `Pré-contrato ${sale.code} excluído.`, authorName: currentUser?.name || 'Gerência', authorId: currentUser?.id });
      }
      setLeads(prev => prev.map(l => {
        if (l.id !== lead.id) return l;
        const customFieldValues = { ...(l.customFieldValues || {}) } as Record<string, any>;
        delete customFieldValues.closingStatus;
        return { ...l, customFieldValues };
      }));
      window.dispatchEvent(new CustomEvent('f5:sale-undone', { detail: { leadId: lead.id } }));
      window.dispatchEvent(new Event('f5:contracts-changed'));
      toast.success('Venda desfeita.');
    }
    releasedSalesRef.current.add(lead.id);
    // Espera a tela absorver a mudança antes de mover
    setTimeout(() => updateLeadStageRef.current?.(lead.id, newStage, lossReason, boardFunnelId), 100);
  };

  const updateLeadStage = (leadId: string, newStage: CrmStage, lossReason?: string, boardFunnelId?: string) => {
    if (!canWriteLead(leadId)) return;
    const targetLead = leads.find(l => l.id === leadId);

    // Subfunis: a etapa pedida pode levar o lead para o subfunil ou devolvê-lo ao principal
    const familyMove = resolveFamilyMove(funnels, targetLead?.funnelId, newStage, boardFunnelId);
    // Já está no subfunil que representa essa etapa
    if (familyMove.stageId === '') return;
    const changesFunnel = Boolean(targetLead) && familyMove.funnelId !== targetLead?.funnelId;

    // Se o lead já estiver nesta etapa, não faz nada (evita duplicações de atividade)
    if (targetLead && !changesFunnel && targetLead.stage === newStage) {
      return;
    }

    if (targetLead && isCommercialWonStage(targetLead, targetLead.stage) && !isCommercialWonStage(targetLead, newStage) && !releasedSalesRef.current.delete(leadId)) {
      void undoSaleAndMove(targetLead, newStage, lossReason, boardFunnelId);
      return;
    }

    // Ganho só pela tela de fechamento (contratante, data, tipo, valor e proposta aceita): bloqueia arraste em massa e seletores diretos
    if (targetLead && isCommercialWonStage(targetLead, newStage) && !isCommercialWonStage(targetLead, targetLead.stage)) {
      toast.warning('Para marcar como Ganho, mova o lead individualmente e preencha o fechamento da venda.', { id: 'won-guard' });
      return;
    }

    // Automação de evolução: a etapa de destino pode exigir dados; sem eles o lead não avança e a ficha mostra o que falta
    if (targetLead) {
      const destFunnel = funnels.find(f => f.id === (familyMove.funnelId || targetLead.funnelId));
      const missing = leadMissingForStage(targetLead, destFunnel as any, familyMove.stageId || String(newStage));
      // Sair da etapa atual também pode exigir dados (nunca barra a ida para Perdido)
      const originFunnel = funnels.find(f => f.id === targetLead.funnelId);
      const missingToLeave = (familyMove.stageId || String(newStage)) !== targetLead.stage ? leadMissingToLeave(targetLead, originFunnel as any, targetLead.stage, familyMove.stageId || String(newStage)) : [];
      if (missingToLeave.length > 0) {
        const fromName = originFunnel?.stages?.find(st => st.id === targetLead.stage)?.name || String(targetLead.stage);
        window.dispatchEvent(new CustomEvent('f5:stage-blocked', { detail: { leadId, leadName: targetLead.name, stageName: fromName, missing: missingToLeave, mode: 'leave' } }));
        return;
      }
      if (missing.length > 0) {
        const stageName = destFunnel?.stages?.find(st => st.id === (familyMove.stageId || newStage))?.name || String(newStage);
        window.dispatchEvent(new CustomEvent('f5:stage-blocked', { detail: { leadId, leadName: targetLead.name, stageName, missing } }));
        return;
      }
    }

    const toLoss = isLossStage(targetLead, newStage);
    const reason = lossReason?.trim() || '';
    if (toLoss && !reason) {
      setLossPrompts(prev => [...prev.filter(p => p.leadId !== leadId), { leadId, stage: newStage }]);
      return;
    }
    // Motivo vive na própria linha do lead; sair da perda limpa o campo
    const lossPatch = toLoss ? reason : (isLossStage(targetLead, targetLead?.stage || '') ? '' : undefined);
    if (lossPatch !== undefined && isSupabaseConfigured) {
      leadService.saveLossReason(leadId, lossPatch)
        .catch(err => console.error('Erro ao salvar o motivo da perda:', err));
    }

    // Regra F5 System: Não é permitido retornar para "Novo Lead" após ter avançado no funil
    if (targetLead && targetLead.stage !== 'new_lead' && newStage === 'new_lead') {
      toast.warning('Regra do CRM: A coluna "Novo Lead" é exclusivamente uma porta de entrada do sistema. Leads que já avançaram no pipeline não podem retornar para ela.');
      return;
    }

    const stageLabels: Record<string, string> = {
      new_lead: 'Novo Lead',
      in_analysis: 'Em Análise',
      in_negotiation: 'Em Negociação',
      negotiation: 'Em Negociação',
      meeting_scheduled: 'Visita / Reunião Agendada',
      visit_scheduled: 'Visita Agendada',
      proposal_sent: 'Proposta Enviada',
      contract_signed: 'Contrato Fechado',
      deal_closed: 'Contrato Fechado',
      contrato_fechado: 'Contrato Fechado',
      lost: 'Perdido / Recusado',
      won: 'Ganho',
      onboarding: 'Onboarding & Boas-Vindas',
      planning: 'Planejamento & Cronograma',
      suppliers: 'Definição de Fornecedores',
      final_alignment: 'Alinhamento Final',
      party_day: 'Semana da Festa',
      completed: 'Festa Realizada',
      festa_realizada: 'Festa Realizada',
      archived: 'Arquivado',
    };

    const findStageName = (sId: string, funnelId: string | undefined = targetLead?.funnelId): string => {
      if (funnelId) {
        const leadFunnel = funnels.find(f => f.id === funnelId || f.name === funnelId);
        const stageMatch = leadFunnel?.stages?.find(s => s.id === sId);
        if (stageMatch?.name) return stageMatch.name;
      }
      for (const f of funnels) {
        const stageMatch = f.stages?.find(s => s.id === sId);
        if (stageMatch?.name) return stageMatch.name;
      }
      return stageLabels[sId] || sId;
    };

    const oldStageLabel = targetLead ? findStageName(targetLead.stage) : 'Etapa inicial';
    const newStageLabel = findStageName(familyMove.stageId, familyMove.funnelId);

    const author = currentUser?.name || 'Administrador';
    const authorId = currentUser?.id;
    const authorAvatar = currentUser?.avatarUrl;

    const newActivity: LeadActivity = {
      id: generateUuid(),
      leadId,
      timestamp: new Date().toISOString(),
      type: 'status_change',
      title: 'Etapa Alterada',
      text: `Status movido de "${oldStageLabel}" para "${newStageLabel}" por ${author}.${toLoss ? ` Motivo da perda: ${reason}` : ''}`,
      authorName: author,
      authorId: authorId || 'system_bot',
      authorAvatarUrl: authorAvatar || '/logo_f5.png',
    };

    // Regra: Ao mover para qualquer estágio após "Novo Lead" (ex: Em Análise), se não tiver SDR, o usuário assume como SDR.
    // Só quem atende (cargo SDR/Closer). Master, Diretoria e Gerência movem sem virar responsável do lead.
    const authorRole = String(currentUser?.role || '').toLowerCase();
    const authorJobs = (currentUser as any)?.jobRoles as string[] | undefined;
    const authorIsCommercialAgent = Boolean(authorJobs?.includes('comercial:sdr') || authorJobs?.includes('comercial:closer'))
      || (!authorJobs?.length && ['sdr', 'closer', 'crm'].includes(authorRole));
    const authorIsLeadership = ['master', 'admin', 'diretor', 'diretoria', 'gerencia', 'gerente'].includes(authorRole) || Boolean((currentUser as any)?.isDev);
    const shouldClaimSdr = newStage !== 'new_lead' && (!targetLead?.sdrId && !targetLead?.assignedTo) && Boolean(authorId)
      && authorIsCommercialAgent && !authorIsLeadership;

    // Automação de Gatilhos da Etapa de Destino (ex: Transferência Automática de Funil)
    const currentLeadFunnel = funnels.find(f => f.id === familyMove.funnelId || f.name === familyMove.funnelId);
    const destStageConfig = currentLeadFunnel?.stages?.find(s => s.id === familyMove.stageId);
    const moveFunnelTrigger = destStageConfig?.triggers?.find(t => (t.type === 'move_to_funnel' || (t as any).type === 'transfer_funnel') && t.targetFunnelId);

    let finalFunnelId = familyMove.funnelId;
    let finalStage = familyMove.stageId as CrmStage;
    let autoTriggerActivity: LeadActivity | null = null;

    if (moveFunnelTrigger && moveFunnelTrigger.targetFunnelId) {
      const targetFunnel = funnels.find(f => f.id === moveFunnelTrigger.targetFunnelId);
      if (targetFunnel) {
        finalFunnelId = targetFunnel.id;
        finalStage = (moveFunnelTrigger.targetStageId || targetFunnel.stages?.[0]?.id || 'new_lead') as CrmStage;
        const targetStageName = targetFunnel.stages?.find(s => s.id === finalStage)?.name || finalStage;

        autoTriggerActivity = {
          id: generateUuid(),
          leadId,
          timestamp: new Date().toISOString(),
          type: 'status_change',
          title: 'Gatilho de Automação',
          text: `Gatilho da etapa "${destStageConfig?.name || newStageLabel}" acionado: Lead transferido automaticamente para o funil "${targetFunnel.name}" na etapa "${targetStageName}".`,
          authorName: 'Robô F5 Automações',
          authorId: 'system_bot',
          authorAvatarUrl: '/logo_f5.png',
        };
      }
    }

    setLeads(prev => prev.map(lead => {
      if (lead.id !== leadId) return lead;

      // Add participant record
      let updatedParticipants = lead.participants || [];
      if (authorId && !updatedParticipants.find(p => p.collaboratorId === authorId)) {
        updatedParticipants = addParticipantToLead(
          lead, authorId, author,
          currentUser?.role || 'sdr',
          authorAvatar,
          shouldClaimSdr ? 'sdr_claimed' : 'stage_changed'
        );
      }

      const activitiesToAdd = autoTriggerActivity ? [autoTriggerActivity, newActivity] : [newActivity];

      return {
        ...lead,
        stage: finalStage,
        funnelId: finalFunnelId,
        ...(lossPatch !== undefined ? { lossReason: lossPatch || undefined, rejectionReason: lossPatch || undefined } : {}),
        sdrId: shouldClaimSdr ? authorId : lead.sdrId,
        sdrName: shouldClaimSdr ? author : lead.sdrName,
        assignedTo: shouldClaimSdr ? author : lead.assignedTo,
        participants: updatedParticipants,
        activities: [...activitiesToAdd, ...lead.activities],
        updatedAt: new Date().toISOString().split('T')[0],
      };
    }));

    const finalStageConfig = (funnels.find(f => f.id === finalFunnelId)?.stages || []).find(s => s.id === finalStage);
    if (finalStageConfig?.isLoss === true || finalStage === 'lost') {
      purgePendingWorkForLead(leadId);
    }

    // Sincronização automática com a Debutante e criação do Cliente no Pós-Venda caso seja Ganho (Venda)
    const isWonStageTransition = destStageConfig?.isWon === true || finalStage === 'contract_signed' || (finalStage as string) === 'deal_closed' || (finalStage as string) === 'contrato_fechado' || (finalStage as string) === 'ganho';
    if (isWonStageTransition) {
      if (targetLead?.debutanteId) {
        setTimeout(() => {
          syncDebutanteLeadStats(targetLead.debutanteId);
        }, 60);
      }

      if (targetLead) {
        setClients(prevClients => {
          // ficha arquivada ou de outra unidade não serve: o contrato ficaria escondido ou na casa errada
          const existingIdx = prevClients.findIndex(c => (c.stage as string) !== 'archived' && (!c.venueId || !targetLead.venueId || c.venueId === targetLead.venueId)
            && (!c.masterId || !targetLead.masterId || c.masterId === targetLead.masterId)
            && (c.commercialLeadId === leadId || (c.payerPhone && c.payerPhone === targetLead.phone)));

          // Verificar gatilho de pós-venda configurado na etapa de ganho
          const postSaleTrigger = (destStageConfig?.triggers || []).find(t => t.type === 'create_post_sale_client');

          let targetPostSaleFunnelId = postSaleTrigger?.targetFunnelId;
          let targetPostSaleStageId = postSaleTrigger?.targetStageId;

          if (!targetPostSaleFunnelId || postSaleMode === 'contract_first') {
            // Se NÃO tem funil de pós-venda vinculado nos gatilhos da etapa de ganho (ou o formato exige o contrato finalizado antes),
            // a venda permanece computada no lead e NÃO duplica no pós-venda
            return prevClients;
          }

          if (existingIdx < 0) {
            const newCliId = generateUuid();
            const targetVenueId = targetLead.venueId || venues[0]?.id || '';
            const venueObj = venues.find(v => v.id === targetVenueId);
            const pDate = targetLead.partyDate || new Date(Date.now() + 180 * 24 * 60 * 60 * 1000).toISOString().split('T')[0];
            const birthdayName = (targetLead as any).birthdayPersonName?.trim() || targetLead.name.trim();
            const primaryDecisor = (targetLead.contacts || []).find(c => c.isPrimaryDecisionMaker) || (targetLead.contacts || [])[0];
            const payer = primaryDecisor?.name || (targetLead as any).decisionMakerName?.trim() || (targetLead as any).payerName?.trim() || `${targetLead.name.trim()} (Responsável)`;
            const payerPhone = primaryDecisor?.phone || targetLead.phone.trim();
            const payerRel = primaryDecisor?.role || ((targetLead as any).decisionMakerRole as any) || 'mother';

            const clientCode = generateClientCode();
            const sourceFunnelName = funnels.find(f => f.id === targetLead.funnelId)?.name || 'Comercial';
            const handoverAct = buildHandoverActivity(targetLead, clientCode, sourceFunnelName, 'Pós-Venda', author, authorId);

            const newClient: Client = {
              id: newCliId,
              code: clientCode,
              name: birthdayName,
              birthdayPersonName: birthdayName,
              commercialLeadId: leadId,
              funnelId: targetPostSaleFunnelId,
              stage: (targetPostSaleStageId || 'onboarding') as any,
              venueId: targetVenueId,
              venueName: venueObj?.name || 'Negócio Principal',
              eventType: targetLead.eventType || '',
              eventDate: pDate,
              partyDate: pDate,
              eventYear: pDate ? parseInt(pDate.split('-')[0], 10) : new Date().getFullYear(),
              payerName: payer,
              payerPhone: payerPhone,
              payerRelationship: payerRel as any,
              guestCount: targetLead.estimatedGuests || 150,
              packageSold: targetLead.packageSold || targetLead.interestService || 'Pacote Completo',
              baseContractValue: targetLead.dealValue || targetLead.estimatedBudget || 0,
              dealValue: targetLead.dealValue || targetLead.estimatedBudget || 0,
              contractDate: targetLead.contractDate || new Date().toISOString().split('T')[0],
              contractDownPayment: 0,
              contractInstallmentsCount: 10,
              contractInstallmentsRemaining: targetLead.dealValue || targetLead.estimatedBudget || 0,
              signalPaid: false,
              signalValue: 0,
              hasCreditCard: false,
              contacts: targetLead.contacts || [],
              commercialHistory: {
                origin: targetLead.sourceName || targetLead.source || '',
                closedBy: targetLead.closerName || targetLead.assignedTo || author,
                closerName: targetLead.closerName,
                sdrName: targetLead.sdrName,
                closedAt: new Date().toISOString(),
                originalNotes: targetLead.notes || '',
                closerReport: (targetLead as any).closerReport || '',
              },
              notes: targetLead.notes || '',
              activities: [handoverAct],
              createdAt: new Date().toISOString(),
              updatedAt: new Date().toISOString().split('T')[0],
            };
            safeLocalStorageSet(STORAGE_KEY_CLIENTS, JSON.stringify([newClient, ...prevClients]));
            clientService.upsert(newClient).catch(() => { });
            if (isSupabaseConfigured) {
              leadService.addActivity(newCliId, handoverAct).catch(() => { });
            }
            return [newClient, ...prevClients];
          } else {
            const existingClient = prevClients[existingIdx];
            if (targetPostSaleFunnelId && !existingClient.funnelId) {
              const updatedClient = {
                ...existingClient,
                funnelId: targetPostSaleFunnelId,
                stage: targetPostSaleStageId || existingClient.stage,
                updatedAt: new Date().toISOString().split('T')[0],
              };
              const updatedList = [...prevClients];
              updatedList[existingIdx] = updatedClient;
              safeLocalStorageSet(STORAGE_KEY_CLIENTS, JSON.stringify(updatedList));
              clientService.upsert(updatedClient).catch(() => { });
              return updatedList;
            }
          }
          return prevClients;
        });
      }
    }

    // Sincronização automática com o Pós-Venda se for um Cliente ou Funil de Pós-Venda
    const isTargetPostSale = Boolean(targetLead?.isClient || targetLead?.group === 'Pós-Venda' || currentLeadFunnel?.isPostSale || currentLeadFunnel?.category === 'Pós-Venda');
    if (isTargetPostSale) {
      setClients(prev => prev.map(c => {
        if (c.id === leadId || c.commercialLeadId === leadId) {
          const mod: Client = { ...c, stage: finalStage as any, updatedAt: new Date().toISOString().split('T')[0] };
          clientService.upsert(mod).catch(() => { });
          return mod;
        }
        return c;
      }));
    }

    // Sincronização 100% no Supabase
    if (isSupabaseConfigured) {
      const updatePayload: any = {
        stage: finalStage,
        funnelId: finalFunnelId,
      };
      if (shouldClaimSdr) {
        updatePayload.sdrId = authorId;
        updatePayload.sdrName = author;
        updatePayload.assignedTo = author;
      }

      // Só os campos alterados. Se o banco recusar, o card volta e a pessoa é avisada.
      if (targetLead) {
        void leadService.update(leadId, updatePayload, targetLead.masterId || scopedMasterId || undefined).then(ok => {
          if (ok) return;
          setLeads(prev => prev.map(l => l.id === leadId ? { ...l, stage: targetLead.stage, funnelId: targetLead.funnelId } : l));
          toast.error(`Não foi possível mover "${targetLead.name}". O lead voltou para a etapa anterior.`, { id: `move-${leadId}` });
        });
      }

      // Historico de etapas (jornada do lead): fecha a etapa anterior e abre a nova
      if (finalStage !== targetLead?.stage || finalFunnelId !== targetLead?.funnelId) {
        leadService.recordStageChange({
          leadId,
          masterId: targetLead?.masterId || scopedMasterId || undefined,
          funnelId: finalFunnelId,
          stageId: String(finalStage),
          stageName: destStageConfig?.name,
          movedById: authorId,
          movedByName: author,
        }).catch(() => { });
      }

      leadService.addActivity(leadId, {
        leadId,
        timestamp: newActivity.timestamp,
        type: 'status_change',
        title: newActivity.title,
        text: newActivity.text,
        authorName: author,
        authorId,
        authorAvatarUrl: authorAvatar,
      }).catch(err => console.error('❌ Erro ao registrar atividade de etapa no Supabase:', err));

      if (autoTriggerActivity) {
        leadService.addActivity(leadId, autoTriggerActivity).catch(err => {
          console.warn('Erro ao salvar atividade de gatilho no Supabase:', err);
        });
      }

      if (authorId) {
        leadService.addParticipant(leadId, {
          collaboratorId: authorId,
          collaboratorName: author,
          collaboratorRole: currentUser?.role || 'sdr',
          collaboratorAvatarUrl: authorAvatar,
          action: shouldClaimSdr ? 'Assumiu como SDR ao mover para ' + stageLabels[newStage] : 'Alterou a etapa do lead',
          timestamp: newActivity.timestamp,
        }).catch(err => console.error('❌ Erro ao registrar participante no Supabase:', err));
      }
    }

    // Se a etapa for alterada para Contrato Fechado (Ganho), assegura criação no Pós-Venda e Contratos
    if (newStage === 'contract_signed' && targetLead) {
      let createdClientId: string | null = null;
      let effectiveVenueObj: any = null;
      let effectivePDate: string = '';
      let effectivePayer: string = '';
      let effectivePayerPhone: string = '';
      let effectiveBirthdayName: string = '';
      let effectivePostSaleFunnelId: string | undefined = undefined;
      let effectiveContractTitle: string = '';

      const written: Client[] = [];
      ((prevClients: Client[]) => {
        // ficha arquivada ou de outra unidade não serve: o contrato ficaria escondido ou na casa errada
        const existingIdx = prevClients.findIndex(c => (c.stage as string) !== 'archived' && (!c.venueId || !targetLead.venueId || c.venueId === targetLead.venueId)
          && (!c.masterId || !targetLead.masterId || c.masterId === targetLead.masterId)
          && (c.commercialLeadId === leadId || (c.payerPhone && c.payerPhone === targetLead.phone)));
        if (existingIdx >= 0) {
          createdClientId = prevClients[existingIdx].id;
          return;
        }

        const newCliId = generateUuid();
        createdClientId = newCliId;
        const targetVenueId = targetLead.venueId || venues[0]?.id || '';
        const venueObj = venues.find(v => v.id === targetVenueId);
        effectiveVenueObj = venueObj;
        const pDate = targetLead.partyDate || new Date(Date.now() + 180 * 24 * 60 * 60 * 1000).toISOString().split('T')[0];
        effectivePDate = pDate;
        const birthdayName = (targetLead as any).birthdayPersonName?.trim() || targetLead.name.trim();
        effectiveBirthdayName = birthdayName;
        const primaryDecisor = (targetLead.contacts || []).find(c => c.isPrimaryDecisionMaker) || (targetLead.contacts || [])[0];
        const payer = primaryDecisor?.name || (targetLead as any).decisionMakerName?.trim() || (targetLead as any).payerName?.trim() || `${targetLead.name.trim()} (Responsável)`;
        effectivePayer = payer;
        const payerPhone = primaryDecisor?.phone || targetLead.phone.trim();
        effectivePayerPhone = payerPhone;
        const payerRel = primaryDecisor?.role || ((targetLead as any).decisionMakerRole as any) || 'mother';
        const eventTypeLabel = targetLead.eventType || '15 Anos';
        const defaultContractTitle = `${payer} – ${birthdayName} ${eventTypeLabel}`.trim();
        effectiveContractTitle = defaultContractTitle;

        const psCandidates = funnels.filter(f =>
          f.isPostSale ||
          f.category === 'Pós-Venda' ||
          f.category === 'pos_venda'
        );
        // 1º a automação da etapa de ganho; 2º o pós-venda principal da unidade do lead (nunca um subfunil)
        const triggerTarget = destStageConfig?.triggers?.find(t => t.type === 'create_post_sale_client' && t.targetFunnelId)?.targetFunnelId;
        const principals = psCandidates.filter(f => !f.parentFunnelId && (!f.masterId || !targetLead.masterId || f.masterId === targetLead.masterId));
        const ofVenue = principals.filter(f => f.venueId === targetVenueId || (f.sharedVenueIds || []).includes(targetVenueId));
        const pool = ofVenue.length > 0 ? ofVenue : principals;
        const preferredPsId = getDefaultPostSaleFunnelId(pool);
        const postSaleFunnelMatch = principals.find(f => f.id === triggerTarget) || pool.find(f => f.id === preferredPsId) || pool[0];
        effectivePostSaleFunnelId = postSaleFunnelMatch?.id;
        const isEntryStageActive = Boolean(postSaleFunnelMatch?.isEntryStageActive);
        const clientInitialStage: ClientStage = isEntryStageActive ? ('new_lead' as any) : 'onboarding';

        const newClient: Client = {
          id: newCliId,
          code: generateClientCode(),
          name: birthdayName,
          contractTitle: defaultContractTitle,
          payerName: payer,
          payerRelationship: payerRel,
          payerCpf: (targetLead as any).payerCpf || (targetLead as any).cpf || '',
          payerPhone: payerPhone,
          payerEmail: targetLead.email?.trim() || '',
          payerAddress: (targetLead as any).address || '',
          payerNeighborhood: (targetLead as any).neighborhood || '',
          payerCity: (targetLead as any).city || '',
          birthdayPersonName: birthdayName,
          birthdayPersonAge: (targetLead as any).birthdayPersonAge || 15,
          birthdayPersonBirthdate: (targetLead as any).debutanteBirthDate || '',
          eventType: targetLead.eventType || '',
          eventDate: pDate,
          eventTime: (targetLead as any).eventTime || '',
          guestCount: (targetLead as any).guestCount || (targetLead as any).estimatedGuests || 150,
          venueId: targetVenueId,
          venueName: venueObj?.name || 'Bonomo Festas',
          packageSold: targetLead.packageSold || targetLead.interestService || 'Contrato Fechado',
          dealValue: targetLead.dealValue || targetLead.estimatedBudget || 0,
          baseContractValue: targetLead.dealValue || targetLead.estimatedBudget || 0,
          contractDownPayment: (targetLead as any).downPayment ?? (targetLead as any).down_payment ?? 0,
          contractInstallmentsRemaining: Math.max(0, (targetLead.dealValue || 0) - ((targetLead as any).downPayment ?? (targetLead as any).down_payment ?? 0)),
          signalValue: (targetLead as any).downPayment ?? (targetLead as any).down_payment ?? 0,
          contractDate: new Date().toISOString().split('T')[0],
          contractStatus: 'aguardando_sinal',
          contractSignedAt: null,
          signalPaid: Boolean(((targetLead as any).downPayment ?? (targetLead as any).down_payment ?? 0) > 0),
          paymentTerms: (targetLead as any).paymentTerms || targetLead.paymentMethod || 'Negociação comercial fechada',
          paymentStatus: 'pending',
          funnelId: postSaleMode === 'contract_first' ? undefined : postSaleFunnelMatch?.id,
          masterId: targetLead.masterId || currentUser?.masterId || currentUser?.id || undefined,
          stage: clientInitialStage,
          contacts: targetLead.contacts || [],
          assignedSuccessManagerId: undefined,
          assignedSuccessManagerName: undefined,
          debutanteId: null,
          debutanteSlug: null,
          commercialLeadId: leadId,
          commercialLeadCode: targetLead.code || (targetLead as any).leadCode,
          commercialHistory: {
            origin: targetLead.sourceName || targetLead.source || 'Comercial CRM',
            closedBy: author,
            closedAt: new Date().toISOString(),
            originalNotes: targetLead.notes || '',
            closerReport: 'Lead movido para Ganho.',
          },
          notes: targetLead.notes || '',
          documents: [],
          activities: [
            {
              id: generateUuid(),
              type: 'status_change' as const,
              description: `Venda Ganha confirmada por ${author}. Cliente integrado ao Pós-Venda.`,
              createdAt: new Date().toISOString(),
              createdBy: author,
            }
          ],
          createdAt: new Date().toISOString().split('T')[0],
          updatedAt: new Date().toISOString().split('T')[0],
        };

        written.push(newClient);
      })(clients);

      // Funil de pós-venda sem contrato: vira cliente ativo e nenhum contrato é aberto
      const skipContract = (destStageConfig?.triggers || []).some(t => t.type === 'create_post_sale_client' && t.createContract === false);
      const clientCard = written[0];
      if (clientCard && skipContract) clientCard.noContract = true;
      if (clientCard) {
        setClients(prev => {
          const list = [clientCard, ...prev.filter(c => c.id !== clientCard.id)];
          safeLocalStorageSet(STORAGE_KEY_CLIENTS, JSON.stringify(list));
          return list;
        });
      }
      const clientSaved = clientCard ? clientService.upsert(clientCard) : Promise.resolve(true);

      if (isSupabaseConfigured && !skipContract) {
        const effectiveContractMasterId = targetLead.masterId || currentUser?.masterId || currentUser?.id;
        const effectiveVenueId = targetLead.venueId || venues[0]?.id;
        if (effectiveContractMasterId && effectiveVenueId) {
          const primaryDecisor = (targetLead.contacts || []).find(c => c.isPrimaryDecisionMaker) || (targetLead.contacts || [])[0];
          const totalVal = Number(targetLead.dealValue || targetLead.estimatedBudget || 0);
          const downVal = Number((targetLead as any).downPayment ?? (targetLead as any).down_payment ?? 0);

          void clientSaved.then(clientOk => contractService.createContract({
            masterId: effectiveContractMasterId,
            clientId: clientOk ? createdClientId || undefined : undefined,
            contactId: (primaryDecisor as any)?.id && isUuid((primaryDecisor as any).id) ? (primaryDecisor as any).id : undefined,
            leadId,
            originLeadId: leadId,
            originFunnelId: targetLead.funnelId,
            venueId: effectiveVenueId,
            venueName: effectiveVenueObj?.name || 'Bonomo Festas',
            eventType: targetLead.eventType || '15_anos',
            contractTitle: effectiveContractTitle || `${effectivePayer || targetLead.name} – ${effectiveBirthdayName || targetLead.name}`,
            title: effectiveContractTitle || `${effectivePayer || targetLead.name} – ${effectiveBirthdayName || targetLead.name}`,
            eventTitle: effectiveContractTitle || `${effectivePayer || targetLead.name} – ${effectiveBirthdayName || targetLead.name}`,
            eventDate: effectivePDate || targetLead.partyDate || targetLead.eventDate,
            guestCount: (targetLead as any).guestCount || (targetLead as any).estimatedGuests || 150,
            packageName: targetLead.packageSold || targetLead.interestService || 'Contrato Fechado',
            clientSnapshot: {
              name: effectivePayer || targetLead.name,
              phone: effectivePayerPhone || targetLead.phone,
              email: targetLead.email?.trim() || '',
              cpf: (targetLead as any).payerCpf || (targetLead as any).cpf || '',
              birthdayPersonName: effectiveBirthdayName || targetLead.name,
              capturedAt: new Date().toISOString(),
            },
            totalAmount: totalVal,
            dealValue: totalVal,
            entryAmount: downVal,
            balanceAmount: Math.max(0, totalVal - downVal),
            paymentTerms: (targetLead as any).paymentTerms || targetLead.paymentMethod || 'Negociação comercial fechada',
            sdrId: targetLead.sdrId || undefined,
            sdrName: targetLead.sdrName || 'Equipe Comercial',
            ...contractSpecialist(targetLead),
            commercialFieldsSnapshot: { previousStage: { funnelId: targetLead.funnelId, stageId: targetLead.stage }, capturedAt: new Date().toISOString() },
            approvalStatus: 'pending_approval',
            targetPosSaleFunnelIds: Array.from(new Set([...(effectivePostSaleFunnelId ? [effectivePostSaleFunnelId] : []), ...((destStageConfig?.triggers || []).filter(t => t.type === 'create_post_sale_client' && t.targetFunnelId).map(t => t.targetFunnelId as string))])),
            notes: targetLead.notes || '',
          })).then(async created => {
            if (created && postSaleMode === 'client_only') {
              await contractService.finalizeContract({ contractId: created.id, masterId: effectiveContractMasterId, plan: null })
                .catch(err => console.error('Erro ao finalizar o registro do serviço:', err));
            }
          }).catch(cErr => {
            console.error('❌ Erro ao criar contrato em moveLeadToStage:', cErr);
            toast.error('Nao foi possivel registrar o contrato para aprovacao. Tente novamente ou avise o suporte.');
          });
        }
      }
    }
  };
  updateLeadStageRef.current = updateLeadStage;

  /** onlyChat: sai só da conversa e segue normal no histórico. Senão, sai da conversa e fica riscada no histórico. Nada é destruído. */
  const deleteNote = async (leadId: string, activityId: string, onlyChat = false): Promise<boolean> => {
    if (!canWriteLead(leadId)) return false;
    // a conversa pode juntar cards da mesma pessoa: a nota é procurada pelo próprio id
    const note = leadsRef.current.flatMap(l => l.activities || []).find(a => a.id === activityId);
    if (!note || note.type !== 'note' || !canDeleteNote(currentUser, note.authorId)) {
      toast.warning('Você só pode apagar as notas que você escreveu.');
      return false;
    }
    const metadata = { ...((note.metadata as any) || {}), ...(onlyChat
      ? { hiddenFromChat: true }
      : { deletedAt: new Date().toISOString(), deletedById: currentUser?.id, deletedByName: currentUser?.name || 'Equipe' }) };
    if (isSupabaseConfigured) {
      const { data, error } = await supabase.from('lead_activities').update({ metadata }).eq('id', activityId).select('id');
      if (error || !data?.length) {
        toast.error('Não foi possível apagar a nota.');
        return false;
      }
    }
    setLeads(prev => {
      const next = prev.map(l => !l.activities?.some(a => a.id === activityId) ? l
        : { ...l, activities: l.activities.map(a => a.id === activityId ? { ...a, metadata } : a) });
      leadsRef.current = next;
      persistLeadsSoon(next);
      return next;
    });
    return true;
  };

  /** Mensagens (não notas) dos cards de parceiro desta pessoa, com o número e a data de cada uma. */
  const findPartnerHistory = async (partnerLeadIds: string[]): Promise<PartnerMessage[]> => {
    if (!partnerLeadIds.length) return [];
    const rows: any[] = [];
    if (isSupabaseConfigured) {
      for (let from = 0; ; from += 1000) {
        const { data, error } = await supabase.from('lead_activities').select('id, instance_id, metadata, timestamp')
          .in('lead_id', partnerLeadIds).eq('type', 'contact').order('timestamp').range(from, from + 999);
        if (error || !data) break;
        rows.push(...data);
        if (data.length < 1000) break;
      }
    } else {
      rows.push(...leadsRef.current.filter(l => partnerLeadIds.includes(l.id)).flatMap(l => l.activities || []).filter(a => a.type === 'contact'));
    }
    return rows.map(a => ({
      id: a.id,
      at: a.timestamp,
      sourceId: a.instance_id || a.instanceId || a.metadata?.senderSourceId || a.metadata?.instanceId || a.metadata?.sourceId || '',
    }));
  };

  /** Leva essas mensagens para o card do lead. */
  const carryPartnerHistory = async (activityIds: string[], toLeadId: string): Promise<boolean> => {
    if (!activityIds.length || !canWriteLead(toLeadId)) return false;
    const movedIds = new Set(activityIds);
    let acts: LeadActivity[] = leadsRef.current.flatMap(l => l.activities || []).filter(a => movedIds.has(a.id));
    if (isSupabaseConfigured) {
      const moved: any[] = [];
      for (let i = 0; i < activityIds.length; i += 100) {
        const { data, error } = await supabase.from('lead_activities').update({ lead_id: toLeadId })
          .in('id', activityIds.slice(i, i + 100)).select('*');
        if (error) return false;
        moved.push(...(data || []));
      }
      if (!moved.length) return false;
      acts = moved.map(formatActivityFromDb);
    }
    setLeads(prev => {
      const next = prev.map(l => l.id === toLeadId
        ? { ...l, activities: mergeAndSortActivities(l.activities || [], acts, toLeadId) }
        : l.activities?.some(a => movedIds.has(a.id)) ? { ...l, activities: l.activities.filter(a => !movedIds.has(a.id)) } : l);
      leadsRef.current = next;
      persistLeadsSoon(next);
      return next;
    });
    return true;
  };

  const addLeadNote = (leadId: string, noteText: string) => {
    if (!canWriteLead(leadId)) return;
    if (!noteText.trim()) return;

    const author = currentUser?.name || 'Administrador';
    const authorId = currentUser?.id;
    const authorAvatar = currentUser?.avatarUrl;

    const newActivity: LeadActivity = {
      id: generateUuid(),
      leadId,
      timestamp: new Date().toISOString(),
      type: 'note',
      title: 'Nota Interna',
      text: noteText.trim(),
      authorName: author,
      authorId,
      authorAvatarUrl: authorAvatar,
    };

    setLeads(prev => prev.map(lead => {
      if (lead.id !== leadId) return lead;
      return {
        ...lead,
        activities: [newActivity, ...lead.activities],
        updatedAt: new Date().toISOString().split('T')[0],
      };
    }));

    if (isSupabaseConfigured) {
      leadService.addActivity(leadId, {
        leadId,
        timestamp: newActivity.timestamp,
        type: 'note',
        title: newActivity.title,
        text: newActivity.text,
        authorName: author,
        authorId,
        authorAvatarUrl: authorAvatar,
      }).catch(err => console.error('❌ Erro ao registrar nota de lead no Supabase:', err));
    }
  };

  const validateLead = (leadId: string) => {
    if (!canWriteLead(leadId)) return;
    const targetLead = leads.find(l => l.id === leadId);
    if (!targetLead) return;

    const author = currentUser?.name || 'Administrador';
    const authorId = currentUser?.id;
    const authorAvatar = currentUser?.avatarUrl;

    const newActivity: LeadActivity = {
      id: generateUuid(),
      leadId,
      timestamp: new Date().toISOString(),
      type: 'validation',
      title: 'Indicação Validada (+1 Ponto na Jornada)',
      text: 'Validação comercial confirmada. Ponto creditado para a aniversariante.',
      authorName: author,
      authorId,
      authorAvatarUrl: authorAvatar,
    };

    setLeads(prev => prev.map(lead => {
      if (lead.id !== leadId) return lead;
      return {
        ...lead,
        isValidated: true,
        pointsGranted: 1,
        activities: [newActivity, ...lead.activities],
        updatedAt: new Date().toISOString().split('T')[0],
      };
    }));

    // Local state sync for debutantes
    setDebutantes(dPrev => dPrev.map(d => {
      if (d.id === targetLead.debutanteId || d.slug === targetLead.debutanteSlug) {
        const newValid = (d.validReferrals || 0) + 1;
        const progress = Math.min(100, Math.round((newValid / (d.totalTargetReferrals || 10)) * 100));
        return {
          ...d,
          validReferrals: newValid,
          journeyProgressPercentage: progress,
        };
      }
      return d;
    }));

    // Sincronização 100% no Supabase
    if (isSupabaseConfigured) {
      // 1. Atualiza o lead
      leadService.upsert({
        id: leadId,
        isValidated: true,
        pointsGranted: 1,
      }).catch(err => console.error('❌ Erro ao validar lead no Supabase:', err));

      // 2. Adiciona a atividade no lead
      leadService.addActivity(leadId, {
        leadId,
        timestamp: newActivity.timestamp,
        type: 'validation',
        title: newActivity.title,
        text: newActivity.text,
        authorName: author,
        authorId,
        authorAvatarUrl: authorAvatar,
      }).catch(err => console.error('❌ Erro ao registrar atividade de validação:', err));

      // 3. Atualiza na tabela referrals
      supabase.from('referrals')
        .update({ status: 'validated', points_granted: 1 })
        .or(`lead_id.eq.${leadId},id.eq.${leadId}`)
        .then(({ error }) => {
          if (error) console.error('❌ Erro ao atualizar referral no Supabase:', error);
        });

      // 4. Atualiza os pontos na debutante
      const foundDeb = debutantes.find(d => d.id === targetLead.debutanteId || d.slug === targetLead.debutanteSlug);
      if (foundDeb) {
        const newValid = (foundDeb.validReferrals || 0) + 1;
        debutanteService.upsert({
          id: foundDeb.id,
          slug: foundDeb.slug,
          validReferrals: newValid,
        }).catch(err => console.error('❌ Erro ao atualizar pontuação da debutante no Supabase:', err));
      }
    }
  };

  const invalidateLead = (leadId: string) => {
    if (!canWriteLead(leadId)) return;
    const targetLead = leads.find(l => l.id === leadId);
    if (!targetLead) return;

    setLeads(prev => prev.map(lead => {
      if (lead.id !== leadId) return lead;
      return {
        ...lead,
        isValidated: false,
        pointsGranted: 0,
        updatedAt: new Date().toISOString().split('T')[0],
      };
    }));

    // Local state sync for debutantes
    setDebutantes(dPrev => dPrev.map(d => {
      if (d.id === targetLead.debutanteId || d.slug === targetLead.debutanteSlug) {
        const newValid = Math.max(0, (d.validReferrals || 0) - 1);
        const progress = Math.min(100, Math.round((newValid / (d.totalTargetReferrals || 10)) * 100));
        return {
          ...d,
          validReferrals: newValid,
          journeyProgressPercentage: progress,
        };
      }
      return d;
    }));

    // Sincronização 100% no Supabase
    if (isSupabaseConfigured) {
      leadService.upsert({
        id: leadId,
        isValidated: false,
        pointsGranted: 0,
      }).catch(err => console.error('❌ Erro ao invalidar lead no Supabase:', err));

      supabase.from('referrals')
        .update({ status: 'pending', points_granted: 0 })
        .or(`lead_id.eq.${leadId},id.eq.${leadId}`)
        .then(({ error }) => {
          if (error) console.error('❌ Erro ao atualizar referral no Supabase:', error);
        });

      const foundDeb = debutantes.find(d => d.id === targetLead.debutanteId || d.slug === targetLead.debutanteSlug);
      if (foundDeb) {
        const newValid = Math.max(0, (foundDeb.validReferrals || 0) - 1);
        debutanteService.upsert({
          id: foundDeb.id,
          slug: foundDeb.slug,
          validReferrals: newValid,
        }).catch(err => console.error('❌ Erro ao invalidar pontuação da debutante no Supabase:', err));
      }
    }
  };

  // Roleta Comercial de Distribuição Automática de Leads por Casa de Festa / Funil
  const getRoundRobinAssignment = (funnelId?: string, venueId?: string): Collaborator | null => {
    if (!funnelId) return null;
    const funnel = funnels.find(f => f.id === funnelId || f.name === funnelId);
    if (!funnel) return null;

    let targetSdrIds: string[] = [];
    let isRoundRobinActive = false;

    // 1. Prioridade: Configuração específica da Casa de Festa (Negócio)
    if (venueId && funnel.venueDistributionConfig && funnel.venueDistributionConfig[venueId]) {
      const venueCfg = funnel.venueDistributionConfig[venueId];
      if (venueCfg.distributionMode === 'round_robin' && venueCfg.assignedSdrIds && venueCfg.assignedSdrIds.length > 0) {
        targetSdrIds = venueCfg.assignedSdrIds;
        isRoundRobinActive = true;
      } else if (venueCfg.distributionMode === 'manual') {
        return null;
      }
    }

    // 2. Fallback: Configuração geral do funil se não houver unidade específica
    if (!isRoundRobinActive && funnel.distributionMode === 'round_robin' && funnel.assignedSdrIds && funnel.assignedSdrIds.length > 0) {
      targetSdrIds = funnel.assignedSdrIds;
      isRoundRobinActive = true;
    }

    if (!isRoundRobinActive || targetSdrIds.length === 0) {
      return null;
    }

    const eligibleSdrs = availableNow(targetSdrIds
      .map(id => collaborators.find(c => c.id === id && c.active !== false))
      .filter((c): c is Collaborator => Boolean(c)));

    if (eligibleSdrs.length === 0) return null;

    const currentIndex = typeof funnel.roundRobinNextIndex === 'number' ? funnel.roundRobinNextIndex : 0;
    const assignedSdr = eligibleSdrs[currentIndex % eligibleSdrs.length];
    const nextIndex = (currentIndex + 1) % eligibleSdrs.length;

    // Atualiza o ponteiro da roleta no funil de forma atômica
    setFunnels(prev => {
      const updated = prev.map(f => f.id === funnel.id ? { ...f, roundRobinNextIndex: nextIndex } : f);
      safeLocalStorageSet(STORAGE_KEY_FUNNELS, JSON.stringify(updated));
      return updated;
    });

    if (isSupabaseConfigured) {
      funnelService.upsert({ id: funnel.id, roundRobinNextIndex: nextIndex }).catch(err => {
        console.warn('[RoundRobin] Erro ao salvar roundRobinNextIndex no Supabase:', err);
      });
    }

    return assignedSdr;
  };

  const createLeadFromReferral = (data: {
    debutanteId: string;
    debutanteName: string;
    debutanteSlug: string;
    venueId: string;
    name: string;
    phone: string;
    age: number;
    group: string;
    notes?: string;
  }): string => {
    const newLeadId = generateUuid();

    // Procura a Origem de Indicação da casa de festa para obter o funil configurado
    const venueReferralSource = sources.find(s => s.venueId === data.venueId && s.type === 'referral' && s.status === 'active');
    const destinationFunnelId = venueReferralSource?.funnelId || (funnels.find(f => f.venueId === data.venueId)?.id) || 'indicacao';

    // Roleta Automática
    const autoSdr = getRoundRobinAssignment(destinationFunnelId, data.venueId);
    const initialParticipants: LeadParticipant[] = autoSdr ? [{
      id: generateUuid(),
      collaboratorId: autoSdr.id,
      collaboratorName: autoSdr.name,
      collaboratorRole: autoSdr.role || 'sdr',
      collaboratorAvatarUrl: autoSdr.avatarUrl,
      action: 'round_robin',
      timestamp: new Date().toISOString(),
    }] : [];

    const leadCode = generateLeadCode();
    const cleanLeadName = (data.name && data.name.trim() !== '') ? data.name.trim() : leadCode;

    const activities: LeadActivity[] = [
      {
        id: generateUuid(),
        leadId: newLeadId,
        timestamp: new Date().toISOString(),
        type: 'creation',
        title: `Indicação enviada pela debutante ${data.debutanteName}`,
        authorName: data.debutanteName,
      }
    ];

    if (autoSdr) {
      activities.unshift({
        id: generateUuid(),
        leadId: newLeadId,
        timestamp: new Date().toISOString(),
        type: 'status_change',
        title: 'Distribuição Automática',
        text: `Lead distribuído automaticamente pela Roleta Comercial do funil para o SDR ${autoSdr.name}.`,
        authorName: 'Robô F5 Automações',
        authorId: 'system_bot',
        authorAvatarUrl: '/logo_f5.png',
      });
    }

    const targetVenue = venues.find(v => v.id === data.venueId);
    const resolvedMasterId = targetVenue?.masterId || (targetVenue as any)?.master_id || scopedMasterId || currentUser?.id;

    const newLead: Lead = {
      id: newLeadId,
      masterId: resolvedMasterId,
      code: leadCode,
      debutanteId: data.debutanteId,
      debutanteName: data.debutanteName,
      debutanteSlug: data.debutanteSlug,
      venueId: data.venueId,
      funnelId: destinationFunnelId,
      sourceId: venueReferralSource?.id,
      source: 'indicacao',
      name: cleanLeadName,
      phone: data.phone,
      age: data.age,
      group: data.group,
      notes: data.notes,
      sdrId: autoSdr ? autoSdr.id : undefined,
      sdrName: autoSdr ? autoSdr.name : undefined,
      assignedTo: autoSdr ? autoSdr.name : undefined,
      stage: 'new_lead',
      isValidated: false,
      pointsGranted: 0,
      participants: initialParticipants,
      tasks: [],
      activities,
      createdAt: new Date().toISOString().split('T')[0],
      updatedAt: new Date().toISOString().split('T')[0],
    };

    setLeads(prev => [newLead, ...prev]);

    // Persistência no Supabase para garantir que a indicação não suma no F5
    if (isSupabaseConfigured) {
      leadService.upsert(newLead).catch(err => {
        console.error('❌ Erro ao persistir lead de indicação no Supabase:', err);
      });

      const newRefId = generateUuid();
      const referralPayload: any = {
        id: newRefId,
        name: cleanLeadName,
        phone: data.phone,
        age: data.age,
        group: data.group,
        notes: data.notes,
        status: 'pending',
        points_granted: 0,
        lead_id: newLeadId,
      };

      if (data.debutanteId && isUuid(data.debutanteId)) {
        referralPayload.debutante_id = data.debutanteId;
      }
      if (resolvedMasterId && isUuid(resolvedMasterId)) {
        referralPayload.master_id = resolvedMasterId;
      }

      supabase.from('referrals').insert(referralPayload).then(({ error }: any) => {
        if (error) {
          console.error('❌ Erro ao inserir referral no Supabase:', error);
        }
      });
    }

    return newLeadId;
  };

  const phoneExecutionQueueRef = React.useRef<Map<string, Promise<void>>>(new Map());

  const enqueuePhoneAction = async (phone: string, action: () => Promise<void>) => {
    const clean = phone.replace(/\D/g, '');
    const lockKey = clean.slice(-8) || clean;

    const previousPromise = phoneExecutionQueueRef.current.get(lockKey) || Promise.resolve();
    const currentPromise = previousPromise.then(async () => {
      try {
        await action();
      } catch (err) {
        console.warn('[Phone Queue Task Error]:', err);
      }
    });

    phoneExecutionQueueRef.current.set(lockKey, currentPromise);
    await currentPromise;
    if (phoneExecutionQueueRef.current.get(lockKey) === currentPromise) {
      phoneExecutionQueueRef.current.delete(lockKey);
    }
  };

  const createLeadFromWhatsApp = async (data: {
    venueId: string;
    phone: string;
    name?: string;
    firstMessage?: string;
    sourceId?: string;
    avatarUrl?: string;
    fromMe?: boolean;
    mediaUrl?: string;
    mediaType?: 'text' | 'image' | 'video' | 'audio' | 'document' | 'sticker';
    initialFunnelId?: string;
    initialStage?: CrmStage;
    messageTimestamp?: string;
    messageId?: string;
  }): Promise<string> => {
    const cleanPhoneDigits = data.phone.replace(/\D/g, '');
    // REGRA SUPREMA MULTI-TENANT: nunca criar lead de origem/unidade de outro Master na conta aberta.
    // (Antes a unidade era trocada pela unidade ativa da tela e o lead mudava de conta: incidente LEAD-WSMKKJ.)
    {
      const scopedIds = new Set(scopedVenues.map(v => v.id));
      const guardSource = data.sourceId ? sources.find(s => s.id === data.sourceId) : null;
      const guardSourceMaster = guardSource?.masterId || venues.find(v => v.id === guardSource?.venueId)?.masterId;
      const foreignSource = Boolean(data.sourceId) && (
        !guardSource || !guardSource.venueId || !scopedIds.has(guardSource.venueId) ||
        Boolean(guardSourceMaster && scopedMasterId && guardSourceMaster !== scopedMasterId)
      );
      const foreignVenue = Boolean(data.venueId) && data.venueId !== 'all' && !scopedIds.has(data.venueId);
      if (!scopedMasterId || foreignSource || foreignVenue) {
        console.warn(`[Multi-Tenant Guard] Lead NÃO criado: origem/negócio fora da conta aberta (origem ${data.sourceId || '-'}, negócio ${data.venueId || '-'}).`);
        return '';
      }
    }
    // Hora da mensagem (real) — nunca "agora" quando a mensagem é antiga (sincronização)
    const parsedMsgTime = data.messageTimestamp ? new Date(data.messageTimestamp).getTime() : NaN;
    const msgIso = Number.isFinite(parsedMsgTime) ? new Date(parsedMsgTime).toISOString() : new Date().toISOString();
    const isPostSaleTarget = data.initialFunnelId === 'post_sale_default' ||
      funnels.some(f => f.id === data.initialFunnelId && (f.isPostSale || f.category === 'Pós-Venda'));

    // Procura a Origem do WhatsApp (pelo ID específico ou da casa de festa)
    const waSource = (data.sourceId ? sources.find(s => s.id === data.sourceId) : null)
      || sources.find(s => s.venueId === data.venueId && s.type === 'whatsapp_api' && s.status === 'active' && !isCallsOnlySource(s));

    const incomingVenueId = data.venueId || waSource?.venueId;
    const incomingFunnelId = data.initialFunnelId || waSource?.funnelId;

    // Regra F5 Multi-Negócios de Deduplicação WhatsApp:
    // 1. Mensagens para a mesma unidade sempre se vinculam ao mesmo lead existente (sem duplicar).
    // 2. Se o lead entrar em contato com outra unidade:
    //    - Se for o MESMO funil compartilhado entre as casas: vincula ao card existente.
    //    - Se for uma unidade diferente E funis diferentes: cria um novo lead específico para aquela casa/funil.
    const candidateLeads = leadsRef.current.filter(l => {
      const isClient = Boolean(l.isClient || l.group === 'Pós-Venda' || (Array.isArray(l.tags) && l.tags.some(t => t.toLowerCase() === 'cliente')));
      if (isPostSaleTarget ? !isClient : isClient) return false;
      if ((l as any).isDeleted) return false;
      // Regra de Ciclo de Vida (Cliente pode voltar a ser Lead a qualquer momento):
      // Em canais comerciais, se o lead anterior já teve o contrato fechado/ganho (deal_closed / contract_signed),
      // a nova mensagem em canal comercial representa uma NOVA oportunidade (cliente voltando a ser lead), gerando um novo card no funil comercial!
      if (!isPostSaleTarget) {
        const s = (l.stage || '').toLowerCase();
        if (s === 'deal_closed' || s === 'contract_signed' || s === 'contrato_fechado') {
          return false;
        }
      }
      const lp = (l.phone || '').replace(/\D/g, '');
      if (!lp || !cleanPhoneDigits) return false;
      if (lp === cleanPhoneDigits) return true;
      // isPhoneMatch já tolera DDI/9º dígito; prefixo/sufixo solto casava números diferentes (outro DDD).
      return isPhoneMatch(lp, cleanPhoneDigits);
    });

    // Duplicidade: 1o funil + numero, depois origem + numero (nasceu neste funil, esteja onde estiver).
    // Funis de entrada diferentes continuam sendo leads diferentes.
    let existing = incomingFunnelId
      ? candidateLeads.find(l => l.funnelId === incomingFunnelId) || candidateLeads.find(l => l.entryFunnelId === incomingFunnelId)
      : candidateLeads.find(l => incomingVenueId && l.venueId === incomingVenueId);

    // ── BLINDAGEM DE CONCORRÊNCIA SUPREMA (WEBHOOK + SSE) ──────────
    // Se não encontrou no cache local em memória (leadsRef), consulta diretamente o Supabase
    // para verificar se outro processo (ex: webhook em background ou outra aba) acabou de criar o lead NO MESMO FUNIL.
    if (!existing && isSupabaseConfigured && cleanPhoneDigits && cleanPhoneDigits.length >= 8) {
      const last8 = cleanPhoneDigits.slice(-8);
      try {
        let dbQuery = supabase
          .from('leads')
          .select('*')
          .or(`phone.ilike.%${last8}%,custom_field_values->>whatsappLid.eq.${cleanPhoneDigits}`);
        if (incomingFunnelId) dbQuery = dbQuery.or(`entry_funnel_id.eq.${incomingFunnelId},funnel_id.eq.${incomingFunnelId}`);
        const { data: dbMatches } = await dbQuery
          .order('created_at', { ascending: false })
          .limit(5);

        if (dbMatches && dbMatches.length > 0) {
          const mappedMatches = dbMatches.map(row => formatLeadFromDb(row));
          const tenantMatches = mappedMatches.filter(l => {
            if (scopedMasterId && l.masterId && l.masterId !== scopedMasterId) return false;
            const isClient = Boolean(l.isClient || l.group === 'Pós-Venda' || (Array.isArray(l.tags) && l.tags.some(t => t.toLowerCase() === 'cliente')));
            if (isPostSaleTarget ? !isClient : isClient) return false;
            if (!isPostSaleTarget) {
              const s = (l.stage || '').toLowerCase();
              if (s === 'deal_closed' || s === 'contract_signed' || s === 'contrato_fechado') return false;
            }
            return true;
          });
          if (tenantMatches.length > 0) {
            const found = incomingFunnelId
              ? tenantMatches.find(l => l.funnelId === incomingFunnelId) || tenantMatches.find(l => l.entryFunnelId === incomingFunnelId)
              : tenantMatches.find(l => incomingVenueId && l.venueId === incomingVenueId);
            if (found) {
              existing = found;
              // Sincroniza imediatamente o estado e ref para evitar que mensagens seguintes criem novos leads
              setLeads(prev => prev.some(l => l.id === found.id) ? prev : [found, ...prev]);
              leadsRef.current = [found, ...leadsRef.current.filter(l => l.id !== found.id)];
            }
          }
        }
      } catch (err) {
        console.warn('[createLeadFromWhatsApp] Falha ao consultar duplicados concorrentes no Supabase:', err);
      }
    }

    // Auto-resolução automática de duplicados se configurado no Funil.
    // Duplicidade só existe DENTRO do mesmo funil: o mesmo número em funis diferentes (origens diferentes) nunca é mesclado/excluído.
    const targetFunnel = funnels.find(f => f.id === (incomingFunnelId || existing?.funnelId));
    const sameFunnelCandidates = targetFunnel ? candidateLeads.filter(l => l.funnelId === targetFunnel.id) : [];
    if (sameFunnelCandidates.length > 1 && targetFunnel?.duplicateRuleConfig?.autoResolve) {
      const autoAction = targetFunnel.duplicateRuleConfig.action;
      const sortedByAge = [...sameFunnelCandidates].sort((a, b) => new Date(a.createdAt || 0).getTime() - new Date(b.createdAt || 0).getTime());
      const oldest = sortedByAge[0];
      const newest = sortedByAge[sortedByAge.length - 1];

      if (autoAction === 'merge_keep_oldest' || autoAction === 'keep_oldest_update') {
        for (let i = 1; i < sortedByAge.length; i++) {
          mergeLeads(oldest.id, sortedByAge[i].id).catch(() => { });
        }
        existing = oldest;
      } else if (autoAction === 'merge_keep_newest' || autoAction === 'merge_keep_recent' || autoAction === 'keep_recent') {
        for (let i = 0; i < sortedByAge.length - 1; i++) {
          mergeLeads(newest.id, sortedByAge[i].id).catch(() => { });
        }
        existing = newest;
      } else if (autoAction === 'keep_oldest') {
        for (let i = 1; i < sortedByAge.length; i++) {
          deleteLead(sortedByAge[i].id, 'Auto-resolução de duplicado: mantido o mais antigo');
        }
        existing = oldest;
      } else if (autoAction === 'keep_newest') {
        for (let i = 0; i < sortedByAge.length - 1; i++) {
          deleteLead(sortedByAge[i].id, 'Auto-resolução de duplicado: mantido o mais novo');
        }
        existing = newest;
      }
    }

    if (existing) {
      console.info(`[createLeadFromWhatsApp] Contato existente (${existing.id} - ${existing.name}), correspondência vinculada ao card existente.`);
      if (data.firstMessage || data.mediaUrl) {
        const newActId = generateUuid();
        const newAct: LeadActivity = {
          id: newActId,
          leadId: existing.id,
          timestamp: msgIso,
          type: 'contact',
          title: data.fromMe ? 'Mensagem enviada via WhatsApp' : 'Mensagem recebida no WhatsApp',
          text: data.firstMessage,
          mediaUrl: data.mediaUrl,
          mediaType: data.mediaType,
          authorName: data.fromMe ? 'WhatsApp' : (existing.name || 'Cliente'),
          authorId: data.fromMe ? 'whatsapp_mobile' : 'lead',
          status: data.fromMe ? 'sent' : 'delivered',
          ...(data.messageId ? { messageId: data.messageId } : {}),
          metadata: {
            ...(data.messageId ? { messageId: data.messageId } : {}),
            sourceId: waSource?.id,
            senderSourceId: waSource?.id,
            senderSourceName: waSource?.name,
            senderPhone: (waSource?.configuration as any)?.connectedPhone || (waSource?.configuration as any)?.whatsappNumber,
          },
        };
        const updatedActivities = mergeAndSortActivities(existing.activities || [], [newAct], existing.id);
        const updates: Partial<Lead> = {
          activities: updatedActivities,
          updatedAt: new Date().toISOString().split('T')[0],
          // Mensagem nossa (sistema, celular ou WhatsApp Web) é resposta: tudo antes dela fica visto
          unreadCount: data.fromMe ? 0 : (existing.unreadCount || 0) + 1,
        };
        // Reativação Automática: se o lead comercial estava perdido ou cancelado e enviou nova mensagem, reabre na esteira
        if (!isPostSaleTarget && !data.fromMe) {
          const s = (existing.stage || '').toLowerCase();
          if (s === 'lost' || s === 'cancelado') {
            updates.stage = 'new_lead';
          }
        }
        // Hora/prévia da conversa só avançam se a mensagem for MAIS NOVA que a última conhecida (hora real da mensagem)
        const knownLast = new Date(existing.lastMessageAt || existing.lastInteractionAt || 0).getTime() || 0;
        if (new Date(msgIso).getTime() >= knownLast) {
          updates.lastInteractionAt = msgIso;
          updates.lastMessageAt = msgIso;
          updates.lastMessageDirection = data.fromMe ? 'outgoing' : 'incoming';
          const previewText = (data.firstMessage || '').replace(/^\[media:[^\]]*\]\s*/i, '').trim();
          if (previewText) updates.lastMessageText = previewText.slice(0, 200);
        }
        // Auto-cura de telefone se o anterior estava incompleto/truncado
        if (cleanPhoneDigits.length >= 12 && (!existing.phone || existing.phone.replace(/\D/g, '').length < cleanPhoneDigits.length)) {
          updates.phone = cleanPhoneDigits;
        }
        updateLeadData(existing.id, updates);
        if (isSupabaseConfigured) {
          leadService.addActivity(existing.id, newAct).catch(() => { });
          leadService.update(existing.id, updates).catch(() => { });
        }
      }
      return existing.id;
    }

    const newLeadId = generateUuid();

    let matchedSubSource: string | undefined = undefined;
    let targetFunnelId = data.initialFunnelId || waSource?.funnelId || (funnels.find(f => f.venueId === data.venueId && !f.isPostSale)?.id) || funnels.find(f => !f.isPostSale)?.id || 'comercial';

    if (waSource && data.firstMessage && !data.initialFunnelId) {
      const match = sourceService.matchWhatsAppSubSource(waSource, data.firstMessage);
      matchedSubSource = match.subSource;
      targetFunnelId = match.funnelId || targetFunnelId;
    }

    // Roleta Automática
    const autoSdr = getRoundRobinAssignment(targetFunnelId, data.venueId);
    const initialParticipants: LeadParticipant[] = autoSdr ? [{
      id: generateUuid(),
      collaboratorId: autoSdr.id,
      collaboratorName: autoSdr.name,
      collaboratorRole: autoSdr.role || 'sdr',
      collaboratorAvatarUrl: autoSdr.avatarUrl,
      action: 'round_robin',
      timestamp: new Date().toISOString(),
    }] : [];

    const leadCode = generateLeadCode();
    const cleanName = (data.name && data.name.trim() !== '') ? data.name.trim() : leadCode;

    const activities: LeadActivity[] = [
      {
        id: generateUuid(),
        leadId: newLeadId,
        timestamp: msgIso,
        type: 'creation',
        title: matchedSubSource ? `Lead captado via WhatsApp / ${matchedSubSource}` : 'Lead captado via WhatsApp API',
        authorName: 'WhatsApp API',
      }
    ];

    const effectiveMsgText = data.firstMessage?.trim() || (data.mediaUrl ? (data.mediaType === 'audio' ? WA_LABEL.audio : data.mediaType === 'image' ? WA_LABEL.image : data.mediaType === 'video' ? WA_LABEL.video : WA_LABEL.document) : '');

    if (effectiveMsgText || data.firstMessage || data.mediaUrl) {
      const isAudio = data.mediaType === 'audio' || (typeof effectiveMsgText === 'string' && isAudioLabel(effectiveMsgText)) || (typeof data.firstMessage === 'string' && data.firstMessage.toLowerCase().includes('voz'));
      activities.push({
        id: generateUuid(),
        messageId: data.messageId || undefined,
        leadId: newLeadId,
        timestamp: msgIso,
        type: 'contact',
        title: data.fromMe
          ? (isAudio ? 'Mensagem de voz enviada (Celular/Web)' : 'Mensagem enviada via WhatsApp (Celular/Web)')
          : (isAudio ? 'Mensagem de voz recebida' : 'Mensagem recebida no WhatsApp'),
        text: effectiveMsgText || data.firstMessage || '',
        mediaUrl: data.mediaUrl,
        mediaType: data.mediaType,
        authorName: data.fromMe ? 'WhatsApp App / Web' : (data.name || 'Cliente (WhatsApp)'),
        authorId: data.fromMe ? 'whatsapp_mobile' : 'lead',
        authorAvatarUrl: data.fromMe ? 'whatsapp_brand' : undefined,
        status: data.fromMe ? 'sent' : 'delivered',
        metadata: {
          ...(data.messageId ? { messageId: data.messageId } : {}),
          ...(waSource?.id ? { sourceId: waSource.id, senderSourceId: waSource.id, senderSourceName: waSource.name } : {}),
          ...(cleanPhoneDigits ? { fromPhone: cleanPhoneDigits } : {}),
        },
      });
    }

    if (autoSdr) {
      activities.unshift({
        id: generateUuid(),
        leadId: newLeadId,
        timestamp: new Date().toISOString(),
        type: 'status_change',
        title: 'Distribuição Automática',
        text: `Lead distribuído automaticamente pela Roleta Comercial do funil para o SDR ${autoSdr.name}.`,
        authorName: 'Robô F5 Automações',
        authorId: 'system_bot',
        authorAvatarUrl: '/logo_f5.png',
      });
    }

    const targetVenueId = (isUuid(data.venueId) && scopedVenues.some(v => v.id === data.venueId) ? data.venueId : null)
      || (waSource?.venueId && isUuid(waSource.venueId) && scopedVenues.some(v => v.id === waSource.venueId) ? waSource.venueId : null)
      || (isUuid(activeVenueId) && scopedVenues.some(v => v.id === activeVenueId) ? activeVenueId : null)
      || (scopedVenues.length > 0 ? scopedVenues[0].id : null)
      || (currentUser?.venueIds?.[0] || 'all');

    // Master do lead = Master da unidade escolhida (nunca o da tela, se forem diferentes)
    const resolvedMasterId = scopedVenues.find(v => v.id === targetVenueId)?.masterId || scopedMasterId || currentUser?.id;

    // Garante que o funil padrão para leads de entrada seja comercial (e não pós-venda) e pertença ao tenant
    const commercialFunnels = scopedFunnels.filter(f => !f.isPostSale && f.category !== 'Pós-Venda' && f.category !== 'pos_venda');
    const commercialFunnelForVenue = commercialFunnels.find(f =>
      f.venueId === targetVenueId || f.venueId === 'all' || (Array.isArray(f.sharedVenueIds) && f.sharedVenueIds.includes(targetVenueId))
    );

    const targetSourceFunnel = data.initialFunnelId ? scopedFunnels.find(f => f.id === data.initialFunnelId) : (waSource?.funnelId ? scopedFunnels.find(f => f.id === waSource.funnelId) : null);
    const isExplicitPostSaleTarget = data.initialFunnelId === 'post_sale_default' ||
      waSource?.funnelId === 'post_sale_default' ||
      Boolean(targetSourceFunnel && (targetSourceFunnel.isPostSale || targetSourceFunnel.category === 'Pós-Venda' || targetSourceFunnel.category === 'pos_venda'));

    const matchedFunnel = isExplicitPostSaleTarget
      ? (targetSourceFunnel || scopedFunnels.find(f => f.isPostSale || f.category === 'Pós-Venda') || scopedFunnels[0])
      : ((data.initialFunnelId && isUuid(data.initialFunnelId) ? commercialFunnels.find(f => f.id === data.initialFunnelId) : null)
        || commercialFunnels.find(f => (f.id === targetFunnelId || f.name === targetFunnelId) && isUuid(f.id))
        || commercialFunnelForVenue
        || commercialFunnels.find(f => f.venueId === targetVenueId && isUuid(f.id))
        || commercialFunnels[0]
        || scopedFunnels[0]);

    const isTargetPostSale = isExplicitPostSaleTarget;

    let validFunnelId: string | undefined = undefined;
    if (isTargetPostSale) {
      // Funil informado só vale se for da conta aberta
      validFunnelId = (data.initialFunnelId && isUuid(data.initialFunnelId) && scopedFunnels.some(f => f.id === data.initialFunnelId))
        ? data.initialFunnelId
        : (matchedFunnel?.id || (waSource?.funnelId && scopedFunnels.some(f => f.id === waSource.funnelId) ? waSource.funnelId : undefined) || 'post_sale_default');
    } else {
      // Regra Suprema F5: Lead comercial NUNCA pode ter funil de Pós-Venda. Se vier por engano, vira lead sem funil (undefined).
      if (data.initialFunnelId && isUuid(data.initialFunnelId)) {
        const checkF = scopedFunnels.find(f => f.id === data.initialFunnelId);
        validFunnelId = (checkF && !checkF.isPostSale && checkF.category !== 'Pós-Venda') ? data.initialFunnelId : undefined;
      } else if (matchedFunnel && !matchedFunnel.isPostSale && matchedFunnel.category !== 'Pós-Venda') {
        validFunnelId = matchedFunnel.id;
      } else {
        validFunnelId = commercialFunnelForVenue?.id || commercialFunnels[0]?.id;
      }
    }

    // Resolução de SDR para o funil validado via roleta automática configurada no funil/unidade
    let effectiveAutoSdr = autoSdr;
    if (!effectiveAutoSdr && validFunnelId) {
      effectiveAutoSdr = getRoundRobinAssignment(validFunnelId, targetVenueId);
    }
    if (effectiveAutoSdr && initialParticipants.length === 0) {
      initialParticipants.push({
        id: generateUuid(),
        collaboratorId: effectiveAutoSdr.id,
        collaboratorName: effectiveAutoSdr.name,
        collaboratorRole: effectiveAutoSdr.role || 'sdr',
        collaboratorAvatarUrl: effectiveAutoSdr.avatarUrl,
        action: 'round_robin',
        timestamp: new Date().toISOString(),
      });
    }

    // Respeita estritamente a Caixa de Entrada do Funil:
    // Se isEntryStageActive === false, o lead entra DIRETAMENTE na 1ª etapa disponível de negociação (e NUNCA em 'new_lead')
    const isEntryActive = matchedFunnel ? (matchedFunnel.isEntryStageActive !== false) : true;
    let resolvedStageId: string = 'new_lead';

    if (matchedFunnel?.stages && matchedFunnel.stages.length > 0) {
      if (isEntryActive) {
        resolvedStageId = matchedFunnel.stages.find(s => s.id === 'new_lead')?.id || matchedFunnel.stages[0].id;
      } else {
        // Caixa de Entrada desativada: pega a 1ª etapa disponível que não seja de entrada
        const nonEntryStages = matchedFunnel.stages.filter(s => s.id !== 'new_lead' && !s.name.toLowerCase().includes('entrada'));
        resolvedStageId = nonEntryStages[0]?.id || matchedFunnel.stages[0].id;
      }
    } else {
      resolvedStageId = isTargetPostSale ? 'onboarding' : (isEntryActive ? 'new_lead' : 'in_negotiation');
    }

    // Verifica se o telefone pertence a um Fornecedor ou Colaborador cadastrado:
    // Se sim, NUNCA classifica como Lead comercial nem dispara roleta/métricas do dashboard.
    let matchedExtraContact: { id: string; isSupplier?: boolean; isCollaborator?: boolean; name?: string } | null = null;
    if (isSupabaseConfigured && resolvedMasterId && cleanPhoneDigits && cleanPhoneDigits.length >= 8) {
      try {
        const phoneMap = await contactService.findByPhones(resolvedMasterId, [cleanPhoneDigits], await getContactBaseIds([targetVenueId]));
        const foundExtra = Array.from(phoneMap.values()).find((c: any) => Boolean(c.isSupplier || c.isCollaborator)) as any;
        if (foundExtra) {
          matchedExtraContact = { id: foundExtra.id, isSupplier: foundExtra.isSupplier, isCollaborator: foundExtra.isCollaborator, name: foundExtra.name };
        }
      } catch { /* ignore */ }
    }

    // Herança e Auto-Vínculo de Contrato via Contato / Telefone
    let inheritedContractId: string | undefined = undefined;
    let inheritedContactId: string | undefined = matchedExtraContact?.id;
    let inheritedRole: any = isTargetPostSale ? 'cliente' : undefined;

    if (!matchedExtraContact && cleanPhoneDigits && cleanPhoneDigits.length >= 8) {
      try {
        const found = await contractService.findContractByPhoneOrContact({
          phone: cleanPhoneDigits,
          masterId: resolvedMasterId
        });
        if (found?.contract) {
          inheritedContractId = found.contract.id;
          inheritedContactId = found.contract.contactId;
          inheritedRole = found.kinship || (isTargetPostSale ? 'cliente' : undefined);
        }
      } catch (err) {
        console.warn('[createLeadFromWhatsApp] Falha ao verificar contrato por telefone:', err);
      }
    }

    const extraRoleLabel = matchedExtraContact
      ? (matchedExtraContact.isCollaborator ? 'Colaborador' : 'Fornecedor')
      : null;

    const newLead: Lead = {
      id: newLeadId,
      masterId: resolvedMasterId,
      code: extraRoleLabel ? `${matchedExtraContact?.isCollaborator ? 'COL' : 'FORN'}-${leadCode.replace('LEAD-', '')}` : (isTargetPostSale ? `CLI-${leadCode.replace('LEAD-', '')}` : leadCode),
      debutanteId: '',
      debutanteName: '',
      debutanteSlug: '',
      venueId: targetVenueId,
      funnelId: validFunnelId,
      contractId: inheritedContractId,
      associated_contract_id: inheritedContractId,
      contactId: inheritedContactId,
      sourceId: waSource?.id,
      source: 'whatsapp',
      sourceName: waSource?.name || 'WhatsApp API',
      subSource: matchedSubSource,
      name: matchedExtraContact?.name || cleanName,
      phone: data.phone,
      avatarUrl: data.avatarUrl,
      age: 15,
      group: extraRoleLabel || (isTargetPostSale ? 'Pós-Venda' : 'WhatsApp'),
      tags: extraRoleLabel ? [extraRoleLabel] : (isTargetPostSale ? ['Cliente'] : (inheritedContractId ? ['Cliente c/ Contrato'] : [])),
      notes: effectiveMsgText ? (data.fromMe ? `Conversa iniciada via WhatsApp: "${effectiveMsgText}"` : `Primeira mensagem via WhatsApp: "${effectiveMsgText}"`) : undefined,
      sdrId: extraRoleLabel ? undefined : (effectiveAutoSdr ? effectiveAutoSdr.id : undefined),
      sdrName: extraRoleLabel ? undefined : (effectiveAutoSdr ? effectiveAutoSdr.name : undefined),
      assignedTo: extraRoleLabel ? undefined : (effectiveAutoSdr ? effectiveAutoSdr.name : undefined),
      stage: (data.initialStage || resolvedStageId) as CrmStage,
      isClient: extraRoleLabel ? false : Boolean(isTargetPostSale),
      isValidated: false,
      pointsGranted: 0,
      participants: extraRoleLabel ? [] : initialParticipants,
      tasks: [],
      activities,
      temperature: undefined,
      eventType: undefined,
      primaryContactRole: inheritedRole || ('cliente' as any),
      contacts: [],
      unreadCount: data.fromMe ? 0 : 1,
      lastInteractionAt: msgIso,
      lastMessageAt: effectiveMsgText ? msgIso : undefined,
      lastMessageText: effectiveMsgText ? effectiveMsgText.replace(/^\[media:[^\]]*\]\s*/i, '').trim().slice(0, 200) : undefined,
      lastMessageDirection: data.fromMe ? 'outgoing' : 'incoming',
      // Data de ENTRADA: a da (primeira) mensagem real. Lead sincronizado nunca entra "hoje".
      createdAt: msgIso,
      updatedAt: new Date().toISOString().split('T')[0],
    };

    setLeads(prev => [newLead, ...prev]);
    // Atualiza o ref IMEDIATAMENTE (sem esperar React re-renderizar)
    // para que a próxima mensagem na fila já encontre este lead e não duplique
    leadsRef.current = [newLead, ...leadsRef.current];

    if (isSupabaseConfigured) {
      await leadService.upsert(newLead);
      if (activities && activities.length > 0) {
        for (const act of activities) {
          await leadService.addActivity(newLeadId, act).catch(() => { });
        }
      }
      if (waSource?.id) {
        await sourceService.recordEvent(waSource.id, data.venueId, 'lead_created', newLeadId, {
          sourceName: waSource.name,
          subSource: matchedSubSource,
          funnelId: targetFunnelId,
          phone: data.phone,
        });
      }
    }

    return newLeadId;
  };

  // ── UAZAPI Real-Time SSE Listener (Localhost & Browser Ao Vivo) ────
  // Sincroniza refs a cada mudança de estado para uso dentro do callback SSE
  useEffect(() => {
    leadsRef.current = leads;
  }, [leads]);

  useEffect(() => {
    clientsRef.current = clients;
  }, [clients]);

  useEffect(() => {
    venuesRef.current = venues;
  }, [venues]);

  useEffect(() => {
    // 1. Sincroniza instâncias ativas do WhatsApp (re-executa só quando sources ou scopedVenues muda)
    // REGRA SUPREMA MULTI-TENANT: Apenas instâncias pertencentes às casas do Master logado!
    if (!currentUser || !scopedMasterId || scopedVenues.length === 0) {
      uazapiSseService.syncActiveInstances([]);
      return;
    }

    // Negócios do usuário + as que compartilham Conexões com elas (definido pelo Master)
    const scopedVenueIdSet = new Set(scopedVenueIdsFor('connections'));
    const activeWaSources = sources.filter(s => {
      if (s.type !== 'whatsapp_api' || s.status !== 'active' || isCallsOnlySource(s)) return false;
      // Só instâncias com unidade do Master aberto (ou compartilhada com ele). Sem unidade: nunca escuta.
      if (!s.venueId || !scopedVenueIdSet.has(s.venueId)) return false;
      if (s.masterId && s.masterId !== scopedMasterId) return false;
      return true;
    });

    const activeWaTokens = activeWaSources
      .map(s => {
        const tok = s.whatsappInstanceId ||
          (s.configuration as any)?.token ||
          (s.configuration as any)?.instanceToken ||
          (s.configuration as any)?.instanceKey ||
          '';
        return tok.trim();
      })
      .filter(Boolean);

    uazapiSseService.syncActiveInstances(activeWaTokens);

    // Auto-configura webhook da UAZAPI para garantir ingestão mesmo quando o navegador estiver fechado.
    // Nunca a partir de dev/preview: apontaria a instância real para um endereço que a UAZAPI não alcança
    // (localhost, IP de rede local, preview *.vercel.app) e as mensagens parariam de entrar.
    const envWebhookUrl = String((import.meta as any).env?.VITE_WEBHOOK_PUBLIC_URL || '').trim();
    const isNonProductionHost = isNonProductionHostname(typeof window !== 'undefined' ? window.location.hostname : '');
    if (typeof window !== 'undefined' && activeWaTokens.length > 0 && (envWebhookUrl || !isNonProductionHost)) {
      // Configurado pelo SERVIDOR (URL com segredo, só origens do próprio Master), uma vez por sessão e conjunto de origens.
      // Antes cada navegador reenviava POST /webhook para todas as instâncias a cada mudança em `sources`.
      const sessionKey = `f5_wa_webhook_cfg_${activeWaTokens.length}_${activeWaTokens.map(t => t.slice(-4)).sort().join('')}`;
      try {
        if (!sessionStorage.getItem(sessionKey)) {
          sessionStorage.setItem(sessionKey, '1');
          uazapiService.configureWebhooksViaServer().catch(() => {
            try { sessionStorage.removeItem(sessionKey); } catch { /* ignore */ }
          });
        }
      } catch { /* sessionStorage indisponível */ }
    }
  }, [sources, scopedVenues, scopedVenueIdsFor, scopedMasterId, currentUser]);

  const processedMessageIdsRef = React.useRef<Set<string>>(new Set());
  // Valores atuais para o ouvinte do SSE (registrado uma vez): sem isso ele usava o Master, os funis e as
  // funções do primeiro render e regravava dados velhos do lead a cada mensagem.
  const scopedMasterIdRef = React.useRef<string | null>(null);
  const activeVenueIdRef = React.useRef<string | null>(null);
  const updateLeadDataRef = React.useRef<((leadId: string, data: Partial<Lead>) => void) | null>(null);
  const createLeadFromWhatsAppRef = React.useRef<typeof createLeadFromWhatsApp | null>(null);
  scopedMasterIdRef.current = scopedMasterId;
  activeVenueIdRef.current = activeVenueId;
  createLeadFromWhatsAppRef.current = createLeadFromWhatsApp;

  // O listener SSE só é registrado UMA vez (deps vazias) e lê estado via refs
  useEffect(() => {
    // ESCRITOR ÚNICO: em produção o webhook (api/whatsapp-webhook.ts) grava mensagens, leads, não lidas e mídia.
    // O navegador só atualiza a tela (baixa latência); o valor oficial chega pelo Realtime.
    // Em localhost/preview o webhook não aponta para cá, então o navegador continua gravando (teste visual local).
    const browserPersists = isNonProductionHostname(typeof window !== 'undefined' ? window.location.hostname : '');
    /** Atualiza só a tela (leads e clientes), sem gravar no banco. */
    const patchLeadLocally = (leadId: string, data: Partial<Lead>) => {
      setLeads(prev => {
        let found = false;
        const updated = prev.map(l => {
          if (l.id !== leadId) return l;
          found = true;
          return { ...l, ...data };
        });
        if (found) leadsRef.current = updated;
        return found ? updated : prev;
      });
      setClients(prev => {
        let found = false;
        const updated = prev.map(c => {
          if (c.id !== leadId) return c;
          found = true;
          return { ...c, ...(data as any) };
        });
        if (found) clientsRef.current = updated;
        return found ? updated : prev;
      });
    };
    /** Grava só os campos de identificação (nome, foto, telefone, JID/LID): o serviço mescla com a linha atual do banco. */
    const saveLeadIdentity = (leadId: string, data: Partial<Lead>) => {
      const identity: Partial<Lead> = {};
      (['name', 'avatarUrl', 'phone', 'whatsappJid', 'whatsappLid'] as const).forEach(k => {
        if (data[k] !== undefined) (identity as any)[k] = data[k];
      });
      if (Object.keys(identity).length > 0 && isSupabaseConfigured) leadService.update(leadId, identity).catch(() => { });
    };
    /** Tela sempre; banco só fora de produção (onde o webhook não chega) e, em produção, só a identificação. */
    const applyLeadUpdate = (leadId: string, data: Partial<Lead>) => {
      if (browserPersists) {
        (updateLeadDataRef.current || patchLeadLocally)(leadId, data);
      } else {
        patchLeadLocally(leadId, data);
        saveLeadIdentity(leadId, data);
      }
    };

    const unsubscribe = uazapiSseService.onMessage(async (incoming) => {
      const scopedMasterId = scopedMasterIdRef.current;
      const funnels = funnelsRef.current;
      const currentUser = currentUserRef.current;
      // Deduplicação estrita de ID único de mensagem (evita duplicatas da mesma mensagem por reconexões)
      const effectiveMessageId = incoming.messageId || incoming.rawPayload?.key?.id || incoming.rawPayload?.id || (incoming.rawPayload as any)?.messageId;
      if (effectiveMessageId) {
        if (processedMessageIdsRef.current.has(effectiveMessageId)) return;
        processedMessageIdsRef.current.add(effectiveMessageId);
        if (processedMessageIdsRef.current.size > 5000) {
          const [first] = processedMessageIdsRef.current;
          processedMessageIdsRef.current.delete(first);
        }
      }

      const isFromMe = incoming.fromMe === true;

      // 1. Resolve o número real de WhatsApp, nome de contato e avatar antes de qualquer processamento
      let cleanPhone = incoming.senderPhone.replace(/\D/g, '');
      let effectiveSenderName = incoming.senderName;
      let effectiveAvatar = incoming.profilePicUrl;

      // Apenas resolve nome/avatar do perfil do payload se for mensagem recebida do cliente (evita pegar dados do atendente no fromMe)
      if (!isFromMe) {
        const resolved = await uazapiService.resolveContactPhoneAndProfile(
          incoming.instanceToken,
          incoming.senderPhone,
          incoming.rawPayload
        );
        cleanPhone = (resolved.phone || incoming.senderPhone).replace(/\D/g, '');
        effectiveSenderName = resolved.name || incoming.senderName;
        effectiveAvatar = resolved.avatarUrl || incoming.profilePicUrl;
      } else if (isLidIdentifier(cleanPhone) || incoming.senderPhone.includes('@lid')) {
        // Se a mensagem foi enviada pelo celular do atendente e o identificador do destinatário for um LID, resolve para o número real!
        const resolved = await uazapiService.resolveContactPhoneAndProfile(
          incoming.instanceToken,
          cleanPhone,
          incoming.rawPayload
        );
        if (resolved.phone && !isLidIdentifier(resolved.phone)) {
          cleanPhone = resolved.phone.replace(/\D/g, '');
        }
      }

      if (!cleanPhone || cleanPhone.length < 8) return;


      // Execução sequencial com trava atômica por telefone
      await enqueuePhoneAction(cleanPhone, async () => {
        const currentLeads = leadsRef.current;
        const currentSources = sourcesRef.current;
        const currentVenues = venuesRef.current;

        // Procura a Origem correspondente com precisão
        const incomingToken = (incoming.instanceToken || '').trim();
        const incomingOwner = (incoming.rawPayload?.owner || incoming.rawPayload?.phone || incoming.rawPayload?.fromMePhone || '').replace(/\D/g, '');
        const incomingInstName = (incoming.rawPayload?.instance || incoming.rawPayload?.instanceName || '').toLowerCase();

        // Cascata por precisao: 1) token exato, 2) telefone conectado, 3) nome EXATO da instancia. O primeiro criterio que
        // acha uma origem vence (antes, qualquer criterio em OR deixava um chip de nome parecido ganhar do token exato).
        const tokenOf = (s: any) => String(s.whatsappInstanceId || s.configuration?.token || s.configuration?.instanceToken || s.configuration?.instanceKey || '').trim();
        const phoneOf = (s: any) => String(s.configuration?.connectedPhone || '').replace(/\D/g, '');
        const matchedSource =
          // Token canônico (whatsappInstanceId) vence token velho esquecido no `configuration` de outra origem
          (incomingToken ? currentSources.find(s => String(s.whatsappInstanceId || '').trim() === incomingToken) : undefined) ||
          (incomingToken ? currentSources.find(s => tokenOf(s) && tokenOf(s) === incomingToken) : undefined) ||
          (incomingToken ? currentSources.find(s => phoneOf(s) && phoneOf(s) === incomingToken.replace(/\D/g, '')) : undefined) ||
          (incomingOwner ? currentSources.find(s => phoneOf(s) && phoneOf(s) === incomingOwner) : undefined) ||
          (incomingInstName ? currentSources.find(s => s.name.toLowerCase() === incomingInstName) : undefined);

        // REGRA SUPREMA MULTI-TENANT: O navegador do usuário logado NUNCA processa mensagens de instâncias de outro Master!
        if (!matchedSource) {
          return;
        }

        const sourceVenue = currentVenues.find(v => v.id === matchedSource.venueId);
        // A origem TEM de ser de uma unidade do Master aberto. Sem unidade, sem conta aberta ou de outro Master: descarta.
        if (
          !scopedMasterId ||
          !matchedSource.venueId ||
          !sourceVenue ||
          (sourceVenue.masterId && sourceVenue.masterId !== scopedMasterId) ||
          (matchedSource.masterId && matchedSource.masterId !== scopedMasterId)
        ) {
          console.warn(`[Multi-Tenant Guard] Mensagem de instância (${incoming.instanceToken}) pertence a outro Master. Descartando processamento local.`);
          return;
        }

        const rawJid = incoming.rawPayload?.key?.remoteJid || incoming.rawPayload?.remoteJid || incoming.rawPayload?.chatId || '';
        const rawLid = (isLidIdentifier(incoming.senderPhone) ? incoming.senderPhone : '') || (rawJid.includes('@lid') ? rawJid : '');

        // Determina a empresa/master proprietária da origem WhatsApp
        const sourceMasterId = sourceVenue?.masterId || (matchedSource as any)?.masterId || (matchedSource as any)?.master_id || scopedMasterId;
        const tenantVenues = currentVenues.filter(v => (sourceMasterId && v.masterId === sourceMasterId) || v.id === matchedSource?.venueId);
        const tenantVenueIds = new Set(tenantVenues.map(v => v.id));

        // Isola a lista de leads candidatos para a mesma empresa/master da conexão
        const tenantLeads = currentLeads.filter(l => {
          if (sourceMasterId && l.masterId && l.masterId !== sourceMasterId) return false;
          if (tenantVenueIds.size > 0 && l.venueId && !tenantVenueIds.has(l.venueId)) {
            // Se o funil do lead for compartilhado com uma das casas do tenant (ex: ERL / Rose), não descarta
            const leadFunnel = funnels.find((f: CommercialFunnel) => f.id === l.funnelId);
            const isSharedWithTenant = leadFunnel && (
              (leadFunnel.sharedVenueIds && leadFunnel.sharedVenueIds.some((id: string) => tenantVenueIds.has(id))) ||
              ((leadFunnel as any).shared_venue_ids && (leadFunnel as any).shared_venue_ids.some((id: string) => tenantVenueIds.has(id)))
            );
            if (!isSharedWithTenant) return false;
          }
          return true;
        });

        // Determina se a origem receptora é de Pós-Venda ou Comercial
        const targetSourceFunnelId = matchedSource?.funnelId;
        const isSourcePostSale = targetSourceFunnelId === 'post_sale_default' ||
          funnels.some(f => f.id === targetSourceFunnelId && (f.isPostSale || f.category === 'Pós-Venda'));

        // Conversa de CONTRATO (pos-venda): origem de pos-venda casa primeiro com o cliente pelo telefone
        // (contratante ou pessoas vinculadas) e grava a mensagem em clients.activities e no Supabase.
        if (isSourcePostSale) {
          const candidateClients = clientsRef.current.filter(c => {
            if ((c as any).isRemovedFromFunnel || c.stage === 'archived') return false;
            if (sourceMasterId && c.masterId && c.masterId !== sourceMasterId) return false;
            if (tenantVenueIds.size > 0 && c.venueId && !tenantVenueIds.has(c.venueId)) return false;
            if (c.payerPhone && isPhoneMatch(c.payerPhone, cleanPhone)) return true;
            return Boolean((c.contacts || []).some((ct: any) => ct?.phone && isPhoneMatch(ct.phone, cleanPhone)));
          });

          // REGRA DE OURO: Casa ESTRITAMENTE com o cliente do funil da origem/instância!
          const matchedClient = targetSourceFunnelId
            ? candidateClients.find(c => c.funnelId === targetSourceFunnelId) || null
            : null;

          if (matchedClient) {
            const isAudioMsg = incoming.mediaType === 'audio' || isAudioLabel(incoming.text) || incoming.text?.toLowerCase().includes('voz');
            const clientAct: LeadActivity = {
              id: generateUuid(),
              messageId: incoming.messageId,
              quotedMessage: incoming.quotedMessage,
              leadId: matchedClient.id,
              timestamp: incoming.timestamp || new Date().toISOString(),
              type: 'contact',
              title: isFromMe
                ? (isAudioMsg ? 'Mensagem de voz enviada (Celular/Web)' : 'Mensagem enviada via WhatsApp (Celular/Web)')
                : (isAudioMsg ? 'Mensagem de voz recebida' : 'Mensagem recebida no WhatsApp'),
              text: incoming.text,
              mediaUrl: incoming.mediaUrl,
              mediaType: incoming.mediaType,
              authorName: isFromMe ? 'WhatsApp App / Web' : (effectiveSenderName || matchedClient.payerName || matchedClient.name || 'Cliente (WhatsApp)'),
              authorId: isFromMe ? 'whatsapp_mobile' : 'lead',
              authorAvatarUrl: isFromMe ? 'whatsapp_brand' : undefined,
              status: isFromMe ? 'sent' : 'delivered',
              metadata: {
                messageId: incoming.messageId,
                sourceId: matchedSource.id,
                senderSourceId: matchedSource.id,
                senderSourceName: matchedSource.name,
                quotedMessage: incoming.quotedMessage,
              },
            } as LeadActivity;
            const existingActs = ((matchedClient as any).activities || []) as LeadActivity[];
            // Deduplica por messageId normalizado (mensagem enviada por nos ja foi registrada localmente)
            const incMsgId = normalizeMessageId(incoming.messageId);
            const alreadyThere = incMsgId && existingActs.some(a => normalizeMessageId(a.messageId) === incMsgId);
            if (!alreadyThere) {
              const updatedActivities = mergeAndSortActivities(existingActs, [clientAct], matchedClient.id);
              const clientUpdates = {
                activities: updatedActivities,
                lastInteractionAt: clientAct.timestamp,
                lastMessageDirection: isFromMe ? 'outgoing' : 'incoming',
                lastMessageText: (clientAct.text || '').replace(/^\[media:[^\]]*\]\s*/i, '').trim().slice(0, 200),
                lastMessageAt: clientAct.timestamp,
                unreadCount: isFromMe ? 0 : ((matchedClient as any).unreadCount || 0) + 1,
              };

              applyLeadUpdate(matchedClient.id, clientUpdates as Partial<Lead>);

              // Fora de produção o navegador persiste (em produção quem grava é o webhook)
              if (isSupabaseConfigured && browserPersists) {
                leadService.addActivity(matchedClient.id, clientAct)
                  .catch(err => console.error('Erro ao salvar mensagem de pós-venda no Supabase:', err));
                clientService.upsert({
                  id: matchedClient.id,
                  updatedAt: new Date().toISOString(),
                } as any).catch(() => { });
              }
            }
            return;
          }
        }

        // Funil + numero, depois origem + numero (sem filtro comercial/cliente, como no webhook)
        let matchedLead: Lead | null = null;
        if (targetSourceFunnelId) {
          for (const pool of leadLookupPools(tenantLeads, targetSourceFunnelId, currentSources, funnels, matchedSource?.id)) {
            matchedLead = findMatchingLead(pool, {
              phone: cleanPhone,
              jid: rawJid,
              lid: rawLid,
              rawPayload: incoming.rawPayload,
            }).matchedLead || null;
            if (matchedLead) break;
          }
        }

        let existingLead: Lead | null = matchedLead;

        if (existingLead) {
          // ANTI-SPAM GUARD: Se o lead foi removido do funil (marcado como spam/telemarketing/removido),
          // DESCARTA IMEDIATAMENTE a mensagem. Não salva no banco, não gera atividade, não altera unreadCount.
          if (existingLead.isRemovedFromFunnel) {
            console.warn(`[Anti-Spam Guard] Mensagem ignorada e descartada para lead removido do funil: ${existingLead.name} (${existingLead.phone})`);
            return;
          }

          const leadUpdates: Partial<Lead> = {};

          // 1. Vincula e preserva JID e LID no Lead
          if (rawJid && !existingLead.whatsappJid) leadUpdates.whatsappJid = rawJid;
          if (rawLid && !existingLead.whatsappLid) leadUpdates.whatsappLid = rawLid;

          // 2. Auto-cura de número de telefone (se anteriormente gravado como LID e agora temos o número real)
          const isOldPhoneLid = isLidIdentifier(existingLead.phone);
          if (isOldPhoneLid && !isLidIdentifier(cleanPhone) && cleanPhone.length <= 13) {
            leadUpdates.phone = cleanPhone;
          }

          // 3. Auto-cura de nome: NUNCA sobrescreve com apelidos de agenda ("Mãe", "Pai", etc.)
          if (
            !isFromMe &&
            effectiveSenderName &&
            !isGenericOrFamilyNickname(effectiveSenderName) &&
            (!existingLead.name || isGenericOrFamilyNickname(existingLead.name) || existingLead.name.startsWith('LEAD-') || existingLead.name === existingLead.code)
          ) {
            leadUpdates.name = effectiveSenderName;
          }

          // 4. Foto de perfil imediata (apenas para mensagens recebidas do cliente)
          if (!isFromMe && effectiveAvatar && !existingLead.avatarUrl) {
            leadUpdates.avatarUrl = effectiveAvatar;
          }

          // Adiciona atividade na timeline
          const newActId = generateUuid();
          const isAudio = incoming.mediaType === 'audio' || isAudioLabel(incoming.text) || incoming.text?.toLowerCase().includes('voz');
          const newAct: LeadActivity = {
            id: newActId,
            messageId: incoming.messageId,
            quotedMessage: incoming.quotedMessage,
            leadId: existingLead.id,
            timestamp: incoming.timestamp || new Date().toISOString(),
            type: 'contact',
            title: isFromMe
              ? (isAudio ? 'Mensagem de voz enviada (Celular/Web)' : incoming.mediaType === 'image' ? 'Foto enviada (Celular/Web)' : incoming.mediaType === 'video' ? 'Vídeo enviado (Celular/Web)' : incoming.mediaType === 'document' ? 'Documento enviado (Celular/Web)' : 'Mensagem enviada via WhatsApp (Celular/Web)')
              : (isAudio ? 'Mensagem de voz recebida' : incoming.mediaType === 'image' ? 'Foto recebida' : incoming.mediaType === 'video' ? 'Vídeo recebido' : incoming.mediaType === 'document' ? 'Documento recebido' : 'Mensagem recebida no WhatsApp'),
            text: incoming.text,
            mediaUrl: incoming.mediaUrl,
            mediaType: incoming.mediaType,
            authorName: isFromMe ? 'WhatsApp App / Web' : (effectiveSenderName || existingLead.name || 'Cliente (WhatsApp)'),
            authorId: isFromMe ? 'whatsapp_mobile' : 'lead',
            authorAvatarUrl: isFromMe ? 'whatsapp_brand' : undefined,
            status: isFromMe ? 'sent' : 'delivered',
            metadata: {
              messageId: incoming.messageId,
              // Origem (chip) da mensagem: necessária para baixar a mídia depois com o token certo (nunca grava o token)
              sourceId: matchedSource?.id,
              // Numero (chip) por onde a mensagem passou: separa a conversa por WhatsApp quando o lead tem 2+ numeros
              senderSourceId: matchedSource?.id,
              senderSourceName: matchedSource?.name,
              fromPhone: cleanPhone,
              quotedMessage: incoming.quotedMessage,
            },
          };

          const updatedActivities = mergeAndSortActivities(existingLead.activities || [], [newAct], existingLead.id);
          leadUpdates.activities = updatedActivities;
          leadUpdates.updatedAt = new Date().toISOString().split('T')[0];
          leadUpdates.lastInteractionAt = incoming.timestamp || new Date().toISOString();
          leadUpdates.lastMessageDirection = isFromMe ? 'outgoing' : 'incoming';
          const ssePreview = (newAct.text || '').replace(/^\[media:[^\]]*\]\s*/i, '').trim();
          const sseMediaLabel = incoming.mediaType && incoming.mediaType !== 'text'
            ? ({ image: '[Foto]', video: '[Vídeo]', audio: '[Áudio]', document: '[Documento]' } as Record<string, string>)[incoming.mediaType] || ''
            : '';
          const sseLastText = `${sseMediaLabel} ${ssePreview}`.trim().slice(0, 200);
          if (sseLastText) {
            leadUpdates.lastMessageText = sseLastText;
            leadUpdates.lastMessageAt = leadUpdates.lastInteractionAt;
          }

          // Não lidas: em produção o valor oficial (somado pelo webhook) chega pelo Realtime
          if (!isFromMe && browserPersists) {
            leadUpdates.unreadCount = (existingLead.unreadCount || 0) + 1;
          } else if (isFromMe) {
            // Mensagem nossa (celular/WhatsApp Web) é resposta: tudo antes dela fica visto
            leadUpdates.unreadCount = 0;
          }

          applyLeadUpdate(existingLead.id, leadUpdates);

          if (isSupabaseConfigured && browserPersists) {
            leadService.addActivity(existingLead.id, newAct)
              .catch(err => console.error('Erro ao salvar mensagem recebida no Supabase:', err));
          }

          // Ingestão assíncrona de mídia transitória recebida (áudios, imagens, docs) para o Cloudflare R2.
          // Em produção o webhook já salva a mídia (sem limite de peso do navegador).
          if (browserPersists && incoming.messageId && incoming.instanceToken && incoming.mediaType && incoming.mediaType !== 'text') {
            const sseSourceId = matchedSource?.id;
            const sseMasterId = currentUserRef.current?.masterId || currentUserRef.current?.id;
            whatsappMediaService.ingestTransientMedia({
              instanceToken: incoming.instanceToken,
              messageId: incoming.messageId,
              instanceId: sseSourceId || 'default', // pasta por origem, nunca o token
              transcribeAudio: false,
              enforcePolicy: { mediaType: incoming.mediaType }, // foto até 2 MB, vídeo até 10 MB, doc até 5 MB, áudio sempre
            }).then((ingestRes) => {
              if (ingestRes.permanentR2Url) {
                setLeads(prev => prev.map(l => {
                  if (l.id !== existingLead.id) return l;
                  return {
                    ...l,
                    activities: (l.activities || []).map(a => a.id === newActId ? { ...a, mediaUrl: ingestRes.permanentR2Url } : a),
                  };
                }));
                if (isSupabaseConfigured) {
                  leadService.updateActivity(newActId, { mediaUrl: ingestRes.permanentR2Url, mediaType: incoming.mediaType }).catch(() => { });
                }
                mediaStorageService.register({
                  masterId: sseMasterId || '',
                  venueId: existingLead.venueId,
                  sourceId: sseSourceId,
                  leadId: existingLead.id,
                  activityId: newActId,
                  messageId: incoming.messageId,
                  mediaType: incoming.mediaType,
                  mimetype: ingestRes.mimetype,
                  fileName: ingestRes.fileName,
                  sizeBytes: ingestRes.fileSize,
                  r2Key: ingestRes.r2Key,
                  publicUrl: ingestRes.permanentR2Url,
                  status: 'stored',
                });
              }
            }).catch((ingestErr) => {
              // Mídia pesada (política de armazenamento) fica pendente com o peso; outras falhas viram download manual com o motivo.
              const isPending = ingestErr instanceof MediaPendingError;
              if (!isPending) console.warn('[WhatsApp] Mídia não foi salva automaticamente:', ingestErr?.message || ingestErr);
              const failMeta = {
                needsManualDownload: true,
                mediaError: isPending ? undefined : ((ingestErr as any)?.kind || 'unknown'),
                mediaSizeBytes: isPending ? (ingestErr as MediaPendingError).sizeBytes : undefined,
              };
              mediaStorageService.register({
                masterId: sseMasterId || '',
                venueId: existingLead.venueId,
                sourceId: sseSourceId,
                leadId: existingLead.id,
                activityId: newActId,
                messageId: incoming.messageId,
                mediaType: incoming.mediaType,
                sizeBytes: isPending ? (ingestErr as MediaPendingError).sizeBytes : undefined,
                status: isPending ? 'pending' : 'unavailable',
                failureReason: isPending ? (ingestErr as Error).message : ((ingestErr as any)?.kind || 'unknown'),
              });
              setLeads(prev => prev.map(l => l.id !== existingLead.id ? l : {
                ...l,
                activities: (l.activities || []).map(a => a.id === newActId
                  ? { ...a, needsManualDownload: true, metadata: { ...(a.metadata || {}), ...failMeta } }
                  : a),
              }));
              if (isSupabaseConfigured) {
                leadService.updateActivity(newActId, { metadata: { ...(newAct.metadata || {}), ...failMeta } }).catch(() => { });
              }
            });
          }

          // Puxa informações atualizadas de contato e foto sob demanda via POST /chat/details
          if (incoming.instanceToken && (!existingLead.avatarUrl || !existingLead.name || existingLead.name.startsWith('LEAD-') || isOldPhoneLid)) {
            uazapiService.fetchChatDetails(incoming.instanceToken, cleanPhone)
              .then(async (details) => {
                if (!details) return;
                const liveUpdates: Partial<Lead> = {};
                const freshLeadState = leadsRef.current.find(l => l.id === existingLead.id) || existingLead;

                if (details.phone && !isLidIdentifier(details.phone) && isLidIdentifier(freshLeadState.phone)) {
                  liveUpdates.phone = details.phone.replace(/\D/g, '');
                }
                if (details.name && (!freshLeadState.name || freshLeadState.name.startsWith('LEAD-'))) {
                  liveUpdates.name = details.name;
                }
                if (details.image && !freshLeadState.avatarUrl) {
                  liveUpdates.avatarUrl = details.image;
                }
                if (Object.keys(liveUpdates).length > 0) {
                  patchLeadLocally(existingLead.id, liveUpdates);
                  saveLeadIdentity(existingLead.id, liveUpdates);
                }
                const currentMasterId = scopedMasterId || currentUser?.masterId || currentUser?.id;
                if (currentMasterId && incoming.instanceToken) {
                  whatsappMediaService.syncContactAvatar({ phone: cleanPhone, name: details.name || effectiveSenderName }, incoming.instanceToken, currentMasterId)
                    .then(res => {
                      if (res.updated && res.avatarUrl) {
                        patchLeadLocally(existingLead.id, { avatarUrl: res.avatarUrl });
                        saveLeadIdentity(existingLead.id, { avatarUrl: res.avatarUrl });
                      }
                    })
                    .catch(() => { });
                }
              })
              .catch(() => { });
          }
        } else {
          // Segurança Pós-Venda: Se a mensagem chegou em uma fonte vinculada ao Pós-Venda (Sucesso do Cliente),
          // e a Etapa de Entrada do Cliente NÃO estiver ativada, mensagens de números desconhecidos são ignoradas.
          const isTargetPostSale = matchedSource?.funnelId === 'post_sale_default' ||
            funnels.some(f => f.id === matchedSource?.funnelId && (f.isPostSale || f.category === 'Pós-Venda'));

          if (isTargetPostSale) {
            const postSaleFunnelObj =
              funnels.find(f => f.id === matchedSource?.funnelId) ||
              funnels.find(f => f.isPostSale || f.category === 'Pós-Venda');
            const isEntryActive = Boolean(postSaleFunnelObj?.isEntryStageActive);

            if (!isEntryActive) {
              console.info(`[WhatsApp Pós-Venda] Mensagem de número desconhecido (${cleanPhone}) ignorada pois a Etapa de Entrada do Cliente está desativada no funil.`);
              return;
            }
          }

          // Em produção o lead novo é criado pelo webhook (roleta de SDR, unidade da origem) e aparece pelo Realtime
          if (!browserPersists) return;
          const createLead = createLeadFromWhatsAppRef.current;
          if (!createLead) return;

          // Cria um novo Lead / Cliente automaticamente com telefone real e nome de contato resolvidos
          const venueId = matchedSource?.venueId || activeVenueIdRef.current || currentVenues[0]?.id || 'v1';
          const newId = await createLead({
            venueId,
            phone: cleanPhone,
            name: isFromMe ? undefined : effectiveSenderName,
            firstMessage: incoming.text,
            mediaUrl: incoming.mediaUrl,
            mediaType: incoming.mediaType,
            sourceId: matchedSource?.id,
            avatarUrl: effectiveAvatar || undefined,
            fromMe: isFromMe,
            initialFunnelId: matchedSource?.funnelId || (isTargetPostSale ? 'post_sale_default' : undefined),
            initialStage: isTargetPostSale ? ('new_lead' as any) : undefined,
            messageTimestamp: incoming.timestamp,
            messageId: incoming.messageId,
          });

          if (newId && incoming.instanceToken) {
            uazapiService.fetchChatDetails(incoming.instanceToken, cleanPhone)
              .then(async (details) => {
                if (!details) return;
                const liveUpdates: Partial<Lead> = {};
                if (details.phone && !isLidIdentifier(details.phone)) {
                  liveUpdates.phone = details.phone.replace(/\D/g, '');
                }
                if (details.name) liveUpdates.name = details.name;
                if (details.image) liveUpdates.avatarUrl = details.image;
                if (Object.keys(liveUpdates).length > 0) {
                  patchLeadLocally(newId, liveUpdates);
                  saveLeadIdentity(newId, liveUpdates);
                }
                const currentMasterId = scopedMasterId || currentUser?.masterId || currentUser?.id;
                if (currentMasterId && incoming.instanceToken) {
                  whatsappMediaService.syncContactAvatar({ phone: cleanPhone, name: details.name || effectiveSenderName }, incoming.instanceToken, currentMasterId)
                    .then(res => {
                      if (res.updated && res.avatarUrl) {
                        patchLeadLocally(newId, { avatarUrl: res.avatarUrl });
                        saveLeadIdentity(newId, { avatarUrl: res.avatarUrl });
                      }
                    })
                    .catch(() => { });
                }
              })
              .catch(() => { });
          }
        }
      });
    });

    return () => {
      unsubscribe();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const lastDisconnectTimestampRef = React.useRef<Map<string, number>>(new Map());

  // Situação gravada no banco (webhook de conexão, em tempo real): vale quando muda, para não desfazer leitura mais nova
  const dbConnectionRef = React.useRef<Map<string, string>>(new Map());
  useEffect(() => {
    sources.forEach(s => {
      const cfg = (s.configuration || {}) as any;
      const token = (s.whatsappInstanceId || cfg.token || cfg.instanceToken || '').trim();
      const status = cfg.connectionStatus || '';
      if (s.type !== 'whatsapp_api' || !token || dbConnectionRef.current.get(token) === status) return;
      dbConnectionRef.current.set(token, status);
      setConnectionFromStatus(token, status);
    });
  }, [sources]);

  // ── Reconexão Automática & Recuperação de Gap de Histórico ──────────────
  useEffect(() => {
    const unsubConn = uazapiSseService.onConnectionChange((token, status) => {
      console.log(`[SSE Connection Status]: Instância ${token.substring(0, 8)}... -> ${status}`);
      const isDisconnected = status === 'disconnected' || status === 'hibernated' || status === 'close';
      if (isDisconnected) {
        if (!lastDisconnectTimestampRef.current.has(token)) {
          lastDisconnectTimestampRef.current.set(token, Date.now());
        }
        // Atualiza a origem no estado para marcar como desconectada
        const targetSrc = sourcesRef.current.find(s => {
          const tok = (s.whatsappInstanceId || (s.configuration as any)?.token || (s.configuration as any)?.instanceToken || '').trim();
          return tok === token;
        });
        if (targetSrc) {
          updateSource(targetSrc.id, {
            configuration: {
              ...(targetSrc.configuration || {}),
              isConnected: false,
              connectionStatus: 'disconnected',
              sessionPaused: status === 'hibernated',
            } as any
          });
        }
      } else if (status === 'connected') {
        const targetSrc = sourcesRef.current.find(s => {
          const tok = (s.whatsappInstanceId || (s.configuration as any)?.token || (s.configuration as any)?.instanceToken || '').trim();
          return tok === token;
        });
        if (targetSrc && (targetSrc.configuration as any)?.isConnected === false) {
          updateSource(targetSrc.id, {
            configuration: {
              ...(targetSrc.configuration || {}),
              isConnected: true,
              connectionStatus: 'connected',
              sessionPaused: false,
            } as any
          });
        }
        // Conexão restabelecida: apenas limpa o registro de desconexão (não importa contatos automaticamente)
        lastDisconnectTimestampRef.current.delete(token);
      }
    });

    return () => unsubConn();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const syncWhatsAppHistoryGap = async (options?: {
    sourceId?: string;
    instanceToken?: string;
    timeWindowMinutes?: number;
    startTimestamp?: number;
    endTimestamp?: number;
    createMissingLeads?: boolean;
  }): Promise<{ recoveredCount: number; newLeadsCount: number; updatedLeadsCount: number }> => {
    await ensureMessagingEnabled(); // pausa geral de mensagens
    const currentSources = sourcesRef.current;
    let targetToken = options?.instanceToken;
    let targetSource = options?.sourceId ? currentSources.find(s => s.id === options.sourceId) : null;

    if (!targetToken && targetSource?.whatsappInstanceId) {
      targetToken = targetSource.whatsappInstanceId;
    }

    if (!targetToken) {
      const activeWa = currentSources.find(s => s.type === 'whatsapp_api' && s.status === 'active' && s.whatsappInstanceId && !isCallsOnlySource(s));
      targetToken = activeWa?.whatsappInstanceId;
      targetSource = activeWa || null;
    }

    if (!targetToken) {
      console.warn('[Sync History Gap] Nenhuma instância ativa encontrada para sincronizar histórico.');
      return { recoveredCount: 0, newLeadsCount: 0, updatedLeadsCount: 0 };
    }

    const now = Date.now();
    const windowMs = (options?.timeWindowMinutes || 180) * 60 * 1000;
    const startTimestamp = options?.startTimestamp || (now - windowMs);
    const endTimestamp = options?.endTimestamp || now;

    console.log(`[Sync History Gap] Iniciando recuperação de mensagens para a instância ${targetToken.substring(0, 8)}... (${new Date(startTimestamp).toLocaleTimeString()} até ${new Date(endTimestamp).toLocaleTimeString()})`);

    const recovered = await uazapiService.recoverMessagesInInterval(targetToken, {
      startTimestamp,
      endTimestamp,
      limitPerChat: 50,
    });

    if (recovered.length === 0) {
      console.log('[Sync History Gap] Nenhuma mensagem pendente no intervalo selecionado.');
      return { recoveredCount: 0, newLeadsCount: 0, updatedLeadsCount: 0 };
    }

    let newLeadsCount = 0;
    let updatedLeadsCount = 0;

    for (const msg of recovered) {
      const cleanPhone = msg.senderPhone.replace(/\D/g, '');
      if (!cleanPhone || cleanPhone.length < 8) continue;

      await enqueuePhoneAction(cleanPhone, async () => {
        const currentLeads = leadsRef.current;
        const rawJid = msg.rawPayload?.key?.remoteJid || msg.rawPayload?.remoteJid || msg.rawPayload?.chatId || '';
        const rawLid = (isLidIdentifier(msg.senderPhone) ? msg.senderPhone : '') || (rawJid.includes('@lid') ? rawJid : '');

        // Determina se a origem receptora é de Pós-Venda ou Comercial
        const targetSourceFunnelId = targetSource?.funnelId;
        const isSourcePostSale = targetSourceFunnelId === 'post_sale_default' ||
          funnels.some(f => f.id === targetSourceFunnelId && (f.isPostSale || f.category === 'Pós-Venda'));

        // Separação estrita: se a origem for Comercial, filtra apenas leads comerciais (!isClient);
        // se a origem for Pós-Venda, filtra apenas clientes (isClient === true)
        const eligibleTypeLeads = currentLeads.filter(l => {
          const isClient = Boolean(l.isClient || l.group === 'Pós-Venda' || (Array.isArray(l.tags) && l.tags.some(t => t.toLowerCase() === 'cliente')));
          return isSourcePostSale ? isClient : !isClient;
        });

        // Funil + numero, depois origem + numero
        let matchedLead: Lead | null = null;
        if (targetSourceFunnelId) {
          for (const pool of leadLookupPools(currentLeads, targetSourceFunnelId, currentSources, funnels, targetSource?.id)) {
            matchedLead = findMatchingLead(pool, {
              phone: cleanPhone,
              jid: rawJid,
              lid: rawLid,
              rawPayload: msg.rawPayload,
            }).matchedLead || null;
            if (matchedLead) break;
          }
        } else {
          const fallbackMatch = findMatchingLead(eligibleTypeLeads, {
            phone: cleanPhone,
            jid: rawJid,
            lid: rawLid,
            rawPayload: msg.rawPayload,
          });
          if (fallbackMatch.matchedLead) {
            matchedLead = fallbackMatch.matchedLead;
          }
        }

        let existingLead: Lead | null = matchedLead;

        if (existingLead?.isRemovedFromFunnel) {
          console.warn(`[Anti-Spam Guard] Mensagem de gap ignorada e descartada para lead removido: ${existingLead.name} (${existingLead.phone})`);
          return;
        }

        const isFromMe = Boolean(msg.fromMe) || (msg as any).fromMe === 'true' || (msg as any).fromMe === 1 ||
          msg.rawPayload?.fromMe === true || msg.rawPayload?.key?.fromMe === true || msg.rawPayload?.sender === 'me';
        const isAudio = msg.mediaType === 'audio' || isAudioLabel(msg.text) || msg.text?.toLowerCase().includes('voz');
        const isMedia = Boolean((msg.mediaType && msg.mediaType !== 'text') || msg.mediaUrl);
        const newAct: LeadActivity = {
          id: generateUuid(),
          leadId: existingLead ? existingLead.id : '',
          timestamp: msg.timestamp || new Date().toISOString(),
          type: 'contact',
          title: isFromMe
            ? (isAudio ? 'Mensagem de voz enviada (Celular/Web)' : 'Mensagem enviada via WhatsApp (Celular/Web)')
            : (isAudio ? 'Mensagem de voz recebida' : 'Mensagem recebida no WhatsApp'),
          text: msg.text,
          mediaUrl: msg.mediaUrl,
          mediaType: msg.mediaType,
          authorName: isFromMe ? 'WhatsApp App / Web' : (msg.senderName || existingLead?.name || 'Cliente (WhatsApp)'),
          authorId: isFromMe ? 'whatsapp_mobile' : 'lead',
          authorAvatarUrl: isFromMe ? 'whatsapp_brand' : undefined,
          status: isFromMe ? 'sent' : 'delivered',
          needsManualDownload: isMedia,
          metadata: {
            ...msg.rawPayload,
            isRecovered: true,
            needsManualDownload: isMedia,
            instanceToken: msg.instanceToken,
            messageId: msg.rawPayload?.id || msg.rawPayload?.key?.id,
            senderSourceId: targetSource?.id,
            senderSourceName: targetSource?.name,
            senderPhone: (targetSource?.configuration as any)?.connectedPhone || (targetSource?.configuration as any)?.whatsappNumber,
            senderAvatar: (targetSource?.configuration as any)?.connectedAvatar || (targetSource?.configuration as any)?.profilePicUrl,
          },
        };

        if (existingLead) {
          const updatedActivities = mergeAndSortActivities(existingLead.activities || [], [newAct], existingLead.id);
          const leadUpdates: Partial<Lead> = {
            activities: updatedActivities,
            updatedAt: new Date().toISOString().split('T')[0],
          };
          if (rawJid && !existingLead.whatsappJid) leadUpdates.whatsappJid = rawJid;
          if (rawLid && !existingLead.whatsappLid) leadUpdates.whatsappLid = rawLid;

          if (isLidIdentifier(existingLead.phone) && !isLidIdentifier(cleanPhone) && cleanPhone.length <= 13) {
            leadUpdates.phone = cleanPhone;
          }

          // Foto do WhatsApp (pps.whatsapp.net) expira: quando chega uma nova, substitui a antiga
          const currentAvatarExpires = Boolean(existingLead.avatarUrl && existingLead.avatarUrl.includes('pps.whatsapp.net'));
          if (msg.profilePicUrl && (!existingLead.avatarUrl || (currentAvatarExpires && msg.profilePicUrl !== existingLead.avatarUrl))) {
            leadUpdates.avatarUrl = msg.profilePicUrl;
          }
          if (
            !isFromMe &&
            msg.senderName &&
            !isGenericOrFamilyNickname(msg.senderName) &&
            (!existingLead.name || isGenericOrFamilyNickname(existingLead.name) || existingLead.name.startsWith('LEAD-'))
          ) {
            leadUpdates.name = msg.senderName;
          }

          updateLeadData(existingLead.id, leadUpdates);
          if (isSupabaseConfigured) {
            leadService.addActivity(existingLead.id, newAct).catch(() => { });
            leadService.update(existingLead.id, leadUpdates).catch(() => { });
          }
          updatedLeadsCount++;
        } else if (options?.createMissingLeads === true) {
          // Apenas cria lead se o usuário solicitou explicitamente (ex: Triagem de Histórico)
          const venueId = targetSource?.venueId || activeVenueId || venuesRef.current[0]?.id || 'v1';
          const newId = await createLeadFromWhatsApp({
            venueId,
            phone: cleanPhone,
            name: (isFromMe || isGenericOrFamilyNickname(msg.senderName)) ? undefined : msg.senderName,
            firstMessage: msg.text,
            sourceId: targetSource?.id,
            avatarUrl: msg.profilePicUrl,
            fromMe: isFromMe,
            mediaUrl: msg.mediaUrl,
            mediaType: msg.mediaType,
            initialFunnelId: targetSource?.funnelId,
            messageTimestamp: msg.timestamp,
          });
          if (newId) newLeadsCount++;
        }
      });
    }

    console.log(`[Sync History Gap Concluído]: ${recovered.length} mensagens recuperadas (${newLeadsCount} novos leads, ${updatedLeadsCount} leads atualizados).`);
    return { recoveredCount: recovered.length, newLeadsCount, updatedLeadsCount };
  };

  const hasAutoSyncedGapRef = React.useRef(false);

  // Auto-recuperação de mensagens recentes (24h) ao recarregar a página:
  // Garante que mensagens enviadas durante transições de funil ou instâncias duplicadas sejam ingeridas
  // e posicionadas diretamente no funil configurado daquela instância de WhatsApp.
  useEffect(() => {
    if (hasAutoSyncedGapRef.current) return;
    if (!currentUser || !scopedMasterId || sources.length === 0) return;

    const activeFunnelsSources = sources.filter(s => s.type === 'whatsapp_api' && s.status === 'active' && s.funnelId && s.whatsappInstanceId);
    if (activeFunnelsSources.length === 0) return;

    hasAutoSyncedGapRef.current = true;
    const timer = setTimeout(() => {
      activeFunnelsSources.forEach(src => {
        syncWhatsAppHistoryGap({
          sourceId: src.id,
          instanceToken: src.whatsappInstanceId,
          createMissingLeads: true,
          timeWindowMinutes: 1440, // 24 horas
        }).catch(err => {
          console.warn(`[Auto Gap Recovery] Falha ao recuperar histórico recente da origem ${src.name}:`, err);
        });
      });
    }, 2500);

    return () => clearTimeout(timer);
  }, [currentUser, scopedMasterId, sources]);

  const createLead = async (data: {
    name: string;
    phone: string;
    email?: string;
    venueId: string;
    funnelId?: string;
    stage?: CrmStage;
    source?: import('../types/admin').LeadSource;
    sourceId?: string;
    sourceName?: string;
    subSource?: string;
    eventType?: import('../types/admin').LeadEventType;
    eventDate?: string;
    estimatedGuests?: number;
    estimatedBudget?: number;
    temperature?: import('../types/admin').LeadTemperature;
    sdrId?: string;
    sdrName?: string;
    closerId?: string;
    closerName?: string;
    notes?: string;
    debutanteBirthDate?: string;
    customFieldValues?: Record<string, any>;
    tags?: string[];
    createdBy?: string;
    createdByName?: string;
    createdByAvatar?: string;
  }): Promise<string> => {
    const newLeadId = generateUuid();
    const leadCode = generateLeadCode();
    const cleanName = data.name && data.name.trim() !== '' ? data.name.trim() : leadCode;

    // Resolve o funil de destino: aceita tanto UUID quanto Nome do funil
    let resolvedFunnelId = '';
    if (data.funnelId) {
      const inputFunnelId = data.funnelId.toLowerCase().trim();
      const matched = funnels.find(f =>
        f.id === data.funnelId ||
        f.name.toLowerCase().trim() === inputFunnelId
      );
      if (matched) {
        resolvedFunnelId = matched.id;
      } else {
        // Preserva estritamente o funnelId informado
        resolvedFunnelId = data.funnelId;
      }
    }

    // Se ainda não encontrou o funil, pega o funil comercial padrão da unidade ou do master (do tenant ativo)
    if (!resolvedFunnelId) {
      const fallback = scopedFunnels.find(f => !f.isPostSale && (f.venueId === data.venueId || f.venueId === 'all' || (Array.isArray(f.sharedVenueIds) && f.sharedVenueIds.includes(data.venueId))));
      if (fallback) {
        resolvedFunnelId = fallback.id;
      } else if (scopedFunnels.length > 0) {
        resolvedFunnelId = scopedFunnels[0].id;
      }
    }

    let sdrName = data.sdrName;
    if (data.sdrId && !sdrName) {
      const found = collaborators.find(c => c.id === data.sdrId);
      if (found) sdrName = found.name;
    }

    // Roleta Automática: se não houver SDR previamente informado, consulta a roleta do funil / unidade
    const autoSdr = (!data.sdrId && !sdrName) ? getRoundRobinAssignment(resolvedFunnelId, data.venueId) : null;
    const finalSdrId = data.sdrId || autoSdr?.id;
    const finalSdrName = sdrName || autoSdr?.name;

    let closerName = data.closerName;
    if (data.closerId && !closerName) {
      const found = collaborators.find(c => c.id === data.closerId);
      if (found) closerName = found.name;
    }

    const initialActivity: LeadActivity = {
      id: generateUuid(),
      leadId: newLeadId,
      timestamp: new Date().toISOString(),
      type: 'creation',
      title: 'Lead cadastrado manualmente',
      text: data.notes ? `Observações: "${data.notes}"` : `Lead cadastrado via Funil CRM por ${currentUser?.name || 'Administrador'}.`,
      authorName: currentUser?.name || 'Administrador',
      authorId: currentUser?.id,
    };

    const initialParticipants: LeadParticipant[] = autoSdr ? [{
      id: generateUuid(),
      collaboratorId: autoSdr.id,
      collaboratorName: autoSdr.name,
      collaboratorRole: autoSdr.role || 'sdr',
      collaboratorAvatarUrl: autoSdr.avatarUrl,
      action: 'round_robin',
      timestamp: new Date().toISOString(),
    }] : [];

    const activities: LeadActivity[] = [initialActivity];
    if (autoSdr) {
      activities.unshift({
        id: generateUuid(),
        leadId: newLeadId,
        timestamp: new Date().toISOString(),
        type: 'status_change',
        title: 'Distribuição Automática',
        text: `Lead distribuído automaticamente pela Roleta Comercial do funil para o SDR ${autoSdr.name}.`,
        authorName: 'Robô F5 Automações',
        authorId: 'system_bot',
        authorAvatarUrl: '/logo_f5.png',
      });
    }

    const resolvedMasterId = scopedMasterId || currentUser?.id;

    const newLead: Lead = {
      id: newLeadId,
      masterId: resolvedMasterId,
      code: leadCode,
      debutanteId: '',
      debutanteName: '',
      debutanteSlug: '',
      venueId: data.venueId,
      funnelId: resolvedFunnelId,
      sourceId: data.sourceId,
      source: data.source || 'outro',
      sourceName: data.sourceName || (data.source ? String(data.source) : 'Cadastro Manual'),
      subSource: data.subSource,
      name: cleanName,
      phone: data.phone.trim(),
      email: data.email?.trim() || undefined,
      eventType: data.eventType || undefined,
      eventDate: data.eventDate,
      estimatedGuests: data.estimatedGuests ? Number(data.estimatedGuests) : undefined,
      estimatedBudget: data.estimatedBudget ? Number(data.estimatedBudget) : undefined,
      temperature: data.temperature || undefined,
      sdrId: finalSdrId,
      sdrName: finalSdrName,
      closerId: data.closerId,
      closerName,
      assignedTo: finalSdrName || closerName || currentUser?.name,
      notes: data.notes?.trim() || undefined,
      debutanteBirthDate: data.debutanteBirthDate,
      stage: data.stage || 'new_lead',
      isValidated: false,
      pointsGranted: 0,
      participants: initialParticipants,
      tasks: [],
      activities,
      customFieldValues: data.customFieldValues || {},
      tags: data.tags || [],
      age: 15,
      group: 'Geral',
      createdBy: data.createdBy || currentUser?.id,
      createdByName: data.createdByName || currentUser?.name || 'Cadastro Manual',
      createdByAvatar: data.createdByAvatar || currentUser?.avatarUrl,
      createdAt: new Date().toISOString().split('T')[0],
      updatedAt: new Date().toISOString().split('T')[0],
    };

    setLeads(prev => {
      const next = [newLead, ...prev];
      persistLeadsSoon(next);
      return next;
    });
    // Sincroniza o ref imediatamente para o listener de mensagens (SSE / Webhooks) encontrar o lead sem lag
    leadsRef.current = [newLead, ...leadsRef.current.filter(l => l.id !== newLeadId)];

    if (isSupabaseConfigured) {
      await leadService.upsert(newLead);
      // Salva atividades e eventos em segundo plano sem travar a interface
      leadService.addActivity(newLeadId, initialActivity).catch(err => console.warn('Erro ao salvar atividade inicial:', err));
      if (autoSdr && activities[0]) {
        leadService.addActivity(newLeadId, activities[0]).catch(err => console.warn('Erro ao salvar roleta:', err));
      }
      if (data.sourceId) {
        sourceService.recordEvent(data.sourceId, data.venueId, 'lead_created', newLeadId, {
          sourceName: data.sourceName,
          subSource: data.subSource,
          funnelId: data.funnelId,
          phone: data.phone,
        }).catch(err => console.warn('Erro ao registrar evento de fonte:', err));
      }
    }

    return newLeadId;
  };

  const shareJourneyTemplateToVenue = (templateId: string, targetVenueId: string) => {
    const found = templates.find(t => t.id === templateId);
    if (!found) return;
    const targetVenue = venues.find(v => v.id === targetVenueId);
    const newTemplate: JourneyTemplate = {
      ...found,
      id: `tmpl_${Date.now()}_${Math.random().toString(36).substr(2, 6)}`,
      name: `${found.name} (${targetVenue?.name || 'Cópia'})`,
      venueId: targetVenueId,
      createdAt: new Date().toISOString().split('T')[0],
    };
    setTemplates(prev => [...prev, newTemplate]);
  };

  const shareCatalogItemToVenue = (type: 'benefit' | 'vip', itemId: string, targetVenueId: string) => {
    if (type === 'benefit') {
      const found = benefitsCatalog.find(b => b.id === itemId);
      if (!found) return;
      const newItem: BenefitCatalogItem = {
        ...found,
        id: `ben_${Date.now()}_${Math.random().toString(36).substr(2, 6)}`,
        venueId: targetVenueId,
        createdAt: new Date().toISOString().split('T')[0],
      };
      setBenefitsCatalog(prev => [...prev, newItem]);
    } else {
      const found = vipCatalog.find(v => v.id === itemId);
      if (!found) return;
      const newItem: VipRewardCatalogItem = {
        ...found,
        id: `vip_${Date.now()}_${Math.random().toString(36).substr(2, 6)}`,
        venueId: targetVenueId,
        createdAt: new Date().toISOString().split('T')[0],
      };
      setVipCatalog(prev => [...prev, newItem]);
    }
  };

  const rejectLead = (leadId: string, reason: string) => {
    if (!canWriteLead(leadId)) return;
    const author = currentUser?.name || 'Administrador';
    const authorId = currentUser?.id;
    const authorAvatar = currentUser?.avatarUrl;

    const newActivity: LeadActivity = {
      id: generateUuid(),
      leadId,
      timestamp: new Date().toISOString(),
      type: 'status_change',
      title: 'Indicação Recusada',
      text: `Motivo: ${reason}`,
      authorName: author,
      authorId,
      authorAvatarUrl: authorAvatar,
    };

    setLeads(prev => prev.map(lead => {
      if (lead.id !== leadId) return lead;
      return {
        ...lead,
        stage: 'lost' as const,
        rejectionReason: reason,
        activities: [newActivity, ...lead.activities],
        updatedAt: new Date().toISOString().split('T')[0],
      };
    }));
    purgePendingWorkForLead(leadId);

    if (isSupabaseConfigured) {
      leadService.upsert({
        id: leadId,
        stage: 'lost',
        rejectionReason: reason,
      }).catch(err => console.error('❌ Erro ao recusar lead no Supabase:', err));

      leadService.addActivity(leadId, {
        leadId,
        timestamp: newActivity.timestamp,
        type: 'status_change',
        title: newActivity.title,
        text: newActivity.text,
        authorName: author,
        authorId,
        authorAvatarUrl: authorAvatar,
      }).catch(err => console.error('❌ Erro ao registrar atividade de recusa no Supabase:', err));

      supabase.from('referrals')
        .update({ status: 'rejected', rejection_reason: reason })
        .or(`lead_id.eq.${leadId},id.eq.${leadId}`)
        .then(({ error }) => {
          if (error) console.error('❌ Erro ao atualizar referral rejeitado:', error);
        });
    }
  };

  // Parceiro que deixou de ser lead (sem outro card ativo) volta a ser só parceiro nos Contatos
  const releasePromotedPartner = (gone: Lead) => {
    if (!isPromotedPartner(gone) || !scopedMasterId) return;
    const stillLead = leadsRef.current.some(l => l.id !== gone.id && isPromotedPartner(l) && !l.isRemovedFromFunnel && isPhoneMatch(l.phone, gone.phone));
    if (!stillLead) void contactService.unmarkPromotedLead(scopedMasterId, gone.phone);
  };

  const deleteLead = (leadId: string, reason?: string) => {
    if (!canWriteLead(leadId)) return;
    // 1. Validação de perfil / permissão
    const isMasterOrAdmin = isUserDirector(currentUser) || currentUser?.role === 'admin' || currentUser?.isDev;
    if (!isMasterOrAdmin) {
      toast.warning('Permissão negada: apenas gerentes (Admin) e Master podem excluir leads do sistema.');
      return;
    }

    // 2. Trava de isolamento de tenant: garante que o lead pertence estritamente à rede do usuário
    const targetLead = scopedLeads.find(l => l.id === leadId) || leadsRef.current.find(l => l.id === leadId);
    if (!targetLead) {
      toast.warning('Acesso Negado: O lead selecionado não pertence à sua rede ou não existe.');
      return;
    }

    // 3. Trava de segurança financeira e operacional: leads ganhos (won) ou perdidos (lost) não podem ser excluídos
    const isWon = targetLead.stage === 'contract_signed' || (targetLead.stage as string) === 'deal_closed';
    const isLost = targetLead.stage === 'lost';
    if (isWon || isLost) {
      toast.warning('Ação bloqueada: Leads com contrato fechado (ganhos) ou perdidos não podem ser excluídos para preservação da auditoria financeira e integridade do CRM.');
      return;
    }

    // 4. Grava no Histórico de Leads Apagados
    const venueObj = venues.find(v => v.id === targetLead.venueId);
    const deleteRecord: DeletedLeadRecord = {
      id: generateUuid(),
      leadId: targetLead.id,
      leadName: targetLead.name,
      leadPhone: targetLead.phone,
      venueId: targetLead.venueId,
      venueName: venueObj?.name || targetLead.venueName || 'Negócio Geral',
      masterId: scopedMasterId || undefined,
      deletedAt: new Date().toISOString(),
      deletedBy: currentUser?.name || 'Administrador',
      reason: reason || 'Motivo não informado',
    };

    setDeletedLeadsHistory(prev => {
      const next = [deleteRecord, ...prev];
      safeLocalStorageSet(STORAGE_KEY_DELETED_LEADS, JSON.stringify(next));
      return next;
    });

    releasePromotedPartner(targetLead);
    deletedLeadIdsRef.current.add(leadId);
    setLeads(prev => {
      const updated = prev.filter(l => l.id !== leadId);
      persistLeadsSoon(updated);
      return updated;
    });
    setTasks(prev => {
      const updated = prev.filter(t => t.leadId !== leadId);
      safeLocalStorageSet(STORAGE_KEY_TASKS, JSON.stringify(updated));
      return updated;
    });

    if (isSupabaseConfigured) {
      leadService.delete(leadId).catch(err => console.error('❌ Erro ao deletar lead no Supabase:', err));
    }
  };

  const removeLeadFromFunnel = async (leadId: string, reason: string): Promise<boolean> => {
    if (!canWriteLead(leadId)) return false;
    const targetLead = leadsRef.current.find(l => l.id === leadId);
    if (!targetLead) {
      console.warn('Lead não encontrado para remoção do funil:', leadId);
      return false;
    }

    const now = new Date().toISOString();
    const removalActivity: LeadActivity = {
      id: generateUuid(),
      leadId,
      timestamp: now,
      type: 'status_change',
      title: 'Lead Removido do Funil',
      text: `Lead removido do funil comercial.\nMotivo: "${reason.trim()}"`,
      authorName: currentUser?.name || 'Sistema F5',
      authorId: currentUser?.id,
      authorAvatarUrl: currentUser?.avatarUrl,
    };

    const updatedActivities = mergeAndSortActivities(targetLead.activities || [], [removalActivity], leadId);

    const leadUpdates: Partial<Lead> = {
      isRemovedFromFunnel: true,
      removalReason: reason.trim(),
      removedAt: now,
      removedBy: currentUser?.name || currentUser?.id || 'Colaborador',
      activities: updatedActivities,
      updatedAt: now.split('T')[0],
    };

    updateLeadData(leadId, leadUpdates);
    releasePromotedPartner(targetLead);

    if (isSupabaseConfigured) {
      try {
        await leadService.addActivity(leadId, removalActivity);
        await leadService.update(leadId, leadUpdates);
      } catch (err) {
        console.error('❌ Erro ao persistir remoção do lead do funil no Supabase:', err);
      }
    }

    return true;
  };

  const restoreLeadToFunnel = async (leadId: string): Promise<boolean> => {
    if (!canWriteLead(leadId)) return false;
    const targetLead = leadsRef.current.find(l => l.id === leadId);
    if (!targetLead) return false;

    const now = new Date().toISOString();
    const restoreActivity: LeadActivity = {
      id: generateUuid(),
      leadId,
      timestamp: now,
      type: 'status_change',
      title: 'Lead Restaurado ao Funil',
      text: `Lead restaurado e reativado no funil por ${currentUser?.name || 'Administrador'}.`,
      authorName: currentUser?.name || 'Sistema F5',
      authorId: currentUser?.id,
      authorAvatarUrl: currentUser?.avatarUrl,
    };

    const updatedActivities = mergeAndSortActivities(targetLead.activities || [], [restoreActivity], leadId);

    const leadUpdates: Partial<Lead> = {
      isRemovedFromFunnel: false,
      removalReason: undefined,
      removedAt: undefined,
      removedBy: undefined,
      activities: updatedActivities,
      updatedAt: now.split('T')[0],
    };

    updateLeadData(leadId, leadUpdates);
    if (isPromotedPartner(targetLead) && scopedMasterId) void contactService.markPromotedLead(scopedMasterId, targetLead.phone);

    if (isSupabaseConfigured) {
      try {
        await leadService.addActivity(leadId, restoreActivity);
        await leadService.update(leadId, leadUpdates);
      } catch (err) {
        console.error('❌ Erro ao restaurar lead ao funil no Supabase:', err);
      }
    }

    return true;
  };

  const deleteMultipleLeads = async (leadIds: string[], reason?: string) => {
    if (!leadIds || leadIds.length === 0) return;

    // 1. Validação de perfil / permissão
    const isMasterOrAdmin = isUserDirector(currentUser) || currentUser?.role === 'admin' || currentUser?.isDev;
    if (!isMasterOrAdmin) {
      toast.warning('Permissão negada: apenas gerentes (Admin) e Master podem excluir leads do sistema.');
      return;
    }

    // 2. Trava de isolamento de tenant: apenas leads pertencentes ao tenant ativo podem ser processados
    const scopedIds = new Set(scopedLeads.map(l => l.id));
    const safeLeadIds = leadIds.filter(id => scopedIds.has(id));
    if (safeLeadIds.length === 0) {
      toast.warning('Acesso Negado: Nenhum dos leads selecionados pertence à sua rede.');
      return;
    }

    // 3. Filtra leads que NÃO podem ser excluídos (ganhos ou perdidos)
    const currentLeads = leadsRef.current;
    const blockedLeads: Lead[] = [];
    const validIdsToDelete: string[] = [];

    safeLeadIds.forEach(id => {
      const lead = currentLeads.find(l => l.id === id);
      if (lead) {
        const isWon = lead.stage === 'contract_signed' || (lead.stage as string) === 'deal_closed';
        const isLost = lead.stage === 'lost';
        if (isWon || isLost) {
          blockedLeads.push(lead);
        } else {
          validIdsToDelete.push(id);
        }
      } else {
        validIdsToDelete.push(id);
      }
    });

    if (blockedLeads.length > 0) {
      toast.warning(`Aviso de Segurança: ${blockedLeads.length} lead(s) com contrato fechado ou perdidos foram ignorados e preservados no CRM.`);
    }

    if (validIdsToDelete.length === 0) return;

    // 4. Grava múltiplos registros no histórico
    const newRecords: DeletedLeadRecord[] = [];
    validIdsToDelete.forEach(id => {
      const targetLead = currentLeads.find(l => l.id === id);
      if (targetLead) {
        const venueObj = venues.find(v => v.id === targetLead.venueId);
        newRecords.push({
          id: generateUuid(),
          leadId: targetLead.id,
          leadName: targetLead.name,
          leadPhone: targetLead.phone,
          venueId: targetLead.venueId,
          venueName: venueObj?.name || targetLead.venueName || 'Negócio Geral',
          masterId: scopedMasterId || undefined,
          deletedAt: new Date().toISOString(),
          deletedBy: currentUser?.name || 'Administrador',
          reason: reason || 'Exclusão em lote',
        });
      }
    });

    if (newRecords.length > 0) {
      setDeletedLeadsHistory(prev => {
        const next = [...newRecords, ...prev];
        safeLocalStorageSet(STORAGE_KEY_DELETED_LEADS, JSON.stringify(next));
        return next;
      });
    }

    validIdsToDelete.forEach(id => deletedLeadIdsRef.current.add(id));

    // Atualização atômica instantânea sem piscar ou recarregar
    setLeads(prev => {
      const updated = prev.filter(l => !validIdsToDelete.includes(l.id));
      persistLeadsSoon(updated);
      return updated;
    });
    setTasks(prev => {
      const updated = prev.filter(t => !t.leadId || !validIdsToDelete.includes(t.leadId));
      safeLocalStorageSet(STORAGE_KEY_TASKS, JSON.stringify(updated));
      return updated;
    });

    if (isSupabaseConfigured) {
      try {
        await leadService.deleteMultiple(validIdsToDelete);
      } catch (err) {
        console.error('❌ Erro ao deletar múltiplos leads no Supabase:', err);
      }
    }
  };

  const moveLeadToClient = async (
    leadId: string,
    targetFunnelId: string,
    targetStageId?: string,
    transferHistoryAndMessages = false
  ): Promise<boolean> => {
    if (!canWriteLead(leadId)) return false;
    const lead = scopedLeads.find(l => l.id === leadId) || leadsRef.current.find(l => l.id === leadId);
    if (!lead) {
      console.warn(`[moveLeadToClient] Lead não encontrado: ${leadId}`);
      return false;
    }

    const targetFunnel = funnels.find(f => f.id === targetFunnelId);
    const resolvedStageId = targetStageId || targetFunnel?.stages?.[0]?.id || 'onboarding';

    const newClientId = generateUuid();
    const newCode = generateClientCode();

    const primaryContact = (lead.contacts && lead.contacts.length > 0)
      ? lead.contacts.find(c => c.isPrimaryDecisionMaker) || lead.contacts.find(c => !c.phoneOf)
      : undefined;

    const payerName = (lead as any).payerName || primaryContact?.name || lead.name;
    const payerPhone = (lead as any).payerPhone || primaryContact?.phone || lead.phone;
    const birthdayName = (lead as any).birthdayPersonName || lead.debutanteName || lead.name;

    const sourceFunnelName = funnels.find(f => f.id === lead.funnelId)?.name || 'Comercial';
    const handoverAct = buildHandoverActivity(lead, newCode, sourceFunnelName, targetFunnel?.name, currentUser?.name, currentUser?.id);

    const clientActivities: any[] = transferHistoryAndMessages
      ? [handoverAct, ...(lead.activities || [])]
      : [handoverAct];

    const newClient: Client = {
      id: newClientId,
      masterId: scopedMasterId || lead.masterId || currentUser?.masterId,
      code: newCode,
      name: birthdayName || payerName || lead.name,
      payerName,
      payerRelationship: (primaryContact as any)?.role || 'Responsável',
      payerPhone,
      payerEmail: lead.email || primaryContact?.email || '',
      payerCpf: lead.cpf || (lead as any).payerCpf || '',
      payerAddress: lead.address || (lead as any).payerAddress || '',
      payerNeighborhood: lead.neighborhood || (lead as any).payerNeighborhood || '',
      payerCity: (lead as any).city || '',
      birthdayPersonName: birthdayName,
      birthdayPersonAge: (lead as any).birthdayPersonAge || 15,
      birthdayPersonBirthdate: lead.birthday || (lead as any).birthdayPersonBirthdate || '',
      birthdayPersonPhone: (lead as any).birthdayPersonPhone || '',
      eventType: lead.eventType || '',
      eventDate: lead.partyDate || lead.eventDate || '',
      eventTime: (lead as any).eventTime || '',
      eventYear: lead.eventYear || (lead.partyDate ? lead.partyDate.split('-')[0] : ''),
      guestCount: (lead as any).guestCount || (lead as any).guests || 100,
      venueId: lead.venueId,
      venueName: lead.venueName || '',
      packageSold: lead.packageSold || (lead as any).selectedPackageName || 'Personalizado',
      dealValue: lead.dealValue || 0,
      baseContractValue: lead.dealValue || 0,
      contractDate: lead.contractDate || new Date().toISOString().split('T')[0],
      contractDownPayment: lead.downPayment || 0,
      signalPaid: (lead.downPayment || 0) > 0,
      signalValue: lead.downPayment || 0,
      contractInstallmentsCount: lead.installments || 1,
      contractInstallmentsRemaining: lead.installments || 1,
      hasCreditCard: lead.hasCreditCard || false,
      profession: lead.profession || '',
      contacts: lead.contacts || [],
      documents: (lead as any).documents || [],
      activities: clientActivities,
      funnelId: targetFunnelId,
      stage: resolvedStageId,
      createdAt: lead.createdAt || new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };

    deletedLeadIdsRef.current.add(lead.id);
    setLeads(prev => {
      const next = prev.filter(l => l.id !== lead.id);
      persistLeadsSoon(next);
      return next;
    });

    setClients(prev => {
      const next = [newClient, ...prev.filter(c => c.id !== newClientId)];
      safeLocalStorageSet(STORAGE_KEY_CLIENTS, JSON.stringify(next));
      return next;
    });

    if (isSupabaseConfigured) {
      try {
        await clientService.upsert(newClient);
        if (transferHistoryAndMessages) {
          await supabase.from('lead_activities').update({ lead_id: newClientId }).eq('lead_id', lead.id);
        }
        await leadService.addActivity(newClientId, handoverAct).catch(() => { });
        await supabase.from('admin_tasks').update({ client_id: newClientId, lead_id: null }).eq('lead_id', lead.id);
        await supabase.from('leads').delete().eq('id', lead.id);
      } catch (err) {
        console.error('Falha ao persistir migração de lead para cliente:', err);
      }
    }

    return true;
  };

  const moveMultipleLeadsToClient = async (
    leadIds: string[],
    targetFunnelId: string,
    targetStageId?: string,
    transferHistoryAndMessages = false,
    onProgress?: (current: number, total: number) => void
  ): Promise<boolean> => {
    const total = leadIds.length;
    for (let i = 0; i < total; i++) {
      const id = leadIds[i];
      await moveLeadToClient(id, targetFunnelId, targetStageId, transferHistoryAndMessages);
      if (onProgress) {
        onProgress(i + 1, total);
      }
      if (i < total - 1) {
        await new Promise(res => setTimeout(res, 100));
      }
    }
    return true;
  };

  const moveClientToLead = async (clientId: string, targetFunnelId: string, targetStageId?: string): Promise<boolean> => {
    const client = scopedClients.find(c => c.id === clientId) || clients.find(c => c.id === clientId);
    if (!client) {
      console.warn(`[moveClientToLead] Cliente não encontrado: ${clientId}`);
      return false;
    }

    const targetFunnel = funnels.find(f => f.id === targetFunnelId);
    const resolvedStageId = targetStageId || targetFunnel?.stages?.[0]?.id || 'new_lead';

    const newLeadId = generateUuid();
    const newCode = generateLeadCode();

    const newLead: Lead = {
      id: newLeadId,
      masterId: scopedMasterId || client.masterId || currentUser?.masterId,
      code: newCode,
      funnelId: targetFunnelId,
      stage: resolvedStageId as any,
      debutanteId: client.debutanteId || newLeadId,
      debutanteName: client.birthdayPersonName || client.name,
      debutanteSlug: client.debutanteSlug || newLeadId.slice(0, 8),
      age: client.birthdayPersonAge || 15,
      group: 'Geral',
      venueId: client.venueId,
      venueName: client.venueName,
      name: client.name || client.birthdayPersonName || client.payerName,
      phone: client.payerPhone || client.birthdayPersonPhone || '',
      email: client.payerEmail || '',
      birthday: client.birthdayPersonBirthdate || '',
      cpf: client.payerCpf || '',
      address: client.payerAddress || '',
      neighborhood: client.payerNeighborhood || '',
      contacts: (client.contacts || []) as any,
      dealValue: client.dealValue || client.baseContractValue || 0,
      downPayment: client.contractDownPayment || client.signalValue || 0,
      installments: client.contractInstallmentsCount || 1,
      hasCreditCard: client.hasCreditCard || false,
      profession: client.profession || '',
      partyDate: client.eventDate || '',
      eventDate: client.eventDate || '',
      eventYear: client.eventYear || '',
      estimatedGuests: (client as any).guestCount || 100,
      eventType: (client.eventType || '') as any,
      source: 'outros' as any,
      sourceName: 'Migrado do Pós-Venda',
      subSource: 'Cliente Retornado a Lead',
      temperature: undefined,
      isValidated: true,
      pointsGranted: 1,
      participants: [],
      tasks: [],
      activities: (client.activities || []).map((a: any) => ({
        id: a.id || generateUuid(),
        leadId: newLeadId,
        timestamp: a.createdAt || a.timestamp || new Date().toISOString(),
        type: (a.type === 'status_change' ? 'status_change' : 'note') as any,
        title: a.title || 'Histórico migrado do Pós-Venda',
        text: a.description || a.text || '',
        authorName: a.createdBy || a.authorName || 'Sistema',
      })),
      createdAt: client.createdAt || new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };

    setClients(prev => {
      const next = prev.filter(c => c.id !== client.id);
      safeLocalStorageSet(STORAGE_KEY_CLIENTS, JSON.stringify(next));
      return next;
    });

    setLeads(prev => {
      const next = [newLead, ...prev.filter(l => l.id !== newLeadId)];
      persistLeadsSoon(next);
      return next;
    });

    if (isSupabaseConfigured) {
      try {
        await leadService.upsert(newLead);
        await supabase.from('lead_activities').update({ lead_id: newLeadId }).eq('lead_id', client.id);
        await supabase.from('admin_tasks').update({ lead_id: newLeadId, client_id: null }).eq('client_id', client.id);
        await supabase.from('clients').delete().eq('id', client.id);
      } catch (err) {
        console.error('Falha ao persistir migração de cliente para lead:', err);
      }
    }

    return true;
  };

  const moveMultipleClientsToLead = async (clientIds: string[], targetFunnelId: string, targetStageId?: string): Promise<boolean> => {
    for (const id of clientIds) {
      await moveClientToLead(id, targetFunnelId, targetStageId);
    }
    return true;
  };

  const archiveLead = async (leadId: string, reason?: string): Promise<boolean> => {
    if (!canWriteLead(leadId)) return false;
    const now = new Date().toISOString();
    const author = currentUser?.name || 'Administrador';
    const authorId = currentUser?.id;
    const authorAvatar = currentUser?.avatarUrl;

    const archiveActivity: LeadActivity = {
      id: generateUuid(),
      leadId,
      timestamp: now,
      type: 'status_change',
      title: 'Lead Arquivado',
      text: reason ? `Lead arquivado pelo usuário. Motivo: ${reason}` : 'Lead arquivado pelo usuário.',
      authorName: author,
      authorId,
      authorAvatarUrl: authorAvatar,
    };

    setLeads(prev => {
      const updated = prev.map(l => l.id === leadId ? {
        ...l,
        isArchived: true,
        archivedAt: now,
        archiveReason: reason || l.archiveReason,
        funnelId: undefined,
        activities: [...(l.activities || []), archiveActivity],
      } : l);
      persistLeadsSoon(updated);
      return updated;
    });

    if (isSupabaseConfigured) {
      try {
        await leadService.archive(leadId);
        await leadService.addActivity(leadId, archiveActivity);
      } catch (err) {
        console.error('❌ Erro ao arquivar lead no Supabase:', err);
      }
    }
    return true;
  };

  const unarchiveLead = async (leadId: string, funnelId?: string, stageId?: string): Promise<boolean> => {
    if (!canWriteLead(leadId)) return false;
    setLeads(prev => {
      const updated = prev.map(l => l.id === leadId ? {
        ...l,
        isArchived: false,
        archivedAt: undefined,
        funnelId: funnelId || l.funnelId,
        stage: (stageId as CrmStage) || l.stage || 'new_lead',
      } : l);
      persistLeadsSoon(updated);
      return updated;
    });

    if (isSupabaseConfigured) {
      try {
        await leadService.unarchive(leadId, funnelId, stageId);
      } catch (err) {
        console.error('❌ Erro ao desarquivar lead no Supabase:', err);
      }
    }
    return true;
  };

  const mergeLeads = async (primaryLeadId: string, secondaryLeadId: string): Promise<boolean> => {
    if (!primaryLeadId || !secondaryLeadId || primaryLeadId === secondaryLeadId) return false;

    const currentLeads = leadsRef.current;
    const primaryLead = currentLeads.find(l => l.id === primaryLeadId);
    const secondaryLead = currentLeads.find(l => l.id === secondaryLeadId);

    if (!primaryLead || !secondaryLead) {
      console.error('[mergeLeads] Um dos leads não foi encontrado.', { primaryLeadId, secondaryLeadId });
      return false;
    }

    try {
      const authorName = currentUser?.name || 'Administrador';
      const mergedLead = await leadService.mergeTwoLeads(primaryLead, secondaryLead, authorName);

      // Atualiza o estado local de leads: atualiza o primário e remove o secundário
      deletedLeadIdsRef.current.add(secondaryLeadId);
      setLeads(prev => {
        const next = prev.filter(l => l.id !== secondaryLeadId).map(l => l.id === primaryLeadId ? mergedLead : l);
        persistLeadsSoon(next);
        return next;
      });

      // Migra tarefas no estado local
      setTasks(prev => {
        const next = prev.map(t => t.leadId === secondaryLeadId ? { ...t, leadId: primaryLeadId } : t);
        safeLocalStorageSet(STORAGE_KEY_TASKS, JSON.stringify(next));
        return next;
      });

      console.log(`[mergeLeads] Leads unificados com sucesso: ${secondaryLead.name} -> ${mergedLead.name}`);
      return true;
    } catch (err) {
      console.error('[mergeLeads] Erro ao unificar leads:', err);
      return false;
    }
  };

  const linkLeads = async (parentLeadId: string, childLeadId: string, fields?: Record<string, string>): Promise<string | null> => {
    const parent = leadsRef.current.find(l => l.id === parentLeadId);
    const child = leadsRef.current.find(l => l.id === childLeadId);
    const res = await leadService.linkLeads(parentLeadId, childLeadId, currentUser?.name, fields);
    if (!res.ok) return res.error;
    const freshParent = await leadService.getById(parentLeadId);
    if (parent && child) {
      const hasPhone = (a: LeadActivity) => Boolean((a.metadata as any)?.fromPhone || (a.metadata as any)?.customerPhone || (a.metadata as any)?.recipientPhone || (a.metadata as any)?.phone);
      const movedActs = (child.activities || []).map(a => ({
        ...a, leadId: parentLeadId,
        metadata: { ...((a.metadata as any) || {}), ...(a.type === 'contact' && !hasPhone(a) && child.phone ? { customerPhone: child.phone } : {}), linkedFromLeadId: childLeadId },
      })) as LeadActivity[];
      const samePerson = fields?.same_person === 'true';
      const dependentContact: LeadContact = samePerson
        ? { id: generateUuid(), name: parent.name, phone: child.phone || '', role: 'outro', roleCustomName: 'Outro número', linkedLeadId: childLeadId, phoneOf: 'main' }
        : { id: generateUuid(), name: child.name || 'Lead vinculado', phone: child.phone || '', role: 'outro', roleCustomName: 'Lead vinculado', linkedLeadId: childLeadId };
      const childContacts = (child.contacts || []).map(c => (!samePerson && c.phoneOf === 'main' ? { ...c, phoneOf: dependentContact.id } : c));
      setLeads(prev => prev.map(l => {
        if (l.id === childLeadId) return { ...l, linkedParentId: parentLeadId, isArchived: true, funnelId: undefined, unreadCount: 0, activities: [] };
        if (l.id === parentLeadId) {
          const acts = [...(l.activities || []), ...movedActs].sort((a, b) => new Date((a as any).timestamp || (a as any).date || 0).getTime() - new Date((b as any).timestamp || (b as any).date || 0).getTime());
          return { ...l, ...(freshParent || {}), activities: acts, contacts: [...(l.contacts || []), ...(child.phone ? [dependentContact] : []), ...childContacts], unreadCount: (l.unreadCount || 0) + (child.unreadCount || 0) };
        }
        return l;
      }));
      setTasks(prev => prev.map(t => (t.leadId === childLeadId ? { ...t, leadId: parentLeadId } : t)));
    }
    return null;
  };

  const unlinkLead = async (childLeadId: string): Promise<string | null> => {
    const res = await leadService.unlinkLead(childLeadId, currentUser?.name);
    if (!res.ok) return res.error;
    const fresh = await leadService.getById(childLeadId);
    const parentId = leadsRef.current.find(l => l.id === childLeadId)?.linkedParentId;
    setLeads(prev => {
      const parent = prev.find(l => l.id === parentId);
      const back = (parent?.activities || []).filter(a => (a.metadata as any)?.linkedFromLeadId === childLeadId)
        .map(a => { const md = { ...((a.metadata as any) || {}) }; delete md.linkedFromLeadId; return { ...a, leadId: childLeadId, metadata: md }; }) as LeadActivity[];
      return prev.map(l => {
        if (l.id === childLeadId) return { ...l, ...(fresh || {}), linkedParentId: undefined, isArchived: false, activities: back };
        if (l.id === parentId) return { ...l, contacts: (l.contacts || []).filter(c => c.linkedLeadId !== childLeadId), activities: (l.activities || []).filter(a => (a.metadata as any)?.linkedFromLeadId !== childLeadId) };
        return l;
      });
    });
    return null;
  };

  const resolveDuplicateLeads = async (
    action: DuplicateResolutionAction,
    currentLeadId: string,
    duplicateLeadId: string
  ): Promise<boolean> => {
    const currentLeads = leadsRef.current;
    const currentLead = currentLeads.find(l => l.id === currentLeadId);
    const otherLead = currentLeads.find(l => l.id === duplicateLeadId);
    if (!currentLead || !otherLead) {
      console.warn('[resolveDuplicateLeads] Um dos leads não foi encontrado.', { currentLeadId, duplicateLeadId });
      return false;
    }

    const currentCreatedTime = new Date(currentLead.createdAt || 0).getTime();
    const otherCreatedTime = new Date(otherLead.createdAt || 0).getTime();
    const isCurrentOlder = currentCreatedTime <= otherCreatedTime;
    const olderLead = isCurrentOlder ? currentLead : otherLead;
    const newerLead = isCurrentOlder ? otherLead : currentLead;

    if (action === 'keep_oldest') {
      deleteLead(newerLead.id, 'Duplicidade resolvida: mantido o lead mais antigo');
      return true;
    }

    if (action === 'keep_newest') {
      deleteLead(olderLead.id, 'Duplicidade resolvida: mantido o lead mais novo');
      return true;
    }

    if (action === 'delete_current') {
      deleteLead(currentLead.id, 'Duplicidade resolvida: exclusão do card atual');
      return true;
    }

    if (action === 'merge_keep_oldest') {
      return await mergeLeads(olderLead.id, newerLead.id);
    }

    if (action === 'merge_keep_newest') {
      return await mergeLeads(newerLead.id, olderLead.id);
    }

    return false;
  };

  const closeLeadSaleWithValue = (
    leadId: string,
    dealValue: number,
    packageSold: string,
    contractDate?: string,
    closerNotes?: string,
    extraOptions?: {
      contractTitle?: string;
      contractFileUrl?: string;
      paymentFileUrl?: string;
      paymentFileName?: string;
      downPayment?: number;
      installmentsCount?: number;
      paymentPlan?: import('../utils/paymentPlan').PaymentPlan;
      hasCreditCard?: boolean;
      contractSignedFileUrl?: string;
      contractSignedFileName?: string;
      guestCount?: number;
      eventYear?: number | string;
      updateExistingClient?: boolean;
      existingClientId?: string;
      createNewClient?: boolean;
      targetStageId?: string;
      birthdayPersonName?: string;
      birthdayPersonPhone?: string;
      birthdayPersonBirthdate?: string;
      payerName?: string;
      payerPhone?: string;
      payerEmail?: string;
      payerCpf?: string;
      payerAddress?: string;
      payerNeighborhood?: string;
      paymentTerms?: string;
      promises?: string;
      specialConditions?: { financeiro?: string; decoracao?: string; outros?: string };
      eventDate?: string;
      eventType?: string;
      proposalId?: string;
      proposalCode?: string;
      productItemId?: string | null;
      productQty?: number | null;
      extraFields?: import('../utils/contractForm').ContractExtraValues;
    }
  ) => {
    const author = currentUser?.name || 'Administrador';
    const authorId = currentUser?.id;
    const authorAvatar = currentUser?.avatarUrl;
    const cDate = contractDate || new Date().toISOString().split('T')[0];

    const formattedVal = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(dealValue);

    const newActivity: LeadActivity = {
      id: generateUuid(),
      leadId,
      timestamp: new Date().toISOString(),
      type: 'deal_closed',
      title: `Venda Concretizada (Ganho): ${formattedVal}`,
      text: closerNotes ? `Venda concluída! Pacote: ${packageSold}. Valor: ${formattedVal}. Data: ${cDate}.\nRelatório do Closer: ${closerNotes}` : `Venda concluída! Pacote: ${packageSold}. Valor: ${formattedVal}. Data: ${cDate}.`,
      authorName: author,
      authorId,
      authorAvatarUrl: authorAvatar,
    };

    const storedLead = leads.find(l => l.id === leadId);
    // Data e tipo informados no fechamento valem sobre o que estava na ficha
    const currentLead = storedLead && {
      ...storedLead,
      partyDate: extraOptions?.eventDate || storedLead.partyDate,
      eventDate: extraOptions?.eventDate || storedLead.eventDate,
      eventType: (extraOptions?.eventType || storedLead.eventType) as Lead['eventType'],
    };
    const leadOwnFunnel = funnels.find(f => f.id === currentLead?.funnelId || f.name === currentLead?.funnelId);
    // Venda fechada num subfunil: o card volta para o Ganho do funil principal
    const wonParentFunnel = leadOwnFunnel?.parentFunnelId ? funnels.find(f => f.id === leadOwnFunnel.parentFunnelId) : undefined;
    const currentLeadFunnel = wonParentFunnel || leadOwnFunnel;
    const wonStageInFunnel = currentLeadFunnel?.stages?.find(s => s.isWon || s.id === 'deal_closed' || s.id === 'contrato_fechado' || s.name?.toLowerCase().includes('ganho') || s.name?.toLowerCase().includes('contrato fechado'));
    const finalWonStage = extraOptions?.targetStageId || wonStageInFunnel?.id || 'deal_closed';
    const downPayVal = extraOptions?.downPayment ?? 0;
    const installCountVal = extraOptions?.installmentsCount ?? 0; // sem plano, não inventa parcelas
    const agreedPaymentTerms = extraOptions?.paymentTerms?.trim() || (currentLead as any)?.paymentTerms || `${downPayVal > 0 ? `Entrada R$ ${downPayVal.toLocaleString('pt-BR')} + ` : ''}${installCountVal}x`;

    let targetLead: Lead | null = null;
    setLeads(prev => prev.map(lead => {
      if (lead.id !== leadId) return lead;

      // Add closer as participant if they closed the deal
      let updatedParticipants = lead.participants || [];
      if (authorId && !updatedParticipants.find(p => p.collaboratorId === authorId)) {
        updatedParticipants = addParticipantToLead(
          lead, authorId, author,
          currentUser?.role || 'closer',
          authorAvatar,
          'deal_closed'
        );
      }

      targetLead = {
        ...lead,
        stage: finalWonStage as CrmStage,
        ...(wonParentFunnel ? { funnelId: wonParentFunnel.id } : {}),
        dealValue,
        packageSold,
        ...(extraOptions?.productItemId !== undefined ? { productItemId: extraOptions.productItemId, productQty: extraOptions.productQty ?? null } : {}),
        contractDate: cDate,
        ...(extraOptions?.eventDate ? { eventDate: extraOptions.eventDate, partyDate: extraOptions.eventDate } : {}),
        ...(extraOptions?.eventType ? { eventType: extraOptions.eventType as Lead['eventType'] } : {}),
        downPayment: extraOptions?.downPayment ?? lead.downPayment,
        installments: extraOptions?.installmentsCount ?? lead.installments,
        hasCreditCard: extraOptions?.hasCreditCard ?? lead.hasCreditCard,
        paymentMethod: extraOptions?.paymentTerms || lead.paymentMethod,
        participants: updatedParticipants,
        activities: [newActivity, ...lead.activities],
        updatedAt: new Date().toISOString().split('T')[0],
      };

      syncDebutanteLeadStats(lead.debutanteId);
      return targetLead;
    }));

    // Sincronização e duplicação automática para a esteira de Pós-Venda (Cliente) e Contratos
    if (currentLead) {
      const downPay = extraOptions?.downPayment ?? 0;
      const installCount = extraOptions?.installmentsCount ?? 10;
      const installRemaining = Math.max(0, dealValue - downPay);
      const hasCard = extraOptions?.hasCreditCard ?? currentLead.hasCreditCard;
      const gCount = extraOptions?.guestCount || (currentLead as any)?.guestCount || (currentLead as any)?.estimatedGuests || 0;
      const eYear = extraOptions?.eventYear || (currentLead as any)?.eventYear || new Date(currentLead.partyDate || Date.now()).getFullYear();

      // Identificar o(a) Aniversariante real a partir da ficha/contatos
      const birthdayContact = (currentLead.contacts || []).find(c => c.role === 'debutante' || (c.role as any) === 'aniversariante');
      const birthdayName = extraOptions?.birthdayPersonName?.trim() || birthdayContact?.name?.trim() || (currentLead as any).birthdayPersonName?.trim() || (currentLead.primaryContactRole === 'debutante' || currentLead.primaryContactRole === 'aniversariante' ? currentLead.name.trim() : (currentLead.debutanteName && currentLead.debutanteName !== 'Indicação Externa' ? currentLead.debutanteName.trim() : currentLead.name.trim()));
      const birthdayPhone = extraOptions?.birthdayPersonPhone?.trim() || birthdayContact?.phone?.trim() || (currentLead as any).birthdayPersonPhone?.trim() || (currentLead.primaryContactRole === 'debutante' ? currentLead.phone.trim() : '');
      const birthdayDate = extraOptions?.birthdayPersonBirthdate?.trim() || birthdayContact?.birthday || (currentLead as any).debutanteBirthDate || (currentLead as any).birthday || '';

      // Identificar o Decisor Legal do Contrato
      const primaryDecisor = (currentLead.contacts || []).find(c => c.isPrimaryDecisionMaker) ||
        (currentLead.primaryContactRole !== 'debutante' ? {
          name: currentLead.name,
          phone: currentLead.phone,
          role: currentLead.primaryContactRole || 'responsavel',
          email: currentLead.email,
          cpf: currentLead.cpf,
          address: currentLead.address,
          neighborhood: currentLead.neighborhood,
        } : (currentLead.contacts || []).find(c => c.role !== 'debutante' && !c.phoneOf)) || (currentLead.contacts || []).find(c => !c.phoneOf);

      const payer = extraOptions?.payerName?.trim() || primaryDecisor?.name?.trim() || (currentLead as any).decisionMakerName?.trim() || (currentLead as any).payerName?.trim() || `${currentLead.name.trim()} (Responsável)`;
      const payerPhone = extraOptions?.payerPhone?.trim() || primaryDecisor?.phone?.trim() || currentLead.phone?.trim() || '';
      const payerRel = primaryDecisor?.role || ((currentLead as any).decisionMakerRole as any) || 'responsavel';
      const payerCpf = extraOptions?.payerCpf?.trim() || primaryDecisor?.cpf || (currentLead as any).payerCpf || currentLead.cpf || '';
      const payerEmail = extraOptions?.payerEmail?.trim() || primaryDecisor?.email || currentLead.email?.trim() || '';
      const payerAddress = extraOptions?.payerAddress?.trim() || primaryDecisor?.address || (currentLead as any).address || '';
      const payerNeighborhood = extraOptions?.payerNeighborhood?.trim() || (primaryDecisor as any)?.neighborhood || (currentLead as any).neighborhood || '';
      const leadProfession = (currentLead as any).profession || (primaryDecisor as any)?.profession || '';

      const targetVenueId = currentLead.venueId || venues[0]?.id || '';
      const venueObj = venues.find(v => v.id === targetVenueId);
      const venueName = venueObj?.name || 'Bonomo Festas';

      const formattedDown = downPay > 0
        ? new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(downPay)
        : 'Sem entrada';
      const parcelVal = installCount > 0 ? (dealValue - downPay) / installCount : 0;
      const formattedParcel = parcelVal > 0
        ? new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(parcelVal)
        : 'R$ 0,00';
      const eventTypeLabel = formatEventType(currentLead.eventType, '15 Anos');
      const formattedPartyDate = currentLead.partyDate || currentLead.eventDate || cDate;

      // Novo Padrão Oficial: [Homenageados] [Evento] (Casamento: Noivo e Noiva / 15 anos: Nome Sobrenome 15 anos)
      const defaultContractTitle = buildContractTitle({
        contractors: [payer],
        protagonists: birthdayName ? [birthdayName] : [],
        eventType: currentLead.eventType,
      });
      const finalContractTitle = extraOptions?.contractTitle?.trim() || defaultContractTitle;

      const finalContractFileUrl = extraOptions?.contractFileUrl || extraOptions?.contractSignedFileUrl;
      const finalPaymentFileUrl = extraOptions?.paymentFileUrl;

      // Montagem do Relatório Estruturado de Passagem de Bastão do Closer
      const handoverFormattedReport = [
        `PASSAGEM DE BASTÃO • FECHAMENTO COMERCIAL`,
        `━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━`,
        `Título do Contrato: ${finalContractTitle}`,
        `Aniversariante / Homenageada: ${birthdayName} (Tel: ${birthdayPhone || 'Não informado'})`,
        `Data de Nascimento: ${birthdayDate || 'Não informada'}`,
        `Tomador de Decisão (Contratante): ${payer} (${payerRel})`,
        `Tel. Decisor: ${payerPhone || 'Não informado'} | CPF: ${payerCpf || 'Não informado'}`,
        `E-mail: ${payerEmail || 'Não informado'}`,
        `Endereço / Bairro: ${[payerAddress, payerNeighborhood].filter(Boolean).join(' - ') || 'Não informado'}`,
        `Profissão: ${leadProfession || 'Não informada'}`,
        ``,
        `Cartão de Crédito: ${hasCard ? 'Sim' : 'Não'}`,
        `Valor Total do Contrato: ${formattedVal}`,
        `Valor de Entrada (Sinal): ${formattedDown}`,
        `Condição de Pagamento: ${installCount}x de ${formattedParcel}`,
        `Tipo do Evento: ${eventTypeLabel}`,
        `Data Prevista do Evento: ${formattedPartyDate}`,
        `Número de Convidados (Pax): ${gCount ? `${gCount} pessoas` : 'não informado'}`,
        `Negócio / Casa: ${venueName}`,
        `Pacote Contratado: ${packageSold}`,
        ``,
        `RELATÓRIO DO CLOSER:`,
        closerNotes || 'Sem observações adicionais.'
      ].join('\n');

      // Documentos de fechamento
      const docList: ClientDocument[] = [];
      if (finalContractFileUrl) {
        docList.push({
          id: generateUuid(),
          clientId: extraOptions?.existingClientId || '',
          title: extraOptions?.contractSignedFileName || 'Contrato Assinado (Fechamento Comercial)',
          type: 'contract',
          fileUrl: finalContractFileUrl,
          uploadedAt: new Date().toISOString(),
          fileSize: 'PDF',
        });
      }
      if (finalPaymentFileUrl) {
        docList.push({
          id: generateUuid(),
          clientId: extraOptions?.existingClientId || '',
          title: extraOptions?.paymentFileName || 'Comprovante de Entrada / Sinal',
          type: 'receipt',
          fileUrl: finalPaymentFileUrl,
          uploadedAt: new Date().toISOString(),
          fileSize: 'Comprovante',
        });
      }

      // Subcontatos unificados (garantindo contratante e aniversariante com ambos telefones vinculados)
      const mergedContacts: LeadContact[] = [...(currentLead.contacts || [])];
      if (birthdayPhone && !mergedContacts.some(c => c.phone && c.phone.replace(/\D/g, '') === birthdayPhone.replace(/\D/g, ''))) {
        mergedContacts.push({
          id: generateUuid(),
          name: birthdayName,
          phone: birthdayPhone,
          role: 'debutante',
          birthday: birthdayDate || undefined,
          isPrimaryDecisionMaker: false,
        });
      }
      if (payerPhone && !mergedContacts.some(c => c.phone && c.phone.replace(/\D/g, '') === payerPhone.replace(/\D/g, ''))) {
        mergedContacts.push({
          id: generateUuid(),
          name: payer,
          phone: payerPhone,
          role: payerRel as any,
          email: payerEmail || undefined,
          cpf: payerCpf || undefined,
          address: payerAddress || undefined,
          isPrimaryDecisionMaker: true,
        });
      }

      let resolvedClientId = extraOptions?.existingClientId;
      let targetPostSaleFunnelId: string | undefined = undefined;

      // A ficha é montada aqui, fora do setClients: o número dela tem que existir quando o contrato for criado
      const written: Client[] = [];
      ((prevClients: Client[]) => {
        // Dispositivo de segurança anti-duplicidade em todos os funis de pós-venda
        const cleanLeadPhone = (currentLead.phone || '').replace(/\D/g, '');
        // Novo contrato escolhido na venda: nunca reaproveita a ficha de outro contrato
        const existingIdx = extraOptions?.createNewClient ? -1 : prevClients.findIndex(c => {
          if (extraOptions?.existingClientId && c.id === extraOptions.existingClientId) return true;
          // ficha arquivada ou de outra unidade não serve: o contrato ficaria escondido ou na casa errada
          if ((c.stage as string) === 'archived') return false;
          if (c.venueId && targetVenueId && c.venueId !== targetVenueId) return false;
          if (c.masterId && currentLead.masterId && c.masterId !== currentLead.masterId) return false;
          if (c.commercialLeadId && c.commercialLeadId === leadId) return true;
          if (c.commercialLeadCode && currentLead.code && c.commercialLeadCode === currentLead.code) return true;
          const cPayer = (c.payerPhone || '').replace(/\D/g, '');
          const cBday = ((c as any).birthdayPersonPhone || '').replace(/\D/g, '');
          if (cleanLeadPhone && (cleanLeadPhone === cPayer || cleanLeadPhone === cBday)) return true;
          return false;
        });

        // Se o usuário selecionou expressamente manter o pós-venda como está
        if (extraOptions?.updateExistingClient === false) {
          if (existingIdx >= 0) resolvedClientId = prevClients[existingIdx].id;
          return;
        }

        if (existingIdx >= 0) {
          // Já existe no pós-venda: Atualiza dados do cliente existente e anexa nova passagem de bastão
          resolvedClientId = prevClients[existingIdx].id;
          const updated = [...prevClients];
          const handoverActs = [
            {
              id: generateUuid(),
              type: 'status_change' as const,
              description: handoverFormattedReport,
              createdAt: new Date().toISOString(),
              createdBy: author,
            }
          ];

          // Localizar gatilho de pós-venda configurado na etapa de ganho do funil
          const currentLeadFunnel = funnels.find(f => f.id === currentLead.funnelId);
          const wonStage = currentLeadFunnel?.stages?.find(s => s.isWon || s.id === 'deal_closed' || s.id === 'contrato_fechado');
          const postSaleTrigger = (wonStage?.triggers || []).find(t => t.type === 'create_post_sale_client');

          let resolvedFunnelId = postSaleTrigger?.targetFunnelId || updated[existingIdx].funnelId;
          let resolvedStageId = postSaleTrigger?.targetStageId || updated[existingIdx].stage;
          targetPostSaleFunnelId = resolvedFunnelId;

          updated[existingIdx] = {
            ...updated[existingIdx],
            funnelId: postSaleMode === 'contract_first' ? updated[existingIdx].funnelId : (resolvedFunnelId || updated[existingIdx].funnelId),
            stage: resolvedStageId || updated[existingIdx].stage,
            dealValue,
            baseContractValue: dealValue,
            packageSold,
            contractDate: cDate,
            contractDownPayment: downPay > 0 ? downPay : updated[existingIdx].contractDownPayment,
            signalPaid: downPay > 0 || updated[existingIdx].signalPaid,
            signalValue: downPay > 0 ? downPay : updated[existingIdx].signalValue,
            contractInstallmentsCount: installCount || updated[existingIdx].contractInstallmentsCount,
            contractInstallmentsRemaining: installRemaining,
            hasCreditCard: hasCard !== undefined ? hasCard : updated[existingIdx].hasCreditCard,
            paymentTerms: agreedPaymentTerms || updated[existingIdx].paymentTerms,
            contractTitle: finalContractTitle || updated[existingIdx].contractTitle,
            contractFileUrl: finalContractFileUrl || updated[existingIdx].contractFileUrl,
            paymentFileUrl: finalPaymentFileUrl || updated[existingIdx].paymentFileUrl,
            guestCount: gCount || updated[existingIdx].guestCount,
            eventDate: extraOptions?.eventDate || updated[existingIdx].eventDate,
            eventType: extraOptions?.eventType || updated[existingIdx].eventType,
            eventYear: eYear || updated[existingIdx].eventYear,
            profession: leadProfession || updated[existingIdx].profession,
            payerName: payer || updated[existingIdx].payerName,
            payerPhone: payerPhone || updated[existingIdx].payerPhone,
            payerEmail: payerEmail || updated[existingIdx].payerEmail,
            payerCpf: payerCpf || updated[existingIdx].payerCpf,
            payerAddress: payerAddress || updated[existingIdx].payerAddress,
            payerNeighborhood: payerNeighborhood || updated[existingIdx].payerNeighborhood,
            birthdayPersonName: birthdayName || updated[existingIdx].birthdayPersonName,
            birthdayPersonPhone: birthdayPhone || updated[existingIdx].birthdayPersonPhone,
            birthdayPersonBirthdate: birthdayDate || updated[existingIdx].birthdayPersonBirthdate,
            contacts: mergedContacts.length > 0 ? mergedContacts : updated[existingIdx].contacts,
            documents: [...docList, ...(updated[existingIdx].documents || [])],
            activities: [...handoverActs, ...(updated[existingIdx].activities || [])],
            updatedAt: new Date().toISOString().split('T')[0],
          };
          written.push(updated[existingIdx]);
        } else {
          // Cria novo Cliente no Pós-Venda com HISTÓRICO LIMPO (apenas a passagem de bastão)
          const newCliId = generateUuid();
          resolvedClientId = newCliId;
          const pDate = currentLead.partyDate || new Date(Date.now() + 180 * 24 * 60 * 60 * 1000).toISOString().split('T')[0];

          // 1. Gatilho de pós-venda configurado na etapa de ganho do funil
          const currentLeadFunnel = funnels.find(f => f.id === currentLead.funnelId);
          const wonStage = currentLeadFunnel?.stages?.find(s => s.isWon || s.id === 'deal_closed' || s.id === 'contrato_fechado');
          const postSaleTrigger = (wonStage?.triggers || []).find(t => t.type === 'create_post_sale_client');

          let resolvedFunnelId = postSaleTrigger?.targetFunnelId;
          let resolvedStageId = postSaleTrigger?.targetStageId;

          // 2. Fallback de pós-venda da unidade
          if (!resolvedFunnelId) {
            const defaultPostSaleFunnel = funnels.find(f => f.isPostSale && (f.venueId === targetVenueId || (f as any).venueIds?.includes(targetVenueId)));
            if (defaultPostSaleFunnel) {
              resolvedFunnelId = defaultPostSaleFunnel.id;
              resolvedStageId = defaultPostSaleFunnel.stages?.[0]?.id || 'onboarding';
            }
          }

          // 3. Fallback garantido: primeiro funil de pós-venda do sistema
          if (!resolvedFunnelId) {
            const systemPostSaleFunnel = funnels.find(f => f.isPostSale || f.category === 'Pós-Venda' || f.category === 'pos_venda');
            if (systemPostSaleFunnel) {
              resolvedFunnelId = systemPostSaleFunnel.id;
              resolvedStageId = systemPostSaleFunnel.stages?.[0]?.id || 'onboarding';
            } else {
              resolvedFunnelId = 'post_sale_default';
              resolvedStageId = 'onboarding';
            }
          }

          targetPostSaleFunnelId = resolvedFunnelId;

          // Histórico limpo: única atividade inicial é o Relatório de Passagem de Bastão do Closer
          const initialActivities: ClientActivity[] = [
            {
              id: generateUuid(),
              type: 'status_change',
              description: handoverFormattedReport,
              createdAt: new Date().toISOString(),
              createdBy: author,
            }
          ];

          // Ajusta clientID nos documentos criados
          docList.forEach(d => { d.clientId = newCliId; });

          const newClient: Client = {
            id: newCliId,
            masterId: scopedMasterId || currentLead.masterId || currentUser?.masterId || currentUser?.id,
            code: generateClientCode(),
            name: birthdayName, // O nome principal é o nome da Aniversariante
            contractTitle: finalContractTitle,
            contractFileUrl: finalContractFileUrl || undefined,
            paymentFileUrl: finalPaymentFileUrl || undefined,
            payerName: payer,
            payerRelationship: payerRel,
            payerCpf: payerCpf,
            payerPhone: payerPhone,
            payerEmail: payerEmail,
            payerAddress: payerAddress,
            payerNeighborhood: payerNeighborhood,
            payerCity: (currentLead as any).city || '',
            birthdayPersonName: birthdayName,
            birthdayPersonAge: (currentLead as any).birthdayPersonAge || 15,
            birthdayPersonBirthdate: birthdayDate,
            birthdayPersonPhone: birthdayPhone,
            eventType: currentLead.eventType || '',
            eventDate: pDate,
            eventTime: (currentLead as any).eventTime || undefined,
            eventYear: eYear,
            guestCount: gCount,
            venueId: targetVenueId,
            venueName: venueName,
            packageSold,
            dealValue,
            baseContractValue: dealValue,
            contractDownPayment: downPay,
            signalPaid: downPay > 0,
            signalValue: downPay,
            contractInstallmentsCount: installCount,
            contractInstallmentsRemaining: installRemaining,
            hasCreditCard: hasCard,
            profession: leadProfession || undefined,
            contractDate: cDate,
            contractStatus: 'aguardando_sinal',
            contractSignedAt: finalContractFileUrl ? new Date().toISOString() : null,
            paymentTerms: agreedPaymentTerms,
            paymentStatus: downPay > 0 ? 'up_to_date' : 'pending',
            funnelId: postSaleMode === 'contract_first' ? undefined : resolvedFunnelId,
            stage: (resolvedStageId || 'onboarding') as any,
            contacts: mergedContacts,
            assignedSuccessManagerId: undefined,
            assignedSuccessManagerName: undefined,
            debutanteId: null,
            debutanteSlug: null,
            commercialLeadId: leadId,
            commercialLeadCode: currentLead.code || (currentLead as any).leadCode,
            commercialHistory: {
              origin: currentLead.sourceName || currentLead.source || (currentLead as any).origin || 'Comercial CRM',
              closedBy: author,
              closedAt: new Date().toISOString(),
              originalNotes: currentLead.notes || '',
              closerReport: closerNotes || '',
            },
            notes: currentLead.notes || '',
            documents: docList,
            activities: initialActivities,
            createdAt: new Date().toISOString().split('T')[0],
            updatedAt: new Date().toISOString().split('T')[0],
          };

          written.push(newClient);
        }
      })(clients);

      const skipContract = (wonStageInFunnel?.triggers || []).some(t => t.type === 'create_post_sale_client' && t.createContract === false);
      const clientCard = written[0];
      if (clientCard && skipContract) clientCard.noContract = true;
      if (clientCard) {
        setClients(prev => {
          const list = prev.some(c => c.id === clientCard.id)
            ? prev.map(c => (c.id === clientCard.id ? clientCard : c))
            : [clientCard, ...prev];
          safeLocalStorageSet(STORAGE_KEY_CLIENTS, JSON.stringify(list));
          return list;
        });
      }
      const clientSaved = clientCard ? clientService.upsert(clientCard) : Promise.resolve(true);

      if (isSupabaseConfigured) {
        leadService.update(leadId, {
          stage: finalWonStage as CrmStage,
          ...(wonParentFunnel ? { funnelId: wonParentFunnel.id } : {}),
          dealValue,
          packageSold,
          contractDate: cDate,
          downPayment: downPay,
          installments: installCount,
          hasCreditCard: hasCard,
          estimatedGuests: gCount,
          eventYear: eYear ? String(eYear) : undefined,
          paymentMethod: agreedPaymentTerms,
          eventDate: extraOptions?.eventDate,
          partyDate: extraOptions?.eventDate,
          eventType: extraOptions?.eventType as Lead['eventType'],
        }).catch(err => {
          console.error('❌ Erro ao atualizar lead fechado no Supabase:', err);
          leadService.upsert({
            id: leadId,
            stage: finalWonStage as CrmStage,
            dealValue,
            packageSold,
            contractDate: cDate,
            downPayment: downPay,
            installments: installCount,
            hasCreditCard: hasCard,
            estimatedGuests: gCount,
            eventYear: eYear ? String(eYear) : undefined,
          }).catch(e => console.error('❌ Erro no fallback upsert do lead:', e));
        });

        leadService.addActivity(leadId, {
          leadId,
          timestamp: newActivity.timestamp,
          type: 'deal_closed',
          title: newActivity.title,
          text: newActivity.text,
          authorName: author,
          authorId,
          authorAvatarUrl: authorAvatar,
        }).catch(err => console.error('❌ Erro ao registrar atividade de fechamento no Supabase:', err));

        if (authorId) {
          leadService.addParticipant(leadId, {
            collaboratorId: authorId,
            collaboratorName: author,
            collaboratorRole: currentUser?.role || 'closer',
            collaboratorAvatarUrl: authorAvatar,
            action: 'Fechou o contrato de venda',
            timestamp: newActivity.timestamp,
          }).catch(err => console.error('❌ Erro ao registrar closer no Supabase:', err));
        }

        // Criação oficial do Contrato na Central de Contratos / Mesa de Aprovação (Garantia E2E)
        const effectiveVenueId = currentLead.venueId || venues[0]?.id;
        const effectiveMaster = scopedMasterId || currentLead.masterId || currentUser?.masterId || currentUser?.id || '00000000-0000-0000-0000-000000000001';

        if (effectiveVenueId && effectiveMaster && !skipContract) {
          const contractAttachments: Array<{ name: string; url: string; size?: number; type?: string }> = [];
          if (finalContractFileUrl) {
            contractAttachments.push({
              name: extraOptions?.contractSignedFileName || 'Contrato Assinado',
              url: finalContractFileUrl,
              type: 'contract',
            });
          }
          if (finalPaymentFileUrl) {
            contractAttachments.push({
              name: extraOptions?.paymentFileName || 'Comprovante de Sinal/Pagamento',
              url: finalPaymentFileUrl,
              type: 'receipt',
            });
          }

          void clientSaved.then(clientOk => contractService.createContract({
            masterId: effectiveMaster,
            venueId: effectiveVenueId,
            venueName,
            clientId: clientOk ? resolvedClientId || undefined : undefined,
            leadId,
            originLeadId: leadId,
            originFunnelId: currentLead.funnelId,
            contactId: (primaryDecisor as any)?.id && isUuid((primaryDecisor as any).id) ? (primaryDecisor as any).id : undefined,
            contractTitle: finalContractTitle,
            title: finalContractTitle,
            eventTitle: finalContractTitle,
            eventType: currentLead.eventType || '15_anos',
            eventDate: currentLead.partyDate || currentLead.eventDate || cDate,
            eventTime: (currentLead as any).eventTime || '',
            closedAt: cDate,
            guestCount: gCount,
            packageName: packageSold,
            dealValue,
            totalAmount: dealValue,
            signalAmount: planSignalEntry(extraOptions?.paymentPlan).signal,
            entryAmount: extraOptions?.paymentPlan ? planSignalEntry(extraOptions.paymentPlan).entry : downPay,
            balanceAmount: Math.max(0, dealValue - (extraOptions?.paymentPlan ? planSignalEntry(extraOptions.paymentPlan).signal + planSignalEntry(extraOptions.paymentPlan).entry : downPay)),
            paymentTerms: (extraOptions?.paymentPlan && extraOptions.paymentPlan.items.length > 0 ? (extraOptions.paymentPlan as any) : agreedPaymentTerms),
            contractFileUrl: finalContractFileUrl,
            paymentFileUrl: finalPaymentFileUrl,
            attachments: contractAttachments,
            targetPosSaleFunnelIds: Array.from(new Set([...(targetPostSaleFunnelId ? [targetPostSaleFunnelId] : []), ...((wonStageInFunnel?.triggers || []).filter(t => t.type === 'create_post_sale_client' && t.targetFunnelId).map(t => t.targetFunnelId as string))])),
            sdrId: currentLead.sdrId || undefined,
            sdrName: currentLead.sdrName || 'Equipe Comercial',
            ...contractSpecialist(currentLead),
            handoverNotes: handoverFormattedReport,
            extraFields: extraOptions?.extraFields,
            notes: closerNotes || currentLead.notes || '',
            clientSnapshot: {
              name: payer,
              phone: payerPhone,
              email: payerEmail,
              cpf: payerCpf,
              address: payerAddress,
              neighborhood: payerNeighborhood,
              city: (currentLead as any).city,
              birthdayPersonName: birthdayName,
              payerRelationship: payerRel,
              capturedAt: new Date().toISOString(),
            },
            commercialFieldsSnapshot: {
              customFields: (currentLead as any).customFieldsData || {},
              profession: leadProfession,
              hasCreditCard: hasCard,
              closerNotes: closerNotes || '',
              familyPromises: extraOptions?.promises || '',
              specialConditions: extraOptions?.specialConditions || {},
              // para onde o lead volta se a venda for excluída ainda em fechamento
              ...(storedLead && storedLead.stage !== finalWonStage ? { previousStage: { funnelId: storedLead.funnelId, stageId: storedLead.stage } } : {}),
              ...(extraOptions?.proposalId ? { propostaOrigem: { id: extraOptions.proposalId, codigo: extraOptions.proposalCode } } : {}),
              capturedAt: new Date().toISOString(),
            },
          })).then(async createdContract => {
            // Só cliente: não há esteira de contrato, o registro do serviço já nasce finalizado (agenda e calendário de entradas)
            if (createdContract && postSaleMode === 'client_only') {
              await contractService.finalizeContract({ contractId: createdContract.id, masterId: effectiveMaster, plan: (extraOptions?.paymentPlan as any) || null })
                .catch(err => console.error('Erro ao finalizar o registro do serviço:', err));
            }
            if (createdContract && extraOptions?.proposalId) {
              await proposalService.markConverted(extraOptions.proposalId, effectiveMaster, createdContract.id)
                .catch(err => console.error('Erro ao encerrar a proposta aceita:', err));
            }
            if (createdContract) {
              console.log('✅ Contrato oficial criado com sucesso na tabela contracts:', createdContract.contractCode);
            }
          }).catch(err => {
            console.error('❌ Erro ao criar contrato oficial na venda:', err);
            toast.error('Nao foi possivel registrar o contrato oficial. Verifique a conexao e tente novamente.');
          });
        }
      }
    }
  };

  const markLeadWon = (leadId: string, sale: { dealValue: number; packageSold?: string; eventDate: string; eventType?: string; guestCount?: number }) => {
    const lead = leads.find(l => l.id === leadId);
    if (!lead || !canWriteLead(leadId)) return;
    const funnel = funnels.find(f => f.id === lead.funnelId || f.name === lead.funnelId);
    if (funnel?.isPostSale || isCommercialWonStage(lead, lead.stage)) return;
    const stage = (funnel?.stages?.find(s => isCommercialWonStage(lead, s.id) || s.name?.toLowerCase().includes('ganho'))?.id || 'deal_closed') as CrmStage;
    const author = currentUser?.name || 'Administrador';
    const formatted = sale.dealValue.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
    const patch: Partial<Lead> = {
      stage,
      dealValue: sale.dealValue,
      eventDate: sale.eventDate,
      partyDate: sale.eventDate,
      contractDate: new Date().toISOString().split('T')[0],
      ...(sale.packageSold ? { packageSold: sale.packageSold } : {}),
      ...(sale.eventType ? { eventType: sale.eventType as Lead['eventType'] } : {}),
      ...(sale.guestCount ? { estimatedGuests: sale.guestCount } : {}),
    };
    const activity: LeadActivity = {
      id: generateUuid(), leadId, timestamp: new Date().toISOString(), type: 'deal_closed',
      title: `Venda Concretizada (Ganho): ${formatted}`,
      text: `Proposta virou contrato. Valor: ${formatted}.`,
      authorName: author, authorId: currentUser?.id, authorAvatarUrl: currentUser?.avatarUrl,
    };
    setLeads(prev => prev.map(l => l.id === leadId ? { ...l, ...patch, activities: [activity, ...l.activities] } : l));
    if (!isSupabaseConfigured) return;
    leadService.update(leadId, patch).catch(err => {
      console.error('Erro ao mover lead para Ganho:', err);
      toast.error('Contrato criado, mas o lead não foi movido para Ganho. Recarregue a página e confira.');
    });
    leadService.addActivity(leadId, activity).catch(err => console.error('Erro ao registrar atividade de ganho:', err));
    leadService.recordStageChange({
      leadId, masterId: lead.masterId || scopedMasterId || undefined, funnelId: lead.funnelId,
      stageId: stage, movedById: currentUser?.id, movedByName: author,
    }).catch(() => { });
  };

  const closeLeadSale = (leadId: string) => {
    if (!canWriteLead(leadId)) return;
    closeLeadSaleWithValue(leadId, 28000, 'Pacote Padrão Real 15 Anos');
  };

  const claimLeadIfUnassigned = (leadId: string, claimantName?: string) => {
    if (!canWriteLead(leadId, true)) return;
    const author = claimantName || currentUser?.name || 'Administrador';
    const authorId = currentUser?.id;
    const authorAvatar = currentUser?.avatarUrl;

    const newActivity: LeadActivity = {
      id: generateUuid(),
      leadId,
      timestamp: new Date().toISOString(),
      type: 'assignment',
      title: 'Lead assumido como SDR',
      text: `${author} assumiu o atendimento comercial deste lead.`,
      authorName: author,
      authorId,
      authorAvatarUrl: authorAvatar,
    };

    setLeads(prev => prev.map(lead => {
      if (lead.id !== leadId) return lead;
      const hasSdr = lead.sdrId || (lead.assignedTo && lead.assignedTo.trim() !== '' && lead.assignedTo !== 'Sem responsável');
      if (hasSdr) return lead;

      const updatedParticipants = addParticipantToLead(
        lead, authorId || generateUuid(), author,
        currentUser?.role || 'sdr',
        authorAvatar,
        'sdr_claimed'
      );

      return {
        ...lead,
        assignedTo: author,
        sdrId: authorId,
        sdrName: author,
        participants: updatedParticipants,
        activities: [newActivity, ...lead.activities],
        updatedAt: new Date().toISOString().split('T')[0],
      };
    }));

    if (isSupabaseConfigured) {
      leadService.upsert({
        id: leadId,
        sdrId: authorId,
        sdrName: author,
        assignedTo: author,
      }).catch(err => console.error('❌ Erro ao assumir lead no Supabase:', err));

      leadService.addActivity(leadId, {
        leadId,
        timestamp: newActivity.timestamp,
        type: 'assignment',
        title: newActivity.title,
        text: newActivity.text,
        authorName: author,
        authorId,
        authorAvatarUrl: authorAvatar,
      }).catch(err => console.error('❌ Erro ao registrar atividade de SDR no Supabase:', err));

      if (authorId) {
        leadService.addParticipant(leadId, {
          collaboratorId: authorId,
          collaboratorName: author,
          collaboratorRole: currentUser?.role || 'sdr',
          collaboratorAvatarUrl: authorAvatar,
          action: 'Assumiu o atendimento como SDR',
          timestamp: newActivity.timestamp,
        }).catch(err => console.error('❌ Erro ao registrar participante SDR no Supabase:', err));
      }
    }
  };

  const assignLead = (leadId: string, assigneeName: string) => {
    if (!canWriteLead(leadId)) return;
    const author = currentUser?.name || 'Administrador';
    const authorId = currentUser?.id;
    const authorAvatar = currentUser?.avatarUrl;
    const isUnassigning = !assigneeName || assigneeName === 'Sem responsável' || assigneeName === 'Não atribuído';

    const newActivity: LeadActivity = {
      id: generateUuid(),
      leadId,
      timestamp: new Date().toISOString(),
      type: 'assignment',
      title: isUnassigning ? 'Responsável removido' : 'Responsável alterado',
      text: isUnassigning
        ? `Responsável removido por ${author}.`
        : `Responsável alterado para "${assigneeName}" por ${author}.`,
      authorName: author,
      authorId,
      authorAvatarUrl: authorAvatar,
    };

    setLeads(prev => prev.map(lead => {
      if (lead.id !== leadId) return lead;
      const oldAssignee = lead.assignedTo || 'Sem responsável';
      if (oldAssignee === assigneeName) return lead;

      return {
        ...lead,
        assignedTo: isUnassigning ? undefined : assigneeName,
        sdrName: isUnassigning ? undefined : assigneeName,
        activities: [newActivity, ...lead.activities],
        updatedAt: new Date().toISOString().split('T')[0],
      };
    }));

    if (isSupabaseConfigured) {
      leadService.upsert({
        id: leadId,
        assignedTo: isUnassigning ? undefined : assigneeName,
        sdrName: isUnassigning ? undefined : assigneeName,
      }).catch(err => console.error('❌ Erro ao atribuir lead no Supabase:', err));

      leadService.addActivity(leadId, {
        leadId,
        timestamp: newActivity.timestamp,
        type: 'assignment',
        title: newActivity.title,
        text: newActivity.text,
        authorName: author,
        authorId,
        authorAvatarUrl: authorAvatar,
      }).catch(err => console.error('❌ Erro ao registrar atividade de atribuição no Supabase:', err));
    }
  };

  // ── SDR / Closer Dual Responsibility ────────────────────────────────────────

  const assignLeadSdr = (leadId: string, sdrId: string) => {
    if (!canWriteLead(leadId) || !canAssignLead(leadId, 'sdrId', sdrId)) return;
    const sdr = collaborators.find(c => c.id === sdrId);
    if (!sdr) { toast.error('Não encontrei esse colaborador na lista carregada. Atualize a página e tente de novo.'); return; }
    const prevSdr = (leadsRef.current.find(x => x.id === leadId) as any) || {};
    // avatar atendendo: pergunta o que fazer com ele ao passar o lead
    if (((leadsRef.current.find(x => x.id === leadId) as any)?.sdrId || '') !== sdrId) askAgentPause(leadId, sdr.name);

    const author = currentUser?.name || 'Administrador';
    const authorId = currentUser?.id;
    const authorAvatar = currentUser?.avatarUrl;

    const newActivity: LeadActivity = {
      id: generateUuid(),
      leadId,
      timestamp: new Date().toISOString(),
      type: 'assignment',
      title: 'SDR responsável alterado',
      text: `SDR definido como "${sdr.name}" por ${author}.`,
      authorName: author,
      authorId,
      authorAvatarUrl: authorAvatar,
    };

    setLeads(prev => prev.map(lead => {
      if (lead.id !== leadId) return lead;

      const updatedParticipants = addParticipantToLead(
        lead, sdr.id, sdr.name, sdr.role, sdr.avatarUrl, 'sdr_assigned'
      );

      return {
        ...lead,
        sdrId: sdr.id,
        sdrName: sdr.name,
        assignedTo: sdr.name,
        participants: updatedParticipants,
        activities: [newActivity, ...lead.activities],
        updatedAt: new Date().toISOString().split('T')[0],
      };
    }));

    if (isSupabaseConfigured) {
      // Grava e confere: se não gravou (rede, lead ainda não salvo), tenta de novo uma vez e, se falhar, desfaz na tela e avisa
      const saveSdr = () => leadService.upsert({ id: leadId, sdrId: sdr.id, sdrName: sdr.name, assignedTo: sdr.name }).catch(err => { console.error('❌ Erro ao definir SDR no Supabase:', err); return false; });
      void saveSdr().then(async ok => {
        if (ok) return;
        await new Promise(r => setTimeout(r, 1500));
        if (await saveSdr()) return;
        setLeads(prev => prev.map(l => (l.id === leadId ? { ...l, sdrId: prevSdr.sdrId, sdrName: prevSdr.sdrName, assignedTo: prevSdr.assignedTo } : l)));
        toast.error('Não foi possível salvar o SDR. Nada foi alterado; tente novamente.');
      });

      leadService.addActivity(leadId, {
        leadId,
        timestamp: newActivity.timestamp,
        type: 'assignment',
        title: newActivity.title,
        text: newActivity.text,
        authorName: author,
        authorId,
        authorAvatarUrl: authorAvatar,
      }).catch(err => console.error('❌ Erro ao registrar atividade de SDR no Supabase:', err));

      leadService.addParticipant(leadId, {
        collaboratorId: sdr.id,
        collaboratorName: sdr.name,
        collaboratorRole: sdr.role,
        collaboratorAvatarUrl: sdr.avatarUrl,
        action: 'Designado como SDR responsável',
        timestamp: newActivity.timestamp,
      }).catch(err => console.error('❌ Erro ao registrar participante SDR no Supabase:', err));
    }
  };

  const assignLeadCloser = (leadId: string, closerId: string) => {
    if (!canWriteLead(leadId) || !canAssignLead(leadId, 'closerId', closerId)) return;
    const closer = collaborators.find(c => c.id === closerId);
    if (!closer) { toast.error('Não encontrei esse colaborador na lista carregada. Atualize a página e tente de novo.'); return; }
    const prevCloser = (leadsRef.current.find(x => x.id === leadId) as any) || {};
    // avatar atendendo: pergunta o que fazer com ele ao passar o lead
    if (((leadsRef.current.find(x => x.id === leadId) as any)?.closerId || '') !== closerId) askAgentPause(leadId, closer.name);

    const author = currentUser?.name || 'Administrador';
    const authorId = currentUser?.id;
    const authorAvatar = currentUser?.avatarUrl;

    const newActivity: LeadActivity = {
      id: generateUuid(),
      leadId,
      timestamp: new Date().toISOString(),
      type: 'assignment',
      title: 'Closer responsável alterado',
      text: `Closer definido como "${closer.name}" por ${author}.`,
      authorName: author,
      authorId,
      authorAvatarUrl: authorAvatar,
    };

    setLeads(prev => prev.map(lead => {
      if (lead.id !== leadId) return lead;

      const updatedParticipants = addParticipantToLead(
        lead, closer.id, closer.name, closer.role, closer.avatarUrl, 'closer_assigned'
      );

      return {
        ...lead,
        closerId: closer.id,
        closerName: closer.name,
        participants: updatedParticipants,
        activities: [newActivity, ...lead.activities],
        updatedAt: new Date().toISOString().split('T')[0],
      };
    }));

    if (isSupabaseConfigured) {
      const saveCloser = () => leadService.upsert({ id: leadId, closerId: closer.id, closerName: closer.name }).catch(err => { console.error('❌ Erro ao definir Closer no Supabase:', err); return false; });
      void saveCloser().then(async ok => {
        if (ok) return;
        await new Promise(r => setTimeout(r, 1500));
        if (await saveCloser()) return;
        setLeads(prev => prev.map(l => (l.id === leadId ? { ...l, closerId: prevCloser.closerId, closerName: prevCloser.closerName } : l)));
        toast.error('Não foi possível salvar o Closer. Nada foi alterado; tente novamente.');
      });

      leadService.addActivity(leadId, {
        leadId,
        timestamp: newActivity.timestamp,
        type: 'assignment',
        title: newActivity.title,
        text: newActivity.text,
        authorName: author,
        authorId,
        authorAvatarUrl: authorAvatar,
      }).catch(err => console.error('❌ Erro ao registrar atividade de Closer no Supabase:', err));

      leadService.addParticipant(leadId, {
        collaboratorId: closer.id,
        collaboratorName: closer.name,
        collaboratorRole: closer.role,
        collaboratorAvatarUrl: closer.avatarUrl,
        action: 'Designado como Closer responsável',
        timestamp: newActivity.timestamp,
      }).catch(err => console.error('❌ Erro ao registrar participante Closer no Supabase:', err));
    }
  };

  const removeLeadCloser = (leadId: string) => {
    if (!canWriteLead(leadId) || !canAssignLead(leadId, 'closerId', null)) return;
    const author = currentUser?.name || 'Administrador';
    const authorId = currentUser?.id;
    const authorAvatar = currentUser?.avatarUrl;

    const newActivity: LeadActivity = {
      id: generateUuid(),
      leadId,
      timestamp: new Date().toISOString(),
      type: 'assignment',
      title: 'Closer removido',
      text: `Closer removido por ${author}.`,
      authorName: author,
      authorId,
      authorAvatarUrl: authorAvatar,
    };

    setLeads(prev => prev.map(lead => {
      if (lead.id !== leadId) return lead;
      return {
        ...lead,
        closerId: undefined,
        closerName: undefined,
        activities: [newActivity, ...lead.activities],
        updatedAt: new Date().toISOString().split('T')[0],
      };
    }));

    if (isSupabaseConfigured) {
      leadService.upsert({
        id: leadId,
        closerId: null as any,
        closerName: null as any,
      }).catch(err => console.error('❌ Erro ao remover Closer no Supabase:', err));

      leadService.addActivity(leadId, {
        leadId,
        timestamp: newActivity.timestamp,
        type: 'assignment',
        title: newActivity.title,
        text: newActivity.text,
        authorName: author,
        authorId,
        authorAvatarUrl: authorAvatar,
      }).catch(err => console.error('❌ Erro ao registrar remoção de Closer:', err));
    }
  };

  const removeLeadSdr = (leadId: string) => {
    if (!canWriteLead(leadId) || !canAssignLead(leadId, 'sdrId', null)) return;
    const author = currentUser?.name || 'Administrador';
    const authorId = currentUser?.id;
    const authorAvatar = currentUser?.avatarUrl;

    const newActivity: LeadActivity = {
      id: generateUuid(),
      leadId,
      timestamp: new Date().toISOString(),
      type: 'assignment',
      title: 'SDR removido',
      text: `SDR removido por ${author}.`,
      authorName: author,
      authorId,
      authorAvatarUrl: authorAvatar,
    };

    setLeads(prev => prev.map(lead => {
      if (lead.id !== leadId) return lead;
      return {
        ...lead,
        sdrId: undefined,
        sdrName: undefined,
        assignedTo: undefined,
        activities: [newActivity, ...lead.activities],
        updatedAt: new Date().toISOString().split('T')[0],
      };
    }));

    if (isSupabaseConfigured) {
      leadService.update(leadId, {
        sdrId: null as any,
        sdrName: null as any,
        assignedTo: null as any,
      }).catch(err => console.error('❌ Erro ao remover SDR no Supabase:', err));

      leadService.addActivity(leadId, {
        leadId,
        timestamp: newActivity.timestamp,
        type: 'assignment',
        title: newActivity.title,
        text: newActivity.text,
        authorName: author,
        authorId,
        authorAvatarUrl: authorAvatar,
      }).catch(err => console.error('❌ Erro ao registrar remoção de SDR:', err));
    }
  };

  const updateLeadData = (leadId: string, data: Partial<Lead>) => {
    if (!canWriteLead(leadId, true)) return;
    const author = currentUser?.name || 'Administrador';
    const authorId = currentUser?.id;
    const authorAvatar = currentUser?.avatarUrl;

    const targetLead = leads.find(l => l.id === leadId);
    const newAuditActivities: LeadActivity[] = [];

    if (targetLead) {
      // 1. Tipo do Evento
      if (data.eventType && data.eventType !== targetLead.eventType) {
        newAuditActivities.push({
          id: generateUuid(),
          leadId,
          timestamp: new Date().toISOString(),
          type: 'note',
          title: 'Tipo de Evento Alterado',
          text: `Alterou o tipo do evento de "${targetLead.eventType || 'Não definido'}" para "${data.eventType}".`,
          authorName: author,
          authorId,
          authorAvatarUrl: authorAvatar,
        });
      }

      // 2. Urgência / Temperatura
      if (data.temperature && data.temperature !== targetLead.temperature) {
        const tempLabels: Record<string, string> = {
          hot: 'Quente (Alta Probabilidade)',
          warm: 'Morno (Em Negociação)',
          cold: 'Frio (Inicial)',
        };
        newAuditActivities.push({
          id: generateUuid(),
          leadId,
          timestamp: new Date().toISOString(),
          type: 'note',
          title: 'Urgência Alterada',
          text: `Alterou a urgência para "${tempLabels[data.temperature] || data.temperature}".`,
          authorName: author,
          authorId,
          authorAvatarUrl: authorAvatar,
        });
      }

      // 3. Valor de Venda / Contrato
      if (data.dealValue !== undefined && data.dealValue !== targetLead.dealValue) {
        const fmt = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' });
        newAuditActivities.push({
          id: generateUuid(),
          leadId,
          timestamp: new Date().toISOString(),
          type: 'note',
          title: 'Valor de Venda Atualizado',
          text: `Alterou o valor de venda para ${fmt.format(data.dealValue)} (anterior: ${targetLead.dealValue ? fmt.format(targetLead.dealValue) : 'R$ 0,00'}).`,
          authorName: author,
          authorId,
          authorAvatarUrl: authorAvatar,
        });
      }

      // 4. Valor de Entrada
      if (data.downPayment !== undefined && data.downPayment !== targetLead.downPayment) {
        const fmt = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' });
        newAuditActivities.push({
          id: generateUuid(),
          leadId,
          timestamp: new Date().toISOString(),
          type: 'note',
          title: 'Valor de Entrada Atualizado',
          text: `Alterou o valor de entrada para ${fmt.format(data.downPayment)} (anterior: ${targetLead.downPayment ? fmt.format(targetLead.downPayment) : 'R$ 0,00'}).`,
          authorName: author,
          authorId,
          authorAvatarUrl: authorAvatar,
        });
      }

      // 5. Data da Festa / Evento
      const newPartyDate = data.partyDate || data.eventDate;
      const oldPartyDate = targetLead.partyDate || targetLead.eventDate;
      if (newPartyDate && newPartyDate !== oldPartyDate) {
        newAuditActivities.push({
          id: generateUuid(),
          leadId,
          timestamp: new Date().toISOString(),
          type: 'note',
          title: 'Data do Evento Alterada',
          text: `Alterou a data do evento para ${new Date(newPartyDate + 'T12:00:00').toLocaleDateString('pt-BR')} (anterior: ${oldPartyDate ? new Date(oldPartyDate + 'T12:00:00').toLocaleDateString('pt-BR') : 'Não definida'}).`,
          authorName: author,
          authorId,
          authorAvatarUrl: authorAvatar,
        });
      }
    }

    setLeads(prev => {
      const updated = prev.map(lead => {
        if (lead.id !== leadId) return lead;
        let currentActivities: LeadActivity[];
        if (data.activities) {
          // Garante que atividades recém-adicionadas (últimos 120s) não sejam perdidas se data.activities vier de uma closure desatualizada
          // Também preserva o histórico mais antigo que a janela recebida (snapshot parcial não pode apagar mensagens antigas já carregadas).
          const incomingIds = new Set(data.activities.map(a => a.id));
          const twoMinutesAgo = Date.now() - 120000;
          const oldestIncoming = data.activities.reduce(
            (min, a) => Math.min(min, new Date(a.timestamp || 0).getTime() || Infinity),
            Infinity
          );
          const preservedRecent = (lead.activities || []).filter(a => {
            if (incomingIds.has(a.id)) return false;
            const actTime = new Date(a.timestamp || 0).getTime();
            return actTime >= twoMinutesAgo || actTime < oldestIncoming;
          });
          currentActivities = preservedRecent.length > 0
            ? [...data.activities, ...preservedRecent].sort((a, b) => new Date(a.timestamp || 0).getTime() - new Date(b.timestamp || 0).getTime())
            : data.activities;
        } else {
          currentActivities = lead.activities || [];
        }

        const finalActivities = newAuditActivities.length > 0
          ? [...currentActivities, ...newAuditActivities]
          : currentActivities;

        return {
          ...lead,
          ...data,
          activities: finalActivities,
          updatedAt: new Date().toISOString().split('T')[0],
        };
      });
      // Atualiza o ref imediatamente para o SSE listener ter acesso síncrono
      leadsRef.current = updated;
      return updated;
    });

    setClients(prev => {
      let clientFound = false;
      const updated = prev.map(client => {
        if (client.id !== leadId) return client;
        clientFound = true;
        let currentActivities = (client as any).activities || [];
        if (data.activities) {
          const incomingIds = new Set(data.activities.map(a => a.id));
          const twoMinutesAgo = Date.now() - 120000;
          const preservedRecent = currentActivities.filter((a: any) => {
            if (incomingIds.has(a.id)) return false;
            const actTime = new Date(a.timestamp || 0).getTime();
            return actTime >= twoMinutesAgo;
          });
          currentActivities = preservedRecent.length > 0
            ? [...data.activities, ...preservedRecent].sort((a: any, b: any) => new Date(a.timestamp || 0).getTime() - new Date(b.timestamp || 0).getTime())
            : data.activities;
        }
        return {
          ...client,
          ...data,
          activities: currentActivities,
          updatedAt: new Date().toISOString().split('T')[0],
        };
      });
      if (clientFound) {
        clientsRef.current = updated;
        if (data.activities) persistClientChat(leadId);
      }
      return clientFound ? updated : prev;
    });

    if (isSupabaseConfigured) {
      const mergedPayload: Partial<Lead> = {
        ...data,
        customFieldValues: {
          ...(targetLead?.customFieldValues || {}),
          ...(targetLead?.hasCreditCard !== undefined ? { hasCreditCard: targetLead.hasCreditCard } : {}),
          ...(targetLead?.profession !== undefined ? { profession: targetLead.profession } : {}),
          ...(targetLead?.contacts !== undefined ? { contacts: targetLead.contacts } : {}),
          ...(targetLead?.decisionMakers !== undefined ? { decisionMakers: targetLead.decisionMakers } : {}),
          ...(targetLead?.desiredPeriod !== undefined ? { desiredPeriod: targetLead.desiredPeriod } : {}),
          ...(targetLead?.eventYear !== undefined ? { eventYear: targetLead.eventYear } : {}),
          ...(targetLead?.downPayment !== undefined ? { downPayment: targetLead.downPayment } : {}),
          ...(targetLead?.installments !== undefined ? { installments: targetLead.installments } : {}),
          ...(data.customFieldValues || {}),
          ...(data.hasCreditCard !== undefined ? { hasCreditCard: data.hasCreditCard } : {}),
          ...(data.profession !== undefined ? { profession: data.profession } : {}),
          ...(data.contacts !== undefined ? { contacts: data.contacts } : {}),
          ...(data.decisionMakers !== undefined ? { decisionMakers: data.decisionMakers } : {}),
          ...(data.desiredPeriod !== undefined ? { desiredPeriod: data.desiredPeriod } : {}),
          ...(data.eventYear !== undefined ? { eventYear: data.eventYear } : {}),
          ...(data.downPayment !== undefined ? { downPayment: data.downPayment } : {}),
          ...(data.installments !== undefined ? { installments: data.installments } : {}),
        }
      };

      // card que é só de cliente (sem lead) é gravado pelo updateClient
      void leadService.update(leadId, mergedPayload).then(ok => {
        if (!ok && targetLead) toast.error('A alteração não foi salva no banco. Recarregue a página e tente de novo.', { id: 'ficha-save' });
      });
      if (newAuditActivities.length > 0) {
        newAuditActivities.forEach(act => {
          leadService.addActivity(leadId, act).catch(err => console.error('Erro ao salvar auditoria de lead no Supabase:', err));
        });
      }
    }
  };

  updateLeadDataRef.current = updateLeadData;

  const updateLeadActivity = (leadId: string, activityId: string, updates: Partial<LeadActivity>) => {
    setLeads(prev => {
      const updated = prev.map(lead => {
        if (lead.id !== leadId) return lead;
        const currentActivities = lead.activities || [];
        const updatedActs = currentActivities.map(a => a.id === activityId ? { ...a, ...updates } : a);
        return {
          ...lead,
          activities: updatedActs,
        };
      });
      leadsRef.current = updated;
      return updated;
    });

    setClients(prev => {
      let clientFound = false;
      const updated = prev.map(client => {
        if (client.id !== leadId) return client;
        clientFound = true;
        const currentActivities = (client as any).activities || [];
        const updatedActs = currentActivities.map((a: any) => a.id === activityId ? { ...a, ...updates } : a);
        return {
          ...client,
          activities: updatedActs,
        };
      });
      if (clientFound) {
        clientsRef.current = updated;
        persistClientChat(leadId);
      }
      return clientFound ? updated : prev;
    });

    if (isSupabaseConfigured) {
      leadService.updateActivity(activityId, updates).catch(err => {
        console.warn('Erro ao atualizar atividade no Supabase:', err);
      });
    }
  };

  // ── Lead Tasks ──────────────────────────────────────────────────────────────

  const addLeadTask = (leadId: string, task: Omit<LeadTask, 'id' | 'leadId' | 'createdAt' | 'status'>): string => {
    if (!canWriteLead(leadId)) return '';
    const taskId = `task_${Date.now()}_${Math.random().toString(36).substr(2, 6)}`;
    const now = new Date();
    const dueDateTime = new Date(`${task.dueDate}T${task.dueTime || '23:59'}`);
    const isOverdue = dueDateTime < now;

    const newTask: LeadTask = {
      ...task,
      id: taskId,
      leadId,
      status: isOverdue ? 'overdue' : 'pending',
      createdAt: now.toISOString(),
      createdByName: currentUser?.name || 'Administrador',
    };

    const author = currentUser?.name || 'Administrador';
    const authorId = currentUser?.id;
    const authorAvatar = currentUser?.avatarUrl;

    setLeads(prev => prev.map(lead => {
      if (lead.id !== leadId) return lead;

      const newActivity: LeadActivity = {
        id: `act_${Date.now()}`,
        leadId,
        timestamp: now.toISOString(),
        type: 'task_created',
        title: `Tarefa criada: ${task.description}`,
        text: `Para: ${task.assignedToName}. Prazo: ${task.dueDate}${task.dueTime ? ' às ' + task.dueTime : ''}.`,
        authorName: author,
        authorId,
        authorAvatarUrl: authorAvatar,
      };

      return {
        ...lead,
        tasks: [...(lead.tasks || []), newTask],
        activities: [newActivity, ...lead.activities],
        updatedAt: now.toISOString().split('T')[0],
      };
    }));

    return taskId;
  };

  const updateLeadTask = (leadId: string, taskId: string, updates: Partial<LeadTask>) => {
    if (!canWriteLead(leadId)) return;
    setLeads(prev => prev.map(lead => {
      if (lead.id !== leadId) return lead;
      return {
        ...lead,
        tasks: (lead.tasks || []).map(t => t.id === taskId ? { ...t, ...updates } : t),
        updatedAt: new Date().toISOString().split('T')[0],
      };
    }));
  };

  const completeLeadTask = (leadId: string, taskId: string) => {
    if (!canWriteLead(leadId)) return;
    const now = new Date().toISOString();
    const author = currentUser?.name || 'Administrador';
    const authorId = currentUser?.id;
    const authorAvatar = currentUser?.avatarUrl;

    setLeads(prev => prev.map(lead => {
      if (lead.id !== leadId) return lead;

      const task = (lead.tasks || []).find(t => t.id === taskId);
      const newActivity: LeadActivity = {
        id: `act_${Date.now()}`,
        leadId,
        timestamp: now,
        type: 'task_completed',
        title: `Tarefa concluída: ${task?.description || ''}`,
        authorName: author,
        authorId,
        authorAvatarUrl: authorAvatar,
      };

      return {
        ...lead,
        tasks: (lead.tasks || []).map(t => t.id === taskId ? { ...t, status: 'completed', completedAt: now } : t),
        activities: [newActivity, ...lead.activities],
        updatedAt: now.split('T')[0],
      };
    }));
  };

  const deleteLeadTask = (leadId: string, taskId: string) => {
    if (!canWriteLead(leadId)) return;
    setLeads(prev => {
      const updated = prev.map(lead => {
        if (lead.id !== leadId) return lead;
        return {
          ...lead,
          tasks: (lead.tasks || []).filter(t => t.id !== taskId),
          updatedAt: new Date().toISOString().split('T')[0],
        };
      });
      persistLeadsSoon(updated);
      return updated;
    });
    // Also remove from general tasks
    setTasks(prev => {
      const updated = prev.filter(t => t.id !== taskId);
      safeLocalStorageSet(STORAGE_KEY_TASKS, JSON.stringify(updated));
      return updated;
    });
  };

  const addLeadActivity = (leadId: string, activity: Omit<LeadActivity, 'id' | 'timestamp' | 'leadId'>) => {
    const author = activity.authorName || currentUser?.name || 'Administrador';
    const authorId = activity.authorId || currentUser?.id;
    const authorAvatar = activity.authorAvatarUrl || currentUser?.avatarUrl;
    const now = new Date().toISOString();

    const newAct: LeadActivity = {
      id: generateUuid(),
      leadId,
      timestamp: now,
      type: activity.type,
      title: activity.title,
      text: activity.text,
      authorName: author,
      authorId,
      authorAvatarUrl: authorAvatar,
    };

    setLeads(prev => {
      const updated = prev.map(lead => {
        if (lead.id !== leadId) return lead;
        return {
          ...lead,
          activities: [newAct, ...(lead.activities || [])],
          updatedAt: now.split('T')[0],
        };
      });
      persistLeadsSoon(updated);
      return updated;
    });

    if (isSupabaseConfigured) {
      leadService.addActivity(leadId, newAct).catch(err => console.error('Erro ao adicionar atividade:', err));
    }
  };

  // ── Benefits & VIP Catalogs CRUD ─────────────────────────────────────────────

  const addBenefitCatalogItem = (data: Omit<BenefitCatalogItem, 'id' | 'createdAt'>): string => {
    const id = generateUuid();
    const effectiveVenueId = data.venueId || (activeVenueId && activeVenueId !== 'all' ? activeVenueId : (scopedVenues[0]?.id || undefined));
    const newItem: BenefitCatalogItem = { ...data, id, venueId: effectiveVenueId, createdAt: new Date().toISOString().split('T')[0] };
    setBenefitsCatalog(prev => {
      const updated = [newItem, ...prev];
      safeLocalStorageSet(STORAGE_KEY_BENEFITS, JSON.stringify(updated));
      return updated;
    });
    catalogService.upsertBenefit(newItem);
    return id;
  };

  const updateBenefitCatalogItem = (id: string, data: Partial<BenefitCatalogItem>) => {
    let updatedItem: BenefitCatalogItem | undefined;
    setBenefitsCatalog(prev => {
      const updated = prev.map(b => {
        if (b.id === id) {
          updatedItem = { ...b, ...data };
          return updatedItem;
        }
        return b;
      });
      safeLocalStorageSet(STORAGE_KEY_BENEFITS, JSON.stringify(updated));
      return updated;
    });
    if (updatedItem) {
      catalogService.upsertBenefit(updatedItem);
    }
  };

  const deleteBenefitCatalogItem = (id: string) => {
    setBenefitsCatalog(prev => {
      const updated = prev.filter(b => b.id !== id);
      safeLocalStorageSet(STORAGE_KEY_BENEFITS, JSON.stringify(updated));
      return updated;
    });
    catalogService.deleteBenefit(id);
  };

  const addVipCatalogItem = (data: Omit<VipRewardCatalogItem, 'id' | 'createdAt'>): string => {
    const id = generateUuid();
    const effectiveVenueId = data.venueId || (activeVenueId && activeVenueId !== 'all' ? activeVenueId : (scopedVenues[0]?.id || undefined));
    const newItem: VipRewardCatalogItem = { ...data, id, venueId: effectiveVenueId, createdAt: new Date().toISOString().split('T')[0] };
    setVipCatalog(prev => {
      const updated = [newItem, ...prev];
      safeLocalStorageSet(STORAGE_KEY_VIP_CATALOG, JSON.stringify(updated));
      return updated;
    });
    catalogService.upsertVipReward(newItem);
    return id;
  };

  const updateVipCatalogItem = (id: string, data: Partial<VipRewardCatalogItem>) => {
    let updatedItem: VipRewardCatalogItem | undefined;
    setVipCatalog(prev => {
      const updated = prev.map(v => {
        if (v.id === id) {
          updatedItem = { ...v, ...data };
          return updatedItem;
        }
        return v;
      });
      safeLocalStorageSet(STORAGE_KEY_VIP_CATALOG, JSON.stringify(updated));
      return updated;
    });
    if (updatedItem) {
      catalogService.upsertVipReward(updatedItem);
    }
  };

  const deleteVipCatalogItem = (id: string) => {
    setVipCatalog(prev => {
      const updated = prev.filter(v => v.id !== id);
      safeLocalStorageSet(STORAGE_KEY_VIP_CATALOG, JSON.stringify(updated));
      return updated;
    });
    catalogService.deleteVipReward(id);
  };

  // ── Templates CRUD ───────────────────────────────────────────────────────────

  const addTemplate = (data: Omit<JourneyTemplate, 'id' | 'createdAt'>): string => {
    const id = generateUuid();
    const effectiveVenueId = data.venueId || (activeVenueId && activeVenueId !== 'all' ? activeVenueId : (scopedVenues[0]?.id || undefined));
    const newTemplate: JourneyTemplate = { ...data, id, venueId: effectiveVenueId, createdAt: new Date().toISOString().split('T')[0] };
    setTemplates(prev => {
      const updated = [newTemplate, ...prev];
      safeLocalStorageSet(STORAGE_KEY_TEMPLATES, JSON.stringify(updated));
      return updated;
    });
    journeyTemplateService.upsert(newTemplate);
    return id;
  };

  const updateTemplate = (id: string, data: Partial<JourneyTemplate>) => {
    setTemplates(prev => {
      const updated = prev.map(t => {
        if (t.id === id) {
          const merged = { ...t, ...data };
          journeyTemplateService.upsert(merged);
          return merged;
        }
        return t;
      });
      safeLocalStorageSet(STORAGE_KEY_TEMPLATES, JSON.stringify(updated));
      return updated;
    });
  };

  const deleteTemplate = (id: string) => {
    setTemplates(prev => {
      const updated = prev.filter(t => t.id !== id);
      safeLocalStorageSet(STORAGE_KEY_TEMPLATES, JSON.stringify(updated));
      return updated;
    });
    journeyTemplateService.delete(id);
  };

  const applyTemplateToDebutante = (debutanteId: string, templateId: string) => {
    const template = templates.find(t => t.id === templateId);
    if (!template) return;
    updateDebutanteAccount(debutanteId, {
      journeyTemplateId: template.id,
      milestones: template.milestones,
      vipRewards: template.vipRewards,
      hasJourneyEnabled: true,
      isJourneyPending: false,
    });
  };

  // ── Quick Messages CRUD (Mensagens Rápidas com '/') ─────────────────────────

  const quickRefreshedAtRef = useRef(0);
  const refreshQuickMessages = async (): Promise<void> => {
    if (Date.now() - quickRefreshedAtRef.current < 15000) return;
    quickRefreshedAtRef.current = Date.now();
    const fresh = await quickMessageService.getAll();
    if (fresh.length > 0) setQuickMessages(fresh);
  };

  const addQuickMessage = async (data: Omit<QuickMessage, 'id' | 'createdAt' | 'updatedAt'>): Promise<string> => {
    const id = generateUuid();
    const effectiveMasterId = scopedMasterId || undefined;
    const cleanKeyword = data.keyword.trim().toLowerCase().replace(/^\//, '').replace(/\s+/g, '');
    const newMsg: QuickMessage = {
      ...data,
      id,
      masterId: effectiveMasterId,
      keyword: cleanKeyword,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };
    setQuickMessages(prev => {
      const updated = [newMsg, ...prev];
      safeLocalStorageSet(STORAGE_KEY_QUICK_MESSAGES, JSON.stringify(updated));
      return updated;
    });
    await quickMessageService.upsert(newMsg);
    return id;
  };

  const updateQuickMessage = async (id: string, data: Partial<QuickMessage>): Promise<void> => {
    let toSave: QuickMessage | null = null;
    setQuickMessages(prev => {
      const updated = prev.map(qm => {
        if (qm.id === id) {
          const merged = {
            ...qm,
            ...data,
            keyword: data.keyword ? data.keyword.trim().toLowerCase().replace(/^\//, '').replace(/\s+/g, '') : qm.keyword,
            updatedAt: new Date().toISOString(),
          };
          toSave = merged;
          return merged;
        }
        return qm;
      });
      safeLocalStorageSet(STORAGE_KEY_QUICK_MESSAGES, JSON.stringify(updated));
      return updated;
    });
    if (toSave) {
      await quickMessageService.upsert(toSave);
    }
  };

  const deleteQuickMessage = async (id: string): Promise<void> => {
    setQuickMessages(prev => {
      const updated = prev.filter(qm => qm.id !== id);
      safeLocalStorageSet(STORAGE_KEY_QUICK_MESSAGES, JSON.stringify(updated));
      return updated;
    });
    await quickMessageService.delete(id);
  };

  const toggleQuickMessageActive = async (id: string, active: boolean): Promise<void> => {
    await updateQuickMessage(id, { isActive: active });
  };

  // ── Appointments Methods ─────────────────────────────────────────────────────

  const addAppointmentForDebutante = async (debutanteId: string, appData: Omit<Appointment, 'id'>) => {
    const tempId = `app_${Date.now()}`;
    const newApp: Appointment = { ...appData, id: tempId };

    // Atualização otimista local
    setDebutantes(prev => {
      const updated = prev.map(d => {
        if (d.id === debutanteId || d.slug === debutanteId) return { ...d, appointments: [...d.appointments, newApp] };
        return d;
      });
      safeLocalStorageSet(STORAGE_KEY_DEBUTANTES, JSON.stringify(updated));
      return updated;
    });

    // Persistência real no banco Supabase
    try {
      const targetDeb = debutantes.find(d => d.id === debutanteId || d.slug === debutanteId);
      const targetDebutanteId = targetDeb?.id || debutanteId;
      const targetVenueId = targetDeb?.venueId;

      const created = await appointmentService.create({
        debutanteId: targetDebutanteId,
        venueId: targetVenueId,
        appointment: appData,
      });

      if (created) {
        setDebutantes(prev => {
          const updated = prev.map(d => {
            if (d.id === targetDebutanteId || d.slug === debutanteId) {
              return {
                ...d,
                appointments: d.appointments.map(a => a.id === tempId ? created : a)
              };
            }
            return d;
          });
          safeLocalStorageSet(STORAGE_KEY_DEBUTANTES, JSON.stringify(updated));
          return updated;
        });
      }
    } catch (err) {
      console.error('Falha ao persistir agendamento no Supabase:', err);
    }
  };

  const updateAppointmentForDebutante = async (debutanteId: string, appId: string, appData: Partial<Appointment>) => {
    // Atualização otimista local
    setDebutantes(prev => {
      const updated = prev.map(d => {
        if (d.id === debutanteId || d.slug === debutanteId) {
          return { ...d, appointments: d.appointments.map(a => a.id === appId ? { ...a, ...appData } : a) };
        }
        return d;
      });
      safeLocalStorageSet(STORAGE_KEY_DEBUTANTES, JSON.stringify(updated));
      return updated;
    });

    // Persistência real no banco Supabase
    try {
      if (!appId.startsWith('app_')) {
        await appointmentService.update(appId, appData);
      }
    } catch (err) {
      console.error('Falha ao atualizar agendamento no Supabase:', err);
    }
  };

  const deleteAppointmentForDebutante = async (debutanteId: string, appId: string) => {
    // Atualização otimista local
    setDebutantes(prev => {
      const updated = prev.map(d => {
        if (d.id === debutanteId || d.slug === debutanteId) return { ...d, appointments: d.appointments.filter(a => a.id !== appId) };
        return d;
      });
      safeLocalStorageSet(STORAGE_KEY_DEBUTANTES, JSON.stringify(updated));
      return updated;
    });

    // Persistência real no banco Supabase
    try {
      if (!appId.startsWith('app_')) {
        await appointmentService.delete(appId);
      }
    } catch (err) {
      console.error('Falha ao deletar agendamento no Supabase:', err);
    }
  };

  const addAppointment = async (appData: Omit<Appointment, 'id'>): Promise<Appointment | null> => {
    const tempId = `app_${Date.now()}`;
    const newApp: Appointment = { ...appData, id: tempId };

    setAppointments(prev => {
      const next = [...prev, newApp];
      safeLocalStorageSet(STORAGE_KEY_APPOINTMENTS, JSON.stringify(next));
      return next;
    });

    try {
      const created = await appointmentService.create({
        debutanteId: appData.debutanteId,
        leadId: appData.leadId,
        venueId: appData.venueId,
        appointment: appData,
      });

      if (created) {
        setAppointments(prev => {
          const next = prev.map(a => a.id === tempId ? created : a);
          safeLocalStorageSet(STORAGE_KEY_APPOINTMENTS, JSON.stringify(next));
          return next;
        });
        return created;
      }
      return newApp;
    } catch (err) {
      console.error('Falha ao persistir agendamento no Supabase:', err);
      return newApp;
    }
  };

  const updateAppointment = async (appId: string, appData: Partial<Appointment>): Promise<boolean> => {
    if (appData.status === 'completed' || (appData.status as string) === 'no_show') {
      const cur = appointments.find(a => a.id === appId);
      if (cur && isPresenceTooEarly(appData.date || cur.date, appData.time || cur.time)) { toast.error(PRESENCE_TOO_EARLY_MESSAGE); return false; }
    }
    setAppointments(prev => {
      const next = prev.map(a => a.id === appId ? { ...a, ...appData } : a);
      safeLocalStorageSet(STORAGE_KEY_APPOINTMENTS, JSON.stringify(next));
      return next;
    });

    try {
      if (!appId.startsWith('app_')) {
        return await appointmentService.update(appId, appData);
      }
      return true;
    } catch (err) {
      console.error('Falha ao atualizar agendamento no Supabase:', err);
      return false;
    }
  };

  const deleteAppointment = async (appId: string): Promise<boolean> => {
    setAppointments(prev => {
      const next = prev.filter(a => a.id !== appId);
      safeLocalStorageSet(STORAGE_KEY_APPOINTMENTS, JSON.stringify(next));
      return next;
    });

    try {
      if (!appId.startsWith('app_')) {
        return await appointmentService.delete(appId);
      }
      return true;
    } catch (err) {
      console.error('Falha ao deletar agendamento no Supabase:', err);
      return false;
    }
  };

  const refreshAppointments = async (): Promise<Appointment[]> => {
    try {
      const fresh = await appointmentService.getAll();
      if (Array.isArray(fresh)) {
        setAppointments(fresh);
        safeLocalStorageSet(STORAGE_KEY_APPOINTMENTS, JSON.stringify(fresh));
        return fresh;
      }
    } catch (err) {
      console.error('Falha ao sincronizar appointments em tempo real:', err);
    }
    return appointments;
  };

  const typesForVenue = (venueId?: string | null): AppointmentTypeDef[] => {
    const own = appointmentTypes.filter(t => t.venueId === venueId && t.isActive).sort((a, b) => a.sort - b.sort);
    // o "Agendamento" do sistema vale em todo negócio e não se apaga
    const standard: AppointmentTypeDef = { id: 'factory_padrao', masterId: '', venueId: venueId || '', key: STANDARD_TYPE_KEY, label: 'Agendamento', color: '#CA8A04', area: 'comercial', participantMode: 'closer', rule: null, sort: -1, isActive: true };
    if (own.length > 0 || appointmentTypes.some(t => t.venueId === venueId)) return [standard, ...own];
    return [standard, ...FACTORY_TYPES.map((t, i) => ({ id: `factory_${t.key}`, masterId: '', venueId: venueId || '', key: t.key, label: t.label, color: t.color, area: 'comercial' as const, participantMode: 'closer' as const, rule: null, sort: i, isActive: true }))] as AppointmentTypeDef[];
  };
  const appointmentTypeLabel = (key: string, venueId?: string | null): string => isStandardKey(key) ? standardLabel(key) :
    (venueId ? appointmentTypes.find(t => t.venueId === venueId && t.key === key) : undefined)?.label
    || appointmentTypes.find(t => t.key === key)?.label
    || FACTORY_TYPES.find(t => t.key === key)?.label || key;
  const reloadAppointmentTypes = async () => {
    const [types, cfgs] = await Promise.all([appointmentTypeService.list(), agendaAvailabilityService.getAll()]);
    setAppointmentTypes(types);
    if (cfgs.length > 0) setVenueAgendaConfigs(cfgs);
  };
  const createAppointmentType = async (venueId: string, label: string, opts?: { color?: string; area?: 'comercial' | 'pos_venda'; participantMode?: 'closer' | 'team' }) => {
    const created = await appointmentTypeService.create(venueId, label, { ...opts, rule: { ...DEFAULT_VISITS_RULE, mode: 'recurring' } });
    if (created) await reloadAppointmentTypes();
    return created;
  };
  const updateAppointmentType = async (id: string, patch: Partial<Pick<AppointmentTypeDef, 'label' | 'color' | 'area' | 'participantMode' | 'isActive' | 'cover' | 'settings'>>) => {
    const ok = await appointmentTypeService.update(id, patch);
    if (ok) await reloadAppointmentTypes();
    return ok;
  };

  const updateVenueAgendaConfig = async (config: VenueAgendaConfig): Promise<boolean> => {
    setVenueAgendaConfigs(prev => {
      const idx = prev.findIndex(c => c.venueId === config.venueId);
      let next: VenueAgendaConfig[];
      if (idx >= 0) {
        next = [...prev];
        next[idx] = config;
      } else {
        next = [...prev, config];
      }
      safeLocalStorageSet(STORAGE_KEY_AGENDA_CONFIGS, JSON.stringify(next));
      return next;
    });

    try {
      return await agendaAvailabilityService.saveConfig(config);
    } catch (err) {
      console.error('Falha ao salvar configuração de agenda no Supabase:', err);
      return false;
    }
  };

  // Resolve a fila ordenada de closers elegíveis do split da unidade
  const resolveCloserSplitQueue = (venueId: string, date?: string, time?: string): { config?: VenueAgendaConfig; eligibleQueue: Collaborator[] } => {
    const config = venueAgendaConfigs.find(c => c.venueId === venueId);
    if (!config || config.closerDistributionMode !== 'round_robin') {
      return { config, eligibleQueue: [] };
    }
    const configuredIds = config.closerIds || [];
    if (configuredIds.length === 0) return { config, eligibleQueue: [] };

    const eligibleQueue = availableNow(configuredIds
      .map(id => scopedCollaborators.find(c => c.id === id && c.active !== false))
      .filter((c): c is Collaborator => Boolean(c)), date, time);

    return { config, eligibleQueue };
  };

  // Prévia sem alterar o ponteiro (exibição do próximo closer da lista ordenada)
  const getNextCloserRoundRobinPreview = (venueId: string, date?: string, time?: string): Collaborator | null => {
    const { config, eligibleQueue } = resolveCloserSplitQueue(venueId, date, time);
    if (!config || eligibleQueue.length === 0) return null;
    const idx = typeof config.closerNextIndex === 'number' ? config.closerNextIndex : 0;
    return eligibleQueue[idx % eligibleQueue.length] || null;
  };

  // Consome a vez da lista ordenada e avança o ponteiro atomicamente no banco
  const consumeCloserRoundRobinSlot = async (venueId: string, date?: string, time?: string): Promise<Collaborator | null> => {
    const { config, eligibleQueue } = resolveCloserSplitQueue(venueId, date, time);
    if (!config || eligibleQueue.length === 0) return null;
    const currentIdx = typeof config.closerNextIndex === 'number' ? config.closerNextIndex : 0;
    const assigned = eligibleQueue[currentIdx % eligibleQueue.length] || null;
    const nextIdx = (currentIdx + 1) % eligibleQueue.length;

    const updatedConfig: VenueAgendaConfig = {
      ...config,
      closerNextIndex: nextIdx,
      updatedAt: new Date().toISOString(),
    };
    await updateVenueAgendaConfig(updatedConfig);
    return assigned;
  };

  // Agenda de Eventos da Negócio (Pós-Venda administra, Comercial visualiza; trava data da casa)
  const addVenueEvent = async (
    eventData: Omit<VenueEvent, 'id' | 'masterId' | 'createdAt' | 'updatedAt'>
  ): Promise<VenueEvent | null> => {
    if (!currentUser || !scopedMasterId) return null;
    const targetVenue = scopedVenues.find(v => v.id === eventData.venueId);
    if (!targetVenue) {
      console.warn('[VenueEvents] Bloqueado: negócio fora do escopo do Master atual.');
      return null;
    }

    // Uma festa por dia por unidade (visitas e degustacoes continuam liberadas)
    const dayClash = eventsOnDay(scopedVenueEvents, eventData.venueId, eventData.eventDate)[0];
    if (dayClash && eventData.status !== 'cancelled') {
      throw new Error(`${VENUE_DAY_TAKEN}:${dayClash.title}`);
    }

    const now = new Date().toISOString();
    const linkedClient = eventData.clientId ? scopedClients.find(c => c.id === eventData.clientId) : undefined;
    const newEvent: VenueEvent = {
      ...eventData,
      id: generateUuid(),
      masterId: targetVenue.masterId || scopedMasterId,
      clientName: eventData.clientName || linkedClient?.name || undefined,
      createdById: eventData.createdById || currentUser.id,
      createdByName: eventData.createdByName || currentUser.name,
      blocksVenueDay: eventData.blocksVenueDay !== false,
      status: eventData.status || 'scheduled',
      createdAt: now,
      updatedAt: now,
    };

    setVenueEvents(prev => {
      const next = [newEvent, ...prev];
      safeLocalStorageSet(STORAGE_KEY_VENUE_EVENTS, JSON.stringify(next));
      return next;
    });

    if (linkedClient) {
      const formattedDate = newEvent.eventDate.split('-').reverse().join('/');
      setClients(prev => {
        const updated = prev.map(c => {
          if (c.id !== linkedClient.id) return c;
          const act: ClientActivity = {
            id: generateUuid(),
            type: 'note',
            description: `Evento "${newEvent.title}" registrado na Agenda do Negócio (${targetVenue.name}) para ${formattedDate}${newEvent.blocksVenueDay ? ' [Dia Travado]' : ''}.`,
            createdAt: now,
            createdBy: currentUser.name,
          };
          const mod: Client = {
            ...c,
            activities: [act, ...c.activities],
            updatedAt: now.split('T')[0],
          };
          clientService.upsert(mod);
          return mod;
        });
        safeLocalStorageSet(STORAGE_KEY_CLIENTS, JSON.stringify(updated));
        return updated;
      });
    }

    await venueEventService.upsert(newEvent);
    return newEvent;
  };

  const updateVenueEvent = async (eventId: string, updates: Partial<VenueEvent>): Promise<boolean> => {
    if (!currentUser || !scopedMasterId) return false;
    const existing = scopedVenueEvents.find(ev => ev.id === eventId);
    if (!existing) return false;

    const nextVenueId = updates.venueId || existing.venueId;
    const targetVenue = scopedVenues.find(v => v.id === nextVenueId);
    if (!targetVenue) return false;

    // Mudou unidade/data (ou reativou): nao pode cair em dia com outra festa
    const nextDate = updates.eventDate || existing.eventDate;
    const nextStatus = updates.status || existing.status;
    if (nextStatus !== 'cancelled' && (nextVenueId !== existing.venueId || nextDate !== existing.eventDate || existing.status === 'cancelled')) {
      const dayClash = eventsOnDay(scopedVenueEvents, nextVenueId, nextDate, eventId)[0];
      if (dayClash) throw new Error(`${VENUE_DAY_TAKEN}:${dayClash.title}`);
    }

    const now = new Date().toISOString();
    const nextClientId = updates.clientId !== undefined ? updates.clientId : existing.clientId;
    const linkedClient = nextClientId ? scopedClients.find(c => c.id === nextClientId) : undefined;
    const updatedEvent: VenueEvent = {
      ...existing,
      ...updates,
      id: existing.id,
      masterId: existing.masterId,
      venueId: nextVenueId,
      clientId: nextClientId || undefined,
      clientName: nextClientId ? (updates.clientName || linkedClient?.name || existing.clientName) : undefined,
      updatedAt: now,
    };

    setVenueEvents(prev => {
      const next = prev.map(ev => (ev.id === eventId ? updatedEvent : ev));
      safeLocalStorageSet(STORAGE_KEY_VENUE_EVENTS, JSON.stringify(next));
      return next;
    });

    if (linkedClient && existing.clientId !== linkedClient.id) {
      const formattedDate = updatedEvent.eventDate.split('-').reverse().join('/');
      setClients(prev => {
        const updated = prev.map(c => {
          if (c.id !== linkedClient.id) return c;
          const act: ClientActivity = {
            id: generateUuid(),
            type: 'note',
            description: `Evento "${updatedEvent.title}" vinculado ao cliente na Agenda do Negócio (${targetVenue.name}) para ${formattedDate}.`,
            createdAt: now,
            createdBy: currentUser.name,
          };
          const mod: Client = {
            ...c,
            activities: [act, ...c.activities],
            updatedAt: now.split('T')[0],
          };
          clientService.upsert(mod);
          return mod;
        });
        safeLocalStorageSet(STORAGE_KEY_CLIENTS, JSON.stringify(updated));
        return updated;
      });
    }

    return venueEventService.upsert(updatedEvent);
  };

  const deleteVenueEvent = async (eventId: string): Promise<boolean> => {
    if (!currentUser || !scopedMasterId) return false;
    const existing = scopedVenueEvents.find(ev => ev.id === eventId);
    if (!existing) return false;

    setVenueEvents(prev => {
      const next = prev.filter(ev => ev.id !== eventId);
      safeLocalStorageSet(STORAGE_KEY_VENUE_EVENTS, JSON.stringify(next));
      return next;
    });

    return venueEventService.remove(eventId);
  };

  const scheduleCommercialCommitment = async (
    leadId: string,
    type: string,
    commitmentData: {
      date: string;
      time: string;
      durationMinutes?: number;
      pax: number;
      responsibleCollaboratorId?: string;
      responsibleName?: string;
      notes?: string;
      venueId?: string;
      /** Limite do horário; ausente = agenda livre */
      capacity?: { maxConcurrent: number; maxPax?: number };
    }
  ): Promise<boolean> => {
    const targetLead = leads.find(l => l.id === leadId);
    if (!targetLead) {
      console.error('Lead não encontrado para agendamento:', leadId);
      return false;
    }

    const commitmentId = generateUuid();
    const newCommitment: CommercialCommitment = {
      id: commitmentId,
      type,
      date: commitmentData.date,
      time: commitmentData.time,
      durationMinutes: commitmentData.durationMinutes || (type === 'visit' ? 45 : type === 'tasting' ? 60 : 30),
      pax: Number(commitmentData.pax ?? 2),
      status: 'scheduled',
      responsibleCollaboratorId: commitmentData.responsibleCollaboratorId,
      responsibleName: commitmentData.responsibleName,
      notes: commitmentData.notes,
      venueId: commitmentData.venueId || targetLead.venueId,
      createdAt: new Date().toISOString(),
    };

    const isReschedule = Boolean((commitmentData as any).isReschedule) ||
      Boolean(getCommitment(targetLead, type) && getCommitment(targetLead, type)!.status !== 'completed');
    const author = currentUser?.name || 'Administrador';
    const authorId = currentUser?.id;
    const authorAvatar = currentUser?.avatarUrl;

    const [y, m, d] = commitmentData.date.split('-').map(Number);
    const dateFormatted = new Date(y, m - 1, d).toLocaleDateString('pt-BR');
    const typeLabelCap = type === 'visit' ? 'Visita' : type === 'tasting' ? 'Degustação' : appointmentTypeLabel(type, targetLead.venueId);
    const typeLabel = type === 'visit' ? 'visita' : type === 'tasting' ? 'degustação' : typeLabelCap.toLowerCase();

    let actTitle = `${author} (Agendamento)`;
    let actText = '';

    if (isReschedule) {
      const prevDate = (commitmentData as any).previousDate || getCommitment(targetLead, type)?.date;
      const prevTime = (commitmentData as any).previousTime || getCommitment(targetLead, type)?.time;
      const prevFormatted = prevDate ? new Date(prevDate + 'T12:00:00').toLocaleDateString('pt-BR') : '';
      actTitle = `${author} (Remarcação de ${typeLabelCap})`;
      actText = `A ${typeLabel} marcada para ${prevFormatted || 'a data anterior'}${prevTime ? ` às ${prevTime}` : ''} foi remarcada no sistema e a nova data está prevista para o dia ${dateFormatted} às ${commitmentData.time}, com ${commitmentData.pax || 2} convidados e o anfitrião vai ser o ${commitmentData.responsibleName || 'Responsável'}.${commitmentData.notes ? ` Observações: "${commitmentData.notes}".` : ''}`;
    } else {
      actTitle = `${author} (Agendamento)`;
      actText = `Foi agendado uma ${typeLabel} na data ${dateFormatted}, às ${commitmentData.time}, com ${commitmentData.pax ?? 2} convidados, e o responsável por receber o cliente vai ser o ${commitmentData.responsibleName || 'Responsável'}.${commitmentData.notes ? ` Observações: "${commitmentData.notes}".` : ''}`;
    }

    const scheduleActivity: LeadActivity = {
      id: generateUuid(),
      leadId,
      timestamp: new Date().toISOString(),
      type: 'note',
      title: actTitle,
      text: actText,
      authorName: author,
      authorId,
      authorAvatarUrl: authorAvatar,
    };

    // Localiza debutante vinculada (seja por lead, por cliente de pós-venda ou por telefone)
    const associatedDebutanteId = (targetLead as any).debutanteId ||
      clients.find(c => c.commercialLeadId === targetLead.id)?.debutanteId ||
      debutantes.find(d =>
        (d.phone && targetLead.phone && d.phone.replace(/\D/g, '') === targetLead.phone.replace(/\D/g, '')) ||
        (d.name && targetLead.name && d.name.trim().toLowerCase() === targetLead.name.trim().toLowerCase())
      )?.id;

    // Mesmo dia e horário já marcados (ex.: a pessoa só refaz o agendamento para gerar o comprovante): o compromisso
    // continua o de quem marcou. Atualiza os dados no registro existente, sem criar outro nem novo aviso.
    const hhmm = (t?: string) => (t || '').slice(0, 5);
    const sameSlot = pendingAppointmentsOf(leadId, type).find(a =>
      a.date === commitmentData.date && hhmm(a.time) === hhmm(commitmentData.time) &&
      (a.venueId || targetLead.venueId) === (commitmentData.venueId || targetLead.venueId));
    if (sameSlot) {
      await updateAppointment(sameSlot.id, {
        pax: Number(commitmentData.pax || 2), guestsCount: Number(commitmentData.pax || 2),
        responsibleCollaboratorId: commitmentData.responsibleCollaboratorId, responsibleName: commitmentData.responsibleName,
        notes: commitmentData.notes,
      } as Partial<Appointment>);
    }
    const reusedApp = Boolean(sameSlot);

    // Cria também na tabela central de appointments para visualização no calendário e app da debutante
    const createdApp = sameSlot ? sameSlot : await addAppointment({
      title: `${type === 'visit' ? 'Visita Comercial' : type === 'tasting' ? 'Degustação Gastronômica' : typeLabelCap} • ${targetLead.name}`,
      category: categoryForType(type) as any,
      date: commitmentData.date,
      time: commitmentData.time,
      location: (venues.find(v => v.id === (commitmentData.venueId || targetLead.venueId))?.name) || 'Negócio',
      status: 'scheduled',
      targetType: 'lead',
      leadId: targetLead.id,
      leadName: targetLead.name,
      debutanteId: associatedDebutanteId,
      sdrId: (commitmentData as any).sdrId || targetLead.sdrId || undefined,
      pax: Number(commitmentData.pax ?? 2),
      guestsCount: Number(commitmentData.pax ?? 2),
      venueId: commitmentData.venueId || targetLead.venueId,
      responsibleCollaboratorId: commitmentData.responsibleCollaboratorId,
      responsibleName: commitmentData.responsibleName,
      notes: commitmentData.notes,
    });

    // A agenda grava primeiro: sem vaga garantida no banco, nada muda na ficha
    if (!createdApp || (isSupabaseConfigured && createdApp.id.startsWith('app_'))) {
      if (createdApp) await deleteAppointment(createdApp.id);
      return false;
    }
    if (!reusedApp && commitmentData.capacity && commitmentData.venueId && await appointmentService.isSlotOverbooked(createdApp.id, {
      venueId: commitmentData.venueId, date: commitmentData.date, time: commitmentData.time, type, ...commitmentData.capacity,
    })) {
      await deleteAppointment(createdApp.id);
      return false;
    }

    // Persistência no Lead no Supabase
    try {
      const updatePayload: any = commitmentPatch(targetLead, type, newCommitment);

      // o Agendamento padrão não troca o closer da ficha: quem atende pode ser qualquer pessoa
      if (commitmentData.responsibleCollaboratorId && !isStandardKey(type)) {
        updatePayload.closerId = commitmentData.responsibleCollaboratorId;
        updatePayload.closerName = commitmentData.responsibleName;
      }
      if ((commitmentData as any).sdrId) {
        updatePayload.sdrId = (commitmentData as any).sdrId;
        updatePayload.sdrName = (commitmentData as any).sdrName;
      }

      await leadService.update(leadId, updatePayload as any);

      // Remarcação: o horário anterior deixa de ocupar vaga
      for (const old of pendingAppointmentsOf(leadId, type)) {
        if (old.id !== createdApp.id) await updateAppointment(old.id, { status: 'rescheduled' });
      }

    // Atualização otimista no Lead (atualizando também Closer e SDR se informados)
    setLeads(prev => {
      const next = prev.map(l => {
        if (l.id === leadId) {
          const currentActs = l.activities || [];
          const updatedLead: Lead = {
            ...l,
            ...(commitmentData.responsibleCollaboratorId && !isStandardKey(type) ? {
              closerId: commitmentData.responsibleCollaboratorId,
              closerName: commitmentData.responsibleName,
            } : {}),
            ...((commitmentData as any).sdrId ? {
              sdrId: (commitmentData as any).sdrId,
              sdrName: (commitmentData as any).sdrName,
            } : {}),
            ...commitmentPatch(l, type, newCommitment),
            activities: [...currentActs, scheduleActivity],
          };
          return updatedLead;
        }
        return l;
      });
      persistLeadsSoon(next);
      return next;
    });

    // Se houver debutante vinculada, reflete imediatamente na conta da debutante
    if (associatedDebutanteId && createdApp) {
      setDebutantes(prevDebs => prevDebs.map(deb => {
        if (deb.id === associatedDebutanteId || deb.slug === associatedDebutanteId) {
          const debApps = deb.appointments || [];
          return {
            ...deb,
            appointments: [...debApps.filter(a => a.id !== createdApp.id), createdApp],
          };
        }
        return deb;
      }));
    }

      leadService.addActivity(leadId, scheduleActivity).catch(err => console.error('Erro ao salvar nota de agendamento:', err));

      // O aviso privado ao colaborador responsável (ficha completa) agora é enviado pelo Fiore, disparado pelo agendamento no banco.

      return true;
    } catch (err) {
      console.error('Falha ao persistir compromisso comercial no lead:', err);
      if (!reusedApp) await deleteAppointment(createdApp.id);
      return false;
    }
  };

  const pendingAppointmentsOf = (leadId: string, type: string) =>
    appointments.filter(a => (a as any).leadId === leadId && !['completed', 'cancelled', 'no_show', 'rescheduled'].includes(a.status) && typeKeyOfCategory(a.category, a.title) === type);

  const commitmentTasksOf = (leadId: string, type: string) => {
    const label = type === 'visit' ? /visita/i : type === 'tasting' ? /degusta/i : new RegExp(appointmentTypeLabel(type).replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
    return tasks.filter(t => t.leadId === leadId && t.status !== 'completed' && label.test(t.title || '') &&
      (t.databaseId === 'db_visits_tastings' || (t.databaseId === 'db_follow_ups' && /^Confirma/i.test(t.title || ''))));
  };

  /** Correção de um agendamento (sem registrar remarcação): atualiza ficha, agenda e tarefa. */
  const updateCommercialCommitment = async (
    leadId: string,
    type: string,
    patch: { time: string; pax: number; responsibleCollaboratorId?: string; responsibleName?: string; notes?: string; date?: string; status?: CommercialCommitment['status'] }
  ): Promise<boolean> => {
    const lead = leadsRef.current.find(l => l.id === leadId);
    const current = getCommitment(lead, type);
    if (!lead || !current) return false;
    // data e status (inclusive de realizadas) só pela gestão do comercial
    const adjust = current.status === 'scheduled' || canManageCommercial(currentUser);
    // especialista: só gerente geral e diretoria
    if (!canDeleteAppointment(currentUser)) { patch = { ...patch, responsibleCollaboratorId: current.responsibleCollaboratorId, responsibleName: current.responsibleName }; }
    const newDate = adjust && patch.date ? patch.date : undefined;
    const newStatus = adjust && patch.status && patch.status !== current.status ? patch.status : undefined;
    if (newStatus && (newStatus === 'completed' || (newStatus as string) === 'no_show') && isPresenceTooEarly(newDate || current.date, patch.time || current.time)) { toast.error(PRESENCE_TOO_EARLY_MESSAGE); return false; }
    const { date: _d, status: _s, ...base } = patch;
    const next: CommercialCommitment = { ...current, ...base, ...(newDate ? { date: newDate } : {}), ...(newStatus ? { status: newStatus } : {}) };
    await leadService.update(leadId, commitmentPatch(lead, type, next) as any);
    setLeads(prev => prev.map(l => l.id === leadId ? { ...l, ...commitmentPatch(l, type, next) } : l));
    const targets = adjust
      ? appointments.filter(a => (a as any).leadId === leadId && typeKeyOfCategory(a.category, a.title) === type
          && (a.id === current.appointmentId || a.date === current.date) && a.status !== 'rescheduled')
      : pendingAppointmentsOf(leadId, type);
    for (const a of targets) {
      await updateAppointment(a.id, {
        time: patch.time, pax: patch.pax, notes: patch.notes,
        responsibleCollaboratorId: patch.responsibleCollaboratorId, responsibleName: patch.responsibleName,
        ...(newDate ? { date: newDate } : {}), ...(newStatus ? { status: newStatus } : {}),
      } as Partial<Appointment>);
    }
    commitmentTasksOf(leadId, type).filter(t => t.databaseId === 'db_visits_tastings')
      .forEach(t => updateTask(t.id, { dueTime: patch.time }));
    const label = type === 'visit' ? 'Visita' : type === 'tasting' ? 'Degustação' : appointmentTypeLabel(type, lead?.venueId);
    addLeadActivity(leadId, {
      type: 'note', title: `${currentUser?.name || 'Administrador'} (Edição de ${label})`,
      text: `${label} corrigida: ${current.date ? new Date(current.date + 'T12:00:00').toLocaleDateString('pt-BR') + ' ' : ''}${current.time} com ${current.pax} pessoas passou para ${newDate ? new Date(newDate + 'T12:00:00').toLocaleDateString('pt-BR') + ' ' : ''}${patch.time} com ${patch.pax} pessoas.${newStatus ? ` Status: ${current.status} para ${newStatus}.` : ''} Especialista: ${patch.responsibleName || 'a definir'}.${patch.notes ? ` Observações: "${patch.notes}".` : ''}`,
      authorName: currentUser?.name || 'Administrador', authorId: currentUser?.id,
    });
    return true;
  };

  /** Apaga um agendamento marcado por engano: ficha, agenda e tarefas abertas. */
  const deleteCommercialCommitment = async (leadId: string, type: string): Promise<boolean> => {
    const lead = leadsRef.current.find(l => l.id === leadId);
    const current = getCommitment(lead, type);
    if (!lead || !current) return false;
    // só gerente geral e diretoria excluem; os demais cancelam
    if (!canDeleteAppointment(currentUser)) return false;
    for (const a of pendingAppointmentsOf(leadId, type)) {
      if (!(await deleteAppointment(a.id))) return false;
    }
    await leadService.update(leadId, (type === 'visit' ? { visitCommitment: null } : type === 'tasting' ? { tastingCommitment: null } : commitmentPatch(lead, type, null)) as any);
    setLeads(prev => prev.map(l => l.id === leadId ? { ...l, ...commitmentPatch(l, type, null) } : l));
    commitmentTasksOf(leadId, type).forEach(t => deleteTask(t.id));
    const label = type === 'visit' ? 'Visita' : type === 'tasting' ? 'Degustação' : appointmentTypeLabel(type, lead?.venueId);
    addLeadActivity(leadId, {
      type: 'note', title: `${currentUser?.name || 'Administrador'} (Exclusão de ${label})`,
      text: `${label} de ${new Date(current.date + 'T12:00:00').toLocaleDateString('pt-BR')} às ${current.time} excluída.`,
      authorName: currentUser?.name || 'Administrador', authorId: currentUser?.id,
    });
    return true;
  };

  const completeCommercialCommitment = async (
    leadId: string,
    type: string,
    feedback?: string
  ): Promise<boolean> => {
    const targetLead = leads.find(l => l.id === leadId);
    if (!targetLead) return false;

    const currentCommitment = getCommitment(targetLead, type);
    if (currentCommitment && isPresenceTooEarly(currentCommitment.date, currentCommitment.time)) { toast.error(PRESENCE_TOO_EARLY_MESSAGE); return false; }
    if (!currentCommitment) return false;

    const author = currentUser?.name || 'Administrador';
    const authorId = currentUser?.id;
    const authorAvatar = currentUser?.avatarUrl;

    const completedCommitment: CommercialCommitment = {
      ...currentCommitment,
      status: 'completed',
      completedAt: new Date().toISOString(),
      notes: feedback ? `${currentCommitment.notes || ''} [Conclusão: ${feedback}]`.trim() : currentCommitment.notes,
    };

    const tLabel = type === 'visit' ? 'Visita' : type === 'tasting' ? 'Degustação' : appointmentTypeLabel(type, targetLead.venueId);
    const actTitle = type === 'visit' ? 'Visita Realizada com Sucesso' : type === 'tasting' ? 'Degustação Realizada com Sucesso' : `${tLabel} realizado(a) com sucesso`;
    const actText = `${type === 'visit' ? 'Visita comercial' : type === 'tasting' ? 'Degustação gastronômica' : tLabel} realizada com sucesso no dia ${new Date().toLocaleDateString('pt-BR')}.${feedback ? ` Parecer / Feedback da realização: "${feedback}".` : ''} Registrado por ${author}.`;

    const completeActivity: LeadActivity = {
      id: generateUuid(),
      leadId,
      timestamp: new Date().toISOString(),
      type: 'note',
      title: actTitle,
      text: actText,
      authorName: author,
      authorId,
      authorAvatarUrl: authorAvatar,
    };

    setLeads(prev => {
      const next = prev.map(l => {
        if (l.id === leadId) {
          const currentActs = l.activities || [];
          return { ...l, ...commitmentPatch(l, type, completedCommitment), activities: [...currentActs, completeActivity] };
        }
        return l;
      });
      persistLeadsSoon(next);
      return next;
    });

    // Atualiza a agenda no banco (libera ou fecha a vaga)
    for (const a of pendingAppointmentsOf(leadId, type)) {
      await updateAppointment(a.id, { status: 'completed' });
    }

    try {
      const updatePayload = commitmentPatch(targetLead, type, completedCommitment);
      await leadService.update(leadId, updatePayload as any);
      leadService.addActivity(leadId, completeActivity).catch(err => console.error('Erro ao salvar nota de conclusão:', err));
      return true;
    } catch (err) {
      console.error('Falha ao concluir compromisso no Supabase:', err);
      toast.error('Não foi possível salvar a conclusão. Tente novamente.');
      return false;
    }
  };

  const recordCommitmentResult = async (leadId: string, type: string, result: 'completed' | 'no_show', note?: string): Promise<boolean> => {
    const targetLead = leads.find(l => l.id === leadId);
    const current = targetLead ? getCommitment(targetLead, type) : undefined;
    if (!targetLead || !current) return false;
    if (isPresenceTooEarly(current.date, current.time)) { toast.error(PRESENCE_TOO_EARLY_MESSAGE); return false; }
    const clean = (note || '').trim() || undefined;
    const label = type === 'visit' ? 'Visita' : type === 'tasting' ? 'Degustação' : appointmentTypeLabel(type, targetLead.venueId);
    const appt = pendingAppointmentsOf(leadId, type).find(a => a.date === current.date) || pendingAppointmentsOf(leadId, type)[0];
    if (appt && !appt.id.startsWith('app_')) {
      // pelo banco: confere quem pode, atualiza o agendamento e a ficha e registra no histórico
      const r = await appointmentService.setStatus(appt.id, result, clean);
      if (!r.ok) { toast.error(r.error || 'Não foi possível registrar.'); return false; }
    } else {
      const next: CommercialCommitment = { ...current, status: result, ...(result === 'completed' ? { completedAt: new Date().toISOString() } : {}), notes: clean ? `${current.notes || ''} [${result === 'completed' ? 'Compareceu' : 'Não compareceu'}: ${clean}]`.trim() : current.notes };
      await leadService.update(leadId, commitmentPatch(targetLead, type, next) as any);
      addLeadActivity(leadId, { type: 'note', title: `${currentUser?.name || 'Administrador'} (Presença)`, text: `${label} de ${new Date(current.date + 'T12:00:00').toLocaleDateString('pt-BR')} às ${current.time}: ${result === 'completed' ? 'compareceu' : 'não compareceu'}${clean ? `. ${clean}` : ''}.`, authorName: currentUser?.name || 'Administrador', authorId: currentUser?.id });
    }
    setLeads(prev => {
      const next = prev.map(l => l.id === leadId ? { ...l, ...commitmentPatch(l, type, { ...current, status: result, ...(result === 'completed' ? { completedAt: new Date().toISOString() } : {}) } as CommercialCommitment) } : l);
      leadsRef.current = next;
      persistLeadsSoon(next);
      return next;
    });
    setAppointments(prev => prev.map(a => (a as any).leadId === leadId && pendingAppointmentsOf(leadId, type).some(p => p.id === a.id) ? { ...a, status: result as any } : a));
    return true;
  };

  const cancelCommercialCommitment = async (
    leadId: string,
    type: string,
    reason?: string,
    statusOverride?: 'cancelled' | 'no_show'
  ): Promise<boolean> => {
    const targetLead = leads.find(l => l.id === leadId);
    if (!targetLead) return false;

    const currentCommitment = getCommitment(targetLead, type);
    if (!currentCommitment) return false;

    const finalStatus = statusOverride || 'cancelled';
    const author = currentUser?.name || 'Administrador';
    const authorId = currentUser?.id;
    const authorAvatar = currentUser?.avatarUrl;

    const cancelledCommitment: CommercialCommitment = {
      ...currentCommitment,
      status: finalStatus,
      cancelledAt: new Date().toISOString(),
      notes: reason ? `${currentCommitment.notes || ''} [${finalStatus === 'no_show' ? 'Não Compareceu (No-Show)' : 'Cancelamento'}: ${reason}]`.trim() : currentCommitment.notes,
    };

    const isNoShow = finalStatus === 'no_show';
    const actTitle = isNoShow
      ? `${type === 'visit' ? 'Visita' : type === 'tasting' ? 'Degustação' : appointmentTypeLabel(type, targetLead.venueId)}: Não Compareceu (No-Show)`
      : (type === 'visit' ? 'Visita Comercial Cancelada' : type === 'tasting' ? 'Degustação Gastronômica Cancelada' : `${appointmentTypeLabel(type, targetLead.venueId)} cancelado(a)`);
    const actText = `${isNoShow ? 'Cliente/família não compareceu ao compromisso agendado (No-Show).' : 'Compromisso comercial cancelado.'}${reason ? ` Motivo informado: "${reason}".` : ''} Compromisso de ${(currentCommitment.date || '').split('-').reverse().join('/')} às ${currentCommitment.time}. Registrado por ${author} em ${new Date().toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' })}.`;

    const cancelActivity: LeadActivity = {
      id: generateUuid(),
      leadId,
      timestamp: new Date().toISOString(),
      type: 'note',
      title: actTitle,
      text: actText,
      authorName: author,
      authorId,
      authorAvatarUrl: authorAvatar,
    };

    setLeads(prev => {
      const next = prev.map(l => {
        if (l.id === leadId) {
          const currentActs = l.activities || [];
          return { ...l, ...commitmentPatch(l, type, cancelledCommitment), activities: [...currentActs, cancelActivity] };
        }
        return l;
      });
      persistLeadsSoon(next);
      return next;
    });

    // Atualiza a agenda no banco (libera ou fecha a vaga)
    for (const a of pendingAppointmentsOf(leadId, type)) {
      await updateAppointment(a.id, { status: finalStatus });
    }
    // Cancelado: os lembretes e confirmações em aberto deste compromisso saem das tarefas
    if (finalStatus === 'cancelled') commitmentTasksOf(leadId, type).forEach(t => deleteTask(t.id));

    try {
      const updatePayload = commitmentPatch(targetLead, type, cancelledCommitment);
      await leadService.update(leadId, updatePayload as any);
      void signalCommitmentRecovery(leadId);
      return true;
    } catch (err) {
      console.error('Falha ao atualizar status de cancelamento/no-show no Supabase:', err);
      toast.error('Não foi possível salvar o cancelamento. Tente novamente.');
      return false;
    }
  };


  // ── Query Helpers ────────────────────────────────────────────────────────────

  const getDebutanteBySlug = (slug: string): DebutanteAccount | undefined => {
    if (!slug) return undefined;
    const clean = decodeURIComponent(slug).toLowerCase().trim();

    // 1. Check in-memory debutantes
    const foundInState = debutantes.find(d =>
      (d.slug && d.slug.toLowerCase().trim() === clean) ||
      (d.id && d.id.toLowerCase().trim() === clean)
    );
    if (foundInState) return foundInState;

    // 2. Fallback: check localStorage directly (useful on instant new-tab open)
    try {
      const saved = localStorage.getItem(STORAGE_KEY_DEBUTANTES);
      if (saved) {
        const list: DebutanteAccount[] = JSON.parse(saved);
        const foundInStorage = list.find(d =>
          (d.slug && d.slug.toLowerCase().trim() === clean) ||
          (d.id && d.id.toLowerCase().trim() === clean)
        );
        if (foundInStorage) return foundInStorage;
      }
    } catch (e) {
      console.error('Error in getDebutanteBySlug storage lookup:', e);
    }

    return undefined;
  };

  const getVenueById = (venueId: string): Venue | undefined => {
    return venues.find(v => v.id === venueId);
  };

  const getCollaboratorById = (id: string): Collaborator | undefined => {
    return collaborators.find(c => c.id === id);
  };

  // Returns all leads where the collaborator is SDR, Closer, or appears in participants
  const getLeadsByCollaborator = (collaboratorId: string): Lead[] => {
    return leads.filter(lead =>
      lead.sdrId === collaboratorId ||
      lead.closerId === collaboratorId ||
      (lead.participants || []).some(p => p.collaboratorId === collaboratorId)
    );
  };

  // Returns all tasks assigned to a collaborator, enriched with lead name
  const getTasksByCollaborator = (collaboratorId: string): (LeadTask & { leadName: string; leadId: string })[] => {
    const result: (LeadTask & { leadName: string; leadId: string })[] = [];
    for (const lead of leads) {
      for (const task of (lead.tasks || [])) {
        if (task.assignedToId === collaboratorId) {
          result.push({ ...task, leadName: lead.name, leadId: lead.id });
        }
      }
    }
    return result.sort((a, b) => new Date(a.dueDate).getTime() - new Date(b.dueDate).getTime());
  };

  // ── General & Personal Tasks ───────────────────────────────────────────────

  const addTask = (input: Omit<AdminTask, 'id' | 'createdAt'>): string => {
    // Toda tarefa tem prazo: sem data informada, vale hoje
    const data = { ...input, dueDate: input.dueDate || toLocalDateStr(new Date()) };
    const id = generateUuid();
    const effectiveVenueId = data.venueId || (activeVenueId && activeVenueId !== 'all' ? activeVenueId : (scopedVenues[0]?.id));
    const targetVenue = venues.find(v => v.id === effectiveVenueId);
    const resolvedMasterId = data.masterId || targetVenue?.masterId || (targetVenue as any)?.master_id || scopedMasterId || currentUser?.id;

    const newTask: AdminTask = {
      ...data,
      id,
      venueId: effectiveVenueId,
      masterId: resolvedMasterId,
      createdAt: new Date().toISOString(),
    };
    setTasks(prev => {
      const updated = [newTask, ...prev];
      safeLocalStorageSet(STORAGE_KEY_TASKS, JSON.stringify(updated));
      return updated;
    });

    if (data.leadId) {
      const assignee = collaborators.find(c => (data.assignedToIds || []).includes(c.id));
      const newLeadTask: LeadTask = {
        id,
        leadId: data.leadId,
        description: data.title + (data.description ? ` - ${data.description}` : ''),
        dueDate: data.dueDate || '',
        dueTime: data.dueTime,
        priority: data.priority === 'urgent' ? 'high' : (data.priority as 'low' | 'medium' | 'high' | undefined),
        status: data.status === 'completed' ? 'completed' : 'pending',
        assignedToId: data.assignedToIds?.[0] || 'master',
        assignedToName: assignee?.name || (currentUser && data.assignedToIds?.includes(currentUser.id) ? currentUser.name : data.assignedToIds?.length ? 'Equipe' : 'Sem responsável'),
        assignedToAvatarUrl: assignee?.avatarUrl,
        createdByName: data.createdByName || 'Comercial',
        createdAt: new Date().toISOString(),
      };

      const newActivity = {
        id: `act_${Date.now()}`,
        leadId: data.leadId,
        timestamp: new Date().toISOString(),
        type: 'task_created' as const,
        title: `Tarefa agendada: ${data.title}`,
        text: `Prazo: ${data.dueDate}${data.dueTime ? ' às ' + data.dueTime : ''}. Responsável: ${newLeadTask.assignedToName}.`,
        authorName: data.createdByName || currentUser?.name || 'Administrador',
        authorId: currentUser?.id,
        authorAvatarUrl: currentUser?.avatarUrl,
      };

      setLeads(prev => {
        const updated = prev.map(lead => {
          if (lead.id !== data.leadId) return lead;
          return {
            ...lead,
            tasks: [...(lead.tasks || []).filter(t => t.id !== id), newLeadTask],
            activities: [newActivity, ...(lead.activities || [])],
            updatedAt: new Date().toISOString().split('T')[0],
          };
        });
        persistLeadsSoon(updated);
        return updated;
      });

      leadService.addActivity(data.leadId, newActivity as any).catch(err => {
        console.warn('Erro ao registrar atividade de tarefa no Supabase:', err);
      });
    }

    const effectiveClientId = data.debutanteId || data.customProperties?.clientId;
    if (effectiveClientId) {
      const author = data.createdByName || currentUser?.name || 'Administrador';
      const newClientActivity: ClientActivity = {
        id: generateUuid(),
        clientId: effectiveClientId,
        timestamp: new Date().toISOString(),
        type: 'task_created',
        description: `📋 Tarefa agendada: "${data.title}" (Prazo: ${data.dueDate || 'Sem prazo'}${data.dueTime ? ' às ' + data.dueTime : ''})`,
        createdAt: new Date().toISOString(),
        createdBy: author,
      };

      setClients(prev => {
        let changed = false;
        const updated = prev.map(cli => {
          if (cli.id !== effectiveClientId && cli.debutanteId !== effectiveClientId) return cli;
          changed = true;
          return {
            ...cli,
            activities: [newClientActivity, ...(cli.activities || [])],
            updatedAt: new Date().toISOString().split('T')[0],
          };
        });
        if (changed) {
          safeLocalStorageSet(STORAGE_KEY_CLIENTS, JSON.stringify(updated));
        }
        return updated;
      });
    }

    taskService.upsert(newTask);

    return id;
  };

  const updateTask = (id: string, input: Partial<AdminTask>) => {
    // O prazo pode ser trocado, mas não apagado
    const data = { ...input };
    if (data.dueDate === '') delete data.dueDate;
    // Reaberta, a tarefa deixa de valer como encerrada em lote: a próxima conclusão conta normalmente
    const reopening = Boolean(data.status && data.status !== 'completed');
    let fullTaskToSave: AdminTask | undefined;
    setTasks(prev => {
      const updated = prev.map(t => {
        if (t.id === id) {
          fullTaskToSave = { ...t, ...data };
          if (reopening && fullTaskToSave.customProperties?.closedInBulk) {
            const { closedInBulk: _closed, ...rest } = fullTaskToSave.customProperties;
            fullTaskToSave.customProperties = rest;
          }
          return fullTaskToSave;
        }
        return t;
      });
      safeLocalStorageSet(STORAGE_KEY_TASKS, JSON.stringify(updated));
      return updated;
    });

    if (fullTaskToSave) {
      taskService.upsert(fullTaskToSave);
    } else {
      taskService.upsert({ id, ...data });
    }

    setLeads(prev => {
      let changed = false;
      const updated = prev.map(lead => {
        if (!(lead.tasks || []).some(t => t.id === id)) return lead;
        changed = true;
        return {
          ...lead,
          tasks: (lead.tasks || []).map(t => t.id === id ? {
            ...t,
            ...data,
          } as any : t),
        };
      });
      if (changed) {
        persistLeadsSoon(updated);
        return updated;
      }
      return prev;
    });
  };

  const deleteTask = (id: string) => {
    deletedTaskIdsRef.current.add(id);
    setTasks(prev => {
      const updated = prev.filter(t => t.id !== id);
      safeLocalStorageSet(STORAGE_KEY_TASKS, JSON.stringify(updated));
      return updated;
    });
    // Also remove from any lead.tasks where task.id === id
    setLeads(prev => {
      const updated = prev.map(lead => ({
        ...lead,
        tasks: (lead.tasks || []).filter(t => t.id !== id),
      }));
      persistLeadsSoon(updated);
      return updated;
    });

    taskService.delete(id);
  };

  const toggleTaskStatus = (id: string) => {
    let nextStatus: TaskStatus = 'completed';
    let targetTask: AdminTask | undefined;
    setTasks(prev => {
      const updated = prev.map(t => {
        if (t.id === id) {
          nextStatus = t.status === 'completed' ? 'todo' : 'completed';
          targetTask = {
            ...t,
            status: nextStatus,
            completedAt: nextStatus === 'completed' ? new Date().toISOString() : undefined,
          };
          return targetTask;
        }
        return t;
      });
      safeLocalStorageSet(STORAGE_KEY_TASKS, JSON.stringify(updated));
      return updated;
    });

    if (targetTask) {
      taskService.upsert(targetTask);
    }

    setLeads(prev => {
      const updated = prev.map(lead => {
        if (!(lead.tasks || []).some(t => t.id === id)) return lead;
        return {
          ...lead,
          tasks: (lead.tasks || []).map(t => t.id === id ? {
            ...t,
            status: nextStatus as any,
            completedAt: nextStatus === 'completed' ? new Date().toISOString() : undefined,
          } : t),
        };
      });
      persistLeadsSoon(updated);
      return updated;
    });
  };

  const addTaskComment = (taskId: string, text: string) => {
    if (!text.trim()) return;
    const comment = {
      id: generateUuid(),
      authorId: currentUser?.id || 'admin',
      authorName: currentUser?.name || 'Administrador',
      authorAvatar: currentUser?.avatarUrl,
      text: text.trim(),
      createdAt: new Date().toISOString(),
    };
    setTasks(prev => {
      const updated = prev.map(t => {
        if (t.id !== taskId) return t;
        const comments = [...(t.comments || []), comment];
        return { ...t, comments };
      });
      safeLocalStorageSet(STORAGE_KEY_TASKS, JSON.stringify(updated));
      return updated;
    });
  };

  const completeTaskWithFeedback = (taskId: string, feedback: string, customFinalStatus: TaskStatus = 'completed') => {
    let targetTask: AdminTask | undefined;
    const cleanFeedback = feedback.trim();
    const nowIso = new Date().toISOString();

    setTasks(prev => {
      const updated = prev.map(t => {
        if (t.id === taskId) {
          targetTask = {
            ...t,
            status: customFinalStatus,
            resolution: cleanFeedback,
            mandatoryFeedback: cleanFeedback,
            completedAt: nowIso,
            customProperties: {
              ...(t.customProperties || {}),
              resolution: cleanFeedback,
            },
          };
          return targetTask;
        }
        return t;
      });
      safeLocalStorageSet(STORAGE_KEY_TASKS, JSON.stringify(updated));
      return updated;
    });

    if (targetTask) {
      taskService.upsert(targetTask);

      const author = currentUser?.name || 'Equipe';
      const effectiveLeadId = (targetTask as AdminTask).leadId || (targetTask as AdminTask).customProperties?.leadId;
      const effectiveClientId = (targetTask as AdminTask).debutanteId || (targetTask as AdminTask).customProperties?.clientId;

      const dueDateStr = (targetTask as AdminTask).dueDate
        ? new Date((targetTask as AdminTask).dueDate + 'T12:00:00').toLocaleDateString('pt-BR')
        : 'Sem data';
      const isFollowUp = (targetTask as AdminTask).isFollowUp || (targetTask as AdminTask).type === 'followup' || (targetTask as AdminTask).type === 'call';
      const labelType = isFollowUp ? 'O follow-up previsto' : 'A tarefa prevista';
      const summaryText = cleanFeedback
        ? `${labelType} para ${dueDateStr} foi concluído(a) por ${author}, cujo resumo foi: "${cleanFeedback}".`
        : `${labelType} para ${dueDateStr} foi marcado(a) como concluído(a) por ${author}.`;

      // 1. Atualizar Lead
      if (effectiveLeadId) {
        const newActivity: LeadActivity = {
          id: generateUuid(),
          leadId: effectiveLeadId,
          timestamp: nowIso,
          type: 'task_completed',
          title: `Follow-up Concluído: ${(targetTask as AdminTask).title}`,
          text: summaryText,
          authorName: author,
          authorId: currentUser?.id,
          authorAvatarUrl: currentUser?.avatarUrl,
          customProperties: {
            taskId: (targetTask as AdminTask).id,
            isFollowUp: true,
          },
        } as any;

        setLeads(prev => {
          const updated = prev.map(lead => {
            if (lead.id !== effectiveLeadId) return lead;
            return {
              ...lead,
              tasks: (lead.tasks || []).map(t => t.id === taskId ? {
                ...t,
                status: customFinalStatus as any,
                completedAt: nowIso,
              } : t),
              activities: [newActivity, ...(lead.activities || [])],
              updatedAt: nowIso.split('T')[0],
            };
          });
          persistLeadsSoon(updated);
          return updated;
        });

        if (isSupabaseConfigured) {
          leadService.addActivity(effectiveLeadId, newActivity).catch(err => console.warn('Erro ao salvar atividade de tarefa:', err));
        }
      }

      // 2. Atualizar Cliente
      if (effectiveClientId) {
        const newClientActivity: ClientActivity = {
          id: generateUuid(),
          clientId: effectiveClientId,
          timestamp: nowIso,
          type: 'task_completed',
          description: `📋 ${summaryText}`,
          createdAt: nowIso,
          createdBy: author,
          customProperties: {
            taskId: (targetTask as AdminTask).id,
          },
        } as any;

        setClients(prev => {
          let changed = false;
          const updated = prev.map(cli => {
            if (cli.id !== effectiveClientId && cli.debutanteId !== effectiveClientId) return cli;
            changed = true;
            return {
              ...cli,
              activities: [newClientActivity, ...(cli.activities || [])],
              updatedAt: nowIso.split('T')[0],
            };
          });
          if (changed) {
            safeLocalStorageSet(STORAGE_KEY_CLIENTS, JSON.stringify(updated));
          }
          return updated;
        });
      }
    }
  };

  const consolidateAllDuplicateLeads = async (): Promise<{ mergedCount: number }> => {
    const current = leadsRef.current;
    const { consolidatedLeads, mergedCount } = await leadService.consolidateDuplicatesInDatabase(current);
    if (mergedCount > 0) {
      setLeads(consolidatedLeads);
      persistLeadsSoon(consolidatedLeads);
    }
    return { mergedCount };
  };

  // ── Provider ────────────────────────────────────────────────────────────────

  return (
    <AdminStateContext.Provider value={{
      currentUser,
      scopedMasterId,
      venueShareMembership,
      scopedVenueIdsFor,
      refreshVenueSharing,
      isPlatformAdmin,
      isF5Space,
      platformAccess,
      entitlements,
      postSaleMode,
      setPostSaleMode,
      collaborators: scopedCollaborators,
      allCollaborators: collaborators,
      venues: scopedVenues,
      allVenues: venues,
      debutantes: scopedDebutantes,
      allDebutantes: debutantes,
      leads: scopedLeads,
      dashboardLeads,
      acrossVenues,
      templates: scopedTemplates,
      benefitsCatalog: scopedBenefitsCatalog,
      vipCatalog: scopedVipCatalog,
      funnels: scopedFunnels,
      tasks: scopedTasks,
      activeVenueId,
      activeDebutanteId,
      theme,
      setTheme,
      login,
      logout,
      switchUserRoleDemo,
      switchCollaborator,
      updateCurrentUserProfile,
      addCollaborator,
      updateCollaborator,
      deleteCollaborator,
      setActiveVenueId,
      addVenue,
      updateVenue,
      deleteVenue,
      updateVenueDistribution,
      setActiveDebutanteId,
      addDebutanteAccount,
      updateDebutanteAccount,
      deleteDebutanteAccount,
      setDebutanteStatus,
      toggleDebutanteStatus,
      updateDebutanteModuleToggle,
      updateDebutanteMilestones,
      updateDebutanteVipRewards,
      linkDebutanteJourney,
      markWelcomeVideoSeen,
      clients: scopedClients,
      allClients: clients,
      addClient,
      updateClient,
      deleteClient,
      deleteMultipleClients,
      updateClientStage,
      addClientNote,
      addClientDocument,
      linkClientDebutante,
      addClientUpsellSale,
      updateClientUpsellSale,
      deleteClientUpsellSale,
      addFunnel,
      updateFunnel,
      deleteFunnel,
      deleteFunnelWithLeadMigration,
      duplicateFunnel,
      reorderFunnels,
      markLeadAsRead,
      markLeadsAsReadBulk,
      loadOlderLeadActivities,
      loadLeadConversation,
      loadLeadHistory,
      loadColdLeads,
      loadPeriodLeads,
      loadFunnelLeads,
      loadOlderConversations,
      loadContactLeads,
      loadMyLeads,
      loadWonLeads,
      countColdLeads,
      countLeads,
      ensureLead,
      ensureLeads,
      prefetchLeadConversations,
      unindexedLeadsCount,
      reassignLeadFunnel,
      reassignMultipleLeadsFunnel,
      sources: scopedSources,
      callSources,
      allSources: sources,
      addSource,
      updateSource,
      deleteSource,
      toggleSourceStatus,
      hasUnconfiguredSources,
      unconfiguredSourcesCount,
      updateLeadStage,
      addLeadNote,
    deleteNote,
    findPartnerHistory,
    carryPartnerHistory,
      validateLead,
      invalidateLead,
      createLeadFromReferral,
      createLeadFromWhatsApp,
      createLead,
      rejectLead,
      deleteLead,
      removeLeadFromFunnel,
      restoreLeadToFunnel,
      deleteMultipleLeads,
      moveLeadToClient,
      moveMultipleLeadsToClient,
      moveClientToLead,
      moveMultipleClientsToLead,
      archiveLead,
      unarchiveLead,
      deletedLeadsHistory: scopedDeletedLeadsHistory,
      mergeLeads,
      linkLeads,
      unlinkLead,
      resolveDuplicateLeads,
      consolidateAllDuplicateLeads,
      syncWhatsAppHistoryGap,
      closeLeadSale,
      closeLeadSaleWithValue,
      markLeadWon,
      updateLeadData,
      updateLeadActivity,
      assignLead,
      claimLeadIfUnassigned,
      assignLeadSdr,
      assignLeadCloser,
      removeLeadCloser,
      removeLeadSdr,
      distributeLeadRoundRobin,
      addLeadTask,
      updateLeadTask,
      completeLeadTask,
      deleteLeadTask,
      addLeadActivity,
      addTask,
      updateTask,
      deleteTask,
      toggleTaskStatus,
      addTaskComment,
      completeTaskWithFeedback,
      getLeadsByCollaborator,
      getTasksByCollaborator,
      addBenefitCatalogItem,
      updateBenefitCatalogItem,
      deleteBenefitCatalogItem,
      addVipCatalogItem,
      updateVipCatalogItem,
      deleteVipCatalogItem,
      addTemplate,
      updateTemplate,
      deleteTemplate,
      applyTemplateToDebutante,
      shareJourneyTemplateToVenue,
      shareCatalogItemToVenue,
      quickMessages: scopedQuickMessages,
      refreshQuickMessages,
      addQuickMessage,
      updateQuickMessage,
      deleteQuickMessage,
      toggleQuickMessageActive,
      addAppointmentForDebutante,
      updateAppointmentForDebutante,
      deleteAppointmentForDebutante,
      appointments: scopedAppointments,
      addAppointment,
      updateAppointment,
      deleteAppointment,
      refreshAppointments,
      venueAgendaConfigs,
      updateVenueAgendaConfig,
      appointmentTypes,
      typesForVenue,
      appointmentTypeLabel,
      createAppointmentType,
      updateAppointmentType,
      getNextCloserRoundRobinPreview,
      consumeCloserRoundRobinSlot,
      scheduleCommercialCommitment,
      updateCommercialCommitment,
      deleteCommercialCommitment,
      completeCommercialCommitment,
      recordCommitmentResult,
      cancelCommercialCommitment,
      venueEvents: scopedVenueEvents,
      addVenueEvent,
      updateVenueEvent,
      deleteVenueEvent,
      getDebutanteBySlug,
      getVenueById,
      getCollaboratorById,
      mqlQuestions: scopedMqlQuestions,
      allMqlQuestions: mqlQuestions,
      addMqlQuestion,
      updateMqlQuestion,
      deleteMqlQuestion,
      saveLeadMqlAnswers,
      resetVenueLeadsMql,
      leadGoal,
      setLeadGoal,
      featureFlags,
      updateFeatureFlag,
      getFeatureStatus,
      featureDescriptions,
      updateFeatureComingSoonMessage,
      isFlagsLoaded,
      supportTickets,
      createSupportTicket,
      updateSupportTicketStatus,
      sendSupportMessage,
      announcements,
      createAnnouncement,
      markAnnouncementAsRead,
      reactivateAnnouncement,
      impersonatingMaster,
      startImpersonation,
      stopImpersonation,
      viewingAsCollaborator: effectiveViewingAsCollaborator,
      sectorAccessOf,
      setViewingAsCollaborator,
      refreshAllData,
      isRefreshing,
      allLeads: leads,
      allTasks: tasks,
      allFunnels: funnels,
      addMasterAccount,
      toggleMasterAccountStatus,
      isInitialSyncComplete,
      dataLoadFailed,
      hasCachedData,
      sendCollaboratorInvite,
      inviteCollaborator,
      activateCollabFirstAccess,
      showSystemAlert,
      userPinnedFunnelIds,
      togglePinFunnel,
      reorderPinnedFunnels,
      isFunnelPinned,
      systemSlaConfig,
      updateSystemSlaConfig,
      forceLogout: (reason?: string) => {
        logout();
        if (reason) toast.warning(reason);
      },
    }}>
      {children}

      {/* Global System Alert Modal (Substitui popups nativos de alert) */}
      {systemAlert && systemAlert.isOpen && (
        <div style={{
          position: 'fixed',
          top: 0,
          left: 0,
          right: 0,
          bottom: 0,
          background: 'rgba(0, 0, 0, 0.75)',
          backdropFilter: 'blur(5px)',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          zIndex: 99999,
          padding: '16px',
        }}>
          <div style={{
            background: 'var(--adm-bg-card, #0F172A)',
            border: `1.5px solid ${systemAlert.type === 'error' ? '#EF4444' : (systemAlert.type === 'warning' ? '#F59E0B' : (systemAlert.type === 'success' ? '#10B981' : '#14A9D7'))}`,
            borderRadius: '16px',
            maxWidth: '440px',
            width: '100%',
            padding: '24px',
            boxShadow: '0 25px 50px -12px rgba(0,0,0,0.35)',
            display: 'flex',
            flexDirection: 'column',
            gap: '16px',
          }}>
            <div style={{ display: 'flex', alignItems: 'flex-start', gap: '14px' }}>
              <div style={{
                width: '44px',
                height: '44px',
                borderRadius: '12px',
                background: systemAlert.type === 'error' ? 'rgba(239, 68, 68, 0.12)' : (systemAlert.type === 'warning' ? 'rgba(245, 158, 11, 0.12)' : 'rgba(16, 185, 129, 0.12)'),
                color: systemAlert.type === 'error' ? '#EF4444' : (systemAlert.type === 'warning' ? '#D97706' : '#10B981'),
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                flexShrink: 0,
              }}>
                <ShieldAlert size={24} />
              </div>
              <div style={{ flex: 1 }}>
                <h3 style={{ margin: '0 0 6px 0', fontSize: '1.05rem', fontWeight: 800, color: 'var(--adm-text-title, #FFFFFF)' }}>
                  {systemAlert.title}
                </h3>
                <p style={{ margin: 0, fontSize: '0.84rem', color: 'var(--adm-text-muted, #94A3B8)', lineHeight: 1.45 }}>
                  {systemAlert.message}
                </p>
              </div>
            </div>

            <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: '4px' }}>
              <button
                type="button"
                onClick={() => setSystemAlert(prev => ({ ...prev, isOpen: false }))}
                style={{
                  background: systemAlert.type === 'error' ? '#EF4444' : (systemAlert.type === 'warning' ? '#F59E0B' : '#10B981'),
                  color: '#FFFFFF',
                  border: 'none',
                  borderRadius: '8px',
                  padding: '10px 22px',
                  fontSize: '0.84rem',
                  fontWeight: 800,
                  cursor: 'pointer',
                  transition: 'opacity 0.15s ease',
                }}
              >
                Entendi
              </button>
            </div>
          </div>
        </div>
      )}
      <AdminLostReasonModal
        key={lossPrompts[0]?.leadId || 'none'}
        isOpen={lossPrompts.length > 0}
        lead={leads.find(l => l.id === lossPrompts[0]?.leadId) || null}
        onClose={() => setLossPrompts(prev => prev.slice(1))}
        reasons={lossReasonsOf(funnels.find(f => f.id === leads.find(l => l.id === lossPrompts[0]?.leadId)?.funnelId))}
        onConfirm={(reason) => updateLeadStage(lossPrompts[0].leadId, lossPrompts[0].stage, reason)}
      />
    </AdminStateContext.Provider>
  );
};

export const useAdminState = () => {
  const context = useContext(AdminStateContext);
  if (!context) {
    throw new Error('useAdminState must be used within an AdminStateProvider');
  }
  return context;
};

