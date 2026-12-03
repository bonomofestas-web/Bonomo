import { useCallback, useMemo, useSyncExternalStore } from "react";

const listeners = new Set<() => void>();

function subscribe(cb: () => void) {
  listeners.add(cb);
  window.addEventListener("storage", cb);
  return () => {
    listeners.delete(cb);
    window.removeEventListener("storage", cb);
  };
}

/** Apaga o valor guardado (ex.: descartar alterações não salvas de uma visualização). */
export function clearPersisted(key: string) {
  localStorage.removeItem(key);
  listeners.forEach((l) => l());
}

/** Junta o valor salvo ao padrão. Arrays são devolvidos como estão (espalhar um array num objeto
 *  gerava `{0: ...}` e quebrava o cronograma ao fazer `new Set(...)`). */
function merge<T extends object>(initial: T, parsed: unknown): T {
  if (Array.isArray(initial)) return (Array.isArray(parsed) ? parsed : initial) as T;
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return initial;
  return { ...initial, ...(parsed as Partial<T>) };
}

/**
 * Estado de objeto guardado no localStorage (preferências de visão: filtros, agrupamento...).
 * `initial` precisa ser uma constante estável (fora do componente). No servidor devolve `initial`,
 * então não há diferença de hidratação.
 */
export function usePersistedState<T extends object>(key: string, initial: T): [T, (update: Partial<T> | ((prev: T) => T)) => void] {
  const raw = useSyncExternalStore(
    subscribe,
    () => localStorage.getItem(key),
    () => null,
  );

  const value = useMemo<T>(() => {
    if (!raw) return initial;
    try {
      return merge(initial, JSON.parse(raw));
    } catch {
      return initial;
    }
  }, [raw, initial]);

  const set = useCallback(
    (update: Partial<T> | ((prev: T) => T)) => {
      let current = initial;
      try {
        const r = localStorage.getItem(key);
        if (r) current = merge(initial, JSON.parse(r));
      } catch {
        /* usa o padrão */
      }
      const next = typeof update === "function" ? update(current) : Array.isArray(current) ? (update as unknown as T) : { ...current, ...update };
      localStorage.setItem(key, JSON.stringify(next));
      listeners.forEach((l) => l());
    },
    [key, initial],
  );

  return [value, set];
}
