import { Select } from '../ui';
import { contactService } from '../../services/contactService';
import { bySegment } from '../../utils/segment';
import React, { useState, useEffect, useMemo } from 'react';
import {
  X, UserPlus, Phone, User, Building2,
  Sparkles, ArrowRight, Loader2, GitBranch, AlertTriangle, CheckCircle2
} from 'lucide-react';
import { useAdminState } from '../../context/AdminStateContext';
import { useColdLeadSearch } from '../../hooks/useColdLeadSearch';
import type { CrmStage } from '../../types/admin';
import { maskPhoneInput, sanitizeBrazilianPhone } from '../../utils/phoneFormatter';
import { useUnitContactLookup } from '../../hooks/useUnitContactLookup';
import { ContactSuggestionsDropdown } from './contacts/ContactSuggestionsDropdown';

interface AdminNewLeadModalProps {
  isOpen: boolean;
  onClose: () => void;
  defaultFunnelId?: string;
  defaultVenueId?: string;
  currentFunnelName?: string | null;
  initialMode?: 'quick' | 'full';
  onLeadCreated?: (leadId: string) => void;
}

export const AdminNewLeadModal: React.FC<AdminNewLeadModalProps> = ({
  isOpen,
  onClose,
  defaultFunnelId,
  defaultVenueId,
  currentFunnelName,
  initialMode = 'quick',
  onLeadCreated,
}) => {
  const {
    venues,
    funnels,
    allFunnels,
    sources,
    activeVenueId,
    currentUser,
    leads,
    createLead
  } = useAdminState();

  const funnelsPool = useMemo(() => {
    return (allFunnels && allFunnels.length > 0) ? allFunnels : funnels;
  }, [allFunnels, funnels]);

  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  useColdLeadSearch(phone);
  const [venueId, setVenueId] = useState<string>('');

  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Localiza o funil atual em que o usuário está
  const targetFunnel = useMemo(() => {
    if (defaultFunnelId) {
      const found = funnelsPool.find(f =>
        f.id === defaultFunnelId ||
        f.name.toLowerCase().trim() === defaultFunnelId.toLowerCase().trim()
      );
      if (found) return found;
    }
    if (currentFunnelName) {
      const found = funnelsPool.find(f => f.name.toLowerCase().trim() === currentFunnelName.toLowerCase().trim());
      if (found) return found;
    }
    // Fallback: funil primário comercial ou primeiro disponível
    return funnelsPool.find(f => f.isPrimary && !f.isPostSale) || funnelsPool.find(f => !f.isPostSale) || funnelsPool[0] || null;
  }, [funnelsPool, defaultFunnelId, currentFunnelName]);

  // Nome de exibição do funil
  const displayFunnelName = currentFunnelName || targetFunnel?.name || 'Funil Comercial';

  // Casas vinculadas a este funil (Áudio 2: Funis Multi-Negócios liberam a seleção de qualquer unidade)
  const allowedVenuesForFunnel = useMemo(() => {
    if (!targetFunnel) return venues;

    // Se o funil for de toda a rede / geral
    if (!targetFunnel.venueId || targetFunnel.venueId === 'all') {
      return venues;
    }

    const vSet = new Set<string>();
    vSet.add(targetFunnel.venueId);

    // Adiciona unidades compartilhadas (sharedVenueIds ou venueIds)
    const funnelAny = targetFunnel as any;
    const sharedIds: string[] = funnelAny.sharedVenueIds || funnelAny.venueIds || [];
    if (Array.isArray(sharedIds)) {
      sharedIds.forEach(id => {
        if (id && id !== 'all') vSet.add(id);
      });
    }

    // Origens conectadas a este funil
    (sources || []).filter(s => s.funnelId === targetFunnel.id && s.venueId && s.venueId !== 'all').forEach(s => {
      vSet.add(s.venueId);
    });

    if (vSet.size > 0) {
      const filtered = venues.filter(v => vSet.has(v.id));
      if (filtered.length > 0) return filtered;
    }

    return venues;
  }, [targetFunnel, venues, sources]);

  // Se o funil só tem 1 casa de festas vinculada, a opção é unitária. Se tiver mais de uma, o usuário escolhe livremente!
  const isVenueFixedByFunnel = allowedVenuesForFunnel.length === 1;

  // Inicializar formulário ao abrir
  useEffect(() => {
    if (!isOpen) return;

    // Determinar a casa de festas padrão: se o funil alvo estiver vinculado a uma casa específica, prioriza ela
    let initialVenue = '';
    if (targetFunnel?.venueId && targetFunnel.venueId !== 'all') {
      initialVenue = targetFunnel.venueId;
    } else if (allowedVenuesForFunnel.length === 1) {
      initialVenue = allowedVenuesForFunnel[0].id;
    } else if (defaultVenueId && defaultVenueId !== 'all') {
      initialVenue = defaultVenueId;
    } else if (activeVenueId && activeVenueId !== 'all' && activeVenueId !== 'multi') {
      initialVenue = activeVenueId;
    } else {
      initialVenue = allowedVenuesForFunnel[0]?.id || venues[0]?.id || '';
    }
    setVenueId(initialVenue);
  }, [isOpen, defaultVenueId, activeVenueId, venues, targetFunnel, initialMode, allowedVenuesForFunnel]);

  // Verificação em Tempo Real de Lead Existente na MESMA unidade
  const matchedExistingLead = useMemo(() => {
    // Durante o salvamento o próprio lead recém-criado entra na lista: não pode acusar "já existe"
    if (isSubmitting) return null;
    const cleanDigits = sanitizeBrazilianPhone(phone);
    if (cleanDigits.length < 8) return null;

    return (leads || []).find(l => {
      if ((l as any).isDeleted) return false;
      if (l.isClient) return false;
      if (venueId && l.venueId && l.venueId !== venueId) return false;

      const lp = sanitizeBrazilianPhone(l.phone || '');
      if (!lp) return false;

      return lp === cleanDigits ||
        (cleanDigits.length >= 8 && lp.endsWith(cleanDigits.slice(-8))) ||
        (lp.length >= 8 && cleanDigits.endsWith(lp.slice(-8)));
    }) || null;
  }, [phone, leads, venueId, isSubmitting]);

  const scopedMasterId = currentUser?.masterId || currentUser?.id;
  const {
    suggestions: contactSuggestions,
    selectedContact: selectedLookupContact,
    setSelectedContact: setSelectedLookupContact,
    sameUnitPhoneMatch,
  } = useUnitContactLookup({
    masterId: scopedMasterId,
    venueId,
    nameQuery: name,
    phoneValue: phone,
    enabled: isOpen && !isSubmitting,
  });
  const [showSuggestions, setShowSuggestions] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);

    if (matchedExistingLead) {
      setErrorMsg(`Este contato já existe cadastrado como "${matchedExistingLead.name}" (${matchedExistingLead.code || 'LEAD'}). Clique no botão "Acessar Lead" para abrir sua ficha.`);
      return;
    }

    const cleanName = name.trim();
    const cleanPhoneDigits = sanitizeBrazilianPhone(phone);

    if (!cleanName) {
      setErrorMsg('Por favor, informe o nome do lead.');
      return;
    }

    if (cleanPhoneDigits.length < 10) {
      setErrorMsg('Informe um número de telefone/WhatsApp válido com DDD (mínimo 10 dígitos).');
      return;
    }

    const finalVenueId = venueId || (venues[0]?.id || '');
    if (!finalVenueId) {
      setErrorMsg(bySegment('Selecione uma casa de festas para vincular este lead.', 'Selecione o negócio deste lead.'));
      return;
    }

    const finalFunnelId = defaultFunnelId || targetFunnel?.id || funnelsPool[0]?.id || '';

    setIsSubmitting(true);

    try {
      // Determina a primeira etapa válida do funil
      let initialStage = 'new_lead';
      if (targetFunnel && targetFunnel.stages && targetFunnel.stages.length > 0) {
        if (targetFunnel.isEntryStageActive) {
          const entryStage = targetFunnel.stages.find(s => s.id === 'new_lead' || s.name.toLowerCase().includes('entrada'));
          initialStage = entryStage ? entryStage.id : targetFunnel.stages[0].id;
        } else {
          const activeStages = targetFunnel.stages.filter(s => s.id !== 'new_lead' && !s.name.toLowerCase().includes('entrada') && !s.isWon && !s.isLoss);
          initialStage = activeStages[0]?.id || targetFunnel.stages[0].id;
        }
      }

      // Telefone de fornecedor ou colaborador: só vira lead com confirmação
      const masterId = currentUser?.masterId || currentUser?.id || '';
      const person = masterId ? await contactService.findExisting(masterId, { phones: [cleanPhoneDigits] }) : null;
      const role = person?.isSupplier ? 'fornecedor' : person?.isCollaborator ? 'colaborador' : null;
      if (role && !window.confirm(`Essa pessoa é ${role}. Transformar em lead? As mensagens dela para os números deste funil passam a ser comerciais.`)) return;

      const newId = await createLead({
        ...(role ? { customFieldValues: { partnerPromoted: true, promotedFunnelId: finalFunnelId } } : {}),
        name: cleanName,
        phone: cleanPhoneDigits,
        venueId: finalVenueId,
        funnelId: finalFunnelId,
        stage: initialStage as CrmStage,
        source: 'cadastro_interno',
        sourceName: 'Cadastro Rápido',
        createdBy: currentUser?.id,
        createdByName: currentUser?.name || 'Cadastro Manual',
        createdByAvatar: currentUser?.avatarUrl,
      });

      if (role) await contactService.markPromotedLead(masterId, cleanPhoneDigits);

      if (onLeadCreated) {
        onLeadCreated(newId);
      }
      onClose();
    } catch (err: any) {
      console.error('Erro ao criar lead:', err);
      setErrorMsg(err?.message || 'Falha ao salvar o novo lead. Tente novamente.');
    } finally {
      setIsSubmitting(false);
    }
  };

  if (!isOpen) return null;

  const fixedVenueName = venues.find(v => v.id === targetFunnel?.venueId)?.name;

  return (
    <div
      style={{
        position: 'fixed',
        inset: 0,
        backgroundColor: 'rgba(15, 23, 42, 0.45)',
        backdropFilter: 'blur(4px)',
        zIndex: 9999,
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: '16px',
        animation: 'fadeIn 0.15s ease-out',
      }}
      onClick={(e) => {
        if (e.target === e.currentTarget && !isSubmitting) onClose();
      }}
    >
      <div
        style={{
          width: '100%',
          maxWidth: '520px',
          backgroundColor: 'var(--adm-bg-card, #FFFFFF)',
          border: '1px solid var(--adm-border, #E2E8F0)',
          borderRadius: '12px',
          boxShadow: '0 20px 40px -10px rgba(0, 0, 0, 0.16)',
          display: 'flex',
          flexDirection: 'column',
          overflow: 'hidden',
          animation: 'slideUp 0.2s cubic-bezier(0.16, 1, 0.3, 1)',
        }}
        onClick={(e) => e.stopPropagation()}
      >
        {/* ── HEADER ── */}
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            padding: '16px 20px',
            borderBottom: '1px solid var(--adm-border, #E2E8F0)',
            background: 'var(--adm-bg-surface, #F8FAFC)',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
            <div
              style={{
                width: '36px',
                height: '36px',
                borderRadius: '10px',
                background: 'rgba(16, 185, 129, 0.12)',
                color: '#10B981',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
              }}
            >
              <UserPlus size={18} />
            </div>
            <div>
              <h2 style={{ fontSize: '1rem', fontWeight: 800, color: 'var(--adm-text-title, #0F172A)', margin: 0 }}>
                Adicionar Lead
              </h2>
              <div style={{ display: 'flex', alignItems: 'center', gap: '6px', marginTop: '3px' }}>
                <span
                  style={{
                    fontSize: '0.72rem',
                    fontWeight: 700,
                    color: targetFunnel?.badgeColor || 'var(--adm-accent, var(--brand, #0284C7))',
                    background: targetFunnel?.badgeColor ? `${targetFunnel.badgeColor}18` : 'rgba(var(--brand-rgb, 2, 132, 199), 0.08)',
                    padding: '2px 8px',
                    borderRadius: '6px',
                    border: `1px solid ${targetFunnel?.badgeColor ? `${targetFunnel.badgeColor}35` : 'rgba(var(--brand-rgb, 2, 132, 199), 0.2)'}`,
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '4px',
                  }}
                >
                  <GitBranch size={11} />
                  <span>Destino: <strong>{displayFunnelName}</strong>{isVenueFixedByFunnel ? ` • ${fixedVenueName}` : ''}</span>
                </span>
              </div>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            disabled={isSubmitting}
            style={{
              background: 'transparent',
              border: 'none',
              color: 'var(--adm-text-muted, #64748B)',
              padding: '6px',
              borderRadius: '6px',
              cursor: 'pointer',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              transition: 'color 0.15s ease',
            }}
            onMouseEnter={(e) => e.currentTarget.style.color = 'var(--adm-text-title, #0F172A)'}
            onMouseLeave={(e) => e.currentTarget.style.color = 'var(--adm-text-muted, #64748B)'}
          >
            <X size={18} />
          </button>
        </div>

        {/* ── FORM BODY (SIMPLIFICADO) ── */}
        <form onSubmit={handleSubmit} style={{ padding: '16px 20px 20px 20px', display: 'flex', flexDirection: 'column', gap: '14px', background: 'var(--adm-bg-card, #FFFFFF)' }}>
          {errorMsg && (
            <div
              style={{
                padding: '10px 14px',
                backgroundColor: 'rgba(239, 68, 68, 0.08)',
                border: '1px solid rgba(239, 68, 68, 0.25)',
                borderRadius: '8px',
                color: '#DC2626',
                fontSize: '0.78rem',
                lineHeight: 1.4,
                fontWeight: 600,
              }}
            >
              {errorMsg}
            </div>
          )}

          {/* Casa de Festas Vinculada */}
          <div>
            <label style={{ display: 'block', fontSize: '0.75rem', fontWeight: 700, color: 'var(--adm-text-title, #0F172A)', marginBottom: '5px' }}>
              {bySegment('Casa de Festa Vinculada', 'Negócio')} <span style={{ color: '#EF4444' }}>*</span>
            </label>
            <div style={{ position: 'relative' }}>
              <div style={{ position: 'absolute', left: '10px', top: '50%', transform: 'translateY(-50%)', color: 'var(--adm-text-muted, #64748B)' }}>
                <Building2 size={14} />
              </div>
              <Select
                value={venueId}
                disabled={isVenueFixedByFunnel}
                onChange={(e) => { setVenueId(e.target.value); setSelectedLookupContact(null); }}
                style={{
                  width: '100%',
                  height: '38px',
                  paddingLeft: '30px',
                  paddingRight: '10px',
                  backgroundColor: 'var(--adm-bg-input, #F8FAFC)',
                  border: '1px solid var(--adm-border, #CBD5E1)',
                  borderRadius: '8px',
                  color: 'var(--adm-text-title, #0F172A)',
                  fontSize: '0.8rem',
                  outline: 'none',
                  cursor: isVenueFixedByFunnel ? 'not-allowed' : 'pointer',
                  opacity: isVenueFixedByFunnel ? 0.8 : 1,
                  boxSizing: 'border-box',
                }}
              >
                {allowedVenuesForFunnel.map(v => (
                  <option key={v.id} value={v.id}>{v.name}</option>
                ))}
              </Select>
            </div>
          </div>

          {/* Nome Completo com Autocomplete do Negócio */}
          <div style={{ position: 'relative' }}>
            <label style={{ display: 'block', fontSize: '0.75rem', fontWeight: 700, color: 'var(--adm-text-title, #0F172A)', marginBottom: '5px' }}>
              Nome do Lead <span style={{ color: '#EF4444' }}>*</span>
            </label>
            <div style={{ position: 'relative' }}>
              <div style={{ position: 'absolute', left: '11px', top: '50%', transform: 'translateY(-50%)', color: 'var(--adm-text-muted, #64748B)' }}>
                <User size={15} />
              </div>
              <input
                type="text"
                autoFocus
                required
                value={name}
                onFocus={() => setShowSuggestions(true)}
                onBlur={() => setTimeout(() => setShowSuggestions(false), 180)}
                onChange={(e) => {
                  setName(e.target.value);
                  setSelectedLookupContact(null);
                  setShowSuggestions(true);
                }}
                placeholder="Digite o nome para buscar ou cadastrar..."
                style={{
                  width: '100%',
                  height: '38px',
                  paddingLeft: '34px',
                  paddingRight: '12px',
                  backgroundColor: 'var(--adm-bg-input, #F8FAFC)',
                  border: '1px solid var(--adm-border, #CBD5E1)',
                  borderRadius: '8px',
                  color: 'var(--adm-text-title, #0F172A)',
                  fontSize: '0.82rem',
                  outline: 'none',
                  boxSizing: 'border-box',
                }}
              />
            </div>
            {showSuggestions && (
              <ContactSuggestionsDropdown
                suggestions={contactSuggestions}
                onSelect={(c) => {
                  setSelectedLookupContact(c);
                  setName(c.name);
                  setPhone(maskPhoneInput(c.whatsappPhone || c.primaryPhone || ''));
                  setShowSuggestions(false);
                }}
              />
            )}
          </div>

          {/* WhatsApp / Telefone */}
          <div>
            <label style={{ display: 'block', fontSize: '0.75rem', fontWeight: 700, color: 'var(--adm-text-title, #0F172A)', marginBottom: '5px' }}>
              WhatsApp do Lead <span style={{ color: '#EF4444' }}>*</span>
            </label>
            <div style={{ position: 'relative' }}>
              <div style={{ position: 'absolute', left: '11px', top: '50%', transform: 'translateY(-50%)', color: 'var(--adm-text-muted, #64748B)' }}>
                <Phone size={15} />
              </div>
              <input
                type="tel"
                required
                value={phone}
                onChange={(e) => setPhone(maskPhoneInput(e.target.value))}
                placeholder="(21) 99999-9999"
                style={{
                  width: '100%',
                  height: '38px',
                  paddingLeft: '34px',
                  paddingRight: '12px',
                  backgroundColor: 'var(--adm-bg-input, #F8FAFC)',
                  border: `1px solid ${matchedExistingLead ? '#F59E0B' : 'var(--adm-border, #CBD5E1)'}`,
                  borderRadius: '8px',
                  color: 'var(--adm-text-title, #0F172A)',
                  fontSize: '0.82rem',
                  outline: 'none',
                  boxSizing: 'border-box',
                }}
              />
            </div>

            {/* Alerta de Contato Já Existente (Áudio 2) */}
            {matchedExistingLead && (
              <div style={{
                marginTop: '8px',
                padding: '12px 14px',
                borderRadius: '10px',
                background: 'rgba(245, 158, 11, 0.08)',
                border: '1.5px solid rgba(245, 158, 11, 0.4)',
                display: 'flex',
                flexDirection: 'column',
                gap: '8px',
                animation: 'fadeIn 0.15s ease-out',
              }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px', color: '#D97706', fontSize: '0.78rem', fontWeight: 800 }}>
                  <AlertTriangle size={15} />
                  <span>Esse contato já existe. Deseja ser encaminhado para ele?</span>
                </div>

                <div style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  flexWrap: 'wrap',
                  gap: '8px',
                  background: 'var(--adm-bg-card, #FFFFFF)',
                  padding: '8px 12px',
                  borderRadius: '8px',
                  border: '1px solid rgba(245, 158, 11, 0.25)',
                }}>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '2px' }}>
                    <div style={{ fontSize: '0.82rem', fontWeight: 800, color: 'var(--adm-text-title, #0F172A)' }}>
                      {matchedExistingLead.name}
                    </div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: '0.70rem', color: 'var(--adm-text-muted, #64748B)' }}>
                      <span>Código: <strong style={{ color: 'var(--adm-text-title)' }}>{matchedExistingLead.code || 'LEAD'}</strong></span>
                      <span>•</span>
                      <span>{matchedExistingLead.phone}</span>
                      <span>•</span>
                      <span style={{
                        fontWeight: 700,
                        color: (matchedExistingLead as any).status === 'archived' || (matchedExistingLead.stage as string) === 'archived' ? '#94A3B8' : 'var(--brand, #2563EB)',
                      }}>
                        {(matchedExistingLead as any).status === 'archived' || (matchedExistingLead.stage as string) === 'archived'
                          ? 'Arquivado'
                          : `${funnelsPool.find(f => f.id === matchedExistingLead.funnelId)?.name || 'Funil Comercial'} (${matchedExistingLead.stage})`}
                      </span>
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={() => {
                      if (onLeadCreated) {
                        onLeadCreated(matchedExistingLead.id);
                      }
                      onClose();
                    }}
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: '5px',
                      padding: '5px 10px',
                      borderRadius: '6px',
                      background: '#F59E0B',
                      border: 'none',
                      color: '#FFFFFF',
                      fontSize: '0.72rem',
                      fontWeight: 800,
                      cursor: 'pointer',
                      boxShadow: '0 2px 6px rgba(245, 158, 11, 0.25)',
                      transition: 'background-color 0.15s ease, border-color 0.15s ease, color 0.15s ease, box-shadow 0.15s ease, opacity 0.15s ease, transform 0.15s ease',
                    }}
                  >
                    <span>Acessar Lead</span>
                    <ArrowRight size={12} />
                  </button>
                </div>
              </div>
            )}
            {/* Aviso de Contato Já Existente neste Negócio (será vinculado) */}
            {!matchedExistingLead && (selectedLookupContact || sameUnitPhoneMatch) && (
              <div style={{
                marginTop: '8px',
                padding: '10px 12px',
                borderRadius: '8px',
                background: 'rgba(16, 185, 129, 0.08)',
                border: '1px solid rgba(16, 185, 129, 0.3)',
                display: 'flex',
                alignItems: 'center',
                gap: '8px',
                color: '#059669',
                fontSize: '0.75rem',
                fontWeight: 700,
              }}>
                <CheckCircle2 size={15} style={{ flexShrink: 0 }} />
                <span>
                  Contato já salvo neste negócio ({(selectedLookupContact || sameUnitPhoneMatch)?.name}). Este lead será vinculado a ele automaticamente.
                </span>
              </div>
            )}
          </div>

          {/* Informativo de Automação */}
          <div
            style={{
              padding: '8px 12px',
              borderRadius: '8px',
              background: 'rgba(var(--brand-rgb, 20, 169, 215), 0.06)',
              border: '1px dashed rgba(var(--brand-rgb, 20, 169, 215), 0.3)',
              display: 'flex',
              alignItems: 'center',
              gap: '8px',
            }}
          >
            <Sparkles size={14} style={{ color: 'var(--adm-accent, var(--brand, #14A9D7))', flexShrink: 0 }} />
            <span style={{ fontSize: '0.72rem', color: 'var(--adm-text-muted, #64748B)', lineHeight: 1.3 }}>
              Ao salvar, a <strong>Caixa de Atendimento WhatsApp</strong> deste lead será aberta imediatamente.
            </span>
          </div>

          {/* ── FOOTER ACTIONS ── */}
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'flex-end',
              gap: '10px',
              marginTop: '6px',
              paddingTop: '14px',
              borderTop: '1px solid var(--adm-border, #E2E8F0)',
            }}
          >
            <button
              type="button"
              onClick={onClose}
              disabled={isSubmitting}
              style={{
                background: 'transparent',
                border: '1px solid var(--adm-border, #CBD5E1)',
                color: 'var(--adm-text-muted, #64748B)',
                borderRadius: '8px',
                padding: '8px 14px',
                fontSize: '0.78rem',
                fontWeight: 600,
                cursor: 'pointer',
              }}
            >
              Cancelar
            </button>

            <button
              type="submit"
              disabled={isSubmitting}
              style={{
                background: '#10B981',
                color: '#fff',
                border: 'none',
                borderRadius: '8px',
                padding: '8px 18px',
                fontSize: '0.8rem',
                fontWeight: 700,
                cursor: isSubmitting ? 'not-allowed' : 'pointer',
                display: 'flex',
                alignItems: 'center',
                gap: '7px',
                boxShadow: '0 2px 8px rgba(16, 185, 129, 0.35)',
                transition: 'background-color 0.15s ease, border-color 0.15s ease, color 0.15s ease, box-shadow 0.15s ease, opacity 0.15s ease, transform 0.15s ease',
              }}
            >
              {isSubmitting ? (
                <>
                  <Loader2 size={15} className="animate-spin" />
                  <span>Cadastrando...</span>
                </>
              ) : (
                <>
                  <span>Criar Lead</span>
                  <ArrowRight size={15} />
                </>
              )}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
