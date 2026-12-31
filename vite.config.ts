import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { existsSync, readFileSync } from 'node:fs';
import { execSync } from 'node:child_process';
/** SOMENTE DEV: Supabase Storage do staging (.env.local), bucket media, sob local_dev/. Substitui o R2 (descontinuado). */
async function devStorage() {
  const env = loadEnv('development', process.cwd(), '');
  const url = (env.VITE_SUPABASE_URL || '').replace(/\/$/, '');
  const key = env.SUPABASE_SERVICE_ROLE_KEY || '';
  if (!url || !key) throw new Error('VITE_SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY ausentes no .env.local');
  const { createClient } = await import('@supabase/supabase-js');
  const sb = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
  return { bucket: sb.storage.from('media'), publicUrl: (k: string) => `${url}/storage/v1/object/public/media/${k}` };
}

function r2DevUploadPlugin() {
  return {
    name: 'r2-dev-upload-middleware',
    configureServer(server: any) {
      // -1. SOMENTE DEV: simula o R2 servindo PDFs do proprio computador. So entrega arquivos listados no manifesto
      // (id -> caminho), definido por LOCAL_DOCS_MANIFEST; sem a variavel o endpoint nao existe.
      server.middlewares.use('/local-docs', (req: any, res: any) => {
        try {
          const manifestPath = loadEnv('development', process.cwd(), '').LOCAL_DOCS_MANIFEST || process.env.LOCAL_DOCS_MANIFEST;
          if (!manifestPath || !existsSync(manifestPath)) { res.statusCode = 404; return res.end('Manifesto local nao configurado.'); }
          const id = String(req.url || '').split('?')[0].replace(/^\/+/, '').replace(/\.pdf$/i, '');
          const manifest = JSON.parse(readFileSync(manifestPath, 'utf-8')) as Record<string, string>;
          const file = /^[a-f0-9]{16}$/.test(id) ? manifest[id] : undefined;
          if (!file || !existsSync(file)) { res.statusCode = 404; return res.end('Arquivo nao encontrado.'); }
          res.setHeader('Content-Type', 'application/pdf');
          res.setHeader('Content-Disposition', 'inline');
          res.end(readFileSync(file));
        } catch (err: any) {
          res.statusCode = 500;
          res.end(err?.message || 'Falha ao servir arquivo local.');
        }
      });

      // 0. Endpoint /api/referral em desenvolvimento: executa o mesmo handler serverless de api/referral.ts
      server.middlewares.use('/api/referral', async (req: any, res: any) => {
        const env = loadEnv('development', process.cwd(), '');
        for (const k of ['VITE_SUPABASE_URL', 'VITE_SUPABASE_ANON_KEY', 'SUPABASE_SERVICE_ROLE_KEY', 'TURNSTILE_SECRET_KEY', 'TURNSTILE_HOSTNAMES']) {
          if (env[k]) process.env[k] = env[k];
        }
        let raw = '';
        req.on('data', (chunk: any) => { raw += chunk; });
        req.on('end', async () => {
          const send = (status: number, payload: unknown) => {
            res.statusCode = status;
            res.setHeader('Content-Type', 'application/json');
            res.end(JSON.stringify(payload));
          };
          try {
            let body: any = {};
            try { body = raw ? JSON.parse(raw) : {}; } catch { return send(400, { ok: false, error: 'JSON inválido.' }); }
            const vres: any = {
              setHeader: (k: string, v: string) => res.setHeader(k, v),
              status: (code: number) => { res.statusCode = code; return vres; },
              json: (payload: unknown) => { send(res.statusCode || 200, payload); return vres; },
              end: () => { res.end(); return vres; },
            };
            const mod = await server.ssrLoadModule('/api/referral.ts');
            await mod.default({ method: req.method, body, query: {} }, vres);
          } catch (err: any) {
            send(500, { ok: false, error: err?.message || 'Erro no endpoint de indicação.' });
          }
        });
      });

      // 0a. Endpoint /api/public-form (formulário público das origens) em desenvolvimento: mesmo handler de api/public-form.ts
      server.middlewares.use('/api/public-form', async (req: any, res: any) => {
        const env = loadEnv('development', process.cwd(), '');
        for (const k of ['VITE_SUPABASE_URL', 'VITE_SUPABASE_ANON_KEY', 'SUPABASE_SERVICE_ROLE_KEY']) {
          if (env[k]) process.env[k] = env[k];
        }
        let raw = '';
        req.on('data', (chunk: any) => { raw += chunk; });
        req.on('end', async () => {
          const send = (status: number, payload: unknown) => {
            res.statusCode = status;
            res.setHeader('Content-Type', 'application/json');
            res.end(JSON.stringify(payload));
          };
          try {
            let body: any = {};
            try { body = raw ? JSON.parse(raw) : {}; } catch { return send(400, { ok: false, error: 'JSON inválido.' }); }
            const vres: any = {
              setHeader: (k: string, v: string) => res.setHeader(k, v),
              status: (code: number) => { res.statusCode = code; return vres; },
              json: (payload: unknown) => { send(res.statusCode || 200, payload); return vres; },
              end: () => { res.end(); return vres; },
            };
            const mod = await server.ssrLoadModule('/api/_handlers/public-form.ts');
            const query = Object.fromEntries(new URL(req.originalUrl || req.url, 'http://localhost').searchParams);
            await mod.default({ method: req.method, body, query, headers: req.headers, socket: req.socket }, vres);
          } catch (err: any) {
            send(500, { ok: false, error: err?.message || 'Erro no formulário público.' });
          }
        });
      });

      // 0a2. Endpoint /api/mcp (agentes de IA via MCP + gestão ?action=admin) em desenvolvimento: mesmo handler de api/_handlers/mcp.ts
      server.middlewares.use('/api/mcp', async (req: any, res: any) => {
        const env = loadEnv('development', process.cwd(), '');
        for (const k of ['VITE_SUPABASE_URL', 'VITE_SUPABASE_ANON_KEY', 'SUPABASE_SERVICE_ROLE_KEY', 'UAZAPI_SERVER_URL', 'VITE_UAZAPI_SERVER_URL', 'AI_KEYS_ENCRYPTION_KEY']) {
          if (env[k]) process.env[k] = env[k];
        }
        let raw = '';
        req.on('data', (chunk: any) => { raw += chunk; });
        req.on('end', async () => {
          try {
            let body: any = undefined;
            if (raw) { try { body = JSON.parse(raw); } catch { body = raw; } }
            const query = Object.fromEntries(new URL(req.originalUrl || req.url, 'http://localhost').searchParams);
            const mod = await server.ssrLoadModule('/api/_handlers/mcp.ts');
            await mod.default({ method: req.method, body, query, headers: req.headers, socket: req.socket }, res);
          } catch (err: any) {
            res.statusCode = 500;
            res.setHeader('Content-Type', 'application/json');
            res.end(JSON.stringify({ error: err?.message || 'Erro no MCP.' }));
          }
        });
      });

      // 0a2b. Endpoint /api/fiore (telas do Fiore) em desenvolvimento. Sem as chaves da UAZAPI: nada sai por WhatsApp daqui.
      server.middlewares.use('/api/fiore', (req: any, res: any) => {
        const env = loadEnv('development', process.cwd(), '');
        for (const k of ['VITE_SUPABASE_URL', 'VITE_SUPABASE_ANON_KEY', 'SUPABASE_SERVICE_ROLE_KEY', 'AI_KEYS_ENCRYPTION_KEY', 'PUBLIC_APP_URL']) if (env[k]) process.env[k] = env[k];
        let raw = '';
        req.on('data', (chunk: any) => { raw += chunk; });
        req.on('end', async () => {
          try {
            let body: any = undefined;
            if (raw) { try { body = JSON.parse(raw); } catch { body = raw; } }
            const query = Object.fromEntries(new URL(req.originalUrl || req.url, 'http://localhost').searchParams);
            const mod = await server.ssrLoadModule('/api/_handlers/fiore.ts');
            await mod.default({ method: req.method, body, query, headers: req.headers, socket: req.socket }, res);
          } catch (err: any) {
            res.statusCode = 500;
            res.setHeader('Content-Type', 'application/json');
            res.end(JSON.stringify({ error: err?.message || 'Erro no Fiore.' }));
          }
        });
      });

      // 0a3. Endpoint /api/tv (Modo TV: link externo e pré-visualização) em desenvolvimento
      server.middlewares.use('/api/tv', (req: any, res: any) => {
        const env = loadEnv('development', process.cwd(), '');
        for (const k of ['VITE_SUPABASE_URL', 'SUPABASE_SERVICE_ROLE_KEY']) if (env[k]) process.env[k] = env[k];
        let raw = '';
        req.on('data', (chunk: any) => { raw += chunk; });
        req.on('end', async () => {
          try {
            let body: any = undefined;
            if (raw) { try { body = JSON.parse(raw); } catch { body = raw; } }
            const mod = await server.ssrLoadModule('/api/_handlers/tv.ts');
            await mod.default({ method: req.method, body, query: {}, headers: req.headers, socket: req.socket }, res);
          } catch (err: any) {
            res.statusCode = 500;
            res.setHeader('Content-Type', 'application/json');
            res.end(JSON.stringify({ error: err?.message || 'Erro na TV.' }));
          }
        });
      });

      // 0b. Endpoint /api/survey (pesquisas publicas) em desenvolvimento: mesmo handler serverless de api/survey.ts
      server.middlewares.use('/api/survey', async (req: any, res: any) => {
        const env = loadEnv('development', process.cwd(), '');
        for (const k of ['VITE_SUPABASE_URL', 'VITE_SUPABASE_ANON_KEY', 'SUPABASE_SERVICE_ROLE_KEY']) {
          if (env[k]) process.env[k] = env[k];
        }
        let raw = '';
        req.on('data', (chunk: any) => { raw += chunk; });
        req.on('end', async () => {
          const send = (status: number, payload: unknown) => {
            res.statusCode = status;
            res.setHeader('Content-Type', 'application/json');
            res.end(JSON.stringify(payload));
          };
          try {
            let body: any = {};
            try { body = raw ? JSON.parse(raw) : {}; } catch { return send(400, { ok: false, error: 'JSON inválido.' }); }
            const query = Object.fromEntries(new URL(req.url || '', 'http://localhost').searchParams.entries());
            const vres: any = {
              setHeader: (k: string, v: string) => res.setHeader(k, v),
              status: (code: number) => { res.statusCode = code; return vres; },
              json: (payload: unknown) => { send(res.statusCode || 200, payload); return vres; },
              end: () => { res.end(); return vres; },
            };
            const mod = await server.ssrLoadModule('/api/survey.ts');
            await mod.default({ method: req.method, body, query, headers: req.headers, socket: req.socket }, vres);
          } catch (err: any) {
            send(500, { ok: false, error: err?.message || 'Erro no endpoint de pesquisa.' });
          }
        });
      });

      // 1. Endpoint /api/presign para desenvolvimento local com isolamento local_dev/
      server.middlewares.use('/api/presign', async (req: any, res: any) => {
        if (req.method === 'OPTIONS') {
          res.statusCode = 200;
          res.setHeader('Access-Control-Allow-Origin', '*');
          res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
          res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
          res.end();
          return;
        }

        if (req.method !== 'POST') {
          res.statusCode = 405;
          res.setHeader('Content-Type', 'application/json');
          res.end(JSON.stringify({ error: 'Method not allowed' }));
          return;
        }

        let body = '';
        req.on('data', (chunk: any) => { body += chunk; });
        req.on('end', async () => {
          try {
            const { fileName, contentType, folder = 'videos', customKey } = JSON.parse(body || '{}');
            if (!contentType) {
              res.statusCode = 400;
              res.setHeader('Content-Type', 'application/json');
              res.end(JSON.stringify({ error: 'contentType não fornecido' }));
              return;
            }

            const ext = fileName ? fileName.split('.').pop() : (contentType ? contentType.split('/')[1] : 'bin');
            const timestamp = Date.now();
            const randomHex = Math.random().toString(36).substring(2, 8);
            // Regra 5 do AGENTS.md: Todo upload local é isolado sob o prefixo local_dev/
            const cleanFolder = (folder || 'uploads').replace(/^\/+|\/+$/g, '');
            const devFolder = `local_dev/${cleanFolder}`;
            const key = customKey ? `${devFolder}/${customKey}` : `${devFolder}/${timestamp}_${randomHex}.${ext}`;

            const storage = await devStorage();
            const { data: signed, error: signErr } = await storage.bucket.createSignedUploadUrl(key, { upsert: true });
            if (signErr || !signed) throw new Error(signErr?.message || 'Falha ao gerar URL de upload');
            const presignedUrl = signed.signedUrl;

            res.statusCode = 200;
            res.setHeader('Content-Type', 'application/json');
            res.setHeader('Access-Control-Allow-Origin', '*');
            res.end(JSON.stringify({
              success: true,
              presignedUrl,
              publicUrl: storage.publicUrl(key),
              key,
            }));
          } catch (err: any) {
            console.error('[Storage Dev Presign Error]:', err);
            res.statusCode = 500;
            res.setHeader('Content-Type', 'application/json');
            res.end(JSON.stringify({ error: err.message || 'Falha ao gerar presigned URL' }));
          }
        });
      });

      // 2. Endpoint legado /api/upload caso ocorra fallback
      server.middlewares.use('/api/upload', async (req: any, res: any) => {
        if (req.method !== 'POST') {
          res.statusCode = 405;
          res.setHeader('Content-Type', 'application/json');
          res.end(JSON.stringify({ error: 'Method not allowed' }));
          return;
        }

        let body = '';
        req.on('data', (chunk: any) => { body += chunk; });
        req.on('end', async () => {
          try {
            const { fileBase64, fileName, contentType, folder = 'uploads', customKey } = JSON.parse(body || '{}');
            if (!fileBase64) {
              res.statusCode = 400;
              res.setHeader('Content-Type', 'application/json');
              res.end(JSON.stringify({ error: 'Missing fileBase64' }));
              return;
            }

            const base64Data = fileBase64.replace(/^data:([A-Za-z-+/]+);base64,/, '');
            const buffer = Buffer.from(base64Data, 'base64');
            const ext = fileName ? fileName.split('.').pop() : (contentType ? contentType.split('/')[1] : 'bin');
            const timestamp = Date.now();
            const randomHex = Math.random().toString(36).substring(2, 8);
            // Isolamento de Desenvolvimento: uploads locais são salvos exclusivamente em local_dev/
            const cleanFolder = (folder || 'uploads').replace(/^\/+|\/+$/g, '');
            const devFolder = `local_dev/${cleanFolder}`;
            const key = customKey ? `${devFolder}/${customKey}` : `${devFolder}/${timestamp}_${randomHex}.${ext}`;

            const storage = await devStorage();
            const { error: upErr } = await storage.bucket.upload(key, buffer, { contentType: contentType || 'application/octet-stream', cacheControl: '31536000', upsert: true });
            if (upErr) throw new Error(upErr.message);
            const finalUrl = storage.publicUrl(key);
            res.statusCode = 200;
            res.setHeader('Content-Type', 'application/json');
            res.end(JSON.stringify({ success: true, url: finalUrl, key }));
          } catch (err: any) {
            console.error('[Storage Dev Upload Error]:', err);
            res.statusCode = 500;
            res.setHeader('Content-Type', 'application/json');
            res.end(JSON.stringify({ error: err.message || 'Upload failed' }));
          }
        });
      });
    }
  };
}

