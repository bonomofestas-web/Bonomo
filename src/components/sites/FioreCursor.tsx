// O Fiore construindo diante dos olhos: a tela lê os passos gravados pelo servidor e reproduz cada um com o cursor.
import React, { useEffect, useRef, useState } from 'react';
import { BLOCKS } from './blocks';
import { findNode, type PageContent, type PageNode } from './model';
import { applyStep, type BuildStep } from './steps';
import { landingService, type Builder } from '../../services/landingService';

export interface CursorState { x: number; y: number; ghost?: string; down?: boolean }

export const FioreCursor: React.FC<{ state: CursorState }> = ({ state }) => (
  <div className="f5b-cursor" aria-hidden style={{ transform: `translate(${state.x}px, ${state.y}px)` }}>
    <svg width="24" height="24" viewBox="0 0 24 24" style={{ transform: state.down ? 'scale(.85)' : undefined }}><path d="M3 2l7.5 19 2.6-7.9L21 10.5 3 2z" fill="#7C3AED" stroke="#fff" strokeWidth="1.6" strokeLinejoin="round" /></svg>
    <span className="f5b-cursor-name">Fiore</span>
    {state.ghost && <span className="f5b-cursor-ghost">{state.ghost}</span>}
  </div>
);

interface Options {
  pageId: string;
  initial: Builder;
  canvas: React.RefObject<HTMLDivElement | null>;
  read: () => PageContent;
  /** Mostra um conteúdo que já está salvo no servidor (não entra no desfazer nem é regravado). */
  show: (content: PageContent) => void;
}

const tileOf = (step: Extract<BuildStep, { op: 'insert' }>): { key: string; label: string } => {
  const n = step.node;
  if (!step.parentId) {
    const block = BLOCKS.find(b => b.label === n.name);
    return { key: `container:${block?.id || 'container'}`, label: n.name || 'Container' };
  }
  if (n.type === 'container') return { key: 'block:bloco', label: 'Bloco' };
  return { key: `element:${n.type}`, label: n.name || n.props.text?.slice(0, 26) || 'Elemento' };
};

const firstText = (n: PageNode): PageNode | null => ((n.type === 'heading' || n.type === 'text') && n.props.text ? n : (n.children || []).map(firstText).find(Boolean) || null);

