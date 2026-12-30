import { useUnitScope } from '../../../hooks/useUnitScope';
import { isUserDirector, collaboratorsOfVenues } from '../../../utils/accessPermissions';
import { MonthYearSwitcher, DropdownMenu } from '../../ui';
import { formatMonthYear } from '../../ui';
import React, { useState, useMemo } from 'react';
import { 
  CheckSquare, Square, Calendar, Clock, 
  CheckCircle2, XCircle, Sparkles, ThumbsUp,
  Building2, UtensilsCrossed, ChevronLeft, ChevronRight, CalendarDays, Plus,
  RotateCw, ExternalLink, Eye, ChevronDown, CheckCheck
} from 'lucide-react';
import type { AdminTask, Collaborator, Lead, Client, DebutanteAccount } from '../../../types/admin';
import { useAdminState } from '../../../context/AdminStateContext';
import { getTaskTypeTheme, renderTaskTypeIcon } from '../../../utils/taskColors';
import { toLocalDateStr } from '../../../utils/dateUtils';
import { agendaAvailabilityService } from '../../../services/agendaAvailabilityService';
import { sanitizeTaskTitle } from '../../../utils/taskEmojiUtils';
import { buildVenueAccentMap } from '../../../utils/venueColors';

interface AdminTasksTableViewProps {
  tasks: AdminTask[];
  allTasks?: AdminTask[];
  collaborators?: Collaborator[];
  leads?: Lead[];
  clients?: Client[];
  debutantes?: DebutanteAccount[];
  onOpenTask: (task: AdminTask) => void;
  onOpenNotepad?: (task: AdminTask) => void;
  onReassignTask?: (taskId: string, newCollaboratorId: string) => void;
  onToggleStatus: (taskId: string) => void;
  /** Pede para concluir sem descrição (a tela confirma antes). */
  onQuickClose?: (taskId: string) => void;
  onScheduleForDate?: (dateStr: string) => void;
  todayStr: string;
  workspaceContext?: string;
  visitsSubFilter?: 'all' | 'visit' | 'tasting';
  searchTerm?: string;
  statusFilter?: string;
  hasActiveFilters?: boolean;
}

interface DateGroup {
  key: string;
  title: string;
  subtitle: string;
  isOverdue: boolean;
  isToday: boolean;
  tasks: AdminTask[];
  availableTypes?: {
    visit: boolean;
    tasting: boolean;
    isVisitConfigured?: boolean;
    isTastingConfigured?: boolean;
  };
  availableVenues?: Array<{ id: string; name: string; logoUrl?: string; hasVisit: boolean; hasTasting: boolean }>;
}

