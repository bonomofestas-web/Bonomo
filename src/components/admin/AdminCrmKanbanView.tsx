import { isPromotedPartner, PARTNER_REMOVAL_WARNING } from '../../utils/senderResolver';
import { limitReached, useLimitState } from '../../services/limitService';
import { SmartVenueLogo } from '../common/SmartVenueLogo';
import { FunnelRulesButton } from './aiAgents/FunnelRulesButton';
import { askUpgrade } from '../../utils/upgrade';
import { LiveCallBadge } from './calls/CallUI';
import { SERVICE_POST_SALE_STAGES, SERVICE_STAGES, serviceStages } from '../../utils/serviceDefaults';
import { bySegment } from '../../utils/segment';
import { canActOnAnyLead } from '../../utils/accessPermissions';
import { isRealReferralLead } from '../../utils/leadUtils';
import { useCloseOnOutside } from '../../hooks/useCloseOnOutside';
import { ClampRows } from '../ui/ClampRows';
import { useFunnelViews, applyFunnelView, viewForBoard } from './funnelViews/useFunnelViews';
import { isLinkedToParent } from '../../utils/funnelFamily';
import { viewFiltersOf, periodMatches, commitmentMatches, COMMITMENT_FILTER_OPTIONS } from './funnelViews/viewFilters';
import { DateRangeField, FunnelSummaryBar } from '../ui';
import { AgentBulkActions, AgentFunnelFilter, agentVisualOf, isAgentLead, BOT_COLOR, FormFillingLine, formFillingOf, type AgentFilterValue } from './aiAgents/AgentStatus';
import { useAgentSnapshot } from './aiAgents/agentStore';
import KanbanMoveAnimator, { markUserKanbanDrop } from './KanbanMoveAnimator';
import { isDemoAccount } from '../../demo/demoMode';
import { useIsMobile } from '../../hooks/useIsMobile';
import { MobileStageBar, useStageSwipe } from './kanban/MobileStageBar';
import { MobileSheet } from '../ui/MobileSheet';
import { KanbanColumnMore, KANBAN_COLUMN_INITIAL, KANBAN_COLUMN_STEP } from './KanbanColumnMore';
import { FunnelViewTabs } from './funnelViews/FunnelViewTabs';
import { LeadsTable } from './funnelViews/LeadsTable';
import { ModeSwitch, SegmentedControl, BulkActionBar, controlStyle, SubFunnelToggle } from './funnelViews/FunnelToolbar';
import { AdminLinkLeadsModal } from './AdminLinkLeadsModal';
import { DropdownMenu, SkeletonCards, SkeletonRows, WhenVisible } from '../ui';
import { useSwitching } from '../../hooks/useSwitching';
import { isUserDirector, isUserManager, canManageCommercial, collaboratorsOfVenues, funnelVenueIds } from '../../utils/accessPermissions';
import { Select } from '../ui';
import { animateList, pauseListAnimations } from '../../utils/animateList';
import { canCollaboratorSeeStage, isCollaboratorAssignedToLead } from '../../utils/funnelResponsibility';
import { headerPrimaryButtonStyle } from './HeaderActions';
import { toast } from 'sonner';
import { resolveFamilyMove } from '../../utils/funnelFamily';
import { leadMissingForStage, leadMissingToLeave } from '../../utils/leadFieldCatalog';
import { findCollaboratorMatch } from '../../utils/collaboratorAssets';
import { pinnedLeadService } from '../../services/pinnedLeadService';
import { useKeepCardAcrossFunnels } from '../../hooks/useKeepCardAcrossFunnels';
import { findCardInFunnel } from '../../utils/cardInFunnel';
import { useViewPrefs } from '../../utils/viewPrefs';
import React, { useDeferredValue, useCallback, useState, useEffect, useLayoutEffect, useMemo, useRef, startTransition } from 'react';
import { createPortal } from 'react-dom';
import type { DropdownMenuItem } from '../ui/DropdownMenu';
import { Upload,
  List, LayoutGrid, Search, Building2,
  Calendar, DollarSign,
  ChevronDown, Plus, Layers,
  Users, ArrowRight, X,
  Megaphone, Sparkles, Target,
  Settings, Lock, Pin, Copy,
  Flame, PhoneCall, MessageSquare, Gift, FileText,
  Compass, ShieldCheck, Camera,
  Eye, AlertTriangle, Bot,
  SunMedium, Snowflake, Tag as TagIcon, MessageCircle, Banknote,
  CheckSquare, Trash2, GitBranch, Archive,
  Store, Link2, Check, Clock, UserX,
  ArrowRightLeft, RefreshCw, CheckCircle2, Filter, MoreHorizontal
} from 'lucide-react';
import { AdminNewLeadModal } from './AdminNewLeadModal';
import { AdminFunnelSettingsView } from './AdminFunnelSettingsView';
import { LeadImportDialog } from './import/LeadImportDialog';
import { StageHintStrip } from './funnelSettings/StageHintStrip';
import { AdminDuplicateLeadModal } from './AdminDuplicateLeadModal';
import {
  AdminMoveFunnelModal,
  AdminQuickTaskModal,
  AdminBulkMoveStageModal,
  AdminBulkAssignModal,
  AdminBulkMoveFunnelModal
} from './AdminLeadActionModals';
import { IcpTargetUserIcon } from './IcpTargetUserIcon';
import { SafeAvatar } from './SafeAvatar';
import { useAdminState } from '../../context/AdminStateContext';
import { useColdLeadSearch } from '../../hooks/useColdLeadSearch';
import { isColdLead } from '../../services/leadService';
import type { FilterState } from './AdminFilterBar';
import { AdminWhatsAppWorkspaceView } from './AdminWhatsAppWorkspaceView';
import { CloseDealValueModal } from './CloseDealValueModal';
import { getClosingStatus, CLOSING_STATUS_META } from '../../utils/closingStatus';
import { AdminLeadDetailModal } from './AdminLeadDetailModal';
import { AdminScheduleCommitmentModal } from './AdminScheduleCommitmentModal';
import { appointmentService } from '../../services/appointmentService';
import { AdminAgendaUnavailableModal } from './AdminAgendaUnavailableModal';
import { AdminAgendaAvailabilityModal } from './AdminAgendaAvailabilityModal';
import { agendaAvailabilityService } from '../../services/agendaAvailabilityService';
import { renderFunnelOrStageIcon } from '../../utils/funnelIconLibrary';
import { formatPhone } from '../../utils/phoneFormatter';
import { MQL_BAND_STYLE, hasMqlAnswers, mqlBand } from '../../utils/mqlScore';
import { sortLeadsByCriteria, getLeadPendingWaitingTime, getLeadPendingClientCount, getLeadWaitTimeSla } from '../../utils/leadSorting';
import { isPhoneMatch } from '../../services/leadService';
import type { FunnelDuplicateRuleConfig, Lead, CrmStage, CommercialFunnel, FunnelStageConfig, CommercialCommitmentType } from '../../types/admin';
import { formatEventType } from '../../utils/roleLabels';
import { buildVenueAccentMap } from '../../utils/venueColors';

interface AdminCrmKanbanViewProps {
  initialLeadId?: string;
  activeFunnelId?: string | null;
  onSelectFunnel?: (funnelId: string | null) => void;
  onLeadOpened?: () => void;
  isPostSaleView?: boolean;
  onOpenLeadInWhatsApp?: (leadId: string, section?: 'followup' | 'won_missing' | 'tasks') => void;
}

const ORIGIN_LABEL: Record<string, string> = {
  indicacao: 'Indicação', instagram: 'Instagram', trafego_pago: 'Tráfego Pago', whatsapp: 'WhatsApp',
  parceria: 'Parceria', evento_externo: 'Evento', cadastro_interno: 'Cadastro manual',
};
const ORIGIN_WORDS: Array<[RegExp, string]> = [
  [/instagram|\binsta\b/i, 'Instagram'], [/facebook/i, 'Facebook'], [/tik ?tok/i, 'TikTok'], [/google/i, 'Google'],
  [/an[uú]ncio|meta ads/i, 'Anúncio'], [/\bsite\b/i, 'Site'], [/indica/i, 'Indicação'],
];
const SOURCE_TYPE_LABEL: Record<string, string> = { whatsapp_api: 'WhatsApp', form: 'Formulário', referral: 'Indicação', tracking_link: 'Link' };
type OriginLead = { source?: string; sourceId?: string; subSource?: string; sourceName?: string };
type OriginSource = { id: string; name: string; type: string; configuration?: { connectedPhone?: string } };
/**
 * Canal de onde o lead veio (o card mostra) e o detalhe para o mouse: nome da instância e número.
 * A sub-origem (anúncio, palavra-chave) vale mais que o tipo da conexão: quem chegou pelo Instagram cai no WhatsApp.
 */
const leadOrigin = (lead: OriginLead, sources: OriginSource[]): { label: string; detail: string } => {
  const source = lead.sourceId ? sources.find(x => x.id === lead.sourceId) : undefined;
  // Sem conexão cadastrada, o nome gravado no lead é a única pista (ex.: "anuncio", "SITE")
  const hint = `${lead.subSource || ''} ${source ? '' : lead.sourceName || ''}`;
  const label = ORIGIN_WORDS.find(([word]) => word.test(hint))?.[1]
    || (source && SOURCE_TYPE_LABEL[source.type])
    || (/whats/i.test(hint) ? 'WhatsApp' : /import|kommo|planilha/i.test(hint) ? 'Importação' : '')
    || ORIGIN_LABEL[lead.source || ''] || lead.sourceName || 'Não informada';
  const phone = source?.configuration?.connectedPhone;
  const detail = [source?.name || lead.sourceName, phone ? formatPhone(phone) : '', lead.subSource].filter(Boolean).join(' · ');
  return { label, detail };
};

const DEFAULT_FORM_STAGES: FunnelStageConfig[] = [
  { id: 'new_lead', name: 'NOVO LEAD', color: '#EF4444', isFixed: true, order: 0 },
  { id: 'in_negotiation', name: 'EM NEGOCIAÇÃO', color: '#3B82F6', order: 1 },
  { id: 'scheduled', name: 'AGENDADO', color: '#EAB308', order: 2 },
  { id: 'decision', name: 'EM ANÁLISE / DEGUSTAÇÃO', color: '#F97316', order: 3 },
  { id: 'deal_closed', name: 'GANHO', color: '#10B981', isFixed: true, isWon: true, order: 4 },
  { id: 'lost', name: 'PERDIDO', color: '#EF4444', isFixed: true, isLoss: true, order: 5 },
];

const DEFAULT_POST_SALE_FORM_STAGES: FunnelStageConfig[] = [
  { id: 'onboarding', name: 'NOVO CLIENTE', color: '#EF4444', isFixed: true, order: 0 },
  { id: 'in_negotiation', name: 'EM ATENDIMENTO', color: '#3B82F6', order: 1 },
  { id: 'scheduled', name: 'AGENDADO', color: '#EAB308', order: 2 },
  { id: 'decision', name: 'DEGUSTAÇÃO / VISITA', color: '#F97316', order: 3 },
  { id: 'deal_closed', name: 'FINALIZADO', color: '#10B981', isFixed: true, isWon: true, order: 4 },
  { id: 'lost', name: 'CANCELADO', color: '#EF4444', isFixed: true, isLoss: true, order: 5 },
];

interface AdminFilterDropdownProps {
  value: string;
  options: { id: string; label: string }[];
  onChange: (val: string) => void;
  maxWidth?: string;
  /** Aparencia do gatilho quando ele fica na barra do topo, ao lado dos outros botoes. */
  triggerStyle?: (open: boolean) => React.CSSProperties;
}

