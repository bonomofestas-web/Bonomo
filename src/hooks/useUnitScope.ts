import { useMemo } from 'react';
import { useAdminState } from '../context/AdminStateContext';

/**
 * Unidade escolhida no topo. Toda tela que lista, filtra ou soma por unidade usa `unitVenues`
 * no lugar de `venues`: com uma unidade escolhida, só ela existe na tela.
 */
export const useUnitScope = () => {
  const { venues, activeVenueId } = useAdminState();
  const unitId = activeVenueId && venues.some(v => v.id === activeVenueId) ? activeVenueId : '';
  const unitVenues = useMemo(() => (unitId ? venues.filter(v => v.id === unitId) : venues), [venues, unitId]);
  return { unitId, unitVenues };
};
