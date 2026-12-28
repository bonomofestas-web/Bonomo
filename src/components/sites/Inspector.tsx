// Painel do item selecionado: conteúdo, estilo e avançado.
import React, { useEffect, useRef, useState } from 'react';
import {
  AlignCenter, AlignCenterHorizontal, AlignCenterVertical, AlignEndHorizontal, AlignEndVertical, AlignHorizontalJustifyCenter, AlignJustify, AlignLeft, AlignRight, AlignStartHorizontal, AlignStartVertical,
  ArrowDown, ArrowRight, Bold, ChevronDown, Italic, Strikethrough, Underline, Frame, LayoutTemplate, Link2, Loader2, MousePointerClick, Move, PaintBucket, Plus, Ruler, Settings2, Shapes, SlidersHorizontal, SquareDashed, StretchHorizontal, Trash2, Type, Unlink2, Upload, X,
} from 'lucide-react';
import { toast } from 'sonner';
import { Select, Switch } from '../ui';
import { cloudflareR2Service } from '../../lib/cloudflareR2';
import { styleFor, textRoles, TYPE_LABEL, type Device, type Item, type Level, type PageNode, type Props, type Style } from './model';
import { SITE_ICONS } from './icons';
import { FONT_WEIGHTS, FONTS, loadFont, WEIGHT_NAMES } from './fonts';

export interface FormChoice { slug: string; name: string }
interface Shared { folder: string }

export const Field: React.FC<{ label: string; children: React.ReactNode }> = ({ label, children }) => <div className="f5b-field"><span>{label}</span>{children}</div>;

export const Color: React.FC<{ label: string; value?: string; onChange: (v: string | undefined) => void }> = ({ label, value, onChange }) => (
  <div className="f5b-color">
    <span>{label}</span>
    <code>{value || 'Padrão'}</code>
    {value && <button type="button" className="f5b-icon" aria-label={`Limpar ${label}`} onClick={() => onChange(undefined)}><X size={13} /></button>}
    <input type="color" aria-label={label} value={value || '#ffffff'} onChange={e => onChange(e.target.value)} />
  </div>
);

/** Parte do painel que abre e fecha. */
export const Section: React.FC<{ title: string; icon: typeof Type; closed?: boolean; children: React.ReactNode }> = ({ title, icon: Icon, closed, children }) => (
  <details className="f5b-sec" open={!closed}>
    <summary><Icon size={15} />{title}<ChevronDown size={14} className="f5b-chevron" /></summary>
    <div>{children}</div>
  </details>
);

/** Lista de fontes, cada nome escrito na própria fonte. */
export const FontPicker: React.FC<{ value: string; empty?: string; onChange: (v: string) => void }> = ({ value, empty, onChange }) => {
  const [open, setOpen] = useState(false);
  useEffect(() => { if (open) FONTS.forEach(loadFont); else if (value) loadFont(value); }, [open, value]);
  return (
    <Field label="Fonte">
      <button type="button" className="f5b-btn f5b-font-current" aria-expanded={open} style={{ fontFamily: value ? `'${value}'` : undefined }} onClick={() => setOpen(o => !o)}>{value || empty}<ChevronDown size={14} /></button>
      {open && (
        <div className="f5b-fonts">
          {[...(empty ? [''] : []), ...FONTS].map(f => <button key={f || 'none'} type="button" aria-pressed={value === f} style={{ fontFamily: f ? `'${f}'` : undefined }} onClick={() => { onChange(f); setOpen(false); }}>{f || empty}</button>)}
        </div>
      )}
    </Field>
  );
};

/** Caixa de número com setinhas; vazia volta ao automático. */
const Num: React.FC<{ label: string; value?: number; step?: number; start?: number; placeholder?: string; onChange: (v: number | undefined) => void }> = ({ label, value, step = 1, start, placeholder = 'auto', onChange }) => {
  // enquanto digita vale o texto do campo; vazio, mostra o valor que a página já usa, para as setinhas partirem dele
  const [draft, setDraft] = useState<string | null>(null);
  return (
    <label className="f5b-field" style={{ flex: 1, minWidth: 0 }}>
      <span>{label}</span>
      <input className="f5b-input" type="number" step={step} value={draft ?? value ?? start ?? ''} placeholder={placeholder} onBlur={() => setDraft(null)}
        onChange={e => { setDraft(e.target.value); onChange(e.target.value === '' || Number.isNaN(Number(e.target.value)) ? undefined : Number(e.target.value)); }} />
    </label>
  );
};