function inviteDevPlugin() {
  return {
    name: 'invite-dev-middleware',
    configureServer(server: any) {
      // Mesmo handler da produção (a cópia antiga convidava sem exigir login)
      server.middlewares.use('/api/invite-collaborator', (req: any, res: any) => {
        const env = loadEnv('development', process.cwd(), '');
        for (const key of ['VITE_SUPABASE_URL', 'VITE_SUPABASE_ANON_KEY', 'SUPABASE_SERVICE_ROLE_KEY']) {
          if (env[key]) process.env[key] = env[key];
        }
        let raw = '';
        req.on('data', (chunk: any) => { raw += chunk; });
        req.on('end', async () => {
          const send = (status: number, payload: unknown) => {
            res.statusCode = status;
            res.setHeader('Content-Type', 'application/json');
            res.end(JSON.stringify(payload));
          };
          try {
            let body: any = {};
            try { body = raw ? JSON.parse(raw) : {}; } catch { return send(400, { error: 'JSON inválido.' }); }
            const vres: any = {
              setHeader: (k: string, v: string) => res.setHeader(k, v),
              status: (code: number) => { res.statusCode = code; return vres; },
              json: (payload: unknown) => { send(res.statusCode || 200, payload); return vres; },
              end: () => { res.end(); return vres; },
            };
            const mod = await server.ssrLoadModule('/api/invite-collaborator.ts');
            await mod.default({ method: req.method, body, query: {}, headers: req.headers, socket: req.socket }, vres);
          } catch (err: any) {
            send(500, { error: err?.message || 'Erro interno' });
          }
        });
      });
    }
  };
}


