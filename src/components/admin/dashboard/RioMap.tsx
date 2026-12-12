import React, { useEffect, useMemo, useState } from 'react';
import { MapPin, X } from 'lucide-react';
import { EmptyHint, Panel, SectionTitle } from './DashboardKpi';
import { SegmentedControl } from '../funnelViews/FunnelToolbar';
import { DrillTarget } from './DrillDown';
import type { BairroMap } from '../../../hooks/useCommercialDashboardData';

interface Geo { w: number; h: number; bairros: Array<{ name: string; ra: string; d: string }> }

/** Cor por volume: do azul claro (poucos) ao azul forte (mais leads). Bairro sem lead fica neutro. */
const shade = (n: number, max: number): string => {
  if (n <= 0) return 'var(--adm-bg-input)';
  const t = Math.sqrt(n / max);
  return `rgba(20,169,215,${(0.22 + t * 0.78).toFixed(2)})`;
};

/** Mapa do Rio de Janeiro: de onde vieram os leads. Clicar num bairro filtra o dashboard inteiro. */
export interface VenuePin { id: string; name: string; bairro: string }

/** Centro do retangulo que contem o bairro (basta para posicionar o pino). */
const pathCenter = (d: string): { x: number; y: number } => {
  const n = (d.match(/-?\d+(?:\.\d+)?/g) || []).map(Number);
  const xs = n.filter((_, i) => i % 2 === 0), ys = n.filter((_, i) => i % 2 === 1);
  return { x: (Math.min(...xs) + Math.max(...xs)) / 2, y: (Math.min(...ys) + Math.max(...ys)) / 2 };
};

