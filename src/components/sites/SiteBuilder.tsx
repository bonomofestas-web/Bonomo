// Modo construção: ocupa a tela toda. Painel à esquerda, página ao vivo à direita e camadas flutuando.
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  ArrowDown, ArrowLeft, ArrowUp, BookmarkPlus, ClipboardPaste, Copy, ExternalLink, Eye, History, Image as ImageIcon, LayoutList, Loader2, MapPin, Minus,
  MousePointerClick, Paintbrush, Pencil, Redo2, Smartphone, Sparkles, SquareDashed, Star, Tablet, Text, Trash2, Type, Video, GalleryHorizontal,
  BadgeCheck, BookOpen, CircleDollarSign, CirclePlus, Contrast, FileCog, Hash, Images, LayoutGrid, LayoutTemplate, PaintBucket, PanelBottom, PanelTop, Presentation, Quote, Settings, Shapes,
  Code2, Columns2, Menu, FileText, HelpCircle, UnfoldVertical, Undo2, Monitor as Desktop,
  ChevronRight,
} from 'lucide-react';
import { toast } from 'sonner';
import { Select } from '../ui';
import { landingService, type LandingPage, type SavedBlock } from '../../services/landingService';
import { PageRenderer, type DropMark, type EditApi } from './PageRenderer';
import { Inspector, Color, Field, Section, FontPicker, type FormChoice } from './Inspector';

/** Um desenho para cada container pronto. */
const BLOCK_ICON: Record<string, typeof Type> = {
  header: PanelTop, hero: Presentation, heroSplit: Columns2, about: BookOpen, services: LayoutGrid, numbers: Hash, gallery: Images, carousel: GalleryHorizontal,
  testimonials: Quote, prices: CircleDollarSign, faq: HelpCircle, logos: BadgeCheck, location: MapPin, contact: FileText, footer: PanelBottom,
};
import { Layers, nodeLabel } from './Layers';
import { FioreCursor, useFioreBuild } from './FioreCursor';
import { FioreBuildChat } from './FioreBuildChat';
import { BLOCKS } from './blocks';
import {
  cloneNode, findNode, insertNode, levelOf, moveNode, newBlock, newContainer, newElement, normalize, parentOf, placeNode, rowOf, toContainer, removeNode, TYPE_LABEL, updateNode,
  menuItems, pendingPhotos, type Device, type Level, type NodeType, type PageContent, type PageNode, type PageSettings, type Props, type Style,
} from './model';

const ELEMENTS: Array<[NodeType, typeof Type]> = [
  ['heading', Type], ['text', Text], ['image', ImageIcon], ['video', Video], ['button', MousePointerClick],
  ['icon', Star], ['list', LayoutList], ['divider', Minus], ['spacer', UnfoldVertical], ['carousel', GalleryHorizontal], ['map', MapPin], ['form', FileText], ['faq', HelpCircle], ['menu', Menu], ['code', Code2],
];
const WIDTH: Record<Device, number | string> = { desktop: '100%', tablet: 820, mobile: 390 };
type Drag = { kind: 'move'; id: string } | { kind: 'new'; make: () => PageNode; level: Level };

interface BuilderProps {
  page: LandingPage; initial: PageContent; masterId: string; publicUrl: string; forms: FormChoice[];
  onClose: () => void; onChanged: (patch: Partial<LandingPage>) => void;
}

