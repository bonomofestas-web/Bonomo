import { useEffect, useRef } from 'react';

/*
 * Utilitarios do "chrome" mobile do portal.
 * - useMobileFullscreen: telas cheias (conversa, detalhe, modal grande) pedem para esconder a barra inferior flutuante.
 *   Usa contador no body, entao varias telas podem pedir ao mesmo tempo.
 * - useMobileBack: o voltar do sistema (gesto de borda do Safari, botao voltar do Android) fecha a tela aberta
 *   em vez de sair do app.
 */

let fullscreenCount = 0;
const syncFullscreenAttr = () => {
  if (typeof document === 'undefined') return;
  if (fullscreenCount > 0) document.body.setAttribute('data-f5-fullscreen', '1');
  else document.body.removeAttribute('data-f5-fullscreen');
};

export const useMobileFullscreen = (active: boolean) => {
  useEffect(() => {
    if (!active) return;
    fullscreenCount += 1;
    syncFullscreenAttr();
    return () => {
      fullscreenCount = Math.max(0, fullscreenCount - 1);
      syncFullscreenAttr();
    };
  }, [active]);
};

// Quantos "voltar" programaticos ainda vao gerar popstate que deve ser ignorado
let pendingSelfBacks = 0;

export const useMobileBack = (active: boolean, onBack: () => void) => {
  const onBackRef = useRef(onBack);
  onBackRef.current = onBack;

  useEffect(() => {
    if (!active || typeof window === 'undefined') return;
    let closedBySystem = false;
    // Entrada extra no historico: o voltar do sistema consome esta entrada e fecha a tela
    window.history.pushState(window.history.state, '');

    const onPop = () => {
      if (pendingSelfBacks > 0) return;
      closedBySystem = true;
      window.removeEventListener('popstate', onPop);
      onBackRef.current();
    };
    window.addEventListener('popstate', onPop);

    return () => {
      window.removeEventListener('popstate', onPop);
      if (closedBySystem) return;
      // Fechada pela propria interface: remove a entrada empilhada, preservando a URL atual (sem lead_id etc.)
      const url = window.location.href;
      pendingSelfBacks += 1;
      const restore = () => {
        window.removeEventListener('popstate', restore);
        pendingSelfBacks = Math.max(0, pendingSelfBacks - 1);
        window.history.replaceState(window.history.state, '', url);
      };
      window.addEventListener('popstate', restore);
      window.history.back();
    };
  }, [active]);
};

/** true quando o alvo do toque esta dentro de uma folha inferior (MobileSheet) aberta por cima de outro painel. */
export const isInsideMobileSheet = (target: EventTarget | null): boolean =>
  target instanceof Element && Boolean(target.closest('.f5-sheet-backdrop'));