function r2ImageProxyPlugin() {
  return {
    name: 'r2-image-proxy-middleware',
    configureServer(server: any) {
      server.middlewares.use('/api/proxy-image', async (req: any, res: any) => {
        if (req.method === 'OPTIONS') {
          res.statusCode = 200;
          res.setHeader('Access-Control-Allow-Origin', '*');
          res.setHeader('Access-Control-Allow-Methods', 'GET, OPTIONS');
          res.setHeader('Access-Control-Allow-Headers', '*');
          res.end();
          return;
        }

        try {
          const urlObj = new URL(req.url, 'http://localhost');
          const targetUrl = urlObj.searchParams.get('url');
          if (!targetUrl) {
            res.statusCode = 400;
            res.setHeader('Content-Type', 'application/json');
            res.end(JSON.stringify({ error: 'Missing url parameter' }));
            return;
          }

          const remoteRes = await fetch(targetUrl);
          if (!remoteRes.ok) {
            res.statusCode = remoteRes.status;
            res.end('Remote fetch failed');
            return;
          }

          const contentType = remoteRes.headers.get('content-type') || 'image/png';
          const arrayBuffer = await remoteRes.arrayBuffer();

          res.statusCode = 200;
          res.setHeader('Access-Control-Allow-Origin', '*');
          res.setHeader('Content-Type', contentType);
          res.setHeader('Cache-Control', 'public, max-age=86400');
          res.end(Buffer.from(arrayBuffer));
        } catch (err: any) {
          console.error('[R2 Proxy Error]:', err);
          res.statusCode = 500;
          res.setHeader('Access-Control-Allow-Origin', '*');
          res.end(err.message || 'Proxy error');
        }
      });
    }
  };
}