const SIDES = [['Top', 'Cima'], ['Right', 'Direita'], ['Bottom', 'Baixo'], ['Left', 'Esquerda']] as const;

/** Os quatro lados, como no Elementor: juntos (corrente ligada) ou um de cada vez. */
const Sides: React.FC<{ label: string; prefix: 'padding' | 'margin'; s: Style; onStyle: (patch: Partial<Style>) => void }> = ({ label, prefix, s, onStyle }) => {
  const get = (side: string): number | undefined => {
    const own = s[`${prefix}${side}` as keyof Style] as number | undefined;
    if (own !== undefined || prefix === 'margin') return own;
    return side === 'Top' || side === 'Bottom' ? s.paddingY : s.paddingX;
  };
  const values = SIDES.map(([side]) => get(side));
  const [linked, setLinked] = useState(() => values.every(v => v === values[0]));
  const set = (side: string, v: number | undefined) => onStyle(Object.fromEntries((linked ? SIDES.map(x => x[0]) : [side]).map(x => [`${prefix}${x}`, v ?? 0])) as Partial<Style>);
  return (
    <div className="f5b-field">
      <span>{label} (px)</span>
      <div className="f5b-sides">
        {SIDES.map(([side, name], i) => (
          <label key={side}>
            <input className="f5b-input" type="number" aria-label={`${label}: ${name}`} value={values[i] ?? ''} placeholder="0" onChange={e => set(side, e.target.value === '' ? undefined : Number(e.target.value))} />
            <small>{name}</small>
          </label>
        ))}
        <button type="button" className="f5b-btn" aria-pressed={linked} title={linked ? 'Os quatro lados mudam juntos' : 'Cada lado separado'} aria-label="Ligar os lados" onClick={() => setLinked(l => !l)}>{linked ? <Link2 size={13} /> : <Unlink2 size={13} />}</button>
      </div>
    </div>
  );
};

const Choice: React.FC<{ label: string; value: string; options: Array<[string, React.ReactNode, string?]>; onChange: (v: string) => void }> = ({ label, value, options, onChange }) => (
  <Field label={label}>
    <div className="f5b-seg">
      {options.map(([id, content, title]) => <button key={id} type="button" title={title} aria-label={title} aria-pressed={value === id} onClick={() => onChange(id)}>{content}</button>)}
    </div>
  </Field>
);

/** Envia imagens para a pasta de sites do workspace. */
export const Upload1: React.FC<Shared & { label: string; multiple?: boolean; onDone: (urls: string[]) => void }> = ({ folder, label, multiple, onDone }) => {
  const ref = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const send = async (files: FileList | null) => {
    if (!files?.length) return;
    setBusy(true);
    try {
      const urls: string[] = [];
      for (const f of Array.from(files).slice(0, 12)) urls.push(await cloudflareR2Service.uploadFile(f, folder));
      onDone(urls);
    } catch { toast.error('Não foi possível enviar a imagem.'); }
    finally { setBusy(false); }
  };
  return (
    <>
      <button type="button" className="f5b-btn" disabled={busy} onClick={() => ref.current?.click()}>{busy ? <Loader2 size={14} className="animate-spin" /> : <Upload size={14} />} {label}</button>
      <input ref={ref} type="file" accept="image/png,image/jpeg,image/webp" multiple={multiple} hidden onChange={e => { void send(e.target.files); e.target.value = ''; }} />
    </>
  );
};

const Photos: React.FC<Shared & { urls: string[]; onChange: (urls: string[]) => void }> = ({ folder, urls, onChange }) => (
  <>
    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 6 }}>
      {urls.map((src, i) => (
        <div key={src + i} style={{ position: 'relative', aspectRatio: '1', borderRadius: 8, overflow: 'hidden' }}>
          <img src={src} alt={`Foto ${i + 1}`} style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
          <button type="button" aria-label="Remover foto" onClick={() => onChange(urls.filter((_, at) => at !== i))} style={{ position: 'absolute', top: 3, right: 3, border: 0, borderRadius: 5, background: 'rgba(2,6,23,.7)', color: '#fff', display: 'flex', padding: 3, cursor: 'pointer' }}><Trash2 size={11} /></button>
        </div>
      ))}
    </div>
    <Upload1 folder={folder} label="Adicionar fotos" multiple onDone={added => onChange([...urls, ...added].slice(0, 12))} />
  </>
);

