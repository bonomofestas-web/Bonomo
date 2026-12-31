import { toast } from 'sonner';
import { callShareOf, callSharePatch, callScopeOf, type CallShare } from '../../utils/callSharing';
import { CallSharePicker } from './calls/CallSharePicker';
import { SmartVenueLogo } from '../common/SmartVenueLogo';
import { callApi } from '../../services/callService';
import { Select, Switch } from '../ui';
import React, { useState, useEffect, useMemo, useRef } from 'react';
import { 
  ArrowLeft, Compass, PhoneCall, FileText,
  Plus, Trash2, Tag,
  QrCode, RefreshCw, CheckCircle2, Smartphone, Building2,
  Check, AlertTriangle, ShieldCheck, Target, Users, Crown, Layers,
  ChevronDown, Lock
} from 'lucide-react';
import { useAdminState } from '../../context/AdminStateContext';
import { uazapiService, PAUSED_SESSION_MSG } from '../../services/uazapiService';
import { AdminAddSubSourceModal } from './AdminAddSubSourceModal';
import { AdminWhatsAppConnectModal } from './AdminWhatsAppConnectModal';
import { isFinanceSource } from '../../utils/financeSource';
import { AdminSourceFunnelSelectModal } from './AdminSourceFunnelSelectModal';
import { formatPhone } from '../../utils/phoneFormatter';
import type { Source, SourceType, FormField, WhatsAppSubSource } from '../../types/sources';
import { buildFormFieldCatalog, normalizeFormFields } from '../../utils/formSource';
import { AdminFormFieldsBuilder } from './AdminFormFieldsBuilder';

interface AdminSourceEditorViewProps {
  sourceToEdit?: Source | null;
  onBack: () => void;
  onSaved: () => void;
}

const DEFAULT_FORM_FIELDS: FormField[] = [
  { id: 'name', label: 'Nome Completo', type: 'text', required: true, placeholder: 'Ex: Maria Silva' },
  { id: 'phone', label: 'WhatsApp', type: 'phone', required: true, placeholder: '(21) 99999-9999' },
  { id: 'eventDate', label: 'Data Prevista do Evento', type: 'date', required: false },
  { id: 'guestsCount', label: 'Estimativa de Convidados', type: 'number', required: false, placeholder: 'Ex: 150' },
  { id: 'notes', label: 'Observações / Como nos conheceu?', type: 'textarea', required: false, placeholder: 'Conte-nos um pouco sobre a sua festa...' },
];

