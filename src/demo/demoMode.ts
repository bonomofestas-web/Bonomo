/** Modo demonstração: abre o sistema real com dados fictícios, sem conta e sem banco. Ativado por ?demo=onboarding, ?demo=colaborador, ?demo=sistema, ?demo=tour ou ?demo=conta (login demo/demo123). */
export const demoParam = (): string => {
  try { return new URLSearchParams(window.location.search).get('demo') || ''; } catch { return ''; }
};
export const isDemoMode: boolean = ['onboarding', 'colaborador', 'sistema', 'tour', 'conta'].includes(demoParam());
/** Conta de demonstração para apresentar o sistema (login demo / demo123): casa de festas completa, WhatsApp, ligação e avatar simulados. */
export const isDemoAccount: boolean = demoParam() === 'conta';
/** Passeio guiado (primeiro acesso e demonstrações dele): empresa genérica. */
export const isTourSandbox: boolean = isDemoMode && demoParam() !== 'sistema' && demoParam() !== 'conta';
/** Credenciais públicas da conta de demonstração: não protegem nenhum dado real (tudo é fictício e fica só na memória do navegador). */
export const DEMO_LOGIN = { user: 'demo', password: 'demo123' } as const;
