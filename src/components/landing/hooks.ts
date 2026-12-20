import { useEffect, useState, type RefObject } from 'react';

export const usePrefersReducedMotion = () => {
  const [reduced, setReduced] = useState(() => typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
  useEffect(() => {
    const query = window.matchMedia('(prefers-reduced-motion: reduce)');
    const on = () => setReduced(query.matches);
    query.addEventListener('change', on);
    return () => query.removeEventListener('change', on);
  }, []);
  return reduced;
};

// Verdadeiro enquanto o elemento está na tela (ou para sempre depois da primeira vez, com `once`)
export const useInView = (ref: RefObject<Element | null>, once = false, threshold = 0.3) => {
  const [seen, setSeen] = useState(false);
  useEffect(() => {
    const node = ref.current;
    if (!node) return;
    const observer = new IntersectionObserver(([entry]) => {
      setSeen(entry.isIntersecting);
      if (entry.isIntersecting && once) observer.disconnect();
    }, { threshold });
    observer.observe(node);
    return () => observer.disconnect();
  }, [ref, once, threshold]);
  return seen;
};

// Verdadeiro quando o visitante ficou parado por um tempo com o elemento na tela: serve para lembrar que dá para interagir
export const useIdleHint = (ref: RefObject<Element | null>, ms = 7000) => {
  const [idle, setIdle] = useState(false);
  useEffect(() => {
    let timer = 0;
    let visible = false;
    const arm = () => {
      window.clearTimeout(timer);
      setIdle(false);
      if (visible) timer = window.setTimeout(() => setIdle(true), ms);
    };
    const observer = new IntersectionObserver(([entry]) => { visible = entry.isIntersecting; arm(); }, { threshold: 0 });
    if (ref.current) observer.observe(ref.current);
    const events = ['scroll', 'pointerdown', 'keydown', 'touchstart', 'wheel'] as const;
    events.forEach(e => window.addEventListener(e, arm, { passive: true }));
    return () => { window.clearTimeout(timer); observer.disconnect(); events.forEach(e => window.removeEventListener(e, arm)); };
  }, [ref, ms]);
  return idle;
};

// Enquanto a página rola até uma âncora, as seções presas à rolagem ficam paradas e só se atualizam na chegada
export const scrollLock = { on: false };

// Âncora: a tela esmaece, a página pula direto ao destino (sem rolar pelas animações do caminho) e a tela reaparece
export const smoothJump = (target: Element) => {
  const margin = parseFloat(getComputedStyle(target).scrollMarginTop) || 0;
  const top = target.getBoundingClientRect().top + window.scrollY - margin;
  const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  if (reduced || Math.abs(top - window.scrollY) < 4) { window.scrollTo({ top, behavior: 'auto' }); return; }
  const veil = document.createElement('div');
  veil.setAttribute('aria-hidden', 'true');
  veil.style.cssText = 'position:fixed;inset:0;z-index:99999;background:#0b111a;opacity:0;pointer-events:all;transition:opacity .2s ease-out';
  document.body.appendChild(veil);
  requestAnimationFrame(() => { veil.style.opacity = '1'; });
  window.setTimeout(() => {
    window.scrollTo({ top, behavior: 'auto' });
    window.setTimeout(() => {
      veil.style.transition = 'opacity .35s ease-in';
      veil.style.opacity = '0';
      window.setTimeout(() => veil.remove(), 400);
    }, 80);
  }, 220);
};