const AdminFilterDropdown: React.FC<AdminFilterDropdownProps> = ({
  value,
  options,
  onChange,
  maxWidth = '150px',
  triggerStyle,
}) => {
  const [isOpen, setIsOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) {
        setIsOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  const selectedOption = options.find(o => o.id === value) || options[0];

  return (
    <div ref={ref} style={{ position: 'relative', display: 'inline-block' }}>
      <button
        type="button"
        onClick={() => setIsOpen(!isOpen)}
        style={{
          display: 'inline-flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: '6px',
          background: isOpen ? 'var(--adm-accent-bg)' : 'var(--adm-bg-input)',
          border: `1px solid ${isOpen ? 'var(--adm-accent)' : 'var(--adm-border)'}`,
          color: 'var(--adm-text-title)',
          borderRadius: '6px',
          padding: '4px 8px',
          fontSize: '0.72rem',
          fontWeight: 600,
          cursor: 'pointer',
          maxWidth,
          whiteSpace: 'nowrap',
          overflow: 'hidden',
          textOverflow: 'ellipsis',
          transition: 'background-color 0.12s ease, border-color 0.12s ease, color 0.12s ease, box-shadow 0.12s ease, opacity 0.12s ease, transform 0.12s ease',
          ...triggerStyle?.(isOpen),
        }}
      >
        <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
          {selectedOption?.label || value}
        </span>
        <ChevronDown size={11} color="var(--adm-text-muted)" style={{ flexShrink: 0, transform: isOpen ? 'rotate(180deg)' : 'none', transition: 'transform 0.15s ease' }} />
      </button>

      {isOpen && (
        <div style={{
          position: 'absolute',
          top: 'calc(100% + 4px)',
          left: 0,
          zIndex: 1000,
          minWidth: '150px',
          background: 'var(--adm-bg-card)',
          border: '1px solid var(--adm-border)',
          borderRadius: '8px',
          boxShadow: '0 8px 24px rgba(0,0,0,0.22)',
          padding: '4px',
          display: 'flex',
          flexDirection: 'column',
          gap: '2px',
          maxHeight: '240px',
          overflowY: 'auto',
        }}>
          {options.map(opt => {
            const isSelected = opt.id === value;
            return (
              <button
                key={opt.id}
                type="button"
                onClick={() => {
                  onChange(opt.id);
                  setIsOpen(false);
                }}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  padding: '6px 10px',
                  borderRadius: '5px',
                  background: isSelected ? 'var(--adm-accent-bg)' : 'transparent',
                  border: 'none',
                  color: isSelected ? 'var(--adm-accent)' : 'var(--adm-text-title)',
                  fontSize: '0.72rem',
                  fontWeight: isSelected ? 700 : 500,
                  cursor: 'pointer',
                  textAlign: 'left',
                  width: '100%',
                  whiteSpace: 'nowrap',
                  transition: 'background 0.1s ease',
                }}
                onMouseEnter={(e) => {
                  if (!isSelected) e.currentTarget.style.background = 'var(--adm-bg-input)';
                }}
                onMouseLeave={(e) => {
                  if (!isSelected) e.currentTarget.style.background = 'transparent';
                }}
              >
                <span>{opt.label}</span>
                {isSelected && <Check size={12} color="var(--adm-accent)" />}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
};

// Robust lead to column matcher: guarantees no leads disappear or fall into unauthorized stages
const getLeadMatchedColumnId = (
  lead: Lead,
  cols: Array<{ id: string; title: string; isWon?: boolean; isLoss?: boolean }>
): string => {
  if (!cols || cols.length === 0) return '';
  const rawStage = String((lead as { stage?: string }).stage || '').toLowerCase().trim();
  const cleanRawStage = rawStage.replace(/[^a-z0-9]/g, '');

  // 1. Direct match por ID ou Título da Coluna:
  const direct = cols.find(c => {
    const cId = (c.id as string).toLowerCase().trim();
    const cTitle = (c.title || '').toLowerCase().trim();
    const cleanId = cId.replace(/[^a-z0-9]/g, '');
    const cleanTitle = cTitle.replace(/[^a-z0-9]/g, '');
    return cId === rawStage || cTitle === rawStage || (cleanRawStage && (cleanId === cleanRawStage || cleanTitle === cleanRawStage));
  });
  if (direct) return direct.id;

  // 2. Semantic matching resiliente:
  // Entrada / Boas-Vindas / Novo Lead / Onboarding
  if (!rawStage || rawStage === 'new_lead' || rawStage === 'onboarding' || rawStage.includes('onboard') || rawStage.includes('entrada') || rawStage.includes('novo') || rawStage.includes('boas')) {
    const entryCol = cols.find(c => {
      const t = (c.title || '').toLowerCase();
      const id = (c.id as string).toLowerCase();
      return id === 'new_lead' || id === 'onboarding' || t.includes('entrada') || t.includes('novo') || t.includes('onboard') || t.includes('boas');
    });
    if (entryCol) return entryCol.id;
  }

  // Follow Up / Retorno / Contato
  if (rawStage.includes('follow') || rawStage.includes('retorno') || rawStage.includes('contato')) {
    const followCol = cols.find(c => {
      const t = (c.title || '').toLowerCase();
      const id = (c.id as string).toLowerCase();
      return t.includes('follow') || id.includes('follow') || t.includes('retorno');
    });
    if (followCol) return followCol.id;
  }

  // Conectado / Negociação / Qualificação
  if (rawStage === 'in_negotiation' || rawStage === 'in_analysis' || rawStage === 'qualificacao' || rawStage === 'em_negociacao' || rawStage.includes('conectad') || rawStage.includes('negocia') || rawStage.includes('qualifica')) {
    const negCol = cols.find(c => {
      const t = (c.title || '').toLowerCase();
      const id = (c.id as string).toLowerCase();
      return id === 'in_negotiation' || id === 'in_analysis' || id === 'qualificacao' || t.includes('negocia') || t.includes('conectad') || t.includes('qualifica');
    });
    if (negCol) return negCol.id;
  }

  // Agendado / Visita / Reunião
  if (rawStage === 'scheduled' || rawStage === 'meeting_scheduled' || rawStage === 'visita_agendada' || rawStage === 'agendado' || rawStage.includes('agendad') || rawStage.includes('visita') || rawStage.includes('reuniao') || rawStage.includes('reunião')) {
    const schCol = cols.find(c => {
      const t = (c.title || '').toLowerCase();
      const id = (c.id as string).toLowerCase();
      return id === 'scheduled' || id === 'meeting_scheduled' || id === 'visita_agendada' || t.includes('agendad') || t.includes('visita') || t.includes('reuniao');
    });
    if (schCol) return schCol.id;
  }

  // Degustação / Decisão
  if (rawStage === 'decision' || rawStage === 'degustacao' || rawStage.includes('degusta') || rawStage.includes('decis')) {
    const decCol = cols.find(c => {
      const t = (c.title || '').toLowerCase();
      const id = (c.id as string).toLowerCase();
      return id === 'decision' || id === 'degustacao' || t.includes('degusta') || t.includes('decis');
    });
    if (decCol) return decCol.id;
  }

  // Contrato Fechado / Ganho / Venda
  if (rawStage === 'deal_closed' || rawStage === 'contract_signed' || rawStage === 'contrato_fechado' || rawStage === 'ganho' || rawStage.includes('fechad') || rawStage.includes('ganho') || rawStage.includes('assinado')) {
    const wonCol = cols.find(c => c.isWon || (c.id as string) === 'deal_closed' || (c.id as string) === 'contract_signed' || (c.id as string) === 'contrato_fechado' || c.title.toLowerCase().includes('fechado') || c.title.toLowerCase().includes('ganho'));
    if (wonCol) return wonCol.id;
  }

  // Perdido / Recusado / Cancelado
  if (rawStage === 'lost' || rawStage === 'perdido' || rawStage.includes('perdid') || rawStage.includes('recusad') || rawStage.includes('cancelad')) {
    const lossCol = cols.find(c => c.isLoss || (c.id as string) === 'lost' || c.title.toLowerCase().includes('perdid') || c.title.toLowerCase().includes('recusad') || c.title.toLowerCase().includes('cancelad'));
    if (lossCol) return lossCol.id;
    // Perdido sem coluna de perda visível: nunca cai em "Novo Lead" (fica fora do quadro até "ver perdidos")
    return '';
  }

  // Ganho sem coluna de ganho visível: também não volta para a entrada
  if (rawStage === 'deal_closed' || rawStage === 'contract_signed' || rawStage === 'contrato_fechado') return '';

  // 3. Fallback Seguro: Se o lead pertence a este funil, ele NUNCA deve sumir do Kanban.
  // Aloca na 1ª coluna disponível.
  return cols[0]?.id || '';
};

/** Exibe no máximo as duas primeiras palavras do nome no card comercial para manter o visual limpo */
/** Fundo sólido da etiqueta do card: usa a cor do texto original (hex); o resto cai no cinza-azulado. */
const solidChipBg = (color: string): string => (/^#[0-9a-fA-F]{6}$/.test(color) ? color : '#64748B');

const formatCardLeadName = (name: string): string => {
  if (!name) return '';
  const trimmed = name.trim();
  const parts = trimmed.split(/\s+/);
  if (parts.length > 2) {
    return `${parts[0]} ${parts[1]}`;
  }
  return trimmed;
};

/** Celular (<= 768px): o funil abre na caixa de entrada em vez do Kanban. */
const isPhoneViewport = () => typeof window !== 'undefined' && typeof window.matchMedia === 'function' && window.matchMedia('(max-width: 768px)').matches;

/** Marca um funil que vive dentro de outro (representado por uma etapa dele). */
const SubFunnelBadge: React.FC<{ parent?: string }> = ({ parent }) => (
  <span style={{ fontSize: '0.58rem', fontWeight: 800, padding: '1px 6px', borderRadius: 4, background: 'rgba(var(--brand-rgb, 2, 132, 199),0.12)', color: 'var(--brand, #0284C7)', border: '1px solid rgba(var(--brand-rgb, 2, 132, 199),0.35)', whiteSpace: 'nowrap', flexShrink: 0 }}>
    Subfunil{parent ? ` de ${parent}` : ''}
  </span>
);

/** Posição do quadro por funil; vive fora do componente para sobreviver à troca de tela. */
const boardMemory = new Map<string, { left: number; top: number; cols: Record<string, number> }>();
export const AdminCrmKanbanView: React.FC<AdminCrmKanbanViewProps> = ({
  initialLeadId,
  activeFunnelId,
  onSelectFunnel,
  onLeadOpened,
  isPostSaleView = false,
}) => {
  const limitState = useLimitState();
  const funnelsFull = limitReached(limitState, 'funnels');
  const agentSnap = useAgentSnapshot();
  const agentStates = agentSnap.states;
  const [agentFilter, setAgentFilter] = useState<AgentFilterValue>('all');
  const {
    loadColdLeads,
    countColdLeads,
    loadFunnelLeads,
    loadWonLeads,
    countLeads,
    ensureLead,
    leads,
    clients,
    venues,
    collaborators,
    sources,
    currentUser,
    activeVenueId,
    funnels,
    venueAgendaConfigs,
    venueEvents,
    appointments,
    addFunnel,
    duplicateFunnel,
    updateFunnel,
    updateLeadStage,
    closeLeadSaleWithValue,
    mqlQuestions,
    deleteLead,
    deleteMultipleLeads,
    moveMultipleLeadsToClient,
    archiveLead,
    addLeadTask,
    updateLeadData,
    togglePinFunnel,
    isFunnelPinned,
    reassignLeadFunnel,
    viewingAsCollaborator,
    validateLead,
    systemSlaConfig,
    sectorAccessOf,
    isInitialSyncComplete,
    hasCachedData,
  } = useAdminState();
  // Cor da unidade na borda esquerda dos cartões
  const kanbanVenueAccent = useMemo(() => buildVenueAccentMap(venues || []), [venues]);

  const [unavailableModal, setUnavailableModal] = useState<{
    isOpen: boolean;
    type: string;
    venueId?: string;
    venueName?: string;
  } | null>(null);

  const [planningModal, setPlanningModal] = useState<{
    isOpen: boolean;
    venueId?: string;
    type?: string;
  } | null>(null);

  const [showRemovedLeads, setShowRemovedLeads] = useState(false);

  const getLinkedVenuesForFunnel = (targetFunnel: CommercialFunnel) => {
    const disabledSet = new Set<string>(targetFunnel.disabledVenueIds || []);
    const venueIdSet = new Set<string>();

    // 1. Negócio Proprietária do Funil
    if (targetFunnel.venueId && targetFunnel.venueId !== 'all') {
      if (!disabledSet.has(targetFunnel.venueId)) {
        venueIdSet.add(targetFunnel.venueId);
      }
    }
    const funnelAny = targetFunnel as unknown as { venueIds?: string[]; sharedVenueIds?: string[] };
    const sharedIds = funnelAny.sharedVenueIds || funnelAny.venueIds;
    if (Array.isArray(sharedIds)) {
      sharedIds.forEach((id: string) => {
        if (id !== 'all' && !disabledSet.has(id)) venueIdSet.add(id);
      });
    }

    // Vínculo estritamente manual: NÃO infere por origens nem por leads existentes
    return venues.filter(v => venueIdSet.has(v.id));
  };

  const hasIcpConfigured = (targetLead: Lead) => {
    // Lead ja respondido mantem o MQL da epoca, mesmo que o MQL do funil seja editado ou apagado
    if (targetLead.mqlSnapshot?.questions?.length) return true;
    if (!mqlQuestions || mqlQuestions.length === 0) return false;
    // MQL e por funil (1 funil = 1 MQL) dentro da unidade do lead
    return mqlQuestions.some(q => {
      const inVenue = (q.venueId && q.venueId === targetLead.venueId) ||
        (q.venueIds && q.venueIds.length > 0 && q.venueIds.includes(targetLead.venueId));
      if (!inVenue) return false;
      const qFunnels = q.funnelIds && q.funnelIds.length > 0 ? q.funnelIds : (q.funnelId ? [q.funnelId] : []);
      // Funil sem MQL vinculado = sem MQL
      return !!targetLead.funnelId && qFunnels.includes(targetLead.funnelId);
    });
  };

  const renderLeadOriginBadge = (lead: Lead) => {
    // Se tiver sub-origem mapeada (ex: WhatsApp / Instagram)
    if (lead.subSource) {
      return (
        <span
          title={`Origem: ${lead.sourceName || 'WhatsApp'} • Sub-origem: ${lead.subSource}`}
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: '4px',
            padding: '2px 7px',
            borderRadius: '8px',
            fontSize: '0.64rem',
            fontWeight: 800,
            background: 'rgba(16, 185, 129, 0.12)',
            border: '1px solid rgba(16, 185, 129, 0.35)',
            color: '#10B981',
            whiteSpace: 'nowrap',
            flexShrink: 0,
          }}
        >
          <PhoneCall size={10} style={{ flexShrink: 0 }} />
          <span>WhatsApp / {lead.subSource}</span>
        </span>
      );
    }

    // Se for do WhatsApp (direto sem sub-origem)
    if ((lead.source as string) === 'whatsapp' || lead.sourceName?.toLowerCase().includes('whatsapp')) {
      return (
        <span
          title="Origem: WhatsApp"
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: '4px',
            padding: '2px 7px',
            borderRadius: '8px',
            fontSize: '0.64rem',
            fontWeight: 800,
            background: 'rgba(16, 185, 129, 0.12)',
            border: '1px solid rgba(16, 185, 129, 0.35)',
            color: '#10B981',
            whiteSpace: 'nowrap',
            flexShrink: 0,
          }}
        >
          <PhoneCall size={10} style={{ flexShrink: 0 }} />
          <span>WhatsApp</span>
        </span>
      );
    }

    // Se for do Instagram
    if ((lead.source as string) === 'instagram' || lead.sourceName?.toLowerCase().includes('instagram')) {
      return (
        <span
          title="Origem: Instagram"
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: '4px',
            padding: '2px 7px',
            borderRadius: '8px',
            fontSize: '0.64rem',
            fontWeight: 800,
            background: 'rgba(236, 72, 153, 0.12)',
            border: '1px solid rgba(236, 72, 153, 0.35)',
            color: '#EC4899',
            whiteSpace: 'nowrap',
            flexShrink: 0,
          }}
        >
          <Camera size={10} style={{ flexShrink: 0 }} />
          <span>Instagram</span>
        </span>
      );
    }

    // Se for de Formulário
    if ((lead.source as string) === 'form' || lead.sourceName?.toLowerCase().includes('formulário') || lead.sourceName?.toLowerCase().includes('form')) {
      return (
        <span
          title={`Origem: ${lead.sourceName || 'Formulário'}`}
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: '4px',
            padding: '2px 7px',
            borderRadius: '8px',
            fontSize: '0.64rem',
            fontWeight: 800,
            background: 'rgba(var(--brand-rgb, 59, 130, 246), 0.12)',
            border: '1px solid rgba(var(--brand-rgb, 59, 130, 246), 0.35)',
            color: 'var(--brand-light, #60A5FA)',
            whiteSpace: 'nowrap',
            flexShrink: 0,
          }}
        >
          <FileText size={10} style={{ flexShrink: 0 }} />
          <span>Formulário</span>
        </span>
      );
    }

    // Se for de Indicação
    if (isRealReferralLead(lead)) {
      return (
        <span
          title={`Indicada por: ${lead.debutanteName}`}
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: '4px',
            padding: '2px 7px',
            borderRadius: '8px',
            fontSize: '0.64rem',
            fontWeight: 800,
            background: 'var(--adm-accent-bg)',
            border: '1px solid rgba(212, 175, 55, 0.35)',
            color: 'var(--adm-accent)',
            whiteSpace: 'nowrap',
            flexShrink: 0,
          }}
        >
          <Gift size={10} style={{ flexShrink: 0 }} />
          <span>Indicação</span>
        </span>
      );
    }

    // Se for Tráfego Pago
    if (lead.source === 'trafego_pago') {
      return (
        <span
          title="Origem: Tráfego Pago"
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: '4px',
            padding: '2px 7px',
            borderRadius: '8px',
            fontSize: '0.64rem',
            fontWeight: 800,
            background: 'rgba(245, 158, 11, 0.12)',
            border: '1px solid rgba(245, 158, 11, 0.35)',
            color: '#F59E0B',
            whiteSpace: 'nowrap',
            flexShrink: 0,
          }}
        >
          <Target size={10} style={{ flexShrink: 0 }} />
          <span>Tráfego Pago</span>
        </span>
      );
    }

    // Fallback
    const displaySource = lead.sourceName || lead.source || 'Direto';
    return (
      <span
        title={`Origem: ${displaySource}`}
        style={{
          display: 'inline-flex',
          alignItems: 'center',
          gap: '4px',
          padding: '2px 7px',
          borderRadius: '8px',
          fontSize: '0.64rem',
          fontWeight: 800,
          background: 'rgba(148, 163, 184, 0.12)',
          border: '1px solid rgba(148, 163, 184, 0.35)',
          color: '#94A3B8',
          whiteSpace: 'nowrap',
          flexShrink: 0,
        }}
      >
        <Compass size={10} style={{ flexShrink: 0 }} />
        <span>{displaySource}</span>
      </span>
    );
  };


  // Active Funnel selection: specific funnel ID or fallback
  const [selectedFunnelId, setSelectedFunnelIdState] = useState<string | null>(() => {
    if (activeFunnelId !== undefined) return activeFunnelId;
    if (typeof window !== 'undefined') {
      try {
        const p = new URLSearchParams(window.location.search);
        const urlFunnel = p.get('funnel_id');
        if (urlFunnel) return urlFunnel;
      } catch { }
    }
    if (initialLeadId) return 'indicacao';
    return null;
  });

  const setSelectedFunnelId = (id: string | null) => {
    setSelectedFunnelIdState(id);
    if (id) {
      try { localStorage.setItem('f5_crm_active_funnel_id', id); } catch { }
    } else {
      try { localStorage.removeItem('f5_crm_active_funnel_id'); } catch { }
    }
    if (onSelectFunnel) {
      onSelectFunnel(id);
    }
  };
  const [autoScheduleLead, setAutoScheduleLead] = useState<{ lead: Lead; type: CommercialCommitmentType } | null>(null);
  const [funnelSearch, setFunnelSearch] = useState('');
  // subfunis ficam escondidos até abrir a setinha do funil principal
  const [openSubFunnels, setOpenSubFunnels] = useState<Set<string>>(() => new Set());
  const toggleSubFunnels = (id: string) => setOpenSubFunnels(prev => { const next = new Set(prev); if (!next.delete(id)) next.add(id); return next; });
  const subFunnelToggle = (id: string) => {
    const count = funnels.filter(f => f.parentFunnelId === id && !f.isHidden).length;
    return count ? <SubFunnelToggle count={count} open={openSubFunnels.has(id)} onToggle={() => toggleSubFunnels(id)} /> : null;
  };
  // Período dos números da central de funis (fechamentos e conversão): mês atual por padrão
  const [hubPeriod, setHubPeriod] = useState<'month' | '30d' | 'all'>('month');
  const hubPeriodStartMs = useMemo(() => {
    if (hubPeriod === 'all') return 0;
    const now = new Date();
    if (hubPeriod === 'month') return new Date(now.getFullYear(), now.getMonth(), 1).getTime();
    return Date.now() - 30 * 86400000;
  }, [hubPeriod]);
  const [funnelViewMode, setFunnelViewMode] = useState<'list' | 'cards'>('list');

  // Como CRM Funnel Settings Modal com persistência no F5
  const [isComoFunnelSettingsOpen, setIsComoFunnelSettingsOpen] = useState<boolean>(() => {
    try {
      if (typeof window !== 'undefined') {
        const p = new URLSearchParams(window.location.search);
        if (p.get('funnel_settings') === 'true') return true;
      }
      return localStorage.getItem('f5_crm_funnel_settings_open') === 'true';
    } catch { }
    return false;
  });

  const [comoFunnelId, setComoFunnelId] = useState<string | undefined>(() => {
    try {
      if (typeof window !== 'undefined') {
        const p = new URLSearchParams(window.location.search);
        const urlId = p.get('settings_funnel_id') || p.get('funnel_id');
        if (urlId && p.get('funnel_settings') === 'true') return urlId;
      }
      return localStorage.getItem('f5_crm_como_funnel_id') || undefined;
    } catch { }
    return undefined;
  });

  const openComoFunnelSettings = (targetId?: string) => {
    setIsComoFunnelSettingsOpen(true);
    if (targetId) setComoFunnelId(targetId);
    try {
      localStorage.setItem('f5_crm_funnel_settings_open', 'true');
      if (targetId) localStorage.setItem('f5_crm_como_funnel_id', targetId);
      if (typeof window !== 'undefined') {
        const url = new URL(window.location.href);
        url.searchParams.set('tab', 'crm');
        url.searchParams.set('funnel_settings', 'true');
        if (targetId) url.searchParams.set('settings_funnel_id', targetId);
        window.history.replaceState({}, '', url.toString());
      }
    } catch { }
  };

  const closeComoFunnelSettings = () => {
    setIsComoFunnelSettingsOpen(false);
    setComoFunnelId(undefined);
    try {
      localStorage.removeItem('f5_crm_funnel_settings_open');
      localStorage.removeItem('f5_crm_como_funnel_id');
      if (typeof window !== 'undefined') {
        const url = new URL(window.location.href);
        url.searchParams.delete('funnel_settings');
        url.searchParams.delete('settings_funnel_id');
        window.history.replaceState({}, '', url.toString());
      }
    } catch { }
  };

  // View mode inside funnel com persistência para recarregamento de página (F5)
  const [activeLeadIdForWorkspace, setActiveLeadIdForWorkspace] = useState<string | null>(() => {
    if (initialLeadId) return initialLeadId;
    try {
      if (typeof window !== 'undefined') {
        const p = new URLSearchParams(window.location.search);
        const urlLead = p.get('lead_id') || p.get('crm_lead_id');
        if (urlLead) return urlLead;
      }
      // sem lead na URL, o funil abre no quadro (o último lead não é reaberto sozinho)
    } catch { }
    return null;
  });

  const [viewMode, setViewMode] = useState<'workspace' | 'kanban' | 'list'>(() => {
    if (initialLeadId) return 'workspace';
    try {
      if (typeof window !== 'undefined') {
        const p = new URLSearchParams(window.location.search);
        if (p.get('lead_id') || p.get('crm_lead_id')) return 'workspace';
        const urlMode = p.get('view_mode');
        if (urlMode === 'kanban' || urlMode === 'list' || urlMode === 'workspace') return urlMode;
      }
      // Celular: o funil abre sempre na caixa de entrada (conversas)
      if (isPhoneViewport()) return 'workspace';
      // Diretoria e gerência comercial abrem sempre no quadro
      if (canManageCommercial(viewingAsCollaborator || currentUser)) return 'kanban';
      const savedMode = localStorage.getItem('f5_crm_view_mode');
      if (savedMode === 'kanban' || savedMode === 'list' || savedMode === 'workspace') return savedMode;
    } catch { }
    return 'kanban';
  });
  const [search, setSearch] = useState('');
  useColdLeadSearch(search);
  const [draggedLeadId, setDraggedLeadId] = useState<string | null>(null);

  // Board Drag-to-Scroll Horizontal state & refs
  const boardRef = useRef<HTMLDivElement>(null);
  const isPointerDownRef = useRef(false);
  const startXRef = useRef(0);
  const scrollLeftRef = useRef(0);
  const [isDraggingBoard, setIsDraggingBoard] = useState(false);

  const [filterState, setFilterState] = useState<FilterState>({
    period: 'all',
    venueId: 'all',
    collaboratorId: 'all',
    debutanteId: 'all',
    sortBy: isDemoAccount ? 'message_recent' : 'waiting_time', // a demonstração abre com a mensagem mais recente na frente
  });
  const [extraFilters, setExtraFilters] = useState<{ tasting: string; visit: string }>({ tasting: 'all', visit: 'all' });
  // Diretoria e gerência comercial abrem em "Todos"; os demais (SDR) em "Meus"
  const defaultOwnership = canManageCommercial(viewingAsCollaborator || currentUser) ? 'all' : 'mine';
  const [leadOwnershipFilter, setLeadOwnershipFilter] = useState<'all' | 'open' | 'mine'>(defaultOwnership);
  const [isFilterBarExpanded, setIsFilterBarExpanded] = useState(false);
  const filterBarRef = useRef<HTMLDivElement>(null);
  useCloseOnOutside(filterBarRef, isFilterBarExpanded, useCallback(() => setIsFilterBarExpanded(false), []));
  const isMobile = useIsMobile();
  const [{ compactCards }] = useViewPrefs();

  const sortOptions = [
    { id: 'message_recent', label: 'Mensagem Mais Recente' },
    { id: 'waiting_time', label: 'Tempo de Espera (Prioridade)' },
    { id: 'recent', label: 'Mais Recentes (Entrada no Funil)' },
    { id: 'oldest', label: 'Mais Antigos (Data)' },
    { id: 'message_oldest', label: 'Mais Antiga (Mensagem)' },
    { id: 'name_asc', label: 'Ordem Alfabética (A-Z)' },
    { id: 'name_desc', label: 'Ordem Alfabética (Z-A)' },
  ];

  const periodOptions = [
    { id: 'all', label: 'Todo o Período' },
    { id: 'today', label: 'Hoje' },
    { id: '7d', label: 'Últimos 7 dias' },
    { id: '30d', label: 'Últimos 30 dias' },
    { id: 'this_week', label: 'Esta semana' },
    { id: 'this_month', label: 'Este mês' },
    { id: 'custom', label: 'Período personalizado' },
  ];

  // Close Deal modal state
  const [dealModalLead, setDealModalLead] = useState<Lead | null>(null);
  const [dealModalTargetStage, setDealModalTargetStage] = useState<string | null>(null);
  const [isCloseDealModalOpen, setIsCloseDealModalOpen] = useState(false);

  // Lost Reason modal state

  // Missing fields for sale modal state
  const [detailModalLead, setDetailModalLead] = useState<Lead | null>(null);
  const [detailModalHighlightMissing, setDetailModalHighlightMissing] = useState(false);

  // Reopen negotiation confirmation modal state for Won leads
  const [reopeningLeadConfirm, setReopeningLeadConfirm] = useState<{ lead: Lead; targetStage: string } | null>(null);

  // New Lead modal state
  const [isNewLeadModalOpen, setIsNewLeadModalOpen] = useState(false);
  const newLeadInitialMode: 'quick' | 'full' = 'quick';

  // Estados para Ações Rápidas do Lead Card (Referência Visual)
  const [moveFunnelLead, setMoveFunnelLead] = useState<Lead | null>(null);
  const [quickTaskLead, setQuickTaskLead] = useState<Lead | null>(null);
  const [addTagLead, setAddTagLead] = useState<Lead | null>(null);
  const [newCardTagInput, setNewCardTagInput] = useState('');
  const [showCardCustomTagInput, setShowCardCustomTagInput] = useState(false);
  const [activeValueLeadId, setActiveValueLeadId] = useState<string | null>(null);
  const [initialWorkspaceTab, setInitialWorkspaceTab] = useState<'whatsapp' | 'notes' | 'tasks'>('whatsapp');

  useEffect(() => {
    const handleGlobalFilter = (e: any) => {
      if (e.detail && typeof e.detail.query === 'string') {
        // em transição: a digitação não espera o quadro redesenhar
        startTransition(() => setSearch(e.detail.query));
      }
    };
    const handleOpenNewLead = () => {
      setIsNewLeadModalOpen(true);
    };
    window.addEventListener('f5_crm_filter_query', handleGlobalFilter);
    window.addEventListener('f5_crm_open_new_lead', handleOpenNewLead);
    return () => {
      window.removeEventListener('f5_crm_filter_query', handleGlobalFilter);
      window.removeEventListener('f5_crm_open_new_lead', handleOpenNewLead);
    };
  }, []);

  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      const target = e.target as HTMLElement;
      if (!target.closest('[data-tag-popover]') && !target.closest('[data-tag-trigger]')) {
        setAddTagLead(null);
        setShowCardCustomTagInput(false);
        setNewCardTagInput('');
      }
      if (!target.closest('[data-value-popover]') && !target.closest('[data-value-trigger]')) {
        setActiveValueLeadId(null);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  // Estados para Seleção Múltipla / Ações em Massa no Funil
  const [isMultiSelectMode, setIsMultiSelectMode] = useState(false);
  const [selectedLeadIds, setSelectedLeadIds] = useState<string[]>([]);
  const [linkLeadsOpen, setLinkLeadsOpen] = useState(false);
  const [bulkStageModalOpen, setBulkStageModalOpen] = useState(false);
  const [bulkAssigneeModalOpen, setBulkAssigneeModalOpen] = useState(false);
  const [bulkFunnelModalOpen, setBulkFunnelModalOpen] = useState(false);
  const [isMoveToClientModalOpen, setIsMoveToClientModalOpen] = useState(false);
  const [targetPostSaleFunnelId, setTargetPostSaleFunnelId] = useState('');
  const [targetPostSaleStageId, setTargetPostSaleStageId] = useState('');
  const [transferHistoryAndMessages, setTransferHistoryAndMessages] = useState(false);
  const [bulkTransferProgress, setBulkTransferProgress] = useState<{ current: number; total: number } | null>(null);
  const [duplicateModalLead, setDuplicateModalLead] = useState<Lead | null>(null);

  const handleBulkMoveToClient = async () => {
    if (!targetPostSaleFunnelId || selectedLeadIds.length === 0) return;
    const leadsToMove = [...selectedLeadIds];
    const postSaleFunnelId = targetPostSaleFunnelId;
    const postSaleStageId = targetPostSaleStageId || undefined;
    const transferHistory = transferHistoryAndMessages;

    // Fecha o modal e limpa seleção imediatamente para dar fluidez
    setIsMoveToClientModalOpen(false);
    setSelectedLeadIds([]);
    setIsMultiSelectMode(false);
    setBulkTransferProgress({ current: 0, total: leadsToMove.length });

    try {
      await moveMultipleLeadsToClient(
        leadsToMove,
        postSaleFunnelId,
        postSaleStageId,
        transferHistory,
        (current, total) => {
          setBulkTransferProgress({ current, total });
        }
      );
    } catch (err) {
      console.error('Erro ao mover leads para cliente:', err);
    } finally {
      setTimeout(() => {
        setBulkTransferProgress(null);
      }, 2500);
    }
  };

  // Animações simétricas de recolher/expandir colunas com o fechamento como padrão de referência (isolado por funil)
  const [collapsingColumns, setCollapsingColumns] = useState<Record<string, boolean>>({});
  const [expandingColumns, setExpandingColumns] = useState<Record<string, 'starting' | 'active'>>({});

  // Armazena colunas recolhidas no formato `${funnelId}:${colId}` para que o fechamento de uma etapa não afete outros funis
  const [collapsedColumns, setCollapsedColumns] = useState<Record<string, boolean>>({});

  const toggleLeadSelection = (leadId: string, e?: React.MouseEvent) => {
    if (e) e.stopPropagation();
    setSelectedLeadIds(prev =>
      prev.includes(leadId) ? prev.filter(id => id !== leadId) : [...prev, leadId]
    );
  };

  const toggleColumnSelectAll = (colLeads: Lead[], e?: React.MouseEvent) => {
    if (e) e.stopPropagation();
    const colLeadIds = colLeads.map(l => l.id);
    if (colLeadIds.length === 0) return;
    const allSelected = colLeadIds.every(id => selectedLeadIds.includes(id));
    if (allSelected) {
      setSelectedLeadIds(prev => prev.filter(id => !colLeadIds.includes(id)));
    } else {
      setSelectedLeadIds(prev => Array.from(new Set([...prev, ...colLeadIds])));
    }
  };

  const handleBulkMoveStage = (targetStage: CrmStage) => {
    // quem não tem os dados que a etapa exige fica onde está; um aviso só, em vez de uma janela por lead
    let blocked = 0;
    const faltando = new Set<string>();
    selectedLeadIds.forEach(id => {
      const lead = leads.find(l => l.id === id);
      const move = resolveFamilyMove(funnels, lead?.funnelId, targetStage, selectedFunnelId || undefined);
      const missing = lead
        ? [
            ...leadMissingToLeave(lead, funnels.find(f => f.id === lead.funnelId), lead.stage, move.stageId || String(targetStage)),
            ...leadMissingForStage(lead, funnels.find(f => f.id === (move.funnelId || lead.funnelId)), move.stageId || String(targetStage)),
          ]
        : [];
      if (missing.length) {
        blocked += 1;
        missing.forEach(m => faltando.add(m.label));
        return;
      }
      updateLeadStage(id, targetStage, undefined, selectedFunnelId || undefined);
    });
    if (blocked) toast.warning(`${blocked} lead(s) não avançaram. Faltam: ${[...faltando].join(', ')}.`, { duration: 8000 });
    setBulkStageModalOpen(false);
    setSelectedLeadIds([]);
    setIsMultiSelectMode(false);
  };

  const handleBulkAssignCollab = (collabId: string) => {
    const targetCollab = collaborators.find(c => c.id === collabId);
    if (!targetCollab) return;
    // distribuir leads em lote é do gerente do setor
    if (!canActOnAnyLead((viewingAsCollaborator || currentUser) as any, 'comercial')) {
      toast.warning('Só o gerente do setor pode distribuir leads para outras pessoas.');
      return;
    }
    selectedLeadIds.forEach(id => {
      updateLeadData(id, {
        sdrId: targetCollab.id,
        sdrName: targetCollab.name,
        assignedTo: targetCollab.name,
      });
    });
    setBulkAssigneeModalOpen(false);
    setSelectedLeadIds([]);
    setIsMultiSelectMode(false);
  };

  const handleBulkMoveFunnel = async (targetFunnelId: string, targetStageId?: string) => {
    const ids = [...selectedLeadIds];
    let moved = 0;
    for (const id of ids) {
      if (await reassignLeadFunnel(id, targetFunnelId, targetStageId)) moved += 1;
    }
    if (moved === ids.length) toast.success(`${moved} ${moved === 1 ? 'lead movido' : 'leads movidos'}.`);
    else toast.error(`${moved} de ${ids.length} leads movidos. ${ids.length - moved} não puderam ser movidos.`);
    setBulkFunnelModalOpen(false);
    setSelectedLeadIds([]);
    setIsMultiSelectMode(false);
  };

  const handleBulkDelete = async () => {
    if (confirm(`Deseja realmente excluir os ${selectedLeadIds.length} leads selecionados? Essa ação não pode ser desfeita.`)) {
      const idsToDelete = [...selectedLeadIds];
      setSelectedLeadIds([]);
      setIsMultiSelectMode(false);
      await deleteMultipleLeads(idsToDelete);
    }
  };


  // Check if current user is manager (Master or Admin com setor de Gerência)
  const effectiveUser = viewingAsCollaborator || currentUser;
  const effectiveRole = effectiveUser?.role;
  const effectiveSectors: string[] = (effectiveUser && 'sectors' in effectiveUser && Array.isArray((effectiveUser as any).sectors) && (effectiveUser as any).sectors.length > 0)
    ? (effectiveUser as any).sectors
    : (effectiveRole === 'admin' ? ['gerencia', 'comercial', 'pos_venda'] : effectiveRole === 'pos_venda' ? ['pos_venda', 'comercial'] : ['comercial']);
  const isManagerOrMaster = isUserDirector(effectiveUser) || (effectiveRole === 'admin' && effectiveSectors.includes('gerencia')) || effectiveRole === 'gerencia';
  // gerente comercial configura e enxerga tudo no funil comercial (não no pós-venda)
  const isCommercialLead = !isPostSaleView && canManageCommercial(effectiveUser as any);
  const canConfigureFunnels = isManagerOrMaster || isCommercialLead;
  // Menu de ações do lead (abre com o botão direito no card)
  const [leadCtxMenu, setLeadCtxMenu] = useState<{ leadId: string; x: number; y: number } | null>(null);
  useEffect(() => {
    if (!leadCtxMenu) return;
    const close = () => setLeadCtxMenu(null);
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') close(); };
    window.addEventListener('click', close); window.addEventListener('scroll', close, true); window.addEventListener('resize', close); window.addEventListener('keydown', onKey);
    return () => { window.removeEventListener('click', close); window.removeEventListener('scroll', close, true); window.removeEventListener('resize', close); window.removeEventListener('keydown', onKey); };
  }, [leadCtxMenu]);
  const leadMenuItems = (lead: any): DropdownMenuItem[] => [
                                      { id: 'open', label: 'Abrir atendimento', icon: <MessageSquare size={14} />, iconColor: '#10B981', onSelect: () => handleOpenLeadWorkspace(lead, 'whatsapp') },
                                      { id: 'select', label: 'Selecionar lead', icon: <CheckSquare size={14} />, iconColor: '#3B82F6', onSelect: () => { setIsMultiSelectMode(true); setSelectedLeadIds(prev => (prev.includes(lead.id) ? prev : [...prev, lead.id])); } },
                                      { id: 'task', label: 'Criar tarefa', icon: <Clock size={14} />, iconColor: '#6366F1', onSelect: () => handleOpenLeadWorkspace(lead, 'tasks') },
                                      { id: 'move', label: 'Mudar de funil', icon: <GitBranch size={14} />, iconColor: '#F59E0B', separatorBefore: true, onSelect: () => setMoveFunnelLead(lead) },
                                      { id: 'archive', label: 'Arquivar lead', icon: <Archive size={14} />, iconColor: '#8B5CF6', onSelect: async () => { if (confirm(`Deseja arquivar o lead "${lead.name}"? Ele será desanexado dos funis ativos.`)) await archiveLead(lead.id); } },
                                      {
                                        id: 'delete', label: 'Excluir lead', icon: <Trash2 size={14} />, iconColor: '#EF4444', danger: true, separatorBefore: true,
                                        hidden: !((isUserDirector(currentUser) || currentUser?.role === 'admin' || currentUser?.isDev) && lead.stage !== 'contract_signed' && (lead.stage as string) !== 'deal_closed' && lead.stage !== 'lost'),
                                        onSelect: () => { if (confirm(`Deseja realmente excluir o lead "${lead.name}"?${isPromotedPartner(lead) ? ` ${PARTNER_REMOVAL_WARNING}` : ''}`)) deleteLead(lead.id); },
                                      },
                                    ];
  // Ctrl/Cmd + clique no card: fixa o lead no Acesso Rápido (topo)
  const pinLeadToQuickAccess = async (lead: any) => {
    const mId = currentUser?.masterId || currentUser?.id || '';
    const uId = currentUser?.id || '';
    if (!mId || !uId) return;
    if (!isManagerOrMaster && !isCollaboratorAssignedToLead(lead, effectiveUser as any)) {
      toast.error('Você só pode adicionar ao Acesso Rápido conversas sob sua responsabilidade.');
      return;
    }
    try {
      const pins = await pinnedLeadService.listPinned(mId, uId);
      if (pins.some(x => x.leadId === lead.id)) { toast.info('Este lead já está no Acesso Rápido.'); return; }
      await pinnedLeadService.pinItem(mId, uId, lead.id, 'lead', pins.length);
      window.dispatchEvent(new CustomEvent('f5:pinned-leads-changed'));
      toast.success(`${lead.name || lead.code} adicionado ao Acesso Rápido.`);
    } catch (err: any) {
      toast.error(err?.message || 'Não foi possível fixar o lead.');
    }
  };
  // a Diretoria não é barrada pelas restrições de acesso de funil e etapa (isso não libera configurar)
  const bypassesRestrictions = isManagerOrMaster || isCommercialLead || isUserDirector(effectiveUser);
  const [importFunnelId, setImportFunnelId] = useState<string | null>(null);

  // Allowed venues for user
  const userAllowedVenueIds = useMemo(() => {
    if (!effectiveUser || effectiveRole === 'master') return null;
    return effectiveUser.venueIds && effectiveUser.venueIds.length > 0
      ? effectiveUser.venueIds
      : ((effectiveUser as any).venueId && (effectiveUser as any).venueId !== 'all' ? [(effectiveUser as any).venueId] : []);
  }, [effectiveUser, effectiveRole]);

  // Sync selected funnel with external prop (só troca feita de fora: menu/breadcrumb; não na abertura nem no eco da própria troca)
  const funnelPropMountedRef = useRef(false);
  useEffect(() => {
    if (!funnelPropMountedRef.current) { funnelPropMountedRef.current = true; return; }
    if (activeFunnelId !== undefined && activeFunnelId !== selectedFunnelId) {
      setSelectedFunnelId(activeFunnelId);
      if (!activeFunnelId) setActiveLeadIdForWorkspace(null); // voltou para a central de funis: nenhum lead aberto
      setIsComoFunnelSettingsOpen(false);
      setComoFunnelId(undefined);
      setViewMode(isPhoneViewport() ? 'workspace' : 'kanban');
    }
  }, [activeFunnelId]);

  // Sempre que mudar o funil selecionado, redefinir para o modo Kanban (não na abertura: o F5 com lead na URL fica no lead)
  const funnelModeMountedRef = useRef(false);
  useEffect(() => {
    if (!funnelModeMountedRef.current) { funnelModeMountedRef.current = true; return; }
    if (selectedFunnelId && !initialLeadId) {
      setViewMode(isPhoneViewport() ? 'workspace' : 'kanban');
    }
  }, [selectedFunnelId]);


  const handleSelectFunnel = (id: string | null) => {
    setSelectedFunnelId(id);
    setIsComoFunnelSettingsOpen(false);
    setComoFunnelId(undefined);
    setActiveLeadIdForWorkspace(null);
    setViewMode(isPhoneViewport() ? 'workspace' : 'kanban');
    if (onSelectFunnel) onSelectFunnel(id);
  };

  // Open Create Funnel in Full Content Area View
  const handleOpenCreateFunnel = (targetVenueId?: string) => {
    const resolvedVenue = (targetVenueId && targetVenueId !== 'all')
      ? targetVenueId
      : (activeVenueId && activeVenueId !== 'all' && activeVenueId !== 'multi')
        ? activeVenueId
        : (venues[0]?.id || 'all');
    const newId = addFunnel({
      name: isPostSaleView ? 'Novo Funil Pós-Venda' : 'Novo Funil Comercial',
      category: isPostSaleView ? 'Pós-Venda' : 'Vendas & Atendimento',
      description: '',
      venueId: resolvedVenue,
      sharedVenueIds: (targetVenueId === 'all' || activeVenueId === 'all' || !activeVenueId) ? venues.map(v => v.id) : undefined,
      isEntryStageActive: isPostSaleView ? false : true,
      stages: isPostSaleView ? bySegment(DEFAULT_POST_SALE_FORM_STAGES, serviceStages(SERVICE_POST_SALE_STAGES)) : bySegment(DEFAULT_FORM_STAGES, serviceStages(SERVICE_STAGES)),
    });
    openComoFunnelSettings(newId);
  };

  // Open Funnel Configuration in Full Content Area View
  const handleOpenConfigureFunnel = (funnel: CommercialFunnel, e?: React.MouseEvent) => {
    if (e) e.stopPropagation();
    openComoFunnelSettings(funnel.id);
  };

  const handleDuplicateFunnel = (funnelId: string, e?: React.MouseEvent) => {
    if (e) e.stopPropagation();
    const newId = duplicateFunnel(funnelId);
    if (newId) {
      handleSelectFunnel(newId);
    }
  };


  // Funis visíveis (não depende de leads)
  const baseFunnelsList = useMemo(() => {
    let baseFunnels = funnels;
    if (isPostSaleView) {
      baseFunnels = funnels.filter(f =>
        f.isPostSale ||
        f.category === 'Pós-Venda'
      );
      if (baseFunnels.length === 0) {
        const targetVenues = (activeVenueId && activeVenueId !== 'all')
          ? venues.filter(v => v.id === activeVenueId)
          : venues;
        baseFunnels = targetVenues.map(v => ({
          id: `post_sale_${v.id}`,
          name: `Funil Pós-Venda • ${v.name}`,
          category: 'Pós-Venda',
          description: `Gestão de clientes, onboarding, visitas técnicas e degustações de ${v.name}`,
          venueId: v.id,
          icon: 'shield',
          badgeColor: '#06B6D4',
          isFixed: false,
          isPostSale: true,
          allowedRoles: ['pos_venda', 'master', 'admin'],
          stages: bySegment(DEFAULT_POST_SALE_FORM_STAGES, serviceStages(SERVICE_POST_SALE_STAGES)),
          order: 0,
        }));
      }
    } else {
      baseFunnels = funnels.filter(f => !f.isPostSale && f.category !== 'Pós-Venda');
    }

    return baseFunnels.filter(funnel => {
      // 1. Collaborator Access Restriction (Managers/Master can see all; regular SDRs/Closers see only allowed)
      // Só restringe se houver pessoa na lista: agentes de IA (fora de "collaborators") não fecham o funil para a equipe
      if (!bypassesRestrictions && effectiveUser?.id && funnel.allowedCollaboratorIds?.some(id => collaborators.some(c => c.id === id))) {
        if (!funnel.allowedCollaboratorIds.includes(effectiveUser.id)) return false;
      }

      // 2. Filtro estrito de Negócio Selecionada no Topo (activeVenueId)
      if (activeVenueId && activeVenueId !== 'all' && activeVenueId !== 'multi') {
        if (funnel.disabledVenueIds && funnel.disabledVenueIds.includes(activeVenueId)) {
          return false;
        }
        const linkedVenues = getLinkedVenuesForFunnel(funnel);
        if (linkedVenues.length > 0) {
          if (!linkedVenues.some(v => v.id === activeVenueId)) return false;
        } else if (funnel.venueId && funnel.venueId !== 'all' && funnel.venueId !== activeVenueId) {
          return false;
        }
      }

      return true;
    });
  }, [funnels, venues, activeVenueId, userAllowedVenueIds, canConfigureFunnels, bypassesRestrictions, currentUser, isPostSaleView, collaborators]);

  // Números da central de funis: só calculados com a central aberta, com os leads agrupados por funil uma única vez
  const hubLeads = selectedFunnelId ? null : leads;
  const [hubCounts, setHubCounts] = useState<Record<string, { total: number; period: number }>>({});
  const hubCountKey = selectedFunnelId ? '' : baseFunnelsList.map(f => f.id).join(',');
  const hubVenueKey = activeVenueId && activeVenueId !== 'all' && activeVenueId !== 'multi' ? activeVenueId : (userAllowedVenueIds || []).join(',');
  useEffect(() => {
    if (!hubCountKey) return;
    let alive = true;
    void loadWonLeads(); // fechados (poucos): receita e conversão
    const venueIds = hubVenueKey ? hubVenueKey.split(',') : undefined;
    const createdSince = hubPeriodStartMs > 0 ? new Date(hubPeriodStartMs).toISOString() : undefined;
    void Promise.all(baseFunnelsList.map(async funnel => {
      const funnelIds = [funnel.id, ...funnels.filter(f => f.parentFunnelId === funnel.id).map(f => f.id)].filter(id => /^[0-9a-f-]{36}$/i.test(id));
      const count = async (since?: string) => {
        const [own, orphans] = await Promise.all([
          funnelIds.length ? countLeads({ funnelIds, venueIds, createdSince: since }) : Promise.resolve(0),
          funnel.isPrimary ? countLeads({ withoutFunnel: true, venueIds, createdSince: since }) : Promise.resolve(0),
        ]);
        return own === null || orphans === null ? null : own + orphans;
      };
      const total = await count();
      const period = createdSince ? await count(createdSince) : total;
      return total === null || period === null ? null : [funnel.id, { total, period }] as const;
    })).then(entries => { if (alive) setHubCounts(Object.fromEntries(entries.filter(e => e !== null))); });
    return () => { alive = false; };
  }, [hubCountKey, hubVenueKey, hubPeriodStartMs, countLeads, loadWonLeads]); // eslint-disable-line react-hooks/exhaustive-deps

  const funnelsList = useMemo(() => {
    const byFunnelId = new Map<string, Lead[]>();
    const withoutFunnel: Lead[] = [];
    (hubLeads || []).forEach(l => {
      const isExtraContact = Boolean(
        l.group === 'Fornecedor' || l.group === 'Colaborador' ||
        (Array.isArray(l.tags) && l.tags.some(t => { const low = t.toLowerCase(); return low === 'fornecedor' || low === 'colaborador'; }))
      );
      if (isExtraContact) return;
      if (activeVenueId && activeVenueId !== 'all' && l.venueId !== activeVenueId) return;
      if (!l.funnelId) { withoutFunnel.push(l); return; }
      const list = byFunnelId.get(l.funnelId);
      if (list) list.push(l); else byFunnelId.set(l.funnelId, [l]);
    });

    return baseFunnelsList.map(funnel => {
      // Calculate dynamic metrics per funnel strictly for this funnel (filtered by activeVenueId if set)
      const isFunnelPostSale = Boolean(funnel.isPostSale || funnel.category === 'Pós-Venda' || funnel.category === 'pos_venda' || funnel.id === 'post_sale_default');
      const childIds = new Set(funnels.filter(f => f.parentFunnelId === funnel.id).map(f => f.id));
      const nameKey = funnel.name.toLowerCase().trim();
      const funnelLeads: Lead[] = [];
      const take = (l: Lead) => {
        const isClient = Boolean(l.isClient === true || l.group === 'Pós-Venda' || (Array.isArray(l.tags) && l.tags.some(t => t.toLowerCase() === 'cliente')));
        // Se o lead pertence expressamente a este funil, respeita o vínculo com o funil
        if (isFunnelPostSale && !isClient && l.funnelId !== funnel.id) return;
        if (!isFunnelPostSale && isClient && l.funnelId !== funnel.id) return;
        funnelLeads.push(l);
      };
      byFunnelId.forEach((list, key) => {
        if (key === funnel.id || childIds.has(key) || key.toLowerCase().trim() === nameKey) list.forEach(take);
      });
      if (funnel.isPrimary) withoutFunnel.forEach(take);

      // Fechamentos e conversão só do período escolhido na central (mês atual por padrão)
      const isClosedStage = (l: any) => {
        const s = l.stage as string;
        return s === 'contract_signed' || s === 'deal_closed' || s === 'contrato_fechado';
      };
      const tsOf = (v?: string | null) => (v ? new Date(v).getTime() || 0 : 0);
      const closedAtOf = (l: any) => tsOf(l.contractSignedAt) || tsOf(l.closedAt) || tsOf(l.updatedAt) || tsOf(l.createdAt);
      const closedInPeriod = funnelLeads.filter(l => isClosedStage(l) && closedAtOf(l) >= hubPeriodStartMs);
      const leadsInPeriod = hubPeriodStartMs > 0 ? funnelLeads.filter(l => tsOf(l.createdAt) >= hubPeriodStartMs) : funnelLeads;
      const referralTotalRevenue = closedInPeriod.reduce((acc, curr) => acc + (curr.dealValue || 0), 0);
      const counted = hubCounts[funnel.id];
      const periodCount = counted?.period ?? leadsInPeriod.length;
      const referralConversion = periodCount > 0
        ? Math.min(100, Math.round((leadsInPeriod.filter(isClosedStage).length / periodCount) * 100))
        : 0;

      const venue = venues.find(v => v.id === funnel.venueId);

      return {
        ...funnel,
        venueName: funnel.venueId === 'all' ? bySegment('Todas as Casas', 'Todos os negócios') : (venue?.name || 'Geral'),
        venueLogo: venue?.logoUrl,
        venueBallroom: venue?.ballroomImageUrl,
        venueAddress: venue?.address,
        leadCount: counted?.total ?? funnelLeads.length,
        openPipelineValue: referralTotalRevenue || 0,
        conversionRate: referralConversion || 0,
        buttonText: 'Acessar Funil',
      };
    });
  }, [baseFunnelsList, hubLeads, funnels, venues, activeVenueId, hubPeriodStartMs, hubCounts]);

  useEffect(() => {
    if (funnelsList.length > 0 && selectedFunnelId) {
      const exists = funnelsList.some(f => f.id === selectedFunnelId);
      if (!exists) {
        setSelectedFunnelId(null);
      }
    }
  }, [selectedFunnelId, funnelsList]);

  useEffect(() => {
    if (initialLeadId) {
      const targetLead = leads.find(l => l.id === initialLeadId);
      if (!targetLead) void ensureLead(initialLeadId);
      // o funil do próprio lead; sem o lead carregado ainda, mantém o funil já escolhido (nunca o primeiro da lista)
      const targetFunnelId = (targetLead?.funnelId && funnelsList.some(f => f.id === targetLead.funnelId)) ? targetLead.funnelId
        : (selectedFunnelId || funnelsList.find(f => targetLead && f.venueId === targetLead.venueId)?.id || null);
      if (!targetFunnelId && (!targetLead || funnelsList.length === 0)) return; // espera os dados chegarem
      if (targetFunnelId && targetFunnelId !== selectedFunnelId) setSelectedFunnelId(targetFunnelId);
      setActiveLeadIdForWorkspace(initialLeadId);
      setViewMode('workspace');
      try {
        const url = new URL(window.location.href);
        url.searchParams.set('lead_id', initialLeadId);
        if (targetFunnelId) url.searchParams.set('funnel_id', targetFunnelId);
        window.history.replaceState(window.history.state, '', url.pathname + url.search + url.hash);
      } catch { }
      if (onLeadOpened) onLeadOpened();
    }
  }, [initialLeadId, leads.length > 0, funnelsList.length > 0, leads.some(l => l.id === initialLeadId)]); // eslint-disable-line react-hooks/exhaustive-deps

  const renderFunnelIcon = (iconName?: string, size = 16, color?: string) => {
    return renderFunnelOrStageIcon(iconName, size, color, 'target');
  };

  const renderFunnelVisual = (funnel: { icon?: string; customImageUrl?: string; badgeColor?: string; name?: string }, size = 16, containerSize = 34) => {
    if (funnel.customImageUrl) {
      return (
        <div style={{
          width: `${containerSize}px`,
          height: `${containerSize}px`,
          borderRadius: '10px',
          overflow: 'hidden',
          border: `1px solid ${funnel.badgeColor || 'var(--brand, #3B82F6)'}40`,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          background: '#0F172A',
          flexShrink: 0,
        }}>
          <img loading="lazy" decoding="async" src={funnel.customImageUrl} alt={funnel.name || 'Funil'} style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
        </div>
      );
    }

    return (
      <div style={{
        width: `${containerSize}px`,
        height: `${containerSize}px`,
        borderRadius: '10px',
        // Fundo escuro fixo: o ícone na cor do funil fica legível (antes ficava amarelo sobre amarelo claro)
        background: '#0F172A',
        border: `1px solid ${funnel.badgeColor || 'var(--brand, #3B82F6)'}55`,
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        flexShrink: 0,
      }}>
        {renderFunnelIcon(funnel.icon || 'target', size, funnel.badgeColor || '#3B82F6')}
      </div>
    );
  };

  const currentFunnel = useMemo(() => {
    return funnelsList.find(f => f.id === selectedFunnelId) || funnelsList[0];
  }, [funnelsList, selectedFunnelId]);

  // Subfunis deste funil: os leads deles aparecem na etapa que os representa
  const subFunnels = useMemo(() => funnels.filter(f => f.parentFunnelId === currentFunnel?.id), [funnels, currentFunnel?.id]);
  const parentFunnel = useMemo(() => funnels.find(f => f.id === currentFunnel?.parentFunnelId), [funnels, currentFunnel?.parentFunnelId]);
  const boardLeads = useMemo(() => {
    if (subFunnels.length === 0) return leads;
    return leads.map(l => {
      const sub = subFunnels.find(f => f.id === l.funnelId);
      if (!sub?.parentStageId) return l;
      const stage = sub.stages?.find(s => s.id === l.stage);
      if (stage?.isWon || stage?.isLoss) return l;
      return { ...l, stage: sub.parentStageId as CrmStage, subStageName: stage?.name };
    });
  }, [leads, subFunnels]);

  // Todo funil volta ao padrão do cargo; a escolha vale enquanto estiver no mesmo funil
  useEffect(() => { setLeadOwnershipFilter(defaultOwnership); }, [currentFunnel?.id, defaultOwnership]);

  const isPostSaleFunnel = useMemo(() => {
    if (!currentFunnel) return false;
    return (
      currentFunnel.isPostSale === true ||
      currentFunnel.allowedRoles?.includes('pos_venda') ||
      currentFunnel.category === 'Pós-Venda'
    );
  }, [currentFunnel]);

  // Somente visualização: quem tem o setor marcado mas não tem cargo nele (regra geral) ou pós-venda olhando funil comercial
  const funnelSectorAccess = sectorAccessOf(isPostSaleFunnel ? 'pos_venda' : 'comercial');
  const isSectorViewOnly = funnelSectorAccess === 'view';
  const isReadOnlyForPosVenda = (currentUser?.role === 'pos_venda' && !isPostSaleFunnel) || isSectorViewOnly;

  const isLeadSpectator = (l: Lead) => {
    const viewer = (effectiveUser || currentUser) as any;
    if (isReadOnlyForPosVenda) return true;
    if (canActOnAnyLead(viewer, isPostSaleFunnel ? 'pos_venda' : 'comercial')) return false;
    const hasAssignee = Boolean(l.sdrId || l.closerId || l.sdrName?.trim() || l.closerName?.trim() || l.assignedTo?.trim());
    return hasAssignee && !isCollaboratorAssignedToLead(l, viewer);
  };

  const collabIdSet = useMemo(() => new Set((collaborators || []).map(c => c.id)), [collaborators]);

  const renderColumnIcon = (iconOrStage: string, size = 15, color?: string) => {
    return renderFunnelOrStageIcon(iconOrStage, size, color, 'layers');
  };

  const baseColumns = useMemo(() => {
    let rawStages: FunnelStageConfig[] = (currentFunnel?.stages && currentFunnel.stages.length > 0)
      ? currentFunnel.stages
      : (isPostSaleView ? bySegment(DEFAULT_POST_SALE_FORM_STAGES, serviceStages(SERVICE_POST_SALE_STAGES)) : bySegment(DEFAULT_FORM_STAGES, serviceStages(SERVICE_STAGES)));

    // Se isEntryStageActive for falso, oculta a primeira etapa se for a etapa de entrada
    const isEntryActive = Boolean(currentFunnel?.isEntryStageActive);
    if (!isEntryActive) {
      rawStages = rawStages.filter((st, idx) => {
        const isEntryName = st.name.toLowerCase().includes('entrada') || st.name.toLowerCase().includes('novo lead');
        const isEntryId = st.id === 'new_lead' || st.id === 'onboarding';
        if (idx === 0 && (isEntryName || isEntryId || (st.isFixed && !st.isWon && !st.isLoss))) {
          return false;
        }
        return true;
      });
    } else {
      const hasEntry = rawStages.some(st => st.id === 'new_lead' || st.id === 'onboarding' || st.name.toLowerCase().includes('entrada'));
      if (!hasEntry) {
        rawStages = [
          { id: 'new_lead', name: 'NOVO LEAD', color: '#EF4444', icon: 'inbox', isFixed: true, order: 0 },
          ...rawStages.map((st, i) => ({ ...st, order: i + 1 }))
        ];
      }
    }

    // Se isWonStageEnabled for expressamente falso, oculta a etapa de ganho deste funil (funil de passagem)
    if (currentFunnel?.isWonStageEnabled === false) {
      rawStages = rawStages.filter(st => !st.isWon && st.id !== 'deal_closed' && st.id !== 'contrato_fechado');
    }

    // Delimitação de Acesso por Colaborador: se a etapa tiver allowedCollaboratorIds configurado,
    // apenas os colaboradores autorizados visualizam a etapa (Gerentes e Master têm acesso total irrestrito)
    if (!bypassesRestrictions && effectiveUser?.id) {
      rawStages = rawStages.filter(st => canCollaboratorSeeStage(currentFunnel, st, effectiveUser));
    }

    return rawStages.map((st, idx) => ({
      id: (st.id as string) || `stage_${idx}`,
      title: st.name,
      icon: st.icon,
      hints: st.hints,
      isMeetingStage: Boolean(st.isMeetingStage),
      headerColor: st.color || '#3B82F6',
      bgColor: `${st.color || '#3B82F6'}12`,
      borderColor: `${st.color || '#3B82F6'}40`,
      isWon: Boolean(st.isWon),
      isLoss: Boolean(st.isLoss),
      alwaysCollapsed: Boolean(st.alwaysCollapsed),
      allowedCollaboratorIds: st.allowedCollaboratorIds,
    }));
  }, [currentFunnel, isPostSaleView, bypassesRestrictions, effectiveUser]);

  // Trocar de funil com a conversa aberta mantém a mesma pessoa; sem cadastro no destino, abre o quadro
  const trackOpenCard = useKeepCardAcrossFunnels({
    funnelId: currentFunnel?.id,
    isInbox: viewMode === 'workspace',
    requestedCardId: activeLeadIdForWorkspace,
    find: (target, cardId) => findCardInFunnel(cardId, target, { funnels, leads, clients }),
    keep: cardId => { setActiveLeadIdForWorkspace(cardId); setViewMode('workspace'); },
    missing: (cardId, target) => {
      toast.info(`${leads.find(l => l.id === cardId)?.name || 'Este contato'} não tem cadastro em ${funnels.find(f => f.id === target)?.name || 'outro funil'}. Abrindo o quadro.`);
      setActiveLeadIdForWorkspace(null);
    },
  });

  // Visualizações personalizadas do Kanban: só filtram/ordenam as colunas já permitidas para a pessoa
  // as visualizações ficam no funil principal e podem abrir um subfunil dele
  const viewRootId = currentFunnel?.parentFunnelId || currentFunnel?.id;
  const funnelViews = useFunnelViews(viewRootId, currentUser?.id, currentUser?.masterId || currentUser?.id,
    Boolean(currentUser && (isUserDirector(currentUser as any) || isUserManager(currentUser as any))));
  const boardView = viewForBoard(funnelViews.active, viewRootId, currentFunnel?.id);
  const columns = useMemo(() => applyFunnelView(baseColumns, boardView), [baseColumns, boardView]);
  // Etapa escondida pela visualização vale também para a Lista, o resumo e a Caixa de Entrada
  const outOfView = useCallback((l: Lead) => {
    if (!boardView) return false;
    const col = getLeadMatchedColumnId(l, baseColumns);
    return Boolean(col) && !columns.some(c => c.id === col);
  }, [boardView, baseColumns, columns]);

  // SDR: lead que a gerência assumiu inteiro sai do quadro; continua aparecendo quando o SDR também participa dele
  const managementOnlyIds = useMemo(() => {
    const viewer = (effectiveUser || currentUser) as any;
    const ids = new Set<string>();
    const sector = isPostSaleFunnel ? 'pos_venda' : 'comercial';
    if (!viewer || canManageCommercial(viewer) || canActOnAnyLead(viewer, sector)) return ids;
    const management = new Set((collaborators || []).filter(c => canManageCommercial(c as any)).map(c => c.id));
    if (viewer.masterId) management.add(viewer.masterId);
    leads.forEach(l => {
      const responsible = l.sdrId || l.closerId;
      if (responsible && management.has(responsible) && !isCollaboratorAssignedToLead(l, viewer)) ids.add(l.id);
    });
    return ids;
  }, [leads, collaborators, effectiveUser, currentUser, isPostSaleFunnel]);
  // Filtros fixos da visualização aberta mandam sobre os filtros manuais (so os campos que ela define)
  const viewF = useMemo(() => viewFiltersOf(boardView), [boardView]);
  const eff = useMemo(() => ({
    ...filterState,
    period: (viewF.period || filterState.period) as FilterState['period'],
    customStartDate: viewF.period ? viewF.customStartDate : filterState.customStartDate,
    customEndDate: viewF.period ? viewF.customEndDate : filterState.customEndDate,
    collaboratorId: viewF.collaboratorId || filterState.collaboratorId,
    sortBy: viewF.sortBy || filterState.sortBy,
    tasting: viewF.tasting || extraFilters.tasting,
    visit: viewF.visit || extraFilters.visit,
  }), [filterState, viewF, extraFilters]);

  // Ao trocar de funil ou subfunil: primeiro pinta o cinza, depois monta o quadro
  const switching = useSwitching(selectedFunnelId ? currentFunnel?.id || '' : ''); // na central a chave é vazia
  // Só o que está em uso vem na abertura: os leads do funil são buscados quando ele é aberto
  const funnelLoadIds = selectedFunnelId && currentFunnel ? [currentFunnel.id, ...subFunnels.map(f => f.id)].join(',') : '';
  const funnelLoadVenues = currentUser?.role !== 'master' && currentUser?.venueIds?.length ? currentUser.venueIds.join(',') : '';
  const [funnelReadyKey, setFunnelReadyKey] = useState('');
  useEffect(() => {
    if (!funnelLoadIds) return;
    let alive = true;
    void loadFunnelLeads(funnelLoadIds.split(','), funnelLoadVenues ? funnelLoadVenues.split(',') : undefined).then(ok => {
      if (!alive) return;
      if (!ok) toast.error('Não foi possível carregar todos os leads deste funil. Recarregue a página.');
      setFunnelReadyKey(funnelLoadIds);
    });
    return () => { alive = false; };
  }, [funnelLoadIds, funnelLoadVenues, loadFunnelLeads]); // eslint-disable-line react-hooks/exhaustive-deps
  const firstLoading = (!isInitialSyncComplete && !hasCachedData && leads.length === 0) || (Boolean(funnelLoadIds) && funnelReadyKey !== funnelLoadIds);

  useLayoutEffect(() => { pauseListAnimations(); }, [search]);

  // Voltar da caixa de entrada ou da lista devolve o quadro onde estava (rolagem e quantidade de cards por etapa)
  useLayoutEffect(() => {
    const el = boardRef.current;
    if (viewMode !== 'kanban' || !el || switching || firstLoading) return;
    const saved = boardMemory.get(currentFunnel?.id || '');
    el.scrollLeft = saved?.left ?? 0;
    el.scrollTop = saved?.top ?? 0;
  }, [viewMode, currentFunnel?.id, switching, firstLoading]);
  const rememberBoardScroll = (e: React.UIEvent<HTMLDivElement>) => {
    if (switching || firstLoading || e.target !== e.currentTarget) return;
    const id = currentFunnel?.id || '';
    boardMemory.set(id, { left: e.currentTarget.scrollLeft, top: e.currentTarget.scrollTop, cols: boardMemory.get(id)?.cols ?? colVisible });
  };

  // Filter and Sort leads strictly isolated for the selected Funnel
  const deferredSearch = useDeferredValue(search);
  const filteredLeads = useMemo(() => {
    if (switching || !selectedFunnelId) return [];
    const subFunnelIds = new Set(subFunnels.map(f => f.id));
    const matching = boardLeads.filter(l => {
      // 1. Mandatory Strict Funnel Matching:
      if (currentFunnel) {
        if (!l.funnelId) return false; // Lead desindexado (sem funil) NUNCA deve aparecer no Kanban de funis
        const matchesId = l.funnelId === currentFunnel.id || subFunnelIds.has(l.funnelId);
        const matchesName = l.funnelId.toLowerCase().trim() === currentFunnel.name.toLowerCase().trim();
        if (!matchesId && !matchesName) return false;
      } else if (activeVenueId && activeVenueId !== 'all') {
        if (l.venueId !== activeVenueId) return false;
      }

      // 0. Fornecedores e Colaboradores NUNCA aparecem no Kanban (somente na Caixa de Entrada / Mensagens)
      const isExtraContact = Boolean(
        l.group === 'Fornecedor' || l.group === 'Colaborador' ||
        (Array.isArray(l.tags) && l.tags.some(t => { const low = t.toLowerCase(); return low === 'fornecedor' || low === 'colaborador'; }))
      );
      if (isExtraContact) return false;

      if (managementOnlyIds.has(l.id) || outOfView(l)) return false;

      // Filtro do agente de IA
      if (agentFilter === 'bot' && !isAgentLead(agentStates.get(l.id))) return false;
      if (agentFilter === 'help' && agentStates.get(l.id)?.state !== 'needs_human') return false;

      // 0b. REGRA SUPREMA E INEGIOCIÁVEL: ISOLAMENTO TOTAL ENTRE LEADS COMERCIAIS E CLIENTES (PÓS-VENDA)
      const isClientRecord = Boolean(
        l.isClient === true ||
        l.group === 'Pós-Venda' ||
        (Array.isArray(l.tags) && l.tags.some(t => t.toLowerCase() === 'cliente'))
      );

      if (isPostSaleFunnel || isPostSaleView) {
        // No Sucesso do Cliente (Pós-Venda), É TERMINANTEMENTE PROIBIDO aparecer lead comercial.
        // Se por qualquer falha ou configuração um contato não for cliente, ele NÃO aparece no Sucesso do Cliente.
        if (!isClientRecord) return false;
      } else {
        // Nos Funis Comerciais normais, clientes pós-venda não devem poluir a esteira de vendas.
        // EXCEÇÃO CRÍTICA: Se o lead foi explicitamente indexado neste funil comercial (l.funnelId === currentFunnel.id),
        // ele pertence legitimamente a esta esteira (ex: contato reengajado via WhatsApp da unidade ou triagem).
        if (isClientRecord) {
          if (!currentFunnel || (l.funnelId !== currentFunnel.id && !subFunnels.some(f => f.id === l.funnelId))) {
            return false;
          }
        }
      }

      // Lead unido a outro: vive dentro do card principal e não pode ter card próprio
      if (l.linkedParentId) return false;

      // Filtro de Leads Removidos do Funil
      if (showRemovedLeads) {
        if (!l.isRemovedFromFunnel) return false;
      } else {
        if (l.isRemovedFromFunnel) return false;
      }

      // Restrição Estrita de Etapa Autorizada no Kanban:
      // Se o colaborador não é Gerente/Master, o lead só entra se sua etapa corresponder a uma coluna visível
      if (!bypassesRestrictions && columns.length > 0) {
        const matchedColId = getLeadMatchedColumnId(l, columns);
        if (!matchedColId) return false;
      }

      // Ownership Filter: Meus Leads vs Em Aberto vs Todos
      if (leadOwnershipFilter === 'mine') {
        if (!isCollaboratorAssignedToLead(l, effectiveUser || currentUser)) return false;
      } else if (leadOwnershipFilter === 'open') {
        const s = (l.stage || '').toLowerCase();
        if (s === 'contract_signed' || s === 'deal_closed' || s === 'contrato_fechado' || s === 'lost' || s === 'cancelado') return false;
      }

      // 2. Debutante Filter
      if (eff.debutanteId && eff.debutanteId !== 'all' && l.debutanteId !== eff.debutanteId) return false;

      // 3. Collaborator / SDR / Closer Filter
      if (eff.collaboratorId !== 'all') {
        const targetCollab = collaborators.find(c => c.id === eff.collaboratorId);
        const targetCollabName = (targetCollab?.name || '').trim().toLowerCase();
        const matchesCollabName = (stored?: string) => {
          if (!stored || !targetCollabName) return false;
          const s = stored.trim().toLowerCase();
          return s === targetCollabName || targetCollabName.includes(s) || s.includes(targetCollabName) || (s.length >= 3 && targetCollabName.split(' ')[0] === s.split(' ')[0]);
        };
        const matchesCollab = l.sdrId === eff.collaboratorId ||
          l.closerId === eff.collaboratorId ||
          (l.participants || []).some(p => p.collaboratorId === eff.collaboratorId) ||
          matchesCollabName(l.sdrName) ||
          matchesCollabName(l.closerName) ||
          matchesCollabName(l.assignedTo);
        if (!matchesCollab) return false;
      }

      // 4. Search Filter
      if (deferredSearch.trim()) {
        // sem acento/maiúscula; telefone comparado só pelos dígitos
        const norm = (v: unknown) => String(v ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
        const q = norm(deferredSearch.trim());
        const qDigits = deferredSearch.replace(/\D/g, '');
        const matchesName = norm(l.name).includes(q);
        const matchesPhone = qDigits.length >= 3 && String(l.phone || '').replace(/\D/g, '').includes(qDigits);
        const matchesDeb = norm(l.debutanteName).includes(q);
        const matchesCode = norm((l as any).code).includes(q);
        if (!matchesName && !matchesPhone && !matchesDeb && !matchesCode) return false;
      }

      // 5. Period Filter (janela movel: semana/mes viram sozinhos)
      if (!periodMatches(eff.period, l.createdAt, eff.customStartDate, eff.customEndDate)) return false;

      // 6. Degustacao / Visita
      if (!commitmentMatches(eff.tasting, l.tastingCommitment)) return false;
      if (!commitmentMatches(eff.visit, l.visitCommitment)) return false;

      return true;
    });

    return sortLeadsByCriteria(matching, eff.sortBy || 'waiting_time', collabIdSet);
  }, [boardLeads, subFunnels, currentFunnel, activeVenueId, eff, deferredSearch, leadOwnershipFilter, currentUser, effectiveUser, isManagerOrMaster, bypassesRestrictions, columns, collabIdSet, showRemovedLeads, agentFilter, agentStates, managementOnlyIds, outOfView, switching, selectedFunnelId]);

  // Resumo do topo: sempre sobre os leads que estão na tela (filtros, busca e responsável)
  const funnelTotals = useMemo(() => {
    const won = new Set<string>(['contract_signed', 'deal_closed', 'contrato_fechado']);
    (currentFunnel?.stages || []).forEach(s => { if (s.isWon) won.add(String(s.id)); });
    const contractValue = new Map<string, number>();
    (clients || []).forEach(c => { if (c.commercialLeadId) contractValue.set(c.commercialLeadId, Number(c.baseContractValue || c.dealValue || 0)); });
    const lost = new Set<string>(['lost', 'cancelado', 'recusado', 'perdido']);
    (currentFunnel?.stages || []).forEach(s => { if (s.isLoss) lost.add(String(s.id)); });
    let closings = 0;
    let revenue = 0;
    let openValue = 0;
    let openCount = 0;
    // Fechamentos e faturamento são do mês atual (mesma data de fechamento usada na central de funis)
    const monthStart = new Date(new Date().getFullYear(), new Date().getMonth(), 1).getTime();
    const closedAtOf = (l: any) => [l.contractSignedAt, l.closedAt, l.updatedAt, l.createdAt].map(v => (v ? new Date(v).getTime() || 0 : 0)).find(Boolean) || 0;
    filteredLeads.forEach(l => {
      if (!won.has(String(l.stage))) {
        // Na mesa: preço já informado (valor da venda ou entrada + parcelas) em lead que não ganhou nem perdeu
        if (lost.has(String(l.stage))) return;
        const price = Number(l.dealValue || 0) || Number(l.downPayment || 0) + Number(l.installments || 0) * Number(l.installmentValue || 0);
        if (price > 0) { openValue += price; openCount += 1; }
        return;
      }
      if (closedAtOf(l) < monthStart) return;
      closings += 1;
      revenue += contractValue.get(l.id) || Number(l.dealValue || 0);
    });
    return { closings, revenue, openValue, openCount };
  }, [filteredLeads, currentFunnel, clients]);

  // Filtros do Kanban (periodo, responsavel, unidade, debutante, agente) tambem valem na caixa de entrada do funil
  const inboxRestrictIds = useMemo(() => {
    const active = eff.period !== 'all' || eff.tasting !== 'all' || eff.visit !== 'all' || eff.collaboratorId !== 'all' || eff.venueId !== 'all'
      || Boolean(eff.debutanteId && eff.debutanteId !== 'all') || agentFilter !== 'all';
    return active ? new Set((filteredLeads || []).map(l => l.id)) : null;
  }, [eff, agentFilter, filteredLeads]);

  const inboxHiddenIds = useMemo(() => {
    const ids = new Set(managementOnlyIds);
    if (currentFunnel) leads.forEach(l => { if (l.funnelId === currentFunnel.id && outOfView(l)) ids.add(l.id); });
    return ids.size ? ids : null;
  }, [leads, currentFunnel, managementOnlyIds, outOfView]);

  // Mensagens pendentes/não lidas estritamente escopadas para os leads visíveis no funil/filtros ativos
  const totalUnreadMessages = useMemo(() => {
    return (filteredLeads || []).reduce((acc, l) => {
      const unread = Number((l as any).unreadMessagesCount ?? (l as any).unreadCount ?? (l as any).pendingMessagesCount ?? 0);
      return acc + (unread > 0 ? unread : 0);
    }, 0);
  }, [filteredLeads]);

  // Cards visiveis por etapa (20 de inicio; +20 ao rolar). O total da coluna continua sendo o de TODOS os leads da etapa.
  const [colVisible, setColVisible] = useState<Record<string, number>>({});
  const showMoreInColumn = (colId: string) => setColVisible(prev => {
    const next = { ...prev, [colId]: (prev[colId] ?? KANBAN_COLUMN_INITIAL) + KANBAN_COLUMN_STEP };
    const id = currentFunnel?.id || '';
    boardMemory.set(id, { left: boardRef.current?.scrollLeft ?? 0, top: boardRef.current?.scrollTop ?? 0, cols: next });
    return next;
  });

  useEffect(() => { setColVisible(boardMemory.get(currentFunnel?.id || '')?.cols ?? {}); }, [currentFunnel?.id]);

  const [mobileStageId, setMobileStageId] = useState<string | null>(null);
  const [mobileFiltersOpen, setMobileFiltersOpen] = useState(false);
  const [mobileMoveLead, setMobileMoveLead] = useState<any>(null);
  const leadsByColumn = useMemo(() => {
    const map = new Map<string, Lead[]>();
    filteredLeads.forEach(l => {
      const id = getLeadMatchedColumnId(l, columns);
      const list = map.get(id);
      if (list) list.push(l); else map.set(id, [l]);
    });
    return map;
  }, [filteredLeads, columns]);

  // Celular: uma etapa por vez. A coluna de entrada vazia continua sem aparecer
  const isEmptyEntry = (col: { id: string; title: string }) => (col.id === 'new_lead' || col.id === 'onboarding' || col.title.toLowerCase().includes('entrada') || col.title.toLowerCase().includes('novo lead')) && !leadsByColumn.get(col.id)?.length;
  const mobileColumnIds = columns.filter(col => !isEmptyEntry(col)).map(col => col.id);
  const activeMobileStage = (mobileStageId && mobileColumnIds.includes(mobileStageId) ? mobileStageId : mobileColumnIds.find(id => leadsByColumn.get(id)?.length) || mobileColumnIds[0]) || null;
  const stageSwipe = useStageSwipe(mobileColumnIds, activeMobileStage, setMobileStageId);

  // Selo de duplicado: índice por funil + 8 últimos dígitos (a confirmação continua sendo isPhoneMatch)
  const phoneIndex = useMemo(() => {
    const map = new Map<string, Lead[]>();
    leads.forEach(l => {
      const digits = (l.phone || '').replace(/\D/g, '');
      if (digits.length < 8) return;
      const key = `${l.funnelId}|${digits.slice(-8)}`;
      const list = map.get(key);
      if (list) list.push(l); else map.set(key, [l]);
    });
    return map;
  }, [leads]);

  const removedLeadsCount = useMemo(() => {
    return leads.filter(l => {
      if (!l.isRemovedFromFunnel) return false;
      if (currentFunnel) {
        return l.funnelId === currentFunnel.id || l.funnelId?.toLowerCase().trim() === currentFunnel.name.toLowerCase().trim();
      }
      return true;
    }).length;
  }, [leads, currentFunnel]);

  // Funções para controle de colunas recolhidas com escopo estrito por funil
  const getFunnelColKey = (colId: string, funnelId?: string) => {
    const fId = funnelId || currentFunnel?.id || selectedFunnelId || 'default';
    return `${fId}:${colId}`;
  };

  // "Sempre fechado" (etapa marcada no funil): abre recolhida, como ganho e perdido
  const isDefaultCollapsedCol = (colId: string, col?: { isWon?: boolean; isLoss?: boolean; alwaysCollapsed?: boolean }) => {
    return ['deal_closed', 'contrato_fechado', 'lost', 'cancelado', 'recusado', 'perdido'].includes(colId) || Boolean(col?.isWon || col?.isLoss || col?.alwaysCollapsed);
  };

  const isColumnCollapsed = (colId: string, col?: { isWon?: boolean; isLoss?: boolean; alwaysCollapsed?: boolean }, funnelId?: string) => {
    const key = getFunnelColKey(colId, funnelId);
    if (collapsedColumns[key] !== undefined) {
      return Boolean(collapsedColumns[key]);
    }
    return isDefaultCollapsedCol(colId, col);
  };

  // ── Perdidos parados: não vêm na carga. A etapa mostra a contagem do banco e busca os cards quando é aberta ──
  const coldFunnelKey = currentFunnel ? [currentFunnel.id, ...subFunnels.map(f => f.id)].join(',') : '';
  const coldVenueKey = currentUser?.role !== 'master' && currentUser?.venueIds?.length ? currentUser.venueIds.join(',') : '';
  const [coldTotal, setColdTotal] = useState<{ key: string; n: number }>({ key: '', n: 0 });
  useEffect(() => {
    if (!coldFunnelKey) return;
    let alive = true;
    void countColdLeads(coldFunnelKey.split(','), coldVenueKey ? coldVenueKey.split(',') : undefined)
      .then(n => { if (alive) setColdTotal({ key: coldFunnelKey, n }); });
    return () => { alive = false; };
  }, [coldFunnelKey, coldVenueKey, countColdLeads]);
  const coldInMemory = useMemo(() => {
    const ids = new Set(coldFunnelKey.split(','));
    return leads.reduce((n, l) => n + (l.funnelId && ids.has(l.funnelId) && isColdLead(l) ? 1 : 0), 0);
  }, [leads, coldFunnelKey]);
  const coldRemaining = coldTotal.key === coldFunnelKey ? Math.max(0, coldTotal.n - coldInMemory) : 0;
  const lossColumn = columns.find(c => c.isLoss || c.id === 'lost');
  const lossOpen = Boolean(lossColumn) && !isColumnCollapsed(lossColumn!.id, lossColumn);
  const kanbanFiltered = Boolean(search.trim()) || leadOwnershipFilter !== 'all' || agentFilter !== 'all' || eff.collaboratorId !== 'all'
    || (Boolean(eff.debutanteId) && eff.debutanteId !== 'all') || eff.period !== 'all' || eff.tasting !== 'all' || eff.visit !== 'all';
  const loadingCold = React.useRef('');
  // posição da paginação por funil: a busca também traz perdidos para a memória, então não dá para contar por eles
  const coldPage = React.useRef<Record<string, number>>({});
  const fetchCold = useCallback((everything: boolean) => {
    if (!coldFunnelKey || loadingCold.current === coldFunnelKey) return;
    loadingCold.current = coldFunnelKey;
    const offset = coldPage.current[coldFunnelKey] || 0;
    void loadColdLeads({
      funnelIds: coldFunnelKey.split(','), venueIds: coldVenueKey ? coldVenueKey.split(',') : undefined,
      ...(everything ? {} : { limit: 40, offset }),
    }).then(found => { if (!everything) coldPage.current[coldFunnelKey] = offset + found; })
      .finally(() => { loadingCold.current = ''; });
  }, [coldFunnelKey, coldVenueKey, loadColdLeads]);
  // etapa aberta: os primeiros 40; com filtro, todos os do funil (o filtro é feito na tela)
  useEffect(() => {
    if (!lossOpen || coldRemaining === 0) return;
    if (kanbanFiltered) fetchCold(true);
    else if (coldInMemory < 40) fetchCold(false);
  }, [lossOpen, kanbanFiltered, coldRemaining, coldInMemory, fetchCold]);

  const toggleColumnCollapse = (colId: string) => {
    const key = getFunnelColKey(colId);
    const targetCol = columns.find(c => c.id === colId);
    const isCurrentlyCollapsed = isColumnCollapsed(colId, targetCol);

    if (!isCurrentlyCollapsed) {
      // Inicia fechamento: encolhe largura para 40px e fade-out suave dos cards
      setCollapsingColumns(prev => ({ ...prev, [key]: true }));
      setTimeout(() => {
        setCollapsedColumns(prev => ({ ...prev, [key]: true }));
        setCollapsingColumns(prev => ({ ...prev, [key]: false }));
      }, 200);
    } else {
      // Inicia abertura simétrica: desmarca colapsado, inicia em 40px com cards em opacidade 0 e anima abertura fluida para 280px
      setCollapsedColumns(prev => ({ ...prev, [key]: false }));
      setExpandingColumns(prev => ({ ...prev, [key]: 'starting' }));
      requestAnimationFrame(() => {
        requestAnimationFrame(() => {
          setExpandingColumns(prev => ({ ...prev, [key]: 'active' }));
        });
      });
      setTimeout(() => {
        setExpandingColumns(prev => {
          const copy = { ...prev };
          delete copy[key];
          return copy;
        });
      }, 240);
    }
  };

  // Drag and Drop Handlers
  const handleDragStart = (e: React.DragEvent, leadId: string) => {
    if (isReadOnlyForPosVenda) {
      e.preventDefault();
      return;
    }
    const targetLead = leads.find(l => l.id === leadId);
    if (targetLead && isLeadSpectator(targetLead)) {
      e.preventDefault();
      toast.warning('Modo Espectador: Você tem apenas permissão de visualização neste lead atribuído a outro colaborador.');
      return;
    }
    e.dataTransfer.setData('text/plain', leadId);
    setDraggedLeadId(leadId);
  };

  const handleDragOver = (e: React.DragEvent) => {
    e.preventDefault();
    if (boardRef.current) {
      const rect = boardRef.current.getBoundingClientRect();
      const x = e.clientX - rect.left;
      const y = e.clientY - rect.top;
      if (x < 75) {
        boardRef.current.scrollLeft -= 18;
      } else if (rect.width - x < 75) {
        boardRef.current.scrollLeft += 18;
      }
      if (y < 70) {
        boardRef.current.scrollTop -= 20;
      } else if (rect.height - y < 70) {
        boardRef.current.scrollTop += 20;
      }
    }
  };

  const handleDrop = (e: React.DragEvent, targetStage: string) => {
    e.preventDefault();
    markUserKanbanDrop();
    if (isReadOnlyForPosVenda) {
      toast.warning('A equipe de Pós-Venda opera em modo de visualização neste funil comercial. Para gerenciar etapas e interagir, selecione um Funil de Pós-Venda.');
      return;
    }

    const leadId = e.dataTransfer.getData('text/plain') || draggedLeadId;
    if (!leadId) return;

    const lead = leads.find(l => l.id === leadId);
    if (!lead) return;

    if (isLeadSpectator(lead)) {
      toast.warning(`Modo Espectador: Este lead está sob atendimento de ${lead.assignedTo || 'outro SDR'}. Apenas o responsável ou Gerentes/Master podem alterar a etapa.`);
      setDraggedLeadId(null);
      return;
    }

    const isPrivileged = isUserDirector(currentUser) || currentUser?.role === 'admin';
    if (currentUser?.role === 'sdr' && lead.sdrId && lead.sdrId !== currentUser.id && !isPrivileged) {
      toast.warning(`Este lead já está sendo atendido por ${lead.assignedTo || 'outro SDR'}. Apenas Gerentes ou Master podem reatribuir.`);
      setDraggedLeadId(null);
      return;
    }

    const targetStageConfig = (currentFunnel?.stages || []).find(s => s.id === targetStage);
    const isCurrentlyWon = lead.stage === 'contract_signed' || (lead.stage as string) === 'deal_closed' || (lead.stage as string) === 'contrato_fechado';
    const isTargetWon = Boolean(
      targetStageConfig?.isWon === true ||
      (targetStage as string) === 'contract_signed' ||
      (targetStage as string) === 'deal_closed' ||
      (targetStage as string) === 'contrato_fechado' ||
      (targetStage as string) === 'ganho'
    );

    // Regra F5 System: Leads que já avançaram no pipeline não podem retornar para a Caixa de Entrada
    const isTargetEntry = (targetStage as string) === 'new_lead' || (targetStage as string) === 'onboarding' || (columns.length > 0 && targetStage === columns[0].id && (columns[0].title.toLowerCase().includes('entrada') || columns[0].title.toLowerCase().includes('novo lead')));
    const isCurrentEntry = (lead.stage as string) === 'new_lead' || (lead.stage as string) === 'onboarding' || (columns.length > 0 && getLeadMatchedColumnId(lead, columns) === columns[0].id && (columns[0].title.toLowerCase().includes('entrada') || columns[0].title.toLowerCase().includes('novo lead')));
    if (isTargetEntry && !isCurrentEntry) {
      toast.warning('Regra do CRM: A coluna de entrada é exclusivamente uma porta de entrada do sistema. Leads que já avançaram no pipeline não podem retornar para ela.');
      setDraggedLeadId(null);
      return;
    }

    // Automação de Gatilho da Etapa: Transferência Automática de Funil
    const transferTrigger = targetStageConfig?.triggers?.find(t => (t.type === 'move_to_funnel' || (t as any).type === 'transfer_funnel') && t.targetFunnelId);
    if (transferTrigger && transferTrigger.targetFunnelId) {
      setDraggedLeadId(null);
      reassignLeadFunnel(leadId, transferTrigger.targetFunnelId, transferTrigger.targetStageId).then((ok: boolean) => {
        if (ok) {
          const destFunnel = funnels.find(f => f.id === transferTrigger.targetFunnelId);
          console.log(`[Automação] Lead "${lead.name}" transferido automaticamente para o funil "${destFunnel?.name || transferTrigger.targetFunnelId}".`);
        }
      });
      return;
    }

    // Se o lead já é um cliente ganho e está sendo movido de volta para uma etapa de negociação ativa
    if (isCurrentlyWon && !isTargetWon) {
      setReopeningLeadConfirm({ lead, targetStage });
      setDraggedLeadId(null);
      return;
    }

    if (isTargetWon) {

      setDealModalLead(lead);
      setDealModalTargetStage(targetStage);
      setIsCloseDealModalOpen(true);
    } else {
      updateLeadStage(leadId, targetStage as CrmStage, undefined, selectedFunnelId || undefined);

      // Automação de Gatilho de Ação: Agendamento Automático ao mover para etapa
      const scheduleTrigger = targetStageConfig?.triggers?.find(t => t.type === 'open_schedule');
      if (scheduleTrigger || targetStageConfig?.isMeetingStage) {
        const scheduleType: CommercialCommitmentType = scheduleTrigger?.scheduleType && scheduleTrigger.scheduleType !== 'any' ? scheduleTrigger.scheduleType : 'visit';

        // Já tem esse compromisso marcado para daqui para frente (ex.: o avatar marcou antes): não abre a tela de novo
        const checkTypes = scheduleTrigger?.scheduleType === 'any' ? ['visit', 'tasting'] : [scheduleType];
        void appointmentService.hasUpcomingBooking(lead.id, checkTypes).then(already => {
          if (already) return;
          const leadVenueConfig = venueAgendaConfigs.find(c => c.venueId === lead.venueId);
          const availabilityCheck = agendaAvailabilityService.hasUpcomingAvailableSlots(
            leadVenueConfig,
            scheduleType,
            appointments,
            venueEvents
          );

          if (!availabilityCheck.available && !(canManageCommercial(currentUser) && agendaAvailabilityService.isCommitmentTypeConfigured(leadVenueConfig, scheduleType))) {
            setUnavailableModal({
              isOpen: true,
              type: scheduleType,
              venueId: lead.venueId,
              venueName: venues.find(v => v.id === lead.venueId)?.name,
            });
          } else {
            setAutoScheduleLead({ lead, type: scheduleType });
          }
        });
      }
    }
    setDraggedLeadId(null);
  };

  const handleConfirmReopenNegotiation = () => {
    if (reopeningLeadConfirm) {
      updateLeadStage(reopeningLeadConfirm.lead.id, reopeningLeadConfirm.targetStage as CrmStage, undefined, selectedFunnelId || undefined);
      setReopeningLeadConfirm(null);
    }
  };

  const handleConfirmSale = (
    leadId: string,
    dealValue: number,
    packageSold: string,
    closerNotes?: string,
    extraOptions?: {
      contractTitle?: string;
      downPayment?: number;
      installmentsCount?: number;
      paymentPlan?: import('../../utils/paymentPlan').PaymentPlan;
      hasCreditCard?: boolean;
      contractSignedFileUrl?: string;
      contractSignedFileName?: string;
      paymentFileUrl?: string;
      paymentFileName?: string;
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
    }
  ) => {
    closeLeadSaleWithValue(leadId, dealValue, packageSold, undefined, closerNotes, {
      ...extraOptions,
      targetStageId: extraOptions?.targetStageId || dealModalTargetStage || undefined,
    });
    setDealModalLead(null);
    setDealModalTargetStage(null);
  };

  const funnelSummary = showRemovedLeads ? <span style={{ fontSize: '0.64rem', fontWeight: 700, color: '#EF4444' }}>Mostrando removidos</span> : null;

  const handleOpenLeadWorkspace = (lead: Lead, tab: 'whatsapp' | 'notes' | 'tasks' = 'whatsapp') => {
    setActiveLeadIdForWorkspace(lead.id);
    setInitialWorkspaceTab(tab);
    setViewMode('workspace');
    try {
      localStorage.setItem('f5_crm_active_lead_id', lead.id);
      localStorage.setItem('f5_crm_view_mode', 'workspace');
      if (typeof window !== 'undefined') {
        const url = new URL(window.location.href);
        url.searchParams.set('lead_id', lead.id);
        window.history.replaceState({}, '', url.toString());
      }
    } catch { }
  };

  // Handlers para Drag-to-Scroll horizontal do Kanban (arraste livre sem scrollbar aparente)
  const handleBoardMouseDown = (e: React.MouseEvent<HTMLDivElement>) => {
    const target = e.target as HTMLElement;
    if (
      target.closest('button') ||
      target.closest('input') ||
      target.closest('select') ||
      target.closest('a') ||
      target.closest('[draggable="true"]')
    ) {
      return;
    }
    if (!boardRef.current) return;
    isPointerDownRef.current = true;
    startXRef.current = e.pageX - boardRef.current.offsetLeft;
    scrollLeftRef.current = boardRef.current.scrollLeft;

    const handleGlobalMouseUp = () => {
      if (isPointerDownRef.current) {
        isPointerDownRef.current = false;
        setTimeout(() => setIsDraggingBoard(false), 50);
      }
      window.removeEventListener('mouseup', handleGlobalMouseUp);
    };
    window.addEventListener('mouseup', handleGlobalMouseUp);
  };

  const handleBoardMouseMove = (e: React.MouseEvent<HTMLDivElement>) => {
    if (!isPointerDownRef.current || !boardRef.current) return;
    e.preventDefault();
    const x = e.pageX - boardRef.current.offsetLeft;
    const walk = (x - startXRef.current) * 1.25;
    if (Math.abs(walk) > 4 && !isDraggingBoard) {
      setIsDraggingBoard(true);
    }
    boardRef.current.scrollLeft = scrollLeftRef.current - walk;
  };

  const handleBoardMouseUpOrLeave = () => {
    if (isPointerDownRef.current) {
      isPointerDownRef.current = false;
      setTimeout(() => setIsDraggingBoard(false), 50);
    }
  };

  const displayedFunnels = useMemo(() => {
    // cada subfunil aparece logo abaixo do seu funil principal
    const ids = new Set(funnelsList.map(f => f.id));
    const nested = funnelsList.filter(f => !f.parentFunnelId || !ids.has(f.parentFunnelId))
      .flatMap(f => [f, ...funnelsList.filter(c => c.parentFunnelId === f.id)]);
    if (!funnelSearch.trim()) return nested.filter(f => !f.parentFunnelId || !ids.has(f.parentFunnelId) || openSubFunnels.has(f.parentFunnelId));
    const q = funnelSearch.toLowerCase();
    return nested.filter(f => f.name.toLowerCase().includes(q) || f.category.toLowerCase().includes(q) || (f.description || '').toLowerCase().includes(q) || (f.venueName || '').toLowerCase().includes(q));
  }, [funnelsList, funnelSearch, openSubFunnels]);

  const funnelsByVenueGroup = useMemo(() => {
    const groups: {
      venueName: string;
      venueId: string;
      logoUrl?: string;
      isMultiVenue?: boolean;
      funnels: typeof displayedFunnels
    }[] = [];

    // Agrupamento: 1) funis exclusivos de cada unidade; 2) funis compartilhados, agrupados pelas unidades em que estão
    // ("Compartilhado: A + B"); "Rede geral" só quando o funil está em TODAS as unidades; 3) funis sem unidade.
    const venueOrder = new Map(venues.map((v, i) => [v.id, i]));
    const linkedOf = new Map(displayedFunnels.map(f => [f.id, getLinkedVenuesForFunnel(f)]));
    const isAllVenues = (f: any) => f.venueId === 'all' || ((linkedOf.get(f.id) || []).length > 1 && (linkedOf.get(f.id) || []).length >= venues.length);

    venues.forEach(v => {
      const exclusiveFunnels = displayedFunnels.filter(f => {
        const linked = linkedOf.get(f.id) || [];
        if (f.venueId === 'all') return false;
        if (linked.length === 1) return linked[0].id === v.id;
        return linked.length === 0 && f.venueId === v.id;
      });
      if (exclusiveFunnels.length > 0) {
        groups.push({ venueName: v.name, venueId: v.id, logoUrl: v.logoUrl, isMultiVenue: false, funnels: exclusiveFunnels });
      }
    });

    const sharedBuckets = new Map<string, { label: string; funnels: typeof displayedFunnels }>();
    displayedFunnels.forEach(f => {
      const linked = linkedOf.get(f.id) || [];
      if (!(f.venueId === 'all' || linked.length > 1)) return;
      if (isAllVenues(f)) {
        const b = sharedBuckets.get('all') || { label: venues.length > 1 ? 'Rede geral (todos os negócios)' : 'Todos os negócios', funnels: [] as typeof displayedFunnels };
        b.funnels.push(f); sharedBuckets.set('all', b);
        return;
      }
      const sorted = [...linked].sort((a, b) => (venueOrder.get(a.id) ?? 0) - (venueOrder.get(b.id) ?? 0));
      const key = sorted.map(v => v.id).join('|');
      const b = sharedBuckets.get(key) || { label: `Compartilhado: ${sorted.map(v => v.name).join(' + ')}`, funnels: [] as typeof displayedFunnels };
      b.funnels.push(f); sharedBuckets.set(key, b);
    });
    sharedBuckets.forEach((b, key) => {
      groups.push({ venueName: b.label, venueId: `shared:${key}`, isMultiVenue: true, funnels: b.funnels });
    });

    const groupedIds = new Set(groups.flatMap(g => g.funnels.map(f => f.id)));
    const remaining = displayedFunnels.filter(f => !groupedIds.has(f.id));
    if (remaining.length > 0) {
      groups.push({ venueName: 'Sem negócio definido', venueId: 'other', isMultiVenue: true, funnels: remaining });
    }

    return groups;
  }, [displayedFunnels, venues]);

  // ── Render Kommo CRM Style Pipeline Configuration seamlessly in Content Area ──
  if (isComoFunnelSettingsOpen) {
    return (
      <AdminFunnelSettingsView
        initialFunnelId={comoFunnelId || selectedFunnelId || undefined}
        onClose={() => {
          closeComoFunnelSettings();
          setViewMode('kanban');
        }}
        onSaved={() => {
          closeComoFunnelSettings();
          setViewMode('kanban');
        }}
        onDeleted={() => {
          closeComoFunnelSettings();
          setSelectedFunnelId(null);
        }}
      />
    );
  }

  if (!selectedFunnelId) {
    const totalPipelineSum = funnelsList.reduce((acc, curr) => acc + (curr.parentFunnelId && funnelsList.some(f => f.id === curr.parentFunnelId) ? 0 : curr.openPipelineValue), 0);
    const totalLeadsSum = funnelsList.reduce((acc, curr) => acc + (curr.parentFunnelId && funnelsList.some(f => f.id === curr.parentFunnelId) ? 0 : curr.leadCount), 0);

    return (
      <div style={{
        display: 'flex',
        flexDirection: 'column',
        gap: '28px',
        padding: '24px 32px 80px 32px',
        width: '100%',
        height: '100%',
        overflowY: 'auto',
        overflowX: 'hidden',
        boxSizing: 'border-box',
        animation: 'fadeIn 0.25s ease-out',
        fontFamily: "'Plus Jakarta Sans', sans-serif"
      }}>
        {/* Cabeçalho interno da seção de Funis */}
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '16px', flexWrap: 'wrap' }}>
          <div>
            <h1 style={{ margin: 0, fontSize: '1.3rem', fontWeight: 800, color: 'var(--adm-text-title)' }}>
              {isPostSaleView ? 'Funis de Pós-Venda' : 'Funis Comerciais'}
            </h1>
            <p style={{ margin: '2px 0 0', fontSize: '0.80rem', color: 'var(--adm-text-muted)' }}>
              Gerencie suas esteiras de atendimento, metas e etapas.
            </p>
          </div>
          <div style={{ display: 'inline-flex', alignItems: 'center', gap: '8px', marginLeft: 'auto' }}>
            <span style={{ fontSize: '0.72rem', fontWeight: 700, color: 'var(--adm-text-muted)', whiteSpace: 'nowrap' }}>Números de</span>
            <div style={{ display: 'inline-flex', padding: '3px', borderRadius: '10px', background: 'var(--adm-bg-input)', border: '1px solid var(--adm-border)' }}>
              {([['month', 'Mês atual'], ['30d', 'Últimos 30 dias'], ['all', 'Todo o período']] as const).map(([id, label]) => (
                <button key={id} type="button" onClick={() => setHubPeriod(id)}
                  style={{ padding: '5px 12px', borderRadius: '8px', border: 'none', cursor: 'pointer', fontSize: '0.64rem', fontWeight: 700, whiteSpace: 'nowrap',
                    background: hubPeriod === id ? 'var(--adm-bg-card)' : 'transparent', color: hubPeriod === id ? 'var(--adm-accent)' : 'var(--adm-text-muted)', boxShadow: hubPeriod === id ? 'var(--adm-shadow)' : 'none' }}>
                  {label}
                </button>
              ))}
            </div>
          </div>
          {canConfigureFunnels && !isPostSaleView && (
            <button
              type="button"
              onClick={() => (funnelsFull ? askUpgrade('funnels') : handleOpenCreateFunnel(activeVenueId && activeVenueId !== 'all' ? activeVenueId : undefined))}
              style={headerPrimaryButtonStyle}
            >
              <Plus size={15} />
              <span>Novo Funil</span>
            </button>
          )}
        </div>

        {/* Overview KPIs - Clean Style */ }
    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: '12px' }}>
      <div style={{ padding: '16px 18px', display: 'flex', alignItems: 'center', gap: '12px', background: 'var(--adm-bg-card)', border: '1px solid var(--adm-border)', borderRadius: '12px' }}>
        <div style={{ width: '40px', height: '40px', borderRadius: '10px', background: 'rgba(212, 175, 55, 0.1)', border: '1px solid rgba(212, 175, 55, 0.25)', display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#A16207', flexShrink: 0 }}>
          <Layers size={19} />
        </div>
        <div>
          <div style={{ fontSize: '0.68rem', color: 'var(--adm-text-muted)', fontWeight: 800, textTransform: 'uppercase', letterSpacing: '0.3px' }}>Pipelines Ativos</div>
          <div style={{ fontSize: '1.25rem', fontWeight: 900, color: 'var(--adm-text-title)' }}>{funnelsList.length} Funis</div>
        </div>
      </div>
      <div style={{ padding: '16px 18px', display: 'flex', alignItems: 'center', gap: '12px', background: 'var(--adm-bg-card)', border: '1px solid var(--adm-border)', borderRadius: '12px' }}>
        <div style={{ width: '40px', height: '40px', borderRadius: '10px', background: 'rgba(var(--brand-rgb, 59, 130, 246), 0.1)', border: '1px solid rgba(var(--brand-rgb, 59, 130, 246), 0.25)', display: 'flex', alignItems: 'center', justifyContent: 'center', color: 'var(--brand, #3B82F6)', flexShrink: 0 }}>
          <Users size={19} />
        </div>
        <div>
          <div style={{ fontSize: '0.68rem', color: 'var(--adm-text-muted)', fontWeight: 800, textTransform: 'uppercase', letterSpacing: '0.3px' }}>Oportunidades</div>
          <div style={{ fontSize: '1.25rem', fontWeight: 900, color: 'var(--adm-text-title)' }}>{totalLeadsSum} Leads</div>
        </div>
      </div>
      <div style={{ padding: '16px 18px', display: 'flex', alignItems: 'center', gap: '12px', background: 'var(--adm-bg-card)', border: '1px solid var(--adm-border)', borderRadius: '12px' }}>
        <div style={{ width: '40px', height: '40px', borderRadius: '10px', background: 'rgba(16, 185, 129, 0.1)', border: '1px solid rgba(16, 185, 129, 0.25)', display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#10B981', flexShrink: 0 }}>
          <DollarSign size={19} />
        </div>
        <div>
          <div style={{ fontSize: '0.68rem', color: 'var(--adm-text-muted)', fontWeight: 800, textTransform: 'uppercase', letterSpacing: '0.3px' }}>{hubPeriod === 'month' ? 'Fechado no mês' : hubPeriod === '30d' ? 'Fechado em 30 dias' : 'Fechado (todo o período)'}</div>
          <div style={{ fontSize: '1.25rem', fontWeight: 900, color: '#10B981' }}>
            {new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL', maximumFractionDigits: 0 }).format(totalPipelineSum)}
          </div>
        </div>
      </div>
      <div style={{ padding: '16px 18px', display: 'flex', alignItems: 'center', gap: '12px', background: 'var(--adm-bg-card)', border: '1px solid var(--adm-border)', borderRadius: '12px' }}>
        <div style={{ width: '40px', height: '40px', borderRadius: '10px', background: 'rgba(139, 92, 246, 0.1)', border: '1px solid rgba(139, 92, 246, 0.25)', display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#8B5CF6', flexShrink: 0 }}>
          <Building2 size={19} />
        </div>
        <div>
          <div style={{ fontSize: '0.68rem', color: 'var(--adm-text-muted)', fontWeight: 800, textTransform: 'uppercase', letterSpacing: '0.3px' }}>Negócios atendidos</div>
          <div style={{ fontSize: '1.25rem', fontWeight: 900, color: 'var(--adm-text-title)' }}>{venues.length} {venues.length === 1 ? 'negócio' : 'negócios'}</div>
        </div>
      </div>
    </div>

    {/* Search Bar for Funnels */ }
    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '12px' }}>
      <div style={{ position: 'relative', flex: 1, minWidth: '240px', maxWidth: '440px' }}>
        <Search size={16} color="var(--adm-accent)" style={{ position: 'absolute', left: '14px', top: '12px' }} />
        <input type="text" placeholder="Buscar funil por nome, categoria ou negócio..." value={funnelSearch} onChange={(e) => setFunnelSearch(e.target.value)} style={{ width: '100%', background: 'var(--adm-bg-card)', border: '1px solid var(--adm-border)', borderRadius: '12px', padding: '10px 14px 10px 42px', color: 'var(--adm-text-title)', fontSize: '0.84rem', outline: 'none', boxSizing: 'border-box' }} />
      </div>

      <div style={{ display: 'flex', alignItems: 'center', background: 'var(--adm-bg-input)', padding: '3px', borderRadius: '10px', border: '1px solid var(--adm-border)' }}>
        <button
          type="button"
          onClick={() => setFunnelViewMode('list')}
          title="Visualização em Lista (Por Negócios)"
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            justifyContent: 'center',
            padding: '6px 10px',
            borderRadius: '8px',
            border: 'none',
            background: funnelViewMode === 'list' ? 'var(--adm-bg-card)' : 'transparent',
            color: funnelViewMode === 'list' ? 'var(--adm-accent)' : 'var(--adm-text-muted)',
            cursor: 'pointer',
            boxShadow: funnelViewMode === 'list' ? '0 1px 4px rgba(0,0,0,0.08)' : 'none',
            transition: 'background-color 0.15s ease, border-color 0.15s ease, color 0.15s ease, box-shadow 0.15s ease, opacity 0.15s ease, transform 0.15s ease',
          }}
        >
          <List size={16} />
        </button>

        <button
          type="button"
          onClick={() => setFunnelViewMode('cards')}
          title="Visualização em Cards"
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            justifyContent: 'center',
            padding: '6px 10px',
            borderRadius: '8px',
            border: 'none',
            background: funnelViewMode === 'cards' ? 'var(--adm-bg-card)' : 'transparent',
            color: funnelViewMode === 'cards' ? 'var(--adm-accent)' : 'var(--adm-text-muted)',
            cursor: 'pointer',
            boxShadow: funnelViewMode === 'cards' ? '0 1px 4px rgba(0,0,0,0.08)' : 'none',
            transition: 'background-color 0.15s ease, border-color 0.15s ease, color 0.15s ease, box-shadow 0.15s ease, opacity 0.15s ease, transform 0.15s ease',
          }}
        >
          <LayoutGrid size={16} />
        </button>
      </div>
    </div>

    {/* ═══════════════════════════════════════════════════════════════════════ */ }
    {/* UNIFIED GRID OF FUNNELS (CLEAN PIPELINES WITHOUT FORCED VENUE TITLES) */ }
    {/* ═══════════════════════════════════════════════════════════════════════ */ }
    {
      displayedFunnels.length === 0 ? (
        <div className="saas-card" style={{ padding: '48px 24px', textAlign: 'center', display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '14px' }}>
          <div style={{ width: '56px', height: '56px', borderRadius: '50%', background: 'rgba(212, 175, 55, 0.1)', border: '1px solid rgba(212, 175, 55, 0.3)', display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#D4AF37' }}>
            <Target size={28} />
          </div>
          <div>
            <h3 style={{ fontSize: '1.1rem', fontWeight: 800, color: 'var(--adm-text-title)', margin: '0 0 4px 0' }}>Nenhum Funil Encontrado</h3>
            <p style={{ fontSize: '0.82rem', color: 'var(--adm-text-muted)', margin: 0 }}>Crie um funil comercial ou ajuste os termos de busca para visualizar suas esteiras.</p>
          </div>
          {canConfigureFunnels && (
            <button
              type="button"
              onClick={() => handleOpenCreateFunnel(undefined)}
              style={{
                background: 'var(--adm-accent)',
                color: 'var(--brand-on, #fff)',
                borderRadius: '10px',
                border: 'none',
                padding: '9px 18px',
                fontSize: '0.82rem',
                fontWeight: 800,
                cursor: 'pointer',
                display: 'flex',
                alignItems: 'center',
                gap: '6px',
                marginTop: '8px'
              }}
            >
              <Plus size={15} />
              <span>Criar Novo Funil</span>
            </button>
          )}
        </div>
      ) : funnelViewMode === 'list' ? (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '22px' }}>
          {funnelsByVenueGroup.map(group => (
            <div key={group.venueId} style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
              {/* Cabeçalho do Negócio / Rede - Limpo, sem retângulo envolvente */}
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '0 2px' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                  {group.logoUrl ? (
                      <SmartVenueLogo src={group.logoUrl} alt={group.venueName} background={venues.find(v => v.id === group.venueId)?.logoBackground} size={34} />
                    ) : (
                    <div style={{
                      width: '32px',
                      height: '32px',
                      borderRadius: '8px',
                      background: 'rgba(var(--brand-rgb, 20, 169, 215), 0.12)',
                      border: '1px solid rgba(var(--brand-rgb, 20, 169, 215), 0.3)',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      color: 'var(--adm-accent)'
                    }}>
                      {group.isMultiVenue ? <Layers size={16} /> : <Building2 size={16} />}
                    </div>
                  )}
                  <div>
                    <h4 style={{ margin: 0, fontSize: '0.94rem', fontWeight: 800, color: 'var(--adm-text-title)' }}>
                      {group.venueName}
                    </h4>
                    <span style={{ fontSize: '0.70rem', color: 'var(--adm-text-muted)' }}>
                      {group.funnels.length} {group.funnels.length === 1 ? 'esteira comercial configurada' : 'esteiras comerciais configuradas'}
                    </span>
                  </div>
                </div>
                {canConfigureFunnels && !group.isMultiVenue && group.venueId !== 'other' && (
                  <button
                    type="button"
                    onClick={() => handleOpenCreateFunnel(group.venueId)}
                    style={{
                      background: 'transparent',
                      border: '1px solid var(--adm-border)',
                      color: 'var(--adm-accent)',
                      borderRadius: '8px',
                      padding: '5px 10px',
                      fontSize: '0.72rem',
                      fontWeight: 700,
                      cursor: 'pointer',
                      display: 'flex',
                      alignItems: 'center',
                      gap: '4px',
                    }}
                  >
                    <Plus size={12} />
                    <span>Novo Funil</span>
                  </button>
                )}
              </div>

              {/* Lista de Funis em Contêiner Único Elegante (Sem retângulos aninhados) */}
              <div style={{
                background: 'var(--adm-bg-card)',
                border: '1px solid var(--adm-border)',
                borderRadius: '12px',
                overflow: 'hidden',
              }}>
                {group.funnels.map((funnel, fIdx) => {
                  const isPinned = isFunnelPinned(funnel.id);
                  const linkedVenues = getLinkedVenuesForFunnel(funnel);

                  return (
                    <div
                      key={funnel.id}
                      className="f5-funnel-row"
                      data-tour="funnel-card"
                      onClick={() => handleSelectFunnel(funnel.id)}
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        gap: '12px',
                        padding: funnel.parentFunnelId ? '9px 18px 9px 52px' : '12px 18px',
                        borderBottom: fIdx === group.funnels.length - 1 ? 'none' : '1px solid var(--adm-border)',
                        background: 'transparent',
                        cursor: 'pointer',
                        transition: 'background-color 0.15s ease',
                      }}
                      onMouseEnter={(e) => {
                        e.currentTarget.style.backgroundColor = 'var(--adm-bg-input)';
                      }}
                      onMouseLeave={(e) => {
                        e.currentTarget.style.backgroundColor = 'transparent';
                      }}
                    >
                      {/* Esquerda: Ícone + Nome + Badges */}
                      <div className="f5-funnel-name-wrap" style={{ display: 'flex', alignItems: 'center', gap: '12px', minWidth: '220px', flex: 1 }}>
                        <div style={{ flexShrink: 0 }}>
                          {renderFunnelVisual(funnel, 15, 30)}
                        </div>
                        <div style={{ minWidth: 0 }}>
                          <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' }}>
                            <span style={{ fontSize: '0.86rem', fontWeight: 800, color: 'var(--adm-text-title)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                              {funnel.name}
                            </span>
                            {subFunnelToggle(funnel.id)}
                        {funnel.parentFunnelId && <SubFunnelBadge parent={funnelsList.find(f => f.id === funnel.parentFunnelId)?.name} />}
                            <span
                              className="f5-funnel-id"
                              title={`ID do funil: ${funnel.id}`}
                              style={{
                                fontSize: '0.58rem',
                                fontWeight: 700,
                                fontFamily: 'monospace',
                                padding: '1px 5px',
                                borderRadius: '4px',
                                background: 'var(--adm-bg-input)',
                                color: 'var(--adm-text-muted)',
                                border: '1px solid var(--adm-border)',
                              }}
                            >
                              ID: {funnel.id.slice(0, 8)}
                            </span>
                            {funnel.isPrimary && (
                              <span style={{ fontSize: '0.58rem', fontWeight: 800, padding: '1px 5px', borderRadius: '4px', background: 'rgba(212, 175, 55, 0.18)', color: '#D4AF37', border: '1px solid rgba(212, 175, 55, 0.35)' }}>
                                PADRÃO
                              </span>
                            )}
                            {/* Badges de Negócios Vinculados em Funis Multi-Negócios */}
                            {group.isMultiVenue && linkedVenues.length > 0 && (
                              <div style={{ display: 'inline-flex', alignItems: 'center', gap: '4px' }}>
                                {linkedVenues.map(lv => (
                                  <span key={lv.id} style={{
                                    fontSize: '0.58rem',
                                    fontWeight: 700,
                                    padding: '1px 6px',
                                    borderRadius: '4px',
                                    background: 'rgba(99, 102, 241, 0.12)',
                                    color: '#818cf8',
                                    border: '1px solid rgba(99, 102, 241, 0.25)',
                                  }}>
                                    {lv.name}
                                  </span>
                                ))}
                              </div>
                            )}
                          </div>
                          <span className="f5-funnel-sub" style={{ fontSize: '0.68rem', color: 'var(--adm-text-muted)' }}>
                            {funnel.stagesCount} etapas • {funnel.category || 'Comercial'}
                          </span>
                        </div>
                      </div>

                      {/* Centro: Métricas (Leads, Pipeline, Conversão) */}
                      <div className="f5-funnel-metrics" style={{ display: 'flex', alignItems: 'center', gap: '24px', flexShrink: 0 }}>
                        <div style={{ textAlign: 'center', minWidth: '70px' }}>
                          <div style={{ fontSize: '0.58rem', color: 'var(--adm-text-muted)', fontWeight: 800, textTransform: 'uppercase' }}>Leads</div>
                          <div style={{ fontSize: '0.84rem', fontWeight: 900, color: 'var(--adm-text-title)' }}>{funnel.leadCount}</div>
                        </div>
                        <div style={{ textAlign: 'center', minWidth: '100px' }}>
                          <div style={{ fontSize: '0.58rem', color: 'var(--adm-text-muted)', fontWeight: 800, textTransform: 'uppercase' }}>Pipeline</div>
                          <div style={{ fontSize: '0.84rem', fontWeight: 900, color: '#10B981' }}>
                            {new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL', maximumFractionDigits: 0 }).format(funnel.openPipelineValue)}
                          </div>
                        </div>
                        <div style={{ textAlign: 'center', minWidth: '70px' }}>
                          <div style={{ fontSize: '0.58rem', color: 'var(--adm-text-muted)', fontWeight: 800, textTransform: 'uppercase' }}>Conversão</div>
                          <div style={{ fontSize: '0.84rem', fontWeight: 900, color: 'var(--adm-accent)' }}>{funnel.conversionRate}%</div>
                        </div>
                      </div>

                      {/* Direita: Botão Fixar + Abrir Funil */}
                      <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexShrink: 0 }}>
                        <button
                          type="button"
                          disabled={Boolean(viewingAsCollaborator)}
                          className="f5-funnel-pin"
                          title={isPinned ? "Desafixar do Workspace" : "Fixar no Workspace"}
                          onClick={(e) => {
                            e.stopPropagation();
                            togglePinFunnel(funnel.id);
                          }}
                          style={{
                            background: isPinned ? 'var(--adm-accent-bg)' : 'transparent',
                            border: `1px solid ${isPinned ? 'var(--adm-accent)' : 'var(--adm-border)'}`,
                            borderRadius: '7px',
                            padding: '5px 8px',
                            color: isPinned ? 'var(--adm-accent)' : 'var(--adm-text-muted)',
                            cursor: viewingAsCollaborator ? 'not-allowed' : 'pointer',
                            display: 'flex',
                            alignItems: 'center',
                          }}
                        >
                          <Pin size={13} style={{ transform: isPinned ? 'rotate(45deg)' : 'none' }} />
                        </button>

                        {canConfigureFunnels && (
                          <button
                            type="button"
                            onClick={(e) => handleOpenConfigureFunnel(funnel, e)}
                            title="Configurar Esteira"
                            style={{
                              background: 'transparent',
                              border: '1px solid var(--adm-border)',
                              borderRadius: '7px',
                              padding: '5px 8px',
                              color: 'var(--adm-text-muted)',
                              cursor: 'pointer',
                              display: 'flex',
                              alignItems: 'center',
                            }}
                          >
                            <Settings size={13} />
                          </button>
                        )}

                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            handleSelectFunnel(funnel.id);
                          }}
                          style={{
                            background: funnel.isPrimary ? 'var(--adm-accent)' : 'var(--adm-bg-elevated)',
                            border: funnel.isPrimary ? 'none' : '1px solid var(--adm-border)',
                            color: funnel.isPrimary ? 'var(--brand-on, #fff)' : 'var(--adm-text-title)',
                            borderRadius: '8px',
                            padding: '5px 12px',
                            fontSize: '0.64rem',
                            fontWeight: 800,
                            cursor: 'pointer',
                            display: 'flex',
                            alignItems: 'center',
                            gap: '4px',
                          }}
                        >
                          <span>Abrir</span>
                          <ArrowRight size={11} />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          ))}
        </div>
      ) : (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(340px, 1fr))', gap: '18px' }}>
          {displayedFunnels.map(funnel => {
            const linkedVenues = getLinkedVenuesForFunnel(funnel);

            return (
              <div
                key={funnel.id}
                data-tour="funnel-card"
                onClick={() => handleSelectFunnel(funnel.id)}
                style={{
                  borderRadius: '14px',
                  padding: '16px',
                  display: 'flex',
                  flexDirection: 'column',
                  justifyContent: 'space-between',
                  gap: '12px',
                  cursor: 'pointer',
                  border: funnel.isPrimary ? '1.5px solid var(--adm-accent)' : '1px solid var(--adm-border)',
                  background: funnel.isPrimary
                    ? 'linear-gradient(135deg, var(--adm-bg-card) 0%, rgba(212, 175, 55, 0.04) 100%)'
                    : 'var(--adm-bg-card)',
                  transition: 'border-color 0.15s ease, background-color 0.15s ease',
                  position: 'relative',
                  boxShadow: 'none'
                }}
                onMouseEnter={(e) => {
                  e.currentTarget.style.borderColor = funnel.badgeColor || 'var(--adm-accent)';
                }}
                onMouseLeave={(e) => {
                  e.currentTarget.style.borderColor = funnel.isPrimary ? 'var(--adm-accent)' : 'var(--adm-border)';
                }}
              >
                <div>
                  {/* Linha Superior 100% Alinhada: Ícone + Nome + Badge Pós-Venda + [Fixar] + [Configurações] */}
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px', marginBottom: '8px' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '10px', minWidth: 0, flex: 1 }}>
                      <div style={{ flexShrink: 0 }}>
                        {renderFunnelVisual(funnel, 15, 32)}
                      </div>

                      <div style={{ display: 'flex', alignItems: 'center', gap: '6px', minWidth: 0, overflow: 'hidden' }}>
                        <h3 style={{
                          fontSize: '0.95rem',
                          fontWeight: 800,
                          color: 'var(--adm-text-title)',
                          margin: 0,
                          letterSpacing: '-0.2px',
                          whiteSpace: 'nowrap',
                          overflow: 'hidden',
                          textOverflow: 'ellipsis',
                        }} title={funnel.name}>
                          {funnel.name}
                        </h3>
                        {subFunnelToggle(funnel.id)}
                        {funnel.parentFunnelId && <SubFunnelBadge parent={funnelsList.find(f => f.id === funnel.parentFunnelId)?.name} />}
                        <span
                          title={`ID do funil: ${funnel.id}`}
                          style={{
                            fontSize: '0.58rem',
                            fontWeight: 700,
                            fontFamily: 'monospace',
                            padding: '1px 5px',
                            borderRadius: '4px',
                            background: 'var(--adm-bg-input)',
                            color: 'var(--adm-text-muted)',
                            border: '1px solid var(--adm-border)',
                            flexShrink: 0,
                          }}
                        >
                          ID: {funnel.id.slice(0, 8)}
                        </span>

                        {/* Post-Sale Badge discreto */}
                        {(funnel.isPostSale || funnel.category === 'Pós-Venda') && (
                          <span style={{
                            fontSize: '0.62rem',
                            fontWeight: 800,
                            padding: '1px 6px',
                            borderRadius: '6px',
                            background: 'rgba(6, 182, 212, 0.15)',
                            color: '#06B6D4',
                            border: '1px solid rgba(6, 182, 212, 0.35)',
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: '3px',
                            flexShrink: 0,
                          }}>
                            <ShieldCheck size={9} />
                            <span>Pós-Venda</span>
                          </span>
                        )}
                      </div>
                    </div>

                    {/* Top Right: Pin Button + Settings (Alinhados na mesma linha) */}
                    <div style={{ display: 'flex', alignItems: 'center', gap: '5px', flexShrink: 0 }}>
                      {(() => {
                        const isPinned = isFunnelPinned(funnel.id);
                        return (
                          <button
                            type="button"
                            disabled={Boolean(viewingAsCollaborator)}
                            title={viewingAsCollaborator ? "Fixação desabilitada no modo Ver como..." : (isPinned ? "Desafixar do meu Workspace" : "Fixar no meu Workspace")}
                            onClick={(e) => {
                              e.stopPropagation();
                              togglePinFunnel(funnel.id);
                            }}
                            style={{
                              background: isPinned ? 'var(--adm-accent-bg)' : 'var(--adm-bg-input)',
                              border: `1px solid ${isPinned ? 'var(--adm-accent)' : 'var(--adm-border)'}`,
                              borderRadius: '7px',
                              padding: '4px 7px',
                              color: isPinned ? 'var(--adm-accent)' : 'var(--adm-text-muted)',
                              cursor: viewingAsCollaborator ? 'not-allowed' : 'pointer',
                              opacity: viewingAsCollaborator ? 0.4 : 1,
                              display: 'flex',
                              alignItems: 'center',
                              gap: '3px',
                              fontSize: '0.64rem',
                              fontWeight: 700,
                              transition: 'background-color 0.15s ease, border-color 0.15s ease, color 0.15s ease, box-shadow 0.15s ease, opacity 0.15s ease, transform 0.15s ease',
                            }}
                          >
                            <Pin size={10} style={{ transform: isPinned ? 'rotate(45deg)' : 'none' }} />
                            <span>{isPinned ? 'Fixado' : 'Fixar'}</span>
                          </button>
                        );
                      })()}

                      {canConfigureFunnels && (
                        <>
                          <button
                            type="button"
                            title="Duplicar Funil (Criar cópia sem leads)"
                            onClick={(e) => handleDuplicateFunnel(funnel.id, e)}
                            style={{
                              background: 'var(--adm-bg-input)',
                              border: '1px solid var(--adm-border)',
                              borderRadius: '7px',
                              padding: '4px 6px',
                              color: 'var(--adm-text-muted)',
                              cursor: 'pointer',
                              display: 'flex',
                              alignItems: 'center',
                              justifyContent: 'center',
                              transition: 'background-color 0.15s ease, border-color 0.15s ease, color 0.15s ease, box-shadow 0.15s ease, opacity 0.15s ease, transform 0.15s ease',
                            }}
                            onMouseEnter={(e) => {
                              e.currentTarget.style.color = 'var(--adm-accent)';
                              e.currentTarget.style.borderColor = 'var(--adm-accent)';
                            }}
                            onMouseLeave={(e) => {
                              e.currentTarget.style.color = 'var(--adm-text-muted)';
                              e.currentTarget.style.borderColor = 'var(--adm-border)';
                            }}
                          >
                            <Copy size={12} />
                          </button>

                          <button
                            type="button"
                            title="Configurações e Identidade do Funil"
                            onClick={(e) => handleOpenConfigureFunnel(funnel, e)}
                            style={{
                              background: 'var(--adm-bg-input)',
                              border: '1px solid var(--adm-border)',
                              borderRadius: '7px',
                              padding: '4px 6px',
                              color: 'var(--adm-text-muted)',
                              cursor: 'pointer',
                              display: 'flex',
                              alignItems: 'center',
                              justifyContent: 'center',
                              transition: 'background-color 0.15s ease, border-color 0.15s ease, color 0.15s ease, box-shadow 0.15s ease, opacity 0.15s ease, transform 0.15s ease',
                            }}
                            onMouseEnter={(e) => {
                              e.currentTarget.style.color = 'var(--adm-accent)';
                              e.currentTarget.style.borderColor = 'var(--adm-accent)';
                            }}
                            onMouseLeave={(e) => {
                              e.currentTarget.style.color = 'var(--adm-text-muted)';
                              e.currentTarget.style.borderColor = 'var(--adm-border)';
                            }}
                          >
                            <Settings size={12} />
                          </button>
                        </>
                      )}
                    </div>
                  </div>

                  {/* Bloco de Métricas Flat (sem retângulo interno) */}
                  <div style={{
                    borderTop: '1px solid var(--adm-border)',
                    borderBottom: '1px solid var(--adm-border)',
                    padding: '9px 0',
                    display: 'grid',
                    gridTemplateColumns: 'repeat(3, 1fr)',
                    gap: '4px',
                    textAlign: 'center',
                    marginBottom: '10px',
                  }}>
                    <div>
                      <div style={{ fontSize: '0.58rem', color: 'var(--adm-text-muted)', fontWeight: 800, textTransform: 'uppercase' }}>Oportunidades</div>
                      <div style={{ fontSize: '0.86rem', fontWeight: 900, color: 'var(--adm-text-title)', marginTop: '1px' }}>{funnel.leadCount}</div>
                    </div>
                    <div style={{ borderLeft: '1px solid var(--adm-border)', borderRight: '1px solid var(--adm-border)' }}>
                      <div style={{ fontSize: '0.58rem', color: 'var(--adm-text-muted)', fontWeight: 800, textTransform: 'uppercase' }}>Pipeline</div>
                      <div style={{ fontSize: '0.86rem', fontWeight: 900, color: '#10B981', marginTop: '1px' }}>
                        {new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL', maximumFractionDigits: 0 }).format(funnel.openPipelineValue)}
                      </div>
                    </div>
                    <div>
                      <div style={{ fontSize: '0.58rem', color: 'var(--adm-text-muted)', fontWeight: 800, textTransform: 'uppercase' }}>Conversão</div>
                      <div style={{ fontSize: '0.86rem', fontWeight: 900, color: 'var(--adm-accent)', marginTop: '1px' }}>{funnel.conversionRate}%</div>
                    </div>
                  </div>

                  {/* Tags de Casa de Festa e Permissões ABAIXO das métricas */}
                  <div style={{ display: 'flex', alignItems: 'center', gap: '4px', flexWrap: 'wrap', marginBottom: '8px' }}>
                    {/* Linked Venues Tags */}
                    {linkedVenues.length > 0 ? (
                      linkedVenues.map(v => (
                        <span key={v.id} style={{
                          fontSize: '0.62rem',
                          fontWeight: 700,
                          padding: '2px 6px',
                          borderRadius: '6px',
                          background: 'rgba(99, 102, 241, 0.12)',
                          color: '#818cf8',
                          border: '1px solid rgba(99, 102, 241, 0.25)',
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: '3px',
                        }}>
                          <Building2 size={9} />
                          <span>{v.name}</span>
                        </span>
                      ))
                    ) : (
                      <span style={{
                        fontSize: '0.62rem',
                        fontWeight: 700,
                        padding: '2px 6px',
                        borderRadius: '6px',
                        background: 'rgba(99, 102, 241, 0.12)',
                        color: '#818cf8',
                        border: '1px solid rgba(99, 102, 241, 0.25)',
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: '3px',
                      }}>
                        <Building2 size={9} />
                        <span>{funnel.venueName || bySegment('Todas as Casas', 'Todos os negócios')}</span>
                      </span>
                    )}

                    {/* Privacy / Access Status Badge */}
                    {funnel.allowedCollaboratorIds?.some(id => collaborators.some(c => c.id === id)) ? (
                      <span style={{
                        fontSize: '0.62rem',
                        fontWeight: 800,
                        padding: '2px 6px',
                        borderRadius: '6px',
                        background: 'rgba(234, 179, 8, 0.15)',
                        color: '#EAB308',
                        border: '1px solid rgba(234, 179, 8, 0.35)',
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: '3px',
                      }}>
                        <Lock size={9} />
                        <span>Acesso Restrito ({funnel.allowedCollaboratorIds.filter(id => collaborators.some(c => c.id === id)).length})</span>
                      </span>
                    ) : funnel.allowedRoles && funnel.allowedRoles.length > 0 && !(funnel.allowedRoles as string[]).includes('all') ? (
                      <span style={{
                        fontSize: '0.62rem',
                        fontWeight: 800,
                        padding: '2px 6px',
                        borderRadius: '6px',
                        background: 'rgba(var(--brand-rgb, 59, 130, 246), 0.15)',
                        color: 'var(--brand-light, #60A5FA)',
                        border: '1px solid rgba(var(--brand-rgb, 59, 130, 246), 0.35)',
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: '3px',
                      }}>
                        <Lock size={9} />
                        <span>{funnel.allowedRoles.map(r => r === 'pos_venda' ? 'Pós-Venda' : r === 'admin' || r === 'master' ? 'Gerência' : 'Comercial').filter((v, i, a) => a.indexOf(v) === i).join(', ')}</span>
                      </span>
                    ) : (
                      <span style={{
                        fontSize: '0.62rem',
                        fontWeight: 700,
                        padding: '2px 6px',
                        borderRadius: '6px',
                        background: 'var(--adm-bg-input)',
                        color: 'var(--adm-text-muted)',
                        border: '1px solid var(--adm-border)',
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: '3px',
                      }}>
                        <Users size={9} />
                        <span>Todo o Time</span>
                      </span>
                    )}
                  </div>
                </div>

                {/* Card Footer */}
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', paddingTop: '4px', borderTop: '1px solid var(--adm-border)' }}>
                  <span style={{ fontSize: '0.7rem', color: 'var(--adm-text-muted)', fontWeight: 600 }}>
                    {funnel.stagesCount} Etapas no Kanban
                  </span>

                  <button
                    onClick={(e) => {
                      e.stopPropagation();
                      handleSelectFunnel(funnel.id);
                    }}
                    style={{
                      background: funnel.isPrimary ? 'var(--adm-accent)' : 'var(--adm-bg-elevated)',
                      border: funnel.isPrimary ? 'none' : '1px solid var(--adm-border)',
                      color: funnel.isPrimary ? 'var(--brand-on, #fff)' : 'var(--adm-text-title)',
                      borderRadius: '9px',
                      padding: '6px 12px',
                      fontSize: '0.76rem',
                      fontWeight: 800,
                      cursor: 'pointer',
                      display: 'flex',
                      alignItems: 'center',
                      gap: '5px',
                      transition: 'background-color 0.15s ease, border-color 0.15s ease, color 0.15s ease, box-shadow 0.15s ease, opacity 0.15s ease, transform 0.15s ease',
                    }}
                  >
                    <span>{funnel.buttonText}</span>
                    <ArrowRight size={12} />
                  </button>
                </div>
              </div>
            );
          })}

          {/* "+ Adicionar Funil" slot */}
          {canConfigureFunnels && (
            <div
              onClick={() => handleOpenCreateFunnel(undefined)}
              style={{
                borderRadius: '18px',
                padding: '24px 18px',
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'center',
                justifyContent: 'center',
                textAlign: 'center',
                gap: '10px',
                cursor: 'pointer',
                border: '2px dashed var(--adm-border)',
                background: 'transparent',
                transition: 'background-color 0.18s ease, border-color 0.18s ease, color 0.18s ease, box-shadow 0.18s ease, opacity 0.18s ease, transform 0.18s ease',
                minHeight: '220px'
              }}
              onMouseEnter={(e) => {
                e.currentTarget.style.borderColor = 'var(--adm-accent)';
                e.currentTarget.style.background = 'var(--adm-accent-bg)';
              }}
              onMouseLeave={(e) => {
                e.currentTarget.style.borderColor = 'var(--adm-border)';
                e.currentTarget.style.background = 'transparent';
              }}
            >
              <div style={{ width: '42px', height: '42px', borderRadius: '50%', background: 'var(--adm-bg-card)', border: '1px solid var(--adm-border)', display: 'flex', alignItems: 'center', justifyContent: 'center', color: 'var(--adm-accent)' }}>
                <Plus size={20} />
              </div>
              <div>
                <div style={{ fontSize: '0.9rem', fontWeight: 800, color: 'var(--adm-text-title)' }}>Criar Novo Funil</div>
                <div style={{ fontSize: '0.72rem', color: 'var(--adm-text-muted)', marginTop: '2px', maxWidth: '220px' }}>Adicione tráfego pago, parcerias, prospecção ou pós-venda.</div>
              </div>
            </div>
          )}
        </div>
      )
    }


      </div >
    );
  }

