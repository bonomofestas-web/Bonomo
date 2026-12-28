import { askUpgrade } from '../../utils/upgrade';
import { SmartVenueLogo } from '../common/SmartVenueLogo';
import { isServices } from '../../utils/segment';
import { NEUTRAL_COVER } from '../../utils/neutralCover';
import { toast } from 'sonner';
import { HeaderActions } from './HeaderActions';
import React, { useState, useEffect, useCallback, useRef } from 'react';
import { WhatsAppBrandIcon } from './WhatsAppBrandIcon';
import { VenueHighlights } from './venues/VenueHighlights';
import { VenueIndicators } from './venues/VenueIndicators';
import { Building2, Calendar, Plus, MapPin, Trash2, ArrowLeft, Users, Target, Phone, Mail, ChevronRight, Loader2, Navigation, Image as ImageIcon, Camera, Pencil, Upload, Check, Power, Gift, FileText, Link2 } from 'lucide-react';
import { useAdminState } from '../../context/AdminStateContext';
import { isEventsSegment } from '../../utils/entitlements';
import { NewBusinessWizard } from './venues/NewBusinessWizard';
import { AdminVenueBaselineCard } from './AdminVenueBaselineCard';
import { AdminAgendaAvailabilityModal } from './AdminAgendaAvailabilityModal';
import { AdminDeleteVenueModal } from './AdminDeleteVenueModal';
import { formatPhone } from '../../utils/phoneFormatter';
import { cloudflareR2Service } from '../../lib/cloudflareR2';
import type { Venue } from '../../types/admin';
import { isUserDirector } from '../../utils/accessPermissions';

/** Símbolo, cor e nome de cada tipo de canal de origem. */
const originOf = (type?: string): { icon: React.ReactNode; color: string; label: string } => {
  if (type === 'whatsapp_api') return { icon: <WhatsAppBrandIcon size={20} />, color: '#25D366', label: 'WhatsApp' };
  if (type === 'referral') return { icon: <Gift size={20} />, color: '#EC4899', label: 'Indicação' };
  if (type === 'form') return { icon: <FileText size={20} />, color: '#3B82F6', label: 'Formulário' };
  if (type === 'tracking_link') return { icon: <Link2 size={20} />, color: '#F59E0B', label: 'Link rastreável' };
  return { icon: <Target size={20} />, color: 'var(--adm-accent)', label: 'Canal' };
};

interface AdminVenuesViewProps {
  onNavigateToFunnel?: (funnelId: string) => void;
  headerSwitcher?: React.ReactNode;
  /** Aberto a partir do Workspace: vai direto ao negócio (ou ao cadastro) e o retorno volta para lá. */
  openVenueId?: string;
  openCreate?: boolean;
  onBack?: () => void;
}

