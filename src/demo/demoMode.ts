/** Modo demonstração: abre o sistema real com dados fictícios, sem conta e sem banco. Ativado por ?demo=onboarding ou ?demo=colaborador. */
export const demoParam = (): string => {
  try { return new URLSearchParams(window.location.search).get('demo') || ''; } catch { return ''; }
};
export const isDemoMode: boolean = ['onboarding', 'colaborador', 'sistema', 'tour'].includes(demoParam());
/** Passeio guiado (primeiro acesso e demonstrações dele): empresa genérica. */
export const isTourSandbox: boolean = isDemoMode && demoParam() !== 'sistema';
