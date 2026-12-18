import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { ArrowLeft, ArrowRight, Check } from 'lucide-react';
import { useAdminState } from '../../context/AdminStateContext';
import { COLLABORATOR_TOUR, OWNER_TOUR, type TourStep, type TourVariant } from './tourSteps';
import './onboarding.css';

const TARGET_CLASS = 'f5-tour-target';

/** Acha o item do menu lateral pelo texto (nunca depende de id) para destacá-lo. */
const findMenuItem = (label: string): HTMLElement | null => {
  const nodes = document.querySelectorAll<HTMLElement>('button, a, [role="button"], [role="menuitem"]');
  return Array.from(nodes).find(n => {
    const text = (n.textContent || '').trim().replace(/\s+/g, ' ');
    if (!text.startsWith(label) || text.length > label.length + 4) return false;
    const r = n.getBoundingClientRect();
    return r.width > 0 && r.left < 360; // item do menu lateral, nunca um botão do conteúdo
  }) || null;
};

/** Apresentação guiada sobre as telas reais: cada passo abre a tela, destaca o menu e explica. Pode pular; ao finalizar volta ao Início. */
export const ProductTour: React.FC<{ variant: TourVariant; onClose: () => void }> = ({ variant, onClose }) => {
  const { funnels, scopedMasterId } = useAdminState() as any;
  const [index, setIndex] = useState(0);
  const [steps, setSteps] = useState<TourStep[] | null>(null);

  // Só entram os passos cujo item de menu existe para esta pessoa e plano
  useEffect(() => {
    const t = window.setTimeout(() => {
      const base = variant === 'owner' ? OWNER_TOUR : COLLABORATOR_TOUR;
      const found = base.filter(s => !s.menu || findMenuItem(s.menu));
      setSteps(found.length >= 3 ? found : base); // menu recolhido ou diferente: não esvazia o passeio
    }, 400);
    return () => window.clearTimeout(t);
  }, [variant]);

  const pipelineId = useMemo<string | undefined>(() => {
    const list = ((funnels || []) as any[]).filter(f => !f.isPostSale && (!scopedMasterId || !f.masterId || f.masterId === scopedMasterId));
    return list[0]?.id;
  }, [funnels, scopedMasterId]);

  const step = steps?.[index];
  const clear = () => document.querySelectorAll(`.${TARGET_CLASS}`).forEach(n => n.classList.remove(TARGET_CLASS));

  const show = useCallback((s: TourStep) => {
    clear();
    const detail: Record<string, unknown> = { tab: s.tab };
    if (s.openPipeline && pipelineId) detail.funnelId = pipelineId;
    window.dispatchEvent(new CustomEvent('admin_switch_tab', { detail }));
    if (s.menu) window.setTimeout(() => findMenuItem(s.menu!)?.classList.add(TARGET_CLASS), 250);
  }, [pipelineId]);

  useEffect(() => { if (step) show(step); }, [step, show]);
  useEffect(() => () => clear(), []);

  const finish = () => { clear(); window.dispatchEvent(new CustomEvent('admin_switch_tab', { detail: { tab: 'home' } })); onClose(); };
  if (!steps || !step) return null;
  const last = index === steps.length - 1;

  return (
    <div className="ob-tourroot">
      <div className={`ob-tour ${step.pipeline ? 'is-pipeline' : ''}`} role="dialog" aria-label="Apresentação do sistema">
        <div className="ob-dots">{steps.map((_, i) => <i key={i} className={i <= index ? 'on' : ''} />)}</div>
        {step.pipeline && <span className="ob-pill" style={{ marginBottom: 8, display: 'inline-block' }}>Pipeline</span>}
        <h4>{step.title}</h4>
        <p>{step.text}</p>
        <div style={{ display: 'flex', gap: 8, justifyContent: 'space-between', alignItems: 'center' }}>
          {last ? <span /> : <button type="button" className="ob-btn ghost sm" onClick={finish}>Pular</button>}
          <div style={{ display: 'flex', gap: 8 }}>
            {index > 0 && <button type="button" className="ob-btn ghost sm" onClick={() => setIndex(i => i - 1)}><ArrowLeft size={13} /> Voltar</button>}
            {last
              ? <button type="button" className="ob-btn sm" onClick={finish}>Finalizar <Check size={14} /></button>
              : <button type="button" className="ob-btn sm" onClick={() => setIndex(i => i + 1)}>Próximo <ArrowRight size={13} /></button>}
          </div>
        </div>
      </div>
    </div>
  );
};

export default ProductTour;
