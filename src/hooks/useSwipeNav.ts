import { useEffect, useRef } from 'react';
import type { RefObject } from 'react';

interface SwipeNavOptions {
  enabled: boolean;
  /** Dedo da direita para a esquerda (avanca). */
  onSwipeLeft?: () => void;
  /** Dedo da esquerda para a direita (volta). */
  onSwipeRight?: () => void;
  /** Distancia horizontal minima em px. */
  minDistance?: number;
}

const isHorizontallyScrollable = (el: HTMLElement | null, root: HTMLElement): boolean => {
  let node: HTMLElement | null = el;
  while (node && node !== root) {
    if (node.scrollWidth > node.clientWidth + 2) {
      const ox = getComputedStyle(node).overflowX;
      if (ox === 'auto' || ox === 'scroll') return true;
    }
    node = node.parentElement;
  }
  return false;
};

/**
 * Gesto de arrastar horizontal para navegar entre niveis (celular).
 * Ignora gestos que comecam em campos de texto, areas com rolagem horizontal ou com selecao de texto ativa,
 * e gestos mais verticais que horizontais (rolagem normal).
 */
export const useSwipeNav = (ref: RefObject<HTMLElement | null>, { enabled, onSwipeLeft, onSwipeRight, minDistance = 64 }: SwipeNavOptions) => {
  const handlers = useRef({ onSwipeLeft, onSwipeRight });
  handlers.current = { onSwipeLeft, onSwipeRight };

  useEffect(() => {
    const root = ref.current;
    if (!enabled || !root) return;
    let startX = 0;
    let startY = 0;
    let startT = 0;
    let tracking = false;

    const onStart = (e: TouchEvent) => {
      if (e.touches.length !== 1) { tracking = false; return; }
      const target = e.target as HTMLElement | null;
      if (target?.closest('input, textarea, select, [contenteditable="true"], [data-no-swipe]')) { tracking = false; return; }
      if (isHorizontallyScrollable(target, root)) { tracking = false; return; }
      const t = e.touches[0];
      startX = t.clientX;
      startY = t.clientY;
      startT = Date.now();
      tracking = true;
    };
    const onEnd = (e: TouchEvent) => {
      if (!tracking) return;
      tracking = false;
      const sel = window.getSelection();
      if (sel && !sel.isCollapsed) return;
      const t = e.changedTouches[0];
      const dx = t.clientX - startX;
      const dy = t.clientY - startY;
      const dt = Math.max(1, Date.now() - startT);
      const fast = Math.abs(dx) / dt > 0.5;
      if (Math.abs(dx) < (fast ? minDistance * 0.7 : minDistance)) return;
      if (Math.abs(dx) < Math.abs(dy) * 1.6) return;
      if (dx < 0) handlers.current.onSwipeLeft?.();
      else handlers.current.onSwipeRight?.();
    };
    const onCancel = () => { tracking = false; };

    root.addEventListener('touchstart', onStart, { passive: true });
    root.addEventListener('touchend', onEnd, { passive: true });
    root.addEventListener('touchcancel', onCancel, { passive: true });
    return () => {
      root.removeEventListener('touchstart', onStart);
      root.removeEventListener('touchend', onEnd);
      root.removeEventListener('touchcancel', onCancel);
    };
  }, [ref, enabled, minDistance]);
};
