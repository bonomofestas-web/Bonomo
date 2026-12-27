import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useIsMobile } from '../../hooks/useIsMobile';
import { MobileSheet } from './MobileSheet';

interface PopoverPanelProps {
  anchorRef: React.RefObject<HTMLElement | null>;
  open: boolean;
  onClose: () => void;
  /** Largura minima do painel. A lista nunca fica menor que o gatilho e cresce para caber o texto das opcoes. */
  minWidth?: number;
  /** Largura fixa do painel (ex.: calendario). */
  width?: number;
  maxHeight?: number;
  align?: 'left' | 'right';
  /** Titulo da folha inferior no celular. */
  sheetTitle?: React.ReactNode;
  children: React.ReactNode;
}

/**
 * Painel flutuante ancorado a um gatilho. Renderiza em portal no document.body e usa posicao fixa,
 * entao nao e cortado por modais/containers com overflow. Fecha ao clicar fora ou com Esc.
 * Base de Select e DateField (src/components/ui).
 */
export const PopoverPanel: React.FC<PopoverPanelProps> = ({
  anchorRef, open, onClose, minWidth, width, maxHeight = 320, align = 'left', sheetTitle, children,
}) => {
  // Celular: o painel vira folha inferior (bottom sheet) com alvos de toque maiores
  const isMobile = useIsMobile();
  const panelRef = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<{ top: number; left: number; minWidth: number; maxHeight: number } | null>(null);

  const place = useCallback(() => {
    const anchor = anchorRef.current;
    if (!anchor) return;
    const r = anchor.getBoundingClientRect();
    // sem largura fixa, o painel cresce até o texto das opções (gatilho estreito não corta os nomes)
    const floor = Math.min(Math.max(r.width, minWidth ?? 0), window.innerWidth - 16);
    const panelW = width ?? Math.max(floor, panelRef.current?.offsetWidth ?? 0);
    const spaceBelow = window.innerHeight - r.bottom - 12;
    const spaceAbove = r.top - 12;
    const panelH = panelRef.current?.offsetHeight ?? maxHeight;
    const openUp = spaceBelow < Math.min(panelH, maxHeight) && spaceAbove > spaceBelow;
    const avail = Math.max(120, Math.min(maxHeight, openUp ? spaceAbove : spaceBelow));
    let left = align === 'right' ? r.right - panelW : r.left;
    left = Math.max(8, Math.min(left, window.innerWidth - panelW - 8));
    setPos({
      top: openUp ? Math.max(8, r.top - Math.min(panelH, avail) - 6) : r.bottom + 6,
      left,
      minWidth: floor,
      maxHeight: avail,
    });
  }, [anchorRef, width, minWidth, maxHeight, align]);

  useLayoutEffect(() => {
    if (!open || isMobile) return;
    place();
    // Reposiciona apos o painel medir a propria altura
    const raf = requestAnimationFrame(place);
    return () => cancelAnimationFrame(raf);
  }, [open, isMobile, place, children]);

  useEffect(() => {
    if (!open || isMobile) return;
    const onScroll = (e: Event) => {
      // Rolar a lista interna do proprio painel nao reposiciona
      if (panelRef.current && e.target instanceof Node && panelRef.current.contains(e.target)) return;
      place();
    };
    const onDown = (e: MouseEvent) => {
      const t = e.target as Node;
      if (panelRef.current?.contains(t) || anchorRef.current?.contains(t)) return;
      onClose();
    };
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.stopPropagation(); onClose(); } };
    window.addEventListener('resize', place);
    window.addEventListener('scroll', onScroll, true);
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey, true);
    return () => {
      window.removeEventListener('resize', place);
      window.removeEventListener('scroll', onScroll, true);
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey, true);
    };
  }, [open, isMobile, place, onClose, anchorRef]);

  if (!open) return null;
  if (isMobile) {
    return (
      <MobileSheet open={open} onClose={onClose} title={sheetTitle} maxHeight="80dvh">
        <div className="f5-sheet-body">{children}</div>
      </MobileSheet>
    );
  }
  return createPortal(
    <div
      ref={panelRef}
      role="presentation"
      className="f5-pop-in"
      style={{
        position: 'fixed', top: pos?.top ?? -9999, left: pos?.left ?? -9999, width: width ?? 'max-content', minWidth: width ? undefined : pos?.minWidth, maxWidth: 'min(440px, calc(100vw - 16px))', maxHeight: pos?.maxHeight,
        zIndex: 100500, background: 'var(--adm-bg-card, #FFFFFF)', border: '1px solid var(--adm-border, #CBD5E1)',
        borderRadius: '12px', boxShadow: '0 18px 40px -6px rgba(0,0,0,0.35)', overflow: 'hidden',
        display: 'flex', flexDirection: 'column', opacity: pos ? 1 : 0,
      }}
    >
      {children}
    </div>,
    document.body,
  );
};
