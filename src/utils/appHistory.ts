// Histórico do navegador dentro do portal (só no computador): trocar de aba ou de conversa vira uma entrada,
// então o botão Voltar volta para a tela anterior do sistema em vez de sair dele.
// O que não é navegação (salvar agendamento, abrir janela, normalizar URL) segue em replaceState.

/** Navegação por histórico vale só em tela grande; no celular o comportamento atual continua. */
export const useHistoryNav = (): boolean => typeof window !== 'undefined' && window.innerWidth >= 1024;

/** Grava a URL: nova entrada quando é navegação de verdade (mudou o endereço), senão só atualiza. */
export function writeUrl(url: URL, push: boolean): void {
  if (typeof window === 'undefined') return;
  const next = url.pathname + url.search + url.hash;
  const current = window.location.pathname + window.location.search + window.location.hash;
  if (next === current) return;
  if (push && useHistoryNav()) window.history.pushState({ f5: 1 }, '', next);
  else window.history.replaceState(window.history.state, '', next);
}
