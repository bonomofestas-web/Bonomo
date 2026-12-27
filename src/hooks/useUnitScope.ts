import { useMemo, useState } from 'react';
import { useAdminState } from '../context/AdminStateContext';

/**
 * Negócio escolhida no topo. Toda tela que lista, filtra ou soma por unidade usa `unitVenues`
 * no lugar de `venues`: com uma unidade escolhida, só ela existe na tela.
 */
export const useUnitScope = () => {
  const { venues, activeVenueId } = useAdminState();
  const unitId = activeVenueId && venues.some(v => v.id === activeVenueId) ? activeVenueId : '';
  const unitVenues = useMemo(() => (unitId ? venues.filter(v => v.id === unitId) : venues), [venues, unitId]);
  return { unitId, unitVenues };
};

/**
 * Filtro próprio de negócios da tela (Dashboard e Produtividade): começa com o negócio do topo marcado, mas a pessoa
 * pode desmarcar ou somar outros, e aí vale o filtro. Lista vazia = todos. Trocar o negócio do topo volta ao padrão.
 */
export const useVenuePick = (unitId: string): [string[], (ids: string[]) => void] => {
  const [pick, setPick] = useState<{ unit: string; ids: string[] } | null>(null);
  const ids = useMemo(() => (pick && pick.unit === unitId ? pick.ids : unitId ? [unitId] : []), [pick, unitId]);
  return [ids, next => setPick({ unit: unitId, ids: next })];
};
