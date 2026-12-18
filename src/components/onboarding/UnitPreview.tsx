import React from 'react';
import { MapPin } from 'lucide-react';

export interface UnitVisual { name: string; tagline?: string; logoUrl?: string; logoKind: 'logo' | 'photo'; bannerUrl?: string; color: string; address?: string }

const initials = (n: string) => n.split(/\s+/).filter(Boolean).slice(0, 2).map(p => p[0]?.toUpperCase()).join('');

/** Capa da unidade: banner de fundo e, no centro, a logo inteira (PNG transparente) ou a foto da pessoa em círculo. */
export const UnitMark: React.FC<{ unit: UnitVisual; size: number }> = ({ unit, size }) => {
  if (unit.logoUrl && unit.logoKind === 'photo') {
    return <img src={unit.logoUrl} alt="" style={{ width: size, height: size, borderRadius: '50%', objectFit: 'cover', border: '3px solid rgba(255,255,255,.9)', boxShadow: '0 6px 20px rgba(0,0,0,.35)', background: '#0f1724' }} />;
  }
  if (unit.logoUrl) {
    return <img src={unit.logoUrl} alt="" style={{ maxWidth: size * 1.9, maxHeight: size, objectFit: 'contain', filter: 'drop-shadow(0 4px 10px rgba(0,0,0,.35))' }} />;
  }
  return <div style={{ width: size, height: size, borderRadius: '50%', display: 'grid', placeItems: 'center', background: unit.color, color: '#04121c', fontWeight: 800, fontSize: size * 0.34, border: '3px solid rgba(255,255,255,.9)' }}>{initials(unit.name) || 'F5'}</div>;
};

export const UnitPreview: React.FC<{ unit: UnitVisual; compact?: boolean }> = ({ unit, compact }) => (
  <div className="ob-unitcard" style={{ height: compact ? 150 : 170 }}>
    <div className="ob-unitcover" style={unit.bannerUrl ? { backgroundImage: `linear-gradient(rgba(5,10,20,.25), rgba(5,10,20,.55)), url(${unit.bannerUrl})` } : { background: `linear-gradient(135deg, ${unit.color}, #0b2236)` }} />
    <div className="ob-unitbody">
      <UnitMark unit={unit} size={compact ? 56 : 64} />
      <b>{unit.name}</b>
      {unit.tagline && <small>{unit.tagline}</small>}
      {unit.address && <small className="ad"><MapPin size={11} /> {unit.address}</small>}
    </div>
  </div>
);
