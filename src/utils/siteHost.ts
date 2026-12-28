/**
 * sistemaf5.com.br é o site da F5; o sistema fica em app.sistemaf5.com.br. Links públicos já enviados
 * (formulários, rastreáveis, convites do aniversariante, app do aniversariante) continuam abrindo no domínio principal.
 */
export const APP_ORIGIN = 'https://app.sistemaf5.com.br';

export const isSiteHost = (host: string) => host === 'sistemaf5.com.br' || host === 'www.sistemaf5.com.br';

// Parâmetros de quem quer o sistema (notificação, aba, retorno de e-mail de acesso)
const APP_PARAMS = ['tab', 'push', 'code', 'token_hash', 'type', 'demo', 'login', 'admin', 'portal', 'activate', 'collab_invite', 'invite_collab', 'crm_lead_id', 'lead_id'];

export type RootDecision = { action: 'site' } | { action: 'app'; url: string } | { action: 'keep' };

export function decideRoot(loc: { host: string; pathname: string; search: string; hash: string }, installed: boolean): RootDecision {
  if (!isSiteHost(loc.host)) return { action: 'keep' };
  const path = loc.pathname.replace(/\/+$/, '') || '/';
  const params = new URLSearchParams(loc.search);
  const toApp: RootDecision = { action: 'app', url: `${APP_ORIGIN}${loc.pathname}${loc.search}${loc.hash}` };
  // Telas que criam ou usam a sessão de quem trabalha no sistema
  if (/^\/(collab|primeiro-acesso|qr|admin)(\/|$)/.test(path)) return toApp;
  if (path !== '/') return { action: 'keep' };
  // saída de emergência: ?classico=1 abre o sistema no endereço antigo
  if (params.has('classico')) return { action: 'keep' };
  if (/access_token=|refresh_token=|type=(recovery|invite|magiclink|signup)|error_code=/.test(loc.hash)) return toApp;
  if (APP_PARAMS.some(k => params.has(k))) return toApp;
  // App instalado no celular antes da mudança: abre o sistema
  if (installed) return toApp;
  // App do aniversariante e convites por parâmetro seguem como estavam
  if (['debutante', 'd', 'slug', 'convite', 'invite', 'r', 'f', 'form', 'atualizacoes', 'changelog'].some(k => params.has(k)) || loc.hash.includes('debutante=')) return { action: 'keep' };
  return { action: 'site' };
}
