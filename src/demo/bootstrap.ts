// Precisa ser o PRIMEIRO import do app: troca o armazenamento do navegador por um em memória e grava os dados fictícios
// antes de qualquer módulo ler a conta. Nada vai para o banco nem para o navegador real; atualizar a página zera tudo.
import { isDemoMode, demoParam } from './demoMode';
import { buildDemoStorage } from './demoSeed';
import { buildTourStorage } from './tourSeed';

if (isDemoMode) {
  const data = new Map<string, string>();
  const api: Record<string, unknown> = {
    getItem: (k: string) => (data.has(k) ? data.get(k)! : null),
    setItem: (k: string, v: string) => { data.set(k, String(v)); },
    removeItem: (k: string) => { data.delete(k); },
    clear: () => data.clear(),
    key: (i: number) => Array.from(data.keys())[i] ?? null,
  };
  const memory = new Proxy(api, {
    get: (t, p) => (p === 'length' ? data.size : typeof p === 'string' && p in t ? t[p] : typeof p === 'string' ? (data.get(p) ?? undefined) : undefined),
    set: (_t, p, v) => { if (typeof p === 'string') data.set(p, String(v)); return true; },
    has: (t, p) => (typeof p === 'string' && (p in t || data.has(p))),
    ownKeys: () => Array.from(data.keys()),
    getOwnPropertyDescriptor: (_t, p) => (typeof p === 'string' && data.has(p) ? { value: data.get(p), enumerable: true, configurable: true, writable: true } : undefined),
    deleteProperty: (_t, p) => { if (typeof p === 'string') data.delete(p); return true; },
  }) as unknown as Storage;
  try { Object.defineProperty(window, 'localStorage', { value: memory, configurable: true }); } catch { /* navegador não deixa trocar: segue com o real */ }
  // Só o ?demo=sistema mostra a casa de festas com histórico; o passeio usa uma empresa genérica com um cliente de exemplo
  const seed = demoParam() === 'sistema' ? buildDemoStorage('dono', true) : buildTourStorage();
  Object.entries(seed).forEach(([k, v]) => memory.setItem(k, JSON.stringify(v)));
  // O banco fica desligado: qualquer chamada a /api devolve vazio em vez de tentar o servidor
  const realFetch = window.fetch.bind(window);
  window.fetch = (input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    if (/^(\/api\/|https?:\/\/[^/]*supabase\.co)/.test(url)) return Promise.resolve(new Response('{}', { status: 200, headers: { 'Content-Type': 'application/json' } }));
    return realFetch(input, init);
  };
}
