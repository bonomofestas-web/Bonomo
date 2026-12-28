import { isDemoAccount } from '../../demo/demoMode';
import { SmartVenueLogo } from '../common/SmartVenueLogo';
import { useMyBranding } from '../../services/brandingService';
import { BrandLogos, BrandMark } from '../common/LoginBrand';
import { isModuleEnabled, isViewEnabled } from '../../utils/entitlements';
import { useAgentSnapshot } from './aiAgents/agentStore';
import { canAccessFinance, isUserDirector, canUseCommunication, canUseMarketing, accessSectorsOf, isUserManager } from '../../utils/accessPermissions';
import React, { useLayoutEffect, useState, useRef, useEffect, useMemo, useCallback } from 'react';
import { useJobRoleCatalog } from '../../hooks/useJobRoleCatalog';
import { motion } from 'motion/react';
import { Activity,
  Tv,
  LayoutDashboard, Building2, Users, Target, SquareKanban, Trophy,
  CheckSquare, Home, DollarSign, SlidersHorizontal,
  ChevronRight, ChevronLeft,
  ChevronDown, Globe,
  Sparkles, Radio, Compass, ClipboardList,
  ShieldCheck, Star, X, AlertTriangle, Sliders, Headset, Settings,
  Gift, Calendar, CalendarCheck2, GripVertical, UserCheck, Zap,
  Contact as ContactIcon, Repeat, FileCheck2, LogOut, MessageSquare, BarChart3,
  CalendarDays, LayoutGrid, Megaphone, ShoppingBag, ArrowLeftRight, Rocket, Plus, } from 'lucide-react';
import { openSpacePicker } from './spaces/SpaceGate';
import { askUpgrade } from '../../utils/upgrade';
import { spaceService, type MySpace } from '../../services/spaceService';
import { purgeAllTenantStorage } from '../../context/AdminStateContext';
import { useTeamChatUnreadTotal } from '../../services/teamChatStore';
import { SafeAvatar } from './SafeAvatar';
import { NotificationBell } from './notifications/NotificationBell';
import { IcpTargetUserIcon } from './IcpTargetUserIcon';
import { renderFunnelOrStageIcon } from '../../utils/funnelIconLibrary';
import { useAdminState } from '../../context/AdminStateContext';
import { type FeatureFlagId, type Venue, type CommercialFunnel } from '../../types/admin';
import { getLeadPendingWaitingTime } from '../../utils/leadSorting';
import { MenuPresetBar } from './AdminMenuPresetBar';
import { useMenuPreset } from '../../hooks/useMenuPreset';
import { useMyGoals } from '../../hooks/useMyGoals';
import { fioreService } from '../../services/fioreService';

export type AdminTabType =
  | 'home'
  | 'produtividade'
  | 'agenda'
  | 'tasks'
  | 'quick-messages'
  | 'team-calendar'
  | 'dashboard'
  | 'crm'
  | 'contacts'
  | 'leads'
  | 'contracts'
  | 'followups'
  | 'whatsapp'
  | 'post-sale-crm'
  | 'post-sale-clients'
  | 'vip-journey'
  | 'post-sale-appointments'
  | 'post-sale-visits-tastings'
  | 'partners'
  | 'venue-events'
  | 'team'
  | 'sources'
  | 'sites'
  | 'mql'
  | 'sla-settings'
  | 'debutantes'
  | 'venue-goals'
  | 'tv-mode'
  | 'surveys'
  | 'finance'
  | 'finance-approval'
  | 'finance-payables'
  | 'finance-cashflow'
  | 'finance-calendar'
  | 'finance-dre'
  | 'finance-settings'
  | 'master-dashboard'
  | 'system-settings'
  | 'venues'
  | 'benefits'
  | 'collaborators'
  | 'templates'
  | 'appointments'
  | 'notifications'
  | 'settings'
  | 'dev-features'
  | 'dev-users'
  | 'dev-announcements'
  | 'dev-support'
  | 'marketing-ads'
  | 'my-goals'
  | 'diretoria'
  | 'agentes-ia'
  | 'assistente'
  | 'marketplace'
  | 'coming-soon'
  | 'changelog'
  | 'upgrade'
  | 'usage';

interface AdminSidebarProps {
  activeTab: AdminTabType;
  activeFunnelId?: string | null;
  onSelectTab: (tab: AdminTabType, funnelId?: string | null) => void;
  onOpenSettings?: () => void;
  onCloseMobile?: () => void;
  isMobileOverlay?: boolean;
  isCollapsed?: boolean;
  onToggleCollapse?: () => void;
}

/** Cor com transparência (a cor pode ser a variável da marca). */
const alpha = (c: string, pct: number) => `color-mix(in srgb, ${c} ${pct}%, transparent)`;

