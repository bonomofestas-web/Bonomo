// Janela com tudo o que pode ocupar um quadro do slide
import React from 'react';
import { createPortal } from 'react-dom';
import { X } from 'lucide-react';
import type { TvBlock } from '../../../types/tv';
import { BLOCK_OPTIONS } from './tvTemplates';

export const TvBlockPicker: React.FC<{
  current?: TvBlock;
  onPick: (option: (typeof BLOCK_OPTIONS)[number]) => void;
  onClose: () => void;
}> = ({ current, onPick, onClose }) => createPortal(
  <div onClick={onClose} style={{ position: 'fixed', inset: 0, zIndex: 100000, background: 'rgba(0,0,0,0.55)', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 16 }}>
    <div
      role="dialog"
      aria-label="O que aparece neste quadro"
      onClick={e => e.stopPropagation()}
      style={{ background: 'var(--adm-bg-card)', border: '1px solid var(--adm-border)', borderRadius: 14, padding: 18, width: 'min(760px, 100%)', maxHeight: '85vh', overflowY: 'auto' }}
    >
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12, color: 'var(--adm-text-title)' }}>
        <strong>{current ? 'Trocar o que aparece neste quadro' : 'Adicionar um quadro'}</strong>
        <button onClick={onClose} aria-label="Fechar" style={{ background: 'none', border: 0, color: 'var(--adm-text-muted)', cursor: 'pointer' }}><X size={18} /></button>
      </div>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(210px, 1fr))', gap: 8 }}>
        {BLOCK_OPTIONS.map(o => {
          const active = current?.type === o.type
            && (!o.config.metric || (current.config.metric || 'closings') === o.config.metric)
            && (!o.config.role || (current.config.role || 'closer') === o.config.role);
          return (
            <button
              key={o.key}
              onClick={() => onPick(o)}
              style={{ textAlign: 'left', padding: 12, borderRadius: 10, cursor: 'pointer', background: 'var(--adm-bg-input)', border: `1px solid ${active ? '#0284a8' : 'var(--adm-border)'}`, boxShadow: active ? '0 0 0 1px #0284a8' : undefined, color: 'var(--adm-text-title)' }}
            >
              <div style={{ fontWeight: 700, fontSize: '0.85rem' }}>{o.label}</div>
              <div style={{ fontSize: '0.76rem', color: 'var(--adm-text-muted)', marginTop: 3 }}>{o.hint}</div>
            </button>
          );
        })}
      </div>
    </div>
  </div>,
  document.body,
);
