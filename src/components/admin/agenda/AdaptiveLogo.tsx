// Logo solta sobre o cartão. Sem contraste com o fundo, recebe a cor do nome do evento (precisa de fundo transparente).
// Logo sem transparência (ou que não deu para ler) volta para o quadrado. Mesma regra em api/_handlers/agent-receipt.ts.
import React, { useEffect, useMemo, useState } from 'react';
import { SmartVenueLogo } from '../../common/SmartVenueLogo';

interface Info { lum: number; transparent: boolean; img: HTMLImageElement }
const cache = new Map<string, Promise<Info | null>>();

const lumaOf = (hex: string) => { const n = parseInt(hex.slice(1, 7), 16); return 0.299 * (n >> 16) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255); };

function read(src: string): Promise<Info | null> {
  if (!cache.has(src)) cache.set(src, new Promise(resolve => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      try {
        const canvas = document.createElement('canvas');
        canvas.width = 48; canvas.height = 48;
        const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
        ctx.drawImage(img, 0, 0, 48, 48);
        const data = ctx.getImageData(0, 0, 48, 48).data;
        let sum = 0, seen = 0;
        for (let i = 0; i < data.length; i += 4) if (data[i + 3] > 40) { sum += 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2]; seen++; }
        resolve(seen ? { lum: sum / seen, transparent: 1 - seen / (48 * 48) > 0.05, img } : null);
      } catch { resolve(null); }
    };
    img.onerror = () => resolve(null);
    img.src = src.startsWith('http') ? `/api/proxy-image?url=${encodeURIComponent(src)}` : src;
  }));
  return cache.get(src)!;
}

/** A mesma forma da logo, inteira na cor pedida. */
function tint(img: HTMLImageElement, color: string): string {
  const scale = Math.min(1, 500 / Math.max(img.naturalWidth, img.naturalHeight));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(img.naturalWidth * scale)); canvas.height = Math.max(1, Math.round(img.naturalHeight * scale));
  const ctx = canvas.getContext('2d')!;
  ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
  ctx.globalCompositeOperation = 'source-in';
  ctx.fillStyle = color;
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  return canvas.toDataURL('image/png');
}

export const AdaptiveLogo: React.FC<{ src: string; alt?: string; bg: string; ink: string; maxWidth: number; maxHeight: number; background?: 'auto' | 'dark' | 'light' }> = ({ src, alt = '', bg, ink, maxWidth, maxHeight, background }) => {
  const [info, setInfo] = useState<Info | null | undefined>(undefined);
  useEffect(() => { let alive = true; setInfo(undefined); void read(src).then(r => { if (alive) setInfo(r); }); return () => { alive = false; }; }, [src]);
  const low = Boolean(info && info.transparent && Math.abs(info.lum - lumaOf(bg)) < 80);
  const painted = useMemo(() => (low ? tint(info!.img, ink) : ''), [low, info, ink]);
  if (info === undefined) return null;
  if (!info || !info.transparent) return <SmartVenueLogo src={src} alt={alt} background={background} size={maxHeight} borderRadius={Math.round(maxHeight * 0.22)} />;
  return <img src={painted || info.img.src} alt={alt} style={{ maxWidth, maxHeight, display: 'block', flexShrink: 0, objectFit: 'contain' }} />;
};

/** Começo do cartão preto (ou branco, para logo escura) se dissolvendo na cor do cartão, com a logo solta por cima. */
export const BandLogo: React.FC<{ src: string; bg: string; ink: string; height: number; background?: 'auto' | 'dark' | 'light' }> = ({ src, bg, ink, height, background }) => {
  const [info, setInfo] = useState<Info | null | undefined>(undefined);
  useEffect(() => { let alive = true; setInfo(undefined); void read(src).then(r => { if (alive) setInfo(r); }); return () => { alive = false; }; }, [src]);
  if (info === undefined) return null;
  const size = Math.min(56, height - 20);
  // logo sem transparência levaria o próprio retângulo para a faixa: fica no quadrado, como nas outras opções
  if (!info || !info.transparent) return <AdaptiveLogo src={src} bg={bg} ink={ink} background={background} maxWidth={84} maxHeight={size} />;
  const dark = background && background !== 'auto' ? background === 'dark' : info.lum > 115;
  const band = dark ? '#111116' : '#FFFFFF';
  return (
    <div style={{ alignSelf: 'stretch', flexShrink: 0, width: 132, marginLeft: -16, display: 'flex', alignItems: 'center', background: `linear-gradient(90deg, ${band} 0, ${band} 68%, ${band}00 100%)` }}>
      <div style={{ width: 100, display: 'flex', justifyContent: 'center' }}>
        <img src={info.img.src} alt="" style={{ maxWidth: 78, maxHeight: size, display: 'block', objectFit: 'contain' }} />
      </div>
    </div>
  );
};
