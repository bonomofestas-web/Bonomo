import React, { useState } from 'react';
import { ChevronDown, ChevronRight } from 'lucide-react';

/** Seção recolhível que lembra (por aparelho) se ficou aberta. `storageKey` separa cada seção. */
export const CollapsibleSection: React.FC<{ title: React.ReactNode; storageKey: string; defaultOpen?: boolean; actions?: React.ReactNode; children: React.ReactNode }> = ({ title, storageKey, defaultOpen = false, actions, children }) => {
  const key = `f5_section_${storageKey}`;
  const [open, setOpen] = useState<boolean>(() => { try { const v = localStorage.getItem(key); return v === null ? defaultOpen : v === '1'; } catch { return defaultOpen; } });
  const toggle = () => setOpen(o => { const n = !o; try { localStorage.setItem(key, n ? '1' : '0'); } catch { /* sem memória local */ } return n; });
  return (
    <div style={{ border: '1px solid var(--adm-border)', borderRadius: 12, background: 'var(--adm-bg-card)' }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 6, padding: '8px 10px' }}>
        <button type="button" onClick={toggle} aria-expanded={open}
          style={{ flex: 1, display: 'flex', alignItems: 'center', gap: 6, background: 'none', border: 'none', cursor: 'pointer', padding: 0, fontFamily: 'inherit', textAlign: 'left',
            fontSize: '0.72rem', fontWeight: 800, color: 'var(--adm-text-title)', textTransform: 'uppercase', letterSpacing: '0.4px' }}>
          {open ? <ChevronDown size={14} /> : <ChevronRight size={14} />}{title}
        </button>
        {actions}
      </div>
      {open && <div style={{ padding: '0 10px 10px', display: 'flex', flexDirection: 'column', gap: 10 }}>{children}</div>}
    </div>
  );
};