export const RioMap: React.FC<{ leads: BairroMap; clients: BairroMap; selected: string | null; onSelect: (bairro: string | null) => void; pins?: VenuePin[] }> = ({ leads, clients, selected, onSelect, pins = [] }) => {
  const [mode, setMode] = useState<'lead' | 'client'>('lead');
  const map = mode === 'lead' ? leads : clients;
  const noun = mode === 'lead' ? ['lead', 'leads'] : ['contrato', 'contratos'];
  const [geo, setGeo] = useState<Geo | null>(null);
  const [hover, setHover] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    import('../../../data/rioBairros.json').then(m => { if (alive) setGeo((m.default || m) as Geo); }).catch(() => undefined);
    return () => { alive = false; };
  }, []);

  const max = useMemo(() => Math.max(1, ...Object.values(map.counts)), [map.counts]);
  const ranking = useMemo(() => Object.entries(map.counts).sort((a, b) => b[1] - a[1]), [map.counts]);
  const located = ranking.reduce((s, [, n]) => s + n, 0);
  const label = hover || selected;
  const labelCount = label ? map.counts[label] || 0 : 0;

  return (
    <Panel>
      <SectionTitle hint={`${located.toLocaleString('pt-BR')} de ${map.total.toLocaleString('pt-BR')} ${noun[1]} do período com bairro do Rio`}>
        <span style={{ display: 'inline-flex', alignItems: 'center', gap: '7px' }}><MapPin size={16} /> {mode === 'lead' ? 'De onde vêm os leads' : 'De onde vêm os clientes'}</span>
      </SectionTitle>
      <div style={{ marginBottom: '12px' }}>
        <SegmentedControl<'lead' | 'client'> value={mode} onChange={setMode} options={[['lead', 'Leads'], ['client', 'Clientes (contratos)']]} />
      </div>
      {located === 0 ? (
        <EmptyHint>{mode === 'lead' ? 'Nenhum lead do período tem bairro informado. Preencha o bairro na ficha do lead para o mapa acender.' : 'Nenhum contrato do período tem bairro identificado. O bairro vem do lead ligado ao contrato ou do endereço do cliente.'}</EmptyHint>
      ) : (
        <div style={{ display: 'flex', gap: '18px', flexWrap: 'wrap', alignItems: 'flex-start' }}>
          <div style={{ flex: '2 1 420px', minWidth: 0, position: 'relative' }}>
            {!geo ? (
              <div style={{ padding: '60px 12px', textAlign: 'center', fontSize: '0.78rem', color: 'var(--adm-text-muted)' }}>Carregando o mapa...</div>
            ) : (
              <svg viewBox={`0 0 ${geo.w} ${geo.h}`} role="img" aria-label="Mapa de bairros do Rio de Janeiro" style={{ width: '100%', height: 'auto', display: 'block' }}>
                {geo.bairros.map(b => {
                  const n = map.counts[b.name] || 0;
                  const active = selected === b.name;
                  return (
                    <path
                      key={b.name} d={b.d}
                      fill={shade(n, max)}
                      stroke={active ? '#D4AF37' : 'var(--adm-border)'} strokeWidth={active ? 2.2 : 0.6} strokeLinejoin="round"
                      style={{ cursor: n > 0 || active ? 'pointer' : 'default', opacity: selected && !active ? 0.45 : 1, transition: 'opacity .12s' }}
                      onMouseEnter={() => setHover(b.name)} onMouseLeave={() => setHover(null)}
                      onClick={() => { if (n > 0 || active) onSelect(active ? null : b.name); }}
                    >
                      <title>{`${b.name}: ${n} ${n === 1 ? noun[0] : noun[1]}`}</title>
                    </path>
                  );
                })}
                {pins.map(p => {
                  const b = geo.bairros.find(x => x.name === p.bairro);
                  if (!b) return null;
                  const c = pathCenter(b.d);
                  return (
                    <g key={p.id} transform={`translate(${c.x.toFixed(1)} ${c.y.toFixed(1)})`} style={{ pointerEvents: 'none' }}>
                      <path d="M0 0C-7 -9 -9 -13 -9 -17A9 9 0 1 1 9 -17C9 -13 7 -9 0 0Z" fill="#D4AF37" stroke="#fff" strokeWidth="1.4" />
                      <circle cy="-17" r="3.4" fill="#fff" />
                      <text y="10" textAnchor="middle" fontSize="9" fontWeight="800" fill="var(--adm-text-title)" stroke="var(--adm-bg-card)" strokeWidth="2.4" paintOrder="stroke">{p.name}</text>
                    </g>
                  );
                })}
              </svg>
            )}
            <div style={{ position: 'absolute', left: 0, top: 0, fontSize: '0.8rem', fontWeight: 800, color: 'var(--adm-text-title)', pointerEvents: 'none' }}>
              {label && <>{label} <span style={{ color: 'var(--adm-text-muted)', fontWeight: 600 }}>· {labelCount} {labelCount === 1 ? noun[0] : noun[1]}</span></>}
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginTop: '6px', fontSize: '0.64rem', color: 'var(--adm-text-muted)' }}>
              menos
              <span style={{ flex: 1, maxWidth: '140px', height: '6px', borderRadius: '3px', background: 'linear-gradient(90deg, rgba(20,169,215,0.22), rgba(20,169,215,1))' }} />
              mais {noun[1]}
            </div>
          </div>
          <div style={{ flex: '1 1 220px', minWidth: 0 }}>
            {selected && (
              <button
                type="button" onClick={() => onSelect(null)}
                style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', marginBottom: '10px', padding: '5px 10px', borderRadius: '999px', border: '1px solid #D4AF37', background: 'rgba(212,175,55,0.12)', color: 'var(--adm-text-title)', fontSize: '0.74rem', fontWeight: 800, cursor: 'pointer', fontFamily: 'inherit' }}
              >
                Filtrando: {selected} <X size={13} />
              </button>
            )}
            <div style={{ fontSize: '0.66rem', fontWeight: 800, textTransform: 'uppercase', letterSpacing: '0.04em', color: 'var(--adm-text-muted)', marginBottom: '6px' }}>Bairros com mais {noun[1]}</div>
            {ranking.slice(0, 10).map(([name, n]) => (
              <button
                key={name} type="button" onClick={() => onSelect(selected === name ? null : name)}
                style={{ display: 'flex', alignItems: 'center', gap: '8px', width: '100%', padding: '5px 4px', background: selected === name ? 'rgba(212,175,55,0.12)' : 'transparent', border: 0, borderRadius: '6px', cursor: 'pointer', fontFamily: 'inherit', textAlign: 'left' }}
              >
                <span style={{ flex: 1, minWidth: 0, fontSize: '0.78rem', fontWeight: 700, color: 'var(--adm-text-title)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{name}</span>
                <strong style={{ fontSize: '0.78rem', color: 'var(--adm-text-title)', fontVariantNumeric: 'tabular-nums' }}><DrillTarget k={`bairro|${mode}|${name}`} style={{ padding: '0 4px' }}>{n}</DrillTarget></strong>
              </button>
            ))}
            <div style={{ marginTop: '10px', fontSize: '0.68rem', color: 'var(--adm-text-muted)', lineHeight: 1.5 }}>
              Sem bairro informado: {map.empty.toLocaleString('pt-BR')}<br />
              Texto que não é bairro do Rio: {map.unrecognized.toLocaleString('pt-BR')}
            </div>
          </div>
        </div>
      )}
    </Panel>
  );
};
