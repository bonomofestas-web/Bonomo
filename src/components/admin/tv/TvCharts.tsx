import React from 'react';
import { SafeAvatar } from '../SafeAvatar';
import type { TvChart } from '../../../types/tv';

const COLORS = ['var(--tv-accent)', '#8b5cf6', '#f59e0b', '#10b981', '#ef4444', '#ec4899', '#64748b'];
const MEDAL = ['#D4AF37', '#CBD5E1', '#CD7F32'];

export interface ChartRow { name: string; count: number; color?: string; note?: string }

const colorOf = (r: ChartRow, i: number) => r.color || COLORS[i % COLORS.length];
const ellipsis: React.CSSProperties = { overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', minWidth: 0 };

/** Barras, colunas, rosca ou funil, sempre com nome e número escritos junto. */
export const Chart: React.FC<{ rows: ChartRow[]; kind: TvChart }> = ({ rows, kind }) => {
  if (!rows.length) return <div className="tv-small" style={{ textAlign: 'center' }}>Sem dados no período.</div>;
  const max = Math.max(1, ...rows.map(r => r.count));
  const total = rows.reduce((s, r) => s + r.count, 0);

  if (kind === 'donut') {
    let offset = 25;
    return (
      <div style={{ flex: 1, minHeight: 0, display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '4cqw' }}>
        <svg viewBox="0 0 42 42" style={{ height: '100%', maxHeight: '70cqh', width: '40%', flexShrink: 0 }}>
          <circle cx="21" cy="21" r="15.915" fill="none" stroke="var(--tv-track)" strokeWidth="6" />
          {rows.map((r, i) => {
            const part = total ? (r.count / total) * 100 : 0;
            const el = <circle key={r.name} cx="21" cy="21" r="15.915" fill="none" stroke={colorOf(r, i)} strokeWidth="6" strokeDasharray={`${part} ${100 - part}`} strokeDashoffset={offset} />;
            offset -= part;
            return el;
          })}
          <text x="21" y="23" textAnchor="middle" fontSize="7" fontWeight="800" fill="var(--tv-text)">{total}</text>
        </svg>
        <div style={{ display: 'flex', flexDirection: 'column', gap: '1.6cqh', minWidth: 0, flex: 1 }}>
          {rows.map((r, i) => (
            <div key={r.name} className="tv-row tv-small" style={{ color: 'var(--tv-text)' }}>
              <span style={{ width: '0.8em', height: '0.8em', borderRadius: 3, background: colorOf(r, i), flexShrink: 0 }} />
              <span style={{ ...ellipsis, flex: 1 }}>{r.name}</span>
              <strong>{r.count}</strong>
              <span style={{ color: 'var(--tv-muted)', width: '3em', textAlign: 'right' }}>{total ? Math.round((r.count / total) * 100) : 0}%</span>
            </div>
          ))}
        </div>
      </div>
    );
  }

  if (kind === 'columns') {
    return (
      <div style={{ flex: 1, minHeight: 0, display: 'flex', alignItems: 'stretch', gap: '2cqw' }}>
        {rows.map((r, i) => (
          <div key={r.name} style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '1cqh' }}>
            <div style={{ flex: 1, minHeight: 0, width: '100%', display: 'flex', flexDirection: 'column', justifyContent: 'flex-end', alignItems: 'center' }}>
              <strong className="tv-small" style={{ color: 'var(--tv-text)' }}>{r.count}</strong>
              <div style={{ width: '70%', height: `${(r.count / max) * 85}%`, minHeight: r.count ? 4 : 1, background: colorOf(r, i), borderRadius: '6px 6px 0 0' }} />
            </div>
            <span className="tv-small" style={{ ...ellipsis, width: '100%', textAlign: 'center' }}>{r.name}</span>
          </div>
        ))}
      </div>
    );
  }

  if (kind === 'funnel') {
    // formato de funil: a boca e larga e cada etapa estreita; o numero fica dentro e o nome ao lado, sem cortar
    const n = rows.length;
    const width = (i: number) => 100 - (66 * i) / n;
    return (
      <div style={{ flex: 1, minHeight: 0, display: 'flex', flexDirection: 'column', gap: '0.7cqh' }}>
        {rows.map((r, i) => {
          const top = (100 - width(i)) / 2;
          const bottom = (100 - width(i + 1)) / 2;
          const color = colorOf(r, i);
          return (
            <div key={r.name} style={{ flex: 1, minHeight: 0, display: 'flex', alignItems: 'center', gap: '2cqw' }}>
              <div style={{ position: 'relative', flex: '0 0 62%', height: '100%', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                <div style={{
                  position: 'absolute', inset: 0,
                  clipPath: `polygon(${top}% 0, ${100 - top}% 0, ${100 - bottom}% 100%, ${bottom}% 100%)`,
                  background: `linear-gradient(180deg, color-mix(in srgb, ${color} 100%, #fff 18%), ${color} 55%, color-mix(in srgb, ${color} 78%, #000))`,
                }} />
                <strong className="tv-mid" style={{ position: 'relative', color: '#fff', textShadow: '0 1px 3px rgba(0,0,0,0.45)' }}>{r.count}</strong>
              </div>
              <div style={{ flex: 1, minWidth: 0 }}>
                <div className="tv-small" style={{ ...ellipsis, color: 'var(--tv-text)', fontWeight: 700 }}>{r.name}</div>
                {r.note && <div className="tv-note" style={ellipsis}>{r.note}</div>}
              </div>
            </div>
          );
        })}
      </div>
    );
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '2cqh' }}>
      {rows.map(r => (
        <div className="tv-row tv-small" key={r.name} style={{ color: 'var(--tv-text)' }}>
          <span style={{ ...ellipsis, width: '32%' }}>{r.name}</span>
          <div className="tv-track" style={{ flex: 1, height: '3.4cqmin' }}><div className="tv-fill" style={{ width: `${(r.count / max) * 100}%`, background: r.color }} /></div>
          <strong style={{ minWidth: '2.4em', textAlign: 'right' }}>{r.count}</strong>
          {r.note && <span style={{ color: 'var(--tv-muted)' }}>{r.note}</span>}
        </div>
      ))}
    </div>
  );
};

