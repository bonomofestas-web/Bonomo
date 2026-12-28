// Visual da confirmação de um tipo de agendamento, com a prévia real. A imagem é a da Capa do tipo.
import React, { useEffect, useState } from 'react';
import { Slider } from './ImageLibrary';
import { composeReceiptBanner, toneOf } from '../../../utils/receiptBanner';
import { ReceiptTop } from './ReceiptTop';
import { PartyBanner } from './PartyBanner';
import { agendaLook, dimOf, receiptLook } from './agendaLook';
import { CARD_FONTS, type CardFont } from './cardFonts';
import { artOf, coverById, markCoverId, type CoverValue } from './coverCatalog';
import type { ReceiptLook } from '../../../types/admin';

/** Imagem do topo: a enviada na capa ou a ilustração do tipo. */
export function receiptImage(cover: CoverValue | null | undefined, label: string) {
  const own = cover && 'url' in cover ? cover : null;
  const art = own ? null : artOf(cover, coverById(markCoverId(label))!);
  const raw = own?.url || art!.src;
  return { art, src: raw.startsWith('http') ? `/api/proxy-image?url=${encodeURIComponent(raw)}` : raw, focus: own?.focus ?? 50, x: own?.x ?? 50, zoom: own?.zoom ?? 1 };
}

