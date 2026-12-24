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
  // Duração proporcional à distância (pular 2 ou 3 etapas leva mais tempo); levantar e pousar têm tempo fixo e suave
  const dist = Math.hypot(dx, dy);
  const lift = 260, land = 300;
  const travel = Math.min(1500, Math.max(500, dist * 1.1));
  const dur = lift + travel + land;
  const t1 = lift / dur, t2 = (lift + travel) / dur;
  const rest = '0 1px 2px rgba(0,0,0,.1)', up = '0 14px 28px rgba(76,29,149,.28)';
  ghost.style.willChange = 'transform';
  ghost.style.transformOrigin = '50% 50%';
  const anim = ghost.animate([
    { transform: 'translate3d(0,0,0) scale(1)', boxShadow: rest, offset: 0, easing: 'ease-out' },
    { transform: 'translate3d(0,0,0) scale(1.02)', boxShadow: up, offset: t1, easing: 'cubic-bezier(.45,.05,.25,1)' },
    { transform: `translate3d(${dx}px,${dy}px,0) scale(1.02)`, boxShadow: up, offset: t2, easing: 'ease-in-out' },
    { transform: `translate3d(${dx}px,${dy}px,0) scale(1)`, boxShadow: rest, offset: 1 },
  ], { duration: dur, fill: 'forwards' });
  const done = () => { el.style.visibility = prevVis; wrap.remove(); };
  anim.onfinish = done; anim.oncancel = done;
  window.setTimeout(done, dur + 300);
}

export default KanbanMoveAnimator;
