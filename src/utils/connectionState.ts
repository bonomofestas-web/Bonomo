/**
 * Última situação conhecida de cada número de WhatsApp (pelo token), venha de onde vier: aviso da UAZAPI,
 * consulta de status ou banco em tempo real. Vale a informação mais recente. Sem informação = não bloqueia.
 */
import { useSyncExternalStore } from 'react';

const state = new Map<string, boolean>();
const listeners = new Set<() => void>();
let version = 0;

export const setConnection = (token: string | undefined | null, connected: boolean) => {
  const key = (token || '').trim();
  if (!key || state.get(key) === connected) return;
  state.set(key, connected);
  version += 1;
  listeners.forEach(fn => fn());
};

/** Entende só o que é claro; "conectando" e valores desconhecidos não mudam nada. */
export const setConnectionFromStatus = (token: string, status: unknown) => {
  const s = typeof status === 'string' ? status.toLowerCase() : '';
  if (s === 'connected' || s === 'open') setConnection(token, true);
  else if (s === 'disconnected' || s === 'close' || s === 'hibernated') setConnection(token, false);
};

/** true/false quando já se sabe; undefined quando não há informação. */
export const connectionOf = (token: string | undefined | null) => state.get((token || '').trim());

/** A tela se redesenha quando qualquer número muda de situação. */
export const useConnectionVersion = () => useSyncExternalStore(
  fn => { listeners.add(fn); return () => { listeners.delete(fn); }; },
  () => version,
);
