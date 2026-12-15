// Menu de seleção do Início: escolhe o que aparece só nesta tela (não mexe no menu lateral).
import React, { useEffect, useRef, useState } from 'react';
import { Check, SlidersHorizontal } from 'lucide-react';
import { HOME_WIDGET_LABELS, type HomeLayout, type HomeWidgetId } from './homeLayouts';

interface Props { layout: HomeLayout; available: HomeWidgetId[]; onSave: (next: HomeLayout) => void; onReset: () => void; isCustom: boolean }

export const HomeFilterMenu: React.FC<Props> = ({ layout, available, onSave, onReset, isCustom }) => {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => { if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false); };
    document.addEventListener('mousedown', close);
    return () => document.removeEventListener('mousedown', close);
  }, [open]);
  // Ordem fixa do catálogo, para ligar e desligar não embaralhar a tela
  const order = Object.keys(HOME_WIDGET_LABELS) as HomeWidgetId[];
  const toggle = (w: HomeWidgetId) => {
    const on = layout.widgets.includes(w);
    const set = new Set(on ? layout.widgets.filter(x => x !== w) : [...layout.widgets, w]);
    onSave({ main: layout.main, widgets: order.filter(x => set.has(x)) });
  };
  return (
    <div ref={ref} style={{ position: 'relative' }}>
      <button type="button" onClick={() => setOpen(o => !o)} title="Escolher o que aparece no Início"
        style={{ display: 'inline-flex', alignItems: 'center', gap: 6, padding: '6px 12px', borderRadius: 10, border: open ? '1px solid var(--adm-accent)' : '1px solid var(--adm-border)', background: 'var(--adm-bg-card)', color: 'var(--adm-text-title)', fontSize: '0.76rem', fontWeight: 700, cursor: 'pointer' }}>
        <SlidersHorizontal size={14} /> Exibir no início
      </button>
      {open && (
        <div style={{ position: 'absolute', top: 'calc(100% + 6px)', right: 0, zIndex: 60, minWidth: 250, background: 'var(--adm-bg-card)', border: '1px solid var(--adm-border)', borderRadius: 12, padding: 6, boxShadow: '0 10px 28px rgba(0,0,0,0.16)' }}>
          {order.filter(w => available.includes(w)).map(w => {
            const on = layout.widgets.includes(w);
            return (
              <button key={w} type="button" onClick={() => toggle(w)}
                style={{ display: 'flex', alignItems: 'center', gap: 10, width: '100%', padding: '8px 10px', borderRadius: 8, border: 'none', background: 'transparent', cursor: 'pointer', textAlign: 'left', fontSize: '0.8rem', fontWeight: on ? 800 : 600, color: 'var(--adm-text-title)' }}
                onMouseEnter={e => (e.currentTarget.style.background = 'var(--adm-bg-hover)')} onMouseLeave={e => (e.currentTarget.style.background = 'transparent')}>
                <span style={{ width: 16, height: 16, borderRadius: 4, border: '1.5px solid var(--adm-border)', background: on ? 'var(--adm-accent)' : 'transparent', display: 'grid', placeItems: 'center', color: '#fff' }}>{on && <Check size={11} />}</span>
                {HOME_WIDGET_LABELS[w]}
              </button>
            );
          })}
          {isCustom && (
            <button type="button" onClick={() => { onReset(); setOpen(false); }}
              style={{ width: '100%', marginTop: 4, padding: '8px 10px', borderTop: '1px solid var(--adm-border)', border: 'none', background: 'transparent', cursor: 'pointer', textAlign: 'left', fontSize: '0.74rem', fontWeight: 700, color: 'var(--adm-text-muted)' }}>
              Voltar ao padrão
            </button>
          )}
        </div>
      )}
    </div>
  );
};
