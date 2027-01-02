import { SERVICE_POST_SALE_STAGES, SERVICE_STAGES, serviceStages } from '../../utils/serviceDefaults';
import { isCommercialCollaborator } from '../../utils/funnelResponsibility';
import { cleanLossReasons, DEFAULT_LOSS_REASONS, lossReasonsOf } from '../../utils/lossReasons';
import { isServices } from '../../utils/segment';
import { Select, Switch, Checkbox, PopoverPanel } from '../ui';
import { SheetLayoutEditor } from './SheetLayoutEditor';
import { LEAD_FIELD_CATALOG, sheetFieldLabels } from '../../utils/leadFieldCatalog';
import { AgentRulesPanel } from './funnelSettings/AgentRulesPanel';
import { PostSaleAgentRulesPanel } from './funnelSettings/PostSaleAgentRulesPanel';
import { supabase } from '../../lib/supabase';
import { agentService } from '../../services/agentService';
import type { AgentFunnelRules } from '../../types/admin';
import { toast } from 'sonner';
import React, { useState, useEffect, useMemo, useRef } from 'react';
import { FileCheck2, 
  ChevronDown, ChevronLeft, ChevronRight, X, Plus, Trash2, Zap, Copy, 
  ShieldAlert, ShieldCheck, Sparkles, AlertTriangle, Building2, FileText, Settings,
  Calendar, Tag, Sliders, Check,
  ArrowLeft, Edit2, CheckSquare, Type, Hash, ListFilter,
  Eye, EyeOff, Thermometer, CreditCard,
  Users, ClipboardCheck, Search, UserCheck, Loader2, GitMerge, ArrowUp, ArrowDown
} from 'lucide-react';
import { useAdminState } from '../../context/AdminStateContext';
import { ICP_SITUATION_CONFIG } from '../../types/admin';
import { AdminConfirmModal } from './AdminConfirmModal';
import { funnelFieldService } from '../../services/funnelFieldService';
import { AdminFunnelDeleteModal } from './AdminFunnelDeleteModal';
import { getSendDisabledIds, canSourceServeFunnel } from '../../utils/senderResolver';
import { SafeAvatar } from './SafeAvatar';
import { FunnelAttendancePanel } from './FunnelAttendancePanel';
import { SettingsSection } from './funnelSettings/SettingsSection';
import { SubFunnelLinks } from './funnelSettings/SubFunnelLinks';
import { SubFunnelFollowUp } from './funnelSettings/SubFunnelFollowUp';
import { WinContractModal } from './funnelSettings/WinContractModal';
import { AutomationCard, AutomationModal, RequirementCard, type AutomationType } from './funnelSettings/StageAutomations';
import { OrderedPeopleList, DistributionPreview, AiAgentTag, type QueuePerson } from './funnelSettings/DistributionQueue';
import { attendanceService } from '../../services/attendanceService';
import { collaboratorsOfVenues, funnelVenueIds, canManageCommercial, isUserDirector, sectorAccess } from '../../utils/accessPermissions';
import { formatPhone } from '../../utils/phoneFormatter';
import { 
  FUNNEL_AND_STAGE_ICONS, 
  renderFunnelOrStageIcon, 
  FunnelIconPicker 
} from '../../utils/funnelIconLibrary';
import type { 
  FunnelStageConfig, 
  FunnelDuplicateRuleConfig,
  FunnelCustomField,
  FunnelCustomFieldSection,
  FunnelFieldType,
  MqlQuestion,
  MqlOption,
  MqlOptionSituation,
  StageResponsibility,
  StageVisibility
} from '../../types/admin';

interface AdminFunnelSettingsViewProps {
  initialFunnelId?: string;
  onClose: () => void;
  onSaved?: () => void;
  onDeleted?: () => void;
}

const STAGE_COLORS = [
  '#94A3B8', // Slate / Grey
  '#3B82F6', // Blue
  '#EAB308', // Yellow
  '#F97316', // Orange
  '#EC4899', // Pink
  '#8B5CF6', // Purple
  '#10B981', // Emerald
  '#EF4444', // Red
];

export const STAGE_ICON_OPTIONS = FUNNEL_AND_STAGE_ICONS;

export const renderStageIcon = (iconName?: string, size = 14, color = 'currentColor') => {
  return renderFunnelOrStageIcon(iconName, size, color, 'layers');
};

const ENTRY_STAGE_DEF: FunnelStageConfig = {
  id: 'new_lead',
  name: 'NOVO LEAD',
  color: '#EF4444',
  icon: 'inbox',
  isFixed: true,
  order: 0,
};

const POST_SALE_ENTRY_STAGE_DEF: FunnelStageConfig = {
  id: 'new_lead',
  name: 'ENTRADA DO CLIENTE',
  color: '#EF4444',
  icon: 'inbox',
  isFixed: true,
  order: 0,
};

