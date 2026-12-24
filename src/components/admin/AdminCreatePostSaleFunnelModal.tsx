import { SERVICE_POST_SALE_STAGES, serviceStages } from '../../utils/serviceDefaults';
import { bySegment, isServices } from '../../utils/segment';
import { toast } from 'sonner';
import React, { useState } from 'react';
import { X, Check, Building2 } from 'lucide-react';
import { useAdminState } from '../../context/AdminStateContext';
import { FunnelIconPicker, renderFunnelOrStageIcon } from '../../utils/funnelIconLibrary';
import type { FunnelStageConfig } from '../../types/admin';

interface AdminCreatePostSaleFunnelModalProps {
  isOpen: boolean;
  onClose: () => void;
  onFunnelCreated?: (funnelId: string) => void;
  onCreated?: (funnelId: string) => void;
}

const DEFAULT_POST_SALE_STAGES: FunnelStageConfig[] = [
  { id: 'onboarding', name: 'ONBOARDING & BOAS-VINDAS', color: '#3B82F6', isFixed: true, order: 0 },
  { id: 'planning', name: 'PLANEJAMENTO & CRONOGRAMA', color: '#F59E0B', order: 1 },
  { id: 'suppliers', name: 'DEFINIÇÃO DE FORNECEDORES', color: '#8B5CF6', order: 2 },
  { id: 'final_alignment', name: 'ALINHAMENTO FINAL (RETA FINAL)', color: '#6366F1', order: 3 },
  { id: 'party_day', name: 'SEMANA DA FESTA / EVENTO', color: '#EAB308', order: 4 },
  { id: 'completed', name: 'FESTA REALIZADA', color: '#10B981', isFixed: true, isWon: true, order: 5 },
  { id: 'lost', name: 'CONTRATO CANCELADO', color: '#EF4444', isFixed: true, isLoss: true, order: 6 },
];


