// Peças padrão do topo dos funis (comercial e pós-venda) e da barra de seleção: 32px, mesmo raio, fonte e destaque.
import React, { useEffect, useRef, useState } from 'react';
import { ChevronRight, Kanban, List, MessageSquare, X } from 'lucide-react';

export const controlStyle = (active = false): React.CSSProperties => ({
  height: '32px', boxSizing: 'border-box', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: '6px',
  padding: '0 11px', borderRadius: '8px', cursor: 'pointer', whiteSpace: 'nowrap', flexShrink: 0, fontSize: '0.76rem', fontWeight: 700,
  background: active ? 'var(--adm-accent-bg)' : 'var(--adm-bg-input)',
  border: `1px solid ${active ? 'var(--adm-accent)' : 'var(--adm-border)'}`,
  color: active ? 'var(--adm-accent)' : 'var(--adm-text-title)',
});

const group: React.CSSProperties = { height: '32px', boxSizing: 'border-box', display: 'inline-flex', gap: '2px', padding: '2px', borderRadius: '8px', background: 'var(--adm-bg-input)', border: '1px solid var(--adm-border)', flexShrink: 0 };
const segment = (active: boolean): React.CSSProperties => ({
  position: 'relative', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', padding: '0 10px', borderRadius: '6px', cursor: 'pointer', whiteSpace: 'nowrap',
  fontSize: '0.76rem', fontWeight: active ? 700 : 500, border: 'none',
  background: active ? 'var(--adm-bg-card)' : 'transparent', color: active ? 'var(--adm-accent)' : 'var(--adm-text-muted)',
  boxShadow: active ? '0 1px 3px rgba(0,0,0,0.12)' : 'none',
});

export function SegmentedControl<T extends string>({ value, options, onChange }: { value: T; options: [T, string][]; onChange: (v: T) => void }) {
  return (
    <div style={group}>
      {options.map(([id, label]) => (
        <button key={id} type="button" aria-pressed={value === id} onClick={() => onChange(id)} style={segment(value === id)}>{label}</button>
      ))}
    </div>
  );
}

export type FunnelMode = 'kanban' | 'chat' | 'list';

/** Modos de exibição só com ícone (nome na dica). */
export const ModeSwitch: React.FC<{ value: FunnelMode; unread?: number; onChange: (m: FunnelMode) => void }> = ({ value, unread = 0, onChange }) => (
  <div style={group}>
    {([['kanban', 'Kanban', Kanban], ['chat', 'Conversas', MessageSquare], ['list', 'Lista', List]] as const).map(([id, label, Icon]) => {
      const title = id === 'chat' && unread > 0 ? `${label} (${unread} não lidas)` : label;
      return (
        <button key={id} type="button" title={title} aria-label={title} aria-pressed={value === id} onClick={() => onChange(id)} style={segment(value === id)}>
          <Icon size={15} />
          {id === 'chat' && unread > 0 && (
            <span style={{ position: 'absolute', top: '-5px', right: '-4px', minWidth: '14px', padding: '0 4px', borderRadius: '10px', background: '#10B981', color: '#FFFFFF', fontSize: '0.56rem', fontWeight: 800, lineHeight: '14px' }}>{unread}</span>
          )}
        </button>
      );
    })}
  </div>
);

export interface BulkAction { id: string; label: string; icon: React.ReactNode; onClick: () => void; danger?: boolean; hidden?: boolean }

/** Barra de seleção em uma linha, centralizada na área do funil. Em área estreita os botões viram só ícone. */
export const BulkActionBar: React.FC<{
  selected: number; total: number; onToggleAll: () => void; onClose: () => void; actions: BulkAction[];
  extra?: (compact: boolean) => React.ReactNode;
}> = ({ selected, total, onToggleAll, onClose, actions, extra }) => {
  const anchor = useRef<HTMLDivElement>(null);
  const [area, setArea] = useState({ left: 0, width: 0 });

  useEffect(() => {
    const el = anchor.current;
    if (!el) return;
    const measure = () => { const r = el.getBoundingClientRect(); setArea({ left: r.left, width: r.width }); };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    window.addEventListener('resize', measure);
    return () => { observer.disconnect(); window.removeEventListener('resize', measure); };
  }, []);

  const compact = area.width > 0 && area.width < 940;
  const button = (danger?: boolean): React.CSSProperties => ({ ...controlStyle(), background: 'var(--adm-bg-card)', color: danger ? '#EF4444' : 'var(--adm-text-title)', opacity: selected ? 1 : 0.45, cursor: selected ? 'pointer' : 'not-allowed' });
  const divider = <span style={{ width: '1px', height: '20px', background: 'var(--adm-border)', flexShrink: 0 }} />;

  return (
    <div ref={anchor} style={{ width: '100%', height: 0, flexShrink: 0 }}>
      <div style={{ position: 'fixed', bottom: '20px', left: area.left + 16, width: Math.max(0, area.width - 32), display: 'flex', justifyContent: 'center', zIndex: 1000, pointerEvents: 'none' }}>
        <div style={{ pointerEvents: 'auto', display: 'flex', alignItems: 'center', gap: '8px', maxWidth: '100%', overflowX: 'auto', whiteSpace: 'nowrap', padding: '8px 10px 8px 14px', borderRadius: '12px', background: 'var(--adm-bg-card)', border: '1px solid var(--adm-border)', boxShadow: '0 12px 32px rgba(0,0,0,0.22)' }}>
          <span style={{ fontSize: '0.78rem', fontWeight: 700, color: 'var(--adm-text-title)', flexShrink: 0 }}>
            <span style={{ color: 'var(--adm-accent)' }}>{selected}</span> de {total}
          </span>
          <button type="button" onClick={onToggleAll} style={{ background: 'none', border: 'none', padding: 0, cursor: 'pointer', fontSize: '0.74rem', fontWeight: 700, color: 'var(--adm-accent)', flexShrink: 0 }}>
            {selected === total && total > 0 ? 'Limpar' : 'Selecionar todos'}
          </button>
          {divider}
          {actions.filter(a => !a.hidden).map(a => (
            <button key={a.id} type="button" disabled={!selected} title={a.label} aria-label={a.label} onClick={a.onClick} style={button(a.danger)}>
              {a.icon}
              {!compact && a.label}
            </button>
          ))}
          {extra?.(compact)}
          {divider}
          <button type="button" title="Sair da seleção" aria-label="Sair da seleção" onClick={onClose} style={{ ...controlStyle(), width: '32px', padding: 0, background: 'transparent', border: 'none' }}>
            <X size={16} />
          </button>
        </div>
      </div>
    </div>
  );
};

/** Setinha na linha do funil principal: mostra ou esconde os subfunis dele. */
export const SubFunnelToggle: React.FC<{ count: number; open: boolean; onToggle: () => void }> = ({ count, open, onToggle }) => (
  <button
    type="button"
    aria-expanded={open}
    title={open ? 'Esconder subfunis' : `Mostrar ${count === 1 ? 'o subfunil' : `os ${count} subfunis`}`}
    onClick={(e) => { e.stopPropagation(); onToggle(); }}
    style={{ display: 'inline-flex', alignItems: 'center', gap: 2, height: 20, padding: '0 6px 0 3px', borderRadius: 6, cursor: 'pointer', flexShrink: 0, background: 'var(--adm-bg-input)', border: '1px solid var(--adm-border)', color: 'var(--adm-text-title)', fontSize: '0.64rem', fontWeight: 800 }}
  >
    <ChevronRight size={13} style={{ transform: open ? 'rotate(90deg)' : 'none', transition: 'transform 0.15s ease' }} />
    {count}
  </button>
);
