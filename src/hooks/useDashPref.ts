import { useCallback, useEffect, useRef, useState } from 'react';
import { dashboardPrefsService } from '../services/dashboardPrefsService';

/** Valor personalizado de uma tela do dashboard: abre pelo cache, confirma no banco e grava no banco a cada mudança. */
export function useDashPref<T>(masterId: string, userId: string, scope: string, initial: T): [T, (next: T | null) => void] {
  const initialRef = useRef(initial);
  const [value, setValue] = useState<T>(() => dashboardPrefsService.readCache<T>(masterId, userId, scope) ?? initial);
  useEffect(() => {
    let cancelled = false;
    setValue(dashboardPrefsService.readCache<T>(masterId, userId, scope) ?? initialRef.current);
    dashboardPrefsService.load<T>(masterId, userId, scope).then(remote => {
      if (cancelled || remote === undefined) return;
      if (remote === null) { dashboardPrefsService.writeCache(masterId, userId, scope, null); setValue(initialRef.current); }
      else { dashboardPrefsService.writeCache(masterId, userId, scope, remote); setValue(remote); }
    }).catch(() => { /* fica com o cache */ });
    return () => { cancelled = true; };
  }, [masterId, userId, scope]);
  const set = useCallback((next: T | null) => {
    setValue(next === null ? initialRef.current : next);
    dashboardPrefsService.writeCache(masterId, userId, scope, next);
    dashboardPrefsService.save(masterId, userId, scope, next).catch(() => { /* tenta de novo na próxima mudança */ });
  }, [masterId, userId, scope]);
  return [value, set];
}