export const AdminTasksTableView: React.FC<AdminTasksTableViewProps> = ({
  tasks,
  allTasks = [],
  collaborators = [],
  leads: propsLeads,
  clients: propsClients,
  debutantes: propsDebutantes,
  onOpenTask,
  onOpenNotepad,
  onReassignTask,
  onToggleStatus,
  onQuickClose,
  onScheduleForDate,
  todayStr,
  workspaceContext = 'all',
  visitsSubFilter = 'all',
  searchTerm = '',
  statusFilter = 'all',
  hasActiveFilters = false,
}) => {
  const adminState = useAdminState();
  const { unitId } = useUnitScope();
  const venueAccentMap = useMemo(() => buildVenueAccentMap(adminState?.venues || []), [adminState?.venues]);
  const leads = propsLeads || adminState?.leads || [];
  const clients = propsClients || adminState?.clients || [];
  const debutantes = propsDebutantes || adminState?.debutantes || [];
  const venueAgendaConfigs = adminState?.venueAgendaConfigs || [];
  const activeVenueId = adminState?.activeVenueId;
  const currentUser = adminState?.currentUser;
  const isMasterOrAdmin = isUserDirector(currentUser) || currentUser?.role === 'admin' || (currentUser as any)?.isDev;
  const [reassignPopoverTaskId, setReassignPopoverTaskId] = useState<string | null>(null);

  const tomorrowStr = useMemo(() => {
    const d = new Date();
    d.setDate(d.getDate() + 1);
    return toLocalDateStr(d);
  }, []);

  const isVisitsContext = workspaceContext === 'visits_tastings';

  // ── Alternador de Período da Lista: 'week' (Semana) ou 'month' (Mês) ──
  const [listPeriodMode, setListPeriodMode] = useState<'week' | 'month'>('week');

  // ── Histórico: sempre exibe os agendamentos pertencentes ao período ativo navegado ──
  const showPastHistory = true;

  // ── Navegação Semanal: Domingo a Sábado ──
  const getSundayOfWeek = (date: Date) => {
    const d = new Date(date);
    const day = d.getDay(); // 0 é Domingo
    d.setDate(d.getDate() - day);
    d.setHours(0, 0, 0, 0);
    return d;
  };

  const [currentWeekSunday, setCurrentWeekSunday] = useState<Date>(() => getSundayOfWeek(new Date()));

  const handlePrevWeek = () => {
    setCurrentWeekSunday(prev => {
      const d = new Date(prev);
      d.setDate(d.getDate() - 7);
      return d;
    });
  };

  const handleNextWeek = () => {
    setCurrentWeekSunday(prev => {
      const d = new Date(prev);
      d.setDate(d.getDate() + 7);
      return d;
    });
  };

  const handleTodayWeek = () => {
    setCurrentWeekSunday(getSundayOfWeek(new Date()));
  };

  const weekInfo = useMemo(() => {
    const days: { dateStr: string; dateObj: Date }[] = [];
    for (let i = 0; i < 7; i++) {
      const cur = new Date(currentWeekSunday);
      cur.setDate(currentWeekSunday.getDate() + i);
      const y = cur.getFullYear();
      const m = String(cur.getMonth() + 1).padStart(2, '0');
      const d = String(cur.getDate()).padStart(2, '0');
      days.push({
        dateStr: `${y}-${m}-${d}`,
        dateObj: cur,
      });
    }

    const first = days[0].dateObj;
    const last = days[6].dateObj;

    const firstFormatted = first.toLocaleDateString('pt-BR', { day: '2-digit', month: 'short' });
    const lastFormatted = last.toLocaleDateString('pt-BR', { day: '2-digit', month: 'short', year: 'numeric' });
    const label = `Semana de ${firstFormatted} a ${lastFormatted} (Dom a Sáb)`;

    const thisSundayStr = toLocalDateStr(getSundayOfWeek(new Date()));
    const currentSundayStr = toLocalDateStr(currentWeekSunday);
    const isCurrentWeek = thisSundayStr === currentSundayStr;

    return { days, label, isCurrentWeek };
  }, [currentWeekSunday]);

  // ── Navegação Mensal: 1º ao último dia do mês ──
  const [currentMonthDate, setCurrentMonthDate] = useState<Date>(() => new Date());

  const handlePrevMonth = () => {
    setCurrentMonthDate(prev => new Date(prev.getFullYear(), prev.getMonth() - 1, 1));
  };

  const handleNextMonth = () => {
    setCurrentMonthDate(prev => new Date(prev.getFullYear(), prev.getMonth() + 1, 1));
  };

  const handleTodayMonth = () => {
    setCurrentMonthDate(new Date());
  };

  // Helper de navegação dinâmica para datas específicas (ex: compromissos remarcados)
  const navigateToDate = (targetDateStr: string) => {
    if (!targetDateStr) return;
    try {
      const parts = targetDateStr.split('-');
      if (parts.length === 3) {
        const y = Number(parts[0]);
        const m = Number(parts[1]);
        const d = Number(parts[2]);
        const targetDate = new Date(y, m - 1, d);
        setCurrentWeekSunday(getSundayOfWeek(targetDate));
        setCurrentMonthDate(targetDate);
      }
    } catch (e) {
      console.error('Falha ao navegar para data remarcada:', e);
    }
  };

  const handleSelectPeriodMode = (mode: 'week' | 'month') => {
    if (mode === 'month') {
      setCurrentMonthDate(new Date(currentWeekSunday.getFullYear(), currentWeekSunday.getMonth(), 1));
    }
    setListPeriodMode(mode);
  };

  const monthInfo = useMemo(() => {
    const year = currentMonthDate.getFullYear();
    const month = currentMonthDate.getMonth();
    const firstDay = new Date(year, month, 1);
    const lastDay = new Date(year, month + 1, 0);
    const totalDays = lastDay.getDate();

    const days: { dateStr: string; dateObj: Date }[] = [];
    for (let day = 1; day <= totalDays; day++) {
      const cur = new Date(year, month, day);
      const y = cur.getFullYear();
      const m = String(cur.getMonth() + 1).padStart(2, '0');
      const d = String(cur.getDate()).padStart(2, '0');
      days.push({
        dateStr: `${y}-${m}-${d}`,
        dateObj: cur,
      });
    }

    const monthFormatted = formatMonthYear(firstDay);
    const label = monthFormatted.charAt(0).toUpperCase() + monthFormatted.slice(1);

    const now = new Date();
    const isCurrentMonth = now.getFullYear() === year && now.getMonth() === month;

    return { days, label, isCurrentMonth };
  }, [currentMonthDate]);

  // Helper para verificar se uma data é de Bloco ou Data Única / Override aberto
  const isDateCoveredByBlockOrOpenOverride = (cfg: any, dateStr: string, filter: 'all' | 'visit' | 'tasting'): boolean => {
    if (!cfg) return false;

    // 1. Checa Override pontual de data (dateOverrides)
    const dateOverride = (cfg.dateOverrides || []).find((o: any) => o.date === dateStr);
    if (dateOverride) {
      if (dateOverride.isBlocked) return false;
      return true;
    }

    // 2. Checa Regras por Bloco de Período (blockRules)
    const blockRules = cfg.blockRules || [];
    const targetBlock = blockRules.find((b: any) => {
      if (!b.startDate || !b.endDate) return false;
      if (dateStr < b.startDate || dateStr > b.endDate) return false;
      if (filter === 'visit' && b.type !== 'visits' && b.type !== 'both') return false;
      if (filter === 'tasting' && b.type !== 'tastings' && b.type !== 'both') return false;
      return true;
    });

    if (targetBlock) {
      const [y, m, d] = dateStr.split('-').map(Number);
      const dayOfWeek = new Date(y, m - 1, d).getDay();
      if (targetBlock.enabledDays && !targetBlock.enabledDays.includes(dayOfWeek)) {
        return false;
      }
      if (targetBlock.daySchedules?.[dayOfWeek] && !targetBlock.daySchedules[dayOfWeek].enabled) {
        return false;
      }
      return true;
    }

    // Se não for bloco nem override, é modo recorrente ou livre -> não auto-aparece vazio
    return false;
  };

  // Format Time/Deadline for individual task row
  const formatDeadline = (task: AdminTask) => {
    if (!task.dueDate) return 'Sem prazo';
    const timePart = task.dueTime ? (task.endTime ? ` ${task.dueTime} - ${task.endTime}` : ` ${task.dueTime}`) : '';
    if (task.dueDate === todayStr) {
      return `Hoje${timePart || ' 23:59'}`;
    }
    if (task.dueDate === tomorrowStr) {
      return `Amanhã${timePart || ' 23:59'}`;
    }
    const parts = task.dueDate.split('-');
    if (parts.length === 3) {
      return `${parts[2]}/${parts[1]}/${parts[0]}${timePart}`;
    }
    return `${task.dueDate}${timePart}`;
  };

  // Group tasks strictly by date (single header per calendar date)
  const groupedTasks = useMemo(() => {
    const groupMap = new Map<string, AdminTask[]>();

    const targetVenueId = activeVenueId !== 'all' && activeVenueId ? activeVenueId : (adminState?.venues?.[0]?.id || 'all');
    const venueConfig = venueAgendaConfigs.find(c => c.venueId === targetVenueId);

    // Dias do período ativo (Semana ou Mês)
    const activeDays = listPeriodMode === 'week' ? weekInfo.days : monthInfo.days;
    const activeDateSet = new Set(activeDays.map(d => d.dateStr));

    const hasSearchQuery = Boolean(searchTerm?.trim());
    // Se o usuário digitou uma busca, selecionou um status específico ou ativou filtros, inclui itens passados automaticamente
    const shouldIncludePast = showPastHistory || hasActiveFilters || hasSearchQuery || (statusFilter && statusFilter !== 'pending');

    // 1. Agrupa tarefas que pertencem ao período ativo (ou tarefas encontradas pela busca inteligente)
    tasks.forEach(task => {
      const key = task.dueDate || 'no_date';

      if (key !== 'no_date') {
        // Se houver busca de texto ativa, permite que a tarefa apareça mesmo fora do período ativo; senão, respeita o período
        if (!hasSearchQuery && !activeDateSet.has(key)) return;

        // Se histórico estiver desligado e nenhum filtro inteligente estiver ativo, ignora tarefas passadas
        if (!shouldIncludePast && key < todayStr) return;
      } else {
        // Se for sem data: em visitas/degustações geralmente não há sem data, mas se houver busca, exibe
        if (isVisitsContext && !hasSearchQuery) return;
      }

      if (!groupMap.has(key)) {
        groupMap.set(key, []);
      }
      groupMap.get(key)!.push(task);
    });

    // 2. Se estiver em Visitas & Degustações:
    //    - Se for BLOCO ou DATA ÚNICA / OVERRIDE ABERTO: auto-aparece na lista mesmo sem agendamentos
    //    - Se for LIVRE ou RECORRENTE: NÃO insere datas vazias (fica limpo/branco como follow-up)
    //    - O que estiver indisponível NÃO aparece
    if (isVisitsContext) {
      const configsToInspect = (activeVenueId && activeVenueId !== 'all')
        ? venueAgendaConfigs.filter(c => c.venueId === activeVenueId)
        : (venueAgendaConfigs.length > 0 ? venueAgendaConfigs : (adminState?.venues || []).map(v => agendaAvailabilityService.getDefaultConfig(v.id)));

      activeDays.forEach(d => {
        const dateStr = d.dateStr;

        // Se histórico estiver desligado e data for passada, nunca auto-aparece
        if (!showPastHistory && dateStr < todayStr) return;
        // Se a data for passada (mesmo com histórico ativo), dias passados VAZIOS nunca devem aparecer
        if (dateStr < todayStr) return;

        // Se já tem tarefas agendadas, já está no groupMap
        if (groupMap.has(dateStr)) return;

        // Checa se algum bloco ou override aberto cobre esta data
        const hasOpenBlockOrOverride = configsToInspect.some(cfg => {
          if (!isDateCoveredByBlockOrOpenOverride(cfg, dateStr, visitsSubFilter)) return false;

          // Valida se está com disponibilidade aberta E tipo configurado
          if (visitsSubFilter === 'visit') {
            return agendaAvailabilityService.isCommitmentTypeConfigured(cfg, 'visit') &&
                   agendaAvailabilityService.checkDayAvailability(cfg, dateStr, 'visit');
          }
          if (visitsSubFilter === 'tasting') {
            return agendaAvailabilityService.isCommitmentTypeConfigured(cfg, 'tasting') &&
                   agendaAvailabilityService.checkDayAvailability(cfg, dateStr, 'tasting');
          }
          const hasV = agendaAvailabilityService.isCommitmentTypeConfigured(cfg, 'visit') &&
                       agendaAvailabilityService.checkDayAvailability(cfg, dateStr, 'visit');
          const hasT = agendaAvailabilityService.isCommitmentTypeConfigured(cfg, 'tasting') &&
                       agendaAvailabilityService.checkDayAvailability(cfg, dateStr, 'tasting');
          return hasV || hasT;
        });

        if (hasOpenBlockOrOverride) {
          // Auto-aparece no modo lista mesmo sem agendamentos!
          groupMap.set(dateStr, []);
        }
      });
    }

    const groups: DateGroup[] = [];

    // Sort keys chronologically
    const sortedKeys = Array.from(groupMap.keys()).sort((a, b) => {
      if (a === 'no_date') return 1;
      if (b === 'no_date') return -1;
      return a.localeCompare(b);
    });

    sortedKeys.forEach(key => {
      const groupItems = groupMap.get(key) || [];
      if (key === 'no_date') {
        groups.push({
          key,
          title: 'Sem Data Prevista',
          subtitle: 'Tarefas sem prazo definido',
          isOverdue: false,
          isToday: false,
          tasks: groupItems,
        });
        return;
      }

      const isOverdue = key < todayStr;
      const isToday = key === todayStr;
      const isTomorrow = key === tomorrowStr;

      let availableTypes: DateGroup['availableTypes'] = undefined;
      let availableVenues: DateGroup['availableVenues'] = undefined;

      if (isVisitsContext) {
        if (activeVenueId && activeVenueId !== 'all') {
          if (venueConfig) {
            const isVisitConfigured = agendaAvailabilityService.isCommitmentTypeConfigured(venueConfig, 'visit');
            const isTastingConfigured = agendaAvailabilityService.isCommitmentTypeConfigured(venueConfig, 'tasting');
            availableTypes = {
              visit: isVisitConfigured && agendaAvailabilityService.checkDayAvailability(venueConfig, key, 'visit'),
              tasting: isTastingConfigured && agendaAvailabilityService.checkDayAvailability(venueConfig, key, 'tasting'),
              isVisitConfigured,
              isTastingConfigured,
            };
          }
        } else {
          const venuesWithAvailability: NonNullable<DateGroup['availableVenues']> = [];
          for (const v of (adminState?.venues || [])) {
            const vConfig = venueAgendaConfigs.find(c => c.venueId === v.id);
            if (!vConfig) continue;
            const isVisitConfigured = agendaAvailabilityService.isCommitmentTypeConfigured(vConfig, 'visit');
            const isTastingConfigured = agendaAvailabilityService.isCommitmentTypeConfigured(vConfig, 'tasting');
            const hasVisit = isVisitConfigured && agendaAvailabilityService.checkDayAvailability(vConfig, key, 'visit');
            const hasTasting = isTastingConfigured && agendaAvailabilityService.checkDayAvailability(vConfig, key, 'tasting');
            if (hasVisit || hasTasting) {
              venuesWithAvailability.push({
                id: v.id,
                name: v.name,
                logoUrl: v.logoUrl,
                hasVisit,
                hasTasting,
              });
            }
          }
          availableVenues = venuesWithAvailability;
        }
      }

      try {
        const [y, m, d] = key.split('-').map(Number);
        const dateObj = new Date(y, m - 1, d);
        const dayMonth = dateObj.toLocaleDateString('pt-BR', { day: 'numeric', month: 'long' });
        const weekday = dateObj.toLocaleDateString('pt-BR', { weekday: 'long' });
        const capitalizedWeekday = weekday.charAt(0).toUpperCase() + weekday.slice(1);

        let title = dayMonth;
        if (isToday) {
          title = `Hoje • ${dayMonth}`;
        } else if (isTomorrow) {
          title = `Amanhã • ${dayMonth}`;
        }

        groups.push({
          key,
          title,
          subtitle: capitalizedWeekday,
          isOverdue,
          isToday,
          tasks: groupItems,
          availableTypes,
          availableVenues,
        });
      } catch {
        groups.push({
          key,
          title: key,
          subtitle: '',
          isOverdue,
          isToday,
          tasks: groupItems,
          availableTypes,
        });
      }
    });

    return groups;
  }, [
    tasks, todayStr, tomorrowStr, isVisitsContext, activeVenueId, 
    venueAgendaConfigs, adminState?.venues, listPeriodMode, 
    weekInfo, monthInfo, showPastHistory, visitsSubFilter,
    searchTerm, statusFilter, hasActiveFilters
  ]);

  // Helper for Visitas & Degustações: Calculate Notification 1 & 2 + Presence metric
  const getVisitNotificationData = (parentTask: AdminTask) => {
    const parentId = parentTask.id;
    const leadId = parentTask.leadId;

    // Search for Notification 1
    const notif1 = allTasks.find(t => {
      if (t.customProperties?.parentTaskId === parentId && t.customProperties?.notificationNumber === 1) return true;
      if (t.leadId && t.leadId === leadId && (t.title.toLowerCase().includes('notificar sobre') || t.title.toLowerCase().includes('lembrete: notificar'))) return true;
      return false;
    });

    // Search for Notification 2
    const notif2 = allTasks.find(t => {
      if (t.customProperties?.parentTaskId === parentId && t.customProperties?.notificationNumber === 2) return true;
      if (t.leadId && t.leadId === leadId && (t.title.toLowerCase().includes('confirmar presença') || t.title.toLowerCase().includes('confirmação 24h'))) return true;
      return false;
    });

    const evaluateNotification = (notif: AdminTask | undefined, notifNumber: 1 | 2) => {
      const explicitStatus = notifNumber === 1 
        ? parentTask.customProperties?.notification1Status 
        : parentTask.customProperties?.notification2Status;

      const deactivatedTooltip = 'Esta confirmação foi desativada pelo motivo do evento ser muito próximo da data (não foi possível criar tarefa retroativa).';

      if (explicitStatus === 'impossible' || explicitStatus === 'disabled') {
        return {
          status: 'disabled',
          label: 'Desativada',
          tooltip: deactivatedTooltip,
          isPositive: false,
          isDisabled: true,
        };
      }

      if (!notif) {
        return { 
          status: 'disabled', 
          label: 'Desativada', 
          tooltip: deactivatedTooltip, 
          isPositive: false,
          isDisabled: true,
        };
      }

      if (notif.status !== 'completed') {
        return { 
          status: 'pending', 
          label: 'Pendente', 
          tooltip: 'Aguardando o momento hábil de contato pelo SDR.', 
          isPositive: false,
          isDisabled: false,
        };
      }

      const resText = `${notif.resolution || ''} ${notif.observations || ''}`.toLowerCase();
      const isNegative = resText.includes('cancelad') || resText.includes('não') || resText.includes('desmarc') || resText.includes('ausente') || resText.includes('negativ');
      if (isNegative) {
        return { 
          status: 'negative', 
          label: 'Não Confirmado', 
          tooltip: 'O cliente informou que não poderá comparecer.', 
          isPositive: false,
          isDisabled: false,
        };
      }
      return { 
        status: 'positive', 
        label: 'Confirmado', 
        tooltip: 'Presença confirmada pelo cliente com sucesso.', 
        isPositive: true,
        isDisabled: false,
      };
    };

    const eval1 = evaluateNotification(notif1, 1);
    const eval2 = evaluateNotification(notif2, 2);

    let positiveCount = 0;
    if (eval1.isPositive) positiveCount++;
    if (eval2.isPositive) positiveCount++;

    let presenceStatus: { label: string; bg: string; text: string; border: string; icon: React.ReactNode };

    if (eval1.isPositive && eval2.isPositive) {
      presenceStatus = {
        label: 'Mais que Confirmado (100%)',
        bg: '#ECFDF5',
        text: '#047857',
        border: '#A7F3D0',
        icon: <Sparkles size={13} style={{ color: '#059669' }} />,
      };
    } else if (eval1.isDisabled && eval2.isPositive) {
      // Regra F5: Se Confirmação 1 for desativada (tempo curto) e Confirmação 2 for confirmada -> 100%
      presenceStatus = {
        label: 'Confirmado (100%)',
        bg: '#ECFDF5',
        text: '#047857',
        border: '#A7F3D0',
        icon: <Sparkles size={13} style={{ color: '#059669' }} />,
      };
    } else if (eval1.isDisabled && eval2.isDisabled) {
      // Regra F5: Se ambas forem desativadas (agendamento de curtíssimo prazo < 30min) -> 100%
      presenceStatus = {
        label: 'Confirmado Imediato (100%)',
        bg: '#ECFDF5',
        text: '#047857',
        border: '#A7F3D0',
        icon: <Sparkles size={13} style={{ color: '#059669' }} />,
      };
    } else if (eval1.isPositive || eval2.isPositive) {
      presenceStatus = {
        label: 'Cliente Confirmado (50%)',
        bg: '#EFF6FF',
        text: 'var(--brand-dark, #1D4ED8)',
        border: '#BFDBFE',
        icon: <ThumbsUp size={13} style={{ color: 'var(--brand, #2563EB)' }} />,
      };
    } else {
      presenceStatus = {
        label: 'Não Confirmado (0%)',
        bg: 'var(--adm-bg-surface, #F8FAFC)',
        text: 'var(--adm-text-muted, #64748B)',
        border: 'var(--adm-border, #E2E8F0)',
        icon: <Clock size={13} style={{ color: 'var(--adm-text-muted, #94A3B8)' }} />,
      };
    }

    return {
      eval1,
      eval2,
      positiveCount,
      presenceStatus,
    };
  };

  const totalColumns = isVisitsContext ? 9 : 7;
  const totalTasksInView = useMemo(() => groupedTasks.reduce((acc, g) => acc + g.tasks.length, 0), [groupedTasks]);

  return (
    <div style={{
      display: 'flex',
      flexDirection: 'column',
      height: '100%',
      width: '100%',
      padding: '16px 24px',
      gap: '14px',
      boxSizing: 'border-box',
    }}>
      {/* BARRA SUPERIOR DE NAVEGAÇÃO CENTRALIZADA (Semana vs Mês, Navegação Temporal e Totalizador) */}
      <div style={{
        padding: '8px 16px',
        borderRadius: '12px',
        border: '1px solid var(--adm-border)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'space-between',
        flexWrap: 'wrap',
        gap: '12px',
        background: 'var(--adm-bg-card)',
        boxShadow: 'none',
        flexShrink: 0,
      }}>
        {/* Esquerda: Alternador de Visualização [ Semana | Mês ] */}
        <div style={{
          display: 'flex',
          flex: 1,
          justifyContent: 'flex-start',
          alignItems: 'center',
          minWidth: '150px',
        }}>
          <div style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: '2px',
            background: 'var(--adm-bg-input)',
            padding: '2px',
            borderRadius: '8px',
            border: '1px solid var(--adm-border)',
          }}>
            <button
              type="button"
              onClick={() => handleSelectPeriodMode('week')}
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '5px',
                padding: '4px 10px',
                borderRadius: '6px',
                border: 'none',
                background: listPeriodMode === 'week' ? 'var(--adm-bg-card)' : 'transparent',
                color: listPeriodMode === 'week' ? 'var(--adm-accent)' : 'var(--adm-text-muted)',
                fontWeight: listPeriodMode === 'week' ? 700 : 500,
                fontSize: '0.74rem',
                cursor: 'pointer',
                boxShadow: listPeriodMode === 'week' ? '0 1px 3px rgba(0,0,0,0.06)' : 'none',
                transition: 'background-color 0.15s ease, border-color 0.15s ease, color 0.15s ease, box-shadow 0.15s ease, opacity 0.15s ease, transform 0.15s ease',
              }}
              title="Visualizar lista organizada por semana"
            >
              <CalendarDays size={13} />
              <span>Semana</span>
            </button>

            <button
              type="button"
              onClick={() => handleSelectPeriodMode('month')}
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '5px',
                padding: '4px 10px',
                borderRadius: '6px',
                border: 'none',
                background: listPeriodMode === 'month' ? 'var(--adm-bg-card)' : 'transparent',
                color: listPeriodMode === 'month' ? 'var(--adm-accent)' : 'var(--adm-text-muted)',
                fontWeight: listPeriodMode === 'month' ? 700 : 500,
                fontSize: '0.74rem',
                cursor: 'pointer',
                boxShadow: listPeriodMode === 'month' ? '0 1px 3px rgba(0,0,0,0.06)' : 'none',
                transition: 'background-color 0.15s ease, border-color 0.15s ease, color 0.15s ease, box-shadow 0.15s ease, opacity 0.15s ease, transform 0.15s ease',
              }}
              title="Visualizar lista organizada por mês"
            >
              <Calendar size={13} />
              <span>Mês</span>
            </button>
          </div>
        </div>

        {/* Centro: Navegação Temporal Centralizada */}
        <div style={{
          display: 'flex',
          flex: 2,
          justifyContent: 'center',
          alignItems: 'center',
          gap: '8px',
          minWidth: '280px',
        }}>
          {/* Botão Anterior */}
          <button
            type="button"
            onClick={listPeriodMode === 'week' ? handlePrevWeek : handlePrevMonth}
            style={{
              padding: '5px 10px',
              borderRadius: '7px',
              background: 'var(--adm-bg-input)',
              border: '1px solid var(--adm-border)',
              color: 'var(--adm-text-title)',
              fontSize: '0.73rem',
              fontWeight: 600,
              cursor: 'pointer',
              display: 'flex',
              alignItems: 'center',
              gap: '4px',
              transition: 'background-color 0.15s ease, border-color 0.15s ease, color 0.15s ease, box-shadow 0.15s ease, opacity 0.15s ease, transform 0.15s ease',
            }}
            title={listPeriodMode === 'week' ? 'Semana anterior' : 'Mês anterior'}
          >
            <ChevronLeft size={14} />
            <span>Anterior</span>
          </button>

          {/* Rótulo Central Clicável */}
          <div
            onClick={
              listPeriodMode === 'week'
                ? (!weekInfo.isCurrentWeek ? handleTodayWeek : undefined)
                : (!monthInfo.isCurrentMonth ? handleTodayMonth : undefined)
            }
            title={
              listPeriodMode === 'week'
                ? (!weekInfo.isCurrentWeek ? 'Clique para voltar para a Semana Atual' : undefined)
                : (!monthInfo.isCurrentMonth ? 'Clique para voltar para o Mês Atual' : undefined)
            }
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: '8px',
              cursor: (listPeriodMode === 'week' ? !weekInfo.isCurrentWeek : !monthInfo.isCurrentMonth) ? 'pointer' : 'default',
              padding: '4px 12px',
              borderRadius: '7px',
              background: (listPeriodMode === 'week' ? !weekInfo.isCurrentWeek : !monthInfo.isCurrentMonth) ? 'var(--adm-accent-bg, rgba(var(--brand-rgb, 2, 132, 199), 0.08))' : 'transparent',
              transition: 'background-color 0.15s ease, border-color 0.15s ease, color 0.15s ease, box-shadow 0.15s ease, opacity 0.15s ease, transform 0.15s ease',
            }}
          >
            {listPeriodMode === 'week' ? (
              <CalendarDays size={15} style={{ color: 'var(--adm-accent)' }} />
            ) : (
              <Calendar size={15} style={{ color: 'var(--adm-accent)' }} />
            )}

            <MonthYearSwitcher
              year={listPeriodMode === 'week' ? currentWeekSunday.getFullYear() : currentMonthDate.getFullYear()}
              month={listPeriodMode === 'week' ? currentWeekSunday.getMonth() : currentMonthDate.getMonth()}
              label={listPeriodMode === 'week' ? weekInfo.label : monthInfo.label}
              onChange={(y, m) => { if (listPeriodMode === 'week') setCurrentWeekSunday(getSundayOfWeek(new Date(y, m, 1))); else setCurrentMonthDate(new Date(y, m, 1)); }}
              style={{ fontSize: '0.82rem', fontWeight: 800, color: 'var(--adm-text-title)' }} />

            {listPeriodMode === 'week' ? (
              weekInfo.isCurrentWeek ? (
                <span style={{
                  fontSize: '0.64rem',
                  fontWeight: 700,
                  padding: '1px 6px',
                  borderRadius: '5px',
                  background: 'rgba(var(--brand-rgb, 2, 132, 199), 0.12)',
                  color: 'var(--adm-accent)',
                  border: '1px solid rgba(var(--brand-rgb, 2, 132, 199), 0.25)',
                }}>
                  Semana Atual
                </span>
              ) : (
                <span style={{
                  fontSize: '0.64rem',
                  fontWeight: 700,
                  padding: '1px 6px',
                  borderRadius: '5px',
                  background: 'var(--adm-accent)',
                  color: 'var(--brand-on, #fff)',
                }}>
                  Voltar p/ Hoje
                </span>
              )
            ) : (
              monthInfo.isCurrentMonth ? (
                <span style={{
                  fontSize: '0.64rem',
                  fontWeight: 700,
                  padding: '1px 6px',
                  borderRadius: '5px',
                  background: 'rgba(var(--brand-rgb, 2, 132, 199), 0.12)',
                  color: 'var(--adm-accent)',
                  border: '1px solid rgba(var(--brand-rgb, 2, 132, 199), 0.25)',
                }}>
                  Mês Atual
                </span>
              ) : (
                <span style={{
                  fontSize: '0.64rem',
                  fontWeight: 700,
                  padding: '1px 6px',
                  borderRadius: '5px',
                  background: 'var(--adm-accent)',
                  color: 'var(--brand-on, #fff)',
                }}>
                  Voltar p/ Mês
                </span>
              )
            )}
          </div>

          {/* Botão Próximo */}
          <button
            type="button"
            onClick={listPeriodMode === 'week' ? handleNextWeek : handleNextMonth}
            style={{
              padding: '5px 10px',
              borderRadius: '7px',
              background: 'var(--adm-bg-input)',
              border: '1px solid var(--adm-border)',
              color: 'var(--adm-text-title)',
              fontSize: '0.73rem',
              fontWeight: 600,
              cursor: 'pointer',
              display: 'flex',
              alignItems: 'center',
              gap: '4px',
              transition: 'background-color 0.15s ease, border-color 0.15s ease, color 0.15s ease, box-shadow 0.15s ease, opacity 0.15s ease, transform 0.15s ease',
            }}
            title={listPeriodMode === 'week' ? 'Próxima semana' : 'Próximo mês'}
          >
            <span>Próximo</span>
            <ChevronRight size={14} />
          </button>
        </div>

        {/* Direita: Totalizador de Tarefas no Período */}
        <div style={{
          display: 'flex',
          flex: 1,
          justifyContent: 'flex-end',
          alignItems: 'center',
          minWidth: '150px',
        }}>
          <span style={{
            fontSize: '0.72rem',
            color: 'var(--adm-text-muted)',
            fontWeight: 600,
            background: 'var(--adm-bg-input)',
            padding: '4px 10px',
            borderRadius: '6px',
            border: '1px solid var(--adm-border)',
          }}>
            {totalTasksInView} {totalTasksInView === 1 ? 'tarefa no período' : 'tarefas no período'}
          </span>
        </div>
      </div>

      {/* ÁREA DA TABELA */}
      <div style={{
        flex: 1,
        display: 'flex',
        flexDirection: 'column',
        overflow: 'hidden',
        background: 'var(--adm-bg-card)',
        borderRadius: '12px',
        border: '1px solid var(--adm-border)',
        boxShadow: 'none',
      }}>
        <div style={{ flex: 1, overflow: 'auto' }}>
          <table className="adm-tasks-table" style={{
            width: '100%',
            borderCollapse: 'collapse',
            textAlign: 'left',
            fontSize: '0.80rem',
          }}>
            {/* Table Body Grouped by Date */}
            <tbody style={{ color: '#334155' }}>
              {groupedTasks.length === 0 ? (
                <tr>
                  <td colSpan={totalColumns} style={{ padding: '60px 16px', textAlign: 'center' }}>
                    <div style={{
                      display: 'flex',
                      flexDirection: 'column',
                      alignItems: 'center',
                      justifyContent: 'center',
                      gap: '8px',
                    }}>
                      <div style={{
                        width: '44px',
                        height: '44px',
                        borderRadius: '12px',
                        background: 'rgba(var(--brand-rgb, 2, 132, 199), 0.08)',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        color: 'var(--adm-accent, var(--brand, #0284C7))',
                        marginBottom: '4px',
                      }}>
                        {listPeriodMode === 'week' ? <CalendarDays size={22} /> : <Calendar size={22} />}
                      </div>
                      <div style={{ fontWeight: 800, fontSize: '0.88rem', color: 'var(--adm-text-title, #1E293B)' }}>
                        Nenhum agendamento para {listPeriodMode === 'week' ? 'esta semana' : 'este mês'}
                      </div>
                      <div style={{ fontSize: '0.76rem', color: 'var(--adm-text-muted, #64748B)', maxWidth: '440px', lineHeight: 1.4 }}>
                        Nenhum agendamento ou bloco de atendimento aberto encontrado no período selecionado.
                      </div>
                    </div>
                  </td>
                </tr>
              ) : (
                groupedTasks.map((group) => {
                  const isUnavailable = (() => {
                    if (!isVisitsContext || !group.availableTypes || group.key === 'no_date') return false;
                    if (visitsSubFilter === 'visit') return !group.availableTypes.visit;
                    if (visitsSubFilter === 'tasting') return !group.availableTypes.tasting;
                    return !group.availableTypes.visit && !group.availableTypes.tasting;
                  })();

                  const hasNoTasks = group.tasks.length === 0;
                  const isDimmed = isUnavailable || hasNoTasks;

                  return (
                    <React.Fragment key={group.key}>
                      {/* 1. Linha do Dia (Data Centralizada + Tags Suaves + Botão [+] Simples) */}
                      <tr 
                        style={{
                          background: isDimmed 
                            ? 'var(--adm-bg-surface-subtle, rgba(255,255,255,0.02))'
                            : (group.isToday ? 'rgba(var(--brand-rgb, 2, 132, 199), 0.10)' : 'var(--adm-bg-surface, #F8FAFC)'),
                          borderTop: '1px solid var(--adm-border, #E2E8F0)',
                          borderBottom: '1px solid var(--adm-border, #E2E8F0)',
                          opacity: isDimmed ? 0.72 : 1,
                        }}
                      >
                        <td 
                          colSpan={totalColumns} 
                          style={{ 
                            padding: '8px 16px',
                          }}
                        >
                          <div style={{ 
                            display: 'flex', 
                            alignItems: 'center', 
                            justifyContent: 'center', 
                            flexWrap: 'wrap', 
                            gap: '12px',
                            width: '100%',
                          }}>
                            {/* Data Centralizada */}
                            <div style={{ display: 'inline-flex', alignItems: 'center', gap: '8px' }}>
                              <Calendar size={14} style={{ color: isDimmed ? 'var(--adm-text-muted, #94A3B8)' : (group.isToday ? 'var(--adm-accent, var(--brand, #0284C7))' : 'var(--adm-text-muted, #64748B)') }} />
                              <span style={{
                                fontWeight: 800,
                                fontSize: '0.82rem',
                                color: isDimmed ? 'var(--adm-text-muted, #64748B)' : (group.isToday ? 'var(--adm-accent, var(--brand, #0284C7))' : 'var(--adm-text-title, #1E293B)'),
                                letterSpacing: '-0.2px',
                              }}>
                                {group.title}
                              </span>
                              {group.subtitle && (
                                <span style={{
                                  fontSize: '0.74rem',
                                  fontWeight: 600,
                                  color: isDimmed ? 'var(--adm-text-muted, #94A3B8)' : (group.isToday ? 'var(--adm-accent, var(--brand, #0284C7))' : 'var(--adm-text-muted, #64748B)'),
                                }}>
                                  • {group.subtitle}
                                </span>
                              )}
                            </div>

                            {/* Tags de Disponibilidade mais Fracas / Suaves */}
                            
                            {/* Visualização Aberta (Todas as Casas): Símbolos das Casas com Disponibilidade */}
                            {isVisitsContext && (activeVenueId === 'all' || !activeVenueId) && group.availableVenues && (
                              <div style={{ display: 'inline-flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                                {group.availableVenues.length === 0 ? (
                                  <span style={{ fontSize: '0.66rem', color: 'var(--adm-text-muted, #94A3B8)', fontStyle: 'italic' }}>
                                    Sem disponibilidade cadastrada
                                  </span>
                                ) : (
                                  group.availableVenues.map(av => (
                                    <div
                                      key={av.id}
                                      onClick={() => adminState?.setActiveVenueId?.(av.id)}
                                      title={`${av.name}: Disponibilidade aberta (Clique para filtrar esta casa)`}
                                      style={{
                                        display: 'inline-flex',
                                        alignItems: 'center',
                                        gap: '5px',
                                        padding: '2px 8px 2px 4px',
                                        borderRadius: '6px',
                                        background: 'rgba(var(--brand-rgb, 2, 132, 199), 0.08)',
                                        border: '1px solid rgba(var(--brand-rgb, 2, 132, 199), 0.25)',
                                        cursor: 'pointer',
                                        transition: 'background-color 0.15s ease, border-color 0.15s ease, color 0.15s ease, box-shadow 0.15s ease, opacity 0.15s ease, transform 0.15s ease',
                                      }}
                                    >
                                      {av.logoUrl ? (
                                        <img loading="lazy" decoding="async"
                                          src={av.logoUrl}
                                          alt={av.name}
                                          style={{
                                            width: '16px',
                                            height: '16px',
                                            borderRadius: '4px',
                                            objectFit: 'contain',
                                            background: '#000000',
                                            padding: '1px',
                                          }}
                                        />
                                      ) : (
                                        <Building2 size={12} color="var(--brand, #0284C7)" />
                                      )}
                                      <span style={{ fontSize: '0.66rem', fontWeight: 800, color: 'var(--adm-text-title, #1E293B)' }}>
                                        {av.name}
                                      </span>
                                    </div>
                                  ))
                                )}
                              </div>
                            )}

                            {group.availableTypes && (
                              <div style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
                                {visitsSubFilter === 'visit' && (
                                  group.availableTypes.isVisitConfigured === false ? (
                                    <span style={{
                                      fontSize: '0.66rem',
                                      fontWeight: 700,
                                      padding: '2px 7px',
                                      borderRadius: '4px',
                                      background: 'rgba(239, 68, 68, 0.08)',
                                      color: '#DC2626',
                                      border: '1px solid rgba(239, 68, 68, 0.20)',
                                      display: 'inline-flex',
                                      alignItems: 'center',
                                      gap: '4px',
                                    }}>
                                      <Building2 size={11} />
                                      Visitas Desativadas
                                    </span>
                                  ) : group.availableTypes.visit ? (
                                    <span style={{
                                      fontSize: '0.66rem',
                                      fontWeight: 600,
                                      padding: '2px 7px',
                                      borderRadius: '4px',
                                      background: 'rgba(16, 185, 129, 0.08)',
                                      color: '#059669',
                                      border: '1px solid rgba(16, 185, 129, 0.15)',
                                      display: 'inline-flex',
                                      alignItems: 'center',
                                      gap: '4px',
                                    }}>
                                      <Building2 size={11} />
                                      Visita Disponível
                                    </span>
                                  ) : (
                                    <span style={{
                                      fontSize: '0.66rem',
                                      fontWeight: 600,
                                      padding: '2px 7px',
                                      borderRadius: '4px',
                                      background: 'rgba(148, 163, 184, 0.10)',
                                      color: '#94A3B8',
                                      display: 'inline-flex',
                                      alignItems: 'center',
                                      gap: '4px',
                                    }}>
                                      Sem vagas de Visita
                                    </span>
                                  )
                                )}

                                {visitsSubFilter === 'tasting' && (
                                  group.availableTypes.isTastingConfigured === false ? (
                                    <span style={{
                                      fontSize: '0.66rem',
                                      fontWeight: 700,
                                      padding: '2px 7px',
                                      borderRadius: '4px',
                                      background: 'rgba(239, 68, 68, 0.08)',
                                      color: '#DC2626',
                                      border: '1px solid rgba(239, 68, 68, 0.20)',
                                      display: 'inline-flex',
                                      alignItems: 'center',
                                      gap: '4px',
                                    }}>
                                      <UtensilsCrossed size={11} />
                                      Degustação Desativada
                                    </span>
                                  ) : group.availableTypes.tasting ? (
                                    <span style={{
                                      fontSize: '0.66rem',
                                      fontWeight: 600,
                                      padding: '2px 7px',
                                      borderRadius: '4px',
                                      background: 'rgba(217, 119, 6, 0.08)',
                                      color: '#B45309',
                                      border: '1px solid rgba(217, 119, 6, 0.15)',
                                      display: 'inline-flex',
                                      alignItems: 'center',
                                      gap: '4px',
                                    }}>
                                      <UtensilsCrossed size={11} />
                                      Degustação Disponível
                                    </span>
                                  ) : (
                                    <span style={{
                                      fontSize: '0.66rem',
                                      fontWeight: 600,
                                      padding: '2px 7px',
                                      borderRadius: '4px',
                                      background: 'rgba(148, 163, 184, 0.10)',
                                      color: '#94A3B8',
                                      display: 'inline-flex',
                                      alignItems: 'center',
                                      gap: '4px',
                                    }}>
                                      Sem vagas de Degustação
                                    </span>
                                  )
                                )}

                                {visitsSubFilter === 'all' && (
                                  <>
                                    {group.availableTypes.isVisitConfigured === false && group.availableTypes.isTastingConfigured === false ? (
                                      <span style={{
                                        fontSize: '0.66rem',
                                        fontWeight: 700,
                                        padding: '2px 7px',
                                        borderRadius: '4px',
                                        background: 'rgba(239, 68, 68, 0.08)',
                                        color: '#DC2626',
                                        border: '1px solid rgba(239, 68, 68, 0.20)',
                                        display: 'inline-flex',
                                        alignItems: 'center',
                                        gap: '4px',
                                      }}>
                                        Agenda Desativada
                                      </span>
                                    ) : (
                                      <>
                                        {group.availableTypes.visit && (
                                          <span style={{
                                            fontSize: '0.66rem',
                                            fontWeight: 600,
                                            padding: '2px 7px',
                                            borderRadius: '4px',
                                            background: 'rgba(16, 185, 129, 0.08)',
                                            color: '#059669',
                                            border: '1px solid rgba(16, 185, 129, 0.15)',
                                            display: 'inline-flex',
                                            alignItems: 'center',
                                            gap: '4px',
                                          }}>
                                            <Building2 size={11} />
                                            Visita
                                          </span>
                                        )}
                                        {group.availableTypes.tasting && (
                                          <span style={{
                                            fontSize: '0.66rem',
                                            fontWeight: 600,
                                            padding: '2px 7px',
                                            borderRadius: '4px',
                                            background: 'rgba(217, 119, 6, 0.08)',
                                            color: '#B45309',
                                            border: '1px solid rgba(217, 119, 6, 0.15)',
                                            display: 'inline-flex',
                                            alignItems: 'center',
                                            gap: '4px',
                                          }}>
                                            <UtensilsCrossed size={11} />
                                            Degustação
                                          </span>
                                        )}
                                        {!group.availableTypes.visit && !group.availableTypes.tasting && (
                                          <span style={{
                                            fontSize: '0.66rem',
                                            fontWeight: 600,
                                            padding: '2px 7px',
                                            borderRadius: '4px',
                                            background: 'rgba(148, 163, 184, 0.10)',
                                            color: '#94A3B8',
                                          }}>
                                            Sem atendimento
                                          </span>
                                        )}
                                      </>
                                    )}
                                  </>
                                )}
                              </div>
                            )}

                            {/* Botão simples [+] de agendar para este dia */}
                            {isVisitsContext && onScheduleForDate && group.key !== 'no_date' && (
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  onScheduleForDate(group.key);
                                }}
                                style={{
                                  display: 'inline-flex',
                                  alignItems: 'center',
                                  justifyContent: 'center',
                                  width: '24px',
                                  height: '24px',
                                  borderRadius: '6px',
                                  background: 'var(--adm-bg-surface, #F8FAFC)',
                                  border: '1px solid var(--adm-border, #CBD5E1)',
                                  color: 'var(--adm-text-title, #334155)',
                                  cursor: 'pointer',
                                  boxShadow: '0 1px 2px rgba(0,0,0,0.05)',
                                  transition: 'background-color 0.15s ease, border-color 0.15s ease, color 0.15s ease, box-shadow 0.15s ease, opacity 0.15s ease, transform 0.15s ease',
                                }}
                                title={`Novo agendamento para ${group.title}`}
                              >
                                <Plus size={14} strokeWidth={2.5} />
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>

                      {/* 2. Sub-cabeçalho das Colunas (Variáveis) dentro de cada Data */}
                      <tr style={{
                        background: 'var(--adm-bg-card, #FFFFFF)',
                        borderBottom: '1px solid var(--adm-border, #E2E8F0)',
                        fontSize: '0.68rem',
                        fontWeight: 800,
                        color: isDimmed ? 'var(--adm-text-muted, #94A3B8)' : 'var(--adm-text-muted, #64748B)',
                        textTransform: 'uppercase',
                        letterSpacing: '0.5px',
                        opacity: isDimmed ? 0.72 : 1,
                      }}>
                        {isVisitsContext ? (
                          <>
                            <th style={{ padding: '8px 14px', width: '76px', textAlign: 'center' }}>
                              <span className="sr-only">Status</span>
                            </th>
                            <th style={{ padding: '8px 10px', width: '60px', textAlign: 'center' }} title="Negócio da Casa de Festas">UNIDADE</th>
                            <th style={{ padding: '8px 16px', minWidth: '130px' }}>HORÁRIO / PRAZO</th>
                            <th style={{ padding: '8px 16px', minWidth: '160px' }}>RESPONSÁVEIS</th>
                            <th style={{ padding: '8px 16px', minWidth: '220px' }}>FAMÍLIA & EVENTO</th>
                            <th style={{ padding: '8px 14px', minWidth: '120px' }}>TIPO</th>
                            <th style={{ padding: '8px 14px', minWidth: '140px' }}>CONFIRMAÇÃO 1</th>
                            <th style={{ padding: '8px 14px', minWidth: '140px' }}>CONFIRMAÇÃO 2</th>
                            <th style={{ padding: '8px 16px', minWidth: '180px' }}>CONFIRMAÇÃO PRESENÇA</th>
                          </>
                        ) : (
                          <>
                            <th style={{ padding: '8px 14px', width: '76px', textAlign: 'center' }}>
                              <span className="sr-only">Status</span>
                            </th>
                            <th style={{ padding: '8px 16px', minWidth: '140px' }}>PRAZO</th>
                            <th style={{ padding: '8px 16px', minWidth: '160px' }}>USUÁRIO RESPONSÁVEL</th>
                            <th style={{ padding: '8px 16px', minWidth: '240px' }}>OBJETO / TAREFA</th>
                            <th style={{ padding: '8px 16px', minWidth: '150px' }}>TIPO DE TAREFA</th>
                            <th style={{ padding: '8px 16px', minWidth: '200px' }}>RESULTADO / RESOLUÇÃO</th>
                            <th style={{ padding: '8px 14px', width: '80px', textAlign: 'right' }}>AÇÕES</th>
                          </>
                        )}
                      </tr>

                      {/* 3. Linha para dia vazio: informativo limpo */}
                      {group.tasks.length === 0 && (
                        <tr 
                          style={{ background: 'transparent', borderBottom: '1px solid var(--adm-border, #E2E8F0)' }}
                        >
                          <td colSpan={totalColumns} style={{ padding: '14px 20px', textAlign: 'center' }}>
                            <span style={{ fontSize: '0.74rem', color: isUnavailable ? 'var(--adm-text-muted, #94A3B8)' : 'var(--adm-accent, var(--brand, #0284C7))', fontStyle: 'italic', fontWeight: isUnavailable ? 400 : 600 }}>
                              {isUnavailable 
                                ? `Data indisponível para ${visitsSubFilter === 'visit' ? 'visitas comerciais' : (visitsSubFilter === 'tasting' ? 'degustações' : 'visitas ou degustações')}`
                                : 'Bloco de atendimento disponível • Nenhum cliente agendado ainda'}
                            </span>
                          </td>
                        </tr>
                      )}

                  {/* Tasks in this Date Group */}
                  {group.tasks.map((task, idx) => {
                    const isCancelledDueToBlock = Boolean(task.customProperties?.cancelledDueToBlock || task.status === 'cancelled');
                    const isOverdue = task.dueDate && task.dueDate < todayStr && task.status !== 'completed';
                    const isCompleted = task.status === 'completed';
                    const isRescheduled = (task.status as any) === 'rescheduled' || Boolean(task.customProperties?.rescheduledToDate) || (task.resolution || '').toLowerCase().includes('remarcad');
                    const isCancelled = task.status === 'cancelled' || isCancelledDueToBlock || (task.resolution || '').toLowerCase().includes('cancelad');

                    const rescheduledToDate = (task.customProperties?.rescheduledToDate as string) || 
                      (task.customProperties?.newDueDate as string) || 
                      (task.customProperties?.rescheduledDate as string) ||
                      (() => {
                        const text = `${task.resolution || ''} ${task.observations || ''} ${task.description || ''}`;
                        const isoMatch = text.match(/\b(202\d-[0-1]\d-[0-3]\d)\b/);
                        if (isoMatch) return isoMatch[1];
                        const brMatch = text.match(/\b([0-3]?\d)\/([0-1]?\d)\/(202\d)\b/);
                        if (brMatch) {
                          return `${brMatch[3]}-${brMatch[2].padStart(2, '0')}-${brMatch[1].padStart(2, '0')}`;
                        }
                        return null;
                      })();

                    const formattedRescheduledDate = rescheduledToDate ? (() => {
                      const parts = rescheduledToDate.split('-');
                      return parts.length === 3 ? `${parts[2]}/${parts[1]}/${parts[0]}` : rescheduledToDate;
                    })() : null;

                    const theme = getTaskTypeTheme(task);
                    // Resolve linked entity names (Lead, Client, Debutante)
                    const resolvedLeadName = task.leadName || (task.leadId ? leads.find(l => l.id === task.leadId)?.name : null);
                    const resolvedClientName = task.clientName || (task.clientId ? (clients.find(c => c.id === task.clientId)?.birthdayPersonName || clients.find(c => c.id === task.clientId)?.name) : null);
                    const resolvedDebutanteName = task.debutanteName || (task.debutanteId ? debutantes.find(d => d.id === task.debutanteId)?.name : null);
                    const leadOrTargetName = resolvedLeadName || resolvedClientName || resolvedDebutanteName || (task.customProperties?.company ? `${task.title}, ${task.customProperties.company}` : null);
                    
                    // Specific calculations for Visitas & Degustações
                    const visitData = isVisitsContext ? getVisitNotificationData(task) : null;

                    // Resolve Responsável and SDR for avatar display
                    const assignedCollab = collaborators.find(c => (task.assignedToIds || []).includes(c.id));
                    const assignedName = assignedCollab?.name || task.createdByName || 'Responsável';
                    const assignedAvatar = assignedCollab?.avatarUrl || `https://ui-avatars.com/api/?name=${encodeURIComponent(assignedName)}&background=3B82F6&color=FFFFFF`;

                    const sdrCollab = collaborators.find(c => c.id === task.customProperties?.sdrAssigneeId);
                    const sdrName = sdrCollab?.name || task.customProperties?.sdrName || 'SDR';
                    const sdrAvatar = sdrCollab?.avatarUrl || `https://ui-avatars.com/api/?name=${encodeURIComponent(sdrName)}&background=D97706&color=FFFFFF`;

                    // Dynamic row background based on presence in Visitas & Degustações
                    let rowBg = isCancelledDueToBlock 
                      ? 'rgba(239, 68, 68, 0.08)' 
                      : (idx % 2 === 0 ? 'var(--adm-bg-card, #FFFFFF)' : 'var(--adm-bg-surface, #FAFAFA)');
                    let rowHoverBg = isCancelledDueToBlock ? 'rgba(239, 68, 68, 0.14)' : 'var(--adm-bg-card-hover, #F0F9FF)';

                    if (isRescheduled) {
                      rowBg = 'rgba(124, 58, 237, 0.05)';
                      rowHoverBg = 'rgba(124, 58, 237, 0.12)';
                    } else if (isVisitsContext && visitData && !isCancelledDueToBlock) {
                      if (visitData.positiveCount === 2) {
                        rowBg = 'rgba(16, 185, 129, 0.12)';
                        rowHoverBg = 'rgba(16, 185, 129, 0.2)';
                      } else if (visitData.positiveCount === 1) {
                        rowBg = 'rgba(2, 132, 199, 0.12)';
                        rowHoverBg = 'rgba(2, 132, 199, 0.2)';
                      } else {
                        rowBg = idx % 2 === 0 ? 'var(--adm-bg-card, #FFFFFF)' : 'var(--adm-bg-surface, #FAFAFA)';
                        rowHoverBg = 'var(--adm-bg-card-hover, #F1F5F9)';
                      }
                    }

                    if (isCompleted) {
                      rowBg = 'var(--adm-bg-surface, #F8FAFC)';
                    }

                    return (
                      <tr
                        key={task.id}
                        onClick={() => onOpenTask(task)}
                        style={{
                          borderBottom: '1px solid var(--adm-border, #F1F5F9)',
                          background: rowBg,
                          cursor: 'pointer',
                          transition: 'background 0.12s ease',
                          opacity: isCompleted ? 0.75 : 1,
                        }}
                        onMouseEnter={(e) => {
                          e.currentTarget.style.background = rowHoverBg;
                        }}
                        onMouseLeave={(e) => {
                          e.currentTarget.style.background = rowBg;
                        }}
                      >
                        {/* Checkbox Column */}
                        <td 
                          style={{ padding: '12px 14px', textAlign: 'center' }}
                          onClick={(e) => {
                            e.stopPropagation();
                            onToggleStatus(task.id);
                          }}
                        >
                          <div style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
                          <button
                            type="button"
                            style={{
                              background: 'transparent',
                              border: 'none',
                              cursor: 'pointer',
                              padding: 0,
                              display: 'flex',
                              alignItems: 'center',
                              justifyContent: 'center',
                              color: isCompleted ? '#059669' : '#CBD5E1',
                            }}
                            title={isCompleted ? 'Marcar como pendente' : 'Marcar como concluída'}
                          >
                            {isCompleted ? <CheckSquare size={16} /> : <Square size={16} />}
                          </button>
                          {onQuickClose && !isCompleted && (
                            <span onClick={(e) => e.stopPropagation()}>
                              <DropdownMenu
                                aria-label="Mais ações da tarefa"
                                minWidth={230}
                                style={{ width: '24px', height: '24px', borderRadius: '6px' }}
                                items={[{
                                  id: 'quick-close',
                                  label: 'Concluir sem descrição',
                                  icon: <CheckCheck size={15} />,
                                  onSelect: () => onQuickClose(task.id),
                                }]}
                              />
                            </span>
                          )}
                          </div>
                        </td>

                        {/* Coluna do Negócio (Logo ou Iniciais com Tooltip) */}
                        {isVisitsContext && (() => {
                          const vId = task.venueId || task.customProperties?.venueId || (task.leadId ? leads.find(l => l.id === task.leadId)?.venueId : null);
                          const venue = adminState?.venues?.find(v => v.id === vId);
                          const venueName = venue?.name || 'Negócio';
                          const venueLogo = venue?.logoUrl || (venue as any)?.logo_url;
                          const initials = venueName.split(' ').map(w => w[0]).filter(Boolean).slice(0, 2).join('').toUpperCase() || 'UN';
                          const venueColor = vId ? venueAccentMap.get(vId)?.color : undefined;

                          return (
                            <td style={{ padding: '10px 8px', textAlign: 'center' }} title={venueName}>
                              <div style={{
                                width: '30px',
                                height: '30px',
                                borderRadius: '8px',
                                background: venueColor ? `${venueColor}1F` : 'var(--adm-bg-input, #F1F5F9)',
                                border: `2px solid ${venueColor || 'var(--adm-border, #CBD5E1)'}`,
                                display: 'inline-flex',
                                alignItems: 'center',
                                justifyContent: 'center',
                                overflow: 'hidden',
                                margin: '0 auto',
                                boxSizing: 'border-box',
                              }}>
                                {venueLogo ? (
                                  <img loading="lazy" decoding="async" src={venueLogo} alt={venueName} style={{ width: '100%', height: '100%', objectFit: 'contain' }} />
                                ) : (
                                  <span style={{ fontSize: '0.68rem', fontWeight: 800, color: venueColor || 'var(--adm-text-title, #0F172A)' }}>
                                    {initials}
                                  </span>
                                )}
                              </div>
                            </td>
                          );
                        })()}

                        {/* Prazo / Horário */}
                        <td style={{
                          padding: '12px 16px',
                          fontWeight: 700,
                          color: isOverdue ? '#EF4444' : isCompleted ? 'var(--adm-text-muted, #94A3B8)' : 'var(--adm-text-title, #0F172A)',
                          whiteSpace: 'nowrap',
                        }}>
                          <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                            {isOverdue && (
                              <span style={{ width: '6px', height: '6px', borderRadius: '50%', background: '#EF4444' }} />
                            )}
                            <span>{task.dueTime ? `${task.dueTime}${task.endTime ? ` - ${task.endTime}` : ''}` : formatDeadline(task)}</span>
                          </div>
                        </td>

                        {/* Usuário Responsável / SDR (Avatars in Visitas Context) */}
                        {isVisitsContext ? (
                          <td style={{ padding: '10px 16px' }}>
                            <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                              {/* Responsável pelo Atendimento */}
                              <div 
                                title={`Responsável: ${assignedName}`}
                                style={{ display: 'flex', alignItems: 'center', gap: '6px' }}
                              >
                                <img loading="lazy" decoding="async"
                                  src={assignedAvatar}
                                  alt={assignedName}
                                  style={{
                                    width: '26px',
                                    height: '26px',
                                    borderRadius: '50%',
                                    objectFit: 'cover',
                                    border: '1.5px solid var(--brand, #3B82F6)',
                                  }}
                                />
                                <span style={{ fontSize: '0.74rem', fontWeight: 600, color: 'var(--adm-text-title, #334155)', maxWidth: '80px', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                                  {assignedName.split(' ')[0]}
                                </span>
                              </div>

                              {/* SDR Notificador */}
                              {task.customProperties?.sdrAssigneeId && (
                                <div 
                                  title={`SDR Notificador: ${sdrName}`}
                                  style={{ display: 'flex', alignItems: 'center', gap: '4px' }}
                                >
                                  <img loading="lazy" decoding="async"
                                    src={sdrAvatar}
                                    alt={sdrName}
                                    style={{
                                      width: '24px',
                                      height: '24px',
                                      borderRadius: '50%',
                                      objectFit: 'cover',
                                      border: '1.5px solid #D97706',
                                    }}
                                  />
                                  <span style={{ fontSize: '0.68rem', fontWeight: 700, color: '#D97706', background: 'rgba(217, 119, 6, 0.1)', padding: '1px 5px', borderRadius: '4px' }}>
                                    SDR
                                  </span>
                                </div>
                              )}
                            </div>
                          </td>
                        ) : (
                          <td 
                            style={{ padding: '10px 16px', position: 'relative' }}
                            onClick={(e) => {
                              if (isMasterOrAdmin) {
                                e.stopPropagation();
                                setReassignPopoverTaskId(prev => prev === task.id ? null : task.id);
                              }
                            }}
                          >
                            <div 
                              style={{
                                display: 'inline-flex',
                                alignItems: 'center',
                                gap: '8px',
                                padding: '4px 8px',
                                borderRadius: '8px',
                                background: 'var(--adm-bg-surface, #F8FAFC)',
                                border: '1px solid var(--adm-border, #E2E8F0)',
                                cursor: isMasterOrAdmin ? 'pointer' : 'default',
                                transition: 'background-color 0.15s ease, border-color 0.15s ease, color 0.15s ease, box-shadow 0.15s ease, opacity 0.15s ease, transform 0.15s ease',
                              }}
                              title={isMasterOrAdmin ? 'Clique para reatribuir o colaborador responsável' : `Responsável: ${assignedName}`}
                            >
                              <span style={{ fontSize: '0.76rem', fontWeight: 700, color: 'var(--adm-text-title, #334155)', maxWidth: '105px', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                                {assignedName}
                              </span>
                              <img loading="lazy" decoding="async"
                                src={assignedAvatar}
                                alt={assignedName}
                                style={{
                                  width: '24px',
                                  height: '24px',
                                  borderRadius: '50%',
                                  objectFit: 'cover',
                                  border: '1.5px solid var(--brand, #14A9D7)',
                                  flexShrink: 0,
                                }}
                              />
                              {isMasterOrAdmin && <ChevronDown size={11} color="var(--adm-text-muted, #94A3B8)" />}
                            </div>

                            {/* Reassignment Popover */}
                            {reassignPopoverTaskId === task.id && isMasterOrAdmin && (
                              <div
                                onClick={(e) => e.stopPropagation()}
                                style={{
                                  position: 'absolute',
                                  top: '100%',
                                  left: '16px',
                                  zIndex: 100,
                                  marginTop: '4px',
                                  background: 'var(--adm-bg-card, #FFFFFF)',
                                  border: '1px solid var(--adm-border, #CBD5E1)',
                                  borderRadius: '10px',
                                  boxShadow: '0 10px 25px -5px rgba(0,0,0,0.15)',
                                  padding: '6px',
                                  minWidth: '180px',
                                  maxHeight: '220px',
                                  overflowY: 'auto',
                                }}
                              >
                                <div style={{ fontSize: '0.68rem', fontWeight: 800, color: 'var(--adm-text-muted, #94A3B8)', padding: '4px 8px', textTransform: 'uppercase' }}>
                                  Reatribuir Tarefa
                                </div>
                                {collaboratorsOfVenues(collaborators, task.venueId || unitId).map(c => {
                                  const isCur = (task.assignedToIds || []).includes(c.id);
                                  return (
                                    <div
                                      key={c.id}
                                      onClick={() => {
                                        if (onReassignTask) onReassignTask(task.id, c.id);
                                        else if (adminState?.updateTask) adminState.updateTask(task.id, { assignedToIds: [c.id] });
                                        setReassignPopoverTaskId(null);
                                      }}
                                      style={{
                                        display: 'flex',
                                        alignItems: 'center',
                                        gap: '8px',
                                        padding: '6px 8px',
                                        borderRadius: '6px',
                                        cursor: 'pointer',
                                        background: isCur ? 'rgba(var(--brand-rgb, 20, 169, 215), 0.1)' : 'transparent',
                                        fontSize: '0.75rem',
                                        fontWeight: isCur ? 700 : 500,
                                        color: isCur ? 'var(--brand, #14A9D7)' : 'var(--adm-text-title, #334155)',
                                      }}
                                      onMouseEnter={(e) => {
                                        if (!isCur) e.currentTarget.style.background = 'var(--adm-bg-surface, #F1F5F9)';
                                      }}
                                      onMouseLeave={(e) => {
                                        if (!isCur) e.currentTarget.style.background = 'transparent';
                                      }}
                                    >
                                      <img loading="lazy" decoding="async"
                                        src={c.avatarUrl || `https://ui-avatars.com/api/?name=${encodeURIComponent(c.name)}`}
                                        alt={c.name}
                                        style={{ width: '20px', height: '20px', borderRadius: '50%', objectFit: 'cover' }}
                                      />
                                      <span style={{ flex: 1, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                                        {c.name}
                                      </span>
                                    </div>
                                  );
                                })}
                              </div>
                            )}
                          </td>
                        )}

                        {/* Objeto / Tarefa / Família */}
                        <td style={{ padding: '12px 16px' }}>
                          <div style={{ fontWeight: 800, color: 'var(--adm-text-title, #0F172A)', fontSize: '0.82rem', lineHeight: 1.3, textDecoration: isCompleted ? 'line-through' : 'none' }}>
                            {sanitizeTaskTitle(task.title)}
                          </div>
                          {leadOrTargetName && (
                            <div style={{ fontSize: '0.72rem', color: 'var(--adm-text-muted, #64748B)', marginTop: '2px', fontWeight: 500 }}>
                              {leadOrTargetName}
                            </div>
                          )}

                          {/* Badge de Remarcado com Navegação Dinâmica */}
                          {isRescheduled && (
                            <div style={{ marginTop: '5px' }}>
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  if (rescheduledToDate) navigateToDate(rescheduledToDate);
                                }}
                                style={{
                                  display: 'inline-flex',
                                  alignItems: 'center',
                                  gap: '5px',
                                  padding: '2px 8px',
                                  borderRadius: '6px',
                                  background: '#F5F3FF',
                                  border: '1px solid #DDD6FE',
                                  color: '#7C3AED',
                                  fontSize: '0.68rem',
                                  fontWeight: 700,
                                  cursor: rescheduledToDate ? 'pointer' : 'default',
                                  transition: 'background-color 0.15s ease, border-color 0.15s ease, color 0.15s ease, box-shadow 0.15s ease, opacity 0.15s ease, transform 0.15s ease',
                                }}
                                title={rescheduledToDate ? `Clique para ir até a data remarcada: ${formattedRescheduledDate}` : 'Compromisso remarcado'}
                              >
                                <RotateCw size={11} />
                                <span>{formattedRescheduledDate ? `Remarcado para ${formattedRescheduledDate}` : 'Remarcado'}</span>
                                {rescheduledToDate && <ExternalLink size={10} style={{ marginLeft: '2px' }} />}
                              </button>
                            </div>
                          )}

                          {/* Badge de Cancelado */}
                          {isCancelled && !isRescheduled && (
                            <div style={{ marginTop: '5px' }}>
                              <span
                                style={{
                                  display: 'inline-flex',
                                  alignItems: 'center',
                                  gap: '4px',
                                  padding: '2px 8px',
                                  borderRadius: '6px',
                                  background: '#FEF2F2',
                                  border: '1px solid #FECACA',
                                  color: '#EF4444',
                                  fontSize: '0.68rem',
                                  fontWeight: 700,
                                }}
                              >
                                <XCircle size={11} />
                                <span>Cancelado</span>
                              </span>
                            </div>
                          )}
                        </td>

                        {/* Tipo de Tarefa */}
                        <td style={{ padding: '12px 14px' }}>
                          <span style={{
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: '5px',
                            padding: '3px 8px',
                            borderRadius: '6px',
                            background: theme.badgeBg,
                            border: `1px solid ${theme.badgeBorder}`,
                            fontSize: '0.72rem',
                            fontWeight: 700,
                            color: theme.badgeText,
                            whiteSpace: 'nowrap',
                          }}>
                            {renderTaskTypeIcon(theme.category, 12, theme.primaryColor)}
                            <span>{theme.label}</span>
                          </span>
                        </td>

                        {/* VISITAS & DEGUSTAÇÕES SPECIFIC COLUMNS */}
                        {isVisitsContext && visitData && (
                          <>
                            {/* Confirmação 1 */}
                            <td style={{ padding: '12px 14px' }}>
                              <span 
                                title={visitData.eval1.tooltip}
                                style={{
                                  display: 'inline-flex',
                                  alignItems: 'center',
                                  gap: '4px',
                                  padding: '3px 8px',
                                  borderRadius: '6px',
                                  fontSize: '0.70rem',
                                  fontWeight: 700,
                                  background: visitData.eval1.status === 'positive' ? '#ECFDF5' : visitData.eval1.status === 'negative' ? '#FEF2F2' : visitData.eval1.status === 'impossible' ? 'rgba(148, 163, 184, 0.15)' : visitData.eval1.status === 'disabled' ? 'rgba(100, 116, 139, 0.08)' : '#FFFBEB',
                                  color: visitData.eval1.status === 'positive' ? '#047857' : visitData.eval1.status === 'negative' ? '#B91C1C' : visitData.eval1.status === 'impossible' ? '#475569' : visitData.eval1.status === 'disabled' ? '#94A3B8' : '#B45309',
                                  border: `1px solid ${visitData.eval1.status === 'positive' ? '#A7F3D0' : visitData.eval1.status === 'negative' ? '#FECACA' : visitData.eval1.status === 'impossible' ? '#CBD5E1' : visitData.eval1.status === 'disabled' ? '#E2E8F0' : '#FDE68A'}`,
                                  cursor: 'help',
                                  whiteSpace: 'nowrap',
                                }}
                              >
                                {visitData.eval1.status === 'positive' && <CheckCircle2 size={12} />}
                                {visitData.eval1.status === 'negative' && <XCircle size={12} />}
                                {visitData.eval1.status === 'pending' && <Clock size={12} />}
                                <span>{visitData.eval1.label}</span>
                              </span>
                            </td>

                            {/* Confirmação 2 */}
                            <td style={{ padding: '12px 14px' }}>
                              <span 
                                title={visitData.eval2.tooltip}
                                style={{
                                  display: 'inline-flex',
                                  alignItems: 'center',
                                  gap: '4px',
                                  padding: '3px 8px',
                                  borderRadius: '6px',
                                  fontSize: '0.70rem',
                                  fontWeight: 700,
                                  background: visitData.eval2.status === 'positive' ? '#ECFDF5' : visitData.eval2.status === 'negative' ? '#FEF2F2' : visitData.eval2.status === 'impossible' ? 'rgba(148, 163, 184, 0.15)' : visitData.eval2.status === 'disabled' ? 'rgba(100, 116, 139, 0.08)' : '#FFFBEB',
                                  color: visitData.eval2.status === 'positive' ? '#047857' : visitData.eval2.status === 'negative' ? '#B91C1C' : visitData.eval2.status === 'impossible' ? '#475569' : visitData.eval2.status === 'disabled' ? '#94A3B8' : '#B45309',
                                  border: `1px solid ${visitData.eval2.status === 'positive' ? '#A7F3D0' : visitData.eval2.status === 'negative' ? '#FECACA' : visitData.eval2.status === 'impossible' ? '#CBD5E1' : visitData.eval2.status === 'disabled' ? '#E2E8F0' : '#FDE68A'}`,
                                  cursor: 'help',
                                  whiteSpace: 'nowrap',
                                }}
                              >
                                {visitData.eval2.status === 'positive' && <CheckCircle2 size={12} />}
                                {visitData.eval2.status === 'negative' && <XCircle size={12} />}
                                {visitData.eval2.status === 'pending' && <Clock size={12} />}
                                <span>{visitData.eval2.label}</span>
                              </span>
                            </td>

                            {/* Confirmação de Presença */}
                            <td style={{ padding: '12px 16px' }}>
                              <span style={{
                                display: 'inline-flex',
                                alignItems: 'center',
                                gap: '6px',
                                padding: '4px 9px',
                                borderRadius: '7px',
                                fontSize: '0.72rem',
                                fontWeight: 800,
                                background: visitData.presenceStatus.bg,
                                color: visitData.presenceStatus.text,
                                border: `1px solid ${visitData.presenceStatus.border}`,
                                whiteSpace: 'nowrap',
                              }}>
                                {visitData.presenceStatus.icon}
                                <span>{visitData.presenceStatus.label}</span>
                              </span>
                            </td>
                          </>
                        )}

                        {/* Resultado / Resolução (apenas para outros contextos) */}
                        {!isVisitsContext && (
                          <>
                            <td style={{
                              padding: '12px 16px',
                              color: task.resolution ? 'var(--adm-text-title, #0F172A)' : 'var(--adm-text-muted, #94A3B8)',
                              fontStyle: task.resolution ? 'normal' : 'italic',
                              maxWidth: '280px',
                              overflow: 'hidden',
                              textOverflow: 'ellipsis',
                              whiteSpace: 'nowrap',
                            }}>
                              {task.resolution || 'Sem resolução registrada'}
                            </td>

                            {/* Ações / Botão "Ver" no Bloco de Notas */}
                            <td 
                              style={{ padding: '10px 14px', textAlign: 'right', whiteSpace: 'nowrap' }} 
                              onClick={(e) => e.stopPropagation()}
                            >
                              <button
                                type="button"
                                onClick={() => {
                                  if (onOpenNotepad) onOpenNotepad(task);
                                  else onOpenTask(task);
                                }}
                                style={{
                                  display: 'inline-flex',
                                  alignItems: 'center',
                                  gap: '5px',
                                  padding: '5px 12px',
                                  borderRadius: '8px',
                                  background: 'var(--adm-bg-surface, #F8FAFC)',
                                  border: '1px solid var(--adm-border, #CBD5E1)',
                                  color: 'var(--adm-text-title, #334155)',
                                  fontSize: '0.74rem',
                                  fontWeight: 700,
                                  cursor: 'pointer',
                                  transition: 'background-color 0.15s ease, border-color 0.15s ease, color 0.15s ease, box-shadow 0.15s ease, opacity 0.15s ease, transform 0.15s ease',
                                  boxShadow: '0 1px 2px rgba(0,0,0,0.03)',
                                }}
                                onMouseEnter={(e) => {
                                  e.currentTarget.style.borderColor = 'var(--brand, #14A9D7)';
                                  e.currentTarget.style.color = 'var(--brand, #14A9D7)';
                                }}
                                onMouseLeave={(e) => {
                                  e.currentTarget.style.borderColor = 'var(--adm-border, #CBD5E1)';
                                  e.currentTarget.style.color = 'var(--adm-text-title, #334155)';
                                }}
                                title="Abrir detalhes no Bloco de Notas Inteligente"
                              >
                                <Eye size={12} />
                                <span>Ver</span>
                              </button>
                            </td>
                          </>
                        )}
                      </tr>
                    );
                  })}

                </React.Fragment>
              );
            })
          )}
          </tbody>
        </table>
      </div>
    </div>
  </div>
  );
};
