// Desenha a página. É o mesmo desenho no editor, na prévia e no site publicado.
import React, { createContext, useContext, useEffect, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight, Code2, Image as ImageIcon, MapPin, Video } from 'lucide-react';
import { findNode, menuItems, PHOTO_PENDING, TYPE_LABEL, safeHref, sectionDomId, styleFor, videoEmbed, type Device, type PageContent, type PageNode, type Style } from './model';
import { SITE_ICONS } from './icons';
import { loadFont } from './fonts';
import { siteSlugFromHost } from './address';
import './sites.css';

export interface DropMark { id: string; pos: 'before' | 'after' | 'inside' | 'left' | 'right' }
export interface EditApi {
  selectedId: string | null;
  mark: DropMark | null;
  onSelect: (id: string | null) => void;
  onText: (id: string, text: string) => void;
  onDragStart: (e: React.DragEvent, id: string) => void;
  onDragOver: (e: React.DragEvent, n: PageNode) => void;
  onDrop: (e: React.DragEvent) => void;
  onContextMenu: (e: React.MouseEvent, id: string) => void;
}

/** Miniatura e prévia de estilo: desenha sem carregar vídeo, mapa nem formulário de verdade. */
const Frozen = createContext(false);

/** Formulário de enfeite, para a prévia mostrar onde ele fica. */
const FormSketch: React.FC<{ primary: string; radius?: number; note?: string }> = ({ primary, radius, note }) => (
  <div style={{ width: '100%', boxSizing: 'border-box', background: '#FFFFFF', color: '#0F172A', borderRadius: px(radius ?? 16), padding: 28, display: 'flex', flexDirection: 'column', gap: 14, textAlign: 'left', boxShadow: '0 18px 45px rgba(2,6,23,0.18)' }}>
    {['Seu nome', 'WhatsApp', 'Data de interesse'].map(label => (
      <div key={label}><div style={{ fontSize: 13, fontWeight: 700, marginBottom: 6 }}>{label}</div><div style={{ height: 44, borderRadius: 10, border: '1px solid #E2E8F0', background: '#F8FAFC' }} /></div>
    ))}
    <div style={{ background: primary, color: '#FFFFFF', borderRadius: 10, padding: '14px 0', textAlign: 'center', fontWeight: 800 }}>Enviar</div>
    {note && <div style={{ fontSize: 12, color: '#64748B', textAlign: 'center' }}>{note}</div>}
  </div>
);

// no endereço do cliente, o formulário é servido pelo domínio do F5
const formUrl = (slug: string) => `${siteSlugFromHost(window.location.host) ? 'https://sistemaf5.com.br' : ''}/f/${encodeURIComponent(slug)}`;

// atrás de texto, o ícone do fundo de reserva fica clarinho
const PENDING_BACKDROP = PHOTO_PENDING.split(encodeURIComponent('#666666')).join(encodeURIComponent('#D6D6D6'));

const px = (v?: number) => (v === undefined ? undefined : `${v}px`);

const fontStack = (f?: string) => (f ? `'${f.replace(/['";{}]/g, '')}', sans-serif` : undefined);
const padding = (s: Style) => {
  const all = [s.paddingTop ?? s.paddingY, s.paddingRight ?? s.paddingX, s.paddingBottom ?? s.paddingY, s.paddingLeft ?? s.paddingX].map(v => v || 0);
  return all.some(Boolean) ? all.map(v => `${v}px`).join(' ') : undefined;
};
/** Estilo de texto de uma parte (pergunta, resposta, ícone). */
const textCss = (s: Style = {}): React.CSSProperties => ({
  color: s.color, fontFamily: fontStack(s.font), fontSize: px(s.fontSize), fontWeight: s.fontWeight, fontStyle: s.italic ? 'italic' : undefined, textTransform: s.transform,
  lineHeight: s.lineHeight, letterSpacing: px(s.letterSpacing), textAlign: s.textAlign,
  textDecorationLine: [s.underline && 'underline', s.strike && 'line-through'].filter(Boolean).join(' ') || undefined,
});
const BUTTON = { sm: '9px 16px', md: '13px 26px', lg: '18px 40px' };

const boxStyle = (s: Style): React.CSSProperties => ({
  marginTop: px(s.marginTop), marginBottom: px(s.marginBottom), marginLeft: px(s.marginLeft), marginRight: px(s.marginRight), fontFamily: fontStack(s.font),
  fontStyle: s.italic ? 'italic' : undefined, textTransform: s.transform, lineHeight: s.lineHeight, letterSpacing: px(s.letterSpacing), fontWeight: s.fontWeight,
  textDecorationLine: [s.underline && 'underline', s.strike && 'line-through'].filter(Boolean).join(' ') || undefined, color: s.color, textAlign: s.textAlign,
  width: s.width ? `${s.width}%` : undefined, borderRadius: px(s.radius), boxSizing: 'border-box',
  boxShadow: s.shadow ? '0 18px 45px rgba(2,6,23,0.16)' : undefined, minWidth: 0,
});

