import { DateRangeField, Select , MonthYearSwitcher, Switch, Checkbox } from '../ui';
import { getAppointmentTheme } from '../../utils/appointmentTheme';
import { toast } from 'sonner';
import { formatMonthYear } from '../ui';
import { getTodayLocalStr } from '../../utils/dateUtils';
import React, { useState, useMemo, useEffect, useRef } from 'react';
import { 
  X, Calendar, Trash2, ShieldAlert, Sparkles,
  Check, Copy, ChevronLeft, ChevronRight,
  Plus, Building2, UtensilsCrossed,
  Repeat, CalendarRange, ArrowRight, ArrowLeft, ArrowUp, ArrowDown,
  Edit3, CheckCircle2, AlertCircle, RotateCcw,
  Users, UserCheck, Send, Search, LayoutGrid
} from 'lucide-react';
import { useAdminState } from '../../context/AdminStateContext';
import { generateUuid } from '../../utils/uuid';
import type { 
  VenueAgendaConfig, 
  AgendaRecurringRule, 
  AgendaDaySchedule,
  AgendaBlockRule,
  AgendaBlockDayConfig,
  AgendaDateOverride,
  CommercialCommitmentType,
  Collaborator
} from '../../types/admin';
import { 
  DEFAULT_VISITS_RULE, 
  DEFAULT_TASTINGS_RULE,
  generateSlotsFromRange,
  agendaAvailabilityService 
} from '../../services/agendaAvailabilityService';

interface AdminAgendaAvailabilityModalProps {
  venueId?: string;
  initialType?: CommercialCommitmentType;
  onClose: () => void;
  onSaved?: () => void;
}

const DAYS_OF_WEEK = [
  { id: 1, label: 'Segunda-feira', short: 'Seg' },
  { id: 2, label: 'Terça-feira', short: 'Ter' },
  { id: 3, label: 'Quarta-feira', short: 'Qua' },
  { id: 4, label: 'Quinta-feira', short: 'Qui' },
  { id: 5, label: 'Sexta-feira', short: 'Sex' },
  { id: 6, label: 'Sábado', short: 'Sáb' },
  { id: 0, label: 'Domingo', short: 'Dom' },
];

const DURATION_OPTIONS = [
  { value: 30, label: '30 minutos' },
  { value: 45, label: '45 minutos' },
  { value: 60, label: '1 hora' },
  { value: 90, label: '1h 30 min' },
  { value: 120, label: '2 horas' },
];


interface ToggleSwitchProps {
  checked: boolean;
  onChange: (val: boolean) => void;
  disabled?: boolean;
  activeColor?: string;
  size?: 'sm' | 'md';
}

const ToggleSwitch: React.FC<ToggleSwitchProps> = ({ checked, onChange, disabled = false, activeColor = '#10B981', size = 'md' }) => (
  <Switch checked={checked} onChange={e => { e.stopPropagation(); onChange(e.target.checked); }} disabled={disabled} color={activeColor} size={size} />
);

interface OverviewRowProps {
  icon: React.ReactNode;
  color: string;
  title: string;
  description: React.ReactNode;
  badge?: string;
  active?: boolean;
  control?: React.ReactNode;
  actionLabel?: string;
  onOpen?: () => void;
}

/** Linha da visão geral do planejamento: ícone, título, resumo, interruptor opcional e ação de abrir. */
const OverviewRow: React.FC<OverviewRowProps> = ({ icon, color, title, description, badge, active, control, actionLabel, onOpen }) => (
  <div style={{
    background: 'var(--adm-bg-card)', borderRadius: '12px', padding: '14px 18px', display: 'flex', alignItems: 'center', gap: '14px',
    border: `1.5px solid ${active ? color : 'var(--adm-border, #E2E8F0)'}`,
    boxShadow: active ? `0 4px 16px ${color}1a` : '0 1px 4px rgba(0,0,0,0.03)', transition: 'background-color 0.2s ease, border-color 0.2s ease, color 0.2s ease, box-shadow 0.2s ease, opacity 0.2s ease, transform 0.2s ease',
  }}>
    <div style={{
      width: '40px', height: '40px', borderRadius: '10px', flexShrink: 0, display: 'flex', alignItems: 'center', justifyContent: 'center',
      background: active ? `${color}18` : `${color}10`, color,
    }}>
      {icon}
    </div>
    <div style={{ flex: 1, minWidth: 0 }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: '10px', marginBottom: '3px', flexWrap: 'wrap' }}>
        <span style={{ fontSize: '0.96rem', fontWeight: 800, color: 'var(--adm-text-title, #0F172A)' }}>{title}</span>
        {badge && (
          <span style={{ fontSize: '0.68rem', fontWeight: 800, padding: '2px 8px', borderRadius: '12px', background: `${color}14`, color, border: `1px solid ${color}33` }}>
            {badge}
          </span>
        )}
      </div>
      <p style={{ margin: 0, fontSize: '0.78rem', color: 'var(--adm-text-muted)', lineHeight: 1.45 }}>{description}</p>
    </div>
    {control}
    {onOpen && (
      <button
        type="button"
        onClick={onOpen}
        style={{
          display: 'inline-flex', alignItems: 'center', gap: '6px', padding: '7px 12px', borderRadius: '8px', flexShrink: 0,
          border: '1px solid var(--adm-border)', background: 'var(--adm-bg-input)', color: 'var(--adm-text-body)', fontSize: '0.76rem', fontWeight: 700, cursor: 'pointer',
        }}
      >
        <span>{actionLabel || 'Abrir'}</span>
        <ChevronRight size={14} color="#64748B" />
      </button>
    )}
  </div>
);

