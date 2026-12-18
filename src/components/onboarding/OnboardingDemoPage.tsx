import React, { useState } from 'react';
import OnboardingWizard from './OnboardingWizard';
import DemoWorkspace from './DemoWorkspace';
import type { OnboardingResult } from './onboardingData';

/** /demo-onboarding: simula o primeiro acesso de um cliente novo. Tudo fica na memória da página: atualizar zera. */
const OnboardingDemoPage: React.FC = () => {
  const [result, setResult] = useState<OnboardingResult | null>(null);
  const [run, setRun] = useState(0);
  return result
    ? <DemoWorkspace key={run} result={result} onRestart={() => { setResult(null); setRun(r => r + 1); }} />
    : <OnboardingWizard key={run} onFinish={setResult} />;
};

export default OnboardingDemoPage;
