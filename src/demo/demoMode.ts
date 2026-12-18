/** Modo demonstração: abre o sistema real com dados fictícios, sem conta e sem banco. Ativado por ?demo=onboarding ou ?demo=colaborador. */
export const demoParam = (): string => {
  try { return new URLSearchParams(window.location.search).get('demo') || ''; } catch { return ''; }
};
export const isDemoMode: boolean = ['onboarding', 'colaborador', 'sistema'].includes(demoParam());
