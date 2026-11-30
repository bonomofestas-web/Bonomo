// Roteador interno do OpenTask dentro do portal do F5 (substitui o App Router do Next.js).
// O caminho original do OpenTask ("/w/<ws>/l/<lista>?task=<id>") fica guardado no parâmetro ?ot= da URL,
// para links diretos, abrir em nova aba e voltar/avançar do navegador.
import { createContext, startTransition, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';

export const OT_PARAM = 'ot';

type RouterState = { pathname: string; search: string; refreshKey: number };
type RouterApi = RouterState & {
  searchParams: URLSearchParams;
  navigate: (href: string, replace?: boolean) => void;
  refresh: () => void;
};

const Ctx = createContext<RouterApi | null>(null);

let globalRefresh: (() => void) | null = null;
let refreshQueued = false;
/** Usado por revalidatePath (shim de next/cache): recarrega a rota atual depois da ação. */
export function scheduleRefresh() {
  if (refreshQueued) return;
  refreshQueued = true;
  queueMicrotask(() => {
    refreshQueued = false;
    globalRefresh?.();
  });
}

function split(href: string): { pathname: string; search: string } {
  const i = href.indexOf('?');
  return i < 0 ? { pathname: href, search: '' } : { pathname: href.slice(0, i), search: href.slice(i + 1) };
}

/** Caminho do OpenTask guardado na URL do navegador (ou null). */
export function readOtHref(): string | null {
  try {
    return new URLSearchParams(window.location.search).get(OT_PARAM);
  } catch {
    return null;
  }
}

/** Link do navegador para um caminho do OpenTask (mantém os demais parâmetros do portal). */
export function browserHrefFor(href: string): string {
  const url = new URL(window.location.href);
  url.searchParams.set(OT_PARAM, href);
  return url.pathname + url.search + url.hash;
}

export function OpenTaskRouterProvider({ initialHref, children }: { initialHref: string; children: ReactNode }) {
  const [state, setState] = useState<RouterState>(() => ({ ...split(initialHref), refreshKey: 0 }));

  const navigate = useCallback((href: string, replace = false) => {
    let target = href;
    if (target.startsWith('?')) target = state.pathname + target;
    const next = split(target);
    const browser = browserHrefFor(target);
    try {
      if (replace) window.history.replaceState(window.history.state, '', browser);
      else window.history.pushState(window.history.state, '', browser);
    } catch { /* ambiente sem history */ }
    startTransition(() => setState((s) => ({ ...s, ...next })));
  }, [state.pathname]);

  const refresh = useCallback(() => {
    startTransition(() => setState((s) => ({ ...s, refreshKey: s.refreshKey + 1 })));
  }, []);

  useEffect(() => {
    globalRefresh = refresh;
    return () => { if (globalRefresh === refresh) globalRefresh = null; };
  }, [refresh]);

  // voltar/avançar do navegador
  useEffect(() => {
    const onPop = () => {
      const href = readOtHref();
      if (href) startTransition(() => setState((s) => ({ ...s, ...split(href) })));
    };
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);

  // grava o caminho inicial na URL (sem criar entrada no histórico)
  useEffect(() => {
    try { window.history.replaceState(window.history.state, '', browserHrefFor(initialHref)); } catch { /* ignore */ }
  }, [initialHref]);

  const searchParams = useMemo(() => new URLSearchParams(state.search), [state.search]);
  const api = useMemo<RouterApi>(() => ({ ...state, searchParams, navigate, refresh }), [state, searchParams, navigate, refresh]);
  return <Ctx.Provider value={api}>{children}</Ctx.Provider>;
}

export function useOtRouter(): RouterApi {
  const r = useContext(Ctx);
  if (!r) throw new Error('OpenTask: roteador ausente');
  return r;
}