export const SiteBuilder: React.FC<BuilderProps> = ({ page, initial, masterId, publicUrl, forms, onClose, onChanged }) => {
  const [hist, setHist] = useState<{ past: PageContent[]; now: PageContent; next: PageContent[] }>(() => ({ past: [], now: normalize(initial), next: [] }));
  const content = hist.now;
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [device, setDevice] = useState<Device>('desktop');
  const [preview, setPreview] = useState(false);
  const [panel, setPanel] = useState<'add' | 'page'>('add');
  const [tab, setTab] = useState<'content' | 'style' | 'advanced'>('content');
  const [mark, setMark] = useState<DropMark | null>(null);
  const [menu, setMenu] = useState<{ x: number; y: number; id: string } | null>(null);
  const [saving, setSaving] = useState<'saved' | 'saving' | 'error'>('saved');
  const [publishing, setPublishing] = useState(false);
  const [publishedAt, setPublishedAt] = useState(page.publishedAt);
  const [saved, setSaved] = useState<SavedBlock[]>([]);
  const [versions, setVersions] = useState<Array<{ id: string; createdAt: string }> | null>(null);
  const [styleClip, setStyleClip] = useState<Pick<PageNode, 'style' | 'tablet' | 'mobile'> | null>(null);
  const drag = useRef<Drag | null>(null);
  const lastKey = useRef<{ key: string; at: number }>({ key: '', at: 0 });
  const canvas = useRef<HTMLDivElement>(null);
  const contentRef = useRef(content);
  const savedRef = useRef(content);
  const folder = `sites/${masterId}`;
  const level: Level = selectedId && findNode(content.nodes, selectedId) ? levelOf(content.nodes, selectedId) : 'element';
  // posição do bloco escolhido na linha: com par não cabe mais ninguém ao lado
  const spot = level === 'block' && selectedId ? parentOf(content.nodes, selectedId) : null;
  const row = spot ? rowOf(findNode(content.nodes, spot.parentId)?.children || [], spot.index) : null;
  const paired = !!row && row[1] - row[0] === 2;
  const selected = findNode(content.nodes, selectedId);

  /** Toda mudança passa aqui. Com a mesma chave em sequência, vira um passo só no desfazer. */
  const change = useCallback((fn: (c: PageContent) => PageContent, key = '') => {
    const merge = key !== '' && lastKey.current.key === key && Date.now() - lastKey.current.at < 900;
    lastKey.current = { key, at: Date.now() };
    setHist(h => {
      const next = fn(h.now);
      if (next === h.now) return h;
      return { past: merge ? h.past : [...h.past.slice(-60), h.now], now: next, next: [] };
    });
  }, []);
  const nodes = (fn: (list: PageNode[]) => PageNode[], key?: string) => change(c => { const list = fn(c.nodes); return list === c.nodes ? c : { ...c, nodes: list }; }, key);
  const settings = (patch: Partial<PageSettings>) => change(c => ({ ...c, settings: { ...c.settings, ...patch } }), `settings:${Object.keys(patch).join()}`);
  const undo = () => { lastKey.current = { key: '', at: 0 }; setHist(h => (h.past.length ? { past: h.past.slice(0, -1), now: h.past[h.past.length - 1], next: [h.now, ...h.next] } : h)); };
  const redo = () => { lastKey.current = { key: '', at: 0 }; setHist(h => (h.next.length ? { past: [...h.past, h.now], now: h.next[0], next: h.next.slice(1) } : h)); };

  /** Conteúdo que já está salvo no servidor: aparece sem entrar no desfazer e sem ser regravado. */
  const show = useCallback((next: PageContent) => {
    contentRef.current = next;
    savedRef.current = next;
    setSaving('saved');
    setHist({ past: [], now: next, next: [] });
  }, []);
  const fiore = useFioreBuild({ pageId: page.id, initial: page.builder, canvas, read: () => contentRef.current, show: c => show(normalize(c)) });
  const watching = fiore.builder === 'fiore';
  const takeOver = async () => {
    try {
      await landingService.setBuilder(page.id, 'person');
      fiore.setBuilder('person');
      fiore.setWorkingId(null);
      setSelectedId(null);
      show(normalize(await landingService.draft(page.id)));
      onChanged({ builder: 'person' });
    } catch (e) { toast.error(e instanceof Error ? e.message : 'Não foi possível assumir.'); }
  };
  const giveBack = async () => {
    if (!(await saveNow())) return;
    try {
      await landingService.setBuilder(page.id, 'fiore');
      setSelectedId(null);
      fiore.setBuilder('fiore');
      onChanged({ builder: 'fiore' });
      toast.success('Devolvido ao Fiore. Peça a ele para continuar.');
    } catch (e) { toast.error(e instanceof Error ? e.message : 'Não foi possível devolver.'); }
  };

  // Rascunho salvo sozinho, pouco depois da última mudança
  const saveNow = useCallback(async () => {
    const current = contentRef.current;
    if (current === savedRef.current) return true;
    setSaving('saving');
    try {
      await landingService.saveDraft(page.id, current);
      savedRef.current = current;
      setSaving(contentRef.current === current ? 'saved' : 'saving');
      return true;
    } catch (e) {
      setSaving('error');
      toast.error(e instanceof Error ? e.message : 'Não foi possível salvar.');
      return false;
    }
  }, [page.id]);
  useEffect(() => {
    contentRef.current = content;
    if (content === savedRef.current) return;
    const t = window.setTimeout(() => void saveNow(), 1200);
    return () => window.clearTimeout(t);
  }, [content, saveNow]);
  useEffect(() => {
    const warn = (e: BeforeUnloadEvent) => { if (contentRef.current !== savedRef.current) e.preventDefault(); };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, []);
  useEffect(() => { void landingService.blocks(masterId).then(setSaved).catch(() => undefined); }, [masterId]);

  const duplicate = (id: string) => {
    const at = parentOf(content.nodes, id);
    const item = findNode(content.nodes, id);
    if (!at || !item) return;
    const copy = cloneNode(item);
    nodes(list => insertNode(list, at.parentId, at.index + 1, copy));
    setSelectedId(copy.id);
  };
  const remove = (id: string) => { nodes(list => removeNode(list, id)); setSelectedId(null); };
  const step = (id: string, d: 1 | -1) => {
    const at = parentOf(content.nodes, id);
    if (!at) return;
    const size = at.parentId ? findNode(content.nodes, at.parentId)?.children?.length || 0 : content.nodes.length;
    const index = at.index + d;
    if (index < 0 || index >= size) return;
    nodes(list => moveNode(list, id, at.parentId, d > 0 ? index + 1 : index));
  };
  const toggleHidden = (id: string) => nodes(list => updateNode(list, id, n => ({ ...n, style: { ...n.style, hidden: !n.style.hidden } })));

  /** Solta o que está sendo arrastado junto do alvo, sempre dentro de Container > Bloco > Elemento. */
  const place = (what: Drag, target: DropMark | null) => {
    const list = contentRef.current.nodes;
    if (what.kind === 'move') {
      const item = findNode(list, what.id);
      if (!item || (target && findNode([item], target.id))) return;
      const kind = levelOf(list, what.id);
      nodes(l => placeNode(removeNode(l, what.id), item, kind, target?.id || null, target?.pos || 'after'));
      return;
    }
    const item = what.make();
    nodes(l => placeNode(l, item, what.level, target?.id || null, target?.pos || 'after'));
    setSelectedId(item.id);
    setTab('content');
  };
  /** Clique no painel: entra no que está selecionado, ou vem logo depois dele. */
  const add = (make: () => PageNode, kind: Level) => {
    const inside = selected?.type === 'container' && kind !== 'container' && !(kind === 'block' && level === 'block');
    place({ kind: 'new', make, level: kind }, selected ? { id: selected.id, pos: inside ? 'inside' : 'after' } : null);
  };
  /** Do container até o item, para mostrar onde a pessoa está. */
  const pathTo = (id: string): PageNode[] => {
    const at = parentOf(content.nodes, id);
    const item = findNode(content.nodes, id);
    return item ? [...(at?.parentId ? pathTo(at.parentId) : []), item] : [];
  };
  const scrollTo = (id: string) => {
    setSelectedId(id);
    window.setTimeout(() => canvas.current?.querySelector(`[data-node="${id}"]`)?.scrollIntoView({ behavior: 'smooth', block: 'center' }), 30);
  };

  const edit: EditApi = {
    selectedId, mark,
    onSelect: id => { setSelectedId(id); setMenu(null); },
    onText: (id, text) => nodes(list => (findNode(list, id)?.props.text === text ? list : updateNode(list, id, n => ({ ...n, props: { ...n.props, text } })))),
    onDragStart: (e, id) => { drag.current = { kind: 'move', id }; e.dataTransfer.setData('text/plain', id); },
    onDragOver: (e, n) => {
      const box = e.currentTarget.getBoundingClientRect();
      const x = (e.clientX - box.left) / box.width;
      const y = (e.clientY - box.top) / box.height;
      const over = levelOf(content.nodes, n.id);
      // nas laterais de um bloco, o que chega vira o par dele
      const pos: DropMark['pos'] = over === 'block' && x < 0.2 ? 'left' : over === 'block' && x > 0.8 ? 'right'
        : over !== 'element' && y > 0.18 && y < 0.82 ? 'inside' : y < 0.5 ? 'before' : 'after';
      setMark(m => (m?.id === n.id && m.pos === pos ? m : { id: n.id, pos }));
    },
    onDrop: () => { if (drag.current) place(drag.current, mark); drag.current = null; setMark(null); },
    onContextMenu: (e, id) => { setSelectedId(id); setMenu({ x: Math.min(e.clientX, window.innerWidth - 200), y: Math.min(e.clientY, window.innerHeight - 300), id }); },
  };

  const keys = useRef<(e: KeyboardEvent) => void>(() => undefined);
  keys.current = (e: KeyboardEvent) => {
    if (watching) return;
    const el = e.target as HTMLElement;
    if (el.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName)) return;
    const cmd = e.metaKey || e.ctrlKey;
    if (cmd && e.key.toLowerCase() === 'z') { e.preventDefault(); (e.shiftKey ? redo : undo)(); }
    else if (cmd && e.key.toLowerCase() === 'd' && selectedId) { e.preventDefault(); duplicate(selectedId); }
    else if ((e.key === 'Delete' || e.key === 'Backspace') && selectedId) { e.preventDefault(); remove(selectedId); }
    else if (e.key === 'Escape') { if (menu) setMenu(null); else if (preview) setPreview(false); else setSelectedId(null); }
  };
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => keys.current(e);
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const publish = async () => {
    const photos = pendingPhotos(contentRef.current.nodes);
    if (photos.length && !window.confirm(`Ainda faltam ${photos.length} foto(s):\n- ${photos.map(p => p.wanted).join('\n- ')}\n\nElas aparecem com o fundo cinza. Publicar assim mesmo?`)) return;
    setPublishing(true);
    try {
      const at = await landingService.publish(masterId, page.id, contentRef.current);
      savedRef.current = contentRef.current;
      setSaving('saved');
      setPublishedAt(at);
      setVersions(null);
      onChanged({ publishedAt: at });
      if (publicUrl) toast.success('Página publicada.');
      else toast.warning('Publicada. Volte e escolha o endereço da empresa para ela abrir.');
    } catch (e) { toast.error(e instanceof Error ? e.message : 'Não foi possível publicar.'); }
    finally { setPublishing(false); }
  };
  const unpublish = async () => {
    if (!window.confirm('Tirar a página do ar?')) return;
    try {
      await landingService.unpublish(page.id);
      setPublishedAt(null);
      onChanged({ publishedAt: null });
    } catch (e) { toast.error(e instanceof Error ? e.message : 'Não foi possível tirar do ar.'); }
  };
  const restore = async (id: string) => {
    if (!id) return;
    try {
      const old = await landingService.version(id);
      change(() => old);
      setSelectedId(null);
      toast.success('Versão carregada no rascunho. Publique para colocar no ar.');
    } catch (e) { toast.error(e instanceof Error ? e.message : 'Não foi possível abrir a versão.'); }
  };
  const saveBlock = async (id: string) => {
    const item = findNode(content.nodes, id);
    if (!item) return;
    const name = window.prompt('Nome do bloco', nodeLabel(item).slice(0, 60))?.trim();
    if (!name) return;
    try {
      await landingService.saveBlock(masterId, name.slice(0, 60), item);
      setSaved(await landingService.blocks(masterId));
      toast.success('Bloco salvo para usar em outras páginas.');
    } catch (e) { toast.error(e instanceof Error ? e.message : 'Não foi possível salvar o bloco.'); }
  };
  const close = async () => {
    if (await saveNow()) onClose();
    else if (window.confirm('Há mudanças que não foram salvas. Sair mesmo assim?')) onClose();
  };

  // acompanhando o Fiore, o destaque segue o item em que ele está mexendo
  const watchApi: EditApi = { selectedId: fiore.workingId, mark: null, onSelect: () => undefined, onText: () => undefined, onDragStart: () => undefined, onDragOver: () => undefined, onDrop: () => undefined, onContextMenu: () => undefined };

  const tile = (key: string, label: string, Icon: typeof Type, make: () => PageNode, kind: Level) => (
    <button key={key} data-tile={`${kind}:${key}`} type="button" className="f5b-tile" draggable={!watching} onClick={() => add(make, kind)}
      onDragStart={e => { drag.current = { kind: 'new', make, level: kind }; e.dataTransfer.setData('text/plain', key); }} onDragEnd={() => { drag.current = null; setMark(null); }}>
      <Icon size={18} />{label}
    </button>
  );
  const deviceButtons = ([['desktop', Desktop, 'Computador'], ['tablet', Tablet, 'Tablet'], ['mobile', Smartphone, 'Celular']] as const).map(([id, Icon, label]) => (
    <button key={id} type="button" className="f5b-btn" aria-label={label} title={label} aria-pressed={device === id} onClick={() => setDevice(id)}><Icon size={15} /></button>
  ));

  return createPortal(
    <div className={`f5b${watching ? ' is-watching' : ''}`} onClick={() => setMenu(null)}>
      {watching && (
        <div className="f5b-fiore" role="status">
          <Sparkles size={15} /><span style={{ flex: 1 }}>O Fiore está construindo esta página</span>
          <button type="button" className="f5b-btn" onClick={() => void takeOver()}>Assumir a construção</button>
        </div>
      )}
      {fiore.builder === 'person' && (
        <div className="f5b-fiore is-person">
          <span style={{ flex: 1 }}>Você assumiu esta página. O Fiore não altera nada enquanto isso.</span>
          <button type="button" className="f5b-btn" onClick={() => void giveBack()}><Sparkles size={14} /> Devolver ao Fiore</button>
        </div>
      )}
      <div className="f5b-top">
        {preview
          ? <button type="button" className="f5b-btn" onClick={() => setPreview(false)}><Pencil size={14} /> Voltar a editar</button>
          : <button type="button" className="f5b-btn" onClick={() => void close()}><ArrowLeft size={14} /> Voltar ao sistema</button>}
        <strong style={{ color: 'var(--adm-text-title)' }}>{page.name}</strong>
        <span style={{ color: saving === 'error' ? '#EF4444' : 'var(--adm-text-muted)' }}>{watching ? 'Ao vivo' : saving === 'saving' ? 'Salvando' : saving === 'error' ? 'Não salvo' : 'Rascunho salvo'}</span>
        <div className="f5b-row" style={{ margin: '0 auto' }}>{deviceButtons}</div>
        {!preview && !watching && (
          <>
            <button type="button" className="f5b-btn" aria-label="Desfazer" title="Desfazer" disabled={!hist.past.length} onClick={undo}><Undo2 size={15} /></button>
            <button type="button" className="f5b-btn" aria-label="Refazer" title="Refazer" disabled={!hist.next.length} onClick={redo}><Redo2 size={15} /></button>
            {versions === null
              ? <button type="button" className="f5b-btn" title="Versões publicadas" aria-label="Versões publicadas" onClick={() => void landingService.versions(page.id).then(setVersions).catch(() => toast.error('Não foi possível listar as versões.'))}><History size={15} /></button>
              : <Select value="" onChange={e => void restore(e.target.value)} style={{ width: 170 }} aria-label="Versões publicadas">
                  <option value="">{versions.length ? 'Voltar para a versão' : 'Nenhuma versão ainda'}</option>
                  {versions.map(v => <option key={v.id} value={v.id}>{new Date(v.createdAt).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' })}</option>)}
                </Select>}
            <button type="button" className="f5b-btn" onClick={() => { setPreview(true); setSelectedId(null); }}><Eye size={14} /> Prévia</button>
          </>
        )}
        {publishedAt && publicUrl && <a className="f5b-btn" href={publicUrl} target="_blank" rel="noopener noreferrer" style={{ textDecoration: 'none' }}><ExternalLink size={14} /> Ver no ar</a>}
        {publishedAt && !preview && !watching && <button type="button" className="f5b-btn" onClick={() => void unpublish()}>Tirar do ar</button>}
        <button type="button" className="f5b-btn is-primary" disabled={publishing || watching} onClick={() => void publish()}>{publishing ? <Loader2 size={14} className="animate-spin" /> : <Sparkles size={14} />} Publicar</button>
      </div>

      <div className="f5b-body">
        {!preview && (
          <aside className="f5b-panel">
            {selected && !watching ? (
              <>
                <div className="f5b-head">
                  <button type="button" className="f5b-back" aria-label="Voltar" title="Voltar" onClick={() => setSelectedId(null)}><ArrowLeft size={18} /></button>
                  {level === 'container' && selected.type === 'container' ? 'Editar container' : level === 'block' ? 'Editar bloco' : `Editar ${TYPE_LABEL[selected.type].toLowerCase()}`}
                </div>
                <div className="f5b-tabs">
                  {([['content', 'Conteúdo', Pencil], ['style', 'Estilo', Contrast], ['advanced', 'Avançado', Settings]] as const).map(([id, label, Icon]) => <button key={id} type="button" aria-pressed={tab === id} onClick={() => setTab(id)}><Icon size={16} />{label}</button>)}
                </div>
                <nav className="f5b-path" aria-label="Item selecionado">
                  {pathTo(selected.id).map((n, i, all) => (
                    <React.Fragment key={n.id}>
                      {i > 0 && <ChevronRight size={11} />}
                      <button type="button" aria-current={i === all.length - 1} onClick={() => setSelectedId(n.id)}>{n.name || (n.type === 'container' ? (i ? 'Bloco' : 'Container') : TYPE_LABEL[n.type])}</button>
                    </React.Fragment>
                  ))}
                </nav>
                <div className="f5b-scroll">
                  <Inspector node={selected} level={level} pageFont={content.settings.font}
                    onStyleMany={(ids, patch) => nodes(l => ids.reduce((list, id) => updateNode(list, id, n => {
                      const where = device === 'desktop' ? 'style' : device;
                      return { ...n, [where]: { ...n[where], ...patch } };
                    }), l), `many:${ids[0]}:${device}:${Object.keys(patch).join()}`)} parentGap={spot?.parentId ? findNode(content.nodes, spot.parentId)?.style.gap : undefined}
                    onParentGap={gap => { if (spot?.parentId) nodes(l => updateNode(l, spot.parentId!, n => ({ ...n, style: { ...n.style, gap } })), `gap:${spot.parentId}`); }} menu={selected.type === 'menu' ? menuItems(content, selected) : []}
                    sections={content.nodes.map((n, i) => ({ id: n.id, label: nodeLabel(n, 0, i) }))} paired={paired} canBeside={!!row && !paired} device={device}
                    onAddBlock={side => {
                      const item = newBlock();
                      nodes(l => placeNode(l, item, 'block', selected.id, level === 'container' ? 'inside' : side));
                      setSelectedId(item.id);
                    }} tab={tab} forms={forms} folder={folder}
                    onProps={(p: Partial<Props>) => nodes(l => updateNode(l, selected.id, n => ({ ...n, props: { ...n.props, ...p } })), `props:${selected.id}:${Object.keys(p).join()}`)}
                    onStyle={(s: Partial<Style>) => nodes(l => updateNode(l, selected.id, n => {
                      const where = device === 'desktop' || 'animate' in s ? 'style' : device;
                      return { ...n, [where]: { ...n[where], ...s } };
                    }), `style:${selected.id}:${device}:${Object.keys(s).join()}`)}
                    onName={name => nodes(l => updateNode(l, selected.id, n => ({ ...n, name })), `name:${selected.id}`)}
                    onClearDevice={() => { if (device !== 'desktop') nodes(l => updateNode(l, selected.id, n => ({ ...n, [device]: undefined }))); }} />
                </div>
                <div className="f5b-foot">
                  <button type="button" className="f5b-btn" aria-label="Subir" title="Subir" onClick={() => step(selected.id, -1)}><ArrowUp size={14} /></button>
                  <button type="button" className="f5b-btn" aria-label="Descer" title="Descer" onClick={() => step(selected.id, 1)}><ArrowDown size={14} /></button>
                  <button type="button" className="f5b-btn" aria-label="Duplicar" title="Duplicar" onClick={() => duplicate(selected.id)}><Copy size={14} /></button>
                  <button type="button" className="f5b-btn" aria-label="Apagar" title="Apagar" style={{ color: '#EF4444' }} onClick={() => remove(selected.id)}><Trash2 size={14} /></button>
                </div>
              </>
            ) : (
              <>
                <div className="f5b-head">{panel === 'add' ? 'Adicionar' : 'Configurações da página'}</div>
                <div className="f5b-tabs">
                  <button type="button" aria-pressed={panel === 'add'} onClick={() => setPanel('add')}><CirclePlus size={16} />Adicionar</button>
                  <button type="button" aria-pressed={panel === 'page'} onClick={() => setPanel('page')}><FileCog size={16} />Página</button>
                </div>
                <div className="f5b-scroll">
                  {panel === 'add' ? (
                    <>
                      <Section title="Estrutura" icon={LayoutTemplate}>
                      <div className="f5b-grid">
                        {tile('container', 'Container', SquareDashed, () => newContainer(), 'container')}
                        {tile('bloco', 'Bloco', Columns2, () => newBlock(), 'block')}
                      </div>
                      </Section>
                      <Section title="Elementos" icon={Shapes}>
                      <div className="f5b-grid">{ELEMENTS.map(([type, Icon]) => tile(type, TYPE_LABEL[type], Icon, () => newElement(type), 'element'))}</div>
                      </Section>
                      <Section title="Containers prontos" icon={LayoutList} closed={!watching}>
                      <div className="f5b-grid">{BLOCKS.map(b => tile(b.id, b.label, BLOCK_ICON[b.id] || LayoutList, b.make, 'container'))}</div>
                      </Section>
                      {saved.length > 0 && (
                        <Section title="Meus salvos" icon={BookmarkPlus}>
                          {saved.map(b => (
                            <div key={b.id} className="f5b-row" style={{ flexWrap: 'nowrap' }}>
                              <button type="button" className="f5b-btn" style={{ flex: 1 }} onClick={() => {
                                const kind: Level = b.content.type !== 'container' ? 'element' : b.content.children?.some(c => c.type === 'container') ? 'container' : 'block';
                                add(() => cloneNode(kind === 'container' ? toContainer(b.content) : b.content), kind);
                              }}>{b.name}</button>
                              <button type="button" className="f5b-icon" aria-label="Apagar bloco" onClick={() => { if (window.confirm(`Apagar o bloco "${b.name}"?`)) void landingService.removeBlock(b.id).then(() => setSaved(s => s.filter(x => x.id !== b.id))).catch(() => toast.error('Não foi possível apagar.')); }}><Trash2 size={13} /></button>
                            </div>
                          ))}
                        </Section>
                      )}
                    </>
                  ) : (
                    <>
                      <Section title="Cores e fonte" icon={PaintBucket}>
                      <Color label="Cor principal" value={content.settings.primary} onChange={v => settings({ primary: v || '#0284C7' })} />
                      <Color label="Cor do texto" value={content.settings.textColor} onChange={v => settings({ textColor: v || '#0F172A' })} />
                      <Color label="Cor de fundo" value={content.settings.background} onChange={v => settings({ background: v || '#FFFFFF' })} />
                      <FontPicker value={content.settings.font} onChange={font => settings({ font })} />
                      </Section>
                      <Section title="Google e contato" icon={FileCog}>
                      <Field label="Título na aba e no Google"><input className="f5b-input" value={content.settings.title} maxLength={70} onChange={e => settings({ title: e.target.value })} /></Field>
                      <Field label="Descrição no Google"><textarea className="f5b-input" rows={3} value={content.settings.description} maxLength={160} onChange={e => settings({ description: e.target.value })} /></Field>
                      <Field label="WhatsApp flutuante"><input className="f5b-input" inputMode="tel" value={content.settings.whatsapp} placeholder="DDD e número; vazio esconde" maxLength={20} onChange={e => settings({ whatsapp: e.target.value })} /></Field>
                      </Section>
                    </>
                  )}
                </div>
              </>
            )}
          </aside>
        )}

        <div className="f5b-canvas" ref={canvas} style={preview && device === 'desktop' ? { padding: 0 } : undefined}
          onClick={() => setSelectedId(null)}
          onDragOver={e => { if (!drag.current) return; e.preventDefault(); setMark(null); }}
          onDrop={e => { e.preventDefault(); if (drag.current) place(drag.current, null); drag.current = null; setMark(null); }}>
          <div className="f5b-sheet" style={{ maxWidth: WIDTH[device], scrollBehavior: 'smooth' }}>
            <PageRenderer content={content} device={device} edit={preview ? undefined : watching ? watchApi : edit} />
            {!preview && !watching && !content.nodes.length && <div className="f5p-hole" style={{ minHeight: 260, margin: 20 }}>Arraste um container pronto ou um elemento para cá</div>}
          </div>
        </div>
        {fiore.builder !== null && !preview && <FioreBuildChat masterId={masterId} active={watching} />}
      </div>

      {watching && !preview && fiore.ready && <FioreCursor state={fiore.cursor} />}

      {!preview && !watching && (
        <Layers beside={fiore.builder !== null ? 300 : 0} nodes={content.nodes} selectedId={selectedId} onSelect={scrollTo}
          onRename={(id, name) => nodes(l => updateNode(l, id, n => ({ ...n, name: name || undefined })), `name:${id}`)} onMove={(id, target) => place({ kind: 'move', id }, target)}
          onToggleHidden={toggleHidden} onDuplicate={duplicate} onRemove={remove} />
      )}

      {menu && !preview && (
        <div className="f5b-menu" style={{ left: menu.x, top: menu.y }}>
          <button type="button" onClick={() => duplicate(menu.id)}><Copy size={13} /> Duplicar</button>
          <button type="button" onClick={() => step(menu.id, -1)}><ArrowUp size={13} /> Subir</button>
          <button type="button" onClick={() => step(menu.id, 1)}><ArrowDown size={13} /> Descer</button>
          <button type="button" onClick={() => { const n = findNode(content.nodes, menu.id); if (n) setStyleClip({ style: n.style, tablet: n.tablet, mobile: n.mobile }); }}><Paintbrush size={13} /> Copiar estilo</button>
          <button type="button" disabled={!styleClip} onClick={() => { if (styleClip) nodes(l => updateNode(l, menu.id, n => ({ ...n, style: { ...styleClip.style }, tablet: styleClip.tablet && { ...styleClip.tablet }, mobile: styleClip.mobile && { ...styleClip.mobile } }))); }}><ClipboardPaste size={13} /> Colar estilo</button>
          <button type="button" onClick={() => void saveBlock(menu.id)}><BookmarkPlus size={13} /> Salvar como bloco</button>
          <button type="button" onClick={() => remove(menu.id)}><Trash2 size={13} /> Apagar</button>
        </div>
      )}
    </div>,
    document.body,
  );
};