export function useFioreBuild({ pageId, initial, canvas, read, show }: Options) {
  const [builder, setBuilder] = useState<Builder>(initial);
  const [workingId, setWorkingId] = useState<string | null>(null);
  const [cursor, setCursor] = useState<CursorState>({ x: window.innerWidth / 2, y: window.innerHeight / 2 });
  const [ready, setReady] = useState(initial !== 'fiore');
  const api = useRef({ read, show });
  api.current = { read, show };
  const builderRef = useRef(builder);
  builderRef.current = builder;
  const person = builder === 'person';

  useEffect(() => {
    if (person) return;
    let stop = false;
    let last = -1;
    const calm = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    let speed = 1;
    const sleep = (ms: number) => new Promise<void>(done => window.setTimeout(done, calm || document.hidden ? 0 : ms * speed));
    const find = (id: string) => canvas.current?.querySelector<HTMLElement>(`[data-node="${id}"]`) || null;
    const point = (x: number, y: number, extra: Partial<CursorState> = {}) => setCursor({ x: Math.max(4, Math.min(window.innerWidth - 120, x)), y: Math.max(60, Math.min(window.innerHeight - 70, y)), ...extra });
    const go = async (el: Element | null, extra: Partial<CursorState> = {}, where: 'center' | 'end' = 'center') => {
      if (!el) return;
      el.scrollIntoView({ behavior: calm ? 'auto' : 'smooth', block: where === 'end' ? 'end' : 'nearest' });
      await sleep(260);
      const r = el.getBoundingClientRect();
      point(r.left + r.width / 2, where === 'end' ? r.bottom - 8 : r.top + Math.min(r.height / 2, 220), extra);
      await sleep(620);
    };
    const put = (step: BuildStep) => api.current.show(applyStep(api.current.read(), step));
    /** Digita o texto do item aos poucos. */
    const type = async (node: PageNode) => {
      const text = node.props.text || '';
      const pieces = Math.min(24, text.length);
      for (let i = 1; i <= pieces && !stop && !calm && !document.hidden; i++) {
        put({ op: 'replace', node: { ...node, props: { ...node.props, text: text.slice(0, Math.ceil((text.length * i) / pieces)) } } });
        await sleep(45);
      }
      put({ op: 'replace', node });
    };

    const play = async (step: BuildStep) => {
      if (step.op === 'insert') {
        const tile = tileOf(step);
        const source = document.querySelector(`.f5b [data-tile="${tile.key}"]`);
        await go(source);
        point(source ? source.getBoundingClientRect().left + 40 : 60, source ? source.getBoundingClientRect().top + 30 : 200, { down: true, ghost: tile.label });
        await sleep(280);
        const content = api.current.read();
        const siblings = step.parentId ? findNode(content.nodes, step.parentId)?.children || [] : content.nodes;
        const previous = siblings[step.index - 1];
        const spot = previous ? find(previous.id) : step.parentId ? find(step.parentId) : canvas.current;
        await go(spot, { down: true, ghost: tile.label }, previous ? 'end' : 'center');
        const text = firstText(step.node);
        if (text && !calm && !document.hidden) {
          // entra com o texto vazio e vai sendo escrito
          const blank = (n: PageNode): PageNode => (n.id === text.id ? { ...n, props: { ...n.props, text: ' ' } } : { ...n, ...(n.children ? { children: n.children.map(blank) } : {}) });
          put({ ...step, node: blank(step.node) });
          setWorkingId(step.node.id);
          await go(find(text.id));
          setWorkingId(text.id);
          await type(text);
        } else {
          put(step);
          setWorkingId(step.node.id);
          await sleep(80);
          find(step.node.id)?.scrollIntoView({ behavior: calm ? 'auto' : 'smooth', block: 'nearest' });
        }
      } else if (step.op === 'replace') {
        const before = findNode(api.current.read().nodes, step.node.id);
        await go(find(step.node.id), { down: false });
        setWorkingId(step.node.id);
        if (before && step.node.props.text !== undefined && step.node.props.text !== before.props.text) await type(step.node);
        else {
          setCursor(c => ({ ...c, down: true }));
          await sleep(180);
          put(step);
          setCursor(c => ({ ...c, down: false }));
        }
      } else if (step.op === 'move') {
        await go(find(step.id));
        setWorkingId(step.id);
        setCursor(c => ({ ...c, down: true, ghost: 'Movendo' }));
        const content = api.current.read();
        const siblings = step.parentId ? findNode(content.nodes, step.parentId)?.children || [] : content.nodes;
        const target = siblings[Math.min(step.index, siblings.length - 1)];
        await go(target ? find(target.id) : null, { down: true, ghost: 'Movendo' });
        put(step);
      } else if (step.op === 'remove') {
        await go(find(step.id));
        setWorkingId(step.id);
        await sleep(350);
        setWorkingId(null);
        put(step);
      } else {
        await go(canvas.current, { down: true });
        put(step);
      }
      setCursor(c => ({ x: c.x, y: c.y }));
      await sleep(260);
    };

    void (async () => {
      let first = true;
      while (!stop) {
        try {
          if (first) {
            // o marcador vem antes do rascunho: o que entrar no meio é reaplicado sem duplicar
            last = await landingService.lastStepId(pageId);
            if (builderRef.current === 'fiore') api.current.show(await landingService.draft(pageId));
            setReady(true);
            first = false;
          }
          const now = await landingService.builderOf(pageId);
          if (stop) break;
          if (now === 'person') { setBuilder('person'); break; }
          const watching = builderRef.current === 'fiore' || now === 'fiore';
          if (now === 'fiore' && builderRef.current !== 'fiore') { builderRef.current = 'fiore'; setBuilder('fiore'); }
          const steps = watching ? await landingService.steps(pageId, last) : [];
          for (let i = 0; i < steps.length && !stop; i++) {
            speed = steps.length - i > 6 ? 0.35 : 1;
            await play(steps[i].step);
            last = steps[i].id;
          }
          if (!stop && now === null && builderRef.current === 'fiore' && steps.length < 40) {
            api.current.show(await landingService.draft(pageId));
            builderRef.current = null;
            setBuilder(null);
            setWorkingId(null);
          }
        } catch (e) { console.warn('[fiore] acompanhamento da página', e); }
        await new Promise(done => window.setTimeout(done, builderRef.current === 'fiore' ? 2000 : 8000));
      }
    })();
    return () => { stop = true; };
  }, [pageId, person, canvas]);

  return { builder, setBuilder, workingId, setWorkingId, cursor, ready };
}
