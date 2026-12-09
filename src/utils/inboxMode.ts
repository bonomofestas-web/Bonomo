import { useCallback, useEffect, useState } from 'react';

/**
 * Como a caixa de entrada e a ficha do lead convivem:
 * - 'optimized' (padrão): abrir a ficha recolhe a lista, e reabrir a lista fecha a ficha.
 * - 'free': as duas ficam abertas ao mesmo tempo; cada uma só fecha quando o usuário fecha.
 * Fica salvo neste navegador.
 */
export type InboxMode = 'optimized' | 'free';

const KEY = 'f5_inbox_mode';
const EVENT = 'f5-inbox-mode';

export const readInboxMode = (): InboxMode => {
  try { return localStorage.getItem(KEY) === 'free' ? 'free' : 'optimized'; } catch { return 'optimized'; }
};

export const writeInboxMode = (mode: InboxMode) => {
  try { localStorage.setItem(KEY, mode); } catch { /* ignora */ }
  window.dispatchEvent(new CustomEvent(EVENT, { detail: mode }));
};

export function useInboxMode(): [InboxMode, (mode: InboxMode) => void] {
  const [mode, setMode] = useState<InboxMode>(readInboxMode);
  useEffect(() => {
    const sync = () => setMode(readInboxMode());
    window.addEventListener(EVENT, sync);
    window.addEventListener('storage', sync);
    return () => { window.removeEventListener(EVENT, sync); window.removeEventListener('storage', sync); };
  }, []);
  const update = useCallback((next: InboxMode) => writeInboxMode(next), []);
  return [mode, update];
}
