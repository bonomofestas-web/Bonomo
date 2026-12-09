import React from 'react';
import { X } from 'lucide-react';

export const fx = {
  card: { background: 'var(--adm-bg-card)', border: '1px solid var(--adm-border)', borderRadius: 18 } as React.CSSProperties,
  input: { padding: '10px 12px', borderRadius: 10, border: '1px solid var(--adm-border)', background: 'var(--adm-bg-input, transparent)', color: 'var(--adm-text-title)', fontSize: '0.88rem', minWidth: 0, fontFamily: 'inherit', width: '100%', boxSizing: 'border-box' } as React.CSSProperties,
  btn: { display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: 7, padding: '10px 16px', borderRadius: 11, border: 'none', cursor: 'pointer', background: 'var(--adm-accent)', color: '#fff', fontWeight: 700, fontSize: '0.84rem', fontFamily: 'inherit' } as React.CSSProperties,
  btnGhost: { display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: 7, padding: '10px 16px', borderRadius: 11, border: '1px solid var(--adm-border)', cursor: 'pointer', background: 'transparent', color: 'var(--adm-text-title)', fontWeight: 700, fontSize: '0.84rem', fontFamily: 'inherit' } as React.CSSProperties,
  hint: { margin: 0, fontSize: '0.8rem', lineHeight: 1.6, color: 'var(--adm-text-muted)' } as React.CSSProperties,
  label: { fontSize: '0.72rem', fontWeight: 800, letterSpacing: '0.04em', textTransform: 'uppercase', color: 'var(--adm-text-muted)' } as React.CSSProperties,
  error: { color: 'var(--adm-red, #EF4444)', fontSize: '0.82rem' } as React.CSSProperties,
};

export const WEEKDAY_LABELS = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'];
const WEEKDAY_FULL = ['domingo', 'segunda', 'terça', 'quarta', 'quinta', 'sexta', 'sábado'];

/** Texto humano da periodicidade: "Todos os dias, 18:00", "Seg, Qua e Sex, 08:30", "Uma vez, 18:00". */
export const periodicityText = (weekdays: number[], once: boolean, time: string): string => {
  if (once) return `Uma vez, ${time}`;
  const d = [...weekdays].sort();
  if (!d.length || d.length === 7) return `Todos os dias, ${time}`;
  if (d.join() === '1,2,3,4,5') return `Dias úteis, ${time}`;
  if (d.join() === '0,6') return `Fins de semana, ${time}`;
  const names = d.map(i => WEEKDAY_FULL[i].slice(0, 3));
  return `${names.length > 1 ? `${names.slice(0, -1).join(', ')} e ${names[names.length - 1]}` : names[0]}, ${time}`;
};

/** Casca de pop-up: fundo escurecido, cabeçalho com ícone e título, corpo rolável e rodapé de ações. */
export const FioreModal: React.FC<{ title: string; subtitle?: string; icon?: React.ReactNode; onClose: () => void; width?: number; footer?: React.ReactNode; children: React.ReactNode }> = ({ title, subtitle, icon, onClose, width = 640, footer, children }) => (
  <div style={{ position: 'fixed', inset: 0, background: 'rgba(8,12,24,0.6)', backdropFilter: 'blur(3px)', zIndex: 1000, display: 'grid', placeItems: 'center', padding: 16 }} onMouseDown={e => { if (e.target === e.currentTarget) onClose(); }}>
    <div role="dialog" aria-modal="true" style={{ ...fx.card, width: `min(${width}px, 100%)`, maxHeight: 'calc(100vh - 32px)', display: 'flex', flexDirection: 'column', overflow: 'hidden', boxShadow: '0 24px 70px rgba(0,0,0,0.35)' }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 12, padding: '18px 22px', borderBottom: '1px solid var(--adm-border)' }}>
        {icon && <div style={{ width: 38, height: 38, borderRadius: 12, display: 'grid', placeItems: 'center', background: 'color-mix(in srgb, var(--adm-accent) 14%, transparent)', color: 'var(--adm-accent)' }}>{icon}</div>}
        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={{ fontWeight: 800, fontSize: '1.02rem', color: 'var(--adm-text-title)' }}>{title}</div>
          {subtitle && <div style={fx.hint}>{subtitle}</div>}
        </div>
        <button type="button" aria-label="Fechar" onClick={onClose} style={{ border: 'none', background: 'transparent', cursor: 'pointer', color: 'var(--adm-text-muted)', padding: 6 }}><X size={18} /></button>
      </div>
      <div style={{ padding: 22, overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 18 }}>{children}</div>
      {footer && <div style={{ display: 'flex', gap: 10, justifyContent: 'flex-end', alignItems: 'center', padding: '14px 22px', borderTop: '1px solid var(--adm-border)' }}>{footer}</div>}
    </div>
  </div>
);

/** Botão de escolha (chip) usado em unidades, dias, modo etc. */
export const Chip: React.FC<{ on: boolean; onClick: () => void; children: React.ReactNode; disabled?: boolean }> = ({ on, onClick, children, disabled }) => (
  <button type="button" disabled={disabled} onClick={onClick} style={{
    padding: '8px 13px', borderRadius: 999, fontSize: '0.8rem', fontWeight: 700, cursor: 'pointer', fontFamily: 'inherit',
    border: `1px solid ${on ? 'var(--adm-accent)' : 'var(--adm-border)'}`,
    background: on ? 'color-mix(in srgb, var(--adm-accent) 14%, transparent)' : 'transparent',
    color: on ? 'var(--adm-accent)' : 'var(--adm-text-muted)',
  }}>{children}</button>
);

export const Field: React.FC<{ label: string; hint?: string; children: React.ReactNode }> = ({ label, hint, children }) => (
  <div style={{ display: 'flex', flexDirection: 'column', gap: 7 }}>
    <span style={fx.label}>{label}</span>
    {children}
    {hint && <span style={fx.hint}>{hint}</span>}
  </div>
);
