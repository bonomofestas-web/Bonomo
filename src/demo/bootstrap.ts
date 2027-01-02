// Precisa ser o PRIMEIRO import do app: troca o armazenamento do navegador por um em memória e grava os dados fictícios
// antes de qualquer módulo ler a conta. Nada vai para o banco nem para o navegador real; atualizar a página zera tudo.
import { isDemoMode, isDemoAccount, demoParam } from './demoMode';
import { buildDemoStorage } from './demoSeed';
import { buildTourStorage } from './tourSeed';
import { handleRest } from './demoRest';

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
  const seed = isDemoAccount ? buildDemoStorage('dono', true, true) : demoParam() === 'sistema' ? buildDemoStorage('dono', true) : buildTourStorage();
  Object.entries(seed).forEach(([k, v]) => memory.setItem(k, k === 'bonomo_admin_theme_v7' ? String(v) : JSON.stringify(v)));
  // Conta de demonstração: o envio de WhatsApp precisa de um servidor configurado (nunca é chamado de verdade, o fetch abaixo responde)
  if (isDemoAccount) { memory.setItem('f5_uazapi_server_url', 'https://demo.f5system.invalid'); memory.setItem('f5_first_steps_dismissed', '1'); }
  // O banco fica desligado: qualquer chamada a /api devolve vazio em vez de tentar o servidor
  const realFetch = window.fetch.bind(window);
  const json = (body: unknown) => Promise.resolve(new Response(JSON.stringify(body), { status: 200, headers: { 'Content-Type': 'application/json' } }));
  window.fetch = (input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    // O catálogo lê direto do banco: responde pelas tabelas fictícias em qualquer demonstração
    if (/supabase\.co\/rest\/v1\/(rpc\/f5_catalog|product_)/.test(url)) { const r = handleRest(url, init); if (r) return Promise.resolve(r); }
    if (isDemoAccount) {
      if (/^https?:\/\/[^/]*supabase\.co\/rest\/v1\//.test(url)) { const r = handleRest(url, init); if (r) return Promise.resolve(r); }
      // Envio do WhatsApp de mentira: responde como o servidor responderia e avisa o simulador (a conversa ganha vida)
      const send = url.match(/\/send\/(text|media|sticker|audio|contact|location)(\?|$)/);
      if (send) {
        let body: any = {};
        try { body = JSON.parse(String(init?.body || '{}')); } catch { /* corpo que não é JSON */ }
        const id = `demo-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
        window.dispatchEvent(new CustomEvent('f5-demo-outgoing', { detail: { number: String(body.number || ''), text: String(body.text || body.caption || ''), kind: send[1] } }));
        return json({ id, messageId: id, status: 'sent', key: { id } });
      }
      // Qualquer endereço de fora (UAZAPI, Orkesio, imagens remotas) é bloqueado: a demonstração nunca sai do navegador
      if (/^https?:\/\//.test(url) && !url.startsWith(window.location.origin) && !/\.(png|jpe?g|gif|webp|svg|css|woff2?)(\?|$)/i.test(url)) return json({});
    }
    if (/^(\/api\/|https?:\/\/[^/]*supabase\.co)/.test(url)) return json({});
    return realFetch(input, init);
  };
}
