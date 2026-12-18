import { supabase, isSupabaseConfigured } from '../lib/supabase';

/** Notificações push (PWA) deste aparelho. No iPhone só existem com o sistema aberto pelo ícone da Tela de Início. */

const FLAG = 'f5_push_on';

export const isIos = (): boolean =>
  /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);

export const isStandalone = (): boolean =>
  window.matchMedia('(display-mode: standalone)').matches || (navigator as Navigator & { standalone?: boolean }).standalone === true;

export type PushState = 'on' | 'off' | 'blocked' | 'needs-home-screen' | 'unsupported';

const supported = (): boolean => 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;

/** Valor guardado no aparelho, para decisões imediatas (ex.: não mostrar pop-up no celular). */
export const pushActiveHere = (): boolean => {
  try { return localStorage.getItem(FLAG) === '1' && Notification.permission === 'granted'; } catch { return false; }
};

/** Liga o manifesto e o service worker. Chamado só no portal, para o app da debutante não virar "F5". */
export function setupPwa(): void {
  if (!document.querySelector('link[rel="manifest"]')) {
    const link = document.createElement('link');
    link.rel = 'manifest';
    link.href = '/manifest.webmanifest';
    document.head.appendChild(link);
  }
  if ('serviceWorker' in navigator) void navigator.serviceWorker.register('/sw.js').catch(() => undefined);
}

const currentSubscription = async (): Promise<PushSubscription | null> => {
  const registration = await navigator.serviceWorker.getRegistration('/');
  return registration ? registration.pushManager.getSubscription() : null;
};

const save = async (sub: PushSubscription): Promise<void> => {
  const json = sub.toJSON();
  const { error } = await supabase.rpc('f5_push_subscribe', {
    p_endpoint: sub.endpoint, p_p256dh: json.keys?.p256dh || '', p_auth: json.keys?.auth || '', p_user_agent: navigator.userAgent,
  });
  if (error) throw new Error('Não foi possível registrar este aparelho.');
  localStorage.setItem(FLAG, '1');
};

export async function getPushState(): Promise<PushState> {
  if (!supported()) return isIos() && !isStandalone() ? 'needs-home-screen' : 'unsupported';
  if (Notification.permission === 'denied') return 'blocked';
  return Notification.permission === 'granted' && localStorage.getItem(FLAG) === '1' && (await currentSubscription()) ? 'on' : 'off';
}

/** Precisa ser chamado por um toque do usuário (o navegador só pede permissão assim). */
export async function enablePush(): Promise<void> {
  if (!supported() || !isSupabaseConfigured) throw new Error('Este aparelho não recebe notificações por aqui.');
  const permission = await Notification.requestPermission();
  if (permission !== 'granted') throw new Error('Permissão negada. Libere as notificações nas configurações do aparelho.');
  const res = await fetch('/api/push?action=key');
  const key: string = res.ok ? (await res.json().catch(() => null))?.publicKey || '' : '';
  if (!key) throw new Error('As notificações ainda não foram configuradas no servidor.');
  setupPwa();
  const registration = await navigator.serviceWorker.ready;
  const bytes = Uint8Array.from(atob(key.replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0));
  const sub = (await registration.pushManager.getSubscription())
    || (await registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: bytes }));
  await save(sub);
  const session = (await supabase.auth.getSession()).data.session;
  if (session) void fetch('/api/push?action=test', { method: 'POST', headers: { Authorization: `Bearer ${session.access_token}` } });
}

/** Ao entrar na conta: o aparelho que já estava ligado passa a ser de quem entrou. */
export async function syncPush(): Promise<void> {
  if (!isSupabaseConfigured || !supported() || !pushActiveHere()) return;
  const sub = await currentSubscription();
  if (sub) await save(sub).catch(() => undefined);
}

/** Desligar ou sair da conta: o aparelho deixa de receber. Precisa rodar ANTES de encerrar a sessão. */
export async function disablePush(): Promise<void> {
  try {
    if (!supported()) return;
    const sub = await currentSubscription();
    localStorage.removeItem(FLAG);
    if (!sub) return;
    await supabase.rpc('f5_push_unsubscribe', { p_endpoint: sub.endpoint });
    await sub.unsubscribe();
  } catch { /* sair da conta nunca falha por causa disto */ }
}