export const AdminFunnelSettingsView: React.FC<AdminFunnelSettingsViewProps> = ({
  initialFunnelId,
  onClose,
  onSaved,
  onDeleted,
}) => {
  const { 
    scopedMasterId,
    currentUser,
    collaborators,
    funnels, 
    venues, 
    sources,
    leads,
    mqlQuestions,
    addMqlQuestion,
    updateMqlQuestion,
    deleteMqlQuestion,
    updateLeadStage,
    updateFunnel, 
    updateSource,
    deleteFunnelWithLeadMigration,
    duplicateFunnel,
    loadColdLeads,
    loadFunnelLeads
  } = useAdminState();
  const { appointmentTypes, postSaleMode } = useAdminState();
  const [winContractOpen, setWinContractOpen] = useState(false);
  // Tipos de agendamento criados pelas unidades (visita e degustação já são fixos na tela de automação)
  const extraSchedules = React.useMemo(() => {
    const seen = new Map<string, string>();
    appointmentTypes.filter(t => t.isActive && t.area === 'comercial' && t.key !== 'visit' && t.key !== 'tasting').forEach(t => { if (!seen.has(t.key)) seen.set(t.key, t.label); });
    return Array.from(seen, ([id, title]) => ({ id, title, hint: 'Tipo de agendamento criado nesta conta', color: '#8B5CF6' }));
  }, [appointmentTypes]);

  const [selectedFunnelId, setSelectedFunnelId] = useState<string>(() => {
    return initialFunnelId || funnels[0]?.id || '';
  });

  useEffect(() => {
    if (initialFunnelId) {
      setSelectedFunnelId(initialFunnelId);
    }
  }, [initialFunnelId]);

  const activeFunnel = useMemo(() => {
    let found = funnels.find(f => f.id === selectedFunnelId);
    if (!found && selectedFunnelId?.startsWith('post_sale')) {
      found = funnels.find(f => f.isPostSale || f.category === 'Pós-Venda');
    }
    return found || funnels[0];
  }, [funnels, selectedFunnelId]);

  const canConfigure = useMemo(() => {
    if (!currentUser) return false;
    if (currentUser.role === 'master' || (currentUser as any).isDev) return true;
    // Diretor tem o poder de master, limitado às unidades que lhe foram concedidas
    if (currentUser.role === 'admin' || isUserDirector(currentUser)) {
      if (!activeFunnel?.venueId || activeFunnel.venueId === 'all') return true;
      return currentUser.venueIds?.includes(activeFunnel.venueId) ?? false;
    }
    // gerente comercial: só funil comercial das unidades dele
    const isPostSale = activeFunnel?.isPostSale || activeFunnel?.category === 'Pós-Venda' || (activeFunnel?.category as string) === 'pos_venda';
    if (canManageCommercial(currentUser) && !isPostSale) {
      if (!activeFunnel?.venueId || activeFunnel.venueId === 'all') return true;
      return currentUser.venueIds?.includes(activeFunnel.venueId) ?? false;
    }
    return false;
  }, [currentUser, activeFunnel]);

  // Colaboradores vinculados às unidades físicas do funil ativo (Áudio 4)
  // Só colaboradores das unidades do funil (regra geral de unidade)
  const funnelCollaborators = useMemo(
    () => collaboratorsOfVenues(collaborators, funnelVenueIds(activeFunnel)),
    [collaborators, activeFunnel],
  );

  // contagens por etapa e exclusão de etapa consideram todos os leads do funil
  useEffect(() => { if (activeFunnel?.id) { void loadFunnelLeads([activeFunnel.id]); void loadColdLeads({ funnelIds: [activeFunnel.id] }); } }, [activeFunnel?.id, loadColdLeads, loadFunnelLeads]);

  useEffect(() => {
    const funnelId = activeFunnel?.id;
    if (!scopedMasterId || !funnelId) { setFunnelAgents([]); return; }
    let alive = true;
    attendanceService.people(scopedMasterId)
      .then(list => { if (alive) setFunnelAgents(list.filter(p => p.is_agent && p.agent_funnel_ids?.includes(funnelId)).map(p => ({ id: p.id, name: p.name, avatarUrl: p.avatar_url || undefined, venueId: p.venue_id || undefined }))); })
      .catch(err => console.error('[funil] falha ao carregar agentes', err));
    return () => { alive = false; };
  }, [scopedMasterId, activeFunnel?.id]);

  // Helper para exibir exclusivamente o Cargo configurado do colaborador (nunca "admin" ou nível de acesso)
  const getCollabRoleTitle = (c: any) => {
    if (!c) return '';
    return ((c.customJobTitle || c.roleTitle || '') as string).trim();
  };

  // Equipe comercial elegível para Acesso à Etapa:
  // - Exclui gerentes/diretoria/masters/devs (possuem acesso irrestrito garantido por padrão)
  // - Exclui colaboradores que atuam exclusivamente em outros setores (financeiro, pós-venda)
  // - Apenas colaboradores com atribuição comercial vinculados às unidades do funil
  const commercialTeamForStageAccess = useMemo(() => {
    const postSale = Boolean(activeFunnel?.isPostSale || activeFunnel?.category === 'Pós-Venda');
    return funnelCollaborators.filter(c => {
      if (c.active === false) return false;
      if (c.role === 'master' || c.role === 'admin' || (c as any).isDev) return false;
      if (c.department === 'gerencia' || c.department === 'diretoria') return false;

      if (postSale) return true; // pós-venda: qualquer área pode cuidar de uma etapa (ADM, financeiro, decoração)

      const hasCommercial = isCommercialCollaborator(c as any);

      return hasCommercial;
    });
  }, [funnelCollaborators, activeFunnel]);

  const isPostSale = Boolean(
    activeFunnel?.isPostSale || 
    activeFunnel?.category === 'Pós-Venda' || 
    selectedFunnelId?.startsWith('post_sale')
  );

  const defaultStages: FunnelStageConfig[] = useMemo(() => {
    if (isServices()) {
      return isPostSale ? serviceStages(SERVICE_POST_SALE_STAGES) : serviceStages(SERVICE_STAGES);
    }
    if (isPostSale) {
      return [
        { id: 'onboarding', name: 'ONBOARDING & BOAS-VINDAS', color: '#3B82F6', icon: 'shield', isFixed: true, order: 0 },
        { id: 'planning', name: 'PLANEJAMENTO & CRONOGRAMA', color: '#F59E0B', icon: 'calendar', order: 1 },
        { id: 'suppliers', name: 'DEFINIÇÃO DE FORNECEDORES', color: '#8B5CF6', icon: 'award', order: 2 },
        { id: 'final_alignment', name: 'ALINHAMENTO FINAL (RETA FINAL)', color: '#6366F1', icon: 'clock', order: 3 },
        { id: 'party_day', name: 'SEMANA DA FESTA / EVENTO', color: '#EAB308', icon: 'award', order: 4 },
        { id: 'completed', name: 'FESTA REALIZADA', color: '#10B981', icon: 'dollar', isFixed: true, isWon: true, order: 5 },
        { id: 'lost', name: 'CONTRATO CANCELADO', color: '#EF4444', icon: 'x-circle', isFixed: true, isLoss: true, order: 6 },
      ];
    }
    return [
      ENTRY_STAGE_DEF,
      { id: 'in_negotiation', name: 'EM NEGOCIAÇÃO', color: '#3B82F6', icon: 'clock', order: 1 },
      { id: 'scheduled', name: 'AGENDADO', color: '#EAB308', icon: 'calendar', order: 2 },
      { id: 'decision', name: 'EM ANÁLISE / DEGUSTAÇÃO', color: '#F97316', icon: 'award', order: 3 },
      { id: 'deal_closed', name: 'GANHO', color: '#10B981', icon: 'dollar', isFixed: true, isWon: true, order: 4 },
      { id: 'lost', name: 'PERDIDO', color: '#EF4444', icon: 'x-circle', isFixed: true, isLoss: true, order: 5 },
    ];
  }, [isPostSale]);

  // Local Form states (Only saved when clicking "Salvar")
  const [funnelName, setFunnelName] = useState('');
  const [funnelIcon, setFunnelIcon] = useState('target');
  const [funnelBadgeColor, setFunnelBadgeColor] = useState('#3B82F6');
  const [funnelDescription, setFunnelDescription] = useState('');
  const [isFunnelIconPickerOpen, setIsFunnelIconPickerOpen] = useState(false);
  const [isEntryStageActive, setIsEntryStageActive] = useState(false);
  const [isWonStageEnabled, setIsWonStageEnabled] = useState(true);
  const [distributionMode, setDistributionMode] = useState<'manual' | 'round_robin'>('manual');
  const [assignedSdrIds, setAssignedSdrIds] = useState<string[]>([]);
  // Agente de IA: fica de prontidao automaticamente em todo lead novo deste funil
  const [agentAutoActivate, setAgentAutoActivate] = useState(true);
  const [sdrCanReassign, setSdrCanReassign] = useState(false);
  // Regras do agente neste funil (Standby com prazo, ajuda humana, quem pode interferir)
  const [agentRules, setAgentRules] = useState<AgentFunnelRules>({});
  const [publishingRules, setPublishingRules] = useState(false);
  /** "Enviar para o agente": o servidor manda o webhook funnel.rules_updated com as regras salvas deste funil. */
  const publishAgentRules = async () => {
    if (!activeFunnel) return;
    setPublishingRules(true);
    try {
      const { data } = await supabase.auth.getSession();
      const token = data.session?.access_token;
      if (!token) throw new Error('Sessão expirada. Entre de novo.');
      const res = await fetch('/api/mcp?action=admin', { method: 'POST', headers: { 'Content-Type': 'application/json', authorization: `Bearer ${token}` }, body: JSON.stringify({ op: 'funnel_rules_publish', funnel_id: activeFunnel.id }) });
      const out = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(out?.error || 'Não foi possível enviar.');
      if (out.failed?.length) toast.error(`Não chegou em: ${out.failed.join(', ')}`);
      if (out.sent?.length) toast.success(`Regras enviadas para ${out.sent.join(', ')}`);
      if (!out.sent?.length && !out.failed?.length) toast.warning('Nenhum avatar com aviso (webhook) ativo neste funil.');
    } catch (e: any) { toast.error(e?.message || 'Não foi possível enviar.'); }
    finally { setPublishingRules(false); }
  };
  const [teamMemberIds, setTeamMemberIds] = useState<string[]>([]);
  const [funnelCloserIds, setFunnelCloserIds] = useState<string[]>([]);
  const [teamMemberSearch, setTeamMemberSearch] = useState('');
  const [isAddingTeamMember, setIsAddingTeamMember] = useState(false);
  const [venueDistributionConfig, setVenueDistributionConfig] = useState<Record<string, {
    distributionMode?: 'manual' | 'round_robin' | 'inherit';
    queue?: string[];
    aiOwnerIds?: string[];
    agentOwners?: Record<string, string>;
    assignedSdrIds?: string[];
    priorityWhatsappSourceId?: string;
  }>>({});
  const [detectDuplicates, setDetectDuplicates] = useState(true);
  const [duplicateRuleConfig, setDuplicateRuleConfig] = useState<FunnelDuplicateRuleConfig>({
    matchPhone: true,
    matchEmail: false,
    matchName: false,
    action: 'keep_recent',
  });
  const [stages, setStages] = useState<FunnelStageConfig[]>([]);
  const [activeEditingHintStageId, setActiveEditingHintStageId] = useState<string | null>(null);
  // Etapas com o detalhe (orientações, acesso, automações) aberto; o padrão é recolhido para a tela ficar limpa
  // Etapas com "Acesso e avisos" aberto
  const [expandedStageIds, setExpandedStageIds] = useState<Set<string>>(() => new Set());
  const toggleStageExpanded = (id: string) => setExpandedStageIds(prev => {
    const next = new Set(prev);
    if (next.has(id)) next.delete(id); else next.add(id);
    return next;
  });
  const [openSection, setOpenSection] = useState<string | null>(null);
  const toggleSection = (id: string) => setOpenSection(prev => (prev === id ? null : id));
  const [openVenueId, setOpenVenueId] = useState<string | null>(null);
  const [openVenueBlock, setOpenVenueBlock] = useState<string | null>(null);
  // Agentes de IA ligados a este funil (não são colaboradores: vêm de uma consulta própria)
  const [funnelAgents, setFunnelAgents] = useState<(QueuePerson & { venueId?: string })[]>([]);
  const [colorAnchor, setColorAnchor] = useState<{ id: string; el: HTMLElement } | null>(null);
  const [activeIconPickerStageId, setActiveIconPickerStageId] = useState<string | null>(null);

  // Todo apagar desta tela pede confirmacao
  const [pendingDelete, setPendingDelete] = useState<{ title: string; itemName: string; message?: string; confirmText?: string; run: () => void } | null>(null);

  // Estados de Gatilhos / Automação da Etapa
  const [editingTriggerId, setEditingTriggerId] = useState<string | null>(null);
  const [activeTriggerStageId, setActiveTriggerStageId] = useState<string | null>(null);
  const [selectedTriggerType, setSelectedTriggerType] = useState<AutomationType>('open_schedule');
  const [selectedRequiredKeys, setSelectedRequiredKeys] = useState<string[]>([]);
  const [selectedScheduleType, setSelectedScheduleType] = useState<string>('visit');
  const [selectedCreateContract, setSelectedCreateContract] = useState<boolean>(true);
  const [selectedAgentId, setSelectedAgentId] = useState('');
  const [selectedTargetFunnelId, setSelectedTargetFunnelId] = useState<string>('');
  const [selectedTargetStageId, setSelectedTargetStageId] = useState<string>('');
  const [funnelVenueId, setFunnelVenueId] = useState<string>('all');
  const [sharedVenueIds, setSharedVenueIds] = useState<string[]>([]);
  const [disabledVenueIds, setDisabledVenueIds] = useState<string[]>([]);
  const [defaultWhatsAppSourceId, setDefaultWhatsAppSourceId] = useState<string>('');
  const [priorityWhatsappPerVenue, setPriorityWhatsappPerVenue] = useState<Record<string, string>>({});
  const [enabledWhatsAppSourceIds, setEnabledWhatsAppSourceIds] = useState<string[]>([]);
  // Instancias desabilitadas para ENVIO neste funil (continuam recebendo). O vinculo da instancia ao funil e feito na Origem.
  const [sendDisabledSourceIds, setSendDisabledSourceIds] = useState<string[]>([]);
  
  // Custom Funnel Data: Packages, Payments, Tags & Custom Fields
  const [packageOptions, setPackageOptions] = useState<string[]>([]);
  const [paymentOptions, setPaymentOptions] = useState<string[]>([]);
  const [predefinedTags, setPredefinedTags] = useState<string[]>([]);
  const [allowCollaboratorsCreateTags, setAllowCollaboratorsCreateTags] = useState<boolean>(false);
  const [customFields, setCustomFields] = useState<FunnelCustomField[]>([]);
  const [isSheetEditorOpen, setIsSheetEditorOpen] = useState(false);
  // Subfunil: rascunho do principal até a etapa ser escolhida (as duas coisas são gravadas juntas)
  const [subParentDraft, setSubParentDraft] = useState<{ funnelId: string; parentId: string } | null>(null);
  const [hiddenFieldKeys, setHiddenFieldKeys] = useState<string[]>([]);
  const [isCustomDataModalOpen, setIsCustomDataModalOpen] = useState(false);
  const [customDataModalView, setCustomDataModalView] = useState<'hub' | 'tags' | 'loss' | 'add_field' | 'edit_field'>('hub');
  const [lossReasons, setLossReasons] = useState<string[]>(DEFAULT_LOSS_REASONS);
  const [newLossInput, setNewLossInput] = useState('');
  const [editingFieldId, setEditingFieldId] = useState<string | null>(null);
  const [newTagInput, setNewTagInput] = useState('');
  const [newFieldLabel, setNewFieldLabel] = useState('');
  const [newFieldType, setNewFieldType] = useState<FunnelFieldType>('text');
  const [newFieldSection, setNewFieldSection] = useState<FunnelCustomFieldSection>('priority');
  const [newCustomSectionName, setNewCustomSectionName] = useState('');
  const [newFieldOptions, setNewFieldOptions] = useState('');

  // Modals state
  const [isDuplicateRulesModalOpen, setIsDuplicateRulesModalOpen] = useState(false);
  const [isQualificationModalOpen, setIsQualificationModalOpen] = useState(false);
  const [isMigrateEntryLeadsModalOpen, setIsMigrateEntryLeadsModalOpen] = useState(false);
  const [isDeleteModalOpen, setIsDeleteModalOpen] = useState(false);
  const [migrationTargetStageId, setMigrationTargetStageId] = useState('');

  // Qualification Sub-Modal State
  const [isAddingQuestionModalOpen, setIsAddingQuestionModalOpen] = useState(false);
  const [editingQuestionId, setEditingQuestionId] = useState<string | null>(null);
  const [questionTitleInput, setQuestionTitleInput] = useState('');
  const [questionDescInput, setQuestionDescInput] = useState('');
  const [questionVenueIdInput, setQuestionVenueIdInput] = useState<string>('all');
  const [questionOptionsInput, setQuestionOptionsInput] = useState<Array<{ situation: MqlOptionSituation; label: string }>>([
    { situation: 'ideal', label: '' },
    { situation: 'good', label: '' },
    { situation: 'medium', label: '' },
    { situation: 'bad', label: '' },
  ]);

  // Inline Stage Creation State
  const [insertingStageAtIndex, setInsertingStageAtIndex] = useState<number | null>(null);
  const [newStageInputText, setNewStageInputText] = useState('');

  // Estados para Cópia e Configuração Avançada de Acesso à Etapa
  const [copiedStageAccess, setCopiedStageAccess] = useState<{ mode: 'all' | 'custom'; allowedIds?: string[] } | null>(null);
  const [activeAccessModalStageId, setActiveAccessModalStageId] = useState<string | null>(null);
  const [accessSearchQuery, setAccessSearchQuery] = useState('');
  const [justCopiedStageId, setJustCopiedStageId] = useState<string | null>(null);
  const [justPastedStageId, setJustPastedStageId] = useState<string | null>(null);

  // Estados de Salvamento com Feedback Visual
  const [isSavingFunnel, setIsSavingFunnel] = useState(false);
  const [saveSuccessMessage, setSaveSuccessMessage] = useState(false);

  // Estados de Adição de Vendedor no Split de Negócio

  // Horizontal Pan / Drag-to-Scroll
  const pipelineScrollRef = useRef<HTMLDivElement>(null);
  const [isDragging, setIsDragging] = useState(false);
  const [startX, setStartX] = useState(0);
  const [scrollLeftState, setScrollLeftState] = useState(0);

  const handleMouseDown = (e: React.MouseEvent) => {
    const target = e.target as HTMLElement;
    if (target.closest('input, button, textarea, select, a, [data-no-drag]')) return;
    if (!pipelineScrollRef.current) return;
    setIsDragging(true);
    setStartX(e.pageX - pipelineScrollRef.current.offsetLeft);
    setScrollLeftState(pipelineScrollRef.current.scrollLeft);
  };

  const handleMouseMove = (e: React.MouseEvent) => {
    if (!isDragging || !pipelineScrollRef.current) return;
    e.preventDefault();
    const x = e.pageX - pipelineScrollRef.current.offsetLeft;
    const walk = (x - startX) * 1.35;
    pipelineScrollRef.current.scrollLeft = scrollLeftState - walk;
  };

  const handleMouseUpOrLeave = () => {
    setIsDragging(false);
  };

  useEffect(() => {
    if (!activeFunnel) return;
    setFunnelName(activeFunnel.name || '');
    setFunnelIcon(activeFunnel.icon || (isPostSale ? 'shield-check' : 'target'));
    setFunnelBadgeColor(activeFunnel.badgeColor || '#3B82F6');
    setFunnelDescription(activeFunnel.description || '');
    const entryActive = Boolean(
      activeFunnel.isEntryStageActive ?? 
      activeFunnel.enableInboxStage ?? 
      (activeFunnel as any)?.duplicateRuleConfig?._isEntryStageActive ?? 
      (activeFunnel as any)?.duplicateRuleConfig?._enableInboxStage ?? 
      false
    );
    setIsEntryStageActive(entryActive);
    setIsWonStageEnabled(activeFunnel.isWonStageEnabled !== false);
    setDistributionMode(activeFunnel.distributionMode || 'manual');
    setAssignedSdrIds(activeFunnel.assignedSdrIds || []);
    setAgentAutoActivate(activeFunnel.agentAutoActivate !== false);
    setSdrCanReassign(Boolean((activeFunnel.duplicateRuleConfig as any)?._sdrCanReassign));
    setAgentRules(activeFunnel.agentRules || {});
    const loadedTeam: string[] = activeFunnel.teamMemberIds || (activeFunnel as any)?.duplicateRuleConfig?._teamMemberIds || [];
    const loadedClosers: string[] = activeFunnel.closerIds || (activeFunnel as any)?.duplicateRuleConfig?._closerIds || [];
    // pós-venda não tem SDR nem Especialista: é uma equipe só
    setTeamMemberIds(isPostSale ? [...new Set([...loadedTeam, ...loadedClosers])] : loadedTeam);
    setFunnelCloserIds(isPostSale ? [] : loadedClosers);
    setDetectDuplicates(activeFunnel.detectDuplicates !== false);
    setDuplicateRuleConfig(activeFunnel.duplicateRuleConfig || {
      matchPhone: true,
      matchEmail: false,
      matchName: false,
      action: 'keep_recent',
    });
    setFunnelVenueId(activeFunnel.venueId || 'all');
    const initialShared = Array.isArray(activeFunnel.sharedVenueIds) 
      ? activeFunnel.sharedVenueIds 
      : (activeFunnel.venueId && activeFunnel.venueId !== 'all' ? [activeFunnel.venueId] : []);
    setSharedVenueIds(initialShared);
    setDisabledVenueIds(activeFunnel.disabledVenueIds || (activeFunnel as any)?.duplicateRuleConfig?._disabledVenueIds || []);
    setPackageOptions(activeFunnel.packageOptions || []);
    setPaymentOptions(activeFunnel.paymentOptions || []);
    setPredefinedTags(activeFunnel.predefinedTags || []);
    setLossReasons(lossReasonsOf(activeFunnel));
    setAllowCollaboratorsCreateTags(Boolean(activeFunnel.allowCollaboratorsCreateTags));
    setCustomFields(activeFunnel.customFields || []);
    setHiddenFieldKeys(activeFunnel.hiddenFieldKeys || (activeFunnel as any)?.duplicateRuleConfig?._hiddenFieldKeys || []);
    setDefaultWhatsAppSourceId((activeFunnel as any)?.defaultWhatsAppSourceId || '');
    const initialPriorities: Record<string, string> = {
      ...((activeFunnel as any)?.priorityWhatsappPerVenue || {}),
    };
    if (activeFunnel.venueDistributionConfig) {
      Object.entries(activeFunnel.venueDistributionConfig).forEach(([vId, vConf]) => {
        if (vConf?.priorityWhatsappSourceId) {
          initialPriorities[vId] = vConf.priorityWhatsappSourceId;
        }
      });
    }
    setPriorityWhatsappPerVenue(initialPriorities);
    setVenueDistributionConfig(activeFunnel.venueDistributionConfig || {});
    
    // Inicializar WhatsApps habilitados neste funil
    // REGRA ARQUITETURAL 1:N: Filtra origens estritamente vinculadas a este funil ou ainda desvinculadas.
    // Nenhuma origem vinculada a outro funil comercial pode ser puxada.
    const savedEnabledWa = (activeFunnel as any)?.enabledWhatsAppSourceIds || 
      (activeFunnel as any)?.duplicateRuleConfig?._enabledWhatsAppSourceIds || 
      sources.filter(s => s.funnelId === activeFunnel.id && s.type === 'whatsapp_api').map(s => s.id);
    const strictEnabledWa = (savedEnabledWa || []).filter((srcId: string) => {
      const src = sources.find(s => s.id === srcId);
      return !src || !src.funnelId || src.funnelId === activeFunnel.id;
    });
    setEnabledWhatsAppSourceIds(strictEnabledWa);
    setSendDisabledSourceIds(getSendDisabledIds(activeFunnel));

    if (activeFunnel.stages && activeFunnel.stages.length > 0) {
      let loadedStages = [...activeFunnel.stages];
      const entryDef = isPostSale ? POST_SALE_ENTRY_STAGE_DEF : ENTRY_STAGE_DEF;
      if (entryActive && !loadedStages.some(s => s.id === 'new_lead' || (isPostSale ? false : s.id === 'onboarding') || s.name.toLowerCase().includes('entrada'))) {
        loadedStages = [entryDef, ...loadedStages];
      }
      setStages(loadedStages.map((st, idx) => ({
        ...st,
        order: idx,
        color: st.color || STAGE_COLORS[idx % STAGE_COLORS.length],
      })));
    } else {
      setStages(defaultStages);
    }
  }, [activeFunnel, defaultStages, isPostSale]);

  // Leads in entry stage for this specific funnel
  const leadsInEntryStage = useMemo(() => {
    if (!activeFunnel) return [];
    return leads.filter(l => {
      const matchesFunnel = l.funnelId === activeFunnel.id || (!l.funnelId && (activeFunnel.venueId === 'all' || l.venueId === activeFunnel.venueId));
      const stageStr = (l.stage as string) || '';
      const isEntry = stageStr === 'new_lead' || stageStr === 'entry';
      return matchesFunnel && isEntry;
    });
  }, [leads, activeFunnel]);

  const handleToggleEntryStage = (checked: boolean) => {
    if (!checked && leadsInEntryStage.length > 0) {
      const firstAvailableStage = stages.find(s => s.id !== 'new_lead' && (isPostSale ? true : s.id !== 'onboarding') && !s.name.toLowerCase().includes('entrada'));
      setMigrationTargetStageId(firstAvailableStage?.id || stages[1]?.id || (isPostSale ? 'onboarding' : 'in_negotiation'));
      setIsMigrateEntryLeadsModalOpen(true);
      return;
    }
    setIsEntryStageActive(checked);
    if (checked) {
      setStages(prev => {
        const hasEntry = prev.some(s => s.id === 'new_lead' || s.name.toLowerCase().includes('entrada'));
        if (hasEntry) return prev;
        const entryDef = isPostSale ? POST_SALE_ENTRY_STAGE_DEF : ENTRY_STAGE_DEF;
        return [entryDef, ...prev.map((s, idx) => ({ ...s, order: idx + 1 }))];
      });
    }
  };

  const handleConfirmMigrationAndDisableEntry = () => {
    if (!migrationTargetStageId) return;
    leadsInEntryStage.forEach(l => {
      updateLeadStage(l.id, migrationTargetStageId as any);
    });
    setIsEntryStageActive(false);
    setIsMigrateEntryLeadsModalOpen(false);
  };

  const handleToggleFieldVisibility = (fieldKey: string) => {
    const isCurrentlyHidden = hiddenFieldKeys.includes(fieldKey);
    const updated = isCurrentlyHidden 
      ? hiddenFieldKeys.filter(k => k !== fieldKey)
      : [...hiddenFieldKeys, fieldKey];
    setHiddenFieldKeys(updated);
    if (activeFunnel) {
      updateFunnel(activeFunnel.id, {
        hiddenFieldKeys: updated,
        duplicateRuleConfig: {
          matchPhone: true,
          matchEmail: false,
          matchName: false,
          action: 'keep_recent',
          ...(activeFunnel.duplicateRuleConfig || {}),
          _hiddenFieldKeys: updated,
        } as any
      });
    }
  };

  // Tira a pessoa das filas de atendimento de todas as unidades (senão continuaria recebendo lead)
  const dropFromQueues = (id: string) => {
    setAssignedSdrIds(prev => prev.filter(x => x !== id));
    setVenueDistributionConfig(prev => Object.fromEntries(Object.entries(prev).map(([venueId, cfg]) => {
      const owners = Object.fromEntries(Object.entries(cfg.agentOwners || {}).filter(([agentId, ownerId]) => agentId !== id && ownerId !== id));
      return [venueId, {
        ...cfg,
        ...(cfg.queue ? { queue: cfg.queue.filter(x => x !== id) } : {}),
        ...(cfg.assignedSdrIds ? { assignedSdrIds: cfg.assignedSdrIds.filter(x => x !== id) } : {}),
        ...(cfg.agentOwners ? { agentOwners: owners } : {}),
      }];
    })) as typeof prev);
  };

  const removeCollaborator = (id: string) => {
    setTeamMemberIds(prev => prev.filter(x => x !== id));
    setFunnelCloserIds(prev => prev.filter(x => x !== id));
    dropFromQueues(id);
  };

  const removeAgent = async (id: string) => {
    if (!activeFunnel) return;
    try {
      await agentService.removeFromFunnel(id, activeFunnel.id);
      setFunnelAgents(prev => prev.filter(a => a.id !== id));
      dropFromQueues(id);
      toast.success('Agente removido do funil.');
    } catch (err: any) {
      toast.error(err?.message || 'Não foi possível remover o avatar.');
    }
  };

  const handleSave = async () => {
    if (!activeFunnel) return;
    // Agente na fila de prioridade nunca sem SDR: sem a bolinha preenchida, não salva
    const agentIds = new Set(funnelAgents.map(a => a.id));
    const orphan = Object.entries(venueDistributionConfig).find(([, cfg]) => cfg.distributionMode === 'round_robin'
      && (cfg.queue ?? cfg.assignedSdrIds ?? []).some(id => agentIds.has(id) && !(cfg.agentOwners || {})[id]));
    if (orphan) {
      toast.error('Há um Avatar de IA na fila de prioridade sem SDR. Clique na bolinha com + ao lado do avatar e escolha o SDR.');
      return;
    }
    const rulesChanged = JSON.stringify(agentRules) !== JSON.stringify(activeFunnel.agentRules || {});
    // Rodízio: grava a fila de atendimento (sem SDR marcada, o banco pula a vez dos agentes)
    const distribution = Object.fromEntries(Object.entries(venueDistributionConfig).map(([venueId, cfg]) =>
      [venueId, cfg.distributionMode === 'round_robin' ? { ...cfg, queue: cfg.queue ?? cfg.assignedSdrIds ?? [] } : cfg]));
    setIsSavingFunnel(true);

    try {
      // campos tirados da lista: apaga de vez os valores guardados nos leads deste funil (a definição sai no salvar abaixo)
      const removedFieldIds = (activeFunnel.customFields || []).map(f => f.id).filter(id => !customFields.some(f => f.id === id));
      if (removedFieldIds.length) await funnelFieldService.purgeValues(activeFunnel.id, removedFieldIds);
      let finalStages = [...stages];
      if (isEntryStageActive) {
        const hasEntry = finalStages.some(s => s.id === 'new_lead' || s.name.toLowerCase().includes('entrada'));
        if (!hasEntry) {
          finalStages = [isPostSale ? POST_SALE_ENTRY_STAGE_DEF : ENTRY_STAGE_DEF, ...finalStages];
        }
      } else {
        finalStages = finalStages.filter(s => s.id !== 'new_lead' && !s.name.toLowerCase().includes('entrada'));
      }
      finalStages = finalStages.map((s, idx) => ({
        ...s,
        name: (s.name || '').trim().toUpperCase(),
        order: idx,
      }));

      const effectiveVenueId = sharedVenueIds.length === 1 
        ? sharedVenueIds[0] 
        : (sharedVenueIds.length > 1 ? sharedVenueIds[0] : (funnelVenueId === 'all' ? 'all' : funnelVenueId));

      const wonStage = finalStages.find(s => s.isWon);
      const lostStage = finalStages.find(s => s.isLoss);
      const customStageNames = isPostSale ? {
        won: wonStage?.name || undefined,
        lost: lostStage?.name || undefined,
      } : undefined;

      const saved = await updateFunnel(activeFunnel.id, {
        name: funnelName.trim() || activeFunnel.name,
        venueId: effectiveVenueId,
        sharedVenueIds: sharedVenueIds,
        disabledVenueIds,
        icon: funnelIcon,
        badgeColor: funnelBadgeColor,
        description: funnelDescription,
        isEntryStageActive,
        enableInboxStage: isEntryStageActive,
        postSaleCustomStageNames: customStageNames || (activeFunnel as any).postSaleCustomStageNames,
        isWonStageEnabled,
        distributionMode,
        // so envia a chave quando mudou (o banco de producao so ganha a coluna depois da migracao)
        ...(agentAutoActivate !== (activeFunnel.agentAutoActivate !== false) ? { agentAutoActivate } : {}),
        ...(rulesChanged ? { agentRules } : {}),
        assignedSdrIds,
        teamMemberIds,
        closerIds: funnelCloserIds,
        venueDistributionConfig: distribution,
        detectDuplicates,
        duplicateRuleConfig: {
          ...duplicateRuleConfig,
          _enabledWhatsAppSourceIds: enabledWhatsAppSourceIds,
          _sendDisabledSourceIds: sendDisabledSourceIds,
          _disabledVenueIds: disabledVenueIds,
          _enableInboxStage: isEntryStageActive,
          _isEntryStageActive: isEntryStageActive,
          _postSaleCustomStageNames: customStageNames || (activeFunnel as any).postSaleCustomStageNames,
          _teamMemberIds: teamMemberIds,
          _closerIds: funnelCloserIds,
          _sdrCanReassign: sdrCanReassign,
          // gravado na hora pelo interruptor do subfunil: o "Salvar" nao pode voltar ao valor antigo
          _parentSourceIds: activeFunnel.duplicateRuleConfig?._parentSourceIds,
          _linkWon: activeFunnel.duplicateRuleConfig?._linkWon,
          _linkLost: activeFunnel.duplicateRuleConfig?._linkLost,
          _allStagesLabel: activeFunnel.duplicateRuleConfig?._allStagesLabel,
          // gravado pelo editor da ficha, que salva sozinho
          _sheetLayout: activeFunnel.duplicateRuleConfig?._sheetLayout,
          _sheetTabs: activeFunnel.duplicateRuleConfig?._sheetTabs,
          ['_hiddenFieldKeys' as any]: hiddenFieldKeys,
        },
        enabledWhatsAppSourceIds,
        sendDisabledSourceIds,
        stages: finalStages,
        stagesCount: finalStages.length,
        packageOptions,
        paymentOptions,
        predefinedTags,
        lossReasons: cleanLossReasons(lossReasons),
        allowCollaboratorsCreateTags,
        customFields,
        defaultWhatsAppSourceId,
        priorityWhatsappPerVenue,
      } as any);
      if (saved === false) return; // o aviso com o motivo já apareceu

      // Regras do agente salvas: leads abertos do funil ficam com o agente vinculado em Standby
      // a cada salvar confere quem ficou fora do Standby (assumido na mão, avatar fora do ar) e devolve; só mexe em quem está fora
      if (isPostSale && funnelAgents.length > 0 && rulesChanged) {
        // pós-venda: aplica as regras nos clientes que já estão no funil
        const { data: applied, error: applyErr } = await supabase.rpc('f5_postsale_apply', { p_funnel: activeFunnel.id });
        if (applyErr) toast.warning(`Regras salvas, mas não deu para aplicar nos clientes: ${applyErr.message}`);
        else if (Number(applied) > 0) toast.success(`Avatar aplicado em ${applied} cliente(s) do funil.`);
      } else if (!isPostSale && funnelAgents.length > 0 && Object.keys(agentRules).length > 0) {
        const { data: applied, error: applyErr } = await supabase.rpc('f5_agent_apply_funnel', { p_funnel: activeFunnel.id });
        if (applyErr) toast.warning(`Regras salvas, mas não deu para aplicar nos leads abertos: ${applyErr.message}`);
        else if (Number(applied) > 0) toast.success(`Agente em Standby em ${applied} lead(s) aberto(s).`);
      }

      // Salvar mantem a configuracao aberta: so o "Voltar" sai da tela
      setSaveSuccessMessage(true);
      setTimeout(() => setSaveSuccessMessage(false), 2500);
    } catch (err) {
      console.error('Erro ao salvar funil:', err);
      toast.error('Erro ao salvar as configurações do funil. Verifique a conexão com o banco.');
    } finally {
      setIsSavingFunnel(false);
    }
  };

  const handleDuplicate = () => {
    if (!activeFunnel) return;
    const newId = duplicateFunnel(activeFunnel.id);
    if (newId) {
      toast.warning(`Funil duplicado com sucesso!`);
      setSelectedFunnelId(newId);
    }
  };

  const handleDeleteFunnel = async (destinationFunnelId: string, stageMapping: Record<string, string>) => {
    if (!activeFunnel) return;
    const res = await deleteFunnelWithLeadMigration(activeFunnel.id, destinationFunnelId, stageMapping);
    if (res.success) {
      setIsDeleteModalOpen(false);
      if (onDeleted) {
        onDeleted();
      } else {
        if (onSaved) onSaved();
        const remainingFunnels = funnels.filter(f => f.id !== activeFunnel.id);
        const nextFunnelId = destinationFunnelId || remainingFunnels[0]?.id || '';
        setSelectedFunnelId(nextFunnelId);
        onClose();
      }
    }
  };

  // Inline Stage Commit
  const handleCommitNewStage = (index: number) => {
    const trimmed = newStageInputText.trim();
    if (!trimmed) {
      setInsertingStageAtIndex(null);
      setNewStageInputText('');
      return;
    }
    const color = STAGE_COLORS[index % STAGE_COLORS.length];
    const newStage: FunnelStageConfig = {
      id: `stage_${Date.now()}`,
      name: trimmed.toUpperCase(),
      color,
      order: index,
      hints: '',
      triggers: [],
    };
    const nextStages = [...stages];
    nextStages.splice(index, 0, newStage);
    setStages(nextStages.map((s, idx) => ({ ...s, order: idx })));
    setInsertingStageAtIndex(null);
    setNewStageInputText('');
  };

  const handleDeleteStage = (stageId: string) => {
    const target = stages.find(s => s.id === stageId);
    if (target?.isFixed) {
      toast.warning('Esta é uma etapa padrão essencial do funil e não pode ser excluída.');
      return;
    }
    setPendingDelete({ title: 'Apagar etapa', itemName: target?.name || 'Etapa', run: () => setStages(prev => prev.filter(s => s.id !== stageId)) });
  };

  const handleMoveStage = (stageId: string, direction: 'left' | 'right') => {
    setStages(prev => {
      const stageIdx = prev.findIndex(s => s.id === stageId);
      if (stageIdx === -1) return prev;
      const targetStage = prev[stageIdx];
      // Etapas fixas (Entrada, Ganho e Perda) são invioláveis e não podem ser movidas
      if (targetStage.isFixed || targetStage.isWon || targetStage.isLoss || targetStage.id === 'new_lead' || targetStage.id === 'entry' || targetStage.id === 'onboarding') {
        return prev;
      }

      const targetIdx = direction === 'left' ? stageIdx - 1 : stageIdx + 1;
      if (targetIdx < 0 || targetIdx >= prev.length) return prev;

      // Não permite trocar de lugar com a etapa de entrada nem com Ganho/Perda
      const destStage = prev[targetIdx];
      if (destStage.isFixed || destStage.isWon || destStage.isLoss || destStage.id === 'new_lead' || destStage.id === 'entry' || destStage.id === 'onboarding') {
        return prev;
      }

      const next = [...prev];
      const temp = next[stageIdx];
      next[stageIdx] = next[targetIdx];
      next[targetIdx] = temp;

      return next.map((s, idx) => ({ ...s, order: idx }));
    });
  };

  const handleSaveHint = (stageId: string, hint: string) => {
    setStages(prev => prev.map(s => s.id === stageId ? { ...s, hints: hint } : s));
    setActiveEditingHintStageId(null);
  };

  // Verifica se uma instância de WhatsApp está efetivamente conectada/online
  const isSourceOnline = (src?: any): boolean => {
    if (!src) return false;
    const config = (src.configuration as any) || {};
    if (src.status === 'inactive') return false;
    if (config.connectionStatus === 'disconnected' || config.isConnected === false) return false;
    if (config.connectionStatus === 'connected' || config.isConnected === true) return true;
    return Boolean(config.connectedPhone && config.connectionStatus !== 'disconnected');
  };

  // Qualification Questions for this Funnel
  const displayedQualificationQuestions = useMemo(() => {
    if (!activeFunnel) return [];
    return mqlQuestions.filter(q => 
      (q.funnelIds && q.funnelIds.includes(activeFunnel.id)) ||
      q.funnelId === activeFunnel.id ||
      (!q.funnelId && (!q.funnelIds || q.funnelIds.length === 0) && (q.venueId === 'all' || q.venueId === activeFunnel.venueId))
    );
  }, [mqlQuestions, activeFunnel]);

  const handleOpenAddQuestionModal = () => {
    setEditingQuestionId(null);
    setQuestionTitleInput('');
    setQuestionDescInput('');
    setQuestionVenueIdInput(activeFunnel?.venueId && activeFunnel.venueId !== 'all' ? activeFunnel.venueId : 'all');
    setQuestionOptionsInput([
      { situation: 'ideal', label: '' },
      { situation: 'good', label: '' },
      { situation: 'medium', label: '' },
      { situation: 'bad', label: '' },
    ]);
    setIsAddingQuestionModalOpen(true);
  };

  const handleOpenEditQuestionModal = (q: MqlQuestion) => {
    setEditingQuestionId(q.id);
    setQuestionTitleInput(q.title);
    setQuestionDescInput(q.description || '');
    setQuestionVenueIdInput(q.venueId || (q.venueIds && q.venueIds[0]) || 'all');
    setQuestionOptionsInput([
      { situation: 'ideal', label: q.options.find(o => o.situation === 'ideal' || o.points >= 90)?.label || '' },
      { situation: 'good', label: q.options.find(o => o.situation === 'good' || (o.points >= 65 && o.points < 90))?.label || '' },
      { situation: 'medium', label: q.options.find(o => o.situation === 'medium' || (o.points >= 30 && o.points < 65))?.label || '' },
      { situation: 'bad', label: q.options.find(o => o.situation === 'bad' || o.points < 30)?.label || '' },
    ]);
    setIsAddingQuestionModalOpen(true);
  };

  const handleSaveQuestion = (e: React.FormEvent) => {
    e.preventDefault();
    if (!questionTitleInput.trim()) {
      toast.warning('Preencha o título da pergunta.');
      return;
    }
    const filled = questionOptionsInput.filter(o => o.label.trim().length > 0);
    if (filled.length < 2) {
      toast.warning('Preencha pelo menos 2 situações de resposta.');
      return;
    }

    const finalOptions: MqlOption[] = questionOptionsInput
      .filter(o => o.label.trim().length > 0)
      .map((o, idx) => ({
        id: `opt_${Date.now()}_${idx}`,
        label: o.label.trim(),
        situation: o.situation,
        points: ICP_SITUATION_CONFIG[o.situation].points,
      }));

    if (editingQuestionId) {
      updateMqlQuestion(editingQuestionId, {
        title: questionTitleInput.trim(),
        description: questionDescInput.trim() || undefined,
        options: finalOptions,
        funnelId: activeFunnel?.id,
        funnelIds: activeFunnel ? [activeFunnel.id] : [],
        venueId: questionVenueIdInput,
        venueIds: questionVenueIdInput === 'all' ? [] : [questionVenueIdInput],
        profileName: `Qualificação - ${activeFunnel?.name || 'Funil'}`,
      });
    } else {
      addMqlQuestion({
        funnelId: activeFunnel?.id,
        funnelIds: activeFunnel ? [activeFunnel.id] : [],
        venueId: questionVenueIdInput,
        venueIds: questionVenueIdInput === 'all' ? [] : [questionVenueIdInput],
        profileName: `Qualificação - ${activeFunnel?.name || 'Funil'}`,
        title: questionTitleInput.trim(),
        description: questionDescInput.trim() || undefined,
        options: finalOptions,
        order: displayedQualificationQuestions.length,
      });
    }

    setIsAddingQuestionModalOpen(false);
  };

  const displayedStages = useMemo(() => {
    let list = isEntryStageActive ? stages : stages.filter((s, idx) => {
      if (idx === 0 && (s.id === 'new_lead' || (!isPostSale && s.id === 'onboarding') || s.name.toLowerCase().includes('entrada'))) {
        return false;
      }
      return true;
    });
    if (!isWonStageEnabled) {
      list = list.filter(s => !s.isWon && s.id !== 'deal_closed' && s.id !== 'contrato_fechado');
    }
    return list;
  }, [stages, isEntryStageActive, isWonStageEnabled]);

  const postSaleFunnels = useMemo(() => {
    return (funnels || []).filter(f => 
      f.isPostSale || 
      f.category === 'Pós-Venda' || 
      f.category === 'pos_venda'
    );
  }, [funnels]);

  const handleSaveTrigger = (stageId: string) => {
    if (selectedTriggerType === 'require_enter' || selectedTriggerType === 'require_leave') {
      const field = selectedTriggerType === 'require_enter' ? 'requiredFieldKeys' : 'exitRequiredFieldKeys';
      if (!selectedRequiredKeys.length) return;
      setStages(prev => prev.map(s => (s.id === stageId ? { ...s, [field]: selectedRequiredKeys } : s)));
      setEditingTriggerId(null);
      setActiveTriggerStageId(null);
      return;
    }
    let newTrigger: any;
    if (selectedTriggerType === 'activate_avatar') {
      const agent = funnelAgents.find(a => a.id === selectedAgentId);
      if (!agent) return;
      newTrigger = {
        id: `trig_${Date.now()}`,
        type: 'activate_avatar' as const,
        label: `Ativar avatar: ${agent.name}`,
        agentId: agent.id,
        description: `O avatar ${agent.name} assume o atendimento ao entrar na etapa e substitui o avatar anterior`,
      };
    } else if (selectedTriggerType === 'on_reply_move') {
      const target = stages.find(s => s.id === selectedTargetStageId);
      if (!target) return;
      newTrigger = {
        id: `trig_${Date.now()}`,
        type: 'on_reply_move' as const,
        label: 'Quando o cliente responder',
        targetStageId: target.id,
        description: `Cliente respondeu: mover para ${target.name}`,
      };
    } else if (selectedTriggerType === 'move_to_funnel') {
      if (!selectedTargetFunnelId) return;
      const targetFunnel = funnels.find(f => f.id === selectedTargetFunnelId);
      const targetStage = targetFunnel?.stages?.find(s => s.id === selectedTargetStageId);
      newTrigger = {
        id: `trig_${Date.now()}`,
        type: 'move_to_funnel' as const,
        label: 'Transferência de Funil',
        targetFunnelId: selectedTargetFunnelId,
        targetStageId: selectedTargetStageId,
        description: `Mover lead para ${targetFunnel?.name || 'Outro Funil'} ${targetStage ? `• ${targetStage.name}` : ''}`,
      };
    } else if (selectedTriggerType === 'create_post_sale_client') {
      if (!selectedTargetFunnelId) return;
      const targetFunnel = funnels.find(f => f.id === selectedTargetFunnelId);
      const targetStage = targetFunnel?.stages?.find(s => s.id === selectedTargetStageId);
      newTrigger = {
        id: `trig_${Date.now()}`,
        type: 'create_post_sale_client' as const,
        label: `Vínculo com Pós-Venda: ${targetFunnel?.name || 'Pós-Venda'}`,
        targetFunnelId: selectedTargetFunnelId,
        targetStageId: selectedTargetStageId,
        createContract: selectedCreateContract,
        description: `Duplica o lead ganho para o funil ${targetFunnel?.name || ''} na etapa ${targetStage?.name || 'Onboarding'}`,
      };
    } else {
      const customTypeLabel = extraSchedules.find(e => e.id === selectedScheduleType)?.title;
      const scheduleLabel = selectedScheduleType === 'tasting' 
        ? 'Agendamento: Degustação Gastronômica' 
        : selectedScheduleType === 'visit' 
          ? 'Agendamento: Visita Comercial' 
          : customTypeLabel ? `Agendamento: ${customTypeLabel}` : 'Agendamento Automático';
      newTrigger = {
        id: `trig_${Date.now()}`,
        type: 'open_schedule' as const,
        label: scheduleLabel,
        scheduleType: selectedScheduleType,
        description: `Abre agendamento de: ${selectedScheduleType === 'tasting' ? 'Degustação Gastronômica' : customTypeLabel || 'Visita Comercial'}`,
      };
    }

    setStages(prev => prev.map(s => {
      if (s.id !== stageId) return s;
      // Pos-venda aceita varios funis por etapa de ganho (substitui so o mesmo funil); os demais tipos mantem 1 por etapa
      const replaced = (t: any) => t.id === editingTriggerId || (selectedTriggerType === 'create_post_sale_client'
        ? t.type === 'create_post_sale_client' && t.targetFunnelId === selectedTargetFunnelId
        : t.type === selectedTriggerType);
      const current = s.triggers || [];
      const at = current.findIndex(t => t.id === editingTriggerId);
      const triggers = current.filter(t => !replaced(t));
      triggers.splice(at < 0 ? triggers.length : Math.min(at, triggers.length), 0, editingTriggerId ? { ...newTrigger, id: editingTriggerId } : newTrigger);
      return { ...s, triggers };
    }));
    setEditingTriggerId(null);
    setActiveTriggerStageId(null);
  };

  const handleRemoveTrigger = (stageId: string, triggerId: string) => {
    setStages(prev => prev.map(s => {
      if (s.id !== stageId) return s;
      return {
        ...s,
        triggers: (s.triggers || []).filter(t => t.id !== triggerId),
      };
    }));
  };

  const fieldOptions = useMemo(() => {
    const removed = new Set(((activeFunnel as any)?.sheetLayout?.sections || (activeFunnel as any)?.duplicateRuleConfig?._sheetLayout?.sections || []).flatMap((sec: any) => sec.fields || []).filter((f: any) => f.removed).map((f: any) => f.key));
    const labels = sheetFieldLabels(activeFunnel);
    return [
      ...LEAD_FIELD_CATALOG.filter(f => !removed.has(f.key)).map(f => ({ id: f.key, label: labels[f.key] || f.label })),
      ...customFields.map(c => ({ id: `cf_${c.id}`, label: `${c.label} (extra)` })),
    ];
  }, [activeFunnel, customFields]);

  const editRequirement = (stageId: string, mode: 'enter' | 'leave') => {
    const st = stages.find(s => s.id === stageId);
    setSelectedTriggerType(mode === 'enter' ? 'require_enter' : 'require_leave');
    setSelectedRequiredKeys((mode === 'enter' ? st?.requiredFieldKeys : st?.exitRequiredFieldKeys) || []);
    setEditingTriggerId(`req_${mode}`);
    setActiveTriggerStageId(stageId);
  };
  const removeRequirement = (stageId: string, mode: 'enter' | 'leave') =>
    setStages(prev => prev.map(s => (s.id === stageId ? { ...s, [mode === 'enter' ? 'requiredFieldKeys' : 'exitRequiredFieldKeys']: undefined } : s)));

  const handleEditTrigger = (stageId: string, trigger: any) => {
    const type = trigger.type === 'transfer_funnel' ? 'move_to_funnel' : trigger.type;
    setSelectedTriggerType(type);
    setSelectedScheduleType(trigger.scheduleType || 'visit');
    setSelectedCreateContract(trigger.createContract !== false);
    setSelectedAgentId(trigger.agentId || '');
    setSelectedTargetFunnelId(trigger.targetFunnelId || '');
    setSelectedTargetStageId(trigger.targetStageId || '');
    setEditingTriggerId(trigger.id);
    setActiveTriggerStageId(stageId);
  };

  if (!canConfigure) {
    return (
      <div style={{
        padding: '60px 24px',
        textAlign: 'center',
        background: 'var(--adm-bg-card)',
        borderRadius: '16px',
        border: '1px solid var(--adm-border)',
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        gap: '16px',
      }}>
        <div style={{
          width: '56px',
          height: '56px',
          borderRadius: '16px',
          background: 'rgba(239, 68, 68, 0.12)',
          border: '1px solid rgba(239, 68, 68, 0.3)',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          color: '#EF4444',
        }}>
          <ShieldAlert size={28} />
        </div>
        <div style={{ maxWidth: '420px' }}>
          <h3 style={{ fontSize: '1.15rem', fontWeight: 800, color: 'var(--adm-text-title)', margin: '0 0 6px 0' }}>
            Acesso Restrito
          </h3>
          <p style={{ fontSize: '0.82rem', color: 'var(--adm-text-muted)', margin: 0, lineHeight: 1.5 }}>
            Apenas a Diretoria (Master), Desenvolvedores ou Gerentes autorizados têm permissão para configurar este funil.
          </p>
        </div>
        <button
          type="button"
          onClick={onClose}
          style={{
            background: 'var(--adm-bg-input)',
            border: '1px solid var(--adm-border)',
            color: 'var(--adm-text-title)',
            padding: '8px 20px',
            borderRadius: '8px',
            fontSize: '0.82rem',
            fontWeight: 700,
            cursor: 'pointer',
          }}
        >
          Voltar ao Funil
        </button>
      </div>
    );
  }

  // Regras por etapa: 1 agendamento, 1 mudança de funil e vários vínculos de pós-venda (só na etapa de ganho)
  const automationOptions = (stage: FunnelStageConfig) => {
    const triggers = stage.triggers || [];
    const isStageWon = Boolean(stage.isWon || stage.id === 'deal_closed' || stage.id === 'contrato_fechado' || stage.id === 'ganho' || stage.name?.toLowerCase().includes('ganho') || stage.name?.toLowerCase().includes('contrato fechado'));
    const options: { id: AutomationType; disabled: boolean }[] = [];
    if (!isPostSale) options.push({ id: 'open_schedule', disabled: triggers.some(t => t.type === 'open_schedule') });
    options.push({ id: 'move_to_funnel', disabled: triggers.some(t => t.type === 'move_to_funnel' || (t as any).type === 'transfer_funnel') });
    // resposta do cliente: só no comercial, fora de ganho/perdido e do funil que já é subfunil
    if (!isPostSale && !isStageWon && !stage.isLoss && !activeFunnel?.parentFunnelId) options.push({ id: 'on_reply_move', disabled: triggers.some(t => t.type === 'on_reply_move') });
    if (isStageWon) options.push({ id: 'create_post_sale_client', disabled: false });
    // avatar de IA por etapa: comercial e pós-venda; ganho e perdido não ativam
    if (!isStageWon && !stage.isLoss && stage.id !== 'lost' && stage.id !== 'completed') options.push({ id: 'activate_avatar', disabled: triggers.some(t => t.type === 'activate_avatar') });
    // trava de evolução: dados da ficha exigidos para entrar ou sair da etapa
    if (!isPostSale && !isStageWon && !stage.isLoss) {
      options.push({ id: 'require_enter', disabled: Boolean(stage.requiredFieldKeys?.length) });
      options.push({ id: 'require_leave', disabled: Boolean(stage.exitRequiredFieldKeys?.length) });
    }
    return options;
  };

  const automationTargets = (type: AutomationType) => type === 'create_post_sale_client'
    ? postSaleFunnels
    : funnels.filter(f => f.id !== activeFunnel?.id && !f.isPostSale && f.category !== 'Pós-Venda' && !f.isHidden);

  const pickAutomationFunnel = (type: AutomationType, funnelId: string) => {
    const funnel = funnels.find(f => f.id === funnelId);
    setSelectedTargetFunnelId(funnelId);
    setSelectedTargetStageId(funnel?.stages?.[0]?.id || (type === 'create_post_sale_client' && funnelId ? 'onboarding' : ''));
  };

  const pickAutomationType = (type: AutomationType) => {
    setSelectedTriggerType(type);
    if (type === 'require_enter' || type === 'require_leave') { setSelectedRequiredKeys([]); return; }
    if (type === 'activate_avatar') { setSelectedAgentId(funnelAgents[0]?.id || ''); return; }
    if (type === 'open_schedule') setSelectedScheduleType('visit');
    if (type === 'create_post_sale_client') setSelectedCreateContract(true);
    else if (type === 'on_reply_move') setSelectedTargetStageId(stages.find(s => s.id === 'in_negotiation')?.id || '');
    else pickAutomationFunnel(type, automationTargets(type)[0]?.id || '');
  };

  const openNewAutomation = (stage: FunnelStageConfig) => {
    const first = automationOptions(stage).find(o => !o.disabled);
    if (!first) return;
    setEditingTriggerId(null);
    pickAutomationType(first.id);
    setActiveTriggerStageId(stage.id);
  };

  const renderStageAutomations = (stage: FunnelStageConfig) => (
    <div style={{ background: 'var(--adm-bg-card)', border: '1px solid var(--adm-border)', borderRadius: '8px', padding: '10px', display: 'flex', flexDirection: 'column', gap: '8px' }}>
      <span style={{ display: 'flex', alignItems: 'center', gap: 5, fontSize: '0.66rem', fontWeight: 800, textTransform: 'uppercase', letterSpacing: '0.04em', color: 'var(--adm-text-muted)' }}>
        <Zap size={12} /> Automações{(stage.triggers?.length || 0) + (stage.requiredFieldKeys?.length ? 1 : 0) + (stage.exitRequiredFieldKeys?.length ? 1 : 0) ? ` (${(stage.triggers?.length || 0) + (stage.requiredFieldKeys?.length ? 1 : 0) + (stage.exitRequiredFieldKeys?.length ? 1 : 0)})` : ''}
      </span>
      {(['enter', 'leave'] as const).map(mode => {
        const keys = (mode === 'enter' ? stage.requiredFieldKeys : stage.exitRequiredFieldKeys) || [];
        if (!keys.length) return null;
        const names = keys.map(k => fieldOptions.find(o => o.id === k)?.label).filter(Boolean) as string[];
        return <RequirementCard key={mode} mode={mode} labels={names.length ? names : ['Dados apagados da ficha']} onEdit={() => editRequirement(stage.id, mode)}
          onDelete={() => setPendingDelete({ title: 'Apagar regra', itemName: mode === 'enter' ? 'Exigir para entrar' : 'Exigir para sair', run: () => removeRequirement(stage.id, mode) })} />;
      })}
      {(stage.triggers || []).map(trigger => (
        <AutomationCard
          extraSchedules={extraSchedules}
          agents={funnelAgents}
          key={trigger.id}
          trigger={trigger}
          funnels={funnels}
          ownStages={stages}
          onEdit={() => handleEditTrigger(stage.id, trigger)}
          onDelete={() => setPendingDelete({ title: 'Apagar automação', itemName: trigger.label || 'Automação', run: () => handleRemoveTrigger(stage.id, trigger.id) })}
        />
      ))}
      {activeFunnel && postSaleMode !== 'client_only' && automationOptions(stage).some(o => o.id === 'create_post_sale_client') && (
        <button
          type="button"
          onClick={() => setWinContractOpen(true)}
          style={{ width: '100%', background: 'var(--adm-accent-bg)', border: '1px solid var(--adm-accent)', borderRadius: 8, padding: '8px', color: 'var(--adm-accent)', fontSize: '0.72rem', fontWeight: 800, cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 5 }}
        >
          <FileCheck2 size={13} />
          Contrato no ganho
        </button>
      )}
      {winContractOpen && activeFunnel && automationOptions(stage).some(o => o.id === 'create_post_sale_client') && <WinContractModal funnel={activeFunnel} onClose={() => setWinContractOpen(false)} />}
      {automationOptions(stage).some(o => !o.disabled) ? (
        <button
          type="button"
          onClick={() => openNewAutomation(stage)}
          style={{ width: '100%', background: 'transparent', border: '1px dashed var(--adm-border)', borderRadius: 8, padding: '8px', color: 'var(--adm-accent)', fontSize: '0.72rem', fontWeight: 800, cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 5 }}
        >
          <Plus size={13} />
          Adicionar automação
        </button>
      ) : (
        <span style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 5, padding: 5, color: '#10B981', fontSize: '0.66rem', fontWeight: 700 }}>
          <Check size={12} /> Todas as automações configuradas
        </span>
      )}
    </div>
  );

  const automationStage = stages.find(s => s.id === activeTriggerStageId);

  return (
    <div style={{
      width: '100%',
      height: '100%',
      display: 'flex',
      flexDirection: 'column',
      fontFamily: "'Inter', sans-serif",
      color: 'var(--adm-text-body)',
      background: 'var(--adm-bg-app)',
      overflow: 'hidden',
      position: 'relative',
    }}>
      {/* ── TOP HEADER BAR (KOMMO REPLICA) ── */}
      <div style={{
        height: '60px',
        borderBottom: '1px solid var(--adm-border)',
        background: 'var(--adm-bg-card)',
        padding: '0 24px',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'space-between',
        flexShrink: 0,
        zIndex: 20,
      }}>
        {/* Left: Funnel Icon + Funnel Title Editable Input & Switcher */}
        <div style={{ display: 'flex', alignItems: 'center', gap: '16px' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
            {/* Funnel Icon Picker Trigger */}
            <div style={{ position: 'relative' }}>
              <button
                type="button"
                onClick={() => setIsFunnelIconPickerOpen(!isFunnelIconPickerOpen)}
                title="Clique para alterar o ícone do funil"
                style={{
                  width: '36px',
                  height: '36px',
                  borderRadius: '10px',
                  background: `${funnelBadgeColor || 'var(--brand, #3B82F6)'}18`,
                  border: `1.5px solid ${funnelBadgeColor || 'var(--brand, #3B82F6)'}55`,
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  color: funnelBadgeColor || 'var(--brand, #3B82F6)',
                  cursor: 'pointer',
                  padding: 0,
                  boxShadow: `0 2px 10px ${funnelBadgeColor || 'var(--brand, #3B82F6)'}25`,
                  transition: 'background-color 0.15s ease, border-color 0.15s ease, color 0.15s ease, box-shadow 0.15s ease, opacity 0.15s ease, transform 0.15s ease',
                  flexShrink: 0,
                }}
                onMouseEnter={(e) => {
                  e.currentTarget.style.transform = 'scale(1.06)';
                  e.currentTarget.style.borderColor = funnelBadgeColor || 'var(--brand, #3B82F6)';
                }}
                onMouseLeave={(e) => {
                  e.currentTarget.style.transform = 'scale(1)';
                  e.currentTarget.style.borderColor = `${funnelBadgeColor || 'var(--brand, #3B82F6)'}55`;
                }}
              >
                {renderFunnelOrStageIcon(funnelIcon, 18, funnelBadgeColor || '#3B82F6')}
              </button>

              {isFunnelIconPickerOpen && (
                <FunnelIconPicker
                  selectedIcon={funnelIcon}
                  onSelectIcon={(iconId) => setFunnelIcon(iconId)}
                  onClose={() => setIsFunnelIconPickerOpen(false)}
                  accentColor={funnelBadgeColor || 'var(--adm-accent, #3B82F6)'}
                  title="Ícone Principal do Funil"
                />
              )}
            </div>

            <input
              type="text"
              value={funnelName}
              onChange={(e) => setFunnelName(e.target.value)}
              placeholder="Nome do Funil"
              style={{
                background: 'transparent',
                border: '1px solid transparent',
                borderBottom: '1px dashed var(--adm-border)',
                color: 'var(--adm-text-title)',
                fontSize: '1.05rem',
                fontWeight: 900,
                letterSpacing: '-0.2px',
                padding: '4px 8px',
                borderRadius: '6px',
                outline: 'none',
                minWidth: '200px',
                fontFamily: "'Plus Jakarta Sans', sans-serif",
              }}
              onFocus={(e) => {
                e.currentTarget.style.borderColor = 'var(--adm-accent)';
                e.currentTarget.style.background = 'var(--adm-bg-input)';
              }}
              onBlur={(e) => {
                e.currentTarget.style.borderColor = 'transparent';
                e.currentTarget.style.borderBottom = '1px dashed var(--adm-border)';
                e.currentTarget.style.background = 'transparent';
              }}
            />

            {/* A cor do funil e a do negócio (definida em Configuracoes > Negócios): nao e mais personalizavel por funil */}
            <div title="A cor do funil segue a cor do negócio. Para mudar, edite o negócio." style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', marginLeft: '6px', fontSize: '0.7rem', fontWeight: 700, color: 'var(--adm-text-muted)' }}>
              <span style={{ width: '14px', height: '14px', borderRadius: '50%', background: funnelBadgeColor || 'var(--brand, #3B82F6)', flexShrink: 0 }} />
              Cor do negócio
            </div>
          </div>

            <button
              type="button"
              onClick={handleDuplicate}
              style={{
                background: 'var(--adm-bg-input)',
                border: '1px solid var(--adm-border)',
                color: 'var(--adm-text-muted)',
                borderRadius: '8px',
                padding: '6px 12px',
                fontSize: '0.74rem',
                fontWeight: 600,
                display: 'flex',
                alignItems: 'center',
                gap: '6px',
                cursor: 'pointer',
                transition: 'background-color 0.15s ease, border-color 0.15s ease, color 0.15s ease, box-shadow 0.15s ease, opacity 0.15s ease, transform 0.15s ease',
              }}
              onMouseEnter={(e) => {
                e.currentTarget.style.color = 'var(--adm-text-title)';
                e.currentTarget.style.borderColor = 'var(--adm-accent)';
              }}
              onMouseLeave={(e) => {
                e.currentTarget.style.color = 'var(--adm-text-muted)';
                e.currentTarget.style.borderColor = 'var(--adm-border)';
              }}
            >
              <Copy size={13} />
              <span>Duplicar Funil</span>
            </button>

            <button
              type="button"
              onClick={() => setIsDeleteModalOpen(true)}
              style={{
                background: 'transparent',
                border: 'none',
                color: 'var(--adm-text-muted)',
                opacity: 0.55,
                fontSize: '0.74rem',
                fontWeight: 500,
                cursor: 'pointer',
                padding: '6px 8px',
                transition: 'background-color 0.15s ease, border-color 0.15s ease, color 0.15s ease, box-shadow 0.15s ease, opacity 0.15s ease, transform 0.15s ease',
              }}
              onMouseEnter={(e) => {
                e.currentTarget.style.opacity = '1';
                e.currentTarget.style.color = '#EF4444';
              }}
              onMouseLeave={(e) => {
                e.currentTarget.style.opacity = '0.55';
                e.currentTarget.style.color = 'var(--adm-text-muted)';
              }}
            >
              Excluir funil
            </button>
          </div>

        {/* Right: Voltar (Descartar) & Salvar Buttons */}
        <div style={{ display: 'flex', alignItems: 'center', gap: '14px' }}>
          <button
            type="button"
            onClick={onClose}
            style={{
              background: 'transparent',
              border: 'none',
              color: 'var(--adm-text-muted)',
              fontSize: '0.82rem',
              fontWeight: 600,
              cursor: 'pointer',
              padding: '6px 12px',
              transition: 'color 0.15s ease',
            }}
            onMouseEnter={(e) => e.currentTarget.style.color = 'var(--adm-text-title)'}
            onMouseLeave={(e) => e.currentTarget.style.color = 'var(--adm-text-muted)'}
          >
            Voltar
          </button>

          <button
            type="button"
            onClick={handleSave}
            disabled={isSavingFunnel}
            style={{
              background: saveSuccessMessage 
                ? '#10B981' 
                : isSavingFunnel 
                  ? 'var(--adm-text-muted)' 
                  : 'var(--adm-accent, var(--brand, #3B82F6))',
              color: '#FFFFFF',
              border: 'none',
              borderRadius: '8px',
              padding: '8px 22px',
              fontSize: '0.84rem',
              fontWeight: 800,
              cursor: isSavingFunnel ? 'not-allowed' : 'pointer',
              boxShadow: saveSuccessMessage ? '0 2px 10px rgba(16, 185, 129, 0.4)' : '0 2px 10px rgba(var(--brand-rgb, 59, 130, 246), 0.35)',
              transition: 'background-color 0.15s ease, border-color 0.15s ease, color 0.15s ease, box-shadow 0.15s ease, opacity 0.15s ease, transform 0.15s ease',
              display: 'flex',
              alignItems: 'center',
              gap: '6px',
            }}
          >
            {isSavingFunnel && <Loader2 size={14} className="animate-spin" />}
            {saveSuccessMessage ? (
              <>
                <Check size={14} />
                <span>Salvo!</span>
              </>
            ) : isSavingFunnel ? (
              <span>Salvando...</span>
            ) : (
              <span>Salvar</span>
            )}
          </button>
        </div>
      </div>

      {/* ── BODY: LEFT CONFIG PANEL + RIGHT PIPELINE GRID ── */}
      <div style={{ display: 'flex', flex: 1, overflow: 'hidden' }}>
        
        {/* ── PAINEL ESQUERDO: seções recolhíveis ── */}
        <div style={{
          width: openSection ? '460px' : '300px',
          transition: 'width .18s ease',
          borderRight: '1px solid var(--adm-border)',
          background: 'var(--adm-bg-card)',
          overflowY: 'auto',
          padding: '14px 12px',
          display: 'flex',
          flexDirection: 'column',
          gap: '8px',
          flexShrink: 0,
        }}>
          
          <SettingsSection
            title="Negócios do funil"
            icon={<Building2 size={16} />}
            summary={sharedVenueIds.length === 0 ? 'Nenhuma: só o Master vê' : venues.filter(v => sharedVenueIds.includes(v.id)).map(v => v.name).join(', ')}
            open={openSection === 'units'}
            onToggle={() => toggleSection('units')}
          >
            {/* Seletor Manual de Negócios */}
            <div style={{
              background: 'var(--adm-bg-input)',
              border: '1px solid var(--adm-border)',
              borderRadius: '10px',
              padding: '12px',
              display: 'flex',
              flexDirection: 'column',
              gap: '8px',
              marginBottom: '4px',
            }}>
              <span style={{ fontSize: '0.66rem', color: 'var(--adm-text-muted)', lineHeight: '1.3' }}>
                Selecione manualmente quais negócios físicas operam com este funil. Caso nenhum negócio seja selecionada, o funil ficará visível exclusivamente para usuários Master.
              </span>

              {/* Botão Sem Negócio Específica (Apenas Master) */}
              <button
                type="button"
                onClick={() => {
                  setSharedVenueIds([]);
                  setFunnelVenueId('all');
                }}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  padding: '7px 10px',
                  borderRadius: '7px',
                  background: sharedVenueIds.length === 0 ? 'var(--adm-accent-bg, rgba(99, 102, 241, 0.15))' : 'var(--adm-bg-card)',
                  border: `1px solid ${sharedVenueIds.length === 0 ? 'var(--adm-accent, #6366F1)' : 'var(--adm-border)'}`,
                  color: sharedVenueIds.length === 0 ? 'var(--adm-accent, #6366F1)' : 'var(--adm-text-title)',
                  fontSize: '0.72rem',
                  fontWeight: 700,
                  cursor: 'pointer',
                  textAlign: 'left',
                  transition: 'background-color 0.15s ease, border-color 0.15s ease, color 0.15s ease, box-shadow 0.15s ease, opacity 0.15s ease, transform 0.15s ease',
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: '7px' }}>
                  <Building2 size={12} />
                  <span>Sem Negócio Específica (Exclusivo para Master)</span>
                </div>
                {sharedVenueIds.length === 0 && <Check size={12} />}
              </button>

              {/* Lista Selecionável de Negócios Físicas */}
              <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
                {venues.filter(v => v.active !== false).map(v => {
                  const isSelected = sharedVenueIds.includes(v.id);
                  return (
                    <button
                      key={v.id}
                      type="button"
                      onClick={() => {
                        setSharedVenueIds(prev => {
                          let updated: string[];
                          if (prev.includes(v.id)) {
                            updated = prev.filter(id => id !== v.id);
                          } else {
                            updated = [...prev, v.id];
                          }
                          if (updated.length > 0) {
                            setFunnelVenueId(updated[0]);
                          } else {
                            setFunnelVenueId('all');
                          }
                          return updated;
                        });
                      }}
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        padding: '6px 10px',
                        borderRadius: '7px',
                        background: isSelected ? 'var(--adm-accent-bg, rgba(99, 102, 241, 0.15))' : 'var(--adm-bg-card)',
                        border: `1px solid ${isSelected ? 'var(--adm-accent, #6366F1)' : 'var(--adm-border)'}`,
                        color: isSelected ? 'var(--adm-accent, #6366F1)' : 'var(--adm-text-title)',
                        fontSize: '0.72rem',
                        fontWeight: isSelected ? 800 : 500,
                        cursor: 'pointer',
                        textAlign: 'left',
                        transition: 'background-color 0.15s ease, border-color 0.15s ease, color 0.15s ease, box-shadow 0.15s ease, opacity 0.15s ease, transform 0.15s ease',
                      }}
                    >
                      <div style={{ display: 'flex', alignItems: 'center', gap: '7px', minWidth: 0 }}>
                        <Building2 size={12} color={isSelected ? 'var(--adm-accent)' : 'var(--adm-text-muted)'} style={{ flexShrink: 0 }} />
                        <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                          {v.name}
                        </span>
                      </div>
                      {isSelected && <Check size={12} color="var(--adm-accent)" style={{ flexShrink: 0 }} />}
                    </button>
                  );
                })}
              </div>
            </div>
          </SettingsSection>

          <SettingsSection
            title="Equipe do funil"
            icon={<Users size={16} />}
            summary={new Set([...teamMemberIds, ...funnelCloserIds]).size === 0 ? `${isPostSale ? 'Nenhuma pessoa definida' : 'Equipe comercial do negócio'}${funnelAgents.length ? ` · ${funnelAgents.length} agente(s) de IA` : ''}` : `${new Set([...teamMemberIds, ...funnelCloserIds]).size} pessoa(s)${isPostSale ? '' : ` · ${teamMemberIds.length} SDR · ${funnelCloserIds.length} especialista(s)`}${funnelAgents.length ? ` · ${funnelAgents.length} agente(s) de IA` : ''}`}
            open={openSection === 'team'}
            onToggle={() => toggleSection('team')}
          >
            {!isPostSale && (
              <div style={{ background: 'var(--adm-bg-input)', border: '1px solid var(--adm-border)', borderRadius: '10px', padding: '12px', display: 'flex', flexDirection: 'column', gap: '6px' }}>
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px' }}>
                  <span style={{ fontSize: '0.78rem', fontWeight: 700, color: 'var(--adm-text-title)' }}>SDR pode trocar o responsável</span>
                  <Switch size="sm" checked={sdrCanReassign} onChange={(e) => setSdrCanReassign(e.target.checked)} />
                </div>
                <p style={{ fontSize: '0.72rem', color: 'var(--adm-text-muted)', margin: 0, lineHeight: 1.45 }}>
                  Ligado, o SDR troca o SDR e o especialista dos leads deste funil, inclusive de outra pessoa. Não vale enquanto o Avatar de IA está atendendo o lead.
                </p>
              </div>
            )}
            {/* 6. EQUIPE ATUANTE NESTE FUNIL (SDRs & Closers Autorizados) */}
            <div style={{
              display: 'flex',
              flexDirection: 'column',
              gap: '10px',
            }}>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px' }}>
                <div>
                  <div style={{ fontSize: '0.66rem', color: 'var(--adm-text-muted)', marginTop: '2px' }}>
                    {isPostSale
                      ? 'Define quem cuida dos clientes deste funil. Cada subfunil tem a sua própria equipe.'
                      : 'Define quem atua nas vendas deste funil e com qual papel (SDR, Especialista ou ambos). Se vazio, usa a equipe comercial do negócio.'}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => { setIsAddingTeamMember(v => !v); setTeamMemberSearch(''); }}
                  style={{
                    flexShrink: 0,
                    padding: '5px 10px',
                    borderRadius: '7px',
                    border: '1px solid var(--adm-accent)',
                    background: isAddingTeamMember ? 'var(--adm-accent)' : 'var(--adm-accent-bg)',
                    color: isAddingTeamMember ? 'var(--brand-on, #fff)' : 'var(--adm-accent)',
                    fontSize: '0.68rem',
                    fontWeight: 800,
                    cursor: 'pointer',
                  }}
                >
                  {isAddingTeamMember ? 'Concluir' : 'Adicionar colaborador'}
                </button>
              </div>

              {isAddingTeamMember && (
              <input
                type="text"
                placeholder="Buscar colaborador por nome..."
                value={teamMemberSearch}
                onChange={(e) => setTeamMemberSearch(e.target.value)}
                style={{
                  width: '100%',
                  padding: '6px 10px',
                  borderRadius: '7px',
                  background: 'var(--adm-bg-input)',
                  border: '1px solid var(--adm-border)',
                  color: 'var(--adm-text-title)',
                  fontSize: '0.72rem',
                  outline: 'none',
                  boxSizing: 'border-box',
                }}
              />
              )}

              <div style={{ display: 'flex', flexDirection: 'column', gap: '5px' }}>
                {!isAddingTeamMember && teamMemberIds.length === 0 && funnelCloserIds.length === 0 && (
                  <span style={{ fontSize: '0.68rem', color: 'var(--adm-text-muted)' }}>
                    Nenhum colaborador definido. Use "Adicionar colaborador" para escolher {isPostSale ? 'a equipe deste funil' : 'SDRs e especialistas deste funil'}.
                  </span>
                )}
                {funnelCollaborators
                  .filter(c => !(c as any).isDev && (isPostSale || (c.role !== 'financeiro' && c.department !== 'financeiro')))
                  .filter(c => isAddingTeamMember || teamMemberIds.includes(c.id) || funnelCloserIds.includes(c.id))
                  .filter(c => !isAddingTeamMember || !teamMemberSearch.trim() || c.name.toLowerCase().includes(teamMemberSearch.toLowerCase()))
                  .map(c => {
                    const isSdr = teamMemberIds.includes(c.id);
                    const isCloser = funnelCloserIds.includes(c.id);
                    const jobTitle = getCollabRoleTitle(c);
                    return (
                      <div
                        key={c.id}
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'space-between',
                          gap: '8px',
                          padding: '6px 8px',
                          borderRadius: '8px',
                          background: (isSdr || isCloser) ? 'rgba(var(--brand-rgb, 59, 130, 246), 0.08)' : 'var(--adm-bg-input)',
                          border: `1px solid ${(isSdr || isCloser) ? 'rgba(var(--brand-rgb, 59, 130, 246), 0.35)' : 'var(--adm-border)'}`,
                        }}
                      >
                        <div style={{ display: 'flex', alignItems: 'center', gap: '7px', minWidth: 0, flex: 1 }}>
                          <SafeAvatar name={c.name} src={c.avatarUrl} size={22} />
                          <div style={{ minWidth: 0 }}>
                            <div style={{ fontSize: '0.72rem', fontWeight: 700, color: 'var(--adm-text-title)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                              {c.name}
                            </div>
                            {jobTitle && (
                              <div style={{ fontSize: '0.60rem', color: 'var(--adm-text-muted)' }}>
                                {jobTitle}
                              </div>
                            )}
                          </div>
                        </div>

                        <div style={{ display: 'flex', alignItems: 'center', gap: '4px', flexShrink: 0 }}>
                          {isPostSale ? (
                            <Switch size="sm" checked={isSdr} onChange={() => setTeamMemberIds(prev => prev.includes(c.id) ? prev.filter(id => id !== c.id) : [...prev, c.id])} />
                          ) : (<>
                          <button
                            type="button"
                            onClick={() => setTeamMemberIds(prev => prev.includes(c.id) ? prev.filter(id => id !== c.id) : [...prev, c.id])}
                            style={{
                              padding: '3px 7px',
                              borderRadius: '5px',
                              border: `1px solid ${isSdr ? 'var(--brand, #3B82F6)' : 'var(--adm-border)'}`,
                              background: isSdr ? 'var(--brand, #3B82F6)' : 'transparent',
                              color: isSdr ? 'var(--brand-on, #fff)' : 'var(--adm-text-muted)',
                              fontSize: '0.62rem',
                              fontWeight: 800,
                              cursor: 'pointer',
                            }}
                          >
                            SDR
                          </button>
                          <button
                            type="button"
                            onClick={() => setFunnelCloserIds(prev => prev.includes(c.id) ? prev.filter(id => id !== c.id) : [...prev, c.id])}
                            style={{
                              padding: '3px 7px',
                              borderRadius: '5px',
                              border: `1px solid ${isCloser ? '#8B5CF6' : 'var(--adm-border)'}`,
                              background: isCloser ? '#8B5CF6' : 'transparent',
                              color: isCloser ? '#FFFFFF' : 'var(--adm-text-muted)',
                              fontSize: '0.62rem',
                              fontWeight: 800,
                              cursor: 'pointer',
                            }}
                          >
                            Especialista
                          </button>
                          </>)}
                          {(isSdr || isCloser) && (
                            <button type="button" aria-label={`Remover ${c.name} do funil`} title="Remover do funil" onClick={() => removeCollaborator(c.id)}
                              style={{ display: 'inline-flex', background: 'transparent', border: 'none', padding: 3, cursor: 'pointer', color: 'var(--adm-text-muted)' }}>
                              <X size={14} />
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  })}
                {funnelAgents.map(a => (
                  <div key={a.id} style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px', padding: '6px 8px', borderRadius: '8px', background: 'rgba(139, 92, 246, 0.06)', border: '1px solid rgba(139, 92, 246, 0.3)' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '7px', minWidth: 0, flex: 1 }}>
                      <SafeAvatar name={a.name} src={a.avatarUrl} size={22} />
                      <span style={{ fontSize: '0.72rem', fontWeight: 700, color: 'var(--adm-text-title)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{a.name}</span>
                    </div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '4px', flexShrink: 0 }}>
                      <AiAgentTag />
                      <button type="button" aria-label={`Remover ${a.name} do funil`} title="Remover do funil"
                        onClick={() => setPendingDelete({ title: 'Remover avatar do funil', itemName: a.name, confirmText: 'Sim, remover', message: `Remover "${a.name}" deste funil? Os clientes que estão com o avatar aqui voltam para a equipe. Vale na hora, sem precisar salvar.`, run: () => void removeAgent(a.id) })}
                        style={{ display: 'inline-flex', background: 'transparent', border: 'none', padding: 3, cursor: 'pointer', color: 'var(--adm-text-muted)' }}>
                        <X size={14} />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </SettingsSection>

          <SettingsSection
            title="Atendimento por negócio"
            icon={<Sliders size={16} />}
            summary={(() => { const list = venues.filter(v => v.active !== false && (sharedVenueIds.length === 0 || sharedVenueIds.includes(v.id))); const wheel = list.filter(v => venueDistributionConfig[v.id]?.distributionMode === 'round_robin').length; return `${list.length} negócio(s) · ${wheel} em rodízio`; })()}
            open={openSection === 'service'}
            onToggle={() => toggleSection('service')}
          >
              {(() => {
                // Negócios alvo configuráveis (sem depender de leads ou etapa de entrada)
                const targetVenues = sharedVenueIds.length > 0
                  ? venues.filter(v => v.active !== false && sharedVenueIds.includes(v.id))
                  : venues.filter(v => v.active !== false);

                const unlinkedVenues = venues.filter(v => v.active !== false && !targetVenues.some(tv => tv.id === v.id));

                const handleToggleVenueDisabled = async (venueId: string) => {
                  const isCurrentlyDisabled = disabledVenueIds.includes(venueId);
                  if (!isCurrentlyDisabled) {
                    setDisabledVenueIds(prev => [...new Set([...prev, venueId])]);

                    const venueWhatsappIds = (sources || [])
                      .filter(s => s.venueId === venueId)
                      .map(s => s.id);
                    setEnabledWhatsAppSourceIds(prev => prev.filter(id => !venueWhatsappIds.includes(id)));

                    setPriorityWhatsappPerVenue(prev => {
                      const copy = { ...prev };
                      delete copy[venueId];
                      return copy;
                    });

                    const sourcesToUnlink = (sources || []).filter(
                      s => s.venueId === venueId && (s.funnelId === activeFunnel?.id || s.funnelId === activeFunnel?.name)
                    );
                    for (const src of sourcesToUnlink) {
                      updateSource(src.id, { funnelId: '' });
                    }
                  } else {
                    setDisabledVenueIds(prev => prev.filter(id => id !== venueId));
                  }
                };

                if (targetVenues.length === 0) {
                  return (
                    <div style={{
                      background: 'rgba(255, 255, 255, 0.02)',
                      border: '1px dashed var(--adm-border)',
                      borderRadius: '10px',
                      padding: '12px',
                      textAlign: 'center',
                      fontSize: '0.72rem',
                      color: 'var(--adm-text-muted)',
                    }}>
                      Nenhum negócio relacionado a este funil.
                      {unlinkedVenues.length > 0 && (
                        <div style={{ marginTop: '8px' }}>
                          <Select
                            value=""
                            onChange={(e) => {
                              if (e.target.value) setSharedVenueIds(prev => [...prev, e.target.value]);
                            }}
                            style={{
                              padding: '5px 8px',
                              borderRadius: '6px',
                              background: 'var(--adm-bg-card)',
                              border: '1px solid var(--adm-border)',
                              color: 'var(--adm-accent)',
                              fontSize: '0.70rem',
                              fontWeight: 700,
                              cursor: 'pointer',
                            }}
                          >
                            <option value="">+ Relacionar Casa a este Funil...</option>
                            {unlinkedVenues.map(v => (
                              <option key={v.id} value={v.id}>{v.name}</option>
                            ))}
                          </Select>
                        </div>
                      )}
                    </div>
                  );
                }

                return (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
                    {targetVenues.map(venue => {
                      const isDisabled = disabledVenueIds.includes(venue.id);
                      const venueFunnelSources = (sources || []).filter(
                        s => s.venueId === venue.id && (s.funnelId === activeFunnel.id || enabledWhatsAppSourceIds.includes(s.id))
                      );
                      const venueWhatsappSources = (sources || []).filter(
                        s => s.venueId === venue.id && s.type === 'whatsapp_api' && Boolean(activeFunnel?.id) && canSourceServeFunnel(s, activeFunnel!.id)
                      );
                      const venueLeadsCount = (leads || []).filter(
                        l => (l.funnelId === activeFunnel.id || l.funnelId === activeFunnel.name) && l.venueId === venue.id
                      ).length;

                      const venueConfig = venueDistributionConfig[venue.id] || {};
                      const venueDistMode = venueConfig.distributionMode || 'manual';
                      const venueSdrIds = venueConfig.assignedSdrIds || [];

                      return (
                        <div
                          key={venue.id}
                          style={{
                            background: 'var(--adm-bg-input)',
                            border: isDisabled ? '1px dashed rgba(239, 68, 68, 0.4)' : '1px solid var(--adm-border)',
                            borderRadius: '10px',
                            padding: '12px',
                            display: 'flex',
                            flexDirection: 'column',
                            gap: '10px',
                                                        transition: 'background-color 0.2s ease, border-color 0.2s ease, color 0.2s ease, box-shadow 0.2s ease, opacity 0.2s ease, transform 0.2s ease',
                          }}
                        >
                          <button
                            type="button"
                            aria-expanded={openVenueId === venue.id}
                            onClick={() => { setOpenVenueId(openVenueId === venue.id ? null : venue.id); setOpenVenueBlock(null); }}
                            style={{ display: 'flex', alignItems: 'center', gap: '8px', width: '100%', background: 'transparent', border: 'none', padding: 0, cursor: 'pointer', textAlign: 'left' }}
                          >
                            <Building2 size={14} color={isDisabled ? '#EF4444' : 'var(--adm-accent)'} />
                            <span style={{ display: 'flex', flexDirection: 'column', gap: '2px', flex: 1, minWidth: 0 }}>
                              <span style={{ fontSize: '0.80rem', fontWeight: 800, color: 'var(--adm-text-title)' }}>{venue.name}</span>
                              <span style={{ fontSize: '0.66rem', color: 'var(--adm-text-muted)' }}>
                                {isDisabled ? 'Desativada neste funil' : `${venueLeadsCount} ${venueLeadsCount === 1 ? 'lead ativo' : 'leads ativos'} · ${venueDistMode === 'round_robin' ? 'Rodízio' : 'Manual'}`}
                              </span>
                            </span>
                            {!isDisabled && venueWhatsappSources.some(src => !isSourceOnline(src)) && (
                              <span style={{ fontSize: '0.62rem', fontWeight: 800, color: '#EF4444', display: 'inline-flex', alignItems: 'center', gap: '3px' }}>
                                <AlertTriangle size={11} /> WhatsApp offline
                              </span>
                            )}
                            <ChevronDown size={14} style={{ color: 'var(--adm-text-muted)', transform: openVenueId === venue.id ? 'none' : 'rotate(-90deg)' }} />
                          </button>

                          {openVenueId === venue.id && (isDisabled ? (
                            <>
                              <div style={{
                              background: 'rgba(239, 68, 68, 0.08)',
                              borderRadius: '6px',
                              padding: '8px 10px',
                              fontSize: '0.70rem',
                              color: 'var(--adm-text-muted)',
                              lineHeight: '1.4',
                            }}>
                              <strong style={{ color: '#EF4444' }}>Negócio Desativado:</strong> Os colaboradores deste negócio não visualizam este funil no CRM, mesmo que ainda existam leads históricos.
                            </div>
                              <button
                                type="button"
                                onClick={() => handleToggleVenueDisabled(venue.id)}
                                style={{ alignSelf: 'flex-start', padding: '5px 10px', borderRadius: '6px', fontSize: '0.68rem', fontWeight: 800, cursor: 'pointer', background: 'transparent', border: `1px solid ${isDisabled ? '#10B981' : 'rgba(239, 68, 68, 0.4)'}`, color: isDisabled ? '#10B981' : '#EF4444' }}
                              >
                                {isDisabled ? 'Ativar negócio neste funil' : 'Desativar negócio neste funil'}
                              </button>
                            </>
                          ) : (
                            <>
                              <SettingsSection
                                title="Números e origens"
                                summary={`${venueFunnelSources.length} origem(ns) · ${venueWhatsappSources.length} WhatsApp`}
                                open={openVenueBlock === 'numbers'}
                                onToggle={() => setOpenVenueBlock(openVenueBlock === 'numbers' ? null : 'numbers')}
                              >
                              {/* Origens Realmente Vinculadas a este Funil */}
                              <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
                                <span style={{ fontSize: '0.64rem', fontWeight: 700, color: 'var(--adm-text-muted)', textTransform: 'uppercase' }}>
                                  Origens deste Funil nesta Casa ({venueFunnelSources.length})
                                </span>
                                {venueFunnelSources.length > 0 ? (
                                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: '4px' }}>
                                    {venueFunnelSources.map(s => (
                                      <span
                                        key={s.id}
                                        style={{
                                          fontSize: '0.62rem',
                                          fontWeight: 600,
                                          padding: '2px 6px',
                                          borderRadius: '4px',
                                          background: 'var(--adm-bg-card)',
                                          border: '1px solid var(--adm-border)',
                                          color: 'var(--adm-text-title)',
                                          display: 'inline-flex',
                                          alignItems: 'center',
                                          gap: '3px',
                                        }}
                                      >
                                        <span style={{ width: '4px', height: '4px', borderRadius: '50%', background: s.type === 'whatsapp_api' ? '#10B981' : 'var(--brand, #3B82F6)' }} />
                                        <span>{s.name}</span>
                                      </span>
                                    ))}
                                  </div>
                                ) : (
                                  <div style={{ fontSize: '0.66rem', color: 'var(--adm-text-muted)', fontStyle: 'italic' }}>
                                    Nenhuma origem conectada diretamente a este funil neste negócio.
                                  </div>
                                )}

                                {isPostSale && (() => {
                                  const connectedCommercialFunnels = funnels.filter(f => {
                                    if (f.isPostSale || f.category === 'Pós-Venda' || f.category === 'pos_venda') return false;
                                    const hasTrigger = (f.stages || []).some(stg =>
                                      (stg.triggers || []).some((t: any) =>
                                        (t.type === 'create_post_sale_client' || t.type === 'move_to_funnel') && t.targetFunnelId === activeFunnel.id
                                      )
                                    );
                                    if (!hasTrigger) return false;
                                    return f.venueId === venue.id || f.venueId === 'all' || (Array.isArray(f.sharedVenueIds) && f.sharedVenueIds.includes(venue.id));
                                  });

                                  if (connectedCommercialFunnels.length === 0) return null;

                                  return (
                                    <div style={{ display: 'flex', flexDirection: 'column', gap: '3px', marginTop: '6px' }}>
                                      <span style={{ fontSize: '0.62rem', fontWeight: 700, color: '#6366F1', textTransform: 'uppercase' }}>
                                        Funis Comerciais Conectados (Gatilho) ({connectedCommercialFunnels.length})
                                      </span>
                                      <div style={{ display: 'flex', flexWrap: 'wrap', gap: '4px' }}>
                                        {connectedCommercialFunnels.map(cf => (
                                          <span
                                            key={cf.id}
                                            title="Funil comercial com gatilho de ganho direcionado para este pós-venda. Não atua como origem WhatsApp e não força ativação da entrada."
                                            style={{
                                              fontSize: '0.62rem',
                                              fontWeight: 700,
                                              padding: '2px 6px',
                                              borderRadius: '4px',
                                              background: 'rgba(99, 102, 241, 0.1)',
                                              border: '1px solid rgba(99, 102, 241, 0.3)',
                                              color: '#6366F1',
                                              display: 'inline-flex',
                                              alignItems: 'center',
                                              gap: '4px',
                                            }}
                                          >
                                            <GitMerge size={10} color="#6366F1" />
                                            <span>{cf.name} (Gatilho)</span>
                                          </span>
                                        ))}
                                      </div>
                                    </div>
                                  );
                                })()}
                              </div>

                          {/* WhatsApp do Negócio */}
                          <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                              <span style={{ fontSize: '0.64rem', fontWeight: 700, color: 'var(--adm-text-muted)', textTransform: 'uppercase' }}>
                                WhatsApps Vinculados ao Funil
                              </span>
                              <span style={{ fontSize: '0.60rem', color: 'var(--adm-text-muted)' }}>
                                Só liga/desliga o envio. O vínculo é feito em Origens.
                              </span>
                            </div>

                            {venueWhatsappSources.length > 0 ? (
                              <div style={{ display: 'flex', flexDirection: 'column', gap: '5px' }}>
                                {(() => {
                                  return venueWhatsappSources.map(src => {
                                    const isOnline = isSourceOnline(src);
                                    const isOrigin = src.funnelId === activeFunnel?.id; // origem = onde as mensagens entram; as demais so enviam
                                    const isEnabled = true; // listada = atende este funil
                                    const canSend = !sendDisabledSourceIds.includes(src.id);
                                    const rawPhone = src.whatsappInstanceId || (src.configuration && (src.configuration.connectedPhone || src.configuration.targetPhone)) || '';
                                    const phoneDisplay = rawPhone ? formatPhone(rawPhone) : null;

                                    return (
                                      <div
                                        key={src.id}
                                        style={{
                                          background: !isOnline 
                                            ? 'rgba(239, 68, 68, 0.08)' 
                                            : isEnabled
                                              ? 'rgba(var(--brand-rgb, 59, 130, 246), 0.08)'
                                              : 'var(--adm-bg-card)',
                                          border: !isOnline 
                                            ? '1.5px solid rgba(239, 68, 68, 0.4)' 
                                            : isEnabled
                                                ? '1px solid var(--adm-accent)'
                                                : '1px solid var(--adm-border)',
                                          borderRadius: '8px',
                                          padding: '6px 8px',
                                          display: 'flex',
                                          alignItems: 'center',
                                          justifyContent: 'space-between',
                                          gap: '8px',
                                          transition: 'background-color 0.15s ease, border-color 0.15s ease, color 0.15s ease, box-shadow 0.15s ease, opacity 0.15s ease, transform 0.15s ease',
                                        }}
                                      >
                                        <div style={{ display: 'flex', alignItems: 'center', gap: '8px', minWidth: 0, flex: 1 }}>
                                          <SafeAvatar name={src.name || 'WhatsApp'} src={(src as any).avatarUrl || (src.configuration && src.configuration.connectedAvatar)} size={24} />
                                          <div style={{ minWidth: 0 }}>
                                            <div style={{ 
                                              fontSize: '0.70rem', 
                                              fontWeight: 700, 
                                              color: !isOnline ? '#EF4444' : (isEnabled ? 'var(--adm-text-title)' : 'var(--adm-text-muted)'), 
                                              whiteSpace: 'nowrap', 
                                              overflow: 'hidden', 
                                              textOverflow: 'ellipsis' 
                                            }}>
                                              {src.name}
                                            </div>
                                            {phoneDisplay && (
                                              <div style={{ fontSize: '0.62rem', color: !isOnline ? '#EF4444' : 'var(--adm-text-muted)', opacity: !isOnline ? 0.9 : 0.8 }}>
                                                {phoneDisplay}
                                              </div>
                                            )}
                                            <div style={{ fontSize: '0.60rem', color: isOrigin ? '#10B981' : '#D4AF37', fontWeight: 600 }}>
                                              {isOrigin ? 'Origem deste funil (recebe e envia)' : 'Compartilhado (envia neste funil)'}
                                            </div>
                                          </div>
                                        </div>

                                        <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexShrink: 0 }}>
                                          {!isOnline && (
                                            <span style={{ fontSize: '0.55rem', fontWeight: 800, padding: '2px 6px', borderRadius: '4px', background: 'rgba(239, 68, 68, 0.25)', color: '#EF4444', display: 'inline-flex', alignItems: 'center', gap: '3px' }}>
                                              <span style={{ width: '4px', height: '4px', borderRadius: '50%', backgroundColor: '#EF4444' }} /> Offline
                                            </span>
                                          )}
                                          {isEnabled ? (
                                            <label
                                              title="Desmarque para este número não responder clientes neste funil (as mensagens que ele recebe continuam entrando)"
                                              style={{ display: 'inline-flex', alignItems: 'center', gap: '4px', cursor: 'pointer', fontSize: '0.58rem', fontWeight: 700, color: canSend ? '#10B981' : '#F59E0B' }}
                                            >
                                              <Checkbox
                                                size={13}
                                                checked={canSend}
                                                onChange={(e) => setSendDisabledSourceIds(prev => (e.target.checked ? prev.filter(id => id !== src.id) : [...new Set([...prev, src.id])]))}
                                              />
                                              {canSend ? 'Envia mensagens' : 'Só recebe'}
                                            </label>
                                          ) : (
                                            <span style={{ fontSize: '0.55rem', fontWeight: 600, color: 'var(--adm-text-muted)', opacity: 0.6 }}>
                                              Inativo
                                            </span>
                                          )}
                                        </div>
                                      </div>
                                    );
                                  });
                                })()}
                              </div>
                            ) : (
                              <div style={{ fontSize: '0.65rem', color: 'var(--adm-text-muted)' }}>
                                Nenhum WhatsApp atende este funil neste negócio. Em Origens, escolha este funil como origem ou como funil de envio.
                              </div>
                            )}
                          </div>
                              <button
                                type="button"
                                onClick={() => handleToggleVenueDisabled(venue.id)}
                                style={{ alignSelf: 'flex-start', padding: '5px 10px', borderRadius: '6px', fontSize: '0.68rem', fontWeight: 800, cursor: 'pointer', background: 'transparent', border: `1px solid ${isDisabled ? '#10B981' : 'rgba(239, 68, 68, 0.4)'}`, color: isDisabled ? '#10B981' : '#EF4444' }}
                              >
                                {isDisabled ? 'Ativar negócio neste funil' : 'Desativar negócio neste funil'}
                              </button>
                              </SettingsSection>

                              <SettingsSection
                                title={isPostSale ? 'Quem recebe os contatos' : 'Quem recebe os leads'}
                                summary={venueDistMode === 'round_robin' ? `Rodízio com ${(venueConfig.queue ?? venueSdrIds).length} posição(ões)` : isPostSale ? 'Manual: a equipe puxa' : 'Manual: qualquer SDR puxa'}
                                open={openVenueBlock === 'distribution'}
                                onToggle={() => setOpenVenueBlock(openVenueBlock === 'distribution' ? null : 'distribution')}
                              >
                          {/* Distribuição: Manual vs Rodízio */}
                          <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '6px' }}>
                              <button
                                type="button"
                                onClick={() => {
                                  setVenueDistributionConfig(prev => ({
                                    ...prev,
                                    [venue.id]: {
                                      ...(prev[venue.id] || {}),
                                      distributionMode: 'manual',
                                    },
                                  }));
                                }}
                                style={{
                                  padding: '6px 10px',
                                  borderRadius: '6px',
                                  border: venueDistMode === 'manual' ? '1.5px solid var(--adm-accent)' : '1px solid var(--adm-border)',
                                  background: venueDistMode === 'manual' ? 'rgba(var(--brand-rgb, 59, 130, 246), 0.15)' : 'var(--adm-bg-card)',
                                  color: venueDistMode === 'manual' ? 'var(--adm-accent)' : 'var(--adm-text-muted)',
                                  fontSize: '0.72rem',
                                  fontWeight: 700,
                                  cursor: 'pointer',
                                  transition: 'background-color 0.15s ease, border-color 0.15s ease, color 0.15s ease, box-shadow 0.15s ease, opacity 0.15s ease, transform 0.15s ease',
                                }}
                              >
                                Manual
                              </button>

                              <button
                                type="button"
                                onClick={() => {
                                  setVenueDistributionConfig(prev => ({
                                    ...prev,
                                    [venue.id]: {
                                      ...(prev[venue.id] || {}),
                                      distributionMode: 'round_robin',
                                    },
                                  }));
                                }}
                                style={{
                                  padding: '6px 10px',
                                  borderRadius: '6px',
                                  border: venueDistMode === 'round_robin' ? '1.5px solid #10B981' : '1px solid var(--adm-border)',
                                  background: venueDistMode === 'round_robin' ? 'rgba(16, 185, 129, 0.15)' : 'var(--adm-bg-card)',
                                  color: venueDistMode === 'round_robin' ? '#10B981' : 'var(--adm-text-muted)',
                                  fontSize: '0.72rem',
                                  fontWeight: 700,
                                  cursor: 'pointer',
                                  transition: 'background-color 0.15s ease, border-color 0.15s ease, color 0.15s ease, box-shadow 0.15s ease, opacity 0.15s ease, transform 0.15s ease',
                                }}
                              >
                                Rodízio
                              </button>
                            </div>

                            {/* Letras miúdas explicativas */}
                            <div style={{ fontSize: '0.62rem', color: 'var(--adm-text-muted)', lineHeight: 1.35, padding: '2px 2px' }}>
                              {venueDistMode === 'manual' 
                                ? (isPostSale
                                  ? 'No modo manual, os novos contatos entram na Caixa de Entrada e qualquer pessoa da equipe pode assumir.'
                                  : 'No modo manual, os novos leads entram na Caixa de Entrada e qualquer SDR disponível pode puxar para atendimento.')
                                : isPostSale
                                  ? 'No modo rodízio, cada contato novo vai para a próxima pessoa da fila.'
                                  : 'No modo rodízio, cada lead novo vai para a próxima posição da fila, que pode ter colaboradores e Avatares de IA.'}
                            </div>

                            {venueDistMode === 'round_robin' && (() => {
                              const humans = collaborators.filter(c => {
                                if (c.active === false) return false;
                                const inVenue = c.venueId === venue.id || (Array.isArray(c.venueIds) && c.venueIds.includes(venue.id)) || c.venueId === 'all';
                                if (!inVenue) return false;
                                if (isPostSale) return !(c as any).isDev && (teamMemberIds.length === 0 || teamMemberIds.includes(c.id));
                                return isCommercialCollaborator(c as any) || c.role === 'admin' || c.role === 'master';
                              }).map(c => ({ id: c.id, name: c.name, avatarUrl: c.avatarUrl }));
                              const agents = funnelAgents.filter(a => !a.venueId || a.venueId === venue.id);
                              const queue = venueConfig.queue ?? venueSdrIds;
                              const agentOwners = venueConfig.agentOwners ?? {};
                              // SDRs marcadas na Equipe do funil; sem equipe definida, o comercial da unidade
                              const ownerCandidates = humans.filter(h => teamMemberIds.length === 0 || teamMemberIds.includes(h.id));
                              const patch = (changes: { queue?: string[]; assignedSdrIds?: string[]; agentOwners?: Record<string, string> }) =>
                                setVenueDistributionConfig(prev => ({ ...prev, [venue.id]: { ...(prev[venue.id] || {}), ...changes } }));
                              return (
                                <>
                                  <OrderedPeopleList
                                    title="Ordem de distribuição (quem atende)"
                                    help={isPostSale ? 'Cada contato novo vai para a próxima pessoa, que fica responsável.' : 'Cada lead novo vai para a próxima posição. Colaborador atende e já fica responsável.'}
                                    ids={queue}
                                    humans={humans}
                                    agents={agents}
                                    emptyText="Ninguém na fila. Clique em Adicionar."
                                    agentOwners={agentOwners}
                                    ownerCandidates={ownerCandidates}
                                    onOwnerChange={(agentId, ownerId) => patch({ agentOwners: { ...agentOwners, [agentId]: ownerId } })}
                                    onChange={next => patch({ queue: next, assignedSdrIds: next.filter(id => !funnelAgents.some(a => a.id === id)) })}
                                  />
                                  {queue.some(id => funnelAgents.some(a => a.id === id) && !agentOwners[id]) && (
                                    <span style={{ fontSize: '0.68rem', color: '#F59E0B', fontWeight: 700 }}>O avatar nunca entra na fila sem SDR: clique na bolinha com + ao lado dele e escolha o SDR. Sem isso o funil não salva.</span>
                                  )}
                                  <DistributionPreview queue={queue} ownerIds={[]} agentOwners={agentOwners} humans={humans} agents={agents} />
                                </>
                              );
                            })()}
                          </div>
                              </SettingsSection>

                              {scopedMasterId && activeFunnel?.id && (
                                <SettingsSection
                                  title="Números dos atendentes e relatório"
                                  summary="Número de cada um, leads movidos e comparativo"
                                  badge={<span style={{ fontSize: '0.6rem', fontWeight: 800, color: '#10B981' }}>salva na hora</span>}
                                  open={openVenueBlock === 'agents'}
                                  onToggle={() => setOpenVenueBlock(openVenueBlock === 'agents' ? null : 'agents')}
                                >
                                  <FunnelAttendancePanel
                                    masterId={scopedMasterId}
                                    funnelId={activeFunnel.id}
                                    venueId={venue.id}
                                    sources={venueWhatsappSources}
                                    peopleIds={[...new Set(venueDistMode === 'round_robin' ? venueConfig.queue ?? venueSdrIds : [...teamMemberIds, ...funnelCloserIds])]}
                                  />
                                </SettingsSection>
                              )}
                            </>
                          ))}
                    </div>
                      );
                    })}

                    {unlinkedVenues.length > 0 && (
                      <div style={{ marginTop: '4px' }}>
                        <Select
                          value=""
                          onChange={(e) => {
                            if (e.target.value) setSharedVenueIds(prev => [...prev, e.target.value]);
                          }}
                          style={{
                            width: '100%',
                            padding: '7px 10px',
                            borderRadius: '8px',
                            background: 'transparent',
                            border: '1px dashed var(--adm-border)',
                            color: 'var(--adm-accent)',
                            fontSize: '0.70rem',
                            fontWeight: 700,
                            cursor: 'pointer',
                          }}
                        >
                          <option value="" style={{ background: 'var(--adm-bg-card)', color: 'var(--adm-text-title)' }}>
                            + Relacionar outro negócio a este funil...
                          </option>
                          {unlinkedVenues.map(v => (
                            <option key={v.id} value={v.id} style={{ background: 'var(--adm-bg-card)', color: 'var(--adm-text-title)' }}>
                              {v.name}
                            </option>
                          ))}
                        </Select>
                      </div>
                    )}
                  </div>
                );
              })()}
          </SettingsSection>

          {/* Subfunil de etapa: o avatar e as regras vêm do funil principal (travado no banco) */}
          {!isPostSale && activeFunnel?.parentFunnelId && activeFunnel.parentStageId && (
            <SettingsSection
              title="Avatar de IA"
              icon={<Sparkles size={16} />}
              summary={`Herdado do ${funnels.find(f => f.id === activeFunnel.parentFunnelId)?.name || 'funil principal'}`}
              open={openSection === 'agent'}
              onToggle={() => toggleSection('agent')}
            >
              <p style={{ fontSize: '0.74rem', color: 'var(--adm-text-muted)', margin: 0, lineHeight: 1.5 }}>
                {funnelAgents.length ? `${funnelAgents.map(a => a.name).join(', ')}. ` : ''}Este subfunil usa os mesmos avatares, regras e equipe do funil principal. Para mudar, ajuste o funil principal.
              </p>
            </SettingsSection>
          )}

          {/* Agente de IA do funil: ativacao automatica e prioridade na fila */}
          {!isPostSale && !(activeFunnel?.parentFunnelId && activeFunnel.parentStageId) && (
            <SettingsSection
              title="Avatar de IA"
              icon={<Sparkles size={16} />}
              summary={funnelAgents.length === 0 ? 'Nenhum agente vinculado' : `${funnelAgents.map(a => a.name).join(', ')} · ${agentAutoActivate ? 'ativo em todo lead novo' : 'ativação manual'}`}
              open={openSection === 'agent'}
              onToggle={() => toggleSection('agent')}
            >
              <div style={{ background: 'var(--adm-bg-input)', border: '1px solid var(--adm-border)', borderRadius: '10px', padding: '12px', display: 'flex', flexDirection: 'column', gap: '8px' }}>
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px' }}>
                  <span style={{ fontSize: '0.78rem', fontWeight: 700, color: 'var(--adm-text-title)' }}>Ativar o avatar em todo lead novo</span>
                  <Switch size="sm" checked={agentAutoActivate} onChange={(e) => setAgentAutoActivate(e.target.checked)} disabled={funnelAgents.length === 0} />
                </div>
                <p style={{ fontSize: '0.72rem', color: 'var(--adm-text-muted)', margin: 0, lineHeight: 1.45 }}>
                  {funnelAgents.length === 0
                    ? 'Vincule um avatar a este funil em Avatares de IA para usar esta opção.'
                    : agentAutoActivate
                      ? 'Todo lead que entrar neste funil já vem com o avatar de prontidão. Ativo não significa que ele inicia a conversa: isso depende da configuração do avatar. Ele fica pronto para assumir quando o cliente responder ou quando uma pessoa pedir.'
                      : 'O avatar não entra sozinho nos leads novos. Uma pessoa precisa ativá-lo lead a lead (botão Ativar na conversa ou no card).'}
                </p>
              </div>
              {funnelAgents.length > 0 && (
                <AgentRulesPanel
                  rules={agentRules}
                  onChange={setAgentRules}
                  dirty={JSON.stringify(agentRules) !== JSON.stringify(activeFunnel?.agentRules || {})}
                  publishing={publishingRules}
                  onPublish={() => void publishAgentRules()}
                  stages={stages}
                  agents={funnelAgents.map(a => ({ id: a.id, name: a.name }))}
                  people={funnelCollaborators.filter(c => c.active !== false && !(c as any).isAgent && !isUserDirector(c) && sectorAccess(c, 'comercial') === 'act').map(c => ({ id: c.id, name: c.name })).sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'))}
                />
              )}
              <div style={{ background: 'var(--adm-bg-input)', border: '1px dashed var(--adm-border)', borderRadius: '10px', padding: '12px', display: 'flex', flexDirection: 'column', gap: '6px' }}>
                <span style={{ fontSize: '0.76rem', fontWeight: 800, color: 'var(--adm-text-title)' }}>Avatar na fila do rodízio</span>
                <p style={{ fontSize: '0.72rem', color: 'var(--adm-text-muted)', margin: 0, lineHeight: 1.45 }}>
                  Em "Atendimento por negócio", se o avatar entrar na fila de quem recebe os leads, ele passa a ser a prioridade de atendimento naquele lead. O avatar nunca entra na fila sem o SDR dele (bolinha com + ao lado do avatar). O SDR responsável por ele aparece como secundário: o lead continua em Meus leads, marcado com "agente é a prioridade", e a pessoa pode assumir pelo botão Assumir (fica registrado no histórico). Esta regra vale mesmo com a ativação automática desligada.
                </p>
              </div>
            </SettingsSection>
          )}

          {isPostSale && (
            <SettingsSection
              title="Avatar de IA"
              icon={<Sparkles size={16} />}
              summary={funnelAgents.length === 0 ? 'Nenhum avatar vinculado' : `${funnelAgents.map(a => a.name).join(', ')} · ${agentRules.client_scope === 'all' || agentRules.client_scope === 'stages' ? 'todos os clientes' : agentRules.client_scope === 'new' ? 'clientes novos' : 'só ativação manual'}`}
              open={openSection === 'agent'}
              onToggle={() => toggleSection('agent')}
            >
              {funnelAgents.length === 0 ? (
                <p style={{ fontSize: '0.72rem', color: 'var(--adm-text-muted)', margin: 0, lineHeight: 1.45 }}>Nenhum avatar atende este funil. Vincule um avatar de pós-venda em Avatares de IA para configurar aqui.</p>
              ) : (
                <PostSaleAgentRulesPanel
                  rules={agentRules}
                  onChange={setAgentRules}
                  dirty={JSON.stringify(agentRules) !== JSON.stringify(activeFunnel?.agentRules || {})}
                  publishing={publishingRules}
                  onPublish={() => void publishAgentRules()}
                  stages={stages}
                  agents={funnelAgents.map(a => ({ id: a.id, name: a.name }))}
                  people={funnelCollaborators.filter(c => c.active !== false && !(c as any).isAgent && !(c as any).isDev).map(c => ({ id: c.id, name: c.name })).sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'))}
                />
              )}
            </SettingsSection>
          )}

          <SettingsSection
            title="Entrada, ganho e duplicados"
            icon={<GitMerge size={16} />}
            summary={`Entrada ${isEntryStageActive ? 'ligada' : 'desligada'} · Ganho ${isWonStageEnabled ? 'ligado' : 'desligado'} · Duplicados ${detectDuplicates ? 'ligado' : 'desligado'}`}
            open={openSection === 'entry'}
            onToggle={() => toggleSection('entry')}
          >
            {isPostSale && activeFunnel && (() => {
              const children = funnels.filter(f => f.parentFunnelId === activeFunnel.id);
              const parentOptions = funnels.filter(f => f.id !== activeFunnel.id && f.isPostSale && !f.parentFunnelId && !f.isHidden && f.venueId === activeFunnel.venueId);
              return (
                <div style={{ background: 'var(--adm-bg-input)', border: '1px solid var(--adm-border)', borderRadius: '10px', padding: '12px', display: 'flex', flexDirection: 'column', gap: '8px' }}>
                  <span style={{ fontSize: '0.78rem', fontWeight: 700, color: 'var(--adm-text-title)' }}>Subfunil do pós-venda</span>
                  <p style={{ fontSize: '0.72rem', color: 'var(--adm-text-muted)', margin: 0, lineHeight: 1.45 }}>
                    {children.length > 0
                      ? `Este é o funil principal. Subfunis: ${children.map(c => c.name).join(', ')}. O contrato só finaliza aqui quando estiver finalizado em todos.`
                      : 'O subfunil recebe os mesmos contratos do funil principal, cada um com as próprias etapas, equipe e conversas.'}
                  </p>
                  {children.length === 0 && (
                    <Select value={activeFunnel.parentFunnelId || ''} onChange={(e) => void updateFunnel(activeFunnel.id, { parentFunnelId: e.target.value, parentStageId: '' })}>
                      <option value="">Não é subfunil</option>
                      {parentOptions.map(f => <option key={f.id} value={f.id}>Subfunil de {f.name}</option>)}
                    </Select>
                  )}
                  {activeFunnel.parentFunnelId && (
                    <SubFunnelLinks funnel={activeFunnel} parentName={funnels.find(f => f.id === activeFunnel.parentFunnelId)?.name || 'funil principal'}
                      onChange={(config) => void updateFunnel(activeFunnel.id, { duplicateRuleConfig: config })} />
                  )}
                </div>
              );
            })()}
            {!isPostSale && activeFunnel && (() => {
              const children = funnels.filter(f => f.parentFunnelId === activeFunnel.id);
              const parentOptions = funnels.filter(f => f.id !== activeFunnel.id && !f.isPostSale && !f.parentFunnelId && f.venueId === activeFunnel.venueId);
              const parentId = subParentDraft?.funnelId === activeFunnel.id ? subParentDraft.parentId : (activeFunnel.parentFunnelId || '');
              const parent = funnels.find(f => f.id === parentId);
              return (
                <div style={{ background: 'var(--adm-bg-input)', border: '1px solid var(--adm-border)', borderRadius: '10px', padding: '12px', display: 'flex', flexDirection: 'column', gap: '8px' }}>
                  <span style={{ fontSize: '0.78rem', fontWeight: 700, color: 'var(--adm-text-title)' }}>Subfunil</span>
                  {children.length > 0 ? (
                    <p style={{ fontSize: '0.72rem', color: 'var(--adm-text-muted)', margin: 0 }}>Este funil tem os subfunis: {children.map(c => c.name).join(', ')}.</p>
                  ) : (
                    <>
                      <p style={{ fontSize: '0.72rem', color: 'var(--adm-text-muted)', margin: 0, lineHeight: 1.45 }}>
                        Este funil passa a viver dentro de uma etapa de outro. Os leads dele aparecem nessa etapa do funil principal.
                      </p>
                      <Select
                        value={parentId}
                        onChange={(e) => {
                          const next = e.target.value;
                          setSubParentDraft({ funnelId: activeFunnel.id, parentId: next });
                          if (!next && activeFunnel.parentFunnelId) void updateFunnel(activeFunnel.id, { parentFunnelId: '', parentStageId: '' });
                        }}
                      >
                        <option value="">Não é subfunil</option>
                        {parentOptions.map(f => <option key={f.id} value={f.id}>{f.name}</option>)}
                      </Select>
                      {parent && (
                        <Select
                          value={parentId === activeFunnel.parentFunnelId ? (activeFunnel.parentStageId || '') : ''}
                          onChange={(e) => { if (e.target.value) void updateFunnel(activeFunnel.id, { parentFunnelId: parent.id, parentStageId: e.target.value }); }}
                        >
                          <option value="">Escolha a etapa do {parent.name}</option>
                          {(parent.stages || []).filter(s => !s.isWon && !s.isLoss && s.id !== 'new_lead').map(s => <option key={s.id} value={s.id}>{s.name}</option>)}
                        </Select>
                      )}
                      {activeFunnel.parentFunnelId && parent?.id === activeFunnel.parentFunnelId && (
                        <SubFunnelLinks funnel={activeFunnel} parentName={parent.name}
                          onChange={(config) => void updateFunnel(activeFunnel.id, { duplicateRuleConfig: config })} />
                      )}
                      {activeFunnel.parentFunnelId && activeFunnel.parentStageId && parent?.id === activeFunnel.parentFunnelId && (
                        <SubFunnelFollowUp
                          funnel={activeFunnel}
                          agents={funnelAgents}
                          numbers={sources.filter(s => s.type === 'whatsapp_api' && (s.funnelId === activeFunnel.id || s.funnelId === parent.id))}
                          onChange={(rules) => void updateFunnel(activeFunnel.id, { subfunnelRules: rules })}
                        />
                      )}
                      {activeFunnel.parentFunnelId && parent?.id === activeFunnel.parentFunnelId && (() => {
                        const linked = activeFunnel.duplicateRuleConfig?._parentSourceIds || [];
                        const numbers = sources.filter(s => s.type === 'whatsapp_api' && s.funnelId === parent.id);
                        return (
                          <div style={{ display: 'flex', flexDirection: 'column', gap: 6, borderTop: '1px solid var(--adm-border)', paddingTop: 8 }}>
                            <span style={{ fontSize: '0.74rem', fontWeight: 700, color: 'var(--adm-text-title)' }}>Números do {parent.name} neste subfunil</span>
                            <p style={{ fontSize: '0.7rem', color: 'var(--adm-text-muted)', margin: 0, lineHeight: 1.45 }}>
                              Já vêm ligados quando o subfunil é criado. Desmarque para este subfunil não enviar por esse número.
                            </p>
                            {numbers.length === 0 && <span style={{ fontSize: '0.7rem', color: 'var(--adm-text-muted)' }}>O funil principal não tem número de WhatsApp.</span>}
                            {numbers.map(n => (
                              <div key={n.id} style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, fontSize: '0.76rem', color: 'var(--adm-text-title)' }}>
                                <span>{n.name}</span>
                                <Switch size="sm" checked={linked.includes(n.id)} onChange={(e) => void updateFunnel(activeFunnel.id, {
                                  duplicateRuleConfig: { ...(activeFunnel.duplicateRuleConfig as any), _parentSourceIds: e.target.checked ? [...linked, n.id] : linked.filter(x => x !== n.id) },
                                })} />
                              </div>
                            ))}
                          </div>
                        );
                      })()}
                    </>
                  )}
                </div>
              );
            })()}
            {/* Etapa de leads / clientes de entrada Toggle */}
            <div style={{ background: 'var(--adm-bg-input)', border: '1px solid var(--adm-border)', borderRadius: '10px', padding: '12px', display: 'flex', flexDirection: 'column', gap: '6px' }}>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px' }}>
                <span style={{ fontSize: '0.78rem', fontWeight: 700, color: 'var(--adm-text-title)' }}>
                  {isPostSale ? 'Etapa de Entrada do Cliente' : 'Etapa de leads de entrada'}
                </span>
                <Switch size="sm" checked={isEntryStageActive} onChange={(e) => handleToggleEntryStage(e.target.checked)} />
              </div>
              <p style={{ fontSize: '0.72rem', color: 'var(--adm-text-muted)', margin: 0, lineHeight: 1.4 }}>
                {isPostSale 
                  ? 'No Pós-Venda, o funil inicia com a Caixa de Entrada desativada por padrão. Ao vincular uma origem de WhatsApp, ela é ativada automaticamente. Se desativada, mensagens de números desconhecidos são ignoradas para proteção do pós-venda.'
                  : 'A Caixa de Entrada deixa o fluxo mais organizado. Ao desativá-la, novos leads entrarão diretamente na 1ª etapa disponível deste funil comercial.'}
              </p>
              {leadsInEntryStage.length > 0 && !isEntryStageActive && (
                <div style={{ fontSize: '0.68rem', color: '#EAB308', fontWeight: 700, marginTop: '2px', display: 'flex', alignItems: 'center', gap: '4px' }}>
                  <AlertTriangle size={12} /> {leadsInEntryStage.length} {isPostSale ? 'clientes' : 'leads'} aguardando migração
                </div>
              )}
            </div>

            {/* Habilitar Etapa de Ganho no Funil */}
            <div style={{ background: 'var(--adm-bg-input)', border: '1px solid var(--adm-border)', borderRadius: '10px', padding: '12px', display: 'flex', flexDirection: 'column', gap: '6px' }}>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px' }}>
                <span style={{ fontSize: '0.78rem', fontWeight: 700, color: 'var(--adm-text-title)' }}>Habilitar Etapa de Ganho</span>
                <Switch size="sm" checked={isWonStageEnabled} onChange={(e) => setIsWonStageEnabled(e.target.checked)} />
              </div>
              <p style={{ fontSize: '0.7rem', color: 'var(--adm-text-muted)', margin: 0, lineHeight: 1.35 }}>
                {isWonStageEnabled 
                  ? 'Este funil permite conclusão de vendas (etapa Ganho ativa).' 
                  : 'Funil de Passagem / Qualificação: leads são apenas qualificados e transferidos ou dados como perda.'}
              </p>
            </div>

            {/* Controle duplicado */}
            <div style={{ background: 'var(--adm-bg-input)', border: '1px solid var(--adm-border)', borderRadius: '10px', padding: '12px', display: 'flex', flexDirection: 'column', gap: '6px' }}>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px' }}>
                <span style={{ fontSize: '0.78rem', fontWeight: 700, color: 'var(--adm-text-title)' }}>Controle duplicado</span>
                <Switch size="sm" checked={detectDuplicates} onChange={(e) => setDetectDuplicates(e.target.checked)} />
              </div>
              <p style={{ fontSize: '0.7rem', color: 'var(--adm-text-muted)', margin: 0, lineHeight: 1.35 }}>
                Identifica automaticamente leads com mesmo telefone ou e-mail.
              </p>
              <button 
                type="button" 
                onClick={() => setIsDuplicateRulesModalOpen(true)} 
                style={{ background: 'transparent', border: 'none', color: 'var(--adm-accent, var(--brand, #3B82F6))', fontSize: '0.74rem', fontWeight: 700, cursor: 'pointer', textAlign: 'left', padding: '2px 0 0 0', display: 'flex', alignItems: 'center', gap: '4px' }}
              >
                <span>Configurar regras</span>
                <ChevronDown size={12} style={{ transform: 'rotate(-90deg)' }} />
              </button>
            </div>
          </SettingsSection>

          <SettingsSection
            title="Campos e qualificação"
            icon={<Tag size={16} />}
            summary={`${customFields.length + predefinedTags.length} campo(s) e tag(s)${isPostSale ? '' : ` · ${displayedQualificationQuestions.length} pergunta(s) ICP`}`}
            open={openSection === 'fields'}
            onToggle={() => toggleSection('fields')}
          >
            {/* Qualificação / ICP */}
            {!isPostSale && (
              <div style={{ background: 'var(--adm-bg-input)', border: '1px solid var(--adm-border)', borderRadius: '10px', padding: '12px', display: 'flex', flexDirection: 'column', gap: '8px' }}>
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                  <span style={{ fontSize: '0.78rem', fontWeight: 700, color: 'var(--adm-text-title)' }}>
                    Perfil ICP por Negócio
                  </span>
                  <span style={{
                    fontSize: '0.62rem',
                    fontWeight: 800,
                    padding: '2px 6px',
                    borderRadius: '6px',
                    background: displayedQualificationQuestions.length > 0 ? 'rgba(16, 185, 129, 0.15)' : 'rgba(239, 68, 68, 0.15)',
                    color: displayedQualificationQuestions.length > 0 ? '#10B981' : '#EF4444',
                  }}>
                    {displayedQualificationQuestions.length > 0 ? `${displayedQualificationQuestions.length} Perguntas` : 'Desativado'}
                  </span>
                </div>
                
                <p style={{ fontSize: '0.7rem', color: 'var(--adm-text-muted)', margin: 0, lineHeight: 1.35 }}>
                  Perguntas de qualificação e cálculo de pontuação ICP específicas por casa de festas.
                </p>

                <button 
                  type="button" 
                  onClick={() => setIsQualificationModalOpen(true)} 
                  style={{ 
                    background: 'var(--adm-accent-bg, rgba(var(--brand-rgb, 59, 130, 246), 0.1))', 
                    border: '1px solid var(--adm-accent, var(--brand, #3B82F6))', 
                    color: 'var(--adm-accent, var(--brand, #3B82F6))', 
                    fontSize: '0.74rem', 
                    fontWeight: 700, 
                    cursor: 'pointer', 
                    padding: '7px 10px', 
                    borderRadius: '8px',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    gap: '6px',
                    marginTop: '2px',
                    transition: 'background-color 0.15s ease, border-color 0.15s ease, color 0.15s ease, box-shadow 0.15s ease, opacity 0.15s ease, transform 0.15s ease'
                  }}
                >
                  <Sliders size={13} />
                  <span>Configurar ICP do Funil</span>
                </button>
              </div>
            )}

            {/* Custom Data, Fields & Tags */}
            <div style={{ background: 'var(--adm-bg-input)', border: '1px solid var(--adm-border)', borderRadius: '10px', padding: '12px', display: 'flex', flexDirection: 'column', gap: '8px' }}>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                <span style={{ fontSize: '0.78rem', fontWeight: 700, color: 'var(--adm-text-title)' }}>
                  Campos & Tags
                </span>
                <span style={{
                  fontSize: '0.62rem',
                  fontWeight: 800,
                  padding: '2px 6px',
                  borderRadius: '6px',
                  background: 'rgba(212, 175, 55, 0.15)',
                  color: '#D4AF37',
                }}>
                  {customFields.length + predefinedTags.length} Itens{hiddenFieldKeys.length > 0 ? ` • ${hiddenFieldKeys.length} ocultado(s)` : ''}
                </span>
              </div>
              
              <p style={{ fontSize: '0.7rem', color: 'var(--adm-text-muted)', margin: 0, lineHeight: 1.35 }}>
                Configure tags recomendadas e campos personalizados para este funil.
              </p>

              <button 
                type="button" 
                onClick={() => {
                  setCustomDataModalView('hub');
                  setIsCustomDataModalOpen(true);
                }} 
                style={{ 
                  background: 'var(--adm-bg-card)', 
                  border: '1px solid var(--adm-border)', 
                  color: 'var(--adm-text-title)', 
                  fontSize: '0.74rem', 
                  fontWeight: 700, 
                  cursor: 'pointer', 
                  padding: '7px 10px', 
                  borderRadius: '8px',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: '6px',
                  marginTop: '2px',
                  transition: 'background-color 0.15s ease, border-color 0.15s ease, color 0.15s ease, box-shadow 0.15s ease, opacity 0.15s ease, transform 0.15s ease'
                }}
              >
                <Tag size={13} color="var(--adm-accent)" />
                <span>Gerenciar Campos & Tags</span>
              </button>
            </div>

            {activeFunnel && (
              <div style={{ background: 'var(--adm-bg-input)', border: '1px solid var(--adm-border)', borderRadius: '10px', padding: '12px', display: 'flex', flexDirection: 'column', gap: '8px' }}>
                <span style={{ fontSize: '0.78rem', fontWeight: 700, color: 'var(--adm-text-title)' }}>{isPostSale ? 'Ficha do cliente' : 'Ficha do lead'}</span>
                <p style={{ fontSize: '0.7rem', color: 'var(--adm-text-muted)', margin: 0, lineHeight: 1.35 }}>
                  {isPostSale
                    ? (activeFunnel.parentFunnelId ? 'Campos adicionais deste subfunil, somados aos do funil principal. Cada campo pode vir do contrato ou ser preenchido à mão.' : 'Campos do contrato, iguais em todos os subfunis. Cada campo pode vir do contrato ou ser preenchido à mão.')
                    : 'Organize os campos por tema, mude a ordem, esconda o que não usa e copie para outros funis.'}
                </p>
                <button type="button" onClick={() => setIsSheetEditorOpen(true)}
                  style={{ background: 'var(--adm-bg-card)', border: '1px solid var(--adm-border)', color: 'var(--adm-text-title)', fontSize: '0.74rem', fontWeight: 700, cursor: 'pointer', padding: '7px 10px', borderRadius: '8px', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '6px' }}>
                  <Sliders size={13} color="var(--adm-accent)" />
                  <span>Editar ficha</span>
                </button>
              </div>
            )}
            {isSheetEditorOpen && activeFunnel && <SheetLayoutEditor funnelId={activeFunnel.id} onClose={() => setIsSheetEditorOpen(false)} />}
          </SettingsSection>

        </div>

        <div style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', background: 'var(--adm-bg-app)' }}>
        <div 
          ref={pipelineScrollRef}
          onMouseDown={handleMouseDown}
          onMouseMove={handleMouseMove}
          onMouseUp={handleMouseUpOrLeave}
          onMouseLeave={handleMouseUpOrLeave}
          style={{
            flex: 1,
            overflowX: 'auto',
            overflowY: 'auto',
            display: 'flex',
            flexDirection: 'column',
            background: 'var(--adm-bg-app)',
            cursor: isDragging ? 'grabbing' : 'default',
            userSelect: isDragging ? 'none' : 'auto',
          }}
        >
          <div style={{ display: 'flex', minWidth: `${(displayedStages.length + (insertingStageAtIndex !== null ? 1 : 0)) * 280 + 120}px`, minHeight: '100%' }}>
            {displayedStages.map((stage, index) => {
              const isWon = stage.isWon;
              const isLoss = stage.isLoss;
              const isFixed = stage.isFixed || isWon || isLoss;

              return (
                <React.Fragment key={stage.id}>
                  {/* Column Box */}
                  <div style={{
                    width: '270px',
                    borderRight: '1px solid var(--adm-border)',
                    display: 'flex',
                    flexDirection: 'column',
                    background: 'var(--adm-bg-app)',
                    flexShrink: 0,
                    position: 'relative',
                  }}>
                    {/* Stage Header (Uniform Fixed Height & Single Line No-Wrap) */}
                    <div style={{
                      height: '84px',
                      padding: '8px 12px',
                      background: 'var(--adm-bg-card)',
                      borderBottom: '1px solid var(--adm-border)',
                      borderTop: `4px solid ${stage.color || 'var(--brand, #3B82F6)'}`,
                      display: 'flex',
                      flexDirection: 'column',
                      justifyContent: 'space-between',
                      boxSizing: 'border-box',
                      position: 'relative',
                      overflow: 'visible',
                    }}>
                      {/* Top Row: Icon Button + Stage Name Input + Meeting Toggle + Delete */}
                      <div style={{ display: 'flex', alignItems: 'center', gap: '6px', width: '100%', minWidth: 0 }}>
                        {(() => {
                          const isEntry = stage.id === 'new_lead' || stage.id === 'entry' || (!isPostSale && stage.id === 'onboarding') || stage.name.toLowerCase().includes('entrada');

                          return (
                            <>
                              {/* Icon Picker Trigger */}
                              <div style={{ position: 'relative', flexShrink: 0 }}>
                                <button
                                  type="button"
                                  onClick={() => setActiveIconPickerStageId(activeIconPickerStageId === stage.id ? null : stage.id)}
                                  title="Alterar ícone da etapa"
                                  style={{
                                    width: '24px',
                                    height: '24px',
                                    borderRadius: '6px',
                                    background: 'var(--adm-bg-input)',
                                    border: '1px solid var(--adm-border)',
                                    display: 'flex',
                                    alignItems: 'center',
                                    justifyContent: 'center',
                                    color: stage.color || 'var(--adm-accent)',
                                    cursor: 'pointer',
                                    opacity: 1,
                                    padding: 0,
                                    transition: 'background-color 0.15s ease, border-color 0.15s ease, color 0.15s ease, box-shadow 0.15s ease, opacity 0.15s ease, transform 0.15s ease',
                                  }}
                                >
                                  {renderStageIcon(stage.icon || (isEntry ? 'inbox' : stage.isWon ? 'dollar' : stage.isLoss ? 'x-circle' : 'layers'), 13, stage.color || 'var(--adm-accent)')}
                                </button>

                                {/* Popover Icon Picker */}
                                {activeIconPickerStageId === stage.id && (
                                  <FunnelIconPicker
                                    selectedIcon={stage.icon}
                                    onSelectIcon={(iconId) => {
                                      setStages(prev => prev.map(s => s.id === stage.id ? { ...s, icon: iconId } : s));
                                      setActiveIconPickerStageId(null);
                                    }}
                                    onClose={() => setActiveIconPickerStageId(null)}
                                    accentColor={stage.color || 'var(--adm-accent, #3B82F6)'}
                                    title={`Ícone da Etapa: ${stage.name}`}
                                  />
                                )}
                              </div>

                              {/* Stage Name Input (No Wrap, Ellipsis) */}
                              <input
                                type="text"
                                value={stage.name}
                                onChange={(e) => {
                                  const newName = e.target.value.toUpperCase();
                                  setStages(prev => prev.map(s => s.id === stage.id ? { ...s, name: newName } : s));
                                }}
                                title={stage.name}
                                style={{
                                  background: 'transparent',
                                  border: 'none',
                                  color: 'var(--adm-text-title)',
                                  fontSize: '0.78rem',
                                  fontWeight: 800,
                                  textTransform: 'uppercase',
                                  letterSpacing: '0.4px',
                                  outline: 'none',
                                  flex: 1,
                                  minWidth: 0,
                                  whiteSpace: 'nowrap',
                                  overflow: 'hidden',
                                  textOverflow: 'ellipsis',
                                  cursor: 'text',
                                  opacity: 1,
                                }}
                              />
                            </>
                          );
                        })()}

                        {/* Delete Stage Button (only for custom stages) */}
                        {!isFixed && (
                          <button
                            type="button"
                            onClick={() => handleDeleteStage(stage.id)}
                            style={{
                              background: 'transparent',
                              border: 'none',
                              color: 'var(--adm-text-muted)',
                              cursor: 'pointer',
                              padding: '2px',
                              display: 'flex',
                              alignItems: 'center',
                              flexShrink: 0,
                            }}
                            title="Excluir etapa"
                          >
                            <Trash2 size={13} />
                          </button>
                        )}
                      </div>

                      {/* Bottom Row: Colors */}
                      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '4px' }}>
                        <button
                          type="button"
                          onClick={(e) => setColorAnchor(colorAnchor?.id === stage.id ? null : { id: stage.id, el: e.currentTarget })}
                          style={{ display: 'flex', alignItems: 'center', gap: '5px', background: 'transparent', border: 'none', padding: 0, cursor: 'pointer', fontSize: '0.66rem', color: 'var(--adm-text-muted)' }}
                        >
                          <span style={{ width: '12px', height: '12px', borderRadius: '50%', background: stage.color || 'var(--brand, #3B82F6)' }} />
                          Cor
                        </button>
                        {colorAnchor?.id === stage.id && (
                          <PopoverPanel anchorRef={{ current: colorAnchor.el }} open onClose={() => setColorAnchor(null)} width={180}>
                            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px', padding: '10px' }}>
                              {STAGE_COLORS.map(c => (
                                <button
                                  key={c}
                                  type="button"
                                  aria-label={`Cor ${c}`}
                                  onClick={() => { setStages(prev => prev.map(s => s.id === stage.id ? { ...s, color: c } : s)); setColorAnchor(null); }}
                                  style={{ width: '20px', height: '20px', borderRadius: '50%', background: c, cursor: 'pointer', padding: 0, border: stage.color === c ? '2px solid var(--adm-text-title)' : 'none' }}
                                />
                              ))}
                            </div>
                          </PopoverPanel>
                        )}

                        {/* Reorder Buttons (Mover para esquerda / direita apenas etapas intermediárias customizáveis) */}
                        {!isFixed && !stage.isWon && !stage.isLoss && stage.id !== 'new_lead' && stage.id !== 'entry' && stage.id !== 'onboarding' && (
                        <div style={{ display: 'flex', alignItems: 'center', gap: '2px' }}>
                          <button
                            type="button"
                            onClick={() => handleMoveStage(stage.id, 'left')}
                            disabled={index <= 1}
                            title="Mover etapa para a esquerda"
                            style={{
                              width: '20px',
                              height: '20px',
                              borderRadius: '4px',
                              background: 'var(--adm-bg-input)',
                              border: '1px solid var(--adm-border)',
                              color: index <= 1 ? 'var(--adm-text-muted)' : 'var(--adm-text-title)',
                              display: 'flex',
                              alignItems: 'center',
                              justifyContent: 'center',
                              cursor: index <= 1 ? 'not-allowed' : 'pointer',
                              opacity: index <= 1 ? 0.4 : 1,
                              padding: 0,
                              transition: 'background-color 0.15s ease, border-color 0.15s ease, color 0.15s ease, box-shadow 0.15s ease, opacity 0.15s ease, transform 0.15s ease',
                            }}
                          >
                            <ChevronLeft size={11} />
                          </button>

                          <button
                            type="button"
                            onClick={() => handleMoveStage(stage.id, 'right')}
                            disabled={index >= displayedStages.length - 2}
                            title="Mover etapa para a direita"
                            style={{
                              width: '20px',
                              height: '20px',
                              borderRadius: '4px',
                              background: 'var(--adm-bg-input)',
                              border: '1px solid var(--adm-border)',
                              color: index >= displayedStages.length - 2 ? 'var(--adm-text-muted)' : 'var(--adm-text-title)',
                              display: 'flex',
                              alignItems: 'center',
                              justifyContent: 'center',
                              cursor: index >= displayedStages.length - 2 ? 'not-allowed' : 'pointer',
                              opacity: index >= displayedStages.length - 2 ? 0.4 : 1,
                              padding: 0,
                              transition: 'background-color 0.15s ease, border-color 0.15s ease, color 0.15s ease, box-shadow 0.15s ease, opacity 0.15s ease, transform 0.15s ease',
                            }}
                          >
                            <ChevronRight size={11} />
                          </button>
                        </div>
                        )}
                      </div>
                    </div>

                    <div style={{ padding: '12px', display: 'flex', flexDirection: 'column', gap: '10px', flex: 1 }}>
                      {/* Sempre fechado: a coluna abre recolhida no Kanban (ganho e perdido já são) */}
                      {!stage.isWon && !stage.isLoss && (
                        <Checkbox size={14} checked={Boolean(stage.alwaysCollapsed)}
                          onChange={e => setStages(prev => prev.map(s => s.id === stage.id ? { ...s, alwaysCollapsed: e.target.checked || undefined } : s))}
                          label={<span style={{ fontSize: '0.74rem', fontWeight: 700, color: 'var(--adm-text-title)' }}>Sempre fechado <span style={{ fontWeight: 500, color: 'var(--adm-text-muted)' }}>· a coluna abre recolhida no funil</span></span>} />
                      )}
                      {/* Orientação: sempre visível, clique para editar */}
                      <div style={{ background: 'var(--adm-bg-card)', border: '1px solid var(--adm-border)', borderLeft: `3px solid ${stage.color || 'var(--brand, #3B82F6)'}`, borderRadius: '8px', padding: '10px', display: 'flex', flexDirection: 'column', gap: '6px' }}>
                        <span style={{ fontSize: '0.68rem', fontWeight: 800, color: 'var(--adm-text-muted)', textTransform: 'uppercase' }}>
                          Orientação da etapa
                        </span>
                        {activeEditingHintStageId === stage.id ? (
                          <textarea
                            autoFocus
                            defaultValue={stage.hints || ''}
                            onBlur={(e) => { handleSaveHint(stage.id, e.target.value); setActiveEditingHintStageId(null); }}
                            placeholder="O que a equipe deve fazer nesta etapa?"
                            rows={6}
                            style={{ width: '100%', background: 'var(--adm-bg-input)', border: '1px solid var(--adm-accent)', borderRadius: '6px', color: 'var(--adm-text-body)', fontSize: '0.76rem', padding: '6px', resize: 'vertical', outline: 'none', boxSizing: 'border-box' }}
                          />
                        ) : (
                          <button
                            type="button"
                            onClick={() => setActiveEditingHintStageId(stage.id)}
                            title="Clique para editar a orientação"
                            style={{ background: 'transparent', border: stage.hints ? 'none' : '1px dashed var(--adm-border)', borderRadius: '6px', padding: stage.hints ? 0 : '10px', cursor: 'text', textAlign: 'left', fontSize: '0.76rem', lineHeight: 1.45, whiteSpace: 'pre-wrap', wordBreak: 'break-word', color: stage.hints ? 'var(--adm-text-body)' : 'var(--adm-accent)' }}
                          >
                            {stage.hints || 'Escrever orientação'}
                          </button>
                        )}
                      </div>

                      <SettingsSection
                        title="Acesso e avisos"
                        icon={<ShieldCheck size={14} />}
                        summary={(stage.allowedCollaboratorIds?.length ?? 0) > 0 ? `${stage.allowedCollaboratorIds!.length} pessoa(s) veem` : !isPostSale && stage.visibility === 'sdr' ? 'Só SDRs veem' : !isPostSale && stage.visibility === 'closer' ? 'Só Especialistas veem' : 'Todos veem'}
                        open={expandedStageIds.has(stage.id)}
                        onToggle={() => toggleStageExpanded(stage.id)}
                      >
                      {/* Responsabilidade e visibilidade por papel (SDR / Closer) */}
                                              <div style={{ display: 'grid', gridTemplateColumns: stage.isLoss || isPostSale ? '1fr' : '1fr 1fr', gap: '6px' }}>
                          {([
                            {
                              label: 'Quem é avisado',
                              value: stage.responsibility || 'both',
                              options: [['both', 'SDR e Especialista do lead'], ['sdr', 'Só o SDR do lead'], ['closer', 'Só o Especialista do lead']],
                              onChange: (v: string) => setStages(prev => prev.map(s => s.id === stage.id ? { ...s, responsibility: v as StageResponsibility } : s)),
                            },
                            {
                              label: 'Quem vê',
                              value: (stage.visibility === 'specific' || (stage.allowedCollaboratorIds?.length ?? 0) > 0) ? 'specific' : (stage.visibility || 'all'),
                              options: isPostSale ? [['all', 'Livre'], ['specific', 'Pessoas escolhidas']] : [['all', 'Livre'], ['sdr', 'Só SDRs'], ['closer', 'Só Especialistas'], ['specific', 'Pessoas escolhidas']],
                              onChange: (v: string) => { setActiveAccessModalStageId(v === 'specific' ? stage.id : null); setAccessSearchQuery(''); setStages(prev => prev.map(s => s.id === stage.id ? {
                                ...s,
                                visibility: v as StageVisibility,
                                allowedCollaboratorIds: v === 'specific' ? (s.allowedCollaboratorIds || []) : undefined,
                              } : s)); },
                            },
                          ] as const).filter(f => (!stage.isLoss && !isPostSale) || f.label === 'Quem vê').map(f => (
                            <label key={f.label} style={{ display: 'flex', flexDirection: 'column', gap: '3px', fontSize: '0.60rem', fontWeight: 800, color: 'var(--adm-text-muted)', textTransform: 'uppercase' }}>
                              {f.label}
                              <Select
                                value={f.value}
                                onChange={(e) => f.onChange(e.target.value)}
                                style={{
                                  padding: '4px 6px',
                                  borderRadius: '6px',
                                  background: 'var(--adm-bg-input)',
                                  border: '1px solid var(--adm-border)',
                                  color: 'var(--adm-text-title)',
                                  fontSize: '0.68rem',
                                  fontWeight: 600,
                                  textTransform: 'none',
                                  outline: 'none',
                                }}
                              >
                                {f.options.map(([val, text]) => <option key={val} value={val}>{text}</option>)}
                              </Select>
                            </label>
                          ))}
                        </div>
                      {/* Permissões de Visualização da Etapa por Colaborador */}
                      {(() => {
                        const isCustomAccess = Boolean(stage.allowedCollaboratorIds && stage.allowedCollaboratorIds.length > 0);
                        const allowedCollabs = commercialTeamForStageAccess.filter(c => (stage.allowedCollaboratorIds || []).includes(c.id));
                        const isThisCopied = justCopiedStageId === stage.id;
                        const isThisPasted = justPastedStageId === stage.id;

                        const filteredTeam = commercialTeamForStageAccess.filter(c => {
                          if (!accessSearchQuery.trim()) return true;
                          const q = accessSearchQuery.toLowerCase();
                          return c.name.toLowerCase().includes(q) || (c.customJobTitle || '').toLowerCase().includes(q);
                        });

                        return (
                          (isCustomAccess || stage.visibility === 'specific' || copiedStageAccess) &&
                          <div style={{
                            background: 'var(--adm-bg-card)',
                            border: '1px solid var(--adm-border)',
                            borderRadius: '8px',
                            padding: '10px',
                            display: 'flex',
                            flexDirection: 'column',
                            gap: '8px',
                            position: 'relative',
                          }}>
                            {/* Header: Título, Badge e Botões de Copiar / Colar */}
                            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '4px' }}>
                              <span style={{ fontSize: '0.68rem', fontWeight: 800, color: 'var(--adm-text-muted)', textTransform: 'uppercase', display: 'flex', alignItems: 'center', gap: '4px' }}>
                                <ShieldCheck size={12} color="var(--adm-accent)" />
                                <span>Pessoas com acesso</span>
                              </span>

                              <div style={{ display: 'flex', alignItems: 'center', gap: '4px' }}>
                                {/* Botão Copiar */}
                                <button
                                  type="button"
                                  onClick={() => {
                                    setCopiedStageAccess({
                                      mode: isCustomAccess ? 'custom' : 'all',
                                      allowedIds: stage.allowedCollaboratorIds,
                                    });
                                    setJustCopiedStageId(stage.id);
                                    setTimeout(() => setJustCopiedStageId(null), 1800);
                                  }}
                                  title="Copiar configuração de acesso desta etapa"
                                  style={{
                                    background: isThisCopied ? 'rgba(16, 185, 129, 0.15)' : 'var(--adm-bg-input)',
                                    border: isThisCopied ? '1px solid #10B981' : '1px solid var(--adm-border)',
                                    color: isThisCopied ? '#10B981' : 'var(--adm-text-muted)',
                                    borderRadius: '5px',
                                    padding: '2px 6px',
                                    fontSize: '0.62rem',
                                    fontWeight: 700,
                                    cursor: 'pointer',
                                    display: 'flex',
                                    alignItems: 'center',
                                    gap: '3px',
                                    transition: 'background-color 0.15s ease, border-color 0.15s ease, color 0.15s ease, box-shadow 0.15s ease, opacity 0.15s ease, transform 0.15s ease',
                                  }}
                                >
                                  {isThisCopied ? <Check size={10} /> : <Copy size={10} />}
                                  <span>{isThisCopied ? 'Copiado' : 'Copiar'}</span>
                                </button>

                                {/* Botão Colar (se houver configuração copiada e não for a mesma etapa) */}
                                {copiedStageAccess && (
                                  <button
                                    type="button"
                                    onClick={() => {
                                      if (copiedStageAccess.mode === 'all') {
                                        setStages(prev => prev.map(s => s.id === stage.id ? { ...s, allowedCollaboratorIds: undefined, visibility: s.visibility === 'specific' ? 'all' : s.visibility } : s));
                                      } else {
                                        setStages(prev => prev.map(s => s.id === stage.id ? { ...s, allowedCollaboratorIds: copiedStageAccess.allowedIds || [], visibility: 'specific' } : s));
                                      }
                                      setJustPastedStageId(stage.id);
                                      setTimeout(() => setJustPastedStageId(null), 1800);
                                    }}
                                    title="Colar configuração de acesso copiada nesta etapa"
                                    style={{
                                      background: isThisPasted ? 'rgba(16, 185, 129, 0.2)' : 'rgba(var(--brand-rgb, 59, 130, 246), 0.15)',
                                      border: isThisPasted ? '1px solid #10B981' : '1px solid var(--adm-accent, var(--brand, #3B82F6))',
                                      color: isThisPasted ? '#10B981' : 'var(--adm-accent, var(--brand, #3B82F6))',
                                      borderRadius: '5px',
                                      padding: '2px 6px',
                                      fontSize: '0.62rem',
                                      fontWeight: 800,
                                      cursor: 'pointer',
                                      display: 'flex',
                                      alignItems: 'center',
                                      gap: '3px',
                                      transition: 'background-color 0.15s ease, border-color 0.15s ease, color 0.15s ease, box-shadow 0.15s ease, opacity 0.15s ease, transform 0.15s ease',
                                    }}
                                  >
                                    <ClipboardCheck size={10} />
                                    <span>{isThisPasted ? 'Colado!' : 'Colar'}</span>
                                  </button>
                                )}
                              </div>
                            </div>

                            {/* Conteúdo do Modo: Todos (Acesso Geral) vs Personalizado (Avatares) */}
                            {(isCustomAccess || stage.visibility === 'specific') && (
                              <div>
                                <div
                                  onClick={() => {
                                    setActiveAccessModalStageId(activeAccessModalStageId === stage.id ? null : stage.id);
                                    setAccessSearchQuery('');
                                  }}
                                  title="Clique para editar colaboradores permitidos nesta etapa"
                                  style={{
                                    display: 'flex',
                                    alignItems: 'center',
                                    cursor: 'pointer',
                                    padding: '6px 8px',
                                    background: 'var(--adm-bg-input)',
                                    borderRadius: '6px',
                                    border: '1px solid var(--adm-border)',
                                    gap: '6px',
                                  }}
                                >
                                  {allowedCollabs.length === 0 ? (
                                    <span style={{ fontSize: '0.66rem', color: '#EF4444', fontStyle: 'italic' }}>
                                      Nenhum colaborador selecionado. Clique para escolher.
                                    </span>
                                  ) : (
                                    <div style={{ display: 'flex', alignItems: 'center' }}>
                                      {/* Mostra até 5 avatares circulares sobrepostos, igual à imagem enviada pelo usuário */}
                                      {allowedCollabs.slice(0, 5).map((collab, i) => (
                                        <div
                                          key={collab.id}
                                          title={`${collab.name} (${getCollabRoleTitle(collab)})`}
                                          style={{
                                            marginLeft: i === 0 ? 0 : -6,
                                            border: '2px solid var(--adm-bg-card)',
                                            borderRadius: '50%',
                                            display: 'flex',
                                            alignItems: 'center',
                                            justifyContent: 'center',
                                            zIndex: 5 - i,
                                          }}
                                        >
                                          <SafeAvatar name={collab.name} src={collab.avatarUrl} size={24} />
                                        </div>
                                      ))}

                                      {/* Círculo +N quando tiver mais de 5 pessoas, igual à imagem (+12) */}
                                      {allowedCollabs.length > 5 && (
                                        <div
                                          style={{
                                            marginLeft: -6,
                                            width: '24px',
                                            height: '24px',
                                            borderRadius: '50%',
                                            background: '#111b21',
                                            border: '2px solid var(--adm-bg-card)',
                                            color: '#FFFFFF',
                                            fontSize: '0.60rem',
                                            fontWeight: 800,
                                            display: 'flex',
                                            alignItems: 'center',
                                            justifyContent: 'center',
                                            zIndex: 0,
                                          }}
                                        >
                                          +{allowedCollabs.length - 5}
                                        </div>
                                      )}
                                    </div>
                                  )}

                                  <span style={{ marginLeft: 'auto', fontSize: '0.62rem', fontWeight: 700, color: 'var(--adm-accent)' }}>
                                    {allowedCollabs.length > 0 ? `${allowedCollabs.length} selecionado(s)` : 'Selecionar'}
                                  </span>
                                </div>
                              </div>
                            )}

                            {/* Dropdown / Popover Modal Contextual de Seleção de Colaboradores da Etapa */}
                            {activeAccessModalStageId === stage.id && (
                              <div
                                style={{
                                  position: 'absolute',
                                  top: '100%',
                                  left: 0,
                                  right: 0,
                                  marginTop: '6px',
                                  background: 'var(--adm-bg-card)',
                                  border: '1px solid var(--adm-border)',
                                  borderRadius: '8px',
                                  boxShadow: '0 8px 24px rgba(0,0,0,0.4)',
                                  zIndex: 50,
                                  padding: '10px',
                                  display: 'flex',
                                  flexDirection: 'column',
                                  gap: '8px',
                                }}
                              >
                                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', borderBottom: '1px solid var(--adm-border)', paddingBottom: '6px' }}>
                                  <div style={{ display: 'flex', alignItems: 'center', gap: '4px' }}>
                                    <UserCheck size={12} color="var(--adm-accent)" />
                                    <span style={{ fontSize: '0.70rem', fontWeight: 800, color: 'var(--adm-text-title)' }}>
                                      Colaboradores Comerciais
                                    </span>
                                  </div>
                                  <button
                                    type="button"
                                    onClick={() => setActiveAccessModalStageId(null)}
                                    style={{ background: 'transparent', border: 'none', color: 'var(--adm-text-muted)', cursor: 'pointer', padding: 0 }}
                                  >
                                    <X size={12} />
                                  </button>
                                </div>

                                <div style={{ fontSize: '0.60rem', color: 'var(--adm-text-muted)', lineHeight: 1.3 }}>
                                  Gerentes e Master possuem acesso automático total. Selecione abaixo os colaboradores comerciais com permissão para esta coluna.
                                </div>

                                {/* Busca rápida */}
                                <div style={{ position: 'relative' }}>
                                  <Search size={11} style={{ position: 'absolute', left: '6px', top: '50%', transform: 'translateY(-50%)', color: 'var(--adm-text-muted)' }} />
                                  <input
                                    type="text"
                                    value={accessSearchQuery}
                                    onChange={(e) => setAccessSearchQuery(e.target.value)}
                                    placeholder="Buscar por nome ou cargo..."
                                    style={{
                                      width: '100%',
                                      padding: '4px 6px 4px 22px',
                                      borderRadius: '4px',
                                      background: 'var(--adm-bg-input)',
                                      border: '1px solid var(--adm-border)',
                                      color: 'var(--adm-text-title)',
                                      fontSize: '0.68rem',
                                      outline: 'none',
                                      boxSizing: 'border-box',
                                    }}
                                  />
                                </div>

                                {/* Lista de Colaboradores com Checkbox */}
                                <div style={{ maxHeight: '180px', overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: '4px' }}>
                                  {filteredTeam.map(c => {
                                    const isAllowed = (stage.allowedCollaboratorIds || []).includes(c.id);
                                    return (
                                      <div
                                        key={c.id}
                                        onClick={() => {
                                          const currentAllowed = stage.allowedCollaboratorIds || [];
                                          let nextAllowed: string[];
                                          if (currentAllowed.includes(c.id)) {
                                            nextAllowed = currentAllowed.filter(id => id !== c.id);
                                          } else {
                                            nextAllowed = [...currentAllowed, c.id];
                                          }
                                          setStages(prev => prev.map(s => s.id === stage.id ? { ...s, allowedCollaboratorIds: nextAllowed.length > 0 ? nextAllowed : [] } : s));
                                        }}
                                        style={{
                                          display: 'flex',
                                          alignItems: 'center',
                                          gap: '8px',
                                          padding: '5px 8px',
                                          borderRadius: '6px',
                                          background: isAllowed ? 'rgba(var(--brand-rgb, 59, 130, 246), 0.12)' : 'transparent',
                                          border: isAllowed ? '1px solid rgba(var(--brand-rgb, 59, 130, 246), 0.3)' : '1px solid transparent',
                                          cursor: 'pointer',
                                          transition: 'background-color 0.12s ease, border-color 0.12s ease, color 0.12s ease, box-shadow 0.12s ease, opacity 0.12s ease, transform 0.12s ease',
                                        }}
                                        onMouseEnter={(e) => {
                                          if (!isAllowed) e.currentTarget.style.background = 'var(--adm-bg-input)';
                                        }}
                                        onMouseLeave={(e) => {
                                          if (!isAllowed) e.currentTarget.style.background = 'transparent';
                                        }}
                                      >
                                        <div
                                          style={{
                                            width: '16px',
                                            height: '16px',
                                            borderRadius: '4px',
                                            border: isAllowed ? '1.5px solid var(--adm-accent, var(--brand, #3B82F6))' : '1px solid var(--adm-border)',
                                            background: isAllowed ? 'var(--adm-accent, var(--brand, #3B82F6))' : 'transparent',
                                            color: '#FFFFFF',
                                            display: 'flex',
                                            alignItems: 'center',
                                            justifyContent: 'center',
                                            flexShrink: 0,
                                          }}
                                        >
                                          {isAllowed && <Check size={11} strokeWidth={3} />}
                                        </div>

                                        <SafeAvatar name={c.name} src={c.avatarUrl} size={22} />

                                        <div style={{ display: 'flex', flexDirection: 'column', minWidth: 0, flex: 1 }}>
                                          <span style={{ fontSize: '0.72rem', fontWeight: 700, color: 'var(--adm-text-title)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                                            {c.name}
                                          </span>
                                          <span style={{ fontSize: '0.60rem', color: 'var(--adm-text-muted)' }}>
                                            {getCollabRoleTitle(c)}
                                          </span>
                                        </div>
                                      </div>
                                    );
                                  })}

                                  {filteredTeam.length === 0 && (
                                    <div style={{ fontSize: '0.66rem', color: 'var(--adm-text-muted)', textAlign: 'center', padding: '12px 0' }}>
                                      Nenhum colaborador comercial encontrado.
                                    </div>
                                  )}
                                </div>

                                {/* Botão Concluir */}
                                <button
                                  type="button"
                                  onClick={() => setActiveAccessModalStageId(null)}
                                  style={{
                                    background: 'var(--adm-accent, var(--brand, #3B82F6))',
                                    color: 'var(--brand-on, #fff)',
                                    border: 'none',
                                    borderRadius: '6px',
                                    padding: '6px',
                                    fontSize: '0.70rem',
                                    fontWeight: 800,
                                    cursor: 'pointer',
                                    marginTop: '2px',
                                  }}
                                >
                                  Concluir Seleção
                                </button>
                              </div>
                            )}
                          </div>
                        );
                      })()}
                      </SettingsSection>

                      {renderStageAutomations(stage)}
                    </div>

                    {/* Intersection Plus (+) Button directly on the column right border */}
                    {index < displayedStages.length - 1 && (
                      <button
                        type="button"
                        onClick={() => {
                          setInsertingStageAtIndex(index + 1);
                          setNewStageInputText('');
                        }}
                        style={{
                          position: 'absolute',
                          top: '29px',
                          right: '-13px',
                          width: '26px',
                          height: '26px',
                          borderRadius: '50%',
                          background: 'var(--adm-bg-card)',
                          border: '2px solid var(--adm-accent)',
                          color: 'var(--adm-accent)',
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                          cursor: 'pointer',
                          boxShadow: '0 2px 8px rgba(0,0,0,0.35)',
                          transition: 'background-color 0.15s ease, border-color 0.15s ease, color 0.15s ease, box-shadow 0.15s ease, opacity 0.15s ease, transform 0.15s ease',
                          zIndex: 35,
                        }}
                        onMouseEnter={(e) => {
                          e.currentTarget.style.color = '#FFFFFF';
                          e.currentTarget.style.background = 'var(--adm-accent)';
                          e.currentTarget.style.borderColor = 'var(--adm-accent)';
                          e.currentTarget.style.transform = 'scale(1.18)';
                        }}
                        onMouseLeave={(e) => {
                          e.currentTarget.style.color = 'var(--adm-accent)';
                          e.currentTarget.style.background = 'var(--adm-bg-card)';
                          e.currentTarget.style.borderColor = 'var(--adm-accent)';
                          e.currentTarget.style.transform = 'scale(1)';
                        }}
                        title="Adicionar etapa entre estas duas"
                      >
                        <Plus size={14} strokeWidth={2.5} />
                      </button>
                    )}
                  </div>

                  {/* Inline Stage Creation Input Card */}
                  {insertingStageAtIndex === index + 1 && (
                    <div style={{
                      width: '270px',
                      borderRight: '1px solid var(--adm-border)',
                      background: 'var(--adm-bg-card)',
                      display: 'flex',
                      flexDirection: 'column',
                      padding: '14px',
                      gap: '10px',
                      boxShadow: 'inset 0 0 10px rgba(var(--brand-rgb, 59, 130, 246), 0.1)',
                      flexShrink: 0,
                    }}>
                      <span style={{ fontSize: '0.74rem', fontWeight: 800, color: 'var(--adm-accent)', textTransform: 'uppercase' }}>
                        Nova Etapa
                      </span>
                      <input
                        type="text"
                        autoFocus
                        placeholder="Nome da etapa..."
                        value={newStageInputText}
                        onChange={(e) => setNewStageInputText(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') handleCommitNewStage(index + 1);
                          if (e.key === 'Escape') setInsertingStageAtIndex(null);
                        }}
                        style={{
                          background: 'var(--adm-bg-input)',
                          border: '1.5px solid var(--adm-accent)',
                          borderRadius: '8px',
                          color: 'var(--adm-text-title)',
                          fontSize: '0.80rem',
                          fontWeight: 700,
                          padding: '8px 10px',
                          outline: 'none',
                        }}
                      />
                      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'flex-end', gap: '8px' }}>
                        <button
                          type="button"
                          onClick={() => setInsertingStageAtIndex(null)}
                          style={{ background: 'transparent', border: 'none', color: 'var(--adm-text-muted)', fontSize: '0.72rem', cursor: 'pointer' }}
                        >
                          Cancelar
                        </button>
                        <button
                          type="button"
                          onClick={() => handleCommitNewStage(index + 1)}
                          style={{ background: 'var(--adm-accent)', border: 'none', color: 'var(--brand-on, #fff)', borderRadius: '6px', padding: '6px 12px', fontSize: '0.72rem', fontWeight: 700, cursor: 'pointer' }}
                        >
                          Criar
                        </button>
                      </div>
                    </div>
                  )}
                </React.Fragment>
              );
            })}
          </div>
        </div>
        </div>
      </div>

      {/* ── MODAL 1: CONTROLE DUPLICADO (REGRAS E AÇÕES) ── */}
      {isDuplicateRulesModalOpen && (
        <div style={{
          position: 'fixed',
          inset: 0,
          background: 'rgba(0, 0, 0, 0.85)',
          backdropFilter: 'blur(8px)',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          zIndex: 9999,
          padding: '20px',
        }}>
          <div style={{
            background: '#141118',
            border: '1.5px solid rgba(var(--brand-rgb, 59, 130, 246), 0.4)',
            borderRadius: '20px',
            maxWidth: '520px',
            width: '100%',
            padding: '24px',
            display: 'flex',
            flexDirection: 'column',
            gap: '18px',
            boxShadow: '0 24px 64px rgba(0,0,0,0.9)',
          }}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
              <h3 style={{ fontSize: '1.10rem', fontWeight: 900, color: '#FFFFFF', margin: 0 }}>
                Regras de Controle de Duplicados
              </h3>
              <button
                type="button"
                onClick={() => setIsDuplicateRulesModalOpen(false)}
                style={{ background: 'transparent', border: 'none', color: '#9E988D', cursor: 'pointer' }}
              >
                <X size={18} />
              </button>
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
              <div>
                <label style={{ display: 'block', fontSize: '0.74rem', fontWeight: 800, color: '#FFFFFF', marginBottom: '8px' }}>
                  Critérios de Identificação de Duplicidade:
                </label>
                <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                  <label style={{ display: 'flex', alignItems: 'center', gap: '8px', cursor: 'pointer', fontSize: '0.78rem', color: '#D3E0EA' }}>
                    <Checkbox
                      checked={Boolean(duplicateRuleConfig.matchPhone)}
                      onChange={(e) => setDuplicateRuleConfig({ ...duplicateRuleConfig, matchPhone: e.target.checked })}
                    />
                    <span>Mesmo Telefone / WhatsApp</span>
                  </label>
                  <label style={{ display: 'flex', alignItems: 'center', gap: '8px', cursor: 'pointer', fontSize: '0.78rem', color: '#D3E0EA' }}>
                    <Checkbox
                      checked={Boolean(duplicateRuleConfig.matchEmail)}
                      onChange={(e) => setDuplicateRuleConfig({ ...duplicateRuleConfig, matchEmail: e.target.checked })}
                    />
                    <span>Mesmo E-mail</span>
                  </label>
                  <label style={{ display: 'flex', alignItems: 'center', gap: '8px', cursor: 'pointer', fontSize: '0.78rem', color: '#D3E0EA' }}>
                    <Checkbox
                      checked={Boolean(duplicateRuleConfig.matchName)}
                      onChange={(e) => setDuplicateRuleConfig({ ...duplicateRuleConfig, matchName: e.target.checked })}
                    />
                    <span>Mesmo Nome do Lead / Aniversariante</span>
                  </label>
                </div>
              </div>

              {/* Resolução Automática no Funil */}
              <div style={{ borderTop: '1px solid rgba(255,255,255,0.08)', paddingTop: '12px' }}>
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '8px' }}>
                  <div>
                    <label style={{ display: 'block', fontSize: '0.76rem', fontWeight: 800, color: '#FFFFFF' }}>
                      Resolução Automática no Funil
                    </label>
                    <p style={{ margin: 0, fontSize: '0.68rem', color: '#9E988D' }}>
                      Quando ativado, o funil responde de forma automática aplicando a ação configurada abaixo.
                    </p>
                  </div>
                  <Switch
                    checked={Boolean(duplicateRuleConfig.autoResolve)}
                    onChange={(e) => setDuplicateRuleConfig({ ...duplicateRuleConfig, autoResolve: e.target.checked })}
                    color="#3B82F6"
                  />
                </div>
              </div>

              <div style={{ borderTop: '1px solid rgba(255,255,255,0.08)', paddingTop: '12px' }}>
                <label style={{ display: 'block', fontSize: '0.74rem', fontWeight: 800, color: '#FFFFFF', marginBottom: '8px' }}>
                  Ação Padrão para Leads Duplicados:
                </label>
                <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                  {[
                    { id: 'merge_keep_oldest', title: 'Mesclar e manter o mais antigo (Recomendado)', desc: 'Unifica mensagens, tarefas e notas. Prevalecem os dados do antigo e campos vazios são completados pelo novo.' },
                    { id: 'merge_keep_recent', title: 'Mesclar e manter o mais novo', desc: 'Unifica mensagens, tarefas e notas. Prevalecem os dados do novo e campos vazios são completados pelo antigo.' },
                    { id: 'keep_oldest', title: 'Manter mais antigo (Descartar novo)', desc: 'Mantém apenas o card mais antigo no funil e descarta o novo sem mesclar.' },
                    { id: 'keep_recent', title: 'Manter o mais novo (Descartar antigo)', desc: 'Mantém apenas o card mais recente no funil e descarta o antigo sem mesclar.' },
                    { id: 'manual', title: 'Manual (Apenas sinalizar com etiqueta)', desc: 'Não executa ações automáticas. Apenas sinaliza a etiqueta de duplicado para decisão manual ao clicar.' },
                  ].map(opt => (
                    <div
                      key={opt.id}
                      onClick={() => setDuplicateRuleConfig({ ...duplicateRuleConfig, action: opt.id as any })}
                      style={{
                        padding: '10px 12px',
                        borderRadius: '10px',
                        background: duplicateRuleConfig.action === opt.id ? 'rgba(var(--brand-rgb, 59, 130, 246), 0.15)' : 'rgba(255, 255, 255, 0.03)',
                        border: `1.5px solid ${duplicateRuleConfig.action === opt.id ? 'var(--brand, #3B82F6)' : 'rgba(255, 255, 255, 0.08)'}`,
                        cursor: 'pointer',
                        display: 'flex',
                        flexDirection: 'column',
                        gap: '2px',
                      }}
                    >
                      <div style={{ fontSize: '0.78rem', fontWeight: 800, color: duplicateRuleConfig.action === opt.id ? 'var(--brand, #3B82F6)' : '#FFFFFF' }}>
                        {opt.title}
                      </div>
                      <div style={{ fontSize: '0.68rem', color: '#9E988D' }}>
                        {opt.desc}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </div>

            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '10px', marginTop: '6px' }}>
              <button
                type="button"
                onClick={() => setIsDuplicateRulesModalOpen(false)}
                className="adm-btn-primary"
                style={{ padding: '8px 20px', borderRadius: '8px', fontSize: '0.78rem', fontWeight: 800 }}
              >
                Concluir
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ── MODAL 2: QUALIFICAÇÃO DO FUNIL (PERGUNTAS & PONTUAÇÃO) ── */}
      {isQualificationModalOpen && (
        <div style={{
          position: 'fixed',
          inset: 0,
          background: 'rgba(0, 0, 0, 0.85)',
          backdropFilter: 'blur(8px)',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          zIndex: 9999,
          padding: '20px',
        }}>
          <div style={{
            background: '#141118',
            border: '1.5px solid rgba(16, 185, 129, 0.4)',
            borderRadius: '20px',
            maxWidth: '680px',
            width: '100%',
            maxHeight: '90vh',
            overflowY: 'auto',
            padding: '24px',
            display: 'flex',
            flexDirection: 'column',
            gap: '18px',
            boxShadow: '0 24px 64px rgba(0,0,0,0.9)',
          }}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                <div style={{ width: '36px', height: '36px', borderRadius: '10px', background: 'rgba(16, 185, 129, 0.15)', display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#10B981' }}>
                  <Sparkles size={20} />
                </div>
                <div>
                  <h3 style={{ fontSize: '1.10rem', fontWeight: 900, color: '#FFFFFF', margin: 0 }}>
                    Critérios de Qualificação • {activeFunnel?.name}
                  </h3>
                  <div style={{ fontSize: '0.72rem', color: '#9E988D', marginTop: '2px' }}>
                    1 formato exclusivo para este funil. Atribui pontuação e probabilidade de fechamento aos leads.
                  </div>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setIsQualificationModalOpen(false)}
                style={{ background: 'transparent', border: 'none', color: '#9E988D', cursor: 'pointer' }}
              >
                <X size={18} />
              </button>
            </div>

            {/* List Questions */}
            <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                <span style={{ fontSize: '0.74rem', fontWeight: 800, color: '#FFFFFF', textTransform: 'uppercase' }}>
                  Perguntas de Avaliação ({displayedQualificationQuestions.length})
                </span>
                <button
                  type="button"
                  onClick={handleOpenAddQuestionModal}
                  className="adm-btn-primary"
                  style={{ padding: '6px 14px', borderRadius: '8px', fontSize: '0.74rem', fontWeight: 800, display: 'flex', alignItems: 'center', gap: '6px' }}
                >
                  <Plus size={14} />
                  <span>Nova Pergunta</span>
                </button>
              </div>

              {displayedQualificationQuestions.length > 0 ? (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
                  {displayedQualificationQuestions.map((q, idx) => (
                    <div
                      key={q.id}
                      style={{
                        background: 'rgba(255, 255, 255, 0.03)',
                        border: '1px solid rgba(255, 255, 255, 0.08)',
                        borderRadius: '12px',
                        padding: '14px',
                        display: 'flex',
                        flexDirection: 'column',
                        gap: '8px',
                      }}
                    >
                      <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: '10px' }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                          <span style={{ fontSize: '0.74rem', fontWeight: 900, color: '#10B981' }}>#{idx + 1}</span>
                          <span style={{ fontSize: '0.84rem', fontWeight: 800, color: '#FFFFFF' }}>{q.title}</span>
                        </div>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                          <button
                            type="button"
                            onClick={() => handleOpenEditQuestionModal(q)}
                            style={{ background: 'transparent', border: 'none', color: 'var(--brand-light, #38BDF8)', fontSize: '0.70rem', fontWeight: 700, cursor: 'pointer' }}
                          >
                            Editar
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setPendingDelete({ title: 'Apagar pergunta', itemName: q.title, run: () => deleteMqlQuestion(q.id) });
                            }}
                            style={{ background: 'transparent', border: 'none', color: '#EF4444', fontSize: '0.70rem', cursor: 'pointer' }}
                          >
                            Excluir
                          </button>
                        </div>
                      </div>

                      {q.description && (
                        <p style={{ fontSize: '0.70rem', color: '#9E988D', margin: 0 }}>{q.description}</p>
                      )}

                      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(130px, 1fr))', gap: '6px', marginTop: '4px' }}>
                        {q.options.map(opt => {
                          const sit = opt.situation || 'ideal';
                          const conf = ICP_SITUATION_CONFIG[sit];
                          return (
                            <div
                              key={opt.id}
                              style={{
                                background: 'rgba(0,0,0,0.3)',
                                border: `1px solid ${conf.border}`,
                                borderRadius: '6px',
                                padding: '5px 8px',
                                display: 'flex',
                                alignItems: 'center',
                                justifyContent: 'space-between',
                                gap: '4px',
                              }}
                            >
                              <span style={{ fontSize: '0.66rem', color: '#D3E0EA', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                                {opt.label}
                              </span>
                              <span style={{ fontSize: '0.60rem', fontWeight: 800, color: conf.color }}>
                                {conf.points}%
                              </span>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  ))}
                </div>
              ) : (
                <div style={{ padding: '30px', textAlign: 'center', background: 'rgba(255,255,255,0.02)', borderRadius: '12px', border: '1px dashed rgba(255,255,255,0.1)' }}>
                  <p style={{ fontSize: '0.78rem', color: '#9E988D', margin: 0 }}>
                    Nenhuma pergunta de qualificação configurada para este funil.
                  </p>
                </div>
              )}
            </div>

            <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: '8px' }}>
              <button
                type="button"
                onClick={() => setIsQualificationModalOpen(false)}
                className="adm-btn-primary"
                style={{ padding: '8px 20px', borderRadius: '8px', fontSize: '0.78rem', fontWeight: 800 }}
              >
                Concluir
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ── SUB-MODAL: CRIAR / EDITAR PERGUNTA DE QUALIFICAÇÃO ── */}
      {isAddingQuestionModalOpen && (
        <div style={{
          position: 'fixed',
          inset: 0,
          background: 'rgba(0, 0, 0, 0.9)',
          backdropFilter: 'blur(10px)',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          zIndex: 10000,
          padding: '20px',
        }}>
          <div style={{
            background: '#141118',
            border: '1.5px solid rgba(var(--brand-rgb, 59, 130, 246), 0.4)',
            borderRadius: '20px',
            maxWidth: '560px',
            width: '100%',
            padding: '24px',
            display: 'flex',
            flexDirection: 'column',
            gap: '16px',
          }}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
              <h3 style={{ fontSize: '1.05rem', fontWeight: 900, color: '#FFFFFF', margin: 0 }}>
                {editingQuestionId ? 'Editar Pergunta de Qualificação' : 'Nova Pergunta de Qualificação'}
              </h3>
              <button
                type="button"
                onClick={() => setIsAddingQuestionModalOpen(false)}
                style={{ background: 'transparent', border: 'none', color: '#9E988D', cursor: 'pointer' }}
              >
                <X size={18} />
              </button>
            </div>

            <form onSubmit={handleSaveQuestion} style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
              <div>
                <label style={{ display: 'block', fontSize: '0.72rem', fontWeight: 800, color: '#FFFFFF', marginBottom: '4px' }}>
                  Título da Pergunta *
                </label>
                <input
                  type="text"
                  required
                  value={questionTitleInput}
                  onChange={(e) => setQuestionTitleInput(e.target.value)}
                  placeholder="Ex: Qual a previsão de data da comemoração?"
                  className="adm-input"
                  style={{ width: '100%', height: '38px', borderRadius: '8px', fontSize: '0.80rem' }}
                />
              </div>

              <div>
                <label style={{ display: 'block', fontSize: '0.72rem', fontWeight: 800, color: '#FFFFFF', marginBottom: '4px' }}>
                  Casa de Festas (Negócio) *
                </label>
                <Select
                  value={questionVenueIdInput}
                  onChange={(e) => setQuestionVenueIdInput(e.target.value)}
                  className="adm-input"
                  style={{ width: '100%', height: '38px', borderRadius: '8px', fontSize: '0.80rem', cursor: 'pointer' }}
                >
                  <option value="all">Todas as Casas / Negócios</option>
                  {venues.filter(v => v.active !== false).map(v => (
                    <option key={v.id} value={v.id}>
                      {v.name}
                    </option>
                  ))}
                </Select>
              </div>

              <div>
                <label style={{ display: 'block', fontSize: '0.72rem', fontWeight: 800, color: '#FFFFFF', marginBottom: '4px' }}>
                  Descrição / Objetivo (Opcional)
                </label>
                <input
                  type="text"
                  value={questionDescInput}
                  onChange={(e) => setQuestionDescInput(e.target.value)}
                  placeholder="Ex: Avalia urgência e maturidade comercial"
                  className="adm-input"
                  style={{ width: '100%', height: '38px', borderRadius: '8px', fontSize: '0.80rem' }}
                />
              </div>

              <div>
                <label style={{ display: 'block', fontSize: '0.72rem', fontWeight: 800, color: '#FFFFFF', marginBottom: '6px' }}>
                  Opções por Situação:
                </label>
                <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                  {questionOptionsInput.map((opt, idx) => {
                    const conf = ICP_SITUATION_CONFIG[opt.situation];
                    return (
                      <div key={opt.situation} style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                        <span style={{ fontSize: '0.66rem', fontWeight: 800, color: conf.color, width: '70px', flexShrink: 0 }}>
                          {conf.label} ({conf.points}%):
                        </span>
                        <input
                          type="text"
                          required
                          value={opt.label}
                          onChange={(e) => {
                            const val = e.target.value;
                            setQuestionOptionsInput(prev => prev.map((p, i) => i === idx ? { ...p, label: val } : p));
                          }}
                          placeholder={`Resposta ${conf.label.toLowerCase()}...`}
                          className="adm-input"
                          style={{ flex: 1, height: '34px', borderRadius: '6px', fontSize: '0.76rem' }}
                        />
                      </div>
                    );
                  })}
                </div>
              </div>

              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px', marginTop: '6px' }}>
                <button
                  type="button"
                  onClick={() => setIsAddingQuestionModalOpen(false)}
                  className="adm-btn-secondary"
                  style={{ padding: '6px 14px', borderRadius: '6px', fontSize: '0.74rem' }}
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  className="adm-btn-primary"
                  style={{ padding: '6px 18px', borderRadius: '6px', fontSize: '0.74rem', fontWeight: 800 }}
                >
                  Salvar Pergunta
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ── MODAL 3: MIGRAÇÃO DE LEADS AO DESMARCAR ETAPA DE ENTRADA ── */}
      {isMigrateEntryLeadsModalOpen && (
        <div style={{
          position: 'fixed',
          inset: 0,
          background: 'rgba(0, 0, 0, 0.85)',
          backdropFilter: 'blur(8px)',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          zIndex: 9999,
          padding: '20px',
        }}>
          <div style={{
            background: '#141118',
            border: '1.5px solid rgba(234, 179, 8, 0.4)',
            borderRadius: '20px',
            maxWidth: '520px',
            width: '100%',
            padding: '24px',
            display: 'flex',
            flexDirection: 'column',
            gap: '16px',
            boxShadow: '0 24px 64px rgba(0,0,0,0.9)',
          }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
              <div style={{ width: '38px', height: '38px', borderRadius: '10px', background: 'rgba(234, 179, 8, 0.15)', display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#EAB308', flexShrink: 0 }}>
                <AlertTriangle size={20} />
              </div>
              <div>
                <h3 style={{ fontSize: '1.05rem', fontWeight: 900, color: '#FFFFFF', margin: 0 }}>
                  Mover Leads da Etapa de Entrada
                </h3>
                <p style={{ fontSize: '0.74rem', color: '#9E988D', margin: '2px 0 0 0' }}>
                  Existem <strong>{leadsInEntryStage.length} lead(s)</strong> atualmente na Etapa de Entrada.
                </p>
              </div>
            </div>

            <p style={{ fontSize: '0.76rem', color: '#D3E0EA', lineHeight: 1.45, margin: 0 }}>
              Para desativar a <em>Etapa de leads de entrada</em> sem perder esses contatos, escolha para qual etapa do funil eles serão movidos automaticamente:
            </p>

            <div>
              <label style={{ display: 'block', fontSize: '0.72rem', fontWeight: 800, color: '#FFFFFF', marginBottom: '6px' }}>
                Etapa de Destino:
              </label>
              <Select
                value={migrationTargetStageId}
                onChange={(e) => setMigrationTargetStageId(e.target.value)}
                style={{
                  width: '100%',
                  background: 'var(--adm-bg-input)',
                  border: '1px solid var(--adm-border)',
                  borderRadius: '10px',
                  color: 'var(--adm-text-title)',
                  fontSize: '0.82rem',
                  padding: '10px 12px',
                  outline: 'none',
                }}
              >
                {stages.filter(s => s.id !== 'new_lead' && s.id !== 'onboarding' && !s.name.toLowerCase().includes('entrada')).map(s => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </Select>
            </div>

            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'flex-end', gap: '10px', marginTop: '6px' }}>
              <button
                type="button"
                onClick={() => setIsMigrateEntryLeadsModalOpen(false)}
                className="adm-btn-secondary"
                style={{ padding: '8px 16px', borderRadius: '8px', fontSize: '0.76rem', fontWeight: 700 }}
              >
                Cancelar
              </button>
              <button
                type="button"
                onClick={handleConfirmMigrationAndDisableEntry}
                className="adm-btn-primary"
                style={{ padding: '8px 18px', borderRadius: '8px', fontSize: '0.76rem', fontWeight: 800, background: '#EAB308', borderColor: '#EAB308', color: '#000000' }}
              >
                Mover Leads e Desativar
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ── CUSTOM FUNNEL DATA (PACKAGES, PAYMENTS, TAGS & FIELDS) MODAL ── */}
      {isCustomDataModalOpen && (
        <div style={{
          position: 'fixed',
          top: 0,
          left: 0,
          right: 0,
          bottom: 0,
          background: 'rgba(0, 0, 0, 0.75)',
          backdropFilter: 'blur(6px)',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          zIndex: 9999,
          padding: '20px',
        }}>
          <div style={{
            background: 'var(--adm-bg-card)',
            border: '1px solid var(--adm-border)',
            borderRadius: '16px',
            width: '780px',
            maxWidth: '95vw',
            height: '620px',
            maxHeight: '90vh',
            display: 'flex',
            flexDirection: 'column',
            boxShadow: '0 24px 48px rgba(0, 0, 0, 0.5)',
            overflow: 'hidden',
          }}>
            {/* Modal Header */}
            <div style={{
              padding: '16px 20px',
              borderBottom: '1px solid var(--adm-border)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              background: 'var(--adm-bg-elevated)',
              flexShrink: 0,
            }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                <div style={{
                  width: '36px',
                  height: '36px',
                  borderRadius: '10px',
                  background: 'rgba(212, 175, 55, 0.15)',
                  border: '1px solid rgba(212, 175, 55, 0.35)',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  color: '#D4AF37',
                }}>
                  <Sliders size={18} />
                </div>
                <div>
                  <h3 style={{ fontSize: '1rem', fontWeight: 900, color: 'var(--adm-text-title)', margin: 0 }}>
                    {customDataModalView === 'hub' && 'Gerenciador de Campos & Tags'}
                    {customDataModalView === 'tags' && 'Tags Recomendadas & Permissões'}
                    {customDataModalView === 'loss' && 'Motivos de perda'}
                    {customDataModalView === 'add_field' && 'Novo Campo Personalizado'}
                    {customDataModalView === 'edit_field' && 'Editar Campo Personalizado'}
                  </h3>
                  <p style={{ fontSize: '0.72rem', color: 'var(--adm-text-muted)', margin: '2px 0 0 0' }}>
                    {customDataModalView === 'hub' && 'Gerencie as tags recomendadas e campos customizados exclusivos para este funil.'}
                    {customDataModalView === 'tags' && 'Tags pré-configuradas e permissões de etiquetagem dos leads.'}
                    {customDataModalView === 'loss' && 'As opções que aparecem quando um lead deste funil é marcado como perdido.'}
                    {(customDataModalView === 'add_field' || customDataModalView === 'edit_field') && 'Defina o nome, seção de exibição e tipo do campo.'}
                  </p>
                </div>
              </div>

              <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                {customDataModalView !== 'hub' && (
                  <button
                    type="button"
                    onClick={() => {
                      setCustomDataModalView('hub');
                      setEditingFieldId(null);
                      setNewFieldLabel('');
                      setNewFieldOptions('');
                    }}
                    style={{
                      background: 'rgba(255, 255, 255, 0.06)',
                      border: '1px solid var(--adm-border)',
                      color: 'var(--adm-text-title)',
                      borderRadius: '8px',
                      padding: '6px 12px',
                      fontSize: '0.74rem',
                      fontWeight: 700,
                      cursor: 'pointer',
                      display: 'flex',
                      alignItems: 'center',
                      gap: '5px',
                    }}
                  >
                    <ArrowLeft size={13} />
                    <span>Voltar ao Hub</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => {
                    setIsCustomDataModalOpen(false);
                    setCustomDataModalView('hub');
                    setEditingFieldId(null);
                  }}
                  style={{ background: 'transparent', border: 'none', color: 'var(--adm-text-muted)', cursor: 'pointer', padding: '4px' }}
                >
                  <X size={18} />
                </button>
              </div>
            </div>

            {/* Modal Body */}
            <div style={{ padding: '20px', overflowY: 'auto', flex: 1, display: 'flex', flexDirection: 'column', gap: '16px' }}>
              
              {/* ── VIEW: HUB PRINCIPAL ── */}
              {customDataModalView === 'hub' && (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>
                  
                  {/* Seção 1: Tags Recomendadas do Funil */}
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                      <span style={{ fontSize: '0.72rem', fontWeight: 800, color: 'var(--adm-text-muted)', textTransform: 'uppercase', letterSpacing: '0.5px' }}>
                        Tags do Funil
                      </span>
                      <span style={{ fontSize: '0.68rem', color: 'var(--adm-text-muted)' }}>Classificação</span>
                    </div>

                    <div style={{ display: 'grid', gridTemplateColumns: '1fr', gap: '10px' }}>
                      {/* Card Tags Recomendadas */}
                      <div style={{
                        background: 'var(--adm-bg-input)',
                        border: '1px solid var(--adm-border)',
                        borderRadius: '12px',
                        padding: '14px',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        gap: '12px',
                      }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
                          <div style={{
                            width: '36px',
                            height: '36px',
                            borderRadius: '8px',
                            background: 'rgba(212, 175, 55, 0.15)',
                            color: '#D4AF37',
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                            flexShrink: 0,
                          }}>
                            <Tag size={18} />
                          </div>
                          <div>
                            <div style={{ fontSize: '0.84rem', fontWeight: 800, color: 'var(--adm-text-title)' }}>
                              Tags Recomendadas & Permissões
                            </div>
                            <div style={{ fontSize: '0.72rem', color: 'var(--adm-text-muted)', marginTop: '2px' }}>
                              {predefinedTags.length} tags ativas • {allowCollaboratorsCreateTags ? 'Criação livre permitida' : 'Apenas tags predefinidas'}
                            </div>
                          </div>
                        </div>

                        <button
                          type="button"
                          onClick={() => setCustomDataModalView('tags')}
                          style={{
                            background: 'var(--adm-bg-card)',
                            border: '1px solid var(--adm-border)',
                            color: '#D4AF37',
                            borderRadius: '7px',
                            padding: '7px 14px',
                            fontSize: '0.74rem',
                            fontWeight: 700,
                            cursor: 'pointer',
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                            gap: '5px',
                            transition: 'background-color 0.15s ease, border-color 0.15s ease, color 0.15s ease, box-shadow 0.15s ease, opacity 0.15s ease, transform 0.15s ease',
                          }}
                          onMouseEnter={(e) => e.currentTarget.style.borderColor = '#D4AF37'}
                          onMouseLeave={(e) => e.currentTarget.style.borderColor = 'var(--adm-border)'}
                        >
                          <Settings size={13} />
                          <span>Configurar Tags</span>
                        </button>
                      </div>
                    </div>
                  </div>

                  {/* Seção: Motivos de perda */}
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '10px', borderTop: '1px solid var(--adm-border)', paddingTop: '16px' }}>
                    <div style={{ background: 'var(--adm-bg-input)', border: '1px solid var(--adm-border)', borderRadius: '12px', padding: '14px', display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '12px' }}>
                      <div>
                        <div style={{ fontSize: '0.84rem', fontWeight: 800, color: 'var(--adm-text-title)' }}>Motivos de perda</div>
                        <div style={{ fontSize: '0.72rem', color: 'var(--adm-text-muted)', marginTop: '2px' }}>
                          {lossReasons.length} opç{lossReasons.length === 1 ? 'ão' : 'ões'} ao marcar um lead como perdido
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => setCustomDataModalView('loss')}
                        style={{ background: 'var(--adm-bg-card)', border: '1px solid var(--adm-border)', color: 'var(--adm-text-title)', borderRadius: '7px', padding: '7px 14px', fontSize: '0.74rem', fontWeight: 700, cursor: 'pointer', display: 'flex', alignItems: 'center', gap: '5px' }}
                      >
                        <Settings size={13} />
                        <span>Configurar</span>
                      </button>
                    </div>
                  </div>

                                    {/* Seção: Campos Nativos do Lead (Visibilidade) */}
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '10px', borderTop: '1px solid var(--adm-border)', paddingTop: '16px' }}>
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                      <div>
                        <div style={{ fontSize: '0.72rem', fontWeight: 800, color: 'var(--adm-text-muted)', textTransform: 'uppercase', letterSpacing: '0.5px' }}>
                          Campos Nativos do Lead (Visibilidade)
                        </div>
                        <div style={{ fontSize: '0.70rem', color: 'var(--adm-text-muted)', marginTop: '2px' }}>
                          Defina quais campos padrão devem ser visíveis ou ocultados nos leads deste funil.
                        </div>
                      </div>
                    </div>

                    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))', gap: '10px' }}>
                      {/* Campo: Temperatura */}
                      {(() => {
                        const isHidden = hiddenFieldKeys.includes('temperature');
                        return (
                          <div style={{
                            background: 'var(--adm-bg-input)',
                            border: `1px solid ${isHidden ? 'var(--adm-border)' : 'rgba(239, 68, 68, 0.25)'}`,
                            borderRadius: '10px',
                            padding: '12px 14px',
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'space-between',
                            gap: '12px',
                            opacity: isHidden ? 0.65 : 1,
                            transition: 'background-color 0.15s ease, border-color 0.15s ease, color 0.15s ease, box-shadow 0.15s ease, opacity 0.15s ease, transform 0.15s ease',
                          }}>
                            <div style={{ display: 'flex', alignItems: 'center', gap: '10px', minWidth: 0 }}>
                              <div style={{
                                width: '32px',
                                height: '32px',
                                borderRadius: '8px',
                                background: isHidden ? 'rgba(255, 255, 255, 0.05)' : 'rgba(239, 68, 68, 0.12)',
                                color: isHidden ? 'var(--adm-text-muted)' : '#EF4444',
                                display: 'flex',
                                alignItems: 'center',
                                justifyContent: 'center',
                                flexShrink: 0,
                              }}>
                                <Thermometer size={16} />
                              </div>
                              <div style={{ minWidth: 0 }}>
                                <div style={{ fontSize: '0.80rem', fontWeight: 800, color: 'var(--adm-text-title)' }}>
                                  Temperatura do Lead
                                </div>
                                <div style={{ fontSize: '0.68rem', color: 'var(--adm-text-muted)', marginTop: '2px' }}>
                                  Classificação (Frio, Morno, Quente)
                                </div>
                              </div>
                            </div>

                            <button
                              type="button"
                              onClick={() => handleToggleFieldVisibility('temperature')}
                              style={{
                                background: isHidden ? 'rgba(255, 255, 255, 0.06)' : 'rgba(16, 185, 129, 0.15)',
                                border: `1px solid ${isHidden ? 'var(--adm-border)' : 'rgba(16, 185, 129, 0.3)'}`,
                                color: isHidden ? 'var(--adm-text-muted)' : '#10B981',
                                borderRadius: '6px',
                                padding: '6px 10px',
                                fontSize: '0.70rem',
                                fontWeight: 800,
                                cursor: 'pointer',
                                display: 'flex',
                                alignItems: 'center',
                                gap: '5px',
                                flexShrink: 0,
                                transition: 'background-color 0.15s ease, border-color 0.15s ease, color 0.15s ease, box-shadow 0.15s ease, opacity 0.15s ease, transform 0.15s ease',
                              }}
                            >
                              {isHidden ? (
                                <>
                                  <EyeOff size={13} />
                                  <span>Oculto</span>
                                </>
                              ) : (
                                <>
                                  <Eye size={13} />
                                  <span>Visível</span>
                                </>
                              )}
                            </button>
                          </div>
                        );
                      })()}

                      {/* Campo: Cartão de Crédito */}
                      {(() => {
                        const isHidden = hiddenFieldKeys.includes('hasCreditCard');
                        return (
                          <div style={{
                            background: 'var(--adm-bg-input)',
                            border: `1px solid ${isHidden ? 'var(--adm-border)' : 'rgba(var(--brand-rgb, 59, 130, 246), 0.25)'}`,
                            borderRadius: '10px',
                            padding: '12px 14px',
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'space-between',
                            gap: '12px',
                            opacity: isHidden ? 0.65 : 1,
                            transition: 'background-color 0.15s ease, border-color 0.15s ease, color 0.15s ease, box-shadow 0.15s ease, opacity 0.15s ease, transform 0.15s ease',
                          }}>
                            <div style={{ display: 'flex', alignItems: 'center', gap: '10px', minWidth: 0 }}>
                              <div style={{
                                width: '32px',
                                height: '32px',
                                borderRadius: '8px',
                                background: isHidden ? 'rgba(255, 255, 255, 0.05)' : 'rgba(var(--brand-rgb, 59, 130, 246), 0.12)',
                                color: isHidden ? 'var(--adm-text-muted)' : 'var(--brand, #3B82F6)',
                                display: 'flex',
                                alignItems: 'center',
                                justifyContent: 'center',
                                flexShrink: 0,
                              }}>
                                <CreditCard size={16} />
                              </div>
                              <div style={{ minWidth: 0 }}>
                                <div style={{ fontSize: '0.80rem', fontWeight: 800, color: 'var(--adm-text-title)' }}>
                                  Cartão de Crédito
                                </div>
                                <div style={{ fontSize: '0.68rem', color: 'var(--adm-text-muted)', marginTop: '2px' }}>
                                  Possui cartão para parcelamento
                                </div>
                              </div>
                            </div>

                            <button
                              type="button"
                              onClick={() => handleToggleFieldVisibility('hasCreditCard')}
                              style={{
                                background: isHidden ? 'rgba(255, 255, 255, 0.06)' : 'rgba(16, 185, 129, 0.15)',
                                border: `1px solid ${isHidden ? 'var(--adm-border)' : 'rgba(16, 185, 129, 0.3)'}`,
                                color: isHidden ? 'var(--adm-text-muted)' : '#10B981',
                                borderRadius: '6px',
                                padding: '6px 10px',
                                fontSize: '0.70rem',
                                fontWeight: 800,
                                cursor: 'pointer',
                                display: 'flex',
                                alignItems: 'center',
                                gap: '5px',
                                flexShrink: 0,
                                transition: 'background-color 0.15s ease, border-color 0.15s ease, color 0.15s ease, box-shadow 0.15s ease, opacity 0.15s ease, transform 0.15s ease',
                              }}
                            >
                              {isHidden ? (
                                <>
                                  <EyeOff size={13} />
                                  <span>Oculto</span>
                                </>
                              ) : (
                                <>
                                  <Eye size={13} />
                                  <span>Visível</span>
                                </>
                              )}
                            </button>
                          </div>
                        );
                      })()}
                    </div>
                  </div>

                  {/* Seção 2: Campos Personalizados por Seção */}
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '10px', borderTop: '1px solid var(--adm-border)', paddingTop: '16px' }}>
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                      <div>
                        <div style={{ fontSize: '0.72rem', fontWeight: 800, color: 'var(--adm-text-muted)', textTransform: 'uppercase', letterSpacing: '0.5px' }}>
                          Campos Personalizados do Lead
                        </div>
                        <div style={{ fontSize: '0.70rem', color: 'var(--adm-text-muted)', marginTop: '2px' }}>
                          Organizados em seções prioritárias, festa, contratante ou seções personalizadas.
                        </div>
                      </div>

                      <button
                        type="button"
                        onClick={() => {
                          setNewFieldLabel('');
                          setNewFieldType('text');
                          setNewFieldSection('priority');
                          setNewCustomSectionName('');
                          setNewFieldOptions('');
                          setEditingFieldId(null);
                          setCustomDataModalView('add_field');
                        }}
                        style={{
                          background: 'var(--adm-accent)',
                          color: 'var(--brand-on, #fff)',
                          border: 'none',
                          borderRadius: '8px',
                          padding: '7px 14px',
                          fontSize: '0.76rem',
                          fontWeight: 800,
                          cursor: 'pointer',
                          display: 'flex',
                          alignItems: 'center',
                          gap: '6px',
                          boxShadow: '0 4px 12px rgba(var(--brand-rgb, 20, 169, 215), 0.25)',
                        }}
                      >
                        <Plus size={14} />
                        <span>Adicionar Novo Campo</span>
                      </button>
                    </div>

                    {customFields.length === 0 ? (
                      <div style={{
                        padding: '30px 20px',
                        background: 'var(--adm-bg-input)',
                        border: '1px dashed var(--adm-border)',
                        borderRadius: '12px',
                        textAlign: 'center',
                        color: 'var(--adm-text-muted)',
                        fontSize: '0.78rem',
                        display: 'flex',
                        flexDirection: 'column',
                        alignItems: 'center',
                        gap: '8px',
                      }}>
                        <FileText size={28} color="var(--adm-text-muted)" style={{ opacity: 0.6 }} />
                        <span>Nenhum campo personalizado cadastrado para este funil.</span>
                        <span style={{ fontSize: '0.72rem', opacity: 0.7 }}>Clique em "+ Adicionar Novo Campo" para criar campos sob medida.</span>
                      </div>
                    ) : (
                      <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                        {customFields.map((field) => {
                          const sectionName = 
                            field.section === 'party_data' || field.section === 'event' ? 'Dados da Festa / Evento' :
                            field.section === 'contractor' || field.section === 'contact' ? 'Contratante & Aniversariante' :
                            field.section === 'custom' ? (field.customSectionName || 'Seção Personalizada') :
                            field.section === 'origin' ? 'Aba Origem (tráfego)' :
                            'Campos Prioritários';

                          const typeName = 
                            field.type === 'todo' ? 'Checklist' :
                            field.type === 'long_text' ? 'Texto longo' :
                            field.type === 'date' ? 'Data' :
                            field.type === 'number' ? 'Número' :
                            field.type === 'select' ? 'Seleção Única' :
                            field.type === 'multi_select' ? 'Seleção Múltipla' :
                            'Texto';

                          return (
                            <div
                              key={field.id}
                              style={{
                                background: 'var(--adm-bg-input)',
                                border: '1px solid var(--adm-border)',
                                borderRadius: '10px',
                                padding: '10px 14px',
                                display: 'flex',
                                alignItems: 'center',
                                justifyContent: 'space-between',
                                gap: '12px',
                              }}
                            >
                              <div style={{ display: 'flex', alignItems: 'center', gap: '12px', minWidth: 0 }}>
                                <div style={{
                                  width: '32px',
                                  height: '32px',
                                  borderRadius: '8px',
                                  background: 'var(--adm-bg-card)',
                                  border: '1px solid var(--adm-border)',
                                  display: 'flex',
                                  alignItems: 'center',
                                  justifyContent: 'center',
                                  color: 'var(--adm-accent)',
                                  flexShrink: 0,
                                }}>
                                  {field.type === 'todo' ? <CheckSquare size={15} /> :
                                   field.type === 'date' ? <Calendar size={15} /> :
                                   field.type === 'number' ? <Hash size={15} /> :
                                   field.type === 'select' || field.type === 'multi_select' ? <ListFilter size={15} /> :
                                   <Type size={15} />}
                                </div>

                                <div style={{ minWidth: 0 }}>
                                  <div style={{ fontSize: '0.82rem', fontWeight: 800, color: 'var(--adm-text-title)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                                    {field.label}
                                  </div>
                                  <div style={{ display: 'flex', alignItems: 'center', gap: '6px', marginTop: '3px', flexWrap: 'wrap' }}>
                                    <span style={{
                                      fontSize: '0.64rem',
                                      fontWeight: 700,
                                      padding: '1px 6px',
                                      borderRadius: '4px',
                                      background: 'rgba(var(--brand-rgb, 20, 169, 215), 0.15)',
                                      color: 'var(--brand, #14A9D7)',
                                    }}>
                                      {sectionName}
                                    </span>
                                    <span style={{
                                      fontSize: '0.64rem',
                                      fontWeight: 600,
                                      padding: '1px 6px',
                                      borderRadius: '4px',
                                      background: 'rgba(255, 255, 255, 0.06)',
                                      color: 'var(--adm-text-muted)',
                                    }}>
                                      {typeName}
                                    </span>
                                    {field.options && field.options.length > 0 && (
                                      <span style={{ fontSize: '0.64rem', color: 'var(--adm-text-muted)' }}>
                                        ({field.options.length} opções: {field.options.slice(0, 3).join(', ')}{field.options.length > 3 ? '...' : ''})
                                      </span>
                                    )}
                                  </div>
                                </div>
                              </div>

                              <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexShrink: 0 }}>
                                <button
                                  type="button"
                                  onClick={() => {
                                    setEditingFieldId(field.id);
                                    setNewFieldLabel(field.label);
                                    setNewFieldType(field.type);
                                    setNewFieldSection(field.section || 'priority');
                                    setNewCustomSectionName(field.customSectionName || '');
                                    setNewFieldOptions(field.options ? field.options.join(', ') : '');
                                    setCustomDataModalView('edit_field');
                                  }}
                                  style={{
                                    background: 'var(--adm-bg-card)',
                                    border: '1px solid var(--adm-border)',
                                    color: 'var(--adm-text-title)',
                                    borderRadius: '6px',
                                    padding: '5px 10px',
                                    fontSize: '0.70rem',
                                    fontWeight: 700,
                                    cursor: 'pointer',
                                    display: 'flex',
                                    alignItems: 'center',
                                    gap: '4px',
                                  }}
                                >
                                  <Edit2 size={11} />
                                  <span>Editar</span>
                                </button>

                                <button
                                  type="button"
                                  onClick={async () => {
                                    // só existe no banco o que já foi salvo: conta os leads do funil com valor neste campo
                                    const saved = (activeFunnel?.customFields || []).some(f => f.id === field.id);
                                    let count: number | null = 0;
                                    if (saved && activeFunnel) { try { count = await funnelFieldService.countValues(activeFunnel.id, field.id); } catch { count = null; } }
                                    const aviso = count === null ? 'Não consegui contar os leads. Ao salvar, o campo e todos os valores dele neste funil serão apagados de vez.'
                                      : count > 0 ? `${count} lead(s) deste funil têm valor neste campo. Ao salvar, o campo e esses valores serão apagados de vez, sem como recuperar.`
                                      : 'Ao salvar, o campo some deste funil.';
                                    setPendingDelete({ title: 'Apagar campo', itemName: field.label, message: `Apagar o campo "${field.label}"? ${aviso} Outros funis não são afetados.`, run: () => setCustomFields(prev => prev.filter(f => f.id !== field.id)) });
                                  }}
                                  style={{
                                    background: 'transparent',
                                    border: 'none',
                                    color: '#EF4444',
                                    cursor: 'pointer',
                                    padding: '6px',
                                    display: 'flex',
                                    alignItems: 'center',
                                  }}
                                  title="Remover campo"
                                >
                                  <Trash2 size={13} />
                                </button>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                </div>
              )}

              {/* ── VIEW: TAGS RECOMENDADAS ── */}
              {customDataModalView === 'tags' && (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
                  {/* Permissão de criação livre de tags */}
                  <div style={{
                    background: 'var(--adm-bg-card)',
                    border: '1px solid var(--adm-border)',
                    borderRadius: '10px',
                    padding: '12px 14px',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: '12px',
                  }}>
                    <div>
                      <div style={{ fontSize: '0.78rem', fontWeight: 800, color: 'var(--adm-text-title)' }}>
                        Permitir que colaboradores criem novas tags livres
                      </div>
                      <div style={{ fontSize: '0.68rem', color: 'var(--adm-text-muted)', marginTop: '2px' }}>
                        Se desativado, os colaboradores só poderão vincular as tags cadastradas nesta lista de configuração.
                      </div>
                    </div>
                    <Switch size="sm" checked={allowCollaboratorsCreateTags} onChange={(e) => setAllowCollaboratorsCreateTags(e.target.checked)} />
                  </div>

                  {/* Input de Adicionar Tag */}
                  <div style={{ display: 'flex', gap: '8px' }}>
                    <input
                      type="text"
                      placeholder="Nome da tag (ex: VIP, Degustação Agendada)..."
                      value={newTagInput}
                      onChange={(e) => setNewTagInput(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' && newTagInput.trim()) {
                          if (!predefinedTags.includes(newTagInput.trim())) {
                            setPredefinedTags(prev => [...prev, newTagInput.trim()]);
                          }
                          setNewTagInput('');
                        }
                      }}
                      style={{
                        flex: 1,
                        background: 'var(--adm-bg-input)',
                        border: '1px solid var(--adm-border)',
                        borderRadius: '8px',
                        padding: '8px 12px',
                        color: 'var(--adm-text-title)',
                        fontSize: '0.80rem',
                        outline: 'none',
                      }}
                    />
                    <button
                      type="button"
                      onClick={() => {
                        if (newTagInput.trim() && !predefinedTags.includes(newTagInput.trim())) {
                          setPredefinedTags(prev => [...prev, newTagInput.trim()]);
                          setNewTagInput('');
                        }
                      }}
                      style={{
                        background: 'var(--adm-accent)',
                        color: 'var(--brand-on, #fff)',
                        border: 'none',
                        borderRadius: '8px',
                        padding: '8px 16px',
                        fontSize: '0.78rem',
                        fontWeight: 800,
                        cursor: 'pointer',
                        display: 'flex',
                        alignItems: 'center',
                        gap: '6px',
                      }}
                    >
                      <Plus size={14} />
                      <span>Adicionar</span>
                    </button>
                  </div>

                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px' }}>
                    {predefinedTags.map((t, idx) => (
                      <span
                        key={idx}
                        style={{
                          background: 'var(--adm-bg-input)',
                          border: '1px solid var(--adm-border)',
                          borderRadius: '8px',
                          padding: '6px 12px',
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: '8px',
                          fontSize: '0.78rem',
                          fontWeight: 700,
                          color: 'var(--adm-text-title)',
                        }}
                      >
                        <Tag size={13} color="var(--adm-accent)" />
                        <span>{t}</span>
                        <button
                          type="button"
                          onClick={() => setPendingDelete({ title: 'Apagar tag', itemName: t, run: () => setPredefinedTags(prev => prev.filter((_, i) => i !== idx)) })}
                          style={{ background: 'transparent', border: 'none', color: 'var(--adm-text-muted)', cursor: 'pointer', padding: 0 }}
                          title="Remover tag"
                        >
                          <X size={13} />
                        </button>
                      </span>
                    ))}
                    {predefinedTags.length === 0 && (
                      <div style={{ padding: '24px', textAlign: 'center', color: 'var(--adm-text-muted)', fontSize: '0.78rem', width: '100%' }}>
                        Nenhuma tag cadastrada para este funil.
                      </div>
                    )}
                  </div>
                </div>
              )}

              {/* ── VIEW: MOTIVOS DE PERDA ── */}
              {customDataModalView === 'loss' && (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
                  <div style={{ fontSize: '0.74rem', color: 'var(--adm-text-muted)', lineHeight: 1.5 }}>
                    Ao perder um lead, a equipe escolhe uma destas opções ou escreve o que aconteceu (um dos dois basta). Os relatórios agrupam pelas opções.
                  </div>
                  <div style={{ display: 'flex', gap: '8px' }}>
                    <input
                      type="text"
                      placeholder="Novo motivo (ex.: Preço acima do esperado)..."
                      value={newLossInput}
                      onChange={(e) => setNewLossInput(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          const v = newLossInput.trim();
                          if (v && !lossReasons.includes(v)) setLossReasons(prev => [...prev, v]);
                          setNewLossInput('');
                        }
                      }}
                      style={{ flex: 1, background: 'var(--adm-bg-input)', border: '1px solid var(--adm-border)', borderRadius: '8px', padding: '8px 12px', color: 'var(--adm-text-title)', fontSize: '0.80rem', outline: 'none' }}
                    />
                    <button
                      type="button"
                      onClick={() => {
                        const v = newLossInput.trim();
                        if (v && !lossReasons.includes(v)) setLossReasons(prev => [...prev, v]);
                        setNewLossInput('');
                      }}
                      style={{ background: 'var(--adm-accent)', color: 'var(--brand-on, #fff)', border: 'none', borderRadius: '8px', padding: '8px 16px', fontSize: '0.78rem', fontWeight: 800, cursor: 'pointer', display: 'flex', alignItems: 'center', gap: '6px' }}
                    >
                      <Plus size={14} />
                      <span>Adicionar</span>
                    </button>
                  </div>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                    {lossReasons.map((r, idx) => (
                      <div key={`${r}-${idx}`} style={{ display: 'flex', alignItems: 'center', gap: '8px', background: 'var(--adm-bg-input)', border: '1px solid var(--adm-border)', borderRadius: '8px', padding: '6px 8px 6px 12px' }}>
                        <input
                          type="text"
                          value={r}
                          onChange={(e) => setLossReasons(prev => prev.map((x, i) => (i === idx ? e.target.value : x)))}
                          style={{ flex: 1, minWidth: 0, background: 'transparent', border: 'none', outline: 'none', color: 'var(--adm-text-title)', fontSize: '0.8rem', fontWeight: 600 }}
                        />
                        <button type="button" title="Mover para cima" disabled={idx === 0}
                          onClick={() => setLossReasons(prev => { const n = [...prev]; [n[idx - 1], n[idx]] = [n[idx], n[idx - 1]]; return n; })}
                          style={{ background: 'transparent', border: 'none', color: 'var(--adm-text-muted)', cursor: idx === 0 ? 'default' : 'pointer', opacity: idx === 0 ? 0.3 : 1, padding: 2 }}>
                          <ArrowUp size={14} />
                        </button>
                        <button type="button" title="Mover para baixo" disabled={idx === lossReasons.length - 1}
                          onClick={() => setLossReasons(prev => { const n = [...prev]; [n[idx + 1], n[idx]] = [n[idx], n[idx + 1]]; return n; })}
                          style={{ background: 'transparent', border: 'none', color: 'var(--adm-text-muted)', cursor: idx === lossReasons.length - 1 ? 'default' : 'pointer', opacity: idx === lossReasons.length - 1 ? 0.3 : 1, padding: 2 }}>
                          <ArrowDown size={14} />
                        </button>
                        <button type="button" title="Remover motivo"
                          onClick={() => setPendingDelete({ title: 'Apagar motivo de perda', itemName: r, run: () => setLossReasons(prev => prev.filter((_, i) => i !== idx)) })}
                          style={{ background: 'transparent', border: 'none', color: 'var(--adm-text-muted)', cursor: 'pointer', padding: 2 }}>
                          <X size={14} />
                        </button>
                      </div>
                    ))}
                    {lossReasons.length === 0 && (
                      <div style={{ padding: '18px', textAlign: 'center', color: 'var(--adm-text-muted)', fontSize: '0.78rem' }}>
                        Sem opções: a equipe só poderá escrever o motivo. Ao salvar, o funil volta a usar a lista padrão.
                      </div>
                    )}
                  </div>
                  <div>
                    <button type="button" onClick={() => setLossReasons(DEFAULT_LOSS_REASONS)}
                      style={{ background: 'var(--adm-bg-card)', border: '1px solid var(--adm-border)', color: 'var(--adm-text-title)', borderRadius: '8px', padding: '7px 14px', fontSize: '0.74rem', fontWeight: 700, cursor: 'pointer' }}>
                      Restaurar lista padrão
                    </button>
                  </div>
                </div>
              )}

              {/* ── VIEW: ADICIONAR / EDITAR CAMPO PERSONALIZADO ── */}
              {(customDataModalView === 'add_field' || customDataModalView === 'edit_field') && (
                <div style={{
                  background: 'var(--adm-bg-input)',
                  border: '1px solid var(--adm-border)',
                  borderRadius: '12px',
                  padding: '16px',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '14px',
                }}>
                  <div style={{ fontSize: '0.82rem', fontWeight: 800, color: 'var(--adm-text-title)' }}>
                    {editingFieldId ? 'Editar Campo' : 'Novo Campo Personalizado'}
                  </div>

                  {/* Nome do Campo */}
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
                    <label style={{ fontSize: '0.72rem', fontWeight: 700, color: 'var(--adm-text-muted)' }}>
                      Nome / Rótulo do Campo *
                    </label>
                    <input
                      type="text"
                      placeholder="Ex: Tema da Decoração, Data Limite, Estilo Musical..."
                      value={newFieldLabel}
                      onChange={(e) => setNewFieldLabel(e.target.value)}
                      style={{
                        background: 'var(--adm-bg-card)',
                        border: '1px solid var(--adm-border)',
                        borderRadius: '8px',
                        padding: '8px 12px',
                        color: 'var(--adm-text-title)',
                        fontSize: '0.78rem',
                        outline: 'none',
                      }}
                    />
                  </div>

                  {/* Seção Alvo e Tipo */}
                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px' }}>
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
                      <label style={{ fontSize: '0.72rem', fontWeight: 700, color: 'var(--adm-text-muted)' }}>
                        Seção de Exibição no Lead *
                      </label>
                      <Select
                        value={newFieldSection}
                        onChange={(e) => setNewFieldSection(e.target.value as FunnelCustomFieldSection)}
                        style={{
                          background: 'var(--adm-bg-card)',
                          border: '1px solid var(--adm-border)',
                          borderRadius: '8px',
                          padding: '8px 12px',
                          color: 'var(--adm-text-title)',
                          fontSize: '0.78rem',
                          outline: 'none',
                          cursor: 'pointer',
                        }}
                      >
                        <option value="priority">1. Campos Prioritários (Seção 1)</option>
                        <option value="party_data">2. Dados da Festa / Evento</option>
                        <option value="contractor">3. Contratante & Aniversariante</option>
                        <option value="custom">4. Seção Personalizada...</option>
                        <option value="origin">Aba Origem (tráfego pago)</option>
                      </Select>
                    </div>

                    <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
                      <label style={{ fontSize: '0.72rem', fontWeight: 700, color: 'var(--adm-text-muted)' }}>
                        Tipo de Dado *
                      </label>
                      <Select
                        value={newFieldType}
                        onChange={(e) => setNewFieldType(e.target.value as FunnelFieldType)}
                        style={{
                          background: 'var(--adm-bg-card)',
                          border: '1px solid var(--adm-border)',
                          borderRadius: '8px',
                          padding: '8px 12px',
                          color: 'var(--adm-text-title)',
                          fontSize: '0.78rem',
                          outline: 'none',
                          cursor: 'pointer',
                        }}
                      >
                        <option value="text">Texto Livre</option>
                        <option value="long_text">Texto longo</option>
                        <option value="date">Data (com Seletor)</option>
                        <option value="number">Número</option>
                        <option value="todo">Checklist (Pendente / Concluído)</option>
                        <option value="select">Seleção Única (Dropdown)</option>
                        <option value="multi_select">Seleção Múltipla (Pills)</option>
                      </Select>
                    </div>
                  </div>

                  {/* Nome da Seção Personalizada se custom */}
                  {newFieldSection === 'custom' && (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
                      <label style={{ fontSize: '0.72rem', fontWeight: 700, color: 'var(--adm-text-muted)' }}>
                        Nome da Seção Personalizada *
                      </label>
                      <input
                        type="text"
                        placeholder="Ex: Cerimonial & Assessoria, Fornecedores Extras..."
                        value={newCustomSectionName}
                        onChange={(e) => setNewCustomSectionName(e.target.value)}
                        style={{
                          background: 'var(--adm-bg-card)',
                          border: '1px solid var(--adm-border)',
                          borderRadius: '8px',
                          padding: '8px 12px',
                          color: 'var(--adm-text-title)',
                          fontSize: '0.78rem',
                          outline: 'none',
                        }}
                      />
                    </div>
                  )}

                  {/* Opções de Seleção */}
                  {(newFieldType === 'select' || newFieldType === 'multi_select') && (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
                      <label style={{ fontSize: '0.72rem', fontWeight: 700, color: 'var(--adm-text-muted)' }}>
                        Opções de Seleção (separadas por vírgula) *
                      </label>
                      <input
                        type="text"
                        placeholder="Ex: Clássico, Rústico, Neon, Balada Moderna, Princesa..."
                        value={newFieldOptions}
                        onChange={(e) => setNewFieldOptions(e.target.value)}
                        style={{
                          background: 'var(--adm-bg-card)',
                          border: '1px solid var(--adm-border)',
                          borderRadius: '8px',
                          padding: '8px 12px',
                          color: 'var(--adm-text-title)',
                          fontSize: '0.78rem',
                          outline: 'none',
                        }}
                      />
                    </div>
                  )}

                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'flex-end', gap: '8px', marginTop: '6px' }}>
                    <button
                      type="button"
                      onClick={() => {
                        setCustomDataModalView('hub');
                        setEditingFieldId(null);
                        setNewFieldLabel('');
                        setNewFieldOptions('');
                        setNewCustomSectionName('');
                      }}
                      style={{
                        background: 'transparent',
                        border: '1px solid var(--adm-border)',
                        color: 'var(--adm-text-muted)',
                        borderRadius: '8px',
                        padding: '8px 16px',
                        fontSize: '0.74rem',
                        fontWeight: 700,
                        cursor: 'pointer',
                      }}
                    >
                      Cancelar
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        if (!newFieldLabel.trim()) return;
                        const parsedOptions = (newFieldType === 'select' || newFieldType === 'multi_select')
                          ? newFieldOptions.split(',').map(s => s.trim()).filter(Boolean)
                          : undefined;

                        if (editingFieldId) {
                          setCustomFields(prev => prev.map(f => {
                            if (f.id === editingFieldId) {
                              return {
                                ...f,
                                label: newFieldLabel.trim(),
                                type: newFieldType,
                                section: newFieldSection,
                                customSectionName: newFieldSection === 'custom' ? newCustomSectionName.trim() : undefined,
                                options: parsedOptions,
                              };
                            }
                            return f;
                          }));
                        } else {
                          const createdField: FunnelCustomField = {
                            id: `field_${Date.now()}`,
                            label: newFieldLabel.trim(),
                            type: newFieldType,
                            section: newFieldSection,
                            customSectionName: newFieldSection === 'custom' ? newCustomSectionName.trim() : undefined,
                            options: parsedOptions,
                          };
                          setCustomFields(prev => [...prev, createdField]);
                        }

                        setEditingFieldId(null);
                        setNewFieldLabel('');
                        setNewFieldOptions('');
                        setNewCustomSectionName('');
                        setCustomDataModalView('hub');
                      }}
                      style={{
                        background: 'var(--adm-accent)',
                        color: 'var(--brand-on, #fff)',
                        border: 'none',
                        borderRadius: '8px',
                        padding: '8px 18px',
                        fontSize: '0.76rem',
                        fontWeight: 800,
                        cursor: 'pointer',
                      }}
                    >
                      {editingFieldId ? 'Salvar Alterações' : 'Criar Campo'}
                    </button>
                  </div>
                </div>
              )}

            </div>

            {/* Modal Footer */}
            <div style={{
              padding: '12px 20px',
              borderTop: '1px solid var(--adm-border)',
              background: 'var(--adm-bg-elevated)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'flex-end',
              flexShrink: 0,
            }}>
              <button
                type="button"
                onClick={() => {
                  setIsCustomDataModalOpen(false);
                  setCustomDataModalView('hub');
                  setEditingFieldId(null);
                }}
                style={{
                  background: 'var(--adm-accent)',
                  color: 'var(--brand-on, #fff)',
                  border: 'none',
                  borderRadius: '8px',
                  padding: '8px 24px',
                  fontSize: '0.78rem',
                  fontWeight: 800,
                  cursor: 'pointer',
                }}
              >
                Concluir
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ── FUNNEL DELETION & LEAD MIGRATION MODAL ── */}
      <AdminFunnelDeleteModal
        isOpen={isDeleteModalOpen}
        onClose={() => setIsDeleteModalOpen(false)}
        funnelToDelete={activeFunnel}
        availableFunnels={funnels}
        leads={leads}
        sources={sources}
        onConfirmDelete={handleDeleteFunnel}
      />
      {automationStage && (
        <div style={{ position: 'relative', zIndex: 11000 }}>
          <AutomationModal
            stage={automationStage}
            ownStages={stages}
            editing={Boolean(editingTriggerId)}
            types={editingTriggerId ? automationOptions(automationStage).filter(o => o.id === selectedTriggerType).map(o => ({ ...o, disabled: false })) : automationOptions(automationStage)}
            type={selectedTriggerType}
            onPickType={pickAutomationType}
            scheduleType={selectedScheduleType}
            onPickSchedule={setSelectedScheduleType}
            extraSchedules={extraSchedules}
            createContract={selectedCreateContract}
            onPickCreateContract={setSelectedCreateContract}
            funnels={funnels}
            targetFunnels={automationTargets(selectedTriggerType)}
            targetFunnelId={selectedTargetFunnelId}
            targetStageId={selectedTargetStageId}
            onPickFunnel={id => pickAutomationFunnel(selectedTriggerType, id)}
            onPickStage={setSelectedTargetStageId}
            fieldOptions={fieldOptions}
            requiredKeys={selectedRequiredKeys}
            onPickKeys={setSelectedRequiredKeys}
            agents={funnelAgents}
            agentId={selectedAgentId}
            onPickAgent={setSelectedAgentId}
            onClose={() => setActiveTriggerStageId(null)}
            onSave={() => handleSaveTrigger(automationStage.id)}
          />
        </div>
      )}
      {/* acima das janelas desta tela (campos, perguntas) */}
      <div style={{ position: 'relative', zIndex: 11000 }}>
        <AdminConfirmModal
          isOpen={Boolean(pendingDelete)}
          title={pendingDelete?.title}
          message={pendingDelete?.message || `Tem certeza que deseja apagar "${pendingDelete?.itemName}"?`}
          confirmText={pendingDelete?.confirmText}
          onClose={() => setPendingDelete(null)}
          onConfirm={() => { pendingDelete?.run(); setPendingDelete(null); }}
        />
      </div>
    </div>
  );
};
