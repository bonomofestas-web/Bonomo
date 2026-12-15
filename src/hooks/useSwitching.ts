import { useEffect, useState } from 'react';

/**
 * Verdadeiro logo depois de `key` mudar (e na primeira montagem), por um quadro de tela: dá tempo de o navegador pintar
 * o cinza de carregamento antes de montar a lista pesada.
 */
export const useSwitching = (key: string): boolean => {
  const [shown, setShown] = useState<string | null>(null);
  useEffect(() => {
    if (shown === key) return;
    let timer: number | undefined;
    const done = () => setShown(key);
    const frame = requestAnimationFrame(() => { timer = window.setTimeout(done, 0); });
    const fallback = window.setTimeout(done, 150); // aba em segundo plano não dispara o quadro
    return () => { cancelAnimationFrame(frame); window.clearTimeout(timer); window.clearTimeout(fallback); };
  }, [key, shown]);
  return shown !== key;
};
