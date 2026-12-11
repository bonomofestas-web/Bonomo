import React, { useEffect, useRef } from 'react';

/** Cards por etapa carregados de inicio e a cada rolagem (como a caixa de entrada do WhatsApp). */
export const KANBAN_COLUMN_INITIAL = 20;
export const KANBAN_COLUMN_STEP = 20;

/** Rodape da coluna: ao aparecer na rolagem libera mais cards; tambem funciona como botao. */
export const KanbanColumnMore: React.FC<{ remaining: number; onMore: () => void }> = ({ remaining, onMore }) => {
  const ref = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el || typeof IntersectionObserver === 'undefined') return;
    const io = new IntersectionObserver(entries => { if (entries.some(e => e.isIntersecting)) onMore(); }, { rootMargin: '200px' });
    io.observe(el);
    return () => io.disconnect();
  }, [onMore, remaining]);
  return (
    <button
      ref={ref}
      type="button"
      onClick={onMore}
      style={{ flexShrink: 0, width: '100%', padding: '8px 6px', background: 'transparent', border: '1px dashed var(--adm-border)', borderRadius: '8px', color: 'var(--adm-text-muted)', fontSize: '0.68rem', fontWeight: 700, cursor: 'pointer' }}
    >
      Carregar mais ({remaining})
    </button>
  );
};
