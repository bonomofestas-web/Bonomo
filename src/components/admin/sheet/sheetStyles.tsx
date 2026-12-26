import React, { useState } from 'react';
import { ChevronDown, ChevronRight } from 'lucide-react';

/** Padrão único da ficha: comercial e pós-venda usam estas mesmas medidas. */
const font = "'Plus Jakarta Sans', sans-serif";

export const sectionTitleStyle: React.CSSProperties = { display: 'flex', alignItems: 'center', gap: '6px', padding: '0', marginTop: '4px', fontSize: '0.70rem', fontWeight: 800, color: 'var(--adm-text-muted)', textTransform: 'uppercase', letterSpacing: '0.5px', fontFamily: font };
export const cardStyle: React.CSSProperties = { background: 'var(--adm-bg-card)', border: '1px solid var(--adm-border)', borderRadius: '10px', padding: '10px 12px', margin: 0, width: '100%', boxSizing: 'border-box', display: 'flex', flexDirection: 'column', gap: '6px', fontFamily: font, boxShadow: '0 1px 3px rgba(0,0,0,0.03)' };
export const cardRowStyle: React.CSSProperties = { display: 'flex', alignItems: 'center', fontSize: '0.80rem', minHeight: '26px', gap: '8px', paddingTop: '2px', paddingBottom: '2px' };
export const fieldGroupStyle: React.CSSProperties = { fontSize: '0.64rem', fontWeight: 800, textTransform: 'uppercase', letterSpacing: '0.6px', color: 'var(--adm-text-muted)', padding: '10px 0 4px', borderTop: '1px solid var(--adm-border)', marginTop: '6px' };
export const fieldGroupFirstStyle: React.CSSProperties = { ...fieldGroupStyle, borderTop: 'none', marginTop: 0, paddingTop: '2px' };
export const cardLabelStyle: React.CSSProperties = { width: '108px', flexShrink: 0, color: 'var(--adm-text-muted)', fontSize: '0.74rem', fontWeight: 600, paddingTop: '1px' };
export const cardValueStyle: React.CSSProperties = { flex: 1, display: 'flex', alignItems: 'center', justifyContent: 'flex-start', minWidth: 0, wordBreak: 'break-word', whiteSpace: 'normal', lineHeight: '1.35' };
export const seamlessInputStyle: React.CSSProperties = { width: '100%', textAlign: 'left', background: 'transparent', border: 'none', borderBottom: '1px solid transparent', borderRadius: '0', padding: '2px 0', color: 'var(--adm-text-title)', fontSize: '0.82rem', fontWeight: 600, outline: 'none', boxSizing: 'border-box', fontFamily: font, transition: 'border-color 0.15s ease' };
export const linkButtonStyle: React.CSSProperties = { marginLeft: 'auto', background: 'transparent', border: 'none', color: 'var(--adm-accent)', cursor: 'pointer', fontSize: '0.7rem', fontWeight: 700, padding: 0 };

/** Regra da ficha: um dado por linha. Rótulo comprido corta com "..." (o nome inteiro aparece ao passar o mouse). */
export const oneLineLabelStyle: React.CSSProperties = { ...cardLabelStyle, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' };
export const oneLineValueStyle: React.CSSProperties = { ...cardValueStyle, gap: 6, flexWrap: 'nowrap', whiteSpace: 'nowrap', overflow: 'hidden' };

/** Microdivisão dentro de um grupo (Pessoas, Evento, Valores). */
export const SubGroup: React.FC<{ title: React.ReactNode; action?: React.ReactNode }> = ({ title, action }) => (
  <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginTop: 8 }}>
    <span style={{ fontSize: '0.68rem', fontWeight: 800, color: 'var(--adm-accent)', whiteSpace: 'nowrap' }}>{title}</span>
    <span style={{ flex: 1, height: 1, background: 'var(--adm-border)', opacity: 0.6 }} />
    {action}
  </div>
);

/** Grupo dentro do cartão da ficha (Responsáveis, Evento...). Recolhível, lembrando a escolha no aparelho. */
export const SheetGroup: React.FC<{ title: React.ReactNode; storageKey: string; defaultOpen?: boolean; children: React.ReactNode }> = ({ title, storageKey, defaultOpen = false, children }) => {
  const key = `f5_section_${storageKey}`;
  const [open, setOpen] = useState<boolean>(() => { try { const v = localStorage.getItem(key); return v === null ? defaultOpen : v === '1'; } catch { return defaultOpen; } });
  const toggle = () => setOpen(o => { const n = !o; try { localStorage.setItem(key, n ? '1' : '0'); } catch { /* sem memória local */ } return n; });
  return (
    <>
      <button type="button" onClick={toggle} aria-expanded={open}
        style={{ ...fieldGroupStyle, display: 'flex', alignItems: 'center', gap: 4, width: '100%', background: 'none', border: 'none', borderTop: '1px solid var(--adm-border)', cursor: 'pointer', textAlign: 'left', fontFamily: 'inherit' }}>
        <span style={{ flex: 1 }}>{title}</span>
        {open ? <ChevronDown size={13} /> : <ChevronRight size={13} />}
      </button>
      {open && <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>{children}</div>}
    </>
  );
};
