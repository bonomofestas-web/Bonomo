import { OPEN_UPGRADE_EVENT } from '../../utils/upgrade';
import { toast } from 'sonner';
import { contactService } from '../../services/contactService';
import { PromoteToLeadModal, type PromoteTarget } from './PromoteToLeadModal';
import { markFirstStep } from '../../utils/firstSteps';
import { AgentPausePrompt } from './aiAgents/AgentPausePrompt';
import { AgentReturnPrompt } from './aiAgents/AgentStatus';
import { ProfileSetupModal } from './ProfileSetupModal';
import { accessSectorsOf, canAccessFinance, isUserDirector, isUserManager } from '../../utils/accessPermissions';
import React, { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import { useAdminState } from '../../context/AdminStateContext';
import { useNotificationCenter } from '../../hooks/useNotificationCenter';
import { setupPwa, syncPush } from '../../utils/push';
import { PushPrompt } from './notifications/PushControls';
import { notificationService, type AdminNotification } from '../../services/notificationService';
import { setUnreadNotifications } from '../../utils/notificationBadge';
import { AdminNotificationsList } from './notifications/AdminNotificationsList';
import { NotificationDiagnostics } from './notifications/NotificationDiagnostics';
import { supabase, isSupabaseConfigured } from '../../lib/supabase';
import { isEventsSegment, isViewEnabled } from '../../utils/entitlements';
import { brandCss, useMyBranding } from '../../services/brandingService';
import { BrandMark } from '../common/LoginBrand';
import { PlanLimitNotice } from './PlanLimitNotice';
import { BillingBanner, BillingLock, CancelNotice, LimitBanner } from './BillingNotice';
import { SpaceGate, openSpacePicker } from './spaces/SpaceGate';
import { PLATFORM_MODE_KEY, spaceService } from '../../services/spaceService';
import { useViewPrefs } from '../../utils/viewPrefs';
import { hasPlatformArea } from '../../services/platformService';
import { TestBadge } from './TestBadge';
import { TrialEndGate } from './TrialEndGate';
import { LoginSuccessOverlay, OnboardingCover } from '../auth/LoginSuccess';
import { AccountDeletionLock } from './AdminPrivacyPanel';
import { LegalGate } from './LegalGate';
import { AdminUpgradeView } from './AdminUpgradeView';
import { privacyService } from '../../services/privacyService';
import { AdminSidebar, type AdminTabType } from './AdminSidebar';
import { AdminHomeView } from './AdminHomeView';
import { AppUpdateNotice } from './AppUpdateNotice';
import { SpecialistAgendaNotice } from './SpecialistAgendaNotice';
import { AdminLoginView } from './AdminLoginView';

import { FloatingChatDock } from './teamChat/FloatingChatDock';
import { PinnedTeamChats } from './teamChat/PinnedTeamChats';
import { teamChatStore, TEAM_CHAT_OPEN_EVENT } from '../../services/teamChatStore';


import { AdminAnnouncementModal } from './AdminAnnouncementModal';
import { AdminSupportWidget } from './AdminSupportWidget';
import { AdminErrorBoundary } from './AdminErrorBoundary';
import { ComingSoonOverlay } from './ComingSoonOverlay';
import { AdminGlobalSearch } from './AdminGlobalSearch';
import { PinnedChatsBar } from './PinnedChatsBar';
import { canUseCommunication, canUseMarketing, canAccessPartners } from '../../utils/accessPermissions';


/** Carregamento de módulo dentro do portal: esqueleto leve no lugar da tela de abertura do sistema
 *  (antes abrir Projetos mostrava "Iniciando F5 System..." como se o app inteiro recarregasse). */
const ModuleSkeleton: React.FC = () => (
  <div style={{ display: 'flex', height: '100%', minHeight: 0, background: 'var(--adm-bg-app)' }} aria-busy="true" aria-label="Carregando">
    <div className="f5-modskel-side" style={{ width: 260, flexShrink: 0, borderRight: '1px solid var(--adm-border)', padding: 16, display: 'flex', flexDirection: 'column', gap: 10 }}>
      {[70, 55, 80, 60, 45].map((w, i) => <div key={i} className="f5-skeleton" style={{ height: 14, width: `${w}%`, borderRadius: 6 }} />)}
    </div>
    <div style={{ flex: 1, padding: 24, display: 'flex', flexDirection: 'column', gap: 12 }}>
      <div style={{ height: 22, width: 220, borderRadius: 6, background: 'var(--adm-bg-input)' }} />
      {[0, 1, 2, 3, 4, 5].map((i) => <div key={i} className="f5-skeleton" style={{ height: 36, borderRadius: 8, opacity: 1 - i * 0.12 }} />)}
    </div>
  </div>
);
const AdminAppsView = lazyWithReload(() => import('./apps/AdminAppsView'));
const AdminWorkScheduleView = lazyNamed(() => import('./AdminWorkScheduleView'), 'AdminWorkScheduleView');
const AdminProductivityView = lazyNamed(() => import('./productivity/AdminProductivityView'), 'AdminProductivityView');
const AdminTvView = lazyWithReload(() => import('./tv/AdminTvView'));
const PlatformConsole = lazyNamed(() => import('./platform/PlatformConsole'), 'PlatformConsole');
// Telas mais usadas: baixadas com o navegador ocioso, para a primeira troca ser imediata
const preloadMainViews = () => {
  // Economia de dados ou rede fraca: cada tela baixa só quando for aberta
  const net = (navigator as any).connection;
  if (net?.saveData || /(^|-)(2g|3g)$/.test(net?.effectiveType || '')) return;
  const run = () => { void import('./AdminCrmKanbanView'); void import('./AdminTasksWorkspaceView'); void import('./AdminDashboardView'); };
  const idle = (window as any).requestIdleCallback as undefined | ((cb: () => void, o?: { timeout: number }) => void);
  if (idle) idle(run, { timeout: 5000 }); else window.setTimeout(run, 2500);
};
const AdminDashboardView = lazyNamed(() => import('./AdminDashboardView'), 'AdminDashboardView');
const AdminFinanceView = lazyNamed(() => import('./finance/AdminFinanceView'), 'AdminFinanceView');
const PlatformCashflowView = lazyNamed(() => import('./platform/PlatformCashflow'), 'PlatformCashflow');
const FinanceFixedCostsView = lazyNamed(() => import('./finance/FinanceFixedCostsView'), 'FinanceFixedCostsView');
const FinanceCalendarView = lazyNamed(() => import('./finance/FinanceCalendarView'), 'FinanceCalendarView');
const AdminVenuesView = lazyNamed(() => import('./AdminVenuesView'), 'AdminVenuesView');
const AdminDebutantesView = lazyNamed(() => import('./AdminDebutantesView'), 'AdminDebutantesView');
const AdminCrmKanbanView = lazyNamed(() => import('./AdminCrmKanbanView'), 'AdminCrmKanbanView');
const AdminAppointmentsView = lazyNamed(() => import('./AdminAppointmentsView'), 'AdminAppointmentsView');
const AdminVenueEventsView = lazyNamed(() => import('./AdminVenueEventsView'), 'AdminVenueEventsView');
const AdminSystemSettingsView = lazyNamed(() => import('./AdminSystemSettingsView'), 'AdminSystemSettingsView');
const AdminUsageView = lazyNamed(() => import('./AdminUsageView'), 'AdminUsageView');
const AdminComingSoonView = lazyNamed(() => import('./AdminComingSoonView'), 'AdminComingSoonView');
const AdminMarketplaceView = lazyNamed(() => import('./AdminMarketplaceView'), 'AdminMarketplaceView');
const FioreAssistantView = lazyNamed(() => import('./fiore/FioreViews'), 'FioreAssistantView');
const AdminJourneysConfigView = lazyNamed(() => import('./AdminJourneysConfigView'), 'AdminJourneysConfigView');
const AdminBenefitsCatalogView = lazyNamed(() => import('./AdminBenefitsCatalogView'), 'AdminBenefitsCatalogView');
const AdminVenueGoalsView = lazyNamed(() => import('./AdminVenueGoalsView'), 'AdminVenueGoalsView');
const AdminSurveysView = lazyNamed(() => import('./AdminSurveysView'), 'AdminSurveysView');
const AdminMasterDashboardView = lazyNamed(() => import('./AdminMasterDashboardView'), 'AdminMasterDashboardView');
const AdminSourcesView = lazyNamed(() => import('./AdminSourcesView'), 'AdminSourcesView');
const SitesView = lazyNamed(() => import('../sites/SitesView'), 'SitesView');
import { StageRequirementsModal } from './StageRequirementsModal';
const LeadWorkspaceModal = lazyNamed(() => import('./LeadWorkspaceModal'), 'LeadWorkspaceModal');
const WhatsAppFirstConnect = lazyNamed(() => import('./whatsapp/WhatsAppFirstConnect'), 'WhatsAppFirstConnect');
const AdminWhatsAppWorkspaceView = lazyNamed(() => import('./AdminWhatsAppWorkspaceView'), 'AdminWhatsAppWorkspaceView');
const TeamChatView = lazyNamed(() => import('./teamChat/TeamChatView'), 'TeamChatView');
const AdminTasksWorkspaceView = lazyNamed(() => import('./AdminTasksWorkspaceView'), 'AdminTasksWorkspaceView');
const AgendaView = lazyNamed(() => import('./agenda/AgendaView'), 'AgendaView');
const AdminQuickMessagesView = lazyNamed(() => import('./AdminQuickMessagesView'), 'AdminQuickMessagesView');
const AdminCatalogView = lazyNamed(() => import('./catalog/AdminCatalogView'), 'AdminCatalogView');
const AdminMqlConfigView = lazyNamed(() => import('./AdminMqlConfigView'), 'AdminMqlConfigView');
const AdminUserSettingsView = lazyNamed(() => import('./AdminUserSettingsView'), 'AdminUserSettingsView');
const AdminDevFeatureFlagsView = lazyNamed(() => import('./AdminDevFeatureFlagsView'), 'AdminDevFeatureFlagsView');
const AdminDevUsersManagerView = lazyNamed(() => import('./AdminDevUsersManagerView'), 'AdminDevUsersManagerView');
const AdminDevAnnouncementsView = lazyNamed(() => import('./AdminDevAnnouncementsView'), 'AdminDevAnnouncementsView');
const AdminDevSupportView = lazyNamed(() => import('./AdminDevSupportView'), 'AdminDevSupportView');
const AdminPostSaleKanbanView = lazyNamed(() => import('./AdminPostSaleKanbanView'), 'AdminPostSaleKanbanView');
const AdminVipJourneyUnifiedView = lazyNamed(() => import('./AdminVipJourneyUnifiedView'), 'AdminVipJourneyUnifiedView');
const AdminLeadsListView = lazyNamed(() => import('./AdminLeadsListView'), 'AdminLeadsListView');
const AdminClientsListView = lazyNamed(() => import('./AdminClientsListView'), 'AdminClientsListView');
const AdminContactsView = lazyNamed(() => import('./AdminContactsView'), 'AdminContactsView');
const AdminContractsView = lazyNamed(() => import('./AdminContractsView'), 'AdminContractsView');
const AdminMyGoalsView = lazyNamed(() => import('./AdminMyGoalsView'), 'AdminMyGoalsView');
import { lazyNamed, lazyWithReload, lazyOnOpen } from '../../utils/lazyWithReload';
import { Menu, X, Eye, Megaphone, Headset, ChevronDown, Check, Layers, Building2, Home, MessageCircle, CalendarDays, Users } from 'lucide-react';
import { SafeAvatar } from './SafeAvatar';
import { groupFunnelsByVenue } from '../../utils/funnelUtils';
import { type FeatureFlagId, type SystemAnnouncement } from '../../types/admin';

interface AdminPortalProps {
  onOpenDebutanteApp: (slug?: string) => void;
}

const TAB_FEATURE_FLAG: Partial<Record<AdminTabType, FeatureFlagId>> = {
  'master-dashboard': 'master_dashboard',
};


import { useActiveTimeTracker } from '../../hooks/useActiveTimeTracker';
import { useUsageTracker } from '../../hooks/useUsageTracker';
import { writeUrl, useHistoryNav } from '../../utils/appHistory';
import { usePresencePublisher } from '../../hooks/usePresence';
import { createMonogramAvatar } from '../../utils/avatarUtils';
const AdminDebutanteModal = lazyOnOpen(() => import('./AdminDebutanteModal'), 'AdminDebutanteModal');
const AdminLeadDetailModal = lazyOnOpen(() => import('./AdminLeadDetailModal'), 'AdminLeadDetailModal');

/** Telas que podem vir da URL/navegador. Qualquer outro valor é ignorado (vai para Início). */
const VALID_TABS = new Set<string>(['upgrade', 'marketplace', 'coming-soon', 'usage', 'home', 'agenda', 'tasks', 'quick-messages', 'team-calendar', 'dashboard', 'crm', 'contacts', 'leads', 'contracts', 'followups', 'whatsapp', 'post-sale-crm', 'post-sale-clients', 'vip-journey', 'post-sale-appointments', 'post-sale-visits-tastings', 'partners', 'venue-events', 'team', 'sources', 'sites', 'mql', 'sla-settings', 'debutantes', 'venue-goals', 'tv-mode', 'surveys', 'finance', 'finance-approval', 'finance-payables', 'finance-cashflow', 'finance-calendar', 'finance-dre', 'finance-settings', 'master-dashboard', 'system-settings', 'venues', 'benefits', 'collaborators', 'templates', 'appointments', 'notifications', 'settings', 'dev-features', 'dev-users', 'dev-announcements', 'dev-support', 'opentask', 'diretoria', 'produtividade', 'work-schedule', 'agentes-ia', 'assistente', 'my-goals', 'catalog', 'post-sale-catalog']);
const isValidTab = (t: string | null | undefined): t is AdminTabType => Boolean(t && VALID_TABS.has(t));
/** Ids aceitos na URL: UUID ou código do sistema (LEAD-XXXXXXXX, CTR-AAAA-XXXXXX...). Qualquer outra coisa é descartada. */
const isSafeEntityId = (v: string | null | undefined): v is string =>
  Boolean(v && (/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v) || /^[A-Z]{2,6}(-[A-Z0-9]{2,12}){1,3}$/.test(v)));

/** Telas que trabalham com o que já está carregado; todas as outras pedem a base inteira ao serem abertas. */
const LIGHT_LEAD_VIEWS = new Set<AdminTabType>(['home', 'dashboard', 'crm', 'post-sale-crm', 'whatsapp', 'tasks', 'followups', 'team-calendar', 'agenda', 'post-sale-appointments',
  'quick-messages', 'catalog', 'post-sale-catalog', 'notifications', 'templates', 'venue-events', 'marketing-ads', 'finance', 'finance-approval', 'finance-payables', 'finance-cashflow',
  'finance-calendar', 'finance-dre', 'finance-settings', 'dev-features', 'dev-users', 'dev-announcements', 'dev-support']);

