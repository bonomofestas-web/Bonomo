import React, { useState } from 'react';
import { Pencil } from 'lucide-react';
import { linkHref } from './Linkify';

/** Campo de link: preenchido, é um texto azul que abre em outra aba (o lápis edita). Vazio, é a caixa de digitar. Grava ao sair. */
export const LinkField: React.FC<{ value: unknown; onCommit: (v: string) => void; disabled?: boolean; style?: React.CSSProperties; placeholder?: string; 'aria-label'?: string }> = ({ value, onCommit, disabled, style, placeholder, ...rest }) => {
  const current = value === null || value === undefined ? '' : String(value);
  const [draft, setDraft] = useState<string | null>(null);
  if (current && draft === null) {
    return (
      <span style={{ display: 'flex', alignItems: 'center', gap: 6, minWidth: 0, width: '100%' }}>
        <a href={linkHref(current)} target="_blank" rel="noopener noreferrer" title={current}
          style={{ minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', color: 'var(--brand, #0284C7)', fontSize: '0.78rem', fontWeight: 700, textDecoration: 'underline' }}>
          {current}
        </a>
        {!disabled && (
          <button type="button" onClick={() => setDraft(current)} title="Editar link" aria-label="Editar link"
            style={{ display: 'inline-flex', flex: 'none', background: 'none', border: 'none', padding: 2, cursor: 'pointer', color: 'var(--adm-text-muted)' }}>
            <Pencil size={12} />
          </button>
        )}
      </span>
    );
  }
  return (
    <input {...rest} style={{ ...style, width: '100%', minWidth: 0 }} disabled={disabled} inputMode="url" placeholder={placeholder || 'https://...'} autoFocus={draft !== null && Boolean(current)}
      value={draft ?? current}
      onFocus={() => setDraft(d => d ?? current)}
      onChange={e => setDraft(e.target.value)}
      onBlur={() => { const next = (draft ?? current).trim(); setDraft(null); if (next !== current) onCommit(next); }}
      onKeyDown={e => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur(); }} />
  );
};