export const AdminSidebar: React.FC<AdminSidebarProps> = ({
  activeTab,
  activeFunnelId,
  onSelectTab,
  onCloseMobile,
  isMobileOverlay = false,
  isCollapsed = false,
  onToggleCollapse,
}) => {
  const {
    currentUser,
    logout,
    venues,
    activeVenueId,
    setActiveVenueId,
    funnels,
    leads,
    hasUnconfiguredSources,
    unconfiguredSourcesCount,
    unindexedLeadsCount,
    getFeatureStatus,
    collaborators,
    viewingAsCollaborator,
    setViewingAsCollaborator,
    refreshAllData,
    userPinnedFunnelIds,
    reorderPinnedFunnels,
    announcements,
    entitlements,
    postSaleMode,
    isInitialSyncComplete,
    isPlatformAdmin,
    scopedMasterId,
  } = useAdminState();
  // Marca própria: a logo do cliente no lugar da F5
  const myBrand = useMyBranding(scopedMasterId);
  // Diretoria: só o Master nativo (ou dev), fora do modo "olhar com olhos" de colaborador
  const isAccountOwner = Boolean(currentUser && (currentUser.role === 'master' || currentUser.isDev) && !viewingAsCollaborator);
  // seção Diretoria: dono da conta e qualquer cargo do setor Diretoria (inclusive criado à mão)
  // Conta Fundador não usa Uso nem Marketplace (valem para os demais planos)
  const isFounderPlan = entitlements?.plan_code === 'fundador';
  // Marketplace: não vale para Fundador nem para a conta da Gestão. Uso: some quando nenhum limite se aplica (tudo ilimitado).
  const showMarketplace = !isFounderPlan && !isPlatformAdmin;
  const hasAnyLimit = Object.values(entitlements?.limits || {}).some(v => v != null);
  const showUsage = !isFounderPlan && !isPlatformAdmin && hasAnyLimit;
  // Espaços de trabalho: aparecem no seletor de unidades quando a pessoa tem mais de um (ou é da Gestão)
  const [mySpaces, setMySpaces] = useState<MySpace[]>([]);
  const [switchingSpace, setSwitchingSpace] = useState<string | null>(null);
  useEffect(() => { void spaceService.mySpaces().then(setMySpaces).catch(() => setMySpaces([])); }, [currentUser?.email]);
  const hasSpaceChoices = mySpaces.length > 1;
  // Criar espaço próprio só com vaga no plano (sem plano o limite é 0; com plano, no mínimo 1)
  const wsLimit = entitlements?.limits?.workspaces;
  const canAddSpace = wsLimit === null || (typeof wsLimit === 'number' && wsLimit > mySpaces.filter(sp => sp.role === 'master' && sp.kind !== 'traffic_manager').length);
  const goPlatform = (mode: 'console' | 'tests') => { window.dispatchEvent(new CustomEvent('f5:platform-mode', { detail: mode })); setIsVenueDropdownOpen(false); };
  const canSeeDirectorate = isAccountOwner || isUserDirector((viewingAsCollaborator || currentUser) as any);
  const { titleOf: roleTitleOf } = useJobRoleCatalog(currentUser?.masterId || currentUser?.id);

  const [isRefreshingLogo, setIsRefreshingLogo] = useState(false);

  const handleLogoRefresh = async () => {
    if (isRefreshingLogo) return;
    setIsRefreshingLogo(true);
    try {
      if (refreshAllData) {
        await refreshAllData();
      }
    } catch { }
    setTimeout(() => {
      setIsRefreshingLogo(false);
    }, 650);
  };

  // Mensagens não lidas do chat da equipe (estado global do teamChatStore)
  const teamChatUnread = useTeamChatUnreadTotal();

  // Contagem de conversas de WhatsApp pendentes aguardando resposta para o usuário logado
  const myPendingConversationsCount = useMemo(() => {
    if (!currentUser || !leads || leads.length === 0) return 0;
    const currentUserId = currentUser.id;
    const currentUserNameLower = (currentUser.name || '').trim().toLowerCase();

    const collabIdSet = new Set((collaborators || []).map(c => c.id));
    if (currentUserId) collabIdSet.add(currentUserId);

    let count = 0;
    for (const lead of leads) {
      const isAssignedToMe =
        lead.sdrId === currentUserId ||
        lead.closerId === currentUserId ||
        (lead.assignedTo && lead.assignedTo.trim().toLowerCase() === currentUserNameLower);

      if (!isAssignedToMe) continue;

      const waitTime = getLeadPendingWaitingTime(lead, collabIdSet);
      if (waitTime > 0) {
        count++;
      }
    }
    return count;
  }, [currentUser, leads, collaborators]);

  const [isVenueDropdownOpen, setIsVenueDropdownOpen] = useState(false);
  const venueDropdownRef = useRef<HTMLDivElement>(null);
  const [draggedFunnelId, setDraggedFunnelId] = useState<string | null>(null);
  const [dragOverFunnelId, setDragOverFunnelId] = useState<string | null>(null);

  // Popover / Flyout flutuante para setores quando o menu está recuado (isCollapsed)
  const [collapsedSectorFlyout, setCollapsedSectorFlyout] = useState<'comercial' | 'pos_venda' | 'gerencia' | null>(null);
  const [flyoutPosition, setFlyoutPosition] = useState<{ top: number; left: number } | null>(null);
  const flyoutCloseTimerRef = useRef<any>(null);

  // Popover flutuante para o seletor de casas de festa na barra recuada
  const [venuePopoverPos, setVenuePopoverPos] = useState<{ top: number; left: number } | null>(null);

  // Tooltip customizado do F5 System para botões na barra recuada
  const [customTooltip, setCustomTooltip] = useState<{ text: string; top: number; left: number } | null>(null);

  // Seções recolhíveis (accordion) no menu aberto
  const [collapsedSections, setCollapsedSections] = useState<Record<string, boolean>>({ noticias: true });
  // Celular: busca no menu (substitui o Ctrl K, que nao existe no mobile)
  const [menuQuery] = useState('');

  const toggleSection = (sectionKey: string) => {
    setCollapsedSections(prev => ({
      ...prev,
      [sectionKey]: !prev[sectionKey]
    }));
  };

  const handleSectorButtonTrigger = (e: React.MouseEvent, sector: 'comercial' | 'pos_venda' | 'gerencia', mode: 'open' | 'toggle' = 'toggle') => {
    if (flyoutCloseTimerRef.current) clearTimeout(flyoutCloseTimerRef.current);
    setCustomTooltip(null);
    const rect = e.currentTarget.getBoundingClientRect();
    setFlyoutPosition({ top: Math.max(12, rect.top - 6), left: rect.right + 8 });
    // Passar o mouse sempre ABRE; só o clique alterna (antes o hover também alternava e fechava o menu sozinho)
    setCollapsedSectorFlyout(prev => (mode === 'open' ? sector : (prev === sector ? null : sector)));
  };

  // Submenu sempre dentro da tela: mede a altura depois de abrir e sobe o quanto for preciso
  const flyoutRef = useRef<HTMLDivElement | null>(null);
  const [flyoutTopAdjusted, setFlyoutTopAdjusted] = useState<number | null>(null);
  useLayoutEffect(() => {
    if (!collapsedSectorFlyout || !flyoutPosition || !flyoutRef.current) { setFlyoutTopAdjusted(null); return; }
    const h = flyoutRef.current.offsetHeight;
    const maxTop = Math.max(12, window.innerHeight - h - 12);
    setFlyoutTopAdjusted(Math.min(flyoutPosition.top, maxTop));
  }, [collapsedSectorFlyout, flyoutPosition]);


  const handleSectorFlyoutMouseEnter = () => {
    if (flyoutCloseTimerRef.current) clearTimeout(flyoutCloseTimerRef.current);
    setCustomTooltip(null);
  };

  const handleSectorFlyoutMouseLeave = () => {
    flyoutCloseTimerRef.current = setTimeout(() => {
      setCollapsedSectorFlyout(null);
    }, 220);
  };

  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      const target = e.target as HTMLElement;
      if (collapsedSectorFlyout && !target.closest('[data-sector-flyout="true"]') && !target.closest('[data-sector-btn="true"]')) {
        setCollapsedSectorFlyout(null);
      }
      if (isVenueDropdownOpen && !target.closest('[data-venue-popover="true"]') && !target.closest('[data-venue-trigger="true"]')) {
        setIsVenueDropdownOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, [collapsedSectorFlyout, isVenueDropdownOpen]);

  const handleFunnelDrop = (targetFunnelId: string) => {
    if (!draggedFunnelId || draggedFunnelId === targetFunnelId) {
      setDraggedFunnelId(null);
      setDragOverFunnelId(null);
      return;
    }

    const currentOrder = [...(userPinnedFunnelIds || [])];
    const sourceIndex = currentOrder.indexOf(draggedFunnelId);
    const targetIndex = currentOrder.indexOf(targetFunnelId);

    if (sourceIndex !== -1 && targetIndex !== -1) {
      currentOrder.splice(sourceIndex, 1);
      currentOrder.splice(targetIndex, 0, draggedFunnelId);
      reorderPinnedFunnels(currentOrder);
    }

    setDraggedFunnelId(null);
    setDragOverFunnelId(null);
  };

  // Close dropdown on click outside
  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (venueDropdownRef.current && !venueDropdownRef.current.contains(event.target as Node)) {
        setIsVenueDropdownOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  const effectiveUser = viewingAsCollaborator || currentUser;
  const isDevUser = Boolean(effectiveUser?.isDev);
  const userRole = effectiveUser?.role || 'master';

  // Fonte única com a trava de telas do portal (accessSectorsOf)
  const effectiveSectors: ('comercial' | 'pos_venda' | 'gerencia' | 'financeiro' | 'marketing')[] = useMemo(() => {
    if (isDevUser || userRole === 'master') return ['comercial', 'pos_venda', 'gerencia', 'financeiro', 'marketing'];
    return accessSectorsOf(effectiveUser) as any;
  }, [effectiveUser, isDevUser, userRole]);

  const activeVenue = venues.find(v => v.id === activeVenueId) || null;
  // Assistente (Fiore) no Workspace: só o Master e o usuário (diretor/gerente) vinculado a um número
  // Equipe só aparece quando há com quem conversar: um avatar ativo ou outra pessoa ativa na conta
  const agentSnapshot = useAgentSnapshot();
  const hasTeamMates = useMemo(() => (
    agentSnapshot.agents.some(a => a.active) ||
    (collaborators || []).some(c => c.active !== false && c.id !== (currentUser as any)?.id)
  ), [agentSnapshot.agents, collaborators, currentUser]);
  const [fioreLinked, setFioreLinked] = useState(false);
  useEffect(() => {
    let on = true;
    fioreService.accessMe().then(r => { if (on) setFioreLinked(r.allowed); }).catch(() => { if (on) setFioreLinked(false); });
    return () => { on = false; };
  }, [(effectiveUser as any)?.id]);
  const myGoals = useMyGoals((effectiveUser as any)?.masterId || currentUser?.masterId || currentUser?.id, (effectiveUser as any)?.id);

  // Presets do menu: só reordenam/escondem seções que a pessoa já pode ver (o acesso continua decidido abaixo)
  const sectionAvailable = {
    workspace: true,
    communication: canUseCommunication(effectiveUser),
    comercial: effectiveSectors.includes('comercial'),
    pos_venda: effectiveSectors.includes('pos_venda'),
    financeiro: Boolean(canAccessFinance(effectiveUser as any) || isDevUser),
    gerencia: Boolean(isDevUser || userRole === 'master' || effectiveSectors.includes('gerencia')),
    marketing: canUseMarketing(effectiveUser),
    diretoria: canSeeDirectorate,
  };
  const menuPreset = useMenuPreset((effectiveUser as any)?.id || currentUser?.id, currentUser?.masterId || currentUser?.id, sectionAvailable, isUserManager(effectiveUser as any) || isDevUser || userRole === 'master');

  // Map each tab to its controlling feature flag (if applicable)
  const TAB_FEATURE_FLAG: Partial<Record<AdminTabType, FeatureFlagId>> = {
    'master-dashboard': 'master_dashboard',
    'dashboard': 'commercial_dashboard',
    'venue-goals': 'goals',
  };

  const devItems: { id: AdminTabType; label: string; icon: React.ReactNode; roles: string[] }[] = [
    { id: 'dev-features', label: 'Feature Flags', icon: <Sliders size={15} />, roles: ['master'] },
    { id: 'dev-users', label: 'Gestão de Usuários', icon: <Users size={15} />, roles: ['master'] },
    { id: 'dev-announcements', label: 'Broadcast', icon: <Radio size={15} />, roles: ['master'] },
    { id: 'dev-support', label: 'Suporte', icon: <Headset size={15} />, roles: ['master'] },
  ];

  // Notícias: o que mudou no sistema e o que está chegando (sempre começa fechada)
  const newsItems: { id: AdminTabType; label: string; icon: React.ReactNode; roles: string[] }[] = [
    { id: 'changelog' as AdminTabType, label: 'Atualizações', icon: <Sparkles size={15} />, roles: ['master', 'admin', 'crm', 'sdr', 'closer', 'pos_venda', 'financeiro', 'marketing', 'diretor', 'diretoria'] },
    { id: 'coming-soon' as AdminTabType, label: 'Em breve', icon: <Rocket size={15} />, roles: ['master', 'admin', 'crm', 'sdr', 'closer', 'pos_venda', 'financeiro', 'marketing', 'diretor', 'diretoria'] },
  ];

  // 1. Workspace (Enxuto e Direto: Início com tarefas pessoais, Notificações e Equipe)
  const workspaceItems: { id: AdminTabType; label: string; icon: React.ReactNode; roles: string[]; alertBadge?: boolean }[] = [
    { id: 'home', label: 'Início', icon: <Home size={15} />, roles: ['master', 'admin', 'crm', 'sdr', 'closer', 'pos_venda'] },
    { id: 'agenda', label: 'Agenda', icon: <CalendarDays size={15} />, roles: ['master', 'admin', 'crm', 'sdr', 'closer', 'pos_venda'] },
    { id: 'notifications', label: 'Notificações', icon: <NotificationBell size={15} />, roles: ['master', 'admin', 'crm', 'sdr', 'closer', 'pos_venda'], alertBadge: Boolean(announcements && announcements.length > 0) },
    ...(hasTeamMates ? [{ id: 'team' as AdminTabType, label: 'Equipe', icon: <Users size={15} />, roles: ['master', 'admin', 'crm', 'sdr', 'closer', 'pos_venda'] }] : []),
    ...(fioreLinked ? [{ id: 'assistente' as AdminTabType, label: 'Fiore', icon: <Sparkles size={15} />, roles: ['master', 'admin', 'crm', 'sdr', 'closer', 'pos_venda', 'financeiro', 'marketing', 'diretor', 'diretoria', 'gerencia'] }] : []),
    // Marketplace: loja de avatares de IA, só para o dono da conta
    ...(isAccountOwner && showMarketplace ? [{ id: 'marketplace' as AdminTabType, label: 'Marketplace', icon: <ShoppingBag size={15} />, roles: ['master'] }] : []),
    // Uso da conta: só o dono vê o que o plano libera e quanto já usou
    ...(isAccountOwner && showUsage ? [{ id: 'usage' as AdminTabType, label: 'Uso', icon: <BarChart3 size={15} />, roles: ['master'] }] : []),
    // Dashboard é de todos; quem tem o setor Comercial já o encontra lá
    ...(effectiveSectors.includes('comercial') ? [] : [{ id: 'dashboard' as AdminTabType, label: 'Dashboard', icon: <LayoutDashboard size={15} />, roles: ['master', 'admin', 'crm', 'sdr', 'closer', 'pos_venda', 'financeiro', 'marketing', 'diretor', 'diretoria', 'gerencia', 'comercial'] }]),
    // Metas: só aparece para quem tem meta ou regra de ganho ativa no período
    ...(myGoals.hasGoals ? [{ id: 'my-goals' as AdminTabType, label: 'Metas', icon: <Trophy size={15} />, roles: ['master', 'admin', 'crm', 'sdr', 'closer', 'pos_venda', 'financeiro', 'marketing', 'diretor', 'diretoria', 'gerencia'] }] : []),
  ];

  // Comunicação: WhatsApp, Mensagens Rápidas e Central de Contatos
  const communicationItems: { id: AdminTabType; label: string; icon: React.ReactNode; roles: string[]; alertBadge?: boolean }[] = [
    { id: 'whatsapp', label: 'Mensagens', icon: <MessageSquare size={15} />, roles: ['master', 'admin', 'crm', 'sdr', 'closer', 'pos_venda'] },
    { id: 'quick-messages', label: 'Mensagens Rápidas', icon: <Zap size={15} />, roles: ['master', 'admin', 'crm', 'sdr', 'closer', 'pos_venda'] },
    { id: 'contacts', label: 'Contatos', icon: <ContactIcon size={15} />, roles: ['master', 'admin', 'crm', 'sdr', 'closer', 'pos_venda'] },
  ];

  // 2. Comercial: Dashboard, Funil Comercial, Visitas & Degustações
  const commercialItems: { id: AdminTabType; label: string; icon: React.ReactNode; roles: string[]; alertBadge?: boolean }[] = [
    { id: 'dashboard', label: 'Dashboard', icon: <LayoutDashboard size={15} />, roles: ['master', 'admin', 'crm', 'sdr', 'closer'] },
    { id: 'crm', label: 'Pipeline', icon: <SquareKanban size={15} />, roles: ['master', 'admin', 'crm', 'sdr', 'closer'] },
    { id: 'post-sale-visits-tastings', label: 'Agendamentos', icon: <Calendar size={15} />, roles: ['master', 'admin', 'crm', 'sdr', 'closer', 'pos_venda'] },
    // Quem é só do Comercial não vê o bloco Pós-Venda: os contratos (até "Preenchido") precisam aparecer aqui
    ...(effectiveSectors.includes('pos_venda') || postSaleMode === 'client_only' ? [] : [{ id: 'contracts' as AdminTabType, label: 'Contratos', icon: <FileCheck2 size={15} />, roles: ['master', 'admin', 'crm', 'sdr', 'closer'] }]),
  ];

  // 3. Pós-Venda: Funis de Pós-Venda, Contratos, App Aniversariantes, Agenda de Eventos
  const postSaleItems: { id: AdminTabType; label: string; icon: React.ReactNode; roles: string[] }[] = [
    { id: 'post-sale-crm', label: 'Pós-venda', icon: <Target size={15} />, roles: ['master', 'admin', 'pos_venda'] },
    ...(postSaleMode === 'client_only' ? [] : [{ id: 'contracts' as AdminTabType, label: 'Contratos', icon: <FileCheck2 size={15} />, roles: ['master', 'admin', 'pos_venda', 'closer', 'sdr'] }]),
    { id: 'partners', label: 'Parceiros', icon: <Users size={15} />, roles: ['master', 'admin', 'pos_venda'] },
    { id: 'debutantes', label: 'App Aniversariantes', icon: <Gift size={15} />, roles: ['master', 'admin', 'pos_venda'] },
    // Só para quem não tem o módulo Financeiro (nos fundadores o calendário já fica em Financeiro)
  ];

  // 4. Gerência: Central de Tarefas da Rede, Qualificação ICP, Origens, Metas, Dashboard Gerência
  const masterItems: { id: AdminTabType; label: string; icon: React.ReactNode; roles: string[]; alertBadge?: boolean }[] = [
    { id: 'mql', label: 'Qualificação', icon: <IcpTargetUserIcon size={15} />, roles: ['master', 'admin'] },
    { id: 'sources', label: 'Origens', icon: <Compass size={15} />, roles: ['master', 'admin'], alertBadge: hasUnconfiguredSources },
    { id: 'venue-goals', label: 'Metas', icon: <Star size={15} />, roles: ['master', 'admin'] },
    { id: 'tv-mode', label: 'Modo TV', icon: <Tv size={15} />, roles: ['master', 'admin'] },
    { id: 'surveys', label: 'Pesquisa', icon: <ClipboardList size={15} />, roles: ['master', 'admin'] },
    { id: 'master-dashboard', label: 'Dashboard Gerência', icon: <LayoutDashboard size={15} />, roles: ['master', 'admin'] },
  ];

  // 6. Marketing: anúncios e campanhas
  const marketingItems: { id: AdminTabType; label: string; icon: React.ReactNode; roles: string[] }[] = [
    { id: 'marketing-ads', label: 'Anúncios', icon: <Megaphone size={15} />, roles: ['master', 'admin'] },
    { id: 'sites', label: 'Site e páginas', icon: <Globe size={15} />, roles: ['master', 'admin'] },
  ];

  // 7. Diretoria: central de Aplicativos (ativar e configurar apps por unidade). Só o Master.
  const directorateItems: { id: AdminTabType; label: string; icon: React.ReactNode; roles: string[] }[] = [
    { id: 'diretoria', label: 'Aplicativos', icon: <LayoutGrid size={15} />, roles: ['master', 'admin', 'crm', 'sdr', 'closer', 'pos_venda', 'financeiro', 'marketing', 'diretor', 'diretoria', 'gerencia', 'comercial'] },
    { id: 'produtividade', label: 'Produtividade', icon: <Activity size={15} />, roles: ['master', 'diretor', 'diretoria'] },
    { id: 'finance-calendar', label: 'Calendário financeiro', icon: <CalendarDays size={15} />, roles: ['master', 'diretor', 'diretoria'] },
    { id: 'finance-settings', label: 'Saídas fixas', icon: <Repeat size={15} />, roles: ['master', 'diretor', 'diretoria'] },
  ];

  const allowedVenues = useMemo(() => {
    if (userRole === 'master') return venues;
    const targetVenueIds = effectiveUser?.venueIds;
    if (!targetVenueIds || targetVenueIds.length === 0) {
      const singleVenueId = (effectiveUser as any)?.venueId;
      if (singleVenueId && singleVenueId !== 'all') {
        return venues.filter(v => v.id === singleVenueId);
      }
      return venues;
    }
    return venues.filter(v => targetVenueIds.includes(v.id));
  }, [venues, effectiveUser, userRole]);
  // Conta com uma unidade só: ela é sempre a unidade mostrada (não existe "todas")
  const shownVenue = activeVenue || (allowedVenues.length === 1 ? allowedVenues[0] : null);


  const isPostSaleFunnel = useCallback((f: CommercialFunnel) => Boolean(
    f.isPostSale ||
    f.category === 'Pós-Venda' ||
    f.category === 'pos_venda'
  ), []);

  const visiblePinnedFunnels = useMemo(() => {
    // No modo "Ver como...", nada fica fixado para evitar confusão ou inconsistência visual
    if (viewingAsCollaborator) return [];

    const pinnedIds = userPinnedFunnelIds || [];
    const filtered = funnels.filter(funnel => {
      return pinnedIds.includes(funnel.id);
    });
    return filtered.sort((a, b) => pinnedIds.indexOf(a.id) - pinnedIds.indexOf(b.id));
  }, [funnels, userPinnedFunnelIds, viewingAsCollaborator]);

  const pinnedCommercialFunnels = useMemo(() => {
    if (!effectiveSectors.includes('comercial')) return [];
    return visiblePinnedFunnels.filter(f => !isPostSaleFunnel(f));
  }, [visiblePinnedFunnels, effectiveSectors, isPostSaleFunnel]);

  const pinnedPostSaleFunnels = useMemo(() => {
    if (!effectiveSectors.includes('pos_venda')) return [];
    return visiblePinnedFunnels.filter(f => isPostSaleFunnel(f) && f.name !== 'Colaboradores e Fornecedores');
  }, [visiblePinnedFunnels, effectiveSectors, isPostSaleFunnel]);

  const renderSidebarFunnelIcon = (iconName?: string, size = 15, color = '#D4AF37') => {
    return renderFunnelOrStageIcon(iconName, size, color, 'target');
  };

  const renderPinnedFunnelButton = (f: CommercialFunnel) => {
    const isPostSale = isPostSaleFunnel(f);
    const targetTab: AdminTabType = isPostSale ? 'post-sale-crm' : 'crm';
    const isFunnelActive = activeTab === targetTab && activeFunnelId === f.id;
    const funnelColor = f.badgeColor || (isPostSale ? '#06B6D4' : '#D4AF37');

    if (isCollapsed && !isMobileOverlay) {
      return (
        <button
          key={`pinned-${f.id}`}
          type="button"
          onClick={() => handleTabClick(targetTab, f.id)}
          onMouseEnter={(e) => {
            const rect = e.currentTarget.getBoundingClientRect();
            setCustomTooltip({
              text: f.name,
              top: rect.top + (rect.height / 2),
              left: rect.right + 10,
            });
          }}
          onMouseLeave={() => setCustomTooltip(null)}
          style={{
            width: '38px',
            height: '38px',
            margin: '0 auto',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            borderRadius: '10px',
            background: isFunnelActive ? `${funnelColor}22` : 'transparent',
            border: isFunnelActive ? `1.5px solid ${funnelColor}` : '1px solid transparent',
            color: isFunnelActive ? funnelColor : '#8096A8',
            cursor: 'pointer',
            transition: 'background-color 0.15s ease, border-color 0.15s ease, color 0.15s ease, box-shadow 0.15s ease, opacity 0.15s ease, transform 0.15s ease',
            position: 'relative',
          }}
        >
          {renderSidebarFunnelIcon(f.icon, 15, isFunnelActive ? funnelColor : (f.badgeColor || '#8096A8'))}
          {isFunnelActive && (
            <span style={{
              position: 'absolute',
              right: '-5px',
              top: '50%',
              transform: 'translateY(-50%)',
              width: '3px',
              height: '14px',
              borderRadius: '2px',
              background: funnelColor,
              boxShadow: `0 0 8px ${funnelColor}AA`,
            }} />
          )}
        </button>
      );
    }

    const isDraggingThis = draggedFunnelId === f.id;
    const isDragOverThis = dragOverFunnelId === f.id;
    const displayTitle = f.name.length > 14 ? f.name.split(' ')[0] : f.name;

    return (
      <button
        key={`pinned-${f.id}`}
        type="button"
        draggable={!isCollapsed}
        onDragStart={(e) => {
          e.dataTransfer.setData('text/plain', f.id);
          setDraggedFunnelId(f.id);
        }}
        onDragOver={(e) => {
          e.preventDefault();
          e.dataTransfer.dropEffect = 'move';
          if (dragOverFunnelId !== f.id) setDragOverFunnelId(f.id);
        }}
        onDragLeave={() => {
          if (dragOverFunnelId === f.id) setDragOverFunnelId(null);
        }}
        onDrop={(e) => {
          e.preventDefault();
          handleFunnelDrop(f.id);
        }}
        onDragEnd={() => {
          setDraggedFunnelId(null);
          setDragOverFunnelId(null);
        }}
        onClick={() => handleTabClick(targetTab, f.id)}
        title={`${isPostSale ? 'Pós-Venda' : 'Comercial'}: ${f.name} (Arraste para reordenar)`}
        style={{
          width: '100%',
          display: 'flex',
          alignItems: 'center',
          gap: '7px',
          padding: '6px 10px',
          paddingLeft: '16px',
          borderRadius: '8px',
          background: isFunnelActive ? `${funnelColor}18` : isDragOverThis ? 'rgba(212, 175, 55, 0.12)' : 'transparent',
          border: isFunnelActive ? `1px solid ${funnelColor}77` : '1px solid transparent',
          borderTop: isDragOverThis ? '2px solid var(--adm-accent)' : isFunnelActive ? `1px solid ${funnelColor}77` : '1px solid transparent',
          color: isFunnelActive ? funnelColor : 'rgba(255, 255, 255, 0.75)',
          fontSize: '0.72rem',
          fontWeight: isFunnelActive ? 700 : 500,
          cursor: 'pointer',
          textAlign: 'left',
          transition: 'background-color 0.15s ease, border-color 0.15s ease, color 0.15s ease, box-shadow 0.15s ease, opacity 0.15s ease, transform 0.15s ease',
          opacity: isDraggingThis ? 0.35 : 1,
        }}
        onMouseEnter={(e) => {
          if (!isFunnelActive) {
            e.currentTarget.style.background = 'rgba(255, 255, 255, 0.05)';
            e.currentTarget.style.color = '#FFFFFF';
          }
        }}
        onMouseLeave={(e) => {
          if (!isFunnelActive) {
            e.currentTarget.style.background = 'transparent';
            e.currentTarget.style.color = 'rgba(255, 255, 255, 0.75)';
          }
        }}
      >
        <GripVertical size={11} style={{ opacity: 0.35, cursor: 'grab', flexShrink: 0, marginRight: '-3px' }} />
        <span style={{ display: 'flex', alignItems: 'center' }}>
          {renderSidebarFunnelIcon(f.icon, 13, isFunnelActive ? funnelColor : (f.badgeColor || '#9E988D'))}
        </span>
        <span style={{ flex: 1, minWidth: 0, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
          {displayTitle}
        </span>
        <span style={{
          fontSize: '8px',
          padding: '1px 4px',
          borderRadius: '4px',
          background: isPostSale
            ? (isFunnelActive ? 'rgba(6, 182, 212, 0.28)' : 'rgba(6, 182, 212, 0.12)')
            : (isFunnelActive ? `${funnelColor}30` : 'rgba(255, 255, 255, 0.08)'),
          color: (isFunnelActive ? funnelColor : (f.badgeColor || (isPostSale ? 'var(--brand, #06B6D4)' : 'var(--adm-text-muted)'))),
          fontWeight: 800,
          textTransform: 'uppercase',
          letterSpacing: '0.2px',
          flexShrink: 0,
        }}>
          {isPostSale ? 'PÓS' : 'FUNIL'}
        </span>
      </button>
    );
  };

  // Helper para renderizar o Popover/Flyout de funis quando a sidebar estiver colapsada (position: fixed para nunca ser cortado pelo overflow)
  const renderSectorFlyout = (sector: 'comercial' | 'pos_venda' | 'gerencia') => {
    if (!isCollapsed || isMobileOverlay || collapsedSectorFlyout !== sector || !flyoutPosition) return null;

    let title = 'Comercial';
    let accentColor = 'var(--brand, #14A9D7)';
    let items = commercialItems;

    if (sector === 'pos_venda') {
      title = 'Operação';
      accentColor = 'var(--brand, #06B6D4)';
      items = postSaleItems;
    } else if (sector === 'gerencia') {
      title = 'Gerência';
      accentColor = 'var(--brand, #14A9D7)';
      items = masterItems;
    }

    return (
      <div
        ref={flyoutRef}
        data-sector-flyout="true"
        onMouseEnter={handleSectorFlyoutMouseEnter}
        onMouseLeave={handleSectorFlyoutMouseLeave}
        style={{
          position: 'fixed',
          left: `${flyoutPosition.left}px`,
          top: `${flyoutTopAdjusted ?? flyoutPosition.top}px`,
          maxHeight: 'calc(100vh - 24px)',
          overflowY: 'auto',
          minWidth: '220px',
          maxWidth: '260px',
          background: '#141118',
          border: `1.5px solid ${alpha(accentColor, 40)}`,
          borderRadius: '12px',
          padding: '8px',
          boxShadow: `0 16px 40px rgba(0,0,0,0.85), 0 0 20px ${alpha(accentColor, 15)}`,
          zIndex: 999999,
          display: 'flex',
          flexDirection: 'column',
          gap: '4px',
        }}
      >
        <div style={{
          fontSize: '0.62rem',
          fontWeight: 800,
          textTransform: 'uppercase',
          letterSpacing: '0.6px',
          color: accentColor,
          padding: '4px 8px 6px 8px',
          borderBottom: '1px solid rgba(255, 255, 255, 0.08)',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
        }}>
          <span>{title}</span>
        </div>

        {/* Itens do Setor */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: '2px' }}>
          {items.map(item => {
            const isActive = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  setCollapsedSectorFlyout(null);
                  handleTabClick(item.id);
                }}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: '8px',
                  padding: '7px 10px',
                  borderRadius: '8px',
                  background: isActive ? `${alpha(accentColor, 13)}` : 'transparent',
                  border: isActive ? `1px solid ${alpha(accentColor, 53)}` : '1px solid transparent',
                  color: isActive ? accentColor : '#E2E8F0',
                  fontSize: '0.74rem',
                  fontWeight: isActive ? 800 : 600,
                  cursor: 'pointer',
                  textAlign: 'left',
                  transition: 'background-color 0.15s ease, border-color 0.15s ease, color 0.15s ease, box-shadow 0.15s ease, opacity 0.15s ease, transform 0.15s ease',
                  width: '100%',
                }}
                onMouseEnter={(e) => {
                  if (!isActive) e.currentTarget.style.background = 'rgba(255, 255, 255, 0.06)';
                }}
                onMouseLeave={(e) => {
                  if (!isActive) e.currentTarget.style.background = 'transparent';
                }}
              >
                <span style={{ display: 'flex', alignItems: 'center', color: isActive ? accentColor : '#8096A8' }}>
                  {item.icon}
                </span>
                <span style={{ flex: 1, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                  {item.label}
                </span>
              </button>
            );
          })}
        </div>

        {/* Funis fixados do setor: no menu recolhido aparecem aqui, não como ícones soltos */}
        {sector !== 'gerencia' && (sector === 'comercial' ? pinnedCommercialFunnels : pinnedPostSaleFunnels).length > 0 && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '2px', borderTop: '1px solid rgba(255, 255, 255, 0.08)', paddingTop: '6px', marginTop: '2px' }}>
            <div style={{ fontSize: '0.58rem', fontWeight: 800, textTransform: 'uppercase', letterSpacing: '0.6px', color: '#8096A8', padding: '2px 8px' }}>Fixados</div>
            {(sector === 'comercial' ? pinnedCommercialFunnels : pinnedPostSaleFunnels).map(f => {
              const tab: AdminTabType = sector === 'comercial' ? 'crm' : 'post-sale-crm';
              const isActive = activeTab === tab && activeFunnelId === f.id;
              const color = (f as any).badgeColor || accentColor;
              return (
                <button
                  key={f.id}
                  type="button"
                  onClick={() => { setCollapsedSectorFlyout(null); handleTabClick(tab, f.id); }}
                  style={{
                    display: 'flex', alignItems: 'center', gap: '8px', padding: '7px 10px', borderRadius: '8px', width: '100%', textAlign: 'left', cursor: 'pointer',
                    background: isActive ? `${alpha(accentColor, 13)}` : 'transparent', border: isActive ? `1px solid ${alpha(accentColor, 53)}` : '1px solid transparent',
                    color: isActive ? accentColor : '#E2E8F0', fontSize: '0.74rem', fontWeight: isActive ? 800 : 600,
                  }}
                  onMouseEnter={(e) => { if (!isActive) e.currentTarget.style.background = 'rgba(255, 255, 255, 0.06)'; }}
                  onMouseLeave={(e) => { if (!isActive) e.currentTarget.style.background = 'transparent'; }}
                >
                  <span style={{ width: 8, height: 8, borderRadius: '50%', background: color, flexShrink: 0 }} />
                  <span style={{ flex: 1, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{f.name}</span>
                </button>
              );
            })}
          </div>
        )}
      </div>
    );
  };

  const renderCollapsedSectorButton = (sector: 'comercial' | 'pos_venda' | 'gerencia') => {
    let icon = <DollarSign size={18} />;
    let accentColor = 'var(--brand, #14A9D7)';
    let isSectorActive = false;

    // Detecta se algum funil fixado está ativo atualmente
    const isPinnedCommercialActive = activeTab === 'crm' && Boolean(activeFunnelId) && pinnedCommercialFunnels.some(f => f.id === activeFunnelId);
    const isPinnedPostSaleActive = activeTab === 'post-sale-crm' && Boolean(activeFunnelId) && pinnedPostSaleFunnels.some(f => f.id === activeFunnelId);

    if (sector === 'comercial') {
      accentColor = 'var(--brand, #14A9D7)';
      isSectorActive = isPinnedCommercialActive || ['dashboard', 'crm', 'contacts', 'leads', 'post-sale-visits-tastings'].includes(activeTab);
      // Ícone dinâmico do Comercial
      switch (activeTab) {
        case 'dashboard':
          icon = <LayoutDashboard size={18} />;
          break;
        case 'crm':
          icon = <Target size={18} />;
          break;
        case 'contacts':
          icon = <ContactIcon size={18} />;
          break;
        case 'leads':
          icon = <Users size={18} />;
          break;
        case 'post-sale-visits-tastings':
          icon = <Calendar size={18} />;
          break;
        default:
          icon = <DollarSign size={18} />;
          break;
      }
    } else if (sector === 'pos_venda') {
      accentColor = 'var(--brand, #06B6D4)';
      isSectorActive = isPinnedPostSaleActive || ['post-sale-crm', 'contracts', 'post-sale-clients', 'debutantes', 'post-sale-appointments', 'venue-events'].includes(activeTab);
      // Ícone dinâmico do Pós-Venda
      switch (activeTab) {
        case 'post-sale-crm':
          icon = <Target size={18} />;
          break;
        case 'contracts':
          icon = <FileCheck2 size={18} />;
          break;
        case 'post-sale-clients':
          icon = <UserCheck size={18} />;
          break;
        case 'debutantes':
          icon = <Gift size={18} />;
          break;
        case 'post-sale-appointments':
          icon = <CheckSquare size={18} />;
          break;
        case 'venue-events':
          icon = <CalendarCheck2 size={18} />;
          break;
        default:
          icon = <ShieldCheck size={18} />;
          break;
      }
    } else if (sector === 'gerencia') {
      accentColor = 'var(--brand, #14A9D7)';
      isSectorActive = ['mql', 'sources', 'venue-goals', 'tv-mode', 'surveys', 'master-dashboard', 'collaborators', 'venues'].includes(activeTab);
      // Ícone dinâmico da Gerência
      switch (activeTab) {
        case 'mql':
          icon = <IcpTargetUserIcon size={18} />;
          break;
        case 'sources':
          icon = <Compass size={18} />;
          break;
        case 'venue-goals':
          icon = <Star size={18} />;
          break;
        case 'tv-mode':
          icon = <Tv size={18} />;
          break;
        case 'surveys':
          icon = <ClipboardList size={18} />;
          break;
        case 'master-dashboard':
          icon = <LayoutDashboard size={18} />;
          break;
        case 'collaborators':
          icon = <ShieldCheck size={18} />;
          break;
        case 'venues':
          icon = <Building2 size={18} />;
          break;
        default:
          icon = <SlidersHorizontal size={18} />;
          break;
      }
    }

    const isFlyoutOpen = collapsedSectorFlyout === sector;

    return (
      <div
        key={`collapsed-sector-${sector}`}
        style={{ position: 'relative', width: '100%' }}
      >
        <button
          data-sector-btn="true"
          type="button"
          onClick={(e) => handleSectorButtonTrigger(e, sector, 'toggle')}
          onMouseEnter={(e) => {
            handleSectorButtonTrigger(e, sector, 'open');
            if (!isSectorActive && !isFlyoutOpen) {
              e.currentTarget.style.color = '#FFFFFF';
              e.currentTarget.style.borderColor = 'rgba(255, 255, 255, 0.2)';
            }
          }}
          onMouseLeave={(e) => {
            handleSectorFlyoutMouseLeave();
            if (!isSectorActive && !isFlyoutOpen) {
              e.currentTarget.style.color = '#8096A8';
              e.currentTarget.style.borderColor = 'transparent';
            }
          }}
          style={{
            width: '38px',
            height: '38px',
            margin: '0 auto',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            borderRadius: '10px',
            background: isSectorActive || isFlyoutOpen ? `${alpha(accentColor, 13)}` : 'transparent',
            border: isSectorActive || isFlyoutOpen ? `1.5px solid ${accentColor}` : '1px solid transparent',
            color: isSectorActive || isFlyoutOpen ? accentColor : '#8096A8',
            cursor: 'pointer',
            transition: 'background-color 0.15s ease, border-color 0.15s ease, color 0.15s ease, box-shadow 0.15s ease, opacity 0.15s ease, transform 0.15s ease',
            position: 'relative',
          }}
        >
          {icon}
          {isSectorActive && (
            <span style={{
              position: 'absolute',
              right: '-5px',
              top: '50%',
              transform: 'translateY(-50%)',
              width: '3px',
              height: '14px',
              borderRadius: '2px',
              background: accentColor,
              boxShadow: `0 0 8px ${alpha(accentColor, 67)}`,
            }} />
          )}
        </button>
      </div>
    );
  };

  // Helper para renderizar o cabeçalho recolhível (accordion) no menu aberto
  const renderSectionHeader = (title: string, sectionKey: string) => {
    const isSectionCollapsed = Boolean(collapsedSections[sectionKey]);
    return (
      <div
        className="f5-nav-section"
        onClick={() => toggleSection(sectionKey)}
        title={isSectionCollapsed ? `Expandir ${title}` : `Recolher ${title}`}
        style={{
          fontSize: '0.58rem',
          fontWeight: 800,
          textTransform: 'uppercase',
          color: 'var(--brand, #14A9D7)',
          letterSpacing: '0.6px',
          padding: '4px 6px',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          cursor: 'pointer',
          borderRadius: '6px',
          transition: 'background-color 0.15s ease, border-color 0.15s ease, color 0.15s ease, box-shadow 0.15s ease, opacity 0.15s ease, transform 0.15s ease',
          userSelect: 'none',
          marginBottom: '2px',
        }}
        onMouseEnter={(e) => {
          e.currentTarget.style.background = 'rgba(var(--brand-rgb, 20, 169, 215), 0.08)';
        }}
        onMouseLeave={(e) => {
          e.currentTarget.style.background = 'transparent';
        }}
      >
        <span>{title}</span>
        <ChevronDown
          size={12}
          color="var(--brand, #14A9D7)"
          style={{
            transform: isSectionCollapsed ? 'rotate(-90deg)' : 'rotate(0deg)',
            transition: 'transform 0.2s ease',
            opacity: 0.8,
          }}
        />
      </div>
    );
  };

  // Helper to render Venue Logo / Icon with Square Background
  const renderVenueIconBadge = (v?: Venue | null, size = 28, isRound = false) => {
    if (!v || !v.id || v.id === 'all') {
      return (
        <div style={{
          width: `${size}px`,
          height: `${size}px`,
          borderRadius: isRound ? '50%' : '8px',
          background: 'linear-gradient(135deg, rgba(212, 175, 55, 0.2) 0%, rgba(212, 175, 55, 0.05) 100%)',
          border: '1px solid rgba(212, 175, 55, 0.4)',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          flexShrink: 0,
        }}>
          <Globe size={Math.round(size * 0.55)} color="#D4AF37" />
        </div>
      );
    }

    if (v.logoUrl) {
      return <SmartVenueLogo src={v.logoUrl} alt={v.name} background={v.logoBackground} size={size} borderRadius={isRound ? '50%' : 8} />;
    }

    // Fallback Monogram
    return (
      <div style={{
        width: `${size}px`,
        height: `${size}px`,
        borderRadius: isRound ? '50%' : '8px',
        background: 'linear-gradient(135deg, rgba(212, 175, 55, 0.25) 0%, rgba(212, 175, 55, 0.08) 100%)',
        border: '1px solid rgba(212, 175, 55, 0.4)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        flexShrink: 0,
        color: '#D4AF37',
        fontWeight: 900,
        fontSize: `${Math.round(size * 0.42)}px`,
        fontFamily: "'Cinzel', serif",
      }}>
        {v.name.slice(0, 1).toUpperCase()}
      </div>
    );
  };

  const handleTabClick = (tabId: AdminTabType, funnelId?: string | null) => {
    // O histórico de atualizações é uma página pública: abre à parte, sem sair do trabalho
    if (tabId === ('changelog' as AdminTabType)) { window.open('/atualizacoes', '_blank', 'noopener'); return; }
    onSelectTab(tabId, funnelId);
    if (onCloseMobile) onCloseMobile();
  };

  const renderNavButton = (item: { id: AdminTabType; label: string; icon: React.ReactNode }, isSubItem = false) => {
    if (isMobileOverlay && menuQuery.trim()) {
      const norm = (v: string) => v.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
      if (!norm(item.label).includes(norm(menuQuery.trim()))) return null;
    }
    const isActive = (item.id === 'crm' || item.id === 'post-sale-crm')
      ? activeTab === item.id && (!activeFunnelId || activeFunnelId === null)
      : activeTab === item.id;

    // Check Feature Flag for this item (Dev account always has active access)
    const featureId = TAB_FEATURE_FLAG[item.id];
    const featureStatus = featureId ? getFeatureStatus(featureId) : 'active';

    // If disabled and not dev, hide completely
    if (featureStatus === 'disabled' && !isDevUser) {
      return null;
    }
    // Conta de demonstração: o Dashboard Gerência fica desligado
    if (isDemoAccount && item.id === 'master-dashboard') return null;

    // Comunicação (WhatsApp, Mensagens Rápidas, Contatos) não aparece para quem é só do Marketing
    if (['whatsapp', 'quick-messages', 'contacts'].includes(item.id) && !canUseCommunication(effectiveUser)) {
      return null;
    }

    if (!isViewEnabled(entitlements, item.id)) {
      return null;
    }
    if (item.id === 'diretoria' && !isAccountOwner) {
      return null;
    }

    // Check Role & Sector Access for this item
    const itemRoles = (item as any).roles as string[] | undefined;
    const isExecutiveUser = isDevUser || userRole === 'master' || userRole === 'diretor' || userRole === 'diretoria' || isUserDirector(effectiveUser);
    if (itemRoles && !isExecutiveUser) {
      const hasRole = itemRoles.includes(userRole);
      const hasSectorMatch = (
        (effectiveSectors.includes('comercial') && (itemRoles.includes('crm') || itemRoles.includes('sdr') || itemRoles.includes('closer') || item.id === 'post-sale-visits-tastings')) ||
        // Marketing consulta o Comercial (dashboard, funil e visitas); o modulo proprio de marketing ainda sera desenvolvido
        (effectiveSectors.includes('marketing') && ['home', 'agenda', 'notifications', 'team', 'dashboard', 'crm', 'post-sale-visits-tastings', 'marketing-ads'].includes(item.id)) ||
        (effectiveSectors.includes('pos_venda') && itemRoles.includes('pos_venda')) ||
        (effectiveSectors.includes('gerencia') && (itemRoles.includes('admin') || itemRoles.includes('master')))
      );
      if (!hasRole && !hasSectorMatch) {
        return null;
      }
    }

    const isComingSoon = featureStatus === 'coming_soon' && !isDevUser;
    const isDev = item.id.startsWith('dev-');

    if (isCollapsed && !isMobileOverlay) {
      return (
        <button
          key={item.id}
          type="button"
          aria-label={item.label}
          onClick={() => handleTabClick(item.id, null)}
          onMouseEnter={(e) => {
            const rect = e.currentTarget.getBoundingClientRect();
            setCustomTooltip({
              text: isComingSoon ? `${item.label} (Em Breve)` : item.label,
              top: rect.top + (rect.height / 2),
              left: rect.right + 10,
            });
          }}
          onMouseLeave={() => setCustomTooltip(null)}
          style={{
            width: '38px',
            height: '38px',
            margin: '0 auto',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            borderRadius: '10px',
            background: isDev
              ? (isActive ? 'rgba(var(--brand-rgb, 20, 169, 215), 0.35)' : 'rgba(var(--brand-rgb, 20, 169, 215), 0.12)')
              : (isActive ? 'rgba(var(--brand-rgb, 20, 169, 215), 0.18)' : 'transparent'),
            border: isDev
              ? (isActive ? '1.5px solid var(--brand-light, #38BDF8)' : '1px solid rgba(var(--brand-rgb, 20, 169, 215), 0.3)')
              : (isActive ? '1px solid var(--brand, #14A9D7)' : '1px solid transparent'),
            color: isDev ? (isActive ? 'var(--brand-light, #38BDF8)' : 'var(--brand-light, #7DD3FC)') : (isActive ? 'var(--brand, #14A9D7)' : '#8096A8'),
            cursor: 'pointer',
            transition: 'background-color 0.15s ease, border-color 0.15s ease, color 0.15s ease, box-shadow 0.15s ease, opacity 0.15s ease, transform 0.15s ease',
            position: 'relative',
            boxShadow: isDev && isActive ? '0 0 10px rgba(var(--brand-rgb, 56, 189, 248), 0.4)' : 'none',
          }}
        >
          {item.icon}
          {isComingSoon && (
            <span style={{
              position: 'absolute',
              top: '3px',
              right: '3px',
              width: '6px',
              height: '6px',
              borderRadius: '50%',
              background: 'var(--brand, #14A9D7)',
              boxShadow: '0 0 6px rgba(var(--brand-rgb, 20, 169, 215), 0.8)',
            }} />
          )}
          {item.id === 'leads' && unindexedLeadsCount > 0 && (
            <span style={{
              position: 'absolute',
              top: '3px',
              right: '3px',
              width: '7px',
              height: '7px',
              borderRadius: '50%',
              background: '#F59E0B',
              boxShadow: '0 0 6px rgba(245, 158, 11, 0.9)',
            }} />
          )}
          {item.id === 'team' && teamChatUnread > 0 && (
            <span
              title={`${teamChatUnread} mensagem(ns) da equipe não lida(s)`}
              style={{
                position: 'absolute', top: '-2px', right: '-2px', minWidth: '16px', height: '16px', padding: '0 4px',
                borderRadius: '9999px', background: 'var(--brand, #14A9D7)', color: 'var(--brand-on, #fff)', fontSize: '0.60rem', fontWeight: 800,
                display: 'flex', alignItems: 'center', justifyContent: 'center', border: '1.5px solid #1E293B', lineHeight: 1, zIndex: 2,
              }}
            >
              {teamChatUnread > 99 ? '99+' : teamChatUnread}
            </span>
          )}
          {item.id === 'whatsapp' && myPendingConversationsCount > 0 && (
            <span
              title={`${myPendingConversationsCount} conversa(s) pendente(s) aguardando sua resposta`}
              style={{
                position: 'absolute',
                top: '-2px',
                right: '-2px',
                minWidth: '16px',
                height: '16px',
                padding: '0 4px',
                borderRadius: '9999px',
                background: '#EF4444',
                color: '#FFFFFF',
                fontSize: '0.60rem',
                fontWeight: 800,
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                boxShadow: '0 0 8px rgba(239, 68, 68, 0.8)',
                border: '1.5px solid #1E293B',
                lineHeight: 1,
                zIndex: 2,
              }}
            >
              {myPendingConversationsCount > 99 ? '99+' : myPendingConversationsCount}
            </span>
          )}
          {isActive && (
            <motion.span layoutId="sb-active-bar" transition={{ type: 'spring', stiffness: 500, damping: 40 }} style={{
              position: 'absolute',
              right: '-5px',
              top: 'calc(50% - 7px)',
              width: '3px',
              height: '14px',
              borderRadius: '2px',
              background: isDev ? 'var(--brand-light, #38BDF8)' : 'var(--brand, #14A9D7)',
              boxShadow: isDev ? '0 0 10px rgba(var(--brand-rgb, 56, 189, 248), 0.9)' : '0 0 8px rgba(var(--brand-rgb, 20, 169, 215), 0.8)',
            }} />
          )}
        </button>
      );
    }

    return (
      <button
        key={item.id}
        type="button"
        className={isSubItem ? 'f5-nav-item f5-nav-sub' : 'f5-nav-item'}
        onClick={() => handleTabClick(item.id, null)}
        style={{
          width: '100%',
          display: 'flex',
          alignItems: 'center',
          gap: '8px',
          padding: isSubItem ? '6px 8px 6px 12px' : '8px 10px',
          borderRadius: '8px',
          position: 'relative',
          isolation: 'isolate',
          background: isDev
            ? (isActive ? 'rgba(var(--brand-rgb, 20, 169, 215), 0.30)' : 'rgba(var(--brand-rgb, 20, 169, 215), 0.08)')
            : 'transparent',
          border: isDev
            ? (isActive ? '1.5px solid var(--brand-light, #38BDF8)' : '1px solid rgba(var(--brand-rgb, 20, 169, 215), 0.25)')
            : '1px solid transparent',
          color: isDev
            ? (isActive ? 'var(--brand-light, #38BDF8)' : '#E0F2FE')
            : (isActive ? 'var(--brand, #14A9D7)' : '#FFFFFF'),
          fontWeight: (isDev || isActive) ? 700 : 500,
          fontSize: isSubItem ? '0.70rem' : '0.75rem',
          cursor: 'pointer',
          textAlign: 'left',
          transition: 'background-color 0.15s ease, border-color 0.15s ease, color 0.15s ease, box-shadow 0.15s ease, opacity 0.15s ease, transform 0.15s ease',
          boxShadow: isDev && isActive ? '0 0 12px rgba(var(--brand-rgb, 56, 189, 248), 0.35)' : 'none',
        }}
      >
        {isActive && !isDev && (
          <motion.span
            layoutId="sb-active-pill"
            transition={{ type: 'spring', stiffness: 500, damping: 40 }}
            style={{ position: 'absolute', inset: -1, zIndex: -1, borderRadius: '8px', background: 'rgba(var(--brand-rgb, 20, 169, 215), 0.14)', border: '1px solid var(--brand, #14A9D7)' }}
          />
        )}
        <span style={{ color: isDev ? 'var(--brand-light, #38BDF8)' : (isActive ? 'var(--brand, #14A9D7)' : '#8096A8'), display: 'flex', flexShrink: 0 }}>
          {item.icon}
        </span>
        <span style={{ flex: 1, minWidth: 0, display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '4px' }}>
          <span style={{ whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{item.label}</span>
          {isComingSoon && (
            <span style={{
              fontSize: '0.48rem',
              fontWeight: 800,
              padding: '1px 4px',
              borderRadius: '3px',
              background: 'rgba(var(--brand-rgb, 20, 169, 215), 0.18)',
              color: 'var(--brand, #14A9D7)',
              border: '1px solid rgba(var(--brand-rgb, 20, 169, 215), 0.35)',
              textTransform: 'uppercase',
              letterSpacing: '0.2px',
              whiteSpace: 'nowrap',
              flexShrink: 0,
            }}>
              Em Breve
            </span>
          )}
          {item.id === 'sources' && hasUnconfiguredSources && (
            <span
              title={`${unconfiguredSourcesCount} origem(ns) sem funil configurado!`}
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'center',
                color: '#EF4444',
                flexShrink: 0,
              }}
            >
              <AlertTriangle size={13} />
            </span>
          )}
          {item.id === 'leads' && unindexedLeadsCount > 0 && (
            <span
              title={`${unindexedLeadsCount} lead(s) desindexados (sem funil)!`}
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '3px',
                padding: '1px 5px',
                borderRadius: '5px',
                background: 'rgba(245, 158, 11, 0.18)',
                border: '1px solid rgba(245, 158, 11, 0.4)',
                color: '#F59E0B',
                fontSize: '0.62rem',
                fontWeight: 800,
                flexShrink: 0,
              }}
            >
              <AlertTriangle size={11} />
              {unindexedLeadsCount}
            </span>
          )}
          {item.id === 'team' && teamChatUnread > 0 && (
            <span
              title={`${teamChatUnread} mensagem(ns) da equipe não lida(s)`}
              style={{
                display: 'inline-flex', alignItems: 'center', justifyContent: 'center', minWidth: '18px', height: '18px', padding: '0 5px',
                borderRadius: '9999px', background: 'var(--brand, #14A9D7)', color: 'var(--brand-on, #fff)', fontSize: '0.65rem', fontWeight: 800, lineHeight: 1, flexShrink: 0,
              }}
            >
              {teamChatUnread > 99 ? '99+' : teamChatUnread}
            </span>
          )}
          {item.id === 'whatsapp' && myPendingConversationsCount > 0 && (
            <span
              title={`${myPendingConversationsCount} conversa(s) pendente(s) aguardando sua resposta`}
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'center',
                minWidth: '18px',
                height: '18px',
                padding: '0 5px',
                borderRadius: '9999px',
                background: '#EF4444',
                color: '#FFFFFF',
                fontSize: '0.65rem',
                fontWeight: 800,
                boxShadow: '0 0 8px rgba(239, 68, 68, 0.6)',
                lineHeight: 1,
                flexShrink: 0,
              }}
            >
              {myPendingConversationsCount > 99 ? '99+' : myPendingConversationsCount}
            </span>
          )}
        </span>
        {isActive && <ChevronRight size={12} color="var(--brand, #14A9D7)" style={{ flexShrink: 0 }} />}
      </button>
    );
  };

  const sidebarWidth = isMobileOverlay
    ? 'min(82vw, 320px)'
    : isCollapsed
      ? '58px'
      : '208px';

  return (
    <aside
      className={isMobileOverlay ? 'f5-sidebar-mobile f5-no-sheet' : 'f5-no-sheet'}
      style={{
        width: sidebarWidth,
        minWidth: sidebarWidth,
        maxWidth: sidebarWidth,
        background: isMobileOverlay ? 'linear-gradient(180deg, #121D30 0%, #0D1524 100%)' : '#0B090E',
        borderRight: isMobileOverlay ? 'none' : '1px solid rgba(212, 175, 55, 0.15)',
        display: 'flex',
        flexDirection: 'column',
        height: isMobileOverlay ? '100dvh' : '100vh',
        position: isMobileOverlay ? 'fixed' : 'sticky',
        top: 0,
        left: 0,
        bottom: isMobileOverlay ? 0 : undefined,
        padding: 0,
        paddingTop: isMobileOverlay ? 'env(safe-area-inset-top, 0px)' : 0,
        boxSizing: 'border-box',
        overflow: 'hidden',
        zIndex: isMobileOverlay ? 9999 : 50,
        fontFamily: "'Poppins', sans-serif",
        color: '#FFFFFF',
        // Sem transição de largura: animar largura recalcula a tela inteira a cada quadro (travava ao recolher)
      }}>
      {isMobileOverlay && <style>{`
        .f5-sidebar-mobile .f5-sidebar-top { padding: 8px 14px 4px !important; }
        .f5-sidebar-mobile .f5-sidebar-top button { min-height: 44px; }
        .f5-sidebar-mobile .f5-sidebar-top button.f5-sidebar-close { width: 44px !important; min-width: 44px !important; height: 44px !important; border-radius: 50% !important; padding: 0 !important; aspect-ratio: 1 / 1; }
        .f5-sidebar-mobile .f5-sidebar-top > div:first-child { min-height: 48px; gap: 8px; margin-bottom: 8px; }
        .f5-sidebar-mobile .f5-sidebar-top > div:first-child > div[style*="min-height"] { min-height: 48px !important; }
        .f5-sidebar-mobile [style*="background: rgb(20, 17, 24)"] { padding: 10px 12px !important; min-height: 64px; border-radius: 16px !important; gap: 12px !important; }
        .f5-sidebar-mobile [style*="background: rgb(20, 17, 24)"] [style*="width: 26px"] { width: 42px !important; height: 42px !important; min-width: 42px; }
        .f5-sidebar-mobile [style*="background: rgb(20, 17, 24)"] [style*="font-size: 0.52rem"] { font-size: 0.72rem !important; }
        .f5-sidebar-mobile [style*="background: rgb(20, 17, 24)"] [style*="font-size: 0.74rem"], .f5-sidebar-mobile [style*="background: rgb(20, 17, 24)"] [style*="font-size: 0.7"] { font-size: 1.12rem !important; }
        .f5-sidebar-mobile div:has(> svg.lucide-settings) { width: 44px !important; height: 44px !important; min-width: 44px; border-radius: 12px !important; }
        .f5-sidebar-mobile svg.lucide-settings { width: 24px; height: 24px; }
        .f5-sidebar-mobile .admin-sidebar-scroll { padding-top: 4px !important; }
        .f5-sidebar-mobile .f5-nav-item { min-height: 44px; padding: 0 12px !important; gap: 12px !important; font-size: 0.9rem !important; font-weight: 600 !important; border-radius: 12px !important; }
        .f5-sidebar-mobile .f5-nav-item > span:first-of-type svg { width: 19px; height: 19px; }
        .f5-sidebar-mobile .f5-nav-item.f5-nav-sub { min-height: 40px; font-size: 0.85rem !important; padding-left: 26px !important; }
        .f5-sidebar-mobile .f5-nav-item [style*="min-width: 18px"], .f5-sidebar-mobile .f5-nav-item [style*="minWidth"] { transform: scale(1.15); }
        .f5-sidebar-mobile .f5-nav-section { font-size: 0.7rem !important; padding: 10px 10px 4px !important; letter-spacing: 0.08em !important; }
        .f5-sidebar-mobile .f5-sidebar-footer { padding: 12px 16px calc(12px + env(safe-area-inset-bottom, 0px)) !important; background: #0B1320 !important; border-top: 1px solid rgba(255,255,255,0.08) !important; }
        .f5-sidebar-mobile .f5-sidebar-footer [style*="font-size: 0.80rem"] { font-size: 1rem !important; }
        .f5-sidebar-mobile .f5-sidebar-footer [style*="font-size: 0.66rem"] { font-size: 0.82rem !important; }
        .f5-sidebar-mobile .admin-sidebar-scroll { padding: 0 12px 16px !important; gap: 14px !important; }
      `}</style>}
      {/* 🔒 Topo Fixo: Brand Header & Seletor de Negócios (Sempre Visível) */}
      <div className="f5-sidebar-top" style={{
        flexShrink: 0,
        padding: isMobileOverlay
          ? '10px 16px 4px 16px'
          : isCollapsed
            ? '14px 6px 6px 6px'
            : '14px 10px 6px 10px',
        boxSizing: 'border-box',
      }}>
        {/* Brand Header: F5 System Official Logos */}
        <div style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: isCollapsed && !isMobileOverlay ? 'center' : 'space-between',
          paddingBottom: '10px',
          borderBottom: '1px solid rgba(var(--brand-rgb, 20, 169, 215), 0.2)',
          marginBottom: '10px',
          position: 'relative',
        }}>
          {isCollapsed && !isMobileOverlay ? (
            <div style={{
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'center',
              gap: '8px',
              width: '100%',
            }}>
              {/* F5 Official Símbolo/Mark - Limpo, com Easter Egg de Refresh */}
              <div
                title="F5 System • Atualizar tela"
                onClick={handleLogoRefresh}
                style={{
                  width: '32px',
                  height: '32px',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  boxSizing: 'border-box',
                  cursor: 'pointer',
                  transition: 'transform 0.15s ease',
                }}
                onMouseEnter={(e) => {
                  e.currentTarget.style.transform = 'scale(1.08)';
                }}
                onMouseLeave={(e) => {
                  e.currentTarget.style.transform = 'scale(1)';
                }}
              >
                {myBrand ? (
                  <span style={{ display: 'flex', transform: isRefreshingLogo ? 'rotate(360deg)' : 'none', transition: 'transform 0.6s cubic-bezier(0.34, 1.56, 0.64, 1)' }}>
                    <BrandMark brand={myBrand} size={40} />
                  </span>
                ) : (
                <img
                  src={entitlements.brand_logo_url || '/f5_mark.webp'}
                  alt="F5"
                  onError={(e) => {
                    e.currentTarget.style.display = 'none';
                    const fb = e.currentTarget.parentElement?.querySelector('.f5-mark-fallback') as HTMLElement;
                    if (fb) fb.style.display = 'flex';
                  }}
                  style={{
                    width: '28px',
                    height: '28px',
                    objectFit: 'contain',
                    transform: isRefreshingLogo ? 'rotate(360deg)' : 'none',
                    transition: 'transform 0.6s cubic-bezier(0.34, 1.56, 0.64, 1)',
                  }}
                />
                )}
                <div
                  className="f5-mark-fallback"
                  style={{
                    display: 'none',
                    width: '28px',
                    height: '28px',
                    borderRadius: '6px',
                    background: 'linear-gradient(135deg, var(--brand, #14A9D7) 0%, #06B6D4 100%)',
                    color: '#080C14',
                    fontWeight: 900,
                    fontSize: '0.72rem',
                    alignItems: 'center',
                    justifyContent: 'center',
                    boxShadow: '0 0 10px rgba(var(--brand-rgb, 20, 169, 215), 0.5)',
                  }}
                >
                  F5
                </div>
              </div>

              {/* Expand button */}
              <button
              type="button"
              onClick={onToggleCollapse}
              title="Expandir Menu Lateral"
              style={{
                width: '26px',
                height: '26px',
                borderRadius: '6px',
                background: 'rgba(255, 255, 255, 0.06)',
                border: '1px solid rgba(var(--brand-rgb, 20, 169, 215), 0.3)',
                color: 'var(--brand, #14A9D7)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                cursor: 'pointer',
                transition: 'background-color 0.15s ease, border-color 0.15s ease, color 0.15s ease, box-shadow 0.15s ease, opacity 0.15s ease, transform 0.15s ease',
              }}
              onMouseEnter={(e) => {
                e.currentTarget.style.background = 'rgba(var(--brand-rgb, 20, 169, 215), 0.2)';
                e.currentTarget.style.transform = 'scale(1.05)';
              }}
              onMouseLeave={(e) => {
                e.currentTarget.style.background = 'rgba(255, 255, 255, 0.06)';
                e.currentTarget.style.transform = 'scale(1)';
              }}
            >
              <ChevronRight size={15} />
            </button>
          </div>
        ) : (
          <>
            <div style={{
              width: '100%',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              position: 'relative',
              minHeight: '30px',
            }}>
              {/* Centered Logo in the Middle with Easter Egg Refresh */}
              <div
                title="F5 System • Atualizar tela"
                onClick={handleLogoRefresh}
                style={{
                  display: 'flex',
                  flexDirection: 'column',
                  alignItems: isMobileOverlay ? 'flex-start' : 'center',
                  justifyContent: isMobileOverlay ? 'flex-start' : 'center',
                  width: '100%',
                  cursor: 'pointer',
                  transition: 'transform 0.15s ease',
                }}
                onMouseEnter={(e) => {
                  e.currentTarget.style.transform = 'scale(1.04)';
                }}
                onMouseLeave={(e) => {
                  e.currentTarget.style.transform = 'scale(1)';
                }}
              >
                {myBrand ? (
                  <span style={{ display: 'flex', alignSelf: isMobileOverlay ? 'flex-start' : 'center', opacity: isRefreshingLogo ? 0.75 : 1 }}>
                    <BrandLogos brand={myBrand} size={isMobileOverlay ? 60 : 50} onDark />
                  </span>
                ) : (
                <img
                  src={entitlements.brand_logo_url || '/f5_logo.webp'}
                  alt={entitlements.brand_name || 'F5 System'}
                  onError={(e) => {
                    e.currentTarget.style.display = 'none';
                    const fb = e.currentTarget.parentElement?.querySelector('.f5-logo-fallback') as HTMLElement;
                    if (fb) fb.style.display = 'flex';
                  }}
                  style={{
                    height: isMobileOverlay ? '40px' : '24px',
                    width: 'auto',
                    maxWidth: isMobileOverlay ? '190px' : '110px',
                    objectFit: 'contain',
                    display: 'block',
                    margin: isMobileOverlay ? '0' : '0 auto',
                    transform: isRefreshingLogo ? 'scale(0.96)' : 'none',
                    opacity: isRefreshingLogo ? 0.75 : 1,
                    filter: isRefreshingLogo ? 'drop-shadow(0 0 8px rgba(var(--brand-rgb, 20, 169, 215), 0.6))' : 'none',
                    transition: 'background-color 0.25s ease, border-color 0.25s ease, color 0.25s ease, box-shadow 0.25s ease, opacity 0.25s ease, transform 0.25s ease',
                  }}
                />
                )}
                <div
                  className="f5-logo-fallback"
                  style={{
                    display: 'none',
                    alignItems: 'center',
                    gap: '5px',
                    margin: '0 auto',
                    userSelect: 'none',
                  }}
                >
                  <span style={{
                    fontSize: '1.05rem',
                    fontWeight: 900,
                    letterSpacing: '-0.5px',
                    color: 'var(--brand, #14A9D7)',
                    textShadow: '0 0 12px rgba(var(--brand-rgb, 20, 169, 215), 0.6)',
                  }}>
                    F5
                  </span>
                  <span style={{
                    fontSize: '0.74rem',
                    fontWeight: 800,
                    letterSpacing: '1.5px',
                    color: '#FFFFFF',
                    textTransform: 'uppercase',
                  }}>
                    SYSTEM
                  </span>
                </div>
              </div>

              {/* Collapse button positioned neatly on the right (oculto no menu inteligente) */}
              {!isMobileOverlay && onToggleCollapse && (
                <button
                  type="button"
                  onClick={onToggleCollapse}
                  title="Recolher Menu Lateral"
                  style={{
                    position: 'absolute',
                    right: 0,
                    top: '50%',
                    transform: 'translateY(-50%)',
                    width: '24px',
                    height: '24px',
                    borderRadius: '6px',
                    background: 'rgba(255, 255, 255, 0.06)',
                    border: '1px solid rgba(var(--brand-rgb, 20, 169, 215), 0.25)',
                    color: 'var(--brand, #14A9D7)',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    cursor: 'pointer',
                    transition: 'background-color 0.15s ease, border-color 0.15s ease, color 0.15s ease, box-shadow 0.15s ease, opacity 0.15s ease, transform 0.15s ease',
                    zIndex: 2,
                  }}
                  onMouseEnter={(e) => {
                    e.currentTarget.style.background = 'rgba(var(--brand-rgb, 20, 169, 215), 0.2)';
                    e.currentTarget.style.transform = 'translateY(-50%) scale(1.05)';
                  }}
                  onMouseLeave={(e) => {
                    e.currentTarget.style.background = 'rgba(255, 255, 255, 0.06)';
                    e.currentTarget.style.transform = 'translateY(-50%) scale(1)';
                  }}
                >
                  <ChevronLeft size={14} />
                </button>
              )}
            </div>

            {/* Mobile Close Button */}
            {isMobileOverlay && onCloseMobile && (
              <button
                type="button"
                onClick={onCloseMobile}
                className="f5-sidebar-close"
                style={{
                  background: 'rgba(255, 255, 255, 0.08)',
                  border: '1px solid rgba(255, 255, 255, 0.15)',
                  color: '#FFFFFF',
                  borderRadius: '50%',
                  width: '44px',
                  height: '44px',
                  padding: 0,
                  flexShrink: 0,
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  cursor: 'pointer',
                }}
              >
                <X size={22} />
              </button>
            )}
          </>
        )}
      </div>

      {/* Luxury Custom Venue Switcher Popover with Logos & Globo */}
      {!currentUser?.isFirstAccess && (allowedVenues.length > 0 || isPlatformAdmin || hasSpaceChoices) && (
        <div ref={venueDropdownRef} style={{ position: 'relative', marginBottom: '10px' }}>
          {/* Se o colaborador possui apenas 1 casa, exibe a logo e nome do negócio com orgulho, SEM dropdown e com engrenagem integrada */}
          {((userRole as string) !== 'master' && allowedVenues.length === 1 && !hasSpaceChoices && !isPlatformAdmin) ? (
            <div
              title={`Seu Negócio Oficial: ${allowedVenues[0].name}`}
              style={{
                width: '100%',
                background: '#141118',
                border: '1px solid rgba(var(--brand-rgb, 20, 169, 215), 0.35)',
                borderRadius: '10px',
                padding: '6px 8px',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: '8px',
                textAlign: 'left',
                boxSizing: 'border-box',
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px', minWidth: 0, flex: 1 }}>
                {renderVenueIconBadge(allowedVenues[0], 26)}
                {!isCollapsed && (
                  <div style={{ minWidth: 0, flex: 1 }}>
                    <div style={{ fontSize: '0.52rem', textTransform: 'uppercase', color: 'var(--brand, #14A9D7)', fontWeight: 800, letterSpacing: '0.5px' }}>
                      Seu Negócio
                    </div>
                    <div style={{
                      fontSize: '0.74rem',
                      fontWeight: 800,
                      color: '#FFFFFF',
                      whiteSpace: 'nowrap',
                      overflow: 'hidden',
                      textOverflow: 'ellipsis',
                    }}>
                      {allowedVenues[0].name}
                    </div>
                  </div>
                )}
              </div>
              {!isCollapsed && (
                <div
                  role="button"
                  tabIndex={0}
                  onClick={(e) => {
                    e.stopPropagation();
                    onSelectTab('system-settings');
                  }}
                  title="Central de Negócios, Colaboradores e Avatares"
                  style={{
                    padding: '4px',
                    borderRadius: '6px',
                    color: '#94A3B8',
                    cursor: 'pointer',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    flexShrink: 0,
                    transition: 'color 0.15s ease, background 0.15s ease',
                  }}
                  onMouseEnter={(e) => {
                    e.currentTarget.style.color = 'var(--brand, #14A9D7)';
                    e.currentTarget.style.background = 'rgba(var(--brand-rgb, 20, 169, 215), 0.15)';
                  }}
                  onMouseLeave={(e) => {
                    e.currentTarget.style.color = '#94A3B8';
                    e.currentTarget.style.background = 'transparent';
                  }}
                >
                  <Settings size={15} />
                </div>
              )}
            </div>
          ) : isCollapsed && !isMobileOverlay ? (
            <button
              data-venue-trigger="true"
              type="button"
              onClick={(e) => {
                const rect = e.currentTarget.getBoundingClientRect();
                setVenuePopoverPos({ top: rect.top, left: rect.right + 8 });
                setIsVenueDropdownOpen(v => !v);
              }}
              onMouseEnter={(e) => {
                const rect = e.currentTarget.getBoundingClientRect();
                setVenuePopoverPos({ top: rect.top, left: rect.right + 8 });
                setCustomTooltip(null);
                e.currentTarget.style.borderColor = 'var(--brand, #14A9D7)';
                e.currentTarget.style.transform = 'scale(1.05)';
              }}
              onMouseLeave={(e) => {
                e.currentTarget.style.borderColor = isVenueDropdownOpen ? 'var(--brand, #14A9D7)' : 'rgba(var(--brand-rgb, 20, 169, 215), 0.35)';
                e.currentTarget.style.transform = 'scale(1)';
              }}
              style={{
                width: '38px',
                height: '38px',
                margin: '0 auto',
                background: isVenueDropdownOpen ? 'rgba(var(--brand-rgb, 20, 169, 215), 0.16)' : '#141118',
                border: isVenueDropdownOpen ? '1.5px solid var(--brand, #14A9D7)' : '1px solid rgba(var(--brand-rgb, 20, 169, 215), 0.35)',
                borderRadius: '10px',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                cursor: 'pointer',
                transition: 'background-color 0.15s ease, border-color 0.15s ease, color 0.15s ease, box-shadow 0.15s ease, opacity 0.15s ease, transform 0.15s ease',
              }}
            >
              {shownVenue ? renderVenueIconBadge(shownVenue, 28) : <Globe size={18} color="var(--brand, #14A9D7)" />}
            </button>
          ) : (
            <div
              onClick={() => setIsVenueDropdownOpen(v => !v)}
              style={{
                width: '100%',
                background: isVenueDropdownOpen ? 'rgba(var(--brand-rgb, 20, 169, 215), 0.12)' : '#141118',
                border: `1px solid ${isVenueDropdownOpen ? 'var(--brand, #14A9D7)' : 'rgba(var(--brand-rgb, 20, 169, 215), 0.35)'}`,
                borderRadius: '10px',
                padding: '6px 8px',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: '6px',
                cursor: 'pointer',
                textAlign: 'left',
                transition: 'background-color 0.2s ease, border-color 0.2s ease, color 0.2s ease, box-shadow 0.2s ease, opacity 0.2s ease, transform 0.2s ease',
                boxSizing: 'border-box',
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: '6px', minWidth: 0, flex: 1 }}>
                {renderVenueIconBadge(shownVenue, 24)}
                <div style={{ minWidth: 0, flex: 1 }}>
                  <div style={{ fontSize: '0.52rem', textTransform: 'uppercase', color: 'var(--brand, #14A9D7)', fontWeight: 800, letterSpacing: '0.5px' }}>
                    Negócio
                  </div>
                  <div style={{
                    fontSize: '0.72rem',
                    fontWeight: 700,
                    color: '#FFFFFF',
                    whiteSpace: 'nowrap',
                    overflow: 'hidden',
                    textOverflow: 'ellipsis',
                  }}>
                    {shownVenue?.name || (allowedVenues.length === 0 ? (mySpaces.find(sp => sp.isActive)?.name || 'Espaço de trabalho') : userRole === 'master' ? 'Todas' : `Todas (${allowedVenues.length})`)}
                  </div>
                </div>
              </div>

              {/* Engrenagem simples no lugar da setinha */}
              <div
                role="button"
                tabIndex={0}
                onClick={(e) => {
                  e.stopPropagation();
                  onSelectTab('system-settings');
                }}
                title="Central de Negócios, Colaboradores e Avatares"
                style={{
                  padding: '4px',
                  borderRadius: '6px',
                  color: '#94A3B8',
                  cursor: 'pointer',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  flexShrink: 0,
                  transition: 'color 0.15s ease, background 0.15s ease',
                }}
                onMouseEnter={(e) => {
                  e.currentTarget.style.color = 'var(--brand, #14A9D7)';
                  e.currentTarget.style.background = 'rgba(var(--brand-rgb, 20, 169, 215), 0.15)';
                }}
                onMouseLeave={(e) => {
                  e.currentTarget.style.color = '#94A3B8';
                  e.currentTarget.style.background = 'transparent';
                }}
              >
                <Settings size={15} />
              </div>
            </div>
          )}

          {/* Venue Switcher Popover Menu (Bordas no azul do sistema) */}
          {isVenueDropdownOpen && (userRole === 'master' || allowedVenues.length > 1 || hasSpaceChoices || isPlatformAdmin) && (
            <div
              data-venue-popover="true"
              style={{
                position: isCollapsed ? 'fixed' : 'absolute',
                top: isCollapsed ? `${venuePopoverPos?.top ?? 60}px` : '100%',
                left: isCollapsed ? `${venuePopoverPos?.left ?? 64}px` : 0,
                right: isCollapsed ? undefined : 0,
                width: isCollapsed ? '230px' : undefined,
                marginTop: isCollapsed ? '0px' : '6px',
                background: '#141118',
                border: '1.5px solid rgba(var(--brand-rgb, 20, 169, 215), 0.45)',
                borderRadius: '12px',
                padding: '6px',
                boxShadow: '0 12px 32px rgba(0,0,0,0.85), 0 0 20px rgba(var(--brand-rgb, 20, 169, 215), 0.18)',
                zIndex: 999999,
                display: 'flex',
                flexDirection: 'column',
                gap: '4px',
              }}
            >
              {allowedVenues.length > 1 && (
                <button
                  type="button"
                  onClick={() => {
                    setActiveVenueId(null);
                    setIsVenueDropdownOpen(false);
                  }}
                  style={{
                    width: '100%',
                    padding: '8px 10px',
                    borderRadius: '8px',
                    background: activeVenueId === null ? 'rgba(var(--brand-rgb, 20, 169, 215), 0.2)' : 'transparent',
                    border: activeVenueId === null ? '1px solid var(--brand, #14A9D7)' : '1px solid transparent',
                    color: activeVenueId === null ? 'var(--brand, #14A9D7)' : '#FFFFFF',
                    fontSize: '0.76rem',
                    fontWeight: activeVenueId === null ? 700 : 500,
                    textAlign: 'left',
                    cursor: 'pointer',
                    display: 'flex',
                    alignItems: 'center',
                    gap: '8px',
                  }}
                >
                  {renderVenueIconBadge(null, 24)}
                  <span>{userRole === 'master' ? 'Todos os Negócios' : `Todos os Negócios (${allowedVenues.length})`}</span>
                </button>
              )}

              {allowedVenues.map(venue => {
                const isSelected = activeVenueId === venue.id;
                return (
                  <button
                    key={venue.id}
                    type="button"
                    onClick={() => {
                      setActiveVenueId(venue.id);
                      setIsVenueDropdownOpen(false);
                    }}
                    style={{
                      width: '100%',
                      padding: '8px 10px',
                      borderRadius: '8px',
                      background: isSelected ? 'rgba(var(--brand-rgb, 20, 169, 215), 0.2)' : 'transparent',
                      border: isSelected ? '1px solid var(--brand, #14A9D7)' : '1px solid transparent',
                      color: isSelected ? 'var(--brand, #14A9D7)' : '#FFFFFF',
                      fontSize: '0.76rem',
                      fontWeight: isSelected ? 700 : 500,
                      textAlign: 'left',
                      cursor: 'pointer',
                      display: 'flex',
                      alignItems: 'center',
                      gap: '8px',
                    }}
                  >
                    {renderVenueIconBadge(venue, 24)}
                    <span style={{ whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                      {venue.name}
                    </span>
                  </button>
                );
              })}
              {(isPlatformAdmin || hasSpaceChoices || userRole === 'master') && (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '3px', paddingTop: '6px', marginTop: '2px', borderTop: '1px solid rgba(148,163,184,0.18)' }}>
                  <div style={{ fontSize: '0.52rem', textTransform: 'uppercase', color: '#94A3B8', fontWeight: 800, letterSpacing: '0.5px', padding: '2px 6px' }}>Mudar de espaço de trabalho</div>
                  {isPlatformAdmin && ['Gestão'].map(label => {
                    const mode = label === 'Gestão' ? 'console' : 'tests';
                    return (
                      <button key={label} type="button" onClick={() => goPlatform(mode)}
                        style={{ width: '100%', padding: '8px 10px', borderRadius: '8px', background: 'transparent', border: '1px solid transparent', color: '#FFFFFF', fontSize: '0.76rem', fontWeight: 500, textAlign: 'left', cursor: 'pointer', display: 'flex', alignItems: 'center', gap: '8px' }}>
                        <ArrowLeftRight size={14} /><span>{label}</span>
                      </button>
                    );
                  })}
                  {mySpaces.filter(sp => !sp.isActive).map(sp => (
                    <button key={sp.spaceId} type="button" disabled={switchingSpace !== null}
                      onClick={() => { setSwitchingSpace(sp.spaceId); void spaceService.switchTo(sp.spaceId, purgeAllTenantStorage).catch(() => setSwitchingSpace(null)); }}
                      style={{ width: '100%', padding: '8px 10px', borderRadius: '8px', background: 'transparent', border: '1px solid transparent', color: '#FFFFFF', fontSize: '0.76rem', fontWeight: 500, textAlign: 'left', cursor: switchingSpace ? 'wait' : 'pointer', display: 'flex', alignItems: 'center', gap: '8px', opacity: switchingSpace && switchingSpace !== sp.spaceId ? 0.5 : 1 }}>
                      <ArrowLeftRight size={14} /><span style={{ whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{sp.name}</span>
                    </button>
                  ))}
                  {!isPlatformAdmin && (
                    <button type="button" onClick={() => {
                      setIsVenueDropdownOpen(false);
                      // com vaga no plano: fluxo de criação (por ora feito pelo suporte); sem vaga ou sem plano: página de upgrade (provisório: suporte)
                      if (canAddSpace) openSpacePicker(); else askUpgrade('workspaces');
                    }}
                      style={{ width: '100%', padding: '8px 10px', borderRadius: '8px', background: 'transparent', border: '1px dashed rgba(148,163,184,0.4)', color: '#94A3B8', fontSize: '0.74rem', fontWeight: 600, textAlign: 'left', cursor: 'pointer', display: 'flex', alignItems: 'center', gap: '8px' }}>
                      <Plus size={14} /><span style={{ flex: 1 }}>Adicionar novo espaço</span>
                    </button>
                  )}
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* Vendo com os Olhos de (Abaixo do dropdown de negócios) */}
      {viewingAsCollaborator && (
        <div
          style={{
            marginBottom: '10px',
            background: 'linear-gradient(135deg, rgba(var(--brand-rgb, 20, 169, 215), 0.14) 0%, rgba(var(--brand-rgb, 20, 169, 215), 0.04) 100%)',
            border: '1px solid rgba(var(--brand-rgb, 20, 169, 215), 0.35)',
            borderRadius: '10px',
            padding: isCollapsed ? '6px 4px' : '7px 9px',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: '8px',
            boxShadow: '0 4px 14px rgba(var(--brand-rgb, 20, 169, 215), 0.10)',
          }}
        >
          {isCollapsed ? (
            <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '4px', width: '100%' }}>
              <div title={`Vendo com os olhos de ${viewingAsCollaborator.name}`}>
                <SafeAvatar src={viewingAsCollaborator.avatarUrl} name={viewingAsCollaborator.name} size={28} />
              </div>
              <button
                type="button"
                onClick={() => setViewingAsCollaborator(null)}
                title="Sair do modo de visualização"
                style={{
                  background: 'rgba(239, 68, 68, 0.2)',
                  border: '1px solid rgba(239, 68, 68, 0.4)',
                  color: '#EF4444',
                  borderRadius: '6px',
                  width: '24px',
                  height: '24px',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  cursor: 'pointer',
                  padding: 0,
                }}
              >
                <X size={12} />
              </button>
            </div>
          ) : (
            <>
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px', minWidth: 0, flex: 1 }}>
                <SafeAvatar src={viewingAsCollaborator.avatarUrl} name={viewingAsCollaborator.name} size={28} />
                <div style={{ minWidth: 0, flex: 1 }}>
                  <div style={{
                    fontSize: '0.54rem',
                    fontWeight: 800,
                    textTransform: 'uppercase',
                    letterSpacing: '0.5px',
                    color: 'var(--brand, #14A9D7)',
                    lineHeight: 1.1,
                  }}>
                    Vendo com os olhos
                  </div>
                  <div style={{
                    fontSize: '0.74rem',
                    fontWeight: 700,
                    color: '#FFFFFF',
                    whiteSpace: 'nowrap',
                    overflow: 'hidden',
                    textOverflow: 'ellipsis',
                    lineHeight: 1.25,
                  }}>
                    {viewingAsCollaborator.name}
                  </div>
                </div>
              </div>

              <button
                type="button"
                onClick={() => setViewingAsCollaborator(null)}
                title="Sair e voltar à sua visão nativa"
                style={{
                  background: 'rgba(255, 255, 255, 0.06)',
                  border: '1px solid rgba(255, 255, 255, 0.15)',
                  color: '#94A3B8',
                  borderRadius: '6px',
                  width: '24px',
                  height: '24px',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  cursor: 'pointer',
                  flexShrink: 0,
                  transition: 'background-color 0.15s ease, border-color 0.15s ease, color 0.15s ease, box-shadow 0.15s ease, opacity 0.15s ease, transform 0.15s ease',
                  padding: 0,
                }}
                onMouseEnter={(e) => {
                  e.currentTarget.style.background = 'rgba(239, 68, 68, 0.2)';
                  e.currentTarget.style.borderColor = 'rgba(239, 68, 68, 0.5)';
                  e.currentTarget.style.color = '#EF4444';
                }}
                onMouseLeave={(e) => {
                  e.currentTarget.style.background = 'rgba(255, 255, 255, 0.06)';
                  e.currentTarget.style.borderColor = 'rgba(255, 255, 255, 0.15)';
                  e.currentTarget.style.color = '#94A3B8';
                }}
              >
                <X size={13} />
              </button>
            </>
          )}
        </div>
      )}
      </div>

      <style>{'.f5-menu-sec:empty{display:none!important}'}</style>
      {/* Visualização do menu (presets): abaixo dos negócios (no celular, abaixo da busca) */}
      {!isCollapsed && !isMobileOverlay && menuPreset.canChoose && <MenuPresetBar preset={menuPreset} />}


      {/* 📜 Miolo com Rolagem Suave entre o Topo e o Rodapé */}
      <div
        className="admin-sidebar-scroll"
        style={{
          flex: 1,
          minHeight: 0,
          overflowY: 'auto',
          overflowX: 'hidden',
          padding: isMobileOverlay
            ? '0 14px 14px 14px'
            : isCollapsed
              ? '4px 6px 14px 6px'
              : '4px 8px 14px 8px',
          boxSizing: 'border-box',
          display: 'flex',
          flexDirection: 'column',
          gap: isCollapsed ? '8px' : '10px',
        }}
      >
        {/* Se não há casas de festa registradas para esta conta Master/Dev, foca exclusivamente no registro da 1ª casa */}
        {(venues.length === 0 && userRole === 'master' && isInitialSyncComplete) ? (
        <div style={{
          flex: 1,
          display: 'flex',
          flexDirection: 'column',
          gap: '12px',
        }}>
          {isDevUser && (
            <div style={{
              background: 'linear-gradient(135deg, rgba(var(--brand-rgb, 14, 165, 233), 0.16) 0%, rgba(15, 23, 42, 0.75) 100%)',
              border: '1.5px solid rgba(var(--brand-rgb, 56, 189, 248), 0.45)',
              borderRadius: '12px',
              padding: isCollapsed ? '6px 2px' : '8px 6px',
              boxShadow: '0 4px 18px rgba(var(--brand-rgb, 14, 165, 233), 0.15)',
            }}>
              {!isCollapsed && (
                <div style={{
                  fontSize: '0.58rem',
                  fontWeight: 900,
                  textTransform: 'uppercase',
                  color: 'var(--brand-light, #38BDF8)',
                  letterSpacing: '0.8px',
                  padding: '0 6px 6px 6px',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  borderBottom: '1px solid rgba(var(--brand-rgb, 56, 189, 248), 0.2)',
                  marginBottom: '6px',
                }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '5px' }}>
                    <Sliders size={12} color="var(--brand-light, #38BDF8)" />
                    <span>Desenvolvedor & Suporte</span>
                  </div>
                  <span style={{
                    fontSize: '0.48rem',
                    background: 'rgba(var(--brand-rgb, 56, 189, 248), 0.25)',
                    color: 'var(--brand-light, #38BDF8)',
                    padding: '1px 5px',
                    borderRadius: '4px',
                    fontWeight: 900,
                    border: '1px solid rgba(var(--brand-rgb, 56, 189, 248), 0.45)',
                    boxShadow: '0 0 8px rgba(var(--brand-rgb, 56, 189, 248), 0.3)',
                  }}>
                    ROOT
                  </span>
                </div>
              )}
              <div style={{ display: 'flex', flexDirection: 'column', gap: '3px' }}>
                {devItems.map(item => renderNavButton(item))}
              </div>
            </div>
          )}

          <div style={{
            background: 'rgba(212, 175, 55, 0.12)',
            border: '1px solid rgba(212, 175, 55, 0.35)',
            borderRadius: '12px',
            padding: isCollapsed ? '8px 4px' : '12px',
            textAlign: 'center',
          }}>
            <Building2 size={22} color="#D4AF37" style={{ margin: '0 auto 4px auto' }} />
            {!isCollapsed && (
              <>
                <div style={{ fontSize: '0.78rem', fontWeight: 800, color: '#FFFFFF', marginBottom: '4px' }}>
                  1ª Casa de Festas
                </div>
                <div style={{ fontSize: '0.68rem', color: '#D3E0EA', lineHeight: 1.35 }}>
                  Cadastre seu primeiro negócio para liberar o CRM e a equipe.
                </div>
              </>
            )}
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
            {renderNavButton({
              id: 'venues',
              label: 'Cadastrar Negócio',
              icon: <Building2 size={17} />,
            })}
          </div>
        </div>
      ) : currentUser?.isFirstAccess ? (
        <div style={{
          flex: 1,
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          justifyContent: 'center',
          padding: '24px 16px',
          textAlign: 'center',
          gap: '12px',
        }}>
          <div style={{
            width: '44px',
            height: '44px',
            borderRadius: '14px',
            background: 'rgba(var(--brand-rgb, 20, 169, 215), 0.12)',
            border: '1px solid rgba(var(--brand-rgb, 20, 169, 215), 0.35)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            color: 'var(--brand, #14A9D7)',
          }}>
            <Sparkles size={22} />
          </div>
          <div style={{ fontSize: '0.78rem', fontWeight: 700, color: '#FFFFFF' }}>
            Primeiro Acesso
          </div>
          <div style={{ fontSize: '0.7rem', color: '#8096A8', lineHeight: 1.45 }}>
            O menu será liberado assim que você concluir o cadastro do seu perfil.
          </div>
        </div>
      ) : (
        <div style={{
          display: 'flex',
          flexDirection: 'column',
          gap: isCollapsed ? '8px' : '10px',
          flex: 1,
        }}>
          {/* 0. Exclusive Developer Group: Destaque no Topo com Estilo Tech-Blue */}
          {isDevUser && (
            <div style={{
              background: 'linear-gradient(135deg, rgba(var(--brand-rgb, 14, 165, 233), 0.16) 0%, rgba(15, 23, 42, 0.75) 100%)',
              border: '1.5px solid rgba(var(--brand-rgb, 56, 189, 248), 0.45)',
              borderRadius: '12px',
              padding: isCollapsed ? '6px 2px' : '8px 6px',
              marginBottom: '4px',
              boxShadow: '0 4px 18px rgba(var(--brand-rgb, 14, 165, 233), 0.15)',
            }}>
              {!isCollapsed && (
                <div style={{
                  fontSize: '0.58rem',
                  fontWeight: 900,
                  textTransform: 'uppercase',
                  color: 'var(--brand-light, #38BDF8)',
                  letterSpacing: '0.8px',
                  padding: '0 6px 6px 6px',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  borderBottom: '1px solid rgba(var(--brand-rgb, 56, 189, 248), 0.2)',
                  marginBottom: '6px',
                }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '5px' }}>
                    <Sliders size={12} color="var(--brand-light, #38BDF8)" />
                    <span>Desenvolvedor & Suporte</span>
                  </div>
                  <span style={{
                    fontSize: '0.48rem',
                    background: 'rgba(var(--brand-rgb, 56, 189, 248), 0.25)',
                    color: 'var(--brand-light, #38BDF8)',
                    padding: '1px 5px',
                    borderRadius: '4px',
                    fontWeight: 900,
                    border: '1px solid rgba(var(--brand-rgb, 56, 189, 248), 0.45)',
                    boxShadow: '0 0 8px rgba(var(--brand-rgb, 56, 189, 248), 0.3)',
                  }}>
                    ROOT
                  </span>
                </div>
              )}
              <div style={{ display: 'flex', flexDirection: 'column', gap: '3px' }}>
                {devItems.map(item => renderNavButton(item))}
              </div>
            </div>
          )}

          <div className="f5-menu-sec" style={{ order: Math.max(0, menuPreset.orderOf('workspace') - 1), display: menuPreset.isHidden('workspace') || isCollapsed ? 'none' : 'flex', flexDirection: 'column', gap: '10px' }}>
            <div>
              {renderSectionHeader('Notícias', 'noticias')}
              {!collapsedSections['noticias'] && (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
                  {newsItems.map(item => renderNavButton(item))}
                </div>
              )}
            </div>
          </div>
          <div className="f5-menu-sec" style={{ order: menuPreset.orderOf('workspace'), display: menuPreset.isHidden('workspace') ? 'none' : 'flex', flexDirection: 'column', gap: isCollapsed ? '8px' : '10px' }}>
          {/* 1. Setor Workspace: Início, Tarefas, Equipe */}
          <div>
            {!isCollapsed && renderSectionHeader('Meu dia', 'workspace')}
            {(!isCollapsed ? !collapsedSections['workspace'] : true) && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
                {workspaceItems.map(item => renderNavButton(item))}
              </div>
            )}
          </div>

          {isCollapsed && <div style={{ height: '1px', background: 'rgba(255, 255, 255, 0.08)', margin: '3px 4px' }} />}

          </div>
          <div className="f5-menu-sec" style={{ order: menuPreset.orderOf('communication'), display: menuPreset.isHidden('communication') ? 'none' : 'flex', flexDirection: 'column', gap: isCollapsed ? '8px' : '10px' }}>
          {/* Comunicação: WhatsApp, Mensagens Rápidas e Central de Contatos */}
          <div>
            {!isCollapsed && renderSectionHeader('Comunicação', 'tools')}
            {(!isCollapsed ? !collapsedSections['tools'] : true) && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
                {communicationItems.map(item => renderNavButton(item))}
              </div>
            )}
          </div>

          {isCollapsed && <div style={{ height: '1px', background: 'rgba(255, 255, 255, 0.08)', margin: '3px 4px' }} />}

          </div>
          <div className="f5-menu-sec" style={{ order: menuPreset.orderOf('comercial'), display: menuPreset.isHidden('comercial') ? 'none' : 'flex', flexDirection: 'column', gap: isCollapsed ? '8px' : '10px' }}>
          {/* 2. Setor Comercial: Dashboard, Funil Comercial, Leads, Follow-up, Agendamentos */}
          {effectiveSectors.includes('comercial') && (
            isCollapsed && !isMobileOverlay ? (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '3px', width: '100%' }}>
                {renderCollapsedSectorButton('comercial')}
              </div>
            ) : (
              <div>
                {renderSectionHeader('Comercial', 'comercial')}
                {!collapsedSections['comercial'] && (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
                    {commercialItems.map(item => {
                      if (item.id === 'crm') {
                        const btn = renderNavButton(item);
                        return (
                          <React.Fragment key={item.id}>
                            {btn}
                            {pinnedCommercialFunnels.map(f => renderPinnedFunnelButton(f))}
                          </React.Fragment>
                        );
                      }
                      return renderNavButton(item);
                    })}
                  </div>
                )}
              </div>
            )
          )}

          {isCollapsed && effectiveSectors.includes('comercial') && <div style={{ height: '1px', background: 'rgba(255, 255, 255, 0.08)', margin: '3px 4px' }} />}

          </div>
          <div className="f5-menu-sec" style={{ order: menuPreset.orderOf('pos_venda'), display: menuPreset.isHidden('pos_venda') ? 'none' : 'flex', flexDirection: 'column', gap: isCollapsed ? '8px' : '10px' }}>
          {/* 3. Setor Pós-Venda: Funis de Pós-Venda, Clientes, App Aniversariantes, Compromissos */}
          {effectiveSectors.includes('pos_venda') && (
            isCollapsed && !isMobileOverlay ? (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '3px', width: '100%' }}>
                {renderCollapsedSectorButton('pos_venda')}
              </div>
            ) : (
              <div>
                {renderSectionHeader('Operação', 'pos_venda')}
                {!collapsedSections['pos_venda'] && (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
                    {postSaleItems.map(item => {
                      if (item.id === 'post-sale-crm') {
                        const btn = renderNavButton(item);
                        return (
                          <React.Fragment key={item.id}>
                            {btn}
                            {pinnedPostSaleFunnels.map(f => renderPinnedFunnelButton(f))}
                          </React.Fragment>
                        );
                      }
                      return renderNavButton(item);
                    })}
                  </div>
                )}
              </div>
            )
          )}

          {isCollapsed && effectiveSectors.includes('pos_venda') && <div style={{ height: '1px', background: 'rgba(255, 255, 255, 0.08)', margin: '3px 4px' }} />}

          </div>
          <div className="f5-menu-sec" style={{ order: menuPreset.orderOf('financeiro'), display: menuPreset.isHidden('financeiro') ? 'none' : 'flex', flexDirection: 'column', gap: isCollapsed ? '8px' : '10px' }}>
          {/* 4. Setor Financeiro / Finanças (Retrátil com badge DEV) */}
          {isCollapsed && (effectiveSectors.includes('gerencia') || userRole === 'master') && <div style={{ height: '1px', background: 'rgba(255, 255, 255, 0.08)', margin: '3px 4px' }} />}

          </div>
          <div className="f5-menu-sec" style={{ order: menuPreset.orderOf('gerencia'), display: menuPreset.isHidden('gerencia') ? 'none' : 'flex', flexDirection: 'column', gap: isCollapsed ? '8px' : '10px' }}>
          {/* 5. Gerência (Em Breve) */}
          {(isDevUser || userRole === 'master' || effectiveSectors.includes('gerencia')) && (
            isCollapsed && !isMobileOverlay ? (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '3px', width: '100%' }}>
                {renderCollapsedSectorButton('gerencia')}
              </div>
            ) : (
              <div>
                <div style={{
                  fontSize: '0.56rem',
                  fontWeight: 800,
                  textTransform: 'uppercase',
                  color: '#8096A8',
                  letterSpacing: '0.6px',
                  padding: '4px 6px',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  cursor: 'pointer',
                }}
                  onClick={() => toggleSection('gerencia')}
                >
                  <span>Gerência</span>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                    <span style={{ fontSize: '0.48rem', background: 'rgba(148, 163, 184, 0.12)', color: 'var(--adm-text-muted)', padding: '1px 4px', borderRadius: '3px' }}>
                      Em Breve
                    </span>
                    <ChevronDown size={11} style={{ transform: collapsedSections['gerencia'] ? 'rotate(-90deg)' : 'none', transition: 'transform 0.15s ease' }} />
                  </div>
                </div>
                {!collapsedSections['gerencia'] && (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
                    {masterItems.map(item => renderNavButton(item))}
                  </div>
                )}
              </div>
            )
          )}

          </div>
          <div className="f5-menu-sec" style={{ order: menuPreset.orderOf('marketing'), display: menuPreset.isHidden('marketing') ? 'none' : 'flex', flexDirection: 'column', gap: isCollapsed ? '8px' : '10px' }}>
          {/* 6. Setor Marketing */}
          {canUseMarketing(effectiveUser) && (isModuleEnabled(entitlements, 'marketing') || isModuleEnabled(entitlements, 'sites')) && (
            <div>
              {!isCollapsed && <div style={{
                fontSize: '0.56rem',
                fontWeight: 800,
                textTransform: 'uppercase',
                color: '#8096A8',
                letterSpacing: '0.6px',
                padding: '4px 6px',
              }}>
                <span>Marketing</span>
              </div>}
              <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
                {marketingItems.map(item => renderNavButton(item))}
              </div>
            </div>
          )}

          </div>
          <div className="f5-menu-sec" style={{ order: menuPreset.orderOf('diretoria'), display: menuPreset.isHidden('diretoria') ? 'none' : 'flex', flexDirection: 'column', gap: isCollapsed ? '8px' : '10px' }}>
          {/* 7. Diretoria: Aplicativos (só o Master) */}
          {canSeeDirectorate && (
            <div>
              {!isCollapsed && <div style={{
                fontSize: '0.56rem',
                fontWeight: 800,
                textTransform: 'uppercase',
                color: '#8096A8',
                letterSpacing: '0.6px',
                padding: '4px 6px',
              }}>
                <span>Diretoria</span>
              </div>}
              <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
                {directorateItems.map(item => renderNavButton(item))}
              </div>
            </div>
          )}

          </div>
        </div>
      )}
      </div>

      {/* 🔒 Rodapé Executivo do Usuário (Foto, Nome, Cargo, Logoff e Atalho de Perfil) */}
      {currentUser && (
        <div className="f5-sidebar-footer" style={{
          padding: isCollapsed ? '10px 4px' : '10px 12px',
          borderTop: '1px solid rgba(255, 255, 255, 0.08)',
          backgroundColor: 'rgb(10, 8, 14)',
          display: 'flex',
          alignItems: 'center',
          justifyContent: isCollapsed ? 'center' : 'space-between',
          gap: '8px',
          flexShrink: 0,
          boxSizing: 'border-box',
        }}>
          <div
            onClick={() => onSelectTab('settings')}
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: '10px',
              minWidth: 0,
              cursor: 'pointer',
              flex: 1,
            }}
            title="Abrir Configurações da Conta"
          >
            <div style={{
              borderRadius: '50%',
              padding: '1.5px',
              background: 'linear-gradient(135deg, rgba(var(--brand-rgb, 20, 169, 215), 0.8) 0%, rgba(212, 175, 55, 0.6) 100%)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              flexShrink: 0,
            }}>
              <SafeAvatar
                src={currentUser.avatarUrl}
                name={currentUser.name}
                size={32}
                borderRadius="50%"
                border="none"
              />
            </div>
            {!isCollapsed && (
              <div style={{ minWidth: 0, flex: 1 }}>
                <div style={{
                  fontSize: '0.80rem',
                  fontWeight: 700,
                  color: '#FFFFFF',
                  whiteSpace: 'nowrap',
                  overflow: 'hidden',
                  textOverflow: 'ellipsis',
                }}>
                  {currentUser.name}
                </div>
                <div style={{
                  fontSize: '0.66rem',
                  color: 'var(--brand, #14A9D7)',
                  fontWeight: 600,
                  whiteSpace: 'nowrap',
                  overflow: 'hidden',
                  textOverflow: 'ellipsis',
                }}>
                  {currentUser.role === 'master'
                    ? 'Diretor(a) Master'
                    : (currentUser.role === 'diretor' || currentUser.role === 'diretoria' || isUserDirector(currentUser))
                      ? 'Diretor(a)'
                      : (roleTitleOf({ jobRoles: collaborators.find(x => x.id === currentUser.id)?.jobRoles, customJobTitle: currentUser.customJobTitle }) || (
                          currentUser.role === 'dev' ? 'Desenvolvedor' :
                          currentUser.role === 'admin' || currentUser.role === 'gerencia' ? 'Gerência Geral' :
                          currentUser.role === 'closer' ? 'Closer • Fechamento' :
                          currentUser.role === 'sdr' ? 'SDR • Pré-Vendas' :
                          currentUser.role === 'crm' || currentUser.role === 'comercial' ? 'Especialista Comercial' :
                          currentUser.role === 'pos_venda' ? 'Pós-Venda' :
                          currentUser.role === 'financeiro' ? 'Financeiro' : 'Colaborador'
                        ))}
                </div>
              </div>
            )}
          </div>

          {!isCollapsed && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                logout();
              }}
              title="Sair da Conta (Logoff)"
              style={{
                background: 'transparent',
                border: 'none',
                color: '#94A3B8',
                padding: '6px',
                borderRadius: '6px',
                cursor: 'pointer',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                transition: 'background-color 0.15s ease, border-color 0.15s ease, color 0.15s ease, box-shadow 0.15s ease, opacity 0.15s ease, transform 0.15s ease',
              }}
              onMouseEnter={(e) => {
                e.currentTarget.style.color = '#EF4444';
                e.currentTarget.style.backgroundColor = 'rgba(239, 68, 68, 0.12)';
              }}
              onMouseLeave={(e) => {
                e.currentTarget.style.color = '#94A3B8';
                e.currentTarget.style.backgroundColor = 'transparent';
              }}
            >
              <LogOut size={16} />
            </button>
          )}
        </div>
      )}

      {/* Assinatura discreta quando o workspace usa a própria marca */}
      {myBrand && !isCollapsed && (
        <div style={{ flexShrink: 0, textAlign: 'center', fontSize: '0.56rem', fontWeight: 600, letterSpacing: '0.3px', color: '#64748B', padding: '4px 0 6px' }}>
          Desenvolvido por F5 System
        </div>
      )}

      {/* Flyout Flutuante Fora do Scroll da Sidebar */}
      {isCollapsed && !isMobileOverlay && collapsedSectorFlyout && renderSectorFlyout(collapsedSectorFlyout)}

      {/* Tooltip Elegante Customizado do F5 System */}
      {isCollapsed && !isMobileOverlay && customTooltip && !collapsedSectorFlyout && !isVenueDropdownOpen && (
        <div style={{
          position: 'fixed',
          top: `${customTooltip.top}px`,
          left: `${customTooltip.left}px`,
          transform: 'translateY(-50%)',
          background: '#141118',
          border: '1px solid rgba(var(--brand-rgb, 20, 169, 215), 0.45)',
          borderRadius: '7px',
          padding: '5px 10px',
          color: '#FFFFFF',
          fontSize: '0.72rem',
          fontWeight: 700,
          fontFamily: "'Poppins', sans-serif",
          whiteSpace: 'nowrap',
          boxShadow: '0 8px 24px rgba(0,0,0,0.85), 0 0 12px rgba(var(--brand-rgb, 20, 169, 215), 0.25)',
          zIndex: 9999999,
          pointerEvents: 'none',
        }}>
          {customTooltip.text}
        </div>
      )}
    </aside>
  );
};