export interface PodiumPlace { name: string; avatar?: string; main: string; lines: string[] }

/** Pódio dos três primeiros (2º, 1º, 3º) e a sequência logo abaixo. */
export const Podium: React.FC<{ places: PodiumPlace[]; footnote?: string }> = ({ places, footnote }) => (
  <div style={{ flex: 1, minHeight: 0, display: 'flex', flexDirection: 'column', gap: '1.4cqh' }}>
    <div style={{ flex: 1, minHeight: 0, display: 'flex', alignItems: 'flex-end', gap: '2cqw' }}>
      {[1, 0, 2].map(i => {
        const p = places[i];
        if (!p) return <div key={i} style={{ flex: 1 }} />;
        return (
          <div key={i} style={{ flex: 1, minWidth: 0, height: '100%', display: 'flex', flexDirection: 'column', justifyContent: 'flex-end', alignItems: 'center', gap: '0.8cqh', textAlign: 'center' }}>
            <div style={{ borderRadius: '50%', boxShadow: `0 0 0 3px ${MEDAL[i]}`, lineHeight: 0 }}>
              <SafeAvatar src={p.avatar} name={p.name} size={48} style={{ width: i === 0 ? 'min(17cqh, 12cqw)' : 'min(13cqh, 9cqw)', height: i === 0 ? 'min(17cqh, 12cqw)' : 'min(13cqh, 9cqw)', fontSize: 'min(6cqh, 4cqw)' }} />
            </div>
            <div className="tv-small" style={{ ...ellipsis, width: '100%', color: 'var(--tv-text)', fontWeight: 700 }}>{p.name}</div>
            {p.lines.map(l => <div key={l} className="tv-note" style={{ ...ellipsis, width: '100%' }}>{l}</div>)}
            <div style={{ width: '100%', height: ['38%', '28%', '20%'][i], flexShrink: 0, borderTop: `3px solid ${MEDAL[i]}`, borderRadius: '8px 8px 0 0', background: `color-mix(in srgb, ${MEDAL[i]} 22%, transparent)`, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center' }}>
              <div className="tv-mid" style={{ color: MEDAL[i] }}>{i + 1}º</div>
              <div className="tv-small" style={{ color: 'var(--tv-text)', fontWeight: 800, whiteSpace: 'nowrap' }}>{p.main}</div>
            </div>
          </div>
        );
      })}
    </div>
    {places.slice(3, 5).map((p, i) => (
      <div key={`${p.name}-${i}`} className="tv-row tv-small" style={{ color: 'var(--tv-text)', borderTop: '1px solid var(--tv-line)', paddingTop: '0.8cqh' }}>
        <span style={{ color: 'var(--tv-muted)' }}>{i + 4}º</span>
        <span style={{ ...ellipsis, flex: 1 }}>{p.name}</span>
        <strong>{p.main}</strong>
      </div>
    ))}
    {footnote && <div className="tv-note" style={{ textAlign: 'center' }}>{footnote}</div>}
  </div>
);
