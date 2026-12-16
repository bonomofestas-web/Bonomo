import { HomeTastingsWeek, HomeContractsPending } from './home/HomeSalesWatch';
import { HomeFilterMenu } from './home/HomeFilterMenu';
import { isCollaboratorAssignedToLead } from '../../utils/funnelResponsibility';
import React, { useState, useEffect, useMemo, useRef } from 'react';
import { 
  CheckSquare, Calendar, Clock, Plus, Check, 
  Phone, Users, Utensils, MessageSquare, Briefcase, 
  ChevronLeft, ChevronRight, ExternalLink, ArrowRight,
  Target, MapPin, Flag, Paperclip, AlertTriangle,
  Maximize2, Minimize2, PanelRightClose, GitBranch, KanbanSquare,
  PartyPopper,
} from 'lucide-react';
import { useAdminState } from '../../context/AdminStateContext';
import { isEventsSegment, isModuleEnabled } from '../../utils/entitlements';
import { AdminTaskDetailModal } from './AdminTaskDetailModal';
import { LeadWorkspaceModal, type WorkspaceItem } from './LeadWorkspaceModal';
import { AdminConfirmModal } from './AdminConfirmModal';
import { MessagingPausedBanner } from './MessagingPausedBanner';
import type { AdminTask } from '../../types/admin';
import type { Appointment } from '../../types';
import { getTaskPriorityConfig, isTaskOverdue } from '../../utils/taskColors';
import { toLocalDateStr } from '../../utils/dateUtils';
import { SafeAvatar } from './SafeAvatar';
import { VenueChip } from './contacts/VenueChip';
import { createPortal } from 'react-dom';
import { formatPhone } from '../../utils/phoneFormatter';
import { getLeadPendingWaitingTime } from '../../utils/leadSorting';
import { collaboratorSectors } from '../../utils/collaboratorAssets';
import { canUseOpenTask } from '../../utils/accessPermissions';
import { useMyProjectTasks, projectTaskDueDate, projectTaskDueTime } from '../../services/projectTaskService';
import { AdminHomeProjectTasks } from './AdminHomeProjectTasks';
import { useActiveMenuSections, useActiveMenuPresetId } from '../../hooks/useMenuPreset';
import { accessSectorsOf, canAccessFinance, isMarketingOnly, isUserManager } from '../../utils/accessPermissions';
import { useHomeFinance } from '../../hooks/useHomeFinance';
import { useHomeLayout } from './home/useHomeLayout';
import { HOME_KIND_LABELS } from './home/homeLayouts';
import { HomeParties, usePartiesInRange } from './home/HomeParties';
import { HomeTeamNow, useTeamPresence } from './home/HomeTeamNow';
import { HomeCommercialToday, useCommercialToday } from './home/HomeCommercialToday';
import { HomePostSaleToday, usePostSaleToday } from './home/HomePostSaleToday';
import { HomeFinance, HomeFinanceSoon, summarizeFinance, HOME_FINANCE_READY } from './home/HomeFinance';
import { HomeNetworkSummary } from './home/HomeNetworkSummary';
import { HomeCustomizeModal } from './home/HomeCustomizeModal';
import { HomeAreaSummary, AREA_ICONS, type AreaSummaryItem } from './home/HomeAreaSummary';
import { brl, isoDay as homeIsoDay, addDays as homeAddDays } from './home/HomeCard';
import { HomeMobile } from './home/HomeMobile';
import { useIsMobile } from '../../hooks/useIsMobile';
import { Select, DateRangeField } from '../ui';

/**
 * Nome do vinculado para exibir: os cadastros importados de contrato vêm com o título do contrato
 * (ex.: "Giovana100p Mota 15 anos", "Ana Cristina - 60 Anos"). Mostra só o nome; o original fica no tooltip.
 */
const cleanLinkedName = (raw?: string): string => {
  const n = String(raw || '').trim();
  if (!n) return '';
  const cleaned = n
    .replace(/(\d+)\s*p\b/gi, ' ')
    .replace(/\s*[-–]?\s*\b\d{1,3}\s*anos\b\s*$/i, '')
    .replace(/\s*[-–]\s*(casamento|anivers[aá]rio|bodas|corporativo|formatura|infantil|debutante)\s*$/i, '')
    .replace(/\s{2,}/g, ' ')
    .trim();
  return cleaned || n;
};

/** Título da tarefa sem repetir o nome do vinculado (ex.: "LETICIA • Follow-up WhatsApp" -> "Follow-up WhatsApp"). */
const cleanTaskTitle = (title?: string, linkedName?: string): string => {
  const t = String(title || '').trim();
  const name = String(linkedName || '').trim().toLowerCase();
  if (!t || !name) return t;
  if (t.includes(' • ')) {
    const parts = t.split(' • ').filter(p => p.trim().toLowerCase() !== name);
    if (parts.length > 0 && parts.length < t.split(' • ').length) return parts.join(' • ');
  }
  const m = t.match(/^(.+?):\s*(.+)$/);
  if (m && m[2].toLowerCase().startsWith(name)) return m[1].trim();
  return t;
};