function activateDevPlugin() {
  return {
    name: 'activate-dev-middleware',
    configureServer(server: any) {
      // Mesmo handler da produção: a cópia antiga daqui trocava a senha de qualquer conta sem pedir prova
      server.middlewares.use('/api/activate-collaborator', (req: any, res: any) => {
        const env = loadEnv('development', process.cwd(), '');
        for (const k of ['VITE_SUPABASE_URL', 'VITE_SUPABASE_ANON_KEY', 'SUPABASE_SERVICE_ROLE_KEY', 'TURNSTILE_SECRET_KEY']) {
          if (env[k]) process.env[k] = env[k];
        }
        let raw = '';
        req.on('data', (chunk: any) => { raw += chunk; });
        req.on('end', async () => {
          const send = (status: number, payload: unknown) => {
            res.statusCode = status;
            res.setHeader('Content-Type', 'application/json');
            res.end(JSON.stringify(payload));
          };
          try {
            let body: any = {};
            try { body = raw ? JSON.parse(raw) : {}; } catch { return send(400, { success: false, error: 'JSON inválido.' }); }
            const vres: any = {
              setHeader: (k: string, v: string) => res.setHeader(k, v),
              status: (code: number) => { res.statusCode = code; return vres; },
              json: (payload: unknown) => { send(res.statusCode || 200, payload); return vres; },
              end: () => { res.end(); return vres; },
            };
            const mod = await server.ssrLoadModule('/api/activate-collaborator.ts');
            await mod.default({ method: req.method, body, query: {}, headers: req.headers, socket: req.socket }, vres);
          } catch (err: any) {
            send(500, { success: false, error: err?.message || 'Erro interno' });
          }
        });
      });
    }
  };
}


