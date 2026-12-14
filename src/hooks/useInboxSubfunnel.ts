import { useEffect, useMemo, useState } from 'react';
import { contractService, type SubPlacements } from '../services/contractService';
import { isLinkedToParent } from '../utils/funnelFamily';
import type { CommercialFunnel } from '../types/admin';

/**
 * Visão de conversas no pós-venda com subfunis: o card do contrato aparece no subfunil com a etapa dele
 * (colocação), e a troca de etapa segue as mesmas regras do Kanban.
 */
export function useInboxSubfunnel(masterId: string, activeFunnel: CommercialFunnel | null | undefined, funnels: CommercialFunnel[]) {
  // subfunis de funil inteiro (pós-venda) da família do funil aberto
  const rootId = activeFunnel?.isPostSale ? activeFunnel.parentFunnelId || activeFunnel.id : '';
  const subs = useMemo(
    () => (rootId ? funnels.filter(f => f.isPostSale && f.parentFunnelId === rootId && !f.parentStageId) : []),
    [funnels, rootId],
  );
  const subIds = subs.map(f => f.id).join(',');
  const [placements, setPlacements] = useState<SubPlacements>(new Map());

  useEffect(() => {
    let alive = true;
    const load = () => {
      if (!masterId || !subIds) { setPlacements(new Map()); return; }
      void contractService.getSubfunnelPlacements(masterId, subIds.split(',')).then(map => { if (alive) setPlacements(map); });
    };
    load();
    window.addEventListener('f5:contracts-changed', load);
    return () => { alive = false; window.removeEventListener('f5:contracts-changed', load); };
  }, [masterId, subIds]);

  const openSub = subs.find(f => f.id === activeFunnel?.id) || null;
  const placed = openSub ? placements.get(openSub.id) : undefined;

  /** Troca a etapa do card. `movePrincipal` é a troca normal, usada fora do subfunil. */
  const changeStage = (cardId: string, stageId: string, movePrincipal: () => void) => {
    if (!rootId) { movePrincipal(); return; }
    const current = openSub || activeFunnel!;
    const lost = stageId === 'lost' || Boolean(current.stages?.find(s => s.id === stageId)?.isLoss);
    const linkedLost = openSub ? isLinkedToParent(openSub, 'lost') : subs.some(f => isLinkedToParent(f, 'lost'));
    if (lost && linkedLost && !window.confirm('O cancelamento vale também para os funis ligados a este contrato. Continuar?')) return;

    const own = placed?.get(cardId);
    if (openSub && own) {
      setPlacements(prev => new Map(prev).set(openSub.id, new Map(prev.get(openSub.id)).set(cardId, { ...own, stageId })));
      void contractService.updatePlacementStage(own.id, stageId, masterId).then(ok => {
        if (!ok) window.alert('Não foi possível mover o contrato.');
        window.dispatchEvent(new CustomEvent('f5:contracts-changed'));
      });
      return;
    }
    if (!openSub && stageId === 'completed') {
      // o principal só finaliza com os subfunis não ligados já finalizados
      const pending = subs.filter(f => {
        if (isLinkedToParent(f, 'won')) return false;
        const p = placements.get(f.id)?.get(cardId);
        return p && p.stageId !== 'completed';
      });
      if (pending.length) { window.alert(`Finalize antes em: ${pending.map(f => f.name).join(', ')}.`); return; }
    }
    movePrincipal();
  };

  return { openSubId: openSub?.id || '', placed, changeStage };
}