export const AdminVenuesView: React.FC<AdminVenuesViewProps> = ({ onNavigateToFunnel, headerSwitcher, openVenueId, openCreate, onBack }) => {
  const { 
    venues, 
    collaborators, 
    leads, 
    funnels,
    sources,
    debutantes, 
    currentUser,
    deleteVenue,
    updateVenue,
    entitlements,
    activeVenueId,
  } = useAdminState();

  const [showBaseline, setShowBaseline] = useState(false);
  const [viewMode, setViewMode] = useState<'list' | 'detail'>(openVenueId ? 'detail' : 'list');
  const [selectedVenueId, setSelectedVenueId] = useState<string | null>(openVenueId || null);
  const [venueToDelete, setVenueToDelete] = useState<Venue | null>(null);
  const [planningVenueId, setPlanningVenueId] = useState<string | null>(null);

  // cadastro de novo negócio (toma o lugar da tela)
  const [isVenueModalOpen, setIsVenueModalOpen] = useState(Boolean(openCreate));

  // ── Edição Dinâmica & Uploads Nativos R2 ──────────────────────────────────
  const [editingField, setEditingField] = useState<string | null>(null);
  const [editingValue, setEditingValue] = useState<string | number>('');

  // Dropdown de ações de mídia: 'banner' | 'logo' | 'ballroom' | 'video' | null
  const [openMediaMenu, setOpenMediaMenu] = useState<'banner' | 'logo' | 'ballroom' | 'video' | null>(null);

  // Status de upload
  const [uploadingField, setUploadingField] = useState<string | null>(null);
  const [uploadSuccessField, setUploadSuccessField] = useState<string | null>(null);

  // Refs para inputs de arquivo ocultos
  const bannerFileInputRef = useRef<HTMLInputElement>(null);
  const logoFileInputRef = useRef<HTMLInputElement>(null);
  const ballroomFileInputRef = useRef<HTMLInputElement>(null);

  const selectedVenue = venues.find(v => v.id === selectedVenueId) || null;

  // Negócio selecionada no topo (ou conta de uma unidade só): a configuração abre direto nela, sem lista de unidades
  const lockedVenueId = onBack ? null : activeVenueId && activeVenueId !== 'all' && activeVenueId !== 'multi' && venues.some(v => v.id === activeVenueId)
    ? activeVenueId
    : (venues.length === 1 ? venues[0].id : null);
  useEffect(() => {
    if (lockedVenueId && (viewMode !== 'detail' || selectedVenueId !== lockedVenueId)) {
      setSelectedVenueId(lockedVenueId);
      setViewMode('detail');
      setEditingField(null);
      setOpenMediaMenu(null);
    }
  }, [lockedVenueId, viewMode, selectedVenueId]);

  // Upload direto para Cloudflare R2 com atualização instantânea e feedback visual
  const handleFileUpload = useCallback(async (
    field: 'bannerImageUrl' | 'logoUrl' | 'ballroomImageUrl',
    file: File
  ) => {
    if (!selectedVenue) return;
    setOpenMediaMenu(null);
    setUploadingField(field);
    try {
      const url = await cloudflareR2Service.uploadFile(file, 'venues');
      const updates: Partial<Venue> = { [field]: url };
      await updateVenue(selectedVenue.id, updates);
      setUploadSuccessField(field);
      setTimeout(() => setUploadSuccessField(null), 2500);
    } catch (err) {
      console.error('Erro ao fazer upload de mídia:', field, err);
      toast.warning('Não foi possível enviar o arquivo. Verifique sua conexão e tente novamente.');
    } finally {
      setUploadingField(null);
    }
  }, [selectedVenue, updateVenue]);

  // Salva um campo individualmente e sai do modo edição daquele campo
  const handleQuickSave = useCallback(async (field: string, value: string | number) => {
    if (!selectedVenue) return;
    const trimmed = typeof value === 'string' ? value.trim() : value;
    if (trimmed === '' && field === 'name') return; // nome não pode ficar vazio
    try {
      await updateVenue(selectedVenue.id, { [field]: trimmed || undefined });
    } catch (err) {
      console.error('Erro ao salvar campo:', field, err);
    } finally {
      setEditingField(null);
    }
  }, [selectedVenue, updateVenue]);

  const startEditing = useCallback((field: string, currentValue: string | number) => {
    setEditingField(field);
    setEditingValue(currentValue ?? '');
    setOpenMediaMenu(null);
  }, []);

  const commitEdit = useCallback(() => {
    if (editingField) handleQuickSave(editingField, editingValue);
  }, [editingField, editingValue, handleQuickSave]);

  const handleKeyDown = useCallback((e: React.KeyboardEvent) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      commitEdit();
    }
    if (e.key === 'Escape') {
      setEditingField(null);
    }
  }, [commitEdit]);

  // Antes de abrir o cadastro, confere se o plano ainda tem vaga de unidade
  const venueLimit = entitlements?.limits?.venues;
  const atVenueLimit = typeof venueLimit === 'number' && (venues || []).length > 0 && (venues || []).length >= venueLimit && !currentUser?.isDev;
  const handleOpenCreate = () => {
    if (atVenueLimit) { askUpgrade('venues'); return; }
    setIsVenueModalOpen(true);
  };

  const handleSelectVenueDetail = (v: Venue) => {
    setSelectedVenueId(v.id);
    setViewMode('detail');
    setEditingField(null);
    setOpenMediaMenu(null);
  };

  const handleDelete = (v: Venue) => {
    setVenueToDelete(v);
  };

  if (isVenueModalOpen) return <NewBusinessWizard onClose={() => { setIsVenueModalOpen(false); if (openCreate) onBack?.(); }} />;

  // ───────────────────────────────────────────────────────────────────────────
  // MODE 1: VENUE DETAILS — LANDING PAGE VIEW (com Edição Dinâmica Facebook)
  // ───────────────────────────────────────────────────────────────────────────
  if (viewMode === 'detail' && selectedVenue) {
    const venueDebutantes = debutantes.filter(d => d.venueId === selectedVenue.id);
    const venueCollaborators = collaborators.filter(c =>
      c.venueId === selectedVenue.id ||
      c.venueId === 'all' ||
      (c.venueIds || []).includes(selectedVenue.id)
    );
    const venueSources = sources.filter(s => s.venueId === selectedVenue.id || s.venueId === 'all');

    const bannerCoverUrl = selectedVenue.bannerImageUrl || selectedVenue.ballroomImageUrl
      || NEUTRAL_COVER;
    const invitePhotoUrl = selectedVenue.ballroomImageUrl || selectedVenue.bannerImageUrl
      || NEUTRAL_COVER;

    const mapsDirectLink = `https://maps.google.com/?q=${encodeURIComponent(`${selectedVenue.name} ${selectedVenue.address || ''}`)}`.trim();
    const mapEmbedSrc = `https://maps.google.com/maps?q=${encodeURIComponent(selectedVenue.address || selectedVenue.name)}&t=&z=15&ie=UTF8&iwloc=&output=embed`;

    // Estilo de input transparente que mantém a altura e aparência do texto original
    const ghostInput = (extra?: React.CSSProperties): React.CSSProperties => ({
      background: 'transparent',
      border: 'none',
      borderBottom: '1.5px solid var(--adm-accent)',
      outline: 'none',
      color: 'inherit',
      fontSize: 'inherit',
      fontWeight: 'inherit',
      fontFamily: "'Plus Jakarta Sans', sans-serif",
      lineHeight: 'inherit',
      padding: '4px 6px',
      width: '100%',
      boxSizing: 'border-box' as const,
      ...extra,
    });

    // Botão de lápis inline — aparece ao lado de texto editável
    const PencilBtn = ({ field, value, size = 11 }: { field: string; value: string | number; size?: number }) => (
      <button
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          startEditing(field, value);
        }}
        title="Editar"
        style={{
          background: 'rgba(212,175,55,0.12)',
          border: '1px solid rgba(212,175,55,0.3)',
          borderRadius: '6px',
          padding: '3px 6px',
          cursor: 'pointer',
          display: 'inline-flex',
          alignItems: 'center',
          color: 'var(--adm-accent)',
          marginLeft: '6px',
          flexShrink: 0,
          verticalAlign: 'middle',
          opacity: 0.75,
          transition: 'background-color 0.15s ease, border-color 0.15s ease, color 0.15s ease, box-shadow 0.15s ease, opacity 0.15s ease, transform 0.15s ease',
        }}
        onMouseEnter={e => { e.currentTarget.style.opacity = '1'; }}
        onMouseLeave={e => { e.currentTarget.style.opacity = '0.75'; }}
      >
        <Pencil size={size} />
      </button>
    );

    return (
      <div 
        onClick={() => setOpenMediaMenu(null)}
        style={{
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          width: '100%',
          padding: '24px 20px 80px 20px',
          boxSizing: 'border-box',
          animation: 'fadeIn 0.25s ease-out',
          fontFamily: "'Plus Jakarta Sans', sans-serif",
        }}
      >
        {/* Hidden File Inputs for Native Direct Uploads */}
        <input
          type="file"
          ref={bannerFileInputRef}
          accept="image/*"
          style={{ display: 'none' }}
          onChange={(e) => {
            if (e.target.files?.[0]) handleFileUpload('bannerImageUrl', e.target.files[0]);
            e.target.value = '';
          }}
        />
        <input
          type="file"
          ref={logoFileInputRef}
          accept="image/*"
          style={{ display: 'none' }}
          onChange={(e) => {
            if (e.target.files?.[0]) handleFileUpload('logoUrl', e.target.files[0]);
            e.target.value = '';
          }}
        />
        <input
          type="file"
          ref={ballroomFileInputRef}
          accept="image/*"
          style={{ display: 'none' }}
          onChange={(e) => {
            if (e.target.files?.[0]) handleFileUpload('ballroomImageUrl', e.target.files[0]);
            e.target.value = '';
          }}
        />

        {/* Container Centralizado Mais Estreito (Estilo Landing Page Premium) */}
        <div style={{
          width: '100%',
          maxWidth: '1080px',
          display: 'flex',
          flexDirection: 'column',
          gap: '24px',
        }}>
          {/* Top Header Navigation Bar (Limpo: apenas retorno) */}
          <div style={{ display: lockedVenueId ? 'none' : 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '14px' }}>
            <button
              type="button"
              onClick={() => (onBack ? onBack() : setViewMode('list'))}
              style={{
                background: 'var(--adm-bg-card)',
                border: '1px solid var(--adm-border)',
                color: 'var(--adm-text-title)',
                borderRadius: '10px',
                padding: '8px 14px',
                fontSize: '0.8rem',
                fontWeight: 700,
                cursor: 'pointer',
                display: 'flex',
                alignItems: 'center',
                gap: '6px',
                transition: 'background-color 0.15s ease, border-color 0.15s ease, color 0.15s ease, box-shadow 0.15s ease, opacity 0.15s ease, transform 0.15s ease',
              }}
            >
              <ArrowLeft size={16} />
              <span>{'Todos os negócios'}</span>
            </button>
          </div>

          {/* ── 1. BANNER PANORÂMICO COM EDIÇÃO DINÂMICA DIRETA ─────────────────────────── */}
          <div style={{
            background: 'var(--adm-bg-card)',
            border: '1px solid var(--adm-border)',
            borderRadius: '24px',
            overflow: 'hidden',
            boxShadow: '0 16px 48px rgba(0,0,0,0.4)',
            position: 'relative',
            filter: selectedVenue.active === false ? 'grayscale(100%)' : 'none',
            transition: 'filter 0.3s ease',
          }}>
            {/* Banner Background */}
            <div style={{
              height: '300px',
              position: 'relative',
              backgroundImage: `url(${bannerCoverUrl})`,
              backgroundSize: 'cover',
              backgroundPosition: 'center',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              textAlign: 'center',
              padding: '28px 20px',
            }}>
              {/* Vignette */}
              <div style={{
                position: 'absolute',
                inset: 0,
                background: 'radial-gradient(circle at center, rgba(15,16,24,0.5) 0%, rgba(15,16,24,0.92) 100%)',
              }} />

              {/* Botão de Power / Status do Negócio (Top-Left) */}
              <div 
                style={{ position: 'absolute', top: '16px', left: '16px', zIndex: 12 }}
                onClick={(e) => e.stopPropagation()}
              >
                <button
                  type="button"
                  onClick={() => {
                    const nextActive = selectedVenue.active === false ? true : false;
                    updateVenue(selectedVenue.id, { active: nextActive });
                  }}
                  title={selectedVenue.active === false ? 'Negócio Desativado • Clique para ativar' : 'Negócio Ativo • Clique para desativar'}
                  style={{
                    background: selectedVenue.active !== false ? 'rgba(16, 185, 129, 0.2)' : 'rgba(0, 0, 0, 0.8)',
                    backdropFilter: 'blur(10px)',
                    border: `1.5px solid ${selectedVenue.active !== false ? '#10B981' : 'rgba(255, 255, 255, 0.25)'}`,
                    color: selectedVenue.active !== false ? '#10B981' : '#94A3B8',
                    borderRadius: '12px',
                    padding: '7px 14px',
                    fontSize: '0.74rem',
                    fontWeight: 800,
                    cursor: 'pointer',
                    display: 'flex',
                    alignItems: 'center',
                    gap: '7px',
                    boxShadow: selectedVenue.active !== false ? '0 0 14px rgba(16, 185, 129, 0.35)' : 'none',
                    transition: 'background-color 0.2s ease, border-color 0.2s ease, color 0.2s ease, box-shadow 0.2s ease, opacity 0.2s ease, transform 0.2s ease',
                  }}
                >
                  <Power size={14} />
                  <span>{selectedVenue.active !== false ? 'Negócio Ativo' : 'Negócio Desativado'}</span>
                </button>
              </div>

              {/* Botão Flutuante de Alterar Foto de Capa / Banner (Top-Right) */}
              <div 
                style={{ position: 'absolute', top: '16px', right: '16px', zIndex: 12 }}
                onClick={(e) => e.stopPropagation()}
              >
                <button
                  type="button"
                  onClick={() => setOpenMediaMenu(openMediaMenu === 'banner' ? null : 'banner')}
                  disabled={uploadingField === 'bannerImageUrl'}
                  style={{
                    background: 'rgba(0,0,0,0.7)',
                    backdropFilter: 'blur(10px)',
                    border: '1px solid rgba(212,175,55,0.4)',
                    color: uploadSuccessField === 'bannerImageUrl' ? '#10B981' : 'var(--adm-accent)',
                    borderRadius: '12px',
                    padding: '7px 12px',
                    fontSize: '0.74rem',
                    fontWeight: 800,
                    cursor: 'pointer',
                    display: 'flex',
                    alignItems: 'center',
                    gap: '6px',
                    boxShadow: '0 4px 14px rgba(0,0,0,0.4)',
                    transition: 'background-color 0.15s ease, border-color 0.15s ease, color 0.15s ease, box-shadow 0.15s ease, opacity 0.15s ease, transform 0.15s ease',
                  }}
                >
                  {uploadingField === 'bannerImageUrl' ? (
                    <>
                      <Loader2 size={13} className="animate-spin" />
                      <span>Enviando...</span>
                    </>
                  ) : uploadSuccessField === 'bannerImageUrl' ? (
                    <>
                      <Check size={13} color="#10B981" />
                      <span>Capa Atualizada</span>
                    </>
                  ) : (
                    <>
                      <Camera size={14} />
                      <span>Editar Capa</span>
                    </>
                  )}
                </button>

                {/* Dropdown de Ações da Capa */}
                {openMediaMenu === 'banner' && (
                  <div style={{
                    position: 'absolute',
                    top: '40px',
                    right: 0,
                    background: 'var(--adm-bg-card)',
                    border: '1px solid var(--adm-border)',
                    borderRadius: '14px',
                    padding: '6px',
                    boxShadow: '0 12px 32px rgba(0,0,0,0.7)',
                    zIndex: 40,
                    minWidth: '170px',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: '2px',
                    animation: 'fadeIn 0.15s ease-out',
                  }}>
                    <button
                      type="button"
                      onClick={() => {
                        setOpenMediaMenu(null);
                        bannerFileInputRef.current?.click();
                      }}
                      style={{
                        background: 'transparent',
                        border: 'none',
                        color: 'var(--adm-text-title)',
                        padding: '8px 12px',
                        borderRadius: '8px',
                        fontSize: '0.78rem',
                        fontWeight: 700,
                        cursor: 'pointer',
                        display: 'flex',
                        alignItems: 'center',
                        gap: '8px',
                        textAlign: 'left',
                        transition: 'background 0.15s ease',
                      }}
                      onMouseEnter={e => e.currentTarget.style.background = 'var(--adm-bg-input)'}
                      onMouseLeave={e => e.currentTarget.style.background = 'transparent'}
                    >
                      <Upload size={14} color="var(--adm-accent)" />
                      <span>{selectedVenue.bannerImageUrl ? 'Substituir Foto' : 'Inserir Foto'}</span>
                    </button>
                    {selectedVenue.bannerImageUrl && (
                      <button
                        type="button"
                        onClick={() => {
                          setOpenMediaMenu(null);
                          handleQuickSave('bannerImageUrl', '');
                        }}
                        style={{
                          background: 'transparent',
                          border: 'none',
                          color: '#EF4444',
                          padding: '8px 12px',
                          borderRadius: '8px',
                          fontSize: '0.78rem',
                          fontWeight: 700,
                          cursor: 'pointer',
                          display: 'flex',
                          alignItems: 'center',
                          gap: '8px',
                          textAlign: 'left',
                          transition: 'background 0.15s ease',
                        }}
                        onMouseEnter={e => e.currentTarget.style.background = 'rgba(239, 68, 68, 0.1)'}
                        onMouseLeave={e => e.currentTarget.style.background = 'transparent'}
                      >
                        <Trash2 size={14} />
                        <span>Remover Foto</span>
                      </button>
                    )}
                  </div>
                )}
              </div>

              {/* Conteúdo Central do Banner */}
              <div style={{
                position: 'relative',
                zIndex: 2,
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'center',
                justifyContent: 'center',
                gap: '12px',
                maxWidth: '820px',
                width: '100%',
              }}>
                {/* Logotipo PNG sobreposto diretamente sobre o banner com botão de edição */}
                <div 
                  style={{ position: 'relative', display: 'inline-flex', alignItems: 'center', justifyContent: 'center' }}
                  onClick={(e) => e.stopPropagation()}
                >
                  {uploadingField === 'logoUrl' ? (
                    <div style={{
                      width: '80px',
                      height: '80px',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                    }}>
                      <Loader2 size={32} color="var(--adm-accent)" className="animate-spin" />
                    </div>
                  ) : selectedVenue.logoUrl ? (
                    <img loading="lazy" decoding="async"
                      src={selectedVenue.logoUrl}
                      alt={selectedVenue.name}
                      style={{
                        maxHeight: '90px',
                        maxWidth: '240px',
                        objectFit: 'contain',
                        filter: 'drop-shadow(0 4px 14px rgba(0,0,0,0.9))',
                      }}
                    />
                  ) : (
                    <div style={{
                      padding: '8px 16px',
                      borderRadius: '12px',
                      background: 'rgba(0,0,0,0.4)',
                      backdropFilter: 'blur(8px)',
                      border: '1px dashed rgba(212,175,55,0.5)',
                      display: 'flex',
                      alignItems: 'center',
                      gap: '8px',
                      color: 'var(--adm-accent)',
                      fontSize: '0.8rem',
                      fontWeight: 700,
                    }}>
                      <Building2 size={24} />
                      <span>Sem Logotipo</span>
                    </div>
                  )}

                  {/* Botão Discreto de Câmera na Logo */}
                  <button
                    type="button"
                    onClick={() => setOpenMediaMenu(openMediaMenu === 'logo' ? null : 'logo')}
                    title="Opções do Logotipo"
                    disabled={uploadingField === 'logoUrl'}
                    style={{
                      position: 'absolute',
                      bottom: '-6px',
                      right: '-10px',
                      background: uploadSuccessField === 'logoUrl' ? '#10B981' : 'rgba(0,0,0,0.75)',
                      color: uploadSuccessField === 'logoUrl' ? '#FFFFFF' : 'var(--adm-accent)',
                      border: '1.5px solid rgba(212,175,55,0.6)',
                      backdropFilter: 'blur(6px)',
                      borderRadius: '50%',
                      width: '28px',
                      height: '28px',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      cursor: 'pointer',
                      boxShadow: '0 4px 10px rgba(0,0,0,0.6)',
                      transition: 'background-color 0.15s ease, border-color 0.15s ease, color 0.15s ease, box-shadow 0.15s ease, opacity 0.15s ease, transform 0.15s ease',
                      zIndex: 10,
                    }}
                    onMouseEnter={e => { e.currentTarget.style.transform = 'scale(1.12)'; }}
                    onMouseLeave={e => { e.currentTarget.style.transform = 'scale(1)'; }}
                  >
                    {uploadSuccessField === 'logoUrl' ? (
                      <Check size={13} color="#FFFFFF" />
                    ) : (
                      <Camera size={13} />
                    )}
                  </button>

                  {/* Dropdown de Ações do Logotipo */}
                  {openMediaMenu === 'logo' && (
                    <div style={{
                      position: 'absolute',
                      top: '100%',
                      left: '50%',
                      transform: 'translateX(-50%)',
                      marginTop: '8px',
                      background: 'var(--adm-bg-card)',
                      border: '1px solid var(--adm-border)',
                      borderRadius: '14px',
                      padding: '6px',
                      boxShadow: '0 12px 32px rgba(0,0,0,0.7)',
                      zIndex: 40,
                      minWidth: '170px',
                      display: 'flex',
                      flexDirection: 'column',
                      gap: '2px',
                      animation: 'fadeIn 0.15s ease-out',
                    }}>
                      <button
                        type="button"
                        onClick={() => {
                          setOpenMediaMenu(null);
                          logoFileInputRef.current?.click();
                        }}
                        style={{
                          background: 'transparent',
                          border: 'none',
                          color: 'var(--adm-text-title)',
                          padding: '8px 12px',
                          borderRadius: '8px',
                          fontSize: '0.78rem',
                          fontWeight: 700,
                          cursor: 'pointer',
                          display: 'flex',
                          alignItems: 'center',
                          gap: '8px',
                          textAlign: 'left',
                          transition: 'background 0.15s ease',
                        }}
                        onMouseEnter={e => e.currentTarget.style.background = 'var(--adm-bg-input)'}
                        onMouseLeave={e => e.currentTarget.style.background = 'transparent'}
                      >
                        <Upload size={14} color="var(--adm-accent)" />
                        <span>{selectedVenue.logoUrl ? 'Substituir Logo' : 'Inserir Logo'}</span>
                      </button>
                      {selectedVenue.logoUrl && (
                        <div style={{ padding: '8px 12px', display: 'flex', flexDirection: 'column', gap: 6, alignItems: 'flex-start' }}>
                          <span style={{ fontSize: '0.68rem', fontWeight: 800, color: 'var(--adm-text-muted)', textTransform: 'uppercase' }}>Fundo da logo</span>
                          <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
                            {([['auto', 'Automático'], ['dark', 'Escuro'], ['light', 'Claro']] as const).map(([value, label]) => {
                              const on = (selectedVenue.logoBackground || 'auto') === value;
                              return (
                                <button key={value} type="button" onClick={() => void handleQuickSave('logoBackground', value)}
                                  style={{ padding: '4px 9px', borderRadius: 7, fontSize: '0.72rem', fontWeight: 800, cursor: 'pointer', border: `1px solid ${on ? 'var(--adm-accent)' : 'var(--adm-border)'}`, background: on ? 'var(--adm-accent-bg)' : 'transparent', color: on ? 'var(--adm-accent)' : 'var(--adm-text-title)' }}>
                                  {label}
                                </button>
                              );
                            })}
                            <SmartVenueLogo src={selectedVenue.logoUrl} background={selectedVenue.logoBackground} size={34} />
                          </div>
                        </div>
                      )}
                      {selectedVenue.logoUrl && (
                        <button
                          type="button"
                          onClick={() => {
                            setOpenMediaMenu(null);
                            handleQuickSave('logoUrl', '');
                          }}
                          style={{
                            background: 'transparent',
                            border: 'none',
                            color: '#EF4444',
                            padding: '8px 12px',
                            borderRadius: '8px',
                            fontSize: '0.78rem',
                            fontWeight: 700,
                            cursor: 'pointer',
                            display: 'flex',
                            alignItems: 'center',
                            gap: '8px',
                            textAlign: 'left',
                            transition: 'background 0.15s ease',
                          }}
                          onMouseEnter={e => e.currentTarget.style.background = 'rgba(239, 68, 68, 0.1)'}
                          onMouseLeave={e => e.currentTarget.style.background = 'transparent'}
                        >
                          <Trash2 size={14} />
                          <span>Remover Logo</span>
                        </button>
                      )}
                    </div>
                  )}
                </div>

                {/* Nome da Casa (Editável no Banner) */}
                <div style={{ width: '100%', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                  {editingField === 'name' ? (
                    <input
                      autoFocus
                      value={editingValue}
                      onChange={e => setEditingValue(e.target.value)}
                      onBlur={commitEdit}
                      onKeyDown={handleKeyDown}
                      style={ghostInput({
                        fontSize: 'clamp(1.8rem, 3.5vw, 2.3rem)',
                        fontWeight: 900,
                        color: '#FFFFFF',
                        textAlign: 'center',
                        letterSpacing: '-0.5px',
                        maxWidth: '650px',
                        minHeight: '44px',
                        lineHeight: 1.2,
                      })}
                      placeholder={'Nome do negócio'}
                    />
                  ) : (
                    <h1 style={{
                      fontSize: 'clamp(1.8rem, 3.5vw, 2.3rem)',
                      fontWeight: 900,
                      color: '#FFFFFF',
                      margin: 0,
                      letterSpacing: '-0.5px',
                      textShadow: '0 3px 12px rgba(0,0,0,0.85)',
                      display: 'inline-flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      lineHeight: 1.2,
                    }}>
                      <span>{selectedVenue.name}</span>
                      <PencilBtn field="name" value={selectedVenue.name} size={14} />
                    </h1>
                  )}
                </div>

                {/* Tagline / Slogan (Editável no Banner) */}
                <div style={{ width: '100%', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                  {editingField === 'tagline' ? (
                    <input
                      autoFocus
                      value={editingValue}
                      onChange={e => setEditingValue(e.target.value)}
                      onBlur={commitEdit}
                      onKeyDown={handleKeyDown}
                      style={ghostInput({
                        fontSize: '0.96rem',
                        fontWeight: 700,
                        fontStyle: 'italic',
                        color: 'var(--adm-accent)',
                        textAlign: 'center',
                        maxWidth: '600px',
                        minHeight: '30px',
                        lineHeight: 1.4,
                      })}
                      placeholder="Frase de apresentação ou slogan..."
                    />
                  ) : (
                    <div style={{
                      fontSize: '0.96rem',
                      color: 'var(--adm-accent)',
                      fontWeight: 700,
                      fontStyle: 'italic',
                      maxWidth: '680px',
                      lineHeight: 1.4,
                      textShadow: '0 2px 8px rgba(0,0,0,0.8)',
                      display: 'inline-flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                    }}>
                      <span>{selectedVenue.tagline ? `"${selectedVenue.tagline}"` : 'Adicionar slogan do negócio'}</span>
                      <PencilBtn field="tagline" value={selectedVenue.tagline || ''} size={12} />
                    </div>
                  )}
                </div>

                {/* Endereço no Banner (Apenas Exibição — Edição fica na seção Localização abaixo) */}
                {selectedVenue.address && (
                  <div style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '6px',
                    fontSize: '0.78rem',
                    color: '#E2E8F0',
                    background: 'rgba(0,0,0,0.5)',
                    backdropFilter: 'blur(10px)',
                    padding: '6px 16px',
                    borderRadius: '20px',
                    border: '1px solid rgba(255,255,255,0.18)',
                    marginTop: '2px',
                  }}>
                    <MapPin size={13} color="var(--adm-accent)" />
                    <span>{selectedVenue.address}</span>
                  </div>
                )}
              </div>
            </div>
          </div>

          {/* ── 2. INDICADORES (cada negócio escolhe) ── */}
          <VenueIndicators
            key={selectedVenue.id}
            masterId={currentUser?.masterId || currentUser?.id || ''}
            venueId={selectedVenue.id}
            selected={selectedVenue.indicators}
            local={{ sources: venueSources.length, funnels: funnels.filter(f => f.venueId === selectedVenue.id).length, team: venueCollaborators.length, birthdays: isServices() ? undefined : venueDebutantes.length }}
            onSave={indicators => void updateVenue(selectedVenue.id, { indicators })}
          />

          {/* ── 3. APRESENTAÇÃO EDITORIAL DA CASA (com edição inline da descrição e foto) ────────── */}
          {!isServices() && (
          <div style={{
            background: 'var(--adm-bg-card)',
            border: '1px solid var(--adm-border)',
            borderRadius: '24px',
            padding: '32px',
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fit, minmax(320px, 1fr))',
            gap: '32px',
            alignItems: 'start',
            boxShadow: '0 12px 36px rgba(0,0,0,0.25)',
            filter: selectedVenue.active === false ? 'grayscale(100%)' : 'none',
            transition: 'filter 0.3s ease',
          }}>
            {/* Coluna Esquerda: Foto dos Convites (com dropdown nativo) */}
            <div style={{
              borderRadius: '20px',
              overflow: 'hidden',
              border: '1.5px solid rgba(212,175,55,0.35)',
              boxShadow: '0 16px 36px rgba(0,0,0,0.6)',
              position: 'relative',
              minHeight: '240px',
            }}>
              <img loading="lazy" decoding="async"
                src={invitePhotoUrl}
                alt={selectedVenue.name}
                style={{
                  width: '100%',
                  height: '100%',
                  objectFit: 'cover',
                  display: 'block',
                  minHeight: '240px',
                }}
              />
              
              {/* Badge da foto */}
              <div style={{
                position: 'absolute',
                bottom: '12px',
                left: '12px',
                background: 'rgba(0,0,0,0.75)',
                backdropFilter: 'blur(8px)',
                border: '1px solid rgba(212,175,55,0.4)',
                color: 'var(--adm-accent)',
                padding: '4px 12px',
                borderRadius: '20px',
                fontSize: '0.68rem',
                fontWeight: 800,
                display: 'flex',
                alignItems: 'center',
                gap: '5px',
              }}>
                <ImageIcon size={12} />
                <span>Foto de apresentação</span>
              </div>

              {/* Botão de Trocar Foto dos Convites */}
              <div 
                style={{ position: 'absolute', top: '12px', right: '12px', zIndex: 12 }}
                onClick={(e) => e.stopPropagation()}
              >
                <button
                  type="button"
                  onClick={() => setOpenMediaMenu(openMediaMenu === 'ballroom' ? null : 'ballroom')}
                  disabled={uploadingField === 'ballroomImageUrl'}
                  style={{
                    background: 'rgba(0,0,0,0.75)',
                    backdropFilter: 'blur(8px)',
                    border: '1px solid rgba(212,175,55,0.4)',
                    color: uploadSuccessField === 'ballroomImageUrl' ? '#10B981' : 'var(--adm-accent)',
                    padding: '6px 10px',
                    borderRadius: '10px',
                    fontSize: '0.7rem',
                    fontWeight: 800,
                    cursor: 'pointer',
                    display: 'flex',
                    alignItems: 'center',
                    gap: '5px',
                    boxShadow: '0 4px 12px rgba(0,0,0,0.5)',
                  }}
                >
                  {uploadingField === 'ballroomImageUrl' ? (
                    <>
                      <Loader2 size={13} className="animate-spin" />
                      <span>Enviando...</span>
                    </>
                  ) : uploadSuccessField === 'ballroomImageUrl' ? (
                    <>
                      <Check size={13} color="#10B981" />
                      <span>Foto Atualizada</span>
                    </>
                  ) : (
                    <>
                      <Camera size={13} />
                      <span>Trocar Foto</span>
                    </>
                  )}
                </button>

                {/* Dropdown de Ações da Foto dos Convites */}
                {openMediaMenu === 'ballroom' && (
                  <div style={{
                    position: 'absolute',
                    top: '36px',
                    right: 0,
                    background: 'var(--adm-bg-card)',
                    border: '1px solid var(--adm-border)',
                    borderRadius: '14px',
                    padding: '6px',
                    boxShadow: '0 12px 32px rgba(0,0,0,0.7)',
                    zIndex: 40,
                    minWidth: '170px',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: '2px',
                    animation: 'fadeIn 0.15s ease-out',
                  }}>
                    <button
                      type="button"
                      onClick={() => {
                        setOpenMediaMenu(null);
                        ballroomFileInputRef.current?.click();
                      }}
                      style={{
                        background: 'transparent',
                        border: 'none',
                        color: 'var(--adm-text-title)',
                        padding: '8px 12px',
                        borderRadius: '8px',
                        fontSize: '0.78rem',
                        fontWeight: 700,
                        cursor: 'pointer',
                        display: 'flex',
                        alignItems: 'center',
                        gap: '8px',
                        textAlign: 'left',
                        transition: 'background 0.15s ease',
                      }}
                      onMouseEnter={e => e.currentTarget.style.background = 'var(--adm-bg-input)'}
                      onMouseLeave={e => e.currentTarget.style.background = 'transparent'}
                    >
                      <Upload size={14} color="var(--adm-accent)" />
                      <span>{selectedVenue.ballroomImageUrl ? 'Substituir Foto' : 'Inserir Foto'}</span>
                    </button>
                    {selectedVenue.ballroomImageUrl && (
                      <button
                        type="button"
                        onClick={() => {
                          setOpenMediaMenu(null);
                          handleQuickSave('ballroomImageUrl', '');
                        }}
                        style={{
                          background: 'transparent',
                          border: 'none',
                          color: '#EF4444',
                          padding: '8px 12px',
                          borderRadius: '8px',
                          fontSize: '0.78rem',
                          fontWeight: 700,
                          cursor: 'pointer',
                          display: 'flex',
                          alignItems: 'center',
                          gap: '8px',
                          textAlign: 'left',
                          transition: 'background 0.15s ease',
                        }}
                        onMouseEnter={e => e.currentTarget.style.background = 'rgba(239, 68, 68, 0.1)'}
                        onMouseLeave={e => e.currentTarget.style.background = 'transparent'}
                      >
                        <Trash2 size={14} />
                        <span>Remover Foto</span>
                      </button>
                    )}
                  </div>
                )}
              </div>
            </div>

            {/* Coluna Direita: Texto Editorial */}
            <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
              {/* Badge */}
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                <span style={{
                  background: 'var(--adm-accent-bg)',
                  border: '1px solid var(--adm-border)',
                  color: 'var(--adm-accent)',
                  fontSize: '0.68rem',
                  fontWeight: 800,
                  textTransform: 'uppercase',
                  letterSpacing: '0.06em',
                  padding: '4px 12px',
                  borderRadius: '14px',
                  display: 'flex',
                  alignItems: 'center',
                  gap: '5px',
                }}>
                  Apresentação do negócio
                </span>
                <span style={{ fontSize: '0.74rem', color: 'var(--adm-text-muted)' }}>
                  Negócio Oficial F5 System
                </span>
              </div>

              {/* Nome da Casa (Exibição consistente sem lápis duplicado) */}
              <h2 style={{
                fontSize: '1.5rem',
                fontWeight: 900,
                color: 'var(--adm-text-title)',
                margin: 0,
                letterSpacing: '-0.3px',
                lineHeight: 1.25,
              }}>
                {selectedVenue.name}
              </h2>

              {/* Tagline / Slogan da Casa (Exibição consistente sem lápis duplicado) */}
              {selectedVenue.tagline && (
                <div style={{ fontSize: '0.9rem', color: 'var(--adm-accent)', fontWeight: 700, fontStyle: 'italic', lineHeight: 1.4 }}>
                  "{selectedVenue.tagline}"
                </div>
              )}

              {/* Descrição Oficial (Editável aqui) */}
              {editingField === 'description' ? (
                <div>
                  <textarea
                    autoFocus
                    value={editingValue}
                    onChange={e => setEditingValue(e.target.value)}
                    onBlur={commitEdit}
                    rows={4}
                    style={ghostInput({
                      fontSize: '0.88rem',
                      resize: 'vertical',
                      lineHeight: 1.6,
                      background: 'var(--adm-bg-input)',
                      border: '1px solid var(--adm-accent)',
                      borderRadius: '10px',
                      padding: '10px',
                      minHeight: '100px',
                    })}
                    placeholder="Conte a história e diferenciais do negócio..."
                  />
                  <div style={{ fontSize: '0.7rem', color: 'var(--adm-text-muted)', marginTop: '4px' }}>
                    Clique fora para salvar automaticamente
                  </div>
                </div>
              ) : (
                <p style={{
                  fontSize: '0.88rem',
                  color: 'var(--adm-text-muted)',
                  lineHeight: 1.6,
                  margin: 0,
                  display: 'flex',
                  alignItems: 'flex-start',
                }}>
                  <span style={{ flex: 1 }}>
                    {selectedVenue.description || 'Espaço requintado e sofisticado preparado especialmente para celebrações inesquecíveis, alta gastronomia e conforto incomparável.'}
                  </span>
                  <PencilBtn field="description" value={selectedVenue.description || ''} size={11} />
                </p>
              )}

              {/* Experiência / História (Editável aqui) */}
              {editingField === 'experienceText' ? (
                <div>
                  <textarea
                    autoFocus
                    value={editingValue}
                    onChange={e => setEditingValue(e.target.value)}
                    onBlur={commitEdit}
                    rows={2}
                    style={ghostInput({
                      fontSize: '0.84rem',
                      fontStyle: 'italic',
                      resize: 'vertical',
                      lineHeight: 1.5,
                      background: 'var(--adm-bg-input)',
                      border: '1px solid var(--adm-accent)',
                      borderRadius: '10px',
                      padding: '8px 12px',
                      minHeight: '60px',
                    })}
                    placeholder="Ex: Mais de 15 anos realizando sonhos inesquecíveis..."
                  />
                </div>
              ) : (
                <div style={{
                  borderLeft: '2px solid var(--adm-accent)',
                  paddingLeft: '14px',
                  fontSize: '0.82rem',
                  color: 'var(--adm-text-title)',
                  fontStyle: 'italic',
                  lineHeight: 1.5,
                  display: 'flex',
                  alignItems: 'center',
                }}>
                  <span style={{ flex: 1 }}>
                    {selectedVenue.experienceText ? `"${selectedVenue.experienceText}"` : 'Adicionar a história do negócio'}
                  </span>
                  <PencilBtn field="experienceText" value={selectedVenue.experienceText || ''} size={11} />
                </div>
              )}
            </div>
          </div>
          )}

          {/* ── 4. DESTAQUES DO NEGÓCIO ── */}
          <VenueHighlights key={selectedVenue.id} items={selectedVenue.highlights || []} onSave={highlights => void updateVenue(selectedVenue.id, { highlights })} />

          {/* ── 5. SEÇÃO DE EQUIPE VINCULADA À CASA (SEM SOMBRAS CORTADAS) ────────── */}
          <div style={{
            background: 'var(--adm-bg-card)',
            border: '1px solid var(--adm-border)',
            borderRadius: '24px',
            padding: '28px 32px',
            display: 'flex',
            flexDirection: 'column',
            gap: '20px',
            boxShadow: '0 12px 36px rgba(0,0,0,0.25)',
          }}>
            {/* Header da Seção */}
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                <div style={{
                  width: '38px',
                  height: '38px',
                  borderRadius: '12px',
                  background: 'var(--adm-accent-bg)',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  color: 'var(--adm-accent)',
                }}>
                  <Users size={20} />
                </div>
                <div>
                  <h3 style={{ fontSize: '1.05rem', fontWeight: 800, color: 'var(--adm-text-title)', margin: 0 }}>
                    Equipe Vinculada à Casa
                  </h3>
                  <p style={{ fontSize: '0.74rem', color: 'var(--adm-text-muted)', margin: '2px 0 0 0' }}>
                    Colaboradores autorizados com acesso aos leads e eventos deste negócio
                  </p>
                </div>
              </div>

              <span style={{
                background: 'var(--adm-accent-bg)',
                color: 'var(--adm-accent)',
                fontSize: '0.74rem',
                fontWeight: 800,
                padding: '4px 12px',
                borderRadius: '14px',
                border: '1px solid var(--adm-border)',
              }}>
                {venueCollaborators.length} {venueCollaborators.length === 1 ? 'membro' : 'membros'}
              </span>
            </div>

            {/* Lista/Carrossel de Cards dos Colaboradores (Sem sombras cortando) */}
            {venueCollaborators.length === 0 ? (
              <div style={{
                textAlign: 'center',
                padding: '36px 14px',
                background: 'var(--adm-bg-input)',
                borderRadius: '16px',
                border: '1px dashed var(--adm-border)',
                color: 'var(--adm-text-muted)',
                fontSize: '0.84rem',
              }}>
                {'Nenhum colaborador atribuído a este negócio.'}
              </div>
            ) : (
              <div style={{
                display: 'flex',
                gap: '16px',
                overflowX: 'auto',
                paddingBottom: '8px',
                scrollSnapType: 'x mandatory',
                justifyContent: 'flex-start',
              }}>
                {venueCollaborators.map(collab => (
                  <div
                    key={collab.id}
                    style={{
                      background: 'var(--adm-bg-input)',
                      border: '1px solid var(--adm-border)',
                      borderRadius: '18px',
                      padding: '20px 18px',
                      display: 'flex',
                      flexDirection: 'column',
                      alignItems: 'center',
                      textAlign: 'center',
                      minWidth: '220px',
                      maxWidth: '240px',
                      flexShrink: 0,
                      scrollSnapAlign: 'start',
                      boxShadow: 'none',
                      transition: 'border-color 0.15s ease',
                    }}
                  >
                    {/* Foto / Avatar no Topo */}
                    <div style={{ position: 'relative', marginBottom: '12px' }}>
                      {collab.avatarUrl ? (
                        <img loading="lazy" decoding="async"
                          src={collab.avatarUrl}
                          alt={collab.name}
                          style={{
                            width: '64px',
                            height: '64px',
                            borderRadius: '50%',
                            objectFit: 'cover',
                            border: '2px solid var(--adm-accent)',
                          }}
                        />
                      ) : (
                        <div style={{
                          width: '64px',
                          height: '64px',
                          borderRadius: '50%',
                          background: 'var(--adm-accent-bg)',
                          color: 'var(--adm-accent)',
                          fontWeight: 900,
                          fontSize: '1.2rem',
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                          border: '2px solid var(--adm-accent)',
                        }}>
                          {collab.name.slice(0, 2).toUpperCase()}
                        </div>
                      )}
                    </div>

                    {/* Nome do Colaborador */}
                    <div style={{
                      fontSize: '0.92rem',
                      fontWeight: 800,
                      color: 'var(--adm-text-title)',
                      whiteSpace: 'nowrap',
                      overflow: 'hidden',
                      textOverflow: 'ellipsis',
                      width: '100%',
                    }}>
                      {collab.name}
                    </div>

                    {/* Badge de Cargo */}
                    <span style={{
                      fontSize: '0.64rem',
                      fontWeight: 800,
                      textTransform: 'uppercase',
                      letterSpacing: '0.04em',
                      padding: '2px 8px',
                      borderRadius: '8px',
                      background: collab.role === 'master' ? 'rgba(212,175,55,0.2)' : 'rgba(var(--brand-rgb, 59, 130, 246),0.15)',
                      color: collab.role === 'master' ? 'var(--adm-accent)' : 'var(--brand-light, #60A5FA)',
                      marginTop: '6px',
                      marginBottom: '12px',
                    }}>
                      {collab.role}
                    </span>

                    {/* Contatos */}
                    <div style={{
                      display: 'flex',
                      flexDirection: 'column',
                      gap: '6px',
                      fontSize: '0.72rem',
                      color: 'var(--adm-text-muted)',
                      width: '100%',
                      borderTop: '1px solid var(--adm-border)',
                      paddingTop: '10px',
                    }}>
                      <div style={{
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        gap: '5px',
                        whiteSpace: 'nowrap',
                        overflow: 'hidden',
                        textOverflow: 'ellipsis',
                      }} title={collab.email}>
                        <Mail size={12} color="var(--adm-accent)" style={{ flexShrink: 0 }} />
                        <span style={{ overflow: 'hidden', textOverflow: 'ellipsis' }}>{collab.email}</span>
                      </div>

                      {collab.phone && (
                        <div style={{
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                          gap: '5px',
                        }}>
                          <Phone size={12} color="var(--adm-accent)" style={{ flexShrink: 0 }} />
                          <span>{formatPhone(collab.phone)}</span>
                        </div>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* ── 7. CANAIS DE ORIGEM & ROTEAMENTO PARA OS FUNIS DA CONTA ────────── */}
          <div style={{
            background: 'var(--adm-bg-card)',
            border: '1px solid var(--adm-border)',
            borderRadius: '24px',
            padding: '24px 32px',
            display: 'flex',
            flexDirection: 'column',
            gap: '16px',
            boxShadow: '0 12px 36px rgba(0,0,0,0.25)',
          }}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '10px' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                <div style={{
                  width: '38px',
                  height: '38px',
                  borderRadius: '12px',
                  background: 'var(--adm-accent-bg)',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  color: 'var(--adm-accent)',
                }}>
                  <Target size={20} />
                </div>
                <div>
                  <h3 style={{ fontSize: '1.05rem', fontWeight: 800, color: 'var(--adm-text-title)', margin: 0 }}>
                    Canais de Origem & Roteamento de Leads
                  </h3>
                  <p style={{ fontSize: '0.74rem', color: 'var(--adm-text-muted)', margin: '2px 0 0 0' }}>
                    Origens de captação vinculadas a este negócio e seus respectivos funis de conversão
                  </p>
                </div>
              </div>

              <span style={{
                background: 'var(--adm-accent-bg)',
                color: 'var(--adm-accent)',
                fontSize: '0.74rem',
                fontWeight: 800,
                padding: '4px 12px',
                borderRadius: '14px',
                border: '1px solid var(--adm-border)',
              }}>
                {venueSources.length} {venueSources.length === 1 ? 'origem' : 'origens'}
              </span>
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
              {venueSources.length === 0 ? (
                <div style={{
                  textAlign: 'center',
                  padding: '24px 14px',
                  background: 'var(--adm-bg-input)',
                  borderRadius: '16px',
                  border: '1px dashed var(--adm-border)',
                  color: 'var(--adm-text-muted)',
                  fontSize: '0.84rem',
                }}>
                  Nenhuma origem de captação vinculada a este negócio. Configure em <strong>Origens de Leads</strong>.
                </div>
              ) : (
                venueSources.map(source => {
                  const destFunnel = funnels.find(f => f.id === source.funnelId);
                  const sourceLeadsCount = leads.filter(l => l.venueId === selectedVenue.id && l.sourceId === source.id).length;

                  return (
                    <div
                      key={source.id}
                      onClick={() => {
                        if (source.funnelId && onNavigateToFunnel) {
                          onNavigateToFunnel(source.funnelId);
                        }
                      }}
                      style={{
                        background: 'var(--adm-bg-input)',
                        border: '1px solid var(--adm-border)',
                        borderRadius: '16px',
                        padding: '14px 20px',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        gap: '14px',
                        cursor: (source.funnelId && onNavigateToFunnel) ? 'pointer' : 'default',
                        transition: 'background-color 0.15s ease, border-color 0.15s ease, color 0.15s ease, box-shadow 0.15s ease, opacity 0.15s ease, transform 0.15s ease',
                      }}
                      onMouseEnter={(e) => {
                        if (source.funnelId && onNavigateToFunnel) {
                          e.currentTarget.style.borderColor = 'var(--adm-accent)';
                          e.currentTarget.style.transform = 'translateX(4px)';
                        }
                      }}
                      onMouseLeave={(e) => {
                        if (source.funnelId && onNavigateToFunnel) {
                          e.currentTarget.style.borderColor = 'var(--adm-border)';
                          e.currentTarget.style.transform = 'translateX(0)';
                        }
                      }}
                    >
                      <div style={{ display: 'flex', alignItems: 'center', gap: '14px', minWidth: 0 }}>
                        <div style={{
                          width: '40px',
                          height: '40px',
                          borderRadius: '12px',
                          background: `color-mix(in srgb, ${originOf(source.type).color} 16%, transparent)`,
                          color: originOf(source.type).color,
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                          flexShrink: 0,
                        }}>
                          {originOf(source.type).icon}
                        </div>
                        <div style={{ minWidth: 0 }}>
                          <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                            <span style={{ fontSize: '0.9rem', fontWeight: 800, color: 'var(--adm-text-title)' }}>
                              {source.name}
                            </span>
                            <span style={{
                              fontSize: '0.66rem',
                              fontWeight: 800,
                              background: 'var(--adm-accent-bg)',
                              color: 'var(--adm-accent)',
                              border: '1px solid var(--adm-accent)',
                              borderRadius: '6px',
                              padding: '1px 6px',
                            }}>
                              {originOf(source.type).label}
                            </span>
                          </div>
                          <div style={{ fontSize: '0.74rem', color: 'var(--adm-text-muted)', marginTop: '3px' }}>
                            Direciona para: <strong style={{ color: 'var(--adm-text-title)' }}>{destFunnel?.name || 'Funil Comercial da Conta'}</strong> • {sourceLeadsCount} leads captados
                          </div>
                        </div>
                      </div>

                      {source.funnelId && onNavigateToFunnel && (
                        <div style={{
                          display: 'flex',
                          alignItems: 'center',
                          gap: '6px',
                          color: 'var(--adm-accent)',
                          fontSize: '0.78rem',
                          fontWeight: 800,
                          flexShrink: 0,
                        }}>
                          <span>Abrir Funil</span>
                          <ChevronRight size={15} />
                        </div>
                      )}
                    </div>
                  );
                })
              )}
            </div>
          </div>

          {/* ── 8. RODAPÉ: LOCALIZAÇÃO, MAPA & CANAIS COMERCIAIS ──────── */}
          <div style={{
            background: 'var(--adm-bg-card)',
            border: '1px solid var(--adm-border)',
            borderRadius: '24px',
            padding: '32px',
            display: 'flex',
            flexDirection: 'column',
            gap: '24px',
            boxShadow: '0 12px 36px rgba(0,0,0,0.25)',
          }}>
            {/* Header de Localização (Editável aqui) */}
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '12px' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                <div style={{
                  width: '38px',
                  height: '38px',
                  borderRadius: '12px',
                  background: 'var(--adm-accent-bg)',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  color: 'var(--adm-accent)',
                }}>
                  <MapPin size={20} />
                </div>
                <div>
                  <h3 style={{ fontSize: '1.05rem', fontWeight: 800, color: 'var(--adm-text-title)', margin: 0 }}>
                    Localização
                  </h3>
                  {editingField === 'address' ? (
                    <input
                      autoFocus
                      value={editingValue}
                      onChange={e => setEditingValue(e.target.value)}
                      onBlur={commitEdit}
                      onKeyDown={handleKeyDown}
                      placeholder="Endereço completo do negócio..."
                      style={ghostInput({
                        fontSize: '0.78rem',
                        marginTop: '4px',
                        width: '380px',
                        maxWidth: '100%',
                        minHeight: '28px',
                      })}
                    />
                  ) : (
                    <div style={{ display: 'flex', alignItems: 'center', marginTop: '2px' }}>
                      <p style={{ fontSize: '0.74rem', color: 'var(--adm-text-muted)', margin: 0 }}>
                        {selectedVenue.address || 'Endereço não informado'}
                      </p>
                      <PencilBtn field="address" value={selectedVenue.address || ''} size={11} />
                    </div>
                  )}
                </div>
              </div>

              {/* Botão Google Maps (auto-gerado) */}
              <a
                href={mapsDirectLink}
                target="_blank"
                rel="noopener noreferrer"
                style={{
                  background: 'var(--adm-bg-input)',
                  border: '1px solid var(--adm-border)',
                  color: 'var(--adm-text-title)',
                  padding: '9px 16px',
                  borderRadius: '12px',
                  fontSize: '0.8rem',
                  fontWeight: 800,
                  textDecoration: 'none',
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '7px',
                  transition: 'background-color 0.15s ease, border-color 0.15s ease, color 0.15s ease, box-shadow 0.15s ease, opacity 0.15s ease, transform 0.15s ease',
                }}
              >
                <Navigation size={14} color="var(--adm-accent)" />
                <span>Abrir no Google Maps</span>
              </a>
            </div>

            {/* Mapa Interativo Embed (Google Maps) */}
            <div style={{
              width: '100%',
              height: '280px',
              borderRadius: '18px',
              overflow: 'hidden',
              border: '1px solid var(--adm-border)',
              background: '#1A1C24',
            }}>
              <iframe
                title={`Mapa ${selectedVenue.name}`}
                src={mapEmbedSrc}
                width="100%"
                height="100%"
                style={{ border: 0 }}
                loading="lazy"
                referrerPolicy="no-referrer-when-downgrade"
              />
            </div>

            {/* Canais Comerciais / Contatos Inline Editáveis */}
            <div style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))',
              gap: '14px',
              borderTop: '1px solid var(--adm-border)',
              paddingTop: '20px',
            }}>
              {/* WhatsApp */}
              <div style={{
                background: 'var(--adm-bg-input)',
                border: '1px solid var(--adm-border)',
                borderRadius: '14px',
                padding: '14px 18px',
                display: 'flex',
                alignItems: 'center',
                gap: '12px',
              }}>
                <div style={{
                  width: '36px',
                  height: '36px',
                  borderRadius: '10px',
                  background: 'rgba(16, 185, 129, 0.15)',
                  color: '#10B981',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  flexShrink: 0,
                }}>
                  <Phone size={18} />
                </div>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ fontSize: '0.68rem', color: 'var(--adm-text-muted)', textTransform: 'uppercase', fontWeight: 800, marginBottom: '4px' }}>
                    WhatsApp Comercial
                  </div>
                  {editingField === 'whatsappNumber' ? (
                    <input
                      autoFocus
                      value={editingValue}
                      onChange={e => setEditingValue(e.target.value)}
                      onBlur={commitEdit}
                      onKeyDown={handleKeyDown}
                      placeholder="(XX) XXXXX-XXXX"
                      style={ghostInput({ fontSize: '0.88rem', fontWeight: 800, minHeight: '28px' })}
                    />
                  ) : (
                    <div style={{ fontSize: '0.86rem', fontWeight: 800, color: 'var(--adm-text-title)', display: 'flex', alignItems: 'center' }}>
                      <span>{selectedVenue.whatsappNumber || selectedVenue.phone || 'Não informado'}</span>
                      <PencilBtn field="whatsappNumber" value={selectedVenue.whatsappNumber || selectedVenue.phone || ''} size={11} />
                    </div>
                  )}
                </div>
              </div>

              {/* E-mail */}
              <div style={{
                background: 'var(--adm-bg-input)',
                border: '1px solid var(--adm-border)',
                borderRadius: '14px',
                padding: '14px 18px',
                display: 'flex',
                alignItems: 'center',
                gap: '12px',
              }}>
                <div style={{
                  width: '36px',
                  height: '36px',
                  borderRadius: '10px',
                  background: 'rgba(var(--brand-rgb, 59, 130, 246), 0.15)',
                  color: 'var(--brand-light, #60A5FA)',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  flexShrink: 0,
                }}>
                  <Mail size={18} />
                </div>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ fontSize: '0.68rem', color: 'var(--adm-text-muted)', textTransform: 'uppercase', fontWeight: 800, marginBottom: '4px' }}>
                    E-mail Oficial
                  </div>
                  {editingField === 'email' ? (
                    <input
                      autoFocus
                      value={editingValue}
                      onChange={e => setEditingValue(e.target.value)}
                      onBlur={commitEdit}
                      onKeyDown={handleKeyDown}
                      placeholder="contato@empresa.com.br"
                      type="email"
                      style={ghostInput({ fontSize: '0.88rem', fontWeight: 800, minHeight: '28px' })}
                    />
                  ) : (
                    <div style={{ fontSize: '0.86rem', fontWeight: 800, color: 'var(--adm-text-title)', display: 'flex', alignItems: 'center', overflow: 'hidden' }}>
                      <span style={{ textOverflow: 'ellipsis', overflow: 'hidden', whiteSpace: 'nowrap' }}>
                        {selectedVenue.email || 'Não informado'}
                      </span>
                      <PencilBtn field="email" value={selectedVenue.email || ''} size={11} />
                    </div>
                  )}
                </div>
              </div>
            </div>
          </div>

          {/* Métricas base: referência do dashboard, fechadas até alguém pedir */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            <button type="button" aria-expanded={showBaseline} onClick={() => setShowBaseline(v => !v)}
              style={{ display: 'flex', alignItems: 'center', gap: 8, alignSelf: 'flex-start', background: 'none', border: 'none', padding: 0, cursor: 'pointer', fontFamily: 'inherit', fontSize: '0.8rem', fontWeight: 800, color: 'var(--adm-text-muted)' }}>
              <ChevronRight size={15} style={{ transform: showBaseline ? 'rotate(90deg)' : 'none' }} /> Métricas base do dashboard
            </button>
            {showBaseline && <AdminVenueBaselineCard
              masterId={currentUser?.masterId || currentUser?.id || ''}
              venueId={selectedVenue.id}
              userId={currentUser?.id}
              canEdit={currentUser?.role === 'master' || currentUser?.role === 'admin' || (currentUser as any)?.role === 'manager' || isUserDirector(currentUser)}
            />}
          </div>

          {/* ── 9. LINK DISCRETO DE EXCLUSÃO (NO FINAL DA PÁGINA) ──────── */}
          {currentUser?.role === 'master' && (
            <div style={{ textAlign: 'center', padding: '16px 0 8px 0' }}>
              <button
                type="button"
                onClick={() => handleDelete(selectedVenue)}
                style={{
                  background: 'transparent',
                  border: 'none',
                  color: 'var(--adm-text-muted)',
                  fontSize: '0.74rem',
                  fontWeight: 600,
                  cursor: 'pointer',
                  textDecoration: 'underline',
                  opacity: 0.65,
                  transition: 'background-color 0.15s ease, border-color 0.15s ease, color 0.15s ease, box-shadow 0.15s ease, opacity 0.15s ease, transform 0.15s ease',
                  padding: '4px 8px',
                }}
                onMouseEnter={e => {
                  e.currentTarget.style.opacity = '1';
                  e.currentTarget.style.color = '#EF4444';
                }}
                onMouseLeave={e => {
                  e.currentTarget.style.opacity = '0.65';
                  e.currentTarget.style.color = 'var(--adm-text-muted)';
                }}
              >
                {'Excluir este negócio'}
              </button>
            </div>
          )}
        </div>


        {/* Modal Seguro de Exclusão */}
        <AdminDeleteVenueModal
          isOpen={!!venueToDelete}
          onClose={() => setVenueToDelete(null)}
          venue={venueToDelete}
          debutantes={debutantes}
          totalLeadsCount={leads.filter(l => l.venueId === venueToDelete?.id || l.venueName === venueToDelete?.name).length}
          onConfirmDelete={async (id) => {
            const res = await deleteVenue(id);
            if (res.success) {
              if (selectedVenueId === id) {
                setSelectedVenueId(null);
                setViewMode('list');
                onBack?.();
              }
              setVenueToDelete(null);
            }
            return res;
          }}
        />
      </div>
    );
  }

  // ═══════════════════════════════════════════════════════════════════════════
  // MODE 2: VENUES GRID LIST (CLEAN LUXURY MINIMALIST VIEW — SEM LIXEIRAS NOS CARDS)
  // ═══════════════════════════════════════════════════════════════════════════
  return (
    <div style={{
      display: 'flex',
      flexDirection: 'column',
      gap: '24px',
      padding: '24px 32px 60px 32px',
      width: '100%',
      boxSizing: 'border-box',
      animation: 'fadeIn 0.25s ease-out',
      fontFamily: "'Plus Jakarta Sans', sans-serif",
    }}>
      {/* Título no breadcrumb; ação primária no menu superior */}
      <HeaderActions>
        <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
            {(currentUser?.role === 'master' || currentUser?.role === 'dev' || Boolean(currentUser?.isDev)) && (
              <button
                type="button"
                onClick={handleOpenCreate}
                className="adm-btn-primary"
                style={{
                  height: '36px',
                  padding: '0 18px',
                  borderRadius: '10px',
                  fontWeight: 800,
                  fontSize: '0.82rem',
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '6px',
                }}
              >
                <Plus size={16} />
                <span>{'Novo negócio'}</span>
              </button>
            )}
          </div>
          {headerSwitcher}
        </div>
      </HeaderActions>

      {/* Grid of Venues or Empty State */}
      {venues.length === 0 ? (
        <div style={{
          background: 'var(--adm-bg-card)',
          border: '1px dashed var(--adm-border)',
          borderRadius: '16px',
          padding: '56px 24px',
          textAlign: 'center',
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          gap: '16px',
        }}>
          <div style={{
            width: '60px',
            height: '60px',
            borderRadius: '18px',
            background: 'var(--adm-accent-bg)',
            color: 'var(--adm-accent)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
          }}>
            <Building2 size={32} />
          </div>
          <div>
            <h3 style={{ fontSize: '1.2rem', fontWeight: 800, color: 'var(--adm-text-title)', margin: '0 0 8px 0' }}>
              {'Registre seu primeiro negócio'}
            </h3>
            <p style={{ fontSize: '0.86rem', color: 'var(--adm-text-muted)', margin: 0, maxWidth: '460px', lineHeight: 1.5 }}>
              Para começar a utilizar o CRM, distribuir leads e gerenciar sua equipe, adicione a primeiro negócio no sistema.
            </p>
          </div>
          <button
            type="button"
            onClick={handleOpenCreate}
            className="adm-btn-primary"
            style={{
              padding: '12px 24px',
              borderRadius: '12px',
              fontWeight: 800,
              fontSize: '0.9rem',
              display: 'flex',
              alignItems: 'center',
              gap: '8px',
              boxShadow: '0 4px 16px rgba(var(--brand-rgb, 20, 169, 215), 0.35)',
            }}
          >
            <Plus size={18} />
            <span>{isEventsSegment(entitlements) ? 'Registrar Minha Primeira Casa de Festas' : 'Registrar primeiro negócio'}</span>
          </button>
        </div>
      ) : (
        <div style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fill, minmax(340px, 1fr))',
          gap: '20px',
        }}>
          {venues.map(venue => {
            const coverImage = venue.bannerImageUrl || venue.ballroomImageUrl || NEUTRAL_COVER;
            const isVenueActive = venue.active !== false;

            return (
              <div
                key={venue.id}
                onClick={() => handleSelectVenueDetail(venue)}
                className="saas-card"
                style={{
                  padding: '0',
                  overflow: 'hidden',
                  display: 'flex',
                  flexDirection: 'column',
                  cursor: 'pointer',
                  opacity: isVenueActive ? 1 : 0.7,
                  filter: isVenueActive ? 'none' : 'grayscale(100%)',
                  transition: 'background-color 0.25s ease, border-color 0.25s ease, color 0.25s ease, box-shadow 0.25s ease, opacity 0.25s ease, transform 0.25s ease',
                }}
                onMouseEnter={(e) => {
                  e.currentTarget.style.transform = 'translateY(-4px)';
                  e.currentTarget.style.borderColor = 'var(--adm-accent)';
                }}
                onMouseLeave={(e) => {
                  e.currentTarget.style.transform = 'translateY(0)';
                  e.currentTarget.style.borderColor = 'var(--adm-border)';
                }}
              >
                {/* Image Cover com Logo Centralizada e Botão Power */}
                <div style={{
                  height: '190px',
                  position: 'relative',
                  backgroundImage: `url(${coverImage})`,
                  backgroundSize: 'cover',
                  backgroundPosition: 'center',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  padding: '16px',
                }}>
                  <div style={{
                    position: 'absolute',
                    inset: 0,
                    background: 'linear-gradient(180deg, rgba(0,0,0,0.25) 0%, rgba(15,16,24,0.9) 100%)',
                  }} />

                  {/* Badge Top Left */}
                  <div style={{
                    position: 'absolute',
                    top: '12px',
                    left: '12px',
                    background: isVenueActive ? 'rgba(0,0,0,0.75)' : 'rgba(239, 68, 68, 0.2)',
                    backdropFilter: 'blur(8px)',
                    border: `1px solid ${isVenueActive ? 'var(--adm-border)' : 'rgba(239, 68, 68, 0.4)'}`,
                    color: isVenueActive ? 'var(--adm-accent)' : '#EF4444',
                    padding: '4px 10px',
                    borderRadius: '10px',
                    fontSize: '0.68rem',
                    fontWeight: 800,
                    display: 'flex',
                    alignItems: 'center',
                    gap: '5px',
                    zIndex: 2,
                  }}>
                    <Building2 size={12} />
                    <span>{isVenueActive ? 'Negócio Ativo' : 'Negócio Desativado'}</span>
                  </div>

                  {/* Botão Power Top Right */}
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      updateVenue(venue.id, { active: !isVenueActive });
                    }}
                    title={isVenueActive ? 'Negócio Ativo • Clique para desativar' : 'Negócio Desativado • Clique para ativar'}
                    style={{
                      position: 'absolute',
                      top: '12px',
                      right: '12px',
                      width: '34px',
                      height: '34px',
                      borderRadius: '10px',
                      background: isVenueActive ? 'rgba(16, 185, 129, 0.2)' : 'rgba(0, 0, 0, 0.8)',
                      backdropFilter: 'blur(8px)',
                      border: `1.5px solid ${isVenueActive ? '#10B981' : 'rgba(255, 255, 255, 0.25)'}`,
                      color: isVenueActive ? '#10B981' : '#94A3B8',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      cursor: 'pointer',
                      zIndex: 4,
                      boxShadow: isVenueActive ? '0 0 12px rgba(16, 185, 129, 0.35)' : 'none',
                      transition: 'background-color 0.2s ease, border-color 0.2s ease, color 0.2s ease, box-shadow 0.2s ease, opacity 0.2s ease, transform 0.2s ease',
                    }}
                  >
                    <Power size={16} />
                  </button>

                  {/* Logo PNG Centralizada sobre o Banner */}
                  {venue.logoUrl ? (
                    <img loading="lazy" decoding="async"
                      src={venue.logoUrl}
                      alt={venue.name}
                      style={{
                        maxHeight: '68px',
                        maxWidth: '180px',
                        objectFit: 'contain',
                        filter: 'drop-shadow(0 4px 14px rgba(0,0,0,0.95))',
                        zIndex: 2,
                      }}
                    />
                  ) : (
                    <div style={{
                      zIndex: 2,
                      fontSize: '1.25rem',
                      fontWeight: 900,
                      color: '#FFFFFF',
                      textShadow: '0 2px 12px rgba(0,0,0,0.9)',
                      letterSpacing: '-0.3px',
                      textAlign: 'center',
                    }}>
                      {venue.name}
                    </div>
                  )}
                </div>

                {/* Clean Minimalist Body: Name, Slogan & Address */}
                <div style={{ padding: '20px', display: 'flex', flexDirection: 'column', gap: '10px', flex: 1 }}>
                  <div>
                    <h3 style={{
                      fontSize: '1.2rem',
                      fontWeight: 900,
                      color: 'var(--adm-text-title)',
                      margin: '0 0 4px 0',
                      letterSpacing: '-0.3px',
                    }}>
                      {venue.name}
                    </h3>
                    {venue.tagline && (
                      <div style={{ fontSize: '0.78rem', color: 'var(--adm-accent)', fontWeight: 700 }}>
                        "{venue.tagline}"
                      </div>
                    )}
                  </div>

                  {venue.address && (
                    <div style={{ display: 'flex', alignItems: 'flex-start', gap: '6px', fontSize: '0.78rem', color: 'var(--adm-text-muted)', marginTop: '4px' }}>
                      <MapPin size={14} color="var(--adm-accent)" style={{ marginTop: '2px', flexShrink: 0 }} />
                      <span>{venue.address}</span>
                    </div>
                  )}

                  {/* Botão de Planejamento de Calendário (Exclusivo Gerência / Admin / Master) */}
                  {(currentUser?.role === 'master' || currentUser?.role === 'admin' || (currentUser as any)?.role === 'manager' || isUserDirector(currentUser)) && (
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        setPlanningVenueId(venue.id);
                      }}
                      style={{
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: '6px',
                        padding: '6px 12px',
                        borderRadius: '8px',
                        background: 'rgba(212, 175, 55, 0.12)',
                        border: '1px solid rgba(212, 175, 55, 0.35)',
                        color: 'var(--adm-accent, #D4AF37)',
                        fontSize: '0.74rem',
                        fontWeight: 800,
                        cursor: 'pointer',
                        marginTop: '6px',
                        width: 'fit-content',
                        transition: 'background-color 0.15s ease, border-color 0.15s ease, color 0.15s ease, box-shadow 0.15s ease, opacity 0.15s ease, transform 0.15s ease',
                      }}
                      onMouseEnter={(e) => {
                        e.currentTarget.style.background = 'rgba(212, 175, 55, 0.22)';
                        e.currentTarget.style.borderColor = 'rgba(212, 175, 55, 0.6)';
                      }}
                      onMouseLeave={(e) => {
                        e.currentTarget.style.background = 'rgba(212, 175, 55, 0.12)';
                        e.currentTarget.style.borderColor = 'rgba(212, 175, 55, 0.35)';
                      }}
                      title="Configurar agendamentos deste negócio"
                    >
                      <Calendar size={13} />
                      <span>Planejar Calendário</span>
                    </button>
                  )}

                  <div style={{
                    fontSize: '0.74rem',
                    color: 'var(--adm-accent)',
                    fontWeight: 800,
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'flex-end',
                    gap: '4px',
                    marginTop: 'auto',
                    paddingTop: '8px',
                  }}>
                    <span>Acessar Detalhes</span>
                    <ChevronRight size={14} />
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Modal Seguro de Exclusão de Casa de Festa */}
      <AdminDeleteVenueModal
        isOpen={!!venueToDelete}
        onClose={() => setVenueToDelete(null)}
        venue={venueToDelete}
        debutantes={debutantes}
        totalLeadsCount={leads.filter(l => l.venueId === venueToDelete?.id || l.venueName === venueToDelete?.name).length}
        onConfirmDelete={async (id) => {
          const res = await deleteVenue(id);
          if (res.success) {
            if (selectedVenueId === id) {
              setSelectedVenueId(null);
              setViewMode('list');
            }
            setVenueToDelete(null);
          }
          return res;
        }}
      />


      {/* Modal de Planejamento e Disponibilidade da Casa de Festa */}
      {planningVenueId && (
        <AdminAgendaAvailabilityModal
          venueId={planningVenueId}
          onClose={() => setPlanningVenueId(null)}
        />
      )}

</div>
  );
};
