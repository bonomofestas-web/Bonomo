// Imagens da conta: enviar com um nome, reaproveitar depois, e os ajustes de enquadramento, zoom e cor de fundo.
import React, { useEffect, useRef, useState } from 'react';
import { ImagePlus, Loader2, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import { useAdminState } from '../../../context/AdminStateContext';
import { cloudflareR2Service } from '../../../lib/cloudflareR2';
import { supabase, isSupabaseConfigured } from '../../../lib/supabase';
import { isDemoAccount } from '../../../demo/demoMode';

export interface LibraryImage { id: string; name: string; url: string; bg: string }

/** Cor de fundo tirada da borda esquerda da imagem (onde ela se dissolve). */
async function edgeColor(file: Blob): Promise<string> {
  const bitmap = await createImageBitmap(file);
  const canvas = document.createElement('canvas');
  canvas.width = 1; canvas.height = 1;
  const ctx = canvas.getContext('2d')!;
  ctx.drawImage(bitmap, 0, 0, Math.max(1, bitmap.width * 0.12), bitmap.height, 0, 0, 1, 1);
  const [r, g, b] = ctx.getImageData(0, 0, 1, 1).data;
  bitmap.close();
  return `#${[r, g, b].map(v => v.toString(16).padStart(2, '0')).join('')}`;
}

const button: React.CSSProperties = { padding: '7px 12px', borderRadius: 8, border: '1px solid var(--adm-border)', background: 'transparent', color: 'var(--adm-text-title)', fontSize: '0.78rem', fontWeight: 700, cursor: 'pointer', fontFamily: 'inherit', display: 'inline-flex', alignItems: 'center', gap: 6 };

export const ImageLibrary: React.FC<{ selected?: string; onPick: (image: LibraryImage) => void }> = ({ selected, onPick }) => {
  const { currentUser } = useAdminState() as any;
  const masterId: string = currentUser?.masterId || currentUser?.id || '';
  const isOwner = Boolean(masterId) && currentUser?.id === masterId;
  const [images, setImages] = useState<LibraryImage[]>([]);
  const [pending, setPending] = useState<{ file: File; name: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const input = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!masterId || !isSupabaseConfigured || isDemoAccount) return;
    let alive = true;
    void supabase.from('agenda_images').select('id, name, url, bg').eq('master_id', masterId).order('created_at', { ascending: false }).limit(60)
      .then(({ data }) => { if (alive && data) setImages(data as LibraryImage[]); });
    return () => { alive = false; };
  }, [masterId]);

  const choose = (file?: File) => {
    if (!file) return;
    if (!/^image\/(jpe?g|png|webp)$/i.test(file.type)) { toast.error('Envie uma imagem JPG, PNG ou WebP.'); return; }
    if (file.size > 20 * 1024 * 1024) { toast.error('A imagem precisa ter até 20 MB.'); return; }
    setPending({ file, name: file.name.replace(/\.[^.]+$/, '').slice(0, 80) });
  };
  const send = async () => {
    if (!pending || !pending.name.trim() || !masterId) return;
    setBusy(true);
    try {
      const bg = await edgeColor(pending.file);
      const name = pending.name.trim().slice(0, 80);
      let image: LibraryImage;
      if (isDemoAccount) image = { id: String(Date.now()), name, bg, url: URL.createObjectURL(pending.file) }; // na demonstração fica só no navegador
      else {
        const url = await cloudflareR2Service.uploadFile(pending.file, `agenda-covers/${masterId}`);
        const { data, error } = await supabase.from('agenda_images').insert({ master_id: masterId, name, url, bg }).select('id, name, url, bg').single();
        if (error) throw new Error('Não foi possível salvar a imagem.');
        image = data as LibraryImage;
      }
      setImages(list => [image, ...list]);
      setPending(null);
      onPick(image);
    } catch (e: any) { toast.error(e?.message || 'Não foi possível enviar a imagem.'); }
    setBusy(false);
  };
  const remove = async (image: LibraryImage) => {
    if (!isDemoAccount) {
      const { error } = await supabase.from('agenda_images').delete().eq('id', image.id).eq('master_id', masterId);
      if (error) { toast.error('Não foi possível apagar.'); return; }
    }
    setImages(list => list.filter(x => x.id !== image.id));
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
      <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
        <button type="button" style={button} disabled={busy} onClick={() => input.current?.click()}><ImagePlus size={14} />Enviar imagem</button>
        <span style={{ fontSize: '0.72rem', color: 'var(--adm-text-muted)' }}>Deitada e sem texto.</span>
        <input ref={input} type="file" accept="image/jpeg,image/png,image/webp" hidden onChange={e => { choose(e.target.files?.[0]); e.target.value = ''; }} />
      </div>
      {pending && (
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          <input autoFocus value={pending.name} maxLength={80} placeholder="Nome da imagem" onChange={e => setPending({ ...pending, name: e.target.value })} onKeyDown={e => { if (e.key === 'Enter') void send(); }}
            style={{ flex: 1, minWidth: 180, padding: '7px 10px', borderRadius: 8, border: '1px solid var(--adm-border)', background: 'var(--adm-bg-input)', color: 'var(--adm-text-title)', fontSize: '0.82rem' }} />
          <button type="button" style={{ ...button, border: 'none', background: 'var(--adm-accent)', color: '#fff' }} disabled={busy || !pending.name.trim()} onClick={() => void send()}>{busy && <Loader2 size={14} className="animate-spin" />}Salvar</button>
          <button type="button" style={button} disabled={busy} onClick={() => setPending(null)}>Cancelar</button>
        </div>
      )}
      {images.length > 0 && (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(110px, 1fr))', gap: 8, maxHeight: 190, overflowY: 'auto' }}>
          {images.map(image => (
            <div key={image.id} style={{ position: 'relative', borderRadius: 10, overflow: 'hidden', border: `2px solid ${selected === image.url ? 'var(--adm-accent)' : 'var(--adm-border)'}` }}>
              <button type="button" aria-pressed={selected === image.url} onClick={() => onPick(image)} style={{ display: 'block', width: '100%', padding: 0, border: 'none', background: 'transparent', cursor: 'pointer', color: 'var(--adm-text-title)', fontFamily: 'inherit' }}>
                <img src={image.url} alt="" loading="lazy" style={{ display: 'block', width: '100%', height: 56, objectFit: 'cover' }} />
                <span style={{ display: 'block', padding: '3px 6px', fontSize: '0.66rem', fontWeight: 700, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{image.name}</span>
              </button>
              {isOwner && <button type="button" aria-label={`Apagar ${image.name}`} title="Apagar do acervo" onClick={() => void remove(image)}
                style={{ position: 'absolute', top: 3, right: 3, width: 22, height: 22, borderRadius: 6, border: 'none', background: 'rgba(0,0,0,0.6)', color: '#fff', cursor: 'pointer', display: 'inline-flex', alignItems: 'center', justifyContent: 'center' }}><Trash2 size={12} /></button>}
            </div>
          ))}
        </div>
      )}
    </div>
  );
};

/** Uma barra de ajuste; `onCommit` grava quando a pessoa solta. */
export const Slider: React.FC<{ label: string; value: number; min: number; max: number; step?: number; suffix?: string; onChange: (v: number) => void; onCommit?: () => void }> = ({ label, value, min, max, step = 1, suffix = '', onChange, onCommit }) => (
  <label style={{ display: 'flex', alignItems: 'center', gap: 10, fontSize: '0.76rem', color: 'var(--adm-text-muted)', fontWeight: 700 }}>
    <span style={{ width: 130, flexShrink: 0 }}>{label}</span>
    <input type="range" min={min} max={max} step={step} value={value} onChange={e => onChange(Number(e.target.value))} onPointerUp={onCommit} onKeyUp={onCommit} style={{ flex: 1, minWidth: 0 }} />
    <span style={{ width: 40, textAlign: 'right' }}>{step < 1 ? value.toFixed(1) : value}{suffix}</span>
  </label>
);
