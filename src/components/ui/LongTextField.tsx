import React, { useState } from 'react';
import { createPortal } from 'react-dom';
import { X } from 'lucide-react';
import { Linkify } from './Linkify';

const link: React.CSSProperties = { alignSelf: 'flex-start', background: 'none', border: 'none', padding: 0, cursor: 'pointer', color: 'var(--brand, #0284C7)', fontSize: '0.74rem', fontWeight: 800 };
const button: React.CSSProperties = { padding: '8px 14px', borderRadius: 8, border: '1px solid var(--adm-border)', background: 'transparent', color: 'var(--adm-text-title)', fontSize: '0.78rem', fontWeight: 800, cursor: 'pointer' };

/** Campo "Texto longo": mostra o começo do texto; "Ver tudo" abre uma janela só dele, onde se lê e se edita. Links ficam clicáveis. */
export const LongTextField: React.FC<{ value: unknown; onCommit?: (v: string) => void; disabled?: boolean; label: string; placeholder?: string }> = ({ value, onCommit, disabled, label, placeholder }) => {
  const current = value === null || value === undefined ? '' : String(value);
  // null = janela fechada; draft null dentro dela = lendo
  const [open, setOpen] = useState<{ draft: string | null } | null>(null);
  const canEdit = !disabled && Boolean(onCommit);
  const save = () => { const next = (open?.draft ?? current).trim(); if (next !== current) onCommit?.(next); setOpen(null); };
  return (
    <span style={{ display: 'flex', flexDirection: 'column', gap: 4, width: '100%', minWidth: 0, textAlign: 'left' }}>
      {current ? (
        <>
          <span style={{ display: '-webkit-box', WebkitLineClamp: 4, WebkitBoxOrient: 'vertical', overflow: 'hidden', whiteSpace: 'pre-wrap', overflowWrap: 'anywhere', fontSize: '0.78rem', lineHeight: 1.45, color: 'var(--adm-text-title)', border: '1px solid var(--adm-border)', borderRadius: 7, padding: '6px 8px' }}>
            <Linkify text={current} />
          </span>
          <button type="button" style={link} onClick={() => setOpen({ draft: null })}>Ver tudo</button>
        </>
      ) : canEdit ? (
        <button type="button" onClick={() => setOpen({ draft: '' })} style={{ minHeight: 56, textAlign: 'left', verticalAlign: 'top', border: '1px solid var(--adm-border)', borderRadius: 7, background: 'var(--adm-bg-input)', padding: '6px 8px', cursor: 'text', color: 'var(--adm-text-muted)', fontSize: '0.78rem' }}>
          {placeholder || 'Escrever texto'}
        </button>
      ) : <span style={{ fontSize: '0.78rem', color: 'var(--adm-text-muted)' }}>Sem texto</span>}
      {open && createPortal(
        <div onClick={e => { e.stopPropagation(); if (open.draft === null) setOpen(null); }} style={{ position: 'fixed', inset: 0, zIndex: 10000, background: 'rgba(2,6,23,0.55)', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 16 }}>
          <div role="dialog" aria-label={label} onClick={e => e.stopPropagation()} style={{ width: '100%', maxWidth: 680, maxHeight: '86vh', display: 'flex', flexDirection: 'column', gap: 12, background: 'var(--adm-bg-card, #fff)', border: '1px solid var(--adm-border)', borderRadius: 14, padding: 18 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10 }}>
              <strong style={{ fontSize: '0.92rem', color: 'var(--adm-text-title)', overflowWrap: 'anywhere' }}>{label}</strong>
              <button type="button" onClick={() => setOpen(null)} aria-label="Fechar" style={{ display: 'inline-flex', background: 'none', border: 'none', cursor: 'pointer', color: 'var(--adm-text-muted)' }}><X size={18} /></button>
            </div>
            {open.draft === null ? (
              <div style={{ overflowY: 'auto', whiteSpace: 'pre-wrap', overflowWrap: 'anywhere', fontSize: '0.86rem', lineHeight: 1.6, color: 'var(--adm-text-title)' }}><Linkify text={current} /></div>
            ) : (
              <textarea autoFocus rows={14} aria-label={label} value={open.draft} onChange={e => setOpen({ draft: e.target.value })} style={{ width: '100%', boxSizing: 'border-box', resize: 'vertical', background: 'var(--adm-bg-input)', border: '1px solid var(--adm-border)', borderRadius: 10, padding: 12, color: 'var(--adm-text-title)', fontSize: '0.86rem', lineHeight: 1.55, fontFamily: 'inherit' }} />
            )}
            {canEdit && (
              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
                {open.draft === null ? (
                  <button type="button" style={button} onClick={() => setOpen({ draft: current })}>Editar</button>
                ) : (
                  <>
                    <button type="button" style={button} onClick={() => setOpen(current ? { draft: null } : null)}>Cancelar</button>
                    <button type="button" style={{ ...button, border: 'none', background: 'var(--adm-accent)', color: 'var(--brand-on, #fff)' }} onClick={save}>Salvar</button>
                  </>
                )}
              </div>
            )}
          </div>
        </div>, document.body)}
    </span>
  );
};