return (
  <div style={{
    display: 'flex',
    flexDirection: 'column',
    width: '100%',
    height: '100%',
    minHeight: 0,
    overflow: 'hidden',
    flex: 1,
    boxSizing: 'border-box',
    fontFamily: "'Plus Jakarta Sans', sans-serif"
  }}>
    {/* Banner de Modo Observador Comercial para equipe de Pós-Venda */}
    {isReadOnlyForPosVenda && (
      <div style={{
        background: 'rgba(6, 182, 212, 0.1)',
        borderBottom: '1px solid rgba(6, 182, 212, 0.35)',
        padding: '8px 16px',
        display: 'flex',
        alignItems: 'center',
        gap: '10px',
        color: '#06B6D4',
      }}>
        <ShieldCheck size={18} style={{ flexShrink: 0 }} />
        <div style={{ fontSize: '0.64rem', lineHeight: 1.4 }}>
          {isSectorViewOnly ? (
            <><strong style={{ color: '#22D3EE' }}>Somente visualização:</strong> você tem acesso ao setor {isPostSaleFunnel ? 'Pós-venda' : 'Comercial'}, mas não tem cargo nele. Pode ver tudo (cards, histórico e conversas), sem mover, editar ou enviar mensagens. Para atuar, peça um cargo neste setor.</>
          ) : (
            <><strong style={{ color: '#22D3EE' }}>Modo Observador Comercial (Pós-Venda):</strong> Você tem acesso completo para visualizar informações, histórico e conversas deste funil comercial. Alterações de etapas e contato comercial direto são exclusivos do time de SDRs e Closers. Para atuar operacionalmente, utilize um <strong>Funil de Pós-Venda</strong>.</>
          )}
        </div>
      </div>
    )}

    {/* ── BARRA DE FERRAMENTAS SUPERIOR UNIFICADA (COLADA NO TOPO, SEM BORDAS BOLEADAS, COMPACTA) ── */}
    <div className="f5-crm-toolbar" style={{
      display: 'flex',
      justifyContent: 'space-between',
      alignItems: 'center',
      gap: '8px',
      flexShrink: 0,
      background: 'var(--adm-bg-card)',
      borderBottom: '1px solid var(--adm-border)',
      borderRadius: 0,
      padding: '7px 16px',
      flexWrap: 'wrap',
      position: 'relative',
      zIndex: 100,
    }}>
      {/* Left Side: Active Funnel Pill + Receding Search Bar + Inline Expanding Filters + Meus Leads Pill */}
      <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flex: 1, minWidth: 0, flexWrap: 'wrap' }}>
        <ModeSwitch
          value={viewMode === 'workspace' ? 'chat' : viewMode}
          unread={totalUnreadMessages}
          onChange={m => {
            if (m === 'chat') { setActiveLeadIdForWorkspace(null); setViewMode('workspace'); } else setViewMode(m);
          }}
        />

        {/* Os mesmos comandos do Kanban valem na Caixa de Entrada (no celular a barra fica só com o seletor) */}
        {isMobile && viewMode !== 'workspace' && (
          <button type="button" aria-expanded={mobileFiltersOpen} onClick={() => setMobileFiltersOpen(v => !v)} style={{ ...controlStyle(mobileFiltersOpen), height: '40px' }}>
            <Filter size={15} />
            <span>Filtrar</span>
            {(leadOwnershipFilter !== 'all' || agentFilter !== 'all' || filterState.period !== 'all' || filterState.venueId !== 'all' || filterState.collaboratorId !== 'all' || extraFilters.tasting !== 'all' || extraFilters.visit !== 'all') && (
              <span style={{ width: '6px', height: '6px', borderRadius: '50%', background: 'var(--adm-accent)' }} />
            )}
          </button>
        )}
        {(!isMobile || (viewMode !== 'workspace' && mobileFiltersOpen)) && (
          <div className="f5-crm-filters">
        {/* Chip de Filtro de Busca Ativa (Alinhado com a Busca Global do Header) */}
        {search.trim() && (
          <div style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: '6px',
            padding: '3px 8px',
            borderRadius: '6px',
            background: 'var(--adm-accent-bg, rgba(99, 102, 241, 0.12))',
            border: '1px solid var(--adm-accent)',
            fontSize: '0.72rem',
            color: 'var(--adm-accent)',
            fontWeight: 600,
          }}>
            <Search size={11} />
            <span>Filtro: &ldquo;{search}&rdquo;</span>
            <button
              type="button"
              onClick={() => setSearch('')}
              title="Limpar filtro de busca"
              style={{
                background: 'none',
                border: 'none',
                padding: 0,
                cursor: 'pointer',
                display: 'flex',
                alignItems: 'center',
                color: 'inherit',
                marginLeft: '2px',
              }}
            >
              <X size={12} />
            </button>
          </div>
        )}

        <SegmentedControl
          value={leadOwnershipFilter}
          options={[['all', 'Todos'], ['open', 'Em aberto'], ['mine', isPostSaleView ? 'Meus clientes' : 'Meus leads']]}
          onChange={setLeadOwnershipFilter}
        />

        {/* Botão de Filtros com Popover Flutuante (Anti-quebra de linha) */}
        <div ref={filterBarRef} style={{ position: 'relative' }}>
          <button
            type="button"
            onClick={() => setIsFilterBarExpanded(!isFilterBarExpanded)}
            title="Filtros avançados do funil"
            style={controlStyle(isFilterBarExpanded)}
          >
            <Filter size={13} />
            <span>Filtros</span>
            {(filterState.period !== 'all' || filterState.venueId !== 'all' || filterState.collaboratorId !== 'all' || extraFilters.tasting !== 'all' || extraFilters.visit !== 'all') && (
              <span style={{
                width: '6px',
                height: '6px',
                borderRadius: '50%',
                background: 'var(--adm-accent, var(--brand, #3B82F6))',
              }} />
            )}
            <ChevronDown size={11} style={{ transform: isFilterBarExpanded ? 'rotate(180deg)' : 'none', transition: 'transform 0.15s ease' }} />
          </button>

          {/* Popover Flutuante de Filtros */}
          {isFilterBarExpanded && (
            <div style={{
              position: 'absolute',
              top: 'calc(100% + 6px)',
              left: 0,
              zIndex: 9999,
              background: 'var(--adm-bg-card, #1E1A29)',
              border: '1px solid var(--adm-border)',
              borderRadius: '12px',
              boxShadow: '0 12px 32px rgba(0,0,0,0.35)',
              padding: '12px',
              display: 'flex',
              flexDirection: 'column',
              gap: '10px',
              minWidth: '220px',
              animation: 'fadeIn 0.15s ease-out',
            }}>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', borderBottom: '1px solid var(--adm-border)', paddingBottom: '6px' }}>
                <span style={{ fontSize: '0.72rem', fontWeight: 800, color: 'var(--adm-text-title)', textTransform: 'uppercase' }}>Filtros</span>
                {(filterState.period !== 'all' || filterState.venueId !== 'all' || filterState.collaboratorId !== 'all' || extraFilters.tasting !== 'all' || extraFilters.visit !== 'all') && (
                  <button
                    type="button"
                    onClick={() => { setFilterState({ period: 'all', venueId: 'all', collaboratorId: 'all', debutanteId: 'all', sortBy: filterState.sortBy }); setExtraFilters({ tasting: 'all', visit: 'all' }); }}
                    style={{ background: 'transparent', border: 'none', color: '#EF4444', fontSize: '0.68rem', fontWeight: 700, cursor: 'pointer', display: 'flex', alignItems: 'center', gap: '3px' }}
                  >
                    <X size={11} />
                    <span>Limpar</span>
                  </button>
                )}
              </div>

              <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                <div>
                  <div style={{ fontSize: '0.66rem', color: 'var(--adm-text-muted)', fontWeight: 700, marginBottom: '3px' }}>Período:</div>
                  <AdminFilterDropdown
                    value={filterState.period}
                    options={periodOptions}
                    onChange={(val) => setFilterState(prev => ({ ...prev, period: val as any }))}
                  />
                  {filterState.period === 'custom' && (
                    <div style={{ marginTop: '6px' }}>
                      <DateRangeField
                        start={filterState.customStartDate}
                        end={filterState.customEndDate}
                        onChange={(a, b) => setFilterState(prev => ({ ...prev, customStartDate: a, customEndDate: b }))}
                      />
                    </div>
                  )}
                </div>

                {venues.length > 1 && (
                  <div>
                    <div style={{ fontSize: '0.66rem', color: 'var(--adm-text-muted)', fontWeight: 700, marginBottom: '3px' }}>Negócio:</div>
                    <AdminFilterDropdown
                      value={filterState.venueId}
                      options={[
                        { id: 'all', label: bySegment('Todas as Casas', 'Todos os negócios') },
                        ...venues.map(v => ({ id: v.id, label: v.name }))
                      ]}
                      onChange={(val) => setFilterState(prev => ({ ...prev, venueId: val }))}
                    />
                  </div>
                )}

                <div>
                  <div style={{ fontSize: '0.66rem', color: 'var(--adm-text-muted)', fontWeight: 700, marginBottom: '3px' }}>Responsável:</div>
                  <AdminFilterDropdown
                    value={filterState.collaboratorId}
                    options={[
                      { id: 'all', label: 'Todos Colab.' },
                      // só quem é da unidade filtrada (ou das unidades do funil aberto)
                      ...collaboratorsOfVenues(
                        collaborators.filter(c => c.active),
                        filterState.venueId && filterState.venueId !== 'all' ? filterState.venueId : funnelVenueIds(funnels.find(f => f.id === selectedFunnelId)),
                      ).map(c => ({ id: c.id, label: c.name }))
                    ]}
                    onChange={(val) => setFilterState(prev => ({ ...prev, collaboratorId: val }))}
                  />
                </div>

                <div>
                  <div style={{ fontSize: '0.66rem', color: 'var(--adm-text-muted)', fontWeight: 700, marginBottom: '3px' }}>Degustação:</div>
                  <AdminFilterDropdown value={extraFilters.tasting} options={COMMITMENT_FILTER_OPTIONS} onChange={(val) => setExtraFilters(prev => ({ ...prev, tasting: val }))} />
                </div>

                <div>
                  <div style={{ fontSize: '0.66rem', color: 'var(--adm-text-muted)', fontWeight: 700, marginBottom: '3px' }}>Visita:</div>
                  <AdminFilterDropdown value={extraFilters.visit} options={COMMITMENT_FILTER_OPTIONS} onChange={(val) => setExtraFilters(prev => ({ ...prev, visit: val }))} />
                </div>

                {boardView && Object.keys(viewF).length > 0 && (
                  <div style={{ fontSize: '0.66rem', color: 'var(--adm-text-muted)' }}>A visualização "{boardView.name}" tem filtros fixos que valem sobre estes.</div>
                )}

              </div>
            </div>
          )}
        </div>

        {/* Ordenação */}
        <div style={{ position: 'relative', flexShrink: 0 }}>
          <AdminFilterDropdown
            value={eff.sortBy || 'waiting_time'}
            options={sortOptions}
            onChange={(val) => setFilterState(prev => ({ ...prev, sortBy: val as any }))}
            maxWidth="215px"
            triggerStyle={controlStyle}
          />
        </div>
        <AgentFunnelFilter funnelId={currentFunnel?.id} value={agentFilter} onChange={setAgentFilter} />
          </div>
        )}
      </div>

      <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexShrink: 0 }}>
        <FunnelRulesButton funnelId={currentFunnel?.id} />
        {canConfigureFunnels && (selectedFunnelId || isPostSaleView) && (
          <button
            type="button"
            onClick={() => {
              setComoFunnelId(selectedFunnelId || (funnelsList[0]?.id || 'post_sale_default'));
              setIsComoFunnelSettingsOpen(true);
            }}
            title="Configurar etapas e automações do funil"
            aria-label="Configurar funil"
            style={{ ...controlStyle(), width: '32px', padding: 0 }}
          >
            <Settings size={15} />
          </button>
        )}

        <DropdownMenu
          aria-label="Mais opções do funil"
          items={[
            {
              id: 'select', label: isMultiSelectMode ? 'Sair da seleção' : 'Selecionar vários', icon: <CheckSquare size={14} />,
              onSelect: () => { if (isMultiSelectMode) setSelectedLeadIds([]); setIsMultiSelectMode(!isMultiSelectMode); },
            },
            {
              id: 'pin', label: currentFunnel && isFunnelPinned(currentFunnel.id) ? 'Desafixar do menu' : 'Fixar no menu', icon: <Pin size={14} />,
              hidden: !currentFunnel, disabled: Boolean(viewingAsCollaborator), disabledReason: 'Indisponível no modo Ver como',
              onSelect: () => { if (currentFunnel) togglePinFunnel(currentFunnel.id); },
            },
            {
              id: 'import', label: 'Importar leads (CSV)', icon: <Upload size={14} />,
              hidden: !currentFunnel || isPostSaleView || Boolean(viewingAsCollaborator)
                || !(isManagerOrMaster || effectiveRole === 'diretor' || effectiveSectors.includes('diretoria') || currentUser?.isDev),
              onSelect: () => setImportFunnelId(currentFunnel?.id || null),
            },
            {
              id: 'removed', label: showRemovedLeads ? 'Ocultar removidos' : `Ver removidos (${removedLeadsCount})`, icon: <UserX size={14} />,
              hidden: viewMode === 'workspace' || (removedLeadsCount === 0 && !showRemovedLeads), separatorBefore: true,
              onSelect: () => setShowRemovedLeads(!showRemovedLeads),
            },
          ]}
        />

        {importFunnelId && currentFunnel?.id === importFunnelId && <LeadImportDialog funnel={currentFunnel} onClose={() => setImportFunnelId(null)} />}

        <button
          type="button"
          onClick={() => window.dispatchEvent(new CustomEvent('f5_crm_open_new_lead'))}
          title="Adicionar novo lead"
          aria-label="Adicionar novo lead"
          style={{ ...controlStyle(), background: '#10B981', border: '1px solid #10B981', color: '#FFFFFF' }}
        >
          <Plus size={14} />
          {!isMobile && <span>Adicionar Lead</span>}
        </button>
      </div>
    </div>

    {/* Na caixa de entrada as faixas de totais e de visualizações ficam de fora, para sobrar altura para a conversa */}
    {currentFunnel && viewMode !== 'workspace' && (!isMobile || mobileFiltersOpen) && (
      <FunnelSummaryBar count={filteredLeads.length + (kanbanFiltered ? 0 : coldRemaining)} noun={['lead', 'leads']} closings={funnelTotals.closings} revenue={funnelTotals.revenue} open={{ value: funnelTotals.openValue, count: funnelTotals.openCount }} />
    )}

    {currentFunnel && viewMode !== 'workspace' && (!isMobile || mobileFiltersOpen) && (
      <FunnelViewTabs state={funnelViews}
        allLabel={funnels.find(f => f.id === viewRootId)?.duplicateRuleConfig?._allStagesLabel}
        onRenameAll={name => {
          const root = funnels.find(f => f.id === viewRootId);
          if (root) void updateFunnel(root.id, { duplicateRuleConfig: { ...(root.duplicateRuleConfig as FunnelDuplicateRuleConfig), _allStagesLabel: name || undefined } });
        }}
        stages={viewRootId === currentFunnel?.id ? baseColumns.map(c => ({ id: c.id, title: c.title, color: c.headerColor })) : (funnels.find(f => f.id === viewRootId)?.stages || []).map(s => ({ id: s.id, title: s.name, color: s.color }))}
        subs={{
          rootId: viewRootId || '', rootName: funnels.find(f => f.id === viewRootId)?.name || 'funil', currentId: currentFunnel?.id || '',
          funnels: funnelsList.filter(f => f.parentFunnelId === viewRootId).map(f => ({ id: f.id, name: f.name, stages: (f.stages || []).map(s => ({ id: s.id, title: s.name, color: s.color })) })),
          onOpen: setSelectedFunnelId,
        }}
        right={funnelSummary} withFilters collaborators={collaboratorsOfVenues(collaborators.filter(c => c.active), funnelVenueIds(currentFunnel)).map(c => ({ id: c.id, name: c.name }))} />
    )}

    {viewMode === 'workspace' && switching ? (
      <div style={{ flex: 1, minHeight: 0, overflow: 'hidden', maxWidth: 420 }}><SkeletonRows count={9} /></div>
    ) : viewMode === 'list' && (switching || firstLoading) ? (
      <SkeletonRows count={10} />
    ) : viewMode === 'workspace' ? (
      <AdminWhatsAppWorkspaceView
        key={currentFunnel?.id || selectedFunnelId || 'all'}
        onSelectedLeadChange={id => trackOpenCard(currentFunnel?.id, id)}
        initialLeadId={activeLeadIdForWorkspace || undefined}
        activeFunnelId={currentFunnel?.id || selectedFunnelId || undefined}
        isEmbeddedInFunnel={true}
        initialComposerTab={initialWorkspaceTab}
        searchQuery={search}
        leadOwnershipFilter={leadOwnershipFilter}
        restrictToLeadIds={inboxRestrictIds}
        hiddenLeadIds={inboxHiddenIds}
        sortBy={eff.sortBy}
        onClose={() => {
          setViewMode('kanban');
          setActiveLeadIdForWorkspace(null);
          try {
            localStorage.removeItem('f5_crm_active_lead_id');
            localStorage.setItem('f5_crm_view_mode', 'kanban');
            if (typeof window !== 'undefined') {
              const url = new URL(window.location.href);
              url.searchParams.delete('lead_id');
              window.history.replaceState({}, '', url.toString());
            }
          } catch { }
        }}
        isMultiSelectActive={isMultiSelectMode}
        onToggleMultiSelect={setIsMultiSelectMode}
        selectedLeadIds={selectedLeadIds}
        onSelectedLeadIdsChange={setSelectedLeadIds}
      />
    ) : (
      <>
        {/* KANBAN BOARD VIEW (Scroll Vertical Unificado da Tela com Headers Sticky e Arraste Horizontal) */}
        {viewMode === 'kanban' && parentFunnel && (
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap', padding: '0 16px 8px' }}>
            <button
              type="button"
              onClick={() => setSelectedFunnelId(parentFunnel.id)}
              style={{ padding: '0 10px',
                                          height: '21px', borderRadius: '6px', border: '1px solid var(--adm-border)', background: 'var(--adm-bg-card)', color: 'var(--adm-text-title)', fontSize: '11px', fontWeight: 700, cursor: 'pointer' }}
            >
              Voltar para {parentFunnel.name}
            </button>
            <span style={{ fontSize: '11px', color: 'var(--adm-text-muted)' }}>
              Subfunil da etapa {parentFunnel.stages?.find(s => s.id === currentFunnel?.parentStageId)?.name}
              {draggedLeadId ? '. Solte numa etapa para devolver ao principal:' : ''}
            </span>
            {draggedLeadId && (parentFunnel.stages || [])
              .filter(s => s.id !== currentFunnel?.parentStageId && s.id !== 'new_lead' && s.id !== 'onboarding'
                && (!s.isWon || isLinkedToParent(currentFunnel!, 'won')) && (!s.isLoss || isLinkedToParent(currentFunnel!, 'lost')))
              .map(s => (
                <div
                  key={s.id}
                  onDragOver={handleDragOver}
                  onDrop={e => {
                    e.preventDefault();
                    const id = e.dataTransfer.getData('text/plain') || draggedLeadId;
                    const lead = leads.find(l => l.id === id);
                    setDraggedLeadId(null);
                    if (!lead || isReadOnlyForPosVenda || isLeadSpectator(lead)) return;
                    updateLeadStage(lead.id, s.id as CrmStage, undefined, parentFunnel.id);
                  }}
                  style={{ padding: '0 10px',
                                          height: '21px', borderRadius: '6px', border: `1px dashed ${s.color || 'var(--adm-border)'}`, fontSize: '11px', fontWeight: 700, color: 'var(--adm-text-title)' }}
                >
                  {s.name}
                </div>
              ))}
          </div>
        )}

        {viewMode === 'kanban' && isMobile && (
          <MobileStageBar
            activeId={activeMobileStage}
            onSelect={setMobileStageId}
            stages={columns.filter(col => !isEmptyEntry(col)).map(col => {
              const loaded = leadsByColumn.get(col.id)?.length || 0;
              const notLoaded = lossColumn?.id === col.id ? coldRemaining : 0;
              return { id: col.id, title: col.title, color: col.headerColor, count: notLoaded === 0 ? String(loaded) : kanbanFiltered ? `${loaded}+` : String(loaded + notLoaded) };
            })}
          />
        )}

        {viewMode === 'kanban' && (
          <KanbanMoveAnimator root={boardRef} version={leadsByColumn} agentOf={(id) => (agentStates.get(id)?.owner === 'bot' ? (agentSnap.agents[0]?.name || 'Avatar') : null)} />
        )}

        {viewMode === 'kanban' && (
          <div
            ref={boardRef}
            {...(isMobile ? stageSwipe : {})}
            onScroll={rememberBoardScroll}
            onMouseDown={handleBoardMouseDown}
            onMouseMove={handleBoardMouseMove}
            onMouseUp={handleBoardMouseUpOrLeave}
            onMouseLeave={handleBoardMouseUpOrLeave}
            style={{
              display: 'flex',
              flexDirection: 'row',
              alignItems: 'stretch',
              gap: '12px',
              overflowX: 'auto',
              overflowY: 'auto', // um único scroll vertical para todas as etapas
              flex: 1,
              minHeight: 0,
              width: '100%',
              paddingLeft: '16px',
              paddingRight: '40px',
              paddingTop: '0px',
              paddingBottom: '8px',
              boxSizing: 'border-box',
              cursor: isDraggingBoard ? 'grabbing' : 'grab',
              userSelect: isDraggingBoard ? 'none' : 'auto',
            }}
            className={`custom-scrollbar f5-kanban-board${isMobile ? ' f5-one-stage' : ''}`}
          >
            {(isMobile ? columns.filter(c => c.id === activeMobileStage) : columns).map(col => {
              const columnLeads = leadsByColumn.get(col.id) || [];
              const loading = switching || firstLoading;
              const notLoaded = lossColumn?.id === col.id ? coldRemaining : 0;
              // com filtro, o que ainda não veio não pode ser contado: mostra "n+" até a etapa ser aberta
              const columnCount = notLoaded === 0 ? String(columnLeads.length) : kanbanFiltered ? `${columnLeads.length}+` : String(columnLeads.length + notLoaded);
              const stageValue = columnLeads.reduce((acc, l) => acc + (l.dealValue || 0), 0);

              // Regra F5 System: Coluna de Entrada com 0 leads SUMA completamente do Kanban
              const isEntryColumn = col.id === 'new_lead' || col.id === 'onboarding' || col.title.toLowerCase().includes('entrada') || col.title.toLowerCase().includes('novo lead');
              if (isEntryColumn && columnLeads.length === 0 && !loading) {
                return null;
              }

              // Colunas minimizadas com escopo estrito por funil (Ganho e Perdido por padrão, e qualquer etapa clicada pelo usuário)
              const colKey = getFunnelColKey(col.id);
              const isCollapsed = !isMobile && isColumnCollapsed(col.id, col);
              const isCollapsing = Boolean(collapsingColumns[colKey]);
              const expandingState = expandingColumns[colKey];
              const isSlim = isCollapsing || expandingState === 'starting';

              if (isCollapsed) {
                return (
                  <div
                    key={col.id}
                    onDragOver={handleDragOver}
                    onDrop={(e) => handleDrop(e, col.id)}
                    onClick={() => toggleColumnCollapse(col.id)}
                    title={`Clique para expandir a etapa "${col.title.toUpperCase()}" (${columnCount} leads)`}
                    style={{
                      background: 'var(--adm-bg-card, #1E1A29)',
                      border: '1px solid var(--adm-border)',
                      borderTop: `3px solid ${col.headerColor}`,
                      borderRadius: '8px',
                      display: 'flex',
                      flexDirection: 'column',
                      alignItems: 'center',
                      alignSelf: 'flex-start',
                      position: 'sticky',
                      top: '0px',
                      zIndex: 30,
                      width: '40px',
                      minWidth: '40px',
                      maxWidth: '40px',
                      flex: '0 0 40px',
                      padding: '10px 3px',
                      cursor: 'pointer',
                      boxShadow: 'none',
                      gap: '10px',
                      transition: 'background-color 0.22s cubic-bezier(0.4, 0, 0.2, 1), border-color 0.22s cubic-bezier(0.4, 0, 0.2, 1), color 0.22s cubic-bezier(0.4, 0, 0.2, 1), box-shadow 0.22s cubic-bezier(0.4, 0, 0.2, 1), opacity 0.22s cubic-bezier(0.4, 0, 0.2, 1), transform 0.22s cubic-bezier(0.4, 0, 0.2, 1)',
                      animation: 'fadeIn 0.18s ease-out',
                      userSelect: 'none',
                      minHeight: '340px',
                      boxSizing: 'border-box',
                    }}
                  >
                    <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '4px' }}>
                      {renderColumnIcon(col.icon || col.id, 13, col.headerColor)}
                      <span style={{
                        padding: '1px 4px',
                        borderRadius: '999px',
                        fontSize: '9px',
                        fontWeight: 800,
                        backgroundColor: `${col.headerColor}20`,
                        color: col.headerColor,
                      }}>
                        {columnCount}
                      </span>
                    </div>

                    <div style={{
                      writingMode: 'vertical-rl',
                      transform: 'rotate(180deg)',
                      fontSize: '10.5px',
                      fontWeight: 800,
                      color: 'var(--adm-text-title)',
                      letterSpacing: '0.4px',
                      textTransform: 'uppercase',
                      whiteSpace: 'nowrap',
                      marginTop: '6px',
                    }}>
                      {col.title.toUpperCase()}
                    </div>

                    {stageValue > 0 && (
                      <div style={{
                        marginTop: 'auto',
                        fontSize: '8.5px',
                        fontWeight: 700,
                        color: 'var(--adm-text-muted)',
                        writingMode: 'vertical-rl',
                        transform: 'rotate(180deg)',
                        whiteSpace: 'nowrap',
                      }}>
                        {new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL', maximumFractionDigits: 0 }).format(stageValue)}
                      </div>
                    )}
                  </div>
                );
              }

              return (
                <div
                  key={col.id}
                  data-tour="kanban-column"
                  onDragOver={handleDragOver}
                  onDrop={(e) => handleDrop(e, col.id)}
                  style={{
                    background: 'transparent',
                    border: 'none',
                    borderRadius: 0,
                    display: 'flex',
                    flexDirection: 'column',
                    alignSelf: 'flex-start',
                    minHeight: '100%',
                    width: isSlim ? '40px' : '280px',
                    minWidth: isSlim ? '40px' : '280px',
                    maxWidth: isSlim ? '40px' : '280px',
                    flex: isSlim ? '0 0 40px' : '0 0 280px',
                    gap: '6px',
                    boxShadow: 'none',
                    position: 'relative',
                    transition: 'width 0.22s cubic-bezier(0.4, 0, 0.2, 1), min-width 0.22s cubic-bezier(0.4, 0, 0.2, 1), max-width 0.22s cubic-bezier(0.4, 0, 0.2, 1), flex 0.22s cubic-bezier(0.4, 0, 0.2, 1)',
                    boxSizing: 'border-box',
                  }}
                >
                  {/* Column Header - Fixo Sticky no topo sincronizado */}
                  <div
                    onClick={() => { if (!isMobile) toggleColumnCollapse(col.id); }}
                    title={`Clique para minimizar a etapa "${col.title.toUpperCase()}"`}
                    style={{
                      padding: '8px 10px',
                      borderRadius: '8px',
                      border: '1px solid var(--adm-border)',
                      borderTop: `3px solid ${col.headerColor}`,
                      backgroundColor: 'var(--adm-bg-card, #1E1A29)',
                      display: 'flex',
                      flexDirection: 'column',
                      gap: '2px',
                      cursor: 'pointer',
                      userSelect: 'none',
                      position: 'sticky',
                      top: '0px',
                      zIndex: 30,
                      flexShrink: 0,
                      boxShadow: 'none',
                      overflow: 'hidden',
                      whiteSpace: 'nowrap',
                    }}
                  >
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', position: 'relative' }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '5px', minWidth: 0, overflow: 'hidden' }}>
                        {isMultiSelectMode && (
                          <input
                            type="checkbox"
                            checked={columnLeads.length > 0 && columnLeads.every(l => selectedLeadIds.includes(l.id))}
                            ref={el => {
                              if (el) {
                                const allSel = columnLeads.length > 0 && columnLeads.every(l => selectedLeadIds.includes(l.id));
                                const someSel = columnLeads.some(l => selectedLeadIds.includes(l.id));
                                el.indeterminate = someSel && !allSel;
                              }
                            }}
                            onClick={(e) => toggleColumnSelectAll(columnLeads, e)}
                            onChange={() => { }}
                            title={columnLeads.length > 0 && columnLeads.every(l => selectedLeadIds.includes(l.id)) ? "Desmarcar todos desta etapa" : "Selecionar todos desta etapa"}
                            style={{
                              cursor: 'pointer',
                              accentColor: 'var(--adm-accent, #6366F1)',
                              width: '13px',
                              height: '13px',
                              flexShrink: 0,
                            }}
                          />
                        )}
                        {renderColumnIcon(col.icon || col.id, 12, col.headerColor)}
                        <span style={{ fontSize: '11.5px', fontWeight: 800, color: 'var(--adm-text-title)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', textTransform: 'uppercase' }}>
                          {col.title.toUpperCase()}
                        </span>

                      </div>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '3px' }}>
                        <span style={{
                          padding: '1px 5px',
                          borderRadius: '6px',
                          fontSize: '9.5px',
                          fontWeight: 800,
                          backgroundColor: 'var(--adm-bg-card, #ffffff)',
                          color: col.headerColor,
                          boxShadow: '0 1px 2px rgba(0,0,0,0.05)',
                          flexShrink: 0,
                        }}>
                          {columnCount}
                        </span>
                        {subFunnels.filter(f => f.parentStageId === col.id).map(sub => (
                          <button
                            key={sub.id}
                            type="button"
                            onClick={(e) => { e.stopPropagation(); setSelectedFunnelId(sub.id); }}
                            title={`Abrir o subfunil ${sub.name}`}
                            style={{ display: 'inline-flex', alignItems: 'center', gap: '3px', padding: '1px 5px', borderRadius: '6px', border: '1px solid var(--adm-border)', background: 'var(--adm-bg-card)', color: col.headerColor, fontSize: '9.5px', fontWeight: 800, cursor: 'pointer', flexShrink: 0 }}
                          >
                            <Layers size={10} />
                            Subfunil
                          </button>
                        ))}
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            toggleColumnCollapse(col.id);
                          }}
                          title="Minimizar coluna"
                          style={{
                            background: 'transparent',
                            border: 'none',
                            color: 'var(--adm-text-muted)',
                            cursor: 'pointer',
                            padding: '1px',
                            display: 'flex',
                            alignItems: 'center',
                            borderRadius: '4px',
                          }}
                          onMouseEnter={(e) => e.currentTarget.style.color = 'var(--adm-text-title)'}
                          onMouseLeave={(e) => e.currentTarget.style.color = 'var(--adm-text-muted)'}
                        >
                          <ChevronDown size={12} style={{ transform: 'rotate(90deg)' }} />
                        </button>
                      </div>
                    </div>
                    <span style={{ fontSize: '9.5px', color: 'var(--adm-text-muted)' }}>
                      {new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL', maximumFractionDigits: 0 }).format(stageValue)}
                    </span>
                  </div>

                  {!isSlim && <StageHintStrip hint={col.hints} />}

                  {/* Cards Container - sem scroll próprio: o quadro tem um scroll vertical único */}
                  <div
                    ref={animateList}
                    className="kanban-column-scrollbar"
                    style={{
                      padding: '4px 3px 24px 0',
                      display: 'flex',
                      flexDirection: 'column',
                      gap: '6px',
                      flex: 1,
                      overflowY: 'visible',
                      minHeight: 0,
                      opacity: isSlim ? 0 : 1,
                      transform: isSlim ? 'translateY(-10px) scale(0.98)' : 'translateY(0) scale(1)',
                      transition: 'opacity 0.20s ease, transform 0.20s ease',
                      pointerEvents: isSlim ? 'none' : 'auto',
                    }}
                  >
                    {loading ? <SkeletonCards count={4} /> : columnLeads.length === 0 && notLoaded === 0 ? (
                      <div style={{
                        textAlign: 'center',
                        padding: '24px 8px',
                        color: 'var(--adm-text-muted)',
                        fontSize: '0.68rem',
                        border: '1.5px dashed var(--adm-border)',
                        borderRadius: '8px',
                        lineHeight: 1.4,
                        background: 'transparent',
                        minHeight: '180px',
                        flex: 1,
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                      }}>
                        Arraste um lead para cá
                      </div>
                    ) : (
                      <WhenVisible key={currentFunnel?.id} initial={boardMemory.has(currentFunnel?.id || '')} fallback={<SkeletonCards count={3} />}>{() => columnLeads.slice(0, colVisible[col.id] ?? KANBAN_COLUMN_INITIAL).map(lead => {

                        const isSelectedInMulti = selectedLeadIds.includes(lead.id);
                        const pendingWaitMs = getLeadPendingWaitingTime(lead, collabIdSet);
                        const sla = getLeadWaitTimeSla(pendingWaitMs, systemSlaConfig);
                        const hasSlaAlert = sla.level !== 'none';
                        // Card roxo: lead com o agente (assumido). Em Standby ou com SDR humano, o card fica normal.
                        const agentState = agentStates.get(lead.id);
                        const agentActing = agentVisualOf(agentState) === 'acting';
                        const botActive = isAgentLead(agentState);

                        return (
                          <div
                            key={lead.id}
                            data-tour="lead-card"
                            // com o balão de etiqueta ou de valor aberto o cartão precisa deixar o conteúdo passar da borda
                            className={addTagLead?.id === lead.id || activeValueLeadId === lead.id ? undefined : 'f5-cv-card'}
                            data-lead-id={lead.id}
                            data-col-id={col.id}
                            draggable={!isReadOnlyForPosVenda && !isLeadSpectator(lead) && !isMultiSelectMode && formFillingOf(lead) !== 'live'}
                            onDragStart={(e) => handleDragStart(e, lead.id)}
                            onContextMenu={(e) => { if (isMultiSelectMode || formFillingOf(lead) === 'live') return; e.preventDefault(); setLeadCtxMenu({ leadId: lead.id, x: e.clientX, y: e.clientY }); }}
                            onClick={(e) => {
                              if (formFillingOf(lead) === 'live') return;
                              if (isMultiSelectMode) {
                                toggleLeadSelection(lead.id);
                              } else if (e.ctrlKey || e.metaKey) {
                                void pinLeadToQuickAccess(lead);
                              } else {
                                handleOpenLeadWorkspace(lead);
                              }
                            }}
                            style={{
                              background: isSelectedInMulti
                                ? 'rgba(99, 102, 241, 0.05)'
                                : (hasSlaAlert ? sla.cardBg : 'var(--adm-bg-card, #ffffff)'),
                              border: isSelectedInMulti
                                ? '1.5px solid var(--adm-accent, #6366F1)'
                                : (hasSlaAlert ? `1.5px solid ${sla.cardBorder}` : '1px solid var(--adm-border, #E2E8F0)'),
                              ...(!isSelectedInMulti && lead.venueId && kanbanVenueAccent.get(lead.venueId) ? { borderLeft: `4px solid ${kanbanVenueAccent.get(lead.venueId)!.color}` } : {}),
                              ...(!isSelectedInMulti && botActive ? { background: `linear-gradient(${agentActing ? 'rgba(139, 92, 246, 0.2)' : 'rgba(139, 92, 246, 0.13)'}, ${agentActing ? 'rgba(139, 92, 246, 0.2)' : 'rgba(139, 92, 246, 0.13)'}), var(--adm-bg-card, #ffffff)`, border: `${agentActing ? 2 : 1.5}px solid ${BOT_COLOR}` } : {}),
                              borderRadius: '12px',
                              padding: '12px 14px',
                              cursor: formFillingOf(lead) === 'live' ? 'default' : 'pointer',
                              ...(formFillingOf(lead) === 'live' ? { opacity: 0.75, borderStyle: 'dashed' } : {}),
                              display: 'flex',
                              flexDirection: 'column',
                              gap: '9px',
                              transition: 'transform 0.15s ease, box-shadow 0.15s ease, border-color 0.15s ease',
                              position: 'relative',
                              boxShadow: isSelectedInMulti
                                ? '0 0 0 2px var(--adm-accent, #6366F1)'
                                : (hasSlaAlert ? `0 0 0 1px ${sla.cardBorder}33, 0 2px 6px rgba(0,0,0,0.04)` : '0 1px 3px rgba(0,0,0,0.04)'),
                              zIndex: (addTagLead?.id === lead.id || activeValueLeadId === lead.id) ? 100 : 1,
                            }}
                            onMouseEnter={(e) => {
                              if (!isSelectedInMulti) {
                                e.currentTarget.style.borderColor = isPostSaleView ? '#06B6D4' : (hasSlaAlert ? sla.color : 'var(--adm-accent, #6366F1)');
                                if (!isSelectedInMulti && lead.venueId && kanbanVenueAccent.get(lead.venueId)) e.currentTarget.style.borderLeftColor = kanbanVenueAccent.get(lead.venueId)!.color;
                                e.currentTarget.style.transform = 'translateY(-2px)';
                                e.currentTarget.style.boxShadow = '0 6px 18px rgba(0,0,0,0.07)';
                              }
                            }}
                            onMouseLeave={(e) => {
                              if (!isSelectedInMulti) {
                                e.currentTarget.style.borderColor = botActive ? BOT_COLOR : hasSlaAlert ? sla.cardBorder : 'var(--adm-border, #E2E8F0)';
                                if (!isSelectedInMulti && lead.venueId && kanbanVenueAccent.get(lead.venueId)) e.currentTarget.style.borderLeftColor = kanbanVenueAccent.get(lead.venueId)!.color;
                                e.currentTarget.style.transform = 'translateY(0)';
                                e.currentTarget.style.boxShadow = hasSlaAlert ? `0 0 0 1px ${sla.cardBorder}33, 0 2px 6px rgba(0,0,0,0.04)` : '0 1px 3px rgba(0,0,0,0.04)';
                              }
                            }}
                          >
                            {/* ── 0. TOPO: código (esquerda) + responsável (direita) ── */}
                            {(() => {
                              const ownerAgentT = botActive ? agentSnap.agents.find(a => a.id === agentState!.agent_id) : undefined;
                              const sdrP: any = findCollaboratorMatch(collaborators, lead.sdrId, lead.sdrName || lead.assignedTo);
                              const closerP: any = findCollaboratorMatch(collaborators, lead.closerId, lead.closerName);
                              // com o agente de IA, o símbolo de agente ocupa o lugar do nome
                              const people: any[] = ownerAgentT ? [ownerAgentT] : [sdrP, closerP].filter((x, k, arr) => x && arr.findIndex(y => y?.id === x.id) === k);
                              return (
                                <div style={{ display: 'flex', alignItems: 'center', minHeight: '14px' }}>
                                  <span style={{ fontSize: '0.64rem', fontWeight: 500, letterSpacing: '0.02em', color: 'var(--adm-text-muted, #94A3B8)' }}>{lead.code || ''}</span>
                                  {isMobile && !isMultiSelectMode && (
                                    <button type="button" aria-label="Mover ou agir no lead" onClick={(e) => { e.stopPropagation(); setMobileMoveLead(lead); }} style={{ position: 'absolute', top: '4px', right: '4px', width: '40px', height: '40px', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', border: 'none', background: 'transparent', color: 'var(--adm-text-muted)', cursor: 'pointer', zIndex: 2 }}>
                                      <MoreHorizontal size={20} />
                                    </button>
                                  )}
                                  {people.length > 0 && (
                                    <span title={ownerAgentT ? `Avatar de IA: ${ownerAgentT.name}` : `Responsáveis: ${people.map(x => x.name).join(' e ')}`} style={{ position: 'absolute', top: '14px', right: isMobile ? '48px' : '14px', display: 'inline-flex', alignItems: 'center', gap: '4px', padding: '3px 4px', borderRadius: '9999px', background: ownerAgentT ? 'rgba(139, 92, 246, 0.14)' : 'rgba(100, 116, 139, 0.12)' }}>
                                      {people.map(x => <SafeAvatar key={x.id} src={x.avatarUrl} name={x.name} size={22} />)}
                                      {ownerAgentT && <Bot size={14} color={BOT_COLOR} style={{ margin: '0 4px 0 2px' }} />}
                                    </span>
                                  )}
                                </div>
                              );
                            })()}

                            {/* ── 1. CABEÇALHO: 3 Pontinhos + Avatar + Nome/Telefone + Divisor + Valor + Selo $ ── */}
                            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '6px', marginTop: '-7px', paddingRight: '84px' }}>
                              {/* Esquerda: Checkbox/3 Pontinhos + Avatar + Nome + Telefone */}
                              <div style={{ display: 'flex', alignItems: 'center', gap: '6px', minWidth: 0, flex: 1 }}>
                                {isMultiSelectMode ? (
                                  <div
                                    onClick={(e) => toggleLeadSelection(lead.id, e)}
                                    style={{
                                      width: '15px',
                                      height: '15px',
                                      borderRadius: '3px',
                                      border: `1.5px solid ${isSelectedInMulti ? 'var(--adm-accent, #6366F1)' : 'var(--adm-border, #CBD5E1)'}`,
                                      background: isSelectedInMulti ? 'var(--adm-accent, #6366F1)' : 'transparent',
                                      display: 'flex',
                                      alignItems: 'center',
                                      justifyContent: 'center',
                                      cursor: 'pointer',
                                      flexShrink: 0,
                                    }}
                                  >
                                    {isSelectedInMulti && <Check size={10} color="#fff" strokeWidth={3} />}
                                  </div>
                                ) : null}

                                {/* Nome do Lead e Telefone abaixo */}
                                <div style={{ display: 'flex', flexDirection: 'column', minWidth: 0, flex: 1, gap: '0px' }}>
                                  <div style={{ display: 'flex', alignItems: 'center', gap: '4px', minWidth: 0 }}>
                                    <span
                                      title={lead.name}
                                      style={{
                                        fontSize: '0.95rem',
                                        fontWeight: 600,
                                        color: 'var(--adm-text-title, #0F172A)',
                                        whiteSpace: 'nowrap',
                                        overflow: 'hidden',
                                        textOverflow: 'ellipsis',
                                        lineHeight: 1.2,
                                      }}
                                    >
                                      {formatCardLeadName(lead.name)}
                                    </span>
                                    
                                    {isLeadSpectator(lead) && (
                                      <span title="Modo Espectador: somente leitura" style={{ fontSize: '0.45rem', color: 'var(--adm-text-muted)', background: 'var(--adm-bg-card)', border: '1px solid var(--adm-border)', borderRadius: '3px', padding: '0 2px', display: 'inline-flex', alignItems: 'center', gap: '2px', flexShrink: 0 }}>
                                        <Eye size={7} />
                                      </span>
                                    )}
                                  </div>
                                  <LiveCallBadge leadId={lead.id} compact />
                                  {lead.phone && (
                                    <span style={{
                                      fontSize: '0.72rem',
                                      fontWeight: 500,
                                      color: 'var(--adm-text-muted, #64748B)',
                                      whiteSpace: 'nowrap',
                                      overflow: 'hidden',
                                      textOverflow: 'ellipsis',
                                      lineHeight: 1.1,
                                    }}>
                                      {formatPhone(lead.phone)}
                                    </span>
                                  )}
                                </div>
                              </div>

                            </div>

                            {/* ── 2. ÁREA CENTRAL: Nuvem de Tags em Formato Pílula (Pills Suaves + Ícones Profissionais) ── */}
                            {(() => {
                              const chips: Array<{
                                id: string;
                                label: string;
                                icon: React.ReactNode;
                                bg: string;
                                color: string;
                                border: string;
                                title?: string;
                                onClick?: (e: React.MouseEvent) => void;
                              }> = [];

                              // 0) Tempo de Espera / SLA (Prioridade Máxima com Ícone de Relógio Lucide)
                              if (pendingWaitMs > 0) {
                                chips.push({
                                  id: 'wait_time_sla',
                                  label: sla.formattedTime,
                                  icon: <Clock size={10} color={sla.color} strokeWidth={2.5} style={{ flexShrink: 0 }} />,
                                  bg: sla.bg,
                                  color: sla.color,
                                  border: sla.border,
                                  title: `Aguardando resposta da equipe: ${sla.formattedTime} (${sla.label})`,
                                });
                              }

                              // 0.1) Verificação de Lead / Cliente Duplicado (Mesmo telefone em outros funis da mesma modalidade)
                              const isTargetClient = Boolean(lead.isClient || lead.group === 'Pós-Venda');
                              const cleanLeadPhone = (lead.phone || '').replace(/\D/g, '');
                              if (cleanLeadPhone.length >= 8) {
                                const hasDuplicate = (phoneIndex.get(`${lead.funnelId}|${cleanLeadPhone.slice(-8)}`) || []).some(l => {
                                  if (l.id === lead.id) return false;
                                  if (l.masterId && lead.masterId && l.masterId !== lead.masterId) return false;
                                  if (l.funnelId !== lead.funnelId) return false;
                                  const isLClient = Boolean(l.isClient || l.group === 'Pós-Venda');
                                  if (isTargetClient !== isLClient) return false;
                                  return isPhoneMatch(l.phone, lead.phone);
                                });

                                if (hasDuplicate) {
                                  chips.push({
                                    id: 'duplicate_badge',
                                    label: isTargetClient ? 'Cliente Duplicado' : 'Lead Duplicado',
                                    icon: <Copy size={10} style={{ flexShrink: 0 }} />,
                                    bg: 'rgba(245, 158, 11, 0.12)',
                                    color: '#D97706',
                                    border: 'rgba(245, 158, 11, 0.35)',
                                    title: 'Clique para resolver duplicidade (Manter ou Mesclar)',
                                    onClick: (e: any) => {
                                      if (e?.stopPropagation) e.stopPropagation();
                                      setDuplicateModalLead(lead);
                                    },
                                  });
                                }
                              }

                              // Etapa dentro do subfunil: vira uma etiqueta como as outras
                              if ((lead as { subStageName?: string }).subStageName) {
                                chips.push({
                                  id: 'substage',
                                  label: (lead as { subStageName?: string }).subStageName as string,
                                  icon: <GitBranch size={10} style={{ flexShrink: 0 }} />,
                                  bg: 'rgba(51, 65, 85, 0.1)',
                                  color: '#334155',
                                  border: 'rgba(51, 65, 85, 0.25)',
                                  title: 'Etapa dentro do subfunil',
                                });
                              }

                              // A) Casa de Festas (Ícone de Estabelecimento Comercial: Store)
                              const venueObj = venues.find(v => v.id === lead.venueId);
                              const venueTitle = venueObj?.name || lead.venueName;
                              // A tag da unidade só aparece se o funil atende mais de uma unidade (senão é informação repetida)
                              const funnelIsMultiVenue = (currentFunnel?.sharedVenueIds || []).filter(id => id && id !== currentFunnel?.venueId).length > 0;
                              if (venueTitle && funnelIsMultiVenue) {
                                chips.push({
                                  id: 'venue',
                                  label: venueTitle,
                                  icon: <Store size={10} style={{ flexShrink: 0 }} />,
                                  bg: 'rgba(99, 102, 241, 0.08)',
                                  color: '#4F46E5',
                                  border: 'rgba(99, 102, 241, 0.22)',
                                  title: `Casa de Festas: ${venueTitle}`,
                                });
                              }

                              // B) Origem do Lead (Automática)
                              if (lead.subSource) {
                                chips.push({
                                  id: 'source_sub',
                                  label: lead.subSource,
                                  icon: <PhoneCall size={10} style={{ flexShrink: 0 }} />,
                                  bg: 'rgba(16, 185, 129, 0.08)',
                                  color: '#059669',
                                  border: 'rgba(16, 185, 129, 0.22)',
                                  title: `Origem: WhatsApp • Sub-origem: ${lead.subSource}`,
                                });
                              } else if (lead.source === 'instagram' || lead.sourceName?.toLowerCase().includes('instagram')) {
                                chips.push({
                                  id: 'source_insta',
                                  label: 'Instagram',
                                  icon: <Link2 size={10} style={{ flexShrink: 0 }} />,
                                  bg: 'rgba(236, 72, 153, 0.08)',
                                  color: '#DB2777',
                                  border: 'rgba(236, 72, 153, 0.22)',
                                  title: 'Origem: Instagram',
                                });
                              } else if (lead.source === 'whatsapp' || lead.sourceName?.toLowerCase().includes('whatsapp')) {
                                chips.push({
                                  id: 'source_wa',
                                  label: 'WhatsApp',
                                  icon: <PhoneCall size={10} style={{ flexShrink: 0 }} />,
                                  bg: 'rgba(16, 185, 129, 0.08)',
                                  color: '#059669',
                                  border: 'rgba(16, 185, 129, 0.22)',
                                  title: 'Origem: WhatsApp Comercial',
                                });
                              } else if (isRealReferralLead(lead)) {
                                chips.push({
                                  id: 'source_ind',
                                  label: 'Indicação',
                                  icon: <Gift size={10} style={{ flexShrink: 0 }} />,
                                  bg: 'rgba(212, 175, 55, 0.10)',
                                  color: '#B45309',
                                  border: 'rgba(212, 175, 55, 0.25)',
                                  title: `Indicada por: ${lead.debutanteName || 'Indicação'}`,
                                });

                                if (lead.isValidated) {
                                  chips.push({
                                    id: 'referral_validated',
                                    label: 'Indicação Validada',
                                    icon: <Check size={10} strokeWidth={2.5} style={{ flexShrink: 0 }} />,
                                    bg: 'rgba(16, 185, 129, 0.12)',
                                    color: '#059669',
                                    border: 'rgba(16, 185, 129, 0.3)',
                                    title: 'Indicação validada (+1 ponto creditado à debutante)',
                                  });
                                } else {
                                  chips.push({
                                    id: 'validate_referral',
                                    label: 'Validar Indicação',
                                    icon: <Check size={10} strokeWidth={3} style={{ flexShrink: 0 }} />,
                                    bg: '#10B981',
                                    color: '#FFFFFF',
                                    border: '#059669',
                                    title: 'Clique para validar indicação (+1 ponto na jornada)',
                                    onClick: (e: React.MouseEvent) => {
                                      e.stopPropagation();
                                      validateLead(lead.id);
                                    },
                                  });
                                }
                              } else if (lead.source === 'trafego_pago' || lead.sourceName?.toLowerCase().includes('meta') || lead.sourceName?.toLowerCase().includes('ads')) {
                                chips.push({
                                  id: 'source_ads',
                                  label: 'Campanha Meta',
                                  icon: <Megaphone size={10} style={{ flexShrink: 0 }} />,
                                  bg: 'rgba(168, 85, 247, 0.08)',
                                  color: '#9333EA',
                                  border: 'rgba(168, 85, 247, 0.22)',
                                  title: 'Origem: Campanha Meta / Tráfego Pago',
                                });
                              } else if ((lead.source as string) === 'form' || lead.sourceName?.toLowerCase().includes('formulário') || lead.sourceName?.toLowerCase().includes('form')) {
                                chips.push({
                                  id: 'source_form',
                                  label: 'Formulário',
                                  icon: <FileText size={10} style={{ flexShrink: 0 }} />,
                                  bg: 'rgba(var(--brand-rgb, 59, 130, 246), 0.08)',
                                  color: 'var(--brand, #2563EB)',
                                  border: 'rgba(var(--brand-rgb, 59, 130, 246), 0.22)',
                                  title: 'Origem: Formulário Web',
                                });
                              } else if (lead.sourceName) {
                                chips.push({
                                  id: 'source_custom',
                                  label: lead.sourceName,
                                  icon: <Compass size={10} style={{ flexShrink: 0 }} />,
                                  bg: 'rgba(148, 163, 184, 0.08)',
                                  color: '#64748B',
                                  border: 'rgba(148, 163, 184, 0.22)',
                                  title: `Origem: ${lead.sourceName}`,
                                });
                              }

                              // C) Tipo de Evento & Ano do Evento (Tags Prioritárias)
                              if (lead.eventType) {
                                chips.push({
                                  id: 'event_type',
                                  label: formatEventType(lead.eventType),
                                  icon: <Sparkles size={10} style={{ flexShrink: 0 }} />,
                                  bg: 'rgba(168, 85, 247, 0.08)',
                                  color: '#9333EA',
                                  border: 'rgba(168, 85, 247, 0.22)',
                                  title: `Tipo de Evento: ${formatEventType(lead.eventType)}`,
                                });
                              }

                              const eventYearVal = lead.eventYear || (lead.partyDate ? new Date(lead.partyDate).getFullYear().toString() : undefined);
                              if (eventYearVal) {
                                chips.push({
                                  id: 'event_year',
                                  label: String(eventYearVal),
                                  icon: <Calendar size={10} style={{ flexShrink: 0 }} />,
                                  bg: 'rgba(var(--brand-rgb, 59, 130, 246), 0.08)',
                                  color: 'var(--brand, #2563EB)',
                                  border: 'rgba(var(--brand-rgb, 59, 130, 246), 0.22)',
                                  title: `Ano do Evento: ${eventYearVal}`,
                                });
                              }

                              // Chip especial de cliente com contrato prévio (recorrência / reengajamento comercial)
                              if (!isPostSaleView && (lead.contractId || (lead as any).associated_contract_id)) {
                                chips.push({
                                  id: 'recurring_client',
                                  label: 'Cliente c/ Contrato',
                                  icon: <Sparkles size={10} style={{ flexShrink: 0 }} />,
                                  bg: 'rgba(var(--brand-rgb, 14, 165, 233), 0.10)',
                                  color: 'var(--brand, #0284C7)',
                                  border: 'rgba(var(--brand-rgb, 14, 165, 233), 0.25)',
                                  title: 'Este lead já possui contrato na rede (Cliente Recorrente / Nova Oportunidade)',
                                });
                              }

                              // D) Sistema de ICP (Perfil de Cliente Ideal - Exclusivo por Negócio)
                              if (hasIcpConfigured(lead)) {
                                // Sem resposta = Indefinido (o banco guarda 0 por padrao, isso nao conta)
                                const hasCpAnswers = hasMqlAnswers(lead.mqlAnswers);

                                if (hasCpAnswers) {
                                  const score = lead.mqlScore ?? 0;
                                  const mqlBandNow = mqlBand(score);
                                  const isTop = mqlBandNow === 'green' || mqlBandNow === 'top';
                                  const isQualified = mqlBandNow === 'yellow';
                                  const cpColor = isTop ? '#059669' : isQualified ? '#D97706' : '#DC2626';
                                  const cpBg = isTop ? 'rgba(16, 185, 129, 0.12)' : isQualified ? 'rgba(245, 158, 11, 0.12)' : 'rgba(239, 68, 68, 0.12)';
                                  const cpBorder = isTop ? 'rgba(16, 185, 129, 0.3)' : isQualified ? 'rgba(245, 158, 11, 0.3)' : 'rgba(239, 68, 68, 0.3)';

                                  chips.push({
                                    id: 'icp_score',
                                    label: `MQL ${MQL_BAND_STYLE[mqlBandNow].label.split(' · ')[0]} ${score}%`,
                                    icon: <IcpTargetUserIcon size={10} color={cpColor} />,
                                    bg: cpBg,
                                    color: cpColor,
                                    border: cpBorder,
                                    title: `Perfil de Cliente Ideal: ${score}%`,
                                  });
                                } else {
                                  chips.push({
                                    id: 'icp_undefined',
                                    label: 'Indefinido',
                                    icon: <IcpTargetUserIcon size={10} color="#94A3B8" />,
                                    bg: 'var(--adm-bg-input, rgba(148, 163, 184, 0.08))',
                                    color: 'var(--adm-text-muted, #94A3B8)',
                                    border: 'var(--adm-border, rgba(148, 163, 184, 0.2))',
                                    title: 'Perfil ICP Indefinido (Nenhuma pergunta respondida)',
                                  });
                                }
                              }

                              // D) Temperatura
                              if (lead.temperature === 'hot') {
                                chips.push({
                                  id: 'temp',
                                  label: 'Quente',
                                  icon: <Flame size={10} color="#EF4444" style={{ flexShrink: 0 }} />,
                                  bg: 'rgba(239, 68, 68, 0.08)',
                                  color: '#EF4444',
                                  border: 'rgba(239, 68, 68, 0.22)',
                                  title: 'Temperatura: Quente',
                                });
                              } else if (lead.temperature === 'warm') {
                                chips.push({
                                  id: 'temp',
                                  label: 'Morno',
                                  icon: <SunMedium size={10} color="#F59E0B" style={{ flexShrink: 0 }} />,
                                  bg: 'rgba(245, 158, 11, 0.08)',
                                  color: '#F59E0B',
                                  border: 'rgba(245, 158, 11, 0.22)',
                                  title: 'Temperatura: Morno',
                                });
                              } else if (lead.temperature === 'cold') {
                                chips.push({
                                  id: 'temp',
                                  label: 'Frio',
                                  icon: <Snowflake size={10} color="var(--brand, #3B82F6)" style={{ flexShrink: 0 }} />,
                                  bg: 'rgba(var(--brand-rgb, 59, 130, 246), 0.08)',
                                  color: 'var(--brand, #3B82F6)',
                                  border: 'rgba(var(--brand-rgb, 59, 130, 246), 0.22)',
                                  title: 'Temperatura: Frio',
                                });
                              }

                              // E) Tags do Lead (Customizadas)
                              (lead.tags || []).forEach((tag, idx) => {
                                if (tag && tag.trim()) {
                                  const norm = tag.trim().toLowerCase();
                                  if (norm === 'new_lead' || norm === 'new-lead' || norm === 'newlead') return;
                                  chips.push({
                                    id: `tag_${idx}`,
                                    label: tag.trim(),
                                    icon: <TagIcon size={10} color="#64748B" style={{ flexShrink: 0 }} />,
                                    bg: 'rgba(100, 116, 139, 0.08)',
                                    color: 'var(--adm-text-body, #334155)',
                                    border: 'rgba(100, 116, 139, 0.22)',
                                    title: `Tag: ${tag.trim()}`,
                                  });
                                }
                              });

                              return (
                                <ClampRows rows={1} rowHeight={21} gap={5}>
                                  {chips.filter(chip => !chip.id.startsWith('source_')).map(chip => (
                                    chip.onClick ? (
                                      <button
                                        className="kc-chip"
                                        key={chip.id}
                                        type="button"
                                        onClick={chip.onClick}
                                        title={chip.title || chip.label}
                                        style={{
                                          display: 'inline-flex',
                                          alignItems: 'center',
                                          gap: '5px',
                                          padding: '0 10px',
                                          height: '21px',
                                          borderRadius: '9999px',
                                          fontSize: '0.58rem',
                                          fontWeight: 800,
                                          background: solidChipBg(chip.color),
                                          border: 'none',
                                          color: '#fff',
                                          textTransform: 'uppercase',
                                          letterSpacing: '0.03em',
                                          cursor: 'pointer',
                                          whiteSpace: 'nowrap',
                                          maxWidth: '170px',
                                          overflow: 'hidden',
                                          textOverflow: 'ellipsis',
                                          lineHeight: 1.15,
                                          boxShadow: '0 1px 3px rgba(0,0,0,0.1)',
                                          transition: 'background-color 0.15s ease, border-color 0.15s ease, color 0.15s ease, box-shadow 0.15s ease, opacity 0.15s ease, transform 0.15s ease',
                                        }}
                                        onMouseEnter={(e) => { e.currentTarget.style.filter = 'brightness(1.1)'; }}
                                        onMouseLeave={(e) => { e.currentTarget.style.filter = 'none'; }}
                                      >
                                        {chip.icon}
                                        <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                                          {chip.label}
                                        </span>
                                      </button>
                                    ) : (
                                      <span
                                        className="kc-chip"
                                        key={chip.id}
                                        title={chip.title || chip.label}
                                        style={{
                                          display: 'inline-flex',
                                          alignItems: 'center',
                                          gap: '5px',
                                          padding: '0 10px',
                                          height: '21px',
                                          borderRadius: '9999px',
                                          fontSize: '0.58rem',
                                          fontWeight: 700,
                                          background: solidChipBg(chip.color),
                                          border: 'none',
                                          color: '#fff',
                                          textTransform: 'uppercase',
                                          letterSpacing: '0.03em',
                                          whiteSpace: 'nowrap',
                                          maxWidth: '160px',
                                          overflow: 'hidden',
                                          textOverflow: 'ellipsis',
                                          lineHeight: 1.15,
                                        }}
                                      >
                                        {chip.icon}
                                        <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                                          {chip.label}
                                        </span>
                                      </span>
                                    )
                                  ))}

                                  {/* Botão (+) Tracejado para Adicionar Tag Rápida com Popover Inline */}
                                  <div style={{ position: 'relative', display: 'inline-flex', zIndex: addTagLead?.id === lead.id ? 1000 : 'auto' }}>
                                    <button
                                      type="button"
                                      data-tag-trigger
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        setAddTagLead(addTagLead?.id === lead.id ? null : lead);
                                        setShowCardCustomTagInput(false);
                                        setNewCardTagInput('');
                                      }}
                                      title="Adicionar tag ao lead"
                                      style={{
                                        display: 'inline-flex',
                                        alignItems: 'center',
                                        justifyContent: 'center',
                                        width: '18px',
                                        height: '18px',
                                        borderRadius: '50%',
                                        border: `1px dashed ${addTagLead?.id === lead.id ? 'var(--adm-accent, #6366F1)' : 'var(--adm-border, #94A3B8)'}`,
                                        background: addTagLead?.id === lead.id ? 'rgba(99, 102, 241, 0.12)' : 'transparent',
                                        color: addTagLead?.id === lead.id ? 'var(--adm-accent, #6366F1)' : 'var(--adm-text-muted, #64748B)',
                                        cursor: 'pointer',
                                        transition: 'background-color 0.15s ease, border-color 0.15s ease, color 0.15s ease, box-shadow 0.15s ease, opacity 0.15s ease, transform 0.15s ease',
                                        flexShrink: 0,
                                        padding: 0,
                                      }}
                                      onMouseEnter={(e) => {
                                        e.currentTarget.style.borderColor = 'var(--adm-accent, #6366F1)';
                                        e.currentTarget.style.color = 'var(--adm-accent, #6366F1)';
                                      }}
                                      onMouseLeave={(e) => {
                                        if (addTagLead?.id !== lead.id) {
                                          e.currentTarget.style.borderColor = 'var(--adm-border, #94A3B8)';
                                          e.currentTarget.style.color = 'var(--adm-text-muted, #64748B)';
                                        }
                                      }}
                                    >
                                      <Plus size={12} />
                                    </button>

                                    {addTagLead?.id === lead.id && (
                                      <div
                                        data-tag-popover
                                        onClick={(e) => e.stopPropagation()}
                                        style={{
                                          position: 'absolute',
                                          top: 'calc(100% + 4px)',
                                          left: 0,
                                          zIndex: 9999,
                                          minWidth: '190px',
                                          background: 'var(--adm-bg-card, #FFFFFF)',
                                          border: '1px solid var(--adm-border, #CBD5E1)',
                                          borderRadius: '8px',
                                          boxShadow: '0 10px 25px -5px rgba(0,0,0,0.25)',
                                          padding: '4px',
                                          display: 'flex',
                                          flexDirection: 'column',
                                          gap: '2px',
                                          maxHeight: '240px',
                                          overflowY: 'auto',
                                        }}
                                      >
                                        <div style={{
                                          fontSize: '0.58rem',
                                          fontWeight: 800,
                                          color: 'var(--adm-text-muted, #64748B)',
                                          padding: '4px 8px 2px',
                                          textTransform: 'uppercase',
                                          letterSpacing: '0.4px',
                                        }}>
                                          Tags do Funil
                                        </div>
                                        {(() => {
                                          const funnelTags = currentFunnel?.predefinedTags || [];
                                          const allowCustom = currentFunnel?.allowCollaboratorsCreateTags || (currentFunnel as any)?.duplicateRuleConfig?._allowCollaboratorsCreateTags;

                                          return (
                                            <>
                                              {funnelTags.length === 0 && !allowCustom && (
                                                <div style={{
                                                  padding: '8px 10px',
                                                  fontSize: '0.72rem',
                                                  color: 'var(--adm-text-muted)',
                                                  textAlign: 'center',
                                                  fontWeight: 500,
                                                }}>
                                                  Sem tags cadastradas no funil
                                                </div>
                                              )}
                                              {funnelTags.map((tag) => {
                                                const currentTags = lead.tags || [];
                                                const isTagActive = currentTags.includes(tag);
                                                return (
                                                  <button
                                                    key={tag}
                                                    type="button"
                                                    onClick={() => {
                                                      const updatedTags = isTagActive
                                                        ? currentTags.filter(t => t !== tag)
                                                        : [...currentTags, tag];
                                                      updateLeadData(lead.id, { tags: updatedTags });
                                                      setAddTagLead(null);
                                                    }}
                                                    style={{
                                                      display: 'flex',
                                                      alignItems: 'center',
                                                      justifyContent: 'space-between',
                                                      padding: '6px 8px',
                                                      borderRadius: '5px',
                                                      border: isTagActive ? '1px solid rgba(99, 102, 241, 0.4)' : '1px solid transparent',
                                                      background: isTagActive ? 'rgba(99, 102, 241, 0.12)' : 'transparent',
                                                      color: isTagActive ? 'var(--adm-accent, #6366F1)' : 'var(--adm-text-title)',
                                                      fontSize: '0.72rem',
                                                      fontWeight: isTagActive ? 700 : 500,
                                                      cursor: 'pointer',
                                                      textAlign: 'left',
                                                      width: '100%',
                                                      transition: 'background-color 0.1s ease, border-color 0.1s ease, color 0.1s ease, box-shadow 0.1s ease, opacity 0.1s ease, transform 0.1s ease',
                                                    }}
                                                    onMouseEnter={(e) => {
                                                      if (!isTagActive) e.currentTarget.style.background = 'var(--adm-bg-input)';
                                                    }}
                                                    onMouseLeave={(e) => {
                                                      if (!isTagActive) e.currentTarget.style.background = 'transparent';
                                                    }}
                                                  >
                                                    <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                                                      {tag}
                                                    </span>
                                                    {isTagActive && <Check size={11} color="var(--adm-accent, #6366F1)" />}
                                                  </button>
                                                );
                                              })}

                                              {/* Se criação de tags avulsas estiver habilitada pelo gestor */}
                                              {allowCustom && (
                                                <div style={{ borderTop: '1px solid var(--adm-border, #E2E8F0)', marginTop: '4px', paddingTop: '4px' }}>
                                                  {showCardCustomTagInput ? (
                                                    <div style={{ display: 'flex', gap: '4px', padding: '2px 4px' }}>
                                                      <input
                                                        type="text"
                                                        placeholder="Nova tag..."
                                                        value={newCardTagInput}
                                                        onChange={(e) => setNewCardTagInput(e.target.value)}
                                                        onKeyDown={(e) => {
                                                          if (e.key === 'Enter' && newCardTagInput.trim()) {
                                                            e.preventDefault();
                                                            const tagVal = newCardTagInput.trim();
                                                            const curTags = lead.tags || [];
                                                            if (!curTags.includes(tagVal)) {
                                                              updateLeadData(lead.id, { tags: [...curTags, tagVal] });
                                                            }
                                                            setNewCardTagInput('');
                                                            setShowCardCustomTagInput(false);
                                                            setAddTagLead(null);
                                                          }
                                                        }}
                                                        autoFocus
                                                        style={{
                                                          flex: 1,
                                                          padding: '4px 6px',
                                                          borderRadius: '4px',
                                                          border: '1px solid var(--adm-border, #CBD5E1)',
                                                          background: 'var(--adm-bg-input, #F8FAFC)',
                                                          color: 'var(--adm-text-title, #1E293B)',
                                                          fontSize: '0.70rem',
                                                        }}
                                                      />
                                                      <button
                                                        type="button"
                                                        onClick={() => {
                                                          if (newCardTagInput.trim()) {
                                                            const tagVal = newCardTagInput.trim();
                                                            const curTags = lead.tags || [];
                                                            if (!curTags.includes(tagVal)) {
                                                              updateLeadData(lead.id, { tags: [...curTags, tagVal] });
                                                            }
                                                            setNewCardTagInput('');
                                                            setShowCardCustomTagInput(false);
                                                            setAddTagLead(null);
                                                          }
                                                        }}
                                                        style={{
                                                          padding: '4px 6px',
                                                          background: 'var(--adm-accent, #6366F1)',
                                                          color: 'var(--brand-on, #fff)',
                                                          border: 'none',
                                                          borderRadius: '4px',
                                                          fontSize: '0.68rem',
                                                          fontWeight: 700,
                                                          cursor: 'pointer',
                                                        }}
                                                      >
                                                        OK
                                                      </button>
                                                    </div>
                                                  ) : (
                                                    <button
                                                      type="button"
                                                      onClick={() => setShowCardCustomTagInput(true)}
                                                      style={{
                                                        display: 'flex',
                                                        alignItems: 'center',
                                                        gap: '4px',
                                                        width: '100%',
                                                        padding: '5px 8px',
                                                        fontSize: '0.70rem',
                                                        fontWeight: 600,
                                                        color: 'var(--adm-accent, #6366F1)',
                                                        background: 'transparent',
                                                        border: 'none',
                                                        cursor: 'pointer',
                                                        borderRadius: '4px',
                                                      }}
                                                      onMouseEnter={(e) => { e.currentTarget.style.background = 'rgba(99, 102, 241, 0.08)'; }}
                                                      onMouseLeave={(e) => { e.currentTarget.style.background = 'transparent'; }}
                                                    >
                                                      <Plus size={11} />
                                                      <span>Criar nova tag</span>
                                                    </button>
                                                  )}
                                                </div>
                                              )}
                                            </>
                                          );
                                        })()}
                                      </div>
                                    )}
                                  </div>
                                </ClampRows>
                              );
                            })()}

                            {/* ── 3. Data de criação, última mensagem e rodapé fixo com valor e origem ── */}
                            {(() => {
                              // Pendente = cliente esperando resposta: a bolinha verde com o número de mensagens sem resposta não some ao abrir a conversa
                              const pendingN = getLeadPendingClientCount(lead);
                              const unreadN = Math.max(Number((lead as any).unreadCount || 0), pendingN);
                              const rawPreview = String((lead as any).lastMessageText || '');
                              const preview = rawPreview.replace(/\[(media|failed):[^\]]*\]/g, '').trim() || (rawPreview ? 'Mídia' : '');
                              const lineStyle: React.CSSProperties = { display: 'flex', alignItems: 'center', gap: '7px', minWidth: 0, fontSize: '0.72rem', fontWeight: 500, color: 'var(--adm-text-muted, #64748B)' };
                              const unreadBadge = unreadN > 0 && (
                                <button
                                  type="button"
                                  title={`${unreadN} mensagem(ns) sem resposta`}
                                  onClick={(e) => { e.stopPropagation(); handleOpenLeadWorkspace(lead, 'whatsapp'); }}
                                  style={{ minWidth: '18px', height: '18px', padding: '0 5px', borderRadius: '9999px', border: 'none', cursor: 'pointer', background: '#10B981', color: '#fff', fontSize: '0.62rem', fontWeight: 800, display: 'inline-flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0, ...(compactCards ? { order: 1 } : {}) }}
                                >
                                  {unreadN > 99 ? '99+' : unreadN}
                                </button>
                              );
                              return (
                                <>
                                  {!compactCards && lead.createdAt && (
                                    <div style={lineStyle} title="Data de criação">
                                      <Clock size={12} style={{ flexShrink: 0 }} />
                                      Criado em {new Date(lead.createdAt).toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit', year: '2-digit' })}
                                    </div>
                                  )}
                                  {!compactCards && (preview || unreadN > 0) && (
                                    <div style={lineStyle}>
                                      <MessageCircle size={12} color={pendingN > 0 ? '#DC2626' : undefined} fill={pendingN > 0 ? 'rgba(220,38,38,0.18)' : 'none'} style={{ flexShrink: 0 }} />
                                      <span style={{ flex: 1, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', color: pendingN > 0 ? 'var(--adm-text-title)' : undefined, fontWeight: pendingN > 0 ? 700 : undefined }}>{preview || 'Mensagem nova'}</span>
                                      {unreadBadge}
                                    </div>
                                  )}
                                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px', margin: '2px -14px -12px', padding: '9px 14px', borderTop: '1px solid var(--adm-border)', background: 'var(--adm-bg-input, #F8FAFC)', borderRadius: '0 0 11px 11px' }}>
                                {compactCards && unreadBadge}
                                {(() => {
                                  const downPayment = lead.downPayment || 0;
                                  const installments = lead.installments || 0;
                                  const installmentVal = lead.installmentValue || (installments > 0 && lead.dealValue ? Math.max(0, (lead.dealValue - downPayment) / installments) : 0);
                                  const potentialValue = (lead.dealValue && lead.dealValue > 0)
                                    ? lead.dealValue
                                    : (downPayment > 0 || installments > 0)
                                      ? (downPayment + (installments * installmentVal))
                                      : (lead.estimatedBudget && lead.estimatedBudget > 0 ? lead.estimatedBudget : null);
  
                                  if (!potentialValue && downPayment === 0 && installments === 0) return <span style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', fontSize: '0.95rem', fontWeight: 800, color: 'var(--adm-text-muted)' }}><Banknote size={15} />R$ 0</span>;
  
                                  const formattedTotal = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL', maximumFractionDigits: 0 }).format(potentialValue || 0);
                                  const isValuePopoverOpen = activeValueLeadId === lead.id;
                                  const remainingBalance = (potentialValue || 0) - downPayment;
  
                                  return (
                                    <div
                                      data-value-trigger
                                      style={{ position: 'relative', display: 'flex', alignItems: 'center', gap: '4px', flexShrink: 0, cursor: 'pointer' }}
                                      onMouseEnter={() => setActiveValueLeadId(lead.id)}
                                      onMouseLeave={() => setActiveValueLeadId(null)}
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        setActiveValueLeadId(isValuePopoverOpen ? null : lead.id);
                                      }}
                                    >
                                      <Banknote size={15} color="#047857" />
                                      <span style={{ fontSize: '0.95rem', fontWeight: 800, color: 'var(--adm-text-title)', whiteSpace: 'nowrap' }}>
                                        {formattedTotal}
                                      </span>
                                      {(() => { const cs = getClosingStatus(lead as any); const m = cs ? CLOSING_STATUS_META[cs] : null; return m ? <span style={{ fontSize: '0.62rem', fontWeight: 800, padding: '1px 6px', borderRadius: 999, color: m.color, background: m.bg, whiteSpace: 'nowrap' }}>{m.label}</span> : null; })()}
                                      {/* Popover Financeiro Glassmorphism */}
                                      {isValuePopoverOpen && (
                                        <div
                                          data-value-popover
                                          onClick={(e) => e.stopPropagation()}
                                          style={{
                                            position: 'absolute',
                                            bottom: 'calc(100% + 6px)',
                                            left: 0,
                                            zIndex: 99999,
                                            minWidth: '220px',
                                            background: 'var(--adm-bg-card, #FFFFFF)',
                                            border: '1px solid var(--adm-border, #CBD5E1)',
                                            borderRadius: '10px',
                                            boxShadow: '0 12px 28px -4px rgba(0,0,0,0.22), 0 4px 8px -2px rgba(0,0,0,0.1)',
                                            padding: '10px 12px',
                                            display: 'flex',
                                            flexDirection: 'column',
                                            gap: '6px',
                                            pointerEvents: 'auto',
                                          }}
                                        >
                                          <div style={{
                                            display: 'flex',
                                            alignItems: 'center',
                                            justifyContent: 'space-between',
                                            borderBottom: '1px solid var(--adm-border, #E2E8F0)',
                                            paddingBottom: '6px',
                                          }}>
                                            <span style={{
                                              fontSize: '0.68rem',
                                              fontWeight: 800,
                                              color: 'var(--adm-text-muted, #64748B)',
                                              textTransform: 'uppercase',
                                              letterSpacing: '0.4px',
                                            }}>
                                              Resumo Financeiro
                                            </span>
                                            <span style={{
                                              fontSize: '0.65rem',
                                              fontWeight: 700,
                                              padding: '1px 6px',
                                              borderRadius: '4px',
                                              background: 'rgba(16, 185, 129, 0.12)',
                                              color: '#10B981',
                                            }}>
                                              {(lead.stage as string) === 'deal_closed' || (lead.stage as string) === 'contract_signed' ? 'Fechado' : 'Em Negociação'}
                                            </span>
                                          </div>
  
                                          <div style={{ display: 'flex', flexDirection: 'column', gap: '4px', fontSize: '0.72rem' }}>
                                            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                                              <span style={{ color: 'var(--adm-text-muted, #64748B)', fontWeight: 500 }}>Valor Total:</span>
                                              <span style={{ fontWeight: 800, color: '#047857' }}>{formattedTotal}</span>
                                            </div>
  
                                            {downPayment > 0 && (
                                              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                                                <span style={{ color: 'var(--adm-text-muted, #64748B)', fontWeight: 500 }}>Entrada:</span>
                                                <span style={{ fontWeight: 700, color: 'var(--adm-text-title, #1E293B)' }}>
                                                  {new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL', maximumFractionDigits: 0 }).format(downPayment)}
                                                </span>
                                              </div>
                                            )}
  
                                            {installments > 0 && (
                                              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                                                <span style={{ color: 'var(--adm-text-muted, #64748B)', fontWeight: 500 }}>Parcelamento:</span>
                                                <span style={{ fontWeight: 700, color: 'var(--adm-text-title, #1E293B)' }}>
                                                  {installments}x {installmentVal > 0 ? `de ${new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL', maximumFractionDigits: 0 }).format(installmentVal)}` : ''}
                                                </span>
                                              </div>
                                            )}
  
                                            {downPayment > 0 && remainingBalance > 0 && (
                                              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                                                <span style={{ color: 'var(--adm-text-muted, #64748B)', fontWeight: 500 }}>Saldo Restante:</span>
                                                <span style={{ fontWeight: 700, color: 'var(--adm-text-title, #1E293B)' }}>
                                                  {new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL', maximumFractionDigits: 0 }).format(remainingBalance)}
                                                </span>
                                              </div>
                                            )}
  
                                            {lead.eventDate && (
                                              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', borderTop: '1px dashed var(--adm-border, #E2E8F0)', paddingTop: '4px', marginTop: '2px' }}>
                                                <span style={{ color: 'var(--adm-text-muted, #64748B)', fontWeight: 500 }}>Data do Evento:</span>
                                                <span style={{ fontWeight: 700, color: 'var(--adm-accent, #6366F1)' }}>
                                                  {new Date(lead.eventDate + 'T12:00:00').toLocaleDateString('pt-BR')}
                                                </span>
                                              </div>
                                            )}
                                          </div>
                                        </div>
                                      )}
                                    </div>
                                  );
                                })()}
                                    <span title={leadOrigin(lead, sources).detail || undefined} style={{ fontSize: '0.7rem', color: 'var(--adm-text-muted, #64748B)', minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                                      Origem: {leadOrigin(lead, sources).label}
                                    </span>
                                  </div>
                                </>
                              );
                            })()}

                            {lead.formStatus === 'filling' && <FormFillingLine lead={lead} />}
                          </div>
                        );
                      })}</WhenVisible>
                    )}
                    {columnLeads.length + notLoaded > (colVisible[col.id] ?? KANBAN_COLUMN_INITIAL) && (
                      <KanbanColumnMore
                        remaining={columnLeads.length + notLoaded - (colVisible[col.id] ?? KANBAN_COLUMN_INITIAL)}
                        onMore={() => {
                          if (notLoaded > 0 && columnLeads.length <= (colVisible[col.id] ?? KANBAN_COLUMN_INITIAL) + KANBAN_COLUMN_STEP) fetchCold(false);
                          showMoreInColumn(col.id);
                        }}
                      />
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}

        {/* Celular: mover de etapa e ações do lead */}
        {isMobile && (
          <MobileSheet open={Boolean(mobileMoveLead)} onClose={() => setMobileMoveLead(null)} title={mobileMoveLead?.name || mobileMoveLead?.code}>
            {mobileMoveLead && (
              <div style={{ padding: '4px 8px 12px' }}>
                <div style={{ fontSize: '0.76rem', fontWeight: 700, color: 'var(--adm-text-muted)', padding: '4px 8px' }}>Mover para a etapa</div>
                {columns.filter(col => !(col.id === 'new_lead' || col.id === 'onboarding')).map(col => {
                  const current = getLeadMatchedColumnId(mobileMoveLead, columns) === col.id;
                  return (
                    <button key={col.id} type="button" className="f5-tap" onClick={() => {
                      const leadId = mobileMoveLead.id;
                      setMobileMoveLead(null);
                      // mesmas regras do arrastar no computador (venda, perda, permissões)
                      if (!current) handleDrop({ preventDefault: () => {}, dataTransfer: { getData: () => leadId } } as unknown as React.DragEvent, col.id);
                    }} style={{ width: '100%', display: 'flex', alignItems: 'center', gap: '12px', minHeight: '48px', padding: '0 10px', border: 'none', borderRadius: '10px', background: current ? 'var(--adm-accent-bg)' : 'transparent', color: 'var(--adm-text-title)', fontSize: '0.98rem', fontWeight: current ? 700 : 500, textAlign: 'left' }}>
                      <span style={{ width: '10px', height: '10px', borderRadius: '50%', background: col.headerColor, flexShrink: 0 }} />
                      <span style={{ flex: 1 }}>{col.title}</span>
                      {current && <Check size={18} />}
                    </button>
                  );
                })}
                <div style={{ height: '1px', background: 'var(--adm-border)', margin: '8px 4px' }} />
                {leadMenuItems(mobileMoveLead).filter(item => !item.hidden && item.id !== 'select').map(item => (
                  <button key={item.id} type="button" className="f5-tap" onClick={() => { setMobileMoveLead(null); item.onSelect(); }} style={{ width: '100%', display: 'flex', alignItems: 'center', gap: '12px', minHeight: '48px', padding: '0 10px', border: 'none', borderRadius: '10px', background: 'transparent', color: item.danger ? '#EF4444' : 'var(--adm-text-title)', fontSize: '0.98rem', fontWeight: 500, textAlign: 'left' }}>
                    {item.icon}
                    <span>{item.label}</span>
                  </button>
                ))}
              </div>
            )}
          </MobileSheet>
        )}

        {/* Menu do botão direito no card do lead */}
        {leadCtxMenu && (() => {
          const target = (boardLeads as any[]).find(l => l.id === leadCtxMenu.leadId);
          if (!target) return null;
          const list = leadMenuItems(target).filter(i => !i.hidden);
          const left = Math.min(leadCtxMenu.x, window.innerWidth - 230);
          const top = Math.min(leadCtxMenu.y, window.innerHeight - (list.length * 44 + 16));
          return createPortal(
            <div role="menu" onClick={e => e.stopPropagation()} onContextMenu={e => e.preventDefault()}
              style={{ position: 'fixed', left, top, zIndex: 10000, minWidth: 210, padding: 6, borderRadius: 12, background: 'var(--adm-bg-card, #fff)', border: '1px solid var(--adm-border, #E2E8F0)', boxShadow: '0 12px 32px rgba(0,0,0,0.18)' }}>
              {list.map((item, i) => (
                <React.Fragment key={item.id}>
                  {item.separatorBefore && i > 0 && <div style={{ height: 1, margin: '5px 4px', background: 'var(--adm-border)' }} />}
                  <div role="menuitem" onClick={() => { setLeadCtxMenu(null); item.onSelect(); }}
                    onMouseEnter={e => { e.currentTarget.style.background = item.danger ? 'rgba(239,68,68,0.1)' : 'var(--adm-accent-bg, rgba(var(--brand-rgb, 20, 169, 215),0.14))'; }}
                    onMouseLeave={e => { e.currentTarget.style.background = 'transparent'; }}
                    style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '8px 10px', borderRadius: 8, fontSize: '0.8rem', fontWeight: 600, cursor: 'pointer', color: item.danger ? '#EF4444' : 'var(--adm-text-title)' }}>
                    {item.icon && <span style={item.iconColor ? { display: 'inline-flex', alignItems: 'center', justifyContent: 'center', width: 26, height: 26, borderRadius: 7, color: item.iconColor, background: `${item.iconColor}1A` } : { display: 'inline-flex' }}>{item.icon}</span>}
                    <span>{item.label}</span>
                  </div>
                </React.Fragment>
              ))}
            </div>,
            document.body,
          );
        })()}

        {/* LIST / TABLE VIEW (100% da área útil, sem bordas boleadas) */}
        {viewMode === 'list' && (
          <LeadsTable
            leads={filteredLeads}
            stages={columns}
            isPostSale={isPostSaleView}
            selectable={isMultiSelectMode}
            selectedIds={selectedLeadIds}
            onSelectionChange={setSelectedLeadIds}
            onOpen={lead => handleOpenLeadWorkspace(lead)}
            getWait={lead => {
              const ms = getLeadPendingWaitingTime(lead, collabIdSet);
              const sla = getLeadWaitTimeSla(ms, systemSlaConfig);
              return { ms, label: sla.formattedTime, color: sla.color, bg: sla.bg };
            }}
            renderOrigin={renderLeadOriginBadge}
            summary={funnelSummary}
          />
        )}
      </>
    )}

    {/* Modal de Confirmação para Reabertura de Negociação de Lead Ganho */}
    {reopeningLeadConfirm && (
      <div style={{
        position: 'fixed',
        top: 0,
        left: 0,
        right: 0,
        bottom: 0,
        backgroundColor: 'rgba(0, 0, 0, 0.7)',
        backdropFilter: 'blur(4px)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        zIndex: 9999,
        padding: '20px',
      }}>
        <div style={{
          backgroundColor: 'var(--adm-bg-card, #1E293B)',
          border: '1px solid rgba(234, 179, 8, 0.4)',
          borderRadius: '16px',
          width: '100%',
          maxWidth: '480px',
          padding: '24px',
          boxShadow: '0 20px 40px rgba(0,0,0,0.5)',
          display: 'flex',
          flexDirection: 'column',
          gap: '16px',
        }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
            <div style={{
              width: '44px',
              height: '44px',
              borderRadius: '12px',
              backgroundColor: 'rgba(234, 179, 8, 0.15)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              color: '#EAB308',
              flexShrink: 0,
            }}>
              <AlertTriangle size={24} />
            </div>
            <div>
              <h3 style={{ margin: 0, fontSize: '1.05rem', fontWeight: 800, color: 'var(--adm-text-title, #FFFFFF)' }}>
                Reabrir Negociação?
              </h3>
              <p style={{ margin: '3px 0 0', fontSize: '0.78rem', color: 'var(--adm-text-muted, #94A3B8)' }}>
                Lead: <strong>{reopeningLeadConfirm.lead.name}</strong>
              </p>
            </div>
          </div>

          <div style={{
            backgroundColor: 'rgba(234, 179, 8, 0.08)',
            border: '1px solid rgba(234, 179, 8, 0.25)',
            borderRadius: '10px',
            padding: '12px 14px',
            fontSize: '0.82rem',
            color: 'var(--adm-text-title, #FFFFFF)',
            lineHeight: 1.5,
          }}>
            Este lead já teve a <strong>venda fechada</strong> e é considerado um cliente ativo no sistema. Mover este lead para uma etapa anterior reabrirá a negociação no funil comercial.
          </div>

          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'flex-end', gap: '10px', marginTop: '8px' }}>
            <button
              type="button"
              onClick={() => setReopeningLeadConfirm(null)}
              style={{
                padding: '9px 16px',
                borderRadius: '10px',
                border: '1px solid var(--adm-border, rgba(255,255,255,0.15))',
                backgroundColor: 'transparent',
                color: 'var(--adm-text-muted, #94A3B8)',
                fontSize: '0.82rem',
                fontWeight: 600,
                cursor: 'pointer',
              }}
            >
              Cancelar
            </button>
            <button
              type="button"
              onClick={handleConfirmReopenNegotiation}
              style={{
                padding: '9px 18px',
                borderRadius: '10px',
                border: 'none',
                backgroundColor: '#EAB308',
                color: '#000000',
                fontSize: '0.82rem',
                fontWeight: 800,
                cursor: 'pointer',
                boxShadow: '0 4px 12px rgba(234, 179, 8, 0.3)',
              }}
            >
              Sim, Reabrir Negociação
            </button>
          </div>
        </div>
      </div>
    )}

    {/* Close Deal Modal */}
    <CloseDealValueModal
      isOpen={isCloseDealModalOpen}
      onClose={() => {
        setIsCloseDealModalOpen(false);
        setDealModalLead(null);
        setDealModalTargetStage(null);
      }}
      lead={dealModalLead}
      targetStageId={dealModalTargetStage || undefined}
      onConfirmSale={handleConfirmSale}
    />


    {/* Modal Ficha do Lead com Destaque de Campos Faltantes (Escopo Exclusivo deste Lead) */}
    <AdminLeadDetailModal
      isOpen={Boolean(detailModalLead)}
      onClose={() => {
        setDetailModalLead(null);
        setDetailModalHighlightMissing(false);
      }}
      lead={detailModalLead}
      highlightMissingFields={detailModalHighlightMissing}
      boardFunnelId={selectedFunnelId}
    />

    {/* Modal de Agendamento Automático (Gatilho da Etapa / Arrastar para Visita/Degustação) */}
    {autoScheduleLead && (
      <AdminScheduleCommitmentModal
        lead={autoScheduleLead.lead}
        initialType={autoScheduleLead.type}
        onClose={() => setAutoScheduleLead(null)}
        onScheduled={() => setAutoScheduleLead(null)}
      />
    )}

    {/* Modal de Aviso: Agenda sem horários / Não configurada */}
    {unavailableModal?.isOpen && (
      <AdminAgendaUnavailableModal
        isOpen={unavailableModal.isOpen}
        type={unavailableModal.type}
        venueId={unavailableModal.venueId}
        venueName={unavailableModal.venueName}
        onClose={() => setUnavailableModal(null)}
        onOpenPlanning={(vId, typ) => {
          setUnavailableModal(null);
          setPlanningModal({ isOpen: true, venueId: vId || unavailableModal.venueId, type: typ });
        }}
      />
    )}

    {/* Modal de Planejamento de Agenda aberto direto do pop-up */}
    {planningModal?.isOpen && (
      <AdminAgendaAvailabilityModal
        venueId={planningModal.venueId}
        initialType={planningModal.type}
        onClose={() => setPlanningModal(null)}
      />
    )}

    {/* New Lead Modal */}
    <AdminNewLeadModal
      isOpen={isNewLeadModalOpen}
      onClose={() => setIsNewLeadModalOpen(false)}
      defaultFunnelId={(currentFunnel?.id || selectedFunnelId) ?? undefined}
      defaultVenueId={(currentFunnel?.venueId || activeVenueId) ?? undefined}
      currentFunnelName={currentFunnel?.name}
      initialMode={newLeadInitialMode}
      onLeadCreated={(newLeadId) => {
        setActiveLeadIdForWorkspace(newLeadId);
        setInitialWorkspaceTab('whatsapp');
        setViewMode('workspace');
        setIsNewLeadModalOpen(false);
      }}
    />

    {/* Modais de Ações Rápidas do Lead Card */}
    <AdminMoveFunnelModal
      isOpen={Boolean(moveFunnelLead)}
      onClose={() => setMoveFunnelLead(null)}
      lead={moveFunnelLead}
      funnels={funnels}
      onMove={async (leadId, targetFunnelId, targetStageId) => {
        return await reassignLeadFunnel(leadId, targetFunnelId, targetStageId);
      }}
    />

    <AdminQuickTaskModal
      isOpen={Boolean(quickTaskLead)}
      onClose={() => setQuickTaskLead(null)}
      lead={quickTaskLead}
      onAddTask={(leadId, task) => {
        const defaultCollab = collaborators[0];
        addLeadTask(leadId, {
          description: task.title,
          dueDate: task.dueDate || new Date().toISOString().split('T')[0],
          priority: task.priority || 'medium',
          assignedToId: defaultCollab?.id || currentUser?.id || 'admin',
          assignedToName: defaultCollab?.name || currentUser?.name || 'Administrador',
          assignedToAvatarUrl: defaultCollab?.avatarUrl,
          createdByName: currentUser?.name || 'Administrador',
        });
      }}
    />

    {/* ── BARRA FLUTUANTE DE AÇÕES EM MASSA (SELEÇÃO MÚLTIPLA NO FUNIL) ── */}
{isMultiSelectMode && viewMode !== 'workspace' && (
      <BulkActionBar
        selected={selectedLeadIds.length}
        total={filteredLeads.length}
        onToggleAll={() => setSelectedLeadIds(selectedLeadIds.length === filteredLeads.length ? [] : filteredLeads.map(l => l.id))}
        onClose={() => { setSelectedLeadIds([]); setIsMultiSelectMode(false); }}
        actions={[
          { id: 'stage', label: 'Mover etapa', icon: <GitBranch size={14} />, onClick: () => setBulkStageModalOpen(true) },
          { id: 'funnel', label: 'Mudar funil', icon: <ArrowRightLeft size={14} />, onClick: () => setBulkFunnelModalOpen(true) },
          { id: 'assign', label: 'Responsável', icon: <Users size={14} />, onClick: () => setBulkAssigneeModalOpen(true) },
          { id: 'link', label: 'Vincular 2 leads', icon: <Link2 size={14} />, hidden: selectedLeadIds.length !== 2 || isPostSaleView, onClick: () => setLinkLeadsOpen(true) },
          {
            id: 'client', label: 'Para cliente', icon: <ShieldCheck size={14} />,
            hidden: !(isUserDirector(currentUser) || currentUser?.role === 'admin' || (currentUser as any)?.accessPostSale || (currentUser as any)?.access_post_sale),
            onClick: () => {
              const first = funnels.filter(f => f.isPostSale || f.category === 'Pós-Venda')[0];
              setTargetPostSaleFunnelId(first?.id || '');
              setTargetPostSaleStageId(first?.stages?.[0]?.id || 'onboarding');
              setIsMoveToClientModalOpen(true);
            },
          },
          { id: 'delete', label: 'Excluir', icon: <Trash2 size={14} />, danger: true, onClick: handleBulkDelete },
        ]}
        extra={compact => <AgentBulkActions leadIds={selectedLeadIds} funnelId={currentFunnel?.id} buttonStyle={{ ...controlStyle(), background: 'var(--adm-bg-card)' }} compact={compact} />}
      />
    )}

    <AdminLinkLeadsModal
      isOpen={linkLeadsOpen}
      onClose={() => setLinkLeadsOpen(false)}
      leads={selectedLeadIds.length === 2 && selectedLeadIds.every(id => leads.some(l => l.id === id)) ? [leads.find(l => l.id === selectedLeadIds[0])!, leads.find(l => l.id === selectedLeadIds[1])!] : null}
      onLinked={() => { setSelectedLeadIds([]); setIsMultiSelectMode(false); }}
    />

    {/* Modais de Ações em Massa */}
    <AdminBulkMoveFunnelModal
      isOpen={bulkFunnelModalOpen}
      onClose={() => setBulkFunnelModalOpen(false)}
      count={selectedLeadIds.length}
      funnels={funnelsList}
      currentFunnelId={currentFunnel?.id || undefined}
      onConfirm={handleBulkMoveFunnel}
    />

    <AdminBulkMoveStageModal
      isOpen={bulkStageModalOpen}
      onClose={() => setBulkStageModalOpen(false)}
      count={selectedLeadIds.length}
      stages={columns}
      onConfirm={handleBulkMoveStage}
    />

    <AdminBulkAssignModal
      isOpen={bulkAssigneeModalOpen}
      onClose={() => setBulkAssigneeModalOpen(false)}
      count={selectedLeadIds.length}
      // só quem atende todas as unidades dos leads selecionados
      collaborators={Array.from(new Set(leads.filter(l => selectedLeadIds.includes(l.id)).map(l => l.venueId))).reduce((acc, v) => collaboratorsOfVenues(acc, v), collaborators)}
      onConfirm={handleBulkAssignCollab}
    />

    {/* Modal Mover Leads Selecionados para Cliente (Pós-Venda) */}
    {isMoveToClientModalOpen && (
      <div style={{
        position: 'fixed',
        inset: 0,
        background: 'rgba(0,0,0,0.65)',
        backdropFilter: 'blur(4px)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        zIndex: 99999,
        padding: '16px',
      }}>
        <div style={{
          background: 'var(--adm-bg-card, #1E1A29)',
          border: '1px solid var(--adm-border)',
          borderRadius: '12px',
          boxShadow: '0 16px 40px rgba(0,0,0,0.5)',
          width: '100%',
          maxWidth: '440px',
          overflow: 'hidden',
        }}>
          <div style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            padding: '14px 16px',
            borderBottom: '1px solid var(--adm-border)',
          }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
              <ArrowRightLeft size={16} color="#06B6D4" />
              <span style={{ fontSize: '0.9rem', fontWeight: 800, color: 'var(--adm-text-title)' }}>
                Mover {selectedLeadIds.length} Lead(s) para Cliente
              </span>
            </div>
            <button
              type="button"
              onClick={() => setIsMoveToClientModalOpen(false)}
              style={{ background: 'transparent', border: 'none', color: 'var(--adm-text-muted)', cursor: 'pointer' }}
            >
              <X size={16} />
            </button>
          </div>

          <div style={{ padding: '16px', display: 'flex', flexDirection: 'column', gap: '14px' }}>
            <p style={{ fontSize: '0.78rem', color: 'var(--adm-text-body)', margin: 0, lineHeight: 1.45 }}>
              Os contatos selecionados serão transferidos para a base de <strong>Clientes (Pós-Venda)</strong> com novo código oficial <strong>CLI-XXXXXX</strong>. Todo o histórico de WhatsApp, anotações e documentos serão preservados integralmente.
            </p>

            <div>
              <label style={{ display: 'block', fontSize: '0.72rem', fontWeight: 700, color: 'var(--adm-text-muted)', marginBottom: '5px' }}>
                Funil de Pós-Venda de Destino
              </label>
              <Select
                value={targetPostSaleFunnelId}
                onChange={(e) => {
                  const fId = e.target.value;
                  setTargetPostSaleFunnelId(fId);
                  const selF = funnels.find(f => f.id === fId);
                  setTargetPostSaleStageId(selF?.stages?.[0]?.id || 'onboarding');
                }}
                className="adm-input"
                style={{ width: '100%', padding: '8px 10px', borderRadius: '8px', fontSize: '0.82rem' }}
              >
                {funnels.filter(f => f.isPostSale || f.category === 'Pós-Venda').map(f => (
                  <option key={f.id} value={f.id}>{f.name}</option>
                ))}
              </Select>
            </div>

            <div>
              <label style={{ display: 'block', fontSize: '0.72rem', fontWeight: 700, color: 'var(--adm-text-muted)', marginBottom: '5px' }}>
                Etapa Inicial no Pós-Venda
              </label>
              <Select
                value={targetPostSaleStageId}
                onChange={(e) => setTargetPostSaleStageId(e.target.value)}
                className="adm-input"
                style={{ width: '100%', padding: '8px 10px', borderRadius: '8px', fontSize: '0.82rem' }}
              >
                {(funnels.find(f => f.id === targetPostSaleFunnelId)?.stages || []).map(st => (
                  <option key={st.id} value={st.id}>{st.name}</option>
                ))}
              </Select>
            </div>

            {/* Opção de Transferência de Mensagens e Histórico */}
            <div style={{
              background: 'rgba(6, 182, 212, 0.08)',
              border: '1px solid rgba(6, 182, 212, 0.25)',
              borderRadius: '8px',
              padding: '10px 12px',
              display: 'flex',
              flexDirection: 'column',
              gap: '6px',
            }}>
              <label style={{
                display: 'flex',
                alignItems: 'center',
                gap: '8px',
                cursor: 'pointer',
                fontSize: '0.78rem',
                fontWeight: 700,
                color: 'var(--adm-text-title, #FFFFFF)',
              }}>
                <input
                  type="checkbox"
                  checked={transferHistoryAndMessages}
                  onChange={(e) => setTransferHistoryAndMessages(e.target.checked)}
                  style={{ accentColor: '#06B6D4', width: '15px', height: '15px', cursor: 'pointer' }}
                />
                <span>Transferir mensagens do WhatsApp e histórico comercial</span>
              </label>
              <p style={{ margin: 0, fontSize: '0.68rem', color: 'var(--adm-text-muted, #9E988D)', lineHeight: '1.4' }}>
                {transferHistoryAndMessages
                  ? 'As conversas anteriores e o histórico do lead serão vinculados ao novo código do cliente no pós-venda.'
                  : 'Padrão recomendado: O cliente inicia o pós-venda com histórico limpo e a Passagem de Bastão oficial como primeira mensagem no WhatsApp.'}
              </p>
            </div>

            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px', marginTop: '6px' }}>
              <button
                type="button"
                onClick={() => setIsMoveToClientModalOpen(false)}
                style={{
                  padding: '8px 14px',
                  borderRadius: '8px',
                  border: '1px solid var(--adm-border)',
                  background: 'transparent',
                  color: 'var(--adm-text-muted)',
                  fontSize: '0.78rem',
                  fontWeight: 600,
                  cursor: 'pointer',
                }}
              >
                Cancelar
              </button>
              <button
                type="button"
                disabled={!targetPostSaleFunnelId || Boolean(bulkTransferProgress)}
                onClick={handleBulkMoveToClient}
                style={{
                  padding: '8px 16px',
                  borderRadius: '8px',
                  border: 'none',
                  background: 'linear-gradient(135deg, #06B6D4, #0891B2)',
                  color: '#ffffff',
                  fontSize: '0.78rem',
                  fontWeight: 700,
                  cursor: (!targetPostSaleFunnelId || Boolean(bulkTransferProgress)) ? 'not-allowed' : 'pointer',
                  opacity: (!targetPostSaleFunnelId || Boolean(bulkTransferProgress)) ? 0.6 : 1,
                }}
              >
                {bulkTransferProgress ? 'Transferindo...' : 'Confirmar Migração'}
              </button>
            </div>
          </div>
        </div>
      </div>
    )}

    {/* Banner Flutuante de Migração em Segundo Plano */}
    {bulkTransferProgress && (
      <div
        style={{
          position: 'fixed',
          bottom: '24px',
          right: '24px',
          zIndex: 9999,
          background: 'var(--adm-bg-surface, #1E293B)',
          border: '1.5px solid #06B6D4',
          borderRadius: '12px',
          padding: '14px 18px',
          boxShadow: '0 10px 30px rgba(0, 0, 0, 0.4)',
          display: 'flex',
          alignItems: 'center',
          gap: '12px',
          minWidth: '280px',
          maxWidth: '360px',
        }}
      >
        <div style={{
          width: '32px',
          height: '32px',
          borderRadius: '8px',
          background: 'rgba(6, 182, 212, 0.15)',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          color: '#06B6D4',
          flexShrink: 0,
        }}>
          {bulkTransferProgress.current >= bulkTransferProgress.total ? (
            <CheckCircle2 size={18} />
          ) : (
            <RefreshCw size={18} className="animate-spin" />
          )}
        </div>
        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={{ fontSize: '0.76rem', fontWeight: 700, color: 'var(--adm-text-title, #FFFFFF)' }}>
            {bulkTransferProgress.current >= bulkTransferProgress.total
              ? 'Migração Concluída!'
              : 'Migrando para o Pós-Venda...'}
          </div>
          <div style={{ fontSize: '0.68rem', color: 'var(--adm-text-muted, #9E988D)', marginTop: '2px' }}>
            {bulkTransferProgress.current} de {bulkTransferProgress.total} leads transferidos
          </div>
          <div style={{
            width: '100%',
            height: '4px',
            borderRadius: '999px',
            background: 'rgba(255, 255, 255, 0.1)',
            overflow: 'hidden',
            marginTop: '6px',
          }}>
            <div style={{
              height: '100%',
              background: '#06B6D4',
              width: `${Math.round((bulkTransferProgress.current / (bulkTransferProgress.total || 1)) * 100)}%`,
              transition: 'width 0.2s ease',
            }} />
          </div>
        </div>
      </div>
    )}

    {/* Modal de Resolução de Lead Duplicado */}
    <AdminDuplicateLeadModal
      isOpen={Boolean(duplicateModalLead)}
      onClose={() => setDuplicateModalLead(null)}
      lead={duplicateModalLead}
    />
  </div>
);
};