export const AdminAgendaAvailabilityModal: React.FC<AdminAgendaAvailabilityModalProps> = ({
  venueId,
  initialType = 'visit',
  onClose,
  onSaved,
}) => {
  const { 
    venues, 
    activeVenueId,
    venueAgendaConfigs, 
    updateVenueAgendaConfig,
    tasks,
    updateTask,
    collaborators
  } = useAdminState();

  const [selectedVenueId, setSelectedVenueId] = useState<string>(() => {
    if (venueId && venueId !== 'all') return venueId;
    if (activeVenueId && activeVenueId !== 'all') return activeVenueId;
    return venues[0]?.id || '';
  });

  const [activeType, setActiveType] = useState<CommercialCommitmentType>(() => {
    return initialType || 'visit';
  });

  const existingConfig = venueAgendaConfigs.find(c => c.venueId === selectedVenueId) 
    || agendaAvailabilityService.getDefaultConfig(selectedVenueId);

  // Modo ativo dentro da Etapa 3: 'hub', 'recurring', 'block', 'override', 'closers'
  const [activeMode, setActiveMode] = useState<'hub' | 'recurring' | 'block' | 'override' | 'closers'>('hub');

  // Distribuição de Closers (Split)
  const [closerDistributionMode, setCloserDistributionMode] = useState<'manual' | 'round_robin'>(() => existingConfig.closerDistributionMode || 'round_robin');
  const [closerIds, setCloserIds] = useState<string[]>(() => existingConfig.closerIds || []);
  const [closerNextIndex, setCloserNextIndex] = useState<number>(() => existingConfig.closerNextIndex ?? 0);
  const [closerAutoNotify, setCloserAutoNotify] = useState<boolean>(() => existingConfig.closerAutoNotify !== false);
  const [isAddCloserDropdownOpen, setIsAddCloserDropdownOpen] = useState(false);
  const [closerDropdownSearch, setCloserDropdownSearch] = useState('');

  // Helper para exibir exclusivamente o Cargo configurado do colaborador (nunca nível de acesso como "admin")
  const getCollaboratorJobTitle = (c?: Collaborator | null): string => {
    if (!c) return '';
    return ((c.customJobTitle || (c as any).roleTitle || '') as string).trim();
  };

  // Colaboradores elegíveis vinculados à unidade: exclui Dev e Financeiro; mantém CRM / SDR / Closer / Comercial / Admin / Master
  const availableClosers = useMemo(() => {
    return (collaborators || []).filter(c => {
      if (c.active === false) return false;
      if ((c as any).isDev) return false;
      if (c.role === 'financeiro' || c.department === 'financeiro') return false;
      const cVenues = (c.venueIds && c.venueIds.length > 0)
        ? c.venueIds
        : (c.venueId && c.venueId !== 'all' ? [c.venueId] : []);
      if (cVenues.length > 0 && selectedVenueId !== 'all') {
        if (!cVenues.includes(selectedVenueId)) return false;
      }
      const roleStr = (c.role || '').toLowerCase();
      return Boolean(
        c.sectors?.includes('comercial') ||
        (c as any).primarySector === 'comercial' ||
        c.department === 'comercial' ||
        roleStr === 'crm' ||
        roleStr === 'sdr' ||
        roleStr.includes('closer') ||
        roleStr.includes('comercial') ||
        roleStr.includes('commercial') ||
        roleStr.includes('admin') ||
        roleStr.includes('master')
      );
    });
  }, [collaborators, selectedVenueId]);

  // Modo de Edição vs Leitura da Recorrência Semanal (por padrão entra em LEITURA)
  const [isEditingRecurring, setIsEditingRecurring] = useState(false);
  const [showRecurringConfirmModal, setShowRecurringConfirmModal] = useState(false);

  // Sub-estados para Bloco (Lista vs Editor)
  const [blockViewMode, setBlockViewMode] = useState<'list' | 'editor'>('list');
  const [editingBlockId, setEditingBlockId] = useState<string | null>(null);
  const [blockCreationStep, setBlockCreationStep] = useState<1 | 2>(1);
  const [newBlockTitle, setNewBlockTitle] = useState('');
  const [newBlockStart, setNewBlockStart] = useState('');
  const [newBlockEnd, setNewBlockEnd] = useState('');
  const [newBlockDefaultStartTime, setNewBlockDefaultStartTime] = useState('09:00');
  const [newBlockDefaultEndTime, setNewBlockDefaultEndTime] = useState('18:00');
  const [newBlockDuration, setNewBlockDuration] = useState(60);
  // Mapa de configuração individual por data dentro do bloco
  const [blockDaysConfig, setBlockDaysConfig] = useState<Record<string, AgendaBlockDayConfig>>({});
  const [selectedBlockDate, setSelectedBlockDate] = useState<string>('');
  const [blockCalendarMonth, setBlockCalendarMonth] = useState<Date>(() => new Date());

  // Toast de sucesso para salvar alterações
  const [saveSuccessToast, setSaveSuccessToast] = useState(false);

  // Estados da Configuração por Data em Split-View (100% Livre)
  const [overrideCalendarMonth, setOverrideCalendarMonth] = useState<Date>(() => new Date());
  const [selectedOverrideDate, setSelectedOverrideDate] = useState<string>(() => getTodayLocalStr());

  // Sub-estados para Data Específica / Overrides com duração, vagas e pax por data
  const [overrideIsBlocked, setOverrideIsBlocked] = useState(true);
  const [overrideReason, setOverrideReason] = useState('');
  const [overrideStartTime, setOverrideStartTime] = useState('09:00');
  const [overrideEndTime, setOverrideEndTime] = useState('18:00');
  const [overrideDuration, setOverrideDuration] = useState(60);
  const [overrideMaxConcurrent, setOverrideMaxConcurrent] = useState(3);
  const [overrideMaxPax, setOverrideMaxPax] = useState(15);

  // Regras de Visitas e Degustações com preservação integral de isFreeMode e enabled
  const [visitsRule, setVisitsRule] = useState<AgendaRecurringRule>(() => ({
    ...DEFAULT_VISITS_RULE,
    ...(existingConfig.visitsRule || {}),
    enabled: existingConfig.visitsRule?.enabled ?? true,
    isFreeMode: Boolean(existingConfig.visitsRule?.isFreeMode),
  }));

  const [tastingsRule, setTastingsRule] = useState<AgendaRecurringRule>(() => ({
    ...DEFAULT_TASTINGS_RULE,
    ...(existingConfig.tastingsRule || {}),
    enabled: existingConfig.tastingsRule?.enabled ?? true,
    isFreeMode: Boolean(existingConfig.tastingsRule?.isFreeMode),
  }));

  // Sincroniza regras quando seleciona outra casa no fluxo
  useEffect(() => {
    const fresh = venueAgendaConfigs.find(c => c.venueId === selectedVenueId) 
      || agendaAvailabilityService.getDefaultConfig(selectedVenueId);
    setVisitsRule({
      ...DEFAULT_VISITS_RULE,
      ...(fresh.visitsRule || {}),
      enabled: fresh.visitsRule?.enabled ?? true,
      isFreeMode: Boolean(fresh.visitsRule?.isFreeMode),
    });
    setTastingsRule({
      ...DEFAULT_TASTINGS_RULE,
      ...(fresh.tastingsRule || {}),
      enabled: fresh.tastingsRule?.enabled ?? true,
      isFreeMode: Boolean(fresh.tastingsRule?.isFreeMode),
    });
    setBlockRules(fresh.blockRules || []);
    setDateOverrides(fresh.dateOverrides || []);
    setCloserDistributionMode(fresh.closerDistributionMode || 'round_robin');
    setCloserIds(fresh.closerIds || []);
    setCloserNextIndex(fresh.closerNextIndex ?? 0);
    setCloserAutoNotify(fresh.closerAutoNotify !== false);
  }, [selectedVenueId, venueAgendaConfigs]);

  // Blocos por Período
  const [blockRules, setBlockRules] = useState<AgendaBlockRule[]>(() => existingConfig.blockRules || []);

  // Bloqueios e Exceções Pontuais
  const [dateOverrides, setDateOverrides] = useState<AgendaDateOverride[]>(() => existingConfig.dateOverrides || []);


  // Modal de Conflito de Bloqueio
  const [conflictModalData, setConflictModalData] = useState<{
    targetDate: string;
    affectedTasks: any[];
    onConfirm: () => void;
  } | null>(null);

  const [isSaving, setIsSaving] = useState(false);

  const currentRule = activeType === 'visit' ? visitsRule : tastingsRule;
  const setCurrentRule = activeType === 'visit' ? setVisitsRule : setTastingsRule;
  const theme = getAppointmentTheme(activeType);
  const themeColor = theme.color;
  const themeSoft = theme.soft;

  type PlanningMode = 'hub' | 'recurring' | 'block' | 'override' | 'closers';
  // Instantâneo das regras ao abrir a grade semanal: "Descartar" volta a ele (antes "Cancelar edição" mantinha as mudanças)
  const recurringSnapshotRef = useRef<{ visits: AgendaRecurringRule; tastings: AgendaRecurringRule } | null>(null);

  const openMode = (mode: PlanningMode) => {
    if (mode === 'block') setBlockViewMode('list');
    if (mode === 'recurring' && activeMode !== 'recurring') {
      recurringSnapshotRef.current = { visits: visitsRule, tastings: tastingsRule };
    }
    setIsEditingRecurring(mode === 'recurring');
    setActiveMode(mode);
  };

  const discardRecurringChanges = () => {
    const snap = recurringSnapshotRef.current;
    if (snap) {
      setVisitsRule(snap.visits);
      setTastingsRule(snap.tastings);
    }
    openMode('hub');
  };

  // Auto-Save reativo ao alternar o Modo Livre no Hub
  const handleToggleFreeModeAutoSave = async (willBeFree: boolean) => {
    const updatedRule: AgendaRecurringRule = {
      ...currentRule,
      isFreeMode: willBeFree,
      // Se ligar Modo Livre, suspende a grade fixa semanal; se desligar, reativa a grade
      enabled: willBeFree ? false : (currentRule.enabled !== false),
    };
    setCurrentRule(updatedRule);

    const updatedConfig: VenueAgendaConfig = {
      ...existingConfig,
      venueId: selectedVenueId,
      visitsRule: activeType === 'visit' ? updatedRule : visitsRule,
      tastingsRule: activeType === 'tasting' ? updatedRule : tastingsRule,
      blockRules,
      dateOverrides,
      updatedAt: new Date().toISOString(),
    };

    await updateVenueAgendaConfig(updatedConfig);
    setSaveSuccessToast(true);
    setTimeout(() => setSaveSuccessToast(false), 2000);
  };

  // Auto-Save reativo ao alternar a Recorrência Semanal no Hub
  const handleToggleRecurringAutoSave = async (willBeActive: boolean) => {
    const updatedRule: AgendaRecurringRule = {
      ...currentRule,
      enabled: willBeActive,
      // Se ligar a grade semanal, desliga o Modo Livre
      isFreeMode: willBeActive ? false : Boolean(currentRule.isFreeMode),
    };
    setCurrentRule(updatedRule);

    const updatedConfig: VenueAgendaConfig = {
      ...existingConfig,
      venueId: selectedVenueId,
      visitsRule: activeType === 'visit' ? updatedRule : visitsRule,
      tastingsRule: activeType === 'tasting' ? updatedRule : tastingsRule,
      blockRules,
      dateOverrides,
      updatedAt: new Date().toISOString(),
    };

    await updateVenueAgendaConfig(updatedConfig);
    setSaveSuccessToast(true);
    setTimeout(() => setSaveSuccessToast(false), 2000);
  };

  // Atualiza campo individual de um dia na Recorrência Semanal
  const handleUpdateDayScheduleField = (
    dayId: number,
    field: 'startTime' | 'endTime' | 'slotDurationMinutes' | 'maxConcurrentPerSlot' | 'maxPaxPerSlot',
    value: any
  ) => {
    if (!isEditingRecurring) return;
    setCurrentRule(prev => {
      const currentSchedule = prev.daySchedules?.[dayId] || {
        dayOfWeek: dayId,
        enabled: true,
        startTime: activeType === 'visit' ? '09:00' : '19:00',
        endTime: activeType === 'visit' ? '18:00' : '22:00',
        slotDurationMinutes: prev.durationMinutes || 60,
        maxConcurrentPerSlot: prev.maxConcurrentPerSlot || 1,
        maxPaxPerSlot: prev.maxPaxPerSlot || 5,
      };

      const updated = {
        ...currentSchedule,
        [field]: value,
      };

      const dur = field === 'slotDurationMinutes' ? Number(value) : (updated.slotDurationMinutes || prev.durationMinutes || 60);
      updated.slotDurationMinutes = dur;
      updated.timeSlots = generateSlotsFromRange(updated.startTime, updated.endTime, dur);

      return {
        ...prev,
        daySchedules: {
          ...(prev.daySchedules || {}),
          [dayId]: updated,
        },
      };
    });
  };



  // Alterna ativação de um dia da semana na regra recorrente
  const handleToggleDay = (dayId: number) => {
    if (!isEditingRecurring) return;
    setCurrentRule(prev => {
      const isEnabled = prev.enabledDays.includes(dayId);
      const nextEnabledDays = isEnabled 
        ? prev.enabledDays.filter(d => d !== dayId)
        : [...prev.enabledDays, dayId].sort();

      const existingDaySchedule = prev.daySchedules?.[dayId] || {
        dayOfWeek: dayId,
        enabled: !isEnabled,
        startTime: activeType === 'visit' ? '09:00' : '19:00',
        endTime: activeType === 'visit' ? '18:00' : '22:00',
        slotDurationMinutes: prev.durationMinutes,
      };

      const calculatedSlots = !isEnabled 
        ? generateSlotsFromRange(existingDaySchedule.startTime, existingDaySchedule.endTime, prev.durationMinutes)
        : [];

      return {
        ...prev,
        enabledDays: nextEnabledDays,
        daySchedules: {
          ...(prev.daySchedules || {}),
          [dayId]: {
            ...existingDaySchedule,
            enabled: !isEnabled,
            timeSlots: calculatedSlots,
          },
        },
      };
    });
  };

  // Atualiza horário de um dia da semana
  const handleUpdateDayTime = (dayId: number, field: 'startTime' | 'endTime', value: string) => {
    if (!isEditingRecurring) return;
    setCurrentRule(prev => {
      const currentSchedule = prev.daySchedules?.[dayId] || {
        dayOfWeek: dayId,
        enabled: true,
        startTime: activeType === 'visit' ? '09:00' : '19:00',
        endTime: activeType === 'visit' ? '18:00' : '22:00',
        slotDurationMinutes: prev.durationMinutes,
      };

      const updated = {
        ...currentSchedule,
        [field]: value,
      };

      updated.timeSlots = generateSlotsFromRange(updated.startTime, updated.endTime, prev.durationMinutes);

      return {
        ...prev,
        daySchedules: {
          ...(prev.daySchedules || {}),
          [dayId]: updated,
        },
      };
    });
  };

  // Copia a configuração completa (horários, duração, vagas e pax) de um dia para todos os demais dias ativos
  const handleCopyDayScheduleToAll = (sourceDayId: number) => {
    if (!isEditingRecurring) return;
    const source = currentRule.daySchedules?.[sourceDayId] || {
      dayOfWeek: sourceDayId,
      enabled: true,
      startTime: activeType === 'visit' ? '09:00' : '19:00',
      endTime: activeType === 'visit' ? '18:00' : '22:00',
      slotDurationMinutes: currentRule.durationMinutes || 60,
      maxConcurrentPerSlot: currentRule.maxConcurrentPerSlot || 1,
      maxPaxPerSlot: currentRule.maxPaxPerSlot || 5,
    };

    setCurrentRule(prev => {
      const nextSchedules: Record<number, AgendaDaySchedule> = { ...(prev.daySchedules || {}) };
      prev.enabledDays.forEach(dayId => {
        nextSchedules[dayId] = {
          ...source,
          dayOfWeek: dayId,
          enabled: true,
        };
      });

      return {
        ...prev,
        daySchedules: nextSchedules,
      };
    });
  };

  // Iniciar criação ou edição de bloco
  const handleStartCreateBlock = () => {
    setEditingBlockId(null);
    setNewBlockTitle('');
    setNewBlockStart('');
    setNewBlockEnd('');
    setNewBlockDefaultStartTime(activeType === 'visit' ? '09:00' : '19:00');
    setNewBlockDefaultEndTime(activeType === 'visit' ? '18:00' : '22:00');
    setNewBlockDuration(currentRule.durationMinutes || 60);
    setBlockDaysConfig({});
    setSelectedBlockDate('');
    setBlockCreationStep(1);
    setBlockViewMode('editor');
  };

  const handleStartEditBlock = (block: AgendaBlockRule) => {
    setEditingBlockId(block.id);
    setNewBlockTitle(block.title || '');
    setNewBlockStart(block.startDate || '');
    setNewBlockEnd(block.endDate || '');
    setNewBlockDuration(block.durationMinutes || currentRule.durationMinutes || 60);
    
    // Constrói configuração dos dias a partir dos dados do bloco
    const initialDaysConfig: Record<string, AgendaBlockDayConfig> = {};
    const [y1, m1, d1] = block.startDate.split('-').map(Number);
    const [y2, m2, d2] = block.endDate.split('-').map(Number);
    const start = new Date(y1, m1 - 1, d1);
    const end = new Date(y2, m2 - 1, d2);

    for (let d = new Date(start); d <= end; d.setDate(d.getDate() + 1)) {
      const dateStr = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
      const savedDateCfg = block.dateSchedules?.[dateStr];
      if (savedDateCfg) {
        initialDaysConfig[dateStr] = {
          ...savedDateCfg,
          isConfigured: true,
        };
      } else {
        const dayOfWeek = d.getDay();
        const isEnabled = block.enabledDays?.includes(dayOfWeek) ?? true;
        const sTime = block.timeSlots?.[0] || (activeType === 'visit' ? '09:00' : '19:00');
        const eTime = block.timeSlots?.[block.timeSlots.length - 1] || (activeType === 'visit' ? '18:00' : '22:00');
        const dur = block.durationMinutes || currentRule.durationMinutes || 60;
        initialDaysConfig[dateStr] = {
          enabled: isEnabled,
          isConfigured: true,
          startTime: sTime,
          endTime: eTime,
          durationMinutes: dur,
          maxConcurrentPerSlot: block.maxConcurrentPerSlot || currentRule.maxConcurrentPerSlot || 3,
          maxPaxPerSlot: block.maxPaxPerSlot || currentRule.maxPaxPerSlot || 15,
          timeSlots: generateSlotsFromRange(sTime, eTime, dur),
        };
      }
    }

    setBlockDaysConfig(initialDaysConfig);
    setSelectedBlockDate(block.startDate);
    setBlockCalendarMonth(new Date(y1, m1 - 1, 1));
    setBlockCreationStep(2);
    setBlockViewMode('editor');
  };

  // Avançar para o Passo 2 da Criação do Bloco (Calendário Split-View do Período)
  const handleAdvanceBlockStep = () => {
    if (!newBlockStart || !newBlockEnd) {
      toast.warning('Selecione data de início e término para o bloco.');
      return;
    }
    if (newBlockStart > newBlockEnd) {
      toast.warning('A data de início deve ser anterior ou igual à data de término.');
      return;
    }

    // Inicializa os dias com isConfigured = false (BRANCOS por padrão)
    const initialConfig: Record<string, AgendaBlockDayConfig> = {};
    const [y1, m1, d1] = newBlockStart.split('-').map(Number);
    const [y2, m2, d2] = newBlockEnd.split('-').map(Number);
    const start = new Date(y1, m1 - 1, d1);
    const end = new Date(y2, m2 - 1, d2);

    for (let d = new Date(start); d <= end; d.setDate(d.getDate() + 1)) {
      const dateStr = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
      const dur = newBlockDuration || 60;
      initialConfig[dateStr] = {
        enabled: false, // Áudio 6: Datas desativadas por padrão no bloco
        isConfigured: false, // Inicia branco (não configurado)
        startTime: newBlockDefaultStartTime,
        endTime: newBlockDefaultEndTime,
        durationMinutes: dur,
        maxConcurrentPerSlot: currentRule.maxConcurrentPerSlot || 3,
        maxPaxPerSlot: currentRule.maxPaxPerSlot || 15,
        timeSlots: generateSlotsFromRange(newBlockDefaultStartTime, newBlockDefaultEndTime, dur),
      };
    }

    setBlockDaysConfig(initialConfig);
    setSelectedBlockDate(newBlockStart);
    setBlockCalendarMonth(new Date(y1, m1 - 1, 1));
    setBlockCreationStep(2);
  };

  // Atualiza um campo de configuração do dia selecionado no bloco
  const handleUpdateSelectedBlockDay = (updates: Partial<AgendaBlockDayConfig>) => {
    if (!selectedBlockDate) return;
    setBlockDaysConfig(prev => {
      const current = prev[selectedBlockDate] || {
        enabled: true,
        isConfigured: false,
        startTime: newBlockDefaultStartTime,
        endTime: newBlockDefaultEndTime,
        durationMinutes: newBlockDuration,
        maxConcurrentPerSlot: currentRule.maxConcurrentPerSlot || 3,
        maxPaxPerSlot: currentRule.maxPaxPerSlot || 15,
        timeSlots: [],
      };

      const merged = { ...current, ...updates, isConfigured: true };
      const dur = merged.durationMinutes || 60;
      merged.timeSlots = generateSlotsFromRange(merged.startTime, merged.endTime, dur);

      return {
        ...prev,
        [selectedBlockDate]: merged,
      };
    });
  };



  // Nome amigável do dia da semana da data selecionada no bloco (Áudio 6)
  const selectedWeekdayInfo = useMemo(() => {
    if (!selectedBlockDate) return { dayIndex: -1, name: '', pluralName: '' };
    const [y, m, d] = selectedBlockDate.split('-').map(Number);
    const dayIndex = new Date(y, m - 1, d).getDay();
    const names = ['Domingo', 'Segunda-feira', 'Terça-feira', 'Quarta-feira', 'Quinta-feira', 'Sexta-feira', 'Sábado'];
    const plurals = ['Domingos', 'Segundas-feiras', 'Terças-feiras', 'Quartas-feiras', 'Quintas-feiras', 'Sextas-feiras', 'Sábados'];
    return { dayIndex, name: names[dayIndex], pluralName: plurals[dayIndex] };
  }, [selectedBlockDate]);

  // Copia a configuração do dia selecionado para todas as outras datas do bloco
  const handleApplySelectedBlockDayToAll = () => {
    if (!selectedBlockDate) return;
    const sourceCfg = blockDaysConfig[selectedBlockDate];
    if (!sourceCfg) return;

    setBlockDaysConfig(prev => {
      const updated: Record<string, AgendaBlockDayConfig> = { ...prev };
      blockPeriodDays.forEach(d => {
        updated[d] = {
          ...sourceCfg,
          isConfigured: true,
        };
      });
      return updated;
    });
  };

  // Áudio 6: Replicar a configuração para os outros mesmos dias da semana dentro do período (ex: todas as terças-feiras)
  const handleApplySelectedBlockDayToSameWeekday = () => {
    if (!selectedBlockDate) return;
    const sourceCfg = blockDaysConfig[selectedBlockDate];
    if (!sourceCfg) return;

    const [y, m, d] = selectedBlockDate.split('-').map(Number);
    const sourceWeekday = new Date(y, m - 1, d).getDay();

    setBlockDaysConfig(prev => {
      const updated: Record<string, AgendaBlockDayConfig> = { ...prev };
      blockPeriodDays.forEach(dateKey => {
        const [dy, dm, dd] = dateKey.split('-').map(Number);
        const targetWeekday = new Date(dy, dm - 1, dd).getDay();
        if (targetWeekday === sourceWeekday) {
          updated[dateKey] = {
            ...sourceCfg,
            isConfigured: true,
            enabled: true, // Ativa automaticamente as datas replicadas
          };
        }
      });
      return updated;
    });
  };

  // Áudio 6: Ativar ou desativar rapidamente todas as datas do bloco
  const handleToggleAllBlockDays = (enable: boolean) => {
    setBlockDaysConfig(prev => {
      const updated: Record<string, AgendaBlockDayConfig> = { ...prev };
      blockPeriodDays.forEach(dateKey => {
        if (updated[dateKey]) {
          updated[dateKey] = {
            ...updated[dateKey],
            enabled: enable,
            isConfigured: enable ? true : updated[dateKey].isConfigured,
          };
        }
      });
      return updated;
    });
  };

  // Configura todas as datas restantes que ainda estão brancas (pendentes) com o padrão
  const handleConfigureAllRemaining = () => {
    setBlockDaysConfig(prev => {
      const updated: Record<string, AgendaBlockDayConfig> = { ...prev };
      blockPeriodDays.forEach(d => {
        if (!updated[d] || !updated[d].isConfigured) {
          const dur = newBlockDuration || 60;
          updated[d] = {
            enabled: true,
            isConfigured: true,
            startTime: newBlockDefaultStartTime,
            endTime: newBlockDefaultEndTime,
            durationMinutes: dur,
            maxConcurrentPerSlot: currentRule.maxConcurrentPerSlot || 3,
            maxPaxPerSlot: currentRule.maxPaxPerSlot || 15,
            timeSlots: generateSlotsFromRange(newBlockDefaultStartTime, newBlockDefaultEndTime, dur),
          };
        }
      });
      return updated;
    });
  };

  // Remover bloco
  const handleRemoveBlockRule = (id: string) => {
    if (confirm('Deseja realmente remover este bloco de período especial?')) {
      setBlockRules(prev => prev.filter(b => b.id !== id));
    }
  };


  // Células do calendário mensal livre para a Configuração por Data em Split-View
  const overrideCalendarDays = useMemo(() => {
    const year = overrideCalendarMonth.getFullYear();
    const month = overrideCalendarMonth.getMonth();

    const firstDayOfMonth = new Date(year, month, 1);
    const lastDayOfMonth = new Date(year, month + 1, 0);
    const totalDays = lastDayOfMonth.getDate();

    // 0=Dom, 1=Seg, ..., 6=Sab -> mapear para Seg=0 ... Dom=6
    let firstWeekday = firstDayOfMonth.getDay() - 1;
    if (firstWeekday < 0) firstWeekday = 6;

    const cells: Array<{
      dateStr: string;
      dayNumber: number;
      isCurrentMonth: boolean;
      override?: AgendaDateOverride;
    }> = [];

    // Células vazias antes do primeiro dia
    for (let i = 0; i < firstWeekday; i++) {
      cells.push({
        dateStr: '',
        dayNumber: 0,
        isCurrentMonth: false,
      });
    }

    // Dias do mês atual
    for (let day = 1; day <= totalDays; day++) {
      const dateStr = `${year}-${String(month + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
      const override = dateOverrides.find(o => o.date === dateStr);
      cells.push({
        dateStr,
        dayNumber: day,
        isCurrentMonth: true,
        override,
      });
    }

    return cells;
  }, [overrideCalendarMonth, dateOverrides]);

  // Carrega os dados da data clicada no painel de Override
  const handleSelectOverrideDate = (dateStr: string) => {
    setSelectedOverrideDate(dateStr);
    const existing = dateOverrides.find(o => o.date === dateStr);
    if (existing) {
      setOverrideIsBlocked(existing.isBlocked);
      setOverrideReason(existing.reason || '');
      setOverrideStartTime(existing.startTime || (activeType === 'visit' ? '09:00' : '19:00'));
      setOverrideEndTime(existing.endTime || (activeType === 'visit' ? '18:00' : '22:00'));
      setOverrideDuration(existing.durationMinutes || currentRule.durationMinutes || 60);
      setOverrideMaxConcurrent(existing.maxConcurrentPerSlot || currentRule.maxConcurrentPerSlot || 1);
      setOverrideMaxPax(existing.maxPaxPerSlot || currentRule.maxPaxPerSlot || 5);
    } else {
      const [y, m, d] = dateStr.split('-').map(Number);
      const dayOfWeek = new Date(y, m - 1, d).getDay();
      const daySchedule = currentRule.daySchedules?.[dayOfWeek];
      setOverrideIsBlocked(false);
      setOverrideReason('');
      setOverrideStartTime(daySchedule?.startTime || (activeType === 'visit' ? '09:00' : '19:00'));
      setOverrideEndTime(daySchedule?.endTime || (activeType === 'visit' ? '18:00' : '22:00'));
      setOverrideDuration(daySchedule?.slotDurationMinutes || currentRule.durationMinutes || 60);
      setOverrideMaxConcurrent(daySchedule?.maxConcurrentPerSlot || currentRule.maxConcurrentPerSlot || 1);
      setOverrideMaxPax(daySchedule?.maxPaxPerSlot || currentRule.maxPaxPerSlot || 5);
    }
  };

  // Salva a data selecionada no painel de Override
  const handleSaveSelectedOverrideDate = () => {
    if (!selectedOverrideDate) return;

    if (overrideIsBlocked) {
      const conflicts = findConflictingAppointmentsForDate(selectedOverrideDate);
      if (conflicts.length > 0) {
        setConflictModalData({
          targetDate: selectedOverrideDate,
          affectedTasks: conflicts,
          onConfirm: () => {
            conflicts.forEach(task => {
              updateTask(task.id, {
                status: 'todo',
                customStatusId: 'st_cancelled',
                resolution: 'Agendamento cancelado automaticamente: data bloqueada pela gerência.',
                customProperties: {
                  ...task.customProperties,
                  cancelledDueToBlock: true,
                  blockedDate: selectedOverrideDate,
                }
              });
            });

            const newOverrides = [
              ...dateOverrides.filter(o => o.date !== selectedOverrideDate),
              {
                date: selectedOverrideDate,
                isBlocked: true,
                reason: overrideReason || 'Data bloqueada pela administração com cancelamento de agendamentos.',
                updatedAt: new Date().toISOString(),
              }
            ];
            setDateOverrides(newOverrides);

            const updatedConfig: VenueAgendaConfig = {
              ...existingConfig,
              venueId: selectedVenueId,
              visitsRule,
              tastingsRule,
              blockRules,
              dateOverrides: newOverrides,
              updatedAt: new Date().toISOString(),
            };
            updateVenueAgendaConfig(updatedConfig);

            setConflictModalData(null);
            setSaveSuccessToast(true);
            setTimeout(() => setSaveSuccessToast(false), 2500);
          },
        });
        return;
      }
    }

    const calculatedSlots = !overrideIsBlocked 
      ? generateSlotsFromRange(overrideStartTime, overrideEndTime, overrideDuration)
      : undefined;

    const newOverrides: AgendaDateOverride[] = [
      ...dateOverrides.filter(o => o.date !== selectedOverrideDate),
      {
        date: selectedOverrideDate,
        isBlocked: overrideIsBlocked,
        reason: overrideReason || (overrideIsBlocked ? 'Bloqueio Pontual' : 'Horário Personalizado'),
        startTime: !overrideIsBlocked ? overrideStartTime : undefined,
        endTime: !overrideIsBlocked ? overrideEndTime : undefined,
        durationMinutes: !overrideIsBlocked ? overrideDuration : undefined,
        maxConcurrentPerSlot: !overrideIsBlocked ? overrideMaxConcurrent : undefined,
        maxPaxPerSlot: !overrideIsBlocked ? overrideMaxPax : undefined,
        customSlots: calculatedSlots,
        updatedAt: new Date().toISOString(),
      }
    ];

    setDateOverrides(newOverrides);

    const updatedConfig: VenueAgendaConfig = {
      ...existingConfig,
      venueId: selectedVenueId,
      visitsRule,
      tastingsRule,
      blockRules,
      dateOverrides: newOverrides,
      updatedAt: new Date().toISOString(),
    };
    updateVenueAgendaConfig(updatedConfig);

    setSaveSuccessToast(true);
    setTimeout(() => setSaveSuccessToast(false), 2500);
  };

  // Remove a personalização da data selecionada (restaura padrão da casa)
  const handleRemoveSelectedOverrideDate = () => {
    if (!selectedOverrideDate) return;
    const newOverrides = dateOverrides.filter(o => o.date !== selectedOverrideDate);
    setDateOverrides(newOverrides);

    const updatedConfig: VenueAgendaConfig = {
      ...existingConfig,
      venueId: selectedVenueId,
      visitsRule,
      tastingsRule,
      blockRules,
      dateOverrides: newOverrides,
      updatedAt: new Date().toISOString(),
    };
    updateVenueAgendaConfig(updatedConfig);

    setSaveSuccessToast(true);
    setTimeout(() => setSaveSuccessToast(false), 2500);
  };

  // Busca agendamentos conflitantes em uma data
  const findConflictingAppointmentsForDate = (dateStr: string) => {
    const targetTypeKeyword = activeType === 'visit' ? 'visita' : 'degust';
    return tasks.filter(t => {
      if (t.dueDate !== dateStr) return false;
      if (t.status === 'completed' || (t.status as string) === 'cancelled') return false;
      if (selectedVenueId !== 'all' && t.venueId && t.venueId !== selectedVenueId) return false;
      const typeStr = (t.customType || t.type || '').toLowerCase();
      const titleStr = (t.title || '').toLowerCase();
      return typeStr.includes(targetTypeKeyword) || titleStr.includes(targetTypeKeyword);
    });
  };

  // Salvar alterações gerais no Supabase e voltar para a tela de modos (Hub)
  const handleSave = async () => {
    let nextBlockRules = [...blockRules];

    // Se estiver no editor de bloco no Passo 2, valida se todas as datas foram configuradas
    if (activeMode === 'block' && blockViewMode === 'editor' && blockCreationStep === 2) {
      const unconfigured = blockPeriodDays.filter(d => !blockDaysConfig[d]?.isConfigured);
      if (unconfigured.length > 0) {
        toast.warning(`Atenção: Existem ${unconfigured.length} data(s) ainda não configuradas no período (destacadas em branco no calendário).\n\nTodas as datas precisam ser configuradas (ativas ou desativadas) antes de salvar o bloco. Você também pode clicar no botão "Configurar Restantes com Padrão" para aprovar as datas pendentes.`);
        return;
      }

      const activeDates = Object.entries(blockDaysConfig).filter(([_, cfg]) => cfg.enabled);
      const enabledDaysOfWeek = Array.from(new Set(activeDates.map(([dateStr]) => {
        const [y, m, d] = dateStr.split('-').map(Number);
        return new Date(y, m - 1, d).getDay();
      })));

      const firstActiveCfg = activeDates[0]?.[1];
      const defaultDuration = firstActiveCfg?.durationMinutes || newBlockDuration || 60;
      const defaultStartTime = firstActiveCfg?.startTime || newBlockDefaultStartTime;
      const defaultEndTime = firstActiveCfg?.endTime || newBlockDefaultEndTime;

      const blockToSave: AgendaBlockRule = {
        id: editingBlockId || generateUuid(),
        startDate: newBlockStart,
        endDate: newBlockEnd,
        title: newBlockTitle.trim() || `Período Especial (${newBlockStart.split('-').reverse().join('/')} a ${newBlockEnd.split('-').reverse().join('/')})`,
        type: activeType === 'visit' ? 'visits' : 'tastings',
        durationMinutes: defaultDuration,
        enabledDays: enabledDaysOfWeek,
        timeSlots: generateSlotsFromRange(defaultStartTime, defaultEndTime, defaultDuration),
        maxConcurrentPerSlot: firstActiveCfg?.maxConcurrentPerSlot || currentRule.maxConcurrentPerSlot || 3,
        maxPaxPerSlot: firstActiveCfg?.maxPaxPerSlot || currentRule.maxPaxPerSlot || 15,
        dateSchedules: blockDaysConfig,
        updatedAt: new Date().toISOString(),
      };

      if (editingBlockId) {
        nextBlockRules = nextBlockRules.map(b => b.id === editingBlockId ? blockToSave : b);
      } else {
        nextBlockRules = [...nextBlockRules, blockToSave];
      }
      setBlockRules(nextBlockRules);
    }

    setIsSaving(true);
    const updatedConfig: VenueAgendaConfig = {
      id: existingConfig.id,
      venueId: selectedVenueId,
      visitsRule,
      tastingsRule,
      blockRules: nextBlockRules,
      dateOverrides,
      closerDistributionMode,
      closerIds,
      closerNextIndex,
      closerAutoNotify,
      updatedAt: new Date().toISOString(),
    };

    try {
      await updateVenueAgendaConfig(updatedConfig);
      if (onSaved) onSaved();
      // Exibe toast de sucesso
      setSaveSuccessToast(true);
      setTimeout(() => setSaveSuccessToast(false), 3500);
      // Volta para a tela de modos (Hub) sem fechar o modal
      setActiveMode('hub');
      setBlockViewMode('list');
      setIsEditingRecurring(false);
    } catch (err) {
      console.error('Erro ao salvar disponibilidade:', err);
      toast.error('Erro ao salvar as configurações no servidor.');
    } finally {
      setIsSaving(false);
    }
  };

  // Salvar configuração de distribuição de closers (Split)
  const handleSaveCloserConfig = async () => {
    setIsSaving(true);
    const updatedConfig: VenueAgendaConfig = {
      ...existingConfig,
      id: existingConfig.id,
      venueId: selectedVenueId,
      visitsRule,
      tastingsRule,
      blockRules,
      dateOverrides,
      closerDistributionMode,
      closerIds,
      closerNextIndex,
      closerAutoNotify,
      updatedAt: new Date().toISOString(),
    };
    try {
      await updateVenueAgendaConfig(updatedConfig);
      if (onSaved) onSaved();
      setSaveSuccessToast(true);
      setTimeout(() => setSaveSuccessToast(false), 2500);
      setActiveMode('hub');
    } catch (err) {
      console.error('Erro ao salvar split de closers:', err);
      toast.error('Erro ao salvar as configurações.');
    } finally {
      setIsSaving(false);
    }
  };

  // Botão Universal Voltar
  const handleUniversalBack = () => {
    if (activeMode !== 'hub') {
      if (activeMode === 'block' && blockViewMode === 'editor') {
        setBlockViewMode('list');
        return;
      }
      setActiveMode('hub');
      setIsEditingRecurring(false);
      return;
    }

    onClose();
  };

  // Blocos filtrados para o tipo ativo
  const activeTypeBlockRules = useMemo(() => {
    const targetType = activeType === 'visit' ? 'visits' : 'tastings';
    return blockRules.filter(b => b.type === targetType);
  }, [blockRules, activeType]);

  // Helpers de formatação de data
  const formatDateLong = (dateStr: string) => {
    if (!dateStr) return '';
    const [y, m, d] = dateStr.split('-').map(Number);
    const dateObj = new Date(y, m - 1, d);
    return dateObj.toLocaleDateString('pt-BR', { day: 'numeric', month: 'long', year: 'numeric' });
  };

  const formatWeekdayLong = (dateStr: string) => {
    if (!dateStr) return '';
    const [y, m, d] = dateStr.split('-').map(Number);
    const dateObj = new Date(y, m - 1, d);
    const raw = dateObj.toLocaleDateString('pt-BR', { weekday: 'long' });
    return raw.charAt(0).toUpperCase() + raw.slice(1);
  };

  // Lista dos dias do período para o Passo 2 de Bloco
  const blockPeriodDays = useMemo(() => {
    if (!newBlockStart || !newBlockEnd || newBlockStart > newBlockEnd) return [];
    const days: string[] = [];
    const [y1, m1, d1] = newBlockStart.split('-').map(Number);
    const [y2, m2, d2] = newBlockEnd.split('-').map(Number);
    const start = new Date(y1, m1 - 1, d1);
    const end = new Date(y2, m2 - 1, d2);

    for (let d = new Date(start); d <= end; d.setDate(d.getDate() + 1)) {
      const y = d.getFullYear();
      const m = String(d.getMonth() + 1).padStart(2, '0');
      const day = String(d.getDate()).padStart(2, '0');
      days.push(`${y}-${m}-${day}`);
    }
    return days;
  }, [newBlockStart, newBlockEnd]);

  // Grade mensal do Calendário do Bloco (Segunda a Domingo)
  const blockCalendarDays = useMemo(() => {
    const year = blockCalendarMonth.getFullYear();
    const month = blockCalendarMonth.getMonth();
    const firstDay = new Date(year, month, 1);
    // Segunda = coluna 0 ... Domingo = coluna 6
    const leadingBlanks = (firstDay.getDay() + 6) % 7;
    const totalDays = new Date(year, month + 1, 0).getDate();

    const cells: Array<{
      dateStr: string;
      dayNumber: number | null;
      isInBlock: boolean;
      isLeadingBlank?: boolean;
    }> = [];

    for (let i = 0; i < leadingBlanks; i++) {
      cells.push({
        dateStr: `blank-lead-${i}`,
        dayNumber: null,
        isInBlock: false,
        isLeadingBlank: true,
      });
    }

    for (let d = 1; d <= totalDays; d++) {
      const dateStr = `${year}-${String(month + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
      const isInBlock = dateStr >= newBlockStart && dateStr <= newBlockEnd;
      cells.push({
        dateStr,
        dayNumber: d,
        isInBlock,
      });
    }

    const trailingBlanks = Math.max(0, 42 - cells.length); // sempre 6 semanas
    for (let i = 0; i < trailingBlanks; i++) {
      cells.push({
        dateStr: `blank-trail-${i}`,
        dayNumber: null,
        isInBlock: false,
      });
    }

    return cells;
  }, [blockCalendarMonth, newBlockStart, newBlockEnd]);

  const venueName = venues.find(v => v.id === selectedVenueId)?.name || 'Todas as Unidades';

  const planningNavItems: { mode: PlanningMode; label: string; icon: React.ReactNode; badge?: string }[] = [
    { mode: 'hub', label: 'Visão geral', icon: <LayoutGrid size={16} /> },
    {
      mode: 'recurring', label: 'Grade semanal', icon: <Repeat size={16} />,
      badge: currentRule.isFreeMode ? 'Livre' : (currentRule.enabled !== false ? `${currentRule.enabledDays.length} dias` : 'Off'),
    },
    { mode: 'block', label: 'Períodos', icon: <CalendarRange size={16} />, badge: activeTypeBlockRules.length > 0 ? String(activeTypeBlockRules.length) : undefined },
    { mode: 'override', label: 'Datas especiais', icon: <Calendar size={16} />, badge: dateOverrides.length > 0 ? String(dateOverrides.length) : undefined },
    { mode: 'closers', label: 'Especialistas', icon: <Users size={16} />, badge: closerDistributionMode === 'round_robin' ? 'Rodízio' : 'Manual' },
  ];

  // ═════════════════════════════════════════════════════════════════════════════
  // MODAL DE PLANEJAMENTO DE AGENDAMENTO (GRADE E DISPONIBILIDADE)
  // ═════════════════════════════════════════════════════════════════════════════
  return (
    <div
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 1200,
        background: 'rgba(0, 0, 0, 0.70)',
        backdropFilter: 'blur(4px)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: '20px',
        boxSizing: 'border-box',
      }}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        style={{
          width: '100%',
          maxWidth: '1100px',
          height: '92vh',
          maxHeight: '860px',
          borderRadius: '16px',
          background: 'var(--adm-bg-surface, #FFFFFF)',
          border: '1px solid var(--adm-border, #E2E8F0)',
          boxShadow: '0 25px 60px rgba(0, 0, 0, 0.40)',
          display: 'flex',
          flexDirection: 'column',
          overflow: 'hidden',
          fontFamily: "'Inter', sans-serif",
          boxSizing: 'border-box',
        }}
        onClick={(e) => e.stopPropagation()}
      >
        {/* CABEÇALHO */}
        <div style={{
          padding: '14px 22px',
          borderBottom: '1px solid var(--adm-border, #E2E8F0)',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          background: 'var(--adm-bg-surface, #F8FAFC)',
          flexShrink: 0,
          gap: '14px',
          flexWrap: 'wrap',
        }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '12px', minWidth: 0 }}>
            {activeMode === 'block' && blockViewMode === 'editor' ? (
              <button
                type="button"
                onClick={handleUniversalBack}
                style={{
                  display: 'inline-flex', alignItems: 'center', gap: '6px',
                  background: 'var(--adm-bg-card, #FFFFFF)', border: '1px solid var(--adm-border, #CBD5E1)',
                  color: 'var(--adm-text-title, #0F172A)', borderRadius: '8px', padding: '6px 12px',
                  fontSize: '0.78rem', fontWeight: 700, cursor: 'pointer', flexShrink: 0,
                }}
              >
                <ArrowLeft size={14} />
                <span>Voltar aos períodos</span>
              </button>
            ) : (
              <div style={{
                width: '36px', height: '36px', borderRadius: '10px', background: themeSoft,
                border: `1px solid ${theme.border}`, display: 'flex', alignItems: 'center',
                justifyContent: 'center', color: themeColor, flexShrink: 0,
              }}>
                <CalendarRange size={18} />
              </div>
            )}

            <div style={{ minWidth: 0 }}>
              <h2 style={{ margin: 0, fontSize: '1rem', fontWeight: 800, color: 'var(--adm-text-title, #0F172A)', whiteSpace: 'nowrap' }}>
                Planejamento de Agendamento
              </h2>
              <p style={{ margin: '1px 0 0', fontSize: '0.72rem', color: 'var(--adm-text-muted, #64748B)' }}>
                Quando a unidade recebe {activeType === 'visit' ? 'visitas comerciais' : 'degustações'} e quem atende
              </p>
            </div>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
            <div style={{
              display: 'flex', alignItems: 'center', gap: '6px', background: 'var(--adm-bg-card, #FFFFFF)',
              border: '1px solid var(--adm-border, #CBD5E1)', borderRadius: '8px', padding: '4px 8px',
            }}>
              <Building2 size={14} color={themeColor} />
              <Select
                value={selectedVenueId}
                onChange={(e) => {
                  setSelectedVenueId(e.target.value);
                  openMode('hub');
                }}
                style={{
                  border: 'none', background: 'transparent', color: 'var(--adm-text-title, #0F172A)',
                  fontSize: '0.78rem', fontWeight: 700, cursor: 'pointer', outline: 'none',
                }}
              >
                {venues.map(v => (
                  <option key={v.id} value={v.id}>{v.name}</option>
                ))}
              </Select>
            </div>

            <div style={{
              display: 'flex', alignItems: 'center', gap: '3px', background: 'var(--adm-bg-input, #E2E8F0)',
              padding: '3px', borderRadius: '8px', border: '1px solid var(--adm-border, #CBD5E1)',
            }}>
              {(['visit', 'tasting'] as const).map(kind => {
                const t = getAppointmentTheme(kind);
                const selected = activeType === kind;
                return (
                  <button
                    key={kind}
                    type="button"
                    onClick={() => setActiveType(kind)}
                    style={{
                      padding: '5px 12px', borderRadius: '6px', border: 'none',
                      background: selected ? t.color : 'transparent',
                      color: selected ? '#FFFFFF' : 'var(--adm-text-muted, #64748B)',
                      fontSize: '0.78rem', fontWeight: 700, cursor: 'pointer',
                      display: 'inline-flex', alignItems: 'center', gap: '5px', transition: 'background-color 0.15s ease, border-color 0.15s ease, color 0.15s ease, box-shadow 0.15s ease, opacity 0.15s ease, transform 0.15s ease',
                      boxShadow: selected ? `0 1px 4px ${t.color}4d` : 'none',
                    }}
                  >
                    {kind === 'visit' ? <Building2 size={13} /> : <UtensilsCrossed size={13} />}
                    <span>{kind === 'visit' ? 'Visitas' : 'Degustações'}</span>
                  </button>
                );
              })}
            </div>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: '12px', flexShrink: 0 }}>
            {(activeMode === 'block' || activeMode === 'override') && (
              <button
                type="button"
                onClick={handleSave}
                disabled={isSaving}
                style={{
                  display: 'inline-flex', alignItems: 'center', gap: '8px', padding: '8px 20px',
                  borderRadius: '8px', background: themeColor, color: '#FFFFFF', border: 'none',
                  fontSize: '0.84rem', fontWeight: 700, cursor: 'pointer', boxShadow: `0 4px 14px ${themeColor}33`,
                }}
              >
                <Check size={16} />
                {isSaving ? 'Salvando...' : 'Salvar alterações'}
              </button>
            )}

            <button
              type="button"
              onClick={onClose}
              style={{
                background: 'transparent', border: '1px solid var(--adm-border, #CBD5E1)',
                color: 'var(--adm-text-muted, #64748B)', cursor: 'pointer', padding: '7px', borderRadius: '8px',
                display: 'flex', alignItems: 'center', justifyContent: 'center',
              }}
              title="Fechar"
            >
              <X size={18} />
            </button>
          </div>
        </div>

        <div style={{ display: 'flex', flex: 1, minHeight: 0 }}>
          {/* NAVEGAÇÃO LATERAL */}
          <nav
            aria-label="Seções do planejamento"
            style={{
              width: '216px', flexShrink: 0, padding: '14px 10px', display: 'flex', flexDirection: 'column', gap: '4px',
              borderRight: '1px solid var(--adm-border, #E2E8F0)', background: 'var(--adm-bg-surface, #F8FAFC)', overflowY: 'auto',
            }}
          >
            {planningNavItems.map(item => {
              const selected = activeMode === item.mode;
              return (
                <button
                  key={item.mode}
                  type="button"
                  onClick={() => openMode(item.mode)}
                  aria-current={selected ? 'page' : undefined}
                  style={{
                    display: 'flex', alignItems: 'center', gap: '10px', padding: '9px 10px', borderRadius: '8px',
                    border: 'none', textAlign: 'left', cursor: 'pointer', width: '100%',
                    background: selected ? themeSoft : 'transparent',
                    color: selected ? theme.text : 'var(--adm-text-title, #334155)',
                    fontSize: '0.82rem', fontWeight: selected ? 800 : 600, transition: 'background .12s',
                  }}
                >
                  <span style={{ color: selected ? themeColor : '#64748B', display: 'inline-flex', flexShrink: 0 }}>{item.icon}</span>
                  <span style={{ flex: 1, minWidth: 0 }}>{item.label}</span>
                  {item.badge && (
                    <span style={{
                      fontSize: '0.66rem', fontWeight: 800, padding: '1px 7px', borderRadius: '10px',
                      background: selected ? '#FFFFFF' : 'rgba(100,116,139,0.12)', color: selected ? theme.text : '#64748B',
                    }}>
                      {item.badge}
                    </span>
                  )}
                </button>
              );
            })}
          </nav>

      {/* CORPO PRINCIPAL */}
      <div style={{
        flex: 1,
        minWidth: 0,
        overflowY: 'auto',
        padding: '24px',
        display: 'flex',
        flexDirection: 'column',
        gap: '20px',
        background: 'var(--adm-bg-app, #F8FAFC)',
      }}>
        {/* ═══ VISÃO GERAL ═══ */}
        {activeMode === 'hub' && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '12px', maxWidth: '860px', margin: '0 auto', width: '100%' }}>
            {!currentRule.isFreeMode && currentRule.enabled === false && activeTypeBlockRules.length === 0 && (
              <div style={{
                background: 'rgba(239, 68, 68, 0.05)', border: '1px solid rgba(239, 68, 68, 0.25)', borderRadius: '12px',
                padding: '14px 18px', display: 'flex', alignItems: 'center', gap: '14px', color: '#991B1B',
              }}>
                <AlertCircle size={20} color="#DC2626" style={{ flexShrink: 0 }} />
                <div style={{ flex: 1 }}>
                  <div style={{ fontSize: '0.88rem', fontWeight: 800, color: '#B91C1C' }}>
                    Agenda de {activeType === 'visit' ? 'visitas comerciais' : 'degustações'} desativada nesta unidade
                  </div>
                  <div style={{ fontSize: '0.76rem', color: '#7F1D1D', marginTop: '2px', lineHeight: 1.45 }}>
                    Nenhum dia ou horário está aberto na unidade <strong>{venueName}</strong>. Ligue a <strong>Grade semanal</strong> ou o <strong>Modo livre</strong> para liberar a agenda.
                  </div>
                </div>
              </div>
            )}

            <OverviewRow
              icon={<Sparkles size={20} />}
              color={themeColor}
              active={Boolean(currentRule.isFreeMode)}
              title="Modo livre"
              description="Permite agendar em qualquer horário, sem a grade semanal. Períodos e datas especiais continuam valendo."
              control={<ToggleSwitch checked={Boolean(currentRule.isFreeMode)} onChange={handleToggleFreeModeAutoSave} activeColor={themeColor} size="sm" />}
            />

            <OverviewRow
              icon={<Repeat size={20} />}
              color={themeColor}
              active={currentRule.enabled !== false && !currentRule.isFreeMode}
              title="Grade semanal"
              description={
                currentRule.enabled !== false && !currentRule.isFreeMode
                  ? `Aberta em ${currentRule.enabledDays.length} dia(s) da semana, com horários, vagas e limite de pessoas por dia.`
                  : currentRule.isFreeMode
                    ? 'Suspensa enquanto o Modo livre estiver ligado.'
                    : 'Desativada. Ligue o interruptor para abrir a agenda nos dias da semana.'
              }
              control={<ToggleSwitch checked={Boolean(currentRule.enabled !== false && !currentRule.isFreeMode)} onChange={handleToggleRecurringAutoSave} activeColor={themeColor} size="sm" />}
              actionLabel="Configurar grade"
              onOpen={() => openMode('recurring')}
            />

            <OverviewRow
              icon={<CalendarRange size={20} />}
              color="#0284C7"
              title="Períodos"
              badge={`${activeTypeBlockRules.length} configurado(s)`}
              description="Períodos com dias, horários e vagas próprios, como férias ou temporada de eventos."
              actionLabel="Gerenciar períodos"
              onOpen={() => openMode('block')}
            />

            <OverviewRow
              icon={<Calendar size={20} />}
              color="#DC2626"
              title="Datas especiais"
              badge={`${dateOverrides.length} data(s)`}
              description="Bloqueie feriados ou abra horários diferentes em datas pontuais."
              actionLabel="Gerenciar datas"
              onOpen={() => openMode('override')}
            />

            <OverviewRow
              icon={<Users size={20} />}
              color="#7C3AED"
              active={closerDistributionMode === 'round_robin'}
              title="Distribuição de especialistas"
              badge={closerDistributionMode === 'round_robin' ? 'Rodízio ativo' : 'Manual'}
              description={closerDistributionMode === 'round_robin'
                ? `Rodízio automático entre ${(closerIds.length > 0 ? closerIds.length : availableClosers.length)} especialista(s) da unidade. Lead que já foi atendido mantém o mesmo especialista.`
                : 'Manual: quem agenda escolhe o especialista na hora de registrar.'}
              actionLabel="Configurar distribuição"
              onOpen={() => openMode('closers')}
            />
          </div>
        )}

        {activeMode === 'recurring' && (
          <div style={{
            background: 'var(--adm-bg-card)', borderRadius: '14px', border: '1px solid var(--adm-border, #E2E8F0)',
            display: 'flex', flexDirection: 'column', boxShadow: '0 2px 8px rgba(0,0,0,0.03)', overflow: 'hidden',
          }}>
            <div style={{
              display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '12px',
              padding: '16px 20px', borderBottom: '1px solid var(--adm-border, #E2E8F0)',
            }}>
              <div>
                <h3 style={{ margin: 0, fontSize: '1.02rem', fontWeight: 900, color: 'var(--adm-text-title, #0F172A)' }}>
                  Grade semanal
                </h3>
                <p style={{ margin: '3px 0 0', fontSize: '0.78rem', color: 'var(--adm-text-muted)' }}>
                  Para cada dia: horário, duração, vagas simultâneas e limite de pessoas (PAX).
                </p>
              </div>
              <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
                <ToggleSwitch
                  checked={Boolean(currentRule.enabled !== false && !currentRule.isFreeMode)}
                  onChange={handleToggleRecurringAutoSave}
                  activeColor={themeColor}
                  size="sm"
                />
                <span style={{ fontSize: '0.76rem', fontWeight: 700, color: 'var(--adm-text-body)' }}>
                  {currentRule.enabled !== false && !currentRule.isFreeMode ? 'Grade ativa' : 'Grade desativada'}
                </span>
              </div>
            </div>

            <div style={{ display: 'flex', flexDirection: 'column' }}>
              {DAYS_OF_WEEK.map((day, idx) => {
                const isEnabled = currentRule.enabledDays.includes(day.id);
                const schedule: AgendaDaySchedule = currentRule.daySchedules?.[day.id] || {
                  dayOfWeek: day.id,
                  enabled: isEnabled,
                  startTime: activeType === 'visit' ? '09:00' : '19:00',
                  endTime: activeType === 'visit' ? '18:00' : '22:00',
                  slotDurationMinutes: currentRule.durationMinutes || 60,
                  maxConcurrentPerSlot: currentRule.maxConcurrentPerSlot || 1,
                  maxPaxPerSlot: currentRule.maxPaxPerSlot || 5,
                };

                const dayDuration = schedule.slotDurationMinutes || currentRule.durationMinutes || 60;
                const dayConcurrent = schedule.maxConcurrentPerSlot || currentRule.maxConcurrentPerSlot || 1;
                const dayPax = schedule.maxPaxPerSlot || currentRule.maxPaxPerSlot || 5;
                const slots = isEnabled
                  ? (schedule.timeSlots?.length ? schedule.timeSlots : generateSlotsFromRange(schedule.startTime, schedule.endTime, dayDuration))
                  : [];

                const fieldStyle: React.CSSProperties = {
                  padding: '6px 8px', borderRadius: '6px', border: '1px solid var(--adm-border)', fontSize: '0.8rem',
                  fontWeight: 700, color: 'var(--adm-text-title)', background: 'var(--adm-bg-card)', colorScheme: 'normal', textAlign: 'center',
                  boxSizing: 'border-box',
                };
                const labelStyle: React.CSSProperties = {
                  display: 'block', fontSize: '0.62rem', fontWeight: 800, color: 'var(--adm-text-muted)', marginBottom: '3px', textTransform: 'uppercase',
                };

                return (
                  <div
                    key={day.id}
                    style={{
                      padding: '12px 20px', display: 'flex', flexDirection: 'column', gap: '10px',
                      borderTop: idx === 0 ? 'none' : '1px solid var(--adm-border)',
                      background: isEnabled ? '#FFFFFF' : 'var(--adm-bg-surface, #F8FAFC)',
                    }}
                  >
                    <div style={{ display: 'flex', alignItems: 'flex-end', gap: '16px', flexWrap: 'wrap' }}>
                      <div style={{ width: '148px', display: 'flex', alignItems: 'center', gap: '10px', alignSelf: 'center' }}>
                        <ToggleSwitch checked={isEnabled} onChange={() => handleToggleDay(day.id)} activeColor={themeColor} size="sm" />
                        <span style={{ fontSize: '0.88rem', fontWeight: 800, color: isEnabled ? '#0F172A' : '#94A3B8', whiteSpace: 'nowrap' }}>
                          {day.label}
                        </span>
                      </div>

                      {isEnabled ? (
                        <>
                          <div>
                            <label style={labelStyle}>Horário</label>
                            <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                              <input type="time" value={schedule.startTime} onChange={e => handleUpdateDayTime(day.id, 'startTime', e.target.value)} style={{ ...fieldStyle, width: '92px' }} />
                              <span style={{ fontSize: '0.7rem', color: 'var(--adm-text-muted)' }}>às</span>
                              <input type="time" value={schedule.endTime} onChange={e => handleUpdateDayTime(day.id, 'endTime', e.target.value)} style={{ ...fieldStyle, width: '92px' }} />
                            </div>
                          </div>

                          <div>
                            <label style={labelStyle}>Duração</label>
                            <div style={{ display: 'flex', alignItems: 'center', gap: '4px' }}>
                              <Select
                                value={[30, 45, 60, 90, 120].includes(dayDuration) ? dayDuration : 'custom'}
                                onChange={e => {
                                  const val = e.target.value;
                                  if (val !== 'custom') handleUpdateDayScheduleField(day.id, 'slotDurationMinutes', Number(val));
                                }}
                                style={{ ...fieldStyle, width: '98px', textAlign: 'left' }}
                              >
                                <option value={30}>30 min</option>
                                <option value={45}>45 min</option>
                                <option value={60}>1h</option>
                                <option value={90}>1h 30m</option>
                                <option value={120}>2h</option>
                                <option value="custom">Outro</option>
                              </Select>
                              <input
                                type="number" min={10} max={300} value={dayDuration}
                                onChange={e => handleUpdateDayScheduleField(day.id, 'slotDurationMinutes', Math.max(10, Number(e.target.value) || 60))}
                                style={{ ...fieldStyle, width: '56px' }} title="Duração em minutos"
                              />
                              <span style={{ fontSize: '0.7rem', color: 'var(--adm-text-muted)' }}>min</span>
                            </div>
                          </div>

                          <div>
                            <label style={labelStyle}>Vagas</label>
                            <input
                              type="number" min={1} max={50} value={dayConcurrent}
                              onChange={e => handleUpdateDayScheduleField(day.id, 'maxConcurrentPerSlot', Math.max(1, Number(e.target.value) || 1))}
                              style={{ ...fieldStyle, width: '64px' }}
                            />
                          </div>

                          <div>
                            <label style={labelStyle}>PAX máx.</label>
                            <input
                              type="number" min={1} max={100} value={dayPax}
                              onChange={e => handleUpdateDayScheduleField(day.id, 'maxPaxPerSlot', Math.max(1, Number(e.target.value) || 5))}
                              style={{ ...fieldStyle, width: '64px' }}
                            />
                          </div>

                          <button
                            type="button"
                            onClick={() => handleCopyDayScheduleToAll(day.id)}
                            style={{
                              marginLeft: 'auto', alignSelf: 'flex-end', background: 'transparent', border: '1px solid var(--adm-border)',
                              color: 'var(--adm-text-body)', cursor: 'pointer', padding: '6px 10px', borderRadius: '6px',
                              display: 'inline-flex', alignItems: 'center', gap: '5px', fontSize: '0.72rem', fontWeight: 700,
                            }}
                            title="Copiar horários, duração, vagas e PAX deste dia para os outros dias ativos"
                          >
                            <Copy size={14} />
                          </button>
                        </>
                      ) : (
                        <span style={{ fontSize: '0.8rem', color: 'var(--adm-text-muted)', fontStyle: 'italic', alignSelf: 'center' }}>Fechado</span>
                      )}
                    </div>

                    {isEnabled && slots.length > 0 && (
                      <div style={{ display: 'flex', flexWrap: 'wrap', gap: '5px', paddingLeft: '164px' }}>
                        {slots.map(s => (
                          <span
                            key={s}
                            style={{
                              padding: '2px 8px', borderRadius: '5px', background: `${themeColor}12`, border: `1px solid ${themeColor}33`,
                              color: theme.text, fontSize: '0.7rem', fontWeight: 800,
                            }}
                          >
                            {s}
                          </span>
                        ))}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>

            <div style={{
              position: 'sticky', bottom: 0, display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '12px',
              padding: '12px 20px', borderTop: '1px solid var(--adm-border, #E2E8F0)', background: 'var(--adm-bg-surface, #F8FAFC)',
            }}>
              <span style={{ fontSize: '0.76rem', color: 'var(--adm-text-muted)' }}>As alterações só valem depois de salvar a grade.</span>
              <div style={{ display: 'flex', gap: '10px' }}>
                <button
                  type="button"
                  onClick={discardRecurringChanges}
                  style={{
                    padding: '8px 16px', borderRadius: '8px', background: 'transparent', border: '1px solid var(--adm-border)',
                    color: 'var(--adm-text-body)', fontSize: '0.82rem', fontWeight: 700, cursor: 'pointer',
                  }}
                >
                  Descartar
                </button>
                <button
                  type="button"
                  onClick={() => setShowRecurringConfirmModal(true)}
                  style={{
                    display: 'inline-flex', alignItems: 'center', gap: '8px', padding: '8px 18px', borderRadius: '8px',
                    background: themeColor, color: '#FFFFFF', border: 'none', fontSize: '0.82rem', fontWeight: 700,
                    cursor: 'pointer', boxShadow: `0 4px 12px ${themeColor}33`,
                  }}
                >
                  <Check size={16} />
                  <span>Salvar grade</span>
                </button>
              </div>
            </div>
          </div>
        )}

        {activeMode === 'block' && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>
            {/* Visualização 1: Lista de Blocos Cadastrados */}
            {blockViewMode === 'list' && (
              <div style={{
                background: 'var(--adm-bg-card)',
                borderRadius: '14px',
                border: '1px solid var(--adm-border, #E2E8F0)',
                padding: '24px',
                display: 'flex',
                flexDirection: 'column',
                gap: '20px',
                boxShadow: '0 2px 8px rgba(0,0,0,0.03)',
              }}>
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '14px' }}>
                  <div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                      <CalendarRange size={22} color="#0284C7" />
                      <h3 style={{ margin: 0, fontSize: '1.1rem', fontWeight: 800, color: 'var(--adm-text-title, #0F172A)' }}>
                        Blocos de Períodos Especiais
                      </h3>
                    </div>
                    <p style={{ margin: '4px 0 0', fontSize: '0.80rem', color: 'var(--adm-text-muted)' }}>
                      Os blocos prevalecem com prioridade máxima sobre a recorrência semanal durante o período configurado.
                    </p>
                  </div>

                  <button
                    type="button"
                    onClick={handleStartCreateBlock}
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: '8px',
                      padding: '9px 18px',
                      borderRadius: '8px',
                      background: '#0284C7',
                      color: '#FFFFFF',
                      border: 'none',
                      fontSize: '0.82rem',
                      fontWeight: 700,
                      cursor: 'pointer',
                      boxShadow: '0 4px 12px rgba(2,132,199,0.25)',
                    }}
                  >
                    <Plus size={16} />
                    Criar Novo Bloco
                  </button>
                </div>

                {/* Lista dos Blocos */}
                {activeTypeBlockRules.length === 0 ? (
                  <div style={{
                    padding: '40px 20px',
                    borderRadius: '12px',
                    background: 'var(--adm-bg-surface, #F8FAFC)',
                    border: '1px dashed var(--adm-border)',
                    textAlign: 'center',
                  }}>
                    <CalendarRange size={36} color="#94A3B8" style={{ margin: '0 auto 12px' }} />
                    <h4 style={{ margin: '0 0 6px', fontSize: '0.95rem', fontWeight: 800, color: 'var(--adm-text-body)' }}>
                      Nenhum Bloco Cadastrado
                    </h4>
                    <p style={{ margin: '0 0 16px', fontSize: '0.80rem', color: 'var(--adm-text-muted)', maxWidth: '420px', marginLeft: 'auto', marginRight: 'auto' }}>
                      Crie um bloco especial para períodos de mutirões, campanhas comemorativas ou recesso com minicalendário onde cada dia é configurado individualmente.
                    </p>
                    <button
                      type="button"
                      onClick={handleStartCreateBlock}
                      style={{
                        padding: '8px 16px',
                        borderRadius: '8px',
                        background: '#0284C7',
                        color: '#FFFFFF',
                        border: 'none',
                        fontSize: '0.80rem',
                        fontWeight: 700,
                        cursor: 'pointer',
                      }}
                    >
                      Criar Primeiro Bloco
                    </button>
                  </div>
                ) : (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
                    {activeTypeBlockRules.map(b => (
                      <div
                        key={b.id}
                        style={{
                          padding: '16px 20px',
                          borderRadius: '10px',
                          background: 'var(--adm-bg-surface, #F8FAFC)',
                          border: '1px solid var(--adm-border, #E2E8F0)',
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'space-between',
                          gap: '16px',
                        }}
                      >
                        <div style={{ display: 'flex', alignItems: 'center', gap: '14px' }}>
                          <div style={{
                            width: '38px',
                            height: '38px',
                            borderRadius: '8px',
                            background: 'rgba(2,132,199,0.12)',
                            color: '#0284C7',
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                          }}>
                            <CalendarRange size={18} />
                          </div>
                          <div>
                            <span style={{ fontWeight: 800, fontSize: '0.90rem', color: 'var(--adm-text-title)' }}>{b.title}</span>
                            <div style={{ display: 'flex', alignItems: 'center', gap: '10px', marginTop: '2px', fontSize: '0.76rem', color: 'var(--adm-text-muted)' }}>
                              <span>Período: <strong>{b.startDate.split('-').reverse().join('/')}</strong> até <strong>{b.endDate.split('-').reverse().join('/')}</strong></span>
                              <span>•</span>
                              <span>Slots de <strong>{b.durationMinutes} min</strong></span>
                            </div>
                          </div>
                        </div>

                        <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                          <button
                            type="button"
                            onClick={() => handleStartEditBlock(b)}
                            style={{
                              padding: '6px 12px',
                              borderRadius: '6px',
                              background: 'var(--adm-bg-card)',
                              border: '1px solid var(--adm-border)',
                              color: '#0284C7',
                              fontSize: '0.78rem',
                              fontWeight: 700,
                              cursor: 'pointer',
                              display: 'inline-flex',
                              alignItems: 'center',
                              gap: '4px',
                            }}
                          >
                            <Edit3 size={13} />
                            Editar Bloco
                          </button>

                          <button
                            type="button"
                            onClick={() => handleRemoveBlockRule(b.id)}
                            style={{
                              background: 'transparent',
                              border: 'none',
                              color: '#EF4444',
                              cursor: 'pointer',
                              padding: '6px',
                              borderRadius: '6px',
                            }}
                            title="Remover Bloco"
                          >
                            <Trash2 size={16} />
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}

            {/* Visualização 2: Editor de Bloco (Passo 1 e Passo 2) */}
            {blockViewMode === 'editor' && (
              <div style={{
                padding: '24px',
                borderRadius: '14px',
                background: 'var(--adm-bg-card)',
                border: '1px solid var(--adm-border, #E2E8F0)',
                display: 'flex',
                flexDirection: 'column',
                gap: '18px',
                boxShadow: '0 2px 8px rgba(0,0,0,0.03)',
              }}>
                {blockCreationStep === 1 ? (
                  <>
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                        <CalendarRange size={20} color="#0284C7" />
                        <h3 style={{ margin: 0, fontSize: '1.05rem', fontWeight: 800, color: 'var(--adm-text-title, #0F172A)' }}>
                          {editingBlockId ? 'Editar Período do Bloco' : 'Passo 1: Selecionar o Período do Bloco'}
                        </h3>
                      </div>

                      <button
                        type="button"
                        onClick={() => setBlockViewMode('list')}
                        style={{
                          background: 'transparent',
                          border: 'none',
                          color: 'var(--adm-text-muted)',
                          cursor: 'pointer',
                          fontSize: '0.80rem',
                          fontWeight: 700,
                        }}
                      >
                        Cancelar
                      </button>
                    </div>

                    <div style={{ display: 'grid', gridTemplateColumns: '1.3fr 1.4fr auto', gap: '14px', alignItems: 'flex-end' }}>
                      <div>
                        <label style={{ display: 'block', fontSize: '0.72rem', fontWeight: 700, color: 'var(--adm-text-muted)', marginBottom: '4px' }}>
                          TÍTULO DO BLOCO
                        </label>
                        <input
                          type="text"
                          placeholder="Ex: Mutirão de Visitas, Campanha de Férias..."
                          value={newBlockTitle}
                          onChange={e => setNewBlockTitle(e.target.value)}
                          style={{
                            width: '100%',
                            padding: '8px 12px',
                            borderRadius: '8px',
                            background: 'var(--adm-bg-card)',
                            color: 'var(--adm-text-title)',
                            border: '1px solid var(--adm-border)',
                            fontSize: '0.82rem',
                            fontWeight: 600,
                          }}
                        />
                      </div>

                      <div>
                        <label style={{ display: 'block', fontSize: '0.72rem', fontWeight: 700, color: 'var(--adm-text-muted)', marginBottom: '4px' }}>
                          PERÍODO (INÍCIO E TÉRMINO) *
                        </label>
                        <DateRangeField
                          className="adm-input"
                          start={newBlockStart}
                          end={newBlockEnd}
                          onChange={(start, end) => { setNewBlockStart(start); setNewBlockEnd(end); }}
                          placeholder="Escolha o primeiro e o último dia"
                          style={{ width: '100%' }}
                          aria-label="Período do bloco"
                        />
                      </div>

                      <button
                        type="button"
                        onClick={handleAdvanceBlockStep}
                        style={{
                          padding: '9px 18px',
                          borderRadius: '8px',
                          background: '#0284C7',
                          color: '#FFFFFF',
                          border: 'none',
                          fontSize: '0.82rem',
                          fontWeight: 700,
                          cursor: 'pointer',
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: '6px',
                        }}
                      >
                        <span>Avançar para Calendário do Bloco</span>
                        <ArrowRight size={15} />
                      </button>
                    </div>
                  </>
                ) : (
                  <>
                    {/* Passo 2: Calendário Split-View do Bloco */}
                    {(() => {
                      const totalDaysCount = blockPeriodDays.length;
                      const configuredDaysCount = blockPeriodDays.filter(d => blockDaysConfig[d]?.isConfigured).length;
                      const unconfiguredDaysCount = totalDaysCount - configuredDaysCount;
                      const activeDaysCount = blockPeriodDays.filter(d => blockDaysConfig[d]?.isConfigured && blockDaysConfig[d]?.enabled).length;
                      const deactivatedDaysCount = blockPeriodDays.filter(d => blockDaysConfig[d]?.isConfigured && !blockDaysConfig[d]?.enabled).length;

                      const selectedCfg = selectedBlockDate ? (blockDaysConfig[selectedBlockDate] || {
                        enabled: true,
                        isConfigured: false,
                        startTime: newBlockDefaultStartTime,
                        endTime: newBlockDefaultEndTime,
                        durationMinutes: newBlockDuration || 60,
                        maxConcurrentPerSlot: currentRule.maxConcurrentPerSlot || 3,
                        maxPaxPerSlot: currentRule.maxPaxPerSlot || 15,
                        timeSlots: generateSlotsFromRange(newBlockDefaultStartTime, newBlockDefaultEndTime, newBlockDuration || 60),
                      }) : null;

                      const selectedDaySlots = selectedCfg?.enabled 
                        ? (selectedCfg.timeSlots && selectedCfg.timeSlots.length > 0
                            ? selectedCfg.timeSlots 
                            : generateSlotsFromRange(selectedCfg.startTime, selectedCfg.endTime, selectedCfg.durationMinutes || 60))
                        : [];

                      return (
                        <div style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>
                          {/* Cabeçalho do Bloco e Status */}
                          <div style={{
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'space-between',
                            flexWrap: 'wrap',
                            gap: '14px',
                            paddingBottom: '16px',
                            borderBottom: '1px solid var(--adm-border, #E2E8F0)',
                          }}>
                            <div style={{ display: 'flex', flexDirection: 'column', gap: '4px', flex: 1, minWidth: '280px' }}>
                              <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                                <button
                                  type="button"
                                  onClick={() => setBlockCreationStep(1)}
                                  style={{
                                    background: 'transparent',
                                    border: '1px solid var(--adm-border)',
                                    borderRadius: '6px',
                                    padding: '4px 8px',
                                    color: 'var(--adm-text-muted)',
                                    cursor: 'pointer',
                                    display: 'inline-flex',
                                    alignItems: 'center',
                                    gap: '4px',
                                    fontSize: '0.74rem',
                                    fontWeight: 700,
                                  }}
                                >
                                  <ArrowLeft size={14} />
                                  <span>Alterar Período</span>
                                </button>
                                <span style={{ fontSize: '0.80rem', fontWeight: 700, color: 'var(--adm-text-muted)' }}>
                                  Período: <strong>{newBlockStart.split('-').reverse().join('/')}</strong> até <strong>{newBlockEnd.split('-').reverse().join('/')}</strong> ({totalDaysCount} dias)
                                </span>
                              </div>

                              <input
                                type="text"
                                placeholder="TÍTULO DO BLOCO (Ex: FÉRIAS DE OUTUBRO, RECESSO...)"
                                value={newBlockTitle}
                                onChange={e => setNewBlockTitle(e.target.value)}
                                style={{
                                  fontSize: '1.25rem',
                                  fontWeight: 900,
                                  color: 'var(--adm-text-title)',
                                  border: 'none',
                                  borderBottom: '2px solid transparent',
                                  padding: '4px 0',
                                  outline: 'none',
                                  background: 'transparent',
                                  textTransform: 'uppercase',
                                  letterSpacing: '-0.02em',
                                }}
                                onFocus={e => e.target.style.borderBottomColor = '#0284C7'}
                                onBlur={e => e.target.style.borderBottomColor = 'transparent'}
                              />
                            </div>

                            <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
                              {unconfiguredDaysCount === 0 ? (
                                <div style={{
                                  display: 'inline-flex',
                                  alignItems: 'center',
                                  gap: '6px',
                                  background: 'rgba(34, 197, 94, 0.12)',
                                  color: '#15803D',
                                  padding: '6px 12px',
                                  borderRadius: '8px',
                                  fontSize: '0.80rem',
                                  fontWeight: 800,
                                  border: '1px solid #86EFAC',
                                }}>
                                  <Check size={16} />
                                  <span>Todas as {totalDaysCount} datas configuradas</span>
                                </div>
                              ) : (
                                <div style={{
                                  display: 'inline-flex',
                                  alignItems: 'center',
                                  gap: '6px',
                                  background: 'rgba(245, 158, 11, 0.14)',
                                  color: '#B45309',
                                  padding: '6px 12px',
                                  borderRadius: '8px',
                                  fontSize: '0.80rem',
                                  fontWeight: 800,
                                  border: '1px solid #FCD34D',
                                }}>
                                  <AlertCircle size={16} />
                                  <span>{unconfiguredDaysCount} data(s) pendente(s) de configuração</span>
                                </div>
                              )}

                              {unconfiguredDaysCount > 0 && (
                                <button
                                  type="button"
                                  onClick={handleConfigureAllRemaining}
                                  style={{
                                    display: 'inline-flex',
                                    alignItems: 'center',
                                    gap: '6px',
                                    padding: '7px 14px',
                                    borderRadius: '8px',
                                    background: '#0284C7',
                                    color: '#FFFFFF',
                                    border: 'none',
                                    fontSize: '0.78rem',
                                    fontWeight: 700,
                                    cursor: 'pointer',
                                    boxShadow: '0 2px 6px rgba(2,132,199,0.2)',
                                  }}
                                  title="Aprova e marca todas as datas pendentes com o horário padrão"
                                >
                                  <Sparkles size={14} />
                                  <span>Configurar Restantes com Padrão</span>
                                </button>
                              )}
                            </div>
                          </div>

                          {/* TELA DIVIDIDA (SPLIT-VIEW): Calendário Mensal à Esquerda e Configuração do Dia à Direita */}
                          <div style={{
                            display: 'grid',
                            gridTemplateColumns: 'minmax(0, 1.8fr) minmax(260px, 0.85fr)',
                            gap: '24px',
                            alignItems: 'start',
                          }}>
                            {/* COLUNA ESQUERDA: Calendário Mensal */}
                            <div style={{
                              background: 'var(--adm-bg-card)',
                              borderRadius: '14px',
                              border: '1px solid var(--adm-border, #E2E8F0)',
                              padding: '20px',
                              display: 'flex',
                              flexDirection: 'column',
                              gap: '14px',
                              boxShadow: '0 2px 8px rgba(0,0,0,0.02)',
                            }}>
                              {/* Barra de Navegação do Mês */}
                              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                                <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                                  <button
                                    type="button"
                                    onClick={() => setBlockCalendarMonth(prev => new Date(prev.getFullYear(), prev.getMonth() - 1, 1))}
                                    style={{ background: 'transparent', border: '1px solid var(--adm-border)', color: 'var(--adm-text-body)', padding: '5px 8px', borderRadius: '6px', cursor: 'pointer' }}
                                    title="Mês Anterior"
                                  >
                                    <ChevronLeft size={16} />
                                  </button>
                                  <MonthYearSwitcher year={blockCalendarMonth.getFullYear()} month={blockCalendarMonth.getMonth()}
                                    label={formatMonthYear(blockCalendarMonth)}
                                    onChange={(y, m) => setBlockCalendarMonth(new Date(y, m, 1))}
                                    style={{ fontSize: '0.95rem', fontWeight: 800, minWidth: '160px', textAlign: 'center', textTransform: 'capitalize' }} />
                                  <button
                                    type="button"
                                    onClick={() => setBlockCalendarMonth(prev => new Date(prev.getFullYear(), prev.getMonth() + 1, 1))}
                                    style={{ background: 'transparent', border: '1px solid var(--adm-border)', color: 'var(--adm-text-body)', padding: '5px 8px', borderRadius: '6px', cursor: 'pointer' }}
                                    title="Próximo Mês"
                                  >
                                    <ChevronRight size={16} />
                                  </button>
                                </div>

                                <button
                                  type="button"
                                  onClick={() => {
                                    const [y, m] = newBlockStart.split('-').map(Number);
                                    setBlockCalendarMonth(new Date(y, m - 1, 1));
                                  }}
                                  style={{
                                    background: 'transparent',
                                    border: '1px solid var(--adm-border)',
                                    padding: '4px 10px',
                                    borderRadius: '6px',
                                    fontSize: '0.74rem',
                                    fontWeight: 700,
                                    color: 'var(--adm-text-muted)',
                                    cursor: 'pointer',
                                  }}
                                >
                                  Início do Bloco
                                </button>
                              </div>

                              {/* Legenda Visual de Status */}
                              <div style={{ display: 'flex', alignItems: 'center', gap: '14px', flexWrap: 'wrap', fontSize: '0.72rem', padding: '6px 0', borderBottom: '1px solid var(--adm-border)' }}>
                                <div style={{ display: 'flex', alignItems: 'center', gap: '5px' }}>
                                  <span style={{ width: '12px', height: '12px', borderRadius: '3px', background: 'var(--adm-bg-input)', border: '1px solid var(--adm-border)' }} />
                                  <span style={{ color: 'var(--adm-text-muted)' }}>Fora do Bloco</span>
                                </div>
                                <div style={{ display: 'flex', alignItems: 'center', gap: '5px' }}>
                                  <span style={{ width: '12px', height: '12px', borderRadius: '3px', background: 'var(--adm-bg-card)', border: '1px solid var(--adm-border)' }} />
                                  <span style={{ color: 'var(--adm-text-body)', fontWeight: 600 }}>Pendente ({unconfiguredDaysCount})</span>
                                </div>
                                <div style={{ display: 'flex', alignItems: 'center', gap: '5px' }}>
                                  <span style={{ width: '12px', height: '12px', borderRadius: '3px', background: 'rgba(34, 197, 94, 0.12)', border: '1px solid #22C55E' }} />
                                  <span style={{ color: '#15803D', fontWeight: 700 }}>Ativo & Configurado ({activeDaysCount})</span>
                                </div>
                                <div style={{ display: 'flex', alignItems: 'center', gap: '5px' }}>
                                  <span style={{ width: '12px', height: '12px', borderRadius: '3px', background: 'rgba(239, 68, 68, 0.10)', border: '1px solid #EF4444' }} />
                                  <span style={{ color: '#DC2626', fontWeight: 700 }}>Desativado ({deactivatedDaysCount})</span>
                                </div>

                                {/* Áudio 6: Botões de ação rápida para ativar ou desativar todas as datas */}
                                <div style={{ marginLeft: 'auto', display: 'flex', alignItems: 'center', gap: '8px' }}>
                                  <button
                                    type="button"
                                    onClick={() => handleToggleAllBlockDays(true)}
                                    style={{
                                      background: 'rgba(34, 197, 94, 0.12)',
                                      border: '1px solid #86EFAC',
                                      color: '#15803D',
                                      padding: '3px 8px',
                                      borderRadius: '6px',
                                      fontSize: '0.68rem',
                                      fontWeight: 700,
                                      cursor: 'pointer',
                                    }}
                                  >
                                    Ativar Todas
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => handleToggleAllBlockDays(false)}
                                    style={{
                                      background: 'rgba(239, 68, 68, 0.10)',
                                      border: '1px solid #FECACA',
                                      color: '#DC2626',
                                      padding: '3px 8px',
                                      borderRadius: '6px',
                                      fontSize: '0.68rem',
                                      fontWeight: 700,
                                      cursor: 'pointer',
                                    }}
                                  >
                                    Desativar Todas
                                  </button>
                                </div>
                              </div>

                              {/* Grade de 7 Colunas: Seg a Dom */}
                              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(7, 1fr)', gap: '8px' }}>
                                {['Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb', 'Dom'].map(w => (
                                  <span key={w} style={{ textAlign: 'center', fontSize: '0.72rem', fontWeight: 800, color: 'var(--adm-text-muted)', padding: '4px 0' }}>
                                    {w}
                                  </span>
                                ))}

                                {blockCalendarDays.map((cell, idx) => {
                                  if (!cell.isInBlock) {
                                    // Célula fora do bloco: cinza, sem número de dia, desabilitada
                                    return (
                                      <div
                                        key={cell.dateStr || `empty-${idx}`}
                                        style={{
                                          minHeight: '85px',
                                          borderRadius: '10px',
                                          background: 'var(--adm-bg-input)',
                                          border: '1px solid var(--adm-border)',
                                          cursor: 'not-allowed',
                                        }}
                                      />
                                    );
                                  }

                                  const cfg = blockDaysConfig[cell.dateStr];
                                  const isConfigured = Boolean(cfg?.isConfigured);
                                  const isEnabled = Boolean(cfg?.enabled);
                                  const isSelected = cell.dateStr === selectedBlockDate;

                                  // Cores de fundo e borda baseadas no status
                                  let bg = 'var(--adm-bg-card)';
                                  let borderColor = 'var(--adm-border)';
                                  if (isConfigured) {
                                    if (isEnabled) {
                                      bg = 'rgba(34, 197, 94, 0.12)';
                                      borderColor = '#22C55E';
                                    } else {
                                      bg = 'rgba(239, 68, 68, 0.10)';
                                      borderColor = '#EF4444';
                                    }
                                  } else if (isSelected) {
                                    // Destaca em amarelo suave enquanto pendente
                                    bg = 'rgba(245, 158, 11, 0.14)';
                                    borderColor = '#F59E0B';
                                  }

                                  return (
                                    <div
                                      key={cell.dateStr}
                                      onClick={() => setSelectedBlockDate(cell.dateStr)}
                                      style={{
                                        minHeight: '85px',
                                        borderRadius: '10px',
                                        background: bg,
                                        border: `1.5px solid ${borderColor}`,
                                        padding: '8px',
                                        display: 'flex',
                                        flexDirection: 'column',
                                        justifyContent: 'space-between',
                                        cursor: 'pointer',
                                        position: 'relative',
                                        boxShadow: isSelected ? '0 0 0 2px var(--adm-accent), 0 4px 12px rgba(2,132,199,0.18)' : 'none',
                                        transition: 'background-color 0.12s ease, border-color 0.12s ease, color 0.12s ease, box-shadow 0.12s ease, opacity 0.12s ease, transform 0.12s ease',
                                      }}
                                    >
                                      {/* Topo da Célula com Dia */}
                                      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                                        <span style={{
                                          fontSize: '0.90rem',
                                          fontWeight: 800,
                                          color: !isConfigured ? '#334155' : (isEnabled ? '#15803D' : '#DC2626'),
                                        }}>
                                          {cell.dayNumber}
                                        </span>

                                        {isSelected && (
                                          <span style={{
                                            fontSize: '0.60rem',
                                            fontWeight: 800,
                                            padding: '1px 5px',
                                            borderRadius: '4px',
                                            background: '#0284C7',
                                            color: '#FFFFFF',
                                          }}>
                                            Editando
                                          </span>
                                        )}
                                      </div>

                                      {/* Centro da Célula com Ícone Lucide Check ou X */}
                                      <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: '2px', padding: '4px 0' }}>
                                        {isConfigured ? (
                                          isEnabled ? (
                                            <>
                                              <Check size={28} color="#16A34A" strokeWidth={2.8} />
                                              <span style={{ fontSize: '0.62rem', fontWeight: 800, color: '#15803D' }}>
                                                {cfg?.startTime}-{cfg?.endTime}
                                              </span>
                                            </>
                                          ) : (
                                            <>
                                              <X size={28} color="#DC2626" strokeWidth={2.8} />
                                              <span style={{ fontSize: '0.62rem', fontWeight: 800, color: '#DC2626' }}>
                                                Desativado
                                              </span>
                                            </>
                                          )
                                        ) : (
                                          <span style={{ fontSize: '0.66rem', fontWeight: 700, color: 'var(--adm-text-muted)', fontStyle: 'italic' }}>
                                            Pendente
                                          </span>
                                        )}
                                      </div>
                                    </div>
                                  );
                                })}
                              </div>
                            </div>

                            {/* COLUNA DIREITA: Card de Configuração da Data Selecionada */}
                            <div style={{
                              background: 'var(--adm-bg-card)',
                              borderRadius: '14px',
                              border: '1px solid var(--adm-border, #E2E8F0)',
                              padding: '20px',
                              display: 'flex',
                              flexDirection: 'column',
                              gap: '16px',
                              boxShadow: '0 4px 16px rgba(0,0,0,0.04)',
                              position: 'sticky',
                              top: '20px',
                            }}>
                              {selectedBlockDate && selectedCfg ? (
                                <>
                                  {/* Cabeçalho do Card da Data Selecionada */}
                                  <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: '10px', paddingBottom: '14px', borderBottom: '1px solid var(--adm-border)' }}>
                                    <Checkbox
                                      checked={selectedCfg.enabled}
                                      onChange={e => handleUpdateSelectedBlockDay({ enabled: e.target.checked })}
                                      size={18}
                                      style={{ alignItems: 'center', gap: '10px' }}
                                      label={(
                                        <div>
                                          <span style={{ display: 'block', fontSize: '0.95rem', fontWeight: 800, color: 'var(--adm-text-title)' }}>
                                            {formatDateLong(selectedBlockDate)}
                                          </span>
                                          <span style={{ fontSize: '0.74rem', fontWeight: 600, color: 'var(--adm-text-muted)' }}>
                                            {formatWeekdayLong(selectedBlockDate)}
                                          </span>
                                        </div>
                                      )}
                                    />

                                    <span style={{
                                      fontSize: '0.70rem',
                                      fontWeight: 800,
                                      padding: '3px 8px',
                                      borderRadius: '6px',
                                      background: !selectedCfg.isConfigured ? '#FEF3C7' : (selectedCfg.enabled ? '#DCFCE7' : '#FEE2E2'),
                                      color: !selectedCfg.isConfigured ? '#B45309' : (selectedCfg.enabled ? '#15803D' : '#DC2626'),
                                      border: `1px solid ${!selectedCfg.isConfigured ? '#FCD34D' : (selectedCfg.enabled ? '#86EFAC' : '#FCA5A5')}`,
                                      whiteSpace: 'nowrap',
                                    }}>
                                      {!selectedCfg.isConfigured ? 'Pendente' : (selectedCfg.enabled ? 'Ativo' : 'Desativado')}
                                    </span>
                                  </div>

                                  {selectedCfg.enabled ? (
                                    <>
                                      {/* Faixa de Horário */}
                                      <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                                        <div style={{ flex: 1 }}>
                                          <label style={{ display: 'block', fontSize: '0.70rem', fontWeight: 700, color: 'var(--adm-text-muted)', marginBottom: '3px' }}>
                                            INÍCIO
                                          </label>
                                          <input
                                            type="time"
                                            value={selectedCfg.startTime}
                                            onChange={e => handleUpdateSelectedBlockDay({ startTime: e.target.value })}
                                            style={{
                                              width: '100%',
                                              padding: '6px 10px',
                                              borderRadius: '6px',
                                              border: '1px solid var(--adm-border)',
                                              fontSize: '0.85rem',
                                              fontWeight: 800,
                                            }}
                                          />
                                        </div>
                                        <span style={{ paddingTop: '16px', fontSize: '0.74rem', fontWeight: 700, color: 'var(--adm-text-muted)' }}>às</span>
                                        <div style={{ flex: 1 }}>
                                          <label style={{ display: 'block', fontSize: '0.70rem', fontWeight: 700, color: 'var(--adm-text-muted)', marginBottom: '3px' }}>
                                            TÉRMINO
                                          </label>
                                          <input
                                            type="time"
                                            value={selectedCfg.endTime}
                                            onChange={e => handleUpdateSelectedBlockDay({ endTime: e.target.value })}
                                            style={{
                                              width: '100%',
                                              padding: '6px 10px',
                                              borderRadius: '6px',
                                              border: '1px solid var(--adm-border)',
                                              fontSize: '0.85rem',
                                              fontWeight: 800,
                                            }}
                                          />
                                        </div>
                                      </div>

                                      {/* Campos de Configuração por Data: Duração, PAX e Vagas */}
                                      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '10px' }}>
                                        <div style={{ gridColumn: 'span 2' }}>
                                          <label style={{ display: 'block', fontSize: '0.70rem', fontWeight: 700, color: 'var(--adm-text-muted)', marginBottom: '3px' }}>
                                            DURAÇÃO DO HORÁRIO (MINUTOS)
                                          </label>
                                          <div style={{ display: 'flex', gap: '8px', alignItems: 'center' }}>
                                            <Select
                                              value={selectedCfg.durationMinutes}
                                              onChange={e => handleUpdateSelectedBlockDay({ durationMinutes: Number(e.target.value) })}
                                              style={{
                                                flex: 1,
                                                padding: '7px 10px',
                                                borderRadius: '6px',
                                                border: '1px solid var(--adm-border)',
                                                fontSize: '0.80rem',
                                                fontWeight: 700,
                                                background: 'var(--adm-bg-card)',
                                                color: 'var(--adm-text-title)',
                                              }}
                                            >
                                              {DURATION_OPTIONS.map(opt => (
                                                <option key={opt.value} value={opt.value}>{opt.label}</option>
                                              ))}
                                              {!DURATION_OPTIONS.some(opt => opt.value === selectedCfg.durationMinutes) && (
                                                <option value={selectedCfg.durationMinutes}>{selectedCfg.durationMinutes} minutos (Personalizado)</option>
                                              )}
                                            </Select>
                                            <div style={{ display: 'flex', alignItems: 'center', gap: '4px' }}>
                                              <input
                                                type="number"
                                                min={5}
                                                max={480}
                                                step={5}
                                                value={selectedCfg.durationMinutes}
                                                onChange={e => handleUpdateSelectedBlockDay({ durationMinutes: Math.max(5, Number(e.target.value)) })}
                                                style={{
                                                  width: '72px',
                                                  padding: '7px 8px',
                                                  borderRadius: '6px',
                                                  border: '1px solid var(--adm-border)',
                                                  fontSize: '0.82rem',
                                                  fontWeight: 800,
                                                  background: 'var(--adm-bg-card)',
                                                  color: 'var(--adm-text-title)',
                                                  textAlign: 'center',
                                                }}
                                                title="Digitar duração personalizada em minutos"
                                              />
                                              <span style={{ fontSize: '0.72rem', fontWeight: 700, color: 'var(--adm-text-muted)' }}>min</span>
                                            </div>
                                          </div>
                                        </div>

                                        <div>
                                          <label style={{ display: 'block', fontSize: '0.70rem', fontWeight: 700, color: 'var(--adm-text-muted)', marginBottom: '3px' }}>
                                            VAGAS SIMULTÂNEAS
                                          </label>
                                          <input
                                            type="number"
                                            min={1}
                                            max={20}
                                            value={selectedCfg.maxConcurrentPerSlot}
                                            onChange={e => handleUpdateSelectedBlockDay({ maxConcurrentPerSlot: Math.max(1, Number(e.target.value)) })}
                                            style={{
                                              width: '100%',
                                              padding: '6px 10px',
                                              borderRadius: '6px',
                                              border: '1px solid var(--adm-border)',
                                              fontSize: '0.82rem',
                                              fontWeight: 800,
                                              background: 'var(--adm-bg-card)',
                                              color: 'var(--adm-text-title)',
                                            }}
                                          />
                                        </div>

                                        <div>
                                          <label style={{ display: 'block', fontSize: '0.70rem', fontWeight: 700, color: 'var(--adm-text-muted)', marginBottom: '3px' }}>
                                            PAX MÁX. POR FAMÍLIA
                                          </label>
                                          <input
                                            type="number"
                                            min={1}
                                            max={50}
                                            value={selectedCfg.maxPaxPerSlot}
                                            onChange={e => handleUpdateSelectedBlockDay({ maxPaxPerSlot: Math.max(1, Number(e.target.value)) })}
                                            style={{
                                              width: '100%',
                                              padding: '6px 10px',
                                              borderRadius: '6px',
                                              border: '1px solid var(--adm-border)',
                                              fontSize: '0.82rem',
                                              fontWeight: 800,
                                              background: 'var(--adm-bg-card)',
                                              color: 'var(--adm-text-title)',
                                            }}
                                          />
                                        </div>
                                      </div>

                                      {/* Lista de Slots Calculados em Tempo Real */}
                                      <div style={{ marginTop: '4px' }}>
                                        <label style={{ display: 'block', fontSize: '0.70rem', fontWeight: 700, color: 'var(--adm-text-muted)', marginBottom: '6px' }}>
                                          HORÁRIOS DISPONÍVEIS ({selectedDaySlots.length} SLOTS)
                                        </label>
                                        <div style={{
                                          maxHeight: '180px',
                                          overflowY: 'auto',
                                          display: 'grid',
                                          gridTemplateColumns: 'repeat(auto-fill, minmax(75px, 1fr))',
                                          gap: '6px',
                                          paddingRight: '4px',
                                        }}>
                                          {selectedDaySlots.map(slot => (
                                            <div
                                              key={slot}
                                              style={{
                                                padding: '7px 8px',
                                                borderRadius: '8px',
                                                background: 'rgba(34, 197, 94, 0.12)',
                                                border: '1px solid #BBF7D0',
                                                color: '#15803D',
                                                fontWeight: 800,
                                                fontSize: '0.82rem',
                                                textAlign: 'center',
                                              }}
                                            >
                                              {slot}
                                            </div>
                                          ))}
                                        </div>
                                      </div>

                                      {/* Ações Rápidas da Data */}
                                      <div style={{ display: 'flex', flexDirection: 'column', gap: '8px', paddingTop: '10px', borderTop: '1px solid var(--adm-border)' }}>
                                        <button
                                          type="button"
                                          onClick={handleApplySelectedBlockDayToAll}
                                          style={{
                                            padding: '8px 12px',
                                            borderRadius: '8px',
                                            background: 'var(--adm-bg-input)',
                                            border: '1px solid var(--adm-border)',
                                            color: 'var(--adm-text-title)',
                                            fontSize: '0.76rem',
                                            fontWeight: 700,
                                            cursor: 'pointer',
                                            display: 'inline-flex',
                                            alignItems: 'center',
                                            justifyContent: 'center',
                                            gap: '6px',
                                          }}
                                        >
                                          <Copy size={14} />
                                          <span>Aplicar Horário a Todas as Datas do Bloco</span>
                                        </button>

                                        {/* Áudio 6: Replicar apenas para os mesmos dias da semana dentro do bloco */}
                                        {selectedWeekdayInfo.pluralName && (
                                          <button
                                            type="button"
                                            onClick={handleApplySelectedBlockDayToSameWeekday}
                                            style={{
                                              padding: '8px 12px',
                                              borderRadius: '8px',
                                              background: 'rgba(59, 130, 246, 0.08)',
                                              border: '1px solid rgba(59, 130, 246, 0.35)',
                                              color: '#1D4ED8',
                                              fontSize: '0.76rem',
                                              fontWeight: 700,
                                              cursor: 'pointer',
                                              display: 'inline-flex',
                                              alignItems: 'center',
                                              justifyContent: 'center',
                                              gap: '6px',
                                            }}
                                          >
                                            <Calendar size={14} />
                                            <span>Replicar para todas as {selectedWeekdayInfo.pluralName} do bloco</span>
                                          </button>
                                        )}

                                        <button
                                          type="button"
                                          onClick={() => handleUpdateSelectedBlockDay({ enabled: false })}
                                          style={{
                                            padding: '6px 12px',
                                            borderRadius: '6px',
                                            background: 'transparent',
                                            border: 'none',
                                            color: '#EF4444',
                                            fontSize: '0.74rem',
                                            fontWeight: 700,
                                            cursor: 'pointer',
                                          }}
                                        >
                                          Desativar Atendimento neste Dia
                                        </button>
                                      </div>
                                    </>
                                  ) : (
                                    <div style={{
                                      padding: '20px 14px',
                                      background: 'rgba(239, 68, 68, 0.10)',
                                      borderRadius: '10px',
                                      border: '1px solid #FECACA',
                                      textAlign: 'center',
                                      display: 'flex',
                                      flexDirection: 'column',
                                      gap: '12px',
                                      alignItems: 'center',
                                    }}>
                                      <X size={32} color="#DC2626" />
                                      <div>
                                        <strong style={{ display: 'block', fontSize: '0.84rem', color: '#DC2626' }}>
                                          Dia Desativado no Bloco
                                        </strong>
                                        <p style={{ margin: '4px 0 0', fontSize: '0.74rem', color: 'var(--adm-text-muted)' }}>
                                          Nenhum horário será ofertado aos clientes para agendamento nesta data.
                                        </p>
                                      </div>

                                      <button
                                        type="button"
                                        onClick={() => handleUpdateSelectedBlockDay({ enabled: true })}
                                        style={{
                                          padding: '7px 16px',
                                          borderRadius: '8px',
                                          background: '#10B981',
                                          color: '#FFFFFF',
                                          border: 'none',
                                          fontSize: '0.78rem',
                                          fontWeight: 700,
                                          cursor: 'pointer',
                                          display: 'inline-flex',
                                          alignItems: 'center',
                                          gap: '6px',
                                        }}
                                      >
                                        <Check size={14} />
                                        <span>Reativar Atendimento</span>
                                      </button>
                                    </div>
                                  )}
                                </>
                              ) : (
                                <div style={{ textAlign: 'center', padding: '30px 10px', color: 'var(--adm-text-muted)', fontSize: '0.82rem' }}>
                                  <Calendar size={28} color="#94A3B8" style={{ marginBottom: '8px' }} />
                                  <p style={{ margin: 0, fontWeight: 700 }}>Selecione uma data no calendário</p>
                                  <span style={{ fontSize: '0.74rem' }}>Clique em qualquer dia do bloco para configurar seus horários.</span>
                                </div>
                              )}
                            </div>
                          </div>
                        </div>
                      );
                    })()}
                  </>
                )}
              </div>
            )}
          </div>
        )}

        {/* ═══════════════════════════════════════════════════════════════════
            MODO 3: POR DATA ESPECÍFICA (LISTA DE DATAS + CALENDÁRIO)
            ═══════════════════════════════════════════════════════════════════ */}
        {activeMode === 'override' && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>
            {/* Cabeçalho da Configuração por Data */}
            <div style={{
              background: 'var(--adm-bg-card)',
              borderRadius: '14px',
              border: '1px solid var(--adm-border, #E2E8F0)',
              padding: '20px 24px',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              flexWrap: 'wrap',
              gap: '14px',
              boxShadow: '0 2px 8px rgba(0,0,0,0.03)',
            }}>
              <div>
                <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                  <Calendar size={22} color="#DC2626" />
                  <h3 style={{ margin: 0, fontSize: '1.08rem', fontWeight: 900, color: 'var(--adm-text-title, #0F172A)' }}>
                    Configuração por Data Específica (Bloqueios e Horários Especiais)
                  </h3>
                  <span style={{
                    fontSize: '0.68rem',
                    fontWeight: 800,
                    padding: '2px 8px',
                    borderRadius: '6px',
                    background: dateOverrides.length > 0 ? 'rgba(239,68,68,0.12)' : 'rgba(100,116,139,0.12)',
                    color: dateOverrides.length > 0 ? '#DC2626' : '#64748B',
                    border: `1px solid ${dateOverrides.length > 0 ? 'rgba(239,68,68,0.25)' : 'rgba(100,116,139,0.2)'}`,
                  }}>
                    {dateOverrides.length} data(s) personalizada(s)
                  </span>
                </div>
                <p style={{ margin: '4px 0 0', fontSize: '0.78rem', color: 'var(--adm-text-muted)' }}>
                  Navegue livremente pelo calendário mensal à esquerda, clique em qualquer dia e ajuste os horários ou bloqueie o atendimento à direita.
                </p>
              </div>

              <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                <button
                  type="button"
                  onClick={() => {
                    const today = new Date().toISOString().split('T')[0];
                    handleSelectOverrideDate(today);
                    setOverrideCalendarMonth(new Date());
                  }}
                  style={{
                    padding: '7px 14px',
                    borderRadius: '8px',
                    background: 'var(--adm-bg-input)',
                    border: '1px solid var(--adm-border)',
                    color: 'var(--adm-text-body)',
                    fontSize: '0.78rem',
                    fontWeight: 700,
                    cursor: 'pointer',
                  }}
                >
                  Ir para Data Atual
                </button>
              </div>
            </div>

            {/* TELA DIVIDIDA (SPLIT-VIEW): Calendário 100% Livre à Esquerda e Painel do Dia à Direita */}
            <div style={{
              display: 'grid',
              gridTemplateColumns: 'minmax(0, 1.8fr) minmax(280px, 0.95fr)',
              gap: '24px',
              alignItems: 'start',
            }}>
              {/* COLUNA ESQUERDA: Calendário Mensal 100% Livre */}
              <div style={{
                background: 'var(--adm-bg-card)',
                borderRadius: '14px',
                border: '1px solid var(--adm-border, #E2E8F0)',
                padding: '20px',
                display: 'flex',
                flexDirection: 'column',
                gap: '14px',
                boxShadow: '0 2px 8px rgba(0,0,0,0.02)',
              }}>
                {/* Navegação de Mês */}
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                    <button
                      type="button"
                      onClick={() => setOverrideCalendarMonth(prev => new Date(prev.getFullYear(), prev.getMonth() - 1, 1))}
                      style={{ background: 'transparent', border: '1px solid var(--adm-border)', color: 'var(--adm-text-body)', padding: '5px 8px', borderRadius: '6px', cursor: 'pointer' }}
                      title="Mês Anterior"
                    >
                      <ChevronLeft size={16} />
                    </button>
                    <MonthYearSwitcher year={overrideCalendarMonth.getFullYear()} month={overrideCalendarMonth.getMonth()}
                      label={formatMonthYear(overrideCalendarMonth)}
                      onChange={(y, m) => setOverrideCalendarMonth(new Date(y, m, 1))}
                      style={{ fontSize: '0.95rem', fontWeight: 800, minWidth: '160px', textAlign: 'center', textTransform: 'capitalize', color: 'var(--adm-text-title)' }} />
                    <button
                      type="button"
                      onClick={() => setOverrideCalendarMonth(prev => new Date(prev.getFullYear(), prev.getMonth() + 1, 1))}
                      style={{ background: 'transparent', border: '1px solid var(--adm-border)', color: 'var(--adm-text-body)', padding: '5px 8px', borderRadius: '6px', cursor: 'pointer' }}
                      title="Próximo Mês"
                    >
                      <ChevronRight size={16} />
                    </button>
                  </div>

                  <div style={{ display: 'flex', alignItems: 'center', gap: '14px', fontSize: '0.72rem' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '5px' }}>
                      <span style={{ width: '10px', height: '10px', borderRadius: '3px', background: 'var(--adm-bg-input)', border: '1px solid var(--adm-border)' }} />
                      <span style={{ color: 'var(--adm-text-muted)' }}>Padrão</span>
                    </div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '5px' }}>
                      <span style={{ width: '10px', height: '10px', borderRadius: '3px', background: 'rgba(34, 197, 94, 0.12)', border: '1px solid #22C55E' }} />
                      <span style={{ color: '#15803D', fontWeight: 700 }}>Especial</span>
                    </div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '5px' }}>
                      <span style={{ width: '10px', height: '10px', borderRadius: '3px', background: 'rgba(239, 68, 68, 0.10)', border: '1px solid #EF4444' }} />
                      <span style={{ color: '#DC2626', fontWeight: 700 }}>Bloqueado</span>
                    </div>
                  </div>
                </div>

                {/* Grade de 7 Colunas: Seg a Dom */}
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(7, 1fr)', gap: '8px' }}>
                  {['Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb', 'Dom'].map(w => (
                    <span key={w} style={{ textAlign: 'center', fontSize: '0.72rem', fontWeight: 800, color: 'var(--adm-text-muted)', padding: '4px 0' }}>
                      {w}
                    </span>
                  ))}

                  {overrideCalendarDays.map((cell, idx) => {
                    if (!cell.isCurrentMonth) {
                      return <div key={`empty-${idx}`} style={{ minHeight: '80px', borderRadius: '8px' }} />;
                    }

                    const isSelected = selectedOverrideDate === cell.dateStr;
                    const ov = cell.override;
                    const isBlocked = ov?.isBlocked;
                    const isSpecial = Boolean(ov && !ov.isBlocked);

                    let bg = 'var(--adm-bg-card)';
                    let borderColor = 'var(--adm-border)';
                    let textColor = '#0F172A';

                    if (isBlocked) {
                      bg = 'rgba(239, 68, 68, 0.10)';
                      borderColor = '#FCA5A5';
                      textColor = '#DC2626';
                    } else if (isSpecial) {
                      bg = 'rgba(34, 197, 94, 0.12)';
                      borderColor = '#86EFAC';
                      textColor = '#15803D';
                    }

                    if (isSelected) {
                      borderColor = 'var(--adm-accent)';
                    }

                    return (
                      <div
                        key={cell.dateStr}
                        onClick={() => handleSelectOverrideDate(cell.dateStr)}
                        style={{
                          minHeight: '80px',
                          borderRadius: '10px',
                          border: isSelected ? '2px solid var(--adm-accent)' : `1px solid ${borderColor}`,
                          background: bg,
                          padding: '8px 6px',
                          display: 'flex',
                          flexDirection: 'column',
                          justifyContent: 'space-between',
                          cursor: 'pointer',
                          transition: 'background-color 0.15s ease, border-color 0.15s ease, color 0.15s ease, box-shadow 0.15s ease, opacity 0.15s ease, transform 0.15s ease',
                          boxShadow: isSelected ? '0 4px 12px rgba(0,0,0,0.1)' : 'none',
                        }}
                      >
                        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                          <span style={{ fontSize: '0.84rem', fontWeight: 900, color: textColor }}>
                            {cell.dayNumber}
                          </span>
                          {isBlocked && (
                            <span style={{ fontSize: '0.58rem', fontWeight: 800, padding: '1px 4px', borderRadius: '4px', background: '#EF4444', color: '#FFFFFF' }}>
                              Bloq
                            </span>
                          )}
                          {isSpecial && (
                            <span style={{ fontSize: '0.58rem', fontWeight: 800, padding: '1px 4px', borderRadius: '4px', background: '#10B981', color: '#FFFFFF' }}>
                              Especial
                            </span>
                          )}
                        </div>

                        <div style={{ fontSize: '0.66rem', color: isBlocked ? '#DC2626' : (isSpecial ? '#15803D' : '#64748B'), lineHeight: 1.2 }}>
                          {isBlocked 
                            ? (ov?.reason || 'Bloqueado')
                            : isSpecial 
                              ? `${ov?.startTime || '09:00'} - ${ov?.endTime || '18:00'}`
                              : 'Padrão da Casa'}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* COLUNA DIREITA: Painel da Data Selecionada */}
              <div style={{
                background: 'var(--adm-bg-card)',
                borderRadius: '14px',
                border: '1px solid var(--adm-border, #E2E8F0)',
                padding: '20px',
                display: 'flex',
                flexDirection: 'column',
                gap: '16px',
                boxShadow: '0 2px 8px rgba(0,0,0,0.02)',
              }}>
                <div>
                  <span style={{ fontSize: '0.70rem', fontWeight: 800, color: 'var(--adm-text-muted)', textTransform: 'uppercase' }}>
                    Data Selecionada
                  </span>
                  <h4 style={{ margin: '2px 0 0', fontSize: '1.05rem', fontWeight: 900, color: 'var(--adm-text-title)' }}>
                    {selectedOverrideDate ? selectedOverrideDate.split('-').reverse().join('/') : 'Nenhuma data selecionada'}
                  </h4>
                </div>

                {/* Toggle Aberto vs Bloqueado */}
                <div style={{
                  padding: '12px 14px',
                  borderRadius: '10px',
                  background: overrideIsBlocked ? '#FEF2F2' : '#F0FDF4',
                  border: `1px solid ${overrideIsBlocked ? '#FECACA' : '#BBF7D0'}`,
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                }}>
                  <div>
                    <div style={{ fontSize: '0.82rem', fontWeight: 800, color: overrideIsBlocked ? '#DC2626' : '#15803D' }}>
                      {overrideIsBlocked ? 'Dia Bloqueado / Sem Atendimento' : 'Dia Aberto para Atendimento'}
                    </div>
                    <div style={{ fontSize: '0.70rem', color: overrideIsBlocked ? '#B91C1C' : '#166534', marginTop: '1px' }}>
                      {overrideIsBlocked ? 'Nenhum agendamento será aceito nesta data.' : 'Horários configurados exclusivamente para este dia.'}
                    </div>
                  </div>

                  <ToggleSwitch
                    checked={!overrideIsBlocked}
                    onChange={val => setOverrideIsBlocked(!val)}
                    activeColor="#10B981"
                  />
                </div>

                {/* Campos se Bloqueado: Motivo */}
                {overrideIsBlocked ? (
                  <div>
                    <label style={{ display: 'block', fontSize: '0.74rem', fontWeight: 800, color: 'var(--adm-text-body)', marginBottom: '4px' }}>
                      Motivo do Bloqueio (Opcional)
                    </label>
                    <input
                      type="text"
                      value={overrideReason}
                      onChange={e => setOverrideReason(e.target.value)}
                      placeholder="Ex: Feriado Nacional, Manutenção, Evento Privado..."
                      style={{
                        width: '100%',
                        padding: '8px 12px',
                        borderRadius: '8px',
                        border: '1px solid var(--adm-border)',
                        fontSize: '0.80rem',
                        color: 'var(--adm-text-title)',
                        background: 'var(--adm-bg-card)',
                      }}
                    />
                  </div>
                ) : (
                  /* Campos se Aberto: Horários, Duração, Vagas e PAX */
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
                    {/* Horário Início e Fim */}
                    <div>
                      <label style={{ display: 'block', fontSize: '0.72rem', fontWeight: 800, color: 'var(--adm-text-body)', marginBottom: '4px' }}>
                        Horário de Atendimento
                      </label>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                        <input
                          type="time"
                          value={overrideStartTime}
                          onChange={e => setOverrideStartTime(e.target.value)}
                          style={{
                            flex: 1,
                            padding: '6px 8px',
                            borderRadius: '6px',
                            border: '1px solid var(--adm-border)',
                            fontSize: '0.80rem',
                            fontWeight: 800,
                            color: 'var(--adm-text-title)',
                            background: 'var(--adm-bg-card)',
                            colorScheme: 'normal',
                            textAlign: 'center',
                          }}
                        />
                        <span style={{ fontSize: '0.74rem', color: 'var(--adm-text-muted)' }}>às</span>
                        <input
                          type="time"
                          value={overrideEndTime}
                          onChange={e => setOverrideEndTime(e.target.value)}
                          style={{
                            flex: 1,
                            padding: '6px 8px',
                            borderRadius: '6px',
                            border: '1px solid var(--adm-border)',
                            fontSize: '0.80rem',
                            fontWeight: 800,
                            color: 'var(--adm-text-title)',
                            background: 'var(--adm-bg-card)',
                            colorScheme: 'normal',
                            textAlign: 'center',
                          }}
                        />
                      </div>
                    </div>

                    {/* Duração */}
                    <div>
                      <label style={{ display: 'block', fontSize: '0.72rem', fontWeight: 800, color: 'var(--adm-text-body)', marginBottom: '4px' }}>
                        Duração de Cada Horário
                      </label>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                        <Select
                          value={[30, 45, 60, 90, 120].includes(overrideDuration) ? overrideDuration : 'custom'}
                          onChange={e => {
                            const val = e.target.value;
                            if (val !== 'custom') setOverrideDuration(Number(val));
                          }}
                          style={{
                            flex: 1,
                            padding: '6px 8px',
                            borderRadius: '6px',
                            border: '1px solid var(--adm-border)',
                            fontSize: '0.78rem',
                            fontWeight: 800,
                            color: 'var(--adm-text-title)',
                            background: 'var(--adm-bg-card)',
                          }}
                        >
                          <option value={30}>30 minutos</option>
                          <option value={45}>45 minutos</option>
                          <option value={60}>1 hora (60 min)</option>
                          <option value={90}>1 hora e meia (90 min)</option>
                          <option value={120}>2 horas (120 min)</option>
                          <option value="custom">Outro (Digitar)</option>
                        </Select>

                        <input
                          type="number"
                          min={10}
                          max={300}
                          value={overrideDuration}
                          onChange={e => setOverrideDuration(Math.max(10, Number(e.target.value) || 60))}
                          style={{
                            width: '65px',
                            padding: '6px 8px',
                            borderRadius: '6px',
                            border: '1px solid var(--adm-border)',
                            fontSize: '0.80rem',
                            fontWeight: 800,
                            color: 'var(--adm-text-title)',
                            textAlign: 'center',
                            background: 'var(--adm-bg-card)',
                          }}
                          title="Duração em minutos"
                        />
                        <span style={{ fontSize: '0.72rem', color: 'var(--adm-text-muted)' }}>min</span>
                      </div>
                    </div>

                    {/* Vagas Simultâneas e Limite PAX */}
                    <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '10px' }}>
                      <div>
                        <label style={{ display: 'block', fontSize: '0.70rem', fontWeight: 800, color: 'var(--adm-text-body)', marginBottom: '4px' }}>
                          Vagas Simultâneas
                        </label>
                        <input
                          type="number"
                          min={1}
                          max={50}
                          value={overrideMaxConcurrent}
                          onChange={e => setOverrideMaxConcurrent(Math.max(1, Number(e.target.value) || 1))}
                          style={{
                            width: '100%',
                            padding: '6px 8px',
                            borderRadius: '6px',
                            border: '1px solid var(--adm-border)',
                            fontSize: '0.80rem',
                            fontWeight: 800,
                            color: 'var(--adm-text-title)',
                            textAlign: 'center',
                            background: 'var(--adm-bg-card)',
                          }}
                        />
                      </div>

                      <div>
                        <label style={{ display: 'block', fontSize: '0.70rem', fontWeight: 800, color: 'var(--adm-text-body)', marginBottom: '4px' }}>
                          PAX Máx. Família
                        </label>
                        <input
                          type="number"
                          min={1}
                          max={100}
                          value={overrideMaxPax}
                          onChange={e => setOverrideMaxPax(Math.max(1, Number(e.target.value) || 5))}
                          style={{
                            width: '100%',
                            padding: '6px 8px',
                            borderRadius: '6px',
                            border: '1px solid var(--adm-border)',
                            fontSize: '0.80rem',
                            fontWeight: 800,
                            color: 'var(--adm-text-title)',
                            textAlign: 'center',
                            background: 'var(--adm-bg-card)',
                          }}
                        />
                      </div>
                    </div>

                    {/* Preview dos Slots Calculados */}
                    <div style={{ borderTop: '1px solid var(--adm-border)', paddingTop: '10px' }}>
                      <span style={{ fontSize: '0.70rem', fontWeight: 800, color: 'var(--adm-text-muted)', display: 'block', marginBottom: '6px' }}>
                        HORÁRIOS GERADOS EM TEMPO REAL:
                      </span>
                      <div style={{
                        display: 'grid',
                        gridTemplateColumns: 'repeat(auto-fill, minmax(65px, 1fr))',
                        gap: '6px',
                        maxHeight: '130px',
                        overflowY: 'auto',
                      }}>
                        {generateSlotsFromRange(overrideStartTime, overrideEndTime, overrideDuration).map(s => (
                          <div
                            key={s}
                            style={{
                              padding: '4px 2px',
                              borderRadius: '5px',
                              background: 'rgba(34, 197, 94, 0.12)',
                              border: '1px solid #86EFAC',
                              color: '#15803D',
                              fontSize: '0.72rem',
                              fontWeight: 800,
                              textAlign: 'center',
                            }}
                          >
                            {s}
                          </div>
                        ))}
                      </div>
                    </div>
                  </div>
                )}

                {/* Botões de Ação do Painel */}
                <div style={{ display: 'flex', flexDirection: 'column', gap: '8px', marginTop: '6px' }}>
                  <button
                    type="button"
                    onClick={handleSaveSelectedOverrideDate}
                    style={{
                      width: '100%',
                      padding: '9px 16px',
                      borderRadius: '8px',
                      background: '#0F172A',
                      color: '#FFFFFF',
                      border: 'none',
                      fontSize: '0.82rem',
                      fontWeight: 800,
                      cursor: 'pointer',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      gap: '6px',
                      boxShadow: '0 2px 8px rgba(15,23,42,0.2)',
                    }}
                  >
                    <Check size={16} />
                    <span>Salvar Configuração Desta Data</span>
                  </button>

                  {dateOverrides.some(o => o.date === selectedOverrideDate) && (
                    <button
                      type="button"
                      onClick={handleRemoveSelectedOverrideDate}
                      style={{
                        width: '100%',
                        padding: '7px 14px',
                        borderRadius: '8px',
                        background: 'transparent',
                        border: '1px solid var(--adm-border)',
                        color: 'var(--adm-text-muted)',
                        fontSize: '0.78rem',
                        fontWeight: 700,
                        cursor: 'pointer',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        gap: '6px',
                      }}
                    >
                      <RotateCcw size={14} />
                      <span>Restaurar Regra Padrão</span>
                    </button>
                  )}
                </div>
              </div>
            </div>
          </div>
        )}

        {activeMode === 'closers' && (
          <div style={{
            background: 'var(--adm-bg-card)',
            borderRadius: '14px',
            border: '1px solid var(--adm-border, #E2E8F0)',
            padding: '28px',
            display: 'flex',
            flexDirection: 'column',
            gap: '24px',
            boxShadow: '0 2px 8px rgba(0,0,0,0.03)',
            maxWidth: '860px',
            margin: '0 auto',
            width: '100%',
          }}>
            {/* Header da Sub-View */}
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', borderBottom: '1px solid var(--adm-border)', paddingBottom: '16px' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '14px' }}>
                <div style={{
                  width: '44px',
                  height: '44px',
                  borderRadius: '12px',
                  background: 'rgba(139, 92, 246, 0.12)',
                  color: '#7C3AED',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  flexShrink: 0,
                }}>
                  <Users size={24} />
                </div>
                <div>
                  <h3 style={{ margin: 0, fontSize: '1.2rem', fontWeight: 900, color: 'var(--adm-text-title)' }}>
                    Distribuição de especialistas
                  </h3>
                  <p style={{ margin: '3px 0 0', fontSize: '0.82rem', color: 'var(--adm-text-muted)' }}>
                    Unidade: <strong>{venueName}</strong> • Configure como os novos agendamentos serão atribuídos à equipe comercial.
                  </p>
                </div>
              </div>
            </div>

            {/* Seleção do Modo de Distribuição */}
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '16px' }}>
              {/* Opção 1: Round-Robin */}
              <div
                onClick={() => setCloserDistributionMode('round_robin')}
                style={{
                  border: `2px solid ${closerDistributionMode === 'round_robin' ? '#7C3AED' : '#E2E8F0'}`,
                  borderRadius: '12px',
                  padding: '18px',
                  cursor: 'pointer',
                  background: closerDistributionMode === 'round_robin' ? 'rgba(139, 92, 246, 0.04)' : '#FFFFFF',
                  transition: 'background-color 0.15s ease, border-color 0.15s ease, color 0.15s ease, box-shadow 0.15s ease, opacity 0.15s ease, transform 0.15s ease',
                  boxShadow: closerDistributionMode === 'round_robin' ? '0 4px 12px rgba(139, 92, 246, 0.12)' : 'none',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '8px',
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                    <Sparkles size={18} color={closerDistributionMode === 'round_robin' ? '#7C3AED' : '#64748B'} />
                    <span style={{ fontSize: '0.95rem', fontWeight: 800, color: closerDistributionMode === 'round_robin' ? '#7C3AED' : '#0F172A' }}>
                      Split Automático (Round-Robin)
                    </span>
                  </div>
                  <div style={{
                    width: '18px',
                    height: '18px',
                    borderRadius: '50%',
                    border: `2px solid ${closerDistributionMode === 'round_robin' ? '#7C3AED' : '#CBD5E1'}`,
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                  }}>
                    {closerDistributionMode === 'round_robin' && (
                      <div style={{ width: '8px', height: '8px', borderRadius: '50%', background: '#7C3AED' }} />
                    )}
                  </div>
                </div>
                <p style={{ margin: 0, fontSize: '0.78rem', color: 'var(--adm-text-muted)', lineHeight: 1.45 }}>
                  Distribui os agendamentos de forma equilibrada e rotativa entre os especialistas selecionados. Se um lead já possui histórico de atendimento, seu <strong>especialista fixo</strong> é mantido.
                </p>
              </div>

              {/* Opção 2: Manual */}
              <div
                onClick={() => setCloserDistributionMode('manual')}
                style={{
                  border: `2px solid ${closerDistributionMode === 'manual' ? '#7C3AED' : '#E2E8F0'}`,
                  borderRadius: '12px',
                  padding: '18px',
                  cursor: 'pointer',
                  background: closerDistributionMode === 'manual' ? 'rgba(139, 92, 246, 0.04)' : '#FFFFFF',
                  transition: 'background-color 0.15s ease, border-color 0.15s ease, color 0.15s ease, box-shadow 0.15s ease, opacity 0.15s ease, transform 0.15s ease',
                  boxShadow: closerDistributionMode === 'manual' ? '0 4px 12px rgba(139, 92, 246, 0.12)' : 'none',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '8px',
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                    <UserCheck size={18} color={closerDistributionMode === 'manual' ? '#7C3AED' : '#64748B'} />
                    <span style={{ fontSize: '0.95rem', fontWeight: 800, color: closerDistributionMode === 'manual' ? '#7C3AED' : '#0F172A' }}>
                      Atribuição Manual
                    </span>
                  </div>
                  <div style={{
                    width: '18px',
                    height: '18px',
                    borderRadius: '50%',
                    border: `2px solid ${closerDistributionMode === 'manual' ? '#7C3AED' : '#CBD5E1'}`,
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                  }}>
                    {closerDistributionMode === 'manual' && (
                      <div style={{ width: '8px', height: '8px', borderRadius: '50%', background: '#7C3AED' }} />
                    )}
                  </div>
                </div>
                <p style={{ margin: 0, fontSize: '0.78rem', color: 'var(--adm-text-muted)', lineHeight: 1.45 }}>
                  O especialista responsável é escolhido manualmente por quem agenda, em cada novo agendamento, sem sorteio rotativo prévio.
                </p>
              </div>
            </div>

            {/* Controle de Envio Automático para o Colaborador Selecionado */}
            <div style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: '12px',
              padding: '12px 16px',
              borderRadius: '10px',
              background: closerAutoNotify ? 'rgba(16, 185, 129, 0.06)' : '#F8FAFC',
              border: `1px solid ${closerAutoNotify ? 'rgba(16, 185, 129, 0.35)' : '#E2E8F0'}`,
            }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                <Send size={16} color={closerAutoNotify ? '#10B981' : '#64748B'} />
                <div>
                  <div style={{ fontSize: '0.84rem', fontWeight: 800, color: 'var(--adm-text-title)' }}>
                    Aviso automático ao especialista
                  </div>
                  <div style={{ fontSize: '0.73rem', color: 'var(--adm-text-muted)' }}>
                    Dispara automaticamente um resumo do agendamento via WhatsApp para o telefone do especialista atribuído.
                  </div>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setCloserAutoNotify(prev => !prev)}
                style={{
                  padding: '6px 14px',
                  borderRadius: '999px',
                  border: 'none',
                  background: closerAutoNotify ? '#10B981' : '#CBD5E1',
                  color: '#FFFFFF',
                  fontSize: '0.74rem',
                  fontWeight: 800,
                  cursor: 'pointer',
                  flexShrink: 0,
                }}
              >
                {closerAutoNotify ? 'Ativado' : 'Desativado'}
              </button>
            </div>

            {/* Gerenciamento da Lista de Closers Habilitados / Ordem de Entrega */}
            {(closerDistributionMode === 'round_robin' || closerDistributionMode === 'manual') && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '12px', padding: '16px', borderRadius: '12px', background: 'var(--adm-bg-input)', border: '1px solid var(--adm-border)' }}>
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '8px' }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                    <span style={{ fontSize: '0.86rem', fontWeight: 800, color: 'var(--adm-text-title)' }}>
                      {closerDistributionMode === 'round_robin'
                        ? `Ordem da Fila de Entrega (${closerIds.length} ${closerIds.length === 1 ? 'posição' : 'posições'})`
                        : `Closers Habilitados para Seleção Manual (${closerIds.length} selecionado(s))`}
                    </span>
                    {closerDistributionMode === 'round_robin' && closerIds.length > 0 && (
                      <button
                        type="button"
                        onClick={() => setCloserNextIndex(0)}
                        title="Voltar o ponteiro para a posição #1"
                        style={{
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: '4px',
                          background: 'var(--adm-bg-card)',
                          border: '1px solid var(--adm-border)',
                          color: 'var(--adm-text-body)',
                          borderRadius: '6px',
                          padding: '3px 8px',
                          fontSize: '0.70rem',
                          fontWeight: 700,
                          cursor: 'pointer',
                        }}
                      >
                        <RotateCcw size={11} />
                        <span>Reiniciar Ordem</span>
                      </button>
                    )}
                  </div>

                  {/* Botão + Adicionar especialista com dropdown pesquisável igual ao Funil */}
                  <div style={{ position: 'relative' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                      <button
                        type="button"
                        onClick={() => {
                          setIsAddCloserDropdownOpen(prev => !prev);
                          setCloserDropdownSearch('');
                        }}
                        style={{
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: '5px',
                          padding: '6px 12px',
                          borderRadius: '8px',
                          background: '#7C3AED',
                          color: '#FFFFFF',
                          border: 'none',
                          fontSize: '0.76rem',
                          fontWeight: 800,
                          cursor: 'pointer',
                        }}
                      >
                        <Plus size={14} />
                        <span>Adicionar especialista</span>
                      </button>
                      {closerIds.length > 0 && (
                        <button
                          type="button"
                          onClick={() => { setCloserIds([]); setCloserNextIndex(0); }}
                          style={{
                            background: 'transparent',
                            border: 'none',
                            color: '#EF4444',
                            fontSize: '0.74rem',
                            fontWeight: 700,
                            cursor: 'pointer',
                            padding: '4px 6px',
                          }}
                        >
                          Limpar Lista
                        </button>
                      )}
                    </div>

                    {isAddCloserDropdownOpen && (
                      <div style={{
                        position: 'absolute',
                        top: 'calc(100% + 6px)',
                        right: 0,
                        width: '290px',
                        background: 'var(--adm-bg-card)',
                        border: '1px solid var(--adm-border)',
                        borderRadius: '10px',
                        boxShadow: '0 12px 30px rgba(15,23,42,0.18)',
                        zIndex: 50,
                        padding: '8px',
                        display: 'flex',
                        flexDirection: 'column',
                        gap: '6px',
                      }}>
                        <div style={{ position: 'relative' }}>
                          <Search size={13} color="#94A3B8" style={{ position: 'absolute', left: '8px', top: '9px' }} />
                          <input
                            type="text"
                            autoFocus
                            value={closerDropdownSearch}
                            onChange={(e) => setCloserDropdownSearch(e.target.value)}
                            placeholder="Buscar especialista..."
                            style={{
                              width: '100%',
                              padding: '6px 8px 6px 26px',
                              borderRadius: '6px',
                              border: '1px solid var(--adm-border)',
                              fontSize: '0.76rem',
                              color: 'var(--adm-text-title)',
                              outline: 'none',
                              boxSizing: 'border-box',
                            }}
                          />
                        </div>
                        <div style={{ maxHeight: '200px', overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: '3px' }}>
                          {availableClosers
                            .filter(c => !closerDropdownSearch.trim() || c.name.toLowerCase().includes(closerDropdownSearch.toLowerCase()))
                            .map(c => (
                              <button
                                key={c.id}
                                type="button"
                                onClick={() => {
                                  setCloserIds(prev => [...prev, c.id]);
                                  setIsAddCloserDropdownOpen(false);
                                }}
                                style={{
                                  display: 'flex',
                                  alignItems: 'center',
                                  justifyContent: 'space-between',
                                  padding: '6px 8px',
                                  borderRadius: '6px',
                                  border: 'none',
                                  background: 'transparent',
                                  cursor: 'pointer',
                                  textAlign: 'left',
                                  width: '100%',
                                }}
                                onMouseEnter={(e) => (e.currentTarget.style.background = 'var(--adm-bg-input)')}
                                onMouseLeave={(e) => (e.currentTarget.style.background = 'transparent')}
                              >
                                <div style={{ display: 'flex', alignItems: 'center', gap: '8px', minWidth: 0 }}>
                                  <div style={{ width: '24px', height: '24px', borderRadius: '50%', overflow: 'hidden', background: '#EDE9FE', color: '#7C3AED', fontSize: '0.68rem', fontWeight: 800, display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
                                    {c.avatarUrl ? <img src={c.avatarUrl} alt="" style={{ width: '100%', height: '100%', objectFit: 'cover' }} /> : c.name.slice(0, 2).toUpperCase()}
                                  </div>
                                  <div style={{ minWidth: 0 }}>
                                    <div style={{ fontSize: '0.76rem', fontWeight: 700, color: 'var(--adm-text-title)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{c.name}</div>
                                    {getCollaboratorJobTitle(c) && (
                                      <div style={{ fontSize: '0.64rem', color: 'var(--adm-text-muted)' }}>{getCollaboratorJobTitle(c)}</div>
                                    )}
                                  </div>
                                </div>
                                <Plus size={14} color="#7C3AED" />
                              </button>
                            ))}
                          {availableClosers.length === 0 && (
                            <div style={{ padding: '12px', textAlign: 'center', fontSize: '0.74rem', color: 'var(--adm-text-muted)' }}>
                              Nenhum especialista elegível encontrado nesta unidade.
                            </div>
                          )}
                        </div>
                      </div>
                    )}
                  </div>
                </div>

                {/* Lista Ordenada Numerada (#1, #2, #3...) Idêntica ao Split do Funil */}
                <div style={{ display: 'flex', flexDirection: 'column', gap: '6px', maxHeight: '280px', overflowY: 'auto' }}>
                  {closerIds.length === 0 ? (
                    <div style={{ padding: '18px', textAlign: 'center', color: 'var(--adm-text-muted)', fontSize: '0.78rem', background: 'var(--adm-bg-card)', borderRadius: '8px', border: '1px dashed var(--adm-border)' }}>
                      Nenhum especialista na lista de ordem. Clique em <strong>"+ Adicionar especialista"</strong> para montar a sequência do rodízio (ou clique abaixo para preencher com todos da unidade).
                      <div style={{ marginTop: '10px' }}>
                        <button
                          type="button"
                          onClick={() => setCloserIds(availableClosers.map(c => c.id))}
                          style={{
                            padding: '5px 12px',
                            borderRadius: '6px',
                            background: 'rgba(124, 58, 237, 0.1)',
                            border: '1px solid rgba(124, 58, 237, 0.3)',
                            color: '#7C3AED',
                            fontSize: '0.74rem',
                            fontWeight: 700,
                            cursor: 'pointer',
                          }}
                        >
                          Preencher com Todos ({availableClosers.length})
                        </button>
                      </div>
                    </div>
                  ) : (
                    closerIds.map((collabId, idx) => {
                      const collab = collaborators.find(c => c.id === collabId);
                      const isNextInLine = (closerNextIndex % closerIds.length) === idx;
                      return (
                        <div
                          key={`${collabId}-${idx}`}
                          style={{
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'space-between',
                            gap: '8px',
                            padding: '8px 12px',
                            borderRadius: '8px',
                            background: isNextInLine ? 'rgba(124, 58, 237, 0.07)' : '#FFFFFF',
                            border: `1px solid ${isNextInLine ? '#7C3AED' : '#E2E8F0'}`,
                          }}
                        >
                          <div style={{ display: 'flex', alignItems: 'center', gap: '10px', minWidth: 0, flex: 1 }}>
                            <span style={{ fontSize: '0.74rem', fontWeight: 900, color: isNextInLine ? '#7C3AED' : '#10B981', minWidth: '24px' }}>
                              #{idx + 1}
                            </span>
                            <div style={{ width: '28px', height: '28px', borderRadius: '50%', overflow: 'hidden', background: 'var(--adm-bg-input)', display: 'flex', alignItems: 'center', justifyContent: 'center', fontWeight: 800, fontSize: '0.72rem', color: 'var(--adm-text-body)', flexShrink: 0 }}>
                              {collab?.avatarUrl ? <img src={collab.avatarUrl} alt="" style={{ width: '100%', height: '100%', objectFit: 'cover' }} /> : (collab?.name || 'C').slice(0, 2).toUpperCase()}
                            </div>
                            <div style={{ display: 'flex', flexDirection: 'column', minWidth: 0 }}>
                              <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                                <span style={{ fontSize: '0.80rem', fontWeight: 800, color: 'var(--adm-text-title)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                                  {collab?.name || 'Colaborador'}
                                </span>
                                {isNextInLine && (
                                  <span style={{ fontSize: '0.60rem', fontWeight: 800, padding: '1px 6px', borderRadius: '999px', background: '#7C3AED', color: '#FFFFFF' }}>
                                    PRÓXIMO
                                  </span>
                                )}
                              </div>
                              {getCollaboratorJobTitle(collab) && (
                                <span style={{ fontSize: '0.68rem', color: 'var(--adm-text-muted)' }}>
                                  {getCollaboratorJobTitle(collab)}
                                </span>
                              )}
                            </div>
                          </div>

                          <div style={{ display: 'flex', alignItems: 'center', gap: '4px', flexShrink: 0 }}>
                            {idx > 0 && (
                              <button
                                type="button"
                                title="Subir posição na ordem"
                                onClick={() => {
                                  const updated = [...closerIds];
                                  [updated[idx - 1], updated[idx]] = [updated[idx], updated[idx - 1]];
                                  setCloserIds(updated);
                                }}
                                style={{ background: 'var(--adm-bg-input)', border: '1px solid var(--adm-border)', borderRadius: '6px', color: 'var(--adm-text-body)', cursor: 'pointer', padding: '4px', display: 'flex' }}
                              >
                                <ArrowUp size={12} />
                              </button>
                            )}
                            {idx < closerIds.length - 1 && (
                              <button
                                type="button"
                                title="Descer posição na ordem"
                                onClick={() => {
                                  const updated = [...closerIds];
                                  [updated[idx + 1], updated[idx]] = [updated[idx], updated[idx + 1]];
                                  setCloserIds(updated);
                                }}
                                style={{ background: 'var(--adm-bg-input)', border: '1px solid var(--adm-border)', borderRadius: '6px', color: 'var(--adm-text-body)', cursor: 'pointer', padding: '4px', display: 'flex' }}
                              >
                                <ArrowDown size={12} />
                              </button>
                            )}
                            <button
                              type="button"
                              title="Repetir especialista na sequência (peso)"
                              onClick={() => {
                                const updated = [...closerIds];
                                updated.splice(idx + 1, 0, collabId);
                                setCloserIds(updated);
                              }}
                              style={{ background: 'var(--adm-bg-input)', border: '1px solid var(--adm-border)', borderRadius: '6px', color: '#3B82F6', cursor: 'pointer', padding: '4px', display: 'flex' }}
                            >
                              <Copy size={12} />
                            </button>
                            <button
                              type="button"
                              title="Remover da lista"
                              onClick={() => setCloserIds(prev => prev.filter((_, i) => i !== idx))}
                              style={{ background: 'rgba(239, 68, 68, 0.10)', border: '1px solid #FECACA', borderRadius: '6px', color: '#EF4444', cursor: 'pointer', padding: '4px', display: 'flex' }}
                            >
                              <Trash2 size={12} />
                            </button>
                          </div>
                        </div>
                      );
                    })
                  )}
                </div>
              </div>
            )}

            {/* Barra de Ações */}
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'flex-end', gap: '12px', paddingTop: '16px', borderTop: '1px solid var(--adm-border)' }}>
              <button
                type="button"
                onClick={() => setActiveMode('hub')}
                style={{
                  padding: '9px 18px',
                  borderRadius: '8px',
                  background: 'transparent',
                  border: '1px solid var(--adm-border)',
                  color: 'var(--adm-text-body)',
                  fontSize: '0.84rem',
                  fontWeight: 700,
                  cursor: 'pointer',
                }}
              >
                Voltar à visão geral
              </button>
              <button
                type="button"
                onClick={handleSaveCloserConfig}
                disabled={isSaving}
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '8px',
                  padding: '9px 24px',
                  borderRadius: '8px',
                  background: '#7C3AED',
                  color: '#FFFFFF',
                  border: 'none',
                  fontSize: '0.84rem',
                  fontWeight: 800,
                  cursor: isSaving ? 'not-allowed' : 'pointer',
                  boxShadow: '0 4px 12px rgba(124, 58, 237, 0.25)',
                }}
              >
                <Check size={16} />
                <span>{isSaving ? 'Salvando...' : 'Salvar distribuição'}</span>
              </button>
            </div>
          </div>
        )}
      </div>
        </div>

      {/* MODAL DE CONFIRMAÇÃO COM RESUMO DE ALTERAÇÃO DA RECORRÊNCIA */}
      {showRecurringConfirmModal && (
        <div style={{
          position: 'fixed',
          inset: 0,
          background: 'rgba(0,0,0,0.6)',
          zIndex: 1300,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          padding: '20px',
        }}>
          <div style={{
            background: 'var(--adm-bg-card)',
            borderRadius: '14px',
            border: '1px solid var(--adm-border, #E2E8F0)',
            maxWidth: '520px',
            width: '100%',
            padding: '24px',
            boxShadow: '0 20px 40px rgba(0,0,0,0.25)',
          }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '12px', marginBottom: '14px' }}>
              <div style={{
                width: '42px',
                height: '42px',
                borderRadius: '10px',
                background: 'rgba(16,185,129,0.12)',
                color: '#10B981',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
              }}>
                <CheckCircle2 size={24} />
              </div>
              <div>
                <h3 style={{ margin: 0, fontSize: '1.1rem', fontWeight: 800, color: 'var(--adm-text-title)' }}>
                  Confirmar Planejamento Recorrente
                </h3>
                <p style={{ margin: '2px 0 0', fontSize: '0.78rem', color: 'var(--adm-text-muted)' }}>
                  Você realmente deseja atualizar a regra recorrente para as {activeType === 'visit' ? 'Visitas' : 'Degustações'} da unidade <strong>{venueName}</strong>?
                </p>
              </div>
            </div>

            {/* Resumo do que foi alterado */}
            <div style={{
              background: 'var(--adm-bg-surface, #F8FAFC)',
              borderRadius: '10px',
              padding: '16px',
              border: '1px solid var(--adm-border, #E2E8F0)',
              marginBottom: '20px',
              display: 'flex',
              flexDirection: 'column',
              gap: '10px',
            }}>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', fontSize: '0.80rem' }}>
                <span style={{ color: 'var(--adm-text-muted)' }}>Dias Ativos da Semana:</span>
                <span style={{ fontWeight: 800, color: 'var(--adm-text-title)' }}>
                  {currentRule.enabledDays.length > 0 
                    ? currentRule.enabledDays.map(d => DAYS_OF_WEEK.find(x => x.id === d)?.short).join(', ')
                    : 'Nenhum dia ativo'}
                </span>
              </div>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', fontSize: '0.80rem' }}>
                <span style={{ color: 'var(--adm-text-muted)' }}>Duração por Horário:</span>
                <span style={{ fontWeight: 800, color: 'var(--adm-text-title)' }}>{currentRule.durationMinutes} minutos</span>
              </div>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', fontSize: '0.80rem' }}>
                <span style={{ color: 'var(--adm-text-muted)' }}>Vagas Simultâneas por Slot:</span>
                <span style={{ fontWeight: 800, color: 'var(--adm-text-title)' }}>{currentRule.maxConcurrentPerSlot} vaga(s)</span>
              </div>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', fontSize: '0.80rem' }}>
                <span style={{ color: 'var(--adm-text-muted)' }}>Limite de PAX por Família:</span>
                <span style={{ fontWeight: 800, color: 'var(--adm-text-title)' }}>{currentRule.maxPaxPerSlot || 5} pessoas</span>
              </div>
            </div>

            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '10px' }}>
              <button
                type="button"
                onClick={() => setShowRecurringConfirmModal(false)}
                style={{
                  padding: '8px 16px',
                  borderRadius: '8px',
                  background: 'transparent',
                  border: '1px solid var(--adm-border)',
                  color: 'var(--adm-text-body)',
                  fontSize: '0.82rem',
                  fontWeight: 700,
                  cursor: 'pointer',
                }}
              >
                Voltar e Revisar
              </button>

              <button
                type="button"
                onClick={() => {
                  setShowRecurringConfirmModal(false);
                  setIsEditingRecurring(false);
                  handleSave();
                }}
                style={{
                  padding: '8px 20px',
                  borderRadius: '8px',
                  background: '#10B981',
                  border: 'none',
                  color: '#FFFFFF',
                  fontSize: '0.82rem',
                  fontWeight: 700,
                  cursor: 'pointer',
                  boxShadow: '0 4px 12px rgba(16,185,129,0.25)',
                }}
              >
                Confirmar e Aplicar
              </button>
            </div>
          </div>
        </div>
      )}

      {/* TOAST DE FEEDBACK DE SALVAMENTO */}
      {saveSuccessToast && (
        <div style={{
          position: 'fixed',
          bottom: '24px',
          right: '24px',
          background: '#065F46',
          color: '#FFFFFF',
          padding: '12px 20px',
          borderRadius: '10px',
          boxShadow: '0 10px 25px rgba(0,0,0,0.2)',
          display: 'flex',
          alignItems: 'center',
          gap: '10px',
          zIndex: 1400,
          fontSize: '0.88rem',
          fontWeight: 700,
        }}>
          <CheckCircle2 size={20} color="#34D399" />
          <span>Configurações salvas com sucesso!</span>
        </div>
      )}

      {/* MODAL DE CONFIRMAÇÃO DE CONFLITO DE BLOQUEIO */}
      {conflictModalData && (
        <div style={{
          position: 'fixed',
          inset: 0,
          background: 'rgba(0,0,0,0.7)',
          zIndex: 1400,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          padding: '20px',
        }}>
          <div style={{
            background: 'var(--adm-bg-card)',
            borderRadius: '12px',
            border: '1px solid #EF4444',
            maxWidth: '480px',
            width: '100%',
            padding: '22px',
            boxShadow: '0 20px 40px rgba(0,0,0,0.3)',
          }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '10px', marginBottom: '12px' }}>
              <ShieldAlert size={24} color="#EF4444" />
              <h3 style={{ margin: 0, fontSize: '1.05rem', fontWeight: 800, color: 'var(--adm-text-title)' }}>
                Conflito: Agendamentos Marcados na Data
              </h3>
            </div>
            <p style={{ margin: '0 0 16px', fontSize: '0.84rem', color: 'var(--adm-text-body)', lineHeight: 1.5 }}>
              Existem <strong>{conflictModalData.affectedTasks.length} agendamento(s)</strong> marcados para a data {conflictModalData.targetDate.split('-').reverse().join('/')}.
              Ao confirmar o bloqueio, estes agendamentos serão automaticamente cancelados e sinalizados na agenda.
            </p>
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '10px' }}>
              <button
                type="button"
                onClick={() => setConflictModalData(null)}
                style={{
                  padding: '8px 14px',
                  borderRadius: '6px',
                  background: 'transparent',
                  border: '1px solid var(--adm-border)',
                  color: 'var(--adm-text-body)',
                  fontSize: '0.80rem',
                  fontWeight: 600,
                  cursor: 'pointer',
                }}
              >
                Voltar
              </button>
              <button
                type="button"
                onClick={conflictModalData.onConfirm}
                style={{
                  padding: '8px 16px',
                  borderRadius: '6px',
                  background: '#EF4444',
                  border: 'none',
                  color: '#FFFFFF',
                  fontSize: '0.80rem',
                  fontWeight: 700,
                  cursor: 'pointer',
                }}
              >
                Confirmar Bloqueio e Cancelar Agendamentos
              </button>
            </div>
          </div>
        </div>
      )}
      </div>
    </div>
  );
};
