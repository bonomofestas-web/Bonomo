// Executa no navegador os componentes assíncronos (server components) do OpenTask e suspende até os dados
// chegarem. O cache por chave evita refazer a consulta a cada renderização; refresh() troca a chave.
import { use, type ReactNode } from 'react';
import { useOtRouter } from './router';

const cache = new Map<string, Promise<ReactNode>>();

export function AsyncRender({ id, scope = 'path', load }: { id: string; scope?: 'path' | 'workspace'; load: () => Promise<ReactNode> }) {
  const r = useOtRouter();
  const ws = r.pathname.split('/')[2] ?? '';
  const key = `${id}|${scope === 'path' ? r.pathname : ws}|${r.refreshKey}`;
  let p = cache.get(key);
  if (!p) {
    p = load();
    cache.set(key, p);
    // mantém só as entradas recentes
    if (cache.size > 40) cache.delete(cache.keys().next().value as string);
  }
  return use(p);
}