// SOMENTE DEV: Central de Gestão (/api/platform) executa o mesmo handler de api/_handlers/platform.ts.
function platformDevPlugin() {
  return {
    name: 'platform-dev-middleware',
    configureServer(server: any) {
      server.middlewares.use('/api/platform', async (req: any, res: any) => {
        const env = loadEnv('development', process.cwd(), '');
        for (const k of ['VITE_SUPABASE_URL', 'VITE_SUPABASE_ANON_KEY', 'SUPABASE_SERVICE_ROLE_KEY', 'SUPABASE_ACCESS_TOKEN', 'CLOUDFLARE_R2_ACCOUNT_ID', 'CLOUDFLARE_R2_ACCESS_KEY_ID', 'CLOUDFLARE_R2_SECRET_ACCESS_KEY', 'CLOUDFLARE_R2_BUCKET_NAME']) {
          if (env[k]) process.env[k] = env[k];
        }
        try {
          const url = new URL(req.originalUrl || req.url, 'http://localhost');
          req.query = Object.fromEntries(url.searchParams);
          const mod = await server.ssrLoadModule('/api/_handlers/platform.ts');
          await mod.default(req, res);
        } catch (err: any) {
          res.statusCode = 500;
          res.setHeader('Content-Type', 'application/json');
          res.end(JSON.stringify({ error: err?.message || 'Erro na Central de Gestão.' }));
        }
      });
    },
  };
}

