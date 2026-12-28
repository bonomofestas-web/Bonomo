// Escolha da capa: a automática, uma do acervo ou uma imagem da própria conta, sempre com a prévia real.
import React, { useState } from 'react';
import { createPortal } from 'react-dom';
import { Images, X } from 'lucide-react';
import { toast } from 'sonner';
import { ImageLibrary, Slider } from './ImageLibrary';
import { artOf, coverById, inkFor, partyCover, zoomStyle, COVERS, type CoverValue } from './coverCatalog';
import { PartyBanner } from './PartyBanner';

interface Props {
  value?: CoverValue | null;
  /** Nome de exemplo (ou do próprio item) para a prévia. */
  title: string;
  type?: string;
  date?: string;
  /** Capa automática de agendamento ou prazo; sem ela, é festa. */
  auto?: string;
  onSave: (value: CoverValue | null) => Promise<void> | void;
  onClose: () => void;
}

const same = (a?: CoverValue | null, b?: CoverValue | null) => JSON.stringify(a || null) === JSON.stringify(b || null);

export const CoverPicker: React.FC<Props> = ({ value, title, type, date, auto, onSave, onClose }) => {
  const [draft, setDraft] = useState<CoverValue | null>(value || null);
  const [busy, setBusy] = useState(false);
  const automatic = auto ? coverById(auto) || coverById('padrao')! : partyCover(title, type);

  const own = draft && 'url' in draft ? draft : null;
  const save = async () => {
    setBusy(true);
    try { await onSave(draft); onClose(); }
    catch (e: any) { toast.error(e?.message || 'Não foi possível salvar a capa.'); setBusy(false); }
  };

  const tile = (key: string, label: string, art: { src: string; bg: string; zoom?: number; oy?: number }, on: boolean, pick: () => void) => (

    <button key={key} type="button" aria-pressed={on} onClick={pick} style={{ padding: 0, borderRadius: 10, overflow: 'hidden', cursor: 'pointer', background: 'transparent', border: `2px solid ${on ? 'var(--adm-accent)' : 'var(--adm-border)'}`, fontFamily: 'inherit', color: 'var(--adm-text-title)' }}>
      <span style={{ display: 'block', height: 64, overflow: 'hidden', background: art.bg }}><img src={art.src} alt="" loading="lazy" style={{ display: 'block', width: '100%', height: '100%', objectFit: 'cover', objectPosition: '85% 50%', ...zoomStyle(art as any) }} /></span>
      <span style={{ display: 'block', padding: '4px 6px', fontSize: '0.68rem', fontWeight: 700, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{label}</span>
    </button>
  );
  const button: React.CSSProperties = { borderRadius: 8, border: '1px solid var(--adm-border)', background: 'transparent', color: 'var(--adm-text-title)', fontWeight: 700, fontSize: '0.82rem', padding: '8px 14px', cursor: 'pointer', fontFamily: 'inherit', display: 'inline-flex', alignItems: 'center', gap: 6 };

  return createPortal(
    <div onClick={e => { e.stopPropagation(); onClose(); }} style={{ position: 'fixed', inset: 0, zIndex: 6000, background: 'rgba(2,6,23,0.65)', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 12 }}>
      <div role="dialog" aria-modal="true" aria-label="Escolher capa" onClick={e => e.stopPropagation()} style={{ width: '100%', maxWidth: 620, maxHeight: '92vh', display: 'flex', flexDirection: 'column', background: 'var(--adm-bg-card)', border: '1px solid var(--adm-border)', borderRadius: 14, overflow: 'hidden' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '12px 16px', borderBottom: '1px solid var(--adm-border)' }}>
          <strong style={{ flex: 1, fontSize: '0.95rem', color: 'var(--adm-text-title)' }}>Capa na agenda</strong>
          <button type="button" aria-label="Fechar" onClick={onClose} style={{ background: 'transparent', border: 'none', color: 'var(--adm-text-muted)', cursor: 'pointer', display: 'inline-flex' }}><X size={18} /></button>
        </div>
        <div style={{ overflowY: 'auto', padding: 16, display: 'flex', flexDirection: 'column', gap: 12 }}>
          <PartyBanner title={title} type={type} date={date} auto={auto} cover={draft} height={110} />
          <ImageLibrary selected={own?.url} onPick={image => setDraft({ url: image.url, bg: image.bg, ink: inkFor(image.bg), focus: 50, x: 80, zoom: 1 })} />
          {own && (
            <>
              <Slider label="Enquadrar na vertical" value={own.focus} min={0} max={100} onChange={focus => setDraft({ ...own, focus })} />
              <Slider label="Enquadrar na horizontal" value={own.x ?? 80} min={0} max={100} onChange={x => setDraft({ ...own, x })} />
              <Slider label="Zoom" value={own.zoom ?? 1} min={1} max={3} step={0.1} onChange={zoom => setDraft({ ...own, zoom })} />
              <label style={{ display: 'flex', alignItems: 'center', gap: 10, fontSize: '0.76rem', color: 'var(--adm-text-muted)', fontWeight: 700 }}>
                <span style={{ width: 130 }}>Cor de fundo</span>
                <input type="color" value={own.bg} onChange={e => setDraft({ ...own, bg: e.target.value, ink: inkFor(e.target.value) })} />
              </label>
            </>
          )}
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(118px, 1fr))', gap: 8 }}>
            {tile('auto', 'Automática', automatic, !draft, () => setDraft(null))}
            {draft && 'url' in draft && tile('own', 'Sua imagem', artOf(draft, automatic), true, () => undefined)}
            {COVERS.map(c => tile(c.id, c.label, c, same(draft, { id: c.id }), () => setDraft({ id: c.id })))}
          </div>
        </div>
        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, padding: 12, borderTop: '1px solid var(--adm-border)' }}>
          <button type="button" style={button} onClick={onClose}>Cancelar</button>
          <button type="button" disabled={busy} onClick={() => void save()} style={{ ...button, border: 'none', background: 'var(--adm-accent)', color: '#fff' }}>{busy ? 'Salvando...' : 'Salvar capa'}</button>
        </div>
      </div>
    </div>,
    document.body,
  );
};

/** Miniatura que abre a escolha (telas de configuração). */
export const CoverButton: React.FC<Omit<Props, 'onClose'> & { thumb?: boolean }> = ({ thumb, ...props }) => {
  const [open, setOpen] = useState(false);
  const art = artOf(props.value, props.auto ? coverById(props.auto) || coverById('padrao')! : partyCover(props.title, props.type));
  return (
    <>
      <button type="button" onClick={() => setOpen(true)} title="Capa na agenda" style={{ display: 'inline-flex', alignItems: 'center', gap: 6, height: thumb ? 32 : 30, padding: thumb ? 0 : '0 8px 0 0', borderRadius: 8, border: '1px solid var(--adm-border)', background: 'transparent', color: 'var(--adm-text-title)', cursor: 'pointer', overflow: 'hidden', flexShrink: 0, fontFamily: 'inherit', fontSize: '0.72rem', fontWeight: 700 }}>
        <span style={{ display: 'inline-block', width: thumb ? 56 : 44, height: '100%', overflow: 'hidden', background: art.bg }}><img src={art.src} alt="" style={{ display: 'block', width: '100%', height: '100%', objectFit: 'cover', objectPosition: '85% 50%', ...zoomStyle(art) }} /></span>
        {!thumb && <><Images size={13} />Capa</>}
      </button>
      {open && <CoverPicker {...props} onClose={() => setOpen(false)} />}
    </>
  );
};
