import type { VercelRequest, VercelResponse } from '@vercel/node';
import publicForm from './_handlers/public-form.js';
import uazapiAdmin from './_handlers/uazapi-admin.js';
import whatsappReplay from './_handlers/whatsapp-replay.js';
import r2Cleanup from './_handlers/r2-cleanup.js';
import platform from './_handlers/platform.js';
import mcp from './_handlers/mcp.js';
import fiore from './_handlers/fiore.js';
import tv from './_handlers/tv.js';
import accountData from './_handlers/account-data.js';
import push from './_handlers/push.js';
import calls from './_handlers/calls.js';
import waEvents from './_handlers/wa-events.js';
import spaces from './_handlers/spaces.js';
import avatarReady from './_handlers/avatar-ready.js';
import qrLogin from './_handlers/qr-login.js';

/**
 * Uma função serverless para várias rotas: o plano Hobby da Vercel aceita no máximo 12 funções por deploy.
 * As URLs públicas não mudam: o vercel.json reescreve /api/<rota> para /api/hub?__fn=<rota> (a query original segue junto).
 * Arquivos em api/_handlers/ não viram funções (pasta com "_").
 */
const ROUTES: Record<string, (req: VercelRequest, res: VercelResponse) => unknown> = {
  'public-form': publicForm,
  'uazapi-admin': uazapiAdmin,
  'whatsapp-replay': whatsappReplay,
  'r2-cleanup': r2Cleanup,
  platform,
  account: accountData,
  mcp,
  fiore,
  tv,
  push,
  calls,
  'wa-events': waEvents,
  spaces,
  'avatar-ready': avatarReady,
  'qr-login': qrLogin,
};

const SLOW_MS = 3000;

export default async function handler(req: VercelRequest, res: VercelResponse) {
  const raw = req.query.__fn;
  const fn = Array.isArray(raw) ? raw[0] : raw;
  const route = fn ? ROUTES[fn] : undefined;
  if (!route) {
    res.statusCode = 404;
    res.setHeader('Content-Type', 'application/json');
    res.end(JSON.stringify({ error: 'Rota não encontrada.' }));
    return;
  }
  delete (req.query as Record<string, unknown>).__fn;
  // Requisição demorada vai para o registro da Vercel (só rota, ação e tempo: nada do conteúdo)
  const started = Date.now();
  try {
    return await route(req, res);
  } finally {
    const ms = Date.now() - started;
    // wa-events é uma conexão aberta de propósito
    if (ms > SLOW_MS && fn !== 'wa-events') console.warn(`[lento] ${fn} ${String(req.query.action || req.method).slice(0, 40)} ${ms}ms`);
  }
}
