import React, { useEffect, useRef, useState } from 'react';

const bar = (width: string, height = 10) => <span className="f5-skeleton" style={{ display: 'block', width, height, borderRadius: 6 }} />;

/** Cartão cinza pulsando no formato do card do funil. */
export const SkeletonCards: React.FC<{ count?: number }> = ({ count = 3 }) => (
  <>
    {Array.from({ length: count }, (_, i) => (
      <div key={i} aria-hidden style={{ flexShrink: 0, border: '1px solid var(--adm-border)', borderRadius: 12, padding: '12px 14px', display: 'flex', flexDirection: 'column', gap: 9, background: 'var(--adm-bg-card)' }}>
        {bar('62%', 12)}
        {bar('40%')}
        {bar('85%')}
      </div>
    ))}
  </>
);

/** Linhas cinza pulsando no formato da lista de conversas. */
export const SkeletonRows: React.FC<{ count?: number }> = ({ count = 8 }) => (
  <div role="status" aria-label="Carregando">
    {Array.from({ length: count }, (_, i) => (
      <div key={i} aria-hidden style={{ display: 'flex', gap: 10, alignItems: 'center', padding: '12px 14px', borderBottom: '1px solid var(--adm-border)' }}>
        <span className="f5-skeleton" style={{ width: 40, height: 40, borderRadius: '50%', flexShrink: 0 }} />
        <span style={{ flex: 1, display: 'flex', flexDirection: 'column', gap: 8 }}>
          {bar('55%', 11)}
          {bar('80%')}
        </span>
      </div>
    ))}
  </div>
);

/** Só monta o conteúdo quando o lugar aparece na tela; até lá fica o cinza. */
export const WhenVisible: React.FC<{ fallback: React.ReactNode; children: () => React.ReactNode; initial?: boolean }> = ({ fallback, children, initial }) => {
  const ref = useRef<HTMLDivElement>(null);
  const [visible, setVisible] = useState(() => Boolean(initial) || typeof IntersectionObserver === 'undefined');
  useEffect(() => {
    const el = ref.current;
    if (visible || !el) return;
    const io = new IntersectionObserver(entries => { if (entries.some(e => e.isIntersecting)) setVisible(true); });
    io.observe(el);
    return () => io.disconnect();
  }, [visible]);
  if (visible) return <>{children()}</>;
  return <div ref={ref} style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>{fallback}</div>;
};
