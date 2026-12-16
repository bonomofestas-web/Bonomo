import { useEffect } from 'react';
import { useAdminState } from '../context/AdminStateContext';

/** A busca também acha perdidos parados (que não vêm na carga): consulta o banco depois que a pessoa para de digitar. */
export const useColdLeadSearch = (term: string) => {
  const { loadColdLeads } = useAdminState();
  useEffect(() => {
    const q = term.trim();
    if (q.length < 3) return;
    const timer = window.setTimeout(() => { void loadColdLeads({ search: q, limit: 30 }); }, 350);
    return () => window.clearTimeout(timer);
  }, [term, loadColdLeads]);
};