export function useReceiptBanner(look: ReceiptLook | undefined, cover: CoverValue | null | undefined, label: string) {
  const colored = receiptLook(look, cover);
  const tone = toneOf(colored);
  const layout = look?.layout === 'center' ? 'center' : 'classic';
  const { art, src, focus, x, zoom } = receiptImage(cover, label);
  // no modelo padrão claro, o lado dos textos fica na cor da própria ilustração
  const own = layout === 'classic' && !tone.dark && !colored?.color && art;
  const base = own ? art.bg : tone.bg;
  const ink = own ? art.ink : tone.ink;
  const dim = dimOf(look);
  const [banner, setBanner] = useState('');
  useEffect(() => {
    let alive = true;
    composeReceiptBanner(src, art, { layout, card: tone.bg, base, focus, x, zoom, dim }).then(data => { if (alive) setBanner(data); }).catch(() => { if (alive) setBanner(''); });
    return () => { alive = false; };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [src, focus, x, zoom, tone.bg, base, dim, layout]);
  return { banner, tone, layout: layout as 'classic' | 'center', ink, base };
}

interface Props { look?: ReceiptLook; cover?: CoverValue | null; label: string; logoUrl?: string; logoBackground?: 'auto' | 'dark' | 'light'; venueName?: string; onSave: (look: ReceiptLook) => Promise<void> }

export const ReceiptDesign: React.FC<Props> = ({ look, cover, label, logoUrl, logoBackground, venueName, onSave }) => {
  // o que está sendo arrastado: grava quando a pessoa solta
  const [draft, setDraft] = useState<Partial<ReceiptLook>>({});
  const current: ReceiptLook = { ...look, theme: look?.theme || 'light', ...draft };
  const { banner, tone, layout, ink, base } = useReceiptBanner(current, cover, label);
  const change = (patch: Partial<ReceiptLook>) => setDraft(d => ({ ...d, ...patch }));
  const commit = () => void onSave(current);
  const apply = (patch: Partial<ReceiptLook>) => { setDraft(d => ({ ...d, ...patch })); void onSave({ ...current, ...patch }); };

  const button: React.CSSProperties = { padding: '7px 12px', borderRadius: 8, border: '1px solid var(--adm-border)', background: 'transparent', color: 'var(--adm-text-title)', fontSize: '0.78rem', fontWeight: 700, cursor: 'pointer', fontFamily: 'inherit', display: 'inline-flex', alignItems: 'center', gap: 6 };

  const choice = <T extends string>(options: readonly (readonly [T, string])[], value: T, pick: (v: T) => void) => (
    <div style={{ display: 'flex', gap: 8 }}>
      {options.map(([v, text]) => (
        <button key={v} type="button" aria-pressed={value === v} onClick={() => pick(v)}
          style={{ ...button, flex: 1, justifyContent: 'center', border: `1.5px solid ${value === v ? 'var(--adm-accent)' : 'var(--adm-border)'}` }}>{text}</button>
      ))}
    </div>
  );

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 10, borderTop: '1px solid var(--adm-border)', paddingTop: 14, maxWidth: 460 }}>
      <div style={{ fontSize: '0.74rem', fontWeight: 700, color: 'var(--adm-text-muted)' }}>Confirmação enviada ao cliente</div>
      <span style={{ fontSize: '0.72rem', color: 'var(--adm-text-muted)' }}>A imagem é a da Capa, acima. Aqui muda só o visual do comprovante.</span>
      {choice([['classic', 'Modelo padrão'], ['center', 'Logo centralizada']] as const, layout, v => apply({ layout: v }))}
      {choice([['box', 'Logo com quadrado'], ['plain', 'Só a logo']] as const, current.logoBox === false ? 'plain' : 'box', v => apply({ logoBox: v === 'box' }))}
      {cover && 'url' in cover ? <span style={{ fontSize: '0.72rem', color: 'var(--adm-text-muted)' }}>A cor de fundo é a escolhida na Capa.</span> : <>
      {choice([['light', 'Fundo claro'], ['dark', 'Fundo escuro']] as const, current.color ? ('' as 'light') : current.theme, theme => apply({ theme, color: undefined }))}
      <label style={{ display: 'flex', alignItems: 'center', gap: 10, fontSize: '0.76rem', color: 'var(--adm-text-muted)', fontWeight: 700 }}>
        <span style={{ width: 130 }}>Outra cor de fundo</span>
        <input type="color" value={tone.bg} onChange={e => change({ color: e.target.value })} onBlur={commit} />
        <span>O texto acompanha a cor.</span>
      </label>
      </>}
      <label style={{ display: 'flex', alignItems: 'center', gap: 10, fontSize: '0.76rem', color: 'var(--adm-text-muted)', fontWeight: 700 }}>
        <span style={{ width: 130 }}>Cor de destaque</span>
        <input type="color" value={current.accent || '#D97706'} onChange={e => change({ accent: e.target.value })} onBlur={commit} />
        {current.accent && <button type="button" style={button} onClick={() => apply({ accent: undefined })}>Usar a do sistema</button>}
      </label>
      <div style={{ fontSize: '0.72rem', fontWeight: 800, color: 'var(--adm-text-muted)' }}>Fonte</div>
      {choice([['none', 'Padrão'], ...(Object.keys(CARD_FONTS) as CardFont[]).map(k => [k, CARD_FONTS[k].label] as const)] as const, current.font || 'none', v => apply({ font: v === 'none' ? undefined : v as CardFont }))}
      <div style={{ fontSize: '0.72rem', fontWeight: 800, color: 'var(--adm-text-muted)' }}>Comprovante</div>
      <div style={{ borderRadius: 12, overflow: 'hidden', border: '1px solid var(--adm-border)', flexShrink: 0, background: tone.bg }}>
        <ReceiptTop banner={banner} layout={layout} ink={ink} background={base} accent={current.accent || '#D97706'} titleClass={current.font ? CARD_FONTS[current.font].className : undefined} venueName={venueName || 'Seu negócio'} title={label} status="Agendamento confirmado"
          logo={logoUrl} logoBackground={logoBackground} logoBox={current.logoBox !== false} scale={0.75} />
        {/* o resto do comprovante, resumido, para ver o fundo escolhido */}
        <div style={{ padding: '10px 18px 14px', display: 'flex', flexDirection: 'column', gap: 8 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '8px 12px', borderRadius: 10, border: `1px solid ${tone.line}`, color: tone.ink, fontWeight: 800, fontSize: '0.8rem' }}>
            <span>sábado, 16 de janeiro</span><span style={{ fontSize: '1.2rem', color: current.accent || '#D97706' }}>19:00</span>
          </div>
          <div style={{ fontSize: '0.68rem', color: tone.muted }}>Cliente<div style={{ fontSize: '0.84rem', fontWeight: 800, color: tone.ink }}>Nome do cliente</div></div>
        </div>
      </div>
      <Slider label={tone.dark ? 'Escurecer a imagem' : 'Clarear a imagem'} value={dimOf(current)} min={0} max={80} step={5} suffix="%" onChange={dim => change({ dim })} onCommit={commit} />
      <div style={{ fontSize: '0.72rem', fontWeight: 800, color: 'var(--adm-text-muted)', marginTop: 4 }}>Na agenda (Programação)</div>
      <PartyBanner title="Nome do cliente" type={label} line={['19:00', venueName].filter(Boolean).join(' · ')} height={120}
        auto={markCoverId(label)} {...agendaLook(current, cover)} />
      <span style={{ fontSize: '0.72rem', color: 'var(--adm-text-muted)' }}>A logo na agenda é escolhida em Agenda, em Configurar agenda.</span>
    </div>
  );
};
