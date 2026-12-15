import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { existsSync, readFileSync } from 'node:fs';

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
            await mod.default({ method: req.method, body, query: {}, headers: req.headers, socket: req.socket }, vres);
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
      server.middlewares.use('/api/invite-collaborator', async (req: any, res: any) => {
        if (req.method !== 'POST') {
          res.statusCode = 405;
          res.setHeader('Content-Type', 'application/json');
          res.end(JSON.stringify({ error: 'Method not allowed' }));
          return;
        }

        const env = loadEnv('development', process.cwd(), '');
        const supabaseUrl = env.VITE_SUPABASE_URL || process.env.VITE_SUPABASE_URL || '';
        const supabaseKey = env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY || env.VITE_SUPABASE_ANON_KEY || process.env.VITE_SUPABASE_ANON_KEY || '';

        let body = '';
        req.on('data', (chunk: any) => { body += chunk; });
        req.on('end', async () => {
          try {
            const { email, name, role, masterId, venueId, venueIds, sectors, department, invitedByName, redirectTo } = JSON.parse(body || '{}');
            if (!email) {
              res.statusCode = 400;
              res.setHeader('Content-Type', 'application/json');
              res.end(JSON.stringify({ error: 'E-mail obrigatório' }));
              return;
            }

            if (!supabaseUrl || !supabaseKey) {
              res.statusCode = 500;
              res.setHeader('Content-Type', 'application/json');
              res.end(JSON.stringify({ error: 'Supabase credentials not found in environment' }));
              return;
            }

            const { createClient } = await import('@supabase/supabase-js');
            const supabase = createClient(supabaseUrl, supabaseKey, {
              auth: { autoRefreshToken: false, persistSession: false }
            });

            const cleanEmail = email.trim().toLowerCase();
            const finalRedirectTo = redirectTo || 'http://localhost:5173/?admin=true&type=recovery';
            const effectiveVenueId = (venueId && venueId !== 'all') ? venueId : null;
            const effectiveVenueIds = Array.isArray(venueIds) ? venueIds : (effectiveVenueId ? [effectiveVenueId] : []);

            let finalMasterId = masterId;
            if (!finalMasterId && effectiveVenueId) {
              try {
                const { data: vRow } = await supabase.from('venues').select('master_id').eq('id', effectiveVenueId).maybeSingle();
                if (vRow?.master_id) finalMasterId = vRow.master_id;
              } catch {}
            }

            // Tenta signUp com metadados do tenant
            const tempPassword = 'Bonomo_' + Math.random().toString(36).slice(-8) + '!';
            const { data: signUpData, error: signUpError } = await supabase.auth.signUp({
              email: cleanEmail,
              password: tempPassword,
              options: {
                data: { 
                  name, 
                  invited_by: invitedByName, 
                  role: role || 'sdr',
                  master_id: finalMasterId,
                  venue_id: effectiveVenueId,
                  venue_ids: effectiveVenueIds,
                  sectors,
                  department,
                },
                emailRedirectTo: finalRedirectTo,
              }
            });

            // Persiste na tabela collaborators com master_id garantido
            try {
              const { data: existingRows } = await supabase
                .from('collaborators')
                .select('id')
                .eq('email', cleanEmail)
                .limit(1);

              const targetId = existingRows && existingRows.length > 0 ? existingRows[0].id : signUpData?.user?.id;
              const payload: Record<string, any> = {
                name: name || cleanEmail.split('@')[0],
                email: cleanEmail,
                role: role || 'sdr',
                active: true,
                is_first_access: true,
                updated_at: new Date().toISOString(),
              };
              if (finalMasterId) payload.master_id = finalMasterId;
              if (effectiveVenueId !== undefined) payload.venue_id = effectiveVenueId;
              if (effectiveVenueIds.length > 0) payload.venue_ids = effectiveVenueIds;
              if (sectors) payload.sectors = sectors;
              if (department) payload.department = department;

              if (targetId) {
                await supabase.from('collaborators').update(payload).eq('id', targetId);
              } else {
                await supabase.from('collaborators').insert(payload);
              }
            } catch (cErr) {
              console.warn('[vite-invite] Erro ao sincronizar collaborators:', cErr);
            }

            const isNewUser = !signUpError && 
              signUpData?.user && 
              Array.isArray(signUpData.user.identities) && 
              signUpData.user.identities.length > 0;

            if (isNewUser) {
              res.statusCode = 200;
              res.setHeader('Content-Type', 'application/json');
              res.end(JSON.stringify({
                success: true,
                email: cleanEmail,
                message: 'E-mail de ativação disparado com sucesso via signUp!',
              }));
              return;
            }

            // Fallback para usuário já existente no Auth
            const { error: resetError } = await supabase.auth.resetPasswordForEmail(cleanEmail, {
              redirectTo: finalRedirectTo,
            });

            if (!resetError) {
              res.statusCode = 200;
              res.setHeader('Content-Type', 'application/json');
              res.end(JSON.stringify({
                success: true,
                email: cleanEmail,
                message: 'Usuário já existente: e-mail de acesso enviado via resetPasswordForEmail!',
              }));
            } else {
              res.statusCode = 200;
              res.setHeader('Content-Type', 'application/json');
              res.end(JSON.stringify({
                success: false,
                email: cleanEmail,
                message: resetError.message,
              }));
            }
          } catch (err: any) {
            res.statusCode = 500;
            res.setHeader('Content-Type', 'application/json');
            res.end(JSON.stringify({ error: err.message || 'Erro interno' }));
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
      server.middlewares.use('/api/activate-collaborator', async (req: any, res: any) => {
        if (req.method === 'OPTIONS') {
          res.statusCode = 200;
          res.setHeader('Access-Control-Allow-Origin', '*');
          res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
          res.setHeader('Access-Control-Allow-Headers', '*');
          res.end();
          return;
        }

        if (req.method !== 'POST') {
          res.statusCode = 405;
          res.setHeader('Content-Type', 'application/json');
          res.end(JSON.stringify({ error: 'Method not allowed' }));
          return;
        }

        const env = loadEnv('development', process.cwd(), '');
        const supabaseUrl = env.VITE_SUPABASE_URL || process.env.VITE_SUPABASE_URL || '';
        const supabaseKey = env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY || env.VITE_SUPABASE_ANON_KEY || process.env.VITE_SUPABASE_ANON_KEY || '';

        let body = '';
        req.on('data', (chunk: any) => { body += chunk; });
        req.on('end', async () => {
          try {
            const { email, collabId, password } = JSON.parse(body || '{}');
            const cleanEmail = (email && typeof email === 'string') ? email.trim().toLowerCase() : '';
            const cleanId = (collabId && typeof collabId === 'string') ? collabId.trim() : '';
            const cleanPassword = (password && typeof password === 'string') ? password.trim() : '';

            if (!cleanPassword || cleanPassword.length < 6) {
              res.statusCode = 400;
              res.setHeader('Content-Type', 'application/json');
              res.end(JSON.stringify({ success: false, error: 'A senha deve conter no mínimo 6 caracteres.' }));
              return;
            }

            if (!cleanEmail && !cleanId) {
              res.statusCode = 400;
              res.setHeader('Content-Type', 'application/json');
              res.end(JSON.stringify({ success: false, error: 'Identificador ou e-mail do colaborador é obrigatório.' }));
              return;
            }

            const { createClient } = await import('@supabase/supabase-js');
            const supabase = createClient(supabaseUrl, supabaseKey, {
              auth: { autoRefreshToken: false, persistSession: false }
            });

            // 1. Localiza colaborador por e-mail ou por ID
            let collabRecord: any = null;
            if (cleanEmail) {
              const { data: byEmail } = await supabase
                .from('collaborators')
                .select('*')
                .ilike('email', cleanEmail)
                .limit(1);
              if (byEmail && byEmail.length > 0) collabRecord = byEmail[0];
            }

            if (!collabRecord && cleanId) {
              const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(cleanId);
              if (isUuid) {
                const { data: byId } = await supabase
                  .from('collaborators')
                  .select('*')
                  .eq('id', cleanId)
                  .limit(1);
                if (byId && byId.length > 0) collabRecord = byId[0];
              }
            }

            if (!collabRecord) {
              res.statusCode = 404;
              res.setHeader('Content-Type', 'application/json');
              res.end(JSON.stringify({ success: false, error: 'Colaborador não encontrado na base de dados.' }));
              return;
            }

            if (collabRecord.active === false) {
              res.statusCode = 403;
              res.setHeader('Content-Type', 'application/json');
              res.end(JSON.stringify({ success: false, error: 'Esta conta de colaborador foi desativada pela gerência.' }));
              return;
            }

            const effectiveEmail = (collabRecord.email || cleanEmail).trim().toLowerCase();

            // 2. Atualiza ou cria usuário no Auth
            try {
              const { data: listData } = await supabase.auth.admin.listUsers();
              const existingAuthUser = listData?.users?.find((u: any) => u.email?.toLowerCase() === effectiveEmail);
              if (existingAuthUser) {
                await supabase.auth.admin.updateUserById(existingAuthUser.id, {
                  password: cleanPassword,
                  email_confirm: true,
                  user_metadata: {
                    name: collabRecord.name,
                    role: collabRecord.role,
                    master_id: collabRecord.master_id,
                  }
                });
              } else {
                await supabase.auth.admin.createUser({
                  email: effectiveEmail,
                  password: cleanPassword,
                  email_confirm: true,
                  user_metadata: {
                    name: collabRecord.name,
                    role: collabRecord.role,
                    master_id: collabRecord.master_id,
                  }
                });
              }
            } catch (authErr) {
              console.warn('[vite-activate] Erro auth:', authErr);
            }

            // 3. Atualiza tabela collaborators
            const nowIso = new Date().toISOString();
            await supabase.from('collaborators').update({
              password: cleanPassword,
              is_first_access: false,
              active: true,
              activated_at: nowIso,
              last_login_at: nowIso,
              updated_at: nowIso,
            }).eq('id', collabRecord.id);

            res.statusCode = 200;
            res.setHeader('Content-Type', 'application/json');
            res.setHeader('Access-Control-Allow-Origin', '*');
            res.end(JSON.stringify({
              success: true,
              message: 'Conta ativada com sucesso!',
              email: effectiveEmail,
              collabId: collabRecord.id,
              name: collabRecord.name,
              role: collabRecord.role,
            }));
          } catch (err: any) {
            res.statusCode = 500;
            res.setHeader('Content-Type', 'application/json');
            res.end(JSON.stringify({ success: false, error: err.message || 'Erro interno' }));
          }
        });
      });
    }
  };
}

// SOMENTE DEV: OpenTask (Google Drive) executa o mesmo handler serverless de api/opentask-drive.ts.
// /api/files/<id> (endereço gravado nas descrições das tarefas) vira action=file, como no rewrite do vercel.json.
function openTaskDriveDevPlugin() {
  return {
    name: 'opentask-drive-dev-middleware',
    configureServer(server: any) {
      const run = async (req: any, res: any, query: Record<string, string>) => {
        const env = loadEnv('development', process.cwd(), '');
        for (const k of ['VITE_SUPABASE_URL', 'VITE_SUPABASE_ANON_KEY', 'SUPABASE_SERVICE_ROLE_KEY', 'GOOGLE_CLIENT_ID', 'GOOGLE_CLIENT_SECRET', 'OT_STORAGE_ENCRYPTION_KEY', 'APP_URL', 'OPENTASK_MAX_UPLOAD_MB']) {
          if (env[k]) process.env[k] = env[k];
        }
        let raw = '';
        req.on('data', (chunk: any) => { raw += chunk; });
        req.on('end', async () => {
          try {
            let body: any = {};
            try { body = raw ? JSON.parse(raw) : {}; } catch { body = {}; }
            res.status = (code: number) => { res.statusCode = code; return res; };
            res.json = (payload: unknown) => { res.setHeader('Content-Type', 'application/json'); res.end(JSON.stringify(payload)); return res; };
            const mod = await server.ssrLoadModule('/api/_handlers/opentask-drive.ts');
            req.query = query;
            req.body = body;
            await mod.default(req, res);
          } catch (err: any) {
            res.statusCode = 500;
            res.setHeader('Content-Type', 'application/json');
            res.end(JSON.stringify({ error: err?.message || 'Erro no endpoint do OpenTask.' }));
          }
        });
      };
      server.middlewares.use('/api/opentask-drive', (req: any, res: any) => {
        const url = new URL(req.originalUrl || req.url, 'http://localhost');
        run(req, res, Object.fromEntries(url.searchParams));
      });
      server.middlewares.use('/api/files', (req: any, res: any) => {
        const url = new URL(req.originalUrl || req.url, 'http://localhost');
        const id = url.pathname.replace(/^\/api\/files\//, '').split('/')[0];
        run(req, res, { ...Object.fromEntries(url.searchParams), action: 'file', id });
      });
    },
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
const versionFilePlugin = () => ({
  name: 'f5-version-file',
  generateBundle(this: any) {
    this.emitFile({ type: 'asset', fileName: 'version.json', source: JSON.stringify({ id: buildId, version: buildVersion }) });
  },
});

// https://vite.dev/config/
// Página pública /conheca: mesma aplicação, mas com título e prévia de link próprios (o index.html fala do sistema).
function landingHtmlPlugin() {
  const title = 'F5 System | Inteligência e potencialização empresarial';
  const description = 'Um assistente empresarial no seu bolso: SDRs de inteligência artificial atendendo 24 horas, equipe unificada e decisões com dados reais.';
  return {
    name: 'landing-html',
    apply: 'build' as const,
    enforce: 'post' as const,
    generateBundle(_: unknown, bundle: Record<string, any>) {
      const index = bundle['index.html'];
      if (!index) return;
      const html = String(index.source)
        .replace(/<title>[^<]*<\/title>/, `<title>${title}</title>`)
        .replace(/<meta name="description"[^>]*>/, [
          `<meta name="description" content="${description}" />`,
          '<meta name="robots" content="noindex" />',
          '<meta property="og:type" content="website" />',
          `<meta property="og:title" content="${title}" />`,
          `<meta property="og:description" content="${description}" />`,
          '<meta property="og:image" content="https://sistemaf5.com.br/landing/fundador.jpg" />',
        ].join('\n    '));
      (this as any).emitFile({ type: 'asset', fileName: 'conheca.html', source: html });
    },
  };
}

export default defineConfig({
  define: { __BUILD_ID__: JSON.stringify(buildId) },
  plugins: [versionFilePlugin(), react(), tailwindcss(), r2DevUploadPlugin(), inviteDevPlugin(), r2ImageProxyPlugin(), activateDevPlugin(), openTaskDriveDevPlugin(), platformDevPlugin(), accountDevPlugin(), landingHtmlPlugin()],
});
