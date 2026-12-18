import type { VercelRequest, VercelResponse } from '@vercel/node';
import publicForm from './_handlers/public-form.js';
import uazapiAdmin from './_handlers/uazapi-admin.js';
import opentaskDrive from './_handlers/opentask-drive.js';
import whatsappReplay from './_handlers/whatsapp-replay.js';
import r2Cleanup from './_handlers/r2-cleanup.js';
import platform from './_handlers/platform.js';
import mcp from './_handlers/mcp.js';
import fiore from './_handlers/fiore.js';
import tv from './_handlers/tv.js';
import accountData from './_handlers/account-data.js';
import push from './_handlers/push.js';

/**
 * Uma função serverless para várias rotas: o plano Hobby da Vercel aceita no máximo 12 funções por deploy.
 * As URLs públicas não mudam: o vercel.json reescreve /api/<rota> para /api/hub?__fn=<rota> (a query original segue junto).
 * Arquivos em api/_handlers/ não viram funções (pasta com "_").
 */
const ROUTES: Record<string, (req: VercelRequest, res: VercelResponse) => unknown> = {
  'public-form': publicForm,
  'uazapi-admin': uazapiAdmin,
  'opentask-drive': opentaskDrive,
  'whatsapp-replay': whatsappReplay,
  'r2-cleanup': r2Cleanup,
  platform,
  account: accountData,
  mcp,
  fiore,
  tv,
  push,
};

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
  return route(req, res);
}
