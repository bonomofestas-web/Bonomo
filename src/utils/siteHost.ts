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

export const APP_HOST = 'app.sistemaf5.com.br';

// O site e o sistema não enxergam o armazenamento um do outro: o sistema avisa quem está logado por um
// cookie do domínio, só com o primeiro nome. Nada de sessão ou token passa por ele.
const WHO = 'f5_quem';

/** Nome de quem está logado neste endereço (só com o token de sessão junto, para não sobrar nome depois de sair). */
export const storedSessionName = (): string => {
  try {
    if (!Object.keys(localStorage).some(k => /^sb-.+-auth-token$/.test(k))) return '';
    const user = JSON.parse(localStorage.getItem('bonomo_admin_user_v7') || 'null');
    return typeof user?.name === 'string' ? user.name.trim() : '';
  } catch { return ''; }
};

/** No sistema: mantém o cookie igual à sessão (entrou, grava; saiu, apaga). */
export function publishSession(): () => void {
  if (window.location.host !== APP_HOST) return () => undefined;
  const write = () => {
    const first = storedSessionName().split(/\s+/)[0] || '';
    document.cookie = `${WHO}=${encodeURIComponent(first)}; Domain=sistemaf5.com.br; Path=/; Secure; SameSite=Lax; Max-Age=${first ? 2592000 : 0}`;
  };
  write();
  const timer = window.setInterval(write, 3000);
  return () => window.clearInterval(timer);
}

/** No site: primeiro nome de quem está logado no sistema. */
export const appSessionName = (): string => {
  const found = document.cookie.match(new RegExp(`(?:^|;\\s*)${WHO}=([^;]+)`))?.[1];
  try { return found ? decodeURIComponent(found) : ''; } catch { return ''; }
};

/** No domínio principal: apaga a sessão e os avisos que sobraram de quando o sistema abria aqui. */
export function clearOldSystemLeftovers(): void {
  if (!isSiteHost(window.location.host)) return;
  try {
    Object.keys(localStorage).filter(k => /^sb-.+-auth-token/.test(k) || k.startsWith('bonomo_admin_')).forEach(k => localStorage.removeItem(k));
  } catch { /* sem armazenamento */ }
  void navigator.serviceWorker?.getRegistrations().then(list => list.forEach(r => void r.unregister())).catch(() => undefined);
}
