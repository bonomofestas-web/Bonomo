import type { VercelRequest, VercelResponse } from '@vercel/node';

/** Domínios que podem chamar a API pelo navegador. Extra: env ALLOWED_ORIGINS (separado por vírgula). */
function allowed(): string[] {
  const base = ['https://sistemaf5.com.br', 'https://www.sistemaf5.com.br', 'https://app.sistemaf5.com.br'];
  const app = process.env.APP_URL;
  if (app) base.push(app.replace(/\/+$/, ''));
  for (const o of String(process.env.ALLOWED_ORIGINS || '').split(',')) if (o.trim()) base.push(o.trim().replace(/\/+$/, ''));
  if (process.env.VERCEL_ENV !== 'production') base.push('http://localhost:5173', 'http://127.0.0.1:5173');
  return base;
}

/** Libera CORS só para o domínio próprio. Origem desconhecida não recebe cabeçalho algum (o navegador bloqueia). */
export function applyCors(req: VercelRequest, res: VercelResponse, methods: string, headers = 'Content-Type, Authorization'): void {
  const origin = String(req.headers.origin || '');
  res.setHeader('Vary', 'Origin');
  if (origin && allowed().includes(origin)) {
    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Access-Control-Allow-Methods', methods);
    res.setHeader('Access-Control-Allow-Headers', headers);
  }
}
