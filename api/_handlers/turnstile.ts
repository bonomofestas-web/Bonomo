import type { VercelRequest } from '@vercel/node';

/**
 * Confere o token do Turnstile no servidor (siteverify). Sem TURNSTILE_SECRET_KEY o captcha está desligado e tudo
 * passa; com a chave, só passa token válido, da ação esperada e de um endereço listado em TURNSTILE_HOSTNAMES.
 */
export async function passesCaptcha(req: VercelRequest, token: unknown, action: string): Promise<boolean> {
  const secret = (process.env.TURNSTILE_SECRET_KEY || '').trim();
  if (!secret) return true;

  const hostnames = new Set((process.env.TURNSTILE_HOSTNAMES || '').split(',').map(h => h.trim()).filter(Boolean));
  // o sistema também atende em app.: vale sempre que o domínio principal estiver liberado
  if (hostnames.has('sistemaf5.com.br')) hostnames.add('app.sistemaf5.com.br');
  if (typeof token !== 'string' || !token || token.length > 2048 || !hostnames.size) return false;

  const ip = String(req.headers?.['x-forwarded-for'] || '').split(',')[0].trim();
  try {
    const r = await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      signal: AbortSignal.timeout(10_000),
      body: new URLSearchParams({ secret, response: token, ...(ip ? { remoteip: ip } : {}) }),
    });
    if (!r.ok) return false;
    const result: any = await r.json();
    const host = String(result.hostname || '');
    // endereço de cliente (empresa.app.) vale quando o domínio principal está liberado
    return result.success === true && result.action === action && (hostnames.has(host) || (hostnames.has('sistemaf5.com.br') && host.endsWith('.app.sistemaf5.com.br')));
  } catch {
    return false;
  }
}