/** Texto que se edita no próprio lugar (só texto puro). */
const Editable: React.FC<{ tag: 'h2' | 'p' | 'span'; n: PageNode; edit?: EditApi; style: React.CSSProperties }> = ({ tag, n, edit, style }) => {
  const [writing, setWriting] = useState(false);
  const Tag = tag;
  return (
    <Tag style={{ margin: 0, whiteSpace: 'pre-wrap', overflowWrap: 'anywhere', outline: 'none', ...style }}
      contentEditable={writing} suppressContentEditableWarning
      onDoubleClick={edit ? (e: React.MouseEvent<HTMLElement>) => { setWriting(true); const el = e.currentTarget; window.setTimeout(() => el.focus(), 0); } : undefined}
      onBlur={edit ? (e: React.FocusEvent<HTMLElement>) => { setWriting(false); edit.onText(n.id, e.currentTarget.innerText.replace(/\n$/, '')); } : undefined}>
      {n.props.text}
    </Tag>
  );
};

/**
 * Código colado pelo cliente (pixel, etiqueta, widget). Só roda no endereço próprio do site, que é outra origem:
 * no sistema, na prévia e no link de teste ele leria o login de quem abrisse a página.
 */
const CustomCode: React.FC<{ code: string }> = ({ code }) => {
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = box.current;
    if (!el || !siteSlugFromHost(window.location.host)) return;
    el.replaceChildren(document.createRange().createContextualFragment(code));
    return () => el.replaceChildren();
  }, [code]);
  return <div ref={box} style={{ display: 'none' }} />;
};