export const AdminSourceEditorView: React.FC<AdminSourceEditorViewProps> = ({
  sourceToEdit,
  onBack,
  onSaved,
}) => {
  const { 
    sources, 
    venues, 
    funnels, 
    leads, 
    activeVenueId, 
    addSource, 
    updateSource, 
    deleteSource, 
    updateLeadData,
    updateFunnel, 
  } = useAdminState();

  // Active Source ID being edited (allows staying in edit view after creating to connect immediately)
  const [currentSourceId, setCurrentSourceId] = useState<string | null>(sourceToEdit?.id || null);
  const isEditMode = Boolean(currentSourceId || sourceToEdit);

  // General Fields
  const [name, setName] = useState('');
  const [venueId, setVenueId] = useState('');
  const [type, setType] = useState<SourceType>('whatsapp_api');
  const [funnelId, setFunnelId] = useState('');
  // Funis (esteiras) alem do de origem que podem responder o cliente por este numero
  const [status, setStatus] = useState<'active' | 'inactive'>('active');
  const [callsEnabled, setCallsEnabled] = useState(true);

  // Custom Dropdowns States & Refs (Modern UX without unnecessary modals)
  const [isVenueDropdownOpen, setIsVenueDropdownOpen] = useState(false);
  const [isFunnelDropdownOpen, setIsFunnelDropdownOpen] = useState(false);
  const venueDropdownRef = useRef<HTMLDivElement>(null);
  const funnelDropdownRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (venueDropdownRef.current && !venueDropdownRef.current.contains(e.target as Node)) {
        setIsVenueDropdownOpen(false);
      }
      if (funnelDropdownRef.current && !funnelDropdownRef.current.contains(e.target as Node)) {
        setIsFunnelDropdownOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  // WhatsApp Specifics
  const [whatsappInstanceId, setWhatsappInstanceId] = useState('');
  const [subSources, setSubSources] = useState<WhatsAppSubSource[]>([]);
  // Negócios em que o número também liga: padrão nenhum; só o que o Master marcar
  const [callShare, setCallShare] = useState<CallShare>([]);
  const [callReach, setCallReach] = useState(() => callScopeOf(null));
  const [isCallsOnly, setIsCallsOnly] = useState(false);
  const [isAddSubModalOpen, setIsAddSubModalOpen] = useState(false);
  const [isConnectModalOpen, setIsConnectModalOpen] = useState(false);
  const [isFunnelModalOpen, setIsFunnelModalOpen] = useState(false);

  // WhatsApp Live Connection State (QR Code + Pairing Code)
  const [connectionStatus, setConnectionStatus] = useState<'disconnected' | 'connecting' | 'connected'>('disconnected');
  const [connectedPhone, setConnectedPhone] = useState<string>('');
  const [connectedProfileName, setConnectedProfileName] = useState<string>('');
  const [connectedAvatar, setConnectedAvatar] = useState<string>('');
  const pollIntervalRef = useRef<any>(null);

  // Form Specifics
  const [slug, setSlug] = useState('');
  const [formTitle, setFormTitle] = useState('Solicite seu Orçamento');
  const [formDescription, setFormDescription] = useState('Preencha os dados abaixo e nossa equipe entrará em contato rapidamente.');
  const [formFields, setFormFields] = useState<FormField[]>(DEFAULT_FORM_FIELDS);
  const [successMessage, setSuccessMessage] = useState('Obrigado! Recebemos sua solicitação e entraremos em contato via WhatsApp.');
  const [buttonText, setButtonText] = useState('Enviar Solicitação');
  const [afterSubmit, setAfterSubmit] = useState<'message' | 'redirect'>('message');
  const [convMode, setConvMode] = useState(false);
  const [consentText, setConsentText] = useState('');
  const [redirectUrl, setRedirectUrl] = useState('');

  // Error & Submit State
  const [errorMsg, setErrorMsg] = useState('');
  const [successMsg, setSuccessMsg] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);

  // Triagem de Leads da Origem e Exclusão Segura
  const [migrationTargetFunnelId, setMigrationTargetFunnelId] = useState<string>('');
  const [isMigrating, setIsMigrating] = useState(false);
  const [migrationSuccessMsg, setMigrationSuccessMsg] = useState('');
  const [isDeleting, setIsDeleting] = useState(false);

  // Limpa intervalo de polling ao desmontar
  useEffect(() => {
    return () => {
      if (pollIntervalRef.current) clearInterval(pollIntervalRef.current);
    };
  }, []);

  // Initialize or populate form
  useEffect(() => {
    if (pollIntervalRef.current) clearInterval(pollIntervalRef.current);

    if (sourceToEdit) {
      setCurrentSourceId(sourceToEdit.id);
      setName(sourceToEdit.name || '');
      setVenueId(sourceToEdit.venueId || (venues[0]?.id || ''));
      const isReferral = sourceToEdit.type === 'referral' || sourceToEdit.name?.startsWith('Indicações • ') || Boolean((sourceToEdit.configuration as any)?.systemManaged);
      setType(isReferral ? 'referral' : (sourceToEdit.type === 'form' ? 'form' : 'whatsapp_api'));

      // Carrega o funil de destino salvo sem nunca sobrescrever com base em configurações internas do funil.
      // O funnelId da origem é uma escolha manual do gestor e deve ser preservada integralmente.
      const initialFunnelId = sourceToEdit.funnelId || '';
      setFunnelId(initialFunnelId);

      setWhatsappInstanceId(sourceToEdit.whatsappInstanceId || '');
      setSlug(sourceToEdit.slug || '');
      setStatus(sourceToEdit.status || 'active');
      setCallsEnabled(sourceToEdit.callsEnabled !== false);

      const config = (sourceToEdit.configuration as any) || {};
      setSubSources(config.subSources || []);
      setCallShare(callShareOf(config));
      setCallReach(callScopeOf(config));
      setIsCallsOnly(config.role === 'calls');
      setConnectedPhone(config.connectedPhone || '');
      setConnectedProfileName(config.connectedProfileName || '');
      setConnectedAvatar(config.connectedAvatar || '');
      if (config.connectedPhone || sourceToEdit.whatsappInstanceId) {
        setConnectionStatus('connected');
      } else {
        setConnectionStatus('disconnected');
      }

      setFormTitle(config.title || 'Solicite seu Orçamento');
      setFormDescription(config.description || '');
      setFormFields(normalizeFormFields(config.fields && config.fields.length > 0 ? config.fields : DEFAULT_FORM_FIELDS));
      setAfterSubmit(config.afterSubmit === 'redirect' ? 'redirect' : 'message');
      setConvMode(config.mode === 'conversation');
      setConsentText(config.consent?.text || '');
      setRedirectUrl(config.redirectUrl || '');
      setSuccessMessage(config.successMessage || 'Obrigado! Entraremos em contato.');
      setButtonText(config.buttonText || 'Enviar Solicitação');
    } else {
      const defaultVenue = (activeVenueId && activeVenueId !== 'all' && activeVenueId !== 'multi') 
        ? activeVenueId 
        : (venues[0]?.id || '');
      
      const availableFunnels = funnels.filter(f => !defaultVenue || f.venueId === defaultVenue || f.venueId === 'all');

      setCurrentSourceId(null);
      setName('');
      setVenueId(defaultVenue);
      setType('whatsapp_api');
      setFunnelId(availableFunnels[0]?.id || 'comercial');
      setWhatsappInstanceId('');
      setSlug('');
      setStatus('active');
      setCallsEnabled(true);
      setCallShare([]);
      setIsCallsOnly(false);
      setSubSources([]);
      setConnectedPhone('');
      setConnectedProfileName('');
      setConnectedAvatar('');
      setConnectionStatus('disconnected');
      setFormTitle('Solicite seu Orçamento');
      setFormDescription('Preencha os dados abaixo e nossa equipe entrará em contato rapidamente.');
      setFormFields(DEFAULT_FORM_FIELDS);
      setSuccessMessage('Obrigado! Recebemos sua solicitação e entraremos em contato via WhatsApp.');
      setButtonText('Enviar Solicitação');
      setAfterSubmit('message');
      setRedirectUrl('');
    }
    setErrorMsg('');
    setSuccessMsg('');
  }, [sourceToEdit, activeVenueId, venues, funnels]);

  // Funil da unidade escolhida (próprio ou compartilhado com ela, e não desativado nela): nada de outras unidades
  const funnelServesVenue = (f: { venueId?: string; sharedVenueIds?: string[]; disabledVenueIds?: string[] }) => {
    if (!venueId) return false;
    const disabled = f.disabledVenueIds || (f as any)?.duplicateRuleConfig?._disabledVenueIds || [];
    if (disabled.includes(venueId)) return false;
    const shared = Array.isArray(f.sharedVenueIds) ? f.sharedVenueIds : [];
    return f.venueId === venueId || shared.includes(venueId);
  };
  // Lista de funis estritamente disponíveis para esta unidade (sem vazamento de funis de outras unidades)
  const availableVenueFunnels = useMemo(() => funnels.filter(funnelServesVenue), [funnels, venueId]);

  // Agrupamento de Funis (só da unidade escolhida)
  const commercialFunnels = useMemo(() => {
    return availableVenueFunnels.filter(f => !f.isPostSale && f.category !== 'Pós-Venda');
  }, [availableVenueFunnels]);

  const postSaleFunnels = useMemo(() => {
    return availableVenueFunnels.filter(f => f.isPostSale || f.category === 'Pós-Venda');
  }, [availableVenueFunnels]);

  // Trocou a unidade: funil de outra unidade não fica selecionado
  useEffect(() => {
    if (!funnelId || funnelId === 'post_sale_default' || !venueId) return;
    const f = funnels.find(x => x.id === funnelId);
    if (f && !funnelServesVenue(f)) setFunnelId('');
  }, [venueId, funnels]);

  // Campos que o formulário pode pedir: nativos do lead + personalizados do funil de destino
  const formFieldCatalog = useMemo(() => buildFormFieldCatalog(funnels.find(f => f.id === funnelId)), [funnels, funnelId]);

  // Leads captados por esta origem específica
  const originLeads = useMemo(() => {
    if (!currentSourceId) return [];
    const rawPhone = (connectedPhone || whatsappInstanceId || '').replace(/\D/g, '');
    return (leads || []).filter(l => {
      if (l.sourceId === currentSourceId) return true;
      if (type === 'whatsapp_api' && rawPhone) {
        const sub = (l.subSource || '').replace(/\D/g, '');
        if (sub && sub === rawPhone) return true;
        const waSender = ((l as any).whatsappSenderPhone || '').replace(/\D/g, '');
        if (waSender && waSender === rawPhone) return true;
      }
      return false;
    });
  }, [leads, currentSourceId, connectedPhone, whatsappInstanceId, type]);

  // Leads desta origem com funil indefinido ou não mapeado
  const undefinedFunnelLeads = useMemo(() => {
    return originLeads.filter(l => {
      if (!l.funnelId || l.funnelId.trim() === '') return true;
      const targetF = funnels.find(f => f.id === l.funnelId);
      if (!targetF) return true;
      // Regra Suprema F5: Lead comercial em funil de Pós-Venda é automaticamente desindexado (Sem Funil)
      const isClient = Boolean(l.isClient === true || l.group === 'Pós-Venda' || (Array.isArray(l.tags) && l.tags.some(t => t.toLowerCase() === 'cliente')));
      const isPostSale = Boolean(targetF.isPostSale || targetF.category === 'Pós-Venda' || targetF.category === 'pos_venda' || targetF.id === 'post_sale_default');
      if (!isClient && isPostSale) return true;
      return false;
    });
  }, [originLeads, funnels]);

  // Migração de leads com funil indefinido para um funil escolhido
  const handleMigrateUndefinedLeads = async () => {
    const targetId = migrationTargetFunnelId || funnelId || availableVenueFunnels[0]?.id;
    if (!targetId) {
      setErrorMsg('Selecione o funil de destino para migrar os leads.');
      return;
    }
    const targetFunnel = funnels.find(f => f.id === targetId);
    if (!targetFunnel) return;

    setIsMigrating(true);
    try {
      const initialStage = targetFunnel.stages?.[0]?.id || 'new_lead';
      for (const l of undefinedFunnelLeads) {
        updateLeadData(l.id, {
          funnelId: targetFunnel.id,
          stage: initialStage as any,
        });
      }
      setMigrationSuccessMsg(`${undefinedFunnelLeads.length} lead(s) migrado(s) com sucesso para o funil "${targetFunnel.name}"!`);
      setTimeout(() => setMigrationSuccessMsg(''), 5000);
    } catch (err: any) {
      console.error('Erro ao migrar leads:', err);
      setErrorMsg('Erro ao migrar leads.');
    } finally {
      setIsMigrating(false);
    }
  };

  // Migração de um lead individual para um funil específico
  const handleMigrateSingleLead = async (leadId: string, targetFId: string) => {
    const targetFunnel = funnels.find(f => f.id === targetFId);
    if (!targetFunnel) return;
    const initialStage = targetFunnel.stages?.[0]?.id || 'new_lead';
    updateLeadData(leadId, {
      funnelId: targetFunnel.id,
      stage: initialStage as any,
    });
  };

  // Exclusão segura da origem
  const handleDeleteSource = async () => {
    if (!currentSourceId) return;
    const confirmMsg = `Tem certeza que deseja excluir permanentemente a origem "${name}"?\nEsta ação não poderá ser desfeita.`;
    if (!window.confirm(confirmMsg)) return;

    setIsDeleting(true);
    try {
      await deleteSource(currentSourceId);
      onBack();
    } catch (err: any) {
      console.error('Erro ao excluir origem:', err);
      setErrorMsg(err.message || 'Erro ao excluir origem.');
      setIsDeleting(false);
    }
  };

  // Troca de tipo (WhatsApp vs Formulário) com reset gracioso
  const handleTypeChange = (newType: SourceType) => {
    if (newType === type) return;
    setType(newType);
    setErrorMsg('');
    setSuccessMsg('');

    if (newType === 'whatsapp_api') {
      setSlug('');
    } else if (newType === 'form') {
      const generated = name
        .toLowerCase()
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/(^-|-$)+/g, '');
      setSlug(generated);
    }
  };

  // Auto-slug para formulários
  const handleNameChange = (val: string) => {
    setName(val);
    if (!currentSourceId && type === 'form') {
      const generated = val
        .toLowerCase()
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/(^-|-$)+/g, '');
      setSlug(generated);
    }
  };

  const callsOnly = type === 'whatsapp_api' && isCallsOnly;

  // Sub-origens
  const handleRemoveSubSource = (subId: string) => {
    setSubSources(prev => prev.filter(s => s.id !== subId));
  };

  // Salvar Origem (Criação ou Edição)
  const handleSaveOrigin = async (): Promise<string | null> => {
    setErrorMsg('');
    setSuccessMsg('');

    if (!name.trim()) {
      setErrorMsg('Por favor, informe o Nome da Origem.');
      return null;
    }
    if (!venueId) {
      setErrorMsg('Selecione uma Casa de Festa.');
      return null;
    }

    if (type === 'form' && afterSubmit === 'redirect' && !/^https?:\/\/\S+\.\S+/i.test(redirectUrl.trim())) {
      setErrorMsg('Informe o endereço completo da página de destino (começando com https://).');
      return null;
    }

    if (callsOnly && callReach.scope === 'funnels' && !callReach.funnelIds.length) {
      setErrorMsg('Escolha ao menos um funil para este número ligar.');
      return null;
    }

    setIsSubmitting(true);

    try {
      // Endereço do link público (/f/...): gerado do nome na criação, com sufixo para não repetir; depois não muda
      const slugBase = (slug.trim() || name).toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '')
        .replace(/[^a-z0-9_-]+/g, '-').replace(/(^-|-$)+/g, '').slice(0, 60) || 'formulario';
      const formattedSlug = currentSourceId && slug.trim() ? slugBase : `${slugBase}-${Math.random().toString(36).slice(2, 6)}`;

      const configuration = {
        ...(type === 'whatsapp_api' ? {
          whatsappDisplayName: name.trim(),
          instanceName: whatsappInstanceId,
          connectedPhone,
          connectedProfileName,
          connectedAvatar,
          subSources,
          // Regra: um numero pertence a UM funil (origem) e nao envia por outro. Compartilhamento removido.
          senderFunnelIds: [],
          ...(callsOnly
            // só ligação: o negócio do número sempre entra na lista, e não há sub-origem
            ? { role: 'calls' as const, subSources: [], calls_scope: callReach.scope, calls_funnel_ids: callReach.funnelIds,
              ...callSharePatch(callShare === 'all' ? 'all' : Array.from(new Set([venueId, ...callShare]))) }
            : callSharePatch(callShare)),
          ...((sourceToEdit?.configuration as any)?.inbox_id ? { inbox_id: (sourceToEdit?.configuration as any).inbox_id } : {}),
        } : {}),
        ...(type === 'form' ? {
          title: formTitle, description: formDescription, successMessage, buttonText,
          // Só os campos que existem no funil de destino (troca de funil descarta campos personalizados do anterior)
          fields: normalizeFormFields(formFields.filter(f => formFieldCatalog.some(c => c.id === f.id))),
          afterSubmit, redirectUrl: afterSubmit === 'redirect' ? redirectUrl.trim() : '',
          mode: (convMode ? 'conversation' : 'simple') as 'conversation' | 'simple',
          ...(convMode ? {
            themeColor: (sourceToEdit?.configuration as any)?.themeColor,
            consent: consentText.trim()
              ? { ...((sourceToEdit?.configuration as any)?.consent || { linkLabel: 'política de privacidade', linkUrl: '/privacidade' }), text: consentText.trim(), required: true }
              : undefined,
          } : {}),
        } : {}),
      };

      let savedId = currentSourceId;

      if (currentSourceId) {
        await updateSource(currentSourceId, {
          name: name.trim(),
          venueId,
          type,
          funnelId: callsOnly ? '' : funnelId,
          whatsappInstanceId: whatsappInstanceId || undefined,
          status,
          callsEnabled: type === 'whatsapp_api' ? callsOnly || callsEnabled : undefined,
          slug: type === 'form' ? formattedSlug : undefined,
          configuration,
        });
        setSuccessMsg('Origem atualizada com sucesso!');
      } else {
        const created = await addSource({
          name: name.trim(),
          venueId,
          type,
          funnelId: callsOnly ? '' : funnelId,
          whatsappInstanceId: whatsappInstanceId || undefined,
          status,
          callsEnabled: type === 'whatsapp_api' ? callsOnly || callsEnabled : undefined,
          slug: type === 'form' ? formattedSlug : undefined,
          configuration,
        });
        savedId = (created as any)?.id || `src_${Date.now()}`;
        setCurrentSourceId(savedId);
        setSuccessMsg('Origem cadastrada com sucesso!');
      }

      setTimeout(() => setSuccessMsg(''), 4000);
      return savedId;
    } catch (err: any) {
      setErrorMsg(err?.message || 'Ocorreu um erro ao salvar a origem.');
      return null;
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const id = await handleSaveOrigin();
    if (id) {
      onSaved();
    }
  };

  const isPaused = !!currentSourceId && (sources.find(s => s.id === currentSourceId)?.configuration as any)?.sessionPaused === true;

  const handleDisconnect = async () => {
    if (await uazapiService.isSessionPaused(whatsappInstanceId, isPaused)) {
      toast.error(PAUSED_SESSION_MSG);
      return;
    }
    if (pollIntervalRef.current) clearInterval(pollIntervalRef.current);
    if (whatsappInstanceId) {
      await uazapiService.disconnectInstance(whatsappInstanceId).catch(() => {});
    }
    setConnectionStatus('disconnected');
    setConnectedPhone('');
    setConnectedProfileName('');
    setConnectedAvatar('');

    if (currentSourceId) {
      updateSource(currentSourceId, {
        whatsappInstanceId: undefined,
        configuration: {
          whatsappDisplayName: name.trim(),
          instanceName: '',
          connectedPhone: '',
          connectedProfileName: '',
          connectedAvatar: '',
          subSources,
        }
      });
    }
  };

  return (
    <div style={{
      display: 'flex',
      flexDirection: 'column',
      gap: '28px',
      padding: '32px 40px 80px 40px',
      width: '100%',
      maxWidth: '1200px',
      margin: '0 auto',
      animation: 'fadeIn 0.25s ease-out',
      fontFamily: "'Plus Jakarta Sans', sans-serif",
      boxSizing: 'border-box',
    }}>
      
      {/* ── Top Header Navigation ────────────────────────────────────────── */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '16px' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '14px' }}>
          <button
            type="button"
            onClick={onBack}
            style={{
              width: '42px',
              height: '42px',
              borderRadius: '12px',
              background: 'var(--adm-bg-card)',
              border: '1.5px solid var(--adm-border)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              color: 'var(--adm-text-title)',
              cursor: 'pointer',
              transition: 'background-color 0.15s ease, border-color 0.15s ease, color 0.15s ease, box-shadow 0.15s ease, opacity 0.15s ease, transform 0.15s ease',
              boxShadow: '0 2px 8px rgba(0,0,0,0.06)',
            }}
            title="Voltar para a Lista de Origens"
          >
            <ArrowLeft size={18} />
          </button>

          <div>
            <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
              <h1 style={{ fontSize: '1.55rem', fontWeight: 900, color: 'var(--adm-text-title)', margin: 0, letterSpacing: '-0.4px' }}>
                {currentSourceId ? `Editar Origem: ${name || 'Porta de Entrada'}` : 'Cadastrar Nova Origem'}
              </h1>
              <span style={{
                padding: '3px 10px',
                borderRadius: '8px',
                fontSize: '0.72rem',
                fontWeight: 800,
                background: type === 'whatsapp_api' ? 'rgba(16, 185, 129, 0.15)' : 'rgba(var(--brand-rgb, 59, 130, 246), 0.15)',
                color: type === 'whatsapp_api' ? '#10B981' : 'var(--brand, #3B82F6)',
                border: `1px solid ${type === 'whatsapp_api' ? 'rgba(16, 185, 129, 0.35)' : 'rgba(var(--brand-rgb, 59, 130, 246), 0.35)'}`,
              }}>
                {type === 'whatsapp_api' ? 'WhatsApp Oficial' : 'Formulário Web Público'}
              </span>
            </div>
            <p style={{ margin: '4px 0 0 0', fontSize: '0.82rem', color: 'var(--adm-text-muted)' }}>
              Configure a porta de entrada de leads, destinação para os funis comerciais e vinculação do negócio.
            </p>
          </div>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
          <button
            type="button"
            onClick={onBack}
            style={{
              padding: '10px 18px',
              borderRadius: '12px',
              border: '1px solid var(--adm-border)',
              background: 'var(--adm-bg-card)',
              color: 'var(--adm-text-body)',
              fontSize: '0.82rem',
              fontWeight: 700,
              cursor: 'pointer',
            }}
          >
            Voltar
          </button>

          <button
            type="button"
            onClick={handleSubmit}
            disabled={isSubmitting}
            className="adm-btn-primary"
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: '8px',
              padding: '10px 22px',
              borderRadius: '12px',
              fontSize: '0.84rem',
              fontWeight: 800,
              cursor: isSubmitting ? 'not-allowed' : 'pointer',
              opacity: isSubmitting ? 0.7 : 1,
            }}
          >
            <Check size={16} />
            <span>{isSubmitting ? 'Salvando...' : (currentSourceId ? 'Salvar Alterações' : 'Salvar Origem')}</span>
          </button>
        </div>
      </div>

      {/* Alerts */}
      {errorMsg && (
        <div style={{
          padding: '14px 18px',
          borderRadius: '12px',
          background: 'rgba(239, 68, 68, 0.12)',
          border: '1px solid #EF4444',
          color: '#EF4444',
          fontSize: '0.82rem',
          fontWeight: 700,
          display: 'flex',
          alignItems: 'center',
          gap: '10px',
        }}>
          <AlertTriangle size={18} />
          <span>{errorMsg}</span>
        </div>
      )}

      {successMsg && (
        <div style={{
          padding: '14px 18px',
          borderRadius: '12px',
          background: 'rgba(16, 185, 129, 0.15)',
          border: '1px solid #10B981',
          color: '#10B981',
          fontSize: '0.82rem',
          fontWeight: 800,
          display: 'flex',
          alignItems: 'center',
          gap: '10px',
        }}>
          <CheckCircle2 size={18} />
          <span>{successMsg}</span>
        </div>
      )}

      {/* ── BLOCO 1: ESCOLHA DO TIPO (APENAS WHATSAPP OU FORMULÁRIO) ─────── */}
      <div style={{
        background: 'var(--adm-bg-card)',
        border: '1px solid var(--adm-border)',
        borderRadius: '20px',
        padding: '24px 28px',
        display: 'flex',
        flexDirection: 'column',
        gap: '16px',
      }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '8px' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
            <Compass size={18} color="var(--adm-accent)" />
            <h2 style={{ fontSize: '1.05rem', fontWeight: 800, color: 'var(--adm-text-title)', margin: 0 }}>
              1. Tipo de Canal de Entrada
            </h2>
          </div>
          {isEditMode && (
            <span style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '5px',
              padding: '4px 10px',
              borderRadius: '8px',
              background: 'rgba(100, 116, 139, 0.12)',
              border: '1px solid var(--adm-border)',
              color: 'var(--adm-text-muted)',
              fontSize: '0.72rem',
              fontWeight: 800,
            }}>
              <Lock size={12} /> Canal Definido (Tipo Fixo)
            </span>
          )}
        </div>

        {isEditMode ? (
          /* Modo Edição: O tipo é definitivo e não pode ser alternado */
          <div style={{
            padding: '18px 22px',
            borderRadius: '16px',
            border: `2px solid ${type === 'whatsapp_api' ? '#10B981' : 'var(--brand, #3B82F6)'}`,
            background: type === 'whatsapp_api' ? 'rgba(16, 185, 129, 0.08)' : 'rgba(var(--brand-rgb, 59, 130, 246), 0.08)',
            display: 'flex',
            alignItems: 'center',
            gap: '16px',
          }}>
            <div style={{
              width: '46px',
              height: '46px',
              borderRadius: '12px',
              background: type === 'whatsapp_api' ? 'rgba(16, 185, 129, 0.2)' : 'rgba(var(--brand-rgb, 59, 130, 246), 0.2)',
              color: type === 'whatsapp_api' ? '#10B981' : 'var(--brand, #3B82F6)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              flexShrink: 0,
            }}>
              {type === 'whatsapp_api' ? <PhoneCall size={22} /> : <FileText size={22} />}
            </div>
            <div>
              <div style={{ fontSize: '0.96rem', fontWeight: 800, color: type === 'whatsapp_api' ? '#10B981' : 'var(--brand, #3B82F6)' }}>
                {type === 'whatsapp_api' ? 'WhatsApp Oficial (Instância Conectada)' : 'Formulário Web Público'}
              </div>
              <div style={{ fontSize: '0.76rem', color: 'var(--adm-text-muted)', marginTop: '2px' }}>
                O tipo de canal não pode ser alterado após a criação para manter a integridade dos leads, histórico e webhooks.
              </div>
            </div>
          </div>
        ) : (
          /* Modo Criação: Permite escolher livremente entre WhatsApp e Formulário */
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))', gap: '16px' }}>
            {/* Card WhatsApp */}
            <div
              onClick={() => handleTypeChange('whatsapp_api')}
              style={{
                padding: '20px',
                borderRadius: '16px',
                border: `2px solid ${type === 'whatsapp_api' ? '#10B981' : 'var(--adm-border)'}`,
                background: type === 'whatsapp_api' ? 'rgba(16, 185, 129, 0.08)' : 'var(--adm-bg-input)',
                cursor: 'pointer',
                display: 'flex',
                alignItems: 'flex-start',
                gap: '14px',
                transition: 'background-color 0.15s ease, border-color 0.15s ease, color 0.15s ease, box-shadow 0.15s ease, opacity 0.15s ease, transform 0.15s ease',
              }}
            >
              <div style={{
                width: '44px',
                height: '44px',
                borderRadius: '12px',
                background: type === 'whatsapp_api' ? 'rgba(16, 185, 129, 0.2)' : 'var(--adm-bg-card)',
                color: type === 'whatsapp_api' ? '#10B981' : 'var(--adm-text-muted)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                flexShrink: 0,
              }}>
                <PhoneCall size={22} />
              </div>
              <div>
                <div style={{ fontSize: '0.94rem', fontWeight: 800, color: type === 'whatsapp_api' ? '#10B981' : 'var(--adm-text-title)' }}>
                  WhatsApp Oficial (QR Code / Pareamento)
                </div>
                <div style={{ fontSize: '0.78rem', color: 'var(--adm-text-muted)', marginTop: '4px', lineHeight: '1.4' }}>
                  Conexão direta de aparelho WhatsApp. Captura conversas, sincroniza foto de perfil e permite sub-origens por palavra-chave.
                </div>
              </div>
            </div>

            {/* Card Formulário */}
            <div
              onClick={() => handleTypeChange('form')}
              style={{
                padding: '20px',
                borderRadius: '16px',
                border: `2px solid ${type === 'form' ? 'var(--brand, #3B82F6)' : 'var(--adm-border)'}`,
                background: type === 'form' ? 'rgba(var(--brand-rgb, 59, 130, 246), 0.08)' : 'var(--adm-bg-input)',
                cursor: 'pointer',
                display: 'flex',
                alignItems: 'flex-start',
                gap: '14px',
                transition: 'background-color 0.15s ease, border-color 0.15s ease, color 0.15s ease, box-shadow 0.15s ease, opacity 0.15s ease, transform 0.15s ease',
              }}
            >
              <div style={{
                width: '44px',
                height: '44px',
                borderRadius: '12px',
                background: type === 'form' ? 'rgba(var(--brand-rgb, 59, 130, 246), 0.2)' : 'var(--adm-bg-card)',
                color: type === 'form' ? 'var(--brand, #3B82F6)' : 'var(--adm-text-muted)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                flexShrink: 0,
              }}>
                <FileText size={22} />
              </div>
              <div>
                <div style={{ fontSize: '0.94rem', fontWeight: 800, color: type === 'form' ? 'var(--brand, #3B82F6)' : 'var(--adm-text-title)' }}>
                  Formulário Web Público
                </div>
                <div style={{ fontSize: '0.78rem', color: 'var(--adm-text-muted)', marginTop: '4px', lineHeight: '1.4' }}>
                  Página pública com link e código embed para campanhas de tráfego pago, Instagram e landing pages.
                </div>
              </div>
            </div>
          </div>
        )}
      </div>

      {type === 'whatsapp_api' && !isFinanceSource(sourceToEdit) && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 10, padding: '18px 20px', borderRadius: 16, border: '1px solid var(--adm-border)', background: 'var(--adm-bg-card)' }}>
          <div style={{ fontSize: '0.9rem', fontWeight: 800, color: 'var(--adm-text-title)' }}>Para que serve este número</div>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            {([[false, 'Atendimento e ligação'], [true, 'Só ligação']] as const).map(([only, label]) => (
              <button key={label} type="button" aria-pressed={isCallsOnly === only} onClick={() => setIsCallsOnly(only)}
                style={{ padding: '8px 14px', borderRadius: 999, fontSize: '0.78rem', fontWeight: 800, cursor: 'pointer', border: `1px solid ${isCallsOnly === only ? '#10B981' : 'var(--adm-border)'}`, background: isCallsOnly === only ? 'rgba(16,185,129,0.12)' : 'transparent', color: isCallsOnly === only ? '#10B981' : 'var(--adm-text-muted)' }}>
                {label}
              </button>
            ))}
          </div>
          {isCallsOnly && <div style={{ fontSize: '0.78rem', color: 'var(--adm-text-muted)', lineHeight: 1.5 }}>Sem funil. Mensagens que chegarem neste número não entram no sistema e não criam lead; ele também não aparece para enviar mensagem. Marque abaixo os negócios que ligam por ele.</div>}
        </div>
      )}

      {/* ── BLOCO 2: DADOS PRINCIPAIS DA ORIGEM ─────────────────────────── */}
      <div style={{
        background: 'var(--adm-bg-card)',
        border: '1px solid var(--adm-border)',
        borderRadius: '20px',
        padding: '28px',
        display: 'flex',
        flexDirection: 'column',
        gap: '20px',
      }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
          <Building2 size={18} color="var(--adm-accent)" />
          <h2 style={{ fontSize: '1.05rem', fontWeight: 800, color: 'var(--adm-text-title)', margin: 0 }}>
            2. Identificação, Casa de Festa & Funil de Destino
          </h2>
        </div>

        <div style={{ display: 'grid', gridTemplateColumns: currentSourceId ? 'repeat(auto-fit, minmax(280px, 1fr))' : 'repeat(auto-fit, minmax(320px, 1fr))', gap: '20px' }}>
          {/* Nome da Origem */}
          <div>
            <label style={{ display: 'block', fontSize: '0.76rem', fontWeight: 800, color: 'var(--adm-text-title)', marginBottom: '8px' }}>
              Nome da Origem *
            </label>
            <input
              type="text"
              value={name}
              onChange={(e) => handleNameChange(e.target.value)}
              placeholder="Ex: Tráfego Pago Instagram, WhatsApp Comercial Barra, etc."
              className="adm-input"
              style={{
                width: '100%',
                height: '46px',
                borderRadius: '12px',
                fontSize: '0.86rem',
                padding: '0 16px',
                background: 'var(--adm-bg-input)',
                border: '1px solid var(--adm-border)',
                color: 'var(--adm-text-title)',
                boxSizing: 'border-box',
              }}
              required
            />
            <div style={{ fontSize: '0.72rem', color: 'var(--adm-text-muted)', marginTop: '5px' }}>
              {type === 'whatsapp_api'
                ? (connectedPhone
                    ? <>Número conectado: <strong style={{ color: 'var(--adm-text-title)' }}>{formatPhone(connectedPhone) || connectedPhone}</strong>. Ele aparece sozinho junto ao nome em todo o sistema.</>
                    : 'Escolha um nome claro. O número do WhatsApp conectado aparece sozinho depois de conectar.')
                : 'Nome para sua equipe saber por onde o contato chegou.'}
            </div>
          </div>

          {/* Casa de Festa */}
          <div ref={venueDropdownRef} style={{ position: 'relative' }}>
            <label style={{ display: 'block', fontSize: '0.76rem', fontWeight: 800, color: 'var(--adm-text-title)', marginBottom: '8px' }}>
              Casa de Festa Vinculada *
            </label>
            <button
              type="button"
              onClick={() => {
                setIsVenueDropdownOpen(!isVenueDropdownOpen);
                setIsFunnelDropdownOpen(false);
              }}
              className="adm-input"
              style={{
                width: '100%',
                height: '46px',
                borderRadius: '12px',
                fontSize: '0.86rem',
                padding: '0 14px',
                background: 'var(--adm-bg-input)',
                border: `1px solid ${isVenueDropdownOpen ? 'var(--adm-accent)' : 'var(--adm-border)'}`,
                color: 'var(--adm-text-title)',
                boxSizing: 'border-box',
                cursor: 'pointer',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                textAlign: 'left',
              }}
            >
              {(() => {
                const currentVenue = venues.find(v => v.id === venueId);
                return (
                  <div style={{ display: 'flex', alignItems: 'center', gap: '10px', minWidth: 0 }}>
                    {currentVenue?.logoUrl ? (
                      <SmartVenueLogo src={currentVenue.logoUrl} alt={currentVenue.name} background={currentVenue.logoBackground} size={26} borderRadius={6} />
                    ) : (
                      <div style={{
                        width: '24px',
                        height: '24px',
                        borderRadius: '6px',
                        background: 'rgba(212, 175, 55, 0.15)',
                        color: 'var(--adm-accent)',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        flexShrink: 0,
                      }}>
                        <Building2 size={14} />
                      </div>
                    )}
                    <span style={{ fontWeight: 700, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                      {currentVenue?.name || 'Selecione uma Casa de Festa...'}
                    </span>
                  </div>
                );
              })()}
              <ChevronDown
                size={16}
                color="var(--adm-text-muted)"
                style={{ transform: isVenueDropdownOpen ? 'rotate(180deg)' : 'none', transition: 'transform 0.15s ease', flexShrink: 0 }}
              />
            </button>

            {isVenueDropdownOpen && (
              <div style={{
                position: 'absolute',
                top: 'calc(100% + 6px)',
                left: 0,
                right: 0,
                background: 'var(--adm-bg-card)',
                border: '1px solid var(--adm-border)',
                borderRadius: '14px',
                boxShadow: '0 12px 32px rgba(0, 0, 0, 0.35)',
                zIndex: 9999,
                padding: '6px',
                display: 'flex',
                flexDirection: 'column',
                gap: '4px',
                maxHeight: '260px',
                overflowY: 'auto',
              }}>
                {venues.map(v => {
                  const isSelected = v.id === venueId;
                  return (
                    <button
                      key={v.id}
                      type="button"
                      onClick={() => {
                        setVenueId(v.id);
                        setIsVenueDropdownOpen(false);
                      }}
                      style={{
                        padding: '8px 12px',
                        borderRadius: '10px',
                        background: isSelected ? 'var(--adm-accent-bg)' : 'transparent',
                        border: isSelected ? '1px solid rgba(212, 175, 55, 0.4)' : '1px solid transparent',
                        color: isSelected ? 'var(--adm-accent)' : 'var(--adm-text-title)',
                        fontSize: '0.82rem',
                        fontWeight: isSelected ? 800 : 600,
                        textAlign: 'left',
                        cursor: 'pointer',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        transition: 'background-color 0.12s ease, border-color 0.12s ease, color 0.12s ease, box-shadow 0.12s ease, opacity 0.12s ease, transform 0.12s ease',
                      }}
                      onMouseEnter={(e) => {
                        if (!isSelected) e.currentTarget.style.background = 'var(--adm-bg-input)';
                      }}
                      onMouseLeave={(e) => {
                        if (!isSelected) e.currentTarget.style.background = 'transparent';
                      }}
                    >
                      <div style={{ display: 'flex', alignItems: 'center', gap: '10px', minWidth: 0 }}>
                        {v.logoUrl ? (
                          <SmartVenueLogo src={v.logoUrl} alt={v.name} background={v.logoBackground} size={28} borderRadius={6} />
                        ) : (
                          <div style={{
                            width: '26px',
                            height: '26px',
                            borderRadius: '6px',
                            background: 'rgba(212, 175, 55, 0.15)',
                            color: 'var(--adm-accent)',
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                            flexShrink: 0,
                          }}>
                            <Building2 size={15} />
                          </div>
                        )}
                        <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                          {v.name}
                        </span>
                      </div>
                      {isSelected && <Check size={14} color="var(--adm-accent)" />}
                    </button>
                  );
                })}
              </div>
            )}

            <div style={{ fontSize: '0.72rem', color: 'var(--adm-text-muted)', marginTop: '5px' }}>
              {callsOnly ? 'Negócio a que o número pertence.' : 'Define o negócio responsável pelos leads que entrarem por este canal.'}
            </div>
          </div>

          {/* Funil de Destino Automático */}
          <div ref={funnelDropdownRef} style={{ position: 'relative', display: callsOnly ? 'none' : undefined }}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '8px' }}>
              <label style={{ fontSize: '0.76rem', fontWeight: 800, color: 'var(--adm-text-title)', margin: 0, display: 'flex', alignItems: 'center', gap: '6px' }}>
                <Layers size={14} style={{ color: 'var(--adm-accent)' }} />
                <span>Funil de Destino Automático</span>
              </label>
              <span style={{ fontSize: '0.72rem', color: 'var(--adm-text-muted)', fontWeight: 600 }}>
                (Opcional / Desvinculável)
              </span>
            </div>

            {(() => {
              const selectedF = funnels.find(f => f.id === funnelId);
              const isPostSale = funnelId === 'post_sale_default' || selectedF?.isPostSale || selectedF?.category === 'Pós-Venda' || selectedF?.category === 'pos_venda';
              const funnelColor = isPostSale ? '#8B5CF6' : (selectedF?.badgeColor || '#D4AF37');

              return (
                <>
                  <button
                    type="button"
                    onClick={() => {
                      setIsFunnelDropdownOpen(!isFunnelDropdownOpen);
                      setIsVenueDropdownOpen(false);
                    }}
                    className="adm-input"
                    style={{
                      width: '100%',
                      height: '46px',
                      borderRadius: '12px',
                      fontSize: '0.86rem',
                      padding: '0 14px',
                      background: 'var(--adm-bg-input)',
                      border: `1px solid ${isFunnelDropdownOpen ? 'var(--adm-accent)' : 'var(--adm-border)'}`,
                      color: 'var(--adm-text-title)',
                      boxSizing: 'border-box',
                      cursor: 'pointer',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      textAlign: 'left',
                    }}
                  >
                    <div style={{ display: 'flex', alignItems: 'center', gap: '10px', minWidth: 0 }}>
                      {!funnelId ? (
                        <>
                          <div style={{
                            width: '24px',
                            height: '24px',
                            borderRadius: '6px',
                            background: 'rgba(100, 116, 139, 0.15)',
                            color: 'var(--adm-text-muted)',
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                            flexShrink: 0,
                          }}>
                            <Target size={14} />
                          </div>
                          <span style={{ fontWeight: 600, color: 'var(--adm-text-muted)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                            Sem Funil Definido (Desvinculado)
                          </span>
                        </>
                      ) : isPostSale ? (
                        <>
                          <div style={{
                            width: '24px',
                            height: '24px',
                            borderRadius: '6px',
                            background: `${funnelColor}22`,
                            color: funnelColor,
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                            flexShrink: 0,
                          }}>
                            <Crown size={14} />
                          </div>
                          <span style={{ fontWeight: 800, color: funnelColor, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                            {selectedF?.name || 'Sucesso do Cliente (Pós-Venda)'}
                          </span>
                          {selectedF?.id && (
                            <span
                              title={`ID do funil: ${selectedF.id}`}
                              style={{
                                fontSize: '0.62rem',
                                fontWeight: 700,
                                fontFamily: 'monospace',
                                padding: '1px 6px',
                                borderRadius: '4px',
                                background: 'var(--adm-bg-card)',
                                color: 'var(--adm-text-muted)',
                                border: '1px solid var(--adm-border)',
                                flexShrink: 0,
                              }}
                            >
                              ID: {selectedF.id.slice(0, 8)}
                            </span>
                          )}
                        </>
                      ) : (
                        <>
                          <div style={{
                            width: '24px',
                            height: '24px',
                            borderRadius: '6px',
                            background: `${funnelColor}22`,
                            color: funnelColor,
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                            flexShrink: 0,
                          }}>
                            <Target size={14} />
                          </div>
                          <span style={{ fontWeight: 800, color: funnelColor, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                            {selectedF?.name || 'Funil Comercial'}
                          </span>
                          {selectedF?.id && (
                            <span
                              title={`ID do funil: ${selectedF.id}`}
                              style={{
                                fontSize: '0.62rem',
                                fontWeight: 700,
                                fontFamily: 'monospace',
                                padding: '1px 6px',
                                borderRadius: '4px',
                                background: 'var(--adm-bg-card)',
                                color: 'var(--adm-text-muted)',
                                border: '1px solid var(--adm-border)',
                                flexShrink: 0,
                              }}
                            >
                              ID: {selectedF.id.slice(0, 8)}
                            </span>
                          )}
                        </>
                      )}
                    </div>
                    <ChevronDown
                      size={16}
                      color="var(--adm-text-muted)"
                      style={{ transform: isFunnelDropdownOpen ? 'rotate(180deg)' : 'none', transition: 'transform 0.15s ease', flexShrink: 0 }}
                    />
                  </button>

                  {isFunnelDropdownOpen && (
                    <div style={{
                      position: 'absolute',
                      top: 'calc(100% + 6px)',
                      left: 0,
                      right: 0,
                      background: 'var(--adm-bg-card)',
                      border: '1px solid var(--adm-border)',
                      borderRadius: '14px',
                      boxShadow: '0 12px 32px rgba(0, 0, 0, 0.35)',
                      zIndex: 9999,
                      padding: '6px',
                      display: 'flex',
                      flexDirection: 'column',
                      gap: '4px',
                      maxHeight: '280px',
                      overflowY: 'auto',
                    }}>
                      {/* Opção 1: Sem Funil / Desvincular */}
                      <button
                        type="button"
                        onClick={() => {
                          setFunnelId('');
                          setIsFunnelDropdownOpen(false);
                        }}
                        style={{
                          padding: '8px 12px',
                          borderRadius: '10px',
                          background: !funnelId ? 'rgba(100, 116, 139, 0.12)' : 'transparent',
                          border: !funnelId ? '1px solid rgba(100, 116, 139, 0.3)' : '1px solid transparent',
                          color: !funnelId ? 'var(--adm-text-title)' : 'var(--adm-text-muted)',
                          fontSize: '0.80rem',
                          fontWeight: !funnelId ? 800 : 600,
                          textAlign: 'left',
                          cursor: 'pointer',
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'space-between',
                          transition: 'background-color 0.12s ease, border-color 0.12s ease, color 0.12s ease, box-shadow 0.12s ease, opacity 0.12s ease, transform 0.12s ease',
                        }}
                        onMouseEnter={(e) => {
                          if (funnelId) e.currentTarget.style.background = 'var(--adm-bg-input)';
                        }}
                        onMouseLeave={(e) => {
                          if (funnelId) e.currentTarget.style.background = 'transparent';
                        }}
                      >
                        <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                          <Target size={14} color="var(--adm-text-muted)" />
                          <span>Sem Funil Definido (Desvincular)</span>
                        </div>
                        {!funnelId && <Check size={14} color="var(--adm-accent)" />}
                      </button>

                      {/* Divisor */}
                      <div style={{ height: '1px', background: 'var(--adm-border)', margin: '2px 0' }} />

                      {/* Header Comerciais */}
                      <div style={{ fontSize: '0.65rem', fontWeight: 800, color: 'var(--adm-text-muted)', padding: '4px 8px 2px 8px', textTransform: 'uppercase', letterSpacing: '0.05em' }}>
                        Funis Comerciais
                      </div>

                      {/* Opção 2: Funis Comerciais */}
                      {(funnels || []).filter(f => {
                        if (f.isPostSale || f.category === 'Pós-Venda' || f.category === 'pos_venda' || f.id === 'post_sale_default') return false;
                        return funnelServesVenue(f);
                      }).map(f => {
                        const isSelected = funnelId === f.id;
                        const fColor = f.badgeColor || '#D4AF37';
                        return (
                          <button
                            key={f.id}
                            type="button"
                            onClick={() => {
                              setFunnelId(f.id);
                              setIsFunnelDropdownOpen(false);
                            }}
                            style={{
                              padding: '8px 12px',
                              borderRadius: '10px',
                              background: isSelected ? `${fColor}18` : 'transparent',
                              border: isSelected ? `1px solid ${fColor}40` : '1px solid transparent',
                              color: isSelected ? fColor : 'var(--adm-text-title)',
                              fontSize: '0.80rem',
                              fontWeight: isSelected ? 800 : 600,
                              textAlign: 'left',
                              cursor: 'pointer',
                              display: 'flex',
                              alignItems: 'center',
                              justifyContent: 'space-between',
                              transition: 'background-color 0.12s ease, border-color 0.12s ease, color 0.12s ease, box-shadow 0.12s ease, opacity 0.12s ease, transform 0.12s ease',
                            }}
                            onMouseEnter={(e) => {
                              if (!isSelected) e.currentTarget.style.background = 'var(--adm-bg-input)';
                            }}
                            onMouseLeave={(e) => {
                              if (!isSelected) e.currentTarget.style.background = 'transparent';
                            }}
                          >
                            <div style={{ display: 'flex', alignItems: 'center', gap: '8px', minWidth: 0, flex: 1 }}>
                              <div style={{
                                width: '22px',
                                height: '22px',
                                borderRadius: '6px',
                                background: `${fColor}22`,
                                display: 'flex',
                                alignItems: 'center',
                                justifyContent: 'center',
                                flexShrink: 0,
                              }}>
                                <Target size={12} color={fColor} />
                              </div>
                              <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                                {f.name}
                              </span>
                              <span
                                title={`ID do funil: ${f.id}`}
                                style={{
                                  fontSize: '0.58rem',
                                  fontWeight: 700,
                                  fontFamily: 'monospace',
                                  padding: '1px 5px',
                                  borderRadius: '4px',
                                  background: 'var(--adm-bg-input)',
                                  color: 'var(--adm-text-muted)',
                                  border: '1px solid var(--adm-border)',
                                  marginLeft: 'auto',
                                  marginRight: '6px',
                                  flexShrink: 0,
                                }}
                              >
                                ID: {f.id.slice(0, 8)}
                              </span>
                            </div>
                            {isSelected && <Check size={14} color={fColor} />}
                          </button>
                        );
                      })}

                      {/* Divisor */}
                      <div style={{ height: '1px', background: 'var(--adm-border)', margin: '4px 0' }} />

                      {/* Header Pós-Venda */}
                      <div style={{ fontSize: '0.65rem', fontWeight: 800, color: '#8B5CF6', padding: '4px 8px 2px 8px', textTransform: 'uppercase', letterSpacing: '0.05em' }}>
                        Funis de Pós-Venda
                      </div>

                      {/* Opção 3: Todos os Funis de Pós-Venda */}
                      {(() => {
                        const postSaleFunnels = (funnels || []).filter(f => {
                          const isPS = f.isPostSale || f.category === 'Pós-Venda' || f.category === 'pos_venda' || f.id === 'post_sale_default';
                          if (!isPS) return false;
                          return funnelServesVenue(f);
                        });

                        // Se não houver funis de pós-venda cadastrados além do default, assegura opção padrão
                        const items = postSaleFunnels.length > 0 ? postSaleFunnels : [
                          { id: 'post_sale_default', name: 'Sucesso do Cliente (Pós-Venda)', badgeColor: '#8B5CF6' } as any
                        ];

                        return items.map(f => {
                          const isSelected = funnelId === f.id;
                          const fColor = f.badgeColor || '#8B5CF6';
                          return (
                            <button
                              key={f.id}
                              type="button"
                              onClick={() => {
                                setFunnelId(f.id);
                                setIsFunnelDropdownOpen(false);
                              }}
                              style={{
                                padding: '8px 12px',
                                borderRadius: '10px',
                                background: isSelected ? 'rgba(139, 92, 246, 0.16)' : 'transparent',
                                border: isSelected ? '1px solid rgba(139, 92, 246, 0.4)' : '1px solid transparent',
                                color: isSelected ? fColor : 'var(--adm-text-title)',
                                fontSize: '0.80rem',
                                fontWeight: isSelected ? 800 : 600,
                                textAlign: 'left',
                                cursor: 'pointer',
                                display: 'flex',
                                alignItems: 'center',
                                justifyContent: 'space-between',
                                transition: 'background-color 0.12s ease, border-color 0.12s ease, color 0.12s ease, box-shadow 0.12s ease, opacity 0.12s ease, transform 0.12s ease',
                              }}
                              onMouseEnter={(e) => {
                                if (!isSelected) e.currentTarget.style.background = 'var(--adm-bg-input)';
                              }}
                              onMouseLeave={(e) => {
                                if (!isSelected) e.currentTarget.style.background = 'transparent';
                              }}
                            >
                              <div style={{ display: 'flex', alignItems: 'center', gap: '8px', minWidth: 0, flex: 1 }}>
                                <div style={{
                                  width: '22px',
                                  height: '22px',
                                  borderRadius: '6px',
                                  background: 'rgba(139, 92, 246, 0.2)',
                                  display: 'flex',
                                  alignItems: 'center',
                                  justifyContent: 'center',
                                  flexShrink: 0,
                                }}>
                                  <Crown size={12} color={fColor} />
                                </div>
                                <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                                  {f.name}
                                </span>
                                {f.id && f.id !== 'post_sale_default' && (
                                  <span
                                    title={`ID do funil: ${f.id}`}
                                    style={{
                                      fontSize: '0.58rem',
                                      fontWeight: 700,
                                      fontFamily: 'monospace',
                                      padding: '1px 5px',
                                      borderRadius: '4px',
                                      background: 'var(--adm-bg-input)',
                                      color: 'var(--adm-text-muted)',
                                      border: '1px solid var(--adm-border)',
                                      marginLeft: 'auto',
                                      marginRight: '6px',
                                      flexShrink: 0,
                                    }}
                                  >
                                    ID: {f.id.slice(0, 8)}
                                  </span>
                                )}
                              </div>
                              {isSelected && <Check size={14} color={fColor} />}
                            </button>
                          );
                        });
                      })()}
                    </div>
                  )}

                  <div style={{ fontSize: '0.72rem', color: 'var(--adm-text-muted)', marginTop: '5px' }}>
                    {!funnelId 
                      ? 'Contatos entrarão como Sem Funil para triagem manual.'
                      : isPostSale 
                        ? 'Contatos recebidos serão cadastrados diretamente como Clientes (Pós-Venda).'
                        : `Fluxo automático • Novos leads serão alocados na 1ª etapa do funil ${selectedF?.name || ''}.`}
                  </div>
                </>
              );
            })()}
          </div>

          {/* Status (Apenas na edição de uma origem já cadastrada) */}
          {currentSourceId && (
            <div>
              <label style={{ display: 'block', fontSize: '0.76rem', fontWeight: 800, color: 'var(--adm-text-title)', marginBottom: '8px' }}>
                Status da Origem
              </label>
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px', height: '46px' }}>
                <button
                  type="button"
                  onClick={() => setStatus('active')}
                  style={{
                    flex: 1,
                    height: '100%',
                    borderRadius: '10px',
                    border: status === 'active' ? '1.5px solid #10B981' : '1px solid var(--adm-border)',
                    background: status === 'active' ? 'rgba(16, 185, 129, 0.15)' : 'var(--adm-bg-input)',
                    color: status === 'active' ? '#10B981' : 'var(--adm-text-muted)',
                    fontSize: '0.82rem',
                    fontWeight: 800,
                    cursor: 'pointer',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    gap: '6px',
                  }}
                >
                  <CheckCircle2 size={15} />
                  <span>Ativa (Captando)</span>
                </button>

                <button
                  type="button"
                  onClick={() => setStatus('inactive')}
                  style={{
                    flex: 1,
                    height: '100%',
                    borderRadius: '10px',
                    border: status === 'inactive' ? '1.5px solid #EF4444' : '1px solid var(--adm-border)',
                    background: status === 'inactive' ? 'rgba(239, 68, 68, 0.15)' : 'var(--adm-bg-input)',
                    color: status === 'inactive' ? '#EF4444' : 'var(--adm-text-muted)',
                    fontSize: '0.82rem',
                    fontWeight: 800,
                    cursor: 'pointer',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    gap: '6px',
                  }}
                >
                  <span>Pausada / Inativa</span>
                </button>
              </div>
            </div>
          )}
        </div>
      </div>

      {type === 'whatsapp_api' && currentSourceId && !callsOnly && (
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 16, padding: '14px 16px', borderRadius: 14, border: '1px solid var(--adm-border)', background: 'var(--adm-bg-input)' }}>
          <div>
            <div style={{ fontWeight: 800, fontSize: '0.9rem', color: 'var(--adm-text-title)' }}>Usar este número para ligações</div>
            <div style={{ fontSize: '0.8rem', color: 'var(--adm-text-muted)' }}>Só os números marcados fazem e recebem ligações. O plano define quantos podem ligar; dá para comprar mais no Marketplace.</div>
          </div>
          <Switch checked={callsEnabled} onChange={e => setCallsEnabled(e.target.checked)} />
        </div>
      )}

      {/* ── BLOCO 3: SEÇÃO DE WHATSAPP (APELIDO, SUB-ORIGENS E CONEXÃO) ─── */}
      {type === 'whatsapp_api' && (
        <div style={{
          background: 'var(--adm-bg-card)',
          border: '1px solid var(--adm-border)',
          borderRadius: '20px',
          padding: '28px',
          display: 'flex',
          flexDirection: 'column',
          gap: '24px',
        }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '12px' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
              <div style={{
                width: '40px',
                height: '40px',
                borderRadius: '12px',
                background: 'rgba(16, 185, 129, 0.15)',
                color: '#10B981',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
              }}>
                <Smartphone size={20} />
              </div>
              <div>
                <h2 style={{ fontSize: '1.05rem', fontWeight: 800, color: 'var(--adm-text-title)', margin: 0 }}>
                  3. Configurações do WhatsApp
                </h2>
                <div style={{ fontSize: '0.78rem', color: 'var(--adm-text-muted)', marginTop: '2px' }}>
                  O nome da origem identifica este número em todo o sistema. Aqui você só cadastra sub-origens por palavra-chave.
                </div>
              </div>
            </div>

            {/* Status Pill na Edição */}
            {currentSourceId && (
              <div style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '6px',
                padding: '6px 14px',
                borderRadius: '20px',
                fontSize: '0.76rem',
                fontWeight: 800,
                background: connectionStatus === 'connected' ? 'rgba(16, 185, 129, 0.15)' : 'rgba(239, 68, 68, 0.15)',
                color: connectionStatus === 'connected' ? '#10B981' : '#EF4444',
                border: `1px solid ${connectionStatus === 'connected' ? 'rgba(16, 185, 129, 0.35)' : 'rgba(239, 68, 68, 0.35)'}`,
              }}>
                <div style={{ width: '8px', height: '8px', borderRadius: '50%', background: connectionStatus === 'connected' ? '#10B981' : '#EF4444' }} />
                <span>{connectionStatus === 'connected' ? 'WhatsApp Conectado' : 'WhatsApp Desconectado'}</span>
              </div>
            )}
          </div>

          {!callsOnly && (<>
          {/* 2. Sub-origens Inteligentes (Modal Popup) */}
          <div style={{
            borderTop: '1px solid var(--adm-border)',
            paddingTop: '20px',
            display: 'flex',
            flexDirection: 'column',
            gap: '16px',
          }}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '8px' }}>
              <div>
                <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                  <Tag size={15} color="var(--adm-accent)" />
                  <h3 style={{ fontSize: '0.94rem', fontWeight: 800, color: 'var(--adm-text-title)', margin: 0 }}>
                    Sub-origens por Palavra-Chave (Opcional)
                  </h3>
                </div>
                <div style={{ fontSize: '0.76rem', color: 'var(--adm-text-muted)', marginTop: '2px' }}>
                  Rastreie campanhas e anúncios por palavra-chave na 1ª mensagem do lead.
                </div>
              </div>

              <button
                type="button"
                onClick={() => setIsAddSubModalOpen(true)}
                style={{
                  padding: '8px 16px',
                  borderRadius: '10px',
                  border: '1px solid var(--adm-border)',
                  background: 'var(--adm-accent-bg)',
                  color: 'var(--adm-accent)',
                  fontSize: '0.78rem',
                  fontWeight: 800,
                  cursor: 'pointer',
                  display: 'flex',
                  alignItems: 'center',
                  gap: '6px',
                  boxShadow: '0 2px 6px rgba(0,0,0,0.06)',
                  transition: 'background-color 0.15s ease, border-color 0.15s ease, color 0.15s ease, box-shadow 0.15s ease, opacity 0.15s ease, transform 0.15s ease',
                }}
              >
                <Plus size={14} />
                <span>Adicionar Sub-origem</span>
              </button>
            </div>

            {/* Lista de Sub-origens em Cards Limpos */}
            {subSources.length > 0 ? (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                {subSources.map(sub => {
                  const subFunnel = funnels.find(f => f.id === sub.funnelId);
                  return (
                    <div
                      key={sub.id}
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        padding: '10px 14px',
                        borderRadius: '10px',
                        background: 'var(--adm-bg-input)',
                        border: '1px solid var(--adm-border)',
                      }}
                    >
                      <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
                        <span style={{ fontSize: '0.82rem', fontWeight: 800, color: 'var(--adm-text-title)' }}>
                          {sub.name}
                        </span>
                        <span style={{
                          fontSize: '0.72rem',
                          fontFamily: 'monospace',
                          padding: '2px 8px',
                          borderRadius: '6px',
                          background: 'rgba(16, 185, 129, 0.12)',
                          color: '#10B981',
                          border: '1px solid rgba(16, 185, 129, 0.25)',
                        }}>
                          Palavra-chave: "{sub.keyword}"
                        </span>
                        <span style={{
                          fontSize: '0.72rem',
                          padding: '2px 8px',
                          borderRadius: '6px',
                          background: 'var(--adm-accent-bg)',
                          color: 'var(--adm-accent)',
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: '4px',
                        }}>
                          <Target size={11} /> {subFunnel?.name || 'Funil Padrão'}
                        </span>
                      </div>

                      <button
                        type="button"
                        onClick={() => handleRemoveSubSource(sub.id)}
                        style={{
                          background: 'transparent',
                          border: 'none',
                          color: '#EF4444',
                          cursor: 'pointer',
                          padding: '4px',
                          display: 'flex',
                          alignItems: 'center',
                        }}
                        title="Remover sub-origem"
                      >
                        <Trash2 size={15} />
                      </button>
                    </div>
                  );
                })}
              </div>
            ) : (
              <div style={{
                background: 'rgba(255, 255, 255, 0.02)',
                border: '1px dashed var(--adm-border)',
                borderRadius: '10px',
                padding: '14px 18px',
                textAlign: 'center',
                fontSize: '0.76rem',
                color: 'var(--adm-text-muted)',
              }}>
                Nenhuma sub-origem cadastrada. Clique no botão <strong>+ Adicionar Sub-origem</strong> para mapear termos como "Instagram", "Reels" ou "Google".
              </div>
            )}
          </div>
          </>)}

          {type === 'whatsapp_api' && (
            <div style={{ borderTop: '1px solid var(--adm-border)', paddingTop: '20px', display: 'flex', flexDirection: 'column', gap: '12px' }}>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '12px', flexWrap: 'wrap' }}>
                <div style={{ fontSize: '0.94rem', fontWeight: 800, color: 'var(--adm-text-title)' }}>{callsOnly ? 'Ligação' : 'Ligação em outros negócios'}</div>
              {currentSourceId && (
                <button type="button" onClick={async () => {
                  try {
                    const r = await callApi<{ ok: boolean; status?: number; message?: string }>('call-check', { sourceId: currentSourceId });
                    if (r.ok) toast.success('Este número aceita ligações pelo F5.');
                    else toast.error(`Este número não abriu a linha de ligação${r.message ? `: ${r.message}` : ''}${r.status ? ` (código ${r.status})` : ''}.`);
                  } catch (e: any) { toast.error(e?.message || 'Não foi possível testar agora.'); }
                }}
                  style={{ padding: '6px 14px', borderRadius: '999px', fontSize: '0.74rem', fontWeight: 800, cursor: 'pointer', border: '1px solid var(--adm-border)', background: 'transparent', color: 'var(--adm-text-title)', whiteSpace: 'nowrap' }}>
                  Testar ligação
                </button>
              )}
              </div>
              <CallSharePicker venues={venues} value={callsOnly && callShare !== 'all' ? Array.from(new Set([venueId, ...callShare])) : callShare} onChange={setCallShare} callsOnly={callsOnly} reach={callReach} onReachChange={setCallReach} />
            </div>
          )}

          {/* 3. Área de Conexão WhatsApp (Apenas na Edição de Origem já Cadastrada) */}
          {currentSourceId && (
            <div style={{
              borderTop: '1px solid var(--adm-border)',
              paddingTop: '22px',
            }}>
              {connectionStatus === 'connected' ? (
                <div style={{
                  padding: '20px 24px',
                  borderRadius: '16px',
                  background: 'rgba(16, 185, 129, 0.08)',
                  border: '1.5px solid rgba(16, 185, 129, 0.35)',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  flexWrap: 'wrap',
                  gap: '16px',
                }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '16px' }}>
                    {connectedAvatar ? (
                      <img
                        src={connectedAvatar}
                        alt="WhatsApp Profile"
                        style={{ width: '52px', height: '52px', borderRadius: '50%', objectFit: 'cover', border: '2px solid #10B981' }}
                      />
                    ) : (
                      <div style={{ width: '52px', height: '52px', borderRadius: '50%', background: 'rgba(16, 185, 129, 0.2)', color: '#10B981', display: 'flex', alignItems: 'center', justifyContent: 'center', fontWeight: 900, fontSize: '1.2rem' }}>
                        WA
                      </div>
                    )}

                    <div>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                        <div style={{ fontSize: '1.02rem', fontWeight: 800, color: 'var(--adm-text-title)' }}>
                          {connectedProfileName || name || 'WhatsApp Oficial'}
                        </div>
                        <span style={{ display: 'inline-flex', alignItems: 'center', gap: '4px', fontSize: '0.68rem', fontWeight: 800, padding: '2px 8px', borderRadius: '6px', background: '#10B981', color: '#FFF' }}>
                          <ShieldCheck size={11} /> Conectado
                        </span>
                      </div>
                      <div style={{ fontSize: '0.84rem', color: '#10B981', fontWeight: 700, marginTop: '3px', display: 'flex', alignItems: 'center', gap: '4px' }}>
                        <Smartphone size={13} /> {formatPhone(connectedPhone) || 'Número Oficial Vinculado'}
                      </div>
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={handleDisconnect}
                    style={{
                      padding: '10px 18px',
                      borderRadius: '10px',
                      background: 'rgba(239, 68, 68, 0.12)',
                      border: '1px solid rgba(239, 68, 68, 0.3)',
                      color: '#EF4444',
                      fontSize: '0.80rem',
                      fontWeight: 800,
                      cursor: 'pointer',
                      display: 'flex',
                      alignItems: 'center',
                      gap: '6px',
                    }}
                  >
                    <RefreshCw size={14} />
                    <span>Desconectar / Trocar Aparelho</span>
                  </button>
                </div>
              ) : (
                <div style={{
                  padding: '22px 24px',
                  borderRadius: '16px',
                  background: 'var(--adm-bg-input)',
                  border: '1px dashed var(--adm-border)',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  flexWrap: 'wrap',
                  gap: '16px',
                }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '14px' }}>
                    <div style={{
                      width: '46px',
                      height: '46px',
                      borderRadius: '12px',
                      background: 'rgba(234, 179, 8, 0.15)',
                      color: '#EAB308',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                    }}>
                      <Smartphone size={22} />
                    </div>
                    <div>
                      <div style={{ fontSize: '0.96rem', fontWeight: 800, color: 'var(--adm-text-title)' }}>
                        WhatsApp Desconectado
                      </div>
                      <div style={{ fontSize: '0.78rem', color: 'var(--adm-text-muted)', marginTop: '2px' }}>
                        Conecte o aparelho com QR Code ou Código de Pareamento para começar a receber mensagens.
                      </div>
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={() => setIsConnectModalOpen(true)}
                    className="adm-btn-primary"
                    style={{
                      padding: '10px 20px',
                      borderRadius: '10px',
                      fontSize: '0.82rem',
                      fontWeight: 800,
                      display: 'flex',
                      alignItems: 'center',
                      gap: '8px',
                      background: '#10B981',
                      color: '#FFF',
                      border: 'none',
                      cursor: 'pointer',
                    }}
                  >
                    <QrCode size={16} />
                    <span>Conectar WhatsApp Agora</span>
                  </button>
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* ── BLOCO 3: SEÇÃO DE FORMULÁRIO (SE TYPE === 'form') ──────────── */}
      {type === 'form' && (
        <div style={{
          background: 'var(--adm-bg-card)',
          border: '1px solid var(--adm-border)',
          borderRadius: '20px',
          padding: '28px',
          display: 'flex',
          flexDirection: 'column',
          gap: '24px',
        }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
            <div style={{
              width: '36px',
              height: '36px',
              borderRadius: '10px',
              background: 'rgba(var(--brand-rgb, 59, 130, 246), 0.15)',
              color: 'var(--brand, #3B82F6)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
            }}>
              <FileText size={18} />
            </div>
            <div>
              <h2 style={{ fontSize: '1.05rem', fontWeight: 800, color: 'var(--adm-text-title)', margin: 0 }}>
                3. Configurações do Formulário Público
              </h2>
              <div style={{ fontSize: '0.78rem', color: 'var(--adm-text-muted)', marginTop: '2px' }}>
                Escolha os campos, a ordem e o que acontece depois do envio.
              </div>
            </div>
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(300px, 1fr))', gap: '18px' }}>
            {/* Título */}
            <div>
              <label style={{ display: 'block', fontSize: '0.76rem', fontWeight: 800, color: 'var(--adm-text-title)', marginBottom: '8px' }}>
                Título Principal do Formulário
              </label>
              <input
                type="text"
                value={formTitle}
                onChange={(e) => setFormTitle(e.target.value)}
                placeholder="Solicite seu Orçamento"
                className="adm-input"
                style={{ width: '100%', height: '46px', borderRadius: '12px', fontSize: '0.84rem', padding: '0 14px', boxSizing: 'border-box' }}
              />
            </div>
          </div>

          {/* Descrição */}
          <div>
            <label style={{ display: 'block', fontSize: '0.76rem', fontWeight: 800, color: 'var(--adm-text-title)', marginBottom: '8px' }}>
              Descrição / Subtítulo
            </label>
            <input
              type="text"
              value={formDescription}
              onChange={(e) => setFormDescription(e.target.value)}
              placeholder="Preencha os dados abaixo para receber nossa proposta completa."
              className="adm-input"
              style={{ width: '100%', height: '42px', borderRadius: '10px', fontSize: '0.82rem', padding: '0 14px', boxSizing: 'border-box' }}
            />
          </div>

          {/* Mensagem de Sucesso & Texto do Botão */}
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))', gap: '16px' }}>
            <div>
              <label style={{ display: 'block', fontSize: '0.76rem', fontWeight: 800, color: 'var(--adm-text-title)', marginBottom: '8px' }}>
                Mensagem de enviado (quando não redireciona)
              </label>
              <input
                type="text"
                value={successMessage}
                onChange={(e) => setSuccessMessage(e.target.value)}
                className="adm-input"
                style={{ width: '100%', height: '42px', borderRadius: '10px', fontSize: '0.82rem', padding: '0 14px', boxSizing: 'border-box' }}
              />
            </div>

            <div>
              <label style={{ display: 'block', fontSize: '0.76rem', fontWeight: 800, color: 'var(--adm-text-title)', marginBottom: '8px' }}>
                Texto do Botão de Envio
              </label>
              <input
                type="text"
                value={buttonText}
                onChange={(e) => setButtonText(e.target.value)}
                className="adm-input"
                style={{ width: '100%', height: '42px', borderRadius: '10px', fontSize: '0.82rem', padding: '0 14px', boxSizing: 'border-box' }}
              />
            </div>
          </div>

          {/* Modo do formulário: simples ou conversa em 2 etapas */}
          <div>
            <label style={{ display: 'block', fontSize: '0.76rem', fontWeight: 800, color: 'var(--adm-text-title)', marginBottom: '4px' }}>Modo do formulário</label>
            <div style={{ maxWidth: 360 }}>
              <Select value={convMode ? 'conversation' : 'simple'} onChange={e => setConvMode(e.target.value === 'conversation')} aria-label="Modo do formulário">
                <option value="simple">Formulário normal (todas as perguntas numa tela)</option>
                <option value="conversation">Typeform em 2 etapas (o lead nasce na etapa 1)</option>
              </Select>
            </div>
            {convMode && (
              <>
                <div style={{ fontSize: '0.74rem', color: 'var(--adm-text-muted)', margin: '8px 0 6px' }}>
                  Na etapa 1 o visitante conversa por texto e já vira lead, travado no funil como "Preenchendo formulário". Na etapa 2 responde uma pergunta por vez e o lead é liberado para o time. Em cada campo abaixo, escolha a etapa.
                </div>
                <label style={{ display: 'block', fontSize: '0.72rem', fontWeight: 700, color: 'var(--adm-text-muted)', marginBottom: 4 }}>Texto do consentimento (caixa de seleção; o link vai para a política de privacidade)</label>
                <textarea className="adm-input" rows={2} value={consentText} onChange={e => setConsentText(e.target.value)} style={{ width: '100%', boxSizing: 'border-box', borderRadius: 8, padding: '8px 10px', fontSize: '0.82rem' }} />
              </>
            )}
          </div>

          {/* Campos do formulário (qualquer campo da ficha do lead ou do funil de destino) */}
          <div>
            <label style={{ display: 'block', fontSize: '0.76rem', fontWeight: 800, color: 'var(--adm-text-title)', marginBottom: '4px' }}>
              Campos do formulário
            </label>
            <div style={{ fontSize: '0.74rem', color: 'var(--adm-text-muted)', marginBottom: '10px' }}>
              Escolha qualquer campo da ficha do lead{funnelId ? ' e do funil de destino' : ' (escolha o funil acima para ver também os campos dele)'}, arraste para definir a ordem
              e transforme campos de texto em lista de opções. Nome e WhatsApp são obrigatórios: é o mínimo para criar o lead.
            </div>
            <AdminFormFieldsBuilder
              fields={formFields}
              conversation={convMode}
              onChange={setFormFields}
              catalog={formFieldCatalog}
              canCreateFunnelField={Boolean(funnels.find(f => f.id === funnelId))}
              onCreateFunnelField={async (field) => {
                const target = funnels.find(f => f.id === funnelId);
                if (!target) throw new Error('Funil não encontrado.');
                await updateFunnel(target.id, { customFields: [...(target.customFields || []), field] });
              }}
            />
          </div>

          {/* Após o envio */}
          <div>
            <label style={{ display: 'block', fontSize: '0.76rem', fontWeight: 800, color: 'var(--adm-text-title)', marginBottom: '8px' }}>
              Depois que o visitante envia
            </label>
            <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', marginBottom: '10px' }}>
              {([['message', 'Mostrar mensagem de enviado'], ['redirect', 'Levar para outra página']] as const).map(([val, lbl]) => (
                <button
                  key={val}
                  type="button"
                  onClick={() => setAfterSubmit(val)}
                  style={{
                    padding: '8px 14px', borderRadius: '10px', fontSize: '0.78rem', fontWeight: 700, cursor: 'pointer',
                    border: `1px solid ${afterSubmit === val ? 'var(--adm-accent)' : 'var(--adm-border)'}`,
                    background: afterSubmit === val ? 'var(--adm-accent-bg)' : 'var(--adm-bg-input)',
                    color: afterSubmit === val ? 'var(--adm-accent)' : 'var(--adm-text-body)',
                  }}
                >
                  {lbl}
                </button>
              ))}
            </div>
            {afterSubmit === 'redirect' && (
              <input
                type="url"
                value={redirectUrl}
                onChange={(e) => setRedirectUrl(e.target.value)}
                placeholder="https://seusite.com.br/obrigado"
                className="adm-input"
                style={{ width: '100%', height: '42px', borderRadius: '10px', fontSize: '0.82rem', padding: '0 14px', boxSizing: 'border-box' }}
              />
            )}
            <div style={{ fontSize: '0.72rem', color: 'var(--adm-text-muted)', marginTop: '8px' }}>
              Todo envio guarda no lead a URL da página onde o formulário foi preenchido (com os parâmetros UTM, se houver).
            </div>
          </div>
        </div>
      )}

      {/* ── BLOCO 4: PAINEL DE TRIAGEM & ACOMPANHAMENTO DE LEADS (NA EDIÇÃO) ─── */}
      {currentSourceId && !callsOnly && (
        <div style={{
          background: 'var(--adm-bg-card)',
          border: '1px solid var(--adm-border)',
          borderRadius: '20px',
          padding: '24px 28px',
          display: 'flex',
          flexDirection: 'column',
          gap: '20px',
        }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '12px' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
              <div style={{
                width: '40px',
                height: '40px',
                borderRadius: '12px',
                background: 'rgba(212, 175, 55, 0.15)',
                color: 'var(--adm-accent)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
              }}>
                <Users size={20} />
              </div>
              <div>
                <h2 style={{ fontSize: '1.05rem', fontWeight: 800, color: 'var(--adm-text-title)', margin: 0 }}>
                  {type === 'whatsapp_api' ? '4. Triagem & Leads Desta Origem' : '3. Triagem & Leads Desta Origem'}
                </h2>
                <div style={{ fontSize: '0.78rem', color: 'var(--adm-text-muted)', marginTop: '2px' }}>
                  Acompanhe os leads captados por esta origem e direcione contatos que chegaram sem funil definido.
                </div>
              </div>
            </div>

            {/* Contadores Resumo */}
            <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
              <div style={{
                padding: '6px 14px',
                borderRadius: '10px',
                background: 'var(--adm-bg-input)',
                border: '1px solid var(--adm-border)',
                display: 'flex',
                alignItems: 'center',
                gap: '8px',
              }}>
                <span style={{ fontSize: '0.74rem', color: 'var(--adm-text-muted)', fontWeight: 700 }}>Total Captados:</span>
                <span style={{ fontSize: '0.86rem', fontWeight: 800, color: 'var(--adm-text-title)' }}>{originLeads.length}</span>
              </div>

              <div style={{
                padding: '6px 14px',
                borderRadius: '10px',
                background: undefinedFunnelLeads.length > 0 ? 'rgba(239, 68, 68, 0.12)' : 'rgba(16, 185, 129, 0.12)',
                border: `1px solid ${undefinedFunnelLeads.length > 0 ? 'rgba(239, 68, 68, 0.3)' : 'rgba(16, 185, 129, 0.3)'}`,
                color: undefinedFunnelLeads.length > 0 ? '#EF4444' : '#10B981',
                display: 'flex',
                alignItems: 'center',
                gap: '8px',
              }}>
                <span style={{ fontSize: '0.74rem', fontWeight: 700 }}>Sem Funil:</span>
                <span style={{ fontSize: '0.86rem', fontWeight: 900 }}>{undefinedFunnelLeads.length}</span>
              </div>
            </div>
          </div>

          {/* Feedback de Sucesso da Migração */}
          {migrationSuccessMsg && (
            <div style={{
              padding: '12px 16px',
              borderRadius: '10px',
              background: 'rgba(16, 185, 129, 0.15)',
              border: '1px solid #10B981',
              color: '#10B981',
              fontSize: '0.80rem',
              fontWeight: 800,
              display: 'flex',
              alignItems: 'center',
              gap: '8px',
            }}>
              <CheckCircle2 size={16} />
              <span>{migrationSuccessMsg}</span>
            </div>
          )}

          {/* Se houver leads sem funil, exibe a barra de ação de migração */}
          {undefinedFunnelLeads.length > 0 ? (
            <div style={{
              padding: '18px 22px',
              borderRadius: '16px',
              background: 'rgba(245, 158, 11, 0.08)',
              border: '1.5px solid rgba(245, 158, 11, 0.3)',
              display: 'flex',
              flexDirection: 'column',
              gap: '16px',
            }}>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '10px' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                  <AlertTriangle size={18} color="#F59E0B" />
                  <span style={{ fontSize: '0.88rem', fontWeight: 800, color: '#F59E0B' }}>
                    {undefinedFunnelLeads.length} lead(s) aguardando direcionamento para um Funil Comercial
                  </span>
                </div>
              </div>

              {/* Ação em lote para migrar todos */}
              <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
                <Select
                  value={migrationTargetFunnelId || funnelId || ''}
                  onChange={(e) => setMigrationTargetFunnelId(e.target.value)}
                  className="adm-input"
                  style={{
                    height: '42px',
                    borderRadius: '10px',
                    fontSize: '0.82rem',
                    padding: '0 14px',
                    background: 'var(--adm-bg-card)',
                    border: '1px solid var(--adm-border)',
                    color: 'var(--adm-text-title)',
                    minWidth: '220px',
                  }}
                >
                  <option value="" disabled>Escolha o funil de destino...</option>
                  <optgroup label="Funis Comerciais">
                    {commercialFunnels.map(f => (
                      <option key={f.id} value={f.id}>{f.name}</option>
                    ))}
                  </optgroup>
                  <optgroup label="Sucesso do Cliente (Pós-Venda)">
                    {postSaleFunnels.map(f => (
                      <option key={f.id} value={f.id}>{f.name}</option>
                    ))}
                  </optgroup>
                </Select>

                <button
                  type="button"
                  onClick={handleMigrateUndefinedLeads}
                  disabled={isMigrating}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: '6px',
                    padding: '10px 20px',
                    borderRadius: '10px',
                    background: '#10B981',
                    color: '#FFFFFF',
                    border: 'none',
                    fontSize: '0.82rem',
                    fontWeight: 800,
                    cursor: isMigrating ? 'not-allowed' : 'pointer',
                    boxShadow: '0 2px 8px rgba(16, 185, 129, 0.25)',
                    transition: 'background-color 0.15s ease, border-color 0.15s ease, color 0.15s ease, box-shadow 0.15s ease, opacity 0.15s ease, transform 0.15s ease',
                  }}
                >
                  <Target size={14} />
                  <span>{isMigrating ? 'Migrando leads...' : `Migrar ${undefinedFunnelLeads.length} Lead(s) para este Funil`}</span>
                </button>
              </div>

              {/* Tabela compacta dos leads indefinidos */}
              <div style={{
                maxHeight: '260px',
                overflowY: 'auto',
                border: '1px solid var(--adm-border)',
                borderRadius: '10px',
                background: 'var(--adm-bg-card)',
              }}>
                <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.78rem' }}>
                  <thead>
                    <tr style={{ background: 'var(--adm-bg-input)', borderBottom: '1px solid var(--adm-border)' }}>
                      <th style={{ padding: '8px 14px', textAlign: 'left', fontWeight: 800, color: 'var(--adm-text-muted)' }}>Lead</th>
                      <th style={{ padding: '8px 14px', textAlign: 'left', fontWeight: 800, color: 'var(--adm-text-muted)' }}>WhatsApp / Telefone</th>
                      <th style={{ padding: '8px 14px', textAlign: 'left', fontWeight: 800, color: 'var(--adm-text-muted)' }}>Chegada</th>
                      <th style={{ padding: '8px 14px', textAlign: 'right', fontWeight: 800, color: 'var(--adm-text-muted)' }}>Ação Rápida</th>
                    </tr>
                  </thead>
                  <tbody>
                    {undefinedFunnelLeads.slice(0, 15).map(l => (
                      <tr key={l.id} style={{ borderBottom: '1px solid var(--adm-border)' }}>
                        <td style={{ padding: '10px 14px', fontWeight: 800, color: 'var(--adm-text-title)' }}>
                          {l.name}
                        </td>
                        <td style={{ padding: '10px 14px', color: 'var(--adm-text-body)' }}>
                          {formatPhone(l.phone) || l.phone}
                        </td>
                        <td style={{ padding: '10px 14px', color: 'var(--adm-text-muted)' }}>
                          {new Date(l.createdAt).toLocaleDateString('pt-BR')}
                        </td>
                        <td style={{ padding: '10px 14px', textAlign: 'right' }}>
                          <button
                            type="button"
                            onClick={() => handleMigrateSingleLead(l.id, migrationTargetFunnelId || funnelId || availableVenueFunnels[0]?.id)}
                            style={{
                              padding: '4px 10px',
                              borderRadius: '6px',
                              background: 'rgba(16, 185, 129, 0.15)',
                              border: '1px solid #10B981',
                              color: '#10B981',
                              fontSize: '0.72rem',
                              fontWeight: 700,
                              cursor: 'pointer',
                            }}
                          >
                            Migrar
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          ) : (
            /* Nenhum lead com funil indefinido */
            <div style={{
              padding: '16px 20px',
              borderRadius: '12px',
              background: 'rgba(16, 185, 129, 0.08)',
              border: '1px solid rgba(16, 185, 129, 0.25)',
              color: '#10B981',
              display: 'flex',
              alignItems: 'center',
              gap: '10px',
              fontSize: '0.82rem',
              fontWeight: 700,
            }}>
              <CheckCircle2 size={18} />
              <span>
                Todos os {originLeads.length} leads captados por esta origem estão devidamente vinculados aos seus funis comerciais!
              </span>
            </div>
          )}
        </div>
      )}

      {/* ── Botão Salvar Flutuante / Fixo no Rodapé ───────────────────────── */}
      <div style={{
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'space-between',
        gap: '12px',
        paddingTop: '16px',
        borderTop: '1px solid var(--adm-border)',
      }}>
        {/* Excluir Origem (Seguro, apenas na edição e não-referral) */}
        <div>
          {currentSourceId && !isPaused && sourceToEdit?.type !== 'referral' && !isFinanceSource(sourceToEdit) && (
            <button
              type="button"
              onClick={handleDeleteSource}
              disabled={isDeleting}
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '6px',
                padding: '10px 18px',
                borderRadius: '12px',
                background: 'rgba(239, 68, 68, 0.1)',
                border: '1px solid rgba(239, 68, 68, 0.3)',
                color: '#EF4444',
                fontSize: '0.82rem',
                fontWeight: 800,
                cursor: isDeleting ? 'not-allowed' : 'pointer',
                opacity: isDeleting ? 0.6 : 1,
                transition: 'background-color 0.15s ease, border-color 0.15s ease, color 0.15s ease, box-shadow 0.15s ease, opacity 0.15s ease, transform 0.15s ease',
              }}
              onMouseEnter={(e) => e.currentTarget.style.background = 'rgba(239, 68, 68, 0.18)'}
              onMouseLeave={(e) => e.currentTarget.style.background = 'rgba(239, 68, 68, 0.1)'}
            >
              <Trash2 size={15} />
              <span>{isDeleting ? 'Excluindo...' : 'Excluir Origem'}</span>
            </button>
          )}
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
          <button
            type="button"
            onClick={onBack}
            style={{
              padding: '12px 24px',
              borderRadius: '12px',
              border: '1px solid var(--adm-border)',
              background: 'var(--adm-bg-card)',
              color: 'var(--adm-text-body)',
              fontSize: '0.84rem',
              fontWeight: 700,
              cursor: 'pointer',
            }}
          >
            Cancelar
          </button>

          <button
            type="button"
            onClick={handleSubmit}
            disabled={isSubmitting}
            className="adm-btn-primary"
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: '8px',
              padding: '12px 28px',
              borderRadius: '12px',
              fontSize: '0.86rem',
              fontWeight: 800,
              cursor: isSubmitting ? 'not-allowed' : 'pointer',
              opacity: isSubmitting ? 0.7 : 1,
            }}
          >
            <Check size={16} />
            <span>{isSubmitting ? 'Salvando...' : (currentSourceId ? 'Salvar Alterações' : 'Salvar Origem')}</span>
          </button>
        </div>
      </div>

      <AdminAddSubSourceModal
        isOpen={isAddSubModalOpen}
        onClose={() => setIsAddSubModalOpen(false)}
        onAddSubSource={(sub) => setSubSources(prev => [...prev, sub])}
      />

      <AdminWhatsAppConnectModal
        isOpen={isConnectModalOpen}
        onClose={() => setIsConnectModalOpen(false)}
        source={currentSourceId ? (sources.find(s => s.id === currentSourceId) || sourceToEdit || null) : null}
        onConnected={() => {
          setIsConnectModalOpen(false);
          setConnectionStatus('connected');
        }}
      />

      <AdminSourceFunnelSelectModal
        isOpen={isFunnelModalOpen}
        onClose={() => setIsFunnelModalOpen(false)}
        selectedFunnelId={funnelId}
        onSelectFunnel={(id) => {
          setFunnelId(id);
          setIsFunnelModalOpen(false);
          // Regra do F5 System: Vincular WhatsApp ao Pós-Venda ativa automaticamente a Caixa de Entrada deste funil
          if (id && id !== 'post_sale_default') {
            const targetF = funnels.find(f => f.id === id);
            const isPostSale = targetF?.isPostSale || targetF?.category === 'Pós-Venda' || targetF?.category === 'pos_venda';
            if (isPostSale && targetF && targetF.isEntryStageActive === false) {
              updateFunnel(targetF.id, { isEntryStageActive: true });
            }
          }
        }}
        funnels={availableVenueFunnels}
        venueName={venues.find(v => v.id === venueId)?.name}
      />

    </div>
  );
};
