// Estilos e peças compartilhadas da central de Aplicativos.
import React from 'react';
import { X } from 'lucide-react';

export type Notice = { tone: 'ok' | 'warn' | 'error'; text: string };

export const appCard: React.CSSProperties = {
  background: 'var(--adm-bg-card)',
  border: '1px solid var(--adm-border)',
  borderRadius: '18px',
  boxShadow: '0 1px 3px rgba(0,0,0,0.05)',
  padding: '20px',
};

export const sectionLabel: React.CSSProperties = {
  fontSize: '0.7rem',
  fontWeight: 800,
  textTransform: 'uppercase',
  letterSpacing: '0.06em',
  color: 'var(--adm-text-muted)',
  margin: '0 0 4px',
};

export const ghostBtn: React.CSSProperties = {
  display: 'inline-flex', alignItems: 'center', gap: 5, padding: '6px 10px', borderRadius: 10,
  border: '1px solid var(--adm-border)', background: 'transparent', color: 'var(--adm-text-muted)',
  fontSize: '0.76rem', fontWeight: 600, cursor: 'pointer',
};

const TONE: Record<Notice['tone'], { fg: string; bg: string }> = {
  ok: { fg: 'var(--adm-green, #10B981)', bg: 'var(--adm-green-bg, rgba(16,185,129,0.1))' },
  warn: { fg: '#D97706', bg: 'rgba(245,158,11,0.1)' },
  error: { fg: 'var(--adm-red, #EF4444)', bg: 'var(--adm-red-bg, rgba(239,68,68,0.1))' },
};

export const AppNotice: React.FC<{ notice: Notice; onClose?: () => void }> = ({ notice, onClose }) => (
  <div
    role="status"
    style={{
      display: 'flex', alignItems: 'center', gap: 10, padding: '10px 14px', borderRadius: 12,
      background: TONE[notice.tone].bg, color: TONE[notice.tone].fg, fontSize: '0.82rem', fontWeight: 600,
    }}
  >
    <span style={{ flex: 1 }}>{notice.text}</span>
    {onClose && (
      <button type="button" aria-label="Fechar aviso" onClick={onClose} style={{ border: 'none', background: 'none', color: 'inherit', cursor: 'pointer', display: 'grid', padding: 0 }}>
        <X size={14} />
      </button>
    )}
  </div>
);
