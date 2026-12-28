import React, { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { X, ZoomIn, ZoomOut } from 'lucide-react';

/**
 * Padrão para TODA foto de perfil (usuário, colaborador, agente de IA): antes de enviar, a pessoa posiciona
 * a imagem num quadrado (arrastar) e ajusta o zoom, como no WhatsApp. Devolve um WebP quadrado.
 */

const STAGE = 300;
const OUTPUT = 512;
const MAX_ZOOM = 4;

type Props = { file: File; onCancel: () => void; onConfirm: (cropped: File) => void };

const PhotoCropModal: React.FC<Props> = ({ file, onCancel, onConfirm }) => {
  const [src, setSrc] = useState('');
  const [size, setSize] = useState<{ w: number; h: number } | null>(null);
  const [zoom, setZoom] = useState(1);
  const [pos, setPos] = useState({ x: 0, y: 0 });
  const [failed, setFailed] = useState(false);
  const imgRef = useRef<HTMLImageElement>(null);
  const drag = useRef<{ x: number; y: number; px: number; py: number } | null>(null);

  useEffect(() => {
    const url = URL.createObjectURL(file);
    setSrc(url);
    return () => URL.revokeObjectURL(url);
  }, [file]);

  // escala mínima: a imagem sempre cobre o quadrado inteiro
  const base = size ? STAGE / Math.min(size.w, size.h) : 1;
  const scale = base * zoom;

  const clamp = useCallback((x: number, y: number, s: number) => {
    if (!size) return { x: 0, y: 0 };
    const maxX = Math.max(0, (size.w * s - STAGE) / 2);
    const maxY = Math.max(0, (size.h * s - STAGE) / 2);
    return { x: Math.min(maxX, Math.max(-maxX, x)), y: Math.min(maxY, Math.max(-maxY, y)) };
  }, [size]);

  const changeZoom = (z: number) => {
    const next = Math.min(MAX_ZOOM, Math.max(1, z));
    setZoom(next);
    setPos(p => clamp(p.x * (next / zoom), p.y * (next / zoom), base * next));
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') { e.stopPropagation(); onCancel(); }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [onCancel]);

  const confirm = () => {
    const img = imgRef.current;
    if (!img || !size) return;
    const canvas = document.createElement('canvas');
    canvas.width = OUTPUT;
    canvas.height = OUTPUT;
    const ctx = canvas.getContext('2d');
    if (!ctx) return onConfirm(file);
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    const side = STAGE / scale;
    const sx = size.w / 2 - pos.x / scale - side / 2;
    const sy = size.h / 2 - pos.y / scale - side / 2;
    ctx.drawImage(img, sx, sy, side, side, 0, 0, OUTPUT, OUTPUT);
    canvas.toBlob(blob => {
      if (!blob) return onConfirm(file);
      const name = file.name.replace(/\.[^.]+$/, '') || 'foto';
      onConfirm(new File([blob], `${name}.webp`, { type: 'image/webp' }));
    }, 'image/webp', 0.88);
  };

  const btn: React.CSSProperties = { height: 36, padding: '0 16px', borderRadius: 10, fontWeight: 800, fontSize: '0.8rem', cursor: 'pointer', fontFamily: 'inherit' };

  return createPortal(
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Posicionar foto"
      onClick={e => e.stopPropagation()}
      onMouseDown={e => e.stopPropagation()}
      style={{ position: 'fixed', inset: 0, zIndex: 100000, background: 'rgba(0,0,0,0.72)', display: 'grid', placeItems: 'center', padding: 16 }}
    >
      <div style={{ width: STAGE + 40, maxWidth: '100%', background: 'var(--adm-bg-card, #fff)', border: '1px solid var(--adm-border, #e2e8f0)', borderRadius: 18, padding: 20, color: 'var(--adm-text-title, #0f172a)', fontFamily: "'Poppins', sans-serif", pointerEvents: 'auto' }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 12 }}>
          <div>
            <div style={{ fontWeight: 800, fontSize: '0.95rem' }}>Posicionar foto</div>
            <div style={{ fontSize: '0.72rem', color: 'var(--adm-text-muted, #64748b)' }}>Arraste para enquadrar e use o zoom.</div>
          </div>
          <button type="button" aria-label="Cancelar" onClick={onCancel} style={{ background: 'transparent', border: 'none', cursor: 'pointer', color: 'inherit', display: 'flex' }}><X size={18} /></button>
        </div>

        <div
          onPointerDown={e => {
            e.preventDefault();
            e.currentTarget.setPointerCapture(e.pointerId);
            drag.current = { x: e.clientX, y: e.clientY, px: pos.x, py: pos.y };
          }}
          onPointerMove={e => {
            const d = drag.current;
            if (d) setPos(clamp(d.px + e.clientX - d.x, d.py + e.clientY - d.y, scale));
          }}
          onPointerUp={() => { drag.current = null; }}
          onPointerCancel={() => { drag.current = null; }}
          onWheel={e => changeZoom(zoom - e.deltaY * 0.002)}
          style={{ position: 'relative', width: STAGE, height: STAGE, maxWidth: '100%', margin: '0 auto', overflow: 'hidden', borderRadius: 12, background: '#0b090e', cursor: 'grab', touchAction: 'none', userSelect: 'none' }}
        >
          {src && (
            <img
              ref={imgRef}
              src={src}
              alt=""
              draggable={false}
              onLoad={e => setSize({ w: e.currentTarget.naturalWidth, h: e.currentTarget.naturalHeight })}
              onError={() => setFailed(true)}
              style={{
                position: 'absolute', left: '50%', top: '50%', maxWidth: 'none',
                width: size ? size.w * scale : undefined, height: size ? size.h * scale : undefined,
                transform: `translate(calc(-50% + ${pos.x}px), calc(-50% + ${pos.y}px))`,
              }}
            />
          )}
          {/* guia circular: é assim que a foto aparece no sistema */}
          <div aria-hidden style={{ position: 'absolute', inset: 0, borderRadius: '50%', boxShadow: '0 0 0 999px rgba(0,0,0,0.45)', border: '2px solid rgba(255,255,255,0.8)', pointerEvents: 'none' }} />
        </div>

        {failed && <div style={{ marginTop: 8, fontSize: '0.74rem', color: '#EF4444' }}>Não foi possível abrir esta imagem. Escolha um arquivo JPG, PNG ou WebP.</div>}

        <div style={{ display: 'flex', alignItems: 'center', gap: 10, margin: '14px 0' }}>
          <button type="button" aria-label="Diminuir zoom" onClick={() => changeZoom(zoom - 0.2)} style={{ background: 'transparent', border: 'none', cursor: 'pointer', color: 'inherit', display: 'flex' }}><ZoomOut size={16} /></button>
          <input type="range" min={1} max={MAX_ZOOM} step={0.01} value={zoom} aria-label="Zoom" onChange={e => changeZoom(Number(e.target.value))} style={{ flex: 1, accentColor: 'var(--adm-accent, var(--brand, #14A9D7))' }} />
          <button type="button" aria-label="Aumentar zoom" onClick={() => changeZoom(zoom + 0.2)} style={{ background: 'transparent', border: 'none', cursor: 'pointer', color: 'inherit', display: 'flex' }}><ZoomIn size={16} /></button>
        </div>

        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
          <button type="button" onClick={onCancel} style={{ ...btn, background: 'transparent', border: '1px solid var(--adm-border, #e2e8f0)', color: 'inherit' }}>Cancelar</button>
          <button type="button" onClick={confirm} disabled={!size || failed} style={{ ...btn, background: 'var(--adm-accent, var(--brand, #14A9D7))', border: 'none', color: 'var(--brand-on, #fff)', opacity: !size || failed ? 0.5 : 1 }}>Usar foto</button>
        </div>
      </div>
    </div>,
    document.body,
  );
};

/**
 * Uso: `const { cropPhoto, cropModal } = usePhotoCrop();` — renderize `{cropModal}` e, ao receber o arquivo,
 * `const cropped = await cropPhoto(file); if (!cropped) return;` (null = a pessoa cancelou).
 */
// eslint-disable-next-line react-refresh/only-export-components
export function usePhotoCrop() {
  const [pending, setPending] = useState<{ file: File; resolve: (f: File | null) => void } | null>(null);
  const cropPhoto = useCallback((file: File) => new Promise<File | null>(resolve => {
    if (!file.type.startsWith('image/')) return resolve(file);
    setPending({ file, resolve });
  }), []);
  const finish = (result: File | null) => {
    pending?.resolve(result);
    setPending(null);
  };
  const cropModal = pending ? <PhotoCropModal file={pending.file} onCancel={() => finish(null)} onConfirm={f => finish(f)} /> : null;
  return { cropPhoto, cropModal };
}
