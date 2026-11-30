// F5: ponte entre a barra de busca do topo do portal (fora do módulo) e o roteador do Projetos.
// O OpenTaskView registra o workspace e a navegação enquanto está montado.
type Bridge = { workspaceId: string; navigate: (href: string) => void } | null;

let current: Bridge = null;
const listeners = new Set<() => void>();

export const searchBridge = {
  get: (): Bridge => current,
  set(b: Bridge) {
    current = b;
    listeners.forEach((l) => l());
  },
  subscribe(l: () => void) {
    listeners.add(l);
    return () => {
      listeners.delete(l);
    };
  },
};