export const AdminCreatePostSaleFunnelModal: React.FC<AdminCreatePostSaleFunnelModalProps> = ({
  isOpen,
  onClose,
  onFunnelCreated,
  onCreated,
}) => {
  const { venues, funnels, addFunnel } = useAdminState();

  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [selectedColor] = useState('#06B6D4');
  const [selectedIcon, setSelectedIcon] = useState('shield-check');
  const [isIconPickerOpen, setIsIconPickerOpen] = useState(false);
  const [selectedVenueIds, setSelectedVenueIds] = useState<string[]>([]);
  const [isAllVenues, setIsAllVenues] = useState(true);

  if (!isOpen) return null;

  const activeVenues = venues.filter(v => v.active !== false);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) {
      toast.warning('Por favor, informe o nome do funil.');
      return;
    }

    const effectiveVenueIds = isAllVenues ? [] : selectedVenueIds;
    // Um funil de pós-venda principal por unidade: o que muda de assunto vira subfunil dentro dele
    const targetVenues = effectiveVenueIds.length > 0 ? effectiveVenueIds : activeVenues.map(v => v.id);
    const existing = (funnels || []).find(f => f.isPostSale && !f.parentFunnelId
      && targetVenues.some(id => f.venueId === id || f.venueId === 'all' || (f.sharedVenueIds || []).includes(id)));
    if (existing) {
      toast.warning(`Já existe o funil de pós-venda "${existing.name}" neste negócio. Crie um subfunil dentro dele em vez de um segundo funil.`);
      return;
    }

    const primaryVenue = effectiveVenueIds.length > 0 ? effectiveVenueIds[0] : 'all';

    const newId = addFunnel({
      name: name.trim(),
      category: 'Pós-Venda',
      description: description.trim(),
      isPostSale: true,
      venueId: primaryVenue,
      sharedVenueIds: effectiveVenueIds,
      icon: selectedIcon,
      badgeColor: selectedColor,
      stages: bySegment(DEFAULT_POST_SALE_STAGES, serviceStages(SERVICE_POST_SALE_STAGES)),
      stagesCount: bySegment(DEFAULT_POST_SALE_STAGES, serviceStages(SERVICE_POST_SALE_STAGES)).length,
      isWonStageEnabled: true,
      // Serviços: a etapa "Entrada" nasce visível (nas festas ela começa desligada)
      isEntryStageActive: isServices(),
      allowedRoles: ['pos_venda', 'master', 'admin'],
    });

    if (onFunnelCreated) onFunnelCreated(newId);
    if (onCreated) onCreated(newId);
    onClose();
  };

  const toggleVenue = (venueId: string) => {
    setIsAllVenues(false);
    setSelectedVenueIds(prev => {
      if (prev.includes(venueId)) {
        const next = prev.filter(id => id !== venueId);
        if (next.length === 0) {
          setIsAllVenues(true);
        }
        return next;
      } else {
        return [...prev, venueId];
      }
    });
  };

  const handleSelectAllVenues = () => {
    setIsAllVenues(true);
    setSelectedVenueIds([]);
  };

  return (
    <div style={{
      position: 'fixed',
      inset: 0,
      backgroundColor: 'rgba(0, 0, 0, 0.72)',
      backdropFilter: 'blur(5px)',
      display: 'flex',
      alignItems: 'center',
      justifyContent: 'center',
      zIndex: 9999,
      padding: '16px',
      fontFamily: "'Plus Jakarta Sans', sans-serif",
    }}>
      <div style={{
        backgroundColor: 'var(--adm-bg-card, #1E293B)',
        border: '1px solid var(--adm-border, rgba(255, 255, 255, 0.12))',
        borderRadius: '16px',
        width: '100%',
        maxWidth: '560px',
        boxShadow: '0 24px 48px rgba(0, 0, 0, 0.45)',
        overflow: 'hidden',
        display: 'flex',
        flexDirection: 'column',
      }}>
        {/* Header */}
        <div style={{
          padding: '18px 22px',
          borderBottom: '1px solid var(--adm-border, rgba(255, 255, 255, 0.1))',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
        }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
            <div style={{
              width: '36px',
              height: '36px',
              borderRadius: '10px',
              backgroundColor: `${selectedColor}1A`,
              border: `1px solid ${selectedColor}4D`,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              color: selectedColor,
            }}>
              {renderFunnelOrStageIcon(selectedIcon, 18, selectedColor)}
            </div>
            <div>
              <h2 style={{ fontSize: '1.05rem', fontWeight: 800, color: 'var(--adm-text-title, #FFFFFF)', margin: 0 }}>
                Novo Funil de Pós-Venda
              </h2>
              <p style={{ fontSize: '0.74rem', color: 'var(--adm-text-muted, #94A3B8)', margin: '2px 0 0 0' }}>
                Crie uma esteira personalizada para o acompanhamento dos clientes contratados.
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            style={{
              background: 'transparent',
              border: 'none',
              color: 'var(--adm-text-muted, #94A3B8)',
              cursor: 'pointer',
              padding: '6px',
              borderRadius: '6px',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
            }}
          >
            <X size={18} />
          </button>
        </div>

        {/* Form Body */}
        <form onSubmit={handleSubmit} style={{ padding: '20px 22px', display: 'flex', flexDirection: 'column', gap: '18px', maxHeight: '78vh', overflowY: 'auto' }}>
          
          {/* Nome e Ícone */}
          <div>
            <label style={{ display: 'block', fontSize: '0.75rem', fontWeight: 800, color: 'var(--adm-text-title, #FFFFFF)', marginBottom: '6px', textTransform: 'uppercase' }}>
              Nome do Funil *
            </label>
            <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
              {/* Botão de Ícone */}
              <div style={{ position: 'relative' }}>
                <button
                  type="button"
                  onClick={() => setIsIconPickerOpen(!isIconPickerOpen)}
                  title="Alterar ícone do funil"
                  style={{
                    width: '42px',
                    height: '42px',
                    borderRadius: '10px',
                    backgroundColor: `${selectedColor}22`,
                    border: `1.5px solid ${selectedColor}55`,
                    color: selectedColor,
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    cursor: 'pointer',
                    flexShrink: 0,
                  }}
                >
                  {renderFunnelOrStageIcon(selectedIcon, 20, selectedColor)}
                </button>

                {isIconPickerOpen && (
                  <FunnelIconPicker
                    selectedIcon={selectedIcon}
                    onSelectIcon={(iconId) => {
                      setSelectedIcon(iconId);
                      setIsIconPickerOpen(false);
                    }}
                    onClose={() => setIsIconPickerOpen(false)}
                    accentColor={selectedColor}
                    title="Ícone do Funil"
                  />
                )}
              </div>

              {/* Input de Nome */}
              <input
                type="text"
                required
                placeholder={bySegment('Ex: Sucesso do Cliente • Festas 15 Anos', 'Ex: Sucesso do Cliente')}
                value={name}
                onChange={(e) => setName(e.target.value)}
                style={{
                  flex: 1,
                  background: 'var(--adm-bg-input, #0F172A)',
                  border: '1px solid var(--adm-border, rgba(255, 255, 255, 0.12))',
                  borderRadius: '10px',
                  padding: '10px 14px',
                  fontSize: '0.86rem',
                  fontWeight: 600,
                  color: 'var(--adm-text-title, #FFFFFF)',
                  outline: 'none',
                }}
              />
            </div>
          </div>

          {/* A cor do funil segue a cor do negócio (Configuracoes > Negócios) */}
          <div style={{ fontSize: '0.74rem', color: 'var(--adm-text-muted, #94A3B8)' }}>
            A cor deste funil e a do negócio, definida na configuracao do negócio.
          </div>

          {/* Descrição */}
          <div>
            <label style={{ display: 'block', fontSize: '0.72rem', fontWeight: 800, color: 'var(--adm-text-muted, #94A3B8)', marginBottom: '6px', textTransform: 'uppercase' }}>
              Descrição / Objetivo (Opcional)
            </label>
            <input
              type="text"
              placeholder={bySegment('Ex: Gestão de cronograma, fornecedores e pós-venda para formaturas e 15 anos', 'Ex: Implantação e acompanhamento dos clientes')}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              style={{
                width: '100%',
                background: 'var(--adm-bg-input, #0F172A)',
                border: '1px solid var(--adm-border, rgba(255, 255, 255, 0.12))',
                borderRadius: '10px',
                padding: '9px 12px',
                fontSize: '0.80rem',
                color: 'var(--adm-text-title, #FFFFFF)',
                outline: 'none',
                boxSizing: 'border-box',
              }}
            />
          </div>

          {/* Casas de Festas Vinculadas (Vínculo Manual Multi-Casas) */}
          <div style={{
            background: 'var(--adm-bg-input, #0F172A)',
            border: '1px solid var(--adm-border, rgba(255, 255, 255, 0.12))',
            borderRadius: '12px',
            padding: '14px',
            display: 'flex',
            flexDirection: 'column',
            gap: '10px',
          }}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                <Building2 size={16} color={selectedColor} />
                <span style={{ fontSize: '0.78rem', fontWeight: 800, color: 'var(--adm-text-title, #FFFFFF)', textTransform: 'uppercase' }}>
                  {bySegment('Casas de Festas Atendidas (Multi-Casas)', 'Negócios atendidas')}
                </span>
              </div>
              <span style={{ fontSize: '0.66rem', color: 'var(--adm-text-muted, #94A3B8)', fontWeight: 700 }}>
                {isAllVenues ? bySegment('Todas as Casas', 'Todos os negócios') : `${selectedVenueIds.length} selecionada(s)`}
              </span>
            </div>

            <p style={{ fontSize: '0.70rem', color: 'var(--adm-text-muted, #94A3B8)', margin: 0, lineHeight: 1.4 }}>
              {bySegment('Selecione quais casas de festas este funil atende. Clientes cadastrados nessas negócios físicas serão exibidos neste pipeline.', 'Selecione quais negócios este funil atende. Clientes desses negócios aparecem neste funil.')}
            </p>

            {/* Opção Geral: Todas as Casas */}
            <button
              type="button"
              onClick={handleSelectAllVenues}
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                padding: '8px 12px',
                borderRadius: '8px',
                background: isAllVenues ? `${selectedColor}22` : 'var(--adm-bg-card, #1E293B)',
                border: `1.5px solid ${isAllVenues ? selectedColor : 'var(--adm-border, rgba(255,255,255,0.1))'}`,
                color: isAllVenues ? selectedColor : 'var(--adm-text-title, #FFFFFF)',
                fontSize: '0.76rem',
                fontWeight: 700,
                cursor: 'pointer',
                textAlign: 'left',
                transition: 'background-color 0.15s ease, border-color 0.15s ease, color 0.15s ease, box-shadow 0.15s ease, opacity 0.15s ease, transform 0.15s ease',
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                <Building2 size={14} />
                <span>{bySegment('Todas as Casas da Rede (Geral)', 'Todos os negócios')}</span>
              </div>
              {isAllVenues && <Check size={14} />}
            </button>

            {/* Lista de Casas Individuais */}
            <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
              {activeVenues.map(venue => {
                const isSelected = !isAllVenues && selectedVenueIds.includes(venue.id);
                return (
                  <button
                    key={venue.id}
                    type="button"
                    onClick={() => toggleVenue(venue.id)}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      padding: '8px 12px',
                      borderRadius: '8px',
                      background: isSelected ? `${selectedColor}22` : 'var(--adm-bg-card, #1E293B)',
                      border: `1.5px solid ${isSelected ? selectedColor : 'var(--adm-border, rgba(255,255,255,0.1))'}`,
                      color: isSelected ? selectedColor : 'var(--adm-text-title, #FFFFFF)',
                      fontSize: '0.76rem',
                      fontWeight: isSelected ? 800 : 500,
                      cursor: 'pointer',
                      textAlign: 'left',
                      transition: 'background-color 0.15s ease, border-color 0.15s ease, color 0.15s ease, box-shadow 0.15s ease, opacity 0.15s ease, transform 0.15s ease',
                    }}
                  >
                    <div style={{ display: 'flex', alignItems: 'center', gap: '8px', minWidth: 0 }}>
                      <Building2 size={14} color={isSelected ? selectedColor : 'var(--adm-text-muted, #94A3B8)'} style={{ flexShrink: 0 }} />
                      <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                        {venue.name}
                      </span>
                    </div>
                    {isSelected && <Check size={14} color={selectedColor} style={{ flexShrink: 0 }} />}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Footer Actions */}
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'flex-end', gap: '10px', paddingTop: '10px', borderTop: '1px solid var(--adm-border, rgba(255, 255, 255, 0.1))' }}>
            <button
              type="button"
              onClick={onClose}
              style={{
                background: 'transparent',
                border: 'none',
                color: 'var(--adm-text-muted, #94A3B8)',
                padding: '9px 16px',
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
                background: selectedColor,
                color: '#FFFFFF',
                border: 'none',
                borderRadius: '8px',
                padding: '9px 22px',
                fontSize: '0.82rem',
                fontWeight: 800,
                cursor: 'pointer',
                display: 'flex',
                alignItems: 'center',
                gap: '6px',
                boxShadow: `0 4px 14px ${selectedColor}4D`,
                transition: 'background-color 0.15s ease, border-color 0.15s ease, color 0.15s ease, box-shadow 0.15s ease, opacity 0.15s ease, transform 0.15s ease',
              }}
            >
              <Check size={15} />
              <span>Criar Funil de Pós-Venda</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
