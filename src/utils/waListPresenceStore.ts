/**
 * "digitando..." / "gravando áudio..." da lista de conversas do WhatsApp, FORA do estado do React.
 *
 * Antes era estado da raiz da tela do WhatsApp (17 mil linhas): cada evento de digitação de qualquer contato,
 * de qualquer chip, redesenhava a tela inteira, várias vezes por segundo. Agora cada linha da lista assina só
 * o próprio telefone (useSyncExternalStore) e só ela redesenha.
 *
 * Chave = últimos 8 dígitos do telefone.
 */
export type ListPresenceKind = 'composing' | 'recording';

const state = new Map<string, ListPresenceKind>();
const timers = new Map<string, ReturnType<typeof setTimeout>>();
const listeners = new Map<string, Set<() => void>>();

const notify = (key: string) => listeners.get(key)?.forEach(fn => fn());

/** Marca (ou limpa, com null) a presença de um telefone. Expira sozinha (10 s digitando, 15 s gravando). */
export function setListPresence(key: string, kind: ListPresenceKind | null): void {
  if (!key) return;
  const prevTimer = timers.get(key);
  if (prevTimer) clearTimeout(prevTimer);
  timers.delete(key);
  if (!kind) {
    if (state.delete(key)) notify(key);
    return;
  }
  const changed = state.get(key) !== kind;
  state.set(key, kind);
  timers.set(key, setTimeout(() => {
    timers.delete(key);
    if (state.delete(key)) notify(key);
  }, kind === 'recording' ? 15000 : 10000));
  if (changed) notify(key); // evento repetido ("composing" a cada poucos segundos) só renova o prazo
}

export function getListPresence(key: string): ListPresenceKind | undefined {
  return state.get(key);
}

export function subscribeListPresence(key: string, cb: () => void): () => void {
  let set = listeners.get(key);
  if (!set) { set = new Set(); listeners.set(key, set); }
  set.add(cb);
  return () => {
    set!.delete(cb);
    if (set!.size === 0) listeners.delete(key);
  };
}

/** Limpa tudo (ao desmontar a tela). */
export function clearListPresence(): void {
  timers.forEach(t => clearTimeout(t));
  timers.clear();
  const keys = Array.from(state.keys());
  state.clear();
  keys.forEach(notify);
}
