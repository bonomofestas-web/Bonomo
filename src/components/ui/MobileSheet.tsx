import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { X } from 'lucide-react';
import { useMobileFullscreen } from '../../hooks/useMobileShell';

interface MobileSheetProps {
  open: boolean;
  onClose: () => void;
  title?: React.ReactNode;
  /** Acao no canto direito do cabecalho (ex.: "Limpar"). */
  headerAction?: React.ReactNode;
  /** Rodape fixo (botoes de confirmar/cancelar). */
  footer?: React.ReactNode;
  /** Altura maxima (padrao 90dvh). */
  maxHeight?: string;
  /** Ocupa a altura maxima mesmo com pouco conteudo. */
  full?: boolean;
  children: React.ReactNode;
}

/**
 * Bottom sheet do celular: sobe da borda inferior, tem alca, fecha ao tocar fora, com Esc
 * ou arrastando para baixo pela alca/cabecalho. Renderiza em portal e esconde a barra flutuante enquanto aberto.
 */
export const MobileSheet: React.FC<MobileSheetProps> = ({ open, onClose, title, headerAction, footer, maxHeight = '90dvh', full, children }) => {
  const [dragY, setDragY] = useState(0);
  const drag = useRef<{ startY: number; id: number } | null>(null);
  useMobileFullscreen(open);

  useEffect(() => {
    if (!open) return;
    setDragY(0);
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.stopPropagation(); onClose(); } };
    document.addEventListener('keydown', onKey, true);
    return () => document.removeEventListener('keydown', onKey, true);
  }, [open, onClose]);

  if (!open) return null;

  const onDown = (e: React.PointerEvent) => {
    drag.current = { startY: e.clientY, id: e.pointerId };
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
  };
  const onMove = (e: React.PointerEvent) => {
    if (!drag.current || drag.current.id !== e.pointerId) return;
    setDragY(Math.max(0, e.clientY - drag.current.startY));
  };
  const onUp = (e: React.PointerEvent) => {
    if (!drag.current || drag.current.id !== e.pointerId) return;
    const dy = e.clientY - drag.current.startY;
    drag.current = null;
    if (dy > 90) onClose();
    else setDragY(0);
  };

  return createPortal(
    <div
      className="f5-sheet-backdrop"
      onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}
      onTouchEnd={(e) => { if (e.target === e.currentTarget) { e.preventDefault(); onClose(); } }}
      style={{ position: 'fixed', inset: 0, zIndex: 100500, background: 'rgba(0,0,0,0.45)', display: 'flex', alignItems: 'flex-end', justifyContent: 'center' }}
    >
      <div
        role="dialog"
        aria-modal="true"
        className="f5-sheet-up"
        onMouseDown={(e) => e.stopPropagation()}
        style={{
          width: '100%', maxWidth: 640, maxHeight, height: full ? maxHeight : undefined,
          background: 'var(--adm-bg-card, #FFFFFF)', color: 'var(--adm-text-title)',
          borderTopLeftRadius: 20, borderTopRightRadius: 20, boxShadow: '0 -10px 40px rgba(0,0,0,0.3)',
          display: 'flex', flexDirection: 'column', overflow: 'hidden',
          transform: dragY ? `translateY(${dragY}px)` : undefined, transition: drag.current ? 'none' : 'transform 0.2s ease',
        }}
      >
        <div onPointerDown={onDown} onPointerMove={onMove} onPointerUp={onUp} onPointerCancel={onUp} style={{ touchAction: 'none', flexShrink: 0, cursor: 'grab' }}>
          <div style={{ width: 40, height: 5, borderRadius: 3, background: 'var(--adm-border, #CBD5E1)', margin: '8px auto 4px' }} />
          {(title || headerAction) && (
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '6px 8px 10px 18px', minHeight: 44 }}>
              <div style={{ flex: 1, minWidth: 0, fontSize: '1.06rem', fontWeight: 700, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{title}</div>
              {headerAction}
              <button type="button" onClick={onClose} aria-label="Fechar" style={{ width: 40, height: 40, borderRadius: 20, border: 'none', background: 'var(--adm-bg-input)', color: 'var(--adm-text-muted)', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
                <X size={18} />
              </button>
            </div>
          )}
        </div>
        <div style={{ flex: 1, minHeight: 0, overflowY: 'auto', overscrollBehavior: 'contain', WebkitOverflowScrolling: 'touch', paddingBottom: footer ? 0 : 'calc(12px + env(safe-area-inset-bottom, 0px))' }}>
          {children}
        </div>
        {footer && (
          <div style={{ flexShrink: 0, display: 'flex', gap: 10, padding: '12px 16px calc(12px + env(safe-area-inset-bottom, 0px))', borderTop: '1px solid var(--adm-border)', background: 'var(--adm-bg-card)' }}>
            {footer}
          </div>
        )}
      </div>
    </div>,
    document.body,
  );
};