// SOMENTE DEV: dados da conta (/api/account), mesmo handler de api/_handlers/account-data.ts.
function accountDevPlugin() {
  return {
    name: 'account-dev-middleware',
    configureServer(server: any) {
      server.middlewares.use('/api/avatar-ready', async (req: any, res: any) => {
        const env = loadEnv('development', process.cwd(), '');
        for (const k of ['VITE_SUPABASE_URL', 'VITE_SUPABASE_ANON_KEY', 'RESEND_API_KEY', 'RESEND_FROM']) if (env[k]) process.env[k] = env[k];
        try {
          if (req.method === 'POST') { const chunks: Buffer[] = []; for await (const c of req) chunks.push(c as Buffer); req.body = Buffer.concat(chunks).toString('utf-8'); }
          const mod = await server.ssrLoadModule('/api/_handlers/avatar-ready.ts');
          await mod.default(req, res);
        } catch (err: any) {
          res.statusCode = 500;
          res.setHeader('Content-Type', 'application/json');
          res.end(JSON.stringify({ error: err?.message || 'Erro no aviso.' }));
        }
      });
      server.middlewares.use('/api/spaces', async (req: any, res: any) => {
        const env = loadEnv('development', process.cwd(), '');
        for (const k of ['VITE_SUPABASE_URL', 'VITE_SUPABASE_ANON_KEY', 'SUPABASE_SERVICE_ROLE_KEY']) if (env[k]) process.env[k] = env[k];
        try {
          if (req.method === 'POST') { const chunks: Buffer[] = []; for await (const c of req) chunks.push(c as Buffer); req.body = Buffer.concat(chunks).toString('utf-8'); }
          const mod = await server.ssrLoadModule('/api/_handlers/spaces.ts');
          await mod.default(req, res);
        } catch (err: any) {
          res.statusCode = 500;
          res.setHeader('Content-Type', 'application/json');
          res.end(JSON.stringify({ error: err?.message || 'Erro nos espaços.' }));
        }
      });
      server.middlewares.use('/api/account', async (req: any, res: any) => {
        const env = loadEnv('development', process.cwd(), '');
        for (const k of ['VITE_SUPABASE_URL', 'VITE_SUPABASE_ANON_KEY', 'SUPABASE_SERVICE_ROLE_KEY', 'SUPABASE_ACCESS_TOKEN', 'CLOUDFLARE_R2_ACCOUNT_ID', 'CLOUDFLARE_R2_ACCESS_KEY_ID', 'CLOUDFLARE_R2_SECRET_ACCESS_KEY', 'CLOUDFLARE_R2_BUCKET_NAME']) {
          if (env[k]) process.env[k] = env[k];
        }
        try {
          const url = new URL(req.originalUrl || req.url, 'http://localhost');
          req.query = Object.fromEntries(url.searchParams);
          if (req.method === 'POST') { const chunks: Buffer[] = []; for await (const c of req) chunks.push(c as Buffer); req.body = Buffer.concat(chunks).toString('utf-8'); }
          const mod = await server.ssrLoadModule('/api/_handlers/account-data.ts');
          await mod.default(req, res);
        } catch (err: any) {
          res.statusCode = 500;
          res.setHeader('Content-Type', 'application/json');
          res.end(JSON.stringify({ error: err?.message || 'Erro nos dados da conta.' }));
        }
      });
    },
  };
}

