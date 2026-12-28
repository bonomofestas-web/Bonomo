import React from 'react';
import { LEGAL_PAGES } from '../public/legalText';

/** Caixa "li e aceito" dos primeiros acessos. Os documentos abrem em outra aba. */
export const LegalConsent: React.FC<{ checked: boolean; onChange: (v: boolean) => void; color?: string }> = ({ checked, onChange, color = '#64748B' }) => (
  <label style={{ display: 'flex', gap: 10, alignItems: 'flex-start', fontSize: '0.78rem', lineHeight: 1.5, color, cursor: 'pointer' }}>
    <input type="checkbox" checked={checked} onChange={e => onChange(e.target.checked)} style={{ marginTop: 3 }} />
    <span>
      Li e aceito os{' '}
      {LEGAL_PAGES.slice(0, 2).map((p, i) => (
        <React.Fragment key={p.id}>{i > 0 && ' e a '}<a href={`/${p.id}`} target="_blank" rel="noreferrer" style={{ color: 'var(--brand, #14A9D7)', fontWeight: 700 }}>{p.title}</a></React.Fragment>
      ))}
      {' '}do F5 System, e as demais políticas disponíveis nesses documentos.
    </span>
  </label>
);
