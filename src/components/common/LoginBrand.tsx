// Peças da marca do cliente na tela de login (e na prévia da configuração).
import React, { useEffect, useState } from 'react';
import { SmartVenueLogo } from './SmartVenueLogo';
import { textOn, type Branding } from '../../services/brandingService';

/** Uma logo só, ou as logos dos negócios sobrepostas (até 3 e "+N"). Sem logo nenhuma, o nome. */
export const BrandLogos: React.FC<{ brand: Branding; size?: number; onDark?: boolean }> = ({ brand, size = 64, onDark }) => {
  // o contorno segue a cor de fundo escolhida, para não sobrar um aro branco
  const ring = onDark ? '#0B131C' : brand.backgroundColor || '#FFFFFF';
  if (brand.logoMode === 'custom' && brand.logoUrl) {
    return <img src={brand.logoUrl} alt={brand.name} style={{ height: size, maxWidth: `min(100%, ${size * 4}px)`, width: 'auto', objectFit: 'contain', display: 'block' }} />;
  }
  const list = brand.venues;
  if (!list.length) return <strong style={{ fontSize: size * 0.4, color: onDark ? '#FFFFFF' : '#0B1526' }}>{brand.name}</strong>;
  return (
    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
      {list.slice(0, 3).map((v, i) => (
        <span key={v.name} title={v.name} style={{ marginLeft: i ? -size * 0.22 : 0, borderRadius: size * 0.28, border: `3px solid ${ring}`, display: 'inline-flex', boxShadow: '0 6px 18px rgba(2,6,23,0.18)' }}>
          <SmartVenueLogo src={v.logoUrl} alt={v.name} background={v.logoBackground} size={size} borderRadius={size * 0.23} />
        </span>
      ))}
      {list.length > 3 && <span style={{ marginLeft: -size * 0.22, width: size, height: size, borderRadius: size * 0.28, border: `3px solid ${ring}`, background: '#E2E8F0', color: '#0B1526', display: 'grid', placeItems: 'center', fontWeight: 800, fontSize: size * 0.28, position: 'relative' }}>+{list.length - 3}</span>}
    </div>
  );
};

/** Uma marca quadrada, para espaços pequenos (menu recolhido e barra do topo). */
export const BrandMark: React.FC<{ brand: Branding; size?: number }> = ({ brand, size = 28 }) => {
  if (brand.logoMode === 'custom' && brand.logoUrl) return <img src={brand.logoUrl} alt={brand.name} style={{ width: size, height: size, objectFit: 'contain', display: 'block' }} />;
  const v = brand.venues.find(x => x.logoUrl) || brand.venues[0];
  return <SmartVenueLogo src={v?.logoUrl} alt={v?.name || brand.name} background={v?.logoBackground} size={size} borderRadius={Math.round(size * 0.25)} />;
};

/** Lado direito: fotos do negócio alternando; sem fotos, as logos sobre a cor da marca. */
export const BrandArt: React.FC<{ brand: Branding; logoSize?: number }> = ({ brand, logoSize = 96 }) => {
  const [index, setIndex] = useState(0);
  const total = brand.images.length;
  useEffect(() => {
    if (total < 2 || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const timer = window.setInterval(() => setIndex(i => (i + 1) % total), 5000);
    return () => window.clearInterval(timer);
  }, [total]);
  const color = brand.accentColor || '#14A9D7';
  return (
    <div style={{ position: 'relative', width: '100%', height: '100%', overflow: 'hidden', borderRadius: 'inherit', background: `radial-gradient(80% 60% at 50% 0%, ${color}55, transparent 70%), ${brand.backgroundColor && textOn(brand.backgroundColor) === '#FFFFFF' ? brand.backgroundColor : '#080C14'}`, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
      {brand.images.map((src, i) => (
        <img key={src} src={src} alt="" style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', objectFit: 'cover', opacity: i === index % total ? 1 : 0, transition: 'opacity 0.9s ease' }} />
      ))}
      {!total && <BrandLogos brand={brand} size={logoSize} onDark />}
      {(brand.headline || total > 1) && (
        <div style={{ position: 'absolute', left: 0, right: 0, bottom: 0, padding: '110px 8% 8%', background: total ? 'linear-gradient(transparent, rgba(2,6,23,0.55) 45%, rgba(2,6,23,0.88))' : 'none', display: 'flex', flexDirection: 'column', alignItems: 'flex-start', gap: 16 }}>
          {brand.headline && <p style={{ margin: 0, color: '#FFFFFF', fontSize: 'clamp(1.1rem, 2.4vw, 2.2rem)', fontWeight: 600, textAlign: 'left', lineHeight: 1.18, letterSpacing: '-0.02em', maxWidth: '16em' }}>{brand.headline}</p>}
          {total > 1 && (
            <div style={{ display: 'flex', gap: 6 }}>
              {brand.images.map((src, i) => <button key={src} type="button" aria-label={`Foto ${i + 1}`} onClick={() => setIndex(i)} style={{ width: i === index % total ? 22 : 8, height: 8, borderRadius: 8, border: 'none', padding: 0, cursor: 'pointer', background: i === index % total ? '#FFFFFF' : 'rgba(255,255,255,0.45)', transition: 'width 0.3s' }} />)}
            </div>
          )}
        </div>
      )}
    </div>
  );
};