// Identificacao do build: vai dentro do app e em /version.json, para as telas abertas saberem que saiu versao nova
const buildId = process.env.VERCEL_GIT_COMMIT_SHA || String(Date.now());
const buildVersion = readFileSync('src/data/changelogData.ts', 'utf-8').match(/version: '(v[\d.]+)'/)?.[1] || '';
const dataReset = readFileSync('src/utils/appReset.ts', 'utf-8').match(/DATA_RESET = '([\w.-]+)'/)?.[1] || '';
// A versão mexeu no onboarding? Quem está nele só é avisado nesse caso (commit com [onboarding] ou arquivos do onboarding)
const touchesOnboarding = (): boolean => {
  try {
    const msg = execSync('git log -1 --pretty=%B', { stdio: ['ignore', 'pipe', 'ignore'] }).toString();
    const files = execSync('git diff --name-only HEAD~1 HEAD', { stdio: ['ignore', 'pipe', 'ignore'] }).toString();
    return /\[onboarding\]/i.test(msg) || /^src\/(components\/onboarding\/|demo\/tourSeed)/m.test(files);
  } catch { return false; }
};
const versionFilePlugin = () => ({
  name: 'f5-version-file',
  generateBundle(this: any) {
    this.emitFile({ type: 'asset', fileName: 'version.json', source: JSON.stringify({ id: buildId, version: buildVersion, onboarding: touchesOnboarding(), reset: dataReset }) });
  },
});

