// Quem está no onboarding (boas-vindas, instalar o app, passeio) não recebe aviso de atualização, para não quebrar a experiência.
// Exceção: versão que mexe no próprio onboarding (version.json marca onboarding: true).
let active = false;
export const setOnboardingActive = (on: boolean) => {
  if (active === on) return;
  active = on;
  if (typeof window !== 'undefined') window.dispatchEvent(new Event('f5-onboarding-state'));
};
export const isOnboardingActive = () => active;