const IconPicker: React.FC<{ value?: string; onChange: (v: string) => void }> = ({ value, onChange }) => (
  <Field label="Ícone">
    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(6, 1fr)', gap: 4 }}>
      {Object.entries(SITE_ICONS).map(([id, I]) => <button key={id} type="button" className="f5b-btn" aria-label={id} aria-pressed={value === id} onClick={() => onChange(id)} style={{ padding: 6 }}><I size={15} /></button>)}
    </div>
  </Field>
);

/** Controles de texto, usados pelo elemento, por cada parte dele e pelas partes de um container. */
const Typo: React.FC<{ s: Style; onStyle: (patch: Partial<Style>) => void; pageFont: string; start: number; heading?: boolean; align?: boolean }> = ({ s, onStyle, pageFont, start, heading, align }) => (
  <>
    <FontPicker value={s.font || ''} empty="A mesma de onde está" onChange={font => onStyle({ font: font || undefined })} />
    <div className="f5b-row" style={{ flexWrap: 'nowrap', alignItems: 'flex-end' }}>
      <Num label="Tamanho (px)" value={s.fontSize} start={start} onChange={v => onStyle({ fontSize: v })} />
      <div className="f5b-field" style={{ flex: 1.4, minWidth: 0 }}>
        <span>Grossura</span>
        <Select value={String(s.fontWeight || '')} onChange={e => onStyle({ fontWeight: Number(e.target.value) || undefined })}>
          <option value="">Padrão</option>
          {(FONT_WEIGHTS[s.font || pageFont]?.[0] || [400, 700]).map(w => <option key={w} value={String(w)}>{w} {WEIGHT_NAMES[w]}</option>)}
        </Select>
      </div>
    </div>
    <div className="f5b-field">
      <span>Formato</span>
      <div className="f5b-seg">
        <button type="button" title="Negrito" aria-label="Negrito" aria-pressed={(s.fontWeight || 0) >= 700} onClick={() => onStyle({ fontWeight: (s.fontWeight || 0) >= 700 ? 400 : 700 })}><Bold size={15} /></button>
        <button type="button" title="Itálico" aria-label="Itálico" aria-pressed={!!s.italic} onClick={() => onStyle({ italic: !s.italic })}><Italic size={15} /></button>
        <button type="button" title="Sublinhado" aria-label="Sublinhado" aria-pressed={!!s.underline} onClick={() => onStyle({ underline: !s.underline })}><Underline size={15} /></button>
        <button type="button" title="Riscado" aria-label="Riscado" aria-pressed={!!s.strike} onClick={() => onStyle({ strike: !s.strike })}><Strikethrough size={15} /></button>
      </div>
    </div>
    <Choice label="Letras" value={s.transform || ''} options={[['', 'Como escrito'], ['uppercase', 'AA', 'Tudo maiúsculo'], ['lowercase', 'aa', 'Tudo minúsculo'], ['capitalize', 'Aa', 'Iniciais maiúsculas']]} onChange={v => onStyle({ transform: (v || undefined) as Style['transform'] })} />
    <div className="f5b-row" style={{ flexWrap: 'nowrap', alignItems: 'flex-end' }}>
      <Num label="Altura da linha" value={s.lineHeight} step={0.1} start={heading ? 1.2 : 1.6} onChange={v => onStyle({ lineHeight: v })} />
      <Num label="Entre letras (px)" value={s.letterSpacing} step={0.5} start={0} onChange={v => onStyle({ letterSpacing: v })} />
    </div>
    {align && <Choice label="Alinhamento" value={s.textAlign || ''} options={[['left', <AlignLeft key="l" size={14} />, 'À esquerda'], ['center', <AlignCenter key="c" size={14} />, 'Ao centro'], ['right', <AlignRight key="r" size={14} />, 'À direita'], ['justify', <AlignJustify key="j" size={14} />, 'Justificado']]} onChange={v => onStyle({ textAlign: v as Style['textAlign'] })} />}
    <Color label="Cor do texto" value={s.color} onChange={v => onStyle({ color: v })} />
  </>
);

