// Instalação do app (PWA) e tipo de aparelho. A captura do beforeinstallprompt precisa começar cedo, por isso fica em módulo próprio.
type InstallEvent = Event & { prompt: () => Promise<void>; userChoice: Promise<{ outcome: string }> };
let deferred: InstallEvent | null = null;
if (typeof window !== 'undefined') {
  window.addEventListener('beforeinstallprompt', e => { e.preventDefault(); deferred = e as InstallEvent; });
  window.addEventListener('appinstalled', () => { deferred = null; });
}

export const isStandalone = (): boolean => {
  if (typeof window === 'undefined') return false;
  return Boolean(window.matchMedia?.('(display-mode: standalone)').matches || (navigator as unknown as { standalone?: boolean }).standalone === true);
};
export const isMobileDevice = (): boolean => typeof window !== 'undefined' && (/Android|iPhone|iPad|iPod/i.test(navigator.userAgent) || window.innerWidth < 700);
export const platformOf = (): 'ios' | 'android' | 'other' => {
  const ua = typeof navigator === 'undefined' ? '' : navigator.userAgent;
  return /iPhone|iPad|iPod/i.test(ua) ? 'ios' : /Android/i.test(ua) ? 'android' : 'other';
};
export const canPromptInstall = (): boolean => deferred !== null;
/** Abre o convite nativo de instalação (Android/Chrome). Devolve true se a pessoa aceitou. */
export const promptInstall = async (): Promise<boolean> => {
  if (!deferred) return false;
  const ev = deferred; deferred = null;
  try { await ev.prompt(); return (await ev.userChoice).outcome === 'accepted'; } catch { return false; }
};
