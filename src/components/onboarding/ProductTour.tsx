import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowLeft, ArrowRight, Check } from 'lucide-react';
import { useAdminState } from '../../context/AdminStateContext';
import { COLLABORATOR_TOUR, OWNER_TOUR, type TourStep, type TourVariant } from './tourSteps';
import './onboarding.css';

const visible = (n: Element) => { const r = n.getBoundingClientRect(); return r.width > 0 && r.height > 0; };

/** Item do menu lateral pelo texto (ou pelo título, quando o menu está recolhido). */
const findMenuItem = (label: string): HTMLElement | null =>
  Array.from(document.querySelectorAll<HTMLElement>('button, a, [role="button"], [role="menuitem"]')).find(n => {
    const text = (n.textContent || n.getAttribute('title') || n.getAttribute('aria-label') || '').trim().replace(/\s+/g, ' ');
    return text.startsWith(label) && text.length <= label.length + 4 && visible(n) && (window.innerWidth < 700 || n.getBoundingClientRect().left < 360);
  }) || null;

const findTarget = (s: TourStep): HTMLElement | null => (s.target
  ? Array.from(document.querySelectorAll<HTMLElement>(`[data-tour="${s.target}"]`)).find(visible) || null
  : s.menu ? findMenuItem(s.menu) : null);

type Box = { top: number; left: number; width: number; height: number };
const CARD_W = 360, CARD_H = 250, GAP = 16;

/** Onde colocar o balão sem cobrir o que está iluminado. */
const cardPosition = (box: Box | null): React.CSSProperties => {
  const vw = window.innerWidth, vh = window.innerHeight;
  if (vw < 700) {
    // Celular: o balão fica na metade livre, longe do item iluminado, e cabe na tela com rolagem interna.
    const vv = window.visualViewport; const h = vv ? vv.height : vh;
    const base: React.CSSProperties = { left: 12, right: 12, maxHeight: `${Math.max(180, h - 24)}px`, overflowY: 'auto' };
    return box && box.top + box.height / 2 > h / 2 ? { ...base, top: 12 } : { ...base, bottom: 'max(12px, env(safe-area-inset-bottom))' };
  }
  if (!box) return { left: (vw - CARD_W) / 2, top: (vh - CARD_H) / 2 };
  const top = Math.max(GAP, Math.min(vh - CARD_H - GAP, box.top));
  if (vw - (box.left + box.width) >= CARD_W + GAP * 2) return { left: box.left + box.width + GAP, top };
  if (box.left >= CARD_W + GAP * 2) return { left: box.left - CARD_W - GAP, top };
  const left = Math.max(GAP, Math.min(vw - CARD_W - GAP, box.left));
  if (vh - (box.top + box.height) >= CARD_H) return { left, top: box.top + box.height + GAP };
  return { right: GAP, bottom: GAP };
};

/** Apresentação guiada sobre as telas reais: escurece tudo, ilumina o ponto explicado e conduz passo a passo. */
export const ProductTour: React.FC<{ variant: TourVariant; onClose: () => void }> = ({ variant, onClose }) => {
  const { funnels, scopedMasterId } = useAdminState();
  const [index, setIndex] = useState(0);
  const [box, setBox] = useState<Box | null>(null);
  const steps = variant === 'owner' ? OWNER_TOUR : COLLABORATOR_TOUR;
  const step = steps[index];
  const scrolled = useRef(false);
  const [, setTick] = useState(0);
  useEffect(() => {
    const bump = () => setTick(n => n + 1);
    window.addEventListener('resize', bump); window.visualViewport?.addEventListener('resize', bump);
    return () => { window.removeEventListener('resize', bump); window.visualViewport?.removeEventListener('resize', bump); };
  }, []);

  const pipelineId = useMemo(() => funnels.filter(f => !f.isPostSale && (!scopedMasterId || !f.masterId || f.masterId === scopedMasterId))[0]?.id, [funnels, scopedMasterId]);

  useEffect(() => {
    const closeRecord = () => document.querySelector<HTMLElement>('[data-tour="lead-workspace"] button[aria-label="Fechar"]')?.click();
    if (!step.openLead) closeRecord();
    window.dispatchEvent(new CustomEvent('admin_switch_tab', { detail: { tab: step.tab, funnelId: step.openPipeline ? pipelineId : undefined } }));
    scrolled.current = false;
    setBox(null);
    let clicks = 0;
    let wait = 0;
    // A tela pode demorar a montar: procura o alvo até ele aparecer e acompanha se mudar de lugar
    const tick = () => {
      if (step.openLead && !document.querySelector('[data-tour="lead-workspace"]') && clicks < 3 && wait++ % 6 === 2) {
        const card = document.querySelector<HTMLElement>('[data-tour="lead-card"]');
        if (card) { card.click(); clicks++; }
      }
      const el = findTarget(step);
      if (!el) { setBox(null); return; }
      if (!scrolled.current) { el.scrollIntoView({ block: 'nearest', inline: 'nearest' }); scrolled.current = true; }
      const r = el.getBoundingClientRect();
      const next = { top: Math.round(r.top) - 6, left: Math.round(r.left) - 6, width: Math.round(r.width) + 12, height: Math.round(r.height) + 12 };
      setBox(b => (b && b.top === next.top && b.left === next.left && b.width === next.width && b.height === next.height ? b : next));
    };
    const timer = window.setInterval(tick, 150);
    return () => window.clearInterval(timer);
  }, [step, pipelineId]);

  const last = index === steps.length - 1;

  return (
    <div className="ob-tourroot">
      {/* segura os cliques: durante o passeio a pessoa só avança pelo balão */}
      <div className="ob-block" style={box ? undefined : { background: 'rgba(2,6,14,0.78)' }} />
      {box && <div className="ob-spot" style={box} />}
      <div className="ob-tour" role="dialog" aria-label="Apresentação do sistema" style={cardPosition(box)}>
        <div className="ob-dots">{steps.map((_, i) => <i key={i} className={i <= index ? 'on' : ''} />)}</div>
        {step.pipeline && <span className="ob-pill" style={{ marginBottom: 8, display: 'inline-block' }}>Pipeline</span>}
        <h4>{step.title}</h4>
        <p>{step.text}</p>
        <div style={{ display: 'flex', gap: 8, justifyContent: 'space-between', alignItems: 'center' }}>
          {last ? <span /> : <button type="button" className="ob-btn ghost sm" onClick={onClose}>Pular passeio</button>}
          <div style={{ display: 'flex', gap: 8 }}>
            {index > 0 && <button type="button" className="ob-btn ghost sm" onClick={() => setIndex(i => i - 1)}><ArrowLeft size={13} /> Voltar</button>}
            {last
              ? <button type="button" className="ob-btn sm" onClick={onClose}>Começar <Check size={14} /></button>
              : <button type="button" className="ob-btn sm" onClick={() => setIndex(i => i + 1)}>Próximo <ArrowRight size={13} /></button>}
          </div>
        </div>
      </div>
    </div>
  );
};

export default ProductTour;