// https://vite.dev/config/
// Página pública /conheca: mesma aplicação, mas com título e prévia de link próprios (o index.html fala do sistema).
function landingHtmlPlugin() {
  const title = 'F5 System | CRM com Avatar de IA para WhatsApp';
  const description = 'F5 System (Sistema F5): CRM com Avatar de IA que atende, qualifica e agenda pelo WhatsApp 24 horas. Funis, equipe e indicadores em um só lugar.';
  return {
    name: 'landing-html',
    apply: 'build' as const,
    enforce: 'post' as const,
    generateBundle(_: unknown, bundle: Record<string, any>) {
      const index = bundle['index.html'];
      if (!index) return;
      // as páginas abaixo trazem as próprias tags de prévia: tira as padrão para não duplicar
      // cópia sem as tags padrão: o index.html principal mantém as dele
      const bare = String(index.source).replace(/\s*<meta (?:property="og:[^"]*"|name="twitter:[^"]*")[^>]*>/g, '');
      const html = bare
        .replace(/<title>[^<]*<\/title>/, `<title>${title}</title>`)
        .replace(/<meta name="description"[^>]*>/, [
          `<meta name="description" content="${description}" />`,
          '<link rel="canonical" href="https://sistemaf5.com.br/" />',
          '<meta property="og:type" content="website" />',
          `<meta property="og:title" content="${title}" />`,
          `<meta property="og:description" content="${description}" />`,
          '<meta property="og:image" content="https://sistemaf5.com.br/landing/og-conheca.jpg" />',
          '<meta property="og:image:width" content="1440" />',
          '<meta property="og:image:height" content="756" />',
          '<meta name="twitter:card" content="summary_large_image" />',
          '<meta name="twitter:image" content="https://sistemaf5.com.br/landing/og-conheca.jpg" />',
        ].join('\n    '));
      (this as any).emitFile({ type: 'asset', fileName: 'conheca.html', source: html });
      // /primeiro-acesso: link de convite para testar, com prévia própria
      const inviteTitle = 'Parabéns, você foi convidado para testar o F5 System';
      const inviteDescription = 'Chegou a hora de dar o reset no seu comercial.';
      const invite = bare
        .replace(/<title>[^<]*<\/title>/, `<title>${inviteTitle}</title>`)
        .replace(/<meta name="description"[^>]*>/, [
          `<meta name="description" content="${inviteDescription}" />`,
          '<meta name="robots" content="noindex" />',
          '<meta property="og:type" content="website" />',
          `<meta property="og:title" content="${inviteTitle}" />`,
          `<meta property="og:description" content="${inviteDescription}" />`,
          '<meta property="og:image" content="https://sistemaf5.com.br/landing/og-primeiro-acesso.jpg" />',
          '<meta property="og:image:width" content="1200" />',
          '<meta property="og:image:height" content="630" />',
          '<meta name="twitter:card" content="summary_large_image" />',
          '<meta name="twitter:image" content="https://sistemaf5.com.br/landing/og-primeiro-acesso.jpg" />',
        ].join('\n    '));
      (this as any).emitFile({ type: 'asset', fileName: 'primeiro-acesso.html', source: invite });
    },
  };
}

export default defineConfig({
  define: { __BUILD_ID__: JSON.stringify(buildId), __APP_VERSION__: JSON.stringify(buildVersion.replace(/^v/, '')) },
  plugins: [versionFilePlugin(), react(), tailwindcss(), r2DevUploadPlugin(), inviteDevPlugin(), r2ImageProxyPlugin(), activateDevPlugin(), platformDevPlugin(), accountDevPlugin(), landingHtmlPlugin()],
  // call-engine.html: quadro invisível onde cada linha de ligação roda o próprio motor
  build: { rollupOptions: { input: { index: 'index.html', 'call-engine': 'call-engine.html' } } },
});