/** Cartão de detalhes do vinculado (lead/cliente) ao passar o mouse: foto, nome, telefone, funil, etapa e unidade. */
const LinkedHoverCard: React.FC<{
  anchor: DOMRect;
  name: string;
  avatarUrl?: string;
  phone?: string;
  funnelName?: string;
  stageName?: string;
  venueId?: string;
}> = ({ anchor, name, avatarUrl, phone, funnelName, stageName, venueId }) => {
  const width = 240;
  const left = Math.min(Math.max(8, anchor.left + anchor.width / 2 - width / 2), window.innerWidth - width - 8);
  const below = anchor.bottom + 170 < window.innerHeight;
  const top = below ? anchor.bottom + 8 : anchor.top - 8;
  return createPortal(
    <div
      className="f5-pop-in"
      style={{
        position: 'fixed', left, top, width, transform: below ? undefined : 'translateY(-100%)', zIndex: 4000, pointerEvents: 'none',
        background: 'var(--adm-bg-card)', border: '1px solid var(--adm-border)', borderRadius: '12px', padding: '12px',
        boxShadow: '0 12px 32px rgba(0,0,0,0.18)', display: 'flex', flexDirection: 'column', gap: '8px', boxSizing: 'border-box',
      }}
    >
      <div style={{ display: 'flex', alignItems: 'center', gap: '10px', minWidth: 0 }}>
        <SafeAvatar src={avatarUrl} name={name} size={38} />
        <div style={{ minWidth: 0 }}>
          <div style={{ fontSize: '0.84rem', fontWeight: 800, color: 'var(--adm-text-title)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{name}</div>
          {phone && <div style={{ fontSize: '0.72rem', color: 'var(--adm-text-muted)' }}>{formatPhone(phone)}</div>}
        </div>
      </div>
      {(funnelName || stageName) && (
        <div style={{ display: 'flex', alignItems: 'center', gap: '5px', fontSize: '0.72rem', color: 'var(--adm-accent)', fontWeight: 700, minWidth: 0 }}>
          <GitBranch size={12} style={{ flexShrink: 0 }} />
          <span style={{ whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{[funnelName, stageName].filter(Boolean).join(' • ')}</span>
        </div>
      )}
      {venueId && <div><VenueChip venueId={venueId} /></div>}
    </div>,
    document.body
  );
};

interface AdminHomeViewProps {
  onOpenLead: (leadId: string) => void;
  onNavigateTab: (tab: any) => void;
  /** Abre uma tarefa do módulo Projetos (OpenTask). */
  onOpenProjectTask?: (taskId: string) => void;
}

export const AdminHomeView: React.FC<AdminHomeViewProps> = ({
  onOpenLead,
  onNavigateTab,
  onOpenProjectTask,
}) => {
  const { 
    currentUser, 
    viewingAsCollaborator,
    debutantes, 
    venues,
    tasks, 
    leads = [],
    clients = [],
    activeVenueId,
    funnels = [],
    collaborators = [],
    addTask,
    deleteTask, 
    toggleTaskStatus,
    completeTaskWithFeedback,
    venueIdsWithModule,
    entitlements,
    loadMyLeads,
  } = useAdminState();
  const planHas = (moduleId: string) => isModuleEnabled(entitlements, moduleId);
  const isParty = isEventsSegment(entitlements);
  const hasApp = isParty && planHas('aniversariantes');

  // Effective user for scoping (prioritizes spectator mode collaborator)
  const effectiveUser = useMemo(() => {
    return viewingAsCollaborator || currentUser;
  }, [viewingAsCollaborator, currentUser]);

  // User-scoped venues
  const userAllowedVenueIds = useMemo(() => {
    if (!effectiveUser || effectiveUser.role === 'master') return null; // null means all
    return effectiveUser.venueIds && effectiveUser.venueIds.length > 0 ? effectiveUser.venueIds : [];
  }, [effectiveUser]);

  // Venue-scoped debutantes and tasks
  const scopedDebutantes = useMemo(() => {
    return debutantes.filter(d => {
      if (activeVenueId) return d.venueId === activeVenueId;
      if (userAllowedVenueIds !== null && userAllowedVenueIds.length > 0) {
        return userAllowedVenueIds.includes(d.venueId);
      }
      return true;
    });
  }, [debutantes, activeVenueId, userAllowedVenueIds]);

  const scopedTasks = useMemo(() => {
    return tasks.filter(t => {
      if (activeVenueId) return !t.venueId || t.venueId === 'all' || t.venueId === activeVenueId;
      if (userAllowedVenueIds !== null && userAllowedVenueIds.length > 0) {
        return !t.venueId || t.venueId === 'all' || userAllowedVenueIds.includes(t.venueId);
      }
      return true;
    });
  }, [tasks, activeVenueId, userAllowedVenueIds]);

  // Live Current Time for Timeline Indicator Line (Relógio dinâmico)
  const [currentTime, setCurrentTime] = useState(() => new Date());

  useEffect(() => {
    const timer = setInterval(() => {
      setCurrentTime(new Date());
    }, 15000); // Update every 15s
    return () => clearInterval(timer);
  }, []);

  // Task Modal state (Notion-style detail & create)
  const [isTaskDetailModalOpen, setIsTaskDetailModalOpen] = useState(false);
  const [selectedTaskForDetail, setSelectedTaskForDetail] = useState<AdminTask | null>(null);
  const [taskToDelete, setTaskToDelete] = useState<AdminTask | null>(null);

  // Painel "ficha + WhatsApp" aberto sobre a tela inicial (sem sair dela); a fila segue a ordem da lista de tarefas
  const [workspace, setWorkspace] = useState<{ items: WorkspaceItem[]; index: number } | null>(null);
  // Conversa aberta pela caixa de entrada da Home: abre aqui mesmo, num painel sobre a tela (sem sair da Home)
  const [leadWorkspace, setLeadWorkspace] = useState<{ items: WorkspaceItem[]; index: number } | null>(null);

  /** Lead da tarefa: ligado direto, pela propriedade da tarefa ou pelo lead da debutante */
  const resolveTaskLeadId = (task: AdminTask): string | undefined => {
    const direct = task.leadId || task.customProperties?.leadId;
    if (direct) return direct;
    if (task.debutanteId) return leads.find(l => l.debutanteId === task.debutanteId || l.id === task.debutanteId)?.id;
    // Tarefas de contrato guardam o contato: abre o lead dele (de preferência o da mesma unidade)
    const contactId = task.customProperties?.contactId;
    if (contactId) {
      const ofContact = leads.filter(l => ((l as any).contactId || (l as any).contact_id) === contactId);
      return (ofContact.find(l => l.venueId === task.venueId) || ofContact[0])?.id;
    }
    return undefined;
  };

  const handleTaskClick = (task: AdminTask) => {
    const targetLeadId = resolveTaskLeadId(task);
    if (targetLeadId) {
      // Fila: tarefas em aberto da lista atual que tem lead (atrasadas primeiro); a clicada sempre entra
      const open = filteredTasks.filter(t => (t.status !== 'completed' || t.id === task.id) && resolveTaskLeadId(t));
      const queue = [...open.filter(t => isTaskOverdue(t)), ...open.filter(t => !isTaskOverdue(t))];
      const list = queue.some(t => t.id === task.id) ? queue : [task];
      const items: WorkspaceItem[] = list.map(t => {
        const lid = resolveTaskLeadId(t)!;
        const lead = leads.find(l => l.id === lid);
        return {
          key: t.id, leadId: lid, funnelId: lead?.funnelId,
          title: t.title,
          subtitle: [cleanLinkedName(lead?.name), t.dueDate ? `prazo ${t.dueDate.split('-').reverse().join('/')}${t.dueTime ? ` às ${t.dueTime}` : ''}` : ''].filter(Boolean).join(' · '),
          taskId: t.id,
          done: t.status === 'completed',
        };
      });
      setWorkspace({ items, index: Math.max(items.findIndex(i => i.key === task.id), 0) });
      return;
    }
    setSelectedTaskForDetail(task);
    setIsTaskDetailModalOpen(true);
  };

  // Filters for Left Column (Tasks)
  const [taskTab, setTaskTab] = useState<'overdue' | 'today' | 'upcoming' | 'nodate' | 'completed' | 'all'>('today');
  const [scopeFilter, setScopeFilter] = useState<'my' | 'all'>('my');

  // Selected Date for Right Column (Daily Calendar Time Grid)
  // Datas no fuso local (antes usava UTC: depois das 21h a Home já achava que era o dia seguinte)
  const [selectedCalendarDate, setSelectedCalendarDate] = useState(() => toLocalDateStr(new Date()));

  // "Hoje" acompanha o relógio: à meia-noite a Home vira o dia sozinha
  const todayStr = toLocalDateStr(currentTime);
  const tomorrowStr = useMemo(() => {
    const d = new Date(todayStr + 'T12:00:00');
    d.setDate(d.getDate() + 1);
    return toLocalDateStr(d);
  }, [todayStr]);
  const prevTodayRef = useRef(todayStr);
  useEffect(() => {
    if (prevTodayRef.current === todayStr) return;
    // quem estava olhando o dia que acabou passa para o novo dia
    setSelectedCalendarDate(cur => (cur === prevTodayRef.current ? todayStr : cur));
    prevTodayRef.current = todayStr;
  }, [todayStr]);

  const effectiveUserId = effectiveUser?.id;
  // "Meus leads": as conversas da pessoa que não vieram na carga inicial
  useEffect(() => { if (effectiveUserId) void loadMyLeads(effectiveUserId); }, [effectiveUserId, loadMyLeads]);

  // Áudio 5: Gerente e Master têm privilégio de alternar escopo para ver tarefas do time
  const isManagerOrMaster = useMemo(() => {
    if (!effectiveUser) return false;
    const role = (effectiveUser.role as string) || '';
    const roleTitle = ((effectiveUser as any).roleTitle || '').toLowerCase();
    return (
      role === 'master' || 
      role === 'admin' || 
      role === 'gerencia' || 
      role === 'gerente' || 
      roleTitle.includes('geren') || 
      roleTitle.includes('direto')
    );
  }, [effectiveUser]);

  // Se o usuário não for master/gerente, fixa estritamente o filtro em 'Minhas Tarefas'
  useEffect(() => {
    if (!isManagerOrMaster && scopeFilter !== 'my') {
      setScopeFilter('my');
    }
  }, [isManagerOrMaster, scopeFilter]);

  // Filtros da visão do time: pessoa responsável e período do prazo (só valem em "Toda a Equipe")
  const [teamPerson, setTeamPerson] = useState('');
  const [teamPeriod, setTeamPeriod] = useState({ start: '', end: '' });
  const teamPeople = useMemo(() => {
    const ids = new Set(scopedTasks.flatMap(t => t.assignedToIds || []));
    return (collaborators || []).filter(c => ids.has(c.id)).sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'));
  }, [scopedTasks, collaborators]);
  const hasTeamFilter = scopeFilter === 'all' && Boolean(teamPerson || teamPeriod.start);
  const listTasks = useMemo(() => scopedTasks.filter(task => {
    if (scopeFilter === 'my') return !effectiveUserId || task.assignedToIds?.includes(effectiveUserId) || task.createdById === effectiveUserId;
    if (teamPerson && !task.assignedToIds?.includes(teamPerson)) return false;
    if (teamPeriod.start && (!task.dueDate || task.dueDate < teamPeriod.start || task.dueDate > teamPeriod.end)) return false;
    return true;
  }), [scopedTasks, scopeFilter, effectiveUserId, teamPerson, teamPeriod]);

  // Counts for tabs (Áudio 3: Validação canônica de tarefas em dia vs atrasadas)
  const tabCounts = useMemo(() => {
    const userTasks = listTasks;

    return {
      overdue: userTasks.filter(t => isTaskOverdue(t)).length,
      today: userTasks.filter(t => !isTaskOverdue(t) && t.status !== 'completed' && t.dueDate === todayStr).length,
      nodate: userTasks.filter(t => t.status !== 'completed' && !t.dueDate).length,
      upcoming: userTasks.filter(t => !isTaskOverdue(t) && t.status !== 'completed' && (!!t.dueDate && t.dueDate > todayStr)).length,
      completed: userTasks.filter(t => t.status === 'completed').length,
      all: userTasks.length,
    };
  }, [listTasks, todayStr]);

  // Se existirem tarefas atrasadas ao abrir a Home, prioriza automaticamente a aba Atrasadas
  const hasAutoSelectedOverdueRef = useRef(false);
  useEffect(() => {
    if (!hasAutoSelectedOverdueRef.current && tabCounts.overdue > 0) {
      setTaskTab('overdue');
      hasAutoSelectedOverdueRef.current = true;
    }
  }, [tabCounts.overdue]);

  // Rótulo curto da agenda: "Hoje · 30/11/26", "Amanhã · 01/12/26", "Qua · 02/12/26"
  const shortCalendarLabel = useMemo(() => {
    const [y, m, d] = selectedCalendarDate.split('-').map(Number);
    const dt = new Date(y, m - 1, d);
    const date = `${String(d).padStart(2, '0')}/${String(m).padStart(2, '0')}/${String(y).slice(-2)}`;
    const yesterday = new Date(todayStr + 'T12:00:00');
    yesterday.setDate(yesterday.getDate() - 1);
    const rel = selectedCalendarDate === todayStr ? 'Hoje'
      : selectedCalendarDate === tomorrowStr ? 'Amanhã'
      : selectedCalendarDate === toLocalDateStr(yesterday) ? 'Ontem'
      : ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'][dt.getDay()];
    return { rel, date };
  }, [selectedCalendarDate, todayStr, tomorrowStr]);

  // Formatted calendar date for daily agenda header
  const formattedCalendarDate = useMemo(() => {
    if (!selectedCalendarDate) return '';
    const [y, m, d] = selectedCalendarDate.split('-').map(Number);
    const dateObj = new Date(y, m - 1, d);
    const options: Intl.DateTimeFormatOptions = { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' };
    const str = dateObj.toLocaleDateString('pt-BR', options);
    return str.charAt(0).toUpperCase() + str.slice(1);
  }, [selectedCalendarDate]);

  // Hours list for Day Time Grid (07:00 to 23:59 for night events)
  // Dia inteiro (00h a 23h); a agenda abre centralizada na hora atual e dá para rolar livremente
  const timeSlots = Array.from({ length: 24 }, (_, h) => `${String(h).padStart(2, '0')}:00`);

  // Ref to center auto-scroll on current hour in timeline
  const currentHourRef = useRef<HTMLDivElement | null>(null);


  // Formatted greeting date
  const formattedToday = useMemo(() => {
    const d = new Date(todayStr + 'T12:00:00');
    const options: Intl.DateTimeFormatOptions = { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' };
    const str = d.toLocaleDateString('pt-BR', options);
    return str.charAt(0).toUpperCase() + str.slice(1);
  }, [todayStr]);

  // Filtered Tasks based on Active Tab and Scope
  // ── Agenda do dia em 3 níveis: aberta (larga), compacta (estreita) e recolhida na lateral. Sempre o dia inteiro (00h–23h). ──
  type AgendaMode = 'full' | 'compact' | 'hidden';
  const [agendaMode, setAgendaModeState] = useState<AgendaMode>(() => {
    try {
      const v = localStorage.getItem('f5_home_agenda_mode');
      return v === 'compact' || v === 'hidden' ? v : 'full';
    } catch { return 'full'; }
  });
  const setAgendaMode = (m: AgendaMode) => {
    setAgendaModeState(m);
    try { localStorage.setItem('f5_home_agenda_mode', m); } catch { }
  };
  const AGENDA_WIDTH: Record<AgendaMode, string> = { full: '460px', compact: '360px', hidden: '56px' };

  // A hora atual fica no topo da agenda (o resto do dia aparece rolando; sem rolar a página inteira)
  const agendaScrollRef = useRef<HTMLDivElement | null>(null);
  const currentHourNum = currentTime.getHours();
  // espaço no fim da grade para que até 23h possa ficar no topo
  const [agendaTailSpace, setAgendaTailSpace] = useState(0);
  // Rolagem contínua entre dias: passar do fim (23h) vai para o dia seguinte; passar do começo (00h) volta um dia
  const agendaEdgeRef = useRef<'top' | 'bottom' | null>(null);
  const agendaWheelAcc = useRef(0);
  const agendaWheelLock = useRef(0);
  const onAgendaWheel = (e: React.WheelEvent<HTMLDivElement>) => {
    const box = e.currentTarget;
    const atBottom = box.scrollTop + box.clientHeight >= box.scrollHeight - 2;
    const atTop = box.scrollTop <= 0;
    if ((e.deltaY > 0 && !atBottom) || (e.deltaY < 0 && !atTop) || e.deltaY === 0) {
      agendaWheelAcc.current = 0;
      return;
    }
    if (Date.now() < agendaWheelLock.current) return;
    // pede um "empurrão" a mais na borda para não trocar de dia sem querer
    agendaWheelAcc.current += e.deltaY;
    if (Math.abs(agendaWheelAcc.current) < 160) return;
    const dir = agendaWheelAcc.current > 0 ? 1 : -1;
    agendaWheelAcc.current = 0;
    agendaWheelLock.current = Date.now() + 450;
    agendaEdgeRef.current = dir > 0 ? 'top' : 'bottom';
    setSelectedCalendarDate(cur => {
      const d = new Date(cur + 'T12:00:00');
      d.setDate(d.getDate() + dir);
      return toLocalDateStr(d);
    });
  };
  useEffect(() => {
    const box = agendaScrollRef.current;
    const slot = currentHourRef.current;
    if (!box) return;
    setAgendaTailSpace(box.clientHeight);
    // Troca de dia pela rolagem: descendo abre no 00h do dia seguinte; subindo abre no fim do dia anterior
    const edge = agendaEdgeRef.current;
    agendaEdgeRef.current = null;
    if (edge === 'top') {
      box.scrollTop = 0;
      return;
    }
    if (edge === 'bottom') {
      box.scrollTop = box.scrollHeight;
      return;
    }
    if (selectedCalendarDate === todayStr && slot) {
      box.scrollTop = Math.max(0, slot.offsetTop - 4);
    } else {
      // Outro dia: começa no horário comercial (08h)
      const first = box.querySelector('[data-hour="08:00"]') as HTMLElement | null;
      box.scrollTop = first ? first.offsetTop : 0;
    }
  }, [selectedCalendarDate, todayStr, agendaMode, currentHourNum]);

  const [linkedHover, setLinkedHover] = useState<{ taskId: string; rect: DOMRect } | null>(null);

  // Tarefas sem scroll interno: cada grupo mostra 10 e cresce com "Ver mais"
  const TASK_GROUP_PAGE = 10;
  const [taskGroupLimits, setTaskGroupLimits] = useState<Record<string, number>>({});

  // ── Meus leads: conversas do usuário, mais recentes primeiro ─────────────
  const MY_LEADS_PAGE = 10;
  const myLeads = useMemo(() => {
    const uid = effectiveUser?.id;
    const uname = (effectiveUser?.name || '').trim().toLowerCase();
    if (!uid && !uname) return [];
    const lossStages = new Set<string>();
    funnels.forEach(f => (f.stages || []).forEach(st => { if (st.isLoss) lossStages.add(st.id); }));
    return leads
      .filter(l => {
        if (l.isRemovedFromFunnel || l.stage === 'lost' || lossStages.has(String(l.stage))) return false;
        if (activeVenueId && l.venueId !== activeVenueId) return false;
        if (userAllowedVenueIds !== null && l.venueId && !userAllowedVenueIds.includes(l.venueId)) return false;
        return isCollaboratorAssignedToLead(l, effectiveUser);
      })
      .sort((a, b) => {
        const ua = (a.unreadCount || 0) > 0 ? 1 : 0;
        const ub = (b.unreadCount || 0) > 0 ? 1 : 0;
        if (ua !== ub) return ub - ua;
        return new Date(b.lastMessageAt || b.lastInteractionAt || 0).getTime() - new Date(a.lastMessageAt || a.lastInteractionAt || 0).getTime();
      });
  }, [leads, funnels, effectiveUser, activeVenueId, userAllowedVenueIds]);

  // Tempo que cada conversa espera resposta da equipe (0 = ninguém esperando)
  const myLeadsWaiting = useMemo(() => {
    const map = new Map<string, number>();
    myLeads.forEach(l => {
      const w = getLeadPendingWaitingTime(l);
      map.set(l.id, w > 0 ? w : 0);
    });
    return map;
  }, [myLeads]);

  const formatWait = (ms: number): string => {
    if (ms <= 0) return '';
    const min = Math.floor(ms / 60000);
    if (min < 60) return `${Math.max(1, min)} min`;
    const h = Math.floor(min / 60);
    if (h < 24) return `${h} h ${min % 60 ? `${min % 60} min` : ''}`.trim();
    return `${Math.floor(h / 24)} d ${h % 24 ? `${h % 24} h` : ''}`.trim();
  };

  // Setores do usuário: definem quais caixas de entrada aparecem (comercial, pós-venda, financeiro)
  const userSectors = useMemo(() => (effectiveUser ? collaboratorSectors(effectiveUser as any) : []), [effectiveUser]);
  const isPostSaleLead = (l: any): boolean => {
    const f = funnels.find(x => x.id === l.funnelId);
    return Boolean(l.isClient || l.group === 'Pós-Venda' || f?.isPostSale);
  };
  // Preset do menu (Geral, Comercial, Pós-venda, Marketing ou pessoal): o Início mostra só os blocos das seções escolhidas
  // "Ver como colaborador": preset, layout e tarefas são os DA PESSOA vista, nunca os de quem está logado
  const marketingOnly = isMarketingOnly(effectiveUser as any);
  const storedSections = useActiveMenuSections(effectiveUser?.id);
  const menuSections = marketingOnly ? (['workspace', 'marketing'] as typeof storedSections) : storedSections;
  const presetHas = (s: 'comercial' | 'pos_venda' | 'financeiro' | 'marketing') => menuSections.includes(s);
  const showCommercialInbox = (userSectors.includes('comercial') || userSectors.includes('gerencia') || userSectors.includes('diretoria')) && presetHas('comercial');
  // Seção Projetos (OpenTask): quem participa do módulo vê as próprias tarefas de Projetos num bloco à parte
  const projectVenueIds = venueIdsWithModule('projetos');
  const canSeeProjectsRaw = Boolean(effectiveUser && canUseOpenTask(effectiveUser as any)) && projectVenueIds.length > 0;
  const canSeeProjects = canSeeProjectsRaw && presetHas('marketing');
  const { tasks: projectTasksAll, loading: projectTasksLoading, reload: reloadProjectTasks } = useMyProjectTasks(canSeeProjects, effectiveUser?.id !== currentUser?.id ? effectiveUser?.id : undefined);
  const projectTasks = useMemo(() => {
    const mine = userAllowedVenueIds && userAllowedVenueIds.length > 0 ? new Set(userAllowedVenueIds) : null;
    const allowed = new Set(projectVenueIds.filter(id => !mine || mine.has(id)));
    const onlyActive = activeVenueId && activeVenueId !== 'all' && activeVenueId !== 'multi' ? activeVenueId : null;
    return projectTasksAll.filter(t => t.venueId && allowed.has(t.venueId) && (!onlyActive || t.venueId === onlyActive));
  }, [projectTasksAll, projectVenueIds, activeVenueId]);
  const projectVenueName = (id: string | null) => venues.find(v => v.id === id)?.name ?? 'Unidade';
  const showPostSaleInbox = userSectors.includes('pos_venda') && presetHas('pos_venda');
  const showFinanceSection = userSectors.includes('financeiro') && presetHas('financeiro') && !showCommercialInbox && !showPostSaleInbox;

  // ── Início por setor: tipo pelo preset do menu, blocos conforme o acesso da pessoa (nunca libera dado novo) ──
  const storedPresetId = useActiveMenuPresetId(effectiveUser?.id);
  const menuPresetId = marketingOnly ? 'marketing' : storedPresetId;
  const homeVenueIds = useMemo(() => (
    activeVenueId && activeVenueId !== 'all' && activeVenueId !== 'multi'
      ? [activeVenueId]
      : (userAllowedVenueIds && userAllowedVenueIds.length > 0 ? userAllowedVenueIds : venues.map(v => v.id))
  ), [activeVenueId, userAllowedVenueIds, venues]);
  const accessSectors = accessSectorsOf(effectiveUser as any);
  const isHomeManager = isUserManager(effectiveUser as any);
  const homeJobs = new Set(((effectiveUser as any)?.jobRoles || []) as string[]);
  const isHomeSpecialist = homeJobs.has('comercial:closer') || String((effectiveUser as any)?.role || '').toLowerCase() === 'closer';
  const homeAccess = {
    tasks: true,
    parties: isParty && (isHomeManager || accessSectors.includes('pos_venda') || accessSectors.includes('financeiro')),
    team: isHomeManager,
    commercial: planHas('funil') && accessSectors.includes('comercial'),
    post_sale: planHas('posvenda') && accessSectors.includes('pos_venda'),
    finance: planHas('financeiro') && canAccessFinance(effectiveUser as any),
    network: isHomeManager && homeVenueIds.length > 1,
    projects: planHas('projetos') && canSeeProjectsRaw,
    inboxes: userSectors.includes('comercial') || userSectors.includes('gerencia') || userSectors.includes('diretoria') || userSectors.includes('pos_venda'),
    // Degustações da semana: SDR, Especialista e gestão do comercial. Contratos para finalizar: Especialista e gestão.
    tastings_week: planHas('funil') && (accessSectors.includes('comercial') || isHomeManager),
    contracts_pending: planHas('funil') && (isHomeManager || isHomeSpecialist),
  };
  const homeRole = String((effectiveUser as any)?.role || '').toLowerCase();
  const commercialRole = isHomeManager ? null : isHomeSpecialist ? 'closer' : (homeJobs.has('comercial:sdr') || homeRole === 'sdr') ? 'sdr' : null;
  const home = useHomeLayout(effectiveUser?.id, menuPresetId, menuSections, homeAccess, commercialRole);
  const homeMain = home.layout.main;
  const homeWidgets = home.layout.widgets;
  const projectsOnlyHome = homeMain === 'projects';
  const [isCustomizingHome, setIsCustomizingHome] = useState(false);

  // Dados dos blocos (estado global; presença e financeiro só para quem tem acesso)
  const scopedMasterIdHome = (effectiveUser as any)?.masterId || currentUser?.masterId || currentUser?.id;
  // Financeiro ainda não está pronto: no Início só o aviso "em breve" (sem consultar valores)
  const needsFinance = HOME_FINANCE_READY && homeAccess.finance && (homeMain === 'finance' || homeWidgets.includes('finance') || homeWidgets.includes('network') || home.kind === 'financeiro' || home.kind === 'gerencia' || home.kind === 'geral');
  const { data: homeFinanceData, loading: homeFinanceLoading } = useHomeFinance(needsFinance, scopedMasterIdHome, homeVenueIds);
  const financeSummary = useMemo(() => summarizeFinance(homeFinanceData), [homeFinanceData]);
  const teamPresence = useTeamPresence(scopedMasterIdHome, homeAccess.team && (home.kind === 'geral' || home.kind === 'gerencia'));
  const commercialToday = useCommercialToday(homeVenueIds);
  const postSaleToday = usePostSaleToday(homeVenueIds);
  const partiesToday = usePartiesInRange(homeVenueIds, homeIsoDay(new Date()), homeIsoDay(new Date()));
  const partiesWeek = usePartiesInRange(homeVenueIds, homeIsoDay(new Date()), homeIsoDay(homeAddDays(new Date(), 6)));
  const onlineNow = teamPresence.filter(p => p.state !== 'offline' && collaborators.some(c => c.id === p.collaboratorId && c.role !== 'master')).length;
  const contractsThisMonth = useMemo(() => {
    const m = homeIsoDay(new Date()).slice(0, 7);
    return (clients as any[]).filter(c => homeVenueIds.includes(c.venueId) && String(c.contractSignedAt || c.createdAt || '').slice(0, 7) === m).length;
  }, [clients, homeVenueIds]);

  // Geral adaptado a cada pessoa: um cartão por área que ela acessa
  const areaSummary: AreaSummaryItem[] = [
    ...(homeAccess.parties ? [{ id: 'parties', title: 'Festas', icon: AREA_ICONS.parties, color: '#EC4899', tab: 'venue-events', metrics: [
      { label: 'hoje', value: partiesToday.length }, { label: 'em 7 dias', value: partiesWeek.length }] }] : []),
    ...(homeAccess.team ? [{ id: 'team', title: 'Equipe', icon: AREA_ICONS.team, color: '#10B981', tab: 'team', metrics: [
      { label: 'online agora', value: onlineNow, tone: onlineNow ? '#10B981' : undefined }, { label: 'na equipe', value: collaborators.filter(c => c.active !== false && c.role !== 'master').length }] }] : []),
    ...(homeAccess.commercial ? [{ id: 'commercial', title: 'Comercial', icon: AREA_ICONS.commercial, color: '#14A9D7', tab: 'crm', metrics: [
      { label: 'novos hoje', value: commercialToday.newToday.length, tone: commercialToday.newToday.length ? '#14A9D7' : undefined },
      { label: 'sem resposta', value: commercialToday.unanswered.length, tone: commercialToday.unanswered.length > 10 ? '#F59E0B' : undefined },
      { label: 'visitas hoje', value: commercialToday.visits.length + commercialToday.tastings.length }] }] : []),
    ...(homeAccess.post_sale ? [{ id: 'post_sale', title: 'Pós-venda', icon: AREA_ICONS.post_sale, color: '#06B6D4', tab: 'post-sale-crm', metrics: [
      { label: 'em andamento', value: postSaleToday.active.length }, { label: 'compromissos', value: postSaleToday.todayAppointments.length },
      ...(hasApp ? [{ label: 'sem app', value: postSaleToday.noApp.length, tone: postSaleToday.noApp.length ? '#F59E0B' : undefined }] : [])] }] : []),
    ...(homeAccess.finance && !HOME_FINANCE_READY ? [{ id: 'finance', title: 'Financeiro', icon: AREA_ICONS.finance, color: '#8B5CF6', tab: 'finance', metrics: [
      { label: 'em breve', value: '—' }] }] : []),
    ...(HOME_FINANCE_READY && homeAccess.finance && financeSummary ? [{ id: 'finance', title: 'Financeiro', icon: AREA_ICONS.finance, color: '#8B5CF6', tab: 'finance', metrics: [
      { label: 'a receber hoje', value: brl(financeSummary.receivableToday), tone: '#10B981' },
      { label: 'em atraso', value: brl(financeSummary.overdueAmount), tone: financeSummary.overdueAmount ? '#EF4444' : undefined }] }] : []),
  ];

  type HomeStat = { label: string; value: React.ReactNode; tone?: string; onClick?: () => void };
  const allHomeStats: HomeStat[] = (() => {
    const fin = financeSummary;
    const finOk = HOME_FINANCE_READY && homeAccess.finance && fin;
    switch (home.kind) {
      case 'gerencia': return [
        { label: 'Festas hoje', value: partiesToday.length, onClick: () => onNavigateTab('venue-events') },
        { label: 'Festas em 7 dias', value: partiesWeek.length, onClick: () => onNavigateTab('venue-events') },
        { label: 'Equipe online', value: onlineNow, tone: onlineNow ? '#10B981' : undefined, onClick: () => onNavigateTab('team') },
        finOk ? { label: 'Em atraso', value: brl(fin!.overdueAmount), tone: fin!.overdueAmount ? '#EF4444' : undefined, onClick: () => onNavigateTab('finance') } : { label: 'Contratos no mês', value: contractsThisMonth },
      ];
      case 'comercial': return [
        { label: 'Leads novos hoje', value: commercialToday.newToday.length, tone: '#14A9D7' },
        { label: 'Sem resposta', value: commercialToday.unanswered.length, tone: commercialToday.unanswered.length > 10 ? '#F59E0B' : undefined, onClick: () => onNavigateTab('whatsapp') },
        { label: 'Visitas hoje', value: commercialToday.visits.length, onClick: () => onNavigateTab('post-sale-visits-tastings') },
        { label: 'Degustações hoje', value: commercialToday.tastings.length, onClick: () => onNavigateTab('post-sale-visits-tastings') },
      ];
      case 'pos_venda': return [
        { label: 'Festas em 7 dias', value: partiesWeek.length, onClick: () => onNavigateTab('venue-events') },
        { label: 'Compromissos hoje', value: postSaleToday.todayAppointments.length, onClick: () => onNavigateTab('post-sale-appointments') },
        { label: 'Clientes sem app', value: postSaleToday.noApp.length, tone: postSaleToday.noApp.length ? '#F59E0B' : undefined, onClick: () => onNavigateTab('debutantes') },
        { label: 'Conversas aguardando', value: myLeads.filter(l => isPostSaleLead(l) && (myLeadsWaiting.get(l.id) || 0) > 0).length },
      ];
      case 'financeiro': return !HOME_FINANCE_READY ? [{ label: 'Financeiro', value: 'Em breve', tone: 'var(--adm-text-muted)' }] : finOk ? [
        { label: 'A receber hoje', value: brl(fin!.receivableToday), tone: '#10B981' },
        { label: 'A pagar hoje', value: brl(fin!.payableToday), tone: '#EF4444' },
        { label: 'Em atraso', value: brl(fin!.overdueAmount), tone: fin!.overdueAmount ? '#EF4444' : undefined, onClick: () => onNavigateTab('finance') },
        { label: 'Aguardando aprovação', value: fin!.pendingReviews, tone: fin!.pendingReviews ? '#F59E0B' : undefined, onClick: () => onNavigateTab('finance-approval') },
      ] : [];
      case 'marketing': return [];
      default: return [
        ...(homeAccess.parties ? [{ label: 'Festas hoje', value: partiesToday.length, onClick: () => onNavigateTab('venue-events') }] : []),
        ...(homeAccess.team ? [{ label: 'Equipe online', value: onlineNow, tone: onlineNow ? '#10B981' : undefined, onClick: () => onNavigateTab('team') }] : []),
        ...(homeAccess.commercial ? [{ label: 'Leads novos hoje', value: commercialToday.newToday.length, tone: '#14A9D7' }] : []),
        ...(finOk ? [{ label: 'A receber hoje', value: brl(fin!.receivableToday), tone: '#10B981' }] : []),
      ].slice(0, 4);
    }
  })();
  // Conta sem as ferramentas de eventos não mostra indicadores de festa
  const homeStats = allHomeStats.filter(s => (isParty || !/Festas|Degustações/.test(s.label)) && (hasApp || !/sem app/.test(s.label)));
  const commercialInbox = useMemo(() => myLeads.filter(l => !isPostSaleLead(l)), [myLeads, funnels]); // eslint-disable-line react-hooks/exhaustive-deps
  const postSaleInbox = useMemo(() => myLeads.filter(l => isPostSaleLead(l)), [myLeads, funnels]); // eslint-disable-line react-hooks/exhaustive-deps
  const [inboxLimits, setInboxLimits] = useState<Record<string, number>>({});

  // Indicadores do usuário em cada caixa: mensagens enviadas hoje e tempo médio de resposta.
  // O tempo de resposta usa só as 30 conversas mais recentes (dados já carregados na tela, sem consultar o banco).
  const collabIdSetHome = useMemo(() => new Set((collaborators || []).map((c: any) => c.id)), [collaborators]);
  const inboxUserStats = (list: any[]) => {
    const uid = effectiveUserId;
    let sentToday = 0;
    const deltas: number[] = [];
    const tsOf = (a: any) => new Date(a.timestamp || 0).getTime() || 0;
    const isTeamMsg = (a: any) => {
      const t = (a.title || '').toLowerCase();
      const md = a.metadata || {};
      return t.includes('enviad') || md.fromMe === true || md.sentFromApp === true || a.authorId === 'whatsapp_mobile' || (a.authorId && collabIdSetHome.has(a.authorId));
    };
    const isChat = (a: any) => a.type === 'contact' && !(a.metadata?.isViewAudit) && Boolean((a.text || '').trim() || a.mediaUrl);
    list.forEach((l, idx) => {
      const acts = (l.activities || []).filter(isChat);
      acts.forEach((a: any) => { if (uid && a.authorId === uid && toLocalDateStr(new Date(tsOf(a))) === todayStr) sentToday += 1; });
      if (idx >= 30 || !uid) return;
      const sorted = [...acts].sort((a: any, b: any) => tsOf(a) - tsOf(b));
      let waitingSince = 0;
      for (const a of sorted) {
        if (!isTeamMsg(a) && a.authorId !== 'system_bot') { if (!waitingSince) waitingSince = tsOf(a); continue; }
        if (waitingSince && a.authorId === uid) deltas.push(tsOf(a) - waitingSince);
        waitingSince = 0;
      }
    });
    const avg = deltas.length ? deltas.reduce((x, y) => x + y, 0) / deltas.length : 0;
    return { sentToday, avgResponse: avg, samples: deltas.length };
  };

  const openLeadHere = (list: any[], index: number) => {
    setLeadWorkspace({
      items: list.map(l => ({ key: l.id, leadId: l.id, funnelId: l.funnelId, title: l.name, subtitle: stageNameOf(l) || undefined, done: true })),
      index,
    });
  };

  const stageNameOf = (lead: any): string => {
    const f = funnels.find(x => x.id === lead.funnelId);
    return f?.stages?.find(st => st.id === lead.stage)?.name || '';
  };

  const timeSince = (iso?: string): string => {
    if (!iso) return '';
    const diff = Math.max(0, Date.now() - new Date(iso).getTime());
    const min = Math.floor(diff / 60000);
    if (min < 1) return 'agora';
    if (min < 60) return `${min} min`;
    const h = Math.floor(min / 60);
    if (h < 24) return `${h} h`;
    const d = Math.floor(h / 24);
    return d === 1 ? 'ontem' : `${d} dias`;
  };

  const filteredTasks = useMemo(() => {
    return listTasks.filter(task => {
      // Tab filter com validação canônica de atraso
      if (taskTab === 'overdue') {
        return isTaskOverdue(task);
      }
      if (taskTab === 'today') {
        // Tarefas de Hoje: estritamente hoje; as sem prazo ficam na aba "Sem data"
        return !isTaskOverdue(task) && task.status !== 'completed' && task.dueDate === todayStr;
      }
      if (taskTab === 'nodate') {
        return task.status !== 'completed' && !task.dueDate;
      }
      if (taskTab === 'upcoming') {
        // Próximas: tarefas pendentes para datas futuras
        return !isTaskOverdue(task) && task.status !== 'completed' && (!!task.dueDate && task.dueDate > todayStr);
      }
      if (taskTab === 'completed') {
        return task.status === 'completed';
      }

      return true;
    }).sort((a, b) => {
      // Sort: unfinished first, then overdue tasks, then by due date & time
      if (a.status === 'completed' && b.status !== 'completed') return 1;
      if (a.status !== 'completed' && b.status === 'completed') return -1;

      const isOverdueA = isTaskOverdue(a);
      const isOverdueB = isTaskOverdue(b);
      if (isOverdueA && !isOverdueB) return -1;
      if (!isOverdueA && isOverdueB) return 1;

      const timeA = a.dueDate ? new Date(`${a.dueDate}T${a.dueTime || '00:00'}`).getTime() : 0;
      const timeB = b.dueDate ? new Date(`${b.dueDate}T${b.dueTime || '00:00'}`).getTime() : 0;
      return (isNaN(timeA) ? 0 : timeA) - (isNaN(timeB) ? 0 : timeB);
    });
  }, [listTasks, taskTab, todayStr]);

  // Tasks due today count
  // Contadores do topo: respeitam o escopo escolhido (Minhas tarefas / Toda a equipe)
  const scopeTasks = useMemo(() => scopedTasks.filter(task => {
    if (scopeFilter === 'my' && effectiveUserId) return task.assignedToIds?.includes(effectiveUserId) || task.createdById === effectiveUserId;
    return true;
  }), [scopedTasks, scopeFilter, effectiveUserId]);

  // Pendentes = atrasadas + para hoje (não conta as sem data espalhadas pela equipe)
  const todayTasksCount = useMemo(() => {
    return scopeTasks.filter(t => t.status !== 'completed' && (isTaskOverdue(t) || t.dueDate === todayStr)).length;
  }, [scopeTasks, todayStr]);

  const completedTodayCount = useMemo(() => {
    return scopeTasks.filter(t => t.status === 'completed' && t.completedAt && toLocalDateStr(new Date(t.completedAt)) === todayStr).length;
  }, [scopeTasks, todayStr]);

  // Aggregate All Appointments for the selected calendar date
  const dayAppointments = useMemo(() => {
    const list: (Appointment & { debutanteName: string; venueName: string; debutanteSlug: string })[] = [];
    for (const deb of scopedDebutantes) {
      const venue = venues.find(v => v.id === deb.venueId);
      for (const app of (deb.appointments || [])) {
        if (app.date === selectedCalendarDate) {
          list.push({
            ...app,
            debutanteName: deb.name,
            debutanteSlug: deb.slug,
            venueName: venue?.name || 'Unidade',
          });
        }
      }
    }
    return list.sort((a, b) => (a.time || '00:00').localeCompare(b.time || '00:00'));
  }, [scopedDebutantes, venues, selectedCalendarDate]);

  // Tasks scheduled for the selected calendar date (Audio 2: automatically appear on agenda)
  const dayTasks = useMemo(() => {
    return scopedTasks.filter(t => t.dueDate === selectedCalendarDate);
  }, [scopedTasks, selectedCalendarDate]);
  // Tarefas de Projetos (OpenTask) atribuídas ao usuário com prazo no dia selecionado
  const dayParties = usePartiesInRange(homeVenueIds, selectedCalendarDate, selectedCalendarDate);
  const dayProjectTasks = useMemo(
    () => projectTasks.filter(t => projectTaskDueDate(t) === selectedCalendarDate).sort((a, b) => String(a.dueAt).localeCompare(String(b.dueAt))),
    [projectTasks, selectedCalendarDate]
  );

  // Depois das 22h, a agenda de hoje continua pela madrugada do dia seguinte (00h a 06h)
  const nextDayStr = useMemo(() => {
    const d = new Date(selectedCalendarDate + 'T12:00:00');
    d.setDate(d.getDate() + 1);
    return toLocalDateStr(d);
  }, [selectedCalendarDate]);
  // A rolagem contínua troca de dia (ver onAgendaWheel); o "rabicho" da madrugada seguinte não é mais necessário
  const showNextDayTail = false;
  const nextDayAppointments = useMemo(() => {
    if (!showNextDayTail) return [];
    const list: any[] = [];
    for (const deb of scopedDebutantes) {
      for (const app of (deb.appointments || [])) if (app.date === nextDayStr) list.push({ ...app, debutanteName: deb.name, debutanteSlug: deb.slug, venueName: venues.find(v => v.id === deb.venueId)?.name || '' });
    }
    return list;
  }, [showNextDayTail, scopedDebutantes, venues, nextDayStr]);
  const nextDayTasks = useMemo(() => (showNextDayTail ? scopedTasks.filter(t => t.dueDate === nextDayStr) : []), [showNextDayTail, scopedTasks, nextDayStr]);
  const slotDefs = useMemo(() => {
    const base = timeSlots.map(hour => ({ hour, nextDay: false }));
    if (!showNextDayTail) return base;
    return [...base, ...Array.from({ length: 7 }, (_, h) => ({ hour: `${String(h).padStart(2, '0')}:00`, nextDay: true }))];
  }, [showNextDayTail]); // eslint-disable-line react-hooks/exhaustive-deps

  // Navigate calendar date
  const handleShiftDate = (days: number) => {
    const d = new Date(selectedCalendarDate + 'T12:00:00');
    d.setDate(d.getDate() + days);
    setSelectedCalendarDate(toLocalDateStr(d));
  };

  // Celular: lista "Hoje" sempre do dia atual (independe do dia escolhido na agenda do desktop)
  const isMobile = useIsMobile();
  const mobileTodayTasks = useMemo(
    () => scopeTasks
      .filter(t => t.status !== 'completed' && (isTaskOverdue(t) || t.dueDate === todayStr))
      .sort((a, b) => String(a.dueDate || '').localeCompare(String(b.dueDate || '')) || String(a.dueTime || '99').localeCompare(String(b.dueTime || '99'))),
    [scopeTasks, todayStr]
  );
  const mobileTodayParties = usePartiesInRange(isMobile ? homeVenueIds : [], todayStr, todayStr);
  const mobileTodayAppointments = useMemo(() => {
    if (!isMobile) return [];
    const list: { id: string; time?: string; title?: string; debutanteName: string }[] = [];
    for (const deb of scopedDebutantes) {
      for (const app of (deb.appointments || [])) {
        if (app.date === todayStr) list.push({ id: `${deb.id}_${app.id}`, time: app.time, title: app.title, debutanteName: deb.name });
      }
    }
    return list;
  }, [isMobile, scopedDebutantes, todayStr]);

  const handleOpenNewTask = () => {
    const newId = crypto.randomUUID();
    const newTask: AdminTask = {
      id: newId,
      databaseId: 'default_collabs',
      title: 'Nova Tarefa',
      description: '',
      content: '',
      dueDate: todayStr,
      dueTime: '',
      status: 'todo',
      customStatusId: 'st_todo',
      priority: 'none',
      type: 'general',
      createdById: currentUser?.id || 'system',
      createdByName: currentUser?.name || 'Sistema',
      assignedToIds: currentUser?.id ? [currentUser.id] : [],
      customProperties: {},
      createdAt: new Date().toISOString(),
    };

    addTask(newTask);
    setSelectedTaskForDetail(newTask);
    setIsTaskDetailModalOpen(true);
  };

  const getTaskTypeConfig = (task: AdminTask) => {
    const custom = (task.customType || task.customProperties?.customType || '').toLowerCase();
    const type = ((task.type || '') as string).toLowerCase();
    const title = (task.title || '').toLowerCase();
    const combined = `${custom} ${type} ${title}`;

    if (combined.includes('whatsapp')) {
      return {
        label: task.customType || 'Follow-up WhatsApp',
        icon: <MessageSquare size={12} color="#0284C7" />,
        color: '#0284C7',
        bg: 'rgba(2, 132, 199, 0.12)',
        border: 'rgba(2, 132, 199, 0.3)',
      };
    }
    if (combined.includes('liga') || combined.includes('call')) {
      return {
        label: task.customType || 'Follow-up Ligação',
        icon: <Phone size={12} color="#6366F1" />,
        color: '#6366F1',
        bg: 'rgba(99, 102, 241, 0.12)',
        border: 'rgba(99, 102, 241, 0.3)',
      };
    }
    if (combined.includes('degusta')) {
      return {
        label: task.customType || 'Degustação',
        icon: <Utensils size={12} color="#F59E0B" />,
        color: '#F59E0B',
        bg: 'rgba(245, 158, 11, 0.12)',
        border: 'rgba(245, 158, 11, 0.3)',
      };
    }
    if (combined.includes('visita')) {
      return {
        label: task.customType || 'Visita',
        icon: <MapPin size={12} color="#EC4899" />,
        color: '#EC4899',
        bg: 'rgba(236, 72, 153, 0.12)',
        border: 'rgba(236, 72, 153, 0.3)',
      };
    }
    if (combined.includes('reuni') || combined.includes('meeting')) {
      return {
        label: task.customType || 'Reunião',
        icon: <Users size={12} color="#10B981" />,
        color: '#10B981',
        bg: 'rgba(16, 185, 129, 0.12)',
        border: 'rgba(16, 185, 129, 0.3)',
      };
    }
    if (combined.includes('compromisso') || combined.includes('commitment')) {
      return {
        label: task.customType || 'Compromisso',
        icon: <Calendar size={12} color="#8B5CF6" />,
        color: '#8B5CF6',
        bg: 'rgba(139, 92, 246, 0.12)',
        border: 'rgba(139, 92, 246, 0.3)',
      };
    }
    if (combined.includes('follow') || task.isFollowUp) {
      return {
        label: task.customType || 'Follow-up',
        icon: <Target size={12} color="#0284C7" />,
        color: '#0284C7',
        bg: 'rgba(2, 132, 199, 0.12)',
        border: 'rgba(2, 132, 199, 0.3)',
      };
    }
    return {
      label: task.customType || 'Geral',
      icon: <Briefcase size={12} color="#94A3B8" />,
      color: '#94A3B8',
      bg: 'rgba(148, 163, 184, 0.12)',
      border: 'rgba(148, 163, 184, 0.25)',
    };
  };

  return (
    <div style={{
      display: 'flex',
      flexDirection: 'column',
      gap: isMobile ? 0 : '24px',
      padding: isMobile ? 0 : '24px 32px 60px 32px',
      width: '100%',
      boxSizing: 'border-box',
      animation: 'fadeIn 0.25s ease-out',
      fontFamily: "'Plus Jakarta Sans', sans-serif",
    }}>
      {/* Aviso fixo: envio e recebimento de mensagens pausados (chave remota whatsapp_messaging) */}
      <MessagingPausedBanner style={{ marginBottom: '-8px' }} />

      {isMobile ? (
        <HomeMobile
          name={effectiveUser?.name || 'Colaborador'}
          avatarUrl={effectiveUser?.avatarUrl}
          formattedToday={formattedToday}
          pendingCount={todayTasksCount}
          completedCount={completedTodayCount}
          areas={home.kind === 'geral' ? areaSummary : []}
          stats={home.kind !== 'geral' ? homeStats : []}
          tasks={mobileTodayTasks}
          parties={homeAccess.parties ? mobileTodayParties : []}
          appointments={mobileTodayAppointments}
          onTaskClick={handleTaskClick}
          onNewTask={handleOpenNewTask}
          onNavigateTab={onNavigateTab}
        />
      ) : (<>
      {/* ── TOP HERO BANNER & GREETING (Soft & Clean Executive Layout) ── */}
      <div style={{
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'space-between',
        flexWrap: 'wrap',
        gap: '16px',
        padding: '4px 0 12px 0',
      }}>
        {/* Left: Personalized Greeting */}
        <div className="admin-home-greeting" style={{ display: 'flex', alignItems: 'center', gap: '14px' }}>
          {effectiveUser?.avatarUrl ? (
            <img 
              src={effectiveUser.avatarUrl} 
              alt={effectiveUser.name}
              style={{
                width: 46,
                height: 46,
                borderRadius: '50%',
                objectFit: 'cover',
                border: '1.5px solid var(--adm-border)',
              }}
            />
          ) : (
            <div style={{
              width: 46,
              height: 46,
              borderRadius: '50%',
              background: 'var(--adm-accent-bg)',
              color: 'var(--adm-accent)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              fontWeight: 600,
              fontSize: '1rem',
              border: '1.5px solid var(--adm-border)',
            }}>
              {(effectiveUser?.name || 'A').slice(0, 2).toUpperCase()}
            </div>
          )}

          <div>
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '2px' }}>
              <h1 style={{
                fontSize: '1.25rem',
                fontWeight: 600,
                color: 'var(--adm-text-title)',
                letterSpacing: '-0.2px',
                margin: 0,
              }}>
                Olá, {effectiveUser?.name || 'Colaborador'}!
              </h1>
            </div>
            <p style={{ fontSize: '0.78rem', color: 'var(--adm-text-muted)', margin: 0 }}>
              {formattedToday} • Painel de tarefas e agenda
            </p>
          </div>
        </div>

        {/* Right: Quick Stats & New Task Button */}
        <div className="admin-home-stats-actions" style={{ display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
          <div style={{
            background: 'var(--adm-bg-card)',
            border: '1px solid var(--adm-border)',
            borderRadius: '8px',
            height: '38px',
            padding: '0 14px',
            display: 'flex',
            alignItems: 'center',
            gap: '8px',
            boxSizing: 'border-box',
          }}>
            <span style={{ fontSize: '0.72rem', color: 'var(--adm-text-muted)', fontWeight: 500 }}>
              Pendentes hoje:
            </span>
            <span style={{ fontSize: '0.9rem', fontWeight: 600, color: todayTasksCount > 0 ? '#D97706' : 'var(--adm-text-title)' }}>
              {todayTasksCount}
            </span>
          </div>

          <div style={{
            background: 'var(--adm-bg-card)',
            border: '1px solid var(--adm-border)',
            borderRadius: '8px',
            height: '38px',
            padding: '0 14px',
            display: 'flex',
            alignItems: 'center',
            gap: '8px',
            boxSizing: 'border-box',
          }}>
            <span style={{ fontSize: '0.72rem', color: 'var(--adm-text-muted)', fontWeight: 500 }}>
              Concluídas hoje:
            </span>
            <span style={{ fontSize: '0.9rem', fontWeight: 600, color: 'var(--adm-green)' }}>
              {completedTodayCount}
            </span>
          </div>

        </div>
      </div>

      {/* Geral: resumo por área (adapta-se ao que a pessoa acessa). Setores: 4 números do setor. */}
      {home.kind === 'geral' && <HomeAreaSummary items={areaSummary} onNavigateTab={onNavigateTab} />}
      {home.kind !== 'geral' && homeStats.length > 0 && <div style={{ display: 'flex', alignItems: 'stretch', gap: 12, flexWrap: 'wrap' }}>
        {homeStats.map(st => (
          <div key={st.label} onClick={st.onClick} style={{ flex: '1 1 150px', display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10, background: 'var(--adm-bg-card)', border: '1px solid var(--adm-border)', borderRadius: 14, padding: '10px 14px', cursor: st.onClick ? 'pointer' : 'default', boxShadow: '0 1px 2px rgba(0,0,0,0.03)' }}>
            <div style={{ fontSize: '0.64rem', fontWeight: 800, textTransform: 'uppercase', letterSpacing: '0.05em', color: 'var(--adm-text-muted)', lineHeight: 1.3 }}>{st.label}</div>
            <div style={{ fontSize: '1.15rem', fontWeight: 800, color: st.tone || 'var(--adm-text-title)', whiteSpace: 'nowrap' }}>{st.value}</div>
          </div>
        ))}
      </div>}

      <div className="admin-home-section-title" style={{ display: 'flex', alignItems: 'center' }}>
        <span>{homeMain === 'projects' ? 'Meus projetos' : homeMain === 'parties' ? 'Festas' : homeMain === 'finance' ? 'Financeiro' : 'Meus afazeres'}</span>
        <div style={{ marginLeft: 'auto', marginRight: 8, textTransform: 'none', letterSpacing: 0 }}>
          <HomeFilterMenu layout={home.layout} available={home.available} onSave={home.save} onReset={home.reset} isCustom={home.isCustom} />
        </div>
        <button type="button" onClick={() => setIsCustomizingHome(true)} title={`Personalizar o Início ${HOME_KIND_LABELS[home.kind]}`}
          style={{ background: 'none', border: 'none', cursor: 'pointer', fontSize: '0.7rem', fontWeight: 600, color: 'var(--adm-text-muted)', padding: '2px 4px', textTransform: 'none', letterSpacing: 0 }}>
          Personalizar início
        </button>
      </div>

      {/* ── 2-COLUMN MAIN WORKSPACE: TASKS (LEFT) & DAY AGENDA (RIGHT) ── */}
      <div className="admin-home-grid" style={{
        display: 'grid',
        // Tarefas ocupam o espaço principal; a agenda é um resumo do dia (aberta, compacta ou recolhida)
        gridTemplateColumns: `minmax(0, 1fr) ${AGENDA_WIDTH[agendaMode]}`,
        gap: agendaMode === 'hidden' ? '14px' : '24px',
        alignItems: 'stretch',
        // Primeira dobra: tarefas e agenda ocupam a tela, deixando a caixa de entrada aparecer logo abaixo
        height: homeMain === 'tasks' ? 'max(520px, calc(100vh - 250px))' : 'min(560px, max(420px, calc(100vh - 360px)))',
      }}>
        
        {/* ══════════════════════════════════════════════════════════════════════
            COLUMN 1: TASK MANAGER & TO-DO LIST (LEFT)
        ══════════════════════════════════════════════════════════════════════ */}
        {homeMain === 'parties' ? (
          <div style={{ display: 'flex', flexDirection: 'column', minHeight: 0, height: '100%' }}>
            <HomeParties venueIds={homeVenueIds} onNavigateTab={onNavigateTab} tall />
          </div>
        ) : homeMain === 'finance' ? (
          <div style={{ display: 'flex', flexDirection: 'column', minHeight: 0, height: '100%' }}>
            {HOME_FINANCE_READY ? <HomeFinance data={homeFinanceData} loading={homeFinanceLoading} onNavigateTab={onNavigateTab} tall /> : <HomeFinanceSoon tall />}
          </div>
        ) : projectsOnlyHome ? (
          <div style={{ display: 'flex', flexDirection: 'column', minHeight: 0, height: '100%' }}>
            <AdminHomeProjectTasks
              tasks={projectTasks}
              loading={projectTasksLoading}
              todayStr={todayStr}
              venueName={projectVenueName}
              showVenue={projectVenueIds.length > 1}
              onOpenTask={id => (onOpenProjectTask ? onOpenProjectTask(id) : onNavigateTab('opentask'))}
              onOpenModule={() => onNavigateTab('opentask')}
              readOnly={effectiveUser?.id !== currentUser?.id}
              onChanged={() => void reloadProjectTasks()}
            />
          </div>
        ) : (
        <div style={{
          background: 'var(--adm-bg-card)',
          border: '1px solid var(--adm-border)',
          borderRadius: '18px',
          padding: '20px',
          display: 'flex',
          flexDirection: 'column',
          gap: '16px',
          boxShadow: '0 1px 3px rgba(0, 0, 0, 0.04)',
          boxSizing: 'border-box',
          overflow: 'hidden',
          minHeight: 0,
        }}>
          {/* Column Header & Scope Toggle */}
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '10px' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
              <div style={{
                width: 30,
                height: 30,
                borderRadius: '8px',
                background: 'var(--adm-accent-bg)',
                color: 'var(--adm-accent)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
              }}>
                <CheckSquare size={16} />
              </div>
              <h2 style={{ fontSize: '1rem', fontWeight: 800, color: 'var(--adm-text-title)', margin: 0 }}>
                Minhas tarefas
              </h2>

              <button
                type="button"
                onClick={handleOpenNewTask}
                title="Criar Nova Tarefa"
                style={{
                  background: 'var(--adm-accent-bg)',
                  border: '1px solid var(--adm-accent)',
                  color: 'var(--adm-accent)',
                  borderRadius: '50%',
                  width: '26px',
                  height: '26px',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  cursor: 'pointer',
                  marginLeft: '4px',
                }}
              >
                <Plus size={14} />
              </button>
            </div>

            {/* Scope Pill Toggle (Áudio 5: Exibido exclusivamente para Master e Gerente) */}
            {isManagerOrMaster && (
              <div style={{
                background: 'var(--adm-bg-input)',
                borderRadius: '10px',
                padding: '3px',
                display: 'flex',
                gap: '3px',
              }}>
                <button
                  type="button"
                  onClick={() => setScopeFilter('my')}
                  style={{
                    background: scopeFilter === 'my' ? 'var(--adm-accent-bg)' : 'transparent',
                    border: 'none',
                    color: scopeFilter === 'my' ? 'var(--adm-accent)' : 'var(--adm-text-muted)',
                    borderRadius: '6px',
                    padding: '4px 10px',
                    fontSize: '0.72rem',
                    fontWeight: 700,
                    cursor: 'pointer',
                  }}
                >
                  Minhas
                </button>
                <button
                  type="button"
                  onClick={() => setScopeFilter('all')}
                  style={{
                    background: scopeFilter === 'all' ? 'var(--adm-accent-bg)' : 'transparent',
                    border: 'none',
                    color: scopeFilter === 'all' ? 'var(--adm-accent)' : 'var(--adm-text-muted)',
                    borderRadius: '6px',
                    padding: '4px 10px',
                    fontSize: '0.72rem',
                    fontWeight: 700,
                    cursor: 'pointer',
                  }}
                >
                  Toda a Equipe
                </button>
              </div>
            )}
          </div>

          {isManagerOrMaster && scopeFilter === 'all' && (
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
              <Select className="adm-input" aria-label="Filtrar por pessoa" value={teamPerson} onChange={e => setTeamPerson(e.target.value)} style={{ width: 220 }}>
                <option value="">Todas as pessoas</option>
                {teamPeople.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
              </Select>
              <DateRangeField
                className="adm-input"
                aria-label="Filtrar por período do prazo"
                placeholder="Qualquer prazo"
                start={teamPeriod.start}
                end={teamPeriod.end}
                onChange={(start, end) => { setTeamPeriod({ start, end }); setTaskTab('all'); }}
                style={{ width: 230 }}
              />
              {hasTeamFilter && (
                <button
                  type="button"
                  onClick={() => { setTeamPerson(''); setTeamPeriod({ start: '', end: '' }); }}
                  style={{ background: 'transparent', border: 'none', color: 'var(--adm-accent)', fontSize: '0.72rem', fontWeight: 700, cursor: 'pointer' }}
                >
                  Limpar filtros
                </button>
              )}
            </div>
          )}

          {/* Section Tabs: Atrasadas (se houver), Hoje, Próximas, Finalizadas, Todas */}
          <div style={{
            display: 'flex',
            alignItems: 'center',
            gap: '6px',
            borderBottom: '1px solid var(--adm-border)',
            paddingBottom: '10px',
            overflowX: 'auto',
          }}>
            {[
              ...(tabCounts.overdue > 0 ? [{
                id: 'overdue' as const,
                label: 'Atrasadas',
                count: tabCounts.overdue,
                color: '#EF4444',
                isAlert: true,
              }] : []),
              { id: 'today' as const, label: 'Tarefas de Hoje', count: tabCounts.today, color: '#F59E0B' },
              { id: 'upcoming' as const, label: 'Próximas', count: tabCounts.upcoming, color: 'var(--adm-accent)' },
              ...(tabCounts.nodate > 0 ? [{ id: 'nodate' as const, label: 'Sem data', count: tabCounts.nodate, color: '#64748B' }] : []),
              { id: 'completed' as const, label: 'Finalizadas', count: tabCounts.completed, color: '#10B981' },
              { id: 'all' as const, label: 'Todas', count: tabCounts.all, color: 'var(--adm-text-muted)' },
            ].map(tab => {
              const isActive = taskTab === tab.id;
              const isAlert = (tab as any).isAlert;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setTaskTab(tab.id as any)}
                  style={{
                    background: isActive 
                      ? (isAlert ? 'rgba(239, 68, 68, 0.16)' : 'var(--adm-accent-bg)') 
                      : (isAlert ? 'rgba(239, 68, 68, 0.08)' : 'transparent'),
                    border: `1px solid ${isActive 
                      ? (isAlert ? '#EF4444' : 'var(--adm-accent)') 
                      : (isAlert ? 'rgba(239, 68, 68, 0.40)' : 'transparent')}`,
                    color: isAlert ? '#EF4444' : (isActive ? 'var(--adm-accent)' : 'var(--adm-text-muted)'),
                    borderRadius: '16px',
                    padding: '5px 12px',
                    fontSize: '0.74rem',
                    fontWeight: isActive || isAlert ? 800 : 600,
                    cursor: 'pointer',
                    display: 'flex',
                    alignItems: 'center',
                    gap: '6px',
                    whiteSpace: 'nowrap',
                    transition: 'background-color 0.15s ease, border-color 0.15s ease, color 0.15s ease, box-shadow 0.15s ease, opacity 0.15s ease, transform 0.15s ease',
                  }}
                >
                  {isAlert && <AlertTriangle size={13} style={{ color: '#EF4444' }} />}
                  <span>{tab.label}</span>
                  <span style={{
                    background: isAlert ? '#EF4444' : (isActive ? 'var(--adm-accent)' : 'var(--adm-bg-input)'),
                    color: '#FFFFFF',
                    borderRadius: '10px',
                    padding: '1px 6px',
                    fontSize: '0.62rem',
                    fontWeight: 800,
                  }}>
                    {tab.count}
                  </span>
                </button>
              );
            })}
          </div>

          {/* Task Table View Grouped by Status */}
          <div className="f5-thin-scroll" style={{
            flex: 1,
            minHeight: 0,
            overflowY: 'auto',
            borderRadius: '12px',
            border: '1px solid var(--adm-border)',
            background: 'var(--adm-bg-card)',
          }}>
            {filteredTasks.length === 0 ? (
              <div style={{
                textAlign: 'center',
                padding: '40px 20px',
                color: 'var(--adm-text-muted)',
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'center',
                gap: '12px',
              }}>
                <div style={{
                  width: 48,
                  height: 48,
                  borderRadius: '50%',
                  background: 'var(--adm-bg-card)',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  color: 'var(--adm-accent)',
                }}>
                  <CheckSquare size={24} />
                </div>
                <div>
                  <div style={{ fontSize: '0.84rem', fontWeight: 650, color: 'var(--adm-text-title)' }}>
                    {taskTab === 'today' ? 'Nenhuma tarefa pendente para hoje!' : taskTab === 'completed' ? 'Nenhuma tarefa finalizada ainda.' : 'Nenhuma tarefa encontrada.'}
                  </div>
                  <div style={{ fontSize: '0.74rem', color: 'var(--adm-text-muted)', marginTop: '2px' }}>
                    {taskTab === 'today' ? 'Você está com a agenda em dia!' : 'Crie tarefas para organizar suas metas.'}
                  </div>
                </div>
                {taskTab !== 'completed' && (
                  <button
                    type="button"
                    onClick={handleOpenNewTask}
                    className="adm-btn-primary"
                    style={{
                      padding: '6px 14px',
                      borderRadius: '8px',
                      fontSize: '0.74rem',
                      fontWeight: 800,
                    }}
                  >
                    <Plus size={14} />
                    <span>Adicionar Tarefa</span>
                  </button>
                )}
              </div>
            ) : (
              <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.78rem' }}>
                <thead>
                  <tr style={{
                    background: 'var(--adm-bg-card)',
                    borderBottom: '1px solid var(--adm-border)',
                    textAlign: 'left',
                    color: 'var(--adm-text-muted)',
                    fontSize: '0.68rem',
                    fontWeight: 800,
                    textTransform: 'uppercase',
                    letterSpacing: '0.04em',
                  }}>
                    <th style={{ width: '36px', padding: '10px 8px', textAlign: 'center' }}></th>
                    <th style={{ padding: '10px 12px' }}>Tarefa</th>
                    <th style={{ padding: '10px 10px' }}>Vinculado</th>
                    {scopeFilter !== 'my' && <th style={{ padding: '10px 10px' }}>Colaborador</th>}
                    <th style={{ padding: '10px 12px' }}>Prazo / Horário</th>
                    <th style={{ width: '42px', padding: '10px 8px', textAlign: 'center' }}>Prioridade</th>
                  </tr>
                </thead>
                <tbody>
                  {[
                    {
                      id: 'overdue',
                      label: 'Atrasadas',
                      color: '#EF4444',
                      titleColor: '#DC2626',
                      bg: 'rgba(239, 68, 68, 0.08)',
                      border: 'rgba(239, 68, 68, 0.20)',
                      rowBg: 'rgba(239, 68, 68, 0.035)',
                      icon: <AlertTriangle size={13} color="#EF4444" />,
                    },
                    {
                      id: 'todo',
                      label: 'Não Iniciadas',
                      color: '#64748B',
                      titleColor: '#475569',
                      bg: 'rgba(100, 116, 139, 0.08)',
                      border: 'rgba(100, 116, 139, 0.20)',
                      rowBg: 'var(--adm-bg-card, #FFFFFF)',
                      icon: <CheckSquare size={13} color="#64748B" />,
                    },
                    {
                      id: 'in_progress',
                      label: 'Em Execução',
                      color: '#7C3AED',
                      titleColor: '#7C3AED',
                      bg: 'rgba(139, 92, 246, 0.08)',
                      border: 'rgba(139, 92, 246, 0.20)',
                      rowBg: 'rgba(139, 92, 246, 0.035)',
                      icon: <Clock size={13} color="#7C3AED" />,
                    },
                    {
                      id: 'scheduled',
                      label: 'Agendadas',
                      color: '#D97706',
                      titleColor: '#D97706',
                      bg: 'rgba(245, 158, 11, 0.08)',
                      border: 'rgba(245, 158, 11, 0.20)',
                      rowBg: 'rgba(245, 158, 11, 0.035)',
                      icon: <Calendar size={13} color="#D97706" />,
                    },
                    {
                      id: 'completed',
                      label: 'Concluídas',
                      color: '#059669',
                      titleColor: '#059669',
                      bg: 'rgba(16, 185, 129, 0.08)',
                      border: 'rgba(16, 185, 129, 0.20)',
                      rowBg: 'rgba(16, 185, 129, 0.02)',
                      icon: <Check size={13} color="#059669" />,
                    },
                  ].map(group => {
                    const groupTasks = filteredTasks.filter(t => {
                      const isDone = t.status === 'completed';
                      const isOverdue = isTaskOverdue(t);
                      const isInProgress = !isDone && !isOverdue && (t.status === 'in_progress' || t.customStatusId === 'st_in_progress');
                      const isScheduled = !isDone && !isOverdue && !isInProgress && ((t.status as string) === 'scheduled' || t.customStatusId === 'st_scheduled' || Boolean(t.dueDate && t.dueDate > todayStr));

                      if (group.id === 'overdue') return isOverdue;
                      if (group.id === 'completed') return isDone;
                      if (group.id === 'in_progress') return isInProgress;
                      if (group.id === 'scheduled') return isScheduled;
                      return !isDone && !isOverdue && !isInProgress && !isScheduled;
                    });

                    if (groupTasks.length === 0) return null;

                    return (
                      <React.Fragment key={group.id}>
                        <tr style={{ background: group.bg, borderTop: `1px solid ${group.border}`, borderBottom: `1px solid ${group.border}` }}>
                          <td colSpan={scopeFilter !== 'my' ? 6 : 5} style={{ padding: '6px 12px' }}>
                            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                              <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                                {group.icon}
                                <span style={{ fontSize: '0.72rem', fontWeight: 800, color: group.color, textTransform: 'uppercase', letterSpacing: '0.05em' }}>
                                  {group.label}
                                </span>
                              </div>
                              <span style={{ fontSize: '0.68rem', fontWeight: 800, padding: '1px 7px', borderRadius: '10px', background: 'var(--adm-bg-card)', color: group.color, border: `1px solid ${group.border}` }}>
                                {groupTasks.length}
                              </span>
                            </div>
                          </td>
                        </tr>
                        {groupTasks.slice(0, taskGroupLimits[group.id] || TASK_GROUP_PAGE).map((task) => {
                          const isDone = task.status === 'completed';
                          const isOverdue = isTaskOverdue(task);
                          const isDueToday = !isDone && !isOverdue && task.dueDate === todayStr;

                          // Resolve linked entity names
                          const resolvedLead = task.leadId ? leads.find(l => l.id === task.leadId) : null;
                          const resolvedLeadName = task.leadName || resolvedLead?.name;
                          const resolvedClient = task.clientId ? clients.find(c => c.id === task.clientId) : null;
                          const resolvedClientName = task.clientName || resolvedClient?.birthdayPersonName || resolvedClient?.name;
                          const resolvedDebutante = task.debutanteId ? debutantes.find(d => d.id === task.debutanteId) : null;
                          const resolvedDebutanteName = task.debutanteName || resolvedDebutante?.name;
                          const resolvedName = resolvedLeadName || resolvedClientName || resolvedDebutanteName;

                          const typeConfig = getTaskTypeConfig(task);
                          const priorityConfig = getTaskPriorityConfig(task.priority);

                          const hasNotes = Boolean(task.observations || task.content || task.description || task.customProperties?.observations);
                          const hasAttachments = Boolean(
                            (task.customProperties?.attachments && task.customProperties.attachments.length > 0) ||
                            (task.customProperties?.files && task.customProperties.files.length > 0)
                          );

                          const dateFormatted = task.dueDate ? (task.dueDate === todayStr ? 'Hoje' : (task.dueDate === tomorrowStr ? 'Amanhã' : task.dueDate.split('-').reverse().join('/'))) : 'Sem data';

                          return (
                            <tr
                              key={task.id}
                              onClick={() => handleTaskClick(task)}
                              style={{
                                borderBottom: '1px solid var(--adm-border)',
                                background: group.rowBg,
                                cursor: 'pointer',
                                transition: 'background-color 0.15s ease',
                                opacity: isDone ? 0.65 : 1,
                              }}
                              onMouseEnter={(e) => e.currentTarget.style.backgroundColor = 'var(--adm-bg-card-hover, #F8FAFC)'}
                              onMouseLeave={(e) => e.currentTarget.style.backgroundColor = group.rowBg}
                            >
                              {/* Checkbox Column */}
                              <td style={{ padding: '9px 8px', textAlign: 'center' }}>
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    toggleTaskStatus(task.id);
                                  }}
                                  style={{
                                    width: 18,
                                    height: 18,
                                    borderRadius: '6px',
                                    background: isDone ? 'var(--adm-green, #10B981)' : 'transparent',
                                    border: isDone ? '1.5px solid var(--adm-green, #10B981)' : '1.5px solid var(--adm-border, #CBD5E1)',
                                    color: '#FFFFFF',
                                    display: 'inline-flex',
                                    alignItems: 'center',
                                    justifyContent: 'center',
                                    cursor: 'pointer',
                                    padding: 0,
                                    transition: 'background-color 0.15s ease, border-color 0.15s ease, color 0.15s ease, box-shadow 0.15s ease, opacity 0.15s ease, transform 0.15s ease',
                                  }}
                                  title={isDone ? 'Mover para pendentes' : 'Marcar como concluída'}
                                >
                                  {isDone && <Check size={11} strokeWidth={3} />}
                                </button>
                              </td>

                              {/* Task Title (Cor temática do status com excelente contraste) */}
                              <td style={{ padding: '12px 12px', maxWidth: '360px' }}>
                                <div style={{ display: 'flex', alignItems: 'center', gap: '8px', minWidth: 0 }}>
                                  <span title={typeConfig.label} style={{ display: 'inline-flex', alignItems: 'center', justifyContent: 'center', width: 22, height: 22, borderRadius: 6, background: typeConfig.bg, color: typeConfig.color, flexShrink: 0 }}>
                                    {typeConfig.icon}
                                  </span>
                                  <span style={{
                                    fontWeight: 700,
                                    color: isDone ? 'var(--adm-text-muted)' : group.titleColor,
                                    textDecoration: isDone ? 'line-through' : 'none',
                                    fontSize: '0.82rem',
                                    whiteSpace: 'nowrap',
                                    overflow: 'hidden',
                                    textOverflow: 'ellipsis',
                                    flexShrink: 1,
                                  }}
                                    title={task.title}
                                  >
                                    {cleanTaskTitle(task.title, resolvedName) || task.title}
                                  </span>

                                  {/* Ícones de anotações e anexos estilo ClickUp */}
                                  {hasNotes && (
                                    <span title="Possui anotações / observações" style={{ display: 'inline-flex', alignItems: 'center', color: 'var(--adm-text-muted)', flexShrink: 0 }}>
                                      <MessageSquare size={12} />
                                    </span>
                                  )}

                                  {hasAttachments && (
                                    <span title="Possui anexos" style={{ display: 'inline-flex', alignItems: 'center', color: 'var(--adm-text-muted)', flexShrink: 0 }}>
                                      <Paperclip size={12} />
                                    </span>
                                  )}
                                </div>
                                {(task.description || '').trim() && (
                                  <div style={{ marginTop: '3px', paddingLeft: '30px', fontSize: '0.72rem', color: 'var(--adm-text-muted)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }} title={task.description}>
                                    {(task.description || '').replace(/\s+/g, ' ').trim()}
                                  </div>
                                )}
                              </td>


                              {/* Linked Lead / Client - Formato Pill Suave com User Icon */}
                              <td style={{ padding: '9px 10px', whiteSpace: 'nowrap', maxWidth: '170px' }}>
                                {resolvedName ? (
                                  <button
                                    type="button"
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      if (task.leadId) onOpenLead(task.leadId);
                                    }}
                                    onMouseEnter={(e) => setLinkedHover({ taskId: task.id, rect: e.currentTarget.getBoundingClientRect() })}
                                    onMouseLeave={() => setLinkedHover(prev => (prev?.taskId === task.id ? null : prev))}
                                    style={{
                                      display: 'inline-flex',
                                      alignItems: 'center',
                                      gap: '5px',
                                      background: 'rgba(96, 165, 250, 0.08)',
                                      border: '1px solid rgba(96, 165, 250, 0.22)',
                                      color: '#2563EB',
                                      borderRadius: '16px',
                                      padding: '3px 10px',
                                      fontSize: '0.70rem',
                                      fontWeight: 650,
                                      cursor: task.leadId ? 'pointer' : 'default',
                                      maxWidth: '100%',
                                      overflow: 'hidden',
                                      textOverflow: 'ellipsis',
                                      transition: 'background-color 0.15s ease, border-color 0.15s ease, color 0.15s ease, box-shadow 0.15s ease, opacity 0.15s ease, transform 0.15s ease',
                                    }}
                                  >
                                    <SafeAvatar src={resolvedLead?.avatarUrl || (resolvedClient as any)?.avatarUrl} name={resolvedName} size={16} border="none" />
                                    <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }} title={resolvedName}>
                                      {cleanLinkedName(resolvedName)}
                                    </span>
                                  </button>
                                ) : (
                                  <span style={{ color: 'var(--adm-text-muted)', fontSize: '0.70rem', paddingLeft: '8px' }}>—</span>
                                )}
                                {linkedHover?.taskId === task.id && resolvedName && (() => {
                                  const entity: any = resolvedLead || resolvedClient || null;
                                  const f = entity?.funnelId ? funnels.find(x => x.id === entity.funnelId) : undefined;
                                  return (
                                    <LinkedHoverCard
                                      anchor={linkedHover.rect}
                                      name={cleanLinkedName(resolvedName)}
                                      avatarUrl={entity?.avatarUrl}
                                      phone={entity?.phone || entity?.payerPhone}
                                      funnelName={f?.name}
                                      stageName={f?.stages?.find(st => st.id === entity?.stage)?.name}
                                      venueId={entity?.venueId || task.venueId}
                                    />
                                  );
                                })()}
                              </td>

                              {/* Colaborador responsável (só na visão de toda a equipe) */}
                              {scopeFilter !== 'my' && (() => {
                                const owner: any = (collaborators || []).find((c: any) => task.assignedToIds?.includes(c.id))
                                  || (collaborators || []).find((c: any) => c.id === task.createdById);
                                const ownerName = owner?.name || task.createdByName || '';
                                return (
                                  <td style={{ padding: '9px 10px', whiteSpace: 'nowrap', maxWidth: '160px' }}>
                                    {ownerName ? (
                                      <span style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', minWidth: 0, maxWidth: '100%' }} title={ownerName}>
                                        <SafeAvatar src={owner?.avatarUrl} name={ownerName} size={20} />
                                        <span style={{ fontSize: '0.74rem', fontWeight: 700, color: 'var(--adm-text-title)', overflow: 'hidden', textOverflow: 'ellipsis' }}>{ownerName.split(' ')[0]}</span>
                                        {(task.assignedToIds?.length || 0) > 1 && <span style={{ fontSize: '0.66rem', color: 'var(--adm-text-muted)', fontWeight: 700 }}>+{(task.assignedToIds?.length || 1) - 1}</span>}
                                      </span>
                                    ) : (
                                      <span style={{ color: 'var(--adm-text-muted)', fontSize: '0.7rem' }}>Sem responsável</span>
                                    )}
                                  </td>
                                );
                              })()}

                              {/* Due Date & Time */}
                              <td style={{ padding: '9px 12px', whiteSpace: 'nowrap' }}>
                                <span style={{
                                  display: 'inline-flex',
                                  alignItems: 'center',
                                  gap: '4px',
                                  color: isOverdue ? '#EF4444' : isDueToday ? 'var(--adm-accent)' : 'var(--adm-text-title)',
                                  fontSize: '0.74rem',
                                  fontWeight: isOverdue || isDueToday ? 700 : 500,
                                }}>
                                  {isOverdue && <AlertTriangle size={12} color="#EF4444" />}
                                  {dateFormatted}
                                  {task.dueTime ? ` às ${task.dueTime}` : ''}
                                </span>
                              </td>

                              {/* Priority Flag (ClickUp Style) */}
                              <td style={{ padding: '9px 8px', textAlign: 'center' }}>
                                <div
                                  title={`Prioridade: ${priorityConfig.label}`}
                                  style={{
                                    display: 'inline-flex',
                                    alignItems: 'center',
                                    justifyContent: 'center',
                                    cursor: 'pointer',
                                  }}
                                >
                                  <Flag size={14} fill={priorityConfig.color} color={priorityConfig.color} />
                                </div>
                              </td>
                            </tr>
                          );
                        })}
                        {groupTasks.length > (taskGroupLimits[group.id] || TASK_GROUP_PAGE) && (
                          <tr>
                            <td colSpan={scopeFilter !== 'my' ? 6 : 5} style={{ padding: '6px 12px 10px', textAlign: 'center' }}>
                              <button
                                type="button"
                                onClick={() => setTaskGroupLimits(prev => ({ ...prev, [group.id]: (prev[group.id] || TASK_GROUP_PAGE) + TASK_GROUP_PAGE }))}
                                style={{ background: 'transparent', border: 'none', color: group.color, fontSize: '0.74rem', fontWeight: 800, cursor: 'pointer', padding: '4px 10px' }}
                              >
                                Ver mais {Math.min(TASK_GROUP_PAGE, groupTasks.length - (taskGroupLimits[group.id] || TASK_GROUP_PAGE))} de {groupTasks.length - (taskGroupLimits[group.id] || TASK_GROUP_PAGE)} restantes
                              </button>
                            </td>
                          </tr>
                        )}
                      </React.Fragment>
                    );
                  })}
                </tbody>
              </table>
            )}
          </div>
        </div>
        )}

        {/* ══════════════════════════════════════════════════════════════════════
            COLUMN 2: DAILY CALENDAR TIME GRID (RIGHT) — GOOGLE AGENDA STYLE
        ══════════════════════════════════════════════════════════════════════ */}
        {agendaMode === 'hidden' ? (
          <button
            type="button"
            onClick={() => setAgendaMode('compact')}
            title="Abrir a agenda do dia"
            className="f5-fade-in"
            style={{
              height: '100%', width: '100%',
              background: 'var(--adm-bg-card)', border: '1px solid var(--adm-border)', borderRadius: '18px',
              display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '12px', padding: '14px 0',
              cursor: 'pointer', color: 'var(--adm-text-title)', fontFamily: 'inherit', boxSizing: 'border-box',
            }}
          >
            <div style={{ width: 30, height: 30, borderRadius: '8px', background: 'rgba(99, 102, 241, 0.15)', color: '#818cf8', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
              <Calendar size={16} />
            </div>
            {(dayAppointments.length + dayTasks.length) > 0 && (
              <span style={{ minWidth: 22, height: 22, borderRadius: 999, background: 'var(--adm-accent)', color: '#FFFFFF', fontSize: '0.7rem', fontWeight: 800, display: 'inline-flex', alignItems: 'center', justifyContent: 'center', padding: '0 6px', boxSizing: 'border-box' }}>
                {dayAppointments.length + dayTasks.length}
              </span>
            )}
            <span style={{ writingMode: 'vertical-rl', transform: 'rotate(180deg)', fontSize: '0.76rem', fontWeight: 800, letterSpacing: '0.08em', textTransform: 'uppercase', color: 'var(--adm-text-muted)' }}>
              Agenda do dia
            </span>
          </button>
        ) : (
        <div className="f5-fade-in" style={{
          background: 'var(--adm-bg-card)',
          border: '1px solid var(--adm-border)',
          borderRadius: '18px',
          padding: '18px',
          display: 'flex',
          flexDirection: 'column',
          gap: '14px',
          boxShadow: '0 1px 3px rgba(0, 0, 0, 0.04)',
          boxSizing: 'border-box',
          overflow: 'hidden',
          minHeight: 0,
        }}>
          {/* Cabeçalho da agenda em dois andares: título e tamanho em cima; navegação de datas embaixo */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: '12px', paddingBottom: '12px', borderBottom: '1px solid var(--adm-border)' }}>
            <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: '10px' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '10px', minWidth: 0 }}>
                <div style={{ width: 32, height: 32, borderRadius: '9px', background: 'rgba(99, 102, 241, 0.15)', color: '#818cf8', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
                  <Calendar size={16} />
                </div>
                <div style={{ minWidth: 0 }}>
                  <h2 style={{ fontSize: '1rem', fontWeight: 800, color: 'var(--adm-text-title)', margin: 0, whiteSpace: 'nowrap' }}>Agenda do dia</h2>
                  <div style={{ fontSize: '0.72rem', color: 'var(--adm-text-muted)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                    {dayAppointments.length} compromisso{dayAppointments.length !== 1 ? 's' : ''} • {dayTasks.length} afazer{dayTasks.length !== 1 ? 'es' : ''}
                  </div>
                </div>
              </div>
              <div style={{ display: 'inline-flex', padding: '2px', borderRadius: '8px', background: 'var(--adm-bg-input)', border: '1px solid var(--adm-border)', flexShrink: 0 }}>
                {([
                  { id: 'full' as const, title: 'Agenda aberta (todos os horários)', icon: <Maximize2 size={12} /> },
                  { id: 'compact' as const, title: 'Agenda compacta (mais estreita)', icon: <Minimize2 size={12} /> },
                  { id: 'hidden' as const, title: 'Recolher a agenda na lateral', icon: <PanelRightClose size={12} /> },
                ]).map(opt => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => setAgendaMode(opt.id)}
                    title={opt.title}
                    aria-label={opt.title}
                    style={{
                      width: 26, height: 24, display: 'inline-flex', alignItems: 'center', justifyContent: 'center', borderRadius: '6px', border: 'none', cursor: 'pointer',
                      background: agendaMode === opt.id ? 'var(--adm-bg-card)' : 'transparent',
                      color: agendaMode === opt.id ? 'var(--adm-accent)' : 'var(--adm-text-muted)',
                      boxShadow: agendaMode === opt.id ? 'var(--adm-shadow)' : 'none',
                    }}
                  >
                    {opt.icon}
                  </button>
                ))}
              </div>
            </div>

            <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
              <button type="button" onClick={() => handleShiftDate(-1)} title="Dia anterior" aria-label="Dia anterior"
                style={{ width: 30, height: 30, display: 'inline-flex', alignItems: 'center', justifyContent: 'center', background: 'var(--adm-bg-input)', border: '1px solid var(--adm-border)', color: 'var(--adm-text-title)', borderRadius: '8px', cursor: 'pointer', flexShrink: 0 }}>
                <ChevronLeft size={14} />
              </button>
              <div style={{ flex: 1, minWidth: 0, textAlign: 'center', fontSize: '0.8rem', fontWeight: 800, color: selectedCalendarDate === todayStr ? 'var(--adm-accent)' : 'var(--adm-text-title)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}
                title={formattedCalendarDate}>
                {shortCalendarLabel.rel}
                <span style={{ marginLeft: 6, fontSize: '0.72rem', fontWeight: 600, color: 'var(--adm-text-muted)' }}>{shortCalendarLabel.date}</span>
              </div>
              <button type="button" onClick={() => handleShiftDate(1)} title="Próximo dia" aria-label="Próximo dia"
                style={{ width: 30, height: 30, display: 'inline-flex', alignItems: 'center', justifyContent: 'center', background: 'var(--adm-bg-input)', border: '1px solid var(--adm-border)', color: 'var(--adm-text-title)', borderRadius: '8px', cursor: 'pointer', flexShrink: 0 }}>
                <ChevronRight size={14} />
              </button>
              {selectedCalendarDate !== todayStr && (
                <button type="button" onClick={() => setSelectedCalendarDate(todayStr)}
                  style={{ height: 30, padding: '0 12px', background: 'var(--adm-accent-bg)', border: '1px solid var(--adm-accent)', color: 'var(--adm-accent)', borderRadius: '8px', fontSize: '0.74rem', fontWeight: 800, cursor: 'pointer', flexShrink: 0 }}>
                  Hoje
                </button>
              )}
            </div>
          </div>

          {/* Festas do dia selecionado (agenda de eventos + contratos), para quem acompanha festas */}
          {homeAccess.parties && dayParties.length > 0 && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '6px', background: 'rgba(236, 72, 153, 0.06)', border: '1px solid rgba(236, 72, 153, 0.25)', borderRadius: '12px', padding: '8px 10px' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 5, fontSize: '0.66rem', fontWeight: 800, color: '#EC4899', textTransform: 'uppercase', letterSpacing: '0.04em' }}>
                <PartyPopper size={11} /> Festas ({dayParties.length})
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
                {dayParties.map(p => (
                  <button key={p.id} type="button" onClick={() => onNavigateTab('venue-events')} title={p.venueName || ''}
                    style={{ display: 'flex', alignItems: 'center', gap: 6, width: '100%', textAlign: 'left', border: 'none', background: 'transparent', padding: '2px 0', cursor: 'pointer' }}>
                    <span style={{ width: 6, height: 6, borderRadius: 999, background: '#EC4899', flexShrink: 0 }} />
                    <span style={{ flex: 1, minWidth: 0, fontSize: '0.76rem', fontWeight: 600, color: 'var(--adm-text-title)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{p.clientName || p.title}</span>
                    {p.startTime && <span style={{ fontSize: '0.7rem', color: 'var(--adm-text-muted)' }}>{p.startTime}</span>}
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* Tarefas do módulo Projetos com prazo no dia selecionado */}
          {dayProjectTasks.length > 0 && (
            <div style={{
              display: 'flex',
              flexDirection: 'column',
              gap: '6px',
              background: 'var(--adm-bg-input)',
              border: '1px solid var(--adm-border)',
              borderRadius: '12px',
              padding: '8px 10px',
            }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 5, fontSize: '0.66rem', fontWeight: 800, color: 'var(--adm-text-muted)', textTransform: 'uppercase', letterSpacing: '0.04em' }}>
                <KanbanSquare size={11} /> Projetos ({dayProjectTasks.length})
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
                {dayProjectTasks.map(t => (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => (onOpenProjectTask ? onOpenProjectTask(t.id) : onNavigateTab('opentask'))}
                    title={`${t.spaceName} / ${t.listName}`}
                    style={{ display: 'flex', alignItems: 'center', gap: 6, width: '100%', textAlign: 'left', border: 'none', background: 'transparent', padding: '2px 0', cursor: 'pointer' }}
                  >
                    <span style={{ width: 6, height: 6, borderRadius: 999, background: 'var(--adm-accent)', flexShrink: 0 }} />
                    <span style={{ flex: 1, minWidth: 0, fontSize: '0.76rem', fontWeight: 600, color: 'var(--adm-text-title)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{t.title}</span>
                    {projectTaskDueTime(t) && <span style={{ fontSize: '0.7rem', color: 'var(--adm-text-muted)' }}>{projectTaskDueTime(t)}</span>}
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* All-Day Tasks / Dia Inteiro com Nome do Lead ao Lado e cores temáticas */}
          {dayTasks.filter(t => !t.dueTime || !t.dueTime.trim()).length > 0 && (
            <div style={{
              display: 'flex',
              flexDirection: 'column',
              gap: '6px',
              background: 'var(--adm-bg-input)',
              border: '1px solid var(--adm-border)',
              borderRadius: '10px',
              padding: '8px 10px',
            }}>
              <div style={{ fontSize: '0.66rem', fontWeight: 800, color: 'var(--adm-text-muted)', textTransform: 'uppercase', letterSpacing: '0.04em' }}>
                Dia Inteiro ({dayTasks.filter(t => !t.dueTime || !t.dueTime.trim()).length})
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
                {dayTasks.filter(t => !t.dueTime || !t.dueTime.trim()).map(task => {
                  const typeConf = getTaskTypeConfig(task);
                  const linkedLead = task.leadId ? leads.find(l => l.id === task.leadId) : null;
                  const leadName = task.leadName || linkedLead?.name;

                  return (
                    <div
                      key={`allday_${task.id}`}
                      onClick={() => handleTaskClick(task)}
                      style={{
                        background: typeConf.bg,
                        border: `1px solid ${typeConf.border}`,
                        borderRadius: '6px',
                        padding: '5px 8px',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        gap: '8px',
                        cursor: 'pointer',
                      }}
                    >
                      <div style={{ display: 'flex', alignItems: 'center', gap: '6px', minWidth: 0, flex: 1 }}>
                        {typeConf.icon}
                        <span style={{ fontSize: '0.76rem', fontWeight: 700, color: 'var(--adm-text-title)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                          {task.title}
                        </span>
                        {leadName && (
                          <span style={{ fontSize: '0.72rem', color: typeConf.color, fontWeight: 700, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                            • {leadName}
                          </span>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* Grade do dia inteiro (00:00 a 23:59); a hora atual abre no topo */}
          <div ref={agendaScrollRef} onWheel={onAgendaWheel} className="f5-thin-scroll" style={{
            position: 'relative',
            display: 'flex',
            flexDirection: 'column',
            gap: '8px',
            flex: 1,
            minHeight: 0,
            overflowY: 'auto',
            paddingRight: '4px',
          }}>
            {slotDefs.map(({ hour, nextDay }) => {
              // Find appointments starting near this hour
              const hourPrefix = hour.split(':')[0];
              const matchedApps = (nextDay ? nextDayAppointments : dayAppointments).filter(a => (a.time || '').startsWith(hourPrefix));
              const matchedTasks = (nextDay ? nextDayTasks : dayTasks).filter(t => (t.dueTime || '').startsWith(hourPrefix));

              const totalItems = matchedApps.length + matchedTasks.length;
              const hasItems = totalItems > 0;
              const slotHour = parseInt(hourPrefix, 10);
              const isCurrentHourSlot = !nextDay && selectedCalendarDate === todayStr && currentTime.getHours() === slotHour;
              const currentMinute = currentTime.getMinutes();

              return (
                <React.Fragment key={`${nextDay ? 'n' : 'd'}-${hour}`}>
                {nextDay && hour === '00:00' && (
                  <div style={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: '0.66rem', fontWeight: 800, textTransform: 'uppercase', letterSpacing: '0.06em', color: 'var(--adm-accent)', padding: '6px 0 2px' }}>
                    <span>Amanhã</span>
                    <span style={{ flex: 1, height: 1, background: 'var(--adm-accent)', opacity: 0.35 }} />
                  </div>
                )}
                <div
                  data-hour={nextDay ? undefined : hour}
                  ref={isCurrentHourSlot ? currentHourRef : undefined}
                  style={{
                    position: 'relative',
                    display: 'flex',
                    alignItems: 'flex-start',
                    gap: '12px',
                    minHeight: hasItems ? 'auto' : '38px',
                    borderTop: '1px dashed var(--adm-border)',
                    paddingTop: '6px',
                    paddingBottom: '6px',
                  }}
                >
                  {/* Live Moving Current Time Indicator Line (Clean Executive) */}
                  {isCurrentHourSlot && (
                    <div style={{
                      position: 'absolute',
                      top: `${Math.min(90, Math.max(10, (currentMinute / 60) * 100))}%`,
                      left: 0,
                      right: 0,
                      display: 'flex',
                      alignItems: 'center',
                      zIndex: 20,
                      pointerEvents: 'none',
                    }}>
                      {/* Live Badge */}
                      <div style={{
                        background: 'var(--adm-accent)',
                        color: '#FFFFFF',
                        fontSize: '0.64rem',
                        fontWeight: 700,
                        padding: '2px 7px',
                        borderRadius: '6px',
                        display: 'flex',
                        alignItems: 'center',
                        gap: '5px',
                        flexShrink: 0,
                        marginLeft: '32px',
                      }}>
                        <span style={{
                          width: '5px',
                          height: '5px',
                          borderRadius: '50%',
                          background: '#FFFFFF',
                          display: 'inline-block',
                        }} />
                        <span>{String(slotHour).padStart(2, '0')}:{String(currentMinute).padStart(2, '0')}</span>
                      </div>

                      {/* Horizontal Moving Line across the timeline */}
                      <div style={{
                        flex: 1,
                        height: '1.5px',
                        background: 'var(--adm-accent)',
                        opacity: 0.6,
                      }} />
                    </div>
                  )}

                  {/* Hour Label */}
                  <div style={{
                    width: '42px',
                    fontSize: '0.72rem',
                    fontWeight: 700,
                    color: isCurrentHourSlot ? 'var(--adm-accent)' : 'var(--adm-text-muted)',
                    flexShrink: 0,
                    paddingTop: '2px',
                    transition: 'color 0.15s ease',
                  }}>
                    {hour}
                  </div>

                  {/* Slot Events Container - Se houver múltiplas tarefas no mesmo horário, distribuídas horizontalmente lado a lado */}
                  <div style={{
                    flex: 1,
                    display: totalItems > 1 ? 'grid' : 'flex',
                    gridTemplateColumns: totalItems > 1 ? `repeat(${totalItems}, minmax(0, 1fr))` : undefined,
                    flexDirection: totalItems <= 1 ? 'column' : undefined,
                    gap: '6px',
                    minWidth: 0,
                  }}>
                    {/* Render Debutante Appointments (Degustações, Reuniões) */}
                    {matchedApps.map((app, idx) => (
                      <div
                        key={`app_${idx}`}
                        style={{
                          background: 'linear-gradient(135deg, rgba(212, 175, 55, 0.15) 0%, rgba(212, 175, 55, 0.05) 100%)',
                          border: '1px solid var(--adm-accent)',
                          borderRadius: '8px',
                          padding: '6px 10px',
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'space-between',
                          gap: '6px',
                          minWidth: 0,
                          animation: 'fadeIn 0.15s ease-out',
                        }}
                      >
                        <div style={{ minWidth: 0, flex: 1 }}>
                          <div style={{ display: 'flex', alignItems: 'center', gap: '5px', marginBottom: '2px' }}>
                            <span style={{
                              background: 'var(--adm-accent)',
                              color: '#000',
                              fontSize: '0.60rem',
                              fontWeight: 800,
                              padding: '1px 4px',
                              borderRadius: '4px',
                              flexShrink: 0,
                            }}>
                              {app.time || hour}
                            </span>
                            <span style={{ fontSize: '0.76rem', fontWeight: 800, color: 'var(--adm-text-title)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                              {app.title}
                            </span>
                            {app.debutanteName && (
                              <span style={{ fontSize: '0.70rem', color: 'var(--adm-accent)', fontWeight: 700, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                                • {app.debutanteName}
                              </span>
                            )}
                          </div>
                        </div>

                        <button
                          type="button"
                          onClick={() => onNavigateTab('appointments')}
                          style={{
                            background: 'transparent',
                            border: 'none',
                            color: 'var(--adm-accent)',
                            cursor: 'pointer',
                            padding: '2px',
                            flexShrink: 0,
                          }}
                          title="Ver na lista de compromissos"
                        >
                          <ArrowRight size={13} />
                        </button>
                      </div>
                    ))}

                    {/* Render Day Tasks with fixed time (Cores temáticas + Título Branco + Lead ao lado) */}
                    {matchedTasks.map(task => {
                      const typeConf = getTaskTypeConfig(task);
                      const linkedLead = task.leadId ? leads.find(l => l.id === task.leadId) : null;
                      const leadName = task.leadName || linkedLead?.name;

                      return (
                        <div
                          key={`task_${task.id}`}
                          className="admin-timeline-task-card"
                          onClick={() => handleTaskClick(task)}
                          style={{
                            background: typeConf.bg,
                            border: `1px solid ${typeConf.border}`,
                            borderRadius: '8px',
                            padding: '6px 10px',
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'space-between',
                            gap: '6px',
                            cursor: 'pointer',
                            minWidth: 0,
                            transition: 'background-color 0.15s ease, border-color 0.15s ease, color 0.15s ease, box-shadow 0.15s ease, opacity 0.15s ease, transform 0.15s ease',
                          }}
                        >
                          <div style={{ display: 'flex', alignItems: 'center', gap: '5px', minWidth: 0, flex: 1 }}>
                            <span style={{
                              background: typeConf.color,
                              color: '#FFFFFF',
                              fontSize: '0.60rem',
                              fontWeight: 800,
                              padding: '1px 5px',
                              borderRadius: '4px',
                              flexShrink: 0,
                            }}>
                              {task.dueTime}
                            </span>
                            <span style={{ fontSize: '0.76rem', fontWeight: 700, color: 'var(--adm-text-title)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                              {task.title}
                            </span>
                            {leadName && (
                              <span style={{ fontSize: '0.70rem', color: typeConf.color, fontWeight: 700, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                                • {leadName}
                              </span>
                            )}
                          </div>

                          {task.leadId && (
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                onOpenLead(task.leadId!);
                              }}
                              style={{
                                background: 'transparent',
                                border: 'none',
                                color: typeConf.color,
                                cursor: 'pointer',
                                padding: '2px',
                                flexShrink: 0,
                              }}
                              title="Abrir Lead no CRM"
                            >
                              <ExternalLink size={12} />
                            </button>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>
                </React.Fragment>
              );
            })}
            {selectedCalendarDate === todayStr && agendaTailSpace > 60 && <div aria-hidden style={{ flexShrink: 0, height: agendaTailSpace - 60 }} />}
            <div style={{ flexShrink: 0, display: 'flex', alignItems: 'center', gap: 8, padding: '6px 0 10px', fontSize: '0.66rem', fontWeight: 800, textTransform: 'uppercase', letterSpacing: '0.06em', color: 'var(--adm-text-muted)' }}>
              <span style={{ flex: 1, height: 1, background: 'var(--adm-border)' }} />
              <span>Continue rolando para o próximo dia</span>
              <span style={{ flex: 1, height: 1, background: 'var(--adm-border)' }} />
            </div>
          </div>
        </div>
        )}
      </div>

      {/* ── BLOCOS DO SETOR (conforme o preset do menu e o acesso da pessoa) ── */}
      {homeWidgets.some(w => ['network', 'parties', 'team', 'commercial', 'post_sale', 'finance', 'tastings_week', 'contracts_pending'].includes(w)) && (
        <div className="admin-home-widgets" style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: 24, alignItems: 'stretch' }}>
          <style>{'@media (max-width: 1100px){.admin-home-widgets{grid-template-columns:1fr!important}}'}</style>
          {homeWidgets.map(w => {
            if (w === 'network') return <div key={w} style={{ gridColumn: '1 / -1' }}><HomeNetworkSummary venueIds={homeVenueIds} finance={homeFinanceData} showFinance={HOME_FINANCE_READY && homeAccess.finance} /></div>;
            if (w === 'parties') return <HomeParties key={w} venueIds={homeVenueIds} onNavigateTab={onNavigateTab} />;
            if (w === 'team') return <HomeTeamNow key={w} venueIds={homeVenueIds} masterId={scopedMasterIdHome} onNavigateTab={onNavigateTab} />;
            if (w === 'commercial') return <HomeCommercialToday key={w} venueIds={homeVenueIds} onOpenLead={onOpenLead} onNavigateTab={onNavigateTab} />;
            if (w === 'tastings_week') return <div key={w} style={homeWidgets.length === 1 ? { gridColumn: '1 / -1', minWidth: 0 } : { minWidth: 0 }}><HomeTastingsWeek venueIds={homeVenueIds} userId={effectiveUser?.id} seeAll={isHomeManager} onOpenLead={onOpenLead} onNavigateTab={onNavigateTab} /></div>;
            if (w === 'contracts_pending') return <HomeContractsPending key={w} masterId={scopedMasterIdHome} venueIds={homeVenueIds} userId={effectiveUser?.id} seeAll={isHomeManager} onNavigateTab={onNavigateTab} />;
            if (w === 'post_sale') return <HomePostSaleToday key={w} venueIds={homeVenueIds} onNavigateTab={onNavigateTab} />;
            if (w === 'finance') return HOME_FINANCE_READY ? <HomeFinance key={w} data={homeFinanceData} loading={homeFinanceLoading} onNavigateTab={onNavigateTab} /> : <HomeFinanceSoon key={w} />;
            return null;
          })}
        </div>
      )}

      {isCustomizingHome && (
        <HomeCustomizeModal kind={home.kind} layout={home.layout} available={home.available} mainOptions={home.mainOptions}
          onSave={home.save} onReset={home.reset} onClose={() => setIsCustomizingHome(false)} />
      )}

      {/* ── PROJETOS (OpenTask): tarefas do usuário nos projetos das unidades com o módulo ativo ── */}
      {canSeeProjectsRaw && homeWidgets.includes('projects') && !projectsOnlyHome && (
        <>
          <div className="admin-home-section-title"><span>Projetos</span></div>
          <div style={{ height: 'max(480px, calc(100vh - 260px))', display: 'flex', flexDirection: 'column' }}>
            <AdminHomeProjectTasks
              tasks={projectTasks}
              loading={projectTasksLoading}
              todayStr={todayStr}
              venueName={projectVenueName}
              showVenue={projectVenueIds.length > 1}
              onOpenTask={id => (onOpenProjectTask ? onOpenProjectTask(id) : onNavigateTab('opentask'))}
              onOpenModule={() => onNavigateTab('opentask')}
              readOnly={effectiveUser?.id !== currentUser?.id}
              onChanged={() => void reloadProjectTasks()}
            />
          </div>
        </>
      )}

      {/* ── CAIXAS DE ENTRADA POR SETOR (comercial, pós-venda, financeiro) ── */}
      {homeWidgets.includes('inboxes') && (showCommercialInbox || showPostSaleInbox || showFinanceSection) && (
        <div className="admin-home-inboxes" style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: '24px', alignItems: 'start' }}>
          {([
            showCommercialInbox ? { id: 'comercial', title: 'Comercial', subtitle: 'Caixa de entrada comercial', list: commercialInbox, empty: 'Nenhuma conversa comercial atribuída a você.' } : null,
            showPostSaleInbox ? { id: 'pos_venda', title: 'Pós-venda', subtitle: 'Caixa de entrada do pós-venda', list: postSaleInbox, empty: 'Nenhum cliente de pós-venda com conversa atribuída a você.' } : null,
          ].filter(Boolean) as Array<{ id: string; title: string; subtitle: string; list: any[]; empty: string }>).map(box => {
            const limit = inboxLimits[box.id] || MY_LEADS_PAGE;
            const waitingCount = box.list.filter(l => (myLeadsWaiting.get(l.id) || 0) > 0).length;
            const unreadCount = box.list.filter(l => (l.unreadCount || 0) > 0).length;
            const uStats = inboxUserStats(box.list);
            return (
              <div key={box.id} style={{ display: 'flex', flexDirection: 'column', gap: '10px', minWidth: 0 }}>
                <div className="admin-home-section-title"><span>{box.title}</span></div>
                <div style={{ background: 'var(--adm-bg-card)', border: '1px solid var(--adm-border)', borderRadius: '18px', overflow: 'hidden', boxShadow: '0 1px 3px rgba(0, 0, 0, 0.04)' }}>
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '10px', padding: '14px 16px', borderBottom: '1px solid var(--adm-border)' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '8px', minWidth: 0 }}>
                      <div style={{ width: 28, height: 28, borderRadius: '8px', background: 'var(--adm-accent-bg)', color: 'var(--adm-accent)', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
                        <MessageSquare size={15} />
                      </div>
                      <span style={{ fontSize: '0.92rem', fontWeight: 800, color: 'var(--adm-text-title)', whiteSpace: 'nowrap' }}>{box.subtitle}</span>
                    </div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexShrink: 0 }}>
                      <span title="Conversas atribuídas a você" style={{ fontSize: '0.68rem', fontWeight: 800, padding: '2px 8px', borderRadius: 999, background: 'var(--adm-bg-input)', color: 'var(--adm-text-muted)', whiteSpace: 'nowrap' }}>{box.list.length} conversas</span>
                      {waitingCount > 0 && <span title="Aguardando sua resposta" style={{ fontSize: '0.68rem', fontWeight: 800, padding: '2px 8px', borderRadius: 999, background: 'rgba(245,158,11,0.14)', color: '#D97706', whiteSpace: 'nowrap' }}>{waitingCount} aguardando</span>}
                      {unreadCount > 0 && <span title="Com mensagem nova" style={{ fontSize: '0.68rem', fontWeight: 800, padding: '2px 8px', borderRadius: 999, background: 'var(--adm-accent-bg)', color: 'var(--adm-accent)', whiteSpace: 'nowrap' }}>{unreadCount} novas</span>}
                    </div>
                  </div>

                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', borderBottom: '1px solid var(--adm-border)' }}>
                    {[
                      { label: 'Enviadas por você hoje', value: String(uStats.sentToday) },
                      { label: 'Seu tempo médio de resposta', value: uStats.samples ? formatWait(uStats.avgResponse) : '—', hint: uStats.samples ? `Base: ${uStats.samples} respostas nas últimas 30 conversas` : 'Sem respostas suas nas últimas 30 conversas' },
                      { label: 'Aguardando resposta', value: String(waitingCount) },
                    ].map((k, ki) => (
                      <div key={k.label} title={(k as any).hint || k.label} style={{ padding: '10px 14px', borderLeft: ki === 0 ? 'none' : '1px solid var(--adm-border)', minWidth: 0 }}>
                        <div style={{ fontSize: '0.64rem', fontWeight: 700, color: 'var(--adm-text-muted)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{k.label}</div>
                        <div style={{ fontSize: '1.05rem', fontWeight: 800, color: 'var(--adm-text-title)', whiteSpace: 'nowrap' }}>{k.value}</div>
                      </div>
                    ))}
                  </div>

                  {box.list.length === 0 ? (
                    <div style={{ padding: '28px 16px', textAlign: 'center', fontSize: '0.8rem', color: 'var(--adm-text-muted)' }}>{box.empty}</div>
                  ) : (
                    <div>
                      {box.list.slice(0, limit).map((lead, i) => {
                        const unread = lead.unreadCount || 0;
                        const incoming = lead.lastMessageDirection === 'incoming';
                        const wait = myLeadsWaiting.get(lead.id) || 0;
                        const waitColor = wait <= 0 ? '' : wait <= 15 * 60000 ? '#10B981' : wait <= 3600000 ? '#84CC16' : wait <= 4 * 3600000 ? '#F59E0B' : wait <= 86400000 ? '#F97316' : '#EF4444';
                        const funnel = funnels.find(f => f.id === lead.funnelId);
                        const funnelColor = (funnel as any)?.badgeColor || '#6366F1';
                        return (
                          <button
                            key={lead.id}
                            type="button"
                            onClick={() => openLeadHere(box.list, i)}
                            className="f5-row-hover"
                            style={{
                              display: 'flex', alignItems: 'flex-start', gap: '10px', width: '100%', textAlign: 'left', padding: '11px 16px',
                              border: 'none', borderTop: i === 0 ? 'none' : '1px solid var(--adm-border)',
                              background: unread > 0 ? 'var(--adm-accent-bg)' : 'transparent', cursor: 'pointer', fontFamily: 'inherit', boxSizing: 'border-box',
                            }}
                          >
                            <SafeAvatar src={lead.avatarUrl} name={lead.name} size={38} />
                            <div style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', gap: '4px' }}>
                              <div style={{ display: 'flex', alignItems: 'center', gap: '6px', minWidth: 0 }}>
                                <span style={{ flex: 1, minWidth: 0, fontSize: '0.84rem', fontWeight: 800, color: 'var(--adm-text-title)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }} title={lead.name}>{lead.name}</span>
                                {wait > 0 && (
                                  <span title="Aguardando resposta" style={{ fontSize: '0.64rem', fontWeight: 800, padding: '1px 7px', borderRadius: 999, background: `${waitColor}1F`, color: waitColor, whiteSpace: 'nowrap', flexShrink: 0 }}>{formatWait(wait)}</span>
                                )}
                                <span style={{ fontSize: '0.66rem', color: unread > 0 ? 'var(--adm-accent)' : 'var(--adm-text-muted)', fontWeight: 700, whiteSpace: 'nowrap', flexShrink: 0 }}>{timeSince(lead.lastMessageAt || lead.lastInteractionAt)}</span>
                              </div>
                              <div style={{ display: 'flex', alignItems: 'center', gap: '6px', minWidth: 0 }}>
                                <span style={{ flex: 1, minWidth: 0, fontSize: '0.76rem', color: unread > 0 ? 'var(--adm-text-title)' : 'var(--adm-text-muted)', fontWeight: unread > 0 ? 700 : 500, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }} title={lead.lastMessageText || ''}>
                                  {lead.lastMessageText ? `${incoming ? '' : 'Você: '}${lead.lastMessageText}` : 'Sem mensagens ainda'}
                                </span>
                                {unread > 0 && (
                                  <span style={{ minWidth: 18, height: 18, padding: '0 5px', borderRadius: 999, background: 'var(--adm-accent)', color: '#FFFFFF', fontSize: '0.64rem', fontWeight: 800, display: 'inline-flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0, boxSizing: 'border-box' }}>{unread > 99 ? '99+' : unread}</span>
                                )}
                              </div>
                              <div style={{ display: 'flex', alignItems: 'center', gap: '5px', minWidth: 0, overflow: 'hidden' }}>
                                {funnel?.name && (
                                  <span title={`Funil: ${funnel.name}`} style={{ fontSize: '0.62rem', fontWeight: 800, padding: '1px 7px', borderRadius: 4, background: `${funnelColor}18`, color: funnelColor, border: `1px solid ${funnelColor}45`, whiteSpace: 'nowrap', flexShrink: 0, maxWidth: 140, overflow: 'hidden', textOverflow: 'ellipsis' }}>{funnel.name}</span>
                                )}
                                <VenueChip venueId={lead.venueId} />
                              </div>
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  )}

                  {box.list.length > limit && (
                    <button
                      type="button"
                      onClick={() => setInboxLimits(prev => ({ ...prev, [box.id]: limit + MY_LEADS_PAGE }))}
                      style={{ width: '100%', padding: '10px', border: 'none', borderTop: '1px solid var(--adm-border)', background: 'transparent', color: 'var(--adm-accent)', fontSize: '0.78rem', fontWeight: 800, cursor: 'pointer', fontFamily: 'inherit' }}
                    >
                      Carregar mais {Math.min(MY_LEADS_PAGE, box.list.length - limit)} de {box.list.length - limit}
                    </button>
                  )}
                </div>
              </div>
            );
          })}

          {showFinanceSection && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '10px', minWidth: 0 }}>
              <div className="admin-home-section-title"><span>Financeiro</span></div>
              <div style={{ background: 'var(--adm-bg-card)', border: '1px dashed var(--adm-border)', borderRadius: '18px', padding: '28px 16px', textAlign: 'center', fontSize: '0.8rem', color: 'var(--adm-text-muted)' }}>
                Resumo do financeiro (recebimentos do dia, inadimplência e pendências) em desenvolvimento.
              </div>
            </div>
          )}
        </div>
      )}

      </>)}

      {leadWorkspace && (
        <LeadWorkspaceModal
          items={leadWorkspace.items}
          startIndex={leadWorkspace.index}
          onClose={() => setLeadWorkspace(null)}
        />
      )}

      {workspace && (
        <LeadWorkspaceModal
          items={workspace.items}
          startIndex={workspace.index}
          onClose={() => setWorkspace(null)}
          requireFeedback
          onComplete={(item, feedback) => { const t = tasks.find(x => x.id === item.key); if (t && t.status !== 'completed') completeTaskWithFeedback(t.id, feedback || ''); }}
        />
      )}

      {/* ── MODAL: NOTION-STYLE TASK (CREATE & EDIT) ── */}
      <AdminTaskDetailModal
        isOpen={isTaskDetailModalOpen}
        onClose={() => {
          setIsTaskDetailModalOpen(false);
          setSelectedTaskForDetail(null);
        }}
        task={selectedTaskForDetail}
        onOpenLead={onOpenLead}
        isHomeContext={true}
      />

      {/* ── MODAL: CONFIRM TASK DELETION ── */}
      <AdminConfirmModal
        isOpen={!!taskToDelete}
        onClose={() => setTaskToDelete(null)}
        onConfirm={() => {
          if (taskToDelete) {
            deleteTask(taskToDelete.id);
            setTaskToDelete(null);
          }
        }}
        title="Excluir Tarefa"
        itemName={taskToDelete?.title || taskToDelete?.description}
        message={taskToDelete ? `Tem certeza que deseja apagar a tarefa "${taskToDelete.title || taskToDelete.description}"? Esta ação não poderá ser desfeita.` : undefined}
      />

      <style>{`
        .admin-home-section-title {
          display: flex;
          align-items: center;
          gap: 10px;
          font-size: 0.7rem;
          font-weight: 800;
          letter-spacing: 0.08em;
          text-transform: uppercase;
          color: var(--adm-text-muted);
          margin: 2px 0 -8px;
        }
        .admin-home-section-title::after {
          content: '';
          flex: 1;
          height: 1px;
          background: var(--adm-border);
        }
        .admin-task-card {
          transition: transform 0.18s cubic-bezier(0.16, 1, 0.3, 1), border-color 0.18s ease, box-shadow 0.18s ease !important;
          will-change: transform;
        }
        .admin-task-card:hover {
          transform: translateY(-2px);
          border-color: var(--adm-accent) !important;
          box-shadow: 0 4px 14px rgba(0, 0, 0, 0.12);
        }
        .admin-timeline-task-card {
          transition: transform 0.18s cubic-bezier(0.16, 1, 0.3, 1), border-color 0.18s ease !important;
        }
        .admin-timeline-task-card:hover {
          transform: translateY(-1px);
          border-color: var(--adm-accent) !important;
        }

        @media (max-width: 900px) {
          .admin-home-header {
            flex-direction: column !important;
            align-items: center !important;
            text-align: center !important;
            gap: 16px !important;
            padding: 20px 16px !important;
          }
          .admin-home-greeting {
            flex-direction: column !important;
            align-items: center !important;
            text-align: center !important;
            gap: 10px !important;
          }
          .admin-home-stats-actions {
            justify-content: center !important;
            width: 100% !important;
          }
          .admin-home-desktop-new-task {
            display: none !important;
          }
          .admin-home-inboxes {
            grid-template-columns: 1fr !important;
          }
          .admin-home-grid {
            grid-template-columns: 1fr !important;
            gap: 16px !important;
            height: auto !important;
          }
        }
      `}</style>
    </div>
  );
};