interface InspectorProps extends Shared {
  node: PageNode; device: Device; tab: 'content' | 'style' | 'advanced'; forms: FormChoice[];
  onProps: (p: Partial<Props>) => void; onStyle: (s: Partial<Style>) => void; onName: (name: string) => void; onClearDevice: () => void;
  level: Level; canBeside: boolean; paired: boolean; onAddBlock: (side: 'right' | 'after') => void;
  sections: Array<{ id: string; label: string }>; menu: Item[];
  parentGap?: number; onParentGap: (gap: number) => void; pageFont: string;
  onStyleMany: (ids: string[], patch: Partial<Style>) => void;
}

export const Inspector: React.FC<InspectorProps> = ({ node, device, tab, forms, folder, onProps, onStyle, onName, onClearDevice, level, canBeside, paired, onAddBlock, sections, menu, parentGap, onParentGap, pageFont, onStyleMany }) => {
  const p = node.props;
  const s = styleFor(node, device);
  const isBox = node.type === 'container';
  const text = (label: string, key: 'text' | 'href' | 'url' | 'address' | 'alt' | 'anchor', placeholder?: string, long?: boolean) => (
    <Field label={label}>
      {long
        ? <textarea className="f5b-input" rows={4} value={p[key] || ''} placeholder={placeholder} onChange={e => onProps({ [key]: e.target.value })} />
        : <input className="f5b-input" value={p[key] || ''} placeholder={placeholder} onChange={e => onProps({ [key]: e.target.value })} />}
    </Field>
  );
  const items = p.items || [];
  const setItem = (i: number, patch: Partial<Item>) => onProps({ items: items.map((it, at) => (at === i ? { ...it, ...patch } : it)) });
  const itemEditor = (withText: boolean) => (
    <>
      {items.map((it, i) => (
        <div key={i} style={{ display: 'flex', flexDirection: 'column', gap: 5 }}>
          <div className="f5b-row" style={{ flexWrap: 'nowrap' }}>
            <input className="f5b-input" aria-label={`Item ${i + 1}`} value={it.title || ''} onChange={e => setItem(i, { title: e.target.value })} />
            <button type="button" className="f5b-icon" aria-label="Remover item" onClick={() => onProps({ items: items.filter((_, at) => at !== i) })}><Trash2 size={13} /></button>
          </div>
          {withText && <textarea className="f5b-input" aria-label={`Resposta ${i + 1}`} rows={2} value={it.text || ''} onChange={e => setItem(i, { text: e.target.value })} />}
        </div>
      ))}
      <button type="button" className="f5b-btn" onClick={() => onProps({ items: [...items, { title: 'Novo item', text: withText ? 'Resposta.' : undefined }] })}><Plus size={14} /> Adicionar item</button>
    </>
  );

  const title = level === 'container' ? 'Container' : level === 'block' ? 'Bloco' : TYPE_LABEL[node.type];
  const deviceNote = device !== 'desktop' && (
    <div className="f5b-note">
      <span>Ajustando só {device === 'tablet' ? 'o tablet' : 'o celular'}.</span>
      <button type="button" className="f5b-btn" onClick={onClearDevice}>Voltar ao ajuste automático</button>
    </div>
  );
  const align = (label: string) => (
    <Choice label={label} value={s.textAlign || ''} options={[['left', <AlignLeft key="l" size={14} />, 'À esquerda'], ['center', <AlignCenter key="c" size={14} />, 'Ao centro'], ['right', <AlignRight key="r" size={14} />, 'À direita']]} onChange={v => onStyle({ textAlign: v as Style['textAlign'] })} />
  );

  if (tab === 'content') {
    return (
      <>
        {isBox && (
          <Section title={title} icon={LayoutTemplate}>
            <Field label="Nome"><input className="f5b-input" value={node.name || ''} placeholder={title} maxLength={40} onChange={e => onName(e.target.value)} /></Field>
            {level === 'container' && <Choice label="Largura" value={s.boxed ? 'boxed' : 'full'} options={[['full', <><StretchHorizontal size={14} /> Tela inteira</>], ['boxed', <><AlignHorizontalJustifyCenter size={14} /> Centralizado</>]]} onChange={v => onStyle({ boxed: v === 'boxed' })} />}
            <Choice label="Posição do conteúdo" value={s.justify || 'flex-start'} options={[['flex-start', <AlignStartHorizontal key="t" size={15} />, 'No topo'], ['center', <AlignCenterHorizontal key="m" size={15} />, 'No meio'], ['flex-end', <AlignEndHorizontal key="b" size={15} />, 'Na base']]} onChange={v => onStyle({ justify: v as Style['justify'] })} />
            {level === 'block' && <Choice label="Alinhamento dos itens" value={s.align || 'stretch'} options={[['stretch', <StretchHorizontal key="s" size={15} />, 'Esticar'], ['flex-start', <AlignStartVertical key="i" size={15} />, 'No início'], ['center', <AlignCenterVertical key="c" size={15} />, 'No centro'], ['flex-end', <AlignEndVertical key="f" size={15} />, 'No fim']]} onChange={v => onStyle({ align: v as Style['align'] })} />}
            <div className="f5b-row">
              {level === 'block' && <button type="button" className="f5b-btn" disabled={!canBeside} title={canBeside ? undefined : 'São no máximo 2 blocos lado a lado'} onClick={() => onAddBlock('right')}><ArrowRight size={14} /> Bloco ao lado</button>}
              <button type="button" className="f5b-btn" onClick={() => onAddBlock('after')}><ArrowDown size={14} /> Bloco abaixo</button>
            </div>
          </Section>
        )}
        {!isBox && node.type !== 'spacer' && (
        <Section title={title} icon={SlidersHorizontal}>
        {node.type === 'menu' && (
          <>
            <span className="f5b-hint">Escolha os containers que aparecem no menu. O clique rola a página até ele.</span>
            {sections.map(sec => {
              const chosen = menu.find(i => i.src === sec.id);
              return (
                <div key={sec.id} style={{ display: 'flex', flexDirection: 'column', gap: 5 }}>
                  <Switch checked={!!chosen} label={sec.label} onChange={e => onProps({ items: sections.flatMap(x => (x.id === sec.id ? (e.target.checked ? [{ title: x.label, src: x.id }] : []) : menu.filter(i => i.src === x.id))) })} />
                  {chosen && <input className="f5b-input" aria-label={`Texto no menu para ${sec.label}`} value={chosen.title || ''} maxLength={30} onChange={e => onProps({ items: menu.map(i => (i.src === sec.id ? { ...i, title: e.target.value } : i)) })} />}
                </div>
              );
            })}
          </>
        )}
        {(node.type === 'heading' || node.type === 'text') && text('Texto', 'text', undefined, true)}
        {node.type === 'button' && (
          <>
            {text('Título do botão', 'text')}
            {text('Link do botão', 'href', '#formulario ou https://')}
            <div className="f5b-row">
              <button type="button" className="f5b-btn" onClick={() => onProps({ href: '#formulario' })}>Ir ao formulário</button>
              <button type="button" className="f5b-btn" onClick={() => onProps({ href: 'https://wa.me/55', newTab: true })}>WhatsApp</button>
            </div>
            <Switch checked={!!p.newTab} onChange={e => onProps({ newTab: e.target.checked })} label="Abrir em nova aba" />
            <Choice label="Tamanho" value={p.size || 'md'} options={[['sm', 'Pequeno'], ['md', 'Médio'], ['lg', 'Grande']]} onChange={v => onProps({ size: v as Props['size'] })} />
            <Switch checked={!!p.full} onChange={e => onProps({ full: e.target.checked })} label="Ocupar todo o espaço do bloco" />
            {!p.full && align('Posição')}
          </>
        )}
        {node.type === 'image' && (
          <>
            {p.src && <img src={p.src} alt="" style={{ width: '100%', borderRadius: 8, maxHeight: 160, objectFit: 'contain', background: 'var(--adm-bg-input)' }} />}
            <Upload1 folder={folder} label={p.src ? 'Trocar imagem' : 'Enviar imagem'} onDone={([src]) => onProps({ src })} />
            {text('Descrição da imagem', 'alt', 'Para quem não enxerga a foto')}
          </>
        )}
        {node.type === 'video' && text('Link do vídeo', 'url', 'YouTube, Vimeo ou arquivo .mp4')}
        {node.type === 'icon' && <IconPicker value={p.icon} onChange={icon => onProps({ icon })} />}
        {node.type === 'list' && <>{itemEditor(false)}<IconPicker value={p.icon} onChange={icon => onProps({ icon })} /></>}
        {node.type === 'faq' && itemEditor(true)}
        {node.type === 'carousel' && <Photos folder={folder} urls={items.map(i => i.src || '').filter(Boolean)} onChange={urls => onProps({ items: urls.map(src => ({ src })) })} />}
        {node.type === 'code' && (
          <>
            <Field label="Código HTML">
              <textarea className="f5b-input" rows={10} spellCheck={false} maxLength={20000} style={{ fontFamily: 'ui-monospace, monospace', fontSize: '.72rem' }} value={p.code || ''} placeholder={'<!-- pixel, etiqueta ou widget -->'} onChange={e => onProps({ code: e.target.value })} />
            </Field>
            <span className="f5b-hint">Não aparece na página. Só roda no endereço próprio do site depois de publicado; no editor, na prévia e no link de teste fica parado.</span>
          </>
        )}
        {node.type === 'map' && text('Endereço', 'address', 'Rua, número, cidade')}
        {node.type === 'form' && (
          <>
            <Field label="Formulário que recebe os contatos">
              <Select value={p.formSlug || ''} onChange={e => onProps({ formSlug: e.target.value })}>
                <option value="">Escolher</option>
                {forms.map(f => <option key={f.slug} value={f.slug}>{f.name}</option>)}
              </Select>
            </Field>
            <span className="f5b-hint">O funil e a etapa são os do formulário, configurados em Origens.{forms.length === 0 ? ' Este negócio ainda não tem formulário.' : ''}</span>
          </>
        )}
        </Section>
        )}
        {node.type === 'spacer' && <div className="f5b-note">A altura do espaço fica em Avançado.</div>}
      </>
    );
  }

  if (tab === 'style' && node.type === 'code') return <div className="f5b-note">O código não aparece na página, então não tem estilo.</div>;
  if (tab === 'advanced' && node.type === 'code') return <Section title="Comportamento" icon={Settings2}><Field label="Nome na janela de camadas"><input className="f5b-input" value={node.name || ''} placeholder={title} onChange={e => onName(e.target.value)} /></Field></Section>;

  if (tab === 'style') {
    const part = (name: string, patch: Partial<Style>) => onStyle({ parts: { ...s.parts, [name]: { ...s.parts?.[name], ...patch } } });
    return (
      <>
        {deviceNote}
        {['heading', 'text', 'button', 'menu', 'list', 'faq'].includes(node.type) && (
        <Section title={node.type === 'faq' ? 'Pergunta' : node.type === 'list' ? 'Texto dos itens' : 'Tipografia'} icon={Type}>
          <Typo key={`${node.id}-${device}`} s={s} onStyle={onStyle} pageFont={pageFont} start={node.type === 'heading' ? 36 : 16} heading={node.type === 'heading'} align={node.type !== 'button'} />
        </Section>
        )}
        {node.type === 'faq' && (
        <>
          <Section title="Resposta" icon={Type}>
            <Typo key={`${node.id}-answer`} s={s.parts?.answer || {}} onStyle={patch => part('answer', patch)} pageFont={s.font || pageFont} start={16} />
          </Section>
          <Section title="Caixa de cada pergunta" icon={Frame}>
            <Color label="Cor de fundo" value={s.parts?.box?.background} onChange={v => part('box', { background: v })} />
            <Color label="Cor da borda" value={s.parts?.box?.borderColor} onChange={v => part('box', { borderColor: v })} />
            <Num label="Cantos" value={s.parts?.box?.radius} start={12} onChange={v => part('box', { radius: v })} />
          </Section>
        </>
        )}
        {node.type === 'list' && (
        <Section title="Ícone dos itens" icon={Shapes}>
          <Color label="Cor do ícone" value={s.parts?.icon?.color} onChange={v => part('icon', { color: v })} />
          <Num label="Tamanho do ícone (px)" value={s.parts?.icon?.fontSize} start={18} onChange={v => part('icon', { fontSize: v })} />
        </Section>
        )}
        {node.type === 'icon' && (
        <Section title="Ícone" icon={Type}>
          <Num label="Tamanho (px)" value={s.fontSize} onChange={v => onStyle({ fontSize: v })} />
          {align('Alinhamento')}
          <Color label="Cor" value={s.color} onChange={v => onStyle({ color: v })} />
        </Section>
        )}
        {node.type === 'divider' && (
        <Section title="Linha" icon={Type}>
          <Color label="Cor da linha" value={s.borderColor} onChange={v => onStyle({ borderColor: v })} />
          <Num label="Espessura" value={s.borderWidth} onChange={v => onStyle({ borderWidth: v })} />
        </Section>
        )}
        {node.type === 'button' && (
          <Section title="Botão" icon={MousePointerClick}>
            <Color label="Cor do botão" value={s.background} onChange={v => onStyle({ background: v })} />
            <Choice label="Modelo" value={p.variant || 'solid'} options={[['solid', 'Preenchido'], ['outline', 'Contorno']]} onChange={v => onProps({ variant: v as Props['variant'] })} />
          </Section>
        )}
        {isBox && (
          <Section title="Fundo" icon={PaintBucket}>
            <Color label="Cor de fundo" value={s.background} onChange={v => onStyle(
              // um bloco que ganha fundo precisa de respiro para o conteúdo não encostar na borda
              v && level === 'block' && !s.paddingX && !s.paddingY && !s.paddingTop && !s.paddingLeft ? { background: v, paddingX: 24, paddingY: 24, radius: s.radius ?? 16 } : { background: v })} />
            <Color label="Segunda cor (degradê)" value={s.background2} onChange={v => onStyle({ background2: v })} />
            <Field label="Imagem de fundo">
              <div className="f5b-row">
                <Upload1 folder={folder} label={s.bgImage ? 'Trocar' : 'Enviar'} onDone={([url]) => onStyle({ bgImage: url })} />
                {s.bgImage && <button type="button" className="f5b-btn" onClick={() => onStyle({ bgImage: undefined })}>Remover</button>}
              </div>
            </Field>
            <Field label="Fundo com fotos passando"><Photos folder={folder} urls={p.bgImages || []} onChange={bgImages => onProps({ bgImages })} /></Field>
            {(s.bgImage || (p.bgImages || []).length > 0) && <Num label="Escurecer o fundo (%)" value={s.overlay} step={5} onChange={v => onStyle({ overlay: v })} />}
          </Section>
        )}
        {['button', 'image', 'video', 'carousel', 'map', 'form'].includes(node.type) || isBox ? (
        <Section title="Bordas e sombra" icon={Frame}>
        {isBox && (
          <>
            <div className="f5b-row" style={{ flexWrap: 'nowrap', alignItems: 'flex-end' }}>
              <Num label="Cantos" value={s.radius} placeholder="0" onChange={v => onStyle({ radius: v })} />
              <Num label="Borda" value={s.borderWidth} placeholder="0" onChange={v => onStyle({ borderWidth: v })} />
            </div>
            {!!s.borderWidth && <Color label="Cor da borda" value={s.borderColor} onChange={v => onStyle({ borderColor: v })} />}
          </>
        )}
        {!isBox && !['spacer', 'divider', 'icon'].includes(node.type) && <Num label="Cantos arredondados" value={s.radius} placeholder="0" onChange={v => onStyle({ radius: v })} />}
        <Switch checked={!!s.shadow} onChange={e => onStyle({ shadow: e.target.checked })} label="Sombra" />
        </Section>
        ) : null}
        {isBox && textRoles(node).map(role => {
          const first = styleFor(role.nodes[0], device);
          const many = (patch: Partial<Style>) => onStyleMany(role.nodes.map(n => n.id), patch);
          return (
            <Section key={role.key} title={role.nodes.length > 1 ? `${role.label} (${role.nodes.length})` : role.label} icon={role.nodes[0].type === 'icon' ? Shapes : Type} closed>
              {role.nodes[0].type === 'icon'
                ? <>
                    <Num label="Tamanho (px)" value={first.fontSize} start={34} onChange={v => many({ fontSize: v })} />
                    <Color label="Cor" value={first.color} onChange={v => many({ color: v })} />
                  </>
                : <Typo key={`${role.nodes[0].id}-${device}`} s={first} onStyle={many} pageFont={s.font || pageFont} start={16} heading={role.nodes[0].type === 'heading'} align={role.nodes[0].type !== 'button'} />}
              {role.nodes[0].type === 'button' && <Color label="Cor do botão" value={first.background} onChange={v => many({ background: v })} />}
            </Section>
          );
        })}
        {node.type === 'spacer' && <div className="f5b-note">O espaço não tem estilo. A altura fica em Avançado.</div>}
      </>
    );
  }

  const ownHeight = ['spacer', 'carousel', 'map', 'form'].includes(node.type);
  return (
    <>
      {deviceNote}
      <Section title="Tamanho" icon={Ruler}>
      <div className="f5b-row" style={{ flexWrap: 'nowrap', alignItems: 'flex-end' }}>
        {ownHeight
          ? <Num label="Altura (px)" value={p.height} step={10} onChange={v => onProps({ height: v })} />
          : <Num label="Altura (px)" value={isBox ? s.minHeight : s.height} step={10} onChange={v => onStyle(isBox ? { minHeight: v } : { height: v })} />}
        {level === 'container'
          ? <Num label="Largura do conteúdo (px)" value={s.boxed ? s.maxWidth : undefined} step={20} placeholder={s.boxed ? '1100' : 'tela'} onChange={v => onStyle(v ? { boxed: true, maxWidth: v } : { boxed: false })} />
          : level === 'block' && !paired
            ? <Num label="Largura (px)" value={s.boxed ? s.maxWidth : undefined} step={20} onChange={v => onStyle(v ? { boxed: true, maxWidth: v } : { boxed: false })} />
            : <Num label="Largura (%)" value={s.width} step={paired && level === 'block' ? 2 : 5} placeholder={level === 'block' ? '50' : '100'} onChange={v => onStyle({ width: v })} />}
      </div>
      {paired && level === 'block' && <span className="f5b-hint">Em par, cada bloco vai de 40% a 60% da linha.</span>}
      </Section>
      <Section title="Espaçamento" icon={SquareDashed}>
      <Sides key={`p-${node.id}-${device}`} label="Preenchimento" prefix="padding" s={s} onStyle={onStyle} />
      <Sides key={`m-${node.id}-${device}`} label="Margem" prefix="margin" s={s} onStyle={onStyle} />
      {isBox && <Num label={level === 'container' ? 'Distância entre os blocos (px)' : 'Distância entre os elementos (px)'} value={s.gap} step={2} placeholder="0" onChange={v => onStyle({ gap: v })} />}
      {level === 'block' && <Num label="Distância entre os blocos (px)" value={parentGap} step={2} placeholder="0" onChange={v => onParentGap(v || 0)} />}
      </Section>
      {!isBox && (
      <Section title="Posição" icon={Move}>
        <div className="f5b-row" style={{ flexWrap: 'nowrap', alignItems: 'flex-end' }}>
          <Num label="Mover para o lado" value={s.offsetX} step={4} placeholder="0" onChange={v => onStyle({ offsetX: v })} />
          <Num label="Mover para baixo" value={s.offsetY} step={4} placeholder="0" onChange={v => onStyle({ offsetY: v })} />
        </div>
      </Section>
      )}
      <Section title="Comportamento" icon={Settings2} closed>
      {level === 'container' && <Switch checked={!!node.style.sticky} onChange={e => onStyle({ sticky: e.target.checked })} label="Fixar no topo ao rolar" />}
      <Switch checked={!!s.hidden} onChange={e => onStyle({ hidden: e.target.checked })} label={`Esconder ${device === 'desktop' ? 'em todos os aparelhos' : device === 'tablet' ? 'no tablet e celular' : 'no celular'}`} />
      <Switch checked={!!node.style.animate} onChange={e => onStyle({ animate: e.target.checked })} label="Aparecer com movimento" />
      {text('Âncora para botões', 'anchor', 'exemplo: precos')}
      {!isBox && <Field label="Nome na janela de camadas"><input className="f5b-input" value={node.name || ''} placeholder={title} onChange={e => onName(e.target.value)} /></Field>}
      </Section>
    </>
  );
};
