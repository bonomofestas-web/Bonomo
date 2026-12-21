// Personalização do dashboard: no modo Personalizar, clicar em um elemento abre um quadro pequeno com o que dá para mudar nele.
import React, { createContext, useContext, useEffect, useRef, useState } from 'react';
import { Check } from 'lucide-react';

export interface DashEditState { editing: boolean; hidden: string[]; setHidden: (next: string[]) => void }
const Ctx = createContext<DashEditState>({ editing: false, hidden: [], setHidden: () => undefined });
export const DashEditProvider = Ctx.Provider;
export const useDashEdit = () => useContext(Ctx);

/** Quadro flutuante ao lado do elemento clicado. Fecha ao clicar fora ou com Esc. */
export const ConfigPopover: React.FC<{ rect: DOMRect; title: string; onClose: () => void; children: React.ReactNode }> = ({ rect, title, onClose, children }) => {
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const down = (e: MouseEvent) => { if (box.current && !box.current.contains(e.target as Node)) onClose(); };
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    document.addEventListener('mousedown', down); document.addEventListener('keydown', key);
    return () => { document.removeEventListener('mousedown', down); document.removeEventListener('keydown', key); };
  }, [onClose]);
  const width = 280;
  const left = Math.max(8, Math.min(window.innerWidth - width - 8, rect.left + rect.width / 2 - width / 2));
  const below = rect.bottom + 8;
  const top = below + 360 > window.innerHeight ? Math.max(8, rect.top - 8 - 340) : below;
  return (
    <div ref={box} role="dialog" aria-label={title} style={{ position: 'fixed', left, top, width, maxHeight: 360, overflowY: 'auto', zIndex: 400, background: 'var(--adm-bg-card)', border: '1px solid var(--adm-border)', borderRadius: 12, boxShadow: '0 12px 32px rgba(0,0,0,0.22)', padding: 12, display: 'flex', flexDirection: 'column', gap: 8 }}>
      <strong style={{ fontSize: '0.8rem', color: 'var(--adm-text-title)' }}>{title}</strong>
      {children}
    </div>
  );
};

/** Linha marcável do quadro (mostrar ou esconder um item). */
export const PickRow: React.FC<{ on: boolean; label: string; onToggle: () => void }> = ({ on, label, onToggle }) => (
  <button type="button" role="checkbox" aria-checked={on} onClick={onToggle} style={{ display: 'flex', alignItems: 'center', gap: 8, border: 0, background: 'transparent', padding: '4px 2px', cursor: 'pointer', fontFamily: 'inherit', fontSize: '0.78rem', fontWeight: 600, color: 'var(--adm-text-title)', textAlign: 'left' }}>
    <span style={{ width: 16, height: 16, borderRadius: 4, border: `1px solid ${on ? 'var(--adm-accent)' : 'var(--adm-border)'}`, background: on ? 'var(--adm-accent)' : 'transparent', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>{on && <Check size={12} color="#fff" />}</span>
    {label}
  </button>
);

/** Elemento que no modo Personalizar vira clicável. `options` = itens que a pessoa pode mostrar ou esconder (chave estável + nome). */
export const Cfg: React.FC<{ id: string; label: string; options?: { key: string; label: string }[]; children: React.ReactNode; extra?: (close: () => void) => React.ReactNode }> = ({ id, label, options, children, extra }) => {
  const { editing, hidden, setHidden } = useDashEdit();
  const [rect, setRect] = useState<DOMRect | null>(null);
  const off = hidden.includes(id);
  if (!editing) return off ? null : <>{children}</>;
  const toggle = (key: string) => setHidden(hidden.includes(key) ? hidden.filter(k => k !== key) : [...hidden, key]);
  return (
    <div style={{ position: 'relative', borderRadius: 12, outline: `2px dashed ${rect ? 'var(--adm-accent)' : 'var(--adm-border)'}`, outlineOffset: 3 }}>
      <div inert style={{ opacity: off ? 0.35 : 1 }}>{children}</div>
      <button type="button" aria-label={`Configurar: ${label}`} title={`Configurar: ${label}`} onClick={e => setRect(e.currentTarget.getBoundingClientRect())}
        style={{ position: 'absolute', inset: 0, border: 0, background: 'transparent', cursor: 'pointer', borderRadius: 12 }} />
      {rect && (
        <ConfigPopover rect={rect} title={label} onClose={() => setRect(null)}>
          <PickRow on={!off} label="Mostrar este bloco" onToggle={() => toggle(id)} />
          {options && options.length > 0 && <div style={{ borderTop: '1px solid var(--adm-border)', paddingTop: 6, display: 'flex', flexDirection: 'column', gap: 2 }}>
            <span style={{ fontSize: '0.68rem', fontWeight: 800, color: 'var(--adm-text-muted)', textTransform: 'uppercase' }}>Informações</span>
            {options.map(o => <PickRow key={o.key} on={!hidden.includes(o.key)} label={o.label} onToggle={() => toggle(o.key)} />)}
          </div>}
          {extra?.(() => setRect(null))}
        </ConfigPopover>
      )}
    </div>
  );
};
