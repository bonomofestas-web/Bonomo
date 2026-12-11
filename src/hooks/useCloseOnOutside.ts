import { useEffect, type RefObject } from 'react';

/** Fecha um painel proprio ao clicar fora ou apertar Esc. Calendarios e listas abertos em portal contam como "dentro". */
export function useCloseOnOutside(ref: RefObject<HTMLElement | null>, open: boolean, onClose: () => void) {
  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      const t = e.target as Element;
      if (ref.current?.contains(t) || t.closest?.('.f5-pop-in, .f5-sheet-body, .f5-sheet-backdrop')) return;
      onClose();
    };
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => { document.removeEventListener('mousedown', onDown); document.removeEventListener('keydown', onKey); };
  }, [ref, open, onClose]);
}
