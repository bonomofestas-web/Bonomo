import { isCallsOnlySource } from '../../utils/callSharing';
import { isModuleEnabled } from '../../utils/entitlements';
import { DateField, Select } from '../ui';
import React, { useState, useMemo, useEffect, useRef } from 'react';
import { 
  ArrowLeft, FileText, Plus, ExternalLink, Check, Copy, Trash2, 
  Clock, Sparkles, Send, CheckCircle2, MessageSquare, Shield, Heart,
  FileCheck, Users, ChevronDown, CheckSquare, Edit3, DollarSign, Gem,
  X, ShoppingBag, Crown, PhoneCall, Zap, UserCheck, Tag as TagIcon, Building2
} from 'lucide-react';
import { useAdminState } from '../../context/AdminStateContext';
import { formatPhone } from '../../utils/phoneFormatter';
import { funnelSenders, leadCarriedSourceIds } from '../../utils/senderResolver';
import { collectPhoneHolders, findPhoneConflict, duplicatePhoneMessage } from '../../utils/phoneDuplicates';
import { uazapiService } from '../../services/uazapiService';
import { whatsappMediaService } from '../../services/whatsappMediaService';
import { AdminConfirmModal } from './AdminConfirmModal';
import { ClientEventTypeRow, ContractOriginalTag, ClientCardHistory } from './ClientCardChanges';
import { contractService } from '../../services/contractService';
import { AdminTaskDetailModal } from './AdminTaskDetailModal';
import { AdminTaskCompletionModal } from './AdminTaskCompletionModal';
import { DocumentFileUploadZone } from './DocumentFileUploadZone';
import { ClientVenueEventsCard } from './ClientVenueEventsCard';
import { isTaskOverdue } from '../../utils/taskColors';
import type { Client, ClientStage, ClientDocument, LeadContact, AdminTask, TaskStatus, ClientUpsellSale } from '../../types/admin';
import { toast } from 'sonner';
import { supabase, isSupabaseConfigured } from '../../lib/supabase';
import { isMessagingPaused, MESSAGING_PAUSED_TEXT } from '../../utils/messagingPause';
import { bySegment } from '../../utils/segment';
import { CatalogField, catalogValue } from './catalog/CatalogField';

interface AdminClientInspectorProps {
  clientId: string | null;
  onClose: () => void;
  onOpenDebutanteApp?: (slug: string) => void;
  onOpenCommercialLead?: (leadId: string) => void;
}

const STAGE_CONFIG: Record<ClientStage, { label: string; color: string; bg: string; border: string }> = {
  new_lead: { 
    label: 'Entrada do Cliente', 
    color: '#06B6D4', 
    bg: 'rgba(6, 182, 212, 0.12)', 
    border: '#06B6D4' 
  },
  entry: { 
    label: 'Entrada do Cliente', 
    color: '#06B6D4', 
    bg: 'rgba(6, 182, 212, 0.12)', 
    border: '#06B6D4' 
  },
  onboarding: { 
    label: 'Onboarding & Boas-Vindas', 
    color: 'var(--brand, #3B82F6)', 
    bg: 'rgba(var(--brand-rgb, 59, 130, 246), 0.12)', 
    border: 'var(--brand, #3B82F6)' 
  },
  planning: { 
    label: 'Planejamento & Cronograma', 
    color: '#F59E0B', 
    bg: 'rgba(245, 158, 11, 0.12)', 
    border: '#F59E0B' 
  },
  suppliers: { 
    label: 'Definição de Fornecedores', 
    color: '#8B5CF6', 
    bg: 'rgba(139, 92, 246, 0.12)', 
    border: '#8B5CF6' 
  },
  final_alignment: { 
    label: 'Alinhamento Final (Reta Final)', 
    color: '#6366F1', 
    bg: 'rgba(99, 102, 241, 0.12)', 
    border: '#6366F1' 
  },
  party_day: { 
    label: 'Semana do Evento / Festa', 
    color: '#EAB308', 
    bg: 'rgba(234, 179, 8, 0.12)', 
    border: '#EAB308' 
  },
  completed: { 
    label: 'Festa Realizada (Sucesso)', 
    color: '#10B981', 
    bg: 'rgba(16, 185, 129, 0.12)', 
    border: '#10B981' 
  },
  lost: {
    label: 'Contrato Cancelado',
    color: '#EF4444',
    bg: 'rgba(239, 68, 68, 0.12)',
    border: '#EF4444'
  },
  archived: { 
    label: 'Arquivado', 
    color: '#6B7280', 
    bg: 'rgba(107, 114, 128, 0.12)', 
    border: '#6B7280' 
  }
};

const STAGES_ORDER: ClientStage[] = [
  'onboarding', 
  'planning', 
  'suppliers', 
  'final_alignment', 
  'party_day', 
  'completed'
];

const UPSELL_CATEGORIES: Record<string, { label: string; color: string; bg: string }> = {
  foto_video: { label: 'Foto & Vídeo', color: '#3B82F6', bg: 'rgba(59, 130, 246, 0.12)' },
  atracoes: { label: 'Atrações & Shows', color: '#F59E0B', bg: 'rgba(245, 158, 11, 0.12)' },
  bar_bebidas: { label: 'Bebidas & Bar', color: '#10B981', bg: 'rgba(16, 185, 129, 0.12)' },
  decoracao: { label: 'Decoração & Efeitos', color: '#EC4899', bg: 'rgba(236, 72, 153, 0.12)' },
  estrutura: { label: 'Estrutura & Horas Extras', color: '#8B5CF6', bg: 'rgba(139, 92, 246, 0.12)' },
  alimentacao: { label: 'Gastronomia & Extras', color: '#EAB308', bg: 'rgba(234, 179, 8, 0.12)' },
  outro: { label: 'Outro Serviço', color: '#64748B', bg: 'rgba(100, 116, 139, 0.12)' },
};