export const AdminPortal: React.FC<AdminPortalProps> = ({
  onOpenDebutanteApp,
}) => {
  const {
    currentUser,
    viewingAsCollaborator,
    setViewingAsCollaborator,
    logout,
    theme,
    leads,
    clients,
    venues,
    funnels,
    getFeatureStatus,
    featureDescriptions,
    announcements,
    markAnnouncementAsRead,
    supportTickets,
    isInitialSyncComplete,
    dataLoadFailed,
    venues: loadedVenues,
    isRefreshing,
    featureFlags,
    isPlatformAdmin,
    isF5Space,
    platformAccess,
    entitlements,
    loadColdLeads,
    ensureLead,
    scopedMasterId,
  } = useAdminState();
  // Marca própria: a cor do cliente vale em todo o sistema
  const myBrand = useMyBranding(scopedMasterId);
  const [viewPrefs] = useViewPrefs();
  // null = entrada nova: a Gestão só abre sozinha se o espaço dela for o principal (ou o único)
  const [platformMode, setPlatformMode] = useState<'console' | 'tests' | null>(() => {
    const saved = sessionStorage.getItem(PLATFORM_MODE_KEY);
    return saved === 'console' || saved === 'tests' ? saved : null;
  });
  useEffect(() => { try { if (platformMode) sessionStorage.setItem(PLATFORM_MODE_KEY, platformMode); } catch { /* sem sessionStorage */ } }, [platformMode]);
  useEffect(() => {
    if (!isPlatformAdmin || platformMode) return;
    let alive = true;
    // my_spaces vem em ordem: o principal primeiro, depois o mais antigo
    // "sempre perguntar": entra no sistema, onde a tela de workspaces abre
    void Promise.all([spaceService.mySpaces(), spaceService.askOnLogin().catch(() => false)])
      .then(([list, ask]) => { if (alive) setPlatformMode(m => m || (!ask && (!list[0] || list[0].spaceId === platformAccess?.space) ? 'console' : 'tests')); })
      .catch(() => { if (alive) setPlatformMode(m => m || 'tests'); });
    return () => { alive = false; };
  }, [isPlatformAdmin, platformMode, platformAccess?.space]);
  // O seletor de unidades (menu lateral) troca entre a Gestão e o F5 System
  useEffect(() => {
    const h = (e: Event) => { const m = (e as CustomEvent).detail; if (m === 'console' || m === 'tests') setPlatformMode(m); };
    window.addEventListener('f5:platform-mode', h);
    return () => window.removeEventListener('f5:platform-mode', h);
  }, []);

  // "Faça o upgrade": abre a página de upgrade
  const [upgradeReason, setUpgradeReason] = useState('');
  useEffect(() => {
    const h = (e: Event) => { setUpgradeReason(String((e as CustomEvent).detail || '')); setActiveTab('upgrade' as AdminTabType); };
    window.addEventListener(OPEN_UPGRADE_EVENT, h);
    return () => window.removeEventListener(OPEN_UPGRADE_EVENT, h);
  }, []);

  // Track active focus time for collaborators
  useActiveTimeTracker(currentUser);
  const accessUser = viewingAsCollaborator || currentUser;
  const allowCommunication = canUseCommunication(accessUser);
  // Diretoria: só o Master nativo (não vale no modo "olhar com olhos" de colaborador)
  const isAccountOwner = Boolean(currentUser && (currentUser.role === 'master' || currentUser.isDev) && !viewingAsCollaborator);
  const [activeTab, setActiveTab] = useState<AdminTabType>(() => {
    try {
      if (typeof window !== 'undefined') {
        const params = new URLSearchParams(window.location.search);
        if (params.get('funnel_settings') === 'true') return 'crm';
        const urlTab = params.get('tab');
        if (isValidTab(urlTab)) return urlTab;
        // Celular: o sistema é o "WhatsApp de bolso", abre sempre em Mensagens (link direto para um lead continua valendo)
        if (window.matchMedia('(max-width: 768px)').matches && !['lead_id', 'crm_lead_id', 'funnel_id'].some(k => params.has(k))) return 'whatsapp';
      }
      const saved = localStorage.getItem('bonomo_admin_active_tab');
      if (isValidTab(saved)) return saved;
    } catch { }
    return 'home';
  });

  // Saiu ou mudou de conta: a próxima começa no início, não na tela onde a anterior estava
  const lastAccountRef = React.useRef('');
  useEffect(() => {
    const account = currentUser ? `${currentUser.id}:${scopedMasterId || ''}` : '';
    const previous = lastAccountRef.current;
    if (currentUser && !scopedMasterId) return;
    lastAccountRef.current = account;
    if (!previous || previous === account) return;
    const url = new URL(window.location.href);
    ['tab', 'funnel_id', 'lead_id', 'crm_lead_id', 'section', 'funnel_settings'].forEach(k => url.searchParams.delete(k));
    window.history.replaceState({}, '', url.pathname + (url.searchParams.toString() ? `?${url.searchParams.toString()}` : '') + url.hash);
    setActiveTab((window.matchMedia('(max-width: 768px)').matches ? 'whatsapp' : 'home') as AdminTabType);
  }, [currentUser?.id, scopedMasterId]); // eslint-disable-line react-hooks/exhaustive-deps



  // Presenca ao vivo da equipe (sem Realtime; parada pela chave remota team_presence)
  usePresencePublisher({
    enabled: featureFlags.team_presence !== 'disabled' && featureFlags.team_presence !== 'coming_soon' && Boolean(currentUser),
    collaboratorId: currentUser?.id,
    masterId: currentUser?.masterId || currentUser?.id,
    venueId: currentUser?.venueIds?.length === 1 ? currentUser.venueIds[0] : null,
    view: String(activeTab),
  });
  // Tempo online e produtivo por pessoa (junto da mesma chave remota da presenca)
  useUsageTracker({
    enabled: featureFlags.team_presence !== 'disabled' && featureFlags.team_presence !== 'coming_soon' && Boolean(currentUser),
    userId: currentUser?.id,
    view: String(activeTab),
  });
  const [activeFunnelId, setActiveFunnelId] = useState<string | null>(() => {
    try {
      if (typeof window !== 'undefined') {
        const params = new URLSearchParams(window.location.search);
        const urlFunnel = params.get('funnel_id');
        if (isSafeEntityId(urlFunnel)) return urlFunnel;
      }
      // Não restaura o último funil aberto: "Funil comercial" sempre começa pela central de funis
      return null;
    } catch { }
    return null;
  });
  const [activeWhatsAppLeadId, setActiveWhatsAppLeadId] = useState<string | null>(() => {
    try {
      if (typeof window !== 'undefined') {
        const params = new URLSearchParams(window.location.search);
        const urlLead = params.get('lead_id');
        if (isSafeEntityId(urlLead)) return urlLead;
      }
      // A ultima conversa aberta nao e restaurada: Mensagens abre na caixa de entrada
    } catch { }
    return null;
  });
  const [activeWhatsAppSearchQuery, setActiveWhatsAppSearchQuery] = useState<string>('');
  const [crmOpenLeadId, setCrmOpenLeadId] = useState<string | undefined>(() => {
    try {
      if (typeof window !== 'undefined') {
        const params = new URLSearchParams(window.location.search);
        const urlLead = params.get('crm_lead_id');
        if (isSafeEntityId(urlLead)) return urlLead;
      }
      // o último lead aberto não é restaurado sozinho: o F5 volta pelo lead_id da URL
      return undefined;
    } catch { }
    return undefined;
  });
  const [isMobileSidebarOpen, setIsMobileSidebarOpen] = useState(false);
  // Celular: acompanha a altura visivel (teclado aberto encolhe a area) para o campo de texto nao ficar coberto
  useEffect(() => {
    const vv = typeof window !== 'undefined' ? window.visualViewport : null;
    if (!vv || window.innerWidth > 768) return;
    const root = document.documentElement;
    const apply = () => { root.style.setProperty('--f5-vh', `${Math.round(vv.height)}px`); window.scrollTo(0, 0); };
    apply();
    vv.addEventListener('resize', apply);
    return () => { vv.removeEventListener('resize', apply); root.style.removeProperty('--f5-vh'); };
  }, []);

  // Dropdown de Funis no Breadcrumb Superior (Comercial / Pós-Venda)
  const [isBreadcrumbFunnelDropdownOpen, setIsBreadcrumbFunnelDropdownOpen] = useState(false);
  const breadcrumbFunnelDropdownRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (breadcrumbFunnelDropdownRef.current && !breadcrumbFunnelDropdownRef.current.contains(e.target as Node)) {
        setIsBreadcrumbFunnelDropdownOpen(false);
      }
    };
    if (isBreadcrumbFunnelDropdownOpen) {
      document.addEventListener('mousedown', handleClickOutside);
      return () => document.removeEventListener('mousedown', handleClickOutside);
    }
  }, [isBreadcrumbFunnelDropdownOpen]);

  // Sincroniza tema dark/light no body e html
  useEffect(() => {
    if (typeof document !== 'undefined') {
      if (theme === 'dark') {
        document.body.classList.add('admin-theme-dark');
        document.body.classList.remove('admin-theme-light');
        document.documentElement.classList.add('dark');
      } else {
        document.body.classList.add('admin-theme-light');
        document.body.classList.remove('admin-theme-dark');
        document.documentElement.classList.remove('dark');
      }
      // Celular: barra do navegador e fundo atras do conteudo acompanham o tema
      const appBg = theme === 'dark' ? '#080C14' : '#F8FAFC';
      const themeMeta = document.querySelector("meta[name='theme-color']");
      if (themeMeta) themeMeta.setAttribute('content', appBg);
      document.documentElement.style.backgroundColor = appBg;
      document.body.style.backgroundColor = appBg;
    }
  }, [theme]);

  const [isSupportModalOpen, setIsSupportModalOpen] = useState(false);

  // Support notifications state (Audio 1 & 2: badge quando suporte responde)
  const [lastSupportReadAt, setLastSupportReadAt] = useState<number>(() => {
    try {
      const saved = localStorage.getItem('bonomo_last_support_read_at');
      return saved ? Number(saved) : 0;
    } catch {
      return 0;
    }
  });

  const unreadSupportCount = React.useMemo(() => {
    if (!supportTickets || supportTickets.length === 0) return 0;
    let count = 0;
    if (currentUser?.isDev) {
      return supportTickets.filter(t => t.status !== 'resolved' && new Date(t.createdAt).getTime() > lastSupportReadAt).length;
    }
    const myTickets = supportTickets.filter(t => t.userId === currentUser?.id || t.userEmail === currentUser?.email);
    for (const ticket of myTickets) {
      const hasUnreadDevMessage = ticket.messages?.some(
        m => m.senderRole === 'dev' && new Date(m.createdAt).getTime() > lastSupportReadAt
      );
      if (hasUnreadDevMessage) {
        count++;
      }
    }
    return count;
  }, [supportTickets, currentUser, lastSupportReadAt]);

  const handleToggleSupport = () => {
    setIsSupportModalOpen(prev => {
      const next = !prev;
      if (next) {
        const now = Date.now();
        setLastSupportReadAt(now);
        try {
          localStorage.setItem('bonomo_last_support_read_at', String(now));
        } catch { }
      }
      return next;
    });
  };

  // Fast creation and settings modals
  const [isNewDebutanteModalOpen, setIsNewDebutanteModalOpen] = useState(false);
  // CRM workspace: open lead directly from task click (declared above with URL persistence)

  // Collapsible sidebar state
  // Em telas até 1536px (notebooks) a sidebar começa recolhida enquanto o usuário não escolheu manualmente.
  const isNarrowScreenAtLoad = typeof window !== 'undefined' && window.innerWidth <= 1536;
  const hasManualSidebarPref = (() => {
    try { return localStorage.getItem('bonomo_admin_sidebar_pref_set') === 'true'; } catch { return false; }
  })();
  // Modo do menu: aberto, recuado (só ícones) ou inteligente (escondido; abre ao encostar o mouse na borda esquerda)
  type SidebarMode = 'expanded' | 'collapsed' | 'smart';
  const [sidebarMode, setSidebarMode] = useState<SidebarMode>(() => {
    try {
      const stored = localStorage.getItem('bonomo_admin_sidebar_mode');
      if (stored === 'smart' || stored === 'expanded' || stored === 'collapsed') {
        if (stored === 'expanded' && !hasManualSidebarPref && isNarrowScreenAtLoad) return 'collapsed';
        return stored;
      }
      if (!hasManualSidebarPref && isNarrowScreenAtLoad) return 'collapsed';
      return localStorage.getItem('bonomo_admin_sidebar_collapsed') === 'true' ? 'collapsed' : 'expanded';
    } catch {
      return 'expanded';
    }
  });
  const isSidebarCollapsed = sidebarMode === 'collapsed';
  const isSmartSidebar = sidebarMode === 'smart';

  // Carrega preferência de sidebar do banco UMA vez por usuário (antes reaplicava a cada atualização da equipe
  // e desfazia o clique do usuário quando a lista de colaboradores mudava)
  const sidebarPrefLoadedForRef = useRef<string | null>(null);
  const sidebarTouchedRef = useRef(false);
  useEffect(() => {
    if (!isSupabaseConfigured || !currentUser?.id || sidebarPrefLoadedForRef.current === currentUser.id) return;
    sidebarPrefLoadedForRef.current = currentUser.id;
    // direto do banco: a lista de equipe em memória pode vir do cache e estar desatualizada
    void supabase.from('collaborators').select('permissions').eq('id', currentUser.id).maybeSingle().then(({ data }) => {
      const perms: string[] = Array.isArray(data?.permissions) ? data.permissions : [];
      if (perms.length === 0 || sidebarTouchedRef.current) return;
      const dbMode: SidebarMode = perms.includes('ui:sidebar_smart') ? 'smart' : perms.includes('ui:sidebar_collapsed') ? 'collapsed' : 'expanded';
      setSidebarMode(dbMode === 'expanded' && !hasManualSidebarPref && isNarrowScreenAtLoad ? 'collapsed' : dbMode);
      try {
        localStorage.setItem('bonomo_admin_sidebar_mode', dbMode);
        localStorage.setItem('bonomo_admin_sidebar_collapsed', String(dbMode === 'collapsed'));
        window.dispatchEvent(new CustomEvent('f5:sidebar-mode', { detail: dbMode }));
      } catch { }
    });
  }, [currentUser?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  // Troca de modo: só estado local na hora (rápido). A preferência vai para o banco depois,
  // sem atualizar o estado global (antes isso redesenhava o app inteiro no meio da troca e gerava aviso para gerentes).
  const sidebarPersistTimerRef = useRef<number | null>(null);
  const changeSidebarMode = (next: SidebarMode) => {
    sidebarTouchedRef.current = true;
    setSidebarMode(next);
    setIsSmartSidebarOpen(false);
    try {
      localStorage.setItem('bonomo_admin_sidebar_mode', next);
      localStorage.setItem('bonomo_admin_sidebar_collapsed', String(next === 'collapsed'));
      localStorage.setItem('bonomo_admin_sidebar_pref_set', 'true');
      window.dispatchEvent(new CustomEvent('f5:sidebar-mode', { detail: next }));
    } catch { }
    if (sidebarPersistTimerRef.current !== null) window.clearTimeout(sidebarPersistTimerRef.current);
    sidebarPersistTimerRef.current = window.setTimeout(async () => {
      sidebarPersistTimerRef.current = null;
      if (!isSupabaseConfigured || !currentUser?.id) return;
      // (a consulta do Supabase só roda com await: antes ela era montada e nunca enviada)
      const { data, error: readError } = await supabase.from('collaborators').select('permissions').eq('id', currentUser.id).maybeSingle();
      if (readError || !data) return;
      const perms = (Array.isArray(data.permissions) ? data.permissions as string[] : [])
        .filter(p => p !== 'ui:sidebar_collapsed' && p !== 'ui:sidebar_smart');
      if (next === 'collapsed') perms.push('ui:sidebar_collapsed');
      if (next === 'smart') perms.push('ui:sidebar_smart');
      const { data: saved, error } = await supabase.from('collaborators').update({ permissions: perms }).eq('id', currentUser.id).select('id');
      if (error || !saved?.length) console.error('[menu] preferência não foi salva', error?.message || 'sem permissão');
    }, 500);
  };
  const toggleSidebarCollapse = () => changeSidebarMode(isSidebarCollapsed ? 'expanded' : 'collapsed');

  // Menu inteligente: abre com o mouse parado na borda esquerda (pequeno atraso evita aberturas sem querer)
  // e fecha logo depois que o mouse sai, ao escolher um item ou com Esc.
  const [isSmartSidebarOpen, setIsSmartSidebarOpen] = useState(false);
  const smartOpenTimerRef = useRef<number | null>(null);
  const smartCloseTimerRef = useRef<number | null>(null);
  const clearSmartTimers = () => {
    if (smartOpenTimerRef.current !== null) { window.clearTimeout(smartOpenTimerRef.current); smartOpenTimerRef.current = null; }
    if (smartCloseTimerRef.current !== null) { window.clearTimeout(smartCloseTimerRef.current); smartCloseTimerRef.current = null; }
  };
  const scheduleSmartOpen = () => {
    clearSmartTimers();
    smartOpenTimerRef.current = window.setTimeout(() => setIsSmartSidebarOpen(true), 120);
  };
  const scheduleSmartClose = () => {
    clearSmartTimers();
    smartCloseTimerRef.current = window.setTimeout(() => setIsSmartSidebarOpen(false), 250);
  };
  useEffect(() => {
    if (!isSmartSidebarOpen) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setIsSmartSidebarOpen(false); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isSmartSidebarOpen]);
  useEffect(() => () => clearSmartTimers(), []);

  // Abertura direta de contrato (documento) e de contrato na esteira (cliente no funil de pos-venda)
  const [openContractId, setOpenContractId] = useState<string | null>(null);
  const [openContactId, setOpenContactId] = useState<string | null>(null);
  const [openClientId, setOpenClientId] = useState<string | null>(null);

  const handleSelectTab = (tab: AdminTabType, funnelId?: string | null) => {
    setActiveTab(tab);
    try {
      localStorage.setItem('bonomo_admin_active_tab', tab);
      if (typeof window !== 'undefined') {
        const url = new URL(window.location.href);
        url.searchParams.set('tab', tab);
        // Sem funil escolhido, a URL não guarda funil (senão o próximo F5 abria o último funil em vez da central)
        if ((tab === 'crm' || tab === 'post-sale-crm') && funnelId) {
          url.searchParams.set('funnel_id', funnelId);
        } else {
          url.searchParams.delete('funnel_id');
        }
        // Parâmetros de entrada/login nunca ficam na barra depois de usados
        ['admin', 'portal', 'login', 'activate', 'email', 'token', 'mode'].forEach(k => url.searchParams.delete(k));
        // Menu de Mensagens sempre abre a caixa de entrada (nunca a ultima conversa deixada aberta)
        url.searchParams.delete('lead_id');
        writeUrl(url, tab !== activeTab || (funnelId || null) !== activeFunnelId);
      }
    } catch { }
    // Ao trocar de tela o funil aberto é esquecido; ao entrar no funil sem escolher um, abre a central
    setActiveFunnelId(tab === 'crm' || tab === 'post-sale-crm' ? (funnelId || null) : null);
    if (!funnelId) {
      setCrmOpenLeadId(undefined);
      try { localStorage.removeItem('f5_crm_active_lead_id'); } catch { }
    }
    try { localStorage.removeItem('f5_active_funnel_id'); } catch { }
    if (tab === 'whatsapp') {
      setActiveWhatsAppSearchQuery('');
      setActiveWhatsAppLeadId(null);
      try {
        localStorage.removeItem('f5_wa_active_lead_id');
        if (currentUser?.id) localStorage.removeItem(`f5_wa_selected_lead_${currentUser.id}`);
      } catch { }
      // Se a tela de Mensagens ja esta aberta com uma conversa, volta para a caixa de entrada
      window.dispatchEvent(new Event('f5_whatsapp_go_inbox'));
    }
  };

  // Chat da equipe: 1 canal privado por pessoa, ligado enquanto o portal está aberto (badge e avisos fora da tela Equipe)
  useEffect(() => {
    const myId = currentUser?.id;
    const masterId = currentUser?.masterId || currentUser?.id;
    if (!myId || !masterId) return;
    void teamChatStore.start(myId, masterId);
    return () => teamChatStore.stop();
  }, [currentUser?.id, currentUser?.masterId]);

  // "Enviar mensagem" (Pessoas, perfil) ou clique na notificação: vai para a Equipe
  useEffect(() => {
    const onOpen = () => { if (activeTab !== 'team') handleSelectTab('team'); };
    window.addEventListener(TEAM_CHAT_OPEN_EVENT, onOpen);
    return () => window.removeEventListener(TEAM_CHAT_OPEN_EVENT, onOpen);
  }); // eslint-disable-line react-hooks/exhaustive-deps

  // Botão Voltar/Avançar do navegador (computador): vai para a aba e o funil da URL, sem recarregar nem mexer em mais nada
  useEffect(() => {
    const onPop = () => {
      if (!useHistoryNav()) return;
      try {
        const params = new URLSearchParams(window.location.search);
        const tab = params.get('tab');
        if (!isValidTab(tab)) return;
        setActiveTab(tab);
        const fid = params.get('funnel_id');
        setActiveFunnelId((tab === 'crm' || tab === 'post-sale-crm') && fid && isSafeEntityId(fid) ? fid : null);
        localStorage.setItem('bonomo_admin_active_tab', tab);
      } catch { /* ignore */ }
    };
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);

  const handleOpenLeadInWhatsApp = (requestedId: string, section?: 'followup' | 'won_missing' | 'tasks') => {
    // lead unido a outro: abre o principal, onde está a conversa
    const leadId = leads.find(l => l.id === requestedId)?.linkedParentId || requestedId;
    // Marketing puro não acessa o WhatsApp: abre o lead no funil
    if (!allowCommunication) { handleOpenLeadInFunnel(leadId); return; }
    setActiveWhatsAppLeadId(leadId);
    setActiveWhatsAppSearchQuery(''); // Mantém a busca limpa para não travar a lista de conversas em um único lead
    setActiveTab('whatsapp');
    try {
      localStorage.setItem('bonomo_admin_active_tab', 'whatsapp');
      localStorage.setItem('f5_wa_active_lead_id', leadId);
      if (section) {
        localStorage.setItem('f5_wa_open_section', section);
      }
      if (currentUser?.id) {
        localStorage.setItem(`f5_wa_selected_lead_${currentUser.id}`, leadId);
      }
      if (typeof window !== 'undefined') {
        const url = new URL(window.location.href);
        url.searchParams.set('tab', 'whatsapp');
        url.searchParams.set('lead_id', leadId);
        if (section) url.searchParams.set('section', section);
        writeUrl(url, true);
      }
    } catch { }
  };

  // Funil escolhido dentro do Funil comercial: fica na URL para o F5 voltar ao mesmo funil
  const selectCrmFunnel = (id: string | null) => {
    setActiveFunnelId(id);
    try {
      const url = new URL(window.location.href);
      if (id) url.searchParams.set('funnel_id', id); else { url.searchParams.delete('funnel_id'); url.searchParams.delete('lead_id'); }
      writeUrl(url, true);
    } catch { }
  };

  const handleOpenLeadFromTask = (leadId: string, section: 'followup' | 'tasks' = 'followup') => {
    handleOpenLeadInWhatsApp(leadId, section);
  };

  // Agenda e Visitas & Degustacoes abrem a ficha por cima da propria tela, sem ir para a caixa de entrada
  const [workspaceLeadId, setWorkspaceLeadId] = useState<string | null>(null);
  const workspaceLead = workspaceLeadId ? leads.find(l => l.id === workspaceLeadId) || null : null;
  const [popupLeadId, setPopupLeadId] = useState<string | null>(null);
  const popupLead = popupLeadId ? leads.find(l => l.id === popupLeadId) || null : null;
  const openLeadWorkspace = (leadId: string) => {
    if (leads.some(l => l.id === leadId)) { setWorkspaceLeadId(leadId); return; }
    // cadastro de cliente (pós-venda) abre no funil de pós-venda
    if (clients.some(c => c.id === leadId)) { handleOpenLeadInFunnel(leadId); return; }
    // perdido parado não vem na carga: busca pelo id antes de abrir
    void ensureLead(leadId).then(found => (found ? setWorkspaceLeadId(leadId) : handleOpenLeadFromTask(leadId)));
  };
  // Relatórios e listas completas precisam da base inteira: buscada uma vez, só quando uma dessas telas é aberta
  useEffect(() => { if (activeTab === 'crm') markFirstStep('pipeline'); }, [activeTab]);
  useEffect(() => { if (!LIGHT_LEAD_VIEWS.has(activeTab)) void loadColdLeads({ all: true }); }, [activeTab, scopedMasterId, loadColdLeads]);

  const handleOpenLeadInFunnel = (leadId: string, funnelId?: string) => {
    const targetLead = leads.find(l => l.id === leadId);
    const targetClient = !targetLead ? clients.find(c => c.id === leadId) : undefined;
    if (!targetLead && !targetClient) void ensureLead(leadId); // fora da carga inicial
    const targetFunnelId = funnelId || targetLead?.funnelId || targetClient?.funnelId || activeFunnelId;
    const isPostSale = Boolean(targetLead?.isClient || targetLead?.group === 'Pós-Venda' || targetClient);
    if (targetFunnelId) setActiveFunnelId(targetFunnelId);
    handleSelectTab(isPostSale ? 'post-sale-crm' : 'crm', targetFunnelId);
    setCrmOpenLeadId(leadId); // depois do handleSelectTab, que limpa o lead quando não há funil
  };

  // Busca e fichas: a pessoa achada abre na conversa (parceiro em Parceiros, os demais em Mensagens)
  const [partnerLeadId, setPartnerLeadId] = useState<string | null>(null);
  const openConversation = async (leadId: string, funnelId?: string) => {
    const known = leads.find(l => l.id === leadId);
    if (!known && !clients.some(c => c.id === leadId)) await ensureLead(leadId); // fora da carga inicial
    const home = funnels.find(f => f.id === (funnelId || known?.funnelId));
    if (home?.name === 'Colaboradores e Fornecedores' && canAccessPartners(accessUser)) {
      handleSelectTab('partners');
      setPartnerLeadId(leadId);
      return;
    }
    handleOpenLeadInWhatsApp(leadId);
  };

  // Central de notificações: clique marca como lida e leva ao destino resolvido pelo estado atual
  const openNotification = (n: AdminNotification) => {
    if (!n.id.startsWith('live:')) void notificationService.markRead([n.id]);
    const leadId: string | undefined = n.payload?.leadId || (n.entityType === 'lead' ? n.entityId : undefined);
    switch (n.type) {
      case 'new_opportunity':
        if (leadId) handleOpenLeadInFunnel(leadId, n.payload?.funnelId);
        break;
      case 'message':
        if (!allowCommunication) { handleSelectTab('notifications'); break; }
        if (leadId) handleOpenLeadInWhatsApp(leadId);
        break;
      case 'contract':
        // A tela de contratos abre o contrato pelo status atual (pendente na mesa de aprovação, aprovado no contrato)
        if (n.entityId) setOpenContractId(n.entityId);
        handleSelectTab('contracts');
        break;
      case 'task':
        if (leadId) handleOpenLeadFromTask(leadId, 'tasks'); else handleSelectTab('home');
        break;
      case 'appointment':
      case 'visit_tasting':
        handleSelectTab('post-sale-visits-tastings');
        break;
      case 'invite':
        openSpacePicker(); // a tela de espaços lista o convite com Aceitar e Recusar
        break;
      case 'support':
        handleToggleSupport();
        break;
      default:
        handleSelectTab('notifications');
    }
  };
  const notif = useNotificationCenter(currentUser?.id, openNotification);

  // PWA: liga o service worker e abre o que foi tocado na notificação do aparelho
  const openPushRef = useRef(openNotification);
  openPushRef.current = openNotification;
  useEffect(() => {
    if (!currentUser?.id) return;
    setupPwa();
    void syncPush();
    const open = (data: any) => {
      if (!data?.type) return;
      openPushRef.current({ ...data, id: data.notificationId || 'live:push', payload: data.payload || {} });
    };
    const url = new URL(window.location.href);
    const pending = url.searchParams.get('push');
    if (pending) {
      url.searchParams.delete('push');
      window.history.replaceState(window.history.state, '', url.toString());
      try { open(JSON.parse(pending)); } catch { /* endereço adulterado: ignora */ }
    }
    const onMessage = (e: MessageEvent) => { if (e.data?.type === 'f5-push-open') open(e.data.data); };
    navigator.serviceWorker?.addEventListener('message', onMessage);
    return () => navigator.serviceWorker?.removeEventListener('message', onMessage);
  }, [currentUser?.id]);

  // Qualquer troca para fora dos funis (inclusive as que não passam por handleSelectTab) esquece o funil aberto
  useEffect(() => {
    if (activeTab !== 'crm' && activeTab !== 'post-sale-crm' && activeFunnelId) setActiveFunnelId(null);
  }, [activeTab]); // eslint-disable-line react-hooks/exhaustive-deps

  // URL limpa depois de entrar: remove parâmetros de login/ativação (e-mail, token) e ids que não são do formato do sistema
  useEffect(() => {
    if (!currentUser?.id || typeof window === 'undefined') return;
    try {
      const url = new URL(window.location.href);
      let changed = false;
      ['admin', 'portal', 'login', 'activate', 'email', 'token', 'mode'].forEach(k => { if (url.searchParams.has(k)) { url.searchParams.delete(k); changed = true; } });
      ['lead_id', 'crm_lead_id', 'funnel_id', 'settings_funnel_id'].forEach(k => {
        const v = url.searchParams.get(k);
        if (v !== null && !isSafeEntityId(v)) { url.searchParams.delete(k); changed = true; }
      });
      const tabParam = url.searchParams.get('tab');
      if (tabParam !== null && !isValidTab(tabParam)) { url.searchParams.delete('tab'); changed = true; }
      if (changed) window.history.replaceState({}, '', url.pathname + (url.searchParams.toString() ? `?${url.searchParams.toString()}` : '') + url.hash);
    } catch { }
  }, [currentUser?.id]);

  // Rede de segurança dos avatares: foto que não carrega (link do WhatsApp expirado, arquivo removido)
  // vira o monograma com as iniciais, em qualquer tela do portal. Só vale para imagens pequenas (avatares/logos).
  useEffect(() => {
    const onImgError = (ev: Event) => {
      const img = ev.target;
      if (!(img instanceof HTMLImageElement) || img.dataset.f5Fallback === '1') return;
      const w = img.width || img.clientWidth || 0;
      const isRound = (el: Element | null) => Boolean(el && getComputedStyle(el).borderRadius.includes('50%'));
      if (!(isRound(img) || isRound(img.parentElement) || (w > 0 && w <= 96))) return;
      img.dataset.f5Fallback = '1';
      img.src = createMonogramAvatar(img.alt || '');
    };
    document.addEventListener('error', onImgError, true);
    return () => document.removeEventListener('error', onImgError, true);
  }, []);
  useEffect(() => { setUnreadNotifications(notif.unreadCount); }, [notif.unreadCount]);

  // Dynamic First Available Tab calculation (Audio 1 & 2)
  const getFirstAvailableTab = useCallback((): AdminTabType => {
    const effectiveUser = viewingAsCollaborator || currentUser;
    if (effectiveUser?.isDev) return 'home';

    const effectiveRole = effectiveUser?.role || 'master';
    // Mesma regra do menu lateral (antes divergiam: o menu mostrava o Pós-venda e esta trava expulsava da tela)
    const effectiveSectors = effectiveRole === 'master' ? ['comercial', 'pos_venda', 'gerencia', 'financeiro', 'marketing'] : accessSectorsOf(effectiveUser);

    const menuTabsInOrder: AdminTabType[] = [
      'home',
      'tasks',
      'post-sale-crm',
      'debutantes',
      'crm',
      'whatsapp',
      'leads',
      'followups',
      'dashboard',
      'venue-goals',
      'tv-mode',
      'surveys',
      'sources',
      'mql',
      'master-dashboard',
      'system-settings',
      'collaborators',
      'venues',
    ];

    for (const tab of menuTabsInOrder) {
      if (['crm', 'whatsapp', 'leads', 'followups'].includes(tab)) {
        if (!effectiveSectors.includes('comercial')) continue;
      }
      if (['post-sale-crm', 'debutantes'].includes(tab)) {
        if (!effectiveSectors.includes('pos_venda')) continue;
      }
      if (tab === 'master-dashboard' || tab === 'collaborators' || tab === 'venues' || tab === 'sources' || tab === 'mql' || tab === 'venue-goals' || tab === 'tv-mode' || tab === 'surveys') {
        if (effectiveRole !== 'master' && !effectiveSectors.includes('gerencia')) continue;
      }

      const flag = TAB_FEATURE_FLAG[tab];
      if (flag) {
        const st = getFeatureStatus(flag);
        if (st === 'active') return tab;
      } else {
        return tab;
      }
    }
    return effectiveSectors.includes('pos_venda') ? 'post-sale-crm' : 'home';
  }, [viewingAsCollaborator, currentUser, getFeatureStatus]);

  // Guarda de setores e telas proibidas durante visualização com os olhos de um colaborador ou perfil logado
  useEffect(() => {
    const effectiveUser = viewingAsCollaborator || currentUser;
    if (!effectiveUser) return;
    // Telas de desenvolvedor só para quem é dev (antes o Master abria colando ?tab=dev-... na URL)
    if (String(activeTab).startsWith('dev-') && !currentUser?.isDev) {
      handleSelectTab('home');
      return;
    }
    const effectiveRole = effectiveUser.role || 'master';
    if (effectiveRole === 'master' || effectiveUser.isDev) return;

    const effectiveSectors: string[] = accessSectorsOf(effectiveUser);

    // Financeiro: só Master, Diretoria e setor Financeiro (gerência não). Vale também para quem abre pela URL.
    if (String(activeTab).startsWith('finance') && !canAccessFinance(effectiveUser as any)) {
      handleSelectTab(getFirstAvailableTab());
      return;
    }
    const commercialTabs: AdminTabType[] = ['whatsapp', 'crm', 'leads', 'followups']; // o Dashboard é de todos
    const gerenciaTabs: AdminTabType[] = ['agentes-ia', 'system-settings', 'collaborators', 'venues', 'master-dashboard', 'sources', 'mql', 'venue-goals', 'work-schedule', 'produtividade', 'tv-mode', 'surveys', 'templates', 'dev-features', 'dev-users', 'dev-announcements', 'dev-support'];
    const posVendaTabs: AdminTabType[] = ['post-sale-crm', 'debutantes'];

    if (commercialTabs.includes(activeTab) && !effectiveSectors.includes('comercial')) {
      const fallback = getFirstAvailableTab();
      handleSelectTab(fallback);
    } else if (gerenciaTabs.includes(activeTab) && !effectiveSectors.includes('gerencia')) {
      const fallback = getFirstAvailableTab();
      handleSelectTab(fallback);
    } else if (posVendaTabs.includes(activeTab) && !effectiveSectors.includes('pos_venda')) {
      const fallback = getFirstAvailableTab();
      handleSelectTab(fallback);
    }
  }, [viewingAsCollaborator, currentUser, activeTab, getFirstAvailableTab]);

  // Audio 2: Redirecionamento automático se a aba ativa estiver desativada por feature flag
  useEffect(() => {
    if (!isInitialSyncComplete || (viewingAsCollaborator ? viewingAsCollaborator.isDev : currentUser?.isDev)) return;
    const flag = TAB_FEATURE_FLAG[activeTab];
    if (flag) {
      const status = getFeatureStatus(flag);
      if (status === 'disabled') {
        const fallback = getFirstAvailableTab();
        if (fallback !== activeTab) {
          setActiveTab(fallback);
          try { localStorage.setItem('bonomo_admin_active_tab', fallback); } catch { }
        }
      }
    }
  }, [isInitialSyncComplete, activeTab, currentUser?.isDev, viewingAsCollaborator, getFeatureStatus, getFirstAvailableTab]);

  // Listener para troca de aba disparada por componentes filhos
  useEffect(() => {
    const handleSwitchTab = (e: any) => {
      if (e.detail?.tab) {
        if (e.detail.tab === 'whatsapp' && e.detail.leadId) {
          handleOpenLeadInWhatsApp(e.detail.leadId);
        } else if ((e.detail.tab === 'post-sale-crm' || e.detail.tab === 'crm') && e.detail.funnelId) {
          // Redirecionamento para um funil especifico (ex.: "Funis relacionados" na ficha do cliente)
          handleSelectTab(e.detail.tab, e.detail.funnelId);
          if (e.detail.clientId) setOpenClientId(e.detail.clientId);
        } else if (e.detail.tab === 'contracts' && e.detail.contractId) {
          setOpenContractId(e.detail.contractId);
          setActiveTab('contracts');
          try { localStorage.setItem('bonomo_admin_active_tab', 'contracts'); } catch { }
        } else {
          setActiveTab(e.detail.tab);
          try { localStorage.setItem('bonomo_admin_active_tab', e.detail.tab); } catch { }
        }
      }
    };
    window.addEventListener('admin_switch_tab', handleSwitchTab);
    return () => window.removeEventListener('admin_switch_tab', handleSwitchTab);
  }, [handleOpenLeadInWhatsApp]);

  // 3 pontinhos das fichas: "Ver ficha do contato" e "Transformar em lead"
  const [promoteTarget, setPromoteTarget] = useState<PromoteTarget | null>(null);
  useEffect(() => {
    const onSheet = async (e: any) => {
      const { contactId, name, phone, venueId } = e.detail || {};
      const masterId = currentUser?.masterId || currentUser?.id || '';
      let id: string | undefined = contactId;
      if (!id && phone && masterId) {
        id = (await contactService.findExisting(masterId, { phones: [phone], venueId }))?.id
          || (await contactService.findOrCreateContact({ masterId, name, primaryPhone: phone, venueId })).contact.id;
      }
      if (!id) { toast.error('Esta ficha não tem contato com telefone.'); return; }
      setOpenContactId(id);
      handleSelectTab('contacts');
    };
    const onPromote = (e: any) => { if (e.detail?.phone) setPromoteTarget({ name: e.detail.name || 'Contato', phone: e.detail.phone }); };
    window.addEventListener('f5:open-contact-sheet', onSheet);
    window.addEventListener('f5:promote-to-lead', onPromote);
    return () => {
      window.removeEventListener('f5:open-contact-sheet', onSheet);
      window.removeEventListener('f5:promote-to-lead', onPromote);
    };
  });

  // Abrir o contato (Central de Contatos) a partir da ficha do lead
  useEffect(() => {
    const onOpenContact = (e: any) => {
      if (e.detail?.contactId) { setOpenContactId(e.detail.contactId); handleSelectTab('contacts'); }
    };
    window.addEventListener('admin_open_contact', onOpenContact);
    return () => window.removeEventListener('admin_open_contact', onOpenContact);
  });

  // Abrir um lead no funil a partir de telas filhas (ex.: detalhe da origem)
  useEffect(() => {
    const onOpenLead = (e: any) => {
      if (e.detail?.leadId) handleOpenLeadInFunnel(e.detail.leadId, e.detail.funnelId);
    };
    window.addEventListener('admin_open_lead', onOpenLead);
    return () => window.removeEventListener('admin_open_lead', onOpenLead);
  }); // sem dependencias: handleOpenLeadInFunnel e recriado a cada render

  // Selected announcement to view/re-read from notifications
  const [selectedAnnouncementDetail, setSelectedAnnouncementDetail] = useState<import('../../types/admin').SystemAnnouncement | null>(null);

  // Check for unread announcement directed at this user (Audio 6 & 7 + Audio 2 roles)
  const isUserTargetedByAnnouncement = useCallback((a: import('../../types/admin').SystemAnnouncement) => {
    if (!currentUser) return false;
    if (currentUser.isDev) return true;
    if (a.targetRoles && a.targetRoles.length > 0) {
      return a.targetRoles.includes(currentUser.role);
    }
    if (a.targetAudience === 'all') return true;
    if (a.targetAudience === 'masters' && currentUser.role === 'master') return true;
    return false;
  }, [currentUser]);

  // Aviso repetido: reaparece a cada abertura/atualização da página enquanto durar a janela; fechar vale só até recarregar
  const [sessionDismissed, setSessionDismissed] = useState<string[]>([]);
  const isRepeatingNow = (a: SystemAnnouncement) => Boolean(a.repeatHours) && Date.now() < new Date(a.createdAt).getTime() + (a.repeatHours as number) * 3_600_000;
  const unreadAnnouncement = React.useMemo(() => {
    if (!currentUser) return null;
    const mine = announcements.filter(isUserTargetedByAnnouncement);
    const repeating = mine.find(a => isRepeatingNow(a) && !sessionDismissed.includes(a.id));
    if (repeating) return repeating;
    return mine.find(a => {
      if (a.repeatHours) return false; // repetido: só pela regra acima (depois de vencido, não volta)
      const alreadyRead = a.readReceipts && a.readReceipts.some(r => r.userId === currentUser.id);
      return !alreadyRead;
    }) || null;
  }, [announcements, currentUser, isUserTargetedByAnnouncement, sessionDismissed]);

  const userAnnouncements = useMemo<SystemAnnouncement[]>(() => announcements.filter(isUserTargetedByAnnouncement), [announcements, isUserTargetedByAnnouncement]);
  const totalNotificationsCount = notif.unreadCount + (unreadAnnouncement ? 1 : 0) + (unreadSupportCount > 0 ? 1 : 0);

  // Removido handleOpenLeadFromTask redundante

  // Só depois de entrar: na tela de login o pré-carregamento baixava quase o sistema inteiro
  const signedIn = Boolean(currentUser);
  useEffect(() => { if (signedIn) preloadMainViews(); }, [signedIn]);

  // If not authenticated, show login view
  if (!currentUser) {
    return <AdminLoginView />;
  }

  // Central de Gestão: o admin da plataforma entra direto nela; o portal normal é o "espaço de testes" (conta própria)
  if (isPlatformAdmin && platformMode === 'console') {
    return (
      <div className={theme === 'light' ? 'admin-theme-light' : 'admin-theme-dark'}>
        <AppUpdateNotice />
        <React.Suspense fallback={<ModuleSkeleton />}><PlatformConsole onEnterTests={() => setPlatformMode('tests')} /></React.Suspense>
        {currentUser?.email && <SpaceGate userEmail={currentUser.email} />}
      </div>
    );
  }

  // Caixa da F5 dentro do sistema: a tela nasceu na Central, então aqui ganha a moldura e a rolagem
  const f5Cashflow = isF5Space && hasPlatformArea(platformAccess, 'finance')
    ? <div style={{ flex: 1, minHeight: 0, overflowY: 'auto', padding: '20px 24px 60px', boxSizing: 'border-box' }}><PlatformCashflowView /></div>
    : null;

  const renderContent = () => {

    // Se não há casas de festa cadastradas, a tela mandatória para Master é registrar a 1ª unidade (exceto Dev ou Configurações)
    const isDevSession = Boolean(currentUser?.isDev) || activeTab.startsWith('dev-');
    if (venues.length === 0 && !isDevSession && activeTab !== 'settings' && currentUser?.role === 'master') {
      // Só é conta nova depois que o banco respondeu; antes disso é carregamento, não cadastro
      if (!isInitialSyncComplete) return <ModuleSkeleton />;
      return (
        <AdminVenuesView
          onNavigateToFunnel={(funnelId: string) => {
            setActiveFunnelId(funnelId);
            setActiveTab('crm');
          }}
        />
      );
    }

    const flagId = TAB_FEATURE_FLAG[activeTab];
    if (flagId && !currentUser?.isDev) {
      const status = getFeatureStatus(flagId);
      if (status === 'coming_soon') {
        const fallback = getFirstAvailableTab();
        return (
          <ComingSoonOverlay
            featureTitle={activeTab.toUpperCase()}
            description={featureDescriptions[flagId]}
            onBack={() => {
              setActiveTab(fallback);
              try { localStorage.setItem('bonomo_admin_active_tab', fallback); } catch { }
            }}
          />
        );
      }
      if (status === 'disabled') {
        const fallback = getFirstAvailableTab();
        if (activeTab !== fallback) {
          setTimeout(() => {
            setActiveTab(fallback);
            try { localStorage.setItem('bonomo_admin_active_tab', fallback); } catch { }
          }, 0);
        }
        // Fallback imediato para evitar tela preta ou nula
        switch (fallback) {
          case 'crm':
            return (
              <AdminCrmKanbanView
                initialLeadId={crmOpenLeadId}
                activeFunnelId={activeFunnelId}
                onSelectFunnel={selectCrmFunnel}
                onLeadOpened={() => setCrmOpenLeadId(undefined)}
                onOpenLeadInWhatsApp={handleOpenLeadInWhatsApp}
              />
            );
          case 'debutantes':
            return <AdminDebutantesView onOpenDebutanteApp={(slug) => onOpenDebutanteApp(slug)} onOpenLead={handleOpenLeadFromTask} />;
          default:
            return (
              <AdminHomeView
                onOpenLead={handleOpenLeadFromTask}
                onNavigateTab={(tab) => handleSelectTab(tab)}
              />
            );
        }
      }
    }

    // Marketing puro não acessa Comunicação (WhatsApp, Mensagens Rápidas, Contatos)
    const blockedForUser =
      !isViewEnabled(entitlements, activeTab) ||
      (!allowCommunication && (activeTab === 'whatsapp' || activeTab === 'quick-messages' || activeTab === 'contacts')) ||
      ((activeTab === 'marketing-ads' || activeTab === 'sites') && !canUseMarketing(accessUser)) ||
      (activeTab === 'partners' && !canAccessPartners(accessUser)) ||
      (activeTab === 'marketplace' && !isAccountOwner) ||
      (activeTab === 'usage' && !isAccountOwner) ||
      (activeTab === 'diretoria' && !(isAccountOwner || isUserDirector(accessUser as any))) ||
      ((activeTab === 'produtividade' || activeTab === 'work-schedule') && !(isAccountOwner || isUserManager(accessUser as any)));
    if (blockedForUser) {
      return (
        <AdminHomeView
          onOpenLead={handleOpenLeadFromTask}
          onNavigateTab={(tab) => handleSelectTab(tab)}
        />
      );
    }

    switch (activeTab) {
      case 'my-goals':
        return <AdminMyGoalsView />;
      case 'assistente':
        return <FioreAssistantView />;
      case 'marketplace':
        return <AdminMarketplaceView />;
      case 'coming-soon':
        return <AdminComingSoonView />;
      case 'upgrade':
        return <AdminUpgradeView reason={upgradeReason} />;
      case 'usage':
        return <AdminUsageView />;
      case 'marketing-ads':
        return (
          <div style={{ maxWidth: 560, margin: '64px auto', padding: '0 20px', textAlign: 'center' }}>
            <h1 style={{ fontSize: '1.15rem', fontWeight: 800, color: 'var(--adm-text-title)', margin: '0 0 8px' }}>Anúncios</h1>
            <p style={{ fontSize: '0.86rem', color: 'var(--adm-text-muted)', margin: 0 }}>Em breve: campanhas e resultados dos anúncios.</p>
          </div>
        );
      case 'work-schedule':
        return (
          <React.Suspense fallback={<ModuleSkeleton />}>
            <AdminWorkScheduleView />
          </React.Suspense>
        );
      case 'produtividade':
        return (
          <React.Suspense fallback={<ModuleSkeleton />}>
            <AdminProductivityView onOpenLead={openLeadWorkspace} />
          </React.Suspense>
        );
      case 'diretoria':
        return (
          <React.Suspense fallback={<ModuleSkeleton />}>
            <AdminAppsView />
          </React.Suspense>
        );
      case 'agentes-ia':
        return (
          <AdminSystemSettingsView
            key="agentes"
            initialSection="agentes"
            onNavigateTab={(tab) => handleSelectTab(tab as any)}
            onNavigateToFunnel={(funnelId: string) => { setActiveFunnelId(funnelId); setActiveTab('crm'); }}
            onOpenLead={(leadId, where) => (where === 'chat' ? handleOpenLeadInWhatsApp(leadId) : handleOpenLeadInFunnel(leadId))}
          />
        );
      case 'home':
        return (
          <AdminHomeView
            onOpenLead={handleOpenLeadFromTask}
            onNavigateTab={(tab) => handleSelectTab(tab)}
          />
        );
      case 'agenda':
        return <AgendaView onOpenLead={openLeadWorkspace} onNavigateTab={(tab) => handleSelectTab(tab)} />;
      case 'tasks':
        return <AdminTasksWorkspaceView onOpenLead={handleOpenLeadFromTask} workspaceContext="all" />;
      case 'notifications':
        return (
          <div style={{ padding: '24px', maxWidth: '1000px', margin: '0 auto', width: '100%' }}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '20px' }}>
              <div>
                <h1 style={{ fontSize: '1.4rem', fontWeight: 800, color: 'var(--adm-text-title, #FFFFFF)', margin: 0 }}>
                  Central de Notificações
                </h1>
                <p style={{ margin: '4px 0 0 0', color: 'var(--adm-text-muted, #94A3B8)', fontSize: '0.85rem' }}>
                  Comunicados globais, prazos de tarefas e pendências da sua equipe.
                </p>
              </div>
              <span style={{
                backgroundColor: 'rgba(var(--brand-rgb, 59, 130, 246), 0.15)',
                color: 'var(--brand-light, #60A5FA)',
                padding: '4px 12px',
                borderRadius: '6px',
                fontSize: '0.78rem',
                fontWeight: 700,
              }}>
                {totalNotificationsCount} notificações
              </span>
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
              {/* Comunicados Gerais da Gestão */}
              {userAnnouncements.length > 0 && (
                <div style={{
                  backgroundColor: 'var(--adm-bg-card, #111C2E)',
                  border: '1px solid var(--adm-border, rgba(255, 255, 255, 0.08))',
                  borderRadius: '10px',
                  padding: '18px 20px',
                }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '12px', color: 'var(--brand, #14A9D7)', fontWeight: 700, fontSize: '0.9rem' }}>
                    <Megaphone size={16} />
                    Comunicados da Gestão
                  </div>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
                    {userAnnouncements.map(ann => (
                      <div
                        key={ann.id}
                        onClick={() => setSelectedAnnouncementDetail(ann)}
                        style={{
                          padding: '12px 14px',
                          borderRadius: '8px',
                          backgroundColor: 'rgba(var(--brand-rgb, 20, 169, 215), 0.08)',
                          border: '1px solid rgba(var(--brand-rgb, 20, 169, 215), 0.25)',
                          cursor: 'pointer',
                        }}
                      >
                        <div style={{ fontSize: '0.86rem', fontWeight: 700, color: 'var(--brand, #14A9D7)' }}>
                          {ann.title}
                        </div>
                        <div style={{ fontSize: '0.80rem', color: 'var(--adm-text-muted, #94A3B8)', marginTop: '4px' }}>
                          {ann.content}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* Mensagens de Suporte */}
              {unreadSupportCount > 0 && (
                <div
                  onClick={handleToggleSupport}
                  style={{
                    backgroundColor: 'rgba(239, 68, 68, 0.08)',
                    border: '1px solid rgba(239, 68, 68, 0.25)',
                    borderRadius: '10px',
                    padding: '16px 20px',
                    cursor: 'pointer',
                    display: 'flex',
                    alignItems: 'center',
                    gap: '12px',
                  }}
                >
                  <Headset size={20} color="#EF4444" />
                  <div>
                    <div style={{ fontWeight: 700, color: '#EF4444', fontSize: '0.88rem' }}>
                      Nova resposta no Suporte Técnico
                    </div>
                    <div style={{ fontSize: '0.80rem', color: 'var(--adm-text-muted, #94A3B8)', marginTop: '2px' }}>
                      Você possui {unreadSupportCount} mensagem(ns) não lida(s). Clique para abrir a central.
                    </div>
                  </div>
                </div>
              )}

              {/* Central de notificações (tarefas, mensagens, contratos, oportunidades, compromissos) */}
              <AdminNotificationsList
                items={notif.items}
                prefs={notif.prefs}
                onOpen={openNotification}
                onMarkAllRead={() => { void notif.markAllRead(); }}
                onTogglePref={(patch) => { void notif.updatePrefs({ ...notif.prefs, ...patch }, currentUser?.masterId || currentUser?.id || ''); }}
              />
              {(currentUser?.isDev || ['master', 'admin', 'gerencia'].includes(currentUser?.role || '')) && (
                <NotificationDiagnostics onSendTest={() => { void notif.sendTest(currentUser?.masterId || currentUser?.id || ''); }} />
              )}

            </div>
          </div>
        );
      case 'quick-messages':
        return <AdminQuickMessagesView />;
      case 'catalog':
        return <AdminCatalogView key="catalog" area="comercial" />;
      case 'post-sale-catalog':
        return <AdminCatalogView key="post-sale-catalog" area="pos_venda" />;
      case 'team-calendar':
        return <AdminTasksWorkspaceView onOpenLead={handleOpenLeadFromTask} workspaceContext="all" />;
      case 'dashboard':
        return (
          <AdminDashboardView
            onNavigateTab={(tab) => handleSelectTab(tab)}
            onOpenLead={openLeadWorkspace}
          />
        );
      case 'crm':
        return (
          <AdminCrmKanbanView
            initialLeadId={crmOpenLeadId}
            activeFunnelId={activeFunnelId}
            onSelectFunnel={selectCrmFunnel}
            onLeadOpened={() => setCrmOpenLeadId(undefined)}
            onOpenLeadInWhatsApp={handleOpenLeadInWhatsApp}
          />
        );
      case 'contacts':
        return (
          <AdminContactsView
            initialContactId={openContactId}
            onInitialContactOpened={() => setOpenContactId(null)}
            onNavigateTab={(tab, params) => {
              if (tab === 'whatsapp' && params?.phone) {
                setActiveWhatsAppSearchQuery(params.phone);
                handleSelectTab('whatsapp');
              } else {
                handleSelectTab(tab);
              }
            }}
            onOpenLead={(leadId, funnelId) => {
              handleOpenLeadInFunnel(leadId, funnelId);
            }}
          />
        );
      case 'leads':
        return (
          <AdminLeadsListView
            onOpenLead={(leadId) => handleOpenLeadInFunnel(leadId)}
            onNavigateFunnel={(funnelId) => {
              setActiveFunnelId(funnelId);
              handleSelectTab('crm', funnelId);
            }}
          />
        );
      case 'contracts':
        return (
          <AdminContractsView
            onNavigateTab={(tab, params) => handleSelectTab(tab, params)}
            onOpenLead={(leadId, funnelId) => {
              if (funnelId) setActiveFunnelId(funnelId);
              handleSelectTab('crm', funnelId);
              setCrmOpenLeadId(leadId);
            }}
            onOpenContractKanban={(_contractId, funnelId, clientId) => {
              if (funnelId) setActiveFunnelId(funnelId);
              if (clientId) setOpenClientId(clientId);
              handleSelectTab('post-sale-crm', funnelId);
            }}
            initialContractId={openContractId}
            onInitialContractOpened={() => setOpenContractId(null)}
          />
        );
      case 'followups':
        return <AdminTasksWorkspaceView onOpenLead={handleOpenLeadFromTask} workspaceContext="all" />;
      case 'whatsapp':
        return (
          <WhatsAppFirstConnect>
          <AdminWhatsAppWorkspaceView
            initialLeadId={activeWhatsAppLeadId || undefined}
            searchQuery={activeWhatsAppSearchQuery}
            onLeadOpened={() => {
              setActiveWhatsAppLeadId(null);
            }}
            onClose={() => {
              setActiveWhatsAppLeadId(null);
              setActiveWhatsAppSearchQuery('');
              try {
                localStorage.removeItem('f5_wa_active_lead_id');
                if (currentUser?.id) {
                  localStorage.removeItem(`f5_wa_selected_lead_${currentUser.id}`);
                }
                if (typeof window !== 'undefined') {
                  const url = new URL(window.location.href);
                  url.searchParams.delete('lead_id');
                  window.history.replaceState({}, '', url.toString());
                }
              } catch { }
            }}
          />
          </WhatsAppFirstConnect>
        );
      case 'partners': {
        // Parceiros: conversas com colaboradores e fornecedores (vem dos Contatos; o funil que guarda as conversas fica oculto)
        const partnerFunnel = funnels.find(f => f.name === 'Colaboradores e Fornecedores');
        return partnerFunnel ? (
          <AdminWhatsAppWorkspaceView
            key={partnerFunnel.id}
            activeFunnelId={partnerFunnel.id}
            initialLeadId={partnerLeadId || undefined}
            onLeadOpened={() => setPartnerLeadId(null)}
            searchQuery={activeWhatsAppSearchQuery}
            onClose={() => handleSelectTab('home')}
          />
        ) : (
          <div style={{ padding: 32, color: '#94A3B8', fontSize: 14 }}>
            Ainda não há conversas com parceiros. Elas aparecem aqui quando um colaborador ou fornecedor cadastrado nos Contatos escreve para a empresa.
          </div>
        );
      }
      case 'post-sale-crm':
        return (
          <AdminPostSaleKanbanView
            initialClientId={openClientId}
            onClientOpened={() => setOpenClientId(null)}
            initialFunnelId={activeFunnelId}
            onSelectFunnel={(id) => {
              setActiveFunnelId(id);
              if (id) {
                try { localStorage.setItem('f5_active_funnel_id', id); } catch { }
              }
            }}
            onOpenDebutanteApp={(slug) => onOpenDebutanteApp(slug)}
            onOpenLead={handleOpenLeadFromTask}
          />
        );
      case 'post-sale-clients':
        return (
          <AdminClientsListView
            onOpenLead={(id) => handleOpenLeadInFunnel(id)}
            onNavigateFunnel={(funnelId) => {
              setActiveFunnelId(funnelId);
              handleSelectTab('post-sale-crm', funnelId);
            }}
          />
        );
      case 'vip-journey':
        return <AdminVipJourneyUnifiedView onOpenDebutanteApp={(slug) => onOpenDebutanteApp(slug)} onOpenLead={handleOpenLeadFromTask} />;
      case 'post-sale-appointments':
        return <AdminTasksWorkspaceView onOpenLead={handleOpenLeadFromTask} workspaceContext="appointments" />;
      case 'post-sale-visits-tastings':
        return <AdminTasksWorkspaceView onOpenLead={openLeadWorkspace} workspaceContext="visits_tastings" onNavigateTab={(tab) => handleSelectTab(tab as any)} />;
      case 'team':
        return <TeamChatView />;
      case 'sources':
        return <AdminSourcesView />;
      case 'sites':
        return <SitesView />;
      case 'mql':
        return <AdminMqlConfigView />;
      case 'system-settings':
        return (
          <AdminSystemSettingsView
            onOpenLead={(leadId, where) => (where === 'chat' ? handleOpenLeadInWhatsApp(leadId) : handleOpenLeadInFunnel(leadId))}
            initialSection="workspace"
            onNavigateTab={(tab) => handleSelectTab(tab as any)}
            onNavigateToFunnel={(funnelId: string) => {
              setActiveFunnelId(funnelId);
              setActiveTab('crm');
            }}
          />
        );
      case 'venues':
        return (
          <AdminSystemSettingsView
            onOpenLead={(leadId, where) => (where === 'chat' ? handleOpenLeadInWhatsApp(leadId) : handleOpenLeadInFunnel(leadId))}
            initialSection="workspace"
            onNavigateTab={(tab) => handleSelectTab(tab as any)}
            onNavigateToFunnel={(funnelId: string) => {
              setActiveFunnelId(funnelId);
              setActiveTab('crm');
            }}
          />
        );
      case 'collaborators':
        return (
          <AdminSystemSettingsView
            onOpenLead={(leadId, where) => (where === 'chat' ? handleOpenLeadInWhatsApp(leadId) : handleOpenLeadInFunnel(leadId))}
            initialSection="colaboradores"
            onNavigateTab={(tab) => handleSelectTab(tab as any)}
            onNavigateToFunnel={(funnelId: string) => {
              setActiveFunnelId(funnelId);
              setActiveTab('crm');
            }}
          />
        );
      case 'debutantes':
        if (currentUser?.role === 'sdr' || currentUser?.role === 'closer' || currentUser?.role === 'crm') {
          return (
            <AdminCrmKanbanView
              initialLeadId={crmOpenLeadId}
              activeFunnelId={activeFunnelId}
              onSelectFunnel={(id) => setActiveFunnelId(id)}
              onLeadOpened={() => setCrmOpenLeadId(undefined)}
            />
          );
        }
        return (
          <AdminDebutantesView
            onOpenDebutanteApp={(slug) => onOpenDebutanteApp(slug)}
            onOpenLead={handleOpenLeadFromTask}
            onNavigateTab={(tab) => handleSelectTab(tab as any)}
          />
        );
      case 'finance':
        return <AdminFinanceView section="geral" />;
      case 'finance-approval':
        return <AdminFinanceView section="aprovacao" />;
      case 'finance-calendar':
        // Só no espaço da F5 é o caixa da Central; numa casa de festas, sempre o calendário dela
        return f5Cashflow || <FinanceCalendarView />;
      case 'finance-payables':
        return <AdminFinanceView section="soon" soonTitle="Contas a pagar" soonText="Lançamento de contas a pagar, custos fixos e variáveis, recorrências (aluguel, folha) e rateio de custo entre festas." />;
      case 'finance-cashflow':
        if (f5Cashflow) return f5Cashflow;
        return <AdminFinanceView section="soon" soonTitle="Fluxo de caixa" soonText="Entradas e saídas realizadas e projetadas até 2031, por casa, com a liquidação líquida do cartão." />;
      case 'finance-dre':
        return <AdminFinanceView section="soon" soonTitle="DRE" soonText="Demonstração do resultado por casa e por mês, com análise vertical e horizontal e exportação em PDF e Excel." />;
      case 'finance-settings':
        return f5Cashflow || <FinanceFixedCostsView />;
      case 'venue-goals':
        return <AdminVenueGoalsView />;
      case 'tv-mode':
        return <React.Suspense fallback={<ModuleSkeleton />}><AdminTvView /></React.Suspense>;
      case 'surveys':
        return <AdminSurveysView />;
      case 'master-dashboard':
        return <AdminMasterDashboardView />;
      case 'sla-settings':
        return <AdminVenueGoalsView initialTab="sla" />;
      case 'benefits':
        return <AdminBenefitsCatalogView onBack={() => handleSelectTab('debutantes')} />;
      case 'templates':
        return <AdminJourneysConfigView onBack={() => handleSelectTab('debutantes')} />;
      case 'appointments':
        return <AdminAppointmentsView />;
      case 'venue-events':
        return <AdminVenueEventsView />;
      case 'settings':
        return (
          <AdminUserSettingsView
            onBack={() => handleSelectTab('home')}
            sidebarMode={sidebarMode}
            onChangeSidebarMode={changeSidebarMode}
            notifPrefs={notif.prefs}
            onUpdateNotifPrefs={(patch) => { void notif.updatePrefs({ ...notif.prefs, ...patch }, currentUser?.masterId || currentUser?.id || ''); }}
          />
        );
      case 'dev-features':
        if (!currentUser?.isDev) return <AdminHomeView onOpenLead={handleOpenLeadFromTask} onNavigateTab={(tab) => handleSelectTab(tab)} />;
        return <AdminDevFeatureFlagsView />;
      case 'dev-users':
        if (!currentUser?.isDev) return <AdminHomeView onOpenLead={handleOpenLeadFromTask} onNavigateTab={(tab) => handleSelectTab(tab)} />;
        return <AdminDevUsersManagerView />;
      case 'dev-announcements':
        if (!currentUser?.isDev) return <AdminHomeView onOpenLead={handleOpenLeadFromTask} onNavigateTab={(tab) => handleSelectTab(tab)} />;
        return <AdminDevAnnouncementsView />;
      case 'dev-support':
        if (!currentUser?.isDev) return <AdminHomeView onOpenLead={handleOpenLeadFromTask} onNavigateTab={(tab) => handleSelectTab(tab)} />;
        return <AdminDevSupportView />;
      default:
        return (
          <AdminHomeView
            onOpenLead={handleOpenLeadFromTask}
            onNavigateTab={(tab) => setActiveTab(tab)}
          />
        );
    }
  };

  return (
    <>
    {myBrand?.accentColor && <style>{brandCss(myBrand.accentColor)}</style>}
    <div className={`admin-portal ${theme === 'light' ? 'admin-theme-light' : 'admin-theme-dark'}`} style={{
      display: 'flex',
      height: 'var(--f5-vh, 100dvh)',
      maxHeight: 'var(--f5-vh, 100dvh)',
      overflow: 'hidden',
      background: 'var(--adm-bg-app)',
      color: 'var(--adm-text-body)',
      fontFamily: "'Inter', sans-serif",
      position: 'relative',
    }}>
      {/* Barra de Progresso Luminosa Global (YouTube / GitHub top loader) */}
      {isRefreshing && (
        <div style={{
          position: 'fixed',
          top: 0,
          left: 0,
          right: 0,
          height: '3px',
          zIndex: 99999,
          background: 'linear-gradient(90deg, var(--brand, #14A9D7), #10B981, #06B6D4, var(--brand, #14A9D7))',
          backgroundSize: '200% 100%',
          animation: 'f5TopLoader 1s linear infinite',
          boxShadow: '0 0 12px rgba(var(--brand-rgb, 20, 169, 215), 0.9)',
          pointerEvents: 'none',
        }}>
          <style>{`
            @keyframes f5TopLoader {
              0% { background-position: 100% 0; }
              100% { background-position: -100% 0; }
            }
          `}</style>
        </div>
      )}
      {dataLoadFailed && loadedVenues.length === 0 && (
        <div role="alertdialog" style={{ position: 'fixed', inset: 0, zIndex: 99995, background: 'var(--adm-bg-card)', display: 'grid', placeItems: 'center', padding: 24, textAlign: 'center' }}>
          <div style={{ maxWidth: 380, display: 'flex', flexDirection: 'column', gap: 12, alignItems: 'center' }}>
            <div style={{ fontSize: '1.1rem', fontWeight: 800, color: 'var(--adm-text-title)' }}>Não foi possível carregar os seus dados</div>
            <div style={{ fontSize: '0.86rem', color: 'var(--adm-text-muted)' }}>Nada foi apagado. Verifique a internet e tente de novo.</div>
            <button type="button" onClick={() => window.location.reload()} style={{ padding: '10px 20px', borderRadius: 10, border: 0, background: 'var(--adm-accent)', color: 'var(--brand-on, #fff)', fontWeight: 800, fontFamily: 'inherit', cursor: 'pointer' }}>Tentar de novo</button>
          </div>
        </div>
      )}
      {/* Pop-up de Comunicado Geral no Primeiro Acesso (Audio 6 & 7) */}
      {(unreadAnnouncement || selectedAnnouncementDetail) && (
        <AdminAnnouncementModal
          announcement={selectedAnnouncementDetail || unreadAnnouncement!}
          onDismiss={() => {
            if (unreadAnnouncement && (!selectedAnnouncementDetail || selectedAnnouncementDetail.id === unreadAnnouncement.id)) {
              markAnnouncementAsRead(unreadAnnouncement.id);
              if (unreadAnnouncement.repeatHours) setSessionDismissed(prev => [...prev, unreadAnnouncement.id]);
            }
            setSelectedAnnouncementDetail(null);
          }}
        />
      )}

      {/* Desktop Sidebar */}
      {isSmartSidebar ? (
        <div className="admin-desktop-sidebar">
          {/* Faixa invisível na borda esquerda: encostar o mouse abre o menu por cima do conteúdo */}
          <div
            aria-hidden="true"
            onMouseEnter={scheduleSmartOpen}
            onMouseLeave={() => { if (!isSmartSidebarOpen) clearSmartTimers(); }}
            style={{ position: 'fixed', top: 0, left: 0, bottom: 0, width: '8px', zIndex: 1190 }}
          />
          {isSmartSidebarOpen && (
            <div
              onMouseEnter={clearSmartTimers}
              onMouseLeave={scheduleSmartClose}
              className="f5-fade-in"
              style={{ position: 'fixed', top: 0, left: 0, bottom: 0, zIndex: 1200, boxShadow: '12px 0 40px rgba(0, 0, 0, 0.35)' }}
            >
              <AdminSidebar
                activeTab={activeTab}
                activeFunnelId={activeFunnelId}
                onSelectTab={(tab, funnelId) => {
                  handleSelectTab(tab, funnelId);
                  setIsMobileSidebarOpen(false);
                  clearSmartTimers();
                  setIsSmartSidebarOpen(false);
                }}
                onOpenSettings={() => {
                  handleSelectTab('settings');
                  clearSmartTimers();
                  setIsSmartSidebarOpen(false);
                }}
                isCollapsed={false}
              />
            </div>
          )}
        </div>
      ) : (
        <div className="admin-desktop-sidebar" style={{ height: '100dvh', flexShrink: 0, overflow: 'hidden' }}>
          <AdminSidebar
            activeTab={activeTab}
            activeFunnelId={activeFunnelId}
            onSelectTab={(tab, funnelId) => {
              handleSelectTab(tab, funnelId);
              setIsMobileSidebarOpen(false);
            }}
            onOpenSettings={() => handleSelectTab('settings')}
            isCollapsed={isSidebarCollapsed}
            onToggleCollapse={toggleSidebarCollapse}
          />
        </div>
      )}

      {/* Mobile Full Screen Menu Overlay */}
      {isMobileSidebarOpen && <div aria-hidden onClick={() => setIsMobileSidebarOpen(false)} style={{ position: 'fixed', inset: 0, zIndex: 9998, background: 'rgba(0,0,0,0.5)' }} />}
      {isMobileSidebarOpen && (
        <AdminSidebar
          activeTab={activeTab}
          activeFunnelId={activeFunnelId}
          onSelectTab={(tab, funnelId) => {
            handleSelectTab(tab, funnelId);
            setIsMobileSidebarOpen(false);
          }}
          onOpenSettings={() => {
            setIsMobileSidebarOpen(false);
            handleSelectTab('settings');
          }}
          onCloseMobile={() => setIsMobileSidebarOpen(false)}
          isMobileOverlay={true}
        />
      )}

      {/* Main Content Body */}
      {entitlements.deletion_scheduled_for && entitlements.billing?.state === 'closed' && <AccountDeletionLock scheduledFor={entitlements.deletion_scheduled_for} />}
      {!isPlatformAdmin && entitlements.billing?.state === 'blocked' && (entitlements.billing.reason === 'blocked' || entitlements.billing.reason === 'canceled') && <BillingLock billing={entitlements.billing} onLogout={logout} />}
      {currentUser?.email && <SpaceGate userEmail={currentUser.email} />}
      <ProfileSetupModal />
      <OnboardingCover />
      <LoginSuccessOverlay />
      {!isPlatformAdmin && currentUser && <LegalGate onLogout={logout} />}
      {!isPlatformAdmin && currentUser && <TrialEndGate isOwner={String(currentUser.role).toLowerCase() === 'master'} onLogout={logout} />}
      <PlanLimitNotice />
      {!isPlatformAdmin && <PushPrompt />}
      <main className="admin-portal-main" style={{
        flex: 1,
        minWidth: 0,
        marginLeft: 0,
        display: 'flex',
        flexDirection: 'column',
        height: 'var(--f5-vh, 100dvh)',
        maxHeight: 'var(--f5-vh, 100dvh)',
        overflow: 'hidden',
        background: 'var(--adm-bg-app)',
        boxSizing: 'border-box',
      }}>
        <AppUpdateNotice />
        <SpecialistAgendaNotice onConfigure={() => { try { sessionStorage.setItem('f5_open_availability', '1'); } catch { /* segue sem a memória */ } window.dispatchEvent(new CustomEvent('admin_switch_tab', { detail: { tab: 'agenda' } })); window.dispatchEvent(new CustomEvent('f5:open-availability-config')); }} />
        {!isPlatformAdmin && (entitlements.billing?.state === 'warning' || (entitlements.billing?.state === 'blocked' && entitlements.billing.reason !== 'blocked' && entitlements.billing.reason !== 'canceled')) && <BillingBanner billing={entitlements.billing} />}
        {!isPlatformAdmin && entitlements.deletion_scheduled_for && entitlements.billing?.state !== 'closed' && <CancelNotice scheduledFor={entitlements.deletion_scheduled_for} onUndo={() => { void privacyService.cancelDeletion().then(() => window.location.reload()).catch(() => undefined); }} />}
        {!isPlatformAdmin && <LimitBanner />}
        {!isPlatformAdmin && <TestBadge />}
        {/* Top Header Bar (Fixed & Always Black #0B090E as specified in Audio 1) */}
        <header className={viewPrefs.hideTopbar ? 'admin-portal-header f5-autohide' : 'admin-portal-header'} style={{
          position: 'sticky',
          top: 0,
          width: '100%',
          height: '64px',
          flexShrink: 0,
          background: '#0B090E',
          borderBottom: '1px solid rgba(255, 255, 255, 0.08)',
          padding: '0 24px',
          // Grade: breadcrumb | busca | ações. As laterais nunca ficam menores que o conteúdo; a busca encolhe (150-340px) em vez de ficar por baixo dos botões.
          display: 'grid',
          gridTemplateColumns: 'minmax(max-content, 1fr) minmax(150px, 340px) minmax(max-content, 1fr)',
          alignItems: 'center',
          zIndex: 1000,
          boxSizing: 'border-box',
          gap: '12px',
        }}>
          {/* Left: Mobile Toggle & Responsive Session Breadcrumb */}
          <div style={{ display: 'flex', alignItems: 'center', gap: '14px', minWidth: 0 }}>
            {/* Mobile Hamburger */}
            <button
              className="admin-mobile-menu-btn"
              onClick={() => setIsMobileSidebarOpen(!isMobileSidebarOpen)}
              style={{
                background: '#141118',
                border: '1px solid rgba(212, 175, 55, 0.25)',
                color: '#FFFFFF',
                borderRadius: '8px',
                padding: '8px',
                cursor: 'pointer',
                display: 'none',
                alignItems: 'center',
                justifyContent: 'center',
              }}
            >
              {isMobileSidebarOpen ? <X size={18} /> : <Menu size={18} />}
            </button>

            {/* Menu inteligente: o logo F5 no topo também abre/fecha o menu (trackpad, toque, teclado) */}
            {isSmartSidebar && (
              <button
                type="button"
                className="admin-smart-menu-logo"
                onClick={() => { clearSmartTimers(); setIsSmartSidebarOpen(o => !o); }}
                title="Abrir menu (ou encoste o mouse na borda esquerda)"
                aria-label="Abrir menu"
                aria-expanded={isSmartSidebarOpen}
                style={{ background: 'transparent', border: 'none', padding: '4px', margin: '0 2px 0 -8px', cursor: 'pointer', display: 'flex', alignItems: 'center', flexShrink: 0 }}
              >
                {myBrand ? <BrandMark brand={myBrand} size={26} /> : <img src="/f5_mark.webp" alt="F5" style={{ width: '26px', height: '26px', objectFit: 'contain', display: 'block' }} />}
              </button>
            )}

            {/* Dynamic Breadcrumbs */}
            {(() => {
              const activeFunnel = funnels.find(f => f.id === activeFunnelId);
              let category = 'Meu dia';
              let title = 'Início';

              if (venues.length === 0 && isInitialSyncComplete && activeTab !== 'dev-features' && activeTab !== 'dev-users' && activeTab !== 'settings') {
                category = 'Inicialização';
                title = isEventsSegment(entitlements) ? 'Registrar Primeira Casa de Festas' : 'Registrar primeiro negócio';
              } else if (!isViewEnabled(entitlements, activeTab)) { category = 'Meu dia'; title = 'Início'; }
              else if (activeTab === 'home') { category = 'Meu dia'; title = 'Início'; }
              else if (activeTab === 'agenda') { category = 'Meu dia'; title = 'Agenda'; }
              else if (activeTab === 'tasks') { category = 'Meu dia'; title = 'Tarefas'; }
              else if (activeTab === 'notifications') { category = 'Meu dia'; title = 'Notificações'; }
              else if (activeTab === 'team') { category = 'Meu dia'; title = 'Equipe'; }
              else if (activeTab === 'team-calendar') { category = 'Meu dia'; title = 'Agenda'; }
              else if (activeTab === 'contacts') { category = 'Comercial'; title = 'Central de Contatos'; }
              else if (activeTab === 'crm') { category = 'Comercial'; title = activeFunnel ? `Funil • ${activeFunnel.name}` : 'Pipeline'; }
              else if (activeTab === 'dashboard') { category = 'Comercial'; title = 'Dashboard Comercial'; }
              else if (activeTab === 'contracts') { category = 'Operação'; title = 'Central de Contratos'; }
              else if (activeTab === 'whatsapp') { category = 'Ferramentas'; title = 'Mensagens'; }
              else if (activeTab === 'quick-messages') { category = 'Ferramentas'; title = 'Mensagens Rápidas'; }
              else if (activeTab === 'followups') { category = 'Ferramentas'; title = 'Central de Tarefas'; }
              else if (activeTab === 'catalog') { category = 'Comercial'; title = 'Produtos e Serviços'; }
              else if (activeTab === 'post-sale-catalog') { category = 'Operação'; title = 'Produtos e Serviços'; }
              else if (activeTab === 'post-sale-crm') { category = 'Operação'; title = 'Pós-venda'; }
              else if (activeTab === 'debutantes') { category = 'Operação'; title = 'App Aniversariantes'; }
              else if (activeTab === 'vip-journey') { category = 'Operação'; title = 'Jornada VIP'; }
              else if (activeTab === 'post-sale-visits-tastings') { category = 'Comercial'; title = 'Agendamentos'; }
              else if (activeTab === 'post-sale-appointments') { category = 'Operação'; title = 'Compromissos'; }
              else if (activeTab === 'venue-events') { category = 'Operação'; title = 'Agenda de Eventos'; }
              else if (activeTab === 'master-dashboard') { category = 'Gerência'; title = 'Dashboard Gerência'; }
              else if (activeTab === 'marketing-ads') { category = 'Marketing'; title = 'Anúncios'; }
              else if (activeTab === 'diretoria') { category = 'Diretoria'; title = 'Aplicativos'; }
              else if (activeTab === 'produtividade') { category = 'Gerência'; title = 'Produtividade'; }
              else if (activeTab === 'work-schedule') { category = 'Gerência'; title = 'Escala de trabalho'; }
              else if (activeTab === 'agentes-ia') { category = 'Configurações'; title = 'Avatares'; }
              else if (activeTab === 'system-settings') { category = 'Configurações'; title = 'Negócios, Colaboradores e Avatares'; }
              else if (activeTab === 'collaborators') { category = 'Configurações'; title = 'Colaboradores'; }
              else if (activeTab === 'venues') { category = 'Configurações'; title = 'Negócios'; }
              else if (activeTab === 'venue-goals') { category = 'Gerência'; title = 'Metas'; }
              else if (activeTab === 'surveys') { category = 'Gerência'; title = 'Pesquisa'; }
              else if (activeTab === 'finance') { category = 'Financeiro'; title = 'Visão geral'; }
              else if (activeTab === 'finance-approval') { category = 'Financeiro'; title = 'Aprovação'; }
              else if (activeTab === 'finance-calendar') { category = 'Financeiro'; title = 'Calendário'; }
              else if (activeTab === 'finance-payables') { category = 'Financeiro'; title = 'Contas a pagar'; }
              else if (activeTab === 'finance-cashflow') { category = 'Financeiro'; title = 'Fluxo de caixa'; }
              else if (activeTab === 'finance-dre') { category = 'Financeiro'; title = 'DRE'; }
              else if (activeTab === 'finance-settings') { category = 'Financeiro'; title = 'Saídas fixas'; }
              else if (activeTab === 'sources') { category = 'Gerência'; title = 'Origens'; }
              else if (activeTab === 'sites') { category = 'Marketing'; title = 'Site e páginas'; }
              else if (activeTab === 'mql') { category = 'Gerência'; title = 'Qualificação'; }
              else if (activeTab === 'benefits') { category = 'Operação'; title = 'Catálogo de Prêmios'; }
              else if (activeTab === 'templates') { category = 'Operação'; title = 'Jornadas VIP'; }
              else if (activeTab === 'settings') { category = 'Configurações'; title = 'Conta & Preferências'; }
              else if (activeTab === 'dev-features') { category = 'Desenvolvedor'; title = 'Feature Flags'; }
              else if (activeTab === 'dev-users') { category = 'Desenvolvedor'; title = 'Gestão de Usuários'; }
              else if (activeTab === 'dev-announcements') { category = 'Desenvolvedor'; title = 'Comunicados Globais'; }
              else if (activeTab === 'dev-support') { category = 'Desenvolvedor'; title = 'Central de Suporte'; }

              if (activeTab === 'crm' || activeTab === 'post-sale-crm') {
                const isCrm = activeTab === 'crm';
                const catLabel = isCrm ? 'COMERCIAL' : 'PÓS-VENDA';
                const currentFunnelObj = activeFunnelId
                  ? funnels.find(f => f.id === activeFunnelId)
                  : null;
                const displayTitle = currentFunnelObj?.name || 'Central de Funis';
                const listFunnels = isCrm
                  ? funnels.filter(f => !f.isPostSale)
                  : funnels.filter(f => f.isPostSale && f.name !== 'Colaboradores e Fornecedores');

                return (
                  <div ref={breadcrumbFunnelDropdownRef} style={{ position: 'relative', display: 'flex', alignItems: 'center', gap: '8px', whiteSpace: 'nowrap' }}>
                    <span style={{ fontSize: '0.72rem', color: 'var(--brand, #14A9D7)', fontWeight: 800, textTransform: 'uppercase', letterSpacing: '0.5px' }}>
                      {catLabel}
                    </span>
                    <span style={{ color: 'rgba(255, 255, 255, 0.3)', fontSize: '0.8rem' }}>/</span>
                    <button
                      type="button"
                      onClick={() => setIsBreadcrumbFunnelDropdownOpen(!isBreadcrumbFunnelDropdownOpen)}
                      style={{
                        background: 'transparent',
                        border: 'none',
                        padding: '2px 6px',
                        borderRadius: '6px',
                        cursor: 'pointer',
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: '6px',
                        color: '#FFFFFF',
                        transition: 'background 0.15s ease',
                      }}
                      onMouseEnter={(e) => e.currentTarget.style.background = 'rgba(255, 255, 255, 0.08)'}
                      onMouseLeave={(e) => e.currentTarget.style.background = 'transparent'}
                    >
                      <h1 style={{ fontSize: '0.96rem', fontWeight: 900, color: '#FFFFFF', margin: 0, letterSpacing: '-0.2px' }}>
                        {displayTitle}
                      </h1>
                      <ChevronDown
                        size={14}
                        style={{
                          color: 'var(--brand, #14A9D7)',
                          transform: isBreadcrumbFunnelDropdownOpen ? 'rotate(180deg)' : 'none',
                          transition: 'transform 0.15s ease',
                        }}
                      />
                    </button>

                    {/* Popover Dropdown de Seleção de Funil */}
                    {isBreadcrumbFunnelDropdownOpen && (
                      <div
                        style={{
                          position: 'absolute',
                          top: 'calc(100% + 10px)',
                          left: '0',
                          zIndex: 99999,
                          minWidth: '240px',
                          maxWidth: '300px',
                          background: '#141118',
                          border: '1px solid rgba(var(--brand-rgb, 20, 169, 215), 0.35)',
                          borderRadius: '12px',
                          boxShadow: '0 16px 40px rgba(0,0,0,0.85), 0 0 20px rgba(var(--brand-rgb, 20, 169, 215), 0.15)',
                          padding: '6px',
                          display: 'flex',
                          flexDirection: 'column',
                          gap: '3px',
                          animation: 'fadeIn 0.12s ease-out',
                        }}
                        onClick={(e) => e.stopPropagation()}
                      >
                        <div style={{
                          padding: '4px 8px 6px',
                          fontSize: '0.66rem',
                          fontWeight: 800,
                          color: 'var(--brand, #14A9D7)',
                          textTransform: 'uppercase',
                          letterSpacing: '0.04em',
                          borderBottom: '1px solid rgba(255, 255, 255, 0.08)',
                          marginBottom: '2px',
                        }}>
                          {isCrm ? 'Funis Comerciais' : 'Funis de Pós-Venda'}
                        </div>

                        <div style={{ maxHeight: '320px', overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: '2px' }}>
                          {groupFunnelsByVenue(listFunnels, venues).map((grp, gi) => (
                          <React.Fragment key={grp.venueId}>
                            <div style={{ display: 'flex', alignItems: 'center', gap: '6px', padding: gi > 0 ? '8px 8px 3px' : '3px 8px 3px', marginTop: gi > 0 ? '4px' : 0, borderTop: gi > 0 ? '1px solid rgba(255, 255, 255, 0.08)' : 'none', fontSize: '0.64rem', fontWeight: 800, color: 'rgba(255, 255, 255, 0.55)', textTransform: 'uppercase', letterSpacing: '0.04em' }}>
                              <Building2 size={11} />
                              <span style={{ whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{grp.venueName}</span>
                            </div>
                          {grp.funnels.map(f => {
                            const isActive = currentFunnelObj?.id === f.id;
                            return (
                              <button
                                key={f.id}
                                type="button"
                                onClick={() => {
                                  setActiveFunnelId(f.id);
                                  handleSelectTab(isCrm ? 'crm' : 'post-sale-crm', f.id);
                                  setIsBreadcrumbFunnelDropdownOpen(false);
                                }}
                                style={{
                                  display: 'flex',
                                  alignItems: 'center',
                                  justifyContent: 'space-between',
                                  gap: '8px',
                                  padding: '7px 10px',
                                  borderRadius: '7px',
                                  background: isActive ? 'rgba(var(--brand-rgb, 20, 169, 215), 0.18)' : 'transparent',
                                  border: 'none',
                                  color: isActive ? 'var(--brand, #14A9D7)' : '#FFFFFF',
                                  fontSize: '0.76rem',
                                  fontWeight: isActive ? 800 : 500,
                                  cursor: 'pointer',
                                  textAlign: 'left',
                                  width: '100%',
                                  transition: 'background 0.1s ease',
                                }}
                                onMouseEnter={(e) => {
                                  if (!isActive) e.currentTarget.style.background = 'rgba(255, 255, 255, 0.06)';
                                }}
                                onMouseLeave={(e) => {
                                  if (!isActive) e.currentTarget.style.background = 'transparent';
                                }}
                              >
                                <span style={{ whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                                  {f.name}
                                </span>
                                {isActive && <Check size={13} color="var(--brand, #14A9D7)" style={{ flexShrink: 0 }} />}
                              </button>
                            );
                          })}
                          </React.Fragment>
                          ))}
                        </div>

                        <div style={{ borderTop: '1px solid rgba(255, 255, 255, 0.08)', marginTop: '4px', paddingTop: '4px' }}>
                          <button
                            type="button"
                            onClick={() => {
                              setActiveFunnelId(null);
                              handleSelectTab(isCrm ? 'crm' : 'post-sale-crm', null);
                              setIsBreadcrumbFunnelDropdownOpen(false);
                            }}
                            style={{
                              display: 'flex',
                              alignItems: 'center',
                              gap: '6px',
                              padding: '6px 10px',
                              borderRadius: '7px',
                              background: 'transparent',
                              border: 'none',
                              color: 'rgba(255, 255, 255, 0.65)',
                              fontSize: '0.72rem',
                              fontWeight: 700,
                              cursor: 'pointer',
                              width: '100%',
                              textAlign: 'left',
                            }}
                            onMouseEnter={(e) => {
                              e.currentTarget.style.color = '#FFFFFF';
                              e.currentTarget.style.background = 'rgba(255, 255, 255, 0.06)';
                            }}
                            onMouseLeave={(e) => {
                              e.currentTarget.style.color = 'rgba(255, 255, 255, 0.65)';
                              e.currentTarget.style.background = 'transparent';
                            }}
                          >
                            <Layers size={13} />
                            <span>Ver todos os funis (Central)</span>
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                );
              }

              if (activeTab === 'benefits' || activeTab === 'templates') {
                const subTitle = activeTab === 'benefits' ? 'Catálogo de Prêmios' : 'Jornadas VIP';
                return (
                  <div style={{ display: 'flex', alignItems: 'center', gap: '8px', whiteSpace: 'nowrap' }}>
                    <span style={{ fontSize: '0.72rem', color: 'var(--brand, #14A9D7)', fontWeight: 800, textTransform: 'uppercase', letterSpacing: '0.5px' }}>
                      Pós-Venda
                    </span>
                    <span style={{ color: 'rgba(255, 255, 255, 0.3)', fontSize: '0.8rem' }}>/</span>
                    <button
                      type="button"
                      onClick={() => handleSelectTab('debutantes')}
                      style={{
                        background: 'transparent',
                        border: 'none',
                        padding: 0,
                        color: 'rgba(255, 255, 255, 0.75)',
                        fontSize: '0.82rem',
                        fontWeight: 700,
                        cursor: 'pointer',
                        display: 'inline-flex',
                        alignItems: 'center',
                        transition: 'color 0.15s ease',
                      }}
                      onMouseEnter={(e) => e.currentTarget.style.color = '#FFFFFF'}
                      onMouseLeave={(e) => e.currentTarget.style.color = 'rgba(255, 255, 255, 0.75)'}
                    >
                      App Aniversariante
                    </button>
                    <span style={{ color: 'rgba(255, 255, 255, 0.3)', fontSize: '0.8rem' }}>/</span>
                    <h1 style={{ fontSize: '0.96rem', fontWeight: 900, color: '#FFFFFF', margin: 0, letterSpacing: '-0.2px' }}>
                      {subTitle}
                    </h1>
                  </div>
                );
              }

              return (
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px', whiteSpace: 'nowrap' }}>
                  <span style={{ fontSize: '0.72rem', color: 'var(--brand, #14A9D7)', fontWeight: 800, textTransform: 'uppercase', letterSpacing: '0.5px' }}>
                    {category}
                  </span>
                  <span style={{ color: 'rgba(255, 255, 255, 0.3)', fontSize: '0.8rem' }}>/</span>
                  <h1 style={{ fontSize: '0.96rem', fontWeight: 900, color: '#FFFFFF', margin: 0, letterSpacing: '-0.2px' }}>
                    {title}
                  </h1>
                </div>
              );
            })()}
          </div>

          {/* Center: Barra de Busca (coluna central da grade do header) */}
          <div style={{
            width: '100%',
            minWidth: 0,
            display: 'flex',
            justifyContent: 'center',
            zIndex: 10,
          }}>
            <AdminGlobalSearch
              activeTab={activeTab}
              activeFunnelId={activeFunnelId}
              onNavigateTab={(tab, funnelId, params) => {
                if (funnelId) setActiveFunnelId(funnelId);
                if (params?.contractId) setOpenContractId(params.contractId);
                if (params?.clientId) setOpenClientId(params.clientId);
                handleSelectTab(tab, funnelId);
                if (tab === 'whatsapp' && params?.phone) {
                  setActiveWhatsAppSearchQuery(params.phone);
                }
              }}
              onOpenLead={(leadId, funnelId) => {
                void openConversation(leadId, funnelId);
              }}
              onOpenContact={(contactId) => {
                setOpenContactId(contactId);
                handleSelectTab('contacts');
              }}
              onFilterFunnelLeads={(query) => {
                if (typeof window !== 'undefined') {
                  const evt = new CustomEvent('f5_crm_filter_query', { detail: { query } });
                  window.dispatchEvent(evt);
                }
              }}
            />
          </div>

          {/* Right Header Actions: Conversas Fixadas + Indicador de Espectador */}
          <div className="admin-header-right" style={{ display: 'flex', alignItems: 'center', gap: '10px', justifyContent: 'flex-end', justifySelf: 'end', flexShrink: 0, zIndex: 11 }}>
            {viewingAsCollaborator && (
              <div
                onClick={() => setViewingAsCollaborator(null)}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: '6px',
                  background: 'rgba(var(--brand-rgb, 20, 169, 215), 0.18)',
                  border: '1px solid var(--brand, #14A9D7)',
                  borderRadius: '20px',
                  padding: '4px 10px',
                  cursor: 'pointer',
                  boxShadow: '0 0 10px rgba(var(--brand-rgb, 20, 169, 215), 0.3)',
                  transition: 'background-color 0.15s ease, border-color 0.15s ease, color 0.15s ease, box-shadow 0.15s ease, opacity 0.15s ease, transform 0.15s ease',
                }}
                title={`Visualizando como: ${viewingAsCollaborator.name}. Clique para sair da visão.`}
              >
                <Eye size={13} color="var(--brand, #14A9D7)" />
                <span style={{ fontSize: '0.74rem', color: '#FFFFFF', fontWeight: 700 }}>
                  {viewingAsCollaborator.name.split(' ')[0]}
                </span>
                <X size={12} color="var(--brand, #14A9D7)" />
              </div>
            )}
            <span className="admin-hide-on-mobile" style={{ display: 'contents' }}><PinnedTeamChats /></span>
            {allowCommunication && <PinnedChatsBar onOpenLead={handleOpenLeadInFunnel} />}
          </div>
        </header>

        {/* Celular: faixa solida atras da barra de status (o conteudo nunca passa por baixo dela) */}
        <div className="f5-mobile-statusbar" aria-hidden="true" />

        {/* Área de Conteúdo (Content Area) */}
        <div
          className="f5-content-area"
          data-area="area-de-conteudo"
          style={{
            flex: 1,
            overflowY: (activeTab === 'whatsapp' || activeTab === 'crm' || activeTab === 'team') ? 'hidden' : 'auto',
            overflowX: 'hidden',
            background: 'var(--adm-bg-app)',
            height: 'calc(100dvh - 64px)',
            display: 'flex',
            flexDirection: 'column',
            position: 'relative',
          }}
        >
          <AdminErrorBoundary fallbackTab="home" onResetTab={() => setActiveTab('home')}>
            {/* Troca de tela com esmaecimento em CSS puro (antes o framer animava a árvore inteira enquanto ela montava) */}
            <div
              key={activeTab}
              className="f5-fade-in"
              style={{ flex: 1, minHeight: 0, minWidth: 0, display: 'flex', flexDirection: 'column' }}
            >
              <React.Suspense fallback={<ModuleSkeleton />}>{renderContent()}</React.Suspense>
              {/* Celular: espaco no fim para o ultimo item nao ficar atras da barra flutuante */}
              {!(activeTab === 'whatsapp' || activeTab === 'crm' || activeTab === 'team') && (
                <div className="f5-mobile-scroll-end" aria-hidden="true" />
              )}
            </div>
          </AdminErrorBoundary>
        </div>

        {/* Celular: navegacao inferior estilo WhatsApp (some com conversa aberta e com o menu aberto) */}
        {!isMobileSidebarOpen && (
          <nav className="admin-mobile-bottom-nav" aria-label="Navegação principal">
            {([
              { id: 'home', label: 'Início', Icon: Home },
              ...(allowCommunication ? [{ id: 'whatsapp', label: 'Mensagens', Icon: MessageCircle }] : []),
              { id: 'agenda', label: 'Agenda', Icon: CalendarDays },
              { id: 'team', label: 'Equipe', Icon: Users },
            ] as { id: string; label: string; Icon: any }[]).map(({ id, label, Icon }) => (
              <button key={id} type="button" onClick={() => handleSelectTab(id as any)} className={activeTab === id ? 'is-active' : ''}>
                <Icon size={22} />
                <span>{label}</span>
              </button>
            ))}
            <button type="button" onClick={() => setIsMobileSidebarOpen(true)}>
              <SafeAvatar src={accessUser?.avatarUrl} name={accessUser?.name || 'Você'} size={24} />
              <span>Você</span>
            </button>
          </nav>
        )}
      </main>

      {/* Global Modals */}
      <AdminDebutanteModal
        isOpen={isNewDebutanteModalOpen}
        onClose={() => setIsNewDebutanteModalOpen(false)}
      />

      {!currentUser?.isDev && (
        <AdminSupportWidget
          isOpen={isSupportModalOpen}
          onClose={() => setIsSupportModalOpen(false)}
          onMarkRead={() => {
            const now = Date.now();
            setLastSupportReadAt(now);
            try {
              localStorage.setItem('bonomo_last_support_read_at', String(now));
            } catch { }
          }}
        />
      )}


      <style>{`
        @media (max-width: 900px) {
          .admin-desktop-sidebar {
            display: none !important;
          }
          .admin-desktop-collaborator-switcher {
            display: none !important;
          }
          .admin-portal-header {
            padding: 0 12px !important;
            gap: 8px !important;
            grid-template-columns: auto minmax(0, 1fr) auto !important;
          }
          .admin-mobile-menu-btn {
            display: flex !important;
          }
          .admin-smart-menu-logo {
            display: none !important;
          }
          .admin-header-search {
            max-width: 100% !important;
            margin: 0 !important;
          }
        }
        .f5-mobile-statusbar, .f5-mobile-scroll-end { display: none; }
        .admin-mobile-bottom-nav {
          display: none; position: fixed; left: 14px; right: 14px; bottom: calc(8px + env(safe-area-inset-bottom, 0px)); z-index: 900;
          height: 64px; padding: 5px; gap: 2px; border-radius: 32px; box-sizing: border-box;
          background: rgba(30, 30, 36, 0.42);
          -webkit-backdrop-filter: blur(24px) saturate(180%); backdrop-filter: blur(24px) saturate(180%);
          border: 1px solid rgba(255,255,255,0.14);
          box-shadow: 0 10px 30px rgba(0,0,0,0.28), inset 0 1px 0 rgba(255,255,255,0.10);
        }
        body.admin-theme-light .admin-mobile-bottom-nav {
          background: rgba(255, 255, 255, 0.55); border-color: rgba(255,255,255,0.7);
          box-shadow: 0 10px 30px rgba(15,23,42,0.16), inset 0 1px 0 rgba(255,255,255,0.9);
        }
        .admin-mobile-bottom-nav button {
          flex: 1; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 2px; height: 100%;
          background: transparent; border: none; border-radius: 27px; color: rgba(255,255,255,0.72); font-size: 11px; font-weight: 600; cursor: pointer;
          -webkit-tap-highlight-color: transparent; transition: background-color 0.18s ease, color 0.18s ease;
        }
        body.admin-theme-light .admin-mobile-bottom-nav button { color: rgba(15,23,42,0.62); }
        .admin-mobile-bottom-nav button.is-active { color: #FFFFFF; background: rgba(255,255,255,0.16); }
        body.admin-theme-light .admin-mobile-bottom-nav button.is-active { color: #0F172A; background: rgba(15,23,42,0.08); }
        body[data-f5-fullscreen="1"] .admin-mobile-bottom-nav { display: none !important; }
        @media (max-width: 768px) {
          .admin-hide-on-mobile { display: none !important; }
          .admin-portal-header { height: calc(64px + env(safe-area-inset-top, 0px)) !important; padding-top: env(safe-area-inset-top, 0px) !important; padding-left: max(12px, env(safe-area-inset-left, 0px)) !important; padding-right: max(12px, env(safe-area-inset-right, 0px)) !important; }
          .f5-content-area { height: auto !important; min-height: 0; flex: 1 1 0 !important; }
          .admin-mobile-bottom-nav { display: flex; }
          .admin-portal-header { display: none !important; }
          :root { --f5-nav-space: calc(84px + env(safe-area-inset-bottom, 0px)); }
          body[data-f5-fullscreen="1"] { --f5-nav-space: 0px; }
          .f5-mobile-statusbar { display: block; flex-shrink: 0; height: env(safe-area-inset-top, 0px); background: var(--adm-bg-app); }
          .f5-content-area { padding-top: 0 !important; padding-bottom: 0 !important; box-sizing: border-box; }
          .f5-mobile-scroll-end { display: block; flex-shrink: 0; height: var(--f5-nav-space); }
        }
        @media (max-width: 768px) and (display-mode: standalone) {
          /* App instalado: o texto da barra de status do iOS e sempre branco; no tema claro a faixa fica escura para ele aparecer */
          body.admin-theme-light .f5-mobile-statusbar { background: #0B090E; }
          .admin-mobile-menu-btn { display: none !important; }
          .admin-header-right { min-width: 0 !important; max-width: 62vw; overflow-x: auto; flex-shrink: 1 !important; scrollbar-width: none; }
          .admin-header-right::-webkit-scrollbar { display: none; }
        }
      `}</style>
    </div>
    {workspaceLead && (
      <React.Suspense fallback={null}>
        <LeadWorkspaceModal
          items={[{ key: workspaceLead.id, leadId: workspaceLead.id, funnelId: workspaceLead.funnelId, title: workspaceLead.name || workspaceLead.phone || 'Lead' }]}
          onClose={() => setWorkspaceLeadId(null)}
          bare
        />
      </React.Suspense>
    )}
    <StageRequirementsModal onFill={openLeadWorkspace} />
    <AdminLeadDetailModal isOpen={Boolean(popupLead)} lead={popupLead} onClose={() => setPopupLeadId(null)} />
    <AgentReturnPrompt />
    <AgentPausePrompt />
    {promoteTarget && (
      <PromoteToLeadModal target={promoteTarget} onClose={() => setPromoteTarget(null)}
        onDone={leadId => { setPromoteTarget(null); handleOpenLeadInWhatsApp(leadId); }} />
    )}
      <FloatingChatDock autoHide={['whatsapp', 'crm', 'post-sale-crm'].includes(String(activeTab))} />
    </>
  );
};
