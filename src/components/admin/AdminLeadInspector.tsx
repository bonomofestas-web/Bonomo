import { isPromotedPartner, PARTNER_REMOVAL_WARNING } from '../../utils/senderResolver';
import { LeadHandoffs } from './LeadHandoffs';
import { ContactSheetActions, usePartnerRoles } from './ContactSheetActions';
import { canAccessPartners } from '../../utils/accessPermissions';
import { LeadSummaryTab } from './LeadSummaryTab';
import { useIsMobile } from '../../hooks/useIsMobile';
import { bySegment, isServices, isReferralsOn } from '../../utils/segment';
import { LeadJourneyTimeline } from './LeadJourneyTimeline';
import { isRealReferralLead, leadPersonName, scheduledByNameOf } from '../../utils/leadUtils';
import { DateField, Select, Checkbox, DropdownMenu, FieldHelp, MoneyField, LinkField, LongTextField } from '../ui';
import { SheetTabs, sheetTabsConfig, firstSheetTab } from './sheet/SheetTabs';
import { sectionTitleStyle, cardStyle, cardRowStyle, fieldGroupStyle, fieldGroupFirstStyle, cardLabelStyle, cardValueStyle, seamlessInputStyle } from './sheet/sheetStyles';
import { AgentResponsibleField, isAgentLead } from './aiAgents/AgentStatus';
import { useAgentSnapshot } from './aiAgents/agentStore';
import { FollowUpOptOutRow } from './followups/FollowUpOptOutRow';
import { themeForType } from '../../utils/appointmentTheme';
import { getCommitment, typeKeyOfCategory, isPresenceTooEarly } from '../../utils/commitmentAccess';
import { usePresenceContext } from '../../hooks/usePresence';
import React, { useState, useMemo, useCallback, useEffect } from 'react';
import { LeadTaskPanel, useTaskPanel } from './LeadTaskPanel';
import { CheckSquare, Pencil,
  ChevronDown, Trash2, Check, Archive,
  ChevronLeft, ChevronRight, Plus,
  Shield, PartyPopper, Users,
  CheckCircle2, Clock, X, Sparkles,
  Globe, ExternalLink, FileText, Copy, Tag,
  Building2, Eye, MessageSquare,
  User, UserCheck, Calendar as CalendarIcon, Utensils,
  Lock, Unlock, AlertTriangle, Send,
  ArrowRightLeft, GitBranch, UserX, Repeat,
  Route, MoreVertical, Truck
} from 'lucide-react';
import { LeadProposalsSection } from './contracts/LeadProposalsSection';
import { AdminConvertToSupplierModal } from './AdminConvertToSupplierModal';
import { WhatsAppBrandIcon } from './WhatsAppBrandIcon';
import { CRM_STAGE_LABELS } from '../../utils/leadUtils';
import { agendaAvailabilityService } from '../../services/agendaAvailabilityService';
import { IcpTargetUserIcon } from './IcpTargetUserIcon';
import { renderFunnelOrStageIcon } from '../../utils/funnelIconLibrary';
import { AdminScheduleCommitmentModal } from './AdminScheduleCommitmentModal';
import { appointmentService } from '../../services/appointmentService';
import { AdminEditCommitmentModal } from './AdminEditCommitmentModal';
import { AdminAgendaUnavailableModal } from './AdminAgendaUnavailableModal';
import { AdminAgendaAvailabilityModal } from './AdminAgendaAvailabilityModal';
import { AdminAppointmentReceiptModal } from './AdminAppointmentReceiptModal';
import type { AppointmentReceiptData } from './AdminAppointmentReceiptModal';
import { CloseDealValueModal } from './CloseDealValueModal';
import { toast } from 'sonner';
import { expandSharedVenueIds } from '../../services/venueSharingService';
import { isDependentRole, linkDependentFromFicha } from '../../utils/familyLinkSync';
import { AdminTransferLeadVenueModal } from './AdminTransferLeadVenueModal';
import { AdminDuplicateLeadModal } from './AdminDuplicateLeadModal';
import { ContractContactSuggestion } from './ContractContactSuggestion';
import { linkedClientIdOf } from '../../utils/contractContactLink';
import { isUserDirector, canChangeLeadVenue, collaboratorsOfVenues, canManageCommercial, canDeleteAppointment } from '../../utils/accessPermissions';
import { withParentOutcomes } from '../../utils/funnelFamily';
import { lastSystemSentSourceId } from '../../utils/senderResolver';
import { ContactExtraPhones } from './ContactExtraPhones';
import { AdminLinkLeadsModal } from './AdminLinkLeadsModal';
import { collectPhoneHolders, findPhoneConflict, duplicatePhoneMessage, samePhone } from '../../utils/phoneDuplicates';
import { getMissingLeadFieldKeys } from '../../utils/leadValidation';
import {
  resolveSheetLayout, sheetFieldLabels, isFieldFilled, LEAD_FIELD_BY_KEY, DEFAULT_EVENT_TYPES, TEXT_COLUMNS,
  isConfiguredField, fieldTypeOf, fichaValueKey, deriveNativeValue, type SheetLayoutField,
} from '../../utils/leadFieldCatalog';
import { inSheetOrder } from '../../utils/clientFieldCatalog';
import { SheetLayoutEditor } from './SheetLayoutEditor';
import { isManagerLike, isCommercialCollaborator } from '../../utils/funnelResponsibility';
import { useAdminState } from '../../context/AdminStateContext';
import { maskPhoneInput, formatPhone, sanitizeBrazilianPhone, phoneView, isPhoneHidden, normalizeWhatsAppNumber } from '../../utils/phoneFormatter';
import { isPhoneMatch, leadsSharingPhone } from '../../services/leadService';
import { contactService } from '../../services/contactService';
import { contractService } from '../../services/contractService';
import { whatsappMediaService } from '../../services/whatsappMediaService';
import { getLeadPendingWaitingTime, getLeadWaitTimeSla } from '../../utils/leadSorting';
import { ICP_SITUATION_CONFIG } from '../../types/admin';
import { generateUuid } from '../../utils/uuid';
import type { CommercialFunnel,
  FunnelCustomField,
  Lead,
  CrmStage,
  LeadContactRole,
  LeadContact,
  LeadActivity,
  LeadEventType,
  LeadTemperature,
  MqlSnapshotQuestion,
  CommercialCommitmentType
} from '../../types/admin';
import { MQL_BAND_STYLE, buildMqlSnapshot, computeMqlScore, mqlBand, mqlLevelFromScore } from '../../utils/mqlScore';
import { MqlScoreBar } from './MqlScoreBar';
import { formatEventType } from '../../utils/roleLabels';
import { CatalogField, catalogValue } from './catalog/CatalogField';

interface AdminLeadInspectorProps {
  lead: Lead;
  onStageChange: (stage: CrmStage) => void;
  onToggleCollapse?: () => void;
  isCollapsed?: boolean;
  readOnly?: boolean;
  isPostSale?: boolean;
  selectedRecipientPhone?: string;
  onSelectRecipientPhone?: (phone: string) => void;
  highlightMissingFields?: boolean;
  onClose?: () => void;
  isModal?: boolean;
  /** Funil do quadro/caixa de entrada de onde a ficha foi aberta (define as etapas mostradas em subfunis) */
  boardFunnelId?: string | null;
}

const maskCpfInput = (value: string): string => {
  const digits = value.replace(/\D/g, '').slice(0, 11);
  if (digits.length <= 3) return digits;
  if (digits.length <= 6) return `${digits.slice(0, 3)}.${digits.slice(3)}`;
  if (digits.length <= 9) return `${digits.slice(0, 3)}.${digits.slice(3, 6)}.${digits.slice(6)}`;
  return `${digits.slice(0, 3)}.${digits.slice(3, 6)}.${digits.slice(6, 9)}-${digits.slice(9, 11)}`;
};

const STAGE_CONFIGS: Record<CrmStage, { label: string; color: string; bg: string; border: string }> = {
  new_lead: { label: 'Novo Lead', color: 'var(--brand-light, #60A5FA)', bg: 'rgba(var(--brand-rgb, 96, 165, 250),0.12)', border: 'var(--brand-light, #60A5FA)' },
  in_analysis: { label: 'Em Análise / Contato', color: '#FBBF24', bg: 'rgba(251,191,36,0.12)', border: '#FBBF24' },
  meeting_scheduled: { label: 'Reunião / Degustação', color: '#A78BFA', bg: 'rgba(167,139,250,0.12)', border: '#A78BFA' },
  contract_signed: { label: 'Ganho', color: '#10B981', bg: 'rgba(16,185,129,0.12)', border: '#10B981' },
  lost: { label: 'Perdido', color: '#EF4444', bg: 'rgba(239,68,68,0.12)', border: '#EF4444' },
};

/** Quem é homenageado na festa; os demais são contatos. */
const HONOREE_ROLES = ['debutante', 'aniversariante', 'noivo', 'noiva'];

const CONTACT_ROLE_LABELS: Record<string, string> = {
  indefinido: 'Indefinido',
  aniversariante: 'Aniversariante',
  debutante: 'Debutante / Aniversariante',
  mae: 'Mãe',
  pai: 'Pai',
  mother: 'Mãe',
  father: 'Pai',
  responsavel: 'Responsável Legal',
  dependent: 'Dependente Familiar',
  decision_maker: 'Responsável / Decisor',
  noivo: 'Noivo',
  noiva: 'Noiva',
  tio: 'Tio(a)',
  outro: 'Outro',
  other: 'Outro',
};


/** Linha compacta da aba Origem: rótulo à esquerda, valor à direita. */
const OriginRow: React.FC<{ label: string; children: React.ReactNode }> = ({ label, children }) => (
  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '10px', padding: '7px 0', borderTop: '1px solid var(--adm-border)' }}>
    <span style={{ fontSize: '0.72rem', color: 'var(--adm-text-muted)', flexShrink: 0 }}>{label}</span>
    <div style={{ fontSize: '0.78rem', fontWeight: 700, color: 'var(--adm-text-title)', textAlign: 'right', minWidth: 0 }}>{children}</div>
  </div>
);

const TRACKING_SUGGESTIONS = ['Origem (utm_source)', 'Mídia (utm_medium)', 'Campanha (utm_campaign)', 'Anúncio', 'Página de entrada', 'ID do clique'];

/** Parte de baixo da aba Origem: a gestão escolhe o que o funil rastreia. */
const TrackingBlock: React.FC<{
  funnel: CommercialFunnel;
  canEdit: boolean;
  onSave: (fields: FunnelCustomField[]) => void;
  renderField: (field: FunnelCustomField) => React.ReactNode;
}> = ({ funnel, canEdit, onSave, renderField }) => {
  const [editing, setEditing] = useState(false);
  const [label, setLabel] = useState('');
  const [type, setType] = useState<FunnelCustomField['type']>('text');
  const all = funnel.customFields || [];
  const fields = all.filter(f => f.section === 'origin');
  const exists = (name: string) => fields.some(f => f.label.trim().toLowerCase() === name.trim().toLowerCase());
  const add = (name: string, fieldType: FunnelCustomField['type']) => {
    const clean = name.trim();
    if (!clean || exists(clean)) return;
    onSave([...all, { id: `trk_${Date.now().toString(36)}`, label: clean, type: fieldType, section: 'origin' }]);
    setLabel('');
  };
  const linkStyle: React.CSSProperties = { background: 'none', border: 'none', padding: 0, cursor: 'pointer', color: 'var(--adm-accent)', fontSize: '0.72rem', fontWeight: 700 };

  return (
    <div style={{ background: 'var(--adm-bg-card)', border: '1px solid var(--adm-border)', borderRadius: '10px', padding: '10px 12px', display: 'flex', flexDirection: 'column', gap: '8px' }}>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px' }}>
        <span style={{ fontSize: '0.74rem', fontWeight: 800, color: 'var(--adm-accent)', textTransform: 'uppercase', letterSpacing: '0.4px' }}>Rastreamento</span>
        {canEdit && <button type="button" style={linkStyle} onClick={() => setEditing(v => !v)}>{editing ? 'Concluir' : 'Personalizar'}</button>}
      </div>

      {fields.length === 0 && !editing && (
        <span style={{ fontSize: '0.74rem', color: 'var(--adm-text-muted)' }}>Nenhum campo de rastreamento neste funil.</span>
      )}

      {fields.map(field => (
        <div key={field.id} style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
          <div style={{ flex: 1, minWidth: 0 }}>{renderField(field)}</div>
          {editing && (
            <button type="button" title="Remover campo" aria-label={`Remover ${field.label}`} style={{ ...linkStyle, color: 'var(--adm-text-muted)', display: 'inline-flex' }}
              onClick={() => onSave(all.filter(f => f.id !== field.id))}>
              <X size={13} />
            </button>
          )}
        </div>
      ))}

      {editing && (
        <>
          <span style={{ fontSize: '0.68rem', color: 'var(--adm-text-muted)' }}>Vale para todos os leads do funil {funnel.name}.</span>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px' }}>
            {TRACKING_SUGGESTIONS.filter(n => !exists(n)).map(n => (
              <button key={n} type="button" onClick={() => add(n, 'text')}
                style={{ ...linkStyle, fontSize: '0.68rem', border: '1px solid var(--adm-border)', borderRadius: '6px', padding: '3px 8px' }}>
                + {n}
              </button>
            ))}
          </div>
          <form onSubmit={(e) => { e.preventDefault(); add(label, type); }} style={{ display: 'flex', gap: '6px' }}>
            <input className="adm-input" value={label} onChange={(e) => setLabel(e.target.value)} placeholder="Nome do campo" style={{ flex: 1, minWidth: 0, height: '32px', fontSize: '0.76rem' }} />
            <Select value={type} onChange={(e) => setType(e.target.value as FunnelCustomField['type'])} className="adm-input" style={{ width: '96px', height: '32px', fontSize: '0.76rem' }}>
              <option value="text">Texto</option>
              <option value="number">Número</option>
              <option value="date">Data</option>
            </Select>
            <button type="submit" disabled={!label.trim()} className="adm-input" style={{ height: '32px', cursor: 'pointer', fontSize: '0.74rem', fontWeight: 700 }}>Adicionar</button>
          </form>
        </>
      )}
    </div>
  );
};

const URGENCY_OPTIONS: { key: string; label: string; color: string }[] = [
  { key: '', label: 'Não Definida', color: 'var(--adm-text-muted)' },
  { key: 'baixa', label: 'Baixa', color: '#10B981' },
  { key: 'media', label: 'Média', color: '#F59E0B' },
  { key: 'alta', label: 'Alta', color: '#F97316' },
  { key: 'imediata', label: 'Imediata / Crítica', color: '#EF4444' },
];

interface SubContactCardProps {
  contact: LeadContact;
  lead: Lead;
  effectiveReadOnly: boolean;
  alreadyHasDebutanteOrAniversariante: {
    hasAny: boolean;
    mainIsIt: boolean;
    subContactId?: string;
    subRole?: string;
  };
  selectedRecipientPhone?: string;
  onSelectRecipientPhone?: (phone: string) => void;
  onRemove: (contactId: string) => void;
  onSetPrimaryDecisor: (contact: LeadContact) => void;
  onUpdateSubContact: (contactId: string, updatedFields: Partial<LeadContact>, extraLeadUpdates?: Partial<Lead>) => void;
  onDirectWhatsApp: (phone: string) => void;
  cardStyle: React.CSSProperties;
  cardRowStyle: React.CSSProperties;
  cardLabelStyle: React.CSSProperties;
  cardValueStyle: React.CSSProperties;
  seamlessInputStyle: React.CSSProperties;
  /** Números extras da pessoa, dentro do próprio cartão */
  extraPhones?: React.ReactNode;
  /** Campo do número apagado; devolve false quando nada foi apagado */
  onClearPhone: (contact: LeadContact) => boolean;
}

const SubContactCard: React.FC<SubContactCardProps> = ({
  contact,
  lead,
  effectiveReadOnly,
  alreadyHasDebutanteOrAniversariante,
  selectedRecipientPhone,
  onSelectRecipientPhone,
  onRemove,
  onSetPrimaryDecisor,
  onUpdateSubContact,
  onDirectWhatsApp,
  cardStyle,
  cardRowStyle,
  cardLabelStyle,
  cardValueStyle,
  seamlessInputStyle,
  extraPhones,
  onClearPhone,
}) => {
  const isAniversariante = contact.role === 'debutante' || (contact.role as any) === 'aniversariante';
  const isDebutante = contact.role === 'debutante';

  const [draftName, setDraftName] = useState(contact.name || '');
  const [draftPhone, setDraftPhone] = useState(contact.phone ? formatPhone(contact.phone) : '');
  const [draftBirthday, setDraftBirthday] = useState(contact.birthday || lead.birthday || lead.debutanteBirthDate || '');
  const [draftEventDate, setDraftEventDate] = useState(contact.eventDate || lead.eventDate || lead.partyDate || '');
  const [draftCpf, setDraftCpf] = useState(contact.cpf || '');
  const [draftEmail, setDraftEmail] = useState(contact.email || '');
  const [draftNeighborhood, setDraftNeighborhood] = useState((contact as any).neighborhood || '');
  const [draftAddress, setDraftAddress] = useState(contact.address || '');

  useEffect(() => {
    setDraftName(contact.name || '');
    setDraftPhone(contact.phone ? formatPhone(contact.phone) : '');
    setDraftBirthday(contact.birthday || lead.birthday || lead.debutanteBirthDate || '');
    setDraftEventDate(contact.eventDate || lead.eventDate || lead.partyDate || '');
    setDraftCpf(contact.cpf || '');
    setDraftEmail(contact.email || '');
    setDraftNeighborhood((contact as any).neighborhood || '');
    setDraftAddress(contact.address || '');
  }, [
    contact.id,
    contact.name,
    contact.phone,
    contact.birthday,
    contact.eventDate,
    contact.cpf,
    contact.email,
    (contact as any).neighborhood,
    contact.address,
    lead.birthday,
    lead.debutanteBirthDate,
    lead.eventDate,
    lead.partyDate,
  ]);

  const commitName = () => {
    const val = draftName.trim();
    if (val !== (contact.name || '').trim()) {
      onUpdateSubContact(contact.id, { name: val });
    }
  };

  const commitPhone = () => {
    const cleanDigits = sanitizeBrazilianPhone(draftPhone);
    const oldCleanDigits = sanitizeBrazilianPhone(contact.phone || '');
    if (!cleanDigits && oldCleanDigits) {
      if (!onClearPhone(contact)) setDraftPhone(formatPhone(contact.phone));
      return;
    }
    if (cleanDigits !== oldCleanDigits) {
      onUpdateSubContact(contact.id, { phone: cleanDigits });
      if (cleanDigits && onSelectRecipientPhone && samePhone(selectedRecipientPhone, contact.phone)) {
        onSelectRecipientPhone(cleanDigits);
      }
    }
  };

  const commitBirthday = (value: string) => {
    if (value !== (contact.birthday || '')) {
      onUpdateSubContact(contact.id, { birthday: value }, { birthday: value, debutanteBirthDate: value });
    }
  };

  const commitEventDate = (value: string) => {
    if (value !== (contact.eventDate || '')) {
      onUpdateSubContact(contact.id, { eventDate: value }, { eventDate: value, partyDate: value, ...(value ? { eventYear: value.slice(0, 4) } : {}) });
    }
  };

  const commitCpf = () => {
    const val = draftCpf.trim();
    if (val !== (contact.cpf || '').trim()) {
      onUpdateSubContact(contact.id, { cpf: val }, { cpf: val });
    }
  };

  const commitEmail = () => {
    const val = draftEmail.trim();
    if (val !== (contact.email || '').trim()) {
      onUpdateSubContact(contact.id, { email: val }, { email: val });
    }
  };

  const commitNeighborhood = () => {
    const val = draftNeighborhood.trim();
    if (val !== ((contact as any).neighborhood || '').trim()) {
      onUpdateSubContact(contact.id, { neighborhood: val } as any, { neighborhood: val });
    }
  };

  const commitAddress = () => {
    const val = draftAddress.trim();
    if (val !== (contact.address || '').trim()) {
      onUpdateSubContact(contact.id, { address: val }, { address: val });
    }
  };

  return (
    <div style={{
      ...cardStyle,
      border: `1px solid ${contact.isPrimaryDecisionMaker ? 'rgba(16, 185, 129, 0.45)' : 'var(--adm-border)'}`,
      background: contact.isPrimaryDecisionMaker ? 'rgba(16, 185, 129, 0.03)' : 'var(--adm-bg-card)',
    }}>
      {/* Header do Contato Vinculado */}
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', paddingBottom: '6px', borderBottom: '1px solid var(--adm-border)', gap: '8px' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flex: 1, minWidth: 0 }}>
          <div style={{
            width: '32px',
            height: '32px',
            borderRadius: '50%',
            background: contact.isPrimaryDecisionMaker ? 'rgba(16, 185, 129, 0.15)' : 'rgba(var(--brand-rgb, 20, 169, 215), 0.15)',
            color: contact.isPrimaryDecisionMaker ? '#10B981' : 'var(--adm-accent)',
            fontSize: '0.74rem',
            fontWeight: 800,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            flexShrink: 0,
            border: `1px solid ${contact.isPrimaryDecisionMaker ? 'rgba(16, 185, 129, 0.35)' : 'rgba(var(--brand-rgb, 20, 169, 215), 0.3)'}`,
          }}>
            {draftName ? draftName.trim().substring(0, 2).toUpperCase() : 'CT'}
          </div>

          {/* Nome Editável do Contato Vinculado */}
          <div style={{ flex: 1, minWidth: 0 }}>
            <input
              type="text"
              value={draftName}
              disabled={effectiveReadOnly}
              onChange={(e) => setDraftName(e.target.value)}
              onBlur={commitName}
              onKeyDown={(e) => { if (e.key === 'Enter') { e.currentTarget.blur(); } }}
              placeholder="Nome do contato..."
              style={{
                ...seamlessInputStyle,
                fontWeight: 800,
                fontSize: '0.86rem',
                color: 'var(--adm-text-title)',
              }}
              onFocus={(e) => { e.target.style.borderBottomColor = 'var(--adm-accent)'; }}
              onBlurCapture={(e) => { e.target.style.borderBottomColor = 'transparent'; }}
            />
          </div>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexShrink: 0 }}>
          {isDebutante ? (
            <span style={{
              fontSize: '0.62rem',
              fontWeight: 700,
              color: '#A855F7',
              background: 'rgba(168, 85, 247, 0.12)',
              border: '1px solid rgba(168, 85, 247, 0.35)',
              padding: '3px 8px',
              borderRadius: '6px',
              whiteSpace: 'nowrap',
            }}>
              Debutante (Não Decisora)
            </span>
          ) : contact.isPrimaryDecisionMaker ? (
            <span style={{
              fontSize: '0.65rem',
              fontWeight: 800,
              color: '#10B981',
              background: 'rgba(16, 185, 129, 0.12)',
              border: '1px solid rgba(16, 185, 129, 0.35)',
              padding: '3px 8px',
              borderRadius: '6px',
              display: 'inline-flex',
              alignItems: 'center',
              gap: '4px',
              whiteSpace: 'nowrap',
            }}>
              <Check size={11} /> Decisor
            </span>
          ) : !effectiveReadOnly ? (
            <button
              type="button"
              onClick={() => onSetPrimaryDecisor(contact)}
              style={{
                background: 'var(--adm-bg-input)',
                border: '1px solid var(--adm-border)',
                color: 'var(--adm-text-title)',
                borderRadius: '6px',
                padding: '3px 8px',
                fontSize: '0.66rem',
                fontWeight: 700,
                cursor: 'pointer',
                transition: 'background-color 0.15s ease, border-color 0.15s ease, color 0.15s ease, box-shadow 0.15s ease, opacity 0.15s ease, transform 0.15s ease',
                whiteSpace: 'nowrap',
              }}
              onMouseEnter={(e) => { e.currentTarget.style.borderColor = 'var(--adm-accent)'; }}
              onMouseLeave={(e) => { e.currentTarget.style.borderColor = 'var(--adm-border)'; }}
            >
              Tornar Decisor
            </button>
          ) : null}

          {!effectiveReadOnly && (
            <button
              type="button"
              onClick={() => onRemove(contact.id)}
              style={{
                background: 'transparent',
                border: 'none',
                color: '#EF4444',
                cursor: 'pointer',
                padding: '4px',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                borderRadius: '4px',
              }}
              title="Remover contato"
            >
              <Trash2 size={13} />
            </button>
          )}
        </div>
      </div>

      {/* Sem número a pessoa é só um pré-cadastro da ficha; com número vira contato na base */}
      {!sanitizeBrazilianPhone(contact.phone || '') && (
        <div style={{ fontSize: '0.68rem', fontWeight: 700, color: '#F59E0B', background: 'rgba(245, 158, 11, 0.12)', border: '1px solid rgba(245, 158, 11, 0.35)', borderRadius: '6px', padding: '4px 8px' }}>
          Pré-cadastro: falta o número para virar contato
        </div>
      )}

      {contact.contactCode && sanitizeBrazilianPhone(contact.phone || '') && (
        <div style={{ display: 'flex', alignItems: 'center', gap: '5px', fontSize: '0.68rem', fontWeight: 700, color: 'var(--adm-text-muted)' }}>
          <Users size={11} />
          <span>
            Na base: {contact.contactCode}
            {contact.baseName && contact.baseName.trim().toLowerCase() !== (contact.name || '').trim().toLowerCase() ? ` (como ${contact.baseName})` : ''}
            {contact.contactId !== lead.contactId ? ` · grupo familiar de ${lead.name}` : ''}
          </span>
        </div>
      )}

      {/* Relação / Papel do Contato */}
      <div style={cardRowStyle}>
        <span style={cardLabelStyle}>Relação</span>
        <div style={cardValueStyle}>
          <Select
            value={contact.role}
            disabled={effectiveReadOnly}
            onChange={(e) => {
              const newRole = e.target.value as LeadContactRole;
              onUpdateSubContact(contact.id, {
                role: newRole,
                isPrimaryDecisionMaker: newRole === 'debutante' ? false : contact.isPrimaryDecisionMaker,
              });
            }}
            style={{
              ...seamlessInputStyle,
              cursor: !effectiveReadOnly ? 'pointer' : 'default',
              fontWeight: 700,
              color: 'var(--adm-accent)',
              background: 'transparent',
              padding: '2px 0',
            }}
          >
            <option
              value="debutante"
              disabled={alreadyHasDebutanteOrAniversariante.mainIsIt || (Boolean(alreadyHasDebutanteOrAniversariante.subContactId) && alreadyHasDebutanteOrAniversariante.subContactId !== contact.id)}
            >
              Debutante (15 Anos) {alreadyHasDebutanteOrAniversariante.mainIsIt || (alreadyHasDebutanteOrAniversariante.subContactId && alreadyHasDebutanteOrAniversariante.subContactId !== contact.id) ? '• Já cadastrada' : ''}
            </option>
            <option
              value="aniversariante"
              disabled={alreadyHasDebutanteOrAniversariante.mainIsIt || (Boolean(alreadyHasDebutanteOrAniversariante.subContactId) && alreadyHasDebutanteOrAniversariante.subContactId !== contact.id)}
            >
              Aniversariante {alreadyHasDebutanteOrAniversariante.mainIsIt || (alreadyHasDebutanteOrAniversariante.subContactId && alreadyHasDebutanteOrAniversariante.subContactId !== contact.id) ? '• Já cadastrado' : ''}
            </option>
            <option value="mother">Mãe</option>
            <option value="father">Pai</option>
            <option value="responsavel">Responsável Legal</option>
            <option value="noivo">Noivo</option>
            <option value="noiva">Noiva</option>
            <option value="tio">Tio(a)</option>
            <option value="outro">Outro</option>
          </Select>
        </div>
      </div>

      {/* Telefone */}
      <div style={cardRowStyle}>
        <span style={cardLabelStyle}>{(lead.contacts || []).some(c => c.phoneOf === contact.id) ? 'WhatsApp 1' : 'WhatsApp'}</span>
        <div style={cardValueStyle}>
          <input
            type="text"
            value={draftPhone}
            disabled={effectiveReadOnly || isPhoneHidden()}
            placeholder="Sem WhatsApp cadastrado"
            onChange={(e) => setDraftPhone(maskPhoneInput(e.target.value))}
            onBlur={commitPhone}
            onKeyDown={(e) => { if (e.key === 'Enter') { e.currentTarget.blur(); } }}
            style={seamlessInputStyle}
            onFocus={(e) => { e.target.style.borderBottomColor = 'var(--adm-accent)'; }}
            onBlurCapture={(e) => { e.target.style.borderBottomColor = 'transparent'; }}
          />
          {contact.phone && onSelectRecipientPhone && (
            <button
              type="button"
              onClick={() => onSelectRecipientPhone(contact.phone)}
              title={samePhone(selectedRecipientPhone, contact.phone) ? "Destinatário ativo no chat" : "Definir este contato como destinatário para envio"}
              style={{
                background: samePhone(selectedRecipientPhone, contact.phone) ? 'rgba(16, 185, 129, 0.2)' : 'var(--adm-bg-input)',
                border: `1px solid ${samePhone(selectedRecipientPhone, contact.phone) ? '#10B981' : 'var(--adm-border)'}`,
                color: samePhone(selectedRecipientPhone, contact.phone) ? '#10B981' : 'var(--adm-text-muted)',
                borderRadius: '6px',
                padding: '3px 7px',
                cursor: 'pointer',
                display: 'inline-flex',
                alignItems: 'center',
                gap: '4px',
                fontSize: '0.64rem',
                fontWeight: 700,
                flexShrink: 0,
                transition: 'background-color 0.15s ease, border-color 0.15s ease, color 0.15s ease, box-shadow 0.15s ease, opacity 0.15s ease, transform 0.15s ease',
              }}
            >
              <Send size={10} color={samePhone(selectedRecipientPhone, contact.phone) ? '#10B981' : 'var(--adm-text-muted)'} />
              <span>{samePhone(selectedRecipientPhone, contact.phone) ? 'Ativo' : 'Enviar'}</span>
            </button>
          )}
          {contact.phone && (
            <button
              type="button"
              onClick={() => onDirectWhatsApp(contact.phone)}
              title="Abrir WhatsApp Externo"
              style={{
                background: 'transparent',
                border: 'none',
                color: '#25D366',
                cursor: 'pointer',
                padding: '2px',
                display: 'inline-flex',
                alignItems: 'center',
              }}
            >
              <MessageSquare size={13} fill="#25D366" />
            </button>
          )}
        </div>
      </div>
      {extraPhones}

      {/* Se for Aniversariante / Debutante, exibir Aniversário e Data do Evento */}
      {isAniversariante && (
        <>
          <div style={cardRowStyle}>
            <span style={cardLabelStyle}>Aniversário</span>
            <div style={cardValueStyle}>
              <DateField
                value={draftBirthday}
                disabled={effectiveReadOnly}
                onClick={(e) => { try { (e.target as any).showPicker?.(); } catch { } }}
                onChange={(e) => { setDraftBirthday(e.target.value); commitBirthday(e.target.value); }}
                onKeyDown={(e) => { if (e.key === 'Enter') { e.currentTarget.blur(); } }}
                style={{
                  ...seamlessInputStyle,
                  cursor: !effectiveReadOnly ? 'pointer' : 'default',
                  color: draftBirthday ? 'var(--adm-text-title)' : 'var(--adm-text-muted)',
                }}
                onFocus={(e) => { e.target.style.borderBottomColor = 'var(--adm-accent)'; }}
                onBlurCapture={(e) => { e.target.style.borderBottomColor = 'transparent'; }}
              />
            </div>
          </div>

          <div style={cardRowStyle}>
            <span style={cardLabelStyle}>Data Evento</span>
            <div style={cardValueStyle}>
              <DateField
                value={draftEventDate}
                disabled={effectiveReadOnly}
                onClick={(e) => { try { (e.target as any).showPicker?.(); } catch { } }}
                onChange={(e) => { setDraftEventDate(e.target.value); commitEventDate(e.target.value); }}
                onKeyDown={(e) => { if (e.key === 'Enter') { e.currentTarget.blur(); } }}
                style={{
                  ...seamlessInputStyle,
                  cursor: !effectiveReadOnly ? 'pointer' : 'default',
                  color: draftEventDate ? 'var(--adm-text-title)' : 'var(--adm-text-muted)',
                }}
                onFocus={(e) => { e.target.style.borderBottomColor = 'var(--adm-accent)'; }}
                onBlurCapture={(e) => { e.target.style.borderBottomColor = 'transparent'; }}
              />
            </div>
          </div>
        </>
      )}

      {/* DADOS CONTRATUAIS DO DECISOR: EXIBIDOS EXCLUSIVAMENTE SE FOR O DECISOR */}
      {contact.isPrimaryDecisionMaker && (
        <div style={{
          marginTop: '6px',
          padding: '8px 10px',
          background: 'var(--adm-bg-input)',
          border: '1px solid var(--adm-border)',
          borderRadius: '8px',
          display: 'flex',
          flexDirection: 'column',
          gap: '6px',
          fontSize: '0.74rem',
        }}>
          <div style={{ fontSize: '0.66rem', fontWeight: 800, color: '#10B981', textTransform: 'uppercase', letterSpacing: '0.5px', marginBottom: '2px' }}>
            Dados Contratuais do Decisor
          </div>

          {/* CPF */}
          <div style={cardRowStyle}>
            <span style={cardLabelStyle}>CPF *</span>
            <div style={cardValueStyle}>
              <input
                type="text"
                value={draftCpf}
                disabled={effectiveReadOnly}
                onChange={(e) => setDraftCpf(maskCpfInput(e.target.value))}
                onBlur={commitCpf}
                onKeyDown={(e) => { if (e.key === 'Enter') { e.currentTarget.blur(); } }}
                placeholder="000.000.000-00"
                style={seamlessInputStyle}
                onFocus={(e) => { e.target.style.borderBottomColor = 'var(--adm-accent)'; }}
                onBlurCapture={(e) => { e.target.style.borderBottomColor = 'transparent'; }}
              />
            </div>
          </div>

          {/* E-mail */}
          <div style={cardRowStyle}>
            <span style={cardLabelStyle}>E-mail *</span>
            <div style={cardValueStyle}>
              <input
                type="email"
                value={draftEmail}
                disabled={effectiveReadOnly}
                onChange={(e) => setDraftEmail(e.target.value)}
                onBlur={commitEmail}
                onKeyDown={(e) => { if (e.key === 'Enter') { e.currentTarget.blur(); } }}
                placeholder="decisor@email.com"
                style={seamlessInputStyle}
                onFocus={(e) => { e.target.style.borderBottomColor = 'var(--adm-accent)'; }}
                onBlurCapture={(e) => { e.target.style.borderBottomColor = 'transparent'; }}
              />
            </div>
          </div>

          {/* Bairro */}
          <div style={cardRowStyle}>
            <span style={cardLabelStyle}>Bairro</span>
            <div style={cardValueStyle}>
              <input
                type="text"
                value={draftNeighborhood}
                disabled={effectiveReadOnly}
                onChange={(e) => setDraftNeighborhood(e.target.value)}
                onBlur={commitNeighborhood}
                onKeyDown={(e) => { if (e.key === 'Enter') { e.currentTarget.blur(); } }}
                placeholder="Bairro..."
                style={seamlessInputStyle}
                onFocus={(e) => { e.target.style.borderBottomColor = 'var(--adm-accent)'; }}
                onBlurCapture={(e) => { e.target.style.borderBottomColor = 'transparent'; }}
              />
            </div>
          </div>

          {/* Endereço */}
          <div style={cardRowStyle}>
            <span style={cardLabelStyle}>Endereço</span>
            <div style={cardValueStyle}>
              <input
                type="text"
                value={draftAddress}
                disabled={effectiveReadOnly}
                onChange={(e) => setDraftAddress(e.target.value)}
                onBlur={commitAddress}
                onKeyDown={(e) => { if (e.key === 'Enter') { e.currentTarget.blur(); } }}
                placeholder="Rua, número, complemento..."
                style={seamlessInputStyle}
                onFocus={(e) => { e.target.style.borderBottomColor = 'var(--adm-accent)'; }}
                onBlurCapture={(e) => { e.target.style.borderBottomColor = 'transparent'; }}
              />
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

const AdminLeadInspectorComponent: React.FC<AdminLeadInspectorProps> = ({
  lead,
  onStageChange,
  onToggleCollapse,
  isCollapsed,
  readOnly = false,
  isPostSale = false,
  selectedRecipientPhone,
  onSelectRecipientPhone,
  highlightMissingFields = false,
  onClose,
  isModal = false,
  boardFunnelId,
}) => {
  const {
    currentUser,
    viewingAsCollaborator,
    leads,
    collaborators,
    venues,
    funnels,
    venueShareMembership,
    sources,
    mqlQuestions,
    updateLeadStage,
    updateLeadData,
    clients,
    updateClient,
    deleteLead,
    removeLeadFromFunnel,
    restoreLeadToFunnel,
    archiveLead,
    unarchiveLead,
    validateLead,
    assignLeadSdr,
    assignLeadCloser,
    removeLeadSdr,
    removeLeadCloser,
    saveLeadMqlAnswers,
    recordCommitmentResult,
    cancelCommercialCommitment,
    reassignLeadFunnel,
    updateFunnel,
    closeLeadSaleWithValue,
    venueAgendaConfigs,
    venueEvents,
    appointments,
    systemSlaConfig,
    unlinkLead,
    deleteCommercialCommitment,
    typesForVenue,
    appointmentTypeLabel,
    loadLeadHistory,
    loadContactLeads,
  } = useAdminState();
  // outras oportunidades do mesmo contato podem não ter vindo na carga
  const leadContactId = lead?.contactId;
  useEffect(() => { if (leadContactId) void loadContactLeads(leadContactId); }, [leadContactId, loadContactLeads]);
  usePresenceContext(lead ? { type: 'lead', id: lead.id, label: leadPersonName(lead) } : null);

  const [isCloseDealModalOpen, setIsCloseDealModalOpen] = useState(false);
  const [localHighlightMissing, setLocalHighlightMissing] = useState(false);
  const shouldHighlightMissing = Boolean(highlightMissingFields || localHighlightMissing);

  // Isolamento estrito entre leads: ao trocar de lead, reseta o destaque local de pendências
  React.useEffect(() => {
    setLocalHighlightMissing(false);
  }, [lead.id]);

  const missingFieldKeys = useMemo(() => {
    if (!shouldHighlightMissing) return new Set<string>();
    return getMissingLeadFieldKeys(lead);
  }, [shouldHighlightMissing, lead]);
  // Campos que a etapa de destino exige e faltam: a janela "Faltam dados para avançar" manda destacar em vermelho
  const [forcedMissing, setForcedMissing] = useState<Set<string>>(new Set());
  const [isSheetEditorOpen, setIsSheetEditorOpen] = useState(false);
  useEffect(() => {
    const onHighlight = (e: Event) => {
      const d = (e as CustomEvent<{ leadId: string; keys: string[] }>).detail;
      if (d?.leadId === lead.id) setForcedMissing(new Set(d.keys));
    };
    window.addEventListener('f5:highlight-lead-fields', onHighlight);
    return () => window.removeEventListener('f5:highlight-lead-fields', onHighlight);
  }, [lead.id]);
  const [isTransferVenueModalOpen, setIsTransferVenueModalOpen] = useState(false);
  // Ficha aberta a partir de uma tarefa: a aba "Tarefa" aparece primeiro e já selecionada
  const taskPanel = useTaskPanel();
  const [activeTab, setActiveTab] = useState<'tarefa' | 'principal' | 'origem' | 'jornada' | 'resumo' | 'mql' | 'comercial' | 'contratante'>(taskPanel ? 'tarefa' : 'principal');
  useEffect(() => { if (taskPanel?.taskId) setActiveTab('tarefa'); }, [taskPanel?.taskId]);
  // A Jornada usa o histórico do CRM, que só é buscado quando a aba é aberta
  useEffect(() => { if (activeTab === 'jornada') void loadLeadHistory(lead.id); }, [activeTab, lead.id, loadLeadHistory]);
  const taskTabButton = taskPanel && (
    <button
      type="button"
      onClick={() => setActiveTab('tarefa')} data-label="Tarefa" data-active={activeTab === 'tarefa'}
      style={{
        background: 'transparent', border: 'none', borderBottom: activeTab === 'tarefa' ? '2px solid var(--brand, #14A9D7)' : '2px solid transparent',
        padding: '3px 8px', color: activeTab === 'tarefa' ? '#FFFFFF' : 'rgba(255,255,255,0.6)', fontSize: '0.70rem',
        fontWeight: activeTab === 'tarefa' ? 800 : 600, cursor: 'pointer', display: 'flex', alignItems: 'center', gap: '4px',
      }}
    >
      <CheckSquare size={12} color={activeTab === 'tarefa' ? 'var(--brand, #14A9D7)' : 'rgba(255,255,255,0.6)'} />
      <span>Tarefa</span>
    </button>
  );
  const [payerInfo, setPayerInfo] = useState<{ contact: any | null; contract: any | null; kinship?: string } | null>(null);
  const [isCommitmentAddOpen, setIsCommitmentAddOpen] = useState(false);
  const [proposalTrigger, setProposalTrigger] = useState(0);
  const [extraRoleEligibility, setExtraRoleEligibility] = useState<{ eligible: boolean; reason?: string }>({ eligible: true });
  const [copiedCode, setCopiedCode] = useState(false);
  const [showDeleteConfirmModal, setShowDeleteConfirmModal] = useState(false);
  const [deletePermanently, setDeletePermanently] = useState(false);
  const [removalReasonCategory, setRemovalReasonCategory] = useState('spam');
  const [removalReasonNotes, setRemovalReasonNotes] = useState('');
  const [isProcessingRemoval, setIsProcessingRemoval] = useState(false);

  // Sincronização Otimista Imediata de Funil e Etapa
  const [currentFunnelId, setCurrentFunnelId] = useState<string | undefined>(lead.funnelId);
  const [currentStageId, setCurrentStageId] = useState<string | undefined>(lead.stage);

  React.useEffect(() => {
    setCurrentFunnelId(lead.funnelId);
    setCurrentStageId(lead.stage);
  }, [lead.id, lead.funnelId, lead.stage]);

  const [scheduleCommitmentType, setScheduleCommitmentType] = useState<CommercialCommitmentType | null>(null);
  const [editCommitmentType, setEditCommitmentType] = useState<string | null>(null);
  const [activeReceiptModal, setActiveReceiptModal] = useState<AppointmentReceiptData | null>(null);
  const [isDuplicateModalOpen, setIsDuplicateModalOpen] = useState(false);
  // juntar fichas: `other` vazio abre a busca
  const [linkRequest, setLinkRequest] = useState<{ other: Lead | null } | null>(null);

  const handleOpenReceipt = useCallback((type: string) => {
    const commitment = getCommitment(lead, type);
    if (!commitment) return;
    const venue = venues.find(v => v.id === (commitment.venueId || lead.venueId)) ||
      venues.find(v => (v.name || '').trim().toLowerCase() === (lead.venueName || '').trim().toLowerCase());
    const targetCloserId = commitment.responsibleCollaboratorId || (commitment as any).responsibleId || lead.closerId;
    const closerObj = collaborators.find(c =>
      (targetCloserId && c.id === targetCloserId) ||
      (Boolean(commitment.responsibleName) && (c.name || '').trim().toLowerCase() === (commitment.responsibleName || '').trim().toLowerCase())
    ) || (currentUser && ((targetCloserId && currentUser.id === targetCloserId) || (currentUser.name || '').trim().toLowerCase() === (commitment.responsibleName || '').trim().toLowerCase()) ? currentUser : undefined);
    const closerRole = (closerObj as any)?.roleTitle || (closerObj as any)?.customJobTitle || closerObj?.role || 'Anfitrião';

    setActiveReceiptModal({
      id: commitment.id,
      leadId: lead.id,
      type,
      code: `#AG${type === 'visit' ? 'V' : 'D'}-${(commitment.id || lead.id).slice(0, 5).toUpperCase()}`,
      leadName: lead.name,
      leadPhone: lead.phone,
      leadEmail: lead.email,
      venueId: venue?.id || commitment.venueId || lead.venueId,
      venueName: venue?.name || 'Negócio',
      venueAddress: venue?.address || '',
      venueLogoUrl: venue?.logoUrl || (venue as any)?.logo_url,
      dateStr: commitment.date || '',
      timeStr: commitment.time || '',
      pax: commitment.pax || 2,
      closerId: closerObj?.id || targetCloserId,
      responsibleCollaboratorId: closerObj?.id || targetCloserId,
      closerName: commitment.responsibleName || closerObj?.name || 'Equipe',
      closerRoleTitle: closerRole,
      closerPhotoUrl: (closerObj as any)?.photoUrl || closerObj?.avatarUrl || (closerObj as any)?.avatar_url,
      createdByName: scheduledByNameOf(appointments as any, collaborators as any, lead.id, commitment.date, commitment.time, commitment.appointmentId) || currentUser?.name || 'Administrador',
      createdAtStr: commitment.createdAt ? new Date(commitment.createdAt).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' }) : undefined,
      notes: commitment.notes,
    });
  }, [lead, venues, collaborators, currentUser, appointments]);

  // Verificação de disponibilidade de agenda para a casa do lead
  const leadVenueConfig = useMemo(() => {
    return venueAgendaConfigs.find(c => c.venueId === lead.venueId);
  }, [venueAgendaConfigs, lead.venueId]);

  // Modal de Aviso: Agenda sem horários / Não configurada
  const [unavailableModal, setUnavailableModal] = useState<{
    isOpen: boolean;
    type: string;
  } | null>(null);

  // Modal de Planejamento de Agenda aberto direto do pop-up
  const [planningModal, setPlanningModal] = useState<{
    isOpen: boolean;
    venueId?: string;
    type?: string;
  } | null>(null);

  // Manipulador prévio para requisição de agendamento/remarcação (Anti-frustração)
  /** Histórico de visitas/degustações do lead (agendamentos gravados, inclusive remarcados e cancelados). */
  const venueTypeDefs = typesForVenue(lead.venueId).filter(t => t.area === 'comercial');
  const OPEN_APP_STATUS = ['scheduled', 'confirmed', 'in_progress'];
  const sameContactElsewhere = useMemo(() => {
    const d = String(lead.phone || '').replace(/\D/g, '').slice(-9);
    if (d.length < 9) return [];
    return leads.filter(o => o.id !== lead.id && o.venueId !== lead.venueId && String(o.phone || '').replace(/\D/g, '').slice(-9) === d);
  }, [leads, lead.id, lead.phone, lead.venueId]);
  const hasOpenCommitment = (reqType: string) => {
    const c = getCommitment(lead, reqType);
    if (c && c.status === 'scheduled') return true;
    return appointments.some((a: any) => a.leadId === lead.id && (!a.venueId || a.venueId === lead.venueId)
      && typeKeyOfCategory(a.category, a.title) === reqType && OPEN_APP_STATUS.includes(a.status));
  };
  const commitmentHistory = useMemo(() => {
    const cur = new Set([lead.visitCommitment?.appointmentId, lead.tastingCommitment?.appointmentId, ...Object.values(lead.extraCommitments || {}).map(c => c.appointmentId)].filter(Boolean));
    return appointments
      .filter((a: any) => a.leadId === lead.id && a.date && !cur.has(a.id)
        && !(() => { const c = getCommitment(lead, typeKeyOfCategory(a.category, a.title)); return Boolean(c && c.date === a.date && (!c.time || !a.time || c.time === a.time)); })())
      .sort((x: any, y: any) => `${y.date} ${y.time || ''}`.localeCompare(`${x.date} ${x.time || ''}`));
  }, [appointments, lead.id, lead.visitCommitment, lead.tastingCommitment, lead.extraCommitments]);

  const handleRequestSchedule = useCallback((reqType: string) => {
    const availabilityCheck = agendaAvailabilityService.hasUpcomingAvailableSlots(
      leadVenueConfig,
      reqType,
      appointments,
      venueEvents
    );

    // gestão do comercial agenda mesmo sem vaga na grade (vaga extra ou fora do horário)
    if (!availabilityCheck.available && !(canManageCommercial(currentUser) && agendaAvailabilityService.isCommitmentTypeConfigured(leadVenueConfig, reqType))) {
      // NÃO abre a tela do PAX, dispara imediatamente o pop-up com a mensagem padronizada
      setUnavailableModal({
        isOpen: true,
        type: reqType,
      });
      return;
    }

    // Se houver horários, abre a tela do modal normalmente
    setScheduleCommitmentType(reqType);
  }, [leadVenueConfig, appointments, venueEvents, lead]);

  const [completingCommitmentType, setCompletingCommitmentType] = useState<CommercialCommitmentType | null>(null);
  const [completionResult, setCompletionResult] = useState<'completed' | 'no_show' | ''>('');
  const [savingResult, setSavingResult] = useState(false);
  const [completionFeedback, setCompletionFeedback] = useState<string>('');
  const [cancellingCommitmentType, setCancellingCommitmentType] = useState<CommercialCommitmentType | null>(null);
  const [cancellationReason, setCancellationReason] = useState<string>('');
  const [isStageDropdownOpen, setIsStageDropdownOpen] = useState(false);
  const [expandedFunnelId, setExpandedFunnelId] = useState<string | null>(null);
  const [isValidateModalOpen, setIsValidateModalOpen] = useState(false);
  const [isTempDropdownOpen, setIsTempDropdownOpen] = useState(false);
  const [isCreditCardDropdownOpen, setIsCreditCardDropdownOpen] = useState(false);
  const isMobileInspector = useIsMobile();
  const [isQuickMenuOpen, setIsQuickMenuOpen] = useState(false);
  const canPartners = canAccessPartners(currentUser as any);
  const partnerRoles = usePartnerRoles(lead, isQuickMenuOpen);
  const [isConvertToSupplierOpen, setIsConvertToSupplierOpen] = useState(false);
  const [isConvertingSupplier, setIsConvertingSupplier] = useState(false);
  // Cartao de credito acompanha o CONTATO (vale em todos os contratos e leads da pessoa); se o contato tem resposta, ela prevalece
  const [contactCreditCard, setContactCreditCard] = useState<boolean | null>(null);
  const creditCardMasterId = (lead as any).masterId || currentUser?.masterId || currentUser?.id || '';

  useEffect(() => {
    let alive = true;
    setPayerInfo(null);
    const mId = (lead as any).masterId || currentUser?.masterId || currentUser?.id || '';
    if (!mId || (!lead.phone && !(lead as any).contractId && !(lead as any).contactId)) return;
    (async () => {
      try {
        const res = await contractService.findContractByPhoneOrContact({
          phone: lead.phone || '',
          masterId: mId,
          contactId: (lead as any).contactId || (lead as any).contact_id,
        });
        if (!alive) return;
        let ct: any = null;
        const cId = res?.contract?.contactId || (lead as any).contactId || (lead as any).contact_id;
        if (cId) {
          ct = await contactService.getContactById(cId, mId);
        }
        if (alive && (res?.contract || ct)) {
          setPayerInfo({ contact: ct, contract: res?.contract || null, kinship: res?.kinship });
          // Auto-preenche dados do contato vinculado caso o lead esteja com campos vazios
          if (ct) {
            const patch: Record<string, any> = {};
            if (ct.email && !(lead as any).email) patch.email = ct.email;
            if (ct.cpf && !(lead as any).cpf) patch.cpf = ct.cpf;
            if (ct.neighborhood && !(lead as any).neighborhood) patch.neighborhood = ct.neighborhood;
            if (Object.keys(patch).length > 0 && updateLeadData) {
              updateLeadData(lead.id, patch);
            }
          }
        }
      } catch { }
    })();
    return () => { alive = false; };
  }, [lead.id, lead.phone, (lead as any).contractId, (lead as any).contactId]);

  useEffect(() => {
    if (!isQuickMenuOpen) return;
    let alive = true;
    const mId = (lead as any).masterId || currentUser?.masterId || currentUser?.id || '';
    if (!mId) return;
    void contactService.checkExtraRoleEligibility({
      masterId: mId,
      contactId: (lead as any).contactId || (lead as any).contact_id,
      phone: lead.phone,
    }).then(r => { if (alive) setExtraRoleEligibility(r); });
    return () => { alive = false; };
  }, [isQuickMenuOpen, lead.id, lead.phone]);

  const handleConvertToCollaborator = async () => {
    const fichaMasterId = (lead as any).masterId || currentUser?.masterId || currentUser?.id || '';
    if (!fichaMasterId) return;
    setIsConvertingSupplier(true);
    try {
      let targetContactId = (lead as any)?.contactId || (lead as any)?.contact_id;
      if (!targetContactId) {
        const res = await contactService.findOrCreateContact({
          masterId: fichaMasterId,
          name: lead.name,
          primaryPhone: lead.phone,
          venueId: lead.venueId,
        });
        targetContactId = res.contact?.id;
      }
      if (!targetContactId) {
        toast.error('Não foi possível identificar o contato na Central de Contatos.');
        return;
      }
      const res = await contactService.convertToCollaborator({
        contactId: targetContactId,
        masterId: fichaMasterId,
        leadId: lead.id,
      });
      if (res.success) {
        toast.success(`${lead.name} foi transformado em Colaborador. Ativos e tarefas vinculadas foram removidos.`);
        // Os leads já foram apagados no banco: remove do estado local (leads, clientes, tarefas e compromissos)
        window.dispatchEvent(new CustomEvent('f5:extra-assets-purged', { detail: { deletedLeadIds: res.deletedLeadIds || [lead.id], deletedClientIds: res.deletedClientIds || [] } }));
        window.dispatchEvent(new CustomEvent('f5:contacts-changed'));
        if (onClose) onClose();
        else if (onToggleCollapse) onToggleCollapse();
      } else {
        toast.error(res.message || 'Erro ao transformar em colaborador.');
      }
    } catch (err: any) {
      toast.error(err?.message || 'Falha ao transformar em colaborador.');
    } finally {
      setIsConvertingSupplier(false);
    }
  };

  const handleConvertToSupplier = async (category: string) => {
    const fichaMasterId = (lead as any).masterId || currentUser?.masterId || currentUser?.id || '';
    if (!fichaMasterId) return;
    setIsConvertingSupplier(true);
    try {
      let targetContactId = (lead as any)?.contactId || (lead as any)?.contact_id;
      if (!targetContactId) {
        const res = await contactService.findOrCreateContact({
          masterId: fichaMasterId,
          name: lead.name,
          primaryPhone: lead.phone,
          venueId: lead.venueId,
        });
        targetContactId = res.contact?.id;
      }

      if (!targetContactId) {
        toast.error('Não foi possível identificar o contato na Central de Contatos.');
        return;
      }

      const res = await contactService.convertToSupplier({
        contactId: targetContactId,
        masterId: fichaMasterId,
        leadId: lead.id,
        category,
      });

      if (res.success) {
        toast.success(`${lead.name} foi transformado em Fornecedor. Ativos e tarefas vinculadas foram removidos.`);
        // Os leads já foram apagados no banco: remove do estado local (leads, clientes, tarefas e compromissos)
        window.dispatchEvent(new CustomEvent('f5:extra-assets-purged', { detail: { deletedLeadIds: res.deletedLeadIds || [lead.id], deletedClientIds: res.deletedClientIds || [] } }));
        window.dispatchEvent(new CustomEvent('f5:contacts-changed'));
        setIsConvertToSupplierOpen(false);
        if (onClose) onClose();
        else if (onToggleCollapse) onToggleCollapse();
      } else {
        toast.error(res.message || 'Erro ao transformar em fornecedor.');
      }
    } catch (err: any) {
      toast.error(err?.message || 'Falha ao transformar em fornecedor.');
    } finally {
      setIsConvertingSupplier(false);
    }
  };
  useEffect(() => {
    let alive = true;
    setContactCreditCard(null);
    if (!lead.phone || !creditCardMasterId) return;
    void contactService.getHasCreditCard(creditCardMasterId, lead.phone, lead.venueId).then(r => { if (alive && r) setContactCreditCard(r.value); });
    return () => { alive = false; };
  }, [lead.id, lead.phone, creditCardMasterId]);

  // Sincronização automática de foto com a Central de Contatos (TTL de 7 dias)
  useEffect(() => {
    if (!lead || !sources || sources.length === 0) return;
    const activeSrc = sources.find(s => s.status === 'active' && ((s as any).token || s.configuration?.token));
    const token = (activeSrc as any)?.token || activeSrc?.configuration?.token;
    const mid = (lead as any).masterId || currentUser?.masterId || currentUser?.id;
    if (!token || !mid) return;

    const phonesToCheck = new Set<string>();
    if (lead.phone) phonesToCheck.add(lead.phone.replace(/\D/g, ''));
    (lead.contacts || []).forEach(c => {
      if (c?.phone) phonesToCheck.add(c.phone.replace(/\D/g, ''));
    });

    phonesToCheck.forEach(ph => {
      if (ph.length >= 8) {
        whatsappMediaService.syncContactAvatar({ phone: ph }, token, mid, lead.venueId).catch(() => { });
      }
    });
  }, [lead.id]);
  const effectiveCreditCard: boolean | undefined = contactCreditCard !== null ? contactCreditCard : (lead.hasCreditCard ?? undefined);
  const [isEventTypeDropdownOpen, setIsEventTypeDropdownOpen] = useState(false);
  const [isUrgencyDropdownOpen, setIsUrgencyDropdownOpen] = useState(false);

  // Trava de segurança para leads com resultado final (Ganho/Perdido)
  const [isOutcomeUnlocked, setIsOutcomeUnlocked] = useState(false);
  const [showUnlockConfirmModal, setShowUnlockConfirmModal] = useState(false);

  // Subcontacts state
  const [isAddingContact, setIsAddingContact] = useState(false);
  const [isAddContactChooserOpen, setIsAddContactChooserOpen] = useState(false);
  const [newContactName, setNewContactName] = useState('');
  const [newContactPhone, setNewContactPhone] = useState('');
  const [newContactEmail, setNewContactEmail] = useState('');
  const [newContactCpf, setNewContactCpf] = useState('');
  const [newContactAddress, setNewContactAddress] = useState('');
  const [newContactRole, setNewContactRole] = useState<LeadContactRole>('debutante');
  const [newContactBirthday, setNewContactBirthday] = useState('');
  const [newContactEventDate, setNewContactEventDate] = useState('');

  // Trava de conflito de número duplicado
  const [duplicateConflict, setDuplicateConflict] = useState<{
    phone: string;
    existingLead: Lead;
    target: 'main' | 'subcontact';
    contactDraft?: Partial<LeadContact>;
  } | null>(null);

  // Tag state
  const [isTagDropdownOpen, setIsTagDropdownOpen] = useState(false);
  const [showCustomTagInput, setShowCustomTagInput] = useState(false);
  const [newTagInput, setNewTagInput] = useState('');

  // Dropdown states for commercial responsibles
  const [isSdrDropdownOpen, setIsSdrDropdownOpen] = useState(false);
  const [isCloserDropdownOpen, setIsCloserDropdownOpen] = useState(false);

  // Subfunil de etapa: vendo pelo funil principal, a ficha mostra as etapas do principal (o lead fica na etapa-mãe);
  // só quando a pessoa está dentro do subfunil as etapas mudam para as dele.
  const ownFunnel = useMemo(() => {
    const fId = currentFunnelId || lead.funnelId;
    return funnels.find(f => f.id === fId || f.name === fId);
  }, [funnels, currentFunnelId, lead.funnelId]);
  const parentView = useMemo(() => {
    if (!boardFunnelId || !ownFunnel?.parentFunnelId || !ownFunnel.parentStageId || boardFunnelId === ownFunnel.id) return null;
    const parent = funnels.find(f => f.id === ownFunnel.parentFunnelId);
    return parent ? { parent, stageId: ownFunnel.parentStageId } : null;
  }, [ownFunnel, funnels, boardFunnelId]);
  /** Etapa que a ficha destaca (a etapa-mãe, quando se vê pelo funil principal) */
  const uiStage = parentView ? parentView.stageId : lead.stage;

  const leadFunnel = useMemo(() => {
    if (parentView) return parentView.parent;
    const fId = currentFunnelId || lead.funnelId;
    return funnels.find(f => f.id === fId || f.name === fId) ||
      funnels.find(f => (f.venueId === 'all' || f.venueId === lead.venueId) && !f.isPostSale) ||
      funnels[0];
  }, [funnels, currentFunnelId, lead.funnelId, lead.venueId, parentView]);

  // Aba que abre primeiro: configuração da ficha do funil (a aba de tarefa continua na frente quando vem de uma tarefa)
  const sheetCfgKey = (sheetTabsConfig(leadFunnel).order || []).join(',');
  useEffect(() => {
    if (taskPanel?.taskId || !sheetCfgKey) return; // sem personalização, mantém a aba em que a pessoa está
    setActiveTab(firstSheetTab<typeof activeTab>(leadFunnel, isPostSale ? ['principal', 'comercial'] : ['principal', 'mql', 'origem', 'jornada', 'resumo'], 'principal'));
  }, [lead.id, leadFunnel?.id, sheetCfgKey]); // eslint-disable-line react-hooks/exhaustive-deps

  // Se o Split Automático / Rodízio estiver ativo para a unidade deste lead, trava a seleção manual de Closer
  const isSplitActiveForLead = useMemo(() => {
    if (!leadFunnel) return false;
    const venueConfig = (leadFunnel.venueDistributionConfig || {})[lead.venueId];
    if (venueConfig?.distributionMode === 'round_robin' && (venueConfig.assignedSdrIds?.length || 0) > 0) {
      return true;
    }
    if (leadFunnel.distributionMode === 'round_robin' && (leadFunnel.assignedSdrIds?.length || 0) > 0) {
      return true;
    }
    return false;
  }, [leadFunnel, lead.venueId]);

  const effectiveUser = viewingAsCollaborator || currentUser;
  const effectiveRole = effectiveUser?.role;
  const effectiveSectors: string[] = (effectiveUser && 'sectors' in effectiveUser && Array.isArray((effectiveUser as any).sectors) && (effectiveUser as any).sectors.length > 0)
    ? (effectiveUser as any).sectors
    : (effectiveRole === 'admin' ? ['gerencia', 'comercial', 'pos_venda'] : effectiveRole === 'pos_venda' ? ['pos_venda', 'comercial'] : ['comercial']);

  // Gerentes e Masters de unidades possuem liberdade de gestão para alterar/atribuir Closer manualmente
  const isManagerOrMaster = Boolean(
    effectiveRole === 'master' ||
    (effectiveRole === 'admin' && effectiveSectors.includes('gerencia')) ||
    effectiveRole === 'gerencia' ||
    (effectiveUser as any)?.role === 'gerente' ||
    (effectiveUser as any)?.department === 'gerencia' ||
    (effectiveUser as any)?.department === 'diretoria' ||
    effectiveSectors.includes('gerencia') ||
    effectiveSectors.includes('diretoria') ||
    ((effectiveUser as any)?.roleTitle || '').toLowerCase().includes('geren') ||
    ((effectiveUser as any)?.roleTitle || '').toLowerCase().includes('direto') ||
    (effectiveUser as any)?.isDev ||
    canManageCommercial(effectiveUser as any)
  );

  const isCloserLockedBySplit = isSplitActiveForLead && !isManagerOrMaster;

  const availableTags = useMemo(() => {
    const set = new Set<string>();
    (leadFunnel?.predefinedTags || []).forEach(t => { if (t) set.add(t.trim()); });
    const currentTags = (lead.tags || []).map(t => t.toLowerCase());
    return Array.from(set).filter(t => !currentTags.includes(t.toLowerCase()) && t.toLowerCase() !== 'indicação');
  }, [leadFunnel, lead.tags]);

  const closeAllDropdowns = () => {
    setIsTempDropdownOpen(false);
    setIsCreditCardDropdownOpen(false);
    setIsEventTypeDropdownOpen(false);
    setIsUrgencyDropdownOpen(false);
    setIsStageDropdownOpen(false);
    setExpandedFunnelId(null);
    setIsSdrDropdownOpen(false);
    setIsCloserDropdownOpen(false);
    setIsTagDropdownOpen(false);
    setShowCustomTagInput(false);
  };

  // Close dropdowns on outside click
  React.useEffect(() => {
    const handleGlobalClick = (e: MouseEvent) => {
      const target = e.target as HTMLElement;
      if (!target.closest('[data-inspector-dropdown]')) {
        closeAllDropdowns();
      }
    };
    window.addEventListener('mousedown', handleGlobalClick);
    return () => window.removeEventListener('mousedown', handleGlobalClick);
  }, []);

  // Currency mask helpers
  const formatCurrency = (val: number | string): string => {
    if (!val) return '';
    const num = typeof val === 'number' ? val : parseFloat(String(val).replace(/\./g, '').replace(',', '.'));
    if (isNaN(num) || num === 0) return '';
    return new Intl.NumberFormat('pt-BR').format(num);
  };

  const maskCurrencyInput = (raw: string): string => {
    const digits = raw.replace(/\D/g, '');
    if (!digits) return '';
    const num = parseInt(digits, 10);
    return new Intl.NumberFormat('pt-BR').format(num);
  };

  // Local draft states to prevent typing lag and save on blur
  const [draftName, setDraftName] = useState(lead.name || '');
  const [draftPhone, setDraftPhone] = useState(phoneView(lead.phone));
  const [draftEmail, setDraftEmail] = useState(lead.email || '');
  const [draftNeighborhood, setDraftNeighborhood] = useState(lead.neighborhood || '');
  const [draftAddress, setDraftAddress] = useState(lead.address || '');
  const [draftBirthday, setDraftBirthday] = useState(lead.birthday || lead.debutanteBirthDate || '');
  const [draftCpf, setDraftCpf] = useState(lead.cpf || '');
  const [draftEstimatedGuests, setDraftEstimatedGuests] = useState<string>(lead.estimatedGuests ? String(lead.estimatedGuests) : '');
  const [draftDealValue, setDraftDealValue] = useState<string>(() => {
    const val = lead.dealValue || lead.estimatedBudget || 0;
    return val > 0 ? formatCurrency(val) : '';
  });
  const [draftEventYear, setDraftEventYear] = useState<string>(() => {
    if (lead.eventYear) return String(lead.eventYear);
    if (lead.eventDate) return String(new Date(lead.eventDate + 'T12:00:00').getFullYear());
    return '';
  });
  const [draftDecisionMakers, setDraftDecisionMakers] = useState<string>(lead.decisionMakers || '');
  const [draftDownPayment, setDraftDownPayment] = useState<string>(() => lead.downPayment ? formatCurrency(lead.downPayment) : '');
  const [draftInstallments, setDraftInstallments] = useState<string>(() => lead.installments ? String(lead.installments) : '');
  const [draftProfession, setDraftProfession] = useState<string>(lead.profession || '');
  const [draftDesiredPeriod, setDraftDesiredPeriod] = useState<string>(lead.desiredPeriod || '');
  const [draftPackageSold, setDraftPackageSold] = useState<string>(lead.packageSold || lead.interestService || '');
  const [draftPaymentMethod, setDraftPaymentMethod] = useState<string>(lead.paymentMethod || '');

  // Helper visual para verificar e aplicar estilo em campo faltante para Ganho
  const isFieldMissing = (fieldKey: string) => {
    return (shouldHighlightMissing && missingFieldKeys.has(fieldKey)) || (forcedMissing.has(fieldKey) && !LEAD_FIELD_BY_KEY[fieldKey]?.isFilled(lead));
  };

  const getMissingHighlightStyle = (fieldKey: string, customBase?: React.CSSProperties): React.CSSProperties => {
    if (!isFieldMissing(fieldKey)) return customBase || {};
    return {
      ...(customBase || {}),
      border: '1.5px solid #EF4444',
      borderRadius: '6px',
      backgroundColor: 'rgba(239, 68, 68, 0.08)',
      boxShadow: '0 0 0 2px rgba(239, 68, 68, 0.25)',
      padding: '2px 6px',
      transition: 'background-color 0.2s ease, border-color 0.2s ease, color 0.2s ease, box-shadow 0.2s ease, opacity 0.2s ease, transform 0.2s ease',
    };
  };

  // Dynamic optional fields toggle
  const [showEmailField, setShowEmailField] = useState(false);
  const [showCpfField, setShowCpfField] = useState(false);
  const [showNeighborhoodField, setShowNeighborhoodField] = useState(false);
  const [showAddressField, setShowAddressField] = useState(false);

  React.useEffect(() => {
    setDraftName(lead.name || '');
    setDraftPhone(phoneView(lead.phone));
    setDraftEmail(lead.email || '');
    setDraftNeighborhood(lead.neighborhood || '');
    setDraftAddress(lead.address || '');
    setDraftBirthday(lead.birthday || lead.debutanteBirthDate || '');
    setDraftCpf(lead.cpf || '');
    setDraftEstimatedGuests(lead.estimatedGuests ? String(lead.estimatedGuests) : '');
    const val = lead.dealValue || lead.estimatedBudget || 0;
    setDraftDealValue(val > 0 ? formatCurrency(val) : '');
    setDraftEventYear(lead.eventYear ? String(lead.eventYear) : (lead.eventDate ? String(new Date(lead.eventDate + 'T12:00:00').getFullYear()) : ''));
    setDraftDecisionMakers(lead.decisionMakers || '');
    setDraftDownPayment(lead.downPayment ? formatCurrency(lead.downPayment) : '');
    setDraftInstallments(lead.installments ? String(lead.installments) : '');
    setDraftProfession(lead.profession || '');
    setDraftDesiredPeriod(lead.desiredPeriod || '');
    setDraftPackageSold(lead.packageSold || lead.interestService || '');
    setDraftPaymentMethod(lead.paymentMethod || '');
    setIsOutcomeUnlocked(false);
    setShowEmailField(false);
    setShowCpfField(false);
    setShowNeighborhoodField(false);
    setShowAddressField(false);
  }, [lead.id, lead.name, lead.phone, lead.email, lead.neighborhood, lead.address, lead.birthday, lead.debutanteBirthDate, lead.cpf, lead.estimatedGuests, lead.dealValue, lead.estimatedBudget, lead.eventYear, lead.decisionMakers, lead.downPayment, lead.installments, lead.profession, lead.desiredPeriod, lead.packageSold, lead.interestService, lead.paymentMethod, lead.eventDate]);


  const leadVenue = venues.find(v => v.id === lead.venueId);
  const leadSource = lead.sourceId ? sources.find(s => s.id === lead.sourceId) : undefined;
  // Chip da ultima mensagem enviada pelo sistema: so e destacado quando difere do chip da origem
  const lastSentSourceId = lastSystemSentSourceId(lead.activities);
  const lastSentSource = lastSentSourceId && lastSentSourceId !== lead.sourceId ? sources.find(s => s.id === lastSentSourceId) : undefined;
  const sdrCollab = lead.sdrId ? collaborators.find(c => c.id === lead.sdrId) : undefined;
  // lead com o agente (assumido): a ficha mostra a foto do agente no lugar do SDR de apoio
  const agentSnapForSdr = useAgentSnapshot();
  const leadAgentState = agentSnapForSdr.states.get(lead.id);
  const ownerAgent = isAgentLead(leadAgentState) ? agentSnapForSdr.agents.find(a => a.id === leadAgentState!.agent_id) : undefined;

  const canAccessPostSale = isUserDirector(effectiveUser) || effectiveUser?.role === 'admin' || effectiveUser?.role === 'pos_venda' || (effectiveUser as any)?.sectors?.includes('pos_venda');

  const commercialCollaborators = useMemo(() => {
    // só quem é da unidade do lead
    return collaboratorsOfVenues(collaborators, lead.venueId).filter(c => {
      if (!c.active) return false;
      if ((c as any).isDev) return false;
      if (c.role === 'financeiro' || c.department === 'financeiro') return false;
      if (c.role === 'master' || c.role === 'admin') return true;
      return isCommercialCollaborator(c as any);
    });
  }, [collaborators, lead.venueId]);

  const sdrList = useMemo(() => {
    const teamIds = leadFunnel?.teamMemberIds || (leadFunnel as any)?.duplicateRuleConfig?._teamMemberIds || [];
    if (Array.isArray(teamIds) && teamIds.length > 0) {
      const configured = commercialCollaborators.filter(c => teamIds.includes(c.id));
      if (configured.length > 0) return configured;
    }
    return commercialCollaborators;
  }, [commercialCollaborators, leadFunnel]);

  const closerList = useMemo(() => {
    const fCloserIds = leadFunnel?.closerIds || (leadFunnel as any)?.duplicateRuleConfig?._closerIds || [];
    if (Array.isArray(fCloserIds) && fCloserIds.length > 0) {
      const configured = commercialCollaborators.filter(c => fCloserIds.includes(c.id));
      if (configured.length > 0) return configured;
    }
    const leadAgendaCfg = venueAgendaConfigs.find(vc => vc.venueId === lead.venueId);
    const vCloserIds = leadAgendaCfg?.closerIds || [];
    if (vCloserIds.length > 0) {
      const configured = commercialCollaborators.filter(c => vCloserIds.includes(c.id));
      if (configured.length > 0) return configured;
    }
    return commercialCollaborators;
  }, [commercialCollaborators, leadFunnel, venueAgendaConfigs, lead.venueId]);

  const isReferralLead = useMemo(() => {
    const hasReferralFlag = lead.source === 'indicacao' || Boolean((lead as any).referralCode);
    const hasValidDebutante = Boolean(
      (lead.debutanteId && lead.debutanteId.trim() !== '' && lead.debutanteId !== 'none') ||
      (lead.debutanteName && !['Indicação Externa', 'WhatsApp Direto', 'teste', 'Sem indicação', 'Direto', 'Lead sem nome'].includes(lead.debutanteName.trim()))
    );
    return isReferralsOn() && hasReferralFlag && hasValidDebutante;
  }, [lead.source, (lead as any).referralCode, lead.debutanteId, lead.debutanteName]);

  const originTag = useMemo(() => {
    if (isReferralLead) return 'Indicação';
    if (lead.fromTraffic) return lead.subSource ? `Tráfego / ${lead.subSource}` : 'Tráfego';
    if (lead.subSource) return `WhatsApp / ${lead.subSource}`;
    if (lead.source === 'whatsapp' || lead.sourceName?.toLowerCase().includes('whatsapp')) return 'WhatsApp';
    return lead.sourceName || lead.source || 'Entrada Direta';
  }, [isReferralLead, lead.fromTraffic, lead.subSource, lead.source, lead.sourceName]);

  // Verificação estrita de regra: No máximo 1 Aniversariante / Debutante por ficha
  const alreadyHasDebutanteOrAniversariante = useMemo(() => {
    const mainIsIt = lead.primaryContactRole === 'debutante' || lead.primaryContactRole === 'aniversariante';
    const subWithRole = (lead.contacts || []).find(c => c.role === 'debutante' || (c.role as any) === 'aniversariante');
    return {
      hasAny: mainIsIt || Boolean(subWithRole),
      mainIsIt,
      subContactId: subWithRole?.id,
      subRole: subWithRole?.role,
    };
  }, [lead.primaryContactRole, lead.contacts]);

  // Contato principal é o Decisor se nenhum subcontato estiver marcado e a relação dele já foi definida (e não for Debutante).
  // Lead recém-chegado (relação indefinida) não é decisor de nada.
  const hasMainRole = Boolean(lead.primaryContactRole && lead.primaryContactRole !== 'indefinido');
  const isMainDecisor = !(lead.contacts || []).some(c => c.isPrimaryDecisionMaker) && hasMainRole && lead.primaryContactRole !== 'debutante';

  // Contatos e homenageados na mesma seção: o grupo de quem decide vem em cima e, dentro dele, o decisor primeiro.
  // Ordem negativa: o que vem depois dos cartões (botão +, formulário) fica no lugar.
  const mainIsHonoree = HONOREE_ROLES.includes(String(lead.primaryContactRole || ''));
  const people = (lead.contacts || []).filter(c => !c.phoneOf);
  const decisorIsHonoree = (isMainDecisor && mainIsHonoree) || people.some(c => c.isPrimaryDecisionMaker && HONOREE_ROLES.includes(String(c.role)));
  const hasHonorees = mainIsHonoree || people.some(c => HONOREE_ROLES.includes(String(c.role)));
  const hasOthers = !mainIsHonoree || people.some(c => !HONOREE_ROLES.includes(String(c.role)));
  const groupOrder = (honoree: boolean) => (honoree === decisorIsHonoree ? -60 : -30);
  const contactOrder = (honoree: boolean, decisor: boolean) => groupOrder(honoree) + (decisor ? 1 : 2);

  // Estágios dinâmicos obtidos diretamente do Funil do Lead
  const funnelStages = useMemo(() => {
    let rawStages = withParentOutcomes(leadFunnel, funnels);
    if (rawStages.length === 0) {
      rawStages = [
        { id: 'new_lead', name: 'NOVO LEAD', color: '#60A5FA', icon: 'inbox' },
        { id: 'in_analysis', name: 'EM ANÁLISE', color: '#FBBF24', icon: 'clock' },
        { id: 'meeting_scheduled', name: 'VISITA AGENDADA', color: '#A78BFA', icon: 'calendar' },
        { id: 'contract_signed', name: 'GANHO', color: '#10B981', isWon: true, icon: 'dollar' },
        { id: 'lost', name: 'PERDIDO', color: '#EF4444', isLoss: true, icon: 'x-circle' },
      ];
    }
    if (leadFunnel?.isWonStageEnabled === false) {
      rawStages = rawStages.filter(s => !s.isWon && s.id !== 'contract_signed' && s.id !== 'deal_closed');
    }

    // Delimitação Estrita de Acesso por Colaborador: se a etapa tiver allowedCollaboratorIds configurado,
    // apenas os colaboradores autorizados visualizam e podem mover o lead para a etapa (Gerentes e Master têm acesso total irrestrito)
    if (!isManagerOrMaster && !isUserDirector(effectiveUser) && effectiveUser?.id) {
      rawStages = rawStages.filter(st => {
        if (!st.allowedCollaboratorIds || st.allowedCollaboratorIds.length === 0) return true;
        return st.allowedCollaboratorIds.includes(effectiveUser.id);
      });
    }

    return rawStages;
  }, [leadFunnel, funnels, isManagerOrMaster, effectiveUser]);

  const currentStageConfig = useMemo(() => {
    const effectiveStage = parentView ? parentView.stageId : (currentStageId || lead.stage);
    const matched = funnelStages.find(s => s.id === effectiveStage);
    if (matched) {
      const color = matched.color || '#3B82F6';
      return {
        label: matched.name,
        icon: matched.icon || matched.id,
        color,
        bg: `${color}18`,
        border: `${color}55`,
      };
    }
    const fallback = STAGE_CONFIGS[effectiveStage as CrmStage] || { label: effectiveStage, color: 'var(--brand, #3B82F6)', bg: 'rgba(var(--brand-rgb, 59, 130, 246),0.12)', border: 'var(--brand, #3B82F6)' };
    return {
      ...fallback,
      icon: (effectiveStage as string) || 'layers',
    };
  }, [funnelStages, currentStageId, lead.stage, parentView]);

  // ── DADOS DA JORNADA DO LEAD (MARCOS CRÍTICOS E TEMPO DE PERMANÊNCIA) ──
  const journeyData = useMemo(() => {
    const leadCreatedTime = new Date(lead.createdAt || (lead as any).created_at || lead.updatedAt || Date.now()).getTime();

    // 1. Compromissos vinculados (Visita e Degustação)
    const relatedAppointments = (appointments || []).filter(a =>
      a.leadId === lead.id ||
      (a.leadName && a.leadName.toLowerCase() === lead.name.toLowerCase()) ||
      Boolean(lead.phone && (a as any).phone && isPhoneMatch((a as any).phone, lead.phone)) ||
      Boolean(lead.phone && (a as any).leadPhone && isPhoneMatch((a as any).leadPhone, lead.phone))
    );

    // Visita Comercial Oficial
    const visitAppointment = relatedAppointments.find(a => (a as any).category === 'visit' || (a as any).type === 'visit');
    const visitTask = (lead.activities || []).find(a =>
      (a as any).customProperties?.commitmentType === 'visit' ||
      a.title?.toLowerCase().includes('visita agendada')
    );
    const hasVisit = Boolean(visitAppointment || visitTask);
    const visitDateStr = visitAppointment ? `${visitAppointment.date} às ${visitAppointment.time}` : (visitTask ? visitTask.timestamp : null);
    const visitTimestamp = visitAppointment ? new Date(`${visitAppointment.date}T${visitAppointment.time || '12:00'}`).getTime() : (visitTask ? new Date(visitTask.timestamp).getTime() : null);
    const daysToVisit = visitTimestamp ? Math.max(0, Math.round((visitTimestamp - leadCreatedTime) / (1000 * 60 * 60 * 24))) : null;

    // Degustação Gastronômica Oficial
    const tastingAppointment = relatedAppointments.find(a => (a as any).category === 'tasting' || (a as any).type === 'tasting');
    const tastingTask = (lead.activities || []).find(a =>
      (a as any).customProperties?.commitmentType === 'tasting' ||
      a.title?.toLowerCase().includes('degustação agendada')
    );
    const hasTasting = Boolean(tastingAppointment || tastingTask);
    const tastingDateStr = tastingAppointment ? `${tastingAppointment.date} às ${tastingAppointment.time}` : (tastingTask ? tastingTask.timestamp : null);
    const tastingTimestamp = tastingAppointment ? new Date(`${tastingAppointment.date}T${tastingAppointment.time || '12:00'}`).getTime() : (tastingTask ? new Date(tastingTask.timestamp).getTime() : null);
    const daysToTasting = tastingTimestamp ? Math.max(0, Math.round((tastingTimestamp - leadCreatedTime) / (1000 * 60 * 60 * 24))) : null;

    // Fechamento Comercial (Venda)
    const isWon = lead.stage === 'contract_signed' || Boolean(lead.isClient) || Boolean((lead as any).status === 'won') || Boolean((lead as any).isWon);
    const isLost = lead.stage === 'lost' || Boolean((lead as any).status === 'lost') || Boolean((lead as any).isLost);
    const wonActivity = (lead.activities || []).find(a =>
      a.type === 'status_change' && (a.text?.toLowerCase().includes('ganho') || a.title?.toLowerCase().includes('venda'))
    );
    const wonTimestamp = isWon ? (wonActivity ? new Date(wonActivity.timestamp).getTime() : new Date(lead.updatedAt || Date.now()).getTime()) : null;
    const daysToClose = wonTimestamp ? Math.max(0, Math.round((wonTimestamp - leadCreatedTime) / (1000 * 60 * 60 * 24))) : null;
    const activePipelineDays = Math.max(0, Math.round((Date.now() - leadCreatedTime) / (1000 * 60 * 60 * 24)));

    // 2. Trajetória de Etapas e Permanência
    const targetFunnel = (funnels || []).find(f => f.id === lead.funnelId) || funnels?.[0];
    const getStageName = (sId: string, customFunnelId?: string) => {
      const fn = customFunnelId ? ((funnels || []).find(f => f.id === customFunnelId) || targetFunnel) : targetFunnel;
      const stageObj = fn?.stages?.find((s: any) => s.id === sId);
      return stageObj?.name || CRM_STAGE_LABELS[sId] || sId;
    };

    const formatDuration = (ms: number): string => {
      const totalMinutes = Math.max(1, Math.floor(ms / (1000 * 60)));
      const totalHours = Math.floor(totalMinutes / 60);
      const days = Math.floor(totalHours / 24);
      const remHours = totalHours % 24;
      const remMinutes = totalMinutes % 60;

      if (days >= 1) {
        return remHours > 0
          ? `${days} ${days === 1 ? 'dia' : 'dias'} e ${remHours}h`
          : `${days} ${days === 1 ? 'dia' : 'dias'}`;
      }
      if (totalHours >= 1) {
        return remMinutes > 0 ? `${totalHours}h ${remMinutes}m` : `${totalHours}h`;
      }
      return `${remMinutes}m`;
    };

    const stageChanges = (lead.activities || [])
      .filter(a => (a.type as string) === 'stage_change' || a.type === 'status_change' || (a.type === 'creation' && (a as any).stage))
      .sort((a, b) => new Date(a.timestamp).getTime() - new Date(b.timestamp).getTime());

    interface StageJourneyItem {
      funnelName: string;
      stageId: string;
      stageName: string;
      enteredAt: string;
      exitedAt?: string;
      durationDays: number;
      durationFormatted: string;
      isCurrent: boolean;
    }

    const stageItems: StageJourneyItem[] = [];

    if (stageChanges.length > 0) {
      for (let i = 0; i < stageChanges.length; i++) {
        const cur = stageChanges[i];
        const next = stageChanges[i + 1];
        const enteredTime = new Date(cur.timestamp).getTime();
        const exitedTime = next ? new Date(next.timestamp).getTime() : Date.now();
        const diffMs = Math.max(0, exitedTime - enteredTime);
        const durationDays = Math.max(1, Math.round(diffMs / (1000 * 60 * 60 * 24)));
        const durationFormatted = formatDuration(diffMs);

        // Resolução inteligente do nome real da etapa (nunca mostrar 'Etapa Alterada')
        let resolvedStageName = '';
        if (cur.metadata?.toStageName) {
          resolvedStageName = cur.metadata.toStageName;
        } else if (cur.text) {
          const match = cur.text.match(/para\s+"([^"]+)"/i);
          if (match && match[1]) resolvedStageName = match[1];
        }

        const sId = (cur as any).stage || cur.metadata?.toStage || (!next ? lead.stage : '');
        if (!resolvedStageName) {
          if (sId && sId !== 'Etapa Alterada' && sId !== 'Etapa alterada' && sId !== 'status_change') {
            resolvedStageName = getStageName(sId);
          } else if (!next) {
            resolvedStageName = getStageName(lead.stage);
          } else {
            resolvedStageName = 'Etapa do Funil';
          }
        }

        const resolvedFunnelName = cur.metadata?.funnelName ||
          (cur.metadata?.funnelId && (funnels || []).find(f => f.id === cur.metadata?.funnelId)?.name) ||
          targetFunnel?.name || 'Funil Comercial';

        stageItems.push({
          funnelName: resolvedFunnelName,
          stageId: sId || 'stage',
          stageName: resolvedStageName,
          enteredAt: cur.timestamp,
          exitedAt: next ? next.timestamp : undefined,
          durationDays,
          durationFormatted,
          isCurrent: !next,
        });
      }
    } else {
      const diffMs = Math.max(0, Date.now() - leadCreatedTime);
      const durationDays = Math.max(1, Math.round(diffMs / (1000 * 60 * 60 * 24)));
      stageItems.push({
        funnelName: targetFunnel?.name || 'Funil Comercial',
        stageId: lead.stage,
        stageName: getStageName(lead.stage),
        enteredAt: lead.createdAt || new Date().toISOString(),
        durationDays,
        durationFormatted: formatDuration(diffMs),
        isCurrent: true,
      });
    }

    return {
      leadCreatedTime,
      activePipelineDays,
      hasVisit,
      visitAppointment,
      visitDateStr,
      daysToVisit,
      hasTasting,
      tastingAppointment,
      tastingDateStr,
      daysToTasting,
      isWon,
      isLost,
      daysToClose,
      stageItems,
      targetFunnel,
    };
  }, [lead, appointments, funnels]);

  const handleSelectStage = (newStageId: string) => {
    if (readOnly) return;

    // Trava de segurança: Colaboradores sem autorização para a etapa não podem mover o lead para ela
    if (!isManagerOrMaster && !funnelStages.some(s => s.id === newStageId)) {
      toast.error('Acesso Restrito: Você não possui autorização para mover leads para esta etapa.');
      return;
    }

    const isBlockedEntry = (newStageId === 'new_lead' || newStageId === 'onboarding') && lead.stage !== 'new_lead' && (lead.stage as string) !== 'onboarding';
    if (isBlockedEntry) {
      toast.warning('Regra do CRM: A etapa "NOVO LEAD" é exclusivamente para entrada. Leads que avançaram não podem retornar para ela.');
      return;
    }

    const targetStageConfig = funnelStages.find(s => s.id === newStageId);
    const isTargetWon = Boolean(
      targetStageConfig?.isWon === true ||
      newStageId === 'contract_signed' ||
      newStageId === 'deal_closed' ||
      newStageId === 'contrato_fechado' ||
      newStageId === 'ganho'
    );

    if (isTargetWon) {
      setIsCloseDealModalOpen(true);
      setIsStageDropdownOpen(false);
      return;
    }

    if (parentView) {
      // Vendo pelo funil principal: a etapa escolhida é do principal, então o lead sai do subfunil.
      // Sem dizer o quadro, o subfunil (que tem etapas com os mesmos códigos) ficava com o lead.
      updateLeadStage(lead.id, newStageId as CrmStage, undefined, parentView.parent.id);
    } else if (onStageChange) {
      onStageChange(newStageId as CrmStage);
    } else {
      updateLeadStage(lead.id, newStageId as CrmStage);
    }

    // Gatilho de Automação: Agendamento Automático
    const scheduleTrigger = targetStageConfig?.triggers?.find(t => t.type === 'open_schedule');
    if (scheduleTrigger || targetStageConfig?.isMeetingStage) {
      const initialType: CommercialCommitmentType = scheduleTrigger?.scheduleType && scheduleTrigger.scheduleType !== 'any' ? scheduleTrigger.scheduleType : 'visit';
      // Já tem esse compromisso marcado para daqui para frente: não abre a tela de novo
      const checkTypes = scheduleTrigger?.scheduleType === 'any' ? ['visit', 'tasting'] : [initialType];
      void appointmentService.hasUpcomingBooking(lead.id, checkTypes).then(already => { if (!already) handleRequestSchedule(initialType); });
    }

    setIsStageDropdownOpen(false);
  };

  const currentStageIndex = useMemo(() => {
    const idx = funnelStages.findIndex(s => s.id === uiStage);
    return idx >= 0 ? idx : 0;
  }, [funnelStages, uiStage]);

  const isFunnelPostSale = useCallback((f: any) => Boolean(
    f?.isPostSale ||
    f?.category === 'Pós-Venda' ||
    f?.category === 'pos_venda'
  ), []);

  const currentIsPostSale = Boolean(isPostSale || isFunnelPostSale(leadFunnel));

  // Funis visíveis para o usuário, separando estritamente Comercial de Pós-Venda
  const otherVisibleFunnels = useMemo(() => {
    return funnels.filter(f => {
      // Ignora o funil atual (as etapas dele já estão no topo)
      if (f.id === leadFunnel?.id || f.name === leadFunnel?.name) return false;

      // Isolamento estrito: Comercial nunca vê Pós-Venda e vice-versa
      const fPostSale = isFunnelPostSale(f);
      if (currentIsPostSale) {
        if (!fPostSale) return false;
      } else {
        if (fPostSale) return false;
      }

      // Restrição estrita: Apenas funis da mesma casa de festa do lead (ou 'all')
      if (lead.venueId && lead.venueId !== 'all') {
        const funnelVenueIds = Array.isArray((f as any).venueIds) ? (f as any).venueIds : [f.venueId];
        const sharedVenues = (f as any).sharedVenueIds || (f as any).shared_venue_ids || [];
        const allAssociatedVenues = [...funnelVenueIds, ...sharedVenues];
        const belongsToLeadVenue = allAssociatedVenues.some((vId: string) => vId === 'all' || vId === lead.venueId);
        if (!belongsToLeadVenue) return false;
      }

      // Restrição de unidade para colaboradores comuns
      if (!isUserDirector(currentUser) && currentUser?.role !== 'admin') {
        const userVenueIds = (currentUser as any)?.venueIds || [];
        if (userVenueIds.length > 0 && f.venueId && f.venueId !== 'all') {
          const funnelVenueIds = Array.isArray((f as any).venueIds) ? (f as any).venueIds : [f.venueId];
          const hasAccess = funnelVenueIds.some((vId: string) => vId === 'all' || userVenueIds.includes(vId));
          if (!hasAccess) return false;
        }
      }

      return true;
    });
  }, [funnels, leadFunnel, currentIsPostSale, isFunnelPostSale, currentUser, lead.venueId]);

  // ICP / MQL Questions específicas vinculadas a este Funil + Casa de Festas (Negócio)
  const venueMqlQuestions = useMemo(() => {
    if (!mqlQuestions || mqlQuestions.length === 0) return [];

    // Pergunta deve estar vinculada à casa deste lead (ou all) E ao funil deste lead (ou all)
    return mqlQuestions.filter(q => {
      // Funil sem MQL vinculado = sem MQL (nem barra, nem aba): o funil do lead precisa estar no vinculo do formato
      const matchesFunnel = !!lead.funnelId && (q.funnelId === lead.funnelId || !!q.funnelIds?.includes(lead.funnelId));
      const matchesVenue = (q.venueId && (q.venueId === lead.venueId || (q.venueId === 'all' && (!q.venueIds || q.venueIds.length === 0)))) ||
        (q.venueIds && q.venueIds.length > 0 && q.venueIds.includes(lead.venueId));
      return matchesFunnel && matchesVenue;
    });
  }, [mqlQuestions, lead.funnelId, lead.venueId]);

  // Current MQL state
  const [mqlAnswers, setMqlAnswers] = useState<Record<string, string>>(lead.mqlAnswers || {});

  // MQL da epoca: se o lead ja foi respondido, usa a copia congelada (snapshot) das perguntas.
  // Assim editar ou apagar o MQL depois nao muda a nota nem a ficha de leads ja respondidos.
  const activeMqlQuestions = useMemo<MqlSnapshotQuestion[]>(
    () => (lead.mqlSnapshot?.questions && lead.mqlSnapshot.questions.length > 0 ? lead.mqlSnapshot.questions : venueMqlQuestions),
    [lead.mqlSnapshot, venueMqlQuestions],
  );
  const mqlIsFrozen = Boolean(lead.mqlSnapshot?.questions?.length);
  // O MQL atual do funil mudou desde que este lead foi respondido?
  const mqlHasNewerVersion = mqlIsFrozen && venueMqlQuestions.length > 0 && (
    venueMqlQuestions.length !== activeMqlQuestions.length
    || venueMqlQuestions.some(q => {
      const old = activeMqlQuestions.find(o => o.id === q.id);
      return !old || old.title !== q.title || JSON.stringify(old.options.map(o => [o.id, o.label, o.points])) !== JSON.stringify(q.options.map(o => [o.id, o.label, o.points]));
    })
  );

  // Calculate MQL dynamically (com suporte a estado Indefinido quando nada for marcado)
  const mqlResult = useMemo(() => {
    const computed = computeMqlScore(activeMqlQuestions, mqlAnswers);
    if (!computed) {
      if (typeof lead.mqlScore === 'number' && lead.mqlScore > 0 && lead.mqlAnswers && Object.keys(lead.mqlAnswers).length > 0) {
        return { score: lead.mqlScore, level: lead.mqlLevel || mqlLevelFromScore(lead.mqlScore), isDefined: true };
      }
      return { score: undefined, level: undefined, isDefined: false };
    }
    return { score: computed.score, level: computed.level, isDefined: true };
  }, [activeMqlQuestions, mqlAnswers, lead.mqlScore, lead.mqlLevel, lead.mqlAnswers]);

  const handleSelectMqlOption = (questionId: string, optionId: string) => {
    const updated = { ...mqlAnswers };
    // Toggle: Se já estava selecionada, desmarca a alternativa!
    if (updated[questionId] === optionId) {
      delete updated[questionId];
    } else {
      updated[questionId] = optionId;
    }
    setMqlAnswers(updated);

    const computed = computeMqlScore(activeMqlQuestions, updated);
    if (!computed) {
      // Quando nenhuma alternativa estiver selecionada: ICP torna-se Indefinido e o lead
      // volta a adotar o MQL atual do funil na proxima resposta.
      saveLeadMqlAnswers(lead.id, updated, undefined as any, undefined as any);
      updateLeadData(lead.id, { mqlSnapshot: null as any });
      return;
    }

    // Primeira resposta: grava o snapshot do MQL vigente. Depois dela o snapshot nao muda.
    const profileName = venueMqlQuestions.find(q => q.profileName)?.profileName;
    const profileId = venueMqlQuestions.find(q => q.profileId)?.profileId;
    const snapshot = mqlIsFrozen ? undefined : buildMqlSnapshot(venueMqlQuestions, { id: profileId, name: profileName });
    saveLeadMqlAnswers(lead.id, updated, computed.score, computed.level, snapshot);
  };

  // Troca o lead para o MQL atual do funil (descarta respostas e snapshot antigos)
  const handleUseCurrentMql = () => {
    setMqlAnswers({});
    saveLeadMqlAnswers(lead.id, {}, undefined as any, undefined as any);
    updateLeadData(lead.id, { mqlSnapshot: null as any });
  };

  // Trava de segurança para leads com resultado final (Ganho / Perdido)
  const isOutcomeStage = lead.stage === 'contract_signed' || lead.stage === 'lost';
  const effectiveReadOnly = Boolean(readOnly || (isOutcomeStage && !isOutcomeUnlocked));

  const handleUpdate = (updates: Partial<Lead>) => {
    if (effectiveReadOnly) return;
    // campo apagado chega como undefined, que o banco entende como "não mexer": grava vazio
    const next: Record<string, any> = { ...updates };
    Object.keys(next).forEach(k => {
      if (next[k] !== undefined) return;
      if (CLEARABLE_TEXT.includes(k)) next[k] = '';
      else if (CLEARABLE_NUMBER.includes(k)) next[k] = null;
    });
    updateLeadData(lead.id, next as Partial<Lead>);
  };

  const handleDirectWhatsApp = (phone: string) => {
    const clean = phone.replace(/\D/g, '');
    if (!clean) return;
    const fullNum = normalizeWhatsAppNumber(phone);
    window.open(`https://wa.me/${fullNum}`, '_blank');
  };

  const executeAddContact = (contactData: {
    name: string;
    phone?: string;
    email?: string;
    cpf?: string;
    address?: string;
    role: LeadContactRole;
    birthday?: string;
    eventDate?: string;
  }) => {
    const contact: LeadContact = {
      id: `cnt_${Date.now()}`,
      name: contactData.name.trim(),
      phone: contactData.phone?.trim() || '',
      email: contactData.email?.trim() || undefined,
      cpf: contactData.cpf?.trim() || undefined,
      address: contactData.address?.trim() || undefined,
      role: contactData.role,
      birthday: contactData.birthday || undefined,
      eventDate: contactData.eventDate || undefined,
      isPrimaryDecisionMaker: false,
    };

    const author = currentUser?.name || 'Administrador';
    const authorId = currentUser?.id;
    const authorAvatar = currentUser?.avatarUrl;

    const newContactActivity: LeadActivity = {
      id: generateUuid(),
      leadId: lead.id,
      timestamp: new Date().toISOString(),
      type: 'note',
      title: 'Contato Vinculado Adicionado',
      text: `Contato vinculado adicionado no dia ${new Date().toLocaleDateString('pt-BR')}, com o nome "${contactData.name.trim()}" (${CONTACT_ROLE_LABELS[contactData.role] || contactData.role})${contactData.phone ? ` e telefone ${contactData.phone.trim()}` : ''} por ${author}.`,
      authorName: author,
      authorId,
      authorAvatarUrl: authorAvatar,
    };

    const updates: Partial<Lead> = {
      contacts: [...(lead.contacts || []), contact],
      activities: [...(lead.activities || []), newContactActivity],
    };

    if (contactData.role === 'aniversariante' || contactData.role === 'debutante') {
      if (contactData.birthday && !lead.birthday) {
        updates.birthday = contactData.birthday;
        updates.debutanteBirthDate = contactData.birthday;
      }
      if (contactData.eventDate && !lead.eventDate) {
        updates.eventDate = contactData.eventDate;
        updates.partyDate = contactData.eventDate;
      }
    }

    handleUpdate(updates);

    // Dependente: vira contato (ou reconhece o existente), entra no grupo familiar nos dois sentidos
    // e aparece tambem nas fichas de pos-venda geradas deste lead
    if (isDependentRole(contactData.role) && contact.phone) {
      void linkDependentFromFicha({
        masterId: currentUser?.masterId || currentUser?.id,
        parentContactId: lead.contactId,
        parentPhone: lead.phone,
        member: contact,
        venueId: lead.venueId,
      }).then(outcome => {
        if (outcome === 'created') toast.success('Dependente criado como contato e vinculado ao grupo familiar.');
        else if (outcome === 'existing') toast.success('Contato já existente reconhecido e vinculado ao grupo familiar (nos dois sentidos).');
      });
      (clients || [])
        .filter(c => c.commercialLeadId === lead.id || c.originalLeadId === lead.id)
        .forEach(c => {
          if ((c.contacts || []).some(x => x.phone && isPhoneMatch(x.phone, contact.phone))) return;
          updateClient(c.id, { contacts: [...(c.contacts || []), { ...contact, role: 'dependent' }] });
        });
    }

    setNewContactName('');
    setNewContactPhone('');
    setNewContactEmail('');
    setNewContactCpf('');
    setNewContactAddress('');
    setNewContactBirthday('');
    setNewContactEventDate('');
    setIsAddingContact(false);
  };

  // Numero repetido DENTRO do proprio lead (decisor, debutante, mae, pai, outros contatos): bloqueia, sem opcao de salvar
  const newContactPhoneConflict = findPhoneConflict(newContactPhone, collectPhoneHolders(lead));

  const handleAddSubContact = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newContactName.trim()) return;
    if (newContactPhoneConflict) {
      toast.error(duplicatePhoneMessage(newContactPhoneConflict, 'lead'));
      return;
    }

    const trimmedPhone = sanitizeBrazilianPhone(newContactPhone);
    if (trimmedPhone) {
      const holdsPhone = (l: Lead) => l.id !== lead.id && (
        (l.phone && isPhoneMatch(l.phone, trimmedPhone)) ||
        (l.contacts || []).some(c => c.phone && isPhoneMatch(c.phone, trimmedPhone))
      );
      // O mesmo contato pode ser lead em vários funis: só é conflito dentro do MESMO funil.
      const conflict = (leads || []).find(l => holdsPhone(l) && l.funnelId === lead.funnelId);
      if (!conflict) {
        // Só unidades que compartilham Contatos com a deste lead (unidade isolada não revela que o contato existe)
        const contactSharedVenueIds = lead.venueId ? expandSharedVenueIds(venueShareMembership, [lead.venueId], 'contacts') : [];
        const otherFunnelNames = Array.from(new Set((leads || [])
          .filter(l => holdsPhone(l) && l.funnelId !== lead.funnelId && Boolean(l.venueId) && contactSharedVenueIds.includes(l.venueId as string))
          .map(l => funnels.find(f => f.id === l.funnelId)?.name)
          .filter(Boolean)));
        if (otherFunnelNames.length > 0) {
          toast.info(`Este WhatsApp também está em: ${otherFunnelNames.join(', ')}.`);
        }
      }

      // O número é o principal de outro lead deste funil: é a mesma negociação, então unifica (não transfere o número)
      if (conflict?.phone && isPhoneMatch(conflict.phone, trimmedPhone)) {
        setLinkRequest({ other: conflict });
        return;
      }

      if (conflict) {
        setDuplicateConflict({
          phone: trimmedPhone,
          existingLead: conflict,
          target: 'subcontact',
          contactDraft: {
            name: newContactName.trim(),
            phone: trimmedPhone,
            email: newContactEmail.trim() || undefined,
            cpf: newContactCpf.trim() || undefined,
            address: newContactAddress.trim() || undefined,
            role: newContactRole,
            birthday: newContactBirthday || undefined,
            eventDate: newContactEventDate || undefined,
          } as any
        });
        return;
      }
    }

    executeAddContact({
      name: newContactName.trim(),
      phone: trimmedPhone || undefined,
      email: newContactEmail.trim() || undefined,
      cpf: newContactCpf.trim() || undefined,
      address: newContactAddress.trim() || undefined,
      role: newContactRole,
      birthday: newContactBirthday || undefined,
      eventDate: newContactEventDate || undefined,
    });
  };

  // Numero extra da mesma pessoa (principal ou um contato da ficha): so mais uma forma de falar com ela
  const extraPhonesOf = (ownerId: string) => (lead.contacts || []).filter(c => c.phoneOf === ownerId);

  const handleAddExtraPhone = (ownerId: string, ownerName: string, raw: string): boolean => {
    const phone = sanitizeBrazilianPhone(raw);
    if (phone.replace(/\D/g, '').length < 10) { toast.error('Informe o número com DDD.'); return false; }
    const inside = findPhoneConflict(phone, collectPhoneHolders(lead));
    if (inside) { toast.error(duplicatePhoneMessage(inside, 'lead')); return false; }
    const other = (leads || []).find(l => l.id !== lead.id && l.funnelId === lead.funnelId && !l.linkedParentId && (
      Boolean(l.phone && isPhoneMatch(l.phone, phone)) || (l.contacts || []).some(c => c.phone && isPhoneMatch(c.phone, phone))
    ));
    if (other) {
      if (ownerId === 'main' && other.phone && isPhoneMatch(other.phone, phone)) {
        setLinkRequest({ other });
        return true;
      }
      toast.error(`Este número está na ficha "${other.name}". Junte as fichas antes em "Vincular leads".`);
      return false;
    }
    handleUpdate({ contacts: [...(lead.contacts || []), { id: generateUuid(), name: ownerName, phone, role: 'outro', roleCustomName: 'Outro número', phoneOf: ownerId }] });
    return true;
  };

  // Número extra: editar ou apagar (campo vazio)
  const handleChangeExtraPhone = (contactId: string, raw: string): boolean => {
    const extra = (lead.contacts || []).find(c => c.id === contactId);
    if (!extra) return false;
    if (!raw.replace(/\D/g, '')) {
      // número que veio de outra ficha: apagar é desvincular (tem a própria confirmação)
      if (extra.linkedLeadId) { handleRemoveSubContact(contactId); return false; }
      if (!window.confirm('Deseja apagar este número?')) return false;
      handleUpdate({ contacts: (lead.contacts || []).filter(c => c.id !== contactId) });
      return true;
    }
    const phone = sanitizeBrazilianPhone(raw);
    if (phone.replace(/\D/g, '').length < 10) { toast.error('Informe o número com DDD.'); return false; }
    const inside = findPhoneConflict(phone, collectPhoneHolders(lead), contactId);
    if (inside) { toast.error(duplicatePhoneMessage(inside, 'lead')); return false; }
    handleUpdate({ contacts: (lead.contacts || []).map(c => c.id === contactId ? { ...c, phone } : c) });
    return true;
  };

  // WhatsApp 1 de um contato apagado: o 2 assume; sem outro número, a pessoa vira pré-cadastro
  const handleClearContactPhone = (contact: LeadContact): boolean => {
    if (!window.confirm('Deseja apagar este número?')) return false;
    const next = extraPhonesOf(contact.id)[0];
    handleUpdate({
      contacts: (lead.contacts || []).filter(c => c.id !== next?.id).map(c => c.id === contact.id ? { ...c, phone: next?.phone || '' } : c),
    });
    return true;
  };

  // WhatsApp 1 do lead apagado. Sendo o único número da ficha, apagar é apagar o lead (só quem pode excluir lead).
  const handleClearMainPhone = (): boolean => {
    const next = extraPhonesOf('main')[0];
    if (next) {
      if (!window.confirm('Deseja apagar este número?')) return false;
      handleUpdate({ phone: next.phone, contacts: (lead.contacts || []).filter(c => c.id !== next.id) });
      return true;
    }
    if ((lead.contacts || []).some(c => String(c.phone || '').replace(/\D/g, '').length >= 8)) {
      if (!window.confirm('Deseja apagar este número?')) return false;
      handleUpdate({ phone: '' });
      return true;
    }
    const closed = lead.stage === 'contract_signed' || (lead.stage as string) === 'deal_closed' || lead.stage === 'lost';
    const allowed = isUserDirector(currentUser) || currentUser?.role === 'admin' || Boolean(currentUser?.isDev);
    if (!allowed || closed) {
      toast.error(closed
        ? 'Este é o único número do lead, e leads ganhos ou perdidos não podem ser apagados.'
        : 'Este é o único número do lead. Apagá-lo apaga o lead, e você não tem permissão para isso.');
      return false;
    }
    if (!window.confirm('Ao apagar este número, você apagará este lead. Deseja continuar?')) return false;
    deleteLead(lead.id, 'Único número apagado na ficha');
    onClose?.();
    return true;
  };

  const handleMarkSamePerson = (contactId: string) => {
    if (!window.confirm('Este contato é o próprio cliente? Ele deixa de ser outra pessoa e o número passa a ser dele.')) return;
    handleUpdate({
      contacts: (lead.contacts || []).map(c => c.id === contactId
        ? { ...c, name: lead.name, role: 'outro' as LeadContactRole, roleCustomName: 'Outro número', phoneOf: 'main', isPrimaryDecisionMaker: false, contactId: undefined, contactCode: undefined, baseName: undefined }
        : c),
    });
  };

  const handleResolveDuplicateConflict = (confirmTransfer: boolean) => {
    if (!duplicateConflict) return;

    if (confirmTransfer) {
      const { phone, existingLead, target, contactDraft } = duplicateConflict;

      // Desvincula do lead existente anterior
      const isMainPhone = existingLead.phone && isPhoneMatch(existingLead.phone, phone);
      if (isMainPhone) {
        updateLeadData(existingLead.id, { phone: '' });
      } else {
        const cleanedContacts = (existingLead.contacts || []).filter(c => !c.phone || !isPhoneMatch(c.phone, phone));
        updateLeadData(existingLead.id, { contacts: cleanedContacts });
      }

      if (target === 'main') {
        handleUpdate({ phone });
        setDraftPhone(phone);
      } else if (target === 'subcontact' && contactDraft) {
        executeAddContact(contactDraft as any);
      }
    } else {
      if (duplicateConflict.target === 'main') {
        setDraftPhone(lead.phone || '');
      }
    }

    setDuplicateConflict(null);
  };

  // Designation of Decisor does NOT overwrite the Aniversariante's name or phone!
  const handleSetPrimaryDecisor = (contact: LeadContact) => {
    if (contact.role === 'debutante') {
      toast.warning('Atenção: A Debutante (15 Anos) não pode ser classificada como decisora legal do contrato.');
      return;
    }

    const updatedContacts = (lead.contacts || []).map(c => ({
      ...c,
      isPrimaryDecisionMaker: c.id === contact.id,
    }));

    const author = currentUser?.name || 'Administrador';
    const authorId = currentUser?.id;
    const authorAvatar = currentUser?.avatarUrl;

    const decisorActivity: LeadActivity = {
      id: generateUuid(),
      leadId: lead.id,
      timestamp: new Date().toISOString(),
      type: 'note',
      title: 'Decisor Principal Definido',
      text: `Decisor adicionado no dia ${new Date().toLocaleDateString('pt-BR')}, com o nome "${contact.name}" (${CONTACT_ROLE_LABELS[contact.role] || contact.role}) e número de telefone ${contact.phone} por ${author}.`,
      authorName: author,
      authorId,
      authorAvatarUrl: authorAvatar,
    };

    handleUpdate({
      contacts: updatedContacts,
      activities: [...(lead.activities || []), decisorActivity],
      ...(contact.cpf ? { cpf: contact.cpf } : {}),
      ...(contact.email ? { email: contact.email } : {}),
      ...(contact.address ? { address: contact.address } : {}),
      ...(contact.neighborhood ? { neighborhood: contact.neighborhood } : {}),
    });
  };

  const handleSetLeadAsDecisor = () => {
    if (lead.primaryContactRole === 'debutante') {
      toast.warning('Atenção: A Debutante (15 Anos) não pode ser classificada como decisora legal do contrato.');
      return;
    }

    const updatedContacts = (lead.contacts || []).map(c => ({
      ...c,
      isPrimaryDecisionMaker: false,
    }));

    const author = currentUser?.name || 'Administrador';
    const authorId = currentUser?.id;
    const authorAvatar = currentUser?.avatarUrl;

    const decisorActivity: LeadActivity = {
      id: generateUuid(),
      leadId: lead.id,
      timestamp: new Date().toISOString(),
      type: 'note',
      title: 'Decisor Principal Definido',
      text: `Contato principal "${lead.name}" definido como decisor do contrato no dia ${new Date().toLocaleDateString('pt-BR')}, telefone ${lead.phone || 'não informado'} por ${author}.`,
      authorName: author,
      authorId,
      authorAvatarUrl: authorAvatar,
    };

    handleUpdate({
      contacts: updatedContacts,
      ...(hasMainRole ? {} : { primaryContactRole: 'responsavel' as LeadContactRole }),
      activities: [...(lead.activities || []), decisorActivity],
    });
  };

  const handleRemoveSubContact = (contactId: string) => {
    const removedContact = (lead.contacts || []).find(c => c.id === contactId);
    // contato criado ao vincular outro lead: remover = desvincular (o lead volta ao funil com as mensagens dele)
    if (removedContact?.linkedLeadId) {
      if (!window.confirm(`Desvincular "${removedContact.name}"? O lead volta para o funil com as mensagens dele.`)) return;
      void unlinkLead(removedContact.linkedLeadId).then(err => { if (err) window.alert(err); });
      return;
    }
    const author = currentUser?.name || 'Administrador';
    const authorId = currentUser?.id;
    const authorAvatar = currentUser?.avatarUrl;

    const removeActivity: LeadActivity = {
      id: generateUuid(),
      leadId: lead.id,
      timestamp: new Date().toISOString(),
      type: 'note',
      title: 'Contato Vinculado Removido',
      text: `Contato "${removedContact?.name || 'Contato'}" removido por ${author}.`,
      authorName: author,
      authorId,
      authorAvatarUrl: authorAvatar,
    };

    handleUpdate({
      contacts: (lead.contacts || []).filter(c => c.id !== contactId && c.phoneOf !== contactId),
      activities: [...(lead.activities || []), removeActivity],
    });
  };

  const handleAddTag = () => {
    const clean = newTagInput.trim();
    if (!clean) return;
    const currentTags = lead.tags || [];
    if (!currentTags.includes(clean)) {
      handleUpdate({ tags: [...currentTags, clean] });
    }
    setNewTagInput('');
    setIsTagDropdownOpen(false);
    setShowCustomTagInput(false);
  };

  const handleRemoveTag = (tagToRemove: string) => {
    handleUpdate({ tags: (lead.tags || []).filter(t => t !== tagToRemove) });
  };

  const renderCustomFieldsForSection = (section: 'commercial' | 'contact' | 'event') => {
    if (!leadFunnel?.customFields || leadFunnel.customFields.length === 0) return null;

    const sectionFields = leadFunnel.customFields.filter(f => {
      if (section === 'commercial') return f.section === 'commercial' || (!f.section && f.section !== 'contact' && f.section !== 'event');
      return f.section === section;
    });

    if (sectionFields.length === 0) return null;

    return inSheetOrder(leadFunnel, sectionFields).map(field => renderCustomFieldRow(field));
  };

  const renderCustomFieldRow = (field: FunnelCustomField) => {
      const currentValue = lead.customFieldValues?.[field.id] ?? '';

      return (
        <div key={field.id} style={cardRowStyle}>
          <span style={{ ...cardLabelStyle, display: 'inline-flex', alignItems: 'center', gap: 4 }}>{field.label}<FieldHelp text={field.description} size={13} /></span>
          <div style={cardValueStyle}>
            {field.type === 'todo' ? (
              <label
                style={{ display: 'flex', alignItems: 'center', gap: '8px', cursor: 'pointer', fontSize: '0.8rem', color: 'var(--adm-text-title)' }}
                onClick={() => {
                  const updatedCustom = { ...(lead.customFieldValues || {}), [field.id]: !currentValue };
                  handleUpdate({ customFieldValues: updatedCustom });
                }}
              >
                <Checkbox checked={Boolean(currentValue)} />
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: '4px', fontSize: '0.76rem', color: Boolean(currentValue) ? '#10B981' : 'var(--adm-text-muted)' }}>
                  {Boolean(currentValue) ? (
                    <>
                      <CheckCircle2 size={13} color="#10B981" /> Sim
                    </>
                  ) : (
                    <>
                      <Clock size={13} color="var(--adm-text-muted)" /> Não
                    </>
                  )}
                </span>
              </label>
            ) : field.type === 'date' ? (
              <DateField
                value={currentValue}
                onClick={(e) => {
                  try { (e.target as any).showPicker?.(); } catch { }
                }}
                onChange={(e) => {
                  const updatedCustom = { ...(lead.customFieldValues || {}), [field.id]: e.target.value };
                  handleUpdate({ customFieldValues: updatedCustom });
                }}
                style={seamlessInputStyle}
                onFocus={(e) => { e.target.style.borderBottomColor = 'var(--adm-accent)'; }}
                onBlurCapture={(e) => { e.target.style.borderBottomColor = 'transparent'; }}
              />
            ) : field.type === 'long_text' ? (
              <LongTextField label={field.label} value={currentValue} placeholder={field.placeholder}
                onCommit={(v) => handleUpdate({ customFieldValues: { ...(lead.customFieldValues || {}), [field.id]: v } })} />
            ) : field.type === 'link' ? (
              <LinkField value={currentValue} aria-label={field.label} style={seamlessInputStyle}
                onCommit={(v) => handleUpdate({ customFieldValues: { ...(lead.customFieldValues || {}), [field.id]: v } })} />
            ) : field.type === 'money' ? (
              <MoneyField value={currentValue} aria-label={field.label} style={seamlessInputStyle}
                onCommit={(v) => handleUpdate({ customFieldValues: { ...(lead.customFieldValues || {}), [field.id]: v ?? '' } })} />
            ) : field.type === 'number' ? (
              <input
                type="number"
                placeholder={field.placeholder || '0'}
                value={currentValue}
                onChange={(e) => {
                  const updatedCustom = { ...(lead.customFieldValues || {}), [field.id]: Number(e.target.value) || 0 };
                  handleUpdate({ customFieldValues: updatedCustom });
                }}
                style={seamlessInputStyle}
                onFocus={(e) => { e.target.style.borderBottomColor = 'var(--adm-accent)'; }}
                onBlurCapture={(e) => { e.target.style.borderBottomColor = 'transparent'; }}
              />
            ) : field.type === 'select' ? (
              <Select
                value={currentValue}
                onChange={(e) => {
                  const updatedCustom = { ...(lead.customFieldValues || {}), [field.id]: e.target.value };
                  handleUpdate({ customFieldValues: updatedCustom });
                }}
                style={cardSelectStyle}
              >
                <option value="">Selecione...</option>
                {(field.options || []).map(opt => (
                  <option key={opt} value={opt}>{opt}</option>
                ))}
              </Select>
            ) : field.type === 'person' ? (
              <Select
                value={currentValue}
                onChange={(e) => handleUpdate({ customFieldValues: { ...(lead.customFieldValues || {}), [field.id]: e.target.value } })}
                style={cardSelectStyle}
              >
                <option value="">Selecione...</option>
                {[...new Set([...(currentValue ? [String(currentValue)] : []), ...[...sdrList, ...closerList].map((c: any) => c.name as string)])].map(name => (
                  <option key={name} value={name}>{name}</option>
                ))}
              </Select>
            ) : field.type === 'multi_select' ? (
              <div style={{ display: 'flex', alignItems: 'center', gap: '4px', flexWrap: 'wrap' }}>
                {(field.options || []).map(opt => {
                  const selectedArr = Array.isArray(currentValue) ? currentValue : (currentValue ? String(currentValue).split(',').map(s => s.trim()) : []);
                  const isSelected = selectedArr.includes(opt);
                  return (
                    <button
                      key={opt}
                      type="button"
                      onClick={() => {
                        const nextArr = isSelected ? selectedArr.filter(s => s !== opt) : [...selectedArr, opt];
                        const updatedCustom = { ...(lead.customFieldValues || {}), [field.id]: nextArr };
                        handleUpdate({ customFieldValues: updatedCustom });
                      }}
                      style={{
                        padding: '2px 8px',
                        borderRadius: '6px',
                        fontSize: '0.72rem',
                        fontWeight: isSelected ? 800 : 500,
                        background: isSelected ? 'rgba(var(--brand-rgb, 20, 169, 215), 0.15)' : 'var(--adm-bg-input)',
                        color: isSelected ? 'var(--brand, #14A9D7)' : 'var(--adm-text-muted)',
                        border: isSelected ? '1px solid rgba(var(--brand-rgb, 20, 169, 215), 0.4)' : '1px solid var(--adm-border)',
                        cursor: 'pointer',
                      }}
                    >
                      {opt} {isSelected && '✓'}
                    </button>
                  );
                })}
              </div>
            ) : (
              <input
                type="text"
                placeholder={field.placeholder || 'Preencha...'}
                value={currentValue}
                onChange={(e) => {
                  const updatedCustom = { ...(lead.customFieldValues || {}), [field.id]: e.target.value };
                  handleUpdate({ customFieldValues: updatedCustom });
                }}
                style={seamlessInputStyle}
                onFocus={(e) => { e.target.style.borderBottomColor = 'var(--adm-accent)'; }}
                onBlurCapture={(e) => { e.target.style.borderBottomColor = 'transparent'; }}
              />
            )}
          </div>
        </div>
      );
  };

  // ── Styles Compactos & Densos ──────────────────────────────────────────



  // Título de grupo dentro do card de Dados Prioritários (Responsáveis, Negócio, Evento, Perfil)



  const phoneRowStyles = { row: cardRowStyle, label: cardLabelStyle, value: cardValueStyle, input: seamlessInputStyle };

  const cardSelectStyle: React.CSSProperties = {
    background: 'var(--adm-bg-input)',
    border: '1px solid var(--adm-border)',
    borderRadius: '6px',
    padding: '2px 6px',
    color: 'var(--adm-text-title)',
    fontSize: '0.72rem',
    fontWeight: 600,
    outline: 'none',
    boxSizing: 'border-box',
    cursor: 'pointer',
    fontFamily: "'Plus Jakarta Sans', sans-serif",
  };

  const rowStyle: React.CSSProperties = {
    display: 'flex',
    alignItems: 'center',
    padding: '4px 10px',
    borderBottom: '1px solid var(--adm-border)',
    minHeight: '26px',
    fontSize: '0.74rem',
    fontFamily: "'Plus Jakarta Sans', sans-serif",
  };

  const rowLabelStyle: React.CSSProperties = {
    width: '100px',
    flexShrink: 0,
    color: 'var(--adm-text-muted)',
    fontSize: '0.70rem',
    fontWeight: 600,
  };

  const rowValueStyle: React.CSSProperties = {
    flex: 1,
    display: 'flex',
    alignItems: 'center',
    gap: '6px',
    minWidth: 0,
  };

  const inlineInputStyle: React.CSSProperties = {
    width: '100%',
    background: 'transparent',
    border: '1px solid transparent',
    borderRadius: '6px',
    padding: '2px 5px',
    color: 'var(--adm-text-title)',
    fontSize: '0.76rem',
    outline: 'none',
    boxSizing: 'border-box',
    fontFamily: "'Plus Jakarta Sans', sans-serif",
    transition: 'background-color 0.15s ease, border-color 0.15s ease, color 0.15s ease, box-shadow 0.15s ease, opacity 0.15s ease, transform 0.15s ease',
  };


  return (
    <div className="f5-inspector" data-tour="lead-record" style={{
      width: '100%',
      height: '100%',
      display: 'flex',
      flexDirection: 'column',
      background: 'var(--adm-bg-card)',
      borderRight: '1px solid var(--adm-border)',
      fontFamily: "'Plus Jakarta Sans', sans-serif",
      overflow: 'hidden',
    }}>

      {/* ── 1. CABEÇALHO DARK & F5 SYSTEM CIANO (COM ESPAÇAMENTO REFINADO) ──────── */}
      <div style={{
        padding: '12px 14px 10px',
        borderBottom: '1px solid rgba(var(--brand-rgb, 20, 169, 215), 0.25)',
        background: 'linear-gradient(180deg, #0B111A 0%, #0F1724 100%)',
        color: '#FFFFFF',
        flexShrink: 0,
        display: 'flex',
        flexDirection: 'column',
        gap: '8px',
      }}>
        {/* Title row + Collapse Button (< / >) */}
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flex: 1, minWidth: 0 }}>
            {lead.avatarUrl ? (
              <img
                src={lead.avatarUrl}
                alt={lead.name}
                style={{
                  width: '32px',
                  height: '32px',
                  borderRadius: '50%',
                  objectFit: 'cover',
                  border: '1.5px solid rgba(var(--brand-rgb, 20, 169, 215), 0.5)',
                  flexShrink: 0,
                }}
              />
            ) : null}
            <input
              type="text"
              value={lead.name}
              disabled={effectiveReadOnly}
              onChange={(e) => handleUpdate({ name: e.target.value })}
              style={{
                ...inlineInputStyle,
                fontSize: '0.92rem',
                fontWeight: 900,
                padding: '2px 4px',
                color: '#FFFFFF',
                cursor: effectiveReadOnly ? 'default' : 'text',
              }}
              onFocus={(e) => { if (!effectiveReadOnly) { e.target.style.background = 'rgba(255,255,255,0.08)'; e.target.style.borderColor = 'rgba(var(--brand-rgb, 20, 169, 215), 0.5)'; } }}
              onBlur={(e) => { e.target.style.background = 'transparent'; e.target.style.borderColor = 'transparent'; }}
              title={effectiveReadOnly ? 'Nome bloqueado para edição' : 'Clique para editar o nome do lead'}
            />
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
            <ContractContactSuggestion lead={lead} />

            {/* Badge de Lead / Cliente Duplicado */}
            {(() => {
              if (!lead.phone) return null;
              const cleanLeadPhone = lead.phone.replace(/\D/g, '');
              if (cleanLeadPhone.length < 8) return null;
              const isTargetClient = Boolean(lead.isClient || lead.group === 'Pós-Venda');

              const hasDuplicate = leadsSharingPhone(leads, lead.phone).some(l => {
                if (l.id === lead.id) return false;
                if (l.masterId && lead.masterId && l.masterId !== lead.masterId) return false;
                if (l.funnelId !== lead.funnelId) return false;
                if (linkedClientIdOf(l) || linkedClientIdOf(lead)) return false;
                const isLClient = Boolean(l.isClient || l.group === 'Pós-Venda');
                if (isTargetClient !== isLClient) return false;
                return true;
              });

              if (!hasDuplicate) return null;

              return (
                <div
                  onClick={() => setIsDuplicateModalOpen(true)}
                  title="Clique para resolver duplicidade (Manter ou Mesclar)"
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '4px',
                    padding: '3px 8px',
                    borderRadius: '6px',
                    fontSize: '0.68rem',
                    fontWeight: 800,
                    background: 'rgba(245, 158, 11, 0.15)',
                    border: '1px solid rgba(245, 158, 11, 0.40)',
                    color: '#F59E0B',
                    cursor: 'pointer',
                    transition: 'background-color 0.15s ease, border-color 0.15s ease, color 0.15s ease, box-shadow 0.15s ease, opacity 0.15s ease, transform 0.15s ease',
                  }}
                  onMouseEnter={(e) => { e.currentTarget.style.filter = 'brightness(1.15)'; }}
                  onMouseLeave={(e) => { e.currentTarget.style.filter = 'none'; }}
                >
                  <Copy size={11} strokeWidth={2.5} />
                  <span>{isTargetClient ? 'Cliente Duplicado' : 'Lead Duplicado'}</span>
                </div>
              );
            })()}

            {/* Badge de SLA de Tempo de Resposta */}
            {(() => {
              const collabIdSet = new Set(collaborators.map(c => c.id));
              const pendingWaitMs = getLeadPendingWaitingTime(lead, collabIdSet);
              if (pendingWaitMs <= 0) return null;
              const sla = getLeadWaitTimeSla(pendingWaitMs, systemSlaConfig);
              return (
                <div
                  title={`Tempo de Espera: ${sla.formattedTime} (${sla.label})`}
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '4px',
                    padding: '3px 8px',
                    borderRadius: '6px',
                    fontSize: '0.68rem',
                    fontWeight: 800,
                    background: sla.bg,
                    border: `1px solid ${sla.border}`,
                    color: sla.color,
                  }}
                >
                  <Clock size={11} strokeWidth={2.5} />
                  <span>{sla.formattedTime}</span>
                </div>
              );
            })()}

            {/* Botão de Validar Indicação para Leads de Debutante */}
            {/* só para indicação de verdade: o nome do(a) aniversariante do próprio lead não conta */}
            {isRealReferralLead(lead) && (
              lead.isValidated ? (
                <div
                  title="Indicação validada (+1 ponto creditado à debutante)"
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '4px',
                    padding: '3px 8px',
                    borderRadius: '6px',
                    fontSize: '0.68rem',
                    fontWeight: 800,
                    background: 'rgba(16, 185, 129, 0.15)',
                    border: '1px solid rgba(16, 185, 129, 0.35)',
                    color: '#10B981',
                  }}
                >
                  <Check size={11} strokeWidth={2.5} />
                  <span>Validada</span>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => setIsValidateModalOpen(true)}
                  title="Validar indicação (+1 ponto na jornada da anfitriã)"
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '4px',
                    padding: '4px 9px',
                    borderRadius: '6px',
                    fontSize: '0.68rem',
                    fontWeight: 800,
                    background: '#10B981',
                    border: 'none',
                    color: '#ffffff',
                    cursor: 'pointer',
                    boxShadow: '0 1px 4px rgba(16, 185, 129, 0.3)',
                    transition: 'background-color 0.15s ease, border-color 0.15s ease, color 0.15s ease, box-shadow 0.15s ease, opacity 0.15s ease, transform 0.15s ease',
                  }}
                  onMouseEnter={(e) => { e.currentTarget.style.background = '#059669'; }}
                  onMouseLeave={(e) => { e.currentTarget.style.background = '#10B981'; }}
                >
                  <Check size={12} strokeWidth={3} />
                  <span>Validar Indicação</span>
                </button>
              )
            )}

            {/* Quick Actions 3-dots Menu */}
            <div style={{ position: 'relative' }}>
              <button
                type="button"
                onClick={() => setIsQuickMenuOpen(!isQuickMenuOpen)}
                title="Ações rápidas"
                style={{
                  background: isQuickMenuOpen ? 'rgba(255, 255, 255, 0.16)' : 'rgba(255, 255, 255, 0.08)',
                  border: '1px solid rgba(255, 255, 255, 0.15)',
                  color: '#FFFFFF',
                  borderRadius: '50%',
                  width: '28px',
                  height: '28px',
                  cursor: 'pointer',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  transition: 'background-color 0.15s ease, border-color 0.15s ease, color 0.15s ease, box-shadow 0.15s ease, opacity 0.15s ease, transform 0.15s ease',
                }}
              >
                <MoreVertical size={14} />
              </button>

              {isQuickMenuOpen && (
                <>
                  <div
                    style={{ position: 'fixed', inset: 0, zIndex: 9998 }}
                    onClick={() => setIsQuickMenuOpen(false)}
                  />
                  <div
                    style={{
                      position: 'absolute',
                      top: 'calc(100% + 4px)',
                      right: 0,
                      width: '240px',
                      background: 'var(--adm-bg-card, #1E293B)',
                      border: '1px solid var(--adm-border, rgba(255, 255, 255, 0.12))',
                      borderRadius: '10px',
                      boxShadow: '0 8px 24px rgba(0, 0, 0, 0.35)',
                      padding: '6px',
                      zIndex: 9999,
                      display: 'flex',
                      flexDirection: 'column',
                      gap: '2px',
                    }}
                  >
                    <div style={{ padding: '6px 8px 4px', fontSize: '0.66rem', fontWeight: 800, color: 'var(--adm-text-muted, #94A3B8)', textTransform: 'uppercase', letterSpacing: '0.5px' }}>
                      Ações Rápidas
                    </div>
                    <ContactSheetActions lead={lead} partnerRoles={partnerRoles} canPartners={canPartners} onPick={() => setIsQuickMenuOpen(false)} />
                    {canPartners && (() => {
                      const blocked = lead.stage === 'contract_signed' || Boolean(lead.isClient) || !extraRoleEligibility.eligible;
                      const blockReason = !extraRoleEligibility.eligible
                        ? (extraRoleEligibility.reason || 'Possui contrato ou proposta ativa')
                        : 'Possui contrato ganho vinculado';
                      const itemStyle: React.CSSProperties = {
                        display: 'flex',
                        alignItems: 'center',
                        gap: '8px',
                        padding: '8px 10px',
                        borderRadius: '6px',
                        border: 'none',
                        background: 'transparent',
                        color: blocked ? 'var(--adm-text-muted, #64748B)' : 'var(--adm-text-title, #FFFFFF)',
                        opacity: blocked ? 0.5 : 1,
                        cursor: blocked ? 'not-allowed' : 'pointer',
                        textAlign: 'left',
                        fontSize: '0.78rem',
                        fontWeight: 600,
                        transition: 'background 0.15s ease',
                      };
                      return (
                        <>
                          {!partnerRoles.supplier && (
                          <button
                            type="button"
                            disabled={blocked}
                            onClick={() => {
                              setIsQuickMenuOpen(false);
                              if (!blocked) setIsConvertToSupplierOpen(true);
                            }}
                            title={blocked ? blockReason : 'Transformar em fornecedor'}
                            style={itemStyle}
                            onMouseEnter={e => { if (!blocked) e.currentTarget.style.background = 'rgba(255, 255, 255, 0.08)'; }}
                            onMouseLeave={e => { e.currentTarget.style.background = 'transparent'; }}
                          >
                            <Truck size={14} color={blocked ? 'var(--adm-text-muted)' : '#06B6D4'} />
                            <div style={{ display: 'flex', flexDirection: 'column' }}>
                              <span>Transformar em Fornecedor</span>
                              <span style={{ fontSize: '0.64rem', color: 'var(--adm-text-muted, #94A3B8)', fontWeight: 400 }}>
                                {blocked ? blockReason : 'Apaga cards de funil e move para Fornecedores'}
                              </span>
                            </div>
                          </button>
                          )}
                          {!partnerRoles.collaborator && (
                          <button
                            type="button"
                            disabled={blocked}
                            onClick={() => {
                              setIsQuickMenuOpen(false);
                              if (!blocked) void handleConvertToCollaborator();
                            }}
                            title={blocked ? blockReason : 'Transformar em colaborador'}
                            style={itemStyle}
                            onMouseEnter={e => { if (!blocked) e.currentTarget.style.background = 'rgba(255, 255, 255, 0.08)'; }}
                            onMouseLeave={e => { e.currentTarget.style.background = 'transparent'; }}
                          >
                            <UserCheck size={14} color={blocked ? 'var(--adm-text-muted)' : '#8B5CF6'} />
                            <div style={{ display: 'flex', flexDirection: 'column' }}>
                              <span>Transformar em Colaborador</span>
                              <span style={{ fontSize: '0.64rem', color: 'var(--adm-text-muted, #94A3B8)', fontWeight: 400 }}>
                                {blocked ? blockReason : 'Apaga cards de funil e move para Colaboradores'}
                              </span>
                            </div>
                          </button>
                          )}
                        </>
                      );
                    })()}
                    {!readOnly && (
                      <>
                        <div style={{ height: 1, background: 'var(--adm-border, rgba(255,255,255,0.12))', margin: '4px 2px' }} />
                        <button
                          type="button"
                          onClick={async () => {
                            setIsQuickMenuOpen(false);
                            if (lead.isArchived) {
                              if (confirm(`Deseja desarquivar o lead "${lead.name}"?`)) await unarchiveLead(lead.id);
                            } else if (confirm(`Deseja arquivar o lead "${lead.name}"? Ele será desanexado dos funis ativos sem disparar alertas.`)) {
                              await archiveLead(lead.id);
                            }
                          }}
                          style={{ display: 'flex', alignItems: 'center', gap: '8px', padding: '8px 10px', borderRadius: '6px', border: 'none', background: 'transparent', color: 'var(--adm-text-title, #FFFFFF)', cursor: 'pointer', textAlign: 'left', fontSize: '0.78rem', fontWeight: 600 }}
                        >
                          <Archive size={14} color="#A78BFA" />
                          <span>{lead.isArchived ? 'Desarquivar este lead' : 'Arquivar este lead'}</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setIsQuickMenuOpen(false);
                            setDeletePermanently(false);
                            setShowDeleteConfirmModal(true);
                          }}
                          style={{ display: 'flex', alignItems: 'center', gap: '8px', padding: '8px 10px', borderRadius: '6px', border: 'none', background: 'transparent', color: '#EF4444', cursor: 'pointer', textAlign: 'left', fontSize: '0.78rem', fontWeight: 600 }}
                        >
                          <Trash2 size={14} color="#EF4444" />
                          <span>{isPromotedPartner(lead) ? (isManagerOrMaster ? 'Remover como lead ou excluir' : 'Remover como lead') : (isManagerOrMaster ? 'Remover do funil ou excluir' : 'Remover do funil')}</span>
                        </button>
                      </>
                    )}
                  </div>
                </>
              )}
            </div>

            {isModal || onClose ? (
              <button
                type="button"
                onClick={onClose || onToggleCollapse}
                title="Fechar ficha"
                style={{
                  background: 'rgba(255, 255, 255, 0.08)',
                  border: '1px solid rgba(255, 255, 255, 0.15)',
                  color: '#FFFFFF',
                  borderRadius: '50%',
                  width: '28px',
                  height: '28px',
                  cursor: 'pointer',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  transition: 'background-color 0.15s ease, border-color 0.15s ease, color 0.15s ease, box-shadow 0.15s ease, opacity 0.15s ease, transform 0.15s ease',
                }}
                onMouseEnter={(e) => {
                  e.currentTarget.style.background = 'rgba(239, 68, 68, 0.2)';
                  e.currentTarget.style.borderColor = '#EF4444';
                  e.currentTarget.style.color = '#EF4444';
                }}
                onMouseLeave={(e) => {
                  e.currentTarget.style.background = 'rgba(255, 255, 255, 0.08)';
                  e.currentTarget.style.borderColor = 'rgba(255, 255, 255, 0.15)';
                  e.currentTarget.style.color = '#FFFFFF';
                }}
              >
                <X size={15} />
              </button>
            ) : (
              <>
                {onToggleCollapse && !isMobileInspector && (
                  <button
                    type="button"
                    onClick={onToggleCollapse}
                    title={isCollapsed ? "Expandir ficha do lead" : "Recolher ficha do lead"}
                    style={{
                      background: 'rgba(255, 255, 255, 0.08)',
                      border: '1px solid rgba(var(--brand-rgb, 20, 169, 215), 0.3)',
                      color: 'var(--brand, #14A9D7)',
                      borderRadius: '6px',
                      padding: '4px 6px',
                      cursor: 'pointer',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      transition: 'background-color 0.15s ease, border-color 0.15s ease, color 0.15s ease, box-shadow 0.15s ease, opacity 0.15s ease, transform 0.15s ease',
                    }}
                  >
                    {isCollapsed ? <ChevronRight size={14} /> : <ChevronLeft size={14} />}
                  </button>
                )}
              </>
            )}
          </div>
        </div>

        {/* Alteração contratual: contrato negado pela gerência antes do ganho */}
        {(lead.customFieldValues as any)?.contract_rejection && (() => {
          const rej = (lead.customFieldValues as any).contract_rejection as {
            contractCode?: string; reason?: string; rejectedBy?: string; rejectedByRole?: string; rejectedAt?: string; deadline?: string;
          };
          const deadline = rej.deadline ? new Date(rej.deadline) : null;
          const overdue = deadline ? deadline.getTime() < Date.now() : false;
          return (
            <div style={{
              background: 'rgba(245, 158, 11, 0.12)',
              border: '1px solid rgba(245, 158, 11, 0.45)',
              borderRadius: '10px',
              padding: '10px 14px',
              marginBottom: '12px',
              display: 'flex',
              flexDirection: 'column',
              gap: '4px',
            }}>
              <strong style={{ fontSize: '0.78rem', color: '#F59E0B' }}>
                Alteração contratual solicitada{rej.contractCode ? ` (${rej.contractCode})` : ''}
              </strong>
              <span style={{ fontSize: '0.74rem', color: 'var(--adm-text-title, #E2E8F0)', whiteSpace: 'pre-wrap' }}>
                Orientações de {rej.rejectedBy || 'gerência'}{rej.rejectedByRole ? ` (${rej.rejectedByRole})` : ''}: {rej.reason || 'sem detalhes'}
              </span>
              <span style={{ fontSize: '0.70rem', color: overdue ? '#EF4444' : 'var(--adm-text-muted, #94A3B8)' }}>
                {deadline ? `Prazo: ${deadline.toLocaleString('pt-BR')}${overdue ? ' (vencido)' : ''}. ` : ''}
                Ajuste os dados do fechamento e mova o lead novamente para o ganho para reenviar à aprovação.
              </span>
            </div>
          );
        })()}

        {/* Banner de Lead Removido do Funil (com motivo e botão de restauração) */}
        {lead.isRemovedFromFunnel && (
          <div style={{
            background: 'rgba(239, 68, 68, 0.12)',
            border: '1px solid rgba(239, 68, 68, 0.3)',
            borderRadius: '10px',
            padding: '10px 14px',
            marginBottom: '12px',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: '10px',
          }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px', minWidth: 0 }}>
              <UserX size={18} color="#EF4444" style={{ flexShrink: 0 }} />
              <div>
                <strong style={{ fontSize: '0.78rem', color: '#EF4444', display: 'block' }}>
                  Lead Removido do Funil
                </strong>
                <span style={{ fontSize: '0.70rem', color: 'var(--adm-text-muted, #94A3B8)' }}>
                  {lead.removalReason ? `Motivo: ${lead.removalReason}` : 'Sem motivo informado'}
                </span>
              </div>
            </div>
            <button
              type="button"
              onClick={async () => {
                await restoreLeadToFunnel(lead.id);
              }}
              style={{
                padding: '5px 12px',
                borderRadius: '6px',
                background: '#EF4444',
                border: 'none',
                color: '#FFFFFF',
                fontSize: '0.72rem',
                fontWeight: 700,
                cursor: 'pointer',
                whiteSpace: 'nowrap',
              }}
            >
              Restaurar ao Funil
            </button>
          </div>
        )}

        {/* Tag Oficial de Código Único (LEAD-XXXXXX ou CLI-XXXXXX) */}
        <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
          <div style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: '5px',
            background: isPostSale ? 'rgba(6, 182, 212, 0.15)' : 'rgba(var(--brand-rgb, 20, 169, 215), 0.12)',
            border: `1px solid ${isPostSale ? 'rgba(6, 182, 212, 0.4)' : 'rgba(var(--brand-rgb, 20, 169, 215), 0.35)'}`,
            borderRadius: '6px',
            padding: '2px 7px',
          }}>
            <Tag size={11} color={isPostSale ? '#06B6D4' : 'var(--brand, #14A9D7)'} />
            <span style={{ fontSize: '0.60rem', color: 'rgba(255,255,255,0.6)', fontWeight: 700, textTransform: 'uppercase' }}>
              {isPostSale ? 'CLIENTE:' : 'CÓDIGO:'}
            </span>
            <span style={{ fontSize: '0.70rem', fontWeight: 900, color: isPostSale ? '#06B6D4' : 'var(--brand, #14A9D7)', letterSpacing: '0.6px', fontFamily: "'Poppins', monospace" }}>
              {isPostSale ? (lead.code ? (lead.code.startsWith('LEAD-') ? `CLI-${lead.code.replace('LEAD-', '')}` : lead.code) : 'CLI-NOVO') : (lead.code || 'LEAD-NOVO')}
            </span>
            <button
              type="button"
              onClick={() => {
                const codeToCopy = isPostSale ? (lead.code ? (lead.code.startsWith('LEAD-') ? `CLI-${lead.code.replace('LEAD-', '')}` : lead.code) : 'CLI-NOVO') : (lead.code || 'LEAD-NOVO');
                navigator.clipboard.writeText(codeToCopy);
                setCopiedCode(true);
                setTimeout(() => setCopiedCode(false), 2000);
              }}
              title="Copiar código"
              style={{
                background: 'transparent',
                border: 'none',
                color: copiedCode ? '#10B981' : (isPostSale ? '#06B6D4' : 'var(--brand, #14A9D7)'),
                cursor: 'pointer',
                padding: '1px 2px',
                display: 'flex',
                alignItems: 'center',
                marginLeft: '3px',
              }}
            >
              {copiedCode ? <Check size={11} /> : <Copy size={11} />}
            </button>
          </div>
          {copiedCode && (
            <span style={{ fontSize: '0.62rem', color: '#10B981', fontWeight: 700 }}>
              Copiado!
            </span>
          )}
        </div>

        {/* Event date if post-sale */}
        {isPostSale && (lead.eventDate || lead.partyDate) && (
          <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
            <span style={{ fontSize: '0.68rem', color: '#06B6D4', display: 'inline-flex', alignItems: 'center', gap: '4px', fontWeight: 600 }}>
              <PartyPopper size={11} color="#06B6D4" /> {new Date((lead.eventDate || lead.partyDate) + 'T12:00:00').toLocaleDateString('pt-BR')}
            </span>
          </div>
        )}

        {/* Banner de Modo Somente Leitura para Pós-Venda em Funis Comerciais */}
        {readOnly && (
          <div style={{
            background: 'rgba(6, 182, 212, 0.12)',
            border: '1px solid rgba(6, 182, 212, 0.35)',
            borderRadius: '8px',
            padding: '6px 8px',
            display: 'flex',
            alignItems: 'center',
            gap: '6px',
            fontSize: '0.68rem',
            color: 'var(--adm-text-title)',
          }}>
            <Eye size={13} color="#06B6D4" />
            <div>
              <strong style={{ color: '#06B6D4' }}>Modo Somente Leitura (Pós-Venda):</strong> Visualização permitida.
            </div>
          </div>
        )}

        {/* Pipeline Stage Dropdown with Colored Indicator & Stage Icon */}
        <div data-inspector-dropdown="stage-container" style={{ position: 'relative', marginTop: '2px', zIndex: 70 }}>
          <div
            data-inspector-dropdown="stage-toggle"
            onMouseDown={(e) => e.stopPropagation()}
            onClick={(e) => {
              e.stopPropagation();
              if (!readOnly) setIsStageDropdownOpen(prev => !prev);
            }}
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              padding: '7px 10px',
              background: currentStageConfig.bg,
              border: `1px solid ${currentStageConfig.border}`,
              borderLeft: `3.5px solid ${currentStageConfig.color}`,
              borderRadius: '8px',
              cursor: readOnly ? 'default' : 'pointer',
              fontSize: '0.74rem',
              fontWeight: 800,
              color: currentStageConfig.color,
              transition: 'background-color 0.15s ease, border-color 0.15s ease, color 0.15s ease, box-shadow 0.15s ease, opacity 0.15s ease, transform 0.15s ease',
              userSelect: 'none',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: '7px', minWidth: 0 }}>
              {renderFunnelOrStageIcon(currentStageConfig.icon, 14, currentStageConfig.color)}
              <span style={{ textTransform: 'uppercase', letterSpacing: '0.3px', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                {String(currentStageConfig.label || '').toUpperCase()}
              </span>
            </div>
            {!readOnly && (
              <ChevronDown
                size={14}
                style={{
                  transform: isStageDropdownOpen ? 'rotate(180deg)' : 'rotate(0deg)',
                  transition: 'transform 0.15s ease',
                  flexShrink: 0,
                  opacity: 0.85,
                }}
              />
            )}
          </div>

          {/* Multi-Stage Color Progress Bar */}
          <div data-inspector-dropdown="stage-progress" style={{ display: 'flex', gap: '3px', marginTop: '6px' }}>
            {funnelStages.map((stg, idx) => {
              const color = stg.color || '#3B82F6';
              const isLost = stg.id === 'lost' || stg.isLoss;
              const isCurrentLost = lead.stage === 'lost';
              const isFilled = idx <= currentStageIndex && !isCurrentLost;
              const isBlockedEntry = (stg.id === 'new_lead' || (stg.id as string) === 'onboarding') && lead.stage !== 'new_lead' && (lead.stage as string) !== 'onboarding';

              return (
                <div
                  key={stg.id}
                  data-inspector-dropdown="stage-progress-tick"
                  onMouseDown={(e) => e.stopPropagation()}
                  onClick={(e) => {
                    e.stopPropagation();
                    if (readOnly) return;
                    handleSelectStage(stg.id);
                  }}
                  title={isBlockedEntry ? `${stg.name.toUpperCase()} (BLOQUEADO: ETAPA EXCLUSIVA DE ENTRADA)` : `Mudar para: ${stg.name.toUpperCase()}`}
                  style={{
                    flex: 1,
                    height: '6px',
                    borderRadius: '3px',
                    background: isCurrentLost && isLost ? '#EF4444' : isFilled ? color : 'rgba(255,255,255,0.15)',
                    cursor: readOnly || isBlockedEntry ? 'not-allowed' : 'pointer',
                    opacity: isBlockedEntry ? 0.35 : 1,
                    transition: 'background-color 0.15s ease, border-color 0.15s ease, color 0.15s ease, box-shadow 0.15s ease, opacity 0.15s ease, transform 0.15s ease',
                  }}
                  onMouseEnter={(e) => {
                    if (!readOnly && !isBlockedEntry) {
                      e.currentTarget.style.transform = 'scaleY(1.3)';
                    }
                  }}
                  onMouseLeave={(e) => {
                    e.currentTarget.style.transform = 'scaleY(1)';
                  }}
                />
              );
            })}
          </div>

          {/* Stage Dropdown Menu */}
          {isStageDropdownOpen && (
            <div
              data-inspector-dropdown="stage-menu"
              onMouseDown={(e) => e.stopPropagation()}
              style={{
                position: 'absolute',
                top: 'calc(100% + 5px)',
                left: 0,
                right: 0,
                maxHeight: '440px',
                overflowY: 'auto',
                background: '#0F1724',
                border: '1px solid rgba(var(--brand-rgb, 20, 169, 215), 0.4)',
                borderRadius: '10px',
                boxShadow: '0 16px 40px rgba(0,0,0,0.85)',
                zIndex: 99999,
                padding: '5px',
                display: 'flex',
                flexDirection: 'column',
                gap: '2px',
              }}
            >
              {/* Header do Funil Atual */}
              <div style={{
                fontSize: '0.62rem',
                fontWeight: 800,
                color: 'var(--brand, #14A9D7)',
                textTransform: 'uppercase',
                letterSpacing: '0.5px',
                padding: '6px 8px 4px',
                display: 'flex',
                alignItems: 'center',
                gap: '5px',
                borderBottom: '1px solid rgba(255,255,255,0.06)',
                marginBottom: '2px',
              }}>
                <GitBranch size={11} color="var(--brand, #14A9D7)" />
                <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                  Etapas: {leadFunnel?.name || 'Funil Atual'}
                </span>
              </div>

              {funnelStages.map(stg => {
                const color = stg.color || '#3B82F6';
                const isSelected = uiStage === stg.id;
                const isBlockedEntry = (stg.id === 'new_lead' || (stg.id as string) === 'onboarding') && lead.stage !== 'new_lead' && (lead.stage as string) !== 'onboarding';

                if (isBlockedEntry) {
                  return (
                    <div
                      key={stg.id}
                      data-inspector-dropdown="stage-menu-item-blocked"
                      onMouseDown={(e) => e.stopPropagation()}
                      onClick={(e) => {
                        e.stopPropagation();
                        toast.warning('Regra do CRM: Não é permitido retornar para "NOVO LEAD" após o lead já ter avançado no funil.');
                      }}
                      style={{
                        padding: '8px 10px',
                        borderRadius: '6px',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        cursor: 'not-allowed',
                        fontSize: '0.74rem',
                        fontWeight: 600,
                        color: 'var(--adm-text-muted)',
                        background: 'transparent',
                        opacity: 0.45,
                        textTransform: 'uppercase',
                        userSelect: 'none',
                      }}
                      title="Etapa bloqueada: apenas para entrada de leads"
                    >
                      <div style={{ display: 'flex', alignItems: 'center', gap: '7px' }}>
                        {renderFunnelOrStageIcon(stg.icon || stg.id, 13, 'var(--adm-text-muted)')}
                        <span>{stg.name.toUpperCase()}</span>
                        <span style={{ fontSize: '0.60rem', color: '#EF4444', fontWeight: 700 }}>(BLOQUEADO)</span>
                      </div>
                    </div>
                  );
                }

                return (
                  <button
                    key={stg.id}
                    type="button"
                    data-inspector-dropdown="stage-menu-item"
                    onMouseDown={(e) => e.stopPropagation()}
                    onClick={(e) => {
                      e.stopPropagation();
                      handleSelectStage(stg.id);
                    }}
                    style={{
                      padding: '8px 10px',
                      borderRadius: '6px',
                      border: isSelected ? `1px solid ${color}60` : '1px solid transparent',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      cursor: 'pointer',
                      fontSize: '0.74rem',
                      fontWeight: isSelected ? 800 : 600,
                      color: isSelected ? color : '#E2E8F0',
                      background: isSelected ? `${color}25` : 'transparent',
                      textTransform: 'uppercase',
                      textAlign: 'left',
                      transition: 'background-color 0.12s ease, border-color 0.12s ease, color 0.12s ease, box-shadow 0.12s ease, opacity 0.12s ease, transform 0.12s ease',
                      width: '100%',
                      userSelect: 'none',
                    }}
                    onMouseEnter={(e) => {
                      if (!isSelected) {
                        e.currentTarget.style.background = 'rgba(255,255,255,0.08)';
                        e.currentTarget.style.color = '#FFFFFF';
                      }
                    }}
                    onMouseLeave={(e) => {
                      if (!isSelected) {
                        e.currentTarget.style.background = 'transparent';
                        e.currentTarget.style.color = '#E2E8F0';
                      }
                    }}
                  >
                    <div style={{ display: 'flex', alignItems: 'center', gap: '7px' }}>
                      {renderFunnelOrStageIcon(stg.icon || stg.id, 14, color)}
                      <span>{stg.name.toUpperCase()}</span>
                    </div>
                    {isSelected && <Check size={14} color={color} />}
                  </button>
                );
              })}

              {/* ── SEÇÃO DE OUTROS FUNIS (COMERCIAL OU PÓS-VENDA) ── */}
              {otherVisibleFunnels.length > 0 && (
                <>
                  <div style={{
                    marginTop: '8px',
                    marginBottom: '4px',
                    padding: '8px 8px 4px',
                    borderTop: '1px solid rgba(255, 255, 255, 0.12)',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                  }}>
                    <div style={{
                      fontSize: '0.62rem',
                      fontWeight: 800,
                      color: currentIsPostSale ? '#06B6D4' : '#F59E0B',
                      textTransform: 'uppercase',
                      letterSpacing: '0.5px',
                      display: 'flex',
                      alignItems: 'center',
                      gap: '5px',
                    }}>
                      <ArrowRightLeft size={11} color={currentIsPostSale ? '#06B6D4' : '#F59E0B'} />
                      <span>{currentIsPostSale ? 'Outros Funis de Pós-Venda' : 'Outros Funis Comerciais'}</span>
                    </div>
                    <span style={{ fontSize: '0.58rem', color: 'var(--adm-text-muted)', fontWeight: 600 }}>
                      {otherVisibleFunnels.length} {otherVisibleFunnels.length === 1 ? 'funil' : 'funis'}
                    </span>
                  </div>

                  {otherVisibleFunnels.map(f => {
                    const isExpanded = expandedFunnelId === f.id;
                    let targetStages = (f.stages && f.stages.length > 0) ? f.stages : [
                      { id: 'new_lead', name: 'NOVO LEAD', color: '#60A5FA', icon: 'inbox' },
                      { id: 'in_analysis', name: 'EM ANÁLISE', color: '#FBBF24', icon: 'clock' },
                    ];

                    // Delimitação Estrita de Acesso por Colaborador nas etapas do outro funil
                    if (!isManagerOrMaster && !isUserDirector(effectiveUser) && effectiveUser?.id) {
                      targetStages = targetStages.filter(st => {
                        if (!st.allowedCollaboratorIds || st.allowedCollaboratorIds.length === 0) return true;
                        return st.allowedCollaboratorIds.includes(effectiveUser.id);
                      });
                    }

                    if (targetStages.length === 0) return null;

                    return (
                      <div key={f.id} style={{ display: 'flex', flexDirection: 'column', gap: '2px', marginBottom: '2px' }}>
                        {/* Botão do Nome do Funil */}
                        <button
                          type="button"
                          onMouseDown={(e) => e.stopPropagation()}
                          onClick={(e) => {
                            e.stopPropagation();
                            setExpandedFunnelId(prev => prev === f.id ? null : f.id);
                          }}
                          style={{
                            padding: '7px 10px',
                            borderRadius: '6px',
                            border: isExpanded ? '1px solid rgba(245, 158, 11, 0.5)' : '1px solid rgba(255, 255, 255, 0.06)',
                            background: isExpanded ? 'rgba(245, 158, 11, 0.15)' : 'rgba(255, 255, 255, 0.03)',
                            color: isExpanded ? '#F59E0B' : '#FFFFFF',
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'space-between',
                            cursor: 'pointer',
                            fontSize: '0.74rem',
                            fontWeight: 700,
                            transition: 'background-color 0.15s ease, border-color 0.15s ease, color 0.15s ease, box-shadow 0.15s ease, opacity 0.15s ease, transform 0.15s ease',
                            width: '100%',
                            userSelect: 'none',
                          }}
                          onMouseEnter={(e) => {
                            if (!isExpanded) {
                              e.currentTarget.style.background = 'rgba(255, 255, 255, 0.08)';
                              e.currentTarget.style.borderColor = 'rgba(255, 255, 255, 0.15)';
                            }
                          }}
                          onMouseLeave={(e) => {
                            if (!isExpanded) {
                              e.currentTarget.style.background = 'rgba(255, 255, 255, 0.03)';
                              e.currentTarget.style.borderColor = 'rgba(255, 255, 255, 0.06)';
                            }
                          }}
                        >
                          <div style={{ display: 'flex', alignItems: 'center', gap: '7px', minWidth: 0 }}>
                            {renderFunnelOrStageIcon(f.icon || 'layers', 14, isExpanded ? '#F59E0B' : '#94A3B8')}
                            <span style={{ whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                              {f.name}
                            </span>
                            <span style={{
                              fontSize: '0.60rem',
                              padding: '1px 5px',
                              borderRadius: '4px',
                              background: 'rgba(255, 255, 255, 0.1)',
                              color: 'var(--adm-text-muted)',
                              fontWeight: 600,
                            }}>
                              {targetStages.length} etapas
                            </span>
                          </div>
                          <ChevronDown
                            size={14}
                            style={{
                              transform: isExpanded ? 'rotate(180deg)' : 'rotate(-90deg)',
                              transition: 'transform 0.15s ease',
                              flexShrink: 0,
                              opacity: 0.8,
                            }}
                          />
                        </button>

                        {/* Etapas do Funil Selecionado (Abertas automaticamente ao clicar no nome do funil) */}
                        {isExpanded && (
                          <div style={{
                            padding: '4px 0 4px 8px',
                            display: 'flex',
                            flexDirection: 'column',
                            gap: '2px',
                            borderLeft: '2px dashed rgba(245, 158, 11, 0.4)',
                            marginLeft: '12px',
                            marginTop: '2px',
                            marginBottom: '4px',
                          }}>
                            <div style={{ fontSize: '0.62rem', color: '#94A3B8', fontWeight: 600, marginBottom: '2px', paddingLeft: '4px' }}>
                              Clique na etapa para transferir direto:
                            </div>
                            {targetStages.map(targetStg => {
                              const color = targetStg.color || '#3B82F6';
                              return (
                                <button
                                  key={targetStg.id}
                                  type="button"
                                  onMouseDown={(e) => e.stopPropagation()}
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    // 1. Atualização Otimista Imediata da UI (0ms)
                                    setCurrentFunnelId(f.id);
                                    setCurrentStageId(targetStg.id);
                                    setIsStageDropdownOpen(false);
                                    setExpandedFunnelId(null);
                                    // 2. Persistência assíncrona no banco
                                    reassignLeadFunnel(lead.id, f.id, targetStg.id).catch(err => {
                                      console.error('Erro ao transferir lead de funil:', err);
                                    });
                                  }}
                                  style={{
                                    padding: '6px 10px',
                                    borderRadius: '6px',
                                    border: '1px solid rgba(255, 255, 255, 0.05)',
                                    background: 'rgba(255, 255, 255, 0.04)',
                                    color: color,
                                    display: 'flex',
                                    alignItems: 'center',
                                    justifyContent: 'space-between',
                                    cursor: 'pointer',
                                    fontSize: '0.72rem',
                                    fontWeight: 700,
                                    textTransform: 'uppercase',
                                    textAlign: 'left',
                                    transition: 'background-color 0.12s ease, border-color 0.12s ease, color 0.12s ease, box-shadow 0.12s ease, opacity 0.12s ease, transform 0.12s ease',
                                    width: '100%',
                                    userSelect: 'none',
                                  }}
                                  onMouseEnter={(e) => {
                                    e.currentTarget.style.background = `${color}20`;
                                    e.currentTarget.style.borderColor = `${color}60`;
                                  }}
                                  onMouseLeave={(e) => {
                                    e.currentTarget.style.background = 'rgba(255, 255, 255, 0.04)';
                                    e.currentTarget.style.borderColor = 'rgba(255, 255, 255, 0.05)';
                                  }}
                                >
                                  <div style={{ display: 'flex', alignItems: 'center', gap: '7px' }}>
                                    {renderFunnelOrStageIcon(targetStg.icon || targetStg.id, 13, color)}
                                    <span>{targetStg.name.toUpperCase()}</span>
                                  </div>
                                  <span style={{ fontSize: '0.62rem', color: '#10B981', fontWeight: 800 }}>
                                    Transferir →
                                  </span>
                                </button>
                              );
                            })}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </>
              )}
            </div>
          )}
        </div>

        {/* Tags de Identificação no Topo (Abaixo da Barra de Progresso) */}
        <div style={{
          display: 'flex',
          alignItems: 'center',
          gap: '6px',
          flexWrap: 'wrap',
          marginTop: '6px',
          paddingBottom: '2px',
          position: 'relative',
        }}>
          {/* Tag de Casa de Festas Fixa (Não removível) */}
          {/* Tag do Negócio (Interativa para Gerência e Master, Somente Leitura para Comercial e Pós-Venda) */}
          <button
            type="button"
            disabled={!canChangeLeadVenue(currentUser)}
            className="f5-ficha-tag"
            onClick={() => {
              if (canChangeLeadVenue(currentUser)) {
                setIsTransferVenueModalOpen(true);
              }
            }}
            style={{
              fontSize: '0.68rem',
              fontWeight: 800,
              background: 'rgba(var(--brand-rgb, 20, 169, 215), 0.14)',
              color: 'var(--brand, #14A9D7)',
              border: '1px solid rgba(var(--brand-rgb, 20, 169, 215), 0.4)',
              padding: '3px 8px',
              borderRadius: '6px',
              display: 'inline-flex',
              alignItems: 'center',
              gap: '5px',
              flexShrink: 0,
              cursor: canChangeLeadVenue(currentUser) ? 'pointer' : 'default',
              transition: 'background-color 0.15s ease, border-color 0.15s ease, color 0.15s ease, box-shadow 0.15s ease, opacity 0.15s ease, transform 0.15s ease',
            }}
            title={
              canChangeLeadVenue(currentUser)
                ? 'Clique para transferir o lead para outro negócio'
                : 'Negócio vinculado (alteração restrita à Gerência e Master)'
            }
          >
            <Building2 size={11} color="var(--brand, #14A9D7)" />
            <span>{leadVenue?.name || lead.venueName || 'Negócio'}</span>
            {canChangeLeadVenue(currentUser) && (
              <ArrowRightLeft size={10} color="var(--brand, #14A9D7)" style={{ opacity: 0.7 }} />
            )}
          </button>

          {/* Badge de Contrato para Pós-Venda */}
          {currentIsPostSale && (
            <span className="f5-ficha-tag" style={{
              fontSize: '0.68rem',
              fontWeight: 800,
              padding: '2px 8px',
              borderRadius: '6px',
              background: (lead as any).contractId || lead.stage === 'contract_signed' ? 'rgba(16, 185, 129, 0.18)' : 'rgba(148, 163, 184, 0.18)',
              color: (lead as any).contractId || lead.stage === 'contract_signed' ? '#10B981' : '#94A3B8',
              border: `1px solid ${(lead as any).contractId || lead.stage === 'contract_signed' ? 'rgba(16, 185, 129, 0.45)' : 'rgba(148, 163, 184, 0.35)'}`,
              display: 'inline-flex',
              alignItems: 'center',
              gap: '4px',
              flexShrink: 0,
            }}>
              <Shield size={11} /> {(lead as any).contractId || lead.stage === 'contract_signed' ? 'Contrato vinculado' : 'Sem contrato'}
            </span>
          )}

          {/* Tag de Origem Fixa (Sempre a 2ª Tag, Não Removível, Sem # e Sem Ícone) */}
          <span
            className="f5-ficha-tag"
            style={{
              fontSize: '0.68rem',
              fontWeight: 800,
              background: isReferralLead
                ? 'rgba(212, 175, 55, 0.18)'
                : 'rgba(16, 185, 129, 0.18)',
              color: isReferralLead
                ? '#D4AF37'
                : '#10B981',
              border: `1px solid ${isReferralLead ? 'rgba(212, 175, 55, 0.45)' : 'rgba(16, 185, 129, 0.45)'}`,
              padding: '2px 8px',
              borderRadius: '6px',
              display: 'inline-flex',
              alignItems: 'center',
              flexShrink: 0,
            }}
            title="Origem do lead (fixa)"
          >
            {isReferralLead
              ? 'Indicação'
              : (originTag || 'Origem')}
          </span>

          {(lead.tags || []).filter(t => t.toLowerCase() !== 'indicação' && t.toLowerCase() !== originTag.toLowerCase()).map(tag => (
            <span
              key={tag}
              className="f5-ficha-tag"
              style={{
                fontSize: '0.68rem',
                fontWeight: 700,
                background: 'rgba(var(--brand-rgb, 20, 169, 215), 0.15)',
                color: 'var(--brand, #14A9D7)',
                border: '1px solid rgba(var(--brand-rgb, 20, 169, 215), 0.35)',
                padding: '2px 8px',
                borderRadius: '6px',
                display: 'inline-flex',
                alignItems: 'center',
                gap: '4px',
                flexShrink: 0,
              }}
            >
              {tag}
              {!readOnly && (
                <button
                  type="button"
                  onClick={() => handleRemoveTag(tag)}
                  style={{ background: 'transparent', border: 'none', color: 'var(--brand, #14A9D7)', cursor: 'pointer', padding: 0, display: 'flex' }}
                  title={`Remover tag ${tag}`}
                >
                  <X size={10} />
                </button>
              )}
            </span>
          ))}

          {/* Botão + Tag com Popover Estilizado tipo Dropdown */}
          {!readOnly && (
            <div data-inspector-dropdown style={{ position: 'relative', display: 'inline-flex', flexShrink: 0 }}>
              <button
                type="button"
                onClick={() => {
                  const next = !isTagDropdownOpen;
                  closeAllDropdowns();
                  setIsTagDropdownOpen(next);
                  setShowCustomTagInput(false);
                }}
                className="f5-ficha-tag"
                style={{
                  fontSize: '0.68rem',
                  fontWeight: 700,
                  background: isTagDropdownOpen ? 'rgba(var(--brand-rgb, 20, 169, 215), 0.25)' : 'rgba(255, 255, 255, 0.06)',
                  color: isTagDropdownOpen ? 'var(--brand, #14A9D7)' : '#A0988A',
                  border: `1px dashed ${isTagDropdownOpen ? 'var(--brand, #14A9D7)' : 'rgba(255, 255, 255, 0.2)'}`,
                  padding: '2px 8px',
                  borderRadius: '6px',
                  cursor: 'pointer',
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '3px',
                  transition: 'background-color 0.15s ease, border-color 0.15s ease, color 0.15s ease, box-shadow 0.15s ease, opacity 0.15s ease, transform 0.15s ease',
                }}
              >
                <Plus size={10} /> Tag
              </button>

              {isTagDropdownOpen && isMobileInspector && (
                <div onClick={() => closeAllDropdowns()} style={{ position: 'fixed', inset: 0, zIndex: 100490, background: 'rgba(0,0,0,0.45)' }} />
              )}
              {isTagDropdownOpen && (
                <div style={isMobileInspector ? {
                  // Celular: pop-up centralizado (o menu ancorado saia da tela)
                  position: 'fixed',
                  top: '50%',
                  left: '50%',
                  transform: 'translate(-50%, -50%)',
                  width: 'min(90vw, 340px)',
                  maxHeight: '70dvh',
                  overflowY: 'auto',
                  background: 'var(--adm-bg-card)',
                  border: '1px solid var(--adm-border)',
                  borderRadius: '18px',
                  padding: '10px',
                  boxShadow: '0 24px 60px rgba(0,0,0,0.5)',
                  zIndex: 100500,
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '4px',
                  zoom: 1.12,
                } : {
                  position: 'absolute',
                  top: '100%',
                  left: 0,
                  marginTop: '6px',
                  background: 'var(--adm-bg-card)',
                  border: '1px solid var(--adm-border)',
                  borderRadius: '10px',
                  padding: '6px',
                  boxShadow: '0 10px 30px rgba(0,0,0,0.5)',
                  zIndex: 100,
                  minWidth: '180px',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '3px',
                }}>
                  {availableTags.map(tag => (
                    <div
                      key={tag}
                      onClick={() => {
                        handleUpdate({ tags: [...(lead.tags || []), tag] });
                        setIsTagDropdownOpen(false);
                      }}
                      style={{
                        padding: '6px 10px',
                        cursor: 'pointer',
                        fontSize: '0.74rem',
                        fontWeight: 600,
                        color: 'var(--adm-text-title)',
                        borderRadius: '6px',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        transition: 'background 0.12s ease',
                      }}
                      onMouseEnter={(e) => e.currentTarget.style.background = 'var(--adm-bg-hover)'}
                      onMouseLeave={(e) => e.currentTarget.style.background = 'transparent'}
                    >
                      <span>{tag}</span>
                      <Plus size={11} color="var(--adm-text-muted)" />
                    </div>
                  ))}

                  {/* Opção Personalizada / Digitação */}
                  {!showCustomTagInput ? (
                    <div
                      onClick={() => setShowCustomTagInput(true)}
                      style={{
                        padding: '6px 10px',
                        cursor: 'pointer',
                        fontSize: '0.74rem',
                        fontWeight: 700,
                        color: 'var(--adm-accent)',
                        borderRadius: '6px',
                        borderTop: availableTags.length > 0 ? '1px solid var(--adm-border)' : 'none',
                        marginTop: availableTags.length > 0 ? '2px' : 0,
                        paddingTop: availableTags.length > 0 ? '6px' : '4px',
                        display: 'flex',
                        alignItems: 'center',
                        gap: '6px',
                      }}
                      onMouseEnter={(e) => e.currentTarget.style.background = 'var(--adm-bg-hover)'}
                      onMouseLeave={(e) => e.currentTarget.style.background = 'transparent'}
                    >
                      <Plus size={12} />
                      <span>Personalizado...</span>
                    </div>
                  ) : (
                    <div style={{
                      display: 'flex',
                      gap: '4px',
                      padding: '4px 0 2px',
                      borderTop: availableTags.length > 0 ? '1px solid var(--adm-border)' : 'none',
                      marginTop: '2px',
                    }}>
                      <input
                        type="text"
                        autoFocus
                        placeholder="Nome da tag..."
                        value={newTagInput}
                        onChange={(e) => setNewTagInput(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') {
                            e.preventDefault();
                            handleAddTag();
                            setIsTagDropdownOpen(false);
                            setShowCustomTagInput(false);
                          }
                          if (e.key === 'Escape') {
                            setShowCustomTagInput(false);
                          }
                        }}
                        style={{
                          flex: 1,
                          background: 'var(--adm-bg-input)',
                          border: '1px solid var(--adm-border)',
                          color: 'var(--adm-text-title)',
                          borderRadius: '6px',
                          padding: '4px 8px',
                          fontSize: '0.72rem',
                          outline: 'none',
                        }}
                      />
                      <button
                        type="button"
                        onClick={() => {
                          handleAddTag();
                          setIsTagDropdownOpen(false);
                          setShowCustomTagInput(false);
                        }}
                        style={{
                          background: 'var(--adm-accent)',
                          color: 'var(--brand-on, #fff)',
                          border: 'none',
                          borderRadius: '6px',
                          padding: '4px 8px',
                          fontSize: '0.72rem',
                          fontWeight: 800,
                          cursor: 'pointer',
                        }}
                      >
                        +
                      </button>
                    </div>
                  )}
                </div>
              )}
            </div>
          )}
        </div>

        {/* Top Tabs */}
        {isPostSale ? (
          <SheetTabs funnelId={leadFunnel?.id} disabled={typeof window !== 'undefined' && window.innerWidth <= 768} style={{ marginTop: '4px', borderBottom: '1px solid rgba(255,255,255,0.08)', paddingBottom: '2px' }}>
            {taskTabButton}
            <button
              type="button"
              onClick={() => setActiveTab('principal')} data-tab="principal" data-label="Ficha do Cliente" data-active={activeTab === 'principal'}
              style={{
                background: 'transparent',
                border: 'none',
                borderBottom: activeTab === 'principal' ? '2px solid var(--brand, #14A9D7)' : '2px solid transparent',
                padding: '3px 8px',
                color: activeTab === 'principal' ? '#FFFFFF' : 'rgba(255,255,255,0.6)',
                fontSize: '0.70rem',
                fontWeight: activeTab === 'principal' ? 800 : 600,
                cursor: 'pointer',
                display: 'flex',
                alignItems: 'center',
                gap: '4px',
                transition: 'background-color 0.15s ease, border-color 0.15s ease, color 0.15s ease, box-shadow 0.15s ease, opacity 0.15s ease, transform 0.15s ease',
              }}
            >
              <FileText size={12} color={activeTab === 'principal' ? 'var(--brand, #14A9D7)' : 'rgba(255,255,255,0.6)'} />
              <span>Ficha do Cliente</span>
            </button>

            <button
              type="button"
              onClick={() => setActiveTab('comercial')} data-tab="comercial" data-label="Origem" data-active={activeTab === 'comercial'}
              style={{
                background: 'transparent',
                border: 'none',
                borderBottom: activeTab === 'comercial' ? '2px solid var(--brand, #14A9D7)' : '2px solid transparent',
                padding: '3px 8px',
                color: activeTab === 'comercial' ? '#FFFFFF' : 'rgba(255,255,255,0.6)',
                fontSize: '0.70rem',
                fontWeight: activeTab === 'comercial' ? 800 : 600,
                cursor: 'pointer',
                display: 'flex',
                alignItems: 'center',
                gap: '4px',
                transition: 'background-color 0.15s ease, border-color 0.15s ease, color 0.15s ease, box-shadow 0.15s ease, opacity 0.15s ease, transform 0.15s ease',
              }}
            >
              <Shield size={12} color={activeTab === 'comercial' ? 'var(--brand, #14A9D7)' : 'rgba(255,255,255,0.6)'} />
              <span>Origem</span>
            </button>
          </SheetTabs>
        ) : (
          <SheetTabs funnelId={leadFunnel?.id} disabled={typeof window !== 'undefined' && window.innerWidth <= 768} style={{ marginTop: '4px', borderBottom: '1px solid rgba(255,255,255,0.08)', paddingBottom: '2px' }}>
            {taskTabButton}
            <button
              type="button"
              onClick={() => setActiveTab('principal')} data-tab="principal" data-label="Principal" data-active={activeTab === 'principal'}
              style={{
                background: 'transparent',
                border: 'none',
                borderBottom: activeTab === 'principal' ? '2px solid var(--brand, #14A9D7)' : '2px solid transparent',
                padding: '3px 8px',
                color: activeTab === 'principal' ? '#FFFFFF' : 'rgba(255,255,255,0.6)',
                fontSize: '0.70rem',
                fontWeight: activeTab === 'principal' ? 800 : 600,
                cursor: 'pointer',
                display: 'flex',
                alignItems: 'center',
                gap: '4px',
                transition: 'background-color 0.15s ease, border-color 0.15s ease, color 0.15s ease, box-shadow 0.15s ease, opacity 0.15s ease, transform 0.15s ease',
              }}
            >
              <FileText size={12} color={activeTab === 'principal' ? 'var(--brand, #14A9D7)' : 'rgba(255,255,255,0.6)'} />
              <span>Principal</span>
            </button>

            {/* MQL: sempre a segunda aba (acesso rapido), so quando o funil esta vinculado a um MQL */}
            {activeMqlQuestions.length > 0 && (
              <button
                type="button"
                onClick={() => setActiveTab('mql')} data-tab="mql" data-label="MQL" data-active={activeTab === 'mql'}
                style={{
                  background: 'transparent',
                  border: 'none',
                  borderBottom: activeTab === 'mql' ? '2px solid var(--brand, #14A9D7)' : '2px solid transparent',
                  padding: '3px 8px',
                  color: activeTab === 'mql' ? '#FFFFFF' : 'rgba(255,255,255,0.6)',
                  fontSize: '0.70rem',
                  fontWeight: activeTab === 'mql' ? 800 : 600,
                  cursor: 'pointer',
                  display: 'flex',
                  alignItems: 'center',
                  gap: '4px',
                  transition: 'background-color 0.15s ease, border-color 0.15s ease, color 0.15s ease, box-shadow 0.15s ease, opacity 0.15s ease, transform 0.15s ease',
                }}
              >
                <IcpTargetUserIcon size={13} color={activeTab === 'mql' ? '#14A9D7' : 'rgba(255,255,255,0.6)'} />
                <span>MQL</span>
                <span style={{
                  fontSize: '0.58rem',
                  background: `${MQL_BAND_STYLE[mqlBand(mqlResult.score)].color}33`,
                  color: MQL_BAND_STYLE[mqlBand(mqlResult.score)].color,
                  padding: '1px 5px',
                  borderRadius: '4px',
                  fontWeight: 800,
                }}>
                  {mqlResult.isDefined ? `${MQL_BAND_STYLE[mqlBand(mqlResult.score)].label} (${mqlResult.score}%)` : 'Indefinido'}
                </span>
              </button>
            )}

            <button
              type="button"
              onClick={() => setActiveTab('origem')} data-tab="origem" data-label="Origem" data-active={activeTab === 'origem'}
              style={{
                background: 'transparent',
                border: 'none',
                borderBottom: activeTab === 'origem' ? '2px solid var(--brand, #14A9D7)' : '2px solid transparent',
                padding: '3px 8px',
                color: activeTab === 'origem' ? '#FFFFFF' : 'rgba(255,255,255,0.6)',
                fontSize: '0.70rem',
                fontWeight: activeTab === 'origem' ? 800 : 600,
                cursor: 'pointer',
                display: 'flex',
                alignItems: 'center',
                gap: '4px',
                transition: 'background-color 0.15s ease, border-color 0.15s ease, color 0.15s ease, box-shadow 0.15s ease, opacity 0.15s ease, transform 0.15s ease',
              }}
            >
              <Globe size={12} color={activeTab === 'origem' ? 'var(--brand, #14A9D7)' : 'rgba(255,255,255,0.6)'} />
              <span>Origem</span>
            </button>

            <button
              type="button"
              onClick={() => setActiveTab('jornada')} data-tab="jornada" data-label="Jornada" data-active={activeTab === 'jornada'}
              style={{
                background: 'transparent',
                border: 'none',
                borderBottom: activeTab === 'jornada' ? '2px solid var(--brand, #14A9D7)' : '2px solid transparent',
                padding: '3px 8px',
                color: activeTab === 'jornada' ? '#FFFFFF' : 'rgba(255,255,255,0.6)',
                fontSize: '0.70rem',
                fontWeight: activeTab === 'jornada' ? 800 : 600,
                cursor: 'pointer',
                display: 'flex',
                alignItems: 'center',
                gap: '4px',
                transition: 'background-color 0.15s ease, border-color 0.15s ease, color 0.15s ease, box-shadow 0.15s ease, opacity 0.15s ease, transform 0.15s ease',
              }}
            >
              <Route size={12} color={activeTab === 'jornada' ? 'var(--brand, #14A9D7)' : 'rgba(255,255,255,0.6)'} />
              <span>Jornada</span>
              {(journeyData.hasVisit || journeyData.hasTasting || journeyData.isWon) && (
                <span style={{
                  width: '6px',
                  height: '6px',
                  borderRadius: '50%',
                  background: journeyData.isWon ? '#10B981' : 'var(--brand, #14A9D7)',
                  boxShadow: '0 0 6px rgba(var(--brand-rgb, 20, 169, 215),0.6)'
                }} />
              )}
            </button>

            {(payerInfo?.contract || (lead.tags || []).some(t => /contratante|cliente c\/ contrato/i.test(t))) && (
              <button
                type="button"
                onClick={() => setActiveTab('contratante')} data-tab="contratante" data-label="Contratante Pagante" data-active={activeTab === 'contratante'}
                style={{
                  background: 'transparent',
                  border: 'none',
                  borderBottom: activeTab === 'contratante' ? '2px solid #10B981' : '2px solid transparent',
                  padding: '3px 8px',
                  color: activeTab === 'contratante' ? '#FFFFFF' : 'rgba(255,255,255,0.72)',
                  fontSize: '0.70rem',
                  fontWeight: activeTab === 'contratante' ? 800 : 600,
                  cursor: 'pointer',
                  display: 'flex',
                  alignItems: 'center',
                  gap: '4px',
                  transition: 'background-color 0.15s ease, border-color 0.15s ease, color 0.15s ease, box-shadow 0.15s ease, opacity 0.15s ease, transform 0.15s ease',
                }}
              >
                <FileText size={12} color={activeTab === 'contratante' ? '#10B981' : '#34D399'} />
                <span>Contratante Pagante</span>
              </button>
            )}

            <button
              type="button"
              onClick={() => setActiveTab('resumo')} data-tab="resumo" data-label="Resumo" data-active={activeTab === 'resumo'}
              style={{
                background: 'transparent',
                border: 'none',
                borderBottom: activeTab === 'resumo' ? '2px solid var(--brand, #14A9D7)' : '2px solid transparent',
                padding: '3px 8px',
                color: activeTab === 'resumo' ? '#FFFFFF' : 'rgba(255,255,255,0.6)',
                fontSize: '0.70rem',
                fontWeight: activeTab === 'resumo' ? 800 : 600,
                cursor: 'pointer',
                display: 'flex',
                alignItems: 'center',
                gap: '4px',
              }}
            >
              <FileText size={12} color={activeTab === 'resumo' ? 'var(--brand, #14A9D7)' : 'rgba(255,255,255,0.6)'} />
              <span>Resumo</span>
            </button>

          </SheetTabs>
        )}

        {/* ── BARRA DE MQL (so quando o funil tem qualificacao configurada) ── */}
        {!isPostSale && activeMqlQuestions.length > 0 && (
          <div
            onClick={() => setActiveTab('mql')}
            style={{ marginTop: '6px', cursor: 'pointer' }}
          >
            <MqlScoreBar score={mqlResult.score} />
          </div>
        )}

        {/* ── BANNER DE TRAVA DE LEAD GANHO / PERDIDO ── */}
        {isOutcomeStage && (
          <div style={{
            padding: '6px 10px',
            marginTop: '4px',
            background: isOutcomeUnlocked
              ? 'rgba(245, 158, 11, 0.15)'
              : lead.stage === 'contract_signed'
                ? 'rgba(16, 185, 129, 0.15)'
                : 'rgba(239, 68, 68, 0.15)',
            border: `1px solid ${isOutcomeUnlocked ? 'rgba(245, 158, 11, 0.35)' : lead.stage === 'contract_signed' ? 'rgba(16, 185, 129, 0.35)' : 'rgba(239, 68, 68, 0.35)'}`,
            borderRadius: '6px',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: '8px',
            fontSize: '0.70rem',
          }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
              {isOutcomeUnlocked ? (
                <Unlock size={13} color="#F59E0B" />
              ) : (
                <Lock size={13} color={lead.stage === 'contract_signed' ? '#10B981' : '#EF4444'} />
              )}
              <span style={{
                fontWeight: 700,
                color: isOutcomeUnlocked ? '#F59E0B' : lead.stage === 'contract_signed' ? '#10B981' : '#EF4444'
              }}>
                {isOutcomeUnlocked
                  ? 'Edição Desbloqueada nesta sessão'
                  : `Lead ${lead.stage === 'contract_signed' ? 'Ganho' : 'Perdido'} (Edição Bloqueada)`}
              </span>
            </div>

            {isManagerOrMaster && (
              isOutcomeUnlocked ? (
                <button
                  type="button"
                  onClick={() => setIsOutcomeUnlocked(false)}
                  style={{
                    background: 'rgba(245, 158, 11, 0.2)',
                    border: '1px solid #F59E0B',
                    color: '#F59E0B',
                    borderRadius: '4px',
                    padding: '2px 8px',
                    fontSize: '0.64rem',
                    fontWeight: 800,
                    cursor: 'pointer',
                  }}
                >
                  Bloquear
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => setShowUnlockConfirmModal(true)}
                  style={{
                    background: 'rgba(255, 255, 255, 0.12)',
                    border: '1px solid rgba(255, 255, 255, 0.2)',
                    color: '#FFFFFF',
                    borderRadius: '4px',
                    padding: '2px 8px',
                    fontSize: '0.64rem',
                    fontWeight: 700,
                    cursor: 'pointer',
                  }}
                >
                  Desbloquear
                </button>
              )
            )}
          </div>
        )}
      </div>

      {/* MODAL DE CONFIRMAÇÃO DE DESBLOQUEIO */}
      {showUnlockConfirmModal && (
        <div style={{
          position: 'fixed',
          top: 0,
          left: 0,
          right: 0,
          bottom: 0,
          background: 'rgba(0, 0, 0, 0.75)',
          backdropFilter: 'blur(4px)',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          zIndex: 9999,
          padding: '20px',
        }}>
          <div style={{
            background: 'var(--adm-bg-card)',
            border: '1px solid rgba(239, 68, 68, 0.4)',
            borderRadius: '16px',
            padding: '24px',
            maxWidth: '460px',
            width: '100%',
            boxShadow: '0 20px 50px rgba(0, 0, 0, 0.6)',
            display: 'flex',
            flexDirection: 'column',
            gap: '16px',
          }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
              <div style={{
                width: '42px',
                height: '42px',
                borderRadius: '12px',
                background: 'rgba(239, 68, 68, 0.15)',
                border: '1px solid #EF4444',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                color: '#EF4444',
                flexShrink: 0,
              }}>
                <AlertTriangle size={22} />
              </div>
              <div>
                <h3 style={{ margin: 0, fontSize: '1rem', fontWeight: 800, color: 'var(--adm-text-title)' }}>
                  Desbloquear Edição de Lead Concluído?
                </h3>
                <span style={{ fontSize: '0.72rem', color: 'var(--adm-text-muted)' }}>
                  Ação restrita a Master e Gerentes Comerciais
                </span>
              </div>
            </div>

            <div style={{
              background: 'rgba(239, 68, 68, 0.08)',
              border: '1px solid rgba(239, 68, 68, 0.25)',
              borderRadius: '10px',
              padding: '12px 14px',
              fontSize: '0.78rem',
              color: 'var(--adm-text-body)',
              lineHeight: 1.45,
            }}>
              <strong style={{ color: '#EF4444', display: 'block', marginBottom: '4px' }}>
                Atenção com relatórios consolidados:
              </strong>
              Este lead já foi finalizado como <strong>{lead.stage === 'contract_signed' ? 'GANHO (Contrato Assinado)' : 'PERDIDO'}</strong>.
              Alterar valores contratuais, datas de evento, dados cadastrais ou sua etapa afeta diretamente as métricas consolidadas, gráficos de conversão e relatórios de auditoria do negócio.
            </div>

            <div style={{ display: 'flex', gap: '10px', justifyContent: 'flex-end', marginTop: '4px' }}>
              <button
                type="button"
                onClick={() => setShowUnlockConfirmModal(false)}
                style={{
                  padding: '8px 14px',
                  borderRadius: '8px',
                  border: '1px solid var(--adm-border)',
                  background: 'transparent',
                  color: 'var(--adm-text-muted)',
                  fontSize: '0.78rem',
                  fontWeight: 700,
                  cursor: 'pointer',
                }}
              >
                Cancelar
              </button>

              <button
                type="button"
                onClick={() => {
                  setIsOutcomeUnlocked(true);
                  setShowUnlockConfirmModal(false);
                }}
                style={{
                  padding: '8px 16px',
                  borderRadius: '8px',
                  border: 'none',
                  background: '#EF4444',
                  color: '#FFFFFF',
                  fontSize: '0.78rem',
                  fontWeight: 800,
                  cursor: 'pointer',
                  display: 'flex',
                  alignItems: 'center',
                  gap: '6px',
                }}
              >
                <Unlock size={14} />
                <span>Confirmar Desbloqueio</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ── 2. CONTEÚDO DA ABA SELECIONADA ─────────────────────────────────── */}
      <div style={{ flex: 1, overflowY: 'auto', display: 'flex', flexDirection: 'column' }}>

        {/* ════════════════════════════════════════════════════════════════════ */}
        {/* ABA 1: PRINCIPAL                                                     */}
        {/* ════════════════════════════════════════════════════════════════════ */}
        {activeTab === 'tarefa' && taskPanel && <LeadTaskPanel />}

        {activeTab === 'principal' && (
          <div style={{ padding: '10px 12px 72px', display: 'flex', flexDirection: 'column', gap: '10px' }}>

            {/* Banner de Alerta para Campos Obrigatórios Pendentes (Apenas no Lead Específico) */}
            {shouldHighlightMissing && missingFieldKeys.size > 0 && (
              <div style={{
                padding: '8px 12px',
                borderRadius: '8px',
                background: 'rgba(239, 68, 68, 0.12)',
                border: '1px solid rgba(239, 68, 68, 0.4)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: '8px',
                fontSize: '0.74rem',
                color: '#EF4444',
                fontWeight: 700,
              }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                  <AlertTriangle size={15} color="#EF4444" />
                  <span>Preencha os campos obrigatórios destacados em vermelho para mover para Ganho.</span>
                </div>
                <button
                  type="button"
                  onClick={() => setLocalHighlightMissing(false)}
                  style={{
                    background: 'transparent',
                    border: 'none',
                    color: '#EF4444',
                    cursor: 'pointer',
                    fontSize: '0.70rem',
                    textDecoration: 'underline',
                    padding: '2px 4px',
                    fontWeight: 700,
                  }}
                >
                  Dispensar
                </button>
              </div>
            )}

            {/* ── SEÇÃO 1: DADOS PRIORITÁRIOS UNIFICADOS (16 CAMPOS ESSENCIAIS) ── */}
            <div style={sectionTitleStyle}>
              <Sparkles size={13} color="var(--adm-accent)" />
              <span>Dados Prioritários</span>
              {leadFunnel && !leadFunnel.isPostSale && effectiveUser && isManagerLike(effectiveUser) && (
                <button type="button" onClick={() => setIsSheetEditorOpen(true)} title="Organizar os campos da ficha deste funil"
                  style={{ marginLeft: 'auto', background: 'transparent', border: 'none', color: 'var(--adm-accent)', cursor: 'pointer', fontSize: '0.7rem', fontWeight: 700, padding: 0 }}>
                  Editar ficha
                </button>
              )}
            </div>
            {isSheetEditorOpen && leadFunnel && <SheetLayoutEditor funnelId={leadFunnel.id} onClose={() => setIsSheetEditorOpen(false)} />}

            <div style={cardStyle}>
              {(() => {
                // Cada linha da ficha é um campo do catálogo; a ordem e as seções vêm do layout do funil (padrão = ficha de sempre)
                const layout = resolveSheetLayout(leadFunnel as any);
                const fieldNames = sheetFieldLabels(leadFunnel as any);
                // Rótulo do campo + "?" com a explicação de para que serve (quando o funil tem descrição para ele)
                const fieldDesc = (key: string) => layout.sections.flatMap(x => x.fields).find(f => f.key === key)?.description;
                const lbl = (key: string, fallback: string) => (
                  <>{fieldNames[key] || fallback}{fieldDesc(key) ? <span style={{ marginLeft: 4, display: 'inline-flex', verticalAlign: 'middle' }}><FieldHelp text={fieldDesc(key)} size={12} /></span> : null}</>
                );
                const optLabel = (key: string, id: string, fallback: string) =>
                  layout.sections.flatMap(x => x.fields).find(f => f.key === key)?.optionLabels?.[id]?.trim() || fallback;
                const sheetRows: Record<string, React.ReactNode> = {
                  sdrId: (
                    <>
              {/* 1. SDR (Responsável Pré-Vendas) */}
              <div data-inspector-dropdown style={{ ...cardRowStyle, ...getMissingHighlightStyle('sdrId'), position: 'relative' }}>
                <span style={cardLabelStyle}>
                  {lbl('sdrId', 'SDR')} {isFieldMissing('sdrId') && <span style={{ color: '#EF4444' }}>*</span>}
                </span>
                <div style={cardValueStyle}>
                  <div
                    onClick={() => {
                      if (!readOnly && (isManagerOrMaster || !lead.sdrId)) {
                        const next = !isSdrDropdownOpen;
                        closeAllDropdowns();
                        setIsSdrDropdownOpen(next);
                      }
                    }}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      width: '100%',
                      cursor: !readOnly ? 'pointer' : 'default',
                      padding: '2px 0',
                      borderRadius: '6px',
                      background: isSdrDropdownOpen ? 'var(--adm-bg-hover)' : 'transparent',
                      transition: 'background 0.15s ease',
                    }}
                    onMouseEnter={(e) => { if (!readOnly) e.currentTarget.style.background = 'var(--adm-bg-hover)'; }}
                    onMouseLeave={(e) => { e.currentTarget.style.background = isSdrDropdownOpen ? 'var(--adm-bg-hover)' : 'transparent'; }}
                  >
                    {lead.sdrId ? (
                      <div style={{ display: 'flex', alignItems: 'center', gap: '8px', minWidth: 0, flex: 1 }}>
                        <div style={{
                          width: '20px',
                          height: '20px',
                          borderRadius: '50%',
                          background: 'rgba(var(--brand-rgb, 20, 169, 215), 0.15)',
                          border: '1px solid rgba(var(--brand-rgb, 20, 169, 215), 0.35)',
                          color: 'var(--adm-accent)',
                          fontSize: '0.64rem',
                          fontWeight: 800,
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                          flexShrink: 0,
                          overflow: 'hidden',
                        }}>
                          {(ownerAgent?.avatarUrl || sdrCollab?.avatarUrl) ? (
                            <img src={ownerAgent?.avatarUrl || sdrCollab?.avatarUrl} alt="" title={ownerAgent ? `Avatar de IA: ${ownerAgent.name}` : undefined} style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
                          ) : (
                            (ownerAgent?.name || sdrCollab?.name || lead.assignedTo || 'S').charAt(0).toUpperCase()
                          )}
                        </div>
                        <span style={{ fontSize: '0.78rem', fontWeight: 700, color: ownerAgent ? '#8B5CF6' : 'var(--adm-text-title)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                          {ownerAgent ? `${ownerAgent.name} · apoio ${sdrCollab?.name || lead.assignedTo || ''}`.replace(/ · apoio $/, '') : (sdrCollab?.name || lead.assignedTo || 'SDR')}
                        </span>
                      </div>
                    ) : (
                      <span style={{ fontSize: '0.76rem', color: 'var(--adm-text-muted)', fontStyle: 'italic' }}>
                        Atribuir SDR...
                      </span>
                    )}

                    <div style={{ display: 'flex', alignItems: 'center', gap: '4px', flexShrink: 0 }}>
                      {lead.sdrId && !readOnly && (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            removeLeadSdr(lead.id);
                          }}
                          title="Desatribuir SDR"
                          style={{
                            background: 'transparent',
                            border: 'none',
                            color: 'var(--adm-text-muted)',
                            cursor: 'pointer',
                            padding: '2px',
                            display: 'flex',
                            alignItems: 'center',
                            opacity: 0.6,
                            transition: 'opacity 0.15s ease',
                          }}
                          onMouseEnter={(e) => e.currentTarget.style.opacity = '1'}
                          onMouseLeave={(e) => e.currentTarget.style.opacity = '0.6'}
                        >
                          <X size={12} />
                        </button>
                      )}
                      {!readOnly && <ChevronDown size={12} color="var(--adm-text-muted)" />}
                    </div>
                  </div>

                  {/* Popover Custom Dropdown SDR */}
                  {isSdrDropdownOpen && (
                    <div style={{
                      position: 'absolute',
                      top: '100%',
                      left: 0,
                      right: 0,
                      marginTop: '4px',
                      background: 'var(--adm-bg-card)',
                      border: '1px solid var(--adm-border)',
                      borderRadius: '8px',
                      boxShadow: '0 8px 24px rgba(0,0,0,0.4)',
                      zIndex: 60,
                      maxHeight: '200px',
                      overflowY: 'auto',
                    }}>
                      {/* Opção Desatribuir */}
                      <div
                        onClick={() => {
                          removeLeadSdr(lead.id);
                          setIsSdrDropdownOpen(false);
                        }}
                        style={{
                          padding: '7px 10px',
                          cursor: 'pointer',
                          display: 'flex',
                          alignItems: 'center',
                          gap: '8px',
                          color: '#EF4444',
                          borderBottom: '1px solid var(--adm-border)',
                          fontSize: '0.74rem',
                          fontWeight: 700,
                        }}
                        onMouseEnter={(e) => e.currentTarget.style.background = 'rgba(239, 68, 68, 0.1)'}
                        onMouseLeave={(e) => e.currentTarget.style.background = 'transparent'}
                      >
                        <X size={13} color="#EF4444" />
                        <span>Desatribuir (Nenhum)</span>
                      </div>

                      {sdrList.map((collab) => {
                        const isSelected = collab.id === lead.sdrId;
                        return (
                          <div
                            key={collab.id}
                            onClick={() => {
                              assignLeadSdr(lead.id, collab.id);
                              setIsSdrDropdownOpen(false);
                            }}
                            style={{
                              padding: '7px 10px',
                              cursor: 'pointer',
                              display: 'flex',
                              alignItems: 'center',
                              gap: '8px',
                              background: isSelected ? 'var(--adm-bg-hover)' : 'transparent',
                              transition: 'background 0.15s ease',
                            }}
                            onMouseEnter={(e) => e.currentTarget.style.background = 'var(--adm-bg-hover)'}
                            onMouseLeave={(e) => e.currentTarget.style.background = isSelected ? 'var(--adm-bg-hover)' : 'transparent'}
                          >
                            <div style={{
                              width: '20px',
                              height: '20px',
                              borderRadius: '50%',
                              background: 'rgba(var(--brand-rgb, 20, 169, 215), 0.15)',
                              border: '1px solid rgba(var(--brand-rgb, 20, 169, 215), 0.35)',
                              color: 'var(--adm-accent)',
                              fontSize: '0.64rem',
                              fontWeight: 800,
                              display: 'flex',
                              alignItems: 'center',
                              justifyContent: 'center',
                              flexShrink: 0,
                              overflow: 'hidden',
                            }}>
                              {collab.avatarUrl ? (
                                <img src={collab.avatarUrl} alt="" style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
                              ) : (
                                collab.name.charAt(0).toUpperCase()
                              )}
                            </div>
                            <div style={{ flex: 1, minWidth: 0 }}>
                              <div style={{ fontSize: '0.76rem', fontWeight: isSelected ? 800 : 600, color: 'var(--adm-text-title)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                                {collab.name}
                              </div>
                            </div>
                            {isSelected && <Check size={12} color="var(--adm-accent)" />}
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              </div>


                    </>
                  ),
                  closerId: (
                    <>
              {/* 2. Closer (Responsável Fechamento) */}
              {!isPostSale && (
                <div data-inspector-dropdown style={{ ...cardRowStyle, ...getMissingHighlightStyle('closerId'), position: 'relative' }}>
                  <span style={cardLabelStyle}>
                    {lbl('closerId', bySegment('Especialista', 'Closer'))} {isFieldMissing('closerId') && <span style={{ color: '#EF4444' }}>*</span>}
                  </span>
                  <div style={cardValueStyle}>
                    <div
                      onClick={() => {
                        if (isCloserLockedBySplit) return;
                        if (!readOnly) {
                          const next = !isCloserDropdownOpen;
                          closeAllDropdowns();
                          setIsCloserDropdownOpen(next);
                        }
                      }}
                      title={
                        isCloserLockedBySplit
                          ? 'Split Automático Ativo: O especialista deste lead é atribuído de forma sequencial pelo rodízio. Apenas Gerentes ou Master podem alterar manualmente.'
                          : (isSplitActiveForLead ? 'Split Automático Ativo neste negócio (Liberado para Gerência)' : undefined)
                      }
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        width: '100%',
                        cursor: isCloserLockedBySplit ? 'not-allowed' : (!readOnly ? 'pointer' : 'default'),
                        padding: '2px 0',
                        borderRadius: '6px',
                        background: isCloserDropdownOpen ? 'var(--adm-bg-hover)' : 'transparent',
                        opacity: isCloserLockedBySplit ? 0.85 : 1,
                        transition: 'background 0.15s ease',
                      }}
                      onMouseEnter={(e) => { if (!readOnly && !isCloserLockedBySplit) e.currentTarget.style.background = 'var(--adm-bg-hover)'; }}
                      onMouseLeave={(e) => { e.currentTarget.style.background = isCloserDropdownOpen ? 'var(--adm-bg-hover)' : 'transparent'; }}
                    >
                      {lead.closerId ? (
                        <div style={{ display: 'flex', alignItems: 'center', gap: '8px', minWidth: 0, flex: 1 }}>
                          <div style={{
                            width: '20px',
                            height: '20px',
                            borderRadius: '50%',
                            background: 'rgba(249, 115, 22, 0.15)',
                            border: '1px solid rgba(249, 115, 22, 0.35)',
                            color: '#F97316',
                            fontSize: '0.64rem',
                            fontWeight: 800,
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                            flexShrink: 0,
                            overflow: 'hidden',
                          }}>
                            {closerList.find(c => c.id === lead.closerId)?.avatarUrl ? (
                              <img src={closerList.find(c => c.id === lead.closerId)!.avatarUrl} alt="" style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
                            ) : (
                              (closerList.find(c => c.id === lead.closerId)?.name || lead.closerName || 'C').charAt(0).toUpperCase()
                            )}
                          </div>
                          <span style={{ fontSize: '0.78rem', fontWeight: 700, color: 'var(--adm-text-title)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                            {closerList.find(c => c.id === lead.closerId)?.name || lead.closerName || bySegment('Especialista', 'Closer')}
                          </span>
                        </div>
                      ) : (
                        <span style={{ fontSize: '0.76rem', color: 'var(--adm-text-muted)', fontStyle: 'italic' }}>
                          {isSplitActiveForLead ? 'Automático (rodízio)' : 'Atribuir especialista...'}
                        </span>
                      )}

                      <div style={{ display: 'flex', alignItems: 'center', gap: '4px', flexShrink: 0 }}>
                        {isSplitActiveForLead && (
                          <span
                            title={
                              isCloserLockedBySplit
                                ? 'Definido pelo rodízio do negócio. Não pode ser alterado manualmente.'
                                : 'Definido pelo rodízio do negócio. A Gerência pode alterar.'
                            }
                            style={{
                              fontSize: '0.60rem',
                              fontWeight: 700,
                              color: isCloserLockedBySplit ? '#10B981' : '#F59E0B',
                              background: isCloserLockedBySplit ? 'rgba(16, 185, 129, 0.12)' : 'rgba(245, 158, 11, 0.12)',
                              border: isCloserLockedBySplit ? '1px solid rgba(16, 185, 129, 0.25)' : '1px solid rgba(245, 158, 11, 0.3)',
                              padding: '1px 5px',
                              borderRadius: '4px',
                              display: 'flex',
                              alignItems: 'center',
                              gap: '3px',
                            }}
                          >
                            {isCloserLockedBySplit ? <Lock size={10} /> : <Unlock size={10} />}
                          </span>
                        )}

                        {lead.closerId && !readOnly && !isCloserLockedBySplit && (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              removeLeadCloser(lead.id);
                            }}
                            title="Desatribuir especialista"
                            style={{
                              background: 'transparent',
                              border: 'none',
                              color: 'var(--adm-text-muted)',
                              cursor: 'pointer',
                              padding: '2px',
                              display: 'flex',
                              alignItems: 'center',
                              opacity: 0.6,
                              transition: 'opacity 0.15s ease',
                            }}
                            onMouseEnter={(e) => e.currentTarget.style.opacity = '1'}
                            onMouseLeave={(e) => e.currentTarget.style.opacity = '0.6'}
                          >
                            <X size={12} />
                          </button>
                        )}
                        {!readOnly && !isCloserLockedBySplit && <ChevronDown size={12} color="var(--adm-text-muted)" />}
                      </div>
                    </div>

                    {/* Popover Custom Dropdown Closer */}
                    {isCloserDropdownOpen && (
                      <div style={{
                        position: 'absolute',
                        top: '100%',
                        left: 0,
                        right: 0,
                        marginTop: '4px',
                        background: 'var(--adm-bg-card)',
                        border: '1px solid var(--adm-border)',
                        borderRadius: '8px',
                        boxShadow: '0 8px 24px rgba(0,0,0,0.4)',
                        zIndex: 60,
                        maxHeight: '200px',
                        overflowY: 'auto',
                      }}>
                        {/* Opção Desatribuir */}
                        <div
                          onClick={() => {
                            removeLeadCloser(lead.id);
                            setIsCloserDropdownOpen(false);
                          }}
                          style={{
                            padding: '7px 10px',
                            cursor: 'pointer',
                            display: 'flex',
                            alignItems: 'center',
                            gap: '8px',
                            color: '#EF4444',
                            borderBottom: '1px solid var(--adm-border)',
                            fontSize: '0.74rem',
                            fontWeight: 700,
                          }}
                          onMouseEnter={(e) => e.currentTarget.style.background = 'rgba(239, 68, 68, 0.1)'}
                          onMouseLeave={(e) => e.currentTarget.style.background = 'transparent'}
                        >
                          <X size={13} color="#EF4444" />
                          <span>Desatribuir (Nenhum)</span>
                        </div>

                        {closerList.map((collab) => {
                          const isSelected = collab.id === lead.closerId;
                          return (
                            <div
                              key={collab.id}
                              onClick={() => {
                                assignLeadCloser(lead.id, collab.id);
                                setIsCloserDropdownOpen(false);
                              }}
                              style={{
                                padding: '7px 10px',
                                cursor: 'pointer',
                                display: 'flex',
                                alignItems: 'center',
                                gap: '8px',
                                background: isSelected ? 'var(--adm-bg-hover)' : 'transparent',
                                transition: 'background 0.15s ease',
                              }}
                              onMouseEnter={(e) => e.currentTarget.style.background = 'var(--adm-bg-hover)'}
                              onMouseLeave={(e) => e.currentTarget.style.background = isSelected ? 'var(--adm-bg-hover)' : 'transparent'}
                            >
                              <div style={{
                                width: '20px',
                                height: '20px',
                                borderRadius: '50%',
                                background: 'rgba(249, 115, 22, 0.15)',
                                border: '1px solid rgba(249, 115, 22, 0.35)',
                                color: '#F97316',
                                fontSize: '0.64rem',
                                fontWeight: 800,
                                display: 'flex',
                                alignItems: 'center',
                                justifyContent: 'center',
                                flexShrink: 0,
                                overflow: 'hidden',
                              }}>
                                {collab.avatarUrl ? (
                                  <img src={collab.avatarUrl} alt="" style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
                                ) : (
                                  collab.name.charAt(0).toUpperCase()
                                )}
                              </div>
                              <div style={{ flex: 1, minWidth: 0 }}>
                                <div style={{ fontSize: '0.76rem', fontWeight: isSelected ? 800 : 600, color: 'var(--adm-text-title)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                                  {collab.name}
                                </div>
                              </div>
                              {isSelected && <Check size={12} color="var(--adm-accent)" />}
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                </div>
              )}

                    </>
                  ),
                  temperature: (
                    <>
              {/* 3. Temperatura */}
              {!isPostSale && (
                <div data-inspector-dropdown style={{ ...cardRowStyle, position: 'relative' }}>
                  <span style={cardLabelStyle}>
                    {lbl('temperature', 'Temperatura')}
                  </span>
                  <div style={cardValueStyle}>
                    <div
                      onClick={() => {
                        if (!readOnly) {
                          const next = !isTempDropdownOpen;
                          closeAllDropdowns();
                          setIsTempDropdownOpen(next);
                        }
                      }}
                      style={{
                        display: 'inline-flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        width: '100%',
                        cursor: readOnly ? 'default' : 'pointer',
                        padding: '2px 0',
                      }}
                    >
                      <div style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
                        <div style={{
                          width: '8px',
                          height: '8px',
                          borderRadius: '50%',
                          background: (lead.temperature === 'hot') ? '#EF4444' : (lead.temperature === 'cold') ? 'var(--brand, #3B82F6)' : (lead.temperature === 'warm') ? '#F59E0B' : '#94A3B8',
                        }} />
                        <span style={{ fontSize: '0.80rem', fontWeight: 700, color: lead.temperature ? 'var(--adm-text-title)' : 'var(--adm-text-muted)' }}>
                          {lead.temperature ? optLabel('temperature', lead.temperature, lead.temperature === 'hot' ? 'Quente' : lead.temperature === 'cold' ? 'Frio' : 'Morno') : 'Sem Temperatura'}
                        </span>
                      </div>
                      {!readOnly && <ChevronDown size={12} color="var(--adm-text-muted)" />}
                    </div>

                    {/* Custom Popover Temperatura */}
                    {isTempDropdownOpen && (
                      <div style={{
                        position: 'absolute',
                        top: '100%',
                        left: 0,
                        right: 0,
                        marginTop: '4px',
                        background: 'var(--adm-bg-card)',
                        border: '1px solid var(--adm-border)',
                        borderRadius: '8px',
                        boxShadow: '0 8px 24px rgba(0,0,0,0.4)',
                        zIndex: 60,
                        overflow: 'hidden',
                      }}>
                        {[
                          { key: 'hot', label: 'Quente', color: '#EF4444' },
                          { key: 'warm', label: 'Morno', color: '#F59E0B' },
                          { key: 'cold', label: 'Frio', color: '#3B82F6' },
                          { key: 'none', label: 'Sem Temperatura (Limpar)', color: '#94A3B8' },
                        ].map((t) => (
                          <div
                            key={t.key}
                            onClick={() => {
                              handleUpdate({ temperature: t.key === 'none' ? undefined : (t.key as LeadTemperature) });
                              setIsTempDropdownOpen(false);
                            }}
                            style={{
                              display: 'flex',
                              alignItems: 'center',
                              gap: '8px',
                              padding: '8px 12px',
                              cursor: 'pointer',
                              fontSize: '0.76rem',
                              fontWeight: ((!lead.temperature && t.key === 'none') || lead.temperature === t.key) ? 800 : 500,
                              color: 'var(--adm-text-title)',
                              background: ((!lead.temperature && t.key === 'none') || lead.temperature === t.key) ? 'var(--adm-bg-hover)' : 'transparent',
                            }}
                            onMouseEnter={(e) => e.currentTarget.style.background = 'var(--adm-bg-hover)'}
                            onMouseLeave={(e) => e.currentTarget.style.background = ((!lead.temperature && t.key === 'none') || lead.temperature === t.key) ? 'var(--adm-bg-hover)' : 'transparent'}
                          >
                            <div style={{ width: '8px', height: '8px', borderRadius: '50%', background: t.color }} />
                            <span>{optLabel('temperature', t.key, t.label)}</span>
                            {((!lead.temperature && t.key === 'none') || lead.temperature === t.key) && <Check size={12} style={{ marginLeft: 'auto' }} />}
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              )}

                    </>
                  ),
                  dealValue: (
                    <>
              {/* 4. Valor Venda R$ */}
              <div style={{ ...cardRowStyle, ...getMissingHighlightStyle('dealValue') }}>
                <span style={cardLabelStyle}>
                  {lbl('dealValue', 'Valor Venda')} {isFieldMissing('dealValue') && <span style={{ color: '#EF4444' }}>*</span>}
                </span>
                <div style={{ ...cardValueStyle, display: 'flex', alignItems: 'center', flexWrap: 'nowrap', gap: '4px' }}>
                  <span style={{ color: '#10B981', fontWeight: 900, fontSize: '0.82rem', flexShrink: 0 }}>R$</span>
                  <input
                    type="text"
                    disabled={effectiveReadOnly}
                    placeholder="0,00"
                    value={draftDealValue}
                    onChange={(e) => setDraftDealValue(maskCurrencyInput(e.target.value))}
                    onBlur={() => {
                      const cleaned = draftDealValue.replace(/\./g, '').replace(',', '.');
                      const num = parseFloat(cleaned) || 0;
                      handleUpdate({ dealValue: num || undefined, estimatedBudget: num || undefined });
                    }}
                    onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur(); }}
                    style={{ ...seamlessInputStyle, fontWeight: 800, color: '#10B981', fontSize: '0.86rem' }}
                    onFocus={(e) => { e.target.style.borderBottomColor = '#10B981'; }}
                    onBlurCapture={(e) => { e.target.style.borderBottomColor = 'transparent'; }}
                  />
                </div>
              </div>

                    </>
                  ),
                  downPayment: (
                    <>
              {/* 5. Entrada R$ */}
              <div style={{ ...cardRowStyle, ...getMissingHighlightStyle('downPayment') }}>
                <span style={cardLabelStyle}>
                  {lbl('downPayment', 'Entrada')} {isFieldMissing('downPayment') && <span style={{ color: '#EF4444' }}>*</span>}
                </span>
                <div style={{ ...cardValueStyle, display: 'flex', alignItems: 'center', flexWrap: 'nowrap', gap: '4px' }}>
                  <span style={{ fontSize: '0.82rem', fontWeight: 800, color: 'var(--adm-text-muted)', flexShrink: 0 }}>R$</span>
                  <input
                    type="text"
                    disabled={effectiveReadOnly}
                    placeholder="0,00"
                    value={draftDownPayment}
                    onChange={(e) => setDraftDownPayment(maskCurrencyInput(e.target.value))}
                    onBlur={() => {
                      const num = draftDownPayment ? parseFloat(draftDownPayment.replace(/\./g, '').replace(',', '.')) : 0;
                      handleUpdate({ downPayment: num || undefined });
                    }}
                    style={seamlessInputStyle}
                  />
                </div>
              </div>

                    </>
                  ),
                  installments: (
                    <>
              {/* 6. Parcelas */}
              <div style={{ ...cardRowStyle, ...getMissingHighlightStyle('installments') }}>
                <span style={cardLabelStyle}>
                  {lbl('installments', 'Parcelas')} {isFieldMissing('installments') && <span style={{ color: '#EF4444' }}>*</span>}
                </span>
                <div style={cardValueStyle}>
                  <input
                    type="number"
                    disabled={effectiveReadOnly}
                    placeholder="Ex: 10, 12, 24"
                    value={draftInstallments}
                    onChange={(e) => setDraftInstallments(e.target.value)}
                    onBlur={() => {
                      const num = draftInstallments ? parseInt(draftInstallments, 10) : undefined;
                      handleUpdate({ installments: num });
                    }}
                    style={seamlessInputStyle}
                  />
                </div>
              </div>

                    </>
                  ),
                  hasCreditCard: (
                    <>
              {/* 7. Cartão de Crédito */}
              <div data-inspector-dropdown style={{ ...cardRowStyle, ...getMissingHighlightStyle('hasCreditCard'), position: 'relative' }}>
                <span style={cardLabelStyle}>
                  {lbl('hasCreditCard', 'Cartão Crédito')} {isFieldMissing('hasCreditCard') && <span style={{ color: '#EF4444' }}>*</span>}
                </span>
                <div style={cardValueStyle}>
                  <div
                    onClick={() => {
                      if (!readOnly) {
                        const next = !isCreditCardDropdownOpen;
                        closeAllDropdowns();
                        setIsCreditCardDropdownOpen(next);
                      }
                    }}
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      width: '100%',
                      cursor: readOnly ? 'default' : 'pointer',
                      padding: '2px 0',
                    }}
                  >
                    <span style={{
                      fontSize: '0.80rem',
                      fontWeight: 700,
                      color: effectiveCreditCard === true ? '#10B981' : effectiveCreditCard === false ? '#EF4444' : 'var(--adm-text-muted)',
                    }}>
                      {effectiveCreditCard === true ? 'Sim' : effectiveCreditCard === false ? 'Não' : 'Não informado'}
                    </span>
                    {!readOnly && <ChevronDown size={12} color="var(--adm-text-muted)" />}
                  </div>

                  {/* Popover Cartão de Crédito */}
                  {isCreditCardDropdownOpen && (
                    <div style={{
                      position: 'absolute',
                      top: '100%',
                      left: 0,
                      right: 0,
                      marginTop: '4px',
                      background: 'var(--adm-bg-card)',
                      border: '1px solid var(--adm-border)',
                      borderRadius: '8px',
                      boxShadow: '0 8px 24px rgba(0,0,0,0.4)',
                      zIndex: 60,
                      overflow: 'hidden',
                    }}>
                      {[
                        { val: true, label: 'Sim', color: '#10B981', icon: CheckCircle2 },
                        { val: false, label: 'Não', color: '#EF4444', icon: X },
                        { val: undefined, label: 'Não informado', color: 'var(--adm-text-muted)', icon: Clock },
                      ].map(opt => {
                        const isSelected = effectiveCreditCard === opt.val;
                        const Icon = opt.icon;
                        return (
                          <div
                            key={String(opt.val)}
                            onClick={() => {
                              handleUpdate({ hasCreditCard: (opt.val ?? null) as boolean | undefined });
                              setContactCreditCard(opt.val === undefined ? null : opt.val);
                              if (lead.phone && creditCardMasterId) {
                                void contactService.setHasCreditCard(creditCardMasterId, lead.phone, opt.val === undefined ? null : opt.val, lead.venueId);
                              }
                              setIsCreditCardDropdownOpen(false);
                            }}
                            style={{
                              display: 'flex',
                              alignItems: 'center',
                              gap: '8px',
                              padding: '8px 12px',
                              cursor: 'pointer',
                              fontSize: '0.76rem',
                              fontWeight: isSelected ? 800 : 500,
                              color: 'var(--adm-text-title)',
                              background: isSelected ? 'var(--adm-bg-hover)' : 'transparent',
                            }}
                            onMouseEnter={(e) => e.currentTarget.style.background = 'var(--adm-bg-hover)'}
                            onMouseLeave={(e) => e.currentTarget.style.background = isSelected ? 'var(--adm-bg-hover)' : 'transparent'}
                          >
                            <Icon size={12} color={opt.color} />
                            <span>{opt.label}</span>
                            {isSelected && <Check size={12} style={{ marginLeft: 'auto' }} />}
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              </div>

                    </>
                  ),
                  eventType: (
                    <>
              {/* 8. Tipo de Evento (Dropdown Popover Integrado) */}
              <div data-inspector-dropdown style={{ ...cardRowStyle, ...getMissingHighlightStyle('eventType'), position: 'relative' }}>
                <span style={cardLabelStyle}>
                  {lbl('eventType', 'Tipo Evento')} {isFieldMissing('eventType') && <span style={{ color: '#EF4444' }}>*</span>}
                </span>
                <div style={cardValueStyle}>
                  <div
                    onClick={() => {
                      if (!readOnly) {
                        const next = !isEventTypeDropdownOpen;
                        closeAllDropdowns();
                        setIsEventTypeDropdownOpen(next);
                      }
                    }}
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      width: '100%',
                      cursor: readOnly ? 'default' : 'pointer',
                      padding: '2px 0',
                    }}
                  >
                    <span style={{
                      fontSize: '0.80rem',
                      fontWeight: 700,
                      color: lead.eventType ? 'var(--adm-text-title)' : 'var(--adm-text-muted)',
                    }}>
                      {formatEventType(lead.eventType, 'Sem marcação')}
                    </span>
                    {!readOnly && <ChevronDown size={12} color="var(--adm-text-muted)" />}
                  </div>

                  {isEventTypeDropdownOpen && (
                    <div style={{
                      position: 'absolute',
                      top: '100%',
                      left: 0,
                      right: 0,
                      marginTop: '4px',
                      background: 'var(--adm-bg-card)',
                      border: '1px solid var(--adm-border)',
                      borderRadius: '8px',
                      boxShadow: '0 8px 24px rgba(0,0,0,0.4)',
                      zIndex: 60,
                      overflow: 'hidden',
                    }}>
                      <div
                        onClick={() => {
                          handleUpdate({ eventType: '' as any });
                          setIsEventTypeDropdownOpen(false);
                        }}
                        style={{
                          padding: '8px 12px',
                          cursor: 'pointer',
                          fontSize: '0.78rem',
                          fontWeight: !lead.eventType ? 800 : 500,
                          color: !lead.eventType ? 'var(--adm-accent)' : 'var(--adm-text-muted)',
                          background: !lead.eventType ? 'var(--adm-bg-hover)' : 'transparent',
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'space-between',
                          borderBottom: '1px solid var(--adm-border)',
                        }}
                        onMouseEnter={(e) => e.currentTarget.style.background = 'var(--adm-bg-hover)'}
                        onMouseLeave={(e) => e.currentTarget.style.background = !lead.eventType ? 'var(--adm-bg-hover)' : 'transparent'}
                      >
                        <span>Sem marcação (Em branco)</span>
                        {!lead.eventType && <Check size={12} color="var(--adm-accent)" />}
                      </div>

                      {(DEFAULT_EVENT_TYPES as LeadEventType[]).map((opt) => (
                        <div
                          key={opt}
                          onClick={() => {
                            handleUpdate({ eventType: opt });
                            setIsEventTypeDropdownOpen(false);
                          }}
                          style={{
                            padding: '8px 12px',
                            cursor: 'pointer',
                            fontSize: '0.78rem',
                            fontWeight: lead.eventType === opt ? 800 : 500,
                            color: 'var(--adm-text-title)',
                            background: lead.eventType === opt ? 'var(--adm-bg-hover)' : 'transparent',
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'space-between',
                          }}
                          onMouseEnter={(e) => e.currentTarget.style.background = 'var(--adm-bg-hover)'}
                          onMouseLeave={(e) => e.currentTarget.style.background = lead.eventType === opt ? 'var(--adm-bg-hover)' : 'transparent'}
                        >
                          <span>{opt}</span>
                          {lead.eventType === opt && <Check size={12} color="var(--adm-accent)" />}
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>

                    </>
                  ),
                  estimatedGuests: (
                    <>
              {/* 9. N° Pessoas */}
              <div style={{ ...cardRowStyle, ...getMissingHighlightStyle('estimatedGuests') }}>
                <span style={cardLabelStyle}>
                  {lbl('estimatedGuests', 'N° Pessoas')} {isFieldMissing('estimatedGuests') && <span style={{ color: '#EF4444' }}>*</span>}
                </span>
                <div style={cardValueStyle}>
                  <input
                    type="number"
                    disabled={effectiveReadOnly}
                    placeholder="0 convidados"
                    value={draftEstimatedGuests}
                    onChange={(e) => setDraftEstimatedGuests(e.target.value)}
                    onBlur={() => {
                      const num = draftEstimatedGuests ? parseInt(draftEstimatedGuests, 10) : undefined;
                      handleUpdate({ estimatedGuests: num });
                    }}
                    style={seamlessInputStyle}
                  />
                </div>
              </div>

                    </>
                  ),
                  desiredPeriod: (
                    <>
              {/* 10. Período Desejado */}
              <div style={{ ...cardRowStyle, ...getMissingHighlightStyle('desiredPeriod') }}>
                <span style={cardLabelStyle}>
                  {lbl('desiredPeriod', 'Período')} {isFieldMissing('desiredPeriod') && <span style={{ color: '#EF4444' }}>*</span>}
                </span>
                <div style={cardValueStyle}>
                  <input
                    type="text"
                    disabled={effectiveReadOnly}
                    placeholder="Ex: 2º Semestre 2026, Outubro..."
                    value={draftDesiredPeriod}
                    onChange={(e) => setDraftDesiredPeriod(e.target.value)}
                    onBlur={() => handleUpdate({ desiredPeriod: draftDesiredPeriod.trim() || undefined })}
                    style={seamlessInputStyle}
                  />
                </div>
              </div>

                    </>
                  ),
                  packageSold: (
                    <>
              {/* 11. Pacote de Interesse / Vendido */}
              <div style={{ ...cardRowStyle, ...getMissingHighlightStyle('packageSold') }}>
                <span style={cardLabelStyle}>
                  {lbl('packageSold', bySegment('Pacote', 'Produto/serviço'))} {isFieldMissing('packageSold') && <span style={{ color: '#EF4444' }}>*</span>}
                </span>
                <div style={cardValueStyle}>
                  <CatalogField
                    area="comercial" venueId={lead.venueId} funnelId={lead.funnelId} value={draftPackageSold} itemId={lead.productItemId} qty={lead.productQty}
                    disabled={effectiveReadOnly}
                    placeholder={bySegment('Ex: Pacote Ouro, Completo, Buffet...', 'Ex: Plano de gestão de tráfego')}
                    style={seamlessInputStyle}
                    onText={text => { const v = text.trim() || undefined; setDraftPackageSold(text); handleUpdate({ packageSold: v, interestService: v, productItemId: null, productQty: null }); }}
                    onPick={(item, qty) => { setDraftPackageSold(item.name); handleUpdate({ packageSold: item.name, interestService: item.name, productItemId: item.id, productQty: qty, dealValue: catalogValue(item, qty) }); }}
                  />
                </div>
              </div>

                    </>
                  ),
                  paymentMethod: (
                    <>
              {/* 12. Forma de Pagamento */}
              <div style={{ ...cardRowStyle, ...getMissingHighlightStyle('paymentMethod') }}>
                <span style={cardLabelStyle}>
                  {lbl('paymentMethod', 'Pagamento')} {isFieldMissing('paymentMethod') && <span style={{ color: '#EF4444' }}>*</span>}
                </span>
                <div style={cardValueStyle}>
                  <input
                    type="text"
                    disabled={effectiveReadOnly}
                    placeholder="Ex: PIX, Cartão 12x, Sinal + Parcelas..."
                    value={draftPaymentMethod}
                    onChange={(e) => setDraftPaymentMethod(e.target.value)}
                    onBlur={() => handleUpdate({ paymentMethod: draftPaymentMethod.trim() || undefined })}
                    style={seamlessInputStyle}
                  />
                </div>
              </div>

                    </>
                  ),
                  eventDate: (
                    <>
              {/* Data do evento: sempre disponível na ficha, seja quem for o contato principal */}
              <div style={cardRowStyle}>
                <span style={cardLabelStyle}>{lbl('eventDate', 'Data Evento')}</span>
                <div style={cardValueStyle}>
                  <DateField
                    value={String(lead.eventDate || lead.partyDate || '').slice(0, 10)}
                    disabled={effectiveReadOnly}
                    onChange={(e) => handleUpdate({ eventDate: e.target.value, partyDate: e.target.value, ...(e.target.value ? { eventYear: e.target.value.slice(0, 4) } : {}) })}
                    style={seamlessInputStyle}
                  />
                </div>
              </div>

                    </>
                  ),
                  eventYear: (
                    <>
              {/* 13. Ano Evento */}
              <div style={cardRowStyle}>
                <span style={cardLabelStyle}>{lbl('eventYear', 'Ano Evento')}</span>
                <div style={cardValueStyle}>
                  <input
                    type="text"
                    disabled={effectiveReadOnly}
                    placeholder="Ex: 2026, 2027"
                    value={draftEventYear}
                    onChange={(e) => setDraftEventYear(e.target.value)}
                    onBlur={() => {
                      handleUpdate({ eventYear: draftEventYear.trim() || undefined });
                    }}
                    style={seamlessInputStyle}
                  />
                </div>
              </div>

                    </>
                  ),
                  urgencyLevel: (
                    <>
              {/* 11. Nível Urgência */}
              <div data-inspector-dropdown style={{ ...cardRowStyle, position: 'relative' }}>
                <span style={cardLabelStyle}>{lbl('urgencyLevel', 'Urgência')}</span>
                <div style={cardValueStyle}>
                  <div
                    onClick={() => {
                      if (!readOnly) {
                        const next = !isUrgencyDropdownOpen;
                        closeAllDropdowns();
                        setIsUrgencyDropdownOpen(next);
                      }
                    }}
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      width: '100%',
                      cursor: readOnly ? 'default' : 'pointer',
                      padding: '2px 0',
                    }}
                  >
                    <div style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
                      <div style={{
                        width: '8px',
                        height: '8px',
                        borderRadius: '50%',
                        background: lead.urgencyLevel === 'baixa' ? '#10B981' : lead.urgencyLevel === 'media' ? '#F59E0B' : lead.urgencyLevel === 'alta' ? '#F97316' : lead.urgencyLevel === 'imediata' ? '#EF4444' : '#94A3B8',
                      }} />
                      <span style={{ fontSize: '0.80rem', fontWeight: 700, color: lead.urgencyLevel ? 'var(--adm-text-title)' : 'var(--adm-text-muted)' }}>
                        {lead.urgencyLevel ? optLabel('urgencyLevel', lead.urgencyLevel, URGENCY_OPTIONS.find(o => o.key === lead.urgencyLevel)?.label || 'Não Definida') : 'Não Definida'}
                      </span>
                    </div>
                    {!readOnly && <ChevronDown size={12} color="var(--adm-text-muted)" />}
                  </div>

                  {isUrgencyDropdownOpen && (
                    <div style={{
                      position: 'absolute',
                      top: '100%',
                      left: 0,
                      right: 0,
                      marginTop: '4px',
                      background: 'var(--adm-bg-card)',
                      border: '1px solid var(--adm-border)',
                      borderRadius: '8px',
                      boxShadow: '0 8px 24px rgba(0,0,0,0.4)',
                      zIndex: 60,
                      overflow: 'hidden',
                    }}>
                      {URGENCY_OPTIONS.map((opt) => (
                        <div
                          key={opt.key}
                          onClick={() => {
                            handleUpdate({ urgencyLevel: (opt.key || null) as any });
                            setIsUrgencyDropdownOpen(false);
                          }}
                          style={{
                            display: 'flex',
                            alignItems: 'center',
                            gap: '8px',
                            padding: '8px 12px',
                            cursor: 'pointer',
                            fontSize: '0.76rem',
                            fontWeight: ((!lead.urgencyLevel && !opt.key) || lead.urgencyLevel === opt.key) ? 800 : 500,
                            color: 'var(--adm-text-title)',
                            background: ((!lead.urgencyLevel && !opt.key) || lead.urgencyLevel === opt.key) ? 'var(--adm-bg-hover)' : 'transparent',
                          }}
                          onMouseEnter={(e) => e.currentTarget.style.background = 'var(--adm-bg-hover)'}
                          onMouseLeave={(e) => e.currentTarget.style.background = ((!lead.urgencyLevel && !opt.key) || lead.urgencyLevel === opt.key) ? 'var(--adm-bg-hover)' : 'transparent'}
                        >
                          <div style={{ width: '8px', height: '8px', borderRadius: '50%', background: opt.color }} />
                          <span>{optLabel('urgencyLevel', opt.key, opt.label)}</span>
                          {((!lead.urgencyLevel && !opt.key) || lead.urgencyLevel === opt.key) && <Check size={12} style={{ marginLeft: 'auto' }} />}
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>

                    </>
                  ),
                  decisionMakers: (
                    <>
              {/* 14. Decisores */}
              <div style={cardRowStyle}>
                <span style={cardLabelStyle}>{lbl('decisionMakers', 'Decisores')}</span>
                <div style={cardValueStyle}>
                  <input
                    type="text"
                    disabled={effectiveReadOnly}
                    placeholder="Ex: Pais, Noivos, Debutante"
                    value={draftDecisionMakers}
                    onChange={(e) => setDraftDecisionMakers(e.target.value)}
                    onBlur={() => {
                      handleUpdate({ decisionMakers: draftDecisionMakers.trim() || undefined });
                    }}
                    style={seamlessInputStyle}
                  />
                </div>
              </div>

                    </>
                  ),
                  neighborhood: (
                    <>
              {/* 15. Bairro */}
              <div style={cardRowStyle}>
                <span style={cardLabelStyle}>{lbl('neighborhood', 'Bairro')}</span>
                <div style={cardValueStyle}>
                  <input
                    type="text"
                    disabled={effectiveReadOnly}
                    placeholder="Bairro do cliente"
                    value={draftNeighborhood}
                    onChange={(e) => setDraftNeighborhood(e.target.value)}
                    onBlur={() => handleUpdate({ neighborhood: draftNeighborhood.trim() || undefined })}
                    style={seamlessInputStyle}
                  />
                </div>
              </div>

                    </>
                  ),
                  profession: (
                    <>
              {/* 16. Profissão */}
              <div style={cardRowStyle}>
                <span style={cardLabelStyle}>{lbl('profession', bySegment('Profissão', 'Cargo'))}</span>
                <div style={cardValueStyle}>
                  <input
                    type="text"
                    disabled={effectiveReadOnly}
                    placeholder={bySegment('Profissão do contratante', 'Cargo na empresa')}
                    value={draftProfession}
                    onChange={(e) => setDraftProfession(e.target.value)}
                    onBlur={() => handleUpdate({ profession: draftProfession.trim() || undefined })}
                    style={seamlessInputStyle}
                  />
                </div>
              </div>

                    </>
                  ),
                };
                // estes campos já se destacam sozinhos por isFieldMissing; os demais ganham a moldura
                const SELF_HIGHLIGHT = new Set(['sdrId', 'closerId', 'dealValue', 'downPayment', 'installments', 'hasCreditCard', 'eventType', 'estimatedGuests', 'desiredPeriod', 'packageSold', 'paymentMethod']);
                // campo com tipo ou opções trocados no editor: linha genérica no lugar da de sempre
                const configuredRow = (f: SheetLayoutField) => {
                  const textColumn = TEXT_COLUMNS.includes(f.key);
                  const native = (lead as any)[f.key];
                  const stored = String(lead.customFieldValues?.[fichaValueKey(f.key)] ?? '');
                  // se o dado mudou por outro caminho (ex.: fechamento), vale o do sistema
                  const derivedNow = stored ? deriveNativeValue(f.key, stored) : undefined;
                  const current = textColumn ? String(native ?? '')
                    : stored && (derivedNow === undefined || derivedNow === native) ? stored
                    : typeof native === 'boolean' ? (native ? 'Sim' : 'Não')
                    : native ? String(native) : '';
                  const save = (v: string) => {
                    if (textColumn) {
                      handleUpdate((f.key === 'packageSold' ? { packageSold: v, interestService: v } : { [f.key]: v }) as any);
                      return;
                    }
                    const derived = deriveNativeValue(f.key, v);
                    const kind = f.key === 'hasCreditCard' ? null : 0;
                    handleUpdate({
                      customFieldValues: { ...(lead.customFieldValues || {}), [fichaValueKey(f.key)]: v },
                      ...(f.key !== 'eventDate' ? { [f.key]: derived ?? kind } : {}),
                    } as any);
                  };
                  const asList = fieldTypeOf(f) === 'select';
                  const base = f.options || (f.key === 'eventType' ? DEFAULT_EVENT_TYPES : []);
                  const options = current && !base.includes(current) ? [current, ...base] : base;
                  return (
                    <div style={{ ...cardRowStyle, ...(SELF_HIGHLIGHT.has(f.key) ? getMissingHighlightStyle(f.key) : {}) }}>
                      <span style={cardLabelStyle}>{lbl(f.key, LEAD_FIELD_BY_KEY[f.key]?.label || f.key)}</span>
                      <div style={cardValueStyle}>
                        {asList ? (
                          <Select value={current} disabled={effectiveReadOnly} onChange={e => save(e.target.value)} style={cardSelectStyle}>
                            <option value="">Selecione...</option>
                            {options.map(o => <option key={o} value={o}>{o}</option>)}
                          </Select>
                        ) : (
                          <input key={`${lead.id}:${current}`} type="text" defaultValue={current} disabled={effectiveReadOnly}
                            onBlur={e => { if (e.target.value.trim() !== current) save(e.target.value.trim()); }} style={seamlessInputStyle} />
                        )}
                      </div>
                    </div>
                  );
                };
                return (<>{layout.sections.map((sec, si) => (
                  <React.Fragment key={sec.id}>
                    <div style={si === 0 ? fieldGroupFirstStyle : fieldGroupStyle}>{sec.title}</div>
                    {sec.fields.filter(f => !f.hidden).map(f => {
                      const cf = f.key.startsWith('cf_') ? leadFunnel?.customFields?.find(c => `cf_${c.id}` === f.key) : undefined;
                      const row = cf ? renderCustomFieldRow(cf) : isConfiguredField(f) ? configuredRow(f) : sheetRows[f.key];
                      const pending = !SELF_HIGHLIGHT.has(f.key) && forcedMissing.has(f.key) && !isFieldFilled(lead, f.key);
                      return <React.Fragment key={f.key}>{pending ? <div style={{ border: '1.5px solid #EF4444', borderRadius: 8, background: 'rgba(239, 68, 68, 0.08)', boxShadow: '0 0 0 2px rgba(239, 68, 68, 0.2)' }}>{row}</div> : row}</React.Fragment>;
                    })}
                  </React.Fragment>
                ))}
                {/* Agente de IA e campanhas ficam à parte: a seção Responsáveis fica só com SDR e Especialista */}
                {leadFunnel && !leadFunnel.isPostSale && (agentSnapForSdr.agents.some(a => a.active && a.funnelIds.includes((lead as any).funnelId || '')) || agentSnapForSdr.states.has(lead.id)) && (
                  <>
                    <div style={fieldGroupStyle}>Avatar de IA</div>
                    <AgentResponsibleField leadId={lead.id} funnelId={(lead as any).funnelId} readOnly={readOnly} rowStyle={{ ...cardRowStyle, minHeight: '22px', paddingTop: 0, paddingBottom: 0 }} labelStyle={cardLabelStyle} valueStyle={cardValueStyle} />
                    <FollowUpOptOutRow masterId={(lead as any).masterId || currentUser?.masterId || currentUser?.id} leadId={lead.id} readOnly={readOnly} rowStyle={{ ...cardRowStyle, minHeight: '22px', paddingTop: 0, paddingBottom: 0 }} labelStyle={cardLabelStyle} />
                  </>
                )}
                </>);
              })()}
            </div>

            {/* ── SEÇÃO 2: ANIVERSARIANTE & CONTATOS VINCULADOS ── */}
            <div style={{ ...sectionTitleStyle, marginTop: '6px' }}>
              <Users size={13} color="var(--adm-accent)" />
              <span>{bySegment('Contatos Vinculados & Homenageados', 'Contatos vinculados')}</span>
            </div>

            {/* Modal de Conflito de Telefone Duplicado */}
            {duplicateConflict && (
              <div style={{
                position: 'fixed',
                inset: 0,
                background: 'rgba(0, 0, 0, 0.65)',
                backdropFilter: 'blur(3px)',
                zIndex: 9999,
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                padding: '16px',
              }}>
                <div style={{
                  background: 'var(--adm-bg-card)',
                  border: '1px solid var(--adm-border)',
                  borderRadius: '12px',
                  maxWidth: '420px',
                  width: '100%',
                  padding: '20px',
                  boxShadow: '0 16px 40px rgba(0,0,0,0.4)',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '14px',
                }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                    <div style={{
                      width: '36px',
                      height: '36px',
                      borderRadius: '50%',
                      background: 'rgba(239, 68, 68, 0.15)',
                      color: '#EF4444',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      flexShrink: 0,
                    }}>
                      <Users size={18} />
                    </div>
                    <div>
                      <h4 style={{ margin: 0, fontSize: '0.92rem', fontWeight: 800, color: 'var(--adm-text-title)' }}>
                        WhatsApp Já Cadastrado
                      </h4>
                      <p style={{ margin: '2px 0 0 0', fontSize: '0.74rem', color: 'var(--adm-text-muted)' }}>
                        Conflito de vínculo de contato
                      </p>
                    </div>
                  </div>

                  <p style={{ margin: 0, fontSize: '0.80rem', color: 'var(--adm-text-body)', lineHeight: 1.5 }}>
                    O WhatsApp <strong>{formatPhone(duplicateConflict.phone)}</strong> já está vinculado ao lead <strong>"{duplicateConflict.existingLead.name}"</strong>.
                  </p>

                  <p style={{ margin: 0, fontSize: '0.78rem', color: 'var(--adm-text-muted)', lineHeight: 1.4 }}>
                    Deseja desvincular este contato do lead anterior e vinculá-lo a este lead atual?
                  </p>

                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'flex-end', gap: '8px', marginTop: '6px' }}>
                    <button
                      type="button"
                      onClick={() => setDuplicateConflict(null)}
                      style={{
                        padding: '7px 14px',
                        borderRadius: '7px',
                        background: 'transparent',
                        border: '1px solid var(--adm-border)',
                        color: 'var(--adm-text-title)',
                        fontSize: '0.76rem',
                        fontWeight: 600,
                        cursor: 'pointer',
                      }}
                    >
                      Cancelar
                    </button>
                    <button
                      type="button"
                      onClick={() => handleResolveDuplicateConflict(true)}
                      style={{
                        padding: '7px 14px',
                        borderRadius: '7px',
                        background: 'var(--adm-accent)',
                        border: 'none',
                        color: 'var(--brand-on, #fff)',
                        fontSize: '0.76rem',
                        fontWeight: 700,
                        cursor: 'pointer',
                        boxShadow: '0 2px 6px rgba(var(--brand-rgb, 20, 169, 215), 0.3)',
                      }}
                    >
                      Desvincular e Vincular a este
                    </button>
                  </div>
                </div>
              </div>
            )}

            {/* LISTAGEM MODULAR DE CONTATOS */}
            <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
              {[false, true].map(honoree => (honoree ? hasHonorees : hasOthers) && (
                <div key={String(honoree)} style={{ order: groupOrder(honoree), fontSize: '0.68rem', fontWeight: 800, textTransform: 'uppercase', letterSpacing: '0.06em', color: 'var(--adm-text-muted)' }}>
                  {honoree ? 'Homenageados' : 'Contatos'}
                </div>
              ))}

              {/* CARD 1: CONTATO PRINCIPAL (LEAD) */}
              <div style={{ ...cardStyle, order: contactOrder(mainIsHonoree, isMainDecisor) }}>
                {/* Header do Contato Principal */}
                <div style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  paddingBottom: '6px',
                  borderBottom: '1px solid var(--adm-border)',
                  gap: '8px',
                  ...(isFieldMissing('birthdayPersonName') ? {
                    border: '1.5px solid #EF4444',
                    borderRadius: '8px',
                    background: 'rgba(239, 68, 68, 0.08)',
                    padding: '6px 8px',
                  } : {}),
                }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flex: 1, minWidth: 0 }}>
                    <div style={{
                      width: '34px',
                      height: '34px',
                      borderRadius: '50%',
                      background: 'linear-gradient(135deg, var(--brand, #14A9D7) 0%, #0D82A6 100%)',
                      color: 'var(--brand-on, #fff)',
                      fontSize: '0.80rem',
                      fontWeight: 800,
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      flexShrink: 0,
                      boxShadow: '0 2px 6px rgba(var(--brand-rgb, 20, 169, 215),0.3)',
                    }}>
                      {draftName ? draftName.trim().substring(0, 2).toUpperCase() : 'CT'}
                    </div>

                    <div style={{ flex: 1, minWidth: 0 }}>
                      <input
                        type="text"
                        value={draftName}
                        disabled={effectiveReadOnly}
                        onChange={(e) => setDraftName(e.target.value)}
                        onBlur={() => {
                          if (draftName.trim() && draftName !== lead.name) {
                            handleUpdate({ name: draftName.trim() });
                          }
                        }}
                        onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur(); }}
                        placeholder="Nome do contato principal..."
                        style={{
                          ...seamlessInputStyle,
                          fontWeight: 800,
                          fontSize: '0.90rem',
                          color: 'var(--adm-text-title)',
                        }}
                        onFocus={(e) => { e.target.style.borderBottomColor = 'var(--adm-accent)'; }}
                        onBlurCapture={(e) => { e.target.style.borderBottomColor = 'transparent'; }}
                      />
                    </div>
                  </div>

                  {/* Decisor Badge / Botão */}
                  <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexShrink: 0 }}>
                    {isFieldMissing('birthdayPersonName') && (
                      <span style={{ fontSize: '0.62rem', color: '#EF4444', fontWeight: 800 }}>* Nome Obrigatório</span>
                    )}
                    {lead.primaryContactRole === 'debutante' ? (
                      <span style={{
                        fontSize: '0.65rem',
                        fontWeight: 700,
                        color: '#A855F7',
                        background: 'rgba(168, 85, 247, 0.12)',
                        border: '1px solid rgba(168, 85, 247, 0.35)',
                        padding: '3px 8px',
                        borderRadius: '6px',
                        whiteSpace: 'nowrap',
                      }}>
                        Debutante (Não Decisora)
                      </span>
                    ) : isMainDecisor ? (
                      <span style={{
                        fontSize: '0.65rem',
                        fontWeight: 800,
                        color: '#10B981',
                        background: 'rgba(16, 185, 129, 0.12)',
                        border: '1px solid rgba(16, 185, 129, 0.35)',
                        padding: '3px 8px',
                        borderRadius: '6px',
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: '4px',
                        whiteSpace: 'nowrap',
                      }}>
                        <Check size={11} /> Decisor
                      </span>
                    ) : !effectiveReadOnly ? (
                      <button
                        type="button"
                        onClick={handleSetLeadAsDecisor}
                        style={{
                          background: 'var(--adm-bg-input)',
                          border: '1px solid var(--adm-border)',
                          color: 'var(--adm-text-title)',
                          borderRadius: '6px',
                          padding: '3px 8px',
                          fontSize: '0.66rem',
                          fontWeight: 700,
                          cursor: 'pointer',
                          whiteSpace: 'nowrap',
                          transition: 'background-color 0.15s ease, border-color 0.15s ease, color 0.15s ease, box-shadow 0.15s ease, opacity 0.15s ease, transform 0.15s ease',
                        }}
                        onMouseEnter={(e) => { e.currentTarget.style.borderColor = 'var(--adm-accent)'; }}
                        onMouseLeave={(e) => { e.currentTarget.style.borderColor = 'var(--adm-border)'; }}
                      >
                        Tornar Decisor
                      </button>
                    ) : null}
                  </div>
                </div>

                {/* Papel / Relação do Contato Principal */}
                <div style={cardRowStyle}>
                  <span style={cardLabelStyle}>Relação</span>
                  <div style={cardValueStyle}>
                    <Select
                      value={lead.primaryContactRole || 'indefinido'}
                      disabled={effectiveReadOnly}
                      onChange={(e) => handleUpdate({ primaryContactRole: e.target.value as LeadContactRole })}
                      style={{
                        ...seamlessInputStyle,
                        cursor: !effectiveReadOnly ? 'pointer' : 'default',
                        fontWeight: 700,
                        color: 'var(--adm-accent)',
                        background: 'transparent',
                        padding: '2px 0',
                      }}
                    >
                      <option value="indefinido">Indefinido</option>
                      <option value="debutante" disabled={Boolean(alreadyHasDebutanteOrAniversariante.subContactId)}>
                        Debutante (15 Anos) {alreadyHasDebutanteOrAniversariante.subContactId ? '• Já cadastrada nos contatos' : ''}
                      </option>
                      <option value="aniversariante" disabled={Boolean(alreadyHasDebutanteOrAniversariante.subContactId)}>
                        Aniversariante {alreadyHasDebutanteOrAniversariante.subContactId ? '• Já cadastrado nos contatos' : ''}
                      </option>
                      <option value="mother">Mãe</option>
                      <option value="father">Pai</option>
                      <option value="responsavel">Responsável Legal</option>
                      <option value="dependent">Dependente Familiar</option>
                      <option value="noivo">Noivo</option>
                      <option value="noiva">Noiva</option>
                      <option value="tio">Tio(a)</option>
                      <option value="outro">Outro</option>
                    </Select>
                  </div>
                </div>

                {/* Telefone */}
                <div style={{ ...cardRowStyle, ...getMissingHighlightStyle('phone') }}>
                  <span style={cardLabelStyle}>
                    {extraPhonesOf('main').length ? 'WhatsApp 1' : 'WhatsApp'} {isFieldMissing('phone') && <span style={{ color: '#EF4444' }}>*</span>}
                  </span>
                  <div style={cardValueStyle}>
                    <input
                      type="text"
                      value={draftPhone}
                      disabled={effectiveReadOnly || isPhoneHidden()}
                      onChange={(e) => setDraftPhone(maskPhoneInput(e.target.value))}
                      onBlur={() => {
                        const cleanDraft = sanitizeBrazilianPhone(draftPhone);
                        const cleanLead = sanitizeBrazilianPhone(lead.phone || '');
                        if (!cleanDraft && cleanLead) {
                          if (!handleClearMainPhone()) setDraftPhone(formatPhone(lead.phone || ''));
                          return;
                        }
                        if (cleanDraft !== cleanLead) {
                          // O numero principal (decisor/contratante) nao pode repetir o de outra pessoa do mesmo lead
                          const dup = findPhoneConflict(cleanDraft, collectPhoneHolders({ ...lead, phone: undefined, payerPhone: undefined }));
                          if (dup) {
                            toast.error(duplicatePhoneMessage(dup, 'lead'));
                            setDraftPhone(lead.phone || '');
                            return;
                          }
                          handleUpdate({ phone: cleanDraft });
                          if (cleanDraft && onSelectRecipientPhone) {
                            onSelectRecipientPhone(cleanDraft);
                          }
                        }
                      }}
                      onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur(); }}
                      placeholder="+55 (21) 99999-9999"
                      style={seamlessInputStyle}
                      onFocus={(e) => { e.target.style.borderBottomColor = 'var(--adm-accent)'; }}
                      onBlurCapture={(e) => { e.target.style.borderBottomColor = 'transparent'; }}
                    />
                    {lead.phone && onSelectRecipientPhone && (
                      <button
                        type="button"
                        onClick={() => onSelectRecipientPhone(lead.phone!)}
                        title={samePhone(selectedRecipientPhone, lead.phone) ? "Destinatário ativo no chat" : "Definir este número como destinatário para envio"}
                        style={{
                          background: samePhone(selectedRecipientPhone, lead.phone) ? 'rgba(16, 185, 129, 0.2)' : 'var(--adm-bg-input)',
                          border: `1px solid ${samePhone(selectedRecipientPhone, lead.phone) ? '#10B981' : 'var(--adm-border)'}`,
                          color: samePhone(selectedRecipientPhone, lead.phone) ? '#10B981' : 'var(--adm-text-muted)',
                          borderRadius: '6px',
                          padding: '3px 7px',
                          cursor: 'pointer',
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: '4px',
                          fontSize: '0.64rem',
                          fontWeight: 700,
                          flexShrink: 0,
                          transition: 'background-color 0.15s ease, border-color 0.15s ease, color 0.15s ease, box-shadow 0.15s ease, opacity 0.15s ease, transform 0.15s ease',
                        }}
                      >
                        <Send size={10} color={samePhone(selectedRecipientPhone, lead.phone) ? '#10B981' : 'var(--adm-text-muted)'} />
                        <span>{samePhone(selectedRecipientPhone, lead.phone) ? 'Ativo' : 'Enviar'}</span>
                      </button>
                    )}
                  </div>
                </div>

                <ContactExtraPhones
                  phones={extraPhonesOf('main')}
                  readOnly={effectiveReadOnly}
                  styles={phoneRowStyles}
                  selectedPhone={selectedRecipientPhone}
                  onSelect={onSelectRecipientPhone}
                  onDirect={handleDirectWhatsApp}
                  onAdd={v => handleAddExtraPhone('main', lead.name, v)}
                  onChange={handleChangeExtraPhone}
                />

                {/* Campos de Aniversário & Data Evento: Exibidos APENAS se o papel for Aniversariante/Debutante */}
                {(lead.primaryContactRole === 'debutante' || lead.primaryContactRole === 'aniversariante') && (
                  <>
                    <div style={{ ...cardRowStyle, ...getMissingHighlightStyle('debutanteBirthDate') }}>
                      <span style={cardLabelStyle}>
                        Aniversário {isFieldMissing('debutanteBirthDate') && <span style={{ color: '#EF4444' }}>*</span>}
                      </span>
                      <div style={cardValueStyle}>
                        <DateField
                          value={draftBirthday}
                          disabled={effectiveReadOnly}
                          onClick={(e) => { try { (e.target as any).showPicker?.(); } catch { } }}
                          onChange={(e) => {
                            setDraftBirthday(e.target.value);
                            handleUpdate({ birthday: e.target.value, debutanteBirthDate: e.target.value });
                          }}
                          style={{
                            ...seamlessInputStyle,
                            cursor: !effectiveReadOnly ? 'pointer' : 'default',
                            color: draftBirthday ? 'var(--adm-text-title)' : 'var(--adm-text-muted)',
                          }}
                          onFocus={(e) => { e.target.style.borderBottomColor = 'var(--adm-accent)'; }}
                          onBlurCapture={(e) => { e.target.style.borderBottomColor = 'transparent'; }}
                        />
                      </div>
                    </div>

                    <div style={cardRowStyle}>
                      <span style={cardLabelStyle}>Data Evento</span>
                      <div style={cardValueStyle}>
                        <DateField
                          value={lead.eventDate || lead.partyDate || ''}
                          disabled={effectiveReadOnly}
                          onClick={(e) => { try { (e.target as any).showPicker?.(); } catch { } }}
                          onChange={(e) => handleUpdate({ eventDate: e.target.value, partyDate: e.target.value })}
                          style={{
                            ...seamlessInputStyle,
                            cursor: !effectiveReadOnly ? 'pointer' : 'default',
                            color: (lead.eventDate || lead.partyDate) ? 'var(--adm-text-title)' : 'var(--adm-text-muted)',
                          }}
                          onFocus={(e) => { e.target.style.borderBottomColor = 'var(--adm-accent)'; }}
                          onBlurCapture={(e) => { e.target.style.borderBottomColor = 'transparent'; }}
                        />
                      </div>
                    </div>
                  </>
                )}

                {/* Dados Contratuais: CPF, E-mail, Bairro e Endereço (EXIBIDOS EXCLUSIVAMENTE SE FOR O DECISOR) */}
                {isMainDecisor && (
                  <>
                    {(draftCpf || showCpfField || isFieldMissing('cpf')) && (
                      <div style={{ ...cardRowStyle, ...getMissingHighlightStyle('cpf') }}>
                        <span style={cardLabelStyle}>
                          CPF {isFieldMissing('cpf') && <span style={{ color: '#EF4444' }}>*</span>}
                        </span>
                        <div style={cardValueStyle}>
                          <input
                            type="text"
                            value={draftCpf}
                            disabled={effectiveReadOnly}
                            onChange={(e) => setDraftCpf(maskCpfInput(e.target.value))}
                            onBlur={() => {
                              if (draftCpf !== (lead.cpf || '')) {
                                handleUpdate({ cpf: draftCpf.trim() });
                              }
                            }}
                            onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur(); }}
                            placeholder="000.000.000-00"
                            style={seamlessInputStyle}
                            onFocus={(e) => { e.target.style.borderBottomColor = 'var(--adm-accent)'; }}
                            onBlurCapture={(e) => { e.target.style.borderBottomColor = 'transparent'; }}
                          />
                        </div>
                      </div>
                    )}

                    {(draftEmail || showEmailField || isFieldMissing('email')) && (
                      <div style={{ ...cardRowStyle, ...getMissingHighlightStyle('email') }}>
                        <span style={cardLabelStyle}>
                          E-mail {isFieldMissing('email') && <span style={{ color: '#EF4444' }}>*</span>}
                        </span>
                        <div style={cardValueStyle}>
                          <input
                            type="email"
                            value={draftEmail}
                            disabled={effectiveReadOnly}
                            onChange={(e) => setDraftEmail(e.target.value)}
                            onBlur={() => {
                              if (draftEmail !== (lead.email || '')) {
                                handleUpdate({ email: draftEmail.trim() });
                              }
                            }}
                            onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur(); }}
                            placeholder="email@cliente.com"
                            style={seamlessInputStyle}
                            onFocus={(e) => { e.target.style.borderBottomColor = 'var(--adm-accent)'; }}
                            onBlurCapture={(e) => { e.target.style.borderBottomColor = 'transparent'; }}
                          />
                        </div>
                      </div>
                    )}

                    {(draftNeighborhood || showNeighborhoodField || isFieldMissing('neighborhood')) && (
                      <div style={{ ...cardRowStyle, ...getMissingHighlightStyle('neighborhood') }}>
                        <span style={cardLabelStyle}>
                          Bairro {isFieldMissing('neighborhood') && <span style={{ color: '#EF4444' }}>*</span>}
                        </span>
                        <div style={cardValueStyle}>
                          <input
                            type="text"
                            value={draftNeighborhood}
                            disabled={effectiveReadOnly}
                            onChange={(e) => setDraftNeighborhood(e.target.value)}
                            onBlur={() => {
                              if (draftNeighborhood !== (lead.neighborhood || '')) {
                                handleUpdate({ neighborhood: draftNeighborhood.trim() });
                              }
                            }}
                            onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur(); }}
                            placeholder="Bairro..."
                            style={seamlessInputStyle}
                            onFocus={(e) => { e.target.style.borderBottomColor = 'var(--adm-accent)'; }}
                            onBlurCapture={(e) => { e.target.style.borderBottomColor = 'transparent'; }}
                          />
                        </div>
                      </div>
                    )}

                    {(draftAddress || showAddressField || isFieldMissing('address')) && (
                      <div style={{ ...cardRowStyle, ...getMissingHighlightStyle('address') }}>
                        <span style={cardLabelStyle}>
                          Endereço {isFieldMissing('address') && <span style={{ color: '#EF4444' }}>*</span>}
                        </span>
                        <div style={cardValueStyle}>
                          <input
                            type="text"
                            value={draftAddress}
                            disabled={effectiveReadOnly}
                            onChange={(e) => setDraftAddress(e.target.value)}
                            onBlur={() => {
                              if (draftAddress !== (lead.address || '')) {
                                handleUpdate({ address: draftAddress.trim() });
                              }
                            }}
                            onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur(); }}
                            placeholder="Rua, número..."
                            style={seamlessInputStyle}
                            onFocus={(e) => { e.target.style.borderBottomColor = 'var(--adm-accent)'; }}
                            onBlurCapture={(e) => { e.target.style.borderBottomColor = 'transparent'; }}
                          />
                        </div>
                      </div>
                    )}

                    {/* Botões Rápidos para Adicionar Dados Opcionais Ocultos ao Contato Principal */}
                    {!effectiveReadOnly && (
                      (!draftEmail && !showEmailField && !isFieldMissing('email')) ||
                      (!draftCpf && !showCpfField && !isFieldMissing('cpf')) ||
                      (!draftNeighborhood && !showNeighborhoodField && !isFieldMissing('neighborhood')) ||
                      (!draftAddress && !showAddressField && !isFieldMissing('address'))
                    ) && (
                        <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap', paddingTop: '6px', marginTop: '2px', borderTop: '1px dashed var(--adm-border)' }}>
                          <span style={{ fontSize: '0.68rem', color: 'var(--adm-text-muted)', fontWeight: 700 }}>+ Dado adicional:</span>
                          {!draftEmail && !showEmailField && !isFieldMissing('email') && (
                            <button
                              type="button"
                              onClick={() => setShowEmailField(true)}
                              style={{
                                background: 'var(--adm-bg-input)',
                                border: '1px solid var(--adm-border)',
                                borderRadius: '6px',
                                padding: '2px 8px',
                                fontSize: '0.68rem',
                                color: 'var(--adm-text-title)',
                                cursor: 'pointer',
                                display: 'flex',
                                alignItems: 'center',
                                gap: '3px',
                              }}
                            >
                              <Plus size={10} /> E-mail
                            </button>
                          )}
                          {!draftCpf && !showCpfField && !isFieldMissing('cpf') && (
                            <button
                              type="button"
                              onClick={() => setShowCpfField(true)}
                              style={{
                                background: 'var(--adm-bg-input)',
                                border: '1px solid var(--adm-border)',
                                borderRadius: '6px',
                                padding: '2px 8px',
                                fontSize: '0.68rem',
                                color: 'var(--adm-text-title)',
                                cursor: 'pointer',
                                display: 'flex',
                                alignItems: 'center',
                                gap: '3px',
                              }}
                            >
                              <Plus size={10} /> CPF
                            </button>
                          )}
                          {!draftNeighborhood && !showNeighborhoodField && !isFieldMissing('neighborhood') && (
                            <button
                              type="button"
                              onClick={() => setShowNeighborhoodField(true)}
                              style={{
                                background: 'var(--adm-bg-input)',
                                border: '1px solid var(--adm-border)',
                                borderRadius: '6px',
                                padding: '2px 8px',
                                fontSize: '0.68rem',
                                color: 'var(--adm-text-title)',
                                cursor: 'pointer',
                                display: 'flex',
                                alignItems: 'center',
                                gap: '3px',
                              }}
                            >
                              <Plus size={10} /> Bairro
                            </button>
                          )}
                          {!draftAddress && !showAddressField && !isFieldMissing('address') && (
                            <button
                              type="button"
                              onClick={() => setShowAddressField(true)}
                              style={{
                                background: 'var(--adm-bg-input)',
                                border: '1px solid var(--adm-border)',
                                borderRadius: '6px',
                                padding: '2px 8px',
                                fontSize: '0.68rem',
                                color: 'var(--adm-text-title)',
                                cursor: 'pointer',
                                display: 'flex',
                                alignItems: 'center',
                                gap: '3px',
                              }}
                            >
                              <Plus size={10} /> Endereço
                            </button>
                          )}
                        </div>
                      )}
                  </>
                )}
              </div>

              {/* DEMAIS CONTATOS VINCULADOS: CADA UM EM SEU PRÓPRIO CARD MODULAR */}
              {(lead.contacts || []).filter(c => !c.phoneOf).map((contact) => (
                <div key={contact.id} style={{ display: 'flex', flexDirection: 'column', gap: '4px', order: contactOrder(HONOREE_ROLES.includes(String(contact.role)), Boolean(contact.isPrimaryDecisionMaker)) }}>
                <SubContactCard
                  contact={contact}
                  lead={lead}
                  effectiveReadOnly={effectiveReadOnly}
                  alreadyHasDebutanteOrAniversariante={alreadyHasDebutanteOrAniversariante}
                  selectedRecipientPhone={selectedRecipientPhone}
                  onSelectRecipientPhone={onSelectRecipientPhone}
                  onRemove={handleRemoveSubContact}
                  onSetPrimaryDecisor={handleSetPrimaryDecisor}
                  onUpdateSubContact={(contactId, updatedFields, extraLeadUpdates) => {
                    const updated = (lead.contacts || []).map(c => c.id === contactId ? { ...c, ...updatedFields } : c);
                    handleUpdate({ contacts: updated, ...(extraLeadUpdates || {}) });
                  }}
                  onDirectWhatsApp={handleDirectWhatsApp}
                  cardStyle={cardStyle}
                  cardRowStyle={cardRowStyle}
                  cardLabelStyle={cardLabelStyle}
                  cardValueStyle={cardValueStyle}
                  seamlessInputStyle={seamlessInputStyle}
                  onClearPhone={handleClearContactPhone}
                  extraPhones={contact.phone ? (
                    <ContactExtraPhones
                      phones={extraPhonesOf(contact.id)}
                      readOnly={effectiveReadOnly}
                      styles={phoneRowStyles}
                      selectedPhone={selectedRecipientPhone}
                      onSelect={onSelectRecipientPhone}
                      onDirect={handleDirectWhatsApp}
                      onAdd={v => handleAddExtraPhone(contact.id, contact.name, v)}
                      onChange={handleChangeExtraPhone}
                    />
                  ) : null}
                />
                {contact.linkedLeadId && !effectiveReadOnly && (
                  <button type="button" onClick={() => handleMarkSamePerson(contact.id)}
                    style={{ alignSelf: 'flex-start', border: 'none', background: 'transparent', cursor: 'pointer', color: 'var(--adm-accent)', fontSize: '0.72rem', fontWeight: 700, fontFamily: 'inherit', padding: '0 4px' }}>
                    É o próprio cliente (juntar como número dele)
                  </button>
                )}
                </div>
              ))}

              {/* BOTÃO CIRCULAR (+) CENTRALIZADO FORA DOS RETÂNGULOS */}
              {!isAddingContact && !effectiveReadOnly && (
                <div style={{ display: 'flex', justifyContent: 'center', margin: '8px 0 4px 0', position: 'relative', flexDirection: 'column', alignItems: 'center' }}>
                  <button
                    type="button"
                    onClick={() => setIsAddContactChooserOpen(o => !o)}
                    title="Adicionar Contato Vinculado"
                    style={{
                      width: '34px',
                      height: '34px',
                      borderRadius: '50%',
                      border: '1.5px dashed var(--adm-accent)',
                      background: 'var(--adm-bg-card)',
                      color: 'var(--adm-accent)',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      cursor: 'pointer',
                      boxShadow: '0 2px 6px rgba(0,0,0,0.1)',
                      transition: 'background-color 0.2s ease, border-color 0.2s ease, color 0.2s ease, box-shadow 0.2s ease, opacity 0.2s ease, transform 0.2s ease',
                    }}
                    onMouseEnter={(e) => {
                      e.currentTarget.style.background = 'var(--adm-accent)';
                      e.currentTarget.style.color = '#FFFFFF';
                      e.currentTarget.style.transform = 'scale(1.08)';
                    }}
                    onMouseLeave={(e) => {
                      e.currentTarget.style.background = 'var(--adm-bg-card)';
                      e.currentTarget.style.color = 'var(--adm-accent)';
                      e.currentTarget.style.transform = 'scale(1)';
                    }}
                  >
                    <Plus size={16} />
                  </button>
                  {isAddContactChooserOpen && (
                    <>
                      <div onClick={() => setIsAddContactChooserOpen(false)} style={{ position: 'fixed', inset: 0, zIndex: 40 }} />
                      <div role="menu" style={{
                        position: 'absolute', top: '100%', marginTop: '6px', zIndex: 41, minWidth: '190px', padding: '6px',
                        background: 'var(--adm-bg-card)', border: '1px solid var(--adm-border)', borderRadius: '12px', boxShadow: '0 12px 28px rgba(0,0,0,0.35)',
                        display: 'flex', flexDirection: 'column', gap: '2px',
                      }}>
                        {[
                          { id: 'contact', label: 'Novo contato', hint: 'Mãe, pai, responsável...', role: alreadyHasDebutanteOrAniversariante.hasAny ? 'mother' : 'debutante' },
                          { id: 'dependent', label: 'Dependente', hint: 'Entra no grupo familiar', role: 'dependent' },
                          ...(!isPostSale && !lead.isClient && lead.funnelId ? [{ id: 'link', label: 'Juntar com outro lead', hint: 'Mesma pessoa ou mesma negociação', role: '' }] : []),
                        ].map(opt => (
                          <button key={opt.id} type="button" role="menuitem"
                            onClick={() => {
                              setIsAddContactChooserOpen(false);
                              if (opt.id === 'link') { setLinkRequest({ other: null }); return; }
                              setNewContactRole(opt.role as LeadContactRole);
                              setIsAddingContact(true);
                            }}
                            style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-start', gap: '1px', padding: '8px 10px', borderRadius: '8px', border: 'none', background: 'transparent', cursor: 'pointer', textAlign: 'left' }}
                            onMouseEnter={e => { e.currentTarget.style.background = 'var(--adm-bg-input)'; }}
                            onMouseLeave={e => { e.currentTarget.style.background = 'transparent'; }}
                          >
                            <span style={{ fontSize: '0.78rem', fontWeight: 800, color: 'var(--adm-text-title)' }}>{opt.label}</span>
                            <span style={{ fontSize: '0.66rem', color: 'var(--adm-text-muted)' }}>{opt.hint}</span>
                          </button>
                        ))}
                      </div>
                    </>
                  )}
                </div>
              )}

              {/* FORMULÁRIO DE ADIÇÃO DE NOVO CONTATO */}
              {isAddingContact && (
                <form onSubmit={handleAddSubContact} style={{
                  ...cardStyle,
                  border: '1.5px solid var(--adm-accent)',
                  boxShadow: '0 4px 16px rgba(var(--brand-rgb, 20, 169, 215), 0.15)',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '10px',
                }}>
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', paddingBottom: '6px', borderBottom: '1px solid var(--adm-border)' }}>
                    <span style={{ fontSize: '0.76rem', fontWeight: 800, color: 'var(--adm-accent)', textTransform: 'uppercase', letterSpacing: '0.4px' }}>
                      Novo Contato Vinculado
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        setNewContactName('');
                        setNewContactPhone('');
                        setNewContactCpf('');
                        setNewContactEmail('');
                        setNewContactAddress('');
                        setNewContactBirthday('');
                        setNewContactEventDate('');
                        setIsAddingContact(false);
                      }}
                      title="Descartar"
                      style={{
                        background: 'transparent',
                        border: 'none',
                        color: 'var(--adm-text-muted)',
                        cursor: 'pointer',
                        padding: '2px',
                        display: 'flex',
                        alignItems: 'center',
                        transition: 'color 0.15s ease',
                      }}
                      onMouseEnter={(e) => e.currentTarget.style.color = '#EF4444'}
                      onMouseLeave={(e) => e.currentTarget.style.color = 'var(--adm-text-muted)'}
                    >
                      <Trash2 size={13} />
                    </button>
                  </div>

                  <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                    <input
                      type="text"
                      required
                      placeholder="Nome do contato (obrigatório)..."
                      value={newContactName}
                      onChange={(e) => setNewContactName(e.target.value)}
                      style={{
                        width: '100%',
                        boxSizing: 'border-box',
                        background: 'var(--adm-bg-input)',
                        border: '1px solid var(--adm-border)',
                        borderRadius: '7px',
                        padding: '7px 10px',
                        fontSize: '0.80rem',
                        color: 'var(--adm-text-title)',
                        outline: 'none',
                      }}
                    />

                    <Select
                      value={newContactRole}
                      onChange={(e) => setNewContactRole(e.target.value as LeadContactRole)}
                      style={{
                        width: '100%',
                        boxSizing: 'border-box',
                        background: 'var(--adm-bg-input)',
                        border: '1px solid var(--adm-border)',
                        color: 'var(--adm-text-title)',
                        fontSize: '0.78rem',
                        fontWeight: 700,
                        borderRadius: '7px',
                        padding: '7px 10px',
                        outline: 'none',
                        cursor: 'pointer',
                      }}
                    >
                      <option value="debutante" disabled={alreadyHasDebutanteOrAniversariante.hasAny}>
                        Debutante (15 Anos) {alreadyHasDebutanteOrAniversariante.hasAny ? '• Já cadastrada na ficha' : ''}
                      </option>
                      <option value="aniversariante" disabled={alreadyHasDebutanteOrAniversariante.hasAny}>
                        Aniversariante {alreadyHasDebutanteOrAniversariante.hasAny ? '• Já cadastrado na ficha' : ''}
                      </option>
                      <option value="mother">Mãe</option>
                      <option value="father">Pai</option>
                      <option value="responsavel">Responsável Legal</option>
                      <option value="dependent">Dependente Familiar</option>
                      <option value="noivo">Noivo</option>
                      <option value="noiva">Noiva</option>
                      <option value="tio">Tio(a)</option>
                      <option value="outro">Outro</option>
                    </Select>

                    <input
                      type="text"
                      placeholder="WhatsApp (opcional)..."
                      value={newContactPhone}
                      onChange={(e) => setNewContactPhone(maskPhoneInput(e.target.value))}
                      style={{
                        width: '100%',
                        boxSizing: 'border-box',
                        background: 'var(--adm-bg-input)',
                        border: newContactPhoneConflict ? '1px solid #EF4444' : '1px solid var(--adm-border)',
                        borderRadius: '7px',
                        padding: '7px 10px',
                        fontSize: '0.80rem',
                        color: 'var(--adm-text-title)',
                        outline: 'none',
                      }}
                    />
                    {newContactPhoneConflict && (
                      <div style={{ fontSize: '0.72rem', fontWeight: 600, color: '#EF4444', marginTop: '-2px' }}>
                        {duplicatePhoneMessage(newContactPhoneConflict, 'lead')}
                      </div>
                    )}

                    {/* Se o papel for Aniversariante, exibir campos de data de Aniversário e Evento */}
                    {(newContactRole === 'debutante' || (newContactRole as any) === 'aniversariante') && (
                      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '8px' }}>
                        <div>
                          <label style={{ display: 'block', fontSize: '0.68rem', fontWeight: 700, color: 'var(--adm-text-muted)', marginBottom: '3px' }}>
                            Aniversário
                          </label>
                          <DateField
                            value={newContactBirthday}
                            onChange={(e) => setNewContactBirthday(e.target.value)}
                            onClick={(e) => { try { (e.target as any).showPicker?.(); } catch { } }}
                            style={{
                              width: '100%',
                              boxSizing: 'border-box',
                              background: 'var(--adm-bg-input)',
                              border: '1px solid var(--adm-border)',
                              borderRadius: '7px',
                              padding: '6px 8px',
                              fontSize: '0.74rem',
                              color: 'var(--adm-text-title)',
                              outline: 'none',
                            }}
                          />
                        </div>
                        <div>
                          <label style={{ display: 'block', fontSize: '0.68rem', fontWeight: 700, color: 'var(--adm-text-muted)', marginBottom: '3px' }}>
                            Data do Evento
                          </label>
                          <DateField
                            value={newContactEventDate}
                            onChange={(e) => setNewContactEventDate(e.target.value)}
                            onClick={(e) => { try { (e.target as any).showPicker?.(); } catch { } }}
                            style={{
                              width: '100%',
                              boxSizing: 'border-box',
                              background: 'var(--adm-bg-input)',
                              border: '1px solid var(--adm-border)',
                              borderRadius: '7px',
                              padding: '6px 8px',
                              fontSize: '0.74rem',
                              color: 'var(--adm-text-title)',
                              outline: 'none',
                            }}
                          />
                        </div>
                      </div>
                    )}

                    <input
                      type="text"
                      placeholder="CPF (opcional)..."
                      value={newContactCpf}
                      onChange={(e) => setNewContactCpf(maskCpfInput(e.target.value))}
                      style={{
                        width: '100%',
                        boxSizing: 'border-box',
                        background: 'var(--adm-bg-input)',
                        border: '1px solid var(--adm-border)',
                        borderRadius: '7px',
                        padding: '7px 10px',
                        fontSize: '0.80rem',
                        color: 'var(--adm-text-title)',
                        outline: 'none',
                      }}
                    />

                    <input
                      type="email"
                      placeholder="E-mail (opcional)..."
                      value={newContactEmail}
                      onChange={(e) => setNewContactEmail(e.target.value)}
                      style={{
                        width: '100%',
                        boxSizing: 'border-box',
                        background: 'var(--adm-bg-input)',
                        border: '1px solid var(--adm-border)',
                        borderRadius: '7px',
                        padding: '7px 10px',
                        fontSize: '0.80rem',
                        color: 'var(--adm-text-title)',
                        outline: 'none',
                      }}
                    />

                    <input
                      type="text"
                      placeholder="Endereço (opcional)..."
                      value={newContactAddress}
                      onChange={(e) => setNewContactAddress(e.target.value)}
                      style={{
                        width: '100%',
                        boxSizing: 'border-box',
                        background: 'var(--adm-bg-input)',
                        border: '1px solid var(--adm-border)',
                        borderRadius: '7px',
                        padding: '7px 10px',
                        fontSize: '0.80rem',
                        color: 'var(--adm-text-title)',
                        outline: 'none',
                      }}
                    />
                  </div>

                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'flex-end', gap: '8px', marginTop: '4px' }}>
                    <button
                      type="button"
                      onClick={() => setIsAddingContact(false)}
                      style={{
                        padding: '6px 12px',
                        background: 'transparent',
                        border: '1px solid var(--adm-border)',
                        borderRadius: '6px',
                        color: 'var(--adm-text-title)',
                        fontSize: '0.74rem',
                        fontWeight: 600,
                        cursor: 'pointer',
                      }}
                    >
                      Cancelar
                    </button>
                    <button
                      type="submit"
                      disabled={Boolean(newContactPhoneConflict)}
                      title={newContactPhoneConflict ? duplicatePhoneMessage(newContactPhoneConflict, 'lead') : undefined}
                      style={{
                        background: newContactPhoneConflict ? 'var(--adm-border)' : 'var(--adm-accent)',
                        color: '#FFFFFF',
                        border: 'none',
                        borderRadius: '6px',
                        padding: '6px 14px',
                        fontSize: '0.74rem',
                        fontWeight: 700,
                        cursor: newContactPhoneConflict ? 'not-allowed' : 'pointer',
                      }}
                    >
                      Salvar Contato
                    </button>
                  </div>
                </form>
              )}

              {/* Campos Personalizados: Seção Contatos */}
              {renderCustomFieldsForSection('contact')}
            </div>

            {/* ── SUBSEÇÃO: CONTRATANTE PAGANTE (quando vinculado a contrato na rede) ── */}
            {payerInfo?.contract && (
              <div style={{
                background: 'rgba(16, 185, 129, 0.08)',
                border: '1px solid rgba(16, 185, 129, 0.30)',
                borderRadius: '10px',
                padding: '10px 12px',
                display: 'flex',
                flexDirection: 'column',
                gap: '6px',
              }}>
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px' }}>
                  <span style={{ fontSize: '0.72rem', fontWeight: 800, color: '#10B981', textTransform: 'uppercase', letterSpacing: '0.4px', display: 'inline-flex', alignItems: 'center', gap: '5px' }}>
                    <FileText size={13} /> Contratante Pagante
                  </span>
                  {payerInfo.kinship && (
                    <span style={{ fontSize: '0.66rem', fontWeight: 700, padding: '2px 7px', borderRadius: '999px', background: 'rgba(16,185,129,0.16)', color: '#10B981' }}>
                      {payerInfo.kinship}
                    </span>
                  )}
                </div>
                <div style={{ fontSize: '0.80rem', fontWeight: 700, color: 'var(--adm-text-title)' }}>
                  {payerInfo.contract.contractCode || 'Contrato'} · {payerInfo.contract.contractTitle || payerInfo.contract.title}
                </div>
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                  <button
                    type="button"
                    onClick={() => window.dispatchEvent(new CustomEvent('admin_switch_tab', { detail: { tab: 'contracts', contractId: payerInfo.contract.id } }))}
                    style={{ padding: '4px 10px', borderRadius: '6px', border: '1px solid rgba(16,185,129,0.4)', background: 'rgba(16,185,129,0.14)', color: '#10B981', fontSize: '0.72rem', fontWeight: 800, cursor: 'pointer' }}
                  >
                    Abrir na Central de Contratos
                  </button>
                  {payerInfo.contact?.id && (
                    <button
                      type="button"
                      onClick={() => {
                        try { localStorage.setItem('f5_selected_contact_id', payerInfo.contact.id); } catch { }
                        window.dispatchEvent(new CustomEvent('admin_open_contact', { detail: { contactId: payerInfo.contact.id } }));
                      }}
                      style={{ padding: '4px 10px', borderRadius: '6px', border: '1px solid var(--adm-border)', background: 'transparent', color: 'var(--adm-text-body)', fontSize: '0.72rem', fontWeight: 700, cursor: 'pointer' }}
                    >
                      Abrir em Contatos
                    </button>
                  )}
                </div>
              </div>
            )}

            {/* ── SEÇÃO 3: COMPROMISSOS COMERCIAIS (VISITA, DEGUSTAÇÃO & PROPOSTA) ── */}
            <div style={{ ...sectionTitleStyle, marginTop: '6px', justifyContent: 'space-between', position: 'relative' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                <CalendarIcon size={13} color="var(--adm-accent)" />
                <span>Compromissos Comerciais</span>
              </div>
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
              <LeadProposalsSection
                lead={{ id: lead.id, name: lead.name, phone: lead.phone, venueId: (lead as any).venueId, contactId: (lead as any).contactId || (lead as any).contact_id }}
                openNewSignal={proposalTrigger}
                compactWhenEmpty={true}
              />
              {(['visit', 'tasting', ...Object.keys(lead.extraCommitments || {})] as string[]).filter(k => Boolean(getCommitment(lead, k))).map(kind => {
                const kindDef = venueTypeDefs.find(t => t.key === kind);
                const kindTheme = themeForType(kind, kindDef?.color, appointmentTypeLabel(kind, lead.venueId));
                const commitment = getCommitment(lead, kind);
                const status = commitment?.status;
                const statusColor = status === 'completed' ? '#10B981' : status === 'scheduled' ? kindTheme.color : '#EF4444';
                const statusLabel = status === 'completed' ? 'Realizada' : status === 'scheduled' ? 'Agendada' : status === 'no_show' ? 'Não compareceu' : 'Cancelada';
                const canReschedule = status === 'no_show' || status === 'cancelled';
                // marcar presença, remarcar, cancelar ou editar: SDR e especialista do agendamento, gerência comercial e direção
                const linked: any = (appointments || []).find((a: any) => a.id === (commitment as any)?.appointmentId);
                const locked = effectiveReadOnly || !(canManageCommercial(effectiveUser as any) || [linked?.responsibleCollaboratorId, linked?.sdrId, (lead as any).sdrId, (lead as any).closerId].includes(effectiveUser?.id || '-'));
                const KindIcon = kind === 'tasting' ? Utensils : CalendarIcon;
                const actionBtn: React.CSSProperties = {
                  padding: '5px 10px', borderRadius: '6px', fontSize: '0.7rem', fontWeight: 700, cursor: 'pointer',
                  display: 'inline-flex', alignItems: 'center', gap: '5px',
                };
                return (
                  <div
                    key={kind}
                    style={{
                      background: 'var(--adm-bg-card)',
                      border: `1px solid ${commitment ? `${statusColor}55` : 'var(--adm-border)'}`,
                      borderLeft: `3px solid ${commitment ? statusColor : kindTheme.color}`,
                      borderRadius: '10px',
                      padding: '10px 12px',
                      display: 'flex',
                      flexDirection: 'column',
                      gap: '8px',
                    }}
                  >
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px' }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '8px', minWidth: 0 }}>
                        <span style={{
                          width: '26px', height: '26px', borderRadius: '8px', background: kindTheme.soft, color: kindTheme.color,
                          display: 'inline-flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0,
                        }}>
                          <KindIcon size={14} />
                        </span>
                        <span style={{ fontSize: '0.8rem', fontWeight: 800, color: 'var(--adm-text-title)' }}>{kindTheme.label}</span>
                      </div>

                      {commitment ? (
                        <span style={{
                          fontSize: '0.64rem', fontWeight: 800, padding: '2px 8px', borderRadius: '999px', textTransform: 'uppercase',
                          letterSpacing: '0.3px', background: `${statusColor}1f`, color: statusColor, border: `1px solid ${statusColor}66`,
                        }}>
                          {statusLabel}
                        </span>
                      ) : (
                        <span style={{ fontSize: '0.68rem', color: 'var(--adm-text-muted)' }}>Não agendada</span>
                      )}
                    </div>

                    {commitment ? (
                      <>
                        <div style={{ display: 'flex', flexDirection: 'column', gap: '2px' }}>
                          <span style={{ fontSize: '0.92rem', fontWeight: 800, color: 'var(--adm-text-title)' }}>
                            {new Date(commitment.date + 'T12:00:00').toLocaleDateString('pt-BR')} às {commitment.time}
                          </span>
                          <span style={{ fontSize: '0.72rem', color: 'var(--adm-text-muted)' }}>
                            {commitment.pax} {commitment.pax === 1 ? 'pessoa' : 'pessoas'} · {bySegment('Especialista', 'Closer')}: {commitment.responsibleName || 'a definir'}
                          </span>
                        </div>

                        {/* Mérito do agendamento: o SDR responsável (não necessariamente quem apertou o botão). Se foi gerado por outra pessoa ou pelo avatar, aparece em letra miúda. */}
                        {(() => {
                          const hhmm = (t?: string) => (t || '').slice(0, 5);
                          const appt = (appointments as any[]).filter(a => a.leadId === lead.id && !['cancelled', 'rescheduled'].includes(a.status || '') &&
                            ((commitment.appointmentId && a.id === commitment.appointmentId) || (a.date === commitment.date && hhmm(a.time) === hhmm(commitment.time))))
                            .sort((x, y) => String(x.createdAt || '').localeCompare(String(y.createdAt || '')))[0];
                          const creditId = appt?.sdrId || lead.sdrId;
                          const credit = (collaborators as any[]).find(c => c.id === creditId);
                          const creditName = credit?.name || (appt?.sdrId ? undefined : lead.sdrName);
                          if (!creditName) return null;
                          const by = (collaborators as any[]).find(c => c.id === appt?.scheduledById)?.name || appt?.scheduledByName;
                          const byOther = by && by.trim().toLowerCase() !== String(creditName).trim().toLowerCase() ? by : '';
                          return (
                            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                              {credit?.avatarUrl
                                ? <img src={credit.avatarUrl} alt="" style={{ width: 24, height: 24, borderRadius: '50%', objectFit: 'cover', flexShrink: 0 }} />
                                : <span style={{ width: 24, height: 24, borderRadius: '50%', background: 'var(--adm-accent-bg)', color: 'var(--adm-accent)', fontSize: '0.64rem', fontWeight: 800, display: 'inline-flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>{String(creditName).trim().split(/\s+/).slice(0, 2).map((w: string) => w[0]).join('').toUpperCase()}</span>}
                              <span style={{ display: 'flex', flexDirection: 'column', minWidth: 0, lineHeight: 1.25 }}>
                                <span style={{ fontSize: '0.76rem', fontWeight: 700, color: 'var(--adm-text-title)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>SDR: {creditName}</span>
                                {byOther && <span style={{ fontSize: '0.62rem', color: 'var(--adm-text-muted)' }}>gerado por {byOther}</span>}
                              </span>
                            </div>
                          );
                        })()}

                        {/* Comprovante: leitura, liberado mesmo em modo somente leitura (a SDR envia ao cliente); remarcar exige edição */}
                        {status !== 'scheduled' && canManageCommercial(currentUser) && (
                          <button
                            type="button"
                            onClick={(e) => { e.stopPropagation(); setEditCommitmentType(kind); }}
                            style={{ ...actionBtn, alignSelf: 'flex-start', background: 'transparent', border: '1px solid var(--adm-border)', color: 'var(--adm-text-body)' }}
                            title="Gestão: ajustar data, horário, status e especialista, mesmo de realizadas"
                          >
                            <Pencil size={12} />
                            <span>Ajustar</span>
                          </button>
                        )}
                        {status === 'scheduled' && (
                          <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                            {!locked && !isPresenceTooEarly(commitment.date, commitment.time) && (
                            <button
                              type="button"
                              onClick={(e) => { e.stopPropagation(); setCompletionResult(''); setCompletionFeedback(''); setCompletingCommitmentType(kind); }}
                              style={{ ...actionBtn, width: '100%', justifyContent: 'center', padding: '8px 10px', fontSize: '0.74rem', background: '#10B981', border: '1px solid #10B981', color: '#FFFFFF', fontWeight: 800 }}
                              title="Já passou do horário: registre se o cliente compareceu ou não"
                            >
                              <Check size={12} />
                              <span>Registrar resultado</span>
                            </button>
                            )}
                            <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'nowrap' }}>
                            {!locked && (
                            <button
                              type="button"
                              onClick={(e) => { e.stopPropagation(); handleRequestSchedule(kind); }}
                              style={{ ...actionBtn, flex: 1, minWidth: 0, justifyContent: 'center', whiteSpace: 'nowrap', padding: '5px 6px', background: kindTheme.soft, border: `1px solid ${kindTheme.border}`, color: kindTheme.text, fontWeight: 800 }}
                              title={`Remarcar ${kindTheme.label.toLowerCase()} para outra data ou horário`}
                            >
                              <Repeat size={12} />
                              <span>Remarcar</span>
                            </button>
                            )}
                            {!locked && (
                            <button
                              type="button"
                              onClick={(e) => { e.stopPropagation(); setCancellationReason(''); setCancellingCommitmentType(kind); }}
                              style={{ ...actionBtn, flex: 1, minWidth: 0, justifyContent: 'center', whiteSpace: 'nowrap', padding: '5px 6px', background: 'transparent', border: '1px solid rgba(239,68,68,0.4)', color: '#EF4444' }}
                              title={`Cancelar ${kindTheme.label.toLowerCase()}: libera o horário e fica no histórico`}
                            >
                              <X size={12} />
                              <span>Cancelar</span>
                            </button>
                            )}
                            <button
                              type="button"
                              onClick={(e) => { e.stopPropagation(); handleOpenReceipt(kind); }}
                              style={{ ...actionBtn, flex: 1, minWidth: 0, justifyContent: 'center', whiteSpace: 'nowrap', padding: '5px 6px', background: 'transparent', border: '1px solid var(--adm-border)', color: 'var(--adm-text-body)' }}
                              title="Ver o comprovante deste agendamento"
                            >
                              <FileText size={12} />
                              <span>Comprovante</span>
                            </button>
                            <span onClick={(e) => e.stopPropagation()} style={{ display: 'inline-flex', flex: 'none' }}>
                              <DropdownMenu
                                aria-label="Mais ações do agendamento"
                                minWidth={180}
                                items={[
                                  { id: 'edit', label: 'Editar', icon: <Pencil size={14} />, onSelect: () => setEditCommitmentType(kind), hidden: locked },
                                  { id: 'delete', label: 'Excluir', icon: <Trash2 size={14} />, danger: true, separatorBefore: true, hidden: locked || !canDeleteAppointment(currentUser),
                                    onSelect: () => {
                                      if (!window.confirm(`Excluir esta ${kindTheme.label.toLowerCase()}? Ela sai da agenda e das tarefas. Para mudar a data mantendo o histórico, use Remarcar.`)) return;
                                      void deleteCommercialCommitment(lead.id, kind).then(ok => { if (ok) toast.success('Agendamento excluído.'); else toast.error('Não foi possível excluir o agendamento.'); });
                                    } },
                                ]}
                              />
                            </span>
                            </div>
                          </div>
                        )}

                        

                        {!locked && canReschedule && (
                          <div>
                            <button
                              type="button"
                              onClick={() => handleRequestSchedule(kind)}
                              style={{ ...actionBtn, background: kindTheme.soft, border: `1px solid ${kindTheme.border}`, color: kindTheme.text, fontWeight: 800 }}
                            >
                              <Plus size={12} />
                              <span>Reagendar</span>
                            </button>
                          </div>
                        )}
                      </>
                    ) : (
                      !effectiveReadOnly && (
                        <button
                          type="button"
                          onClick={() => handleRequestSchedule(kind)}
                          style={{
                            ...actionBtn, width: '100%', justifyContent: 'center', padding: '8px 10px', fontSize: '0.74rem',
                            background: kindTheme.soft, border: `1px dashed ${kindTheme.border}`, color: kindTheme.text, fontWeight: 800,
                          }}
                        >
                          <Plus size={13} />
                          <span>Agendar {kindTheme.label.toLowerCase()}</span>
                        </button>
                      )
                    )}
                  </div>
                );
              })}
            </div>

            {commitmentHistory.length > 0 && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '4px', marginTop: '8px' }}>
                <span style={{ fontSize: '0.68rem', fontWeight: 800, textTransform: 'uppercase', letterSpacing: '0.3px', color: 'var(--adm-text-muted)' }}>
                  Histórico de agendamentos ({commitmentHistory.length})
                </span>
                {commitmentHistory.map((a: any) => {
                  const st: Record<string, [string, string]> = {
                    completed: ['Realizada', '#10B981'], no_show: ['Não compareceu', '#EF4444'], cancelled: ['Cancelada', '#EF4444'],
                    rescheduled: ['Remarcada', '#F59E0B'], scheduled: ['Agendada', '#3B82F6'], confirmed: ['Confirmada', '#3B82F6'], in_progress: ['Em andamento', '#3B82F6'],
                  };
                  const [lbl, col] = st[a.status] || [a.status, '#94A3B8'];
                  return (
                    <div key={a.id} style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px', padding: '6px 10px', borderRadius: '8px', border: '1px solid var(--adm-border)', fontSize: '0.74rem', color: 'var(--adm-text-body)' }}>
                      <span>
                        <strong style={{ color: 'var(--adm-text-title)' }}>{(() => { const k = typeKeyOfCategory(a.category, a.title); return k === 'tasting' ? 'Degustação' : k === 'visit' ? 'Visita' : appointmentTypeLabel(k, lead.venueId); })()}</strong>
                        {' · '}{new Date(a.date + 'T12:00:00').toLocaleDateString('pt-BR')}{a.time ? ` às ${a.time}` : ''}
                        {a.responsibleName ? ` · ${a.responsibleName}` : ''}
                      </span>
                      <span style={{ fontSize: '0.64rem', fontWeight: 800, padding: '2px 8px', borderRadius: '999px', textTransform: 'uppercase', background: `${col}1f`, color: col, border: `1px solid ${col}66`, whiteSpace: 'nowrap' }}>{lbl}</span>
                    </div>
                  );
                })}
              </div>
            )}

            {/* Botao circular (+) igual ao de contatos vinculados: abre Visita, Degustacao ou Proposta */}
            {!effectiveReadOnly && (
              <div style={{ display: 'flex', justifyContent: 'center', margin: '8px 0 4px 0', position: 'relative', flexDirection: 'column', alignItems: 'center' }}>
                <button
                  type="button"
                  onClick={() => setIsCommitmentAddOpen(prev => !prev)}
                  title={bySegment('Registrar Visita, Degustação ou Proposta', 'Registrar reunião, visita ou proposta')}
                  style={{
                    width: '34px',
                    height: '34px',
                    borderRadius: '50%',
                    border: '1.5px dashed var(--adm-accent)',
                    background: 'var(--adm-bg-card)',
                    color: 'var(--adm-accent)',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    cursor: 'pointer',
                    boxShadow: '0 2px 6px rgba(0,0,0,0.1)',
                    transition: 'background-color 0.2s ease, border-color 0.2s ease, color 0.2s ease, box-shadow 0.2s ease, opacity 0.2s ease, transform 0.2s ease',
                  }}
                  onMouseEnter={(e) => {
                    e.currentTarget.style.background = 'var(--adm-accent)';
                    e.currentTarget.style.color = '#FFFFFF';
                    e.currentTarget.style.transform = 'scale(1.08)';
                  }}
                  onMouseLeave={(e) => {
                    e.currentTarget.style.background = 'var(--adm-bg-card)';
                    e.currentTarget.style.color = 'var(--adm-accent)';
                    e.currentTarget.style.transform = 'scale(1)';
                  }}
                >
                  <Plus size={16} />
                </button>
                {isCommitmentAddOpen && (
                  <>
                    <div onClick={() => setIsCommitmentAddOpen(false)} style={{ position: 'fixed', inset: 0, zIndex: 40 }} />
                    <div role="menu" style={{
                      position: 'absolute', bottom: '100%', marginBottom: '6px', zIndex: 41, minWidth: '190px', padding: '6px',
                      background: 'var(--adm-bg-card)', border: '1px solid var(--adm-border)', borderRadius: '10px',
                      boxShadow: '0 10px 25px rgba(0,0,0,0.28)', display: 'flex', flexDirection: 'column', gap: '2px',
                    }}>
                      {venueTypeDefs.some(t => t.key === 'visit') && <button
                        type="button"
                        disabled={Boolean((leadVenueConfig as any)?.visitsRule?.disabled)}
                        title={(leadVenueConfig as any)?.visitsRule?.disabled ? 'Desativado neste negócio' : undefined}
                        onClick={() => { setIsCommitmentAddOpen(false); if (hasOpenCommitment('visit')) { toast.error('Já existe uma visita em aberto neste negócio. Remarque ou cancele antes de marcar outra.'); return; } handleRequestSchedule('visit'); }}
                        style={{ display: 'flex', alignItems: 'center', gap: '8px', padding: '7px 10px', borderRadius: '6px', border: 'none', background: 'transparent', color: 'var(--adm-text-title)', fontSize: '0.76rem', fontWeight: 700, cursor: 'pointer', textAlign: 'left' }}
                      >
                        <CalendarIcon size={13} color={(leadVenueConfig as any)?.visitsRule?.disabled ? '#94A3B8' : 'var(--brand, #3B82F6)'} /> <span style={(leadVenueConfig as any)?.visitsRule?.disabled ? { opacity: 0.45 } : undefined}>{bySegment('Registrar Visita', 'Registrar reunião ou visita')}{(leadVenueConfig as any)?.visitsRule?.disabled ? ' (indisponível)' : ''}</span>
                      </button>}
                      {!isServices() && venueTypeDefs.some(t => t.key === 'tasting') && <button
                        type="button"
                        disabled={Boolean((leadVenueConfig as any)?.tastingsRule?.disabled)}
                        title={(leadVenueConfig as any)?.tastingsRule?.disabled ? 'Desativado neste negócio' : undefined}
                        onClick={() => { setIsCommitmentAddOpen(false); if (hasOpenCommitment('tasting')) { toast.error('Já existe uma degustação em aberto neste negócio. Remarque ou cancele antes de marcar outra.'); return; } handleRequestSchedule('tasting'); }}
                        style={{ display: 'flex', alignItems: 'center', gap: '8px', padding: '7px 10px', borderRadius: '6px', border: 'none', background: 'transparent', color: 'var(--adm-text-title)', fontSize: '0.76rem', fontWeight: 700, cursor: 'pointer', textAlign: 'left' }}
                      >
                        <Utensils size={13} color={(leadVenueConfig as any)?.tastingsRule?.disabled ? '#94A3B8' : '#A855F7'} /> <span style={(leadVenueConfig as any)?.tastingsRule?.disabled ? { opacity: 0.45 } : undefined}>Registrar Degustação{(leadVenueConfig as any)?.tastingsRule?.disabled ? ' (indisponível)' : ''}</span>
                      </button>}
                      {venueTypeDefs.filter(t => t.area === 'comercial' && t.key !== 'visit' && t.key !== 'tasting').map(t => {
                        const off = Boolean((leadVenueConfig as any)?.customRules?.[t.key]?.disabled);
                        return (
                          <button
                            key={t.key} type="button" disabled={off}
                            title={off ? 'Desativado neste negócio' : undefined}
                            onClick={() => { setIsCommitmentAddOpen(false); if (hasOpenCommitment(t.key)) { toast.error(`Já existe ${t.label} em aberto neste negócio. Remarque ou cancele antes de marcar outro.`); return; } handleRequestSchedule(t.key); }}
                            style={{ display: 'flex', alignItems: 'center', gap: '8px', padding: '7px 10px', borderRadius: '6px', border: 'none', background: 'transparent', color: 'var(--adm-text-title)', fontSize: '0.76rem', fontWeight: 700, cursor: off ? 'not-allowed' : 'pointer', textAlign: 'left' }}
                          >
                            <CalendarIcon size={13} color={off ? '#94A3B8' : (t.color || '#8B5CF6')} /> <span style={off ? { opacity: 0.45 } : undefined}>Registrar {t.label}</span>
                          </button>
                        );
                      })}
                      <button
                        type="button"
                        onClick={() => { setIsCommitmentAddOpen(false); setProposalTrigger(n => n + 1); }}
                        style={{ display: 'flex', alignItems: 'center', gap: '8px', padding: '7px 10px', borderRadius: '6px', border: 'none', background: 'transparent', color: 'var(--adm-text-title)', fontSize: '0.76rem', fontWeight: 700, cursor: 'pointer', textAlign: 'left' }}
                      >
                        <FileText size={13} color="var(--brand, #0284C7)" /> <span>Registrar Proposta</span>
                      </button>
                    </div>
                  </>
                )}
              </div>
            )}
          </div>
        )}

        {/* ════════════════════════════════════════════════════════════════════ */}
        {/* ABA CONTRATANTE PAGANTE                                               */}
        {/* ════════════════════════════════════════════════════════════════════ */}
        {activeTab === 'contratante' && (
          <div style={{ padding: '12px', display: 'flex', flexDirection: 'column', gap: '10px' }}>
            <div style={{
              background: 'var(--adm-bg-card)',
              border: '1px solid rgba(16, 185, 129, 0.30)',
              borderRadius: '10px',
              padding: '12px',
              display: 'flex',
              flexDirection: 'column',
              gap: '8px',
            }}>
              <span style={{ fontSize: '0.74rem', fontWeight: 800, color: '#10B981', textTransform: 'uppercase' }}>
                Dados do Contratante Pagante
              </span>
              <div style={{ fontSize: '0.84rem', fontWeight: 800, color: 'var(--adm-text-title)' }}>
                {payerInfo?.contact?.name || lead.name}
                {payerInfo?.kinship ? ` (${payerInfo.kinship})` : ''}
              </div>
              <div style={{ fontSize: '0.74rem', color: 'var(--adm-text-body)', display: 'flex', flexDirection: 'column', gap: '3px' }}>
                <span><strong>WhatsApp:</strong> {formatPhone(payerInfo?.contact?.primaryPhone || lead.phone)}</span>
                {payerInfo?.contact?.email && <span><strong>E-mail:</strong> {payerInfo.contact.email}</span>}
                {payerInfo?.contact?.cpf && <span><strong>CPF:</strong> {payerInfo.contact.cpf}</span>}
                {payerInfo?.contact?.neighborhood && <span><strong>Bairro:</strong> {payerInfo.contact.neighborhood}</span>}
              </div>
              {payerInfo?.contract && (
                <div style={{ marginTop: '6px', paddingTop: '8px', borderTop: '1px solid var(--adm-border)', display: 'flex', flexDirection: 'column', gap: '6px' }}>
                  <span style={{ fontSize: '0.72rem', fontWeight: 800, color: 'var(--adm-text-muted)', textTransform: 'uppercase' }}>
                    {payerInfo.contract.approvalStatus === 'approved' ? 'Contrato aprovado' : 'Pré-contrato em fechamento'}
                  </span>
                  <span style={{ fontSize: '0.82rem', fontWeight: 700, color: 'var(--adm-text-title)' }}>
                    {payerInfo.contract.contractCode || 'CTR'} · {payerInfo.contract.contractTitle || payerInfo.contract.title}
                  </span>
                  <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
                    <button
                      type="button"
                      onClick={() => window.dispatchEvent(new CustomEvent('admin_switch_tab', { detail: { tab: 'contracts', contractId: payerInfo.contract.id } }))}
                      style={{ padding: '6px 12px', borderRadius: '8px', border: 'none', background: '#10B981', color: '#FFFFFF', fontSize: '0.74rem', fontWeight: 800, cursor: 'pointer' }}
                    >
                      Abrir na Central de Contratos
                    </button>
                    {payerInfo.contact?.id && (
                      <button
                        type="button"
                        onClick={() => {
                          try { localStorage.setItem('f5_selected_contact_id', payerInfo.contact.id); } catch { }
                          window.dispatchEvent(new CustomEvent('admin_open_contact', { detail: { contactId: payerInfo.contact.id } }));
                        }}
                        style={{ padding: '6px 12px', borderRadius: '8px', border: '1px solid var(--adm-border)', background: 'transparent', color: 'var(--adm-text-title)', fontSize: '0.74rem', fontWeight: 700, cursor: 'pointer' }}
                      >
                        Ir para Contatos
                      </button>
                    )}
                  </div>
                </div>
              )}
            </div>
          </div>
        )}

        {/* ════════════════════════════════════════════════════════════════════ */}
        {/* ABA 2: ORIGEM & RASTREAMENTO                                          */}
        {/* ════════════════════════════════════════════════════════════════════ */}
        {activeTab === 'origem' && (
          <div style={{ padding: '10px 12px', display: 'flex', flexDirection: 'column', gap: '10px' }}>

            <div style={{ background: 'var(--adm-bg-card)', border: '1px solid var(--adm-border)', borderRadius: '10px', padding: '10px 12px' }}>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px', paddingBottom: '8px' }}>
                <span style={{ fontSize: '0.74rem', fontWeight: 800, color: 'var(--adm-accent)', textTransform: 'uppercase', letterSpacing: '0.4px' }}>Origem</span>
                <span style={{
                  fontSize: '0.7rem',
                  fontWeight: 600,
                  padding: '3px 8px',
                  borderRadius: '6px',
                  background: isReferralLead
                    ? 'rgba(212, 175, 55, 0.15)'
                    : (lead.source === 'cadastro_interno' || (lead as any).createdBy)
                      ? 'rgba(99, 102, 241, 0.12)'
                      : (leadSource?.type === 'whatsapp_api' || lead.source === 'whatsapp' || lead.sourceName?.toLowerCase().includes('whatsapp') || leadSource?.name?.toLowerCase().includes('samsung'))
                        ? 'rgba(37, 211, 102, 0.15)'
                        : 'rgba(var(--brand-rgb, 59, 130, 246), 0.15)',
                  color: isReferralLead
                    ? '#D4AF37'
                    : (lead.source === 'cadastro_interno' || (lead as any).createdBy)
                      ? '#6366F1'
                      : (leadSource?.type === 'whatsapp_api' || lead.source === 'whatsapp' || lead.sourceName?.toLowerCase().includes('whatsapp') || leadSource?.name?.toLowerCase().includes('samsung'))
                        ? '#10B981'
                        : 'var(--brand-light, #60A5FA)',
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '4px',
                }}>
                  {isReferralLead ? (
                    <>
                      <Sparkles size={12} /> Indicação de Debutante
                    </>
                  ) : (lead.source === 'cadastro_interno' || (lead as any).createdBy) ? (
                    <>
                      <User size={12} /> Cadastro Manual
                    </>
                  ) : (leadSource?.type === 'whatsapp_api' || lead.source === 'whatsapp' || lead.sourceName?.toLowerCase().includes('whatsapp') || leadSource?.name?.toLowerCase().includes('samsung')) ? (
                    <>
                      <WhatsAppBrandIcon size={12} color="#10B981" /> {leadSource ? leadSource.name : 'WhatsApp Oficial'}
                    </>
                  ) : leadSource ? (
                    <>
                      <Globe size={12} /> {leadSource.name}
                    </>
                  ) : (
                    lead.source || 'Entrada Direta'
                  )}
                </span>
              </div>

              {(lead.source === 'cadastro_interno' || (lead as any).createdBy || (lead as any).createdByName) && (
                <>
                  <OriginRow label="Cadastrado por">{(lead as any).createdByName || 'Equipe'}</OriginRow>
                  {lead.sourceName && lead.sourceName !== 'Cadastro Manual' && <OriginRow label="Número informado">{lead.sourceName}</OriginRow>}
                </>
              )}
              <OriginRow label="Entrou em">
                {lead.createdAt
                  ? new Date(lead.createdAt as string).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' })
                  : 'Não registrada'}
              </OriginRow>
              {lead.funnelEnteredAt && lead.createdAt && Math.abs(new Date(lead.funnelEnteredAt).getTime() - new Date(lead.createdAt).getTime()) > 60_000 && (
                <OriginRow label="Na etapa atual desde">
                  {new Date(lead.funnelEnteredAt as string).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' })}
                </OriginRow>
              )}
              <OriginRow label="Primeira mensagem">
                {lead.firstAttendantName ? (
                  <>
                    {lead.firstAttendantName}{lead.firstAttendantIsAgent ? ' (Avatar de IA)' : ''}
                    {lead.firstAttendantAt && <span style={{ display: 'block', fontWeight: 500, fontSize: '0.68rem', color: 'var(--adm-text-muted)' }}>{new Date(lead.firstAttendantAt).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })}</span>}
                  </>
                ) : <span style={{ fontWeight: 500, color: 'var(--adm-text-muted)' }}>Ainda sem mensagem enviada</span>}
              </OriginRow>
              <LeadHandoffs leadId={lead.id} />
              <OriginRow label="Negócio">
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
                  {leadVenue?.name || lead.venueName || 'F5 System'}
                  {canChangeLeadVenue(currentUser) && (
                    <button type="button" onClick={() => setIsTransferVenueModalOpen(true)} title="Transferir negócio" aria-label="Transferir negócio" style={{ background: 'none', border: 'none', padding: 0, cursor: 'pointer', color: 'var(--adm-accent)', display: 'inline-flex' }}>
                      <ArrowRightLeft size={12} />
                    </button>
                  )}
                </span>
              </OriginRow>
              <OriginRow label="Contato">
                <span style={{ display: 'inline-flex', flexDirection: 'column', gap: '4px' }}>
                  {lead.contactId ? (
                    <button type="button" onClick={() => window.dispatchEvent(new CustomEvent('admin_open_contact', { detail: { contactId: lead.contactId } }))}
                      style={{ background: 'none', border: 'none', padding: 0, cursor: 'pointer', color: 'var(--adm-accent)', fontWeight: 700, fontSize: '0.8rem', textAlign: 'left' }}>
                      Abrir contato
                    </button>
                  ) : <span style={{ fontWeight: 500, color: 'var(--adm-text-muted)' }}>Sem contato vinculado</span>}
                  {sameContactElsewhere.map(o => (
                    <button key={o.id} type="button" onClick={() => window.dispatchEvent(new CustomEvent('admin_open_lead', { detail: { leadId: o.id, funnelId: o.funnelId } }))}
                      title="Mesmo telefone em outro negócio" style={{ background: 'none', border: 'none', padding: 0, cursor: 'pointer', color: '#F59E0B', fontWeight: 700, fontSize: '0.72rem', textAlign: 'left' }}>
                      Também em {venues.find(v => v.id === o.venueId)?.name || 'outro negócio'} ({o.code || o.name})
                    </button>
                  ))}
                </span>
              </OriginRow>
              <OriginRow label="Funil">{leadFunnel?.name || 'Funil Comercial Padrão'}</OriginRow>
              {lastSentSource && <OriginRow label="Último número usado">{lastSentSource.name}</OriginRow>}
              {(lead.subSource || lead.source === 'whatsapp' || leadSource?.type === 'whatsapp_api') && (
                <OriginRow label="Sub-origem">
                  {leadSource?.configuration?.subSources && leadSource.configuration.subSources.length > 0 ? (
                    <Select
                      value={lead.subSource || ''}
                      disabled={readOnly}
                      onChange={(e) => handleUpdate({ subSource: e.target.value || undefined })}
                      className="adm-input"
                      style={{ width: '100%', height: '32px', fontSize: '0.76rem', borderRadius: '6px' }}
                    >
                      <option value="">Nenhuma sub-origem (WhatsApp direto)</option>
                      {leadSource.configuration.subSources.map(sub => (
                        <option key={sub.id} value={sub.name}>{sub.name} (Gatilho: "{sub.keyword}")</option>
                      ))}
                    </Select>
                  ) : (lead.subSource || 'WhatsApp direto')}
                </OriginRow>
              )}
            </div>

            {/* Campos de rastreamento (UTM, anúncios): valem para o funil inteiro e ficam só aqui, fora da ficha */}
            {leadFunnel && (
              <TrackingBlock
                funnel={leadFunnel}
                canEdit={!readOnly && canManageCommercial(effectiveUser as any)}
                onSave={(customFields) => updateFunnel(leadFunnel.id, { customFields })}
                renderField={renderCustomFieldRow}
              />
            )}

            {/* Bloco Específico: Indicação de Debutante (Clean card matching app style) */}
            {isReferralLead && (
              <div style={{
                background: 'var(--adm-bg-card)',
                border: '1px solid var(--adm-border)',
                borderRadius: '10px',
                padding: '10px 12px',
                display: 'flex',
                flexDirection: 'column',
                gap: '12px',
              }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                  <Sparkles size={16} color="#D4AF37" />
                  <span style={{ fontSize: '0.8rem', fontWeight: 700, color: 'var(--adm-text-title)', textTransform: 'uppercase' }}>
                    Debutante Indicadora
                  </span>
                </div>

                <div style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  background: 'var(--adm-bg-input)',
                  padding: '12px 14px',
                  borderRadius: '10px',
                  border: '1px solid var(--adm-border)',
                  gap: '12px',
                }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                    <div style={{
                      width: '38px',
                      height: '38px',
                      borderRadius: '10px',
                      background: 'linear-gradient(135deg, rgba(212, 175, 55, 0.25) 0%, rgba(212, 175, 55, 0.1) 100%)',
                      border: '1px solid rgba(212, 175, 55, 0.4)',
                      color: '#D4AF37',
                      fontSize: '0.85rem',
                      fontWeight: 800,
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      flexShrink: 0,
                    }}>
                      {lead.debutanteName ? lead.debutanteName.substring(0, 2).toUpperCase() : 'DB'}
                    </div>

                    <div>
                      <div style={{ fontSize: '0.90rem', fontWeight: 800, color: 'var(--adm-text-title)' }}>
                        {lead.debutanteName}
                      </div>
                      <div style={{ fontSize: '0.72rem', color: 'var(--adm-text-muted)', marginTop: '2px' }}>
                        Debutante Anfitriã Indicadora
                      </div>
                    </div>
                  </div>

                  {/* Botão Quadrado com Ícone para acessar a sessão da Debutante (exclusivo para Pós-Venda/Admin/Master) */}
                  {canAccessPostSale && (lead.debutanteId || lead.debutanteName) && (
                    <button
                      type="button"
                      onClick={() => {
                        window.dispatchEvent(new CustomEvent('admin_switch_tab', {
                          detail: {
                            tab: 'debutantes',
                            debutanteId: lead.debutanteId
                          }
                        }));
                      }}
                      title="Acessar Ficha da Debutante"
                      style={{
                        width: '36px',
                        height: '36px',
                        borderRadius: '10px',
                        background: 'linear-gradient(135deg, rgba(212, 175, 55, 0.2) 0%, rgba(212, 175, 55, 0.08) 100%)',
                        border: '1px solid rgba(212, 175, 55, 0.45)',
                        color: '#D4AF37',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        cursor: 'pointer',
                        flexShrink: 0,
                        transition: 'background-color 0.18s ease, border-color 0.18s ease, color 0.18s ease, box-shadow 0.18s ease, opacity 0.18s ease, transform 0.18s ease',
                      }}
                      onMouseEnter={(e) => {
                        e.currentTarget.style.background = 'linear-gradient(135deg, rgba(212, 175, 55, 0.35) 0%, rgba(212, 175, 55, 0.18) 100%)';
                        e.currentTarget.style.borderColor = '#D4AF37';
                        e.currentTarget.style.transform = 'scale(1.05)';
                      }}
                      onMouseLeave={(e) => {
                        e.currentTarget.style.background = 'linear-gradient(135deg, rgba(212, 175, 55, 0.2) 0%, rgba(212, 175, 55, 0.08) 100%)';
                        e.currentTarget.style.borderColor = 'rgba(212, 175, 55, 0.45)';
                        e.currentTarget.style.transform = 'scale(1)';
                      }}
                    >
                      <ExternalLink size={17} />
                    </button>
                  )}
                </div>
              </div>
            )}

            {/* Bloco Específico: Formulário */}
            {leadSource?.type === 'form' && (
              <div style={{
                background: 'var(--adm-bg-input)',
                border: '1px solid var(--adm-border)',
                borderRadius: '10px',
                padding: '10px 12px',
                display: 'flex',
                flexDirection: 'column',
                gap: '12px',
              }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                  <FileText size={16} color="var(--adm-accent)" />
                  <span style={{ fontSize: '0.8rem', fontWeight: 900, color: 'var(--adm-text-title)', textTransform: 'uppercase' }}>
                    Dados do Formulário Público
                  </span>
                </div>

                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '10px' }}>
                  <div style={{ background: 'var(--adm-bg-card)', padding: '8px 12px', borderRadius: '8px', border: '1px solid var(--adm-border)' }}>
                    <span style={{ fontSize: '0.64rem', color: 'var(--adm-text-muted)', display: 'block' }}>Link Público:</span>
                    <strong style={{ fontSize: '0.78rem', color: 'var(--adm-accent)' }}>/f/{leadSource.slug}</strong>
                  </div>

                  <div style={{ background: 'var(--adm-bg-card)', padding: '8px 12px', borderRadius: '8px', border: '1px solid var(--adm-border)' }}>
                    <span style={{ fontSize: '0.64rem', color: 'var(--adm-text-muted)', display: 'block' }}>Campos do Form:</span>
                    <strong style={{ fontSize: '0.78rem', color: 'var(--adm-text-title)' }}>
                      {leadSource.configuration?.fields?.length || 5} campos configurados
                    </strong>
                  </div>
                </div>

                {leadSource.slug && (
                  <div style={{ display: 'flex', gap: '8px' }}>
                    <a
                      href={`/f/${leadSource.slug}`}
                      target="_blank"
                      rel="noreferrer"
                      style={{
                        background: 'var(--adm-bg-card)',
                        border: '1px solid var(--adm-border)',
                        color: 'var(--adm-accent)',
                        borderRadius: '8px',
                        padding: '6px 12px',
                        fontSize: '0.72rem',
                        fontWeight: 700,
                        textDecoration: 'none',
                        display: 'flex',
                        alignItems: 'center',
                        gap: '4px',
                      }}
                    >
                      <ExternalLink size={12} />
                      <span>Abrir Formulário /f/{leadSource.slug}</span>
                    </a>
                  </div>
                )}
              </div>
            )}

          </div>
        )}

        {activeTab === 'resumo' && <LeadSummaryTab key={lead.id} leadId={lead.id} lastMessageAt={lead.lastMessageAt} canRequest={!readOnly} />}

        {/* ABA: JORNADA DO LEAD */}
        {activeTab === 'jornada' && (
          <div style={{ padding: '10px 12px 72px' }}>
            <LeadJourneyTimeline
              leadId={lead.id}
              masterId={(lead as any).masterId || currentUser?.masterId || currentUser?.id}
              createdAt={lead.createdAt}
              closedAt={journeyData.isWon || journeyData.isLost ? (journeyData.stageItems[journeyData.stageItems.length - 1]?.enteredAt || lead.updatedAt) : undefined}
              fallbackStages={journeyData.stageItems.map(i => ({ name: i.stageName, color: journeyData.targetFunnel?.stages?.find(st => st.id === i.stageId)?.color, enteredAt: i.enteredAt, leftAt: i.exitedAt }))}
              currentFunnelId={lead.funnelId}
              funnelLabel={funnelId => {
                const funnel = funnels.find(f => f.id === funnelId);
                if (!funnel) return 'outro funil';
                const venueName = venues.find(v => v.id === funnel.venueId)?.name;
                return venueName ? `${funnel.name} (${venueName})` : funnel.name;
              }}
              stageInfo={(stageId, funnelId) => {
                const funnel = funnels.find(f => f.id === (funnelId || lead.funnelId));
                const stage = funnel?.stages?.find(st => st.id === stageId);
                return { name: stage?.name || CRM_STAGE_LABELS[stageId] || stageId, color: stage?.color };
              }}
              marks={[
                ...(appointments || [])
                  .filter(a => a.leadId === lead.id && !String(a.status).toLowerCase().startsWith('cancel'))
                  .map(a => ({ a, kind: String((a as any).category || (a as any).type) }))
                  .filter(x => x.kind === 'visit' || x.kind === 'tasting')
                  .map(({ a, kind }) => ({
                    id: a.id, kind: kind as 'visit' | 'tasting',
                    at: (a as any).createdAt || `${a.date}T${a.time || '12:00'}`,
                    detail: `para ${a.date.split('-').reverse().join('/')}${a.time ? ` às ${a.time}` : ''}`,
                  })),
                ...(journeyData.isWon || journeyData.isLost
                  ? [{ id: 'outcome', kind: (journeyData.isWon ? 'won' : 'lost') as 'won' | 'lost', at: journeyData.stageItems[journeyData.stageItems.length - 1]?.enteredAt || lead.updatedAt || '' }]
                  : []),
              ]}
            />
          </div>
        )}

        {/* ════════════════════════════════════════════════════════════════════ */}
        {/* ABA 3: MQL (MARKETING QUALIFIED LEAD)                                */}
        {/* ════════════════════════════════════════════════════════════════════ */}
        {activeTab === 'mql' && (
          <div style={{ padding: '10px 12px', display: 'flex', flexDirection: 'column', gap: '10px' }}>

            {/* Nota do MQL: Indefinido / Ruim / Bom / Muito bom / Incrivel */}
            <div style={{
              background: 'var(--adm-bg-card)',
              border: `1.5px solid ${MQL_BAND_STYLE[mqlBand(mqlResult.score)].color}`,
              borderRadius: '10px',
              padding: '10px 12px',
              display: 'flex',
              flexDirection: 'column',
              gap: '10px',
            }}>
              <MqlScoreBar score={mqlResult.score} />
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px', flexWrap: 'wrap', fontSize: '0.7rem', color: 'var(--adm-text-muted)' }}>
                <span>
                  <strong style={{ color: 'var(--adm-text-title)' }}>
                    {activeMqlQuestions.filter(q => Boolean(mqlAnswers[q.id])).length} de {activeMqlQuestions.length}
                  </strong> respondidas
                </span>
                <span>Confirme cada resposta com o lead: o MQL não vem da ficha nem de campanhas.</span>
              </div>
            </div>

            {/* Questions List */}
            <div style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                <span style={{ fontSize: '0.78rem', fontWeight: 800, color: 'var(--adm-text-title)', textTransform: 'uppercase', letterSpacing: '0.4px' }}>
                  Critérios de Qualificação ICP
                </span>
                <span style={{ fontSize: '0.68rem', color: 'var(--adm-text-muted)' }}>
                  {activeMqlQuestions.length} perguntas cadastradas
                </span>
              </div>

              {mqlIsFrozen && (
                <div style={{
                  display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '10px', flexWrap: 'wrap',
                  padding: '8px 12px', borderRadius: '10px', border: '1px solid var(--adm-border)',
                  background: 'var(--adm-bg-input)', fontSize: '0.7rem', color: 'var(--adm-text-muted)',
                }}>
                  <span>
                    MQL de {lead.mqlSnapshot?.capturedAt ? new Date(lead.mqlSnapshot.capturedAt).toLocaleDateString('pt-BR') : 'época anterior'}
                    {lead.mqlSnapshot?.profileName ? ` (${lead.mqlSnapshot.profileName})` : ''}
                    {mqlHasNewerVersion ? ': o MQL do funil foi alterado desde então.' : '.'}
                  </span>
                  {mqlHasNewerVersion && !effectiveReadOnly && (
                    <button
                      type="button"
                      onClick={handleUseCurrentMql}
                      style={{
                        background: 'transparent', border: '1px solid var(--adm-border)', borderRadius: '8px',
                        padding: '4px 10px', fontSize: '0.68rem', fontWeight: 800, color: 'var(--adm-text-title)', cursor: 'pointer',
                      }}
                    >
                      Usar MQL atual (limpa respostas)
                    </button>
                  )}
                </div>
              )}

              {activeMqlQuestions.length === 0 ? (
                <div style={{ padding: '24px', textAlign: 'center', color: 'var(--adm-text-muted)', background: 'var(--adm-bg-input)', borderRadius: '10px' }}>
                  {'Nenhum critério de ICP configurado para este negócio.'}
                </div>
              ) : (
                activeMqlQuestions.map((q, qIdx) => {
                  const selectedOptId = mqlAnswers[q.id];

                  return (
                    <div
                      key={q.id}
                      style={{
                        background: 'var(--adm-bg-input)',
                        border: '1px solid var(--adm-border)',
                        borderRadius: '10px',
                        padding: '10px 12px',
                        display: 'flex',
                        flexDirection: 'column',
                        gap: '8px',
                      }}
                    >
                      <div style={{ display: 'flex', alignItems: 'flex-start', gap: '8px' }}>
                        <span style={{
                          width: '20px',
                          height: '20px',
                          borderRadius: '50%',
                          background: 'var(--adm-accent-bg)',
                          color: 'var(--adm-accent)',
                          fontSize: '0.7rem',
                          fontWeight: 900,
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                          flexShrink: 0,
                        }}>
                          {qIdx + 1}
                        </span>
                        <div>
                          <div style={{ fontSize: '0.82rem', fontWeight: 800, color: 'var(--adm-text-title)' }}>
                            {q.title}
                          </div>
                          {q.description && (
                            <div style={{ fontSize: '0.68rem', color: 'var(--adm-text-muted)', marginTop: '2px' }}>
                              {q.description}
                            </div>
                          )}
                        </div>
                      </div>

                      {/* Options Grid */}
                      <div style={{ display: 'flex', flexDirection: 'column', gap: '6px', marginTop: '4px' }}>
                        {q.options.map((opt) => {
                          const isOptionSelected = selectedOptId === opt.id;
                          const sit = opt.situation || (opt.points >= 90 ? 'ideal' : opt.points >= 65 ? 'good' : opt.points >= 30 ? 'medium' : 'bad');
                          const conf = ICP_SITUATION_CONFIG[sit];

                          return (
                            <div
                              key={opt.id}
                              onClick={() => { if (!effectiveReadOnly) handleSelectMqlOption(q.id, opt.id); }}
                              style={{
                                padding: '7px 10px',
                                borderRadius: '9px',
                                border: `1.5px solid ${isOptionSelected ? conf.color : 'var(--adm-border)'}`,
                                background: isOptionSelected ? conf.bg : 'var(--adm-bg-card)',
                                cursor: effectiveReadOnly ? 'default' : 'pointer',
                                display: 'flex',
                                alignItems: 'center',
                                justifyContent: 'space-between',
                                gap: '10px',
                                transition: 'background-color 0.12s ease, border-color 0.12s ease, color 0.12s ease, box-shadow 0.12s ease, opacity 0.12s ease, transform 0.12s ease',
                              }}
                            >
                              <div style={{ display: 'flex', alignItems: 'center', gap: '8px', minWidth: 0, flex: 1 }}>
                                <span
                                  title={conf.label}
                                  style={{ width: '8px', height: '8px', borderRadius: '50%', background: conf.color, flexShrink: 0 }}
                                />
                                <span style={{
                                  fontSize: '0.78rem',
                                  color: isOptionSelected ? 'var(--adm-text-title)' : 'var(--adm-text-body)',
                                  fontWeight: isOptionSelected ? 700 : 500,
                                  lineHeight: 1.3,
                                }}>
                                  {opt.label}
                                </span>
                              </div>

                              <div style={{
                                width: '18px',
                                height: '18px',
                                borderRadius: '50%',
                                border: `2px solid ${isOptionSelected ? conf.color : 'var(--adm-border)'}`,
                                background: isOptionSelected ? conf.color : 'transparent',
                                display: 'flex',
                                alignItems: 'center',
                                justifyContent: 'center',
                                flexShrink: 0,
                              }}>
                                {isOptionSelected && <Check size={11} color="#FFFFFF" strokeWidth={3} />}
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  );
                })
              )}
            </div>

          </div>
        )}

        {/* ════════════════════════════════════════════════════════════════════ */}
        {/* ABA 4: HISTÓRICO COMERCIAL (LEAD ORIGINAL)                           */}
        {/* ════════════════════════════════════════════════════════════════════ */}
        {activeTab === 'comercial' && (
          <div style={{ padding: '16px', display: 'flex', flexDirection: 'column', gap: '14px' }}>
            <div style={{
              background: 'linear-gradient(135deg, rgba(var(--brand-rgb, 59, 130, 246), 0.12) 0%, rgba(99, 102, 241, 0.06) 100%)',
              border: '1px solid rgba(var(--brand-rgb, 59, 130, 246), 0.35)',
              borderRadius: '12px',
              padding: '14px 16px',
              display: 'flex',
              flexDirection: 'column',
              gap: '6px',
            }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                <Shield size={16} color="var(--brand, #3B82F6)" />
                <span style={{ fontSize: '0.84rem', fontWeight: 800, color: 'var(--brand, #3B82F6)' }}>
                  Ficha do Lead Comercial
                </span>
              </div>
              <p style={{ fontSize: '0.74rem', color: 'var(--adm-text-muted)', margin: 0 }}>
                Dados de captação, origem de anúncio e histórico comercial de quando o cliente ingressou como Lead.
              </p>
            </div>

            {/* Informações da Captação Comercial */}
            <div style={{
              background: 'var(--adm-bg-input)',
              border: '1px solid var(--adm-border)',
              borderRadius: '12px',
              overflow: 'hidden',
            }}>
              {(lead.stage === 'lost' || funnels.find(f => f.id === lead.funnelId)?.stages?.find(s => s.id === lead.stage)?.isLoss) && (
                <div style={rowStyle}>
                  <span style={rowLabelStyle}>Motivo da perda</span>
                  <div style={rowValueStyle}>
                    {lead.lossReason || lead.rejectionReason || 'Sem motivo registrado'}
                  </div>
                </div>
              )}
              <div style={rowStyle}>
                <span style={rowLabelStyle}>Origem do Lead</span>
                <div style={rowValueStyle}>
                  {lead.sourceName || lead.source || 'WhatsApp Direto'}
                </div>
              </div>
              {lead.fromTraffic && (
                <div style={rowStyle}>
                  <span style={rowLabelStyle}>Origem real</span>
                  <div style={rowValueStyle}>Tráfego pago (chegou pelo WhatsApp acima)</div>
                </div>
              )}
              {lead.subSource && (
                <div style={rowStyle}>
                  <span style={rowLabelStyle}>Sub-origem</span>
                  <div style={rowValueStyle}>
                    {lead.subSource}
                  </div>
                </div>
              )}
              <div style={rowStyle}>
                <span style={rowLabelStyle}>Data de Entrada</span>
                <div style={rowValueStyle}>
                  {lead.createdAt ? new Date(lead.createdAt + 'T12:00:00').toLocaleDateString('pt-BR') : 'Data não informada'}
                </div>
              </div>
              <div style={rowStyle}>
                <span style={rowLabelStyle}>SDR Responsável</span>
                <div style={rowValueStyle}>
                  {lead.sdrName || lead.assignedTo || 'Nenhum SDR'}
                </div>
              </div>
              <div style={rowStyle}>
                <span style={rowLabelStyle}>{bySegment('Especialista', 'Closer')}</span>
                <div style={rowValueStyle}>
                  {lead.closerName || 'Venda Direta / Balcão'}
                </div>
              </div>
              <div style={rowStyle}>
                <span style={rowLabelStyle}>Valor Fechado</span>
                <div style={{ ...rowValueStyle, color: '#10B981', fontWeight: 800 }}>
                  {new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(lead.dealValue || 0)}
                </div>
              </div>
              {lead.packageSold && (
                <div style={rowStyle}>
                  <span style={rowLabelStyle}>Pacote Vendido</span>
                  <div style={rowValueStyle}>
                    {lead.packageSold}
                  </div>
                </div>
              )}
            </div>
          </div>
        )}



      </div>

      {/* ── MODAL ELEGANTE DE VALIDAÇÃO DE INDICAÇÃO ── */}
      {isValidateModalOpen && (
        <div style={{
          position: 'fixed',
          top: 0,
          left: 0,
          right: 0,
          bottom: 0,
          background: 'rgba(0, 0, 0, 0.65)',
          backdropFilter: 'blur(4px)',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          zIndex: 9999,
          padding: '16px',
          animation: 'fadeIn 0.2s ease-out',
        }}>
          <div style={{
            background: 'var(--adm-bg-card)',
            border: '1px solid var(--adm-border)',
            borderRadius: '16px',
            width: '100%',
            maxWidth: '440px',
            padding: '24px',
            boxShadow: '0 20px 50px rgba(0,0,0,0.5)',
            display: 'flex',
            flexDirection: 'column',
            gap: '16px',
            fontFamily: "'Plus Jakarta Sans', sans-serif",
          }}>
            {/* Header */}
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                <Sparkles size={18} color="var(--adm-accent)" />
                <h3 style={{ margin: 0, fontSize: '1rem', fontWeight: 800, color: 'var(--adm-text-title)' }}>
                  Validar Indicação
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setIsValidateModalOpen(false)}
                style={{
                  background: 'transparent',
                  border: 'none',
                  color: 'var(--adm-text-muted)',
                  cursor: 'pointer',
                  padding: '4px',
                  display: 'flex',
                }}
              >
                <X size={18} />
              </button>
            </div>

            {/* Info Content */}
            <div style={{
              background: 'var(--adm-bg-input)',
              border: '1px solid var(--adm-border)',
              borderRadius: '12px',
              padding: '14px',
              display: 'flex',
              flexDirection: 'column',
              gap: '10px',
            }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.8rem' }}>
                <span style={{ color: 'var(--adm-text-muted)' }}>Anfitriã Indicadora:</span>
                <strong style={{ color: 'var(--adm-text-title)' }}>{lead.debutanteName || 'Debutante'}</strong>
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.8rem' }}>
                <span style={{ color: 'var(--adm-text-muted)' }}>Lead Convidado:</span>
                <strong style={{ color: 'var(--adm-text-title)' }}>{lead.name}</strong>
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.8rem', paddingTop: '8px', borderTop: '1px solid var(--adm-border)' }}>
                <span style={{ color: 'var(--adm-text-muted)' }}>Pontuação a creditar:</span>
                <span style={{ color: 'var(--adm-accent)', fontWeight: 800 }}>+1 Ponto na Jornada</span>
              </div>
            </div>

            <p style={{ margin: 0, fontSize: '0.76rem', color: 'var(--adm-text-muted)', lineHeight: 1.5 }}>
              Ao confirmar, a anfitriã receberá o crédito de 1 ponto no programa de indicações para desbloqueio de prêmios na jornada.
            </p>

            {/* Footer Buttons */}
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '10px', marginTop: '4px' }}>
              <button
                type="button"
                onClick={() => setIsValidateModalOpen(false)}
                style={{
                  background: 'transparent',
                  border: '1px solid var(--adm-border)',
                  color: 'var(--adm-text-muted)',
                  borderRadius: '8px',
                  padding: '8px 16px',
                  fontSize: '0.8rem',
                  fontWeight: 600,
                  cursor: 'pointer',
                }}
              >
                Cancelar
              </button>
              <button
                type="button"
                onClick={() => {
                  validateLead(lead.id);
                  setIsValidateModalOpen(false);
                }}
                style={{
                  background: 'var(--adm-accent)',
                  border: 'none',
                  color: 'var(--brand-on, #fff)',
                  borderRadius: '8px',
                  padding: '8px 18px',
                  fontSize: '0.8rem',
                  fontWeight: 800,
                  cursor: 'pointer',
                  display: 'flex',
                  alignItems: 'center',
                  gap: '6px',
                  boxShadow: '0 2px 8px rgba(0,0,0,0.2)',
                }}
              >
                <Check size={14} />
                <span>Confirmar Validação</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ── MODAL DE AGENDAMENTO COMERCIAL TRAVADO NA GRADE DA UNIDADE ── */}
      {scheduleCommitmentType && (
        <AdminScheduleCommitmentModal
          lead={lead}
          initialType={scheduleCommitmentType}
          onClose={() => setScheduleCommitmentType(null)}
        />
      )}

      {editCommitmentType && (
        <AdminEditCommitmentModal lead={lead} type={editCommitmentType} onClose={() => setEditCommitmentType(null)} />
      )}

      {/* ── MODAL DE AVISO: AGENDA SEM HORÁRIOS / NÃO CONFIGURADA ── */}
      {unavailableModal?.isOpen && (
        <AdminAgendaUnavailableModal
          isOpen={unavailableModal.isOpen}
          type={unavailableModal.type}
          venueId={lead.venueId}
          venueName={venues.find(v => v.id === lead.venueId)?.name}
          onClose={() => setUnavailableModal(null)}
          onOpenPlanning={(vId, typ) => {
            setUnavailableModal(null);
            setPlanningModal({ isOpen: true, venueId: vId || lead.venueId, type: typ });
          }}
        />
      )}

      {/* ── MODAL DE PLANEJAMENTO DE AGENDA (CASO ABRA PELO ATALHO DO AVISO) ── */}
      {planningModal?.isOpen && (
        <AdminAgendaAvailabilityModal
          venueId={planningModal.venueId}
          initialType={planningModal.type}
          onClose={() => setPlanningModal(null)}
        />
      )}

      {/* ── MODAL DE CONCLUSÃO DE COMPROMISSO (COM FEEDBACK) ── */}
      {completingCommitmentType && (
        <div style={{
          position: 'fixed',
          top: 0,
          left: 0,
          right: 0,
          bottom: 0,
          background: 'rgba(0, 0, 0, 0.7)',
          backdropFilter: 'blur(5px)',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          zIndex: 10000,
          padding: '16px',
        }}>
          <div style={{
            background: '#121118',
            border: '1px solid #10B981',
            borderRadius: '16px',
            width: '100%',
            maxWidth: '460px',
            padding: '22px',
            boxShadow: '0 20px 50px rgba(0,0,0,0.8), 0 0 30px rgba(16, 185, 129, 0.15)',
            display: 'flex',
            flexDirection: 'column',
            gap: '14px',
          }}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                <Check size={18} color="#10B981" />
                <h3 style={{ margin: 0, fontSize: '0.98rem', fontWeight: 800, color: '#FFFFFF' }}>
                  Como foi {completingCommitmentType === 'visit' ? 'a visita comercial' : 'a degustação'}?
                </h3>
              </div>
              <button
                type="button"
                onClick={() => { setCompletingCommitmentType(null); setCompletionFeedback(''); setCompletionResult(''); }}
                style={{ background: 'transparent', border: 'none', color: '#94A3B8', cursor: 'pointer' }}
              >
                <X size={18} />
              </button>
            </div>

            <p style={{ fontSize: '0.74rem', color: '#CBD5E1', margin: 0, lineHeight: 1.45 }}>
              Registre o resultado do compromisso com <strong>{lead.name}</strong>. O registro fica salvo na ficha do lead.
            </p>
            <div style={{ display: 'flex', gap: '10px' }}>
              {([['completed', 'Compareceu', '#10B981'], ['no_show', 'Não compareceu', '#EA580C']] as const).map(([val, txt, color]) => (
                <button key={val} type="button" onClick={() => setCompletionResult(val)}
                  style={{ flex: 1, padding: '12px 10px', borderRadius: '10px', cursor: 'pointer', fontWeight: 800, fontSize: '0.8rem',
                    background: completionResult === val ? color : 'transparent', color: completionResult === val ? '#FFFFFF' : color, border: `1.5px solid ${color}` }}>
                  {txt}
                </button>
              ))}
            </div>

            <div>
              <label style={{ fontSize: '0.72rem', fontWeight: 700, color: '#94A3B8', display: 'block', marginBottom: '4px' }}>
                Observação (opcional)
              </label>
              <textarea
                rows={3}
                value={completionFeedback}
                onChange={(e) => setCompletionFeedback(e.target.value)}
                placeholder="Ex: Família adorou a estrutura do salão e o buffet. Alinharam proposta final..."
                style={{
                  width: '100%',
                  padding: '8px 12px',
                  borderRadius: '8px',
                  border: '1px solid rgba(255,255,255,0.15)',
                  background: '#1A1824',
                  color: '#FFFFFF',
                  fontSize: '0.78rem',
                  outline: 'none',
                  resize: 'none',
                  boxSizing: 'border-box',
                }}
              />
            </div>

            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '10px', marginTop: '4px' }}>
              <button
                type="button"
                onClick={() => { setCompletingCommitmentType(null); setCompletionFeedback(''); setCompletionResult(''); }}
                style={{
                  padding: '8px 14px',
                  borderRadius: '8px',
                  background: 'transparent',
                  border: '1px solid rgba(255,255,255,0.15)',
                  color: '#94A3B8',
                  fontSize: '0.76rem',
                  cursor: 'pointer',
                }}
              >
                Voltar
              </button>
              <button
                type="button"
                disabled={!completionResult || savingResult}
                onClick={async () => {
                  if (completingCommitmentType && completionResult) {
                    setSavingResult(true);
                    const ok = await recordCommitmentResult(lead.id, completingCommitmentType, completionResult, completionFeedback);
                    setSavingResult(false);
                    if (ok) { toast.success(completionResult === 'completed' ? 'Registrado: compareceu.' : 'Registrado: não compareceu.'); setCompletingCommitmentType(null); setCompletionFeedback(''); setCompletionResult(''); }
                  }
                }}
                style={{
                  padding: '8px 18px',
                  borderRadius: '8px',
                  background: '#10B981',
                  opacity: !completionResult || savingResult ? 0.5 : 1,
                  border: 'none',
                  color: '#FFFFFF',
                  fontSize: '0.76rem',
                  fontWeight: 800,
                  cursor: 'pointer',
                  display: 'flex',
                  alignItems: 'center',
                  gap: '6px',
                }}
              >
                <Check size={14} />
                <span>Registrar</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ── MODAL DE CANCELAMENTO DE COMPROMISSO ── */}
      {cancellingCommitmentType && (
        <div style={{
          position: 'fixed',
          top: 0,
          left: 0,
          right: 0,
          bottom: 0,
          background: 'rgba(0, 0, 0, 0.7)',
          backdropFilter: 'blur(5px)',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          zIndex: 10000,
          padding: '16px',
        }}>
          <div style={{
            background: '#121118',
            border: '1px solid #EF4444',
            borderRadius: '16px',
            width: '100%',
            maxWidth: '460px',
            padding: '22px',
            boxShadow: '0 20px 50px rgba(0,0,0,0.8), 0 0 30px rgba(239, 68, 68, 0.15)',
            display: 'flex',
            flexDirection: 'column',
            gap: '14px',
          }}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                <X size={18} color="#EF4444" />
                <h3 style={{ margin: 0, fontSize: '0.98rem', fontWeight: 800, color: '#FFFFFF' }}>
                  Cancelar {cancellingCommitmentType === 'visit' ? 'Visita Comercial' : 'Degustação Gastronômica'}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => { setCancellingCommitmentType(null); setCancellationReason(''); }}
                style={{ background: 'transparent', border: 'none', color: '#94A3B8', cursor: 'pointer' }}
              >
                <X size={18} />
              </button>
            </div>

            <p style={{ fontSize: '0.74rem', color: '#CBD5E1', margin: 0, lineHeight: 1.45 }}>
              Deseja realmente cancelar este compromisso? O horário será liberado na grade e o histórico permanecerá registrado.
            </p>

            <div>
              <label style={{ fontSize: '0.72rem', fontWeight: 700, color: '#94A3B8', display: 'block', marginBottom: '4px' }}>
                Motivo do Cancelamento
              </label>
              <textarea
                rows={2}
                value={cancellationReason}
                onChange={(e) => setCancellationReason(e.target.value)}
                placeholder="Ex: Imprevisto familiar da noiva; solicitou reagendamento para o próximo mês..."
                style={{
                  width: '100%',
                  padding: '8px 12px',
                  borderRadius: '8px',
                  border: '1px solid rgba(255,255,255,0.15)',
                  background: '#1A1824',
                  color: '#FFFFFF',
                  fontSize: '0.78rem',
                  outline: 'none',
                  resize: 'none',
                  boxSizing: 'border-box',
                }}
              />
            </div>

            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '10px', marginTop: '4px' }}>
              <button
                type="button"
                onClick={() => { setCancellingCommitmentType(null); setCancellationReason(''); }}
                style={{
                  padding: '8px 14px',
                  borderRadius: '8px',
                  background: 'transparent',
                  border: '1px solid rgba(255,255,255,0.15)',
                  color: '#94A3B8',
                  fontSize: '0.76rem',
                  cursor: 'pointer',
                }}
              >
                Voltar
              </button>
              <button
                type="button"
                onClick={async () => {
                  if (cancellingCommitmentType) {
                    if (await cancelCommercialCommitment(lead.id, cancellingCommitmentType, cancellationReason)) toast.success('Agendamento cancelado.');
                    setCancellingCommitmentType(null);
                    setCancellationReason('');
                  }
                }}
                style={{
                  padding: '8px 18px',
                  borderRadius: '8px',
                  background: '#EF4444',
                  border: 'none',
                  color: '#FFFFFF',
                  fontSize: '0.76rem',
                  fontWeight: 800,
                  cursor: 'pointer',
                  display: 'flex',
                  alignItems: 'center',
                  gap: '6px',
                }}
              >
                <X size={14} />
                <span>Confirmar Cancelamento</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* MODAL DE CONFIRMAÇÃO DE EXCLUSÃO DE LEAD */}
      {showDeleteConfirmModal && (
        <div
          style={{
            position: 'fixed',
            inset: 0,
            zIndex: 99999,
            backgroundColor: 'rgba(0, 0, 0, 0.65)',
            backdropFilter: 'blur(4px)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            padding: '16px',
            animation: 'fadeIn 0.15s ease-out',
          }}
          onClick={(e) => {
            if (e.target === e.currentTarget) setShowDeleteConfirmModal(false);
          }}
        >
          <div
            style={{
              backgroundColor: 'var(--adm-bg-card, #FFFFFF)',
              borderRadius: '16px',
              width: '100%',
              maxWidth: '420px',
              padding: '24px',
              boxShadow: '0 20px 40px rgba(0,0,0,0.25)',
              border: '1px solid var(--adm-border, #E2E8F0)',
              display: 'flex',
              flexDirection: 'column',
              gap: '18px',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
              <div
                style={{
                  width: '44px',
                  height: '44px',
                  borderRadius: '12px',
                  backgroundColor: deletePermanently ? '#FEE2E2' : 'rgba(245, 158, 11, 0.15)',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  flexShrink: 0,
                }}
              >
                {deletePermanently ? <Trash2 size={22} color="#EF4444" /> : <UserX size={22} color="#F59E0B" />}
              </div>
              <div>
                <h3 style={{ margin: 0, fontSize: '1rem', fontWeight: 800, color: 'var(--adm-text-title, #0F172A)' }}>
                  {deletePermanently ? 'Excluir Lead Permanentemente' : 'Remover Lead do Funil'}
                </h3>
                <p style={{ margin: '2px 0 0', fontSize: '0.78rem', color: 'var(--adm-text-muted, #64748B)' }}>
                  {deletePermanently ? 'Apaga definitivamente todos os dados do banco' : isPromotedPartner(lead) ? 'Deixa de ser lead neste funil' : 'O lead não receberá mais mensagens'}
                </p>
              </div>
            </div>

            <p style={{ margin: 0, fontSize: '0.82rem', color: 'var(--adm-text-body, #334155)', lineHeight: 1.5 }}>
              {deletePermanently ? (
                <>Tem certeza que deseja excluir o lead <strong>"{lead.name}"</strong>? Todo o histórico de atendimentos, tarefas e dados associados serão removidos do sistema de forma irreversível.</>
              ) : (
                <>O lead <strong>"{lead.name}"</strong> será removido da esteira comercial.{!isPromotedPartner(lead) && ' Se chegarem novas mensagens desse número de WhatsApp, elas serão descartadas automaticamente.'}</>
              )}
            </p>

            {isPromotedPartner(lead) && (
              <p style={{ margin: 0, padding: '10px 12px', borderRadius: 10, border: '1px solid rgba(245, 158, 11, 0.45)', background: 'rgba(245, 158, 11, 0.08)', fontSize: '0.78rem', lineHeight: 1.5, color: 'var(--adm-text-title)' }}>
                {PARTNER_REMOVAL_WARNING}
              </p>
            )}

            {/* Checkbox para Master e Gerente */}
            {isManagerOrMaster && (
              <label onClick={() => setDeletePermanently(prev => !prev)} style={{
                display: 'flex',
                alignItems: 'center',
                gap: '8px',
                padding: '8px 12px',
                borderRadius: '8px',
                background: deletePermanently ? 'rgba(239, 68, 68, 0.08)' : 'var(--adm-bg-input, #F8FAFC)',
                border: `1px solid ${deletePermanently ? 'rgba(239, 68, 68, 0.3)' : 'var(--adm-border, #CBD5E1)'}`,
                cursor: 'pointer',
                userSelect: 'none',
              }}>
                <Checkbox checked={deletePermanently} />
                <span style={{ fontSize: '0.76rem', fontWeight: 700, color: deletePermanently ? '#EF4444' : 'var(--adm-text-title)' }}>
                  Excluir permanentemente do sistema (apaga todos os dados)
                </span>
              </label>
            )}

            {/* Motivo Obrigatório (Salvo no histórico do lead) */}
            <div>
              <label style={{
                display: 'block',
                fontSize: '0.72rem',
                fontWeight: 700,
                color: 'var(--adm-text-title)',
                marginBottom: '6px',
                textTransform: 'uppercase',
              }}>
                Motivo da {deletePermanently ? 'Exclusão' : 'Remoção'} *
              </label>

              <Select
                value={removalReasonCategory}
                onChange={(e) => setRemovalReasonCategory(e.target.value)}
                style={{
                  width: '100%',
                  padding: '8px 10px',
                  borderRadius: '8px',
                  border: '1px solid var(--adm-border, #CBD5E1)',
                  background: 'var(--adm-bg-input, #F8FAFC)',
                  color: 'var(--adm-text-title)',
                  fontSize: '0.78rem',
                  fontWeight: 600,
                  outline: 'none',
                  marginBottom: '8px',
                }}
              >
                <option value="spam">Spam / Robô / Mensagens Automáticas</option>
                <option value="telemarketing">Telemarketing / Venda de Terceiros</option>
                <option value="wrong_number">Número Errado / Engano</option>
                <option value="no_interest">Sem Interesse / Desistiu</option>
                <option value="duplicate">Duplicado / Contato em Outro Número</option>
                <option value="other">Outro Motivo</option>
              </Select>

              <textarea
                value={removalReasonNotes}
                onChange={(e) => setRemovalReasonNotes(e.target.value)}
                placeholder="Descreva detalhes ou observações (vai para o histórico do lead)..."
                rows={2}
                style={{
                  width: '100%',
                  padding: '8px 10px',
                  borderRadius: '8px',
                  border: '1px solid var(--adm-border, #CBD5E1)',
                  background: 'var(--adm-bg-input, #F8FAFC)',
                  color: 'var(--adm-text-title)',
                  fontSize: '0.78rem',
                  outline: 'none',
                  resize: 'none',
                  boxSizing: 'border-box',
                }}
              />
            </div>

            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '10px', marginTop: '6px' }}>
              <button
                type="button"
                disabled={isProcessingRemoval}
                onClick={() => setShowDeleteConfirmModal(false)}
                style={{
                  padding: '8px 16px',
                  borderRadius: '8px',
                  border: '1px solid var(--adm-border, #CBD5E1)',
                  background: 'var(--adm-bg-input, #F8FAFC)',
                  color: 'var(--adm-text-title, #334155)',
                  fontSize: '0.78rem',
                  fontWeight: 700,
                  cursor: isProcessingRemoval ? 'wait' : 'pointer',
                }}
              >
                Cancelar
              </button>
              <button
                type="button"
                disabled={isProcessingRemoval}
                onClick={async () => {
                  setIsProcessingRemoval(true);
                  try {
                    const categoryLabels: Record<string, string> = {
                      spam: 'Spam / Robô',
                      telemarketing: 'Telemarketing',
                      wrong_number: 'Número Errado / Engano',
                      no_interest: 'Sem Interesse / Desistiu',
                      duplicate: 'Duplicado',
                      other: 'Outro',
                    };
                    const label = categoryLabels[removalReasonCategory] || removalReasonCategory;
                    const fullReason = removalReasonNotes.trim() ? `${label} - ${removalReasonNotes.trim()}` : label;

                    if (deletePermanently) {
                      await deleteLead(lead.id);
                      setShowDeleteConfirmModal(false);
                      if (onToggleCollapse) onToggleCollapse();
                    } else {
                      await removeLeadFromFunnel(lead.id, fullReason);
                      setShowDeleteConfirmModal(false);
                    }
                  } finally {
                    setIsProcessingRemoval(false);
                  }
                }}
                style={{
                  padding: '8px 18px',
                  borderRadius: '8px',
                  background: deletePermanently ? '#EF4444' : '#F59E0B',
                  border: 'none',
                  color: '#FFFFFF',
                  fontSize: '0.78rem',
                  fontWeight: 800,
                  cursor: isProcessingRemoval ? 'wait' : 'pointer',
                  display: 'flex',
                  alignItems: 'center',
                  gap: '6px',
                }}
              >
                {deletePermanently ? <Trash2 size={14} /> : <UserX size={14} />}
                <span>{deletePermanently ? 'Sim, Excluir Definitivamente' : 'Confirmar Remoção do Funil'}</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal de Fechamento de Venda / Ganho */}
      <CloseDealValueModal
        isOpen={isCloseDealModalOpen}
        onClose={() => setIsCloseDealModalOpen(false)}
        lead={lead}
        onConfirmSale={(leadId, dealValue, packageSold, closerNotes, extraOptions) => {
          closeLeadSaleWithValue(leadId, dealValue, packageSold, undefined, closerNotes, extraOptions);
          setIsCloseDealModalOpen(false);
        }}
      />


      {/* Modal Inteligente de Transferência de Negócio (Restrito a Gerência e Master) */}
      <AdminTransferLeadVenueModal
        isOpen={isTransferVenueModalOpen}
        onClose={() => setIsTransferVenueModalOpen(false)}
        lead={lead}
      />

      {/* Modal de Comprovante Oficial de Agendamento */}
      {activeReceiptModal && (
        <AdminAppointmentReceiptModal
          receipt={activeReceiptModal}
          onClose={() => setActiveReceiptModal(null)}
        />
      )}

      <AdminLinkLeadsModal
        isOpen={Boolean(linkRequest)}
        onClose={() => setLinkRequest(null)}
        baseLead={lead}
        leads={linkRequest?.other ? [lead, linkRequest.other] : null}
        onLinked={() => toast.success('Fichas unificadas.')}
      />

      {/* Modal de Resolução de Lead Duplicado */}
      <AdminDuplicateLeadModal
        isOpen={isDuplicateModalOpen}
        onClose={() => setIsDuplicateModalOpen(false)}
        lead={lead}
      />

      {/* Modal de Transformação em Fornecedor */}
      <AdminConvertToSupplierModal
        isOpen={isConvertToSupplierOpen}
        onClose={() => setIsConvertToSupplierOpen(false)}
        onConfirm={handleConvertToSupplier}
        contactName={lead.name}
        isLoading={isConvertingSupplier}
      />

    </div>
  );
};

const CLEARABLE_TEXT = ['packageSold', 'interestService', 'paymentMethod', 'eventYear', 'desiredPeriod', 'profession', 'neighborhood', 'address', 'email', 'cpf', 'decisionMakers', 'birthday', 'debutanteBirthDate', 'eventDate', 'partyDate', 'subSource', 'temperature'];
const CLEARABLE_NUMBER = ['dealValue', 'estimatedBudget', 'downPayment', 'installments', 'installmentValue', 'estimatedGuests'];

export const AdminLeadInspector = React.memo(AdminLeadInspectorComponent);

