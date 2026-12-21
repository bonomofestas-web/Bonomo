import autoAnimate from '@formkit/auto-animate';

const registered = new WeakSet<HTMLElement>();
const controllers = new Map<HTMLElement, ReturnType<typeof autoAnimate>>();
let resumeTimer: ReturnType<typeof setTimeout> | undefined;

/** Desliga as animações por um instante: numa troca grande (busca, filtro) animar centenas de cards trava a tela. */
export const pauseListAnimations = (ms = 600) => {
  controllers.forEach((c, el) => { if (el.isConnected) c.disable(); else controllers.delete(el); });
  clearTimeout(resumeTimer);
  resumeTimer = setTimeout(() => controllers.forEach(c => c.enable()), ms);
};

/**
 * Ref callback: anima entrada, saida e reordenacao dos filhos diretos do elemento.
 * Seguro para usar em ref inline (nao registra o mesmo elemento duas vezes).
 * Ignora prefers-reduced-motion de propósito: o sistema é igual para todos (decisão do dono).
 */
export const animateList = (el: HTMLElement | null) => {
  if (!el || registered.has(el)) return;
  // Celular: medir e animar todos os itens a cada atualização pesa demais e trava a rolagem
  if (window.matchMedia('(max-width: 768px)').matches) return;
  registered.add(el);
  controllers.set(el, autoAnimate(el, { duration: 160, easing: 'ease-out', disrespectUserMotionPreference: true }));
};
