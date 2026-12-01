// "Personalizar início": escolhe o bloco principal e liga/desliga/ordena os blocos de apoio (por tipo de Início).
import React, { useState } from 'react';
import { ArrowDown, ArrowUp, Check, RotateCcw, X } from 'lucide-react';
import { HOME_KIND_LABELS, HOME_WIDGET_LABELS, type HomeKind, type HomeLayout, type HomeMainBlock, type HomeWidgetId } from './homeLayouts';

const MAIN_LABELS: Record<HomeMainBlock, string> = { tasks: 'Minhas tarefas', parties: 'Festas', finance: 'Financeiro', projects: 'Projetos' };

export const HomeCustomizeModal: React.FC<{
  kind: HomeKind; layout: HomeLayout; available: HomeWidgetId[]; mainOptions: HomeMainBlock[];
  onSave: (l: HomeLayout) => void; onReset: () => void; onClose: () => void;
}> = ({ kind, layout, available, mainOptions, onSave, onReset, onClose }) => {
  const [main, setMain] = useState<HomeMainBlock>(layout.main);
  const [widgets, setWidgets] = useState<HomeWidgetId[]>(layout.widgets);
  const list: HomeWidgetId[] = [...widgets, ...available.filter(w => !widgets.includes(w))].filter(w => w !== main);

  const toggle = (w: HomeWidgetId) => setWidgets(ws => (ws.includes(w) ? ws.filter(x => x !== w) : [...ws, w]));
  const move = (w: HomeWidgetId, dir: -1 | 1) => setWidgets(ws => {
    const i = ws.indexOf(w); const j = i + dir;
    if (i < 0 || j < 0 || j >= ws.length) return ws;
    const n = [...ws]; [n[i], n[j]] = [n[j], n[i]]; return n;
  });
  const btn: React.CSSProperties = { width: 26, height: 26, display: 'inline-flex', alignItems: 'center', justifyContent: 'center', borderRadius: 7, border: '1px solid var(--adm-border)', background: 'var(--adm-bg-card)', color: 'var(--adm-text-title)', cursor: 'pointer' };

  return (
    <div onClick={onClose} style={{ position: 'fixed', inset: 0, zIndex: 10000, background: 'rgba(15,23,42,0.45)', display: 'grid', placeItems: 'center' }}>
      <div onClick={e => e.stopPropagation()} style={{ width: 440, maxWidth: '94vw', maxHeight: '88vh', overflowY: 'auto', background: 'var(--adm-bg-card)', border: '1px solid var(--adm-border)', borderRadius: 18, padding: 20, display: 'flex', flexDirection: 'column', gap: 14 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <div style={{ flex: 1 }}>
            <div style={{ fontSize: '1rem', fontWeight: 800, color: 'var(--adm-text-title)' }}>Personalizar início</div>
            <div style={{ fontSize: '0.74rem', color: 'var(--adm-text-muted)' }}>Vale para o Início {HOME_KIND_LABELS[kind]} (menu {HOME_KIND_LABELS[kind]}).</div>
          </div>
          <button type="button" aria-label="Fechar" onClick={onClose} style={btn}><X size={14} /></button>
        </div>

        <div>
          <div style={{ fontSize: '0.68rem', fontWeight: 800, textTransform: 'uppercase', letterSpacing: '0.05em', color: 'var(--adm-text-muted)', marginBottom: 6 }}>Bloco principal (ao lado da agenda)</div>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
            {mainOptions.map(m => (
              <button key={m} type="button" onClick={() => setMain(m)} style={{ padding: '6px 12px', borderRadius: 10, cursor: 'pointer', fontSize: '0.78rem', fontWeight: 700, border: `1px solid ${main === m ? 'var(--adm-accent)' : 'var(--adm-border)'}`, background: main === m ? 'var(--adm-accent-bg)' : 'transparent', color: main === m ? 'var(--adm-accent)' : 'var(--adm-text-body)' }}>{MAIN_LABELS[m]}</button>
            ))}
          </div>
        </div>

        <div>
          <div style={{ fontSize: '0.68rem', fontWeight: 800, textTransform: 'uppercase', letterSpacing: '0.05em', color: 'var(--adm-text-muted)', marginBottom: 6 }}>Blocos abaixo</div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
            {list.map(w => {
              const on = widgets.includes(w);
              const idx = widgets.indexOf(w);
              return (
                <div key={w} style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '8px 10px', borderRadius: 10, border: `1px solid ${on ? 'var(--adm-accent)' : 'var(--adm-border)'}`, background: on ? 'var(--adm-accent-bg)' : 'var(--adm-bg-input)' }}>
                  <button type="button" onClick={() => toggle(w)} aria-label={on ? 'Esconder' : 'Mostrar'} style={{ ...btn, background: on ? 'var(--adm-accent)' : 'var(--adm-bg-card)', color: '#fff', borderColor: on ? 'var(--adm-accent)' : 'var(--adm-border)' }}>{on && <Check size={13} />}</button>
                  <span style={{ flex: 1, fontSize: '0.84rem', fontWeight: 600, color: on ? 'var(--adm-text-title)' : 'var(--adm-text-muted)' }}>{HOME_WIDGET_LABELS[w]}</span>
                  {on && <>
                    <button type="button" aria-label="Subir" disabled={idx === 0} onClick={() => move(w, -1)} style={{ ...btn, opacity: idx === 0 ? 0.35 : 1 }}><ArrowUp size={13} /></button>
                    <button type="button" aria-label="Descer" disabled={idx === widgets.length - 1} onClick={() => move(w, 1)} style={{ ...btn, opacity: idx === widgets.length - 1 ? 0.35 : 1 }}><ArrowDown size={13} /></button>
                  </>}
                </div>
              );
            })}
          </div>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <button type="button" onClick={() => { onReset(); onClose(); }} style={{ display: 'inline-flex', alignItems: 'center', gap: 6, padding: '8px 12px', borderRadius: 10, border: '1px solid var(--adm-border)', background: 'transparent', color: 'var(--adm-text-body)', fontSize: '0.78rem', fontWeight: 700, cursor: 'pointer' }}>
            <RotateCcw size={13} /> Restaurar padrão
          </button>
          <button type="button" onClick={() => { onSave({ main, widgets: widgets.filter(w => w !== main) }); onClose(); }} style={{ marginLeft: 'auto', display: 'inline-flex', alignItems: 'center', gap: 6, padding: '8px 16px', borderRadius: 10, border: 'none', background: 'var(--adm-accent)', color: '#fff', fontSize: '0.8rem', fontWeight: 700, cursor: 'pointer' }}>
            <Check size={13} /> Salvar
          </button>
        </div>
      </div>
    </div>
  );
};
