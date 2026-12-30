import { useUnitScope } from '../../hooks/useUnitScope';
import { scheduledByNameOf } from '../../utils/leadUtils';
import { SmartVenueLogo } from '../common/SmartVenueLogo';
import { Select } from '../ui';
import { isUserDirector, collaboratorsOfVenues, canManageCommercial } from '../../utils/accessPermissions';
import React, { useDeferredValue, useState, useEffect, useMemo, useCallback, useRef } from 'react';
import { 
  Plus, Search, Filter, List, Calendar as CalendarIcon, Utensils,
  X, MessageSquare, Users, CheckSquare, Sliders, CalendarDays, Clock, LayoutGrid,
  Building2, UtensilsCrossed, ChevronRight, Check, ShieldAlert
} from 'lucide-react';
import { useAdminState } from '../../context/AdminStateContext';
import { taskService } from '../../services/taskService';
import { AdminTaskDetailModal } from './AdminTaskDetailModal';
import { AdminTaskCompletionModal } from './AdminTaskCompletionModal';
import { AdminAgendaAvailabilityModal } from './AdminAgendaAvailabilityModal';
import { AdminScheduleCommitmentModal } from './AdminScheduleCommitmentModal';
import { AdminAppointmentReceiptModal } from './AdminAppointmentReceiptModal';
import type { AppointmentReceiptData } from './AdminAppointmentReceiptModal';
import { AdminTasksKanbanView } from './tasks/AdminTasksKanbanView';
import { AdminTasksTableView } from './tasks/AdminTasksTableView';
import { AdminVisitsTastingsView } from './tasks/AdminVisitsTastingsView';
import { AdminCalendarDayView } from './tasks/AdminCalendarDayView';
import { AdminCalendarWeekView } from './tasks/AdminCalendarWeekView';
import { AdminCalendarMonthView } from './tasks/AdminCalendarMonthView';
import { buildVenueAccentMap } from '../../utils/venueColors';
import { openClientFromTask } from '../../utils/taskSector';
import { useIsMobile } from '../../hooks/useIsMobile';
import { toLocalDateStr } from '../../utils/dateUtils';
import { TasksMobileView } from './tasks/TasksMobileView';
import type { AdminTask, TaskDatabase, CommercialCommitmentType } from '../../types/admin';
import { isServices } from '../../utils/segment';

export type TaskWorkspaceContext = 'all' | 'followup' | 'visits_tastings' | 'appointments';

interface AdminTasksWorkspaceViewProps {
  onOpenLead: (leadId: string) => void;
  workspaceContext?: TaskWorkspaceContext;
  onNavigateTab?: (tab: string) => void;
}

export type TaskWorkspaceViewMode = 'kanban' | 'table' | 'day' | 'week' | 'month';