const Carousel: React.FC<{ images: string[]; height: number; radius?: number; auto: boolean }> = ({ images, height, radius, auto }) => {
  const [index, setIndex] = useState(0);
  const total = images.length;
  useEffect(() => {
    if (!auto || total < 2 || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const t = window.setInterval(() => setIndex(i => (i + 1) % total), 4500);
    return () => window.clearInterval(t);
  }, [auto, total]);
  const at = total ? index % total : 0;
  return (
    <div style={{ position: 'relative', height, borderRadius: px(radius), overflow: 'hidden', width: '100%' }}>
      {images.map((src, i) => <img key={src + i} src={src} alt="" loading="lazy" style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', objectFit: 'cover', opacity: i === at ? 1 : 0, transition: 'opacity .7s ease' }} />)}
      {total > 1 && [['Anterior', -1, ChevronLeft] as const, ['Próxima', 1, ChevronRight] as const].map(([label, d, Icon]) => (
        <button key={label} type="button" aria-label={label} onClick={() => setIndex((at + d + total) % total)} className="f5p-arrow" style={{ [d < 0 ? 'left' : 'right']: 10 }}><Icon size={18} /></button>
      ))}
    </div>
  );
};

const Empty: React.FC<{ icon: typeof ImageIcon; label: string; height?: number }> = ({ icon: Icon, label, height = 160 }) => (
  <div style={{ height, width: '100%', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 8, borderRadius: 12, border: '1.5px dashed #CBD5E1', color: '#64748B', background: '#F8FAFC', fontSize: 13 }}>
    <Icon size={22} />{label}
  </div>
);

const Element: React.FC<{ n: PageNode; s: Style; content: PageContent; edit?: EditApi }> = ({ n, s, content, edit }) => {
  const p = n.props;
  const primary = content.settings.primary;
  const frozen = useContext(Frozen);
  // para quem visita, o que ficou sem preencher simplesmente não aparece
  const visitor = !edit && !frozen;
  const font: React.CSSProperties = { fontSize: px(s.fontSize), fontWeight: s.fontWeight };
  switch (n.type) {
    case 'heading': return <Editable tag="h2" n={n} edit={edit} style={{ ...font, lineHeight: s.lineHeight ?? 1.18 }} />;
    case 'text': return <Editable tag="p" n={n} edit={edit} style={{ ...font, lineHeight: s.lineHeight ?? 1.6 }} />;
    case 'button': {
      const outline = p.variant === 'outline';
      const color = s.background || primary;
      return (
        <a href={safeHref(p.href)} target={p.newTab ? '_blank' : undefined} rel={p.newTab ? 'noopener noreferrer' : undefined} onClick={edit ? e => e.preventDefault() : undefined}
          style={{ display: p.full ? 'flex' : 'inline-flex', width: p.full ? '100%' : undefined, alignItems: 'center', justifyContent: 'center', boxSizing: 'border-box', height: s.height ? '100%' : undefined, padding: BUTTON[p.size || 'md'], borderRadius: px(s.radius), background: outline ? 'transparent' : color, border: `2px solid ${color}`, color: s.color || (outline ? color : '#FFFFFF'), textDecoration: 'none', textAlign: 'center', ...font, fontWeight: s.fontWeight || 700 }}>
          <Editable tag="span" n={n} edit={edit} style={{}} />
        </a>
      );
    }
    case 'image': return p.src ? <img src={p.src} alt={p.alt || ''} loading="lazy" style={{ width: '100%', display: 'block', borderRadius: px(s.radius), height: s.height ? '100%' : p.height ? px(p.height) : 'auto', objectFit: p.fit || 'cover', objectPosition: p.fit ? (s.textAlign === 'right' ? 'right' : s.textAlign === 'center' ? 'center' : 'left') : undefined }} /> : visitor ? null : <Empty icon={ImageIcon} label="Escolha uma imagem" />;
    case 'video': {
      const v = videoEmbed(p.url);
      if (frozen) return <Empty icon={Video} label="Vídeo" />;
      if (v.embed) return <iframe title="Vídeo" src={v.embed} allow="encrypted-media; picture-in-picture" allowFullScreen loading="lazy" style={{ width: '100%', aspectRatio: '16 / 9', border: 0, borderRadius: px(s.radius), pointerEvents: edit ? 'none' : undefined }} />;
      return v.file ? <video src={v.file} controls style={{ width: '100%', borderRadius: px(s.radius) }} /> : visitor ? null : <Empty icon={Video} label="Cole o link do YouTube ou Vimeo" />;
    }
    case 'icon': { const I = SITE_ICONS[p.icon || 'star'] || SITE_ICONS.star; return <I size={s.fontSize || 40} color={s.color || primary} />; }
    case 'list': {
      const I = SITE_ICONS[p.icon || 'check'] || SITE_ICONS.check;
      return (
        <ul style={{ listStyle: 'none', margin: 0, padding: 0, display: 'flex', flexDirection: 'column', gap: px(s.gap), textAlign: 'left', ...font }}>
          {(p.items || []).map((it, i) => <li key={i} style={{ display: 'flex', alignItems: 'flex-start', gap: 10 }}><I size={s.parts?.icon?.fontSize || (s.fontSize || 16) + 2} color={s.parts?.icon?.color || primary} style={{ flexShrink: 0, marginTop: 2 }} /><span>{it.title}</span></li>)}
        </ul>
      );
    }
    case 'divider': return <hr style={{ border: 0, borderTop: `${s.borderWidth || 1}px solid ${s.borderColor || '#E2E8F0'}`, margin: 0, width: '100%' }} />;
    case 'spacer': return <div style={{ height: p.height || 40 }} />;
    case 'carousel': {
      const images = (p.items || []).map(i => i.src).filter(Boolean) as string[];
      return images.length ? <Carousel images={images} height={p.height || 380} radius={s.radius} auto={visitor} /> : visitor ? null : <Empty icon={ImageIcon} label="Adicione fotos ao carrossel" height={200} />;
    }
    case 'map': return p.address && !frozen ? <iframe title="Mapa" src={`https://www.google.com/maps?q=${encodeURIComponent(p.address)}&output=embed`} loading="lazy" style={{ width: '100%', height: p.height || 320, border: 0, borderRadius: px(s.radius), pointerEvents: edit ? 'none' : undefined }} /> : visitor ? null : <Empty icon={MapPin} label={p.address || 'Informe o endereço'} />;
    case 'form': return p.formSlug && !frozen
      ? <iframe title="Formulário" src={formUrl(p.formSlug)} style={{ width: '100%', height: p.height || 620, border: 0, borderRadius: px(s.radius), background: '#fff', pointerEvents: edit ? 'none' : undefined }} />
      : visitor ? null : <FormSketch primary={primary} radius={s.radius} note={frozen ? undefined : 'Escolha o formulário que recebe os contatos'} />;
    case 'code': return <Empty icon={Code2} label={p.code ? 'Código HTML (invisível no site)' : 'Cole o código no painel'} height={56} />;
    case 'menu': {
      const links = menuItems(content, n).map(it => ({ it, to: findNode(content.nodes, it.src || null) })).filter(x => x.to);
      if (!links.length) return visitor ? null : <Empty icon={ImageIcon} label="Dê nome aos containers para montar o menu" height={48} />;
      return (
        <nav style={{ display: 'flex', flexWrap: 'wrap', gap: px(s.gap), justifyContent: s.textAlign === 'right' ? 'flex-end' : s.textAlign === 'left' ? 'flex-start' : 'center', ...font }}>
          {links.map(({ it, to }) => <a key={it.src} href={`#${sectionDomId(to!)}`} style={{ color: 'inherit', textDecoration: 'none' }}
            onClick={e => { e.preventDefault(); if (!edit) document.getElementById(sectionDomId(to!))?.scrollIntoView({ behavior: 'smooth', block: 'start' }); }}>{it.title}</a>)}
        </nav>
      );
    }
    case 'faq': return (
      <div style={{ display: 'flex', flexDirection: 'column', gap: 10, textAlign: 'left', width: '100%' }}>
        {(p.items || []).map((it, i) => (
          <details key={i} style={{ border: `1px solid ${s.parts?.box?.borderColor || 'rgba(148,163,184,0.35)'}`, background: s.parts?.box?.background, borderRadius: px(s.parts?.box?.radius ?? 12), padding: '14px 16px' }}>
            <summary style={{ cursor: 'pointer', fontWeight: 700 }}>{it.title}</summary>
            <p style={{ margin: '10px 0 0', ...textCss(s.parts?.answer), lineHeight: s.parts?.answer?.lineHeight ?? 1.6 }}>{it.text}</p>
          </details>
        ))}
      </div>
    );
    default: return null;
  }
};

const CodeSlot: React.FC<{ code: string }> = ({ code }) => (useContext(Frozen) || !code ? null : <CustomCode code={code} />);

const NodeView: React.FC<{ n: PageNode; device: Device; content: PageContent; edit?: EditApi; depth?: number; pair?: { gap: number; keep: boolean } }> = ({ n, device, content, edit, depth = 0, pair }) => {
  const s = styleFor(n, device);
  if (s.hidden && !edit) return null;
  // no site, o código não tem aparência nem ocupa espaço; miniaturas não o executam
  if (n.type === 'code' && !edit) return <CodeSlot code={n.props.code || ''} />;
  const selected = edit?.selectedId === n.id;
  const mark = edit?.mark?.id === n.id ? edit.mark.pos : null;
  const editProps = edit ? {
    'data-node': n.id,
    'data-tag': n.name || (n.type === 'container' ? (depth ? 'Bloco' : 'Container') : TYPE_LABEL[n.type]),
    draggable: true,
    // escrevendo no texto, o arraste é para selecionar letras
    onDragStart: (e: React.DragEvent) => { e.stopPropagation(); if ((document.activeElement as HTMLElement | null)?.isContentEditable) { e.preventDefault(); return; } edit.onDragStart(e, n.id); },
    onDragOver: (e: React.DragEvent) => { e.preventDefault(); e.stopPropagation(); edit.onDragOver(e, n); },
    onDrop: (e: React.DragEvent) => { e.preventDefault(); e.stopPropagation(); edit.onDrop(e); },
    onClick: (e: React.MouseEvent) => { e.stopPropagation(); edit.onSelect(n.id); },
    onContextMenu: (e: React.MouseEvent) => { e.preventDefault(); e.stopPropagation(); edit.onContextMenu(e, n.id); },
  } : {};
  const cls = [edit ? 'f5p-edit' : '', selected ? 'is-selected' : '', mark ? `drop-${mark}` : '', edit && s.hidden ? 'is-hidden' : '', !edit && s.animate ? 'f5p-rise' : ''].filter(Boolean).join(' ') || undefined;
  // blocos: inteiro ou em par; no celular empilham (o par só se mantém quando o container pede)
  const width = n.style.width ?? 100;
  const half = !!pair && width < 100 && (device !== 'mobile' || pair.keep);
  const flex = pair ? (half ? `1 1 calc(${Math.min(60, Math.max(40, width))}% - ${pair.gap / 2}px)` : '1 1 100%') : undefined;

  if (n.type !== 'container') {
    return (
      <div {...editProps} id={n.props.anchor || undefined} className={cls} style={{ ...boxStyle(s), width: boxStyle(s).width || '100%', alignSelf: s.width && s.width < 100 ? (s.textAlign === 'left' ? 'flex-start' : s.textAlign === 'right' ? 'flex-end' : 'center') : undefined, position: 'relative',
        height: px(s.height), padding: padding(s), left: px(s.offsetX), top: px(s.offsetY), zIndex: s.offsetX || s.offsetY || (s.marginTop || 0) < 0 ? 2 : undefined }}>
        <Element n={n} s={s} content={content} edit={edit} />
        {edit && n.props.photoWanted && (n.props.src === PHOTO_PENDING || (n.props.items || []).some(i => i.src === PHOTO_PENDING)) && <span className="f5p-wanted">Foto: {n.props.photoWanted}</span>}
      </div>
    );
  }

  const slides = n.props.bgImages || [];
  const image = s.bgImage;
  // foto de fundo que ainda não chegou: fundo de reserva, sem escurecer e com texto escuro para continuar legível
  const pending = image === PHOTO_PENDING;
  return (
    <div {...editProps} id={depth === 0 ? sectionDomId(n) : n.props.anchor || undefined} className={cls}
      style={{
        ...boxStyle(s), width: pair ? undefined : s.width ? `${s.width}%` : '100%', flex, position: 'relative', display: 'flex', justifyContent: 'center', alignSelf: s.width && !pair ? 'center' : undefined,
        minHeight: px(s.minHeight), padding: padding(s),
        // só recorta quando há fotos passando: elemento deslocado pode sair da caixa
        overflow: slides.length ? 'hidden' : undefined,
        ...(pending ? { color: '#0F172A' } : {}),
        background: pending ? `#EEEEEE url("${PENDING_BACKDROP}") center / auto 340px no-repeat` : image ? `url("${image.replace(/["\\]/g, '')}") center / cover` : s.background2 ? `linear-gradient(135deg, ${s.background || '#000000'}, ${s.background2})` : s.background,
        border: s.borderWidth ? `${s.borderWidth}px solid ${s.borderColor || '#E2E8F0'}` : undefined,
        ...(depth === 0 && s.sticky && !edit ? { position: 'sticky', top: 0, zIndex: 30 } : {}),
      }}>
      {slides.length > 0 && <div style={{ position: 'absolute', inset: 0 }}>{slides.map((src, i) => <img key={src + i} src={src} alt="" className="f5p-slide" style={{ animationDelay: `${i * 5}s`, animationDuration: `${slides.length * 5}s`, opacity: slides.length === 1 ? 1 : undefined, animationName: slides.length === 1 ? 'none' : undefined }} />)}</div>}
      {(image || slides.length > 0) && !pending && !!s.overlay && <div style={{ position: 'absolute', inset: 0, background: `rgba(2,6,23,${s.overlay / 100})` }} />}
      {edit && n.props.photoWanted && (pending || slides.includes(PHOTO_PENDING)) && <span className="f5p-wanted">Foto: {n.props.photoWanted}</span>}
      <div style={{
        position: 'relative', display: 'flex', width: '100%', maxWidth: s.boxed ? px(s.maxWidth || 1100) : undefined, margin: s.boxed ? '0 auto' : undefined,
        ...(depth === 0
          ? { flexDirection: 'row', flexWrap: 'wrap', alignContent: s.justify || 'flex-start', alignItems: 'stretch' }
          : { flexDirection: 'column', justifyContent: s.justify || 'flex-start', alignItems: s.align || 'stretch' }),
        gap: px(s.gap),
      }}>
        {(n.children || []).map(c => <NodeView key={c.id} n={c} device={device} content={content} edit={edit} depth={depth + 1} pair={depth === 0 ? { gap: s.gap || 0, keep: n.mobile?.direction === 'row' } : undefined} />)}
        {edit && !n.children?.length && <div className="f5p-hole">{depth === 0 ? 'Solte um bloco aqui' : 'Solte um elemento aqui'}</div>}
      </div>
    </div>
  );
};

const fontsOf = (list: PageNode[]): string[] => list.flatMap(n => [...[n.style.font, n.tablet?.font, n.mobile?.font, ...Object.values(n.style.parts || {}).map(p => p.font)].filter(Boolean) as string[], ...fontsOf(n.children || [])]);

export const PageRenderer: React.FC<{ content: PageContent; device: Device; edit?: EditApi; frozen?: boolean }> = ({ content, device, edit, frozen = false }) => {
  const { font, background, textColor } = content.settings;
  // carrega a fonte da página e as escolhidas em cada item (uma a uma: nem todas têm todos os pesos)
  const fonts = Array.from(new Set([font, ...fontsOf(content.nodes)])).join('|');
  useEffect(() => {
    fonts.split('|').forEach(loadFont);
  }, [fonts]);
  return (
    <div className="f5p-page" style={{ fontFamily: `'${font}', sans-serif`, background, color: textColor, minHeight: '100%' }}>
      <Frozen.Provider value={frozen}>{content.nodes.map(n => <NodeView key={n.id} n={n} device={device} content={content} edit={edit} />)}</Frozen.Provider>
    </div>
  );
};
