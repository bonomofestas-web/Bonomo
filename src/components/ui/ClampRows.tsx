import React, { useLayoutEffect, useRef, useState } from 'react';
import { ChevronDown, ChevronUp } from 'lucide-react';

/** Etiquetas em no maximo `rows` linhas; passando disso aparece uma seta que abre o restante so naquele card. */
export const ClampRows: React.FC<{ children: React.ReactNode; rows?: number; rowHeight?: number; gap?: number }> = ({ children, rows = 2, rowHeight = 18, gap = 4 }) => {
  const ref = useRef<HTMLDivElement>(null);
  const [overflow, setOverflow] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const limit = rows * rowHeight + (rows - 1) * gap;

  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    // Mede pelos filhos: o menu absoluto de um deles nao pode contar como linha
    const measure = () => {
      const items = Array.from(el.children) as HTMLElement[];
      if (!items.length) { setOverflow(false); return; }
      const top = Math.min(...items.map(i => i.offsetTop));
      const bottom = Math.max(...items.map(i => i.offsetTop + i.offsetHeight));
      setOverflow(bottom - top > limit + 2);
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  });

  const clipped = overflow && !expanded;
  return (
    <div style={{ display: 'flex', alignItems: 'flex-end', gap, minWidth: 0 }}>
      <div ref={ref} style={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap, flex: 1, minWidth: 0, ...(clipped ? { maxHeight: limit, overflow: 'hidden' } : null) }}>
        {children}
      </div>
      {overflow && (
        <button
          type="button"
          onClick={e => { e.stopPropagation(); setExpanded(v => !v); }}
          onMouseDown={e => e.stopPropagation()}
          title={expanded ? 'Recolher etiquetas' : 'Ver todas as etiquetas'}
          aria-label={expanded ? 'Recolher etiquetas' : 'Ver todas as etiquetas'}
          aria-expanded={expanded}
          style={{ width: 18, height: 18, flexShrink: 0, display: 'inline-flex', alignItems: 'center', justifyContent: 'center', padding: 0, borderRadius: '50%', cursor: 'pointer', border: '1px solid var(--adm-border)', background: 'var(--adm-bg-input)', color: 'var(--adm-text-muted)' }}
        >
          {expanded ? <ChevronUp size={11} /> : <ChevronDown size={11} />}
        </button>
      )}
    </div>
  );
};
