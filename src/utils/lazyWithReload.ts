import React from 'react';

/** Tela sob demanda: se o arquivo for de uma versão anterior (deploy novo), recarrega a página uma vez. */
export const lazyWithReload = <T extends React.ComponentType<any>>(load: () => Promise<{ default: T }>) =>
  React.lazy(() => load().catch((err) => {
    const key = 'f5_chunk_reload_at';
    const last = Number(sessionStorage.getItem(key) || 0);
    if (Date.now() - last > 30000) {
      sessionStorage.setItem(key, String(Date.now()));
      window.location.reload();
      return new Promise<{ default: T }>(() => { /* aguarda o recarregamento */ });
    }
    throw err;
  }));

/** Mesma coisa para componentes exportados pelo nome. */
export const lazyNamed = <M, K extends keyof M>(load: () => Promise<M>, name: K) =>
  lazyWithReload(() => load().then(m => ({ default: m[name] as unknown as React.ComponentType<any> }))) as unknown as M[K];
