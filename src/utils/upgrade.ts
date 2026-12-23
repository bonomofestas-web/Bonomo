/** Abre a página de upgrade (o AdminPortal escuta este evento). */
export const OPEN_UPGRADE_EVENT = 'f5:open-upgrade';
export const openUpgrade = () => window.dispatchEvent(new Event(OPEN_UPGRADE_EVENT));
