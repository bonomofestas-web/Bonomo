import React, { useState } from 'react';
import { muted, title } from './theme';

export interface Slice { label: string; value: number; color: string; text?: string }

/** Rosca com o número principal no meio. */
export const Donut: React.FC<{ slices: Slice[]; size: number; thickness: number; center: React.ReactNode; caption?: string }> = ({ slices, size, thickness, center, caption }) => {
  const sum = slices.reduce((a, s) => a + s.value, 0);
  let angle = 0;
  const stops = slices.filter(s => s.value > 0).map(s => {
    const from = angle;
    angle += (s.value / sum) * 360;
    return `${s.color} ${from}deg ${Math.max(from, angle - 1.5)}deg, var(--adm-bg-card) ${Math.max(from, angle - 1.5)}deg ${angle}deg`;
  });
  return (
    <div title={slices.map(s => `${s.label}: ${s.text ?? s.value}`).join('\n')} style={{ width: size, height: size, borderRadius: '50%', background: sum ? `conic-gradient(${stops.join(', ')})` : 'var(--adm-bg-input)', display: 'grid', placeItems: 'center', flexShrink: 0 }}>
      <div style={{ width: size - thickness * 2, height: size - thickness * 2, borderRadius: '50%', background: 'var(--adm-bg-card)', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center' }}>
        <strong style={{ ...title, whiteSpace: 'nowrap', lineHeight: 1.1, fontSize: size <= 90 ? '0.8rem' : String(center).length > 5 ? '1.05rem' : '1.5rem', fontWeight: 800 }}>{center}</strong>
        {caption && <span style={{ ...muted, fontSize: '0.66rem' }}>{caption}</span>}
      </div>
    </div>
  );
};

/** Colunas empilhadas (ex.: ações por hora). Passar o mouse mostra os valores; clicar escolhe o período. */
export const Columns: React.FC<{ columns: Array<{ key: string; label: string; parts: Slice[] }>; height: number; onPick?: (key: string) => void }> = ({ columns, height, onPick }) => {
  const [over, setOver] = useState('');
  const max = Math.max(1, ...columns.map(c => c.parts.reduce((a, p) => a + p.value, 0)));
  return (
    <div style={{ display: 'flex', alignItems: 'flex-end', gap: 4 }}>
      {columns.map(c => {
        const sum = c.parts.reduce((a, p) => a + p.value, 0);
        return (
          <button key={c.key} type="button" onClick={() => onPick?.(c.key)} onMouseEnter={() => setOver(c.key)} onMouseLeave={() => setOver('')}
            title={`${c.label}\n${c.parts.filter(p => p.value).map(p => `${p.label}: ${p.text ?? p.value}`).join('\n') || 'nada registrado'}`}
            style={{ flex: 1, minWidth: 0, border: 0, padding: 0, background: over === c.key ? 'var(--adm-bg-input)' : 'transparent', borderRadius: 6, cursor: onPick ? 'pointer' : 'default', fontFamily: 'inherit', display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 3 }}>
            <span style={{ ...muted, fontSize: '0.66rem', fontWeight: 800, visibility: sum ? 'visible' : 'hidden' }}>{sum}</span>
            <span style={{ height, width: '100%', maxWidth: 34, display: 'flex', flexDirection: 'column-reverse', gap: 2 }}>
              {c.parts.filter(p => p.value).map((p, i, all) => (
                <span key={p.label} style={{ height: (p.value / max) * height, background: p.color, borderRadius: i === all.length - 1 ? '4px 4px 0 0' : 0, flexShrink: 1 }} />
              ))}
            </span>
            <span style={{ ...muted, fontSize: '0.66rem' }}>{c.label}</span>
          </button>
        );
      })}
    </div>
  );
};

export const Legend: React.FC<{ items: Array<{ label: string; color: string }> }> = ({ items }) => (
  <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap' }}>
    {items.map(i => <span key={i.label} style={{ ...muted, display: 'inline-flex', alignItems: 'center', gap: 5 }}><span style={{ width: 10, height: 10, borderRadius: 3, background: i.color }} />{i.label}</span>)}
  </div>
);
