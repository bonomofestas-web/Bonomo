import { useCallback, useEffect, useRef } from 'react';

/**
 * Trocar de funil com uma conversa aberta: continua na conversa da mesma pessoa no funil de destino.
 * Sem cadastro lá, fica o comportamento normal (quadro).
 */
export function useKeepCardAcrossFunnels(opts: {
  funnelId: string | null | undefined;
  isInbox: boolean;
  /** Card pedido de fora (busca, notificação): quando muda junto com o funil, ele manda. */
  requestedCardId: string | null;
  find: (targetFunnelId: string, cardId: string) => string | null;
  keep: (cardId: string) => void;
  missing: (cardId: string, targetFunnelId: string) => void;
}) {
  // card aberto em cada funil (a caixa de entrada nova avisa antes deste efeito rodar)
  const openCards = useRef(new Map<string, string | null>());
  const previous = useRef({ funnelId: opts.funnelId, isInbox: opts.isInbox, requestedCardId: opts.requestedCardId });

  useEffect(() => {
    const before = previous.current;
    const { funnelId, isInbox, requestedCardId } = opts;
    previous.current = { funnelId, isInbox, requestedCardId };
    if (before.funnelId === funnelId || !before.isInbox || !before.funnelId || !funnelId) return;
    if (requestedCardId && requestedCardId !== before.requestedCardId) return;
    const card = openCards.current.get(before.funnelId);
    if (!card) return;
    const found = opts.find(funnelId, card);
    if (found) opts.keep(found);
    else opts.missing(card, funnelId);
  });

  return useCallback((funnelId: string | null | undefined, cardId: string | null) => {
    if (funnelId) openCards.current.set(funnelId, cardId);
  }, []);
}
