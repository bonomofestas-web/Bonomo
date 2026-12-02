// Executa no navegador os componentes assíncronos (server components) do OpenTask e suspende até os dados
// chegarem. O cache por chave evita refazer a consulta a cada renderização; refresh() troca a chave.
// F5: ao trocar de página, as páginas de outros caminhos saem do cache (voltar para uma lista recarrega os dados
// em vez de mostrar a versão antiga); o shell do workspace expira após WORKSPACE_TTL; falhas nunca ficam no cache.
import { use, type ReactNode } from 'react';
import { useOtRouter } from './router';

type Entry = { promise: Promise<ReactNode>; path: string; scope: 'path' | 'workspace'; at: number };

const cache = new Map<string, Entry>();
const WORKSPACE_TTL = 60_000;
let lastPath: string | null = null;

/** Descarta as páginas de outros caminhos e o shell vencido (chamado quando o caminho muda). */
function prune(currentPath: string) {
  const now = Date.now();
  for (const [k, e] of cache) {
    if (e.scope === 'path' && e.path !== currentPath) cache.delete(k);
    else if (e.scope === 'workspace' && now - e.at > WORKSPACE_TTL) cache.delete(k);
  }
}

/** Esquece tudo (usado pelo "Tentar de novo" das telas de erro). */
export function clearAsyncCache() {
  cache.clear();
}

export function AsyncRender({ id, scope = 'path', load }: { id: string; scope?: 'path' | 'workspace'; load: () => Promise<ReactNode> }) {
  const r = useOtRouter();
  const ws = r.pathname.split('/')[2] ?? '';
  if (lastPath !== r.pathname) {
    lastPath = r.pathname;
    prune(r.pathname);
  }
  const key = `${id}|${scope === 'path' ? r.pathname : ws}|${r.refreshKey}`;
  let entry = cache.get(key);
  if (!entry) {
    const promise = load().catch((err: unknown) => {
      // falha não fica guardada: a próxima tentativa consulta de novo
      cache.delete(key);
      throw err;
    });
    entry = { promise, path: r.pathname, scope, at: Date.now() };
    cache.set(key, entry);
    // mantém só as entradas recentes
    if (cache.size > 40) cache.delete(cache.keys().next().value as string);
  }
  return use(entry.promise);
}
