import { useEffect, useLayoutEffect, useRef } from 'react';

/**
 * Transição involuntária do sistema: só quando um Avatar de IA move o card de etapa, um clone do card voa rapidamente da posição
 * antiga até a nova, com o cursor e o nome do avatar "arrastando". Ninguém interage com ela (pointer-events: none) e ela nunca
 * bloqueia a tela. Movimento de pessoa (arrastar ou pela ficha) não anima: o card só troca de lugar.
 * Só lê o DOM (data-lead-id / data-col-id); não altera dados. Leve: no máximo 4 voos por vez, só com a aba visível e card à vista.
 */
export const KANBAN_MOVER_EVENT = 'f5-kanban-mover';
const movers = new Map<string, { name: string; until: number }>();
if (typeof window !== 'undefined') {
  window.addEventListener(KANBAN_MOVER_EVENT, (e: Event) => {
    const d = (e as CustomEvent).detail || {};
    if (d.leadId && d.name) movers.set(String(d.leadId), { name: String(d.name), until: Date.now() + 8000 });
  });
}
let lastUserDrop = 0;
export const markUserKanbanDrop = () => { lastUserDrop = Date.now(); };

interface Props { root: React.RefObject<HTMLElement | null>; agentOf: (leadId: string) => string | null; version: unknown }

const KanbanMoveAnimator = ({ root, agentOf, version }: Props) => {
  const prev = useRef<Map<string, { col: string; rect: DOMRect }>>(new Map());
  // Avisa a conta de demonstração de que o funil está aberto (o Avatar então mexe nos cards à vista da pessoa)
  useEffect(() => {
    window.dispatchEvent(new CustomEvent('f5-demo-kanban', { detail: { open: true } }));
    return () => { window.dispatchEvent(new CustomEvent('f5-demo-kanban', { detail: { open: false } })); };
  }, []);

  useLayoutEffect(() => {
    const host = root.current;
    if (!host) return;
    const cards = Array.from(host.querySelectorAll<HTMLElement>('[data-lead-id]'));
    const next = new Map<string, { col: string; rect: DOMRect }>();
    cards.forEach(el => next.set(el.dataset.leadId!, { col: el.dataset.colId || '', rect: el.getBoundingClientRect() }));
    const recentUser = Date.now() - lastUserDrop < 2500;
    if (!recentUser && prev.current.size > 0 && !window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) {
      let flights = 0;
      cards.forEach(el => {
        if (flights >= 4 || document.hidden) return;
        const id = el.dataset.leadId!;
        const before = prev.current.get(id);
        const now = next.get(id)!;
        if (!before || before.col === now.col || !before.col || !now.col) return;
        const m = movers.get(id);
        const mover = m && m.until > Date.now() ? m.name : agentOf(id);
        if (!mover) return; // só o avatar anima
        const vw = window.innerWidth, vh = window.innerHeight;
        const seen = (r: DOMRect) => r.bottom > 0 && r.right > 0 && r.top < vh && r.left < vw;
        if (!seen(before.rect) && !seen(now.rect)) return;
        flights += 1;
        fly(el, before.rect, now.rect, mover);
      });
    }
    prev.current = next;
  }, [version]); // eslint-disable-line react-hooks/exhaustive-deps

  return null;
};

function fly(el: HTMLElement, from: DOMRect, to: DOMRect, mover: string) {
  const ghost = el.cloneNode(true) as HTMLElement;
  ghost.removeAttribute('data-lead-id');
  ghost.removeAttribute('data-tour');
  Object.assign(ghost.style, {
    position: 'fixed', left: `${from.left}px`, top: `${from.top}px`, width: `${from.width}px`, height: `${from.height}px`, margin: '0',
    zIndex: '9996', pointerEvents: 'none', transition: 'none', boxSizing: 'border-box',
  });
  const dx = to.left - from.left, dy = to.top - from.top;
  const tilt = dx === 0 ? 0 : dx > 0 ? 3 : -3;
  const wrap = document.createElement('div');
  wrap.setAttribute('aria-hidden', 'true');
  Object.assign(wrap.style, { pointerEvents: 'none' });
  wrap.appendChild(ghost);
  if (mover) {
    const tag = document.createElement('div');
    tag.innerHTML = '<svg width="18" height="18" viewBox="0 0 24 24" fill="#7C3AED" stroke="#fff" stroke-width="1.5" style="filter:drop-shadow(0 2px 3px rgba(0,0,0,.35))"><path d="M4 3l16 7-7 2-2 7z"/></svg>';
    const chip = document.createElement('span');
    chip.textContent = `${mover} (IA)`;
    Object.assign(chip.style, { background: '#7C3AED', color: '#fff', fontSize: '11px', fontWeight: '700', padding: '2px 8px', borderRadius: '999px', whiteSpace: 'nowrap', boxShadow: '0 4px 10px rgba(124,58,237,.45)' });
    Object.assign(tag.style, { position: 'absolute', left: `${from.width * 0.55}px`, top: `${Math.min(from.height * 0.5, 40)}px`, display: 'flex', alignItems: 'flex-start', gap: '2px', zIndex: '2' });
    tag.appendChild(chip);
    ghost.appendChild(tag);
  }
  document.body.appendChild(wrap);
  const prevVis = el.style.visibility;
  el.style.visibility = 'hidden';
  const dur = 650;
  const anim = ghost.animate([
    { transform: 'translate(0,0) scale(1) rotate(0deg)', boxShadow: '0 1px 2px rgba(0,0,0,.1)', offset: 0 },
    { transform: 'translate(0,0) scale(1.05) rotate(0deg)', boxShadow: '0 18px 36px rgba(76,29,149,.35)', offset: 0.14 },
    { transform: `translate(${dx * 0.5}px,${dy * 0.5 - 14}px) scale(1.06) rotate(${tilt}deg)`, boxShadow: '0 22px 44px rgba(76,29,149,.38)', offset: 0.55 },
    { transform: `translate(${dx}px,${dy}px) scale(1.05) rotate(0deg)`, boxShadow: '0 18px 36px rgba(76,29,149,.3)', offset: 0.88 },
    { transform: `translate(${dx}px,${dy}px) scale(1) rotate(0deg)`, boxShadow: '0 1px 2px rgba(0,0,0,.1)', offset: 1 },
  ], { duration: dur, easing: 'cubic-bezier(.3,.7,.3,1)', fill: 'forwards' });
  const done = () => { el.style.visibility = prevVis; wrap.remove(); };
  anim.onfinish = done; anim.oncancel = done;
  window.setTimeout(done, dur + 250);
}

export default KanbanMoveAnimator;
