import { useCallback, useEffect, useState } from 'react';

/** "Mais espaço na tela": o que fica escondido no computador. Vale para este navegador. */
export interface ViewPrefs {
  hideTopbar: boolean;
  compactChat: boolean;
  hideComposerTabs: boolean;
  compactCards: boolean;
}

// Chave nova = todo mundo volta ao padrão atual uma vez; depois vale a escolha de cada um
const KEY = 'f5_view_prefs_v2';
const EVENT = 'f5-view-prefs';
const DEFAULTS: ViewPrefs = { hideTopbar: true, compactChat: true, hideComposerTabs: true, compactCards: false };

const read = (): ViewPrefs => {
  try { return { ...DEFAULTS, ...JSON.parse(localStorage.getItem(KEY) || '{}') }; } catch { return DEFAULTS; }
};

export function useViewPrefs(): [ViewPrefs, (patch: Partial<ViewPrefs>) => void] {
  const [prefs, setPrefs] = useState<ViewPrefs>(read);
  useEffect(() => {
    const sync = () => setPrefs(read());
    window.addEventListener(EVENT, sync);
    window.addEventListener('storage', sync);
    return () => { window.removeEventListener(EVENT, sync); window.removeEventListener('storage', sync); };
  }, []);
  const update = useCallback((patch: Partial<ViewPrefs>) => {
    try { localStorage.setItem(KEY, JSON.stringify({ ...read(), ...patch })); } catch { /* ignora */ }
    window.dispatchEvent(new Event(EVENT));
  }, []);
  return [prefs, update];
}
