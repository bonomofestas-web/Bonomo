/**
 * Cloudflare Turnstile (captcha). `getCaptchaToken(acao)` devolve um token novo, de uso único, para cada envio.
 * Fica invisível; só aparece uma caixa quando a Cloudflare pede interação. Sem VITE_TURNSTILE_SITE_KEY, ou se o
 * script não carregar, devolve undefined e o servidor (ou o Supabase) decide se aceita.
 */
const SITE_KEY = (import.meta.env.VITE_TURNSTILE_SITE_KEY || '').trim();
const SCRIPT_URL = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';
const TIMEOUT_MS = 120_000;

export type CaptchaAction = 'login' | 'password_reset' | 'first_access' | 'referral';

let loading: Promise<boolean> | null = null;

function loadScript(): Promise<boolean> {
  if ((window as any).turnstile) return Promise.resolve(true);
  loading ??= new Promise<boolean>(resolve => {
    const script = document.createElement('script');
    script.src = SCRIPT_URL;
    script.async = true;
    script.onload = () => resolve(true);
    script.onerror = () => { loading = null; script.remove(); resolve(false); };
    document.head.appendChild(script);
  });
  return loading;
}

export async function getCaptchaToken(action: CaptchaAction): Promise<string | undefined> {
  if (!SITE_KEY || typeof window === 'undefined' || !(await loadScript())) return undefined;
  const turnstile = (window as any).turnstile;

  const box = document.createElement('div');
  // Tela com um lugar reservado (ex.: acima do botão de entrar) mostra a caixa ali; sem ele, fica no rodapé
  const slot = Array.from(document.querySelectorAll<HTMLElement>('[data-captcha-slot]')).find(el => el.getClientRects().length > 0);
  box.style.cssText = slot
    ? 'display:flex;justify-content:center;min-height:0;overflow:hidden;'
    : 'position:fixed;left:50%;bottom:24px;transform:translateX(-50%);z-index:2147483647;';
  (slot || document.body).appendChild(box);

  return new Promise<string | undefined>(resolve => {
    let widgetId: string | undefined;
    let done = false;
    const finish = (token?: string) => {
      if (done) return;
      done = true;
      window.clearTimeout(timer);
      // Fora do callback do widget, para ele terminar antes de ser removido
      window.setTimeout(() => {
        if (widgetId) turnstile.remove(widgetId);
        box.remove();
      }, 0);
      resolve(token);
    };
    const timer = window.setTimeout(() => finish(), TIMEOUT_MS);
    widgetId = turnstile.render(box, {
      sitekey: SITE_KEY,
      action,
      // Na tela de entrada a caixa aparece sempre (com o símbolo da Cloudflare, "verificando"); nas outras, só quando pede clique
      appearance: slot ? 'always' : 'interaction-only',
      callback: (token: string) => finish(token),
      'error-callback': () => finish(),
    });
  });
}
