// Chamadas à função /api/opentask-drive (Google Drive do OpenTask) com o token da sessão do F5.
import { supabase } from '../../../lib/supabase';
import { routineScope } from './routine-scope';

const ENDPOINT = '/api/opentask-drive';
const COOKIE = 'ot_at';

export async function sessionToken(): Promise<string | null> {
  const { data } = await supabase.auth.getSession();
  return data.session?.access_token ?? null;
}

/** Guarda o token num cookie restrito a /api, para <img>/<video> (/api/files/<id>) e para o OAuth do Drive. */
export function syncAuthCookie(token: string | null) {
  const secure = window.location.protocol === 'https:' ? '; Secure' : '';
  document.cookie = token
    ? `${COOKIE}=${encodeURIComponent(token)}; Path=/api; SameSite=Lax; Max-Age=3600${secure}`
    : `${COOKIE}=; Path=/api; SameSite=Lax; Max-Age=0${secure}`;
}

export async function driveApi<T>(action: string, opts: { method?: 'GET' | 'POST'; body?: Record<string, unknown>; query?: Record<string, string> } = {}): Promise<{ status: number; data: T }> {
  const token = await sessionToken();
  const q = new URLSearchParams({ action, ...(opts.query ?? {}) });
  const res = await fetch(`${ENDPOINT}?${q}`, {
    method: opts.method ?? (opts.body ? 'POST' : 'GET'),
    headers: { ...(routineScope() ? { 'x-f5-routine': routineScope() as string } : {}), ...(token ? { authorization: `Bearer ${token}` } : {}), ...(opts.body ? { 'content-type': 'application/json' } : {}) },
    body: opts.body ? JSON.stringify(opts.body) : undefined,
  });
  let data: T;
  try { data = (await res.json()) as T; } catch { data = { error: 'Resposta inesperada do servidor.' } as T; }
  return { status: res.status, data };
}

/** Endereço de navegação para conectar o Google Drive (usa o cookie da sessão). */
export const driveConnectUrl = (workspaceId: string) => `${ENDPOINT}?action=connect&ws=${encodeURIComponent(workspaceId)}`;
