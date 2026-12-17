import React from 'react';
import { ChevronLeft } from 'lucide-react';
import { useIsMobile } from '../../hooks/useIsMobile';
import { useMobileBack, useMobileFullscreen } from '../../hooks/useMobileShell';
import { useAdminState } from '../../context/AdminStateContext';
import { AdminLeadInspector } from './AdminLeadInspector';
import type { Lead, CrmStage } from '../../types/admin';

interface AdminLeadDetailModalProps {
  isOpen: boolean;
  onClose: () => void;
  lead: Lead | null;
  highlightMissingFields?: boolean;
  boardFunnelId?: string | null;
}

export const AdminLeadDetailModal: React.FC<AdminLeadDetailModalProps> = ({
  isOpen,
  onClose,
  lead,
  highlightMissingFields = false,
  boardFunnelId,
}) => {
  const { updateLeadStage } = useAdminState();

  const isMobile = useIsMobile();
  const open = Boolean(isOpen && lead);
  useMobileBack(isMobile && open, onClose);
  useMobileFullscreen(isMobile && open);

  if (!isOpen || !lead) return null;

  return (
    <div className="f5-no-sheet" style={{
      position: 'fixed',
      inset: 0,
      background: 'rgba(8, 12, 24, 0.65)',
      backdropFilter: 'blur(10px)',
      display: 'flex',
      alignItems: 'center',
      justifyContent: 'center',
      zIndex: 1200,
      padding: isMobile ? 0 : '20px',
      animation: 'fadeIn 0.2s ease-out',
    }} onMouseDown={e => { if (e.target === e.currentTarget) onClose(); }}>
      <div style={{
        background: 'var(--adm-bg-card)',
        border: '1px solid var(--adm-border)',
        borderRadius: isMobile ? 0 : '24px',
        maxWidth: isMobile ? '100%' : '560px',
        width: '100%',
        height: isMobile ? '100dvh' : '90vh',
        maxHeight: isMobile ? '100dvh' : '90vh',
        paddingTop: isMobile ? 'env(safe-area-inset-top, 0px)' : 0,
        boxSizing: 'border-box',
        overflow: 'hidden',
        display: 'flex',
        flexDirection: 'column',
        boxShadow: '0 24px 64px rgba(0,0,0,0.5)',
        position: 'relative',
      }}>
        {isMobile && (
          <button type="button" onClick={onClose} style={{ display: 'flex', alignItems: 'center', gap: 6, flexShrink: 0, width: '100%', padding: '12px 14px', background: 'var(--adm-bg-input)', border: 'none', borderBottom: '1px solid var(--adm-border)', color: 'var(--adm-text-title)', fontSize: '0.86rem', fontWeight: 700, cursor: 'pointer' }}>
            <ChevronLeft size={20} /> Voltar
          </button>
        )}
        {/* Lead Inspector Component (Full 3 Tabs: Principal | Origem | MQL) */}
        <div style={{ flex: 1, overflowY: 'hidden', display: 'flex', flexDirection: 'column' }}>
          <AdminLeadInspector
            lead={lead}
            onStageChange={(newStage: CrmStage) => updateLeadStage(lead.id, newStage)}
            onClose={onClose}
            isModal={true}
            boardFunnelId={boardFunnelId}
            highlightMissingFields={highlightMissingFields}
          />
        </div>
      </div>
    </div>
  );
};