export const AdminTasksWorkspaceView: React.FC<AdminTasksWorkspaceViewProps> = ({
  onOpenLead,
  workspaceContext = 'all',
  onNavigateTab,
}) => {
  const {
    currentUser,
    venues,
    activeVenueId,
    setActiveVenueId, 
    tasks: contextTasks, 
    collaborators, 
    leads,
    toggleTaskStatus,
    completeTaskWithFeedback,
    updateTask,
    clients,
    appointments,
  } = useAdminState();
  const { unitId } = useUnitScope();

  // Cor da casa em tudo que aparece nos calendarios (tarefa, compromisso, agendamento)
  const venueAccent = useMemo(() => buildVenueAccentMap(venues), [venues]);
  const taskAccent = useCallback((t: AdminTask) => (t.venueId ? venueAccent.get(t.venueId) || null : null), [venueAccent]);

  // Active View Mode: 'table' como padrão para Visitas & Degustações; 'kanban' para os demais
  
  const allowedVenues = useMemo(() => {
    if (currentUser?.role === 'master') return venues || [];
    const targetVenueIds = currentUser?.venueIds;
    if (!targetVenueIds || targetVenueIds.length === 0) {
      const singleVenueId = (currentUser as any)?.venueId;
      if (singleVenueId && singleVenueId !== 'all') {
        return (venues || []).filter(v => v.id === singleVenueId);
      }
      return venues || [];
    }
    return (venues || []).filter(v => targetVenueIds.includes(v.id));
  }, [venues, currentUser]);

  const [viewMode, setViewMode] = useState<TaskWorkspaceViewMode>(() => 
    workspaceContext === 'visits_tastings' ? 'table' : 'kanban'
  );

  useEffect(() => {
    if (workspaceContext === 'visits_tastings') {
      setViewMode('table');
    } else {
      setViewMode('kanban');
    }
  }, [workspaceContext]);

  // Date Navigation State for Day, Week, Month
  const [currentDate, setCurrentDate] = useState<Date>(() => new Date());

  // Databases & Selection
  const [databases, setDatabases] = useState<TaskDatabase[]>([]);
  const [selectedDatabaseId, setSelectedDatabaseId] = useState<string>('all');

  // Specific Sub-filter for Visitas & Degustações
  const [visitsSubFilter, setVisitsSubFilter] = useState<'all' | 'visit' | 'tasting'>('all');

  // Search & Filters
  const [searchTerm, setSearchTerm] = useState('');
  const [isFilterDropdownOpen, setIsFilterDropdownOpen] = useState(false);
  const [assigneeFilter, setAssigneeFilter] = useState<string>('all');
  const [typeFilter, setTypeFilter] = useState<string>('all');
  const [statusFilter, setStatusFilter] = useState<string>('all');
  const [priorityFilter, setPriorityFilter] = useState<string>('all');
  const [sectorFilter, setSectorFilter] = useState<'all' | 'comercial' | 'pos_venda' | 'gerencia' | 'financeiro'>('all');
  const [venueFilter, setVenueFilter] = useState<string>('all');

  const getTaskSector = useCallback((task: AdminTask): 'comercial' | 'pos_venda' | 'gerencia' | 'financeiro' => {
    const directSector = (task as any).sector;
    if (directSector && ['comercial', 'pos_venda', 'gerencia', 'financeiro'].includes(directSector)) {
      return directSector as any;
    }
    if (task.customProperties?.sector && ['comercial', 'pos_venda', 'gerencia', 'financeiro'].includes(task.customProperties.sector)) {
      return task.customProperties.sector as any;
    }
    if (task.databaseId === 'db_followup') return 'comercial';
    if (task.databaseId === 'db_visits_tastings') return 'comercial';
    if (task.databaseId === 'db_appointments' || Boolean(task.debutanteId)) return 'pos_venda';

    const str = `${task.customType || ''} ${task.type || ''} ${task.title || ''}`.toLowerCase();
    if (str.includes('follow') || str.includes('visita') || str.includes('lead') || str.includes('proposta') || str.includes('closer') || str.includes('sdr')) {
      return 'comercial';
    }
    if (str.includes('pos_venda') || str.includes('pós-venda') || str.includes('aniversariante') || str.includes('debutante') || str.includes('sucesso') || str.includes('cliente')) {
      return 'pos_venda';
    }
    if (str.includes('financeiro') || str.includes('pagamento') || str.includes('cobrança') || str.includes('faturamento')) {
      return 'financeiro';
    }
    if (str.includes('gerencia') || str.includes('gerência') || str.includes('meta') || str.includes('alinhamento')) {
      return 'gerencia';
    }

    if (task.assignedToIds && task.assignedToIds.length > 0) {
      const assignedCollab = collaborators.find(c => task.assignedToIds?.includes(c.id));
      if (assignedCollab?.sectors && assignedCollab.sectors.length > 0) {
        const first = assignedCollab.sectors[0];
        if (['comercial', 'pos_venda', 'gerencia', 'financeiro'].includes(first)) return first as any;
      }
      if (assignedCollab?.role) {
        if (['comercial', 'sdr', 'closer', 'crm'].includes(assignedCollab.role)) return 'comercial';
        if (['pos_venda'].includes(assignedCollab.role)) return 'pos_venda';
        if (['financeiro'].includes(assignedCollab.role)) return 'financeiro';
      }
    }

    return 'gerencia';
  }, [collaborators]);

  // Bloco de Notas Inteligente Modal State
  const [isTaskModalOpen, setIsTaskModalOpen] = useState(false);
  const [isTaskTypeSelectorOpen, setIsTaskTypeSelectorOpen] = useState(false);
  const [modalWorkspaceContext, setModalWorkspaceContext] = useState<TaskWorkspaceContext>(workspaceContext);
  const [modalDatabaseId, setModalDatabaseId] = useState<string | undefined>(undefined);
  const [selectedTask, setSelectedTask] = useState<AdminTask | null>(null);
  const [selectedReceipt, setSelectedReceipt] = useState<AppointmentReceiptData | null>(null);
  const [prefilledDueDate, setPrefilledDueDate] = useState<string | undefined>(undefined);
  const [prefilledDueTime, setPrefilledDueTime] = useState<string | undefined>(undefined);
  const [prefilledCustomType, setPrefilledCustomType] = useState<string | undefined>(undefined);
  const [completingTask, setCompletingTask] = useState<AdminTask | null>(null);
  const [quickClosingTask, setQuickClosingTask] = useState<AdminTask | null>(null);
  const [isAgendaModalOpen, setIsAgendaModalOpen] = useState(false);
  const [isAgendaTypeSelectorOpen, setIsAgendaTypeSelectorOpen] = useState(false);
  const [agendaSelectedType, setAgendaSelectedType] = useState<CommercialCommitmentType>('visit');

  // Modal Especial de Agendamento Oficial (Substitui o Bloco de Notas em Visitas & Degustações)
  const [isCommitmentModalOpen, setIsCommitmentModalOpen] = useState(false);
  const [commitmentModalType, setCommitmentModalType] = useState<CommercialCommitmentType>('visit');
  const [commitmentPresetDate, setCommitmentPresetDate] = useState<string | undefined>(undefined);

  // Toast de Permissão de Tarefa (Regra de Bloqueio para colaboradores comuns)
  const [permissionToast, setPermissionToast] = useState<string | null>(null);

  const canUserInteractWithTask = useCallback((task: AdminTask): boolean => {
    const effectiveRole = currentUser?.role || 'master';
    if (isUserDirector(currentUser) || effectiveRole === 'master' || effectiveRole === 'admin' || (currentUser as any)?.isDev) {
      return true;
    }
    const currentUserId = currentUser?.id;
    if (!currentUserId) return true;

    const isAssigned = (task.assignedToIds || []).includes(currentUserId) || (task as any).assignedTo === currentUserId;
    const isCreator = task.createdById === currentUserId;
    return Boolean(isAssigned || isCreator);
  }, [currentUser]);

  const showPermissionWarning = useCallback(() => {
    setPermissionToast('Você não consegue interagir com esta tarefa pois ela não é sua.');
  }, []);

  useEffect(() => {
    if (permissionToast) {
      const timer = setTimeout(() => setPermissionToast(null), 3500);
      return () => clearTimeout(timer);
    }
  }, [permissionToast]);

  const handleTableToggleStatus = useCallback((taskId: string) => {
    const task = contextTasks.find(t => t.id === taskId);
    if (!task) return;
    if (!canUserInteractWithTask(task)) {
      showPermissionWarning();
      return;
    }
    if (task.status !== 'completed') {
      setCompletingTask(task);
    } else {
      toggleTaskStatus(taskId);
    }
  }, [contextTasks, toggleTaskStatus, canUserInteractWithTask, showPermissionWarning]);

  const handleQuickClose = useCallback((taskId: string) => {
    const task = contextTasks.find(t => t.id === taskId);
    if (!task || task.status === 'completed') return;
    if (!canUserInteractWithTask(task)) {
      showPermissionWarning();
      return;
    }
    setQuickClosingTask(task);
  }, [contextTasks, canUserInteractWithTask, showPermissionWarning]);

  const handleReassignTask = useCallback((taskId: string, newCollaboratorId: string) => {
    const task = contextTasks.find(t => t.id === taskId);
    if (!task) return;
    if (!canUserInteractWithTask(task)) {
      showPermissionWarning();
      return;
    }
    updateTask(taskId, { assignedToIds: [newCollaboratorId] });
  }, [contextTasks, updateTask, canUserInteractWithTask, showPermissionWarning]);

  // Refs for outside click
  const filterDropdownRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (filterDropdownRef.current && !filterDropdownRef.current.contains(e.target as Node)) {
        setIsFilterDropdownOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  // Load databases
  const loadDatabases = useCallback(async () => {
    try {
      const dbs = await taskService.getDatabases(activeVenueId || undefined);
      setDatabases(dbs);
    } catch (err) {
      console.error('Erro ao carregar bancos de tarefas:', err);
    }
  }, [activeVenueId]);

  useEffect(() => {
    loadDatabases();
  }, [loadDatabases]);

  const todayStr = useMemo(() => new Date().toISOString().split('T')[0], []);
  // Celular: data local (o todayStr acima usa UTC e vira o dia depois das 21h)
  const isMobile = useIsMobile();
  const mobileTodayStr = useMemo(() => toLocalDateStr(new Date()), []);

  // Context titles & labels (Dynamically adapts to Visits / Tastings subfilter)
  const entityLabel = useMemo(() => {
    switch (workspaceContext) {
      case 'followup': return 'Follow-ups';
      case 'visits_tastings':
        if (visitsSubFilter === 'visit') return 'Visitas';
        if (visitsSubFilter === 'tasting') return 'Degustações';
        return 'Agendamentos';
      case 'appointments': return 'Compromissos';
      default: return 'Tarefas';
    }
  }, [workspaceContext, visitsSubFilter]);

  const newButtonText = useMemo(() => {
    switch (workspaceContext) {
      case 'followup': return 'NOVO FOLLOW-UP';
      case 'visits_tastings':
        if (visitsSubFilter === 'visit') return 'NOVA VISITA';
        if (visitsSubFilter === 'tasting') return 'NOVA DEGUSTAÇÃO';
        return 'NOVO AGENDAMENTO';
      case 'appointments': return 'NOVO COMPROMISSO';
      default: return 'NOVA TAREFA';
    }
  }, [workspaceContext, visitsSubFilter]);

  // Base Scoped Tasks for this context: in 'all' (Gerência Tarefas), displays all tasks for current houses
  const baseScopedTasks = useMemo(() => {
    return contextTasks.filter(task => {
      // 0. Context filter
      if (workspaceContext === 'followup') {
        if (task.databaseId === 'db_visits_tastings' || task.databaseId === 'db_appointments') return false;
        const isFollowUp = task.databaseId === 'db_followup' || task.type === 'followup' || task.type === 'call' || (task.customType || '').toLowerCase().includes('follow') || (Boolean(task.leadId) && !task.debutanteId);
        if (!isFollowUp) return false;
      } else if (workspaceContext === 'visits_tastings') {
        // Exclui rigorosamente tarefas de follow-up, confirmações e lembretes (pertencem à aba de Follow-up / Tarefas)
        const tTitle = (task.title || '').toLowerCase();
        const tType = (task.customType || task.type || '').toLowerCase();
        const isFollowUpTask = (
          task.databaseId === 'db_followup' || 
          task.type === 'followup' || 
          task.isFollowUp || 
          (task as any).isFollowUpTask ||
          tTitle.includes('follow') || 
          tTitle.includes('confirmação') || 
          tTitle.includes('lembrete') ||
          tType.includes('follow') ||
          Boolean(task.customProperties?.parentTaskId) || 
          Boolean(task.customProperties?.autoGenerated)
        );
        if (isFollowUpTask) return false;

        const isVisitsDb = task.databaseId === 'db_visits_tastings';
        const typeStr = (task.customType || task.type || '').toLowerCase();
        const titleStr = (task.title || '').toLowerCase();
        const isVisit = typeStr.includes('visita') || titleStr.includes('visita');
        const isTasting = typeStr.includes('degust') || typeStr.includes('jantar') || titleStr.includes('degust') || titleStr.includes('jantar');
        if (!isVisitsDb && !isVisit && !isTasting && task.type !== 'meeting') return false;

        if (visitsSubFilter === 'visit' && !isVisit) return false;
        if (visitsSubFilter === 'tasting' && !isTasting) return false;
      } else if (workspaceContext === 'appointments') {
        // Compromissos do Cliente (Pós-Venda): Strictly client/debutante linked or db_appointments
        if (task.databaseId === 'db_followup' || task.type === 'followup' || task.isFollowUp) return false;
        if (task.leadId && !task.debutanteId) return false;

        const isDirectAppointment = task.databaseId === 'db_appointments' || Boolean(task.debutanteId);
        const typeStr = (task.customType || task.type || '').toLowerCase();
        const isAppointmentType = typeStr.includes('compromisso') || typeStr.includes('reuni') || task.type === 'meeting' || (task.type as string) === 'client_appointment';
        if (!isDirectAppointment && !isAppointmentType) return false;
      }
      return true;
    });
  }, [contextTasks, workspaceContext, visitsSubFilter]);

  // Filter tasks based on context, search, database, assignee, type, priority, and status
  // A digitação não espera o filtro da lista
  const deferredSearchTerm = useDeferredValue(searchTerm);
  const filteredTasks = useMemo(() => {
    return baseScopedTasks.filter(task => {
      // 1. Database filter
      if (selectedDatabaseId !== 'all') {
        const db = databases.find(d => d.id === selectedDatabaseId);
        if (task.databaseId) {
          if (task.databaseId !== selectedDatabaseId) return false;
        } else if (!db?.isDefault) {
          return false;
        }
      }

      // 2. Search query
      if (deferredSearchTerm.trim()) {
        const q = deferredSearchTerm.toLowerCase();
        const matchTitle = (task.title || '').toLowerCase().includes(q);
        const matchDesc = (task.description || '').toLowerCase().includes(q);
        const matchObs = (task.observations || '').toLowerCase().includes(q);
        const matchRes = (task.resolution || '').toLowerCase().includes(q);
        const matchLead = (task.leadName || '').toLowerCase().includes(q);
        const matchType = (task.customType || task.type || '').toLowerCase().includes(q);
        const matchAssignee = (task.assignedToIds || []).some((uid: string) => {
          const c = collaborators.find(col => col.id === uid);
          return (c?.name || '').toLowerCase().includes(q);
        });
        if (!matchTitle && !matchDesc && !matchObs && !matchRes && !matchLead && !matchType && !matchAssignee) {
          return false;
        }
      }

      // 3. Assignee filter
      if (assigneeFilter !== 'all') {
        if (!(task.assignedToIds || []).includes(assigneeFilter)) return false;
      }

      // 4. Type filter
      if (typeFilter !== 'all') {
        const currentType = (task.customType || task.type || '').toLowerCase();
        if (!currentType.includes(typeFilter.toLowerCase())) return false;
      }

      // 5. Status filter
      if (statusFilter !== 'all') {
        if (statusFilter === 'completed' && task.status !== 'completed') return false;
        if (statusFilter === 'pending' && task.status === 'completed') return false;
        if (statusFilter === 'overdue' && (task.status === 'completed' || !task.dueDate || task.dueDate >= todayStr)) return false;
      }

      // 6. Priority filter
      if (priorityFilter !== 'all') {
        if ((task.priority || 'medium') !== priorityFilter) return false;
      }

      // 7. Sector filter
      if (sectorFilter !== 'all') {
        if (getTaskSector(task) !== sectorFilter) return false;
      }

      // 8. Venue filter
      if (venueFilter !== 'all') {
        const taskVenue = task.venueId || task.customProperties?.venueId || (task.leadId ? leads.find(l => l.id === task.leadId)?.venueId : null);
        if (taskVenue !== venueFilter) return false;
      }

      // 9. Status filter
      if (statusFilter !== 'all') {
        if (statusFilter === 'pending') {
          if (task.status === 'completed' || task.status === 'cancelled' || (task.status as any) === 'rescheduled') return false;
        } else if (statusFilter === 'completed') {
          if (task.status !== 'completed') return false;
        } else if (statusFilter === 'overdue') {
          if (task.status === 'completed' || !task.dueDate || task.dueDate >= todayStr) return false;
        } else if (statusFilter === 'cancelled') {
          const isCanc = task.status === 'cancelled' || Boolean(task.customProperties?.cancelledDueToBlock) || (task.resolution || '').toLowerCase().includes('cancelad');
          if (!isCanc) return false;
        } else if (statusFilter === 'rescheduled') {
          const isResched = (task.status as any) === 'rescheduled' || Boolean(task.customProperties?.rescheduledToDate) || (task.resolution || '').toLowerCase().includes('remarcad');
          if (!isResched) return false;
        }
      }

      return true;
    });
  }, [baseScopedTasks, selectedDatabaseId, databases, deferredSearchTerm, assigneeFilter, typeFilter, statusFilter, priorityFilter, sectorFilter, venueFilter, getTaskSector, collaborators, todayStr, leads]);

  // Open detail modal with dynamically resolved database context
  const handleOpenTask = (task: AdminTask) => {
    const isVisitsOrTastings = 
      workspaceContext === 'visits_tastings' ||
      task.databaseId === 'db_visits_tastings' ||
      (task.customType || '').toLowerCase().includes('visita') ||
      (task.customType || '').toLowerCase().includes('degust') ||
      (task.type as any) === 'visit';

    // Se for um agendamento de Visitas ou Degustações, abre SEMPRE o Cartão Oficial de Confirmação/Comprovante (#AGV / #AGD)
    if (isVisitsOrTastings) {
      const typeStr = (task.customType || task.type || '').toLowerCase();
      const titleStr = (task.title || '').toLowerCase();
      const isVisit = typeStr.includes('visita') || titleStr.includes('visita');
      const isTasting = typeStr.includes('degust') || typeStr.includes('jantar') || titleStr.includes('degust');
      
      const vObj = venues.find(v => v.id === task.venueId) ||
        venues.find(v => task.customProperties?.venueName && (v.name || '').trim().toLowerCase() === (task.customProperties.venueName || '').trim().toLowerCase());
      const assignedId = (task as any).assignedTo || task.assignedToIds?.[0] || task.customProperties?.closerId;
      const closerNameInTask = task.customProperties?.closerName || task.createdByName;
      const cObj = collaborators.find(c => 
        (assignedId && c.id === assignedId) || 
        (task.assignedToIds || []).includes(c.id) ||
        (Boolean(closerNameInTask) && (c.name || '').trim().toLowerCase() === (closerNameInTask || '').trim().toLowerCase())
      );
      const closerRoleTitle = (cObj as any)?.roleTitle || (cObj as any)?.customJobTitle || cObj?.role || 'Anfitrião';
      const cleanLeadName = task.customProperties?.leadName || task.leadName || task.title.replace(/^(Visita Comercial|Degustação Gastronômica|Visita|Degustação):\s*/i, '').replace(/\s*\(.*\)$/, '');
      const prefix = isVisit ? 'AGV' : 'AGD';
      const fallbackCode = `#${prefix}-${task.id.slice(0, 5).toUpperCase()}`;

      setSelectedReceipt({
        id: task.id,
        leadId: task.leadId || (task.customProperties as any)?.leadId || (task.customProperties as any)?.relatedLeadId,
        type: isTasting ? 'tasting' : 'visit',
        code: task.customProperties?.receiptCode || fallbackCode,
        leadName: cleanLeadName || 'Cliente',
        leadPhone: task.customProperties?.leadPhone,
        leadEmail: task.customProperties?.leadEmail,
        venueName: vObj?.name || task.customProperties?.venueName || 'Negócio F5 System',
        venueAddress: vObj?.address || task.customProperties?.venueAddress,
        venueLogoUrl: vObj?.logoUrl || (vObj as any)?.logo_url,
        dateStr: task.dueDate || new Date().toISOString().split('T')[0],
        timeStr: task.dueTime || '14:00',
        pax: task.customProperties?.pax || 2,
        closerName: cObj?.name || task.customProperties?.closerName || task.createdByName || 'Equipe',
        closerRoleTitle,
        closerPhotoUrl: (cObj as any)?.photoUrl || cObj?.avatarUrl,
        createdByName: scheduledByNameOf(appointments as any, collaborators as any, task.leadId || '', task.dueDate, task.dueTime) || task.createdByName || 'F5 System',
        createdAtStr: task.createdAt ? new Date(task.createdAt).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' }) : undefined,
        notes: task.description,
      });
      return;
    }

    // Tarefa de cliente (pos-venda): leva direto para a ficha do cliente
    if (openClientFromTask(task, clients || [])) return;

    // 0. Redirecionamento Direto para o WhatsApp (apenas para outros contextos vinculados a Lead ou Cliente):
    const targetLeadId = task.leadId || task.customProperties?.leadId;
    if (targetLeadId && onOpenLead) {
      onOpenLead(targetLeadId);
      return;
    }

    if (task.debutanteId && onOpenLead) {
      const debLead = leads.find(l => l.debutanteId === task.debutanteId || l.id === task.debutanteId);
      if (debLead) {
        onOpenLead(debLead.id);
        return;
      }
    }

    let resolvedContext: TaskWorkspaceContext = 'all';
    let resolvedDbId = task.databaseId || 'default_collabs';

    if (resolvedDbId === 'db_followup' || task.type === 'followup' || (task.customType || '').toLowerCase().includes('follow')) {
      resolvedContext = 'followup';
      resolvedDbId = 'db_followup';
    } else if (resolvedDbId === 'db_appointments' || Boolean(task.debutanteId && !task.leadId)) {
      resolvedContext = 'appointments';
      resolvedDbId = 'db_appointments';
    }

    setModalWorkspaceContext(resolvedContext);
    setModalDatabaseId(resolvedDbId);
    setSelectedTask(task);
    setPrefilledDueDate(undefined);
    setPrefilledDueTime(undefined);
    setPrefilledCustomType(undefined);
    setIsTaskModalOpen(true);
  };

  // Força abertura direta no Bloco de Notas Inteligente (usado pelo botão "Ver")
  const handleOpenTaskInNotepad = (task: AdminTask) => {
    let resolvedContext: TaskWorkspaceContext = 'all';
    let resolvedDbId = task.databaseId || 'default_collabs';

    if (resolvedDbId === 'db_followup' || task.type === 'followup' || (task.customType || '').toLowerCase().includes('follow')) {
      resolvedContext = 'followup';
      resolvedDbId = 'db_followup';
    } else if (resolvedDbId === 'db_appointments' || Boolean(task.debutanteId && !task.leadId)) {
      resolvedContext = 'appointments';
      resolvedDbId = 'db_appointments';
    }

    setModalWorkspaceContext(resolvedContext);
    setModalDatabaseId(resolvedDbId);
    setSelectedTask(task);
    setPrefilledDueDate(undefined);
    setPrefilledDueTime(undefined);
    setPrefilledCustomType(undefined);
    setIsTaskModalOpen(true);
  };

  const openModalForContext = (targetContext: TaskWorkspaceContext, targetSubtype?: string) => {
    setModalWorkspaceContext(targetContext);
    if (targetContext === 'followup') {
      setModalDatabaseId('db_followup');
      setPrefilledCustomType(targetSubtype || 'Follow-up WhatsApp');
    } else if (targetContext === 'visits_tastings') {
      setModalDatabaseId('db_visits_tastings');
      setPrefilledCustomType(targetSubtype || (visitsSubFilter === 'tasting' ? 'Degustação' : 'Visita'));
    } else if (targetContext === 'appointments') {
      setModalDatabaseId('db_appointments');
      setPrefilledCustomType(targetSubtype || 'Visita Técnica');
    } else {
      setModalDatabaseId('default_collabs');
      setPrefilledCustomType(targetSubtype || 'Acompanhar');
    }
    setIsTaskTypeSelectorOpen(false);
    setIsTaskModalOpen(true);
  };

  // Open modal for brand new task
  const handleNewTask = () => {
    setSelectedTask(null);
    setPrefilledDueDate(todayStr);
    setPrefilledDueTime(undefined);

    if (workspaceContext === 'visits_tastings') {
      setCommitmentModalType(visitsSubFilter === 'tasting' ? 'tasting' : 'visit');
      setCommitmentPresetDate(undefined);
      setIsCommitmentModalOpen(true);
      return;
    }

    if (workspaceContext === 'all') {
      setIsTaskTypeSelectorOpen(true);
    } else {
      openModalForContext(workspaceContext);
    }
  };

  // Handle new task on double click in calendar
  const handleNewTaskForDate = (dateStr: string, timeStr?: string) => {
    setSelectedTask(null);
    setPrefilledDueDate(dateStr);
    setPrefilledDueTime(timeStr);

    if (workspaceContext === 'visits_tastings') {
      setCommitmentModalType(visitsSubFilter === 'tasting' ? 'tasting' : 'visit');
      setCommitmentPresetDate(dateStr);
      setIsCommitmentModalOpen(true);
      return;
    }

    if (workspaceContext === 'all') {
      setIsTaskTypeSelectorOpen(true);
    } else {
      openModalForContext(workspaceContext);
    }
  };

  const isVisits = workspaceContext === 'visits_tastings';
  const hasActiveFilters = isVisits
    ? (assigneeFilter !== 'all' || typeFilter !== 'all' || statusFilter !== 'all' || venueFilter !== 'all' || Boolean(searchTerm.trim()))
    : (assigneeFilter !== 'all' || typeFilter !== 'all' || statusFilter !== 'all' || priorityFilter !== 'all' || selectedDatabaseId !== 'all' || sectorFilter !== 'all' || venueFilter !== 'all' || Boolean(searchTerm.trim()));

  const resetFilters = () => {
    setAssigneeFilter('all');
    setTypeFilter('all');
    setStatusFilter('all');
    setPriorityFilter('all');
    setSelectedDatabaseId('all');
    setSectorFilter('all');
    setVenueFilter('all');
    setSearchTerm('');
  };

  if ((workspaceContext as any) === 'visits_tastings') {
    return (
      <AdminVisitsTastingsView
        onOpenLead={onOpenLead}
        onNavigateTab={onNavigateTab}
      />
    );
  }

  return (
    <div style={{
      display: 'flex',
      flexDirection: 'column',
      height: isMobile ? 'auto' : '100%',
      width: '100%',
      background: 'var(--adm-bg-app, #F8FAFC)',
      color: 'var(--adm-text-title, #0F172A)',
      overflow: isMobile ? 'visible' : 'hidden',
      position: 'relative',
      fontFamily: "'Inter', sans-serif",
      boxSizing: 'border-box',
    }}>
      {isMobile ? (
        <TasksMobileView
          tasks={filteredTasks}
          todayStr={mobileTodayStr}
          title={workspaceContext === 'all' ? 'Tarefas' : entityLabel || 'Tarefas'}
          searchTerm={searchTerm}
          onSearch={setSearchTerm}
          onOpenTask={handleOpenTask}
          onToggleStatus={handleTableToggleStatus}
          onPostpone={(task) => {
            if (!canUserInteractWithTask(task)) { showPermissionWarning(); return; }
            const base = task.dueDate && task.dueDate > mobileTodayStr ? task.dueDate : mobileTodayStr;
            const d = new Date(`${base}T12:00:00`);
            d.setDate(d.getDate() + 1);
            updateTask(task.id, { dueDate: toLocalDateStr(d) });
          }}
          onNewTask={(dateStr) => {
            if (dateStr) handleNewTaskForDate(dateStr);
            else handleNewTask();
          }}
          activeFilterCount={[assigneeFilter, statusFilter, sectorFilter, venueFilter].filter(v => v !== 'all').length}
          onResetFilters={resetFilters}
          filters={[
            {
              key: 'assignee', label: 'Responsável', value: assigneeFilter, onChange: setAssigneeFilter,
              options: [{ value: 'all', label: 'Todos' }, ...collaboratorsOfVenues(collaborators || [], unitId).map(c => ({ value: c.id, label: c.name }))],
            },
            {
              key: 'status', label: 'Situação', value: statusFilter, onChange: setStatusFilter,
              options: [
                { value: 'all', label: 'Todas' }, { value: 'pending', label: 'Pendentes' }, { value: 'overdue', label: 'Atrasadas' },
                { value: 'completed', label: 'Concluídas' }, { value: 'rescheduled', label: 'Reagendadas' }, { value: 'cancelled', label: 'Canceladas' },
              ],
            },
            ...(workspaceContext === 'all' ? [{
              key: 'sector', label: 'Setor', value: sectorFilter, onChange: (v: string) => setSectorFilter(v as any),
              options: [
                { value: 'all', label: 'Todos' }, { value: 'comercial', label: 'Comercial' }, { value: 'pos_venda', label: 'Pós-venda' },
                { value: 'gerencia', label: 'Gerência' }, { value: 'financeiro', label: 'Financeiro' },
              ],
            }] : []),
            ...(allowedVenues.length > 1 ? [{
              key: 'venue', label: 'Negócio', value: venueFilter, onChange: setVenueFilter,
              options: [{ value: 'all', label: 'Todas' }, ...allowedVenues.map(v => ({ value: v.id, label: v.name }))],
            }] : []),
          ]}
        />
      ) : (<>
      {/* ── TOP MASTER BAR (Padrão Kommo / amoCRM em Light/Dark Mode) ── */}
      <div style={{
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'space-between',
        gap: '16px',
        padding: '12px 24px',
        background: 'var(--adm-bg-card, #FFFFFF)',
        borderBottom: '1px solid var(--adm-border, #E2E8F0)',
        flexShrink: 0,
        boxSizing: 'border-box',
      }}>
        {/* View Mode Switcher */}
        <div style={{
          display: 'flex',
          alignItems: 'center',
          gap: '4px',
          background: 'var(--adm-bg-surface, #F1F5F9)',
          padding: '4px',
          borderRadius: '10px',
          border: '1px solid var(--adm-border, #E2E8F0)',
        }}>
          {(workspaceContext === 'visits_tastings' ? [
            { id: 'table' as const, label: 'Lista', icon: List, title: 'Visualização em Lista / Tabela' },
            { id: 'month' as const, label: 'Mês', icon: CalendarIcon, title: 'Visualização Mensal' },
            { id: 'week' as const, label: 'Semana', icon: CalendarDays, title: 'Visualização Semanal' },
            { id: 'day' as const, label: 'Dia', icon: Clock, title: 'Visualização Diária' },
            { id: 'kanban' as const, label: 'Kanban', icon: LayoutGrid, title: 'Visualização em Colunas / Kanban' },
          ] : [
            { id: 'kanban' as const, label: 'Kanban', icon: LayoutGrid, title: 'Visualização em Colunas / Kanban' },
            { id: 'table' as const, label: 'Lista', icon: List, title: 'Visualização em Lista / Tabela' },
            { id: 'month' as const, label: 'Mês', icon: CalendarIcon, title: 'Visualização Mensal' },
            { id: 'week' as const, label: 'Semana', icon: CalendarDays, title: 'Visualização Semanal' },
            { id: 'day' as const, label: 'Dia', icon: Clock, title: 'Visualização Diária' },
          ]).map(tab => {
            const TabIcon = tab.icon;
            const isActive = viewMode === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setViewMode(tab.id)}
                style={{
                  padding: '6px 12px',
                  borderRadius: '8px',
                  background: isActive ? 'var(--adm-bg-card, #FFFFFF)' : 'transparent',
                  border: isActive ? '1px solid var(--adm-border, #CBD5E1)' : '1px solid transparent',
                  color: isActive ? 'var(--adm-accent, var(--brand, #0284C7))' : 'var(--adm-text-muted, #64748B)',
                  cursor: 'pointer',
                  fontWeight: 700,
                  fontSize: '0.78rem',
                  display: 'flex',
                  alignItems: 'center',
                  gap: '6px',
                  boxShadow: isActive ? '0 1px 3px rgba(0,0,0,0.06)' : 'none',
                  transition: 'background-color 0.15s ease, border-color 0.15s ease, color 0.15s ease, box-shadow 0.15s ease, opacity 0.15s ease, transform 0.15s ease',
                }}
                title={tab.title}
              >
                <TabIcon size={15} />
                <span>{tab.label}</span>
              </button>
            );
          })}
        </div>

        {/* Sector Quick Switcher (Gerência Tarefas) */}
        {workspaceContext === 'all' && (
          <div style={{
            display: 'flex',
            alignItems: 'center',
            gap: '3px',
            background: 'var(--adm-bg-surface, #F1F5F9)',
            padding: '3px',
            borderRadius: '8px',
            border: '1px solid var(--adm-border, #E2E8F0)',
          }}>
            {[
              { id: 'all', label: 'Todos' },
              { id: 'comercial', label: 'Comercial' },
              { id: 'pos_venda', label: 'Pós-Venda' },
              { id: 'gerencia', label: 'Gerência' },
              { id: 'financeiro', label: 'Financeiro' },
            ].map(sec => (
              <button
                key={sec.id}
                type="button"
                onClick={() => setSectorFilter(sec.id as any)}
                style={{
                  padding: '4px 9px',
                  borderRadius: '6px',
                  border: 'none',
                  background: sectorFilter === sec.id ? 'var(--adm-bg-card, #FFFFFF)' : 'transparent',
                  color: sectorFilter === sec.id ? 'var(--adm-accent, var(--brand, #0284C7))' : 'var(--adm-text-muted, #64748B)',
                  fontWeight: 700,
                  fontSize: '0.72rem',
                  cursor: 'pointer',
                  boxShadow: sectorFilter === sec.id ? '0 1px 2px rgba(0,0,0,0.06)' : 'none',
                  transition: 'background-color 0.15s ease, border-color 0.15s ease, color 0.15s ease, box-shadow 0.15s ease, opacity 0.15s ease, transform 0.15s ease',
                }}
              >
                {sec.label}
              </button>
            ))}
          </div>
        )}

        {/* Visitas & Degustações Sub-filter Toggles (if in visits_tastings context) */}
        {workspaceContext === 'visits_tastings' && (
          <div style={{
            display: 'flex',
            alignItems: 'center',
            gap: '4px',
            background: 'var(--adm-bg-surface, #F1F5F9)',
            padding: '3px',
            borderRadius: '8px',
            border: '1px solid var(--adm-border, #E2E8F0)',
          }}>
            <button
              type="button"
              onClick={() => setVisitsSubFilter('all')}
              style={{
                padding: '4px 10px',
                borderRadius: '6px',
                border: 'none',
                background: visitsSubFilter === 'all' ? 'var(--adm-bg-card, #FFFFFF)' : 'transparent',
                color: visitsSubFilter === 'all' ? 'var(--adm-accent, var(--brand, #0284C7))' : 'var(--adm-text-muted, #64748B)',
                fontWeight: 700,
                fontSize: '0.72rem',
                cursor: 'pointer',
                boxShadow: visitsSubFilter === 'all' ? '0 1px 2px rgba(0,0,0,0.06)' : 'none',
              }}
            >
              Todas
            </button>
            <button
              type="button"
              onClick={() => setVisitsSubFilter('visit')}
              style={{
                padding: '4px 10px',
                borderRadius: '6px',
                border: 'none',
                background: visitsSubFilter === 'visit' ? 'var(--adm-bg-card, #FFFFFF)' : 'transparent',
                color: visitsSubFilter === 'visit' ? '#059669' : 'var(--adm-text-muted, #64748B)',
                fontWeight: 700,
                fontSize: '0.72rem',
                cursor: 'pointer',
                display: 'flex',
                alignItems: 'center',
                gap: '4px',
                boxShadow: visitsSubFilter === 'visit' ? '0 1px 2px rgba(0,0,0,0.06)' : 'none',
              }}
            >
              <CalendarIcon size={12} />
              <span>Visitas</span>
            </button>
            <button
              type="button"
              onClick={() => setVisitsSubFilter('tasting')}
              style={{
                padding: '4px 10px',
                borderRadius: '6px',
                border: 'none',
                background: visitsSubFilter === 'tasting' ? 'var(--adm-bg-card, #FFFFFF)' : 'transparent',
                color: visitsSubFilter === 'tasting' ? '#D97706' : 'var(--adm-text-muted, #64748B)',
                fontWeight: 700,
                fontSize: '0.72rem',
                cursor: 'pointer',
                display: 'flex',
                alignItems: 'center',
                gap: '4px',
                boxShadow: visitsSubFilter === 'tasting' ? '0 1px 2px rgba(0,0,0,0.06)' : 'none',
              }}
            >
              <Utensils size={12} />
              <span>Degustações</span>
            </button>
          </div>
        )}

        {/* Center-Left: Quick Search & "Novo filtro" Button */}
        <div style={{ flex: 1, maxWidth: '380px', position: 'relative' }} ref={filterDropdownRef}>
          <div style={{ position: 'relative', display: 'flex', alignItems: 'center' }}>
            <Search size={15} color="var(--adm-text-muted, #94A3B8)" style={{ position: 'absolute', left: '12px', pointerEvents: 'none' }} />
            <input
              type="text"
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              placeholder="Novo filtro..."
              style={{
                width: '100%',
                padding: '8px 84px 8px 36px',
                borderRadius: '10px',
                border: '1px solid var(--adm-border, #CBD5E1)',
                background: 'var(--adm-bg-surface, #F8FAFC)',
                fontSize: '0.80rem',
                color: 'var(--adm-text-title, #0F172A)',
                outline: 'none',
                boxSizing: 'border-box',
              }}
            />
            <div style={{ position: 'absolute', right: '6px', display: 'flex', alignItems: 'center', gap: '4px' }}>
              <button
                type="button"
                onClick={() => setIsFilterDropdownOpen(!isFilterDropdownOpen)}
                style={{
                  padding: '4px 10px',
                  borderRadius: '6px',
                  fontSize: '0.72rem',
                  fontWeight: 700,
                  display: 'flex',
                  alignItems: 'center',
                  gap: '5px',
                  background: hasActiveFilters ? 'rgba(var(--brand-rgb, 2, 132, 199), 0.16)' : 'var(--adm-bg-card, #FFFFFF)',
                  color: hasActiveFilters ? 'var(--adm-accent, var(--brand, #0284C7))' : 'var(--adm-text-muted, #64748B)',
                  border: `1px solid ${hasActiveFilters ? 'var(--adm-accent, var(--brand, #0284C7))' : 'var(--adm-border, #CBD5E1)'}`,
                  cursor: 'pointer',
                  transition: 'background-color 0.15s ease, border-color 0.15s ease, color 0.15s ease, box-shadow 0.15s ease, opacity 0.15s ease, transform 0.15s ease',
                  boxShadow: hasActiveFilters ? '0 1px 4px rgba(var(--brand-rgb, 2, 132, 199), 0.2)' : 'none',
                }}
                title={hasActiveFilters ? 'Filtros ativos. Clique para ajustar.' : 'Filtrar compromissos'}
              >
                <Filter size={12} />
                <span>Filtros</span>
                {hasActiveFilters && (
                  <span style={{ width: '6px', height: '6px', borderRadius: '50%', background: 'var(--adm-accent, var(--brand, #0284C7))' }} />
                )}
              </button>

              {hasActiveFilters && (
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    resetFilters();
                  }}
                  title="Remover filtros e voltar ao normal"
                  style={{
                    background: 'rgba(239, 68, 68, 0.10)',
                    border: '1px solid rgba(239, 68, 68, 0.25)',
                    color: '#DC2626',
                    borderRadius: '6px',
                    padding: '4px 6px',
                    cursor: 'pointer',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    transition: 'background-color 0.15s ease, border-color 0.15s ease, color 0.15s ease, box-shadow 0.15s ease, opacity 0.15s ease, transform 0.15s ease',
                  }}
                >
                  <X size={12} />
                </button>
              )}
            </div>
          </div>

          {/* Popover de Filtros Avançados */}
          {isFilterDropdownOpen && (
            <div style={{
              position: 'absolute',
              top: '100%',
              left: 0,
              marginTop: '8px',
              width: '320px',
              maxWidth: 'calc(100vw - 24px)',
              padding: '16px',
              background: 'var(--adm-bg-card, #FFFFFF)',
              border: '1px solid var(--adm-border, #CBD5E1)',
              borderRadius: '14px',
              boxShadow: '0 16px 40px rgba(0,0,0,0.2)',
              zIndex: 999,
              display: 'flex',
              flexDirection: 'column',
              gap: '12px',
            }}>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', paddingBottom: '8px', borderBottom: '1px solid var(--adm-border, #E2E8F0)' }}>
                <span style={{ fontSize: '0.80rem', fontWeight: 800, color: 'var(--adm-text-title, #0F172A)' }}>
                  {workspaceContext === 'visits_tastings' ? 'Filtrar Agendamentos' : 'Filtros Avançados'}
                </span>
                {hasActiveFilters && (
                  <button
                    type="button"
                    onClick={resetFilters}
                    style={{ fontSize: '0.70rem', color: '#EF4444', background: 'transparent', border: 'none', cursor: 'pointer', fontWeight: 700 }}
                  >
                    Limpar filtros
                  </button>
                )}
              </div>

              {/* 1. Usuário Responsável */}
              <div>
                <label style={{ fontSize: '0.72rem', fontWeight: 700, color: 'var(--adm-text-muted, #64748B)', display: 'block', marginBottom: '4px' }}>
                  Usuário Responsável
                </label>
                <Select
                  value={assigneeFilter}
                  onChange={(e) => setAssigneeFilter(e.target.value)}
                  style={{
                    width: '100%',
                    padding: '6px 10px',
                    borderRadius: '8px',
                    border: '1px solid var(--adm-border, #CBD5E1)',
                    background: 'var(--adm-bg-surface, #F8FAFC)',
                    fontSize: '0.78rem',
                    color: 'var(--adm-text-title, #0F172A)',
                    outline: 'none',
                  }}
                >
                  <option value="all">Todos os responsáveis</option>
                  {collaboratorsOfVenues(collaborators, venueFilter !== 'all' ? venueFilter : unitId).map(c => (
                    <option key={c.id} value={c.id}>{c.name}</option>
                  ))}
                </Select>
              </div>

              {/* 2. Tipo (Adaptado para Agendamentos vs Geral) */}
              <div>
                <label style={{ fontSize: '0.72rem', fontWeight: 700, color: 'var(--adm-text-muted, #64748B)', display: 'block', marginBottom: '4px' }}>
                  {workspaceContext === 'visits_tastings' ? 'Tipo de Agendamento' : 'Tipo de Tarefa'}
                </label>
                <Select
                  value={typeFilter}
                  onChange={(e) => setTypeFilter(e.target.value)}
                  style={{
                    width: '100%',
                    padding: '6px 10px',
                    borderRadius: '8px',
                    border: '1px solid var(--adm-border, #CBD5E1)',
                    background: 'var(--adm-bg-surface, #F8FAFC)',
                    fontSize: '0.78rem',
                    color: 'var(--adm-text-title, #0F172A)',
                    outline: 'none',
                  }}
                >
                  {workspaceContext === 'visits_tastings' ? (
                    <>
                      <option value="all">Todos os agendamentos</option>
                      <option value="Visita">Visitas Comerciais</option>
                      <option value="Degustação">Degustações Gastronômicas</option>
                    </>
                  ) : (
                    <>
                      <option value="all">Todos os tipos</option>
                      <option value="Acompanhar">Acompanhar</option>
                      <option value="Visita">Visita</option>
                      {!isServices() && <option value="Degustação">Degustação</option>}
                      <option value="Follow-up">Follow-up</option>
                      <option value="Reunião">Reunião</option>
                      <option value="Ligação">Ligação</option>
                      <option value="Contrato">Contrato</option>
                    </>
                  )}
                </Select>
              </div>

              {/* 3. Negócio (Exibido para Agendamentos ou Geral) */}
              <div>
                <label style={{ fontSize: '0.72rem', fontWeight: 700, color: 'var(--adm-text-muted, #64748B)', display: 'block', marginBottom: '4px' }}>
                  Negócio
                </label>
                <Select
                  value={venueFilter}
                  onChange={(e) => setVenueFilter(e.target.value)}
                  style={{
                    width: '100%',
                    padding: '6px 10px',
                    borderRadius: '8px',
                    border: '1px solid var(--adm-border, #CBD5E1)',
                    background: 'var(--adm-bg-surface, #F8FAFC)',
                    fontSize: '0.78rem',
                    color: 'var(--adm-text-title, #0F172A)',
                    outline: 'none',
                  }}
                >
                  <option value="all">Todos os negócios</option>
                  {venues.map(v => (
                    <option key={v.id} value={v.id}>{v.name}</option>
                  ))}
                </Select>
              </div>

              {/* Banco / Negócio e Setor (Ocultos em Visitas & Degustações conforme Audio 4) */}
              {workspaceContext !== 'visits_tastings' && (
                <>
                  <div>
                    <label style={{ fontSize: '0.72rem', fontWeight: 700, color: 'var(--adm-text-muted, #64748B)', display: 'block', marginBottom: '4px' }}>
                      Banco de Tarefas
                    </label>
                    <Select
                      value={selectedDatabaseId}
                      onChange={(e) => setSelectedDatabaseId(e.target.value)}
                      style={{
                        width: '100%',
                        padding: '6px 10px',
                        borderRadius: '8px',
                        border: '1px solid var(--adm-border, #CBD5E1)',
                        background: 'var(--adm-bg-surface, #F8FAFC)',
                        fontSize: '0.78rem',
                        color: 'var(--adm-text-title, #0F172A)',
                        outline: 'none',
                      }}
                    >
                      <option value="all">Todos os bancos</option>
                      {databases.map(db => (
                        <option key={db.id} value={db.id}>{db.name}</option>
                      ))}
                    </Select>
                  </div>

                  <div>
                    <label style={{ fontSize: '0.72rem', fontWeight: 700, color: 'var(--adm-text-muted, #64748B)', display: 'block', marginBottom: '4px' }}>
                      Setor da Empresa
                    </label>
                    <Select
                      value={sectorFilter}
                      onChange={(e) => setSectorFilter(e.target.value as any)}
                      style={{
                        width: '100%',
                        padding: '6px 10px',
                        borderRadius: '8px',
                        border: '1px solid var(--adm-border, #CBD5E1)',
                        background: 'var(--adm-bg-surface, #F8FAFC)',
                        fontSize: '0.78rem',
                        color: 'var(--adm-text-title, #0F172A)',
                        outline: 'none',
                      }}
                    >
                      <option value="all">Todos os setores</option>
                      <option value="comercial">Comercial (SDR / Closer / CRM)</option>
                      <option value="pos_venda">Pós-Venda (Sucesso do Cliente)</option>
                      <option value="gerencia">Gerência / Gestão</option>
                      <option value="financeiro">Financeiro</option>
                    </Select>
                  </div>
                </>
              )}

              {/* 4. Status */}
              <div>
                <label style={{ fontSize: '0.72rem', fontWeight: 700, color: 'var(--adm-text-muted, #64748B)', display: 'block', marginBottom: '4px' }}>
                  {workspaceContext === 'visits_tastings' ? 'Status do Agendamento' : 'Status'}
                </label>
                <Select
                  value={statusFilter}
                  onChange={(e) => setStatusFilter(e.target.value)}
                  style={{
                    width: '100%',
                    padding: '6px 10px',
                    borderRadius: '8px',
                    border: '1px solid var(--adm-border, #CBD5E1)',
                    background: 'var(--adm-bg-surface, #F8FAFC)',
                    fontSize: '0.78rem',
                    color: 'var(--adm-text-title, #0F172A)',
                    outline: 'none',
                  }}
                >
                  <option value="all">Todos os status</option>
                  <option value="pending">Agendados / Pendentes</option>
                  <option value="completed">Realizados / Concluídos</option>
                  <option value="overdue">Atrasados</option>
                  <option value="cancelled">Cancelados</option>
                  <option value="rescheduled">Remarcados</option>
                </Select>
              </div>

              {/* Botão Usar Filtro */}
              <button
                type="button"
                onClick={() => setIsFilterDropdownOpen(false)}
                style={{
                  marginTop: '4px',
                  padding: '8px 12px',
                  borderRadius: '8px',
                  background: 'var(--adm-accent, var(--brand, #0284C7))',
                  color: 'var(--brand-on, #fff)',
                  border: 'none',
                  fontSize: '0.78rem',
                  fontWeight: 800,
                  cursor: 'pointer',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: '6px',
                }}
              >
                <Check size={14} />
                <span>Usar filtro</span>
              </button>
            </div>
          )}
        </div>

        {/* Right Actions: Counter, Availability, + Nova Tarefa */}
        <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
          {/* Task Counter */}
          <span style={{ fontSize: '0.80rem', fontWeight: 700, color: '#64748B' }}>
            {filteredTasks.length} {filteredTasks.length === 1 ? 'item' : 'itens'}
          </span>

          {/* Grade & Disponibilidade Semanal (Visitas & Degustações - Exclusivo Gerência / Admin) */}
          {workspaceContext === 'visits_tastings' && canManageCommercial(currentUser) && (
            <button
              type="button"
              onClick={() => onNavigateTab ? onNavigateTab('venues') : setIsAgendaTypeSelectorOpen(true)}
              style={{
                padding: '6px 14px',
                borderRadius: '8px',
                background: 'rgba(212, 175, 55, 0.12)',
                border: '1px solid rgba(212, 175, 55, 0.4)',
                color: '#D4AF37',
                fontSize: '0.74rem',
                fontWeight: 800,
                cursor: 'pointer',
                display: 'flex',
                alignItems: 'center',
                gap: '6px',
                transition: 'background-color 0.15s ease, border-color 0.15s ease, color 0.15s ease, box-shadow 0.15s ease, opacity 0.15s ease, transform 0.15s ease',
              }}
              title="Planejamento de calendário e regras de disponibilidade da agenda"
            >
              <CalendarIcon size={14} />
              <span>Planejamento</span>
            </button>
          )}

          {/* + NOVA TAREFA Primary Blue Button */}
          <button
            type="button"
            onClick={handleNewTask}
            style={{
              padding: '6px 16px',
              borderRadius: '8px',
              background: 'var(--brand, #0284C7)',
              border: '1px solid var(--brand, #0284C7)',
              color: 'var(--brand-on, #fff)',
              fontSize: '0.76rem',
              fontWeight: 800,
              letterSpacing: '0.4px',
              cursor: 'pointer',
              display: 'flex',
              alignItems: 'center',
              gap: '6px',
              boxShadow: '0 2px 8px rgba(var(--brand-rgb, 2, 132, 199), 0.3)',
            }}
          >
            <Plus size={15} />
            <span>{newButtonText}</span>
          </button>
        </div>

      </div>

      {/* ── BARRA DE SELEÇÃO POR UNIDADE (EXCLUSIVA PARA AGENDAMENTOS) ── */}
      {workspaceContext === 'visits_tastings' && (
        <div style={{
          padding: '8px 24px',
          background: 'var(--adm-bg-surface, #F8FAFC)',
          borderBottom: '1px solid var(--adm-border, #E2E8F0)',
          display: 'flex',
          alignItems: 'center',
          gap: '8px',
          overflowX: 'auto',
          flexShrink: 0,
        }} className="custom-scrollbar">
          <span style={{
            fontSize: '0.70rem',
            fontWeight: 800,
            textTransform: 'uppercase',
            color: 'var(--adm-text-muted, #64748B)',
            marginRight: '6px',
            display: 'flex',
            alignItems: 'center',
            gap: '5px',
            flexShrink: 0,
            letterSpacing: '0.5px',
          }}>
            <Building2 size={13} color="var(--adm-accent, var(--brand, #0284C7))" />
            Filtrar Negócio:
          </span>

          {/* Opção TODAS AS UNIDADES */}
          <button
            type="button"
            onClick={() => setActiveVenueId('all')}
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '6px',
              padding: '6px 14px',
              borderRadius: '8px',
              background: (activeVenueId === 'all' || !activeVenueId) ? 'var(--adm-accent-bg, rgba(var(--brand-rgb, 2, 132, 199), 0.12))' : 'var(--adm-bg-card, #FFFFFF)',
              border: (activeVenueId === 'all' || !activeVenueId) ? '1.5px solid var(--adm-accent, var(--brand, #0284C7))' : '1px solid var(--adm-border, #E2E8F0)',
              color: (activeVenueId === 'all' || !activeVenueId) ? 'var(--adm-accent, var(--brand, #0284C7))' : 'var(--adm-text-title, #1E293B)',
              fontSize: '0.76rem',
              fontWeight: (activeVenueId === 'all' || !activeVenueId) ? 800 : 600,
              cursor: 'pointer',
              transition: 'background-color 0.15s ease, border-color 0.15s ease, color 0.15s ease, box-shadow 0.15s ease, opacity 0.15s ease, transform 0.15s ease',
              flexShrink: 0,
              boxShadow: (activeVenueId === 'all' || !activeVenueId) ? '0 2px 6px rgba(var(--brand-rgb, 2, 132, 199), 0.15)' : 'none',
            }}
          >
            <span>Todos os Negócios</span>
            <span style={{
              background: (activeVenueId === 'all' || !activeVenueId) ? 'var(--adm-accent, var(--brand, #0284C7))' : 'var(--adm-bg-input, #F1F5F9)',
              color: (activeVenueId === 'all' || !activeVenueId) ? 'var(--brand-on, #fff)' : 'var(--adm-text-muted, #64748B)',
              fontSize: '0.64rem',
              padding: '1px 6px',
              borderRadius: '10px',
              fontWeight: 800,
            }}>
              {allowedVenues.length}
            </span>
          </button>

          {/* Cada Negócio que o Colaborador tem acesso */}
          {allowedVenues.map(venue => {
            const isSelected = activeVenueId === venue.id;
            return (
              <button
                key={venue.id}
                type="button"
                onClick={() => setActiveVenueId(venue.id)}
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '8px',
                  padding: '4px 14px 4px 6px',
                  borderRadius: '8px',
                  background: isSelected ? 'var(--adm-accent-bg, rgba(var(--brand-rgb, 2, 132, 199), 0.12))' : 'var(--adm-bg-card, #FFFFFF)',
                  border: isSelected ? '1.5px solid var(--adm-accent, var(--brand, #0284C7))' : '1px solid var(--adm-border, #E2E8F0)',
                  color: isSelected ? 'var(--adm-accent, var(--brand, #0284C7))' : 'var(--adm-text-title, #1E293B)',
                  fontSize: '0.76rem',
                  fontWeight: isSelected ? 800 : 600,
                  cursor: 'pointer',
                  transition: 'background-color 0.15s ease, border-color 0.15s ease, color 0.15s ease, box-shadow 0.15s ease, opacity 0.15s ease, transform 0.15s ease',
                  flexShrink: 0,
                  boxShadow: isSelected ? '0 2px 6px rgba(var(--brand-rgb, 2, 132, 199), 0.15)' : 'none',
                }}
              >
                {venue.logoUrl ? (
                  <SmartVenueLogo src={venue.logoUrl} alt={venue.name} background={venue.logoBackground} size={28} borderRadius={6} />
                ) : (
                  <div style={{
                    width: '24px',
                    height: '24px',
                    borderRadius: '6px',
                    background: 'rgba(var(--brand-rgb, 2, 132, 199), 0.12)',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    fontSize: '0.64rem',
                    fontWeight: 800,
                    color: 'var(--brand, #0284C7)',
                    flexShrink: 0,
                  }}>
                    {venue.name.charAt(0)}
                  </div>
                )}
                <span>{venue.name}</span>
              </button>
            );
          })}
        </div>
      )}

      {/* ── MAIN WORKSPACE CONTENT AREA (Rendered View) ── */}
      <div style={{
        flex: 1,
        display: 'flex',
        flexDirection: 'column',
        overflow: 'hidden',
        position: 'relative',
        background: 'var(--adm-bg-app, #F8FAFC)',
      }}>
        {viewMode === 'kanban' && (
          <AdminTasksKanbanView
            tasks={filteredTasks}
            onOpenTask={handleOpenTask}
            onOpenNotepad={handleOpenTaskInNotepad}
            todayStr={todayStr}
            entityLabel={entityLabel}
            workspaceContext={workspaceContext}
            collaborators={collaborators}
          />
        )}

        {viewMode === 'table' && (
          <AdminTasksTableView
            tasks={filteredTasks}
            allTasks={contextTasks}
            collaborators={collaborators}
            onOpenTask={handleOpenTask}
            onOpenNotepad={handleOpenTaskInNotepad}
            onReassignTask={handleReassignTask}
            onToggleStatus={handleTableToggleStatus}
            onQuickClose={handleQuickClose}
            onScheduleForDate={(dateStr) => {
              setCommitmentPresetDate(dateStr);
              setCommitmentModalType(visitsSubFilter === 'tasting' ? 'tasting' : 'visit');
              setIsCommitmentModalOpen(true);
            }}
            todayStr={todayStr}
            workspaceContext={workspaceContext}
            visitsSubFilter={visitsSubFilter}
            searchTerm={searchTerm}
            statusFilter={statusFilter}
            hasActiveFilters={Boolean(
              searchTerm.trim() || 
              (statusFilter && statusFilter !== 'pending') || 
              assigneeFilter !== 'all' || 
              typeFilter !== 'all' || 
              priorityFilter !== 'all' || 
              sectorFilter !== 'all' ||
              selectedDatabaseId !== 'all'
            )}
          />
        )}

        {viewMode === 'day' && (
          <AdminCalendarDayView
            getTaskAccent={taskAccent}
            tasks={filteredTasks}
            currentDate={currentDate}
            onDateChange={setCurrentDate}
            onOpenTask={handleOpenTask}
            onNewTaskForDate={handleNewTaskForDate}
            onUpdateTask={updateTask}
          />
        )}

        {viewMode === 'week' && (
          <AdminCalendarWeekView
            getTaskAccent={taskAccent}
            tasks={filteredTasks}
            currentDate={currentDate}
            onDateChange={setCurrentDate}
            onOpenTask={handleOpenTask}
            onNewTaskForDate={handleNewTaskForDate}
            onUpdateTask={updateTask}
          />
        )}

        {viewMode === 'month' && (
          <AdminCalendarMonthView
            getTaskAccent={taskAccent}
            tasks={filteredTasks}
            currentDate={currentDate}
            onDateChange={setCurrentDate}
            onOpenTask={handleOpenTask}
            onNewTaskForDate={handleNewTaskForDate}
            onSelectDay={(clickedDate) => {
              setCurrentDate(clickedDate);
              setViewMode('day');
            }}
          />
        )}
      </div>

      </>)}

      {/* ── PRÉ-TELA / SELETOR DE TIPO DE TAREFA (CENTRAL DE TAREFAS) ── */}
      {isTaskTypeSelectorOpen && (
        <div style={{
          position: 'fixed',
          inset: 0,
          zIndex: 99999,
          background: 'rgba(15, 23, 42, 0.65)',
          backdropFilter: 'blur(6px)',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          padding: '20px',
          animation: 'fadeIn 0.15s ease-out',
        }}>
          <div style={{
            background: 'var(--adm-bg-card, #FFFFFF)',
            borderRadius: '20px',
            boxShadow: '0 25px 60px -15px rgba(0, 0, 0, 0.4), 0 0 0 1px var(--adm-border, rgba(226, 232, 240, 0.8))',
            maxWidth: '640px',
            width: '100%',
            padding: '28px 32px',
            display: 'flex',
            flexDirection: 'column',
            gap: '20px',
            boxSizing: 'border-box',
          }}>
            {/* Modal Header */}
            <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: '16px' }}>
              <div>
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '4px' }}>
                  <div style={{
                    width: '32px',
                    height: '32px',
                    borderRadius: '10px',
                    background: 'linear-gradient(135deg, var(--brand, #0284C7) 0%, var(--brand-dark, #0369A1) 100%)',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    color: 'var(--brand-on, #fff)',
                    boxShadow: '0 4px 12px rgba(var(--brand-rgb, 2, 132, 199), 0.3)',
                  }}>
                    <Plus size={18} strokeWidth={2.5} />
                  </div>
                  <h2 style={{ fontSize: '1.25rem', fontWeight: 800, color: 'var(--adm-text-title, #0F172A)', margin: 0, letterSpacing: '-0.3px' }}>
                    Criar Nova Tarefa
                  </h2>
                </div>
                <p style={{ fontSize: '0.82rem', color: 'var(--adm-text-muted, #64748B)', margin: 0 }}>
                  Selecione a categoria para abrir o formulário com a estrutura e campos corretos:
                </p>
              </div>

              <button
                type="button"
                onClick={() => setIsTaskTypeSelectorOpen(false)}
                style={{
                  background: 'var(--adm-bg-surface, #F1F5F9)',
                  border: 'none',
                  borderRadius: '10px',
                  width: '32px',
                  height: '32px',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  cursor: 'pointer',
                  color: 'var(--adm-text-muted, #64748B)',
                  transition: 'background-color 0.15s ease, border-color 0.15s ease, color 0.15s ease, box-shadow 0.15s ease, opacity 0.15s ease, transform 0.15s ease',
                }}
                onMouseEnter={(e) => { e.currentTarget.style.background = 'var(--adm-border, #E2E8F0)'; e.currentTarget.style.color = 'var(--adm-text-title, #0F172A)'; }}
                onMouseLeave={(e) => { e.currentTarget.style.background = 'var(--adm-bg-surface, #F1F5F9)'; e.currentTarget.style.color = 'var(--adm-text-muted, #64748B)'; }}
              >
                <X size={16} />
              </button>
            </div>

            {/* 4 Cards Grid */}
            <div style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(2, 1fr)',
              gap: '14px',
            }}>
              {/* Option 1: Follow-up Comercial */}
              <div
                onClick={() => openModalForContext('followup', 'Follow-up WhatsApp')}
                style={{
                  border: '1.5px solid var(--adm-border, #E2E8F0)',
                  borderRadius: '16px',
                  padding: '16px',
                  cursor: 'pointer',
                  background: 'var(--adm-bg-card, #FFFFFF)',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '10px',
                  transition: 'background-color 0.18s ease, border-color 0.18s ease, color 0.18s ease, box-shadow 0.18s ease, opacity 0.18s ease, transform 0.18s ease',
                  boxShadow: '0 2px 8px rgba(0,0,0,0.03)',
                }}
                onMouseEnter={(e) => {
                  e.currentTarget.style.borderColor = 'var(--brand, #0284C7)';
                  e.currentTarget.style.background = 'rgba(var(--brand-rgb, 2, 132, 199), 0.08)';
                  e.currentTarget.style.transform = 'translateY(-2px)';
                  e.currentTarget.style.boxShadow = '0 8px 20px rgba(var(--brand-rgb, 2, 132, 199), 0.15)';
                }}
                onMouseLeave={(e) => {
                  e.currentTarget.style.borderColor = 'var(--adm-border, #E2E8F0)';
                  e.currentTarget.style.background = 'var(--adm-bg-card, #FFFFFF)';
                  e.currentTarget.style.transform = 'translateY(0)';
                  e.currentTarget.style.boxShadow = '0 2px 8px rgba(0,0,0,0.03)';
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                  <div style={{
                    width: '36px',
                    height: '36px',
                    borderRadius: '10px',
                    background: 'rgba(var(--brand-rgb, 2, 132, 199), 0.12)',
                    color: 'var(--brand, #0284C7)',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                  }}>
                    <MessageSquare size={18} />
                  </div>
                  <span style={{
                    fontSize: '0.66rem',
                    fontWeight: 800,
                    textTransform: 'uppercase',
                    color: 'var(--brand, #0284C7)',
                    background: 'rgba(var(--brand-rgb, 2, 132, 199), 0.10)',
                    padding: '2px 8px',
                    borderRadius: '6px',
                  }}>
                    Comercial
                  </span>
                </div>
                <div>
                  <h4 style={{ margin: '0 0 4px 0', fontSize: '0.92rem', fontWeight: 800, color: 'var(--adm-text-title, #0F172A)' }}>
                    Follow-up Comercial
                  </h4>
                  <p style={{ margin: 0, fontSize: '0.74rem', color: 'var(--adm-text-muted, #64748B)', lineHeight: 1.4 }}>
                    Retorno, negociação e acompanhamento de Leads do CRM.
                  </p>
                </div>
              </div>

              {/* Option 2: Visitas & Degustações */}
              <div
                onClick={() => openModalForContext('visits_tastings', 'Visita')}
                style={{
                  border: '1.5px solid var(--adm-border, #E2E8F0)',
                  borderRadius: '16px',
                  padding: '16px',
                  cursor: 'pointer',
                  background: 'var(--adm-bg-card, #FFFFFF)',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '10px',
                  transition: 'background-color 0.18s ease, border-color 0.18s ease, color 0.18s ease, box-shadow 0.18s ease, opacity 0.18s ease, transform 0.18s ease',
                  boxShadow: '0 2px 8px rgba(0,0,0,0.03)',
                }}
                onMouseEnter={(e) => {
                  e.currentTarget.style.borderColor = '#D97706';
                  e.currentTarget.style.background = 'rgba(217, 119, 6, 0.08)';
                  e.currentTarget.style.transform = 'translateY(-2px)';
                  e.currentTarget.style.boxShadow = '0 8px 20px rgba(217, 119, 6, 0.15)';
                }}
                onMouseLeave={(e) => {
                  e.currentTarget.style.borderColor = 'var(--adm-border, #E2E8F0)';
                  e.currentTarget.style.background = 'var(--adm-bg-card, #FFFFFF)';
                  e.currentTarget.style.transform = 'translateY(0)';
                  e.currentTarget.style.boxShadow = '0 2px 8px rgba(0,0,0,0.03)';
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                  <div style={{
                    width: '36px',
                    height: '36px',
                    borderRadius: '10px',
                    background: 'rgba(217, 119, 6, 0.12)',
                    color: '#D97706',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                  }}>
                    <Utensils size={18} />
                  </div>
                  <span style={{
                    fontSize: '0.66rem',
                    fontWeight: 800,
                    textTransform: 'uppercase',
                    color: '#D97706',
                    background: 'rgba(217, 119, 6, 0.10)',
                    padding: '2px 8px',
                    borderRadius: '6px',
                  }}>
                    Pós-Venda
                  </span>
                </div>
                <div>
                  <h4 style={{ margin: '0 0 4px 0', fontSize: '0.92rem', fontWeight: 800, color: 'var(--adm-text-title, #0F172A)' }}>
                    Visita / Degustação
                  </h4>
                  <p style={{ margin: 0, fontSize: '0.74rem', color: 'var(--adm-text-muted, #64748B)', lineHeight: 1.4 }}>
                    Agendamento de visita presencial à casa ou degustação de cardápio.
                  </p>
                </div>
              </div>

              {/* Option 3: Compromissos */}
              <div
                onClick={() => openModalForContext('appointments', 'Visita Técnica')}
                style={{
                  border: '1.5px solid var(--adm-border, #E2E8F0)',
                  borderRadius: '16px',
                  padding: '16px',
                  cursor: 'pointer',
                  background: 'var(--adm-bg-card, #FFFFFF)',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '10px',
                  transition: 'background-color 0.18s ease, border-color 0.18s ease, color 0.18s ease, box-shadow 0.18s ease, opacity 0.18s ease, transform 0.18s ease',
                  boxShadow: '0 2px 8px rgba(0,0,0,0.03)',
                }}
                onMouseEnter={(e) => {
                  e.currentTarget.style.borderColor = '#7C3AED';
                  e.currentTarget.style.background = 'rgba(124, 58, 237, 0.08)';
                  e.currentTarget.style.transform = 'translateY(-2px)';
                  e.currentTarget.style.boxShadow = '0 8px 20px rgba(124, 58, 237, 0.15)';
                }}
                onMouseLeave={(e) => {
                  e.currentTarget.style.borderColor = 'var(--adm-border, #E2E8F0)';
                  e.currentTarget.style.background = 'var(--adm-bg-card, #FFFFFF)';
                  e.currentTarget.style.transform = 'translateY(0)';
                  e.currentTarget.style.boxShadow = '0 2px 8px rgba(0,0,0,0.03)';
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                  <div style={{
                    width: '36px',
                    height: '36px',
                    borderRadius: '10px',
                    background: 'rgba(124, 58, 237, 0.12)',
                    color: '#7C3AED',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                  }}>
                    <Users size={18} />
                  </div>
                  <span style={{
                    fontSize: '0.66rem',
                    fontWeight: 800,
                    textTransform: 'uppercase',
                    color: '#7C3AED',
                    background: 'rgba(124, 58, 237, 0.10)',
                    padding: '2px 8px',
                    borderRadius: '6px',
                  }}>
                    Atendimento
                  </span>
                </div>
                <div>
                  <h4 style={{ margin: '0 0 4px 0', fontSize: '0.92rem', fontWeight: 800, color: 'var(--adm-text-title, #0F172A)' }}>
                    Compromisso do Cliente
                  </h4>
                  <p style={{ margin: 0, fontSize: '0.74rem', color: 'var(--adm-text-muted, #64748B)', lineHeight: 1.4 }}>
                    Reuniões, ensaios, maquiagem e alinhamentos com debutantes.
                  </p>
                </div>
              </div>

              {/* Option 4: Tarefa Geral & Operacional */}
              <div
                onClick={() => openModalForContext('all', 'Acompanhar')}
                style={{
                  border: '1.5px solid var(--adm-border, #E2E8F0)',
                  borderRadius: '16px',
                  padding: '16px',
                  cursor: 'pointer',
                  background: 'var(--adm-bg-card, #FFFFFF)',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '10px',
                  transition: 'background-color 0.18s ease, border-color 0.18s ease, color 0.18s ease, box-shadow 0.18s ease, opacity 0.18s ease, transform 0.18s ease',
                  boxShadow: '0 2px 8px rgba(0,0,0,0.03)',
                }}
                onMouseEnter={(e) => {
                  e.currentTarget.style.borderColor = 'var(--brand, #0284C7)';
                  e.currentTarget.style.background = 'rgba(var(--brand-rgb, 2, 132, 199), 0.08)';
                  e.currentTarget.style.transform = 'translateY(-2px)';
                  e.currentTarget.style.boxShadow = '0 8px 20px rgba(var(--brand-rgb, 2, 132, 199), 0.15)';
                }}
                onMouseLeave={(e) => {
                  e.currentTarget.style.borderColor = 'var(--adm-border, #E2E8F0)';
                  e.currentTarget.style.background = 'var(--adm-bg-card, #FFFFFF)';
                  e.currentTarget.style.transform = 'translateY(0)';
                  e.currentTarget.style.boxShadow = '0 2px 8px rgba(0,0,0,0.03)';
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                  <div style={{
                    width: '36px',
                    height: '36px',
                    borderRadius: '10px',
                    background: 'rgba(71, 85, 105, 0.12)',
                    color: '#475569',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                  }}>
                    <CheckSquare size={18} />
                  </div>
                  <span style={{
                    fontSize: '0.66rem',
                    fontWeight: 800,
                    textTransform: 'uppercase',
                    color: '#475569',
                    background: 'rgba(71, 85, 105, 0.10)',
                    padding: '2px 8px',
                    borderRadius: '6px',
                  }}>
                    Geral
                  </span>
                </div>
                <div>
                  <h4 style={{ margin: '0 0 4px 0', fontSize: '0.92rem', fontWeight: 800, color: '#0F172A' }}>
                    Tarefa Geral & Equipe
                  </h4>
                  <p style={{ margin: 0, fontSize: '0.74rem', color: '#64748B', lineHeight: 1.4 }}>
                    Demandas internas, manutenção, checklists operacionais e equipe.
                  </p>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ── BLOCO DE NOTAS INTELIGENTE MODAL ── */}
      <AdminTaskDetailModal
        isOpen={isTaskModalOpen}
        onClose={() => {
          setIsTaskModalOpen(false);
          setSelectedTask(null);
        }}
        task={selectedTask}
        onOpenLead={onOpenLead}
        initialDueDate={prefilledDueDate}
        initialDueTime={prefilledDueTime}
        initialCustomType={prefilledCustomType}
        initialDatabaseId={modalDatabaseId || (selectedDatabaseId !== 'all' ? selectedDatabaseId : undefined)}
        workspaceContext={modalWorkspaceContext}
      />

      {/* ── MODAL DE CONCLUSÃO DE TAREFA COM FEEDBACK ── */}
      <AdminTaskCompletionModal
        isOpen={!!completingTask}
        taskTitle={completingTask?.title || ''}
        onClose={() => setCompletingTask(null)}
        onConfirm={(feedback) => {
          if (completingTask) {
            completeTaskWithFeedback(completingTask.id, feedback);
            setCompletingTask(null);
          }
        }}
      />

      {quickClosingTask && (
        <div
          role="dialog"
          aria-modal="true"
          onClick={() => setQuickClosingTask(null)}
          style={{ position: 'fixed', inset: 0, zIndex: 99999, background: 'rgba(15, 23, 42, 0.65)', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '16px' }}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            style={{ width: '100%', maxWidth: '400px', background: 'var(--adm-bg-card, #fff)', borderRadius: '16px', padding: '22px', boxShadow: '0 20px 50px rgba(0,0,0,0.3)' }}
          >
            <h3 style={{ margin: 0, fontSize: '1rem', fontWeight: 800, color: 'var(--adm-text-title)' }}>Concluir sem descrição?</h3>
            <p style={{ margin: '10px 0 0', fontSize: '0.85rem', lineHeight: 1.45, color: 'var(--adm-text-muted)' }}>
              A tarefa "{quickClosingTask.title}" será marcada como concluída sem registrar o que foi feito.
            </p>
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px', marginTop: '18px' }}>
              <button
                type="button"
                autoFocus
                onClick={() => setQuickClosingTask(null)}
                style={{ padding: '9px 16px', borderRadius: '10px', border: '1px solid var(--adm-border)', background: 'transparent', color: 'var(--adm-text-title)', fontWeight: 700, fontSize: '0.82rem', cursor: 'pointer' }}
              >
                Cancelar
              </button>
              <button
                type="button"
                onClick={() => {
                  completeTaskWithFeedback(quickClosingTask.id, '');
                  setQuickClosingTask(null);
                }}
                style={{ padding: '9px 16px', borderRadius: '10px', border: 'none', background: '#059669', color: '#fff', fontWeight: 800, fontSize: '0.82rem', cursor: 'pointer' }}
              >
                Concluir
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ── PRÉ-TELA / POP-UP: SELETOR DE DISPONIBILIDADE (VISITAS OU DEGUSTAÇÃO) ── */}
      {isAgendaTypeSelectorOpen && (
        <div style={{
          position: 'fixed',
          inset: 0,
          zIndex: 99999,
          background: 'rgba(15, 23, 42, 0.65)',
          backdropFilter: 'blur(6px)',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          padding: '20px',
        }}>
          <div style={{
            background: 'var(--adm-bg-card, #FFFFFF)',
            borderRadius: '20px',
            boxShadow: '0 25px 60px -15px rgba(0, 0, 0, 0.4), 0 0 0 1px var(--adm-border, rgba(226, 232, 240, 0.8))',
            maxWidth: '520px',
            width: '100%',
            padding: '28px 30px',
            display: 'flex',
            flexDirection: 'column',
            gap: '20px',
            boxSizing: 'border-box',
          }}>
            {/* Header */}
            <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: '16px' }}>
              <div>
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '4px' }}>
                  <div style={{
                    width: '32px',
                    height: '32px',
                    borderRadius: '10px',
                    background: 'linear-gradient(135deg, var(--brand, #0284C7) 0%, var(--brand-dark, #0369A1) 100%)',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    color: 'var(--brand-on, #fff)',
                  }}>
                    <Sliders size={16} />
                  </div>
                  <h2 style={{ fontSize: '1.2rem', fontWeight: 800, color: 'var(--adm-text-title, #0F172A)', margin: 0 }}>
                    Configurar Disponibilidade
                  </h2>
                </div>
                <p style={{ fontSize: '0.82rem', color: 'var(--adm-text-muted, #64748B)', margin: 0 }}>
                  Selecione o que você deseja configurar para esta casa:
                </p>
              </div>

              <button
                type="button"
                onClick={() => setIsAgendaTypeSelectorOpen(false)}
                style={{
                  background: 'var(--adm-bg-surface, #F1F5F9)',
                  border: 'none',
                  borderRadius: '10px',
                  width: '32px',
                  height: '32px',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  cursor: 'pointer',
                  color: 'var(--adm-text-muted, #64748B)',
                }}
              >
                <X size={16} />
              </button>
            </div>

            {/* 2 Opções de Ação */}
            <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
              {/* Opção 1: Visitas */}
              <div
                onClick={() => {
                  setAgendaSelectedType('visit');
                  setIsAgendaTypeSelectorOpen(false);
                  setIsAgendaModalOpen(true);
                }}
                style={{
                  border: '1.5px solid var(--adm-border, #E2E8F0)',
                  borderRadius: '14px',
                  padding: '16px 20px',
                  cursor: 'pointer',
                  background: 'var(--adm-bg-card, #FFFFFF)',
                  display: 'flex',
                  alignItems: 'center',
                  gap: '16px',
                  transition: 'background-color 0.18s ease, border-color 0.18s ease, color 0.18s ease, box-shadow 0.18s ease, opacity 0.18s ease, transform 0.18s ease',
                }}
                onMouseEnter={(e) => {
                  e.currentTarget.style.borderColor = '#10B981';
                  e.currentTarget.style.background = 'rgba(16, 185, 129, 0.05)';
                  e.currentTarget.style.transform = 'translateY(-2px)';
                }}
                onMouseLeave={(e) => {
                  e.currentTarget.style.borderColor = 'var(--adm-border, #E2E8F0)';
                  e.currentTarget.style.background = 'var(--adm-bg-card, #FFFFFF)';
                  e.currentTarget.style.transform = 'translateY(0)';
                }}
              >
                <div style={{
                  width: '44px',
                  height: '44px',
                  borderRadius: '12px',
                  background: 'rgba(16, 185, 129, 0.12)',
                  color: '#10B981',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  flexShrink: 0,
                }}>
                  <Building2 size={22} />
                </div>
                <div style={{ flex: 1 }}>
                  <h4 style={{ margin: '0 0 2px 0', fontSize: '0.96rem', fontWeight: 800, color: 'var(--adm-text-title, #0F172A)' }}>
                    Visitas
                  </h4>
                  <p style={{ margin: 0, fontSize: '0.76rem', color: 'var(--adm-text-muted, #64748B)' }}>
                    Configurar horários, regras semanais, blocos de atendimento e limites de visitas.
                  </p>
                </div>
                <ChevronRight size={18} color="#94A3B8" />
              </div>

              {/* Opção 2: Degustação */}
              <div
                onClick={() => {
                  setAgendaSelectedType('tasting');
                  setIsAgendaTypeSelectorOpen(false);
                  setIsAgendaModalOpen(true);
                }}
                style={{
                  border: '1.5px solid var(--adm-border, #E2E8F0)',
                  borderRadius: '14px',
                  padding: '16px 20px',
                  cursor: 'pointer',
                  background: 'var(--adm-bg-card, #FFFFFF)',
                  display: 'flex',
                  alignItems: 'center',
                  gap: '16px',
                  transition: 'background-color 0.18s ease, border-color 0.18s ease, color 0.18s ease, box-shadow 0.18s ease, opacity 0.18s ease, transform 0.18s ease',
                }}
                onMouseEnter={(e) => {
                  e.currentTarget.style.borderColor = '#D97706';
                  e.currentTarget.style.background = 'rgba(217, 119, 6, 0.05)';
                  e.currentTarget.style.transform = 'translateY(-2px)';
                }}
                onMouseLeave={(e) => {
                  e.currentTarget.style.borderColor = 'var(--adm-border, #E2E8F0)';
                  e.currentTarget.style.background = 'var(--adm-bg-card, #FFFFFF)';
                  e.currentTarget.style.transform = 'translateY(0)';
                }}
              >
                <div style={{
                  width: '44px',
                  height: '44px',
                  borderRadius: '12px',
                  background: 'rgba(217, 119, 6, 0.12)',
                  color: '#D97706',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  flexShrink: 0,
                }}>
                  <UtensilsCrossed size={22} />
                </div>
                <div style={{ flex: 1 }}>
                  <h4 style={{ margin: '0 0 2px 0', fontSize: '0.96rem', fontWeight: 800, color: 'var(--adm-text-title, #0F172A)' }}>
                    Degustação
                  </h4>
                  <p style={{ margin: 0, fontSize: '0.76rem', color: 'var(--adm-text-muted, #64748B)' }}>
                    Configurar datas especiais, horários, capacidade de famílias e blocos de degustação.
                  </p>
                </div>
                <ChevronRight size={18} color="#94A3B8" />
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ── MODAL DE COMPROVANTE OFICIAL DE AGENDAMENTO (VISITAS & DEGUSTAÇÕES) ── */}
      {selectedReceipt && (
        <AdminAppointmentReceiptModal
          receipt={selectedReceipt}
          onClose={() => setSelectedReceipt(null)}
          tasks={contextTasks}
        />
      )}

      {/* ── CENTRAL DE CONFIGURAÇÃO DE GRADE & DISPONIBILIDADE DA AGENDA (GERÊNCIA) ── */}
      {isAgendaModalOpen && (
        <AdminAgendaAvailabilityModal
          venueId={activeVenueId || undefined}
          initialType={agendaSelectedType}
          onClose={() => setIsAgendaModalOpen(false)}
        />
      )}

      {/* ── MODAL ESPECIAL DE AGENDAMENTO OFICIAL (VISITAS & DEGUSTAÇÕES) ── */}
      {isCommitmentModalOpen && (
        <AdminScheduleCommitmentModal
          initialType={commitmentModalType}
          presetDate={commitmentPresetDate}
          onClose={() => {
            setIsCommitmentModalOpen(false);
            setCommitmentPresetDate(undefined);
          }}
          onScheduled={() => {
            setIsCommitmentModalOpen(false);
            setCommitmentPresetDate(undefined);
          }}
        />
      )}

      {/* Toast Inferior de Restrição de Permissão */}
      {permissionToast && (
        <div style={{
          position: 'fixed',
          bottom: '24px',
          left: '50%',
          transform: 'translateX(-50%)',
          zIndex: 9999,
          background: '#0F172A',
          color: '#FFFFFF',
          padding: '10px 18px',
          borderRadius: '12px',
          boxShadow: '0 10px 30px rgba(0,0,0,0.3)',
          fontSize: '0.82rem',
          fontWeight: 700,
          display: 'flex',
          alignItems: 'center',
          gap: '8px',
          border: '1px solid rgba(255,255,255,0.1)',
          animation: 'fadeIn 0.2s ease-out',
        }}>
          <ShieldAlert size={16} color="#F59E0B" />
          <span>{permissionToast}</span>
        </div>
      )}
    </div>
  );
};
