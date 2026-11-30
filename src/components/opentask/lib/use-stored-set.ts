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

function readSet(key: string): Set<string> {
  try {
    return new Set<string>(JSON.parse(localStorage.getItem(key) ?? "[]"));
  } catch {
    return new Set<string>();
  }
}

/** Liga/desliga um id no conjunto guardado (e avisa quem estiver ouvindo). */
export function setStoredFlag(key: string, id: string, on: boolean) {
  const s = readSet(key);
  if (on) s.add(id);
  else s.delete(id);
  localStorage.setItem(key, JSON.stringify([...s]));
  listeners.forEach((l) => l());
}

/** Lê UM id do conjunto: o componente só renderiza de novo quando o valor DELE muda. */
export function useStoredFlag(key: string, id: string): boolean {
  return useSyncExternalStore(
    subscribe,
    () => readSet(key).has(id),
    () => false,
  );
}

/** Conjunto de ids guardado no localStorage (ex.: pastas recolhidas). Sincroniza entre abas. */
export function useStoredSet(key: string): [Set<string>, (id: string, on?: boolean) => void] {
  const raw = useSyncExternalStore(
    subscribe,
    () => localStorage.getItem(key) ?? "[]",
    () => "[]",
  );
  const set = useMemo(() => {
    try {
      return new Set<string>(JSON.parse(raw));
    } catch {
      return new Set<string>();
    }
  }, [raw]);

  const toggle = useCallback(
    (id: string, on?: boolean) => {
      let s: Set<string>;
      try {
        s = new Set<string>(JSON.parse(localStorage.getItem(key) ?? "[]"));
      } catch {
        s = new Set();
      }
      const want = on ?? !s.has(id);
      if (want) s.add(id);
      else s.delete(id);
      localStorage.setItem(key, JSON.stringify([...s]));
      listeners.forEach((l) => l());
    },
    [key],
  );

  return [set, toggle];
}
