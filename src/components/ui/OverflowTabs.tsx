import React, { useLayoutEffect, useRef, useState } from 'react';
import { ChevronDown } from 'lucide-react';

/**
 * Barra de abas que cabe na tela: mostra as abas que cabem e, no fim, uma seta que abre um menu com as que ficaram de fora.
 * Cada filho é o botão da aba e precisa de `data-label` (texto no menu). Clicar no menu aciona o mesmo onClick da aba.
 * `disabled` mantém a rolagem antiga (ex.: celular).
 */
export const OverflowTabs: React.FC<{ children: React.ReactNode; style?: React.CSSProperties; className?: string; disabled?: boolean; gap?: number }> = ({ children, style, className, disabled, gap = 4 }) => {
  // abas escondidas pelo negócio (display: none) não entram na conta nem no menu
  const items = (React.Children.toArray(children).filter(React.isValidElement) as React.ReactElement<any>[]).filter(el => el.props?.style?.display !== 'none');
  const wrapRef = useRef<HTMLDivElement | null>(null);
  const measureRef = useRef<HTMLDivElement | null>(null);
  const [fit, setFit] = useState(items.length);
  const [open, setOpen] = useState(false);

  useLayoutEffect(() => {
    if (disabled) return;
    const calc = () => {
      const wrap = wrapRef.current; const meas = measureRef.current;
      if (!wrap || !meas) return;
      const avail = wrap.clientWidth;
      const widths = Array.from(meas.children).map(c => (c as HTMLElement).offsetWidth);
      const total = widths.reduce((a, w) => a + w + gap, 0);
      if (total <= avail) { setFit(widths.length); return; }
      const reserve = 40; // seta
      let used = 0; let n = 0;
      for (const w of widths) { if (used + w + gap + reserve > avail) break; used += w + gap; n += 1; }
      setFit(Math.max(1, n));
    };
    calc();
    const ro = new ResizeObserver(calc);
    if (wrapRef.current) ro.observe(wrapRef.current);
    return () => ro.disconnect();
  }, [disabled, items.length, gap]);

  if (disabled) return <div className={className} style={{ display: 'flex', gap, overflowX: 'auto', scrollbarWidth: 'none', ...style }}>{items}</div>;
  const visible = items.slice(0, fit);
  const hidden = items.slice(fit);
  return (
    <div ref={wrapRef} className={className} style={{ display: 'flex', gap, alignItems: 'center', position: 'relative', minWidth: 0, ...style }}>
      <div ref={measureRef} aria-hidden="true" style={{ position: 'absolute', visibility: 'hidden', pointerEvents: 'none', display: 'flex', gap, height: 0, overflow: 'hidden' }}>{items}</div>
      {visible}
      {hidden.length > 0 && (
        <div style={{ position: 'relative', flex: 'none' }}>
          <button type="button" aria-label="Mais opções" onClick={() => setOpen(o => !o)}
            style={{ height: 28, width: 32, display: 'grid', placeItems: 'center', borderRadius: 8, border: '1px solid var(--adm-border)', background: hidden.some(h => h.props['data-active']) ? 'var(--adm-accent)' : 'transparent', color: hidden.some(h => h.props['data-active']) ? '#fff' : 'var(--adm-text-muted)', cursor: 'pointer' }}>
            <ChevronDown size={14} />
          </button>
          {open && (
            <>
              <div onClick={() => setOpen(false)} style={{ position: 'fixed', inset: 0, zIndex: 50 }} />
              <div role="menu" style={{ position: 'absolute', right: 0, top: 'calc(100% + 4px)', zIndex: 51, minWidth: 180, padding: 4, borderRadius: 10, border: '1px solid var(--adm-border)', background: 'var(--adm-bg-card)', boxShadow: '0 12px 30px rgba(0,0,0,.3)' }}>
                {hidden.map((h, i) => (
                  <button key={i} type="button" role="menuitem"
                    onClick={e => { setOpen(false); h.props.onClick?.(e); }}
                    style={{ display: 'block', width: '100%', textAlign: 'left', padding: '8px 10px', borderRadius: 8, border: 'none', cursor: 'pointer', fontFamily: 'inherit', fontSize: '0.8rem', fontWeight: h.props['data-active'] ? 800 : 600,
                      background: h.props['data-active'] ? 'color-mix(in srgb, var(--adm-accent) 14%, transparent)' : 'transparent', color: 'var(--adm-text-title)' }}>
                    {h.props['data-label'] || `Opção ${fit + i + 1}`}
                  </button>
                ))}
              </div>
            </>
          )}
        </div>
      )}
    </div>
  );
};
