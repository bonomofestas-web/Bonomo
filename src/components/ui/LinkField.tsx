import React, { useState } from 'react';
import { ExternalLink } from 'lucide-react';

const href = (v: string) => (/^https?:\/\//i.test(v) ? v : `https://${v}`);

/** Campo de link: edita o endereço e, preenchido, mostra o botão para abrir em outra aba. Grava ao sair do campo. */
export const LinkField: React.FC<{ value: unknown; onCommit: (v: string) => void; disabled?: boolean; style?: React.CSSProperties; placeholder?: string; 'aria-label'?: string }> = ({ value, onCommit, disabled, style, placeholder, ...rest }) => {
  const current = value === null || value === undefined ? '' : String(value);
  const [draft, setDraft] = useState<string | null>(null);
  return (
    <span style={{ display: 'flex', alignItems: 'center', gap: 6, minWidth: 0, width: '100%' }}>
      <input {...rest} style={{ ...style, flex: 1, minWidth: 0 }} disabled={disabled} inputMode="url" placeholder={placeholder || 'https://...'}
        value={draft ?? current}
        onFocus={() => setDraft(current)}
        onChange={e => setDraft(e.target.value)}
        onBlur={() => { const next = (draft ?? current).trim(); setDraft(null); if (next !== current) onCommit(next); }}
        onKeyDown={e => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur(); }} />
      {current && (
        <a href={href(current)} target="_blank" rel="noopener noreferrer" title="Abrir link" aria-label="Abrir link"
          style={{ display: 'inline-flex', alignItems: 'center', gap: 4, flex: 'none', color: 'var(--adm-accent)', fontSize: '0.72rem', fontWeight: 800, textDecoration: 'none', border: '1px solid var(--adm-border)', borderRadius: 6, padding: '4px 8px' }}>
          <ExternalLink size={13} />
          Abrir
        </a>
      )}
    </span>
  );
};
