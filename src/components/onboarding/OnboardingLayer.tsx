import React, { useEffect, useState } from 'react';
import { useAdminState } from '../../context/AdminStateContext';
import OnboardingWizard from './OnboardingWizard';
import CollaboratorWelcome from './CollaboratorWelcome';
import ProductTour from './ProductTour';
import type { TourVariant } from './tourSteps';

type Phase = 'welcome' | 'fading' | 'tour' | 'done';

const ROLE_LABEL: Record<string, string> = { sdr: 'SDR', closer: 'Especialista', admin: 'Gerência', crm: 'Comercial', pos_venda: 'Pós-venda', financeiro: 'Financeiro', marketing: 'Marketing' };

/**
 * Primeiro acesso sobre o sistema REAL. Demonstração: abra o app com ?demo=onboarding (quem comprou) ou ?demo=colaborador (convidado).
 * Nada é gravado: o assistente aparece por cima do sistema logado, "amanhece" e a apresentação guiada percorre as telas verdadeiras.
 */
const Layer: React.FC<{ variant: TourVariant }> = ({ variant }) => {
  const { currentUser, isInitialSyncComplete, venues, activeVenueId } = useAdminState() as any;
  const [phase, setPhase] = useState<Phase>('welcome');
  const ready = Boolean(currentUser?.id) && isInitialSyncComplete;

  const finishWelcome = () => {
    setPhase('fading');
    window.setTimeout(() => setPhase('tour'), 1100);
  };
  // Tirar o parâmetro da URL ao concluir: atualizar a página volta ao sistema normal (para repetir, abra o link de novo)
  useEffect(() => {
    if (phase === 'done') { try { const u = new URL(window.location.href); u.searchParams.delete('demo'); window.history.replaceState(null, '', u.pathname + u.search + u.hash); } catch { /* sem URL */ } }
  }, [phase]);

  if (!ready || phase === 'done') return null;
  const unit = (venues || []).find((v: any) => v.id === activeVenueId) || (venues || [])[0];

  return (
    <>
      {phase !== 'tour' && (
        <div className={`ob-overlay ${phase === 'fading' ? 'fading' : ''}`}>
          {variant === 'owner'
            ? <OnboardingWizard onFinish={finishWelcome} initial={{ name: currentUser.name || '' }} />
            : <CollaboratorWelcome name={currentUser.name || ''} unitName={unit?.name || 'sua unidade'} roleLabel={ROLE_LABEL[String(currentUser.role)] || 'Colaborador'} onFinish={finishWelcome} />}
        </div>
      )}
      {phase === 'tour' && <ProductTour variant={variant} onClose={() => setPhase('done')} />}
    </>
  );
};

const OnboardingLayer: React.FC = () => {
  let demo = '';
  try { demo = new URLSearchParams(window.location.search).get('demo') || ''; } catch { /* sem URL */ }
  if (demo !== 'onboarding' && demo !== 'colaborador') return null;
  return <Layer variant={demo === 'colaborador' ? 'collaborator' : 'owner'} />;
};

export default OnboardingLayer;