export const AdminClientInspector: React.FC<AdminClientInspectorProps> = ({
  clientId,
  onClose,
  onOpenDebutanteApp,
  onOpenCommercialLead,
}) => {
  const { 
    currentUser,
    clients, 
    leads,
    debutantes, 
    venues,
    sources,
    collaborators,
    funnels,
    updateClient,
    updateClientStage, 
    deleteClient,
    addClientNote,
    addClientDocument,
    linkClientDebutante,
    addDebutanteAccount,
    addClientUpsellSale,
    deleteClientUpsellSale,
    tasks,
    updateTask,
    deleteTask,
    completeTaskWithFeedback,
    entitlements,
  } = useAdminState();
  const appEnabled = isModuleEnabled(entitlements, 'aniversariantes');

  const [activeTab, setActiveTab] = useState<'timeline' | 'whatsapp' | 'tasks' | 'documents' | 'commercial'>('whatsapp');
  const [newNote, setNewNote] = useState('');
  const [copiedAppUrl, setCopiedAppUrl] = useState(false);
  const [isDeleting, setIsDeleting] = useState(false);
  const [isStageDropdownOpen, setIsStageDropdownOpen] = useState(false);
  
  // Responsável & Tags State
  const [isSuccessManagerDropdownOpen, setIsSuccessManagerDropdownOpen] = useState(false);
  const [isTagDropdownOpen, setIsTagDropdownOpen] = useState(false);
  const [showCustomTagInput, setShowCustomTagInput] = useState(false);
  const [newTagInput, setNewTagInput] = useState('');

  // Fechar popovers ao clicar fora
  useEffect(() => {
    const handleOutsideClick = (e: MouseEvent) => {
      const target = e.target as HTMLElement;
      if (!target.closest('[data-inspector-dropdown]')) {
        setIsSuccessManagerDropdownOpen(false);
        setIsTagDropdownOpen(false);
        setShowCustomTagInput(false);
      }
    };
    window.addEventListener('mousedown', handleOutsideClick);
    return () => window.removeEventListener('mousedown', handleOutsideClick);
  }, []);

  // Upsell Modal & Form State
  const [isUpsellModalOpen, setIsUpsellModalOpen] = useState(false);
  const [upsellTitle, setUpsellTitle] = useState('');
  const [upsellCategory, setUpsellCategory] = useState<string>('foto_video');
  const [upsellValue, setUpsellValue] = useState<string>('');
  const [upsellItemId, setUpsellItemId] = useState<string | null>(null);
  const [upsellQty, setUpsellQty] = useState(1);
  const [upsellDate, setUpsellDate] = useState<string>(() => new Date().toISOString().split('T')[0]);
  const [upsellTime, setUpsellTime] = useState<string>(() => new Date().toTimeString().slice(0, 5));
  const [upsellPaymentMethod, setUpsellPaymentMethod] = useState<string>('PIX');
  const [upsellPaymentStatus, setUpsellPaymentStatus] = useState<'pago' | 'pendente' | 'parcelado'>('pago');
  const [upsellPaymentType, setUpsellPaymentType] = useState<'a_vista' | 'parcelado' | 'sinal'>('a_vista');
  const [upsellInstallmentsCount, setUpsellInstallmentsCount] = useState<number>(1);
  const [upsellResponsibleId, setUpsellResponsibleId] = useState<string>(() => currentUser?.id || '');
  const [upsellNotes, setUpsellNotes] = useState<string>('');
  // Historico do card (convidados/data/tipo): guarda o valor ao focar para registrar antes -> depois
  const guestFocusValueRef = useRef<number | null>(null);
  const [cardHistoryTick, setCardHistoryTick] = useState(0);
  const [upsellToDelete, setUpsellToDelete] = useState<ClientUpsellSale | null>(null);
  
  // Task detail modal & completion state
  const [isTaskModalOpen, setIsTaskModalOpen] = useState(false);
  const [editingTask, setEditingTask] = useState<AdminTask | null>(null);
  const [taskToDelete, setTaskToDelete] = useState<AdminTask | null>(null);
  const [completingTask, setCompletingTask] = useState<AdminTask | null>(null);
  
  // Document Upload Modal state
  const [isDocModalOpen, setIsDocModalOpen] = useState(false);
  const [docTitle, setDocTitle] = useState('');
  const [docType, setDocType] = useState<ClientDocument['type']>('contract');
  const [docFileUrl, setDocFileUrl] = useState('');
  const [docFileSize, setDocFileSize] = useState('');
  const [docSizeBytes, setDocSizeBytes] = useState<number | undefined>(undefined);
  const [docFileName, setDocFileName] = useState('');
  const [isDocUploading, setIsDocUploading] = useState(false);

  // Subcontact Form state
  const [isAddingSubContact, setIsAddingSubContact] = useState(false);
  const [newContactName, setNewContactName] = useState('');
  const [newContactPhone, setNewContactPhone] = useState('');
  const [newContactRole, setNewContactRole] = useState<'father' | 'mother' | 'guardian' | 'self' | 'other'>('mother');
  const [newContactEmail, setNewContactEmail] = useState('');

  // Optional Fields toggles
  const [showPayerEmail, setShowPayerEmail] = useState(false);
  const [showPayerCpf, setShowPayerCpf] = useState(false);
  const [showPayerAddress, setShowPayerAddress] = useState(false);

  const [whatsappCustomMsg, setWhatsappCustomMsg] = useState('');
  const [selectedClientRecipientPhone, setSelectedClientRecipientPhone] = useState<string>('');

  if (!clientId) return null;

  const client: Client | null = clients.find(c => c.id === clientId) || (() => {
    const l = (leads || []).find(lead => lead.id === clientId);
    if (!l) return null;
    return {
      id: l.id,
      code: l.code || `CLI-${l.id.slice(0, 5).toUpperCase()}`,
      name: l.name,
      payerName: (l as any).payerName || l.name,
      payerPhone: l.phone,
      stage: (l.stage || 'onboarding') as any,
      venueId: l.venueId,
      venueName: l.venueName,
      dealValue: l.dealValue || 0,
      assignedSuccessManagerId: l.sdrId || l.closerId,
      assignedSuccessManagerName: l.assignedTo || l.sdrName || l.closerName,
      activities: [],
      createdAt: l.createdAt || new Date().toISOString(),
      updatedAt: l.updatedAt || new Date().toISOString(),
    } as unknown as Client;
  })();

  // Dinheiro do contrato (sinal + entrada) e o que o financeiro ja recebeu: alimenta "Dinheiro em Caixa"
  const [contractCash, setContractCash] = useState<{ signal: number; entry: number; received: number; pending: number; hasReceivables: boolean } | null>(null);
  useEffect(() => {
    let alive = true;
    setContractCash(null);
    if (!client?.id || !isSupabaseConfigured) return;
    (async () => {
      const { data: ct } = await supabase.from('contracts').select('id, signal_amount, entry_amount').eq('client_id', client.id).maybeSingle();
      if (!ct || !alive) return;
      const { data: recs } = await supabase.from('fin_receivables').select('amount, paid_amount, status').eq('contract_id', ct.id).not('status', 'in', '(cancelado,estornado)');
      const rows = recs || [];
      const received = rows.reduce((a: number, r: any) => a + Math.min(Number(r.paid_amount || 0), Number(r.amount || 0)), 0);
      const pending = rows.filter((r: any) => ['pendente', 'parcial', 'renegociado'].includes(r.status)).reduce((a: number, r: any) => a + (Number(r.amount || 0) - Number(r.paid_amount || 0)), 0);
      if (alive) setContractCash({ signal: Number(ct.signal_amount || 0), entry: Number(ct.entry_amount || 0), received, pending, hasReceivables: rows.length > 0 });
    })();
    return () => { alive = false; };
  }, [client?.id]);

  if (!client) return null;

  const linkedDebutante = client.debutanteId ? debutantes.find(d => d.id === client.debutanteId) : null;

  const clientFunnelStages = useMemo(() => {
    const matchedFunnel = client.funnelId ? funnels.find(f => f.id === client.funnelId) : undefined;
    if (matchedFunnel?.stages && matchedFunnel.stages.length > 0) {
      const isEntryActive = Boolean(matchedFunnel.isEntryStageActive || matchedFunnel.enableInboxStage);
      let list = [...matchedFunnel.stages].sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
      if (!isEntryActive) {
        list = list.filter((st, idx) => {
          if (st.id === 'new_lead' || st.id === 'entry') return false;
          const n = (st.name || '').toLowerCase().trim();
          if (idx === 0 && !st.isWon && !st.isLoss && (n === 'entrada do cliente' || n === 'novo lead' || n === 'entrada')) return false;
          return true;
        });
      }
      if (matchedFunnel.isWonStageEnabled === false) {
        list = list.filter(st => !st.isWon && st.id !== 'completed');
      }
      return list.map(st => ({
        id: st.id as ClientStage,
        label: st.name,
        color: st.color || 'var(--brand, #3B82F6)',
        bg: `${st.color || 'var(--brand, #3B82F6)'}1F`,
        border: `${st.color || 'var(--brand, #3B82F6)'}66`,
      }));
    }
    return STAGES_ORDER.map(stg => ({
      id: stg,
      label: STAGE_CONFIG[stg].label,
      color: STAGE_CONFIG[stg].color,
      bg: STAGE_CONFIG[stg].bg,
      border: STAGE_CONFIG[stg].border,
    }));
  }, [client.funnelId, funnels]);

  const stageInfo = clientFunnelStages.find(s => s.id === client.stage) || STAGE_CONFIG[client.stage as ClientStage] || clientFunnelStages[0] || STAGE_CONFIG.onboarding;

  // Lista de destinatários com prioridade para o Decisor
  const clientRecipients = useMemo(() => {
    if (!client) return [];
    const list: Array<{ phone: string; label: string; role: string; isDecisor: boolean }> = [];
    const seen = new Set<string>();
    const clientAny = client as any;

    if (client.payerPhone && !seen.has(client.payerPhone.trim())) {
      seen.add(client.payerPhone.trim());
      list.push({
        phone: client.payerPhone.trim(),
        label: `${client.payerName || 'Contratante'} (Decisor)`,
        role: 'Decisor',
        isDecisor: true,
      });
    }

    if (clientAny.phone && !seen.has(clientAny.phone.trim())) {
      seen.add(clientAny.phone.trim());
      list.push({
        phone: clientAny.phone.trim(),
        label: `${client.birthdayPersonName || client.name || 'Aniversariante'}`,
        role: 'Aniversariante',
        isDecisor: false,
      });
    }

    if (client.contacts && client.contacts.length > 0) {
      client.contacts.forEach(c => {
        if (c.phone && !seen.has(c.phone.trim())) {
          seen.add(c.phone.trim());
          list.push({
            phone: c.phone.trim(),
            label: `${c.name} (${c.role || 'Contato'})`,
            role: c.role || 'Contato',
            isDecisor: Boolean(c.isPrimaryDecisionMaker),
          });
        }
      });
    }

    list.sort((a, b) => (b.isDecisor ? 1 : 0) - (a.isDecisor ? 1 : 0));
    return list;
  }, [client]);

  useEffect(() => {
    if (clientRecipients.length > 0) {
      setSelectedClientRecipientPhone(clientRecipients[0].phone);
    } else if (client?.payerPhone) {
      setSelectedClientRecipientPhone(client.payerPhone);
    }
  }, [client?.id, clientRecipients]);

  // ── Pós-Venda Funil, Tags & Gestor de Sucesso ──
  const clientFunnel = useMemo(() => {
    if (!client) return null;
    return (funnels || []).find(f => f.id === client.funnelId) || (funnels || []).find(f => f.isPostSale) || null;
  }, [funnels, client?.funnelId]);

  const availableTags = useMemo(() => {
    const defaultTags = ['VIP', 'Urgente', 'Atenção', 'Contrato Assinado', 'Degustação Pendente', 'Cronograma OK', 'Fornecedores OK'];
    const funnelTags = clientFunnel?.predefinedTags || [];
    const combined = Array.from(new Set([...funnelTags, ...defaultTags]));
    const currentTags = (client?.tags || []).map(t => t.trim().toLowerCase());
    return combined.filter(t => !currentTags.includes(t.trim().toLowerCase()) && t.toLowerCase() !== 'new_lead' && t.toLowerCase() !== 'new-lead');
  }, [clientFunnel, client?.tags]);

  const handleAddTag = (tagToAdd?: string) => {
    const val = (tagToAdd || newTagInput).trim();
    if (!val || !client) return;
    if (val.toLowerCase() === 'new_lead' || val.toLowerCase() === 'new-lead') {
      setNewTagInput('');
      setIsTagDropdownOpen(false);
      setShowCustomTagInput(false);
      return;
    }
    const currentTags = client.tags || [];
    if (!currentTags.some(t => t.toLowerCase() === val.toLowerCase())) {
      updateClient(client.id, { tags: [...currentTags, val] });
    }
    setNewTagInput('');
    setIsTagDropdownOpen(false);
    setShowCustomTagInput(false);
  };

  const handleRemoveTag = (tagToRemove: string) => {
    if (!client) return;
    updateClient(client.id, { tags: (client.tags || []).filter(t => t !== tagToRemove) });
  };

  const assignedSuccessCollab = useMemo(() => {
    if (!client) return null;
    const targetId = client.assignedSuccessManagerId || client.assignedToId;
    if (targetId) {
      return (collaborators || []).find(c => c.id === targetId) || null;
    }
    if (client.assignedSuccessManagerName) {
      return (collaborators || []).find(c => c.name.toLowerCase() === client.assignedSuccessManagerName?.toLowerCase()) || null;
    }
    return null;
  }, [client?.assignedSuccessManagerId, client?.assignedToId, client?.assignedSuccessManagerName, collaborators]);

  const postSaleCollaborators = useMemo(() => {
    return (collaborators || []).filter(c => c.active);
  }, [collaborators]);

  const handleAssignSuccessManager = (collabId?: string) => {
    if (!client) return;
    if (!collabId) {
      updateClient(client.id, {
        assignedSuccessManagerId: undefined,
        assignedSuccessManagerName: undefined,
        assignedTo: undefined,
        assignedToId: undefined,
      } as any);
    } else {
      const selected = collaborators.find(c => c.id === collabId);
      if (selected) {
        updateClient(client.id, {
          assignedSuccessManagerId: selected.id,
          assignedSuccessManagerName: selected.name,
          assignedTo: selected.name,
          assignedToId: selected.id,
        } as any);
      }
    }
    setIsSuccessManagerDropdownOpen(false);
  };

  // WhatsApp Sender Selection para Pós-Venda
  // Regra: so instancias que atendem o FUNIL atual do cliente e estao habilitadas para envio nele (cliente sem funil: por casa)
  const connectedSenderSources = useMemo(() => {
    const base = (sources || []).filter(s => s.type === 'whatsapp_api' && !isCallsOnlySource(s) && s.status === 'active' && ((s.configuration as any)?.connectedPhone || s.whatsappInstanceId));
    const funnelId = (client as any)?.funnelId as string | undefined;
    return funnelId ? funnelSenders(base, funnels.find(f => f.id === funnelId) || { id: funnelId }, () => true, leadCarriedSourceIds(client as any, (client as any)?.activities)) : base;
  }, [sources, funnels, (client as any)?.funnelId]);

  const [selectedSenderSourceId, setSelectedSenderSourceId] = useState<string>('');

  useEffect(() => {
    if (connectedSenderSources.length > 0) {
      const matchVenue = connectedSenderSources.find(s => s.venueId === client?.venueId);
      setSelectedSenderSourceId(matchVenue ? matchVenue.id : connectedSenderSources[0].id);
    } else {
      setSelectedSenderSourceId('');
    }
  }, [connectedSenderSources, client?.venueId]);

  const activeSenderSource = useMemo(() => {
    return connectedSenderSources.find(s => s.id === selectedSenderSourceId) || connectedSenderSources[0] || null;
  }, [connectedSenderSources, selectedSenderSourceId]);

  const clientTasks = useMemo(() => {
    if (!client) return [];
    return tasks.filter(t => 
      (client.id && t.debutanteId === client.id) ||
      Boolean(client.debutanteId && t.debutanteId === client.debutanteId) ||
      Boolean(client.id && t.customProperties?.clientId === client.id) ||
      Boolean(client.debutanteId && t.customProperties?.debutanteId === client.debutanteId) ||
      Boolean(client.commercialLeadId && (t.leadId === client.commercialLeadId || t.customProperties?.leadId === client.commercialLeadId))
    );
  }, [tasks, client.id, client.debutanteId, client.commercialLeadId]);

  const handleTaskStageChange = (task: AdminTask, newStatus: TaskStatus) => {
    if (newStatus === 'completed') {
      setCompletingTask(task);
    } else {
      updateTask(task.id, {
        status: newStatus,
        customStatusId: newStatus === 'in_progress' ? 'st_in_progress' : 'st_todo',
        completedAt: undefined,
      });
    }
  };

  const handleCopyAppUrl = () => {
    const slug = client.debutanteSlug || linkedDebutante?.slug;
    if (!slug) return;
    const url = `${window.location.origin}/app/${slug}`;
    navigator.clipboard.writeText(url);
    setCopiedAppUrl(true);
    setTimeout(() => setCopiedAppUrl(false), 2000);
  };

  const handleAddNote = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newNote.trim()) return;
    addClientNote(client.id, newNote.trim());
    setNewNote('');
  };

  const handleAddDocument = (e: React.FormEvent) => {
    e.preventDefault();
    if (isDocUploading) return;
    if (!docTitle.trim() || !docFileUrl.trim() || docFileUrl === '#') {
      toast.warning('Selecione e faça o upload de um arquivo antes de salvar.');
      return;
    }
    addClientDocument(client.id, {
      title: docTitle.trim(),
      name: docFileName || docTitle.trim(),
      type: docType,
      fileUrl: docFileUrl.trim(),
      url: docFileUrl.trim(),
      fileSize: docFileSize || 'Arquivo Anexado',
      sizeBytes: docSizeBytes,
    });
    setDocTitle('');
    setDocFileUrl('');
    setDocFileSize('');
    setDocSizeBytes(undefined);
    setDocFileName('');
    setIsDocModalOpen(false);
  };

  const handleCreateAndLinkDebutante = () => {
    const deb = addDebutanteAccount({
      name: client.birthdayPersonName || client.name,
      venueId: client.venueId || venues[0]?.id || '',
      partyDate: client.eventDate,
      phone: client.payerPhone,
      email: client.payerEmail,
    });
    linkClientDebutante(client.id, deb.id);
  };

  const handleUnlinkDebutante = () => {
    linkClientDebutante(client.id, null);
  };

  // Numero repetido DENTRO do proprio cliente/contrato (contratante, homenageada, outros contatos): bloqueia
  const newContactPhoneConflict = findPhoneConflict(newContactPhone, collectPhoneHolders(client));

  const handleAddSubContact = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newContactName.trim() || !newContactPhone.trim()) return;
    if (newContactPhoneConflict) {
      toast.error(duplicatePhoneMessage(newContactPhoneConflict, 'cliente'));
      return;
    }

    const newContact: LeadContact = {
      id: `cnt_${Date.now()}`,
      name: newContactName.trim(),
      phone: newContactPhone.trim(),
      role: newContactRole,
      email: newContactEmail.trim() || undefined,
      isPrimaryDecisionMaker: false,
    };

    const updatedContacts = [...(client.contacts || []), newContact];
    updateClient(client.id, { contacts: updatedContacts });

    setNewContactName('');
    setNewContactPhone('');
    setNewContactEmail('');
    setIsAddingSubContact(false);
  };

  const handleRemoveSubContact = (contactId: string) => {
    const updated = (client.contacts || []).filter(c => c.id !== contactId);
    updateClient(client.id, { contacts: updated });
  };

  const handleCreateUpsellSale = (e: React.FormEvent) => {
    e.preventDefault();
    if (!upsellTitle.trim() || !upsellValue) return;

    const numericVal = parseFloat(upsellValue.replace(/[^0-9.,]/g, '').replace(',', '.'));
    if (isNaN(numericVal) || numericVal <= 0) {
      toast.error('Por favor, insira um valor numérico válido.');
      return;
    }

    const selectedCollab = collaborators.find(c => c.id === upsellResponsibleId) || currentUser;
    const finalDate = upsellDate || new Date().toISOString().split('T')[0];
    const finalTime = upsellTime || new Date().toTimeString().slice(0, 5);

    addClientUpsellSale(client.id, {
      title: upsellTitle.trim(),
      category: upsellCategory,
      value: numericVal,
      productItemId: upsellItemId,
      quantity: upsellItemId ? upsellQty : undefined,
      venueId: client.venueId,
      saleDate: finalDate,
      saleTime: finalTime,
      soldAt: `${finalDate}T${finalTime}:00`,
      paymentMethod: upsellPaymentMethod,
      paymentStatus: upsellPaymentStatus,
      paymentType: upsellPaymentType,
      installmentsCount: upsellPaymentType === 'parcelado' ? (Number(upsellInstallmentsCount) || 1) : undefined,
      responsibleId: selectedCollab?.id || undefined,
      responsibleName: selectedCollab?.name || 'Equipe Pós-Venda',
      notes: upsellNotes.trim() || undefined,
    });

    setIsUpsellModalOpen(false);
    setUpsellTitle('');
    setUpsellValue('');
    setUpsellItemId(null);
    setUpsellQty(1);
    setUpsellNotes('');
    setUpsellTime(new Date().toTimeString().slice(0, 5));
    setUpsellCategory('foto_video');
  };

  const handleDirectWhatsApp = (phone?: string, customText?: string) => {
    const target = (phone || selectedClientRecipientPhone || client?.payerPhone || '').replace(/\D/g, '');
    if (!target) {
      toast.error('Nenhum número de WhatsApp válido encontrado para este contato.');
      return;
    }
    const textParam = customText ? `?text=${encodeURIComponent(customText)}` : '';
    window.open(`https://wa.me/55${target}${textParam}`, '_blank');
  };

  const handleSendClientUazapiMessage = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (!whatsappCustomMsg.trim() || !client) return;
    if (isMessagingPaused()) { toast.error(MESSAGING_PAUSED_TEXT); return; } // pausa geral: nao grava nota nem envia

    const textToSend = whatsappCustomMsg.trim();
    const targetPhone = selectedClientRecipientPhone || client.payerPhone || (client as any).phone;
    setWhatsappCustomMsg('');

    if (targetPhone) {
      // Registra no histórico do cliente
      addClientNote(client.id, `[WhatsApp Enviado para ${formatPhone(targetPhone)}]: ${textToSend}`);

      // Disparo real via UAZAPI
      if (activeSenderSource?.whatsappInstanceId) {
        try {
          await uazapiService.sendText(activeSenderSource.whatsappInstanceId, {
            number: targetPhone,
            text: textToSend,
          });

          // Sincroniza foto de perfil se o cliente ainda não tiver
          if (!(client as any).avatarUrl) {
            uazapiService.fetchProfilePicture(activeSenderSource.whatsappInstanceId, targetPhone)
              .then(async (rawAvatar) => {
                if (rawAvatar) {
                  const permanentR2Avatar = await whatsappMediaService.syncWhatsAppAvatarToR2(targetPhone, rawAvatar);
                  updateClient(client.id, {
                    avatarUrl: permanentR2Avatar,
                  } as any);
                }
              })
              .catch(() => {});
          }
        } catch (err) {
          console.warn('Disparo UAZAPI Pós-venda:', err);
        }
      }
    }
  };

  // ── Styles ─────────────────────────────────────────────────────────────────
  const sectionTitleStyle: React.CSSProperties = {
    display: 'flex',
    alignItems: 'center',
    gap: '6px',
    padding: '4px 2px 2px',
    fontSize: '0.72rem',
    fontWeight: 800,
    color: 'var(--adm-text-muted)',
    textTransform: 'uppercase',
    letterSpacing: '0.5px',
    fontFamily: "'Plus Jakarta Sans', sans-serif",
  };

  const cardStyle: React.CSSProperties = {
    background: 'var(--adm-bg-card)',
    border: '1px solid var(--adm-border)',
    borderRadius: '12px',
    padding: '12px 14px',
    margin: 0,
    width: '100%',
    boxSizing: 'border-box',
    display: 'flex',
    flexDirection: 'column',
    gap: '8px',
    fontFamily: "'Plus Jakarta Sans', sans-serif",
    boxShadow: '0 1px 3px rgba(0,0,0,0.02)',
  };

  const cardRowStyle: React.CSSProperties = {
    display: 'flex',
    alignItems: 'center',
    fontSize: '0.78rem',
    minHeight: '28px',
    gap: '8px',
    paddingTop: '2px',
    paddingBottom: '2px',
  };

  const cardLabelStyle: React.CSSProperties = {
    width: '110px',
    flexShrink: 0,
    color: 'var(--adm-text-muted)',
    fontSize: '0.76rem',
    fontWeight: 600,
  };

  const cardValueStyle: React.CSSProperties = {
    flex: 1,
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'flex-start',
    minWidth: 0,
  };

  const seamlessInputStyle: React.CSSProperties = {
    width: '100%',
    textAlign: 'left',
    background: 'transparent',
    border: 'none',
    borderBottom: '1px dashed transparent',
    borderRadius: '0',
    padding: '3px 4px',
    color: 'var(--adm-text-title)',
    fontSize: '0.82rem',
    fontWeight: 600,
    outline: 'none',
    boxSizing: 'border-box',
    fontFamily: "'Plus Jakarta Sans', sans-serif",
    transition: 'border-color 0.15s ease, background 0.15s ease',
  };

  const cardSelectStyle: React.CSSProperties = {
    background: 'var(--adm-bg-input)',
    border: '1px solid var(--adm-border)',
    borderRadius: '6px',
    padding: '4px 8px',
    color: 'var(--adm-text-title)',
    fontSize: '0.78rem',
    fontWeight: 600,
    outline: 'none',
    boxSizing: 'border-box',
    cursor: 'pointer',
    fontFamily: "'Plus Jakarta Sans', sans-serif",
    width: '100%',
  };

  return (
    <div style={{
      width: '100%',
      height: '100%',
      display: 'flex',
      flexDirection: 'column',
      background: 'var(--adm-bg-app)',
      fontFamily: "'Plus Jakarta Sans', sans-serif",
      overflow: 'hidden',
      color: 'var(--adm-text-body)',
    }}>
      {/* ── Top Header Bar (Full Content Area Header) ── */}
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
        {/* Left: Voltar + Código + Nome da Aniversariante */}
        <div style={{ display: 'flex', alignItems: 'center', gap: '14px', minWidth: 0 }}>
          <button
            type="button"
            onClick={onClose}
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: '6px',
              padding: '6px 12px',
              borderRadius: '8px',
              border: '1px solid var(--adm-border)',
              background: 'var(--adm-bg-input)',
              color: 'var(--adm-text-title)',
              fontSize: '0.78rem',
              fontWeight: 700,
              cursor: 'pointer',
            }}
          >
            <ArrowLeft size={14} />
            <span>Voltar ao Kanban</span>
          </button>

          <div style={{ display: 'flex', alignItems: 'center', gap: '8px', minWidth: 0 }}>
            <span style={{
              padding: '3px 8px',
              borderRadius: '6px',
              fontSize: '11px',
              fontWeight: 800,
              letterSpacing: '0.04em',
              backgroundColor: 'rgba(212, 175, 55, 0.15)',
              color: 'var(--adm-accent, #B8860B)',
              border: '1px solid rgba(212, 175, 55, 0.3)',
              flexShrink: 0,
            }}>
              {client.code}
            </span>

            <h1 style={{
              margin: 0,
              fontSize: '1.1rem',
              fontWeight: 800,
              color: 'var(--adm-text-title)',
              letterSpacing: '-0.2px',
              whiteSpace: 'nowrap',
              overflow: 'hidden',
              textOverflow: 'ellipsis',
            }}>
              {client.birthdayPersonName || client.name}
            </h1>

            {client.birthdayPersonAge && (
              <span style={{ fontSize: '12px', color: 'var(--adm-text-muted)', fontWeight: 600, flexShrink: 0 }}>
                ({client.birthdayPersonAge} Anos)
              </span>
            )}
          </div>
        </div>

        {/* Right: Stage Selector + Delete + Debutante Link */}
        <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexShrink: 0 }}>
          {/* Stage Dropdown Selector */}
          <div style={{ position: 'relative' }}>
            <button
              type="button"
              onClick={() => setIsStageDropdownOpen(!isStageDropdownOpen)}
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: '8px',
                padding: '6px 12px',
                borderRadius: '8px',
                border: `1px solid ${stageInfo.border}`,
                backgroundColor: stageInfo.bg,
                color: stageInfo.color,
                fontSize: '0.78rem',
                fontWeight: 800,
                cursor: 'pointer',
              }}
            >
              <span>Etapa: {stageInfo.label}</span>
              <ChevronDown size={14} />
            </button>

            {isStageDropdownOpen && (
              <div style={{
                position: 'absolute',
                top: '100%',
                right: 0,
                marginTop: '6px',
                background: 'var(--adm-bg-card)',
                border: '1px solid var(--adm-border)',
                borderRadius: '10px',
                padding: '4px',
                boxShadow: '0 10px 30px rgba(0,0,0,0.4)',
                zIndex: 100,
                minWidth: '220px',
              }}>
                {clientFunnelStages.map(cfg => {
                  const isSelected = client.stage === cfg.id;
                  return (
                    <div
                      key={cfg.id}
                      onClick={() => {
                        updateClientStage(client.id, cfg.id);
                        setIsStageDropdownOpen(false);
                      }}
                      style={{
                        padding: '8px 12px',
                        borderRadius: '6px',
                        cursor: 'pointer',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        fontSize: '0.76rem',
                        fontWeight: isSelected ? 800 : 500,
                        color: isSelected ? cfg.color : 'var(--adm-text-title)',
                        backgroundColor: isSelected ? cfg.bg : 'transparent',
                      }}
                      onMouseEnter={(e) => e.currentTarget.style.backgroundColor = isSelected ? cfg.bg : 'var(--adm-bg-hover)'}
                      onMouseLeave={(e) => e.currentTarget.style.backgroundColor = isSelected ? cfg.bg : 'transparent'}
                    >
                      <span>{cfg.label}</span>
                      {isSelected && <Check size={14} />}
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* Delete Client */}
          <button
            type="button"
            onClick={() => setIsDeleting(true)}
            title="Excluir Cliente"
            style={{
              background: 'transparent',
              border: 'none',
              color: '#EF4444',
              cursor: 'pointer',
              padding: '6px',
              borderRadius: '6px',
              display: 'flex',
              alignItems: 'center',
            }}
          >
            <Trash2 size={16} />
          </button>
        </div>
      </div>

      {/* ── Main Workspace Body (Split 2 Columns) ── */}
      <div style={{ display: 'flex', flex: 1, overflow: 'hidden' }}>
        
        {/* ── LEFT COLUMN: Ficha Cadastral (Scrollable, ~420px) ── */}
        <div style={{
          width: '420px',
          borderRight: '1px solid var(--adm-border)',
          background: 'var(--adm-bg-card)',
          overflowY: 'auto',
          padding: '16px 18px',
          display: 'flex',
          flexDirection: 'column',
          gap: '14px',
          flexShrink: 0,
        }}>
          {/* ── BARRA DE TAGS & UNIDADE FÍSICA ── */}
          <div style={{
            display: 'flex',
            flexWrap: 'wrap',
            alignItems: 'center',
            gap: '6px',
            paddingBottom: '8px',
            borderBottom: '1px solid var(--adm-border)',
          }}>
            {/* Negócio Física Fixa */}
            <span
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
              }}
              title="Casa de festas / Negócio física"
            >
              <Building2 size={11} color="var(--brand, #14A9D7)" />
              <span>{client.venueName || 'Negócio'}</span>
            </span>

            {/* Tags Ativas */}
            {(client.tags || [])
              .filter(t => t.toLowerCase() !== 'new_lead' && t.toLowerCase() !== 'new-lead')
              .map(tag => (
                <span
                  key={tag}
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
                  <TagIcon size={10} color="var(--brand, #14A9D7)" />
                  <span>{tag}</span>
                  <button
                    type="button"
                    onClick={() => handleRemoveTag(tag)}
                    style={{ background: 'transparent', border: 'none', color: 'var(--brand, #14A9D7)', cursor: 'pointer', padding: 0, display: 'flex' }}
                    title={`Remover tag ${tag}`}
                  >
                    <X size={11} />
                  </button>
                </span>
              ))}

            {/* Botão + Tag com Popover Dropdown */}
            <div data-inspector-dropdown style={{ position: 'relative', display: 'inline-flex', flexShrink: 0 }}>
              <button
                type="button"
                onClick={() => {
                  setIsTagDropdownOpen(prev => !prev);
                  setShowCustomTagInput(false);
                }}
                style={{
                  fontSize: '0.68rem',
                  fontWeight: 700,
                  background: isTagDropdownOpen ? 'rgba(var(--brand-rgb, 20, 169, 215), 0.25)' : 'var(--adm-bg-input)',
                  color: isTagDropdownOpen ? 'var(--brand, #14A9D7)' : 'var(--adm-text-muted)',
                  border: `1px dashed ${isTagDropdownOpen ? 'var(--brand, #14A9D7)' : 'var(--adm-border)'}`,
                  padding: '3px 8px',
                  borderRadius: '6px',
                  cursor: 'pointer',
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '4px',
                  transition: 'background-color 0.15s ease, border-color 0.15s ease, color 0.15s ease, box-shadow 0.15s ease, opacity 0.15s ease, transform 0.15s ease',
                }}
              >
                <Plus size={11} />
                <span>Tag</span>
              </button>

              {isTagDropdownOpen && (
                <div style={{
                  position: 'absolute',
                  top: '100%',
                  left: 0,
                  marginTop: '6px',
                  background: 'var(--adm-bg-card)',
                  border: '1px solid var(--adm-border)',
                  borderRadius: '10px',
                  padding: '6px',
                  boxShadow: '0 10px 30px rgba(0,0,0,0.3)',
                  zIndex: 100,
                  minWidth: '200px',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '3px',
                }}>
                  {availableTags.map(tag => (
                    <div
                      key={tag}
                      onClick={() => handleAddTag(tag)}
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
                      <Plus size={12} color="var(--adm-text-muted)" />
                    </div>
                  ))}

                  {/* Opção Personalizada */}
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
                        onClick={() => handleAddTag()}
                        style={{
                          padding: '4px 8px',
                          borderRadius: '6px',
                          background: 'var(--adm-accent)',
                          border: 'none',
                          color: 'var(--brand-on, #fff)',
                          fontSize: '0.72rem',
                          fontWeight: 700,
                          cursor: 'pointer',
                        }}
                      >
                        <Check size={12} />
                      </button>
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>

          {/* Seção: Gestão de Sucesso & Responsável */}
          <div style={sectionTitleStyle}>
            <UserCheck size={13} color="var(--adm-accent)" />
            <span>Gestão de Sucesso & Responsável</span>
          </div>

          <div style={cardStyle}>
            <div data-inspector-dropdown style={{ ...cardRowStyle, position: 'relative' }}>
              <span style={cardLabelStyle}>Gestor de Sucesso</span>
              <div style={cardValueStyle}>
                <div
                  onClick={() => setIsSuccessManagerDropdownOpen(prev => !prev)}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    width: '100%',
                    cursor: 'pointer',
                    padding: '3px 6px',
                    borderRadius: '6px',
                    background: isSuccessManagerDropdownOpen ? 'var(--adm-bg-hover)' : 'transparent',
                    transition: 'background 0.15s ease',
                  }}
                  onMouseEnter={(e) => { e.currentTarget.style.background = 'var(--adm-bg-hover)'; }}
                  onMouseLeave={(e) => { e.currentTarget.style.background = isSuccessManagerDropdownOpen ? 'var(--adm-bg-hover)' : 'transparent'; }}
                >
                  {assignedSuccessCollab ? (
                    <div style={{ display: 'flex', alignItems: 'center', gap: '8px', minWidth: 0, flex: 1 }}>
                      <div style={{
                        width: '22px',
                        height: '22px',
                        borderRadius: '50%',
                        background: 'rgba(var(--brand-rgb, 20, 169, 215), 0.15)',
                        border: '1px solid rgba(var(--brand-rgb, 20, 169, 215), 0.35)',
                        color: 'var(--adm-accent)',
                        fontSize: '0.66rem',
                        fontWeight: 800,
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        flexShrink: 0,
                        overflow: 'hidden',
                      }}>
                        {assignedSuccessCollab.avatarUrl ? (
                          <img src={assignedSuccessCollab.avatarUrl} alt="" style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
                        ) : (
                          assignedSuccessCollab.name.charAt(0).toUpperCase()
                        )}
                      </div>
                      <span style={{ fontSize: '0.80rem', fontWeight: 700, color: 'var(--adm-text-title)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                        {assignedSuccessCollab.name}
                      </span>
                    </div>
                  ) : (
                    <span style={{ fontSize: '0.78rem', color: 'var(--adm-text-muted)', fontStyle: 'italic' }}>
                      Atribuir Gestor de Sucesso...
                    </span>
                  )}

                  <div style={{ display: 'flex', alignItems: 'center', gap: '4px', flexShrink: 0 }}>
                    {assignedSuccessCollab && (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          handleAssignSuccessManager(undefined);
                        }}
                        title="Desatribuir Gestor"
                        style={{
                          background: 'transparent',
                          border: 'none',
                          color: 'var(--adm-text-muted)',
                          cursor: 'pointer',
                          padding: '2px',
                          display: 'flex',
                          alignItems: 'center',
                          opacity: 0.7,
                          transition: 'opacity 0.15s ease',
                        }}
                        onMouseEnter={(e) => e.currentTarget.style.opacity = '1'}
                        onMouseLeave={(e) => e.currentTarget.style.opacity = '0.7'}
                      >
                        <X size={12} />
                      </button>
                    )}
                    <ChevronDown size={13} color="var(--adm-text-muted)" />
                  </div>
                </div>

                {/* Dropdown Popover de Gestor de Sucesso */}
                {isSuccessManagerDropdownOpen && (
                  <div style={{
                    position: 'absolute',
                    top: '100%',
                    left: 0,
                    right: 0,
                    marginTop: '4px',
                    background: 'var(--adm-bg-card)',
                    border: '1px solid var(--adm-border)',
                    borderRadius: '8px',
                    boxShadow: '0 8px 24px rgba(0,0,0,0.3)',
                    zIndex: 90,
                    maxHeight: '220px',
                    overflowY: 'auto',
                  }}>
                    <div
                      onClick={() => handleAssignSuccessManager(undefined)}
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
                      <span>Nenhum (Desatribuir)</span>
                    </div>

                    {postSaleCollaborators.map(collab => {
                      const isSelected = collab.id === assignedSuccessCollab?.id;
                      return (
                        <div
                          key={collab.id}
                          onClick={() => handleAssignSuccessManager(collab.id)}
                          style={{
                            padding: '7px 10px',
                            cursor: 'pointer',
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'space-between',
                            background: isSelected ? 'var(--adm-bg-hover)' : 'transparent',
                            color: isSelected ? 'var(--adm-accent)' : 'var(--adm-text-title)',
                            fontSize: '0.76rem',
                            fontWeight: isSelected ? 800 : 500,
                            transition: 'background 0.12s ease',
                          }}
                          onMouseEnter={(e) => { if (!isSelected) e.currentTarget.style.background = 'var(--adm-bg-hover)'; }}
                          onMouseLeave={(e) => { if (!isSelected) e.currentTarget.style.background = 'transparent'; }}
                        >
                          <div style={{ display: 'flex', alignItems: 'center', gap: '8px', minWidth: 0 }}>
                            <div style={{
                              width: '20px',
                              height: '20px',
                              borderRadius: '50%',
                              background: 'rgba(var(--brand-rgb, 20, 169, 215), 0.15)',
                              fontSize: '0.62rem',
                              fontWeight: 800,
                              display: 'flex',
                              alignItems: 'center',
                              justifyContent: 'center',
                              color: 'var(--adm-accent)',
                              flexShrink: 0,
                              overflow: 'hidden',
                            }}>
                              {collab.avatarUrl ? (
                                <img src={collab.avatarUrl} alt="" style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
                              ) : (
                                collab.name.charAt(0).toUpperCase()
                              )}
                            </div>
                            <span style={{ whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                              {collab.name}
                            </span>
                          </div>
                          {isSelected && <Check size={14} color="var(--adm-accent)" />}
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>
          </div>

          {/* Seção 1: Aniversariante & Evento */}
          <div style={sectionTitleStyle}>
            <Heart size={13} color="var(--adm-accent)" />
            <span>Aniversariante & Evento</span>
          </div>

          <div style={cardStyle}>
            <div style={cardRowStyle}>
              <span style={cardLabelStyle}>Aniversariante</span>
              <div style={cardValueStyle}>
                <input
                  type="text"
                  value={client.birthdayPersonName || client.name}
                  onChange={(e) => updateClient(client.id, { birthdayPersonName: e.target.value, name: e.target.value })}
                  style={seamlessInputStyle}
                  onFocus={(e) => { e.currentTarget.style.borderBottomColor = 'var(--adm-accent)'; e.currentTarget.style.background = 'var(--adm-bg-input)'; }}
                  onBlur={(e) => { e.currentTarget.style.borderBottomColor = 'transparent'; e.currentTarget.style.background = 'transparent'; }}
                />
              </div>
            </div>

            <div style={cardRowStyle}>
              <span style={cardLabelStyle}>Idade que fará</span>
              <div style={cardValueStyle}>
                <input
                  type="number"
                  value={client.birthdayPersonAge || 15}
                  onChange={(e) => updateClient(client.id, { birthdayPersonAge: Number(e.target.value) || 15 })}
                  style={{ ...seamlessInputStyle, width: '70px' }}
                  onFocus={(e) => { e.currentTarget.style.borderBottomColor = 'var(--adm-accent)'; }}
                  onBlur={(e) => { e.currentTarget.style.borderBottomColor = 'transparent'; }}
                />
                <span style={{ fontSize: '11px', color: 'var(--adm-text-muted)' }}>Anos</span>
              </div>
            </div>

            <div style={cardRowStyle}>
              <span style={cardLabelStyle}>Data Nascimento</span>
              <div style={cardValueStyle}>
                <DateField
                  value={client.birthdayPersonBirthdate || ''}
                  onChange={(e) => updateClient(client.id, { birthdayPersonBirthdate: e.target.value })}
                  style={seamlessInputStyle}
                  onFocus={(e) => { e.currentTarget.style.borderBottomColor = 'var(--adm-accent)'; }}
                  onBlur={(e) => { e.currentTarget.style.borderBottomColor = 'transparent'; }}
                />
              </div>
            </div>

            <div style={cardRowStyle}>
              <span style={cardLabelStyle}>Data da Festa</span>
              <div style={cardValueStyle}>
                <DateField
                  value={client.eventDate || ''}
                  onChange={(e) => {
                    const prev = client.eventDate || '';
                    updateClient(client.id, { eventDate: e.target.value });
                    void contractService.logCardChange({
                      clientId: client.id, masterId: (client as any).masterId || (currentUser as any)?.masterId || currentUser?.id || '',
                      field: 'event_date', oldValue: prev, newValue: e.target.value || '',
                      author: { id: currentUser?.id, name: currentUser?.name || 'Equipe', role: currentUser?.role },
                    }).then(() => setCardHistoryTick(t => t + 1));
                  }}
                  style={{ ...seamlessInputStyle, fontWeight: 700, color: '#F59E0B' }}
                  onFocus={(e) => { e.currentTarget.style.borderBottomColor = 'var(--adm-accent)'; }}
                  onBlur={(e) => { e.currentTarget.style.borderBottomColor = 'transparent'; }}
                />
                <ContractOriginalTag clientId={client.id} masterId={(client as any).masterId || (currentUser as any)?.masterId || currentUser?.id || ''} field="eventDate" current={client.eventDate} refreshKey={cardHistoryTick} />
              </div>
            </div>

            <div style={cardRowStyle}>
              <span style={cardLabelStyle}>Horário</span>
              <div style={cardValueStyle}>
                <input
                  type="text"
                  value={client.eventTime || ''}
                  onChange={(e) => updateClient(client.id, { eventTime: e.target.value })}
                  placeholder="Vazio = dia inteiro"
                  style={seamlessInputStyle}
                  onFocus={(e) => { e.currentTarget.style.borderBottomColor = 'var(--adm-accent)'; }}
                  onBlur={(e) => { e.currentTarget.style.borderBottomColor = 'transparent'; }}
                />
              </div>
            </div>

            <ClientEventTypeRow
              client={client}
              masterId={(client as any).masterId || (currentUser as any)?.masterId || currentUser?.id || ''}
              user={currentUser}
              rowStyle={cardRowStyle}
              labelStyle={cardLabelStyle}
              valueStyle={cardValueStyle}
              selectStyle={cardSelectStyle}
              onApplied={(patch) => { updateClient(client.id, patch); setCardHistoryTick(t => t + 1); }}
            />

            <div style={cardRowStyle}>
              <span style={cardLabelStyle}>{bySegment('Casa de Festas', 'Negócio')}</span>
              <div style={cardValueStyle}>
                <Select
                  value={client.venueId || ''}
                  onChange={(e) => {
                    const matched = venues.find(v => v.id === e.target.value);
                    updateClient(client.id, { venueId: e.target.value, venueName: matched?.name || client.venueName });
                  }}
                  style={cardSelectStyle}
                >
                  {venues.map(v => (
                    <option key={v.id} value={v.id}>{v.name}</option>
                  ))}
                </Select>
              </div>
            </div>

            <div style={cardRowStyle}>
              <span style={cardLabelStyle}>Convidados</span>
              <div style={cardValueStyle}>
                <input
                  type="number"
                  value={client.guestCount || 150}
                  onChange={(e) => updateClient(client.id, { guestCount: Number(e.target.value) || 0 })}
                  style={{ ...seamlessInputStyle, width: '90px' }}
                  onFocus={(e) => { e.currentTarget.style.borderBottomColor = 'var(--adm-accent)'; guestFocusValueRef.current = client.guestCount || 0; }}
                  onBlur={(e) => {
                    e.currentTarget.style.borderBottomColor = 'transparent';
                    const before = guestFocusValueRef.current;
                    guestFocusValueRef.current = null;
                    if (before !== null && before !== (client.guestCount || 0)) {
                      void contractService.logCardChange({
                        clientId: client.id, masterId: (client as any).masterId || (currentUser as any)?.masterId || currentUser?.id || '',
                        field: 'guest_count', oldValue: String(before), newValue: String(client.guestCount || 0),
                        author: { id: currentUser?.id, name: currentUser?.name || 'Equipe', role: currentUser?.role },
                      }).then(() => setCardHistoryTick(t => t + 1));
                    }
                  }}
                />
                <span style={{ fontSize: '11px', color: 'var(--adm-text-muted)' }}>Pessoas</span>
                <ContractOriginalTag clientId={client.id} masterId={(client as any).masterId || (currentUser as any)?.masterId || currentUser?.id || ''} field="guestCount" current={client.guestCount} refreshKey={cardHistoryTick} />
              </div>
            </div>

            <ClientCardHistory clientId={client.id} masterId={(client as any).masterId || (currentUser as any)?.masterId || currentUser?.id || ''} refreshKey={cardHistoryTick} />
          </div>

          {/* Seção 2: Contratante & Decisores */}
          <div style={{ ...sectionTitleStyle, marginTop: '4px' }}>
            <Users size={13} color="var(--adm-accent)" />
            <span>Contratante & Decisores</span>
          </div>

          <div style={cardStyle}>
            {/* Decisor Principal */}
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', paddingBottom: '6px', borderBottom: '1px solid var(--adm-border)' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                <span style={{ fontSize: '0.78rem', fontWeight: 800, color: 'var(--adm-text-title)' }}>Decisor Principal</span>
                <span style={{ fontSize: '0.65rem', padding: '1px 6px', borderRadius: '4px', background: 'rgba(16, 185, 129, 0.15)', color: '#10B981', fontWeight: 700 }}>
                  Principal
                </span>
              </div>

              {client.payerPhone && (
                <button
                  type="button"
                  onClick={() => handleDirectWhatsApp(client.payerPhone)}
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '4px',
                    background: 'rgba(37, 211, 102, 0.12)',
                    color: '#25D366',
                    border: '1px solid rgba(37, 211, 102, 0.35)',
                    padding: '2px 8px',
                    borderRadius: '6px',
                    fontSize: '0.68rem',
                    fontWeight: 700,
                    cursor: 'pointer',
                  }}
                >
                  <MessageSquare size={11} fill="#25D366" />
                  <span>WhatsApp</span>
                </button>
              )}
            </div>

            <div style={cardRowStyle}>
              <span style={cardLabelStyle}>Nome</span>
              <div style={cardValueStyle}>
                <input
                  type="text"
                  value={client.payerName || ''}
                  onChange={(e) => updateClient(client.id, { payerName: e.target.value })}
                  style={seamlessInputStyle}
                  placeholder="Nome do responsável..."
                  onFocus={(e) => { e.currentTarget.style.borderBottomColor = 'var(--adm-accent)'; }}
                  onBlur={(e) => { e.currentTarget.style.borderBottomColor = 'transparent'; }}
                />
              </div>
            </div>

            <div style={cardRowStyle}>
              <span style={cardLabelStyle}>Parentesco</span>
              <div style={cardValueStyle}>
                <Select
                  value={client.payerRelationship || 'mother'}
                  onChange={(e) => updateClient(client.id, { payerRelationship: e.target.value as any })}
                  style={cardSelectStyle}
                >
                  <option value="mother">Mãe</option>
                  <option value="father">Pai</option>
                  <option value="guardian">Responsável Legal</option>
                  <option value="self">A própria Aniversariante</option>
                  <option value="other">Outro</option>
                </Select>
              </div>
            </div>

            <div style={cardRowStyle}>
              <span style={cardLabelStyle}>Telefone / Zap</span>
              <div style={cardValueStyle}>
                <input
                  type="text"
                  value={client.payerPhone || ''}
                  onChange={(e) => updateClient(client.id, { payerPhone: e.target.value })}
                  style={seamlessInputStyle}
                  placeholder="(21) 99999-9999"
                  onFocus={(e) => { e.currentTarget.style.borderBottomColor = 'var(--adm-accent)'; }}
                  onBlur={(e) => { e.currentTarget.style.borderBottomColor = 'transparent'; }}
                />
              </div>
            </div>

            {/* Optional Payer Fields */}
            {(client.payerEmail || showPayerEmail) ? (
              <div style={cardRowStyle}>
                <span style={cardLabelStyle}>E-mail</span>
                <div style={cardValueStyle}>
                  <input
                    type="email"
                    value={client.payerEmail || ''}
                    onChange={(e) => updateClient(client.id, { payerEmail: e.target.value })}
                    style={seamlessInputStyle}
                    placeholder="email@exemplo.com"
                    onFocus={(e) => { e.currentTarget.style.borderBottomColor = 'var(--adm-accent)'; }}
                    onBlur={(e) => { e.currentTarget.style.borderBottomColor = 'transparent'; }}
                  />
                </div>
              </div>
            ) : null}

            {(client.payerCpf || showPayerCpf) ? (
              <div style={cardRowStyle}>
                <span style={cardLabelStyle}>CPF</span>
                <div style={cardValueStyle}>
                  <input
                    type="text"
                    value={client.payerCpf || ''}
                    onChange={(e) => updateClient(client.id, { payerCpf: e.target.value })}
                    style={seamlessInputStyle}
                    placeholder="000.000.000-00"
                    onFocus={(e) => { e.currentTarget.style.borderBottomColor = 'var(--adm-accent)'; }}
                    onBlur={(e) => { e.currentTarget.style.borderBottomColor = 'transparent'; }}
                  />
                </div>
              </div>
            ) : null}

            {(client.payerAddress || client.payerNeighborhood || showPayerAddress) ? (
              <>
                <div style={cardRowStyle}>
                  <span style={cardLabelStyle}>Endereço</span>
                  <div style={cardValueStyle}>
                    <input
                      type="text"
                      value={client.payerAddress || ''}
                      onChange={(e) => updateClient(client.id, { payerAddress: e.target.value })}
                      style={seamlessInputStyle}
                      placeholder="Rua, número..."
                      onFocus={(e) => { e.currentTarget.style.borderBottomColor = 'var(--adm-accent)'; }}
                      onBlur={(e) => { e.currentTarget.style.borderBottomColor = 'transparent'; }}
                    />
                  </div>
                </div>
                <div style={cardRowStyle}>
                  <span style={cardLabelStyle}>Bairro / Cidade</span>
                  <div style={{ ...cardValueStyle, gap: '6px' }}>
                    <input
                      type="text"
                      value={client.payerNeighborhood || ''}
                      onChange={(e) => updateClient(client.id, { payerNeighborhood: e.target.value })}
                      style={seamlessInputStyle}
                      placeholder="Bairro"
                      onFocus={(e) => { e.currentTarget.style.borderBottomColor = 'var(--adm-accent)'; }}
                      onBlur={(e) => { e.currentTarget.style.borderBottomColor = 'transparent'; }}
                    />
                    <input
                      type="text"
                      value={client.payerCity || ''}
                      onChange={(e) => updateClient(client.id, { payerCity: e.target.value })}
                      style={seamlessInputStyle}
                      placeholder="Cidade"
                      onFocus={(e) => { e.currentTarget.style.borderBottomColor = 'var(--adm-accent)'; }}
                      onBlur={(e) => { e.currentTarget.style.borderBottomColor = 'transparent'; }}
                    />
                  </div>
                </div>
              </>
            ) : null}

            {/* Optional Field Adder Buttons */}
            <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap', paddingTop: '4px', borderTop: '1px solid var(--adm-border)' }}>
              {!client.payerEmail && !showPayerEmail && (
                <button
                  type="button"
                  onClick={() => setShowPayerEmail(true)}
                  style={{
                    background: 'transparent',
                    border: '1px dashed var(--adm-border)',
                    borderRadius: '6px',
                    padding: '2px 8px',
                    fontSize: '0.68rem',
                    color: 'var(--adm-text-muted)',
                    cursor: 'pointer',
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '4px',
                  }}
                >
                  <Plus size={10} /> E-mail
                </button>
              )}
              {!client.payerCpf && !showPayerCpf && (
                <button
                  type="button"
                  onClick={() => setShowPayerCpf(true)}
                  style={{
                    background: 'transparent',
                    border: '1px dashed var(--adm-border)',
                    borderRadius: '6px',
                    padding: '2px 8px',
                    fontSize: '0.68rem',
                    color: 'var(--adm-text-muted)',
                    cursor: 'pointer',
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '4px',
                  }}
                >
                  <Plus size={10} /> CPF
                </button>
              )}
              {!client.payerAddress && !showPayerAddress && (
                <button
                  type="button"
                  onClick={() => setShowPayerAddress(true)}
                  style={{
                    background: 'transparent',
                    border: '1px dashed var(--adm-border)',
                    borderRadius: '6px',
                    padding: '2px 8px',
                    fontSize: '0.68rem',
                    color: 'var(--adm-text-muted)',
                    cursor: 'pointer',
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '4px',
                  }}
                >
                  <Plus size={10} /> Endereço / Bairro
                </button>
              )}
            </div>

            {/* Subcontatos cadastrados */}
            {(client.contacts || []).map(cnt => (
              <div key={cnt.id} style={{
                background: 'var(--adm-bg-input)',
                border: '1px solid var(--adm-border)',
                borderRadius: '8px',
                padding: '8px 10px',
                display: 'flex',
                flexDirection: 'column',
                gap: '4px',
                marginTop: '4px',
              }}>
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                  <span style={{ fontSize: '0.78rem', fontWeight: 700, color: 'var(--adm-text-title)' }}>
                    {cnt.name} ({cnt.role === 'mother' ? 'Mãe' : cnt.role === 'father' ? 'Pai' : cnt.role || 'Contato'})
                  </span>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                    {cnt.phone && (
                      <button
                        type="button"
                        onClick={() => handleDirectWhatsApp(cnt.phone)}
                        style={{ background: 'transparent', border: 'none', color: '#25D366', cursor: 'pointer', padding: 0 }}
                      >
                        <MessageSquare size={12} fill="#25D366" />
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => handleRemoveSubContact(cnt.id)}
                      style={{ background: 'transparent', border: 'none', color: '#EF4444', cursor: 'pointer', padding: 0 }}
                    >
                      <Trash2 size={12} />
                    </button>
                  </div>
                </div>
                <div style={{ fontSize: '0.72rem', color: 'var(--adm-text-muted)' }}>
                  {formatPhone(cnt.phone)} {cnt.email ? `• ${cnt.email}` : ''}
                </div>
              </div>
            ))}

            {/* Adicionar Subcontato */}
            {isAddingSubContact ? (
              <form onSubmit={handleAddSubContact} style={{ display: 'flex', flexDirection: 'column', gap: '6px', background: 'var(--adm-bg-input)', border: '1px solid var(--adm-border)', borderRadius: '8px', padding: '10px', marginTop: '6px' }}>
                <input
                  type="text"
                  placeholder="Nome do contato..."
                  value={newContactName}
                  onChange={(e) => setNewContactName(e.target.value)}
                  style={seamlessInputStyle}
                  required
                />
                <input
                  type="text"
                  placeholder="Telefone / WhatsApp..."
                  value={newContactPhone}
                  onChange={(e) => setNewContactPhone(e.target.value)}
                  style={seamlessInputStyle}
                  required
                />
                {newContactPhoneConflict && (
                  <div style={{ fontSize: '0.70rem', fontWeight: 600, color: '#EF4444' }}>
                    {duplicatePhoneMessage(newContactPhoneConflict, 'cliente')}
                  </div>
                )}
                <Select
                  value={newContactRole}
                  onChange={(e) => setNewContactRole(e.target.value as any)}
                  style={cardSelectStyle}
                >
                  <option value="father">Pai</option>
                  <option value="mother">Mãe</option>
                  <option value="guardian">Responsável</option>
                  <option value="other">Outro</option>
                </Select>
                <input
                  type="email"
                  placeholder="E-mail (opcional)..."
                  value={newContactEmail}
                  onChange={(e) => setNewContactEmail(e.target.value)}
                  style={seamlessInputStyle}
                />
                <div style={{ display: 'flex', gap: '6px', justifyContent: 'flex-end', marginTop: '4px' }}>
                  <button type="button" onClick={() => setIsAddingSubContact(false)} style={{ background: 'transparent', border: 'none', color: 'var(--adm-text-muted)', fontSize: '0.72rem', cursor: 'pointer' }}>
                    Cancelar
                  </button>
                  <button type="submit" disabled={Boolean(newContactPhoneConflict)} title={newContactPhoneConflict ? duplicatePhoneMessage(newContactPhoneConflict, 'cliente') : undefined} style={{ background: 'var(--adm-accent)', border: 'none', color: 'var(--brand-on, #fff)', borderRadius: '6px', padding: '4px 10px', fontSize: '0.72rem', fontWeight: 700, cursor: 'pointer' }}>
                    Salvar
                  </button>
                </div>
              </form>
            ) : (
              <button
                type="button"
                onClick={() => setIsAddingSubContact(true)}
                style={{
                  background: 'transparent',
                  border: '1px dashed var(--adm-border)',
                  borderRadius: '8px',
                  padding: '6px 10px',
                  fontSize: '0.72rem',
                  color: 'var(--adm-accent)',
                  fontWeight: 700,
                  cursor: 'pointer',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: '4px',
                  marginTop: '4px',
                }}
              >
                <Plus size={12} /> Adicionar Contato / Responsável
              </button>
            )}
          </div>

          {/* Seção 3: Contrato & Negociação (Pós-Venda) */}
          <div style={{ ...sectionTitleStyle, marginTop: '4px' }}>
            <FileCheck size={13} color="var(--adm-accent)" />
            <span>Contrato & Negociação</span>
          </div>

          <div style={cardStyle}>
            {/* Status do Contrato */}
            <div style={cardRowStyle}>
              <span style={cardLabelStyle}>Status Contrato</span>
              <div style={cardValueStyle}>
                <Select
                  value={client.contractStatus || 'aguardando_sinal'}
                  onChange={(e) => updateClient(client.id, { contractStatus: e.target.value as any })}
                  style={{
                    ...cardSelectStyle,
                    fontWeight: 800,
                    color: client.contractStatus === 'contrato_assinado' ? '#10B981' : client.contractStatus === 'sinal_pago' ? 'var(--brand, #3B82F6)' : '#F59E0B',
                  }}
                >
                  <option value="aguardando_sinal">Aguardando Sinal</option>
                  <option value="sinal_pago">Sinal Pago</option>
                  <option value="contrato_enviado">Contrato Enviado</option>
                  <option value="contrato_assinado">Contrato Assinado</option>
                </Select>
              </div>
            </div>

            {/* Data de Assinatura */}
            <div style={cardRowStyle}>
              <span style={cardLabelStyle}>Assinado em</span>
              <div style={cardValueStyle}>
                <DateField
                  value={client.contractSignedAt || ''}
                  onChange={(e) => updateClient(client.id, { contractSignedAt: e.target.value })}
                  style={seamlessInputStyle}
                  onFocus={(e) => { e.currentTarget.style.borderBottomColor = 'var(--adm-accent)'; }}
                  onBlur={(e) => { e.currentTarget.style.borderBottomColor = 'transparent'; }}
                />
              </div>
            </div>

            {/* Pagamento do Sinal / Entrada */}
            <div style={{ ...cardRowStyle, borderTop: '1px solid var(--adm-border)', paddingTop: '6px' }}>
              <span style={cardLabelStyle}>Sinal / Entrada</span>
              <div style={{ ...cardValueStyle, display: 'flex', alignItems: 'center', gap: '8px' }}>
                <label style={{ display: 'inline-flex', alignItems: 'center', gap: '4px', cursor: 'pointer', fontSize: '0.74rem', color: client.signalPaid ? '#10B981' : 'var(--adm-text-title)', fontWeight: 700 }}>
                  <input
                    type="checkbox"
                    checked={Boolean(client.signalPaid)}
                    onChange={(e) => updateClient(client.id, { signalPaid: e.target.checked })}
                    style={{ cursor: 'pointer' }}
                  />
                  <span>{client.signalPaid ? 'Sinal Pago' : 'Pendente'}</span>
                </label>

                <input
                  type="number"
                  placeholder="Valor R$"
                  value={client.contractDownPayment !== undefined ? client.contractDownPayment : (client.signalValue || '')}
                  onChange={(e) => {
                    const val = Number(e.target.value) || 0;
                    const totalVal = client.baseContractValue !== undefined ? client.baseContractValue : (client.dealValue || 0);
                    updateClient(client.id, { 
                      contractDownPayment: val, 
                      signalValue: val,
                      contractInstallmentsRemaining: Math.max(0, totalVal - val)
                    });
                  }}
                  style={{ ...seamlessInputStyle, width: '90px', fontWeight: 700, color: '#10B981' }}
                  onFocus={(e) => { e.currentTarget.style.borderBottomColor = '#10B981'; }}
                  onBlur={(e) => { e.currentTarget.style.borderBottomColor = 'transparent'; }}
                />
              </div>
            </div>

            {/* Restante Parcelado */}
            <div style={cardRowStyle}>
              <span style={cardLabelStyle}>Restante Parc.</span>
              <div style={{ ...cardValueStyle, display: 'flex', alignItems: 'center', gap: '6px' }}>
                <span style={{ color: '#F59E0B', fontWeight: 800, fontSize: '0.78rem' }}>R$</span>
                <input
                  type="number"
                  placeholder="Restante"
                  value={client.contractInstallmentsRemaining !== undefined ? client.contractInstallmentsRemaining : Math.max(0, (client.baseContractValue !== undefined ? client.baseContractValue : (client.dealValue || 0)) - (client.contractDownPayment ?? client.signalValue ?? 0))}
                  onChange={(e) => updateClient(client.id, { contractInstallmentsRemaining: Number(e.target.value) || 0 })}
                  style={{ ...seamlessInputStyle, fontWeight: 700, color: '#F59E0B' }}
                  onFocus={(e) => { e.currentTarget.style.borderBottomColor = '#F59E0B'; }}
                  onBlur={(e) => { e.currentTarget.style.borderBottomColor = 'transparent'; }}
                />
                <Select
                  value={client.contractInstallmentsCount || 10}
                  onChange={(e) => updateClient(client.id, { contractInstallmentsCount: Number(e.target.value) || 1 })}
                  style={{ ...cardSelectStyle, width: '70px', fontSize: '0.72rem' }}
                >
                  {[1,2,3,4,5,6,7,8,9,10,12,15,18,24].map(n => (
                    <option key={n} value={n}>{n}x</option>
                  ))}
                </Select>
              </div>
            </div>

            {/* Pacote Vendido */}
            <div style={cardRowStyle}>
              <span style={cardLabelStyle}>Pacote</span>
              <div style={cardValueStyle}>
                <input
                  type="text"
                  value={client.packageSold || ''}
                  onChange={(e) => updateClient(client.id, { packageSold: e.target.value })}
                  style={seamlessInputStyle}
                  placeholder="Ex: Pacote Ouro..."
                  onFocus={(e) => { e.currentTarget.style.borderBottomColor = 'var(--adm-accent)'; }}
                  onBlur={(e) => { e.currentTarget.style.borderBottomColor = 'transparent'; }}
                />
              </div>
            </div>

            {/* Valor Total do Contrato */}
            <div style={cardRowStyle}>
              <span style={cardLabelStyle}>Contrato Base</span>
              <div style={{ ...cardValueStyle, display: 'flex', alignItems: 'center', gap: '4px' }}>
                <span style={{ color: '#10B981', fontWeight: 800, fontSize: '0.82rem' }}>R$</span>
                <input
                  type="number"
                  value={client.baseContractValue !== undefined ? client.baseContractValue : (client.dealValue || 0)}
                  onChange={(e) => {
                    const totalVal = Number(e.target.value) || 0;
                    const down = client.contractDownPayment !== undefined ? client.contractDownPayment : (client.signalValue || 0);
                    updateClient(client.id, { 
                      dealValue: totalVal,
                      baseContractValue: totalVal,
                      contractInstallmentsRemaining: Math.max(0, totalVal - down)
                    });
                  }}
                  style={{ ...seamlessInputStyle, fontWeight: 800, color: '#10B981' }}
                  onFocus={(e) => { e.currentTarget.style.borderBottomColor = '#10B981'; }}
                  onBlur={(e) => { e.currentTarget.style.borderBottomColor = 'transparent'; }}
                />
              </div>
            </div>

            {/* Condições de Pagamento */}
            <div style={cardRowStyle}>
              <span style={cardLabelStyle}>Condições Pgto</span>
              <div style={cardValueStyle}>
                <input
                  type="text"
                  value={client.paymentTerms || ''}
                  onChange={(e) => updateClient(client.id, { paymentTerms: e.target.value })}
                  style={seamlessInputStyle}
                  placeholder="Ex: Entrada + 10x sem juros..."
                  onFocus={(e) => { e.currentTarget.style.borderBottomColor = 'var(--adm-accent)'; }}
                  onBlur={(e) => { e.currentTarget.style.borderBottomColor = 'transparent'; }}
                />
              </div>
            </div>

            {/* Possui Cartão de Crédito? */}
            <div style={cardRowStyle}>
              <span style={cardLabelStyle}>Cartão Crédito</span>
              <div style={{ ...cardValueStyle, display: 'flex', alignItems: 'center', gap: '8px' }}>
                <button
                  type="button"
                  onClick={() => updateClient(client.id, { hasCreditCard: true })}
                  style={{
                    padding: '3px 8px',
                    borderRadius: '6px',
                    border: `1px solid ${client.hasCreditCard ? '#10B981' : 'var(--adm-border)'}`,
                    background: client.hasCreditCard ? 'rgba(16, 185, 129, 0.15)' : 'transparent',
                    color: client.hasCreditCard ? '#10B981' : 'var(--adm-text-muted)',
                    fontSize: '0.72rem',
                    fontWeight: 700,
                    cursor: 'pointer',
                  }}
                >
                  Sim
                </button>
                <button
                  type="button"
                  onClick={() => updateClient(client.id, { hasCreditCard: false })}
                  style={{
                    padding: '3px 8px',
                    borderRadius: '6px',
                    border: `1px solid ${client.hasCreditCard === false ? '#64748B' : 'var(--adm-border)'}`,
                    background: client.hasCreditCard === false ? 'rgba(100, 116, 139, 0.15)' : 'transparent',
                    color: client.hasCreditCard === false ? 'var(--adm-text-title)' : 'var(--adm-text-muted)',
                    fontSize: '0.72rem',
                    fontWeight: 700,
                    cursor: 'pointer',
                  }}
                >
                  Não
                </button>
              </div>
            </div>
          </div>

          {/* Seção 4: App da Debutante & Convidados */}
          <div style={{ ...sectionTitleStyle, marginTop: '4px' }}>
            <Sparkles size={13} color="var(--adm-accent)" />
            <span>App da Debutante & Convidados</span>
          </div>

          <div style={cardStyle}>
            {client.debutanteId || client.debutanteSlug || linkedDebutante ? (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                  <span style={{
                    padding: '3px 8px',
                    borderRadius: '6px',
                    fontSize: '11px',
                    fontWeight: 700,
                    backgroundColor: 'rgba(16, 185, 129, 0.12)',
                    color: '#10B981',
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '4px',
                  }}>
                    <CheckCircle2 size={12} /> /app/{client.debutanteSlug || linkedDebutante?.slug}
                  </span>

                  <button
                    type="button"
                    onClick={handleUnlinkDebutante}
                    style={{
                      background: 'transparent',
                      border: 'none',
                      color: 'var(--adm-text-muted)',
                      fontSize: '0.68rem',
                      cursor: 'pointer',
                    }}
                  >
                    Desvincular
                  </button>
                </div>

                <div style={{ display: 'flex', gap: '6px' }}>
                  {appEnabled && (
                  <button
                    type="button"
                    onClick={() => {
                      const slug = client.debutanteSlug || linkedDebutante?.slug;
                      if (slug) {
                        if (onOpenDebutanteApp) {
                          onOpenDebutanteApp(slug);
                        } else {
                          window.open(`/app/${slug}`, '_blank');
                        }
                      }
                    }}
                    style={{
                      flex: 1,
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      gap: '6px',
                      padding: '8px 12px',
                      borderRadius: '8px',
                      border: 'none',
                      backgroundColor: 'var(--adm-accent, #B8860B)',
                      color: 'var(--brand-on, #fff)',
                      fontSize: '0.74rem',
                      fontWeight: 700,
                      cursor: 'pointer',
                    }}
                  >
                    <ExternalLink size={13} />
                    <span>Acessar App Debutante</span>
                  </button>
                  )}

                  <button
                    type="button"
                    onClick={handleCopyAppUrl}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      gap: '4px',
                      padding: '8px 10px',
                      borderRadius: '8px',
                      border: '1px solid var(--adm-border)',
                      backgroundColor: 'var(--adm-bg-input)',
                      color: copiedAppUrl ? '#10B981' : 'var(--adm-text-title)',
                      fontSize: '0.74rem',
                      fontWeight: 600,
                      cursor: 'pointer',
                    }}
                  >
                    {copiedAppUrl ? <Check size={13} /> : <Copy size={13} />}
                    <span>{copiedAppUrl ? 'Copiado' : 'Link'}</span>
                  </button>
                </div>
              </div>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '8px', textAlign: 'center', padding: '6px 0' }}>
                <p style={{ fontSize: '0.72rem', color: 'var(--adm-text-muted)', margin: 0 }}>
                  Este cliente ainda não possui acesso ao App de Confirmação & Convidados.
                </p>
                <button
                  type="button"
                  onClick={handleCreateAndLinkDebutante}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    gap: '6px',
                    padding: '9px 14px',
                    borderRadius: '8px',
                    border: 'none',
                    backgroundColor: 'var(--adm-accent, #B8860B)',
                    color: 'var(--brand-on, #fff)',
                    fontSize: '0.76rem',
                    fontWeight: 700,
                    cursor: 'pointer',
                    boxShadow: '0 2px 8px rgba(212, 175, 55, 0.25)',
                  }}
                >
                  <Sparkles size={14} />
                  <span>Criar / Vincular Acesso Debutante</span>
                </button>
              </div>
            )}
          </div>

          {/* Seção 5: Histórico Comercial Original */}
          {client.commercialHistory && (
            <>
              <div style={{ ...sectionTitleStyle, marginTop: '4px' }}>
                <Shield size={13} color="var(--adm-accent)" />
                <span>Histórico Comercial do Lead</span>
              </div>
              <div style={cardStyle}>
                <div style={cardRowStyle}>
                  <span style={cardLabelStyle}>Origem</span>
                  <span style={{ fontSize: '0.76rem', fontWeight: 700, color: 'var(--adm-text-title)' }}>
                    {client.commercialHistory.origin || 'Comercial CRM'}
                  </span>
                </div>
                <div style={cardRowStyle}>
                  <span style={cardLabelStyle}>Fechado Por</span>
                  <span style={{ fontSize: '0.76rem', fontWeight: 600, color: 'var(--adm-text-title)' }}>
                    {client.commercialHistory.closedBy || 'Equipe Comercial'}
                  </span>
                </div>
                {client.commercialLeadId && onOpenCommercialLead && (
                  <button
                    type="button"
                    onClick={() => onOpenCommercialLead(client.commercialLeadId!)}
                    style={{
                      marginTop: '4px',
                      display: 'flex',
                      alignItems: 'center',
                      gap: '6px',
                      padding: '6px 10px',
                      borderRadius: '6px',
                      border: '1px solid var(--adm-border)',
                      background: 'var(--adm-bg-input)',
                      color: 'var(--adm-accent)',
                      fontSize: '0.72rem',
                      fontWeight: 700,
                      cursor: 'pointer',
                    }}
                  >
                    <ExternalLink size={12} />
                    <span>Ver Ficha Original do Lead</span>
                  </button>
                )}
              </div>
            </>
          )}

          {/* Seção 6: Agenda de Eventos do Negócio */}
          <ClientVenueEventsCard
            client={client}
            fallbackVenueId={client.venueId}
            fallbackPartyDate={client.eventDate || client.partyDate}
            fallbackGuestCount={client.guestCount}
          />
        </div>

        {/* ── RIGHT COLUMN: Timeline, WhatsApp, Documentos ── */}
        <div style={{
          flex: 1,
          display: 'flex',
          flexDirection: 'column',
          overflow: 'hidden',
          background: 'var(--adm-bg-app)',
        }}>
          {/* Tabs Bar */}
          <div style={{
            height: '46px',
            borderBottom: '1px solid var(--adm-border)',
            background: 'var(--adm-bg-card)',
            display: 'flex',
            alignItems: 'center',
            padding: '0 20px',
            gap: '8px',
          }}>
            <button
              type="button"
              onClick={() => setActiveTab('whatsapp')}
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: '6px',
                padding: '8px 14px',
                borderRadius: '6px',
                border: 'none',
                background: activeTab === 'whatsapp' ? 'var(--adm-bg-input)' : 'transparent',
                color: activeTab === 'whatsapp' ? '#25D366' : 'var(--adm-text-muted)',
                fontWeight: activeTab === 'whatsapp' ? 800 : 500,
                fontSize: '0.78rem',
                cursor: 'pointer',
              }}
            >
              <MessageSquare size={14} />
              <span>WhatsApp & Mensagens</span>
            </button>

            <button
              type="button"
              onClick={() => setActiveTab('timeline')}
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: '6px',
                padding: '8px 14px',
                borderRadius: '6px',
                border: 'none',
                background: activeTab === 'timeline' ? 'var(--adm-bg-input)' : 'transparent',
                color: activeTab === 'timeline' ? 'var(--adm-text-title)' : 'var(--adm-text-muted)',
                fontWeight: activeTab === 'timeline' ? 800 : 500,
                fontSize: '0.78rem',
                cursor: 'pointer',
              }}
            >
              <Clock size={14} />
              <span>Timeline & Histórico</span>
              <span style={{ fontSize: '10px', padding: '1px 5px', borderRadius: '10px', background: 'rgba(var(--brand-rgb, 59, 130, 246), 0.12)', color: 'var(--brand, #3B82F6)', fontWeight: 700 }}>
                {(client.activities || []).length}
              </span>
            </button>

            <button
              type="button"
              onClick={() => setActiveTab('tasks')}
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: '6px',
                padding: '8px 14px',
                borderRadius: '6px',
                border: 'none',
                background: activeTab === 'tasks' ? 'var(--adm-bg-input)' : 'transparent',
                color: activeTab === 'tasks' ? 'var(--adm-accent)' : 'var(--adm-text-muted)',
                fontWeight: activeTab === 'tasks' ? 800 : 500,
                fontSize: '0.78rem',
                cursor: 'pointer',
              }}
            >
              <CheckSquare size={14} />
              <span>Tarefas & Agendamentos</span>
              <span style={{ fontSize: '10px', padding: '1px 5px', borderRadius: '10px', background: 'rgba(16, 185, 129, 0.12)', color: '#10B981', fontWeight: 700 }}>
                {clientTasks.length}
              </span>
            </button>

            <button
              type="button"
              onClick={() => setActiveTab('commercial')}
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: '6px',
                padding: '8px 14px',
                borderRadius: '6px',
                border: 'none',
                background: activeTab === 'commercial' ? 'var(--adm-bg-input)' : 'transparent',
                color: activeTab === 'commercial' ? '#059669' : 'var(--adm-text-muted)',
                fontWeight: activeTab === 'commercial' ? 800 : 500,
                fontSize: '0.78rem',
                cursor: 'pointer',
              }}
            >
              <DollarSign size={14} />
              <span>Vendas & Upsell</span>
              <span style={{ fontSize: '10px', padding: '1px 5px', borderRadius: '10px', background: 'rgba(16, 185, 129, 0.12)', color: '#10B981', fontWeight: 700 }}>
                {(client.upsellSales || []).length}
              </span>
            </button>

            <button
              type="button"
              onClick={() => setActiveTab('documents')}
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: '6px',
                padding: '8px 14px',
                borderRadius: '6px',
                border: 'none',
                background: activeTab === 'documents' ? 'var(--adm-bg-input)' : 'transparent',
                color: activeTab === 'documents' ? 'var(--adm-text-title)' : 'var(--adm-text-muted)',
                fontWeight: activeTab === 'documents' ? 800 : 500,
                fontSize: '0.78rem',
                cursor: 'pointer',
              }}
            >
              <FileText size={14} />
              <span>Documentos & Anexos</span>
              <span style={{ fontSize: '10px', padding: '1px 5px', borderRadius: '10px', background: 'rgba(212, 175, 55, 0.12)', color: '#B8860B', fontWeight: 700 }}>
                {(client.documents || []).length}
              </span>
            </button>
          </div>

          {/* Tab 1: WhatsApp & Comunicação */}
          {activeTab === 'whatsapp' && (
            <div style={{ flex: 1, padding: '24px', display: 'flex', flexDirection: 'column', gap: '16px', overflowY: 'auto' }}>
              <div style={{
                background: 'var(--adm-bg-card)',
                border: '1px solid var(--adm-border)',
                borderRadius: '12px',
                padding: '18px 20px',
                display: 'flex',
                flexDirection: 'column',
                gap: '14px',
              }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                  <div style={{
                    width: '36px',
                    height: '36px',
                    borderRadius: '50%',
                    background: 'rgba(37, 211, 102, 0.15)',
                    border: '1px solid rgba(37, 211, 102, 0.35)',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    color: '#25D366',
                  }}>
                    <MessageSquare size={18} />
                  </div>
                  <div>
                    <h3 style={{ margin: 0, fontSize: '0.92rem', fontWeight: 800, color: 'var(--adm-text-title)' }}>
                      Comunicação Direta de Pós-Venda
                    </h3>
                    <p style={{ margin: 0, fontSize: '0.76rem', color: 'var(--adm-text-muted)' }}>
                      Envie comunicados, confirmações e cronogramas diretamente para os contatos da ficha
                    </p>
                  </div>
                </div>

                {/* Remetente WhatsApp Conectado */}
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', background: 'var(--adm-bg-input)', padding: '8px 12px', borderRadius: '10px', border: '1px solid var(--adm-border)' }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '0.72rem', fontWeight: 700, color: '#10B981' }}>
                    <Zap size={13} color="#10B981" />
                    <span>Disparando através de:</span>
                    {connectedSenderSources.length > 1 ? (
                      <Select
                        value={selectedSenderSourceId}
                        onChange={(e) => setSelectedSenderSourceId(e.target.value)}
                        style={{ background: 'transparent', border: 'none', color: '#10B981', fontWeight: 800, fontSize: '0.72rem', cursor: 'pointer', outline: 'none' }}
                      >
                        {connectedSenderSources.map(src => (
                          <option key={src.id} value={src.id} style={{ background: '#1E293B', color: '#FFF' }}>
                            {src.name} ({(src.configuration as any)?.connectedPhone || 'Conectado'})
                          </option>
                        ))}
                      </Select>
                    ) : (
                      <span style={{ fontWeight: 800, color: 'var(--adm-text-title)' }}>
                        {activeSenderSource?.name || 'WhatsApp Pós-Venda'} {activeSenderSource ? `(${(activeSenderSource.configuration as any)?.connectedPhone || 'Conectado'})` : ''}
                      </span>
                    )}
                  </div>
                </div>

                {/* Seletor Multi-Destinatário com Foco no Decisor */}
                {clientRecipients.length > 0 && (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '6px', background: 'var(--adm-bg-input)', padding: '10px 14px', borderRadius: '10px', border: '1px solid var(--adm-border)' }}>
                    <span style={{ fontSize: '0.68rem', fontWeight: 700, color: 'var(--adm-text-muted)', display: 'flex', alignItems: 'center', gap: '4px' }}>
                      <PhoneCall size={11} /> Destinatário Selecionado (Prioridade Decisor):
                    </span>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' }}>
                      {clientRecipients.map((rec) => {
                        const isSelected = selectedClientRecipientPhone === rec.phone;
                        return (
                          <button
                            key={rec.phone}
                            type="button"
                            onClick={() => setSelectedClientRecipientPhone(rec.phone)}
                            style={{
                              padding: '4px 10px',
                              borderRadius: '6px',
                              background: isSelected ? 'rgba(16, 185, 129, 0.15)' : 'var(--adm-bg-card)',
                              border: isSelected ? '1px solid #10B981' : '1px solid var(--adm-border)',
                              color: isSelected ? '#10B981' : 'var(--adm-text-title)',
                              fontSize: '0.72rem',
                              fontWeight: isSelected ? 800 : 600,
                              cursor: 'pointer',
                              display: 'flex',
                              alignItems: 'center',
                              gap: '5px',
                            }}
                          >
                            {rec.isDecisor && <Crown size={12} color="#D4AF37" />}
                            <span>{rec.label} • {formatPhone(rec.phone)}</span>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}

                {/* Custom Message Sender */}
                <form onSubmit={handleSendClientUazapiMessage} style={{ display: 'flex', gap: '8px' }}>
                  <input
                    type="text"
                    value={whatsappCustomMsg}
                    onChange={(e) => setWhatsappCustomMsg(e.target.value)}
                    placeholder={`Escreva uma mensagem para ${clientRecipients.find(r => r.phone === selectedClientRecipientPhone)?.label || client.payerName}...`}
                    className="adm-input"
                    style={{ flex: 1, height: '40px', borderRadius: '8px', fontSize: '0.78rem' }}
                  />
                  <button
                    type="submit"
                    disabled={!whatsappCustomMsg.trim()}
                    className="adm-btn-primary"
                    style={{
                      height: '40px',
                      padding: '0 16px',
                      borderRadius: '8px',
                      fontSize: '0.76rem',
                      fontWeight: 800,
                      display: 'flex',
                      alignItems: 'center',
                      gap: '6px',
                      background: '#10B981',
                      color: '#FFF',
                      border: 'none',
                    }}
                  >
                    <Send size={13} />
                    <span>Enviar</span>
                  </button>
                </form>

                {/* Quick Message Templates */}
                <div style={{ display: 'flex', flexDirection: 'column', gap: '8px', marginTop: '4px' }}>
                  <span style={{ fontSize: '0.72rem', fontWeight: 800, color: 'var(--adm-text-muted)', textTransform: 'uppercase' }}>
                    Modelos Rápidos de Mensagens
                  </span>

                  {[
                    {
                      label: 'Boas-vindas & Onboarding',
                      text: `Olá ${client.payerName}! É um prazer ter você e a ${client.birthdayPersonName} conosco. Estamos iniciando a organização da sua festa para o dia ${new Date(client.eventDate).toLocaleDateString('pt-BR')}.`,
                    },
                    {
                      label: 'Envio do Link do App',
                      text: client.debutanteSlug ? `Olá ${client.birthdayPersonName}! Segue o link exclusivo do seu App de Convidados e Confirmação: ${window.location.origin}/app/${client.debutanteSlug}` : 'Acesse o App da Debutante.',
                    },
                    {
                      label: 'Agendamento de Degustação / Visita',
                      text: `Olá ${client.payerName}! Gostaríamos de agendar a degustação do menu e a visita técnica da festa da ${client.birthdayPersonName}. Qual o melhor dia para vocês?`,
                    },
                  ].map((tpl, idx) => (
                    <div
                      key={idx}
                      onClick={() => handleDirectWhatsApp(selectedClientRecipientPhone || client.payerPhone, tpl.text)}
                      style={{
                        padding: '10px 14px',
                        borderRadius: '8px',
                        background: 'var(--adm-bg-input)',
                        border: '1px solid var(--adm-border)',
                        cursor: 'pointer',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        transition: 'background 0.12s ease',
                      }}
                      onMouseEnter={(e) => e.currentTarget.style.backgroundColor = 'var(--adm-bg-hover)'}
                      onMouseLeave={(e) => e.currentTarget.style.backgroundColor = 'var(--adm-bg-input)'}
                    >
                      <div style={{ flex: 1, minWidth: 0 }}>
                        <strong style={{ fontSize: '0.78rem', color: 'var(--adm-text-title)', display: 'block' }}>{tpl.label}</strong>
                        <p style={{ margin: '2px 0 0', fontSize: '0.70rem', color: 'var(--adm-text-muted)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{tpl.text}</p>
                      </div>
                      <Send size={13} color="#25D366" style={{ marginLeft: '8px', flexShrink: 0 }} />
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}

          {/* Tab 2: Timeline & Atividades */}
          {activeTab === 'timeline' && (
            <div style={{ flex: 1, display: 'flex', flexDirection: 'column', overflow: 'hidden' }}>
              {/* Activity List */}
              <div style={{ flex: 1, overflowY: 'auto', padding: '20px', display: 'flex', flexDirection: 'column', gap: '12px' }}>
                {(client.activities || []).length === 0 ? (
                  <div style={{ textAlign: 'center', padding: '40px 20px', color: 'var(--adm-text-muted)' }}>
                    <Clock size={32} style={{ opacity: 0.4, marginBottom: '8px' }} />
                    <p style={{ margin: 0, fontSize: '0.84rem' }}>Nenhuma atividade registrada ainda neste cliente.</p>
                  </div>
                ) : (
                  [...(client.activities || [])].reverse().map(act => (
                    <div
                      key={act.id}
                      style={{
                        background: 'var(--adm-bg-card)',
                        border: '1px solid var(--adm-border)',
                        borderRadius: '10px',
                        padding: '12px 14px',
                        display: 'flex',
                        flexDirection: 'column',
                        gap: '6px',
                      }}
                    >
                      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                        <span style={{ fontSize: '0.72rem', fontWeight: 700, color: 'var(--adm-accent)' }}>
                          {act.createdBy || 'Sistema'}
                        </span>
                        <span style={{ fontSize: '0.68rem', color: 'var(--adm-text-muted)' }}>
                          {new Date(act.createdAt).toLocaleString('pt-BR')}
                        </span>
                      </div>
                      <p style={{ margin: 0, fontSize: '0.80rem', color: 'var(--adm-text-title)', lineHeight: 1.45, whiteSpace: 'pre-wrap' }}>
                        {act.description}
                      </p>
                    </div>
                  ))
                )}
              </div>

              {/* Add Note Bar */}
              <form onSubmit={handleAddNote} style={{
                padding: '14px 20px',
                borderTop: '1px solid var(--adm-border)',
                background: 'var(--adm-bg-card)',
                display: 'flex',
                gap: '10px',
              }}>
                <input
                  type="text"
                  placeholder="Adicionar nota operacional ou registro de atendimento..."
                  value={newNote}
                  onChange={(e) => setNewNote(e.target.value)}
                  style={{
                    flex: 1,
                    background: 'var(--adm-bg-input)',
                    border: '1px solid var(--adm-border)',
                    borderRadius: '8px',
                    padding: '8px 14px',
                    fontSize: '0.82rem',
                    color: 'var(--adm-text-title)',
                    outline: 'none',
                  }}
                />
                <button
                  type="submit"
                  disabled={!newNote.trim()}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: '6px',
                    padding: '8px 16px',
                    borderRadius: '8px',
                    border: 'none',
                    backgroundColor: 'var(--adm-accent, #B8860B)',
                    color: 'var(--brand-on, #fff)',
                    fontSize: '0.78rem',
                    fontWeight: 700,
                    cursor: newNote.trim() ? 'pointer' : 'default',
                    opacity: newNote.trim() ? 1 : 0.5,
                  }}
                >
                  <Send size={14} />
                  <span>Registrar</span>
                </button>
              </form>
            </div>
          )}

          {/* Tab 3: Tarefas & Agendamentos */}
          {activeTab === 'tasks' && (
            <div style={{ flex: 1, padding: '24px', display: 'flex', flexDirection: 'column', gap: '16px', overflowY: 'auto' }}>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                <div>
                  <h3 style={{ margin: 0, fontSize: '0.92rem', fontWeight: 800, color: 'var(--adm-text-title)' }}>
                    Tarefas & Agendamentos do Pós-Venda
                  </h3>
                  <p style={{ margin: 0, fontSize: '0.76rem', color: 'var(--adm-text-muted)' }}>
                    Gerencie degustações, visitas técnicas, revisões de contratos e pendências deste cliente
                  </p>
                </div>

                <button
                  type="button"
                  onClick={() => {
                    setEditingTask(null);
                    setIsTaskModalOpen(true);
                  }}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: '6px',
                    padding: '8px 14px',
                    borderRadius: '8px',
                    border: 'none',
                    backgroundColor: 'var(--adm-accent, #B8860B)',
                    color: 'var(--brand-on, #fff)',
                    fontSize: '0.76rem',
                    fontWeight: 700,
                    cursor: 'pointer',
                    boxShadow: '0 2px 8px rgba(212, 175, 55, 0.25)',
                  }}
                >
                  <Plus size={14} />
                  <span>Nova Tarefa / Agendamento</span>
                </button>
              </div>

              {clientTasks.length === 0 ? (
                <div style={{
                  background: 'var(--adm-bg-card)',
                  border: '1px dashed var(--adm-border)',
                  borderRadius: '12px',
                  padding: '40px 20px',
                  textAlign: 'center',
                  color: 'var(--adm-text-muted)',
                }}>
                  <CheckSquare size={32} style={{ opacity: 0.4, marginBottom: '8px' }} />
                  <p style={{ margin: 0, fontSize: '0.84rem', fontWeight: 600 }}>Nenhuma tarefa vinculada a este cliente.</p>
                  <p style={{ margin: '4px 0 12px', fontSize: '0.74rem' }}>Crie compromissos como degustação, envio de contrato ou visita técnica.</p>
                  <button
                    type="button"
                    onClick={() => {
                      setEditingTask(null);
                      setIsTaskModalOpen(true);
                    }}
                    style={{
                      padding: '7px 14px',
                      borderRadius: '6px',
                      border: '1px solid var(--adm-border)',
                      background: 'var(--adm-bg-input)',
                      color: 'var(--adm-text-title)',
                      fontSize: '0.74rem',
                      fontWeight: 700,
                      cursor: 'pointer',
                    }}
                  >
                    + Criar Primeira Tarefa
                  </button>
                </div>
              ) : (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
                  {clientTasks.map(task => {
                    const isDone = task.status === 'completed';
                    const isLate = isTaskOverdue(task);
                    const collabLabel = task.createdByName || (task.assignedToIds && task.assignedToIds.length ? 'Equipe' : null);

                    return (
                      <div
                        key={task.id}
                        style={{
                          background: 'var(--adm-bg-card)',
                          border: `1px solid ${isDone ? 'rgba(16, 185, 129, 0.25)' : isLate ? 'rgba(239, 68, 68, 0.3)' : 'var(--adm-border)'}`,
                          borderRadius: '10px',
                          padding: '12px 16px',
                          display: 'flex',
                          flexDirection: 'column',
                          gap: '10px',
                          boxShadow: '0 1px 3px rgba(0,0,0,0.02)',
                        }}
                      >
                        <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: '12px' }}>
                          <div style={{ flex: 1, minWidth: 0 }}>
                            <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap', marginBottom: '4px' }}>
                              <strong style={{
                                fontSize: '0.86rem',
                                color: isDone ? 'var(--adm-text-muted)' : 'var(--adm-text-title)',
                                textDecoration: isDone ? 'line-through' : 'none',
                              }}>
                                {task.title}
                              </strong>
                              {task.priority && (
                                <span style={{
                                  fontSize: '10px',
                                  padding: '1px 6px',
                                  borderRadius: '4px',
                                  fontWeight: 700,
                                  background: task.priority === 'urgent' || task.priority === 'high' ? 'rgba(239, 68, 68, 0.12)' : 'rgba(var(--brand-rgb, 59, 130, 246), 0.12)',
                                  color: task.priority === 'urgent' || task.priority === 'high' ? '#EF4444' : 'var(--brand, #3B82F6)',
                                }}>
                                  {task.priority === 'urgent' ? 'Urgente' : task.priority === 'high' ? 'Alta' : task.priority === 'medium' ? 'Média' : 'Baixa'}
                                </span>
                              )}
                              {task.type && (
                                <span style={{
                                  fontSize: '10px',
                                  padding: '1px 6px',
                                  borderRadius: '4px',
                                  fontWeight: 600,
                                  background: 'var(--adm-bg-input)',
                                  color: 'var(--adm-text-muted)',
                                  border: '1px solid var(--adm-border)',
                                }}>
                                  {task.type}
                                </span>
                              )}
                            </div>

                            {task.description && (
                              <p style={{ margin: '0 0 6px', fontSize: '0.76rem', color: 'var(--adm-text-muted)', lineHeight: 1.4 }}>
                                {task.description}
                              </p>
                            )}

                            <div style={{ display: 'flex', alignItems: 'center', gap: '12px', flexWrap: 'wrap', fontSize: '0.72rem', color: 'var(--adm-text-muted)' }}>
                              <span style={{ display: 'inline-flex', alignItems: 'center', gap: '4px', color: isLate ? '#EF4444' : undefined, fontWeight: isLate ? 700 : 500 }}>
                                <Clock size={12} />
                                {task.dueDate ? `Prazo: ${new Date(task.dueDate).toLocaleDateString('pt-BR')}` : 'Sem prazo'}
                                {isLate && ' (Atrasada)'}
                              </span>
                              {collabLabel && (
                                <span>Resp: <strong style={{ color: 'var(--adm-text-title)' }}>{collabLabel}</strong></span>
                              )}
                            </div>
                          </div>

                          {/* Action Buttons */}
                          <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                            <button
                              type="button"
                              onClick={() => {
                                setEditingTask(task);
                                setIsTaskModalOpen(true);
                              }}
                              title="Editar Tarefa Completa"
                              style={{
                                background: 'var(--adm-bg-input)',
                                border: '1px solid var(--adm-border)',
                                borderRadius: '6px',
                                padding: '6px',
                                color: 'var(--adm-text-muted)',
                                cursor: 'pointer',
                                display: 'flex',
                                alignItems: 'center',
                                justifyContent: 'center',
                              }}
                            >
                              <Edit3 size={13} />
                            </button>
                            <button
                              type="button"
                              onClick={() => setTaskToDelete(task)}
                              title="Excluir Tarefa"
                              style={{
                                background: 'rgba(239, 68, 68, 0.08)',
                                border: '1px solid rgba(239, 68, 68, 0.2)',
                                borderRadius: '6px',
                                padding: '6px',
                                color: '#EF4444',
                                cursor: 'pointer',
                                display: 'flex',
                                alignItems: 'center',
                                justifyContent: 'center',
                              }}
                            >
                              <Trash2 size={13} />
                            </button>
                          </div>
                        </div>

                        {/* 3-Stage Status Pill Selector */}
                        <div style={{
                          display: 'flex',
                          alignItems: 'center',
                          gap: '6px',
                          paddingTop: '8px',
                          borderTop: '1px solid var(--adm-border)',
                          flexWrap: 'wrap',
                        }}>
                          <span style={{ fontSize: '0.70rem', fontWeight: 700, color: 'var(--adm-text-muted)', marginRight: '4px' }}>
                            Etapa da Tarefa:
                          </span>
                          {(['todo', 'in_progress', 'completed'] as TaskStatus[]).map(statusKey => {
                            const isCurrent = task.status === statusKey;
                            const labels: Record<TaskStatus, string> = {
                              todo: 'Não Iniciada',
                              in_progress: 'Em Execução',
                              waiting: 'Aguardando',
                              completed: 'Finalizada',
                              no_result: 'Sem Resultado',
                              no_show: 'No-show',
                              cancelled: 'Cancelada',
                            };

                            let activeBg = 'var(--adm-bg-input)';
                            let activeColor = 'var(--adm-text-muted)';
                            let activeBorder = 'var(--adm-border)';

                            if (isCurrent) {
                              if (statusKey === 'completed') {
                                activeBg = 'rgba(16, 185, 129, 0.15)';
                                activeColor = '#10B981';
                                activeBorder = 'rgba(16, 185, 129, 0.4)';
                              } else if (statusKey === 'in_progress') {
                                activeBg = 'rgba(var(--brand-rgb, 59, 130, 246), 0.15)';
                                activeColor = 'var(--brand, #3B82F6)';
                                activeBorder = 'rgba(var(--brand-rgb, 59, 130, 246), 0.4)';
                              } else {
                                activeBg = 'rgba(245, 158, 11, 0.15)';
                                activeColor = '#F59E0B';
                                activeBorder = 'rgba(245, 158, 11, 0.4)';
                              }
                            }

                            return (
                              <button
                                key={statusKey}
                                type="button"
                                onClick={() => handleTaskStageChange(task, statusKey)}
                                style={{
                                  display: 'inline-flex',
                                  alignItems: 'center',
                                  gap: '4px',
                                  padding: '4px 9px',
                                  borderRadius: '6px',
                                  border: `1px solid ${activeBorder}`,
                                  background: activeBg,
                                  color: activeColor,
                                  fontSize: '0.70rem',
                                  fontWeight: isCurrent ? 800 : 500,
                                  cursor: 'pointer',
                                  transition: 'background-color 0.12s ease, border-color 0.12s ease, color 0.12s ease, box-shadow 0.12s ease, opacity 0.12s ease, transform 0.12s ease',
                                }}
                              >
                                {isCurrent && statusKey === 'completed' && <CheckCircle2 size={11} />}
                                <span>{labels[statusKey]}</span>
                              </button>
                            );
                          })}
                        </div>

                        {/* Resolution / Feedback if completed */}
                        {task.resolution && (
                          <div style={{
                            background: 'rgba(16, 185, 129, 0.06)',
                            borderLeft: '3px solid #10B981',
                            padding: '6px 10px',
                            borderRadius: '0 6px 6px 0',
                            fontSize: '0.72rem',
                            color: 'var(--adm-text-title)',
                          }}>
                            <span style={{ fontWeight: 700, color: '#10B981', display: 'block', fontSize: '0.68rem', textTransform: 'uppercase' }}>
                              Registro de Conclusão / O que aconteceu:
                            </span>
                            {task.resolution}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {/* Tab 4: Vendas & Upsell (Serviços Adicionais, Caixa vs Previsto & Rentabilidade) */}
          {activeTab === 'commercial' && (() => {
            const baseContract = client.baseContractValue !== undefined ? client.baseContractValue : (client.dealValue || 0);
            // Sinal + entrada do CONTRATO (compoem o caixa); sem contrato, vale o que a ficha do cliente guardava
            const downPayment = contractCash && (contractCash.signal + contractCash.entry) > 0
              ? contractCash.signal + contractCash.entry
              : (client.contractDownPayment !== undefined ? client.contractDownPayment : (client.signalValue || (client.signalPaid ? baseContract * 0.3 : 0)));
            const installmentsRemaining = client.contractInstallmentsRemaining !== undefined ? client.contractInstallmentsRemaining : Math.max(0, baseContract - downPayment);
            const installmentsCount = client.contractInstallmentsCount || 10;
            const signalIsPaid = Boolean(client.signalPaid) || Boolean(contractCash && (contractCash.signal + contractCash.entry) > 0);

            const upsells = client.upsellSales || [];
            const totalUpsell = upsells.reduce((acc, u) => acc + (Number(u.value) || 0), 0);
            
            // Upsell breakdown
            const upsellAVista = upsells
              .filter(u => u.paymentType === 'a_vista' || u.paymentType === 'sinal' || (!u.paymentType && u.paymentStatus === 'pago'))
              .reduce((acc, u) => acc + (Number(u.value) || 0), 0);
            
            const upsellParcelado = upsells
              .filter(u => u.paymentType === 'parcelado' || (!u.paymentType && u.paymentStatus === 'parcelado'))
              .reduce((acc, u) => acc + (Number(u.value) || 0), 0);

            // Dinheiro em Caixa (Recebido: Sinal do Contrato Pago + Upsells Pagos/À Vista)
            // Com parcelas no financeiro vale o que foi realmente recebido; sem plano ainda, sinal + entrada do contrato
            const dinheiroCaixa = (contractCash?.hasReceivables ? contractCash.received : (signalIsPaid ? downPayment : 0)) + upsellAVista;

            // Dinheiro Previsto (A Receber: Restante Parcelado + Upsells Parcelados + Sinal se Pendente)
            const dinheiroPrevisto = (contractCash?.hasReceivables ? contractCash.pending : installmentsRemaining) + upsellParcelado + (!signalIsPaid ? downPayment : 0);

            // Rentabilidade Total
            const totalRentabilidade = baseContract + totalUpsell;
            const growthPercent = baseContract > 0 ? ((totalUpsell / baseContract) * 100).toFixed(1) : '0';

            return (
              <div style={{ flex: 1, display: 'flex', flexDirection: 'column', overflowY: 'auto', padding: '24px', gap: '20px' }}>
                
                {/* 1. 5 KPI CARDS BANNER */}
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(190px, 1fr))', gap: '12px' }}>
                  
                  {/* Card 1: Contrato Base */}
                  <div style={{
                    background: 'var(--adm-bg-card)',
                    border: '1px solid var(--adm-border)',
                    borderRadius: '12px',
                    padding: '14px',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: '4px',
                    boxShadow: '0 1px 3px rgba(0,0,0,0.04)',
                  }}>
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                      <span style={{ fontSize: '0.68rem', fontWeight: 700, color: 'var(--adm-text-muted)', textTransform: 'uppercase', letterSpacing: '0.04em' }}>
                        Contrato Base
                      </span>
                      <FileText size={15} color="var(--adm-accent)" />
                    </div>
                    <strong style={{ fontSize: '1.15rem', fontWeight: 800, color: 'var(--adm-text-title)', letterSpacing: '-0.3px' }}>
                      {new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(baseContract)}
                    </strong>
                    <div style={{ fontSize: '0.66rem', color: 'var(--adm-text-muted)', marginTop: '2px' }}>
                      Sinal + entrada: <strong style={{ color: signalIsPaid ? '#10B981' : '#F59E0B' }}>R$ {downPayment.toLocaleString('pt-BR')}</strong> ({signalIsPaid ? 'Pago' : 'Pendente'})
                    </div>
                  </div>

                  {/* Card 2: Serviços Extras / Upsell */}
                  <div style={{
                    background: 'var(--adm-bg-card)',
                    border: '1px solid var(--adm-border)',
                    borderRadius: '12px',
                    padding: '14px',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: '4px',
                    boxShadow: '0 1px 3px rgba(0,0,0,0.04)',
                  }}>
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                      <span style={{ fontSize: '0.68rem', fontWeight: 700, color: 'var(--adm-text-muted)', textTransform: 'uppercase', letterSpacing: '0.04em' }}>
                        Serviços Extras / Upsell
                      </span>
                      <Gem size={15} color="#059669" />
                    </div>
                    <strong style={{ fontSize: '1.15rem', fontWeight: 800, color: '#059669', letterSpacing: '-0.3px' }}>
                      +{new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(totalUpsell)}
                    </strong>
                    <div style={{ fontSize: '0.66rem', color: 'var(--adm-text-muted)', marginTop: '2px' }}>
                      <strong style={{ color: '#059669' }}>{upsells.length} serviços</strong> • +{growthPercent}% sobre base
                    </div>
                  </div>

                  {/* Card 3: Dinheiro em Caixa (Recebido) */}
                  <div style={{
                    background: 'linear-gradient(135deg, rgba(16, 185, 129, 0.12) 0%, rgba(5, 150, 105, 0.05) 100%)',
                    border: '1.5px solid rgba(16, 185, 129, 0.35)',
                    borderRadius: '12px',
                    padding: '14px',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: '4px',
                    boxShadow: '0 2px 6px rgba(16, 185, 129, 0.08)',
                  }}>
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                      <span style={{ fontSize: '0.68rem', fontWeight: 800, color: '#047857', textTransform: 'uppercase', letterSpacing: '0.04em', display: 'flex', alignItems: 'center', gap: '4px' }}>
                        <CheckCircle2 size={12} color="#047857" /> Dinheiro em Caixa
                      </span>
                      <span style={{ fontSize: '0.58rem', fontWeight: 800, background: '#10B981', color: '#FFF', padding: '1px 5px', borderRadius: '4px' }}>
                        RECEBIDO
                      </span>
                    </div>
                    <strong style={{ fontSize: '1.20rem', fontWeight: 900, color: '#047857', letterSpacing: '-0.3px' }}>
                      {new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(dinheiroCaixa)}
                    </strong>
                    <div style={{ fontSize: '0.66rem', color: '#059669', fontWeight: 600, marginTop: '2px' }}>
                      Sinal pago + Extras à vista
                    </div>
                  </div>

                  {/* Card 4: Dinheiro Previsto (A Receber) */}
                  <div style={{
                    background: 'linear-gradient(135deg, rgba(245, 158, 11, 0.12) 0%, rgba(217, 119, 6, 0.05) 100%)',
                    border: '1.5px solid rgba(245, 158, 11, 0.35)',
                    borderRadius: '12px',
                    padding: '14px',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: '4px',
                    boxShadow: '0 2px 6px rgba(245, 158, 11, 0.08)',
                  }}>
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                      <span style={{ fontSize: '0.68rem', fontWeight: 800, color: '#B45309', textTransform: 'uppercase', letterSpacing: '0.04em', display: 'flex', alignItems: 'center', gap: '4px' }}>
                        <Clock size={12} color="#B45309" /> Dinheiro Previsto
                      </span>
                      <span style={{ fontSize: '0.58rem', fontWeight: 800, background: '#F59E0B', color: '#FFF', padding: '1px 5px', borderRadius: '4px' }}>
                        A RECEBER
                      </span>
                    </div>
                    <strong style={{ fontSize: '1.20rem', fontWeight: 900, color: '#B45309', letterSpacing: '-0.3px' }}>
                      {new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(dinheiroPrevisto)}
                    </strong>
                    <div style={{ fontSize: '0.66rem', color: '#D97706', fontWeight: 600, marginTop: '2px' }}>
                      Restante parcelado + Extras a vencer
                    </div>
                  </div>

                  {/* Card 5: Rentabilidade Total */}
                  <div style={{
                    background: 'linear-gradient(135deg, rgba(212, 175, 55, 0.15) 0%, rgba(184, 134, 11, 0.05) 100%)',
                    border: '1.5px solid rgba(212, 175, 55, 0.4)',
                    borderRadius: '12px',
                    padding: '14px',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: '4px',
                    boxShadow: '0 2px 6px rgba(212, 175, 55, 0.1)',
                  }}>
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                      <span style={{ fontSize: '0.68rem', fontWeight: 800, color: '#92400E', textTransform: 'uppercase', letterSpacing: '0.04em' }}>
                        Rentabilidade Geral
                      </span>
                      <div style={{
                        width: '18px',
                        height: '18px',
                        borderRadius: '50%',
                        background: 'var(--adm-accent, #B8860B)',
                        color: 'var(--brand-on, #fff)',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        fontSize: '0.58rem',
                        fontWeight: 800,
                      }}>
                        $
                      </div>
                    </div>
                    <strong style={{ fontSize: '1.25rem', fontWeight: 900, color: '#92400E', letterSpacing: '-0.3px' }}>
                      {new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(totalRentabilidade)}
                    </strong>
                    <div style={{ fontSize: '0.66rem', color: '#B8860B', fontWeight: 600, marginTop: '2px' }}>
                      Receita total acumulada do negócio
                    </div>
                  </div>
                </div>

                {/* 2. Detalhamento Financeiro do Contrato Base */}
                <div style={{
                  background: 'var(--adm-bg-card)',
                  border: '1px solid var(--adm-border)',
                  borderRadius: '12px',
                  padding: '18px 20px',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '14px',
                }}>
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                    <div>
                      <h4 style={{ margin: 0, fontSize: '0.88rem', fontWeight: 800, color: 'var(--adm-text-title)' }}>
                        Estrutura de Pagamento do Contrato Base
                      </h4>
                      <p style={{ margin: '2px 0 0', fontSize: '0.72rem', color: 'var(--adm-text-muted)' }}>
                        Valores acordados no fechamento comercial: Entrada/Sinal e saldo parcelado
                      </p>
                    </div>
                    <div style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: '8px',
                      padding: '4px 10px',
                      borderRadius: '6px',
                      background: signalIsPaid ? 'rgba(16, 185, 129, 0.12)' : 'rgba(245, 158, 11, 0.12)',
                      border: `1px solid ${signalIsPaid ? '#10B981' : '#F59E0B'}40`,
                    }}>
                      <span style={{ fontSize: '0.72rem', fontWeight: 800, color: signalIsPaid ? '#10B981' : '#F59E0B', display: 'inline-flex', alignItems: 'center', gap: '4px' }}>
                        {signalIsPaid ? <><CheckCircle2 size={12} /> Sinal Quitado em Caixa</> : <><Clock size={12} /> Aguardando Sinal</>}
                      </span>
                    </div>
                  </div>

                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: '12px' }}>
                    {/* Valor Contrato Base */}
                    <div style={{ background: 'var(--adm-bg-input)', padding: '10px 14px', borderRadius: '8px', border: '1px solid var(--adm-border)' }}>
                      <span style={{ fontSize: '0.68rem', color: 'var(--adm-text-muted)', fontWeight: 600, display: 'block' }}>Contrato Base Fechado</span>
                      <strong style={{ fontSize: '0.94rem', color: 'var(--adm-text-title)' }}>
                        {new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(baseContract)}
                      </strong>
                    </div>

                    {/* Sinal / Entrada */}
                    <div style={{ background: 'var(--adm-bg-input)', padding: '10px 14px', borderRadius: '8px', border: '1px solid var(--adm-border)' }}>
                      <span style={{ fontSize: '0.68rem', color: 'var(--adm-text-muted)', fontWeight: 600, display: 'block' }}>Sinal / Entrada</span>
                      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginTop: '2px' }}>
                        <strong style={{ fontSize: '0.94rem', color: signalIsPaid ? '#10B981' : 'var(--adm-text-title)' }}>
                          {new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(downPayment)}
                        </strong>
                        <span style={{
                          fontSize: '0.60rem',
                          fontWeight: 700,
                          padding: '2px 6px',
                          borderRadius: '4px',
                          background: signalIsPaid ? 'rgba(16, 185, 129, 0.15)' : 'rgba(245, 158, 11, 0.15)',
                          color: signalIsPaid ? '#10B981' : '#F59E0B',
                        }}>
                          {signalIsPaid ? 'EM CAIXA' : 'PENDENTE'}
                        </span>
                      </div>
                    </div>

                    {/* Saldo Restante Parcelado */}
                    <div style={{ background: 'var(--adm-bg-input)', padding: '10px 14px', borderRadius: '8px', border: '1px solid var(--adm-border)' }}>
                      <span style={{ fontSize: '0.68rem', color: 'var(--adm-text-muted)', fontWeight: 600, display: 'block' }}>Saldo Restante ({installmentsCount}x)</span>
                      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginTop: '2px' }}>
                        <strong style={{ fontSize: '0.94rem', color: '#F59E0B' }}>
                          {new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(installmentsRemaining)}
                        </strong>
                        <span style={{ fontSize: '0.66rem', color: 'var(--adm-text-muted)', fontWeight: 600 }}>
                          {installmentsCount > 0 ? `${installmentsCount}x de R$ ${(installmentsRemaining / installmentsCount).toFixed(2)}` : 'À vista'}
                        </span>
                      </div>
                    </div>
                  </div>
                </div>

                {/* 3. Lista de Serviços Extras (Upsells) */}
                <div style={{
                  background: 'var(--adm-bg-card)',
                  border: '1px solid var(--adm-border)',
                  borderRadius: '12px',
                  padding: '20px',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '16px',
                }}>
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '10px' }}>
                    <div>
                      <h3 style={{ margin: 0, fontSize: '0.94rem', fontWeight: 800, color: 'var(--adm-text-title)' }}>
                        Serviços Adicionais e Opcionais Contratados (Upsells)
                      </h3>
                      <p style={{ margin: '3px 0 0 0', fontSize: '0.74rem', color: 'var(--adm-text-muted)' }}>
                        Itens comercializados no pós-venda (foto/vídeo extra, coreografia, open bar, cabines 360, etc.)
                      </p>
                    </div>

                    <button
                      type="button"
                      onClick={() => {
                        setUpsellTitle('');
                        setUpsellValue('');
                        setUpsellNotes('');
                        setUpsellDate(new Date().toISOString().split('T')[0]);
                        setUpsellPaymentMethod('PIX');
                        setUpsellPaymentStatus('pago');
                        setUpsellPaymentType('a_vista');
                        setUpsellInstallmentsCount(1);
                        setUpsellCategory('foto_video');
                        setUpsellResponsibleId(collaborators[0]?.id || '');
                        setIsUpsellModalOpen(true);
                      }}
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        gap: '6px',
                        padding: '8px 14px',
                        borderRadius: '8px',
                        border: 'none',
                        backgroundColor: '#10B981',
                        color: '#FFF',
                        fontSize: '0.78rem',
                        fontWeight: 800,
                        cursor: 'pointer',
                        boxShadow: '0 2px 8px rgba(16, 185, 129, 0.25)',
                      }}
                    >
                      <Plus size={14} />
                      <span>Registrar Venda Adicional / Upsell</span>
                    </button>
                  </div>

                  {upsells.length === 0 ? (
                    <div style={{
                      border: '1.5px dashed var(--adm-border)',
                      borderRadius: '10px',
                      padding: '36px 20px',
                      textAlign: 'center',
                      color: 'var(--adm-text-muted)',
                      display: 'flex',
                      flexDirection: 'column',
                      alignItems: 'center',
                      gap: '8px',
                    }}>
                      <ShoppingBag size={30} style={{ opacity: 0.35 }} />
                      <span style={{ fontSize: '0.82rem', fontWeight: 600 }}>Nenhuma venda adicional ou upsell registrada ainda.</span>
                      <span style={{ fontSize: '0.72rem' }}>Clique no botão acima para adicionar itens extras e opcionais deste cliente.</span>
                    </div>
                  ) : (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                      {upsells.map(sale => {
                        const catConfig = UPSELL_CATEGORIES[sale.category] || UPSELL_CATEGORIES.outro;
                        const isAVista = sale.paymentType === 'a_vista' || sale.paymentType === 'sinal' || (!sale.paymentType && sale.paymentStatus === 'pago');

                        return (
                          <div
                            key={sale.id}
                            style={{
                              display: 'flex',
                              alignItems: 'center',
                              justifyContent: 'space-between',
                              padding: '12px 14px',
                              borderRadius: '8px',
                              background: 'var(--adm-bg-input, #F8FAFC)',
                              border: '1px solid var(--adm-border)',
                              gap: '12px',
                              flexWrap: 'wrap',
                            }}
                          >
                            <div style={{ display: 'flex', alignItems: 'center', gap: '10px', minWidth: '200px', flex: 1 }}>
                              <div style={{
                                width: '32px',
                                height: '32px',
                                borderRadius: '8px',
                                background: catConfig.bg,
                                color: catConfig.color,
                                display: 'flex',
                                alignItems: 'center',
                                justifyContent: 'center',
                                flexShrink: 0,
                              }}>
                                <Gem size={15} />
                              </div>
                              <div style={{ display: 'flex', flexDirection: 'column', gap: '2px' }}>
                                <strong style={{ fontSize: '0.82rem', color: 'var(--adm-text-title)' }}>
                                  {sale.title}
                                </strong>
                                <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' }}>
                                  <span style={{
                                    fontSize: '0.58rem',
                                    fontWeight: 700,
                                    padding: '1px 6px',
                                    borderRadius: '999px',
                                    background: catConfig.bg,
                                    color: catConfig.color,
                                    border: `1px solid ${catConfig.color}40`,
                                  }}>
                                    {catConfig.label.toUpperCase()}
                                  </span>

                                  {/* Payment Type Badge */}
                                  <span style={{
                                    fontSize: '0.58rem',
                                    fontWeight: 800,
                                    padding: '1px 6px',
                                    borderRadius: '999px',
                                    background: isAVista ? 'rgba(16, 185, 129, 0.12)' : 'rgba(245, 158, 11, 0.12)',
                                    color: isAVista ? '#059669' : '#D97706',
                                    border: `1px solid ${isAVista ? '#10B981' : '#F59E0B'}40`,
                                  }}>
                                    {sale.paymentType === 'sinal' ? 'SINAL' : isAVista ? 'À VISTA (EM CAIXA)' : `PARCELADO ${sale.installmentsCount ? `(${sale.installmentsCount}X)` : ''}`}
                                  </span>

                                  {sale.paymentMethod && (
                                    <span style={{ fontSize: '0.66rem', color: 'var(--adm-text-muted)' }}>
                                      • {sale.paymentMethod}
                                    </span>
                                  )}
                                  {sale.responsibleName && (
                                    <span style={{ fontSize: '0.66rem', color: 'var(--adm-text-muted)' }}>
                                      • Vendedor: <strong style={{ color: 'var(--adm-text-body)' }}>{sale.responsibleName}</strong>
                                    </span>
                                  )}
                                  {sale.saleDate && (
                                    <span style={{ fontSize: '0.66rem', color: 'var(--adm-text-muted)' }}>
                                      • {new Date(sale.saleDate + 'T00:00:00').toLocaleDateString('pt-BR')}
                                      {sale.saleTime ? ` às ${sale.saleTime}` : sale.createdAt ? ` às ${new Date(sale.createdAt).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}` : ''}
                                    </span>
                                  )}
                                </div>
                                {sale.notes && (
                                  <span style={{ fontSize: '0.68rem', color: 'var(--adm-text-muted)', marginTop: '2px' }}>
                                    Obs: {sale.notes}
                                  </span>
                                )}
                              </div>
                            </div>

                            <div style={{ display: 'flex', alignItems: 'center', gap: '14px', flexShrink: 0 }}>
                              <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-end' }}>
                                <span style={{ fontSize: '0.90rem', fontWeight: 800, color: '#047857' }}>
                                  +{new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(sale.value)}
                                </span>
                                <span style={{
                                  fontSize: '0.56rem',
                                  fontWeight: 700,
                                  padding: '1px 5px',
                                  borderRadius: '4px',
                                  background: sale.paymentStatus === 'pago' ? 'rgba(16, 185, 129, 0.12)' : 'rgba(245, 158, 11, 0.12)',
                                  color: sale.paymentStatus === 'pago' ? '#10B981' : '#F59E0B',
                                  textTransform: 'uppercase',
                                }}>
                                  {sale.paymentStatus || 'pago'}
                                </span>
                              </div>

                              <button
                                type="button"
                                onClick={() => setUpsellToDelete(sale)}
                                title="Excluir venda de serviço"
                                style={{
                                  background: 'transparent',
                                  border: 'none',
                                  color: 'var(--adm-text-muted)',
                                  cursor: 'pointer',
                                  padding: '4px',
                                  borderRadius: '4px',
                                  display: 'flex',
                                  alignItems: 'center',
                                  justifyContent: 'center',
                                }}
                                onMouseEnter={(e) => e.currentTarget.style.color = '#EF4444'}
                                onMouseLeave={(e) => e.currentTarget.style.color = 'var(--adm-text-muted)'}
                              >
                                <Trash2 size={14} />
                              </button>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              </div>
            );
          })()}

          {/* Tab 5: Documentos & Anexos */}
          {activeTab === 'documents' && (
            <div style={{ flex: 1, padding: '24px', display: 'flex', flexDirection: 'column', gap: '16px', overflowY: 'auto' }}>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                <div>
                  <h3 style={{ margin: 0, fontSize: '0.92rem', fontWeight: 800, color: 'var(--adm-text-title)' }}>
                    Documentos e Contratos Anexados
                  </h3>
                  <p style={{ margin: 0, fontSize: '0.76rem', color: 'var(--adm-text-muted)' }}>
                    Armazenamento seguro de contratos, comprovantes e anexos operacionais
                  </p>
                </div>

                <button
                  type="button"
                  onClick={() => setIsDocModalOpen(true)}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: '6px',
                    padding: '8px 14px',
                    borderRadius: '8px',
                    border: 'none',
                    backgroundColor: 'var(--adm-accent, #B8860B)',
                    color: 'var(--brand-on, #fff)',
                    fontSize: '0.76rem',
                    fontWeight: 700,
                    cursor: 'pointer',
                  }}
                >
                  <Plus size={14} />
                  <span>Anexar Documento</span>
                </button>
              </div>

              {(client.documents || []).length === 0 ? (
                <div style={{
                  background: 'var(--adm-bg-card)',
                  border: '1px dashed var(--adm-border)',
                  borderRadius: '12px',
                  padding: '40px 20px',
                  textAlign: 'center',
                  color: 'var(--adm-text-muted)',
                }}>
                  <FileText size={32} style={{ opacity: 0.4, marginBottom: '8px' }} />
                  <p style={{ margin: 0, fontSize: '0.82rem' }}>Nenhum documento anexado ainda.</p>
                </div>
              ) : (
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(240px, 1fr))', gap: '12px' }}>
                  {(client.documents || []).map(doc => (
                    <div
                      key={doc.id}
                      style={{
                        background: 'var(--adm-bg-card)',
                        border: '1px solid var(--adm-border)',
                        borderRadius: '10px',
                        padding: '12px 14px',
                        display: 'flex',
                        flexDirection: 'column',
                        gap: '6px',
                      }}
                    >
                      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                        <FileText size={16} color="var(--adm-accent)" />
                        <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                          <span style={{ fontSize: '0.64rem', color: 'var(--adm-text-muted)' }}>{doc.fileSize || 'Documento'}</span>
                          {(doc.fileUrl || doc.url) && (doc.fileUrl || doc.url) !== '#' && (
                            <a
                              href={doc.fileUrl || doc.url}
                              target="_blank"
                              rel="noopener noreferrer"
                              title="Abrir / Baixar arquivo"
                              style={{ color: 'var(--adm-accent)', display: 'inline-flex', alignItems: 'center' }}
                            >
                              <ExternalLink size={13} />
                            </a>
                          )}
                        </div>
                      </div>
                      <strong style={{ fontSize: '0.78rem', color: 'var(--adm-text-title)' }}>{doc.title}</strong>
                      <span style={{ fontSize: '0.68rem', color: 'var(--adm-text-muted)' }}>
                        {doc.type === 'contract' ? 'Contrato' : doc.type === 'receipt' ? 'Comprovante' : doc.type === 'amendment' ? 'Aditivo' : doc.type === 'id_document' ? 'Doc. Pessoal' : 'Anexo'} • {new Date(doc.uploadedAt).toLocaleDateString('pt-BR')}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      </div>

      {/* ── Document Upload Modal ── */}
      {isDocModalOpen && (
        <div style={{
          position: 'fixed',
          inset: 0,
          background: 'rgba(0,0,0,0.75)',
          backdropFilter: 'blur(4px)',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          zIndex: 1100,
          padding: '20px',
        }}>
          <form onSubmit={handleAddDocument} style={{
            background: 'var(--adm-bg-card)',
            border: '1px solid var(--adm-border)',
            borderRadius: '16px',
            width: '100%',
            maxWidth: '440px',
            padding: '24px',
            display: 'flex',
            flexDirection: 'column',
            gap: '16px',
          }}>
            <h3 style={{ margin: 0, fontSize: '1.05rem', fontWeight: 800, color: 'var(--adm-text-title)' }}>
              Anexar Documento ao Cliente
            </h3>

            <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
              <label style={{ fontSize: '0.76rem', fontWeight: 700, color: 'var(--adm-text-muted)' }}>Título do Documento</label>
              <input
                type="text"
                value={docTitle}
                onChange={(e) => setDocTitle(e.target.value)}
                placeholder="Ex: Contrato Assinado, Comprovante de Entrada..."
                required
                style={{
                  background: 'var(--adm-bg-input)',
                  border: '1px solid var(--adm-border)',
                  borderRadius: '8px',
                  padding: '8px 12px',
                  color: 'var(--adm-text-title)',
                  fontSize: '0.82rem',
                }}
              />
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
              <label style={{ fontSize: '0.76rem', fontWeight: 700, color: 'var(--adm-text-muted)' }}>Tipo de Documento</label>
              <Select
                value={docType}
                onChange={(e) => setDocType(e.target.value as any)}
                style={cardSelectStyle}
              >
                <option value="contract">Contrato</option>
                <option value="amendment">Aditivo Contratual</option>
                <option value="receipt">Comprovante de Pagamento</option>
                <option value="id_document">Documento Pessoal</option>
                <option value="other">Outro / Layout / Anexo</option>
              </Select>
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
              <label style={{ fontSize: '0.76rem', fontWeight: 700, color: 'var(--adm-text-muted)' }}>Upload do Arquivo *</label>
              <DocumentFileUploadZone
                fileUrl={docFileUrl}
                fileSize={docFileSize}
                fileName={docFileName}
                onUploadingChange={setIsDocUploading}
                onUploaded={({ url, fileName, fileSize, sizeBytes }) => {
                  setDocFileUrl(url);
                  setDocFileName(fileName);
                  setDocFileSize(fileSize);
                  setDocSizeBytes(sizeBytes);
                  if (!docTitle.trim()) {
                    setDocTitle(fileName.replace(/\.[^/.]+$/, ''));
                  }
                }}
                onClear={() => {
                  setDocFileUrl('');
                  setDocFileName('');
                  setDocFileSize('');
                  setDocSizeBytes(undefined);
                }}
              />
            </div>

            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '10px', marginTop: '8px' }}>
              <button
                type="button"
                onClick={() => setIsDocModalOpen(false)}
                style={{
                  background: 'transparent',
                  border: 'none',
                  color: 'var(--adm-text-muted)',
                  fontSize: '0.80rem',
                  fontWeight: 600,
                  cursor: 'pointer',
                }}
              >
                Cancelar
              </button>
              <button
                type="submit"
                disabled={isDocUploading || !docFileUrl || !docTitle.trim()}
                style={{
                  background: 'var(--adm-accent, #B8860B)',
                  border: 'none',
                  color: 'var(--brand-on, #fff)',
                  borderRadius: '8px',
                  padding: '8px 18px',
                  fontSize: '0.80rem',
                  fontWeight: 700,
                  cursor: (isDocUploading || !docFileUrl || !docTitle.trim()) ? 'not-allowed' : 'pointer',
                  opacity: (isDocUploading || !docFileUrl || !docTitle.trim()) ? 0.55 : 1,
                }}
              >
                {isDocUploading ? 'Enviando...' : 'Salvar Anexo'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* ── Client Task Detail Modal (Create / Edit) ── */}
      <AdminTaskDetailModal
        isOpen={isTaskModalOpen}
        onClose={() => {
          setIsTaskModalOpen(false);
          setEditingTask(null);
        }}
        task={editingTask}
        initialClientId={client.id}
        initialLeadId={client.commercialLeadId || undefined}
      />

      {/* ── Task Completion Feedback Modal ── */}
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

      {/* ── Confirm Task Deletion Modal ── */}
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
        message={`Deseja realmente excluir a tarefa "${taskToDelete?.title}"?`}
        confirmText="Sim, Excluir"
        cancelText="Cancelar"
        danger={true}
      />

      {/* ── Confirm Delete Client Modal ── */}
      <AdminConfirmModal
        isOpen={isDeleting}
        onClose={() => setIsDeleting(false)}
        onConfirm={() => {
          deleteClient(client.id);
          setIsDeleting(false);
          onClose();
        }}
        title="Excluir Cliente"
        message={`Deseja realmente remover o cliente "${client.birthdayPersonName || client.name}" (${client.code}) do sistema de Pós-Venda? Esta ação não pode ser desfeita.`}
        confirmText="Sim, Excluir Cliente"
        cancelText="Cancelar"
        danger={true}
      />

      {/* ── Confirm Delete Upsell Sale Modal ── */}
      <AdminConfirmModal
        isOpen={!!upsellToDelete}
        onClose={() => setUpsellToDelete(null)}
        onConfirm={() => {
          if (upsellToDelete) {
            deleteClientUpsellSale(client.id, upsellToDelete.id);
            setUpsellToDelete(null);
          }
        }}
        title="Excluir Venda de Serviço"
        message={`Deseja realmente remover o serviço extra "${upsellToDelete?.title}" (${upsellToDelete ? new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(upsellToDelete.value) : ''})? O valor total do contrato será recalculado automaticamente.`}
        confirmText="Sim, Excluir Serviço"
        cancelText="Cancelar"
        danger={true}
      />

      {/* ── Create Upsell Sale Modal ── */}
      {isUpsellModalOpen && (
        <div style={{
          position: 'fixed',
          inset: 0,
          background: 'rgba(0,0,0,0.75)',
          backdropFilter: 'blur(4px)',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          zIndex: 1100,
          padding: '20px',
        }}>
          <form onSubmit={handleCreateUpsellSale} style={{
            background: 'var(--adm-bg-card)',
            border: '1px solid var(--adm-border)',
            borderRadius: '16px',
            width: '100%',
            maxWidth: '520px',
            padding: '24px',
            display: 'flex',
            flexDirection: 'column',
            gap: '16px',
            maxHeight: '90vh',
            overflowY: 'auto',
          }}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                <div style={{
                  width: '32px',
                  height: '32px',
                  borderRadius: '8px',
                  background: 'rgba(16, 185, 129, 0.12)',
                  color: '#10B981',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                }}>
                  <Gem size={18} />
                </div>
                <div>
                  <h3 style={{ margin: 0, fontSize: '1.05rem', fontWeight: 800, color: 'var(--adm-text-title)' }}>
                    Registrar Venda Adicional / Upsell
                  </h3>
                  <span style={{ fontSize: '0.72rem', color: 'var(--adm-text-muted)' }}>
                    Cliente: {client.birthdayPersonName || client.name} ({client.code})
                  </span>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setIsUpsellModalOpen(false)}
                style={{ background: 'transparent', border: 'none', color: 'var(--adm-text-muted)', cursor: 'pointer', padding: 0 }}
              >
                <X size={18} />
              </button>
            </div>

            {/* Título do Serviço */}
            <div style={{ display: 'flex', flexDirection: 'column', gap: '5px' }}>
              <label style={{ fontSize: '0.76rem', fontWeight: 700, color: 'var(--adm-text-title)' }}>
                Item / Serviço Contratado *
              </label>
              <CatalogField live area="pos_venda" venueId={client.venueId} value={upsellTitle} itemId={upsellItemId} qty={upsellQty}
                placeholder="Ex: Cabine 360 Graus, Coreografia Especial, Open Bar..." style={{
                  background: 'var(--adm-bg-input)',
                  border: '1px solid var(--adm-border)',
                  borderRadius: '8px',
                  padding: '9px 12px',
                  color: 'var(--adm-text-title)',
                  fontSize: '0.82rem',
                }} 
                onText={text => { setUpsellTitle(text); setUpsellItemId(null); }}
                onPick={(item, qty) => { setUpsellTitle(item.name); setUpsellItemId(item.id); setUpsellQty(qty); const v = catalogValue(item, qty); setUpsellValue(v ? String(v) : ''); }}
              />
            </div>

            {/* Categoria & Valor */}
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px' }}>
              <div style={{ display: 'flex', flexDirection: 'column', gap: '5px' }}>
                <label style={{ fontSize: '0.76rem', fontWeight: 700, color: 'var(--adm-text-title)' }}>
                  Categoria *
                </label>
                <Select
                  value={upsellCategory}
                  onChange={(e) => setUpsellCategory(e.target.value)}
                  style={{
                    background: 'var(--adm-bg-input)',
                    border: '1px solid var(--adm-border)',
                    borderRadius: '8px',
                    padding: '9px 10px',
                    color: 'var(--adm-text-title)',
                    fontSize: '0.82rem',
                    cursor: 'pointer',
                  }}
                >
                  <option value="foto_video">Foto & Vídeo</option>
                  <option value="atracoes">Atrações & Shows</option>
                  <option value="bar_bebidas">Bebidas & Bar</option>
                  <option value="decoracao">Decoração & Efeitos</option>
                  <option value="estrutura">Estrutura & Horas Extras</option>
                  <option value="alimentacao">Gastronomia & Extras</option>
                  <option value="outro">Outro Serviço</option>
                </Select>
              </div>

              <div style={{ display: 'flex', flexDirection: 'column', gap: '5px' }}>
                <label style={{ fontSize: '0.76rem', fontWeight: 700, color: 'var(--adm-text-title)' }}>
                  Valor da Venda (R$) *
                </label>
                <input
                  type="number"
                  step="0.01"
                  min="0"
                  value={upsellValue}
                  onChange={(e) => setUpsellValue(e.target.value)}
                  placeholder="0,00"
                  required
                  style={{
                    background: 'var(--adm-bg-input)',
                    border: '1px solid var(--adm-border)',
                    borderRadius: '8px',
                    padding: '9px 12px',
                    color: 'var(--adm-text-title)',
                    fontSize: '0.82rem',
                    fontWeight: 700,
                  }}
                />
              </div>
            </div>

            {/* Data, Horário & Tipo de Pagamento */}
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 0.75fr 1.2fr', gap: '10px' }}>
              <div style={{ display: 'flex', flexDirection: 'column', gap: '5px' }}>
                <label style={{ fontSize: '0.76rem', fontWeight: 700, color: 'var(--adm-text-title)' }}>
                  Data da Venda *
                </label>
                <DateField
                  value={upsellDate}
                  onChange={(e) => setUpsellDate(e.target.value)}
                  required
                  style={{
                    background: 'var(--adm-bg-input)',
                    border: '1px solid var(--adm-border)',
                    borderRadius: '8px',
                    padding: '8px 10px',
                    color: 'var(--adm-text-title)',
                    fontSize: '0.80rem',
                  }}
                />
              </div>

              <div style={{ display: 'flex', flexDirection: 'column', gap: '5px' }}>
                <label style={{ fontSize: '0.76rem', fontWeight: 700, color: 'var(--adm-text-title)' }}>
                  Horário *
                </label>
                <input
                  type="time"
                  value={upsellTime}
                  onChange={(e) => setUpsellTime(e.target.value)}
                  required
                  style={{
                    background: 'var(--adm-bg-input)',
                    border: '1px solid var(--adm-border)',
                    borderRadius: '8px',
                    padding: '8px 10px',
                    color: 'var(--adm-text-title)',
                    fontSize: '0.80rem',
                  }}
                />
              </div>

              <div style={{ display: 'flex', flexDirection: 'column', gap: '5px' }}>
                <label style={{ fontSize: '0.76rem', fontWeight: 700, color: 'var(--adm-text-title)' }}>
                  Tipo / Condição *
                </label>
                <div style={{ display: 'flex', gap: '6px' }}>
                  <Select
                    value={upsellPaymentType}
                    onChange={(e) => {
                      const newType = e.target.value as 'a_vista' | 'parcelado' | 'sinal';
                      setUpsellPaymentType(newType);
                      if (newType === 'a_vista' || newType === 'sinal') {
                        setUpsellPaymentStatus('pago');
                      } else {
                        setUpsellPaymentStatus('parcelado');
                      }
                    }}
                    style={{
                      flex: 1,
                      background: 'var(--adm-bg-input)',
                      border: '1px solid var(--adm-border)',
                      borderRadius: '8px',
                      padding: '8px 10px',
                      color: 'var(--adm-text-title)',
                      fontSize: '0.80rem',
                      cursor: 'pointer',
                      fontWeight: 700,
                    }}
                  >
                    <option value="a_vista">À Vista (Em Caixa)</option>
                    <option value="sinal">Sinal / Entrada</option>
                    <option value="parcelado">Parcelado (A Receber)</option>
                  </Select>

                  {upsellPaymentType === 'parcelado' && (
                    <Select
                      value={upsellInstallmentsCount}
                      onChange={(e) => setUpsellInstallmentsCount(Number(e.target.value) || 1)}
                      style={{
                        width: '70px',
                        background: 'var(--adm-bg-input)',
                        border: '1px solid var(--adm-border)',
                        borderRadius: '8px',
                        padding: '8px 6px',
                        color: 'var(--adm-text-title)',
                        fontSize: '0.80rem',
                        cursor: 'pointer',
                        fontWeight: 700,
                      }}
                    >
                      {[2,3,4,5,6,7,8,9,10,12,15,18,24].map(n => (
                        <option key={n} value={n}>{n}x</option>
                      ))}
                    </Select>
                  )}
                </div>
              </div>
            </div>

            {/* Forma de Pagamento & Status */}
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px' }}>
              <div style={{ display: 'flex', flexDirection: 'column', gap: '5px' }}>
                <label style={{ fontSize: '0.76rem', fontWeight: 700, color: 'var(--adm-text-title)' }}>
                  Forma de Pagamento
                </label>
                <Select
                  value={upsellPaymentMethod}
                  onChange={(e) => setUpsellPaymentMethod(e.target.value)}
                  style={{
                    background: 'var(--adm-bg-input)',
                    border: '1px solid var(--adm-border)',
                    borderRadius: '8px',
                    padding: '8px 10px',
                    color: 'var(--adm-text-title)',
                    fontSize: '0.80rem',
                    cursor: 'pointer',
                  }}
                >
                  <option value="PIX">PIX</option>
                  <option value="Cartão de Crédito">Cartão de Crédito</option>
                  <option value="Cartão Parcelado">Cartão Parcelado</option>
                  <option value="Boleto Bancário">Boleto Bancário</option>
                  <option value="Transferência / Ted">Transferência / Ted</option>
                  <option value="Dinheiro">Dinheiro</option>
                  <option value="Outro">Outro</option>
                </Select>
              </div>

              <div style={{ display: 'flex', flexDirection: 'column', gap: '5px' }}>
                <label style={{ fontSize: '0.76rem', fontWeight: 700, color: 'var(--adm-text-title)' }}>
                  Status do Pagamento
                </label>
                <Select
                  value={upsellPaymentStatus}
                  onChange={(e) => setUpsellPaymentStatus(e.target.value as any)}
                  style={{
                    background: 'var(--adm-bg-input)',
                    border: '1px solid var(--adm-border)',
                    borderRadius: '8px',
                    padding: '8px 10px',
                    color: 'var(--adm-text-title)',
                    fontSize: '0.80rem',
                    cursor: 'pointer',
                  }}
                >
                  <option value="pago">Pago / Quitado</option>
                  <option value="pendente">Pendente / A Cobrar</option>
                  <option value="parcelado">Parcelado</option>
                </Select>
              </div>
            </div>

            {/* Responsável */}
            <div style={{ display: 'flex', flexDirection: 'column', gap: '5px' }}>
              <label style={{ fontSize: '0.76rem', fontWeight: 700, color: 'var(--adm-text-title)' }}>
                Vendedor / Responsável
              </label>
              <Select
                value={upsellResponsibleId}
                onChange={(e) => setUpsellResponsibleId(e.target.value)}
                style={{
                  background: 'var(--adm-bg-input)',
                  border: '1px solid var(--adm-border)',
                  borderRadius: '8px',
                  padding: '8px 10px',
                  color: 'var(--adm-text-title)',
                  fontSize: '0.80rem',
                  cursor: 'pointer',
                }}
              >
                <option value="">Selecione o colaborador...</option>
                {collaborators.map(c => (
                  <option key={c.id} value={c.id}>{c.name} ({c.role})</option>
                ))}
              </Select>
            </div>

            {/* Observações */}
            <div style={{ display: 'flex', flexDirection: 'column', gap: '5px' }}>
              <label style={{ fontSize: '0.76rem', fontWeight: 700, color: 'var(--adm-text-title)' }}>
                Observações / Detalhes Contratuais (Opcional)
              </label>
              <textarea
                value={upsellNotes}
                onChange={(e) => setUpsellNotes(e.target.value)}
                placeholder="Ex: Incluso 3 horas de operação com 2 monitores e adereços..."
                rows={2}
                style={{
                  background: 'var(--adm-bg-input)',
                  border: '1px solid var(--adm-border)',
                  borderRadius: '8px',
                  padding: '8px 12px',
                  color: 'var(--adm-text-title)',
                  fontSize: '0.80rem',
                  resize: 'none',
                  fontFamily: 'inherit',
                }}
              />
            </div>

            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '10px', marginTop: '6px' }}>
              <button
                type="button"
                onClick={() => setIsUpsellModalOpen(false)}
                style={{
                  background: 'transparent',
                  border: 'none',
                  color: 'var(--adm-text-muted)',
                  fontSize: '0.80rem',
                  fontWeight: 600,
                  cursor: 'pointer',
                }}
              >
                Cancelar
              </button>
              <button
                type="submit"
                style={{
                  background: '#10B981',
                  border: 'none',
                  color: '#FFF',
                  borderRadius: '8px',
                  padding: '9px 20px',
                  fontSize: '0.80rem',
                  fontWeight: 800,
                  cursor: 'pointer',
                  boxShadow: '0 2px 8px rgba(16, 185, 129, 0.3)',
                }}
              >
                Salvar Venda Adicional
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
