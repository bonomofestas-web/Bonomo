import { useEffect, useState } from 'react';
import { contractService } from '../services/contractService';

/** Ids dos cards de cliente que têm contrato (escopado por Master). null enquanto carrega. */
export function useContractClientIds(masterId: string): Set<string> | null {
  const [ids, setIds] = useState<Set<string> | null>(null);
  useEffect(() => {
    let alive = true;
    const load = () => { if (masterId) void contractService.getLinkedClientIds(masterId).then(res => { if (alive) setIds(res); }); };
    load();
    window.addEventListener('f5:contracts-changed', load);
    return () => { alive = false; window.removeEventListener('f5:contracts-changed', load); };
  }, [masterId]);
  return ids;
}
