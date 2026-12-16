import React, { useState } from 'react';
import { Filter } from 'lucide-react';
import { useIsMobile } from '../../hooks/useIsMobile';
import { MobileSheet } from './MobileSheet';

interface MobileFiltersProps {
  /** Há filtro aplicado: mostra o ponto no botão. */
  active?: boolean;
  children: React.ReactNode;
}

/** No computador os filtros ficam na tela; no celular abrem numa folha pelo botão "Filtrar". */
export const MobileFilters: React.FC<MobileFiltersProps> = ({ active, children }) => {
  const isMobile = useIsMobile();
  const [open, setOpen] = useState(false);

  if (!isMobile) return <>{children}</>;

  return (
    <>
      <button type="button" onClick={() => setOpen(true)} style={{ display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: '8px', minHeight: '40px', padding: '0 16px', flexShrink: 0, borderRadius: '10px', border: `1px solid ${active ? 'var(--adm-accent)' : 'var(--adm-border)'}`, background: 'var(--adm-bg-input)', color: 'var(--adm-text-title)', fontSize: '0.86rem', fontWeight: 700, cursor: 'pointer' }}>
        <Filter size={15} />
        <span>Filtrar</span>
        {active && <span style={{ width: '7px', height: '7px', borderRadius: '50%', background: 'var(--adm-accent)' }} />}
      </button>
      <MobileSheet open={open} onClose={() => setOpen(false)} title="Filtros">
        <div className="f5-mobile-filters" style={{ display: 'flex', flexDirection: 'column', gap: '10px', padding: '4px 14px 16px' }}>
          {children}
        </div>
      </MobileSheet>
    </>
  );
};
