import React, { useState } from 'react';
import { createPortal } from 'react-dom';

/** Bolinha "?" ao lado do nome do campo: mostra para que serve o campo (passar o mouse ou tocar). Sem texto, não aparece. */
export const FieldHelp: React.FC<{ text?: string | null; size?: number }> = ({ text, size = 14 }) => {
  const [pos, setPos] = useState<{ x: number; y: number } | null>(null);
  if (!text || !text.trim()) return null;
  const show = (el: HTMLElement) => { const r = el.getBoundingClientRect(); setPos({ x: r.left + r.width / 2, y: r.bottom + 6 }); };
  return (
    <>
      <span
        role="button" tabIndex={0} aria-label={`Ajuda: ${text}`}
        onMouseEnter={e => show(e.currentTarget)} onMouseLeave={() => setPos(null)}
        onFocus={e => show(e.currentTarget)} onBlur={() => setPos(null)}
        onClick={e => { e.preventDefault(); e.stopPropagation(); if (pos) setPos(null); else show(e.currentTarget); }}
        style={{ width: size, height: size, borderRadius: 999, display: 'inline-grid', placeItems: 'center', flex: 'none', cursor: 'help',
          fontSize: size * 0.68, fontWeight: 800, lineHeight: 1, color: 'var(--adm-text-muted)', border: '1px solid var(--adm-text-muted)', background: 'transparent' }}>
        ?
      </span>
      {pos && createPortal(
        <div role="tooltip" style={{ position: 'fixed', zIndex: 100002, left: Math.max(8, Math.min(pos.x - 130, window.innerWidth - 268)), top: pos.y, width: 260,
          padding: '8px 10px', borderRadius: 10, background: '#0F172A', color: '#F8FAFC', fontSize: '0.74rem', fontWeight: 500, lineHeight: 1.45,
          boxShadow: '0 10px 30px rgba(0,0,0,.35)', pointerEvents: 'none', whiteSpace: 'pre-wrap' }}>
          {text}
        </div>,
        document.body,
      )}
    </>
  );
};
