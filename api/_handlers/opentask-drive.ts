import type { VercelRequest, VercelResponse } from '@vercel/node';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { createCipheriv, createDecipheriv, createHmac, randomBytes, randomUUID, timingSafeEqual } from 'crypto';
import { Readable } from 'stream';
import { S3Client, PutObjectCommand, GetObjectCommand, HeadObjectCommand, DeleteObjectCommand } from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';

/**
 * /api/opentask-drive?action=... — Google Drive do OpenTask (anexos de imagem, vídeo e documentos).
 * Porte de f5-tasks (lib/storage/google-drive.ts, drive-service.ts, crypto.ts e rotas api/files e api/storage/google).
 *
 * - O Master conecta N contas Google (ot_storage_connections) e vincula cada unidade a no máximo UMA conta
 *   (ot_storage_venue_links, venue_id único). Uma conta pode servir várias unidades. Escopo drive.file.
 * - Refresh token criptografado (AES-256-GCM) em ot_storage_secrets; nunca vai ao navegador.
 * - Pastas: F5 Projetos / <Unidade> / S-0001 / L-0001 / T-000001 / (Imagens | Vídeos | Documentos).
 * - A unidade de um upload é descoberta no servidor pela tarefa (tarefa → lista → espaço.venue_id).
 * - Upload retomável DIRETO do navegador para o Google (o Vercel limita o corpo da requisição a ~4,5 MB):
 *   upload-session devolve a URL da sessão; o navegador envia o arquivo; complete confere e registra o anexo.
 * - Permissões: o usuário é validado pelo token da sessão do F5 e todas as leituras/gravações de dados do
 *   OpenTask passam pelo cliente com esse token (RLS: só o próprio Master). A chave de serviço só acessa
 *   ot_storage_connections, ot_storage_secrets e ot_drive_folders.
 *
 * Ações: accounts, connect, callback, test, disconnect, link-venue, unlink-venue (só o Master),
 *        upload-session, complete, delete-attachment, file,
 *        local-upload-session, local-complete (unidade SEM Drive: R2 primeiro, Supabase Storage como reserva),
 *        import-drive-link (cópia de arquivo do Drive compartilhado por link para o R2).
 * O caminho /api/files/<id> (gravado nas descrições das tarefas) é reescrito para action=file (vercel.json).
 */

const SUPABASE_URL = process.env.VITE_SUPABASE_URL || '';
const ANON_KEY = process.env.VITE_SUPABASE_ANON_KEY || '';
const SERVICE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY || '';
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const ROOT_FOLDER_NAME = 'F5 Projetos';
const FOLDER_MIME = 'application/vnd.google-apps.folder';
const SCOPES = ['https://www.googleapis.com/auth/drive.file', 'openid', 'email'];
const MAX_BYTES = Number(process.env.OPENTASK_MAX_UPLOAD_MB || 2048) * 1024 * 1024;
const AUTH_COOKIE = 'ot_at';
const STATE_COOKIE = 'ot_drive_state';

/* ───────────── Google Drive (cliente mínimo) ───────────── */
type DriveConfig = { clientId: string; clientSecret: string };

class DriveError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

function driveConfig(): DriveConfig | null {
  const clientId = process.env.GOOGLE_CLIENT_ID;
  const clientSecret = process.env.GOOGLE_CLIENT_SECRET;
  return clientId && clientSecret ? { clientId, clientSecret } : null;
}

async function json<T>(res: Response, what: string): Promise<T> {
  if (!res.ok) throw new DriveError(`${what}: ${res.status} ${(await res.text()).slice(0, 200)}`, res.status);
  return (await res.json()) as T;
}

function buildAuthUrl(c: DriveConfig, redirectUri: string, state: string): string {
  const q = new URLSearchParams({
    client_id: c.clientId,
    redirect_uri: redirectUri,
    response_type: 'code',
    scope: SCOPES.join(' '),
    access_type: 'offline',
    prompt: 'consent',
    include_granted_scopes: 'true',
    state,
  });
  return `https://accounts.google.com/o/oauth2/v2/auth?${q}`;
}

function emailFromIdToken(idToken?: string): string | undefined {
  if (!idToken) return undefined;
  try {
    const payload = JSON.parse(Buffer.from(idToken.split('.')[1], 'base64url').toString('utf8')) as { email?: string };
    return payload.email;
  } catch {
    return undefined;
  }
}

async function exchangeCode(c: DriveConfig, code: string, redirectUri: string) {
  const res = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ code, client_id: c.clientId, client_secret: c.clientSecret, redirect_uri: redirectUri, grant_type: 'authorization_code' }),
  });
  const d = await json<{ access_token: string; expires_in: number; refresh_token?: string; id_token?: string }>(res, 'Troca do código OAuth');
  return { accessToken: d.access_token, expiresAt: Date.now() + d.expires_in * 1000, refreshToken: d.refresh_token, email: emailFromIdToken(d.id_token) };
}

async function refreshAccessToken(c: DriveConfig, refreshToken: string) {
  const res = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ refresh_token: refreshToken, client_id: c.clientId, client_secret: c.clientSecret, grant_type: 'refresh_token' }),
  });
  const d = await json<{ access_token: string; expires_in: number }>(res, 'Renovação do token');
  return { accessToken: d.access_token, expiresAt: Date.now() + d.expires_in * 1000 };
}

async function aboutDrive(token: string) {
  const d = await json<{ user?: { emailAddress?: string; displayName?: string }; storageQuota?: { usage?: string; limit?: string } }>(
    await fetch('https://www.googleapis.com/drive/v3/about?fields=user(emailAddress,displayName),storageQuota(usage,limit)', { headers: { authorization: `Bearer ${token}` } }),
    'Dados da conta',
  );
  return {
    email: d.user?.emailAddress ?? null,
    name: d.user?.displayName ?? null,
    usedBytes: d.storageQuota?.usage ? Number(d.storageQuota.usage) : null,
    limitBytes: d.storageQuota?.limit ? Number(d.storageQuota.limit) : null,
  };
}

const qq = (s: string) => s.replace(/\\/g, '\\\\').replace(/'/g, "\\'");

async function ensureFolder(token: string, name: string, parentId?: string): Promise<string> {
  const parent = parentId ? `'${qq(parentId)}' in parents` : "'root' in parents";
  const search = new URLSearchParams({ q: `name='${qq(name)}' and mimeType='${FOLDER_MIME}' and ${parent} and trashed=false`, fields: 'files(id)', pageSize: '1' });
  const found = await json<{ files: Array<{ id: string }> }>(await fetch(`https://www.googleapis.com/drive/v3/files?${search}`, { headers: { authorization: `Bearer ${token}` } }), 'Busca de pasta');
  if (found.files[0]) return found.files[0].id;
  const created = await json<{ id: string }>(
    await fetch('https://www.googleapis.com/drive/v3/files?fields=id', {
      method: 'POST',
      headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
      body: JSON.stringify({ name, mimeType: FOLDER_MIME, ...(parentId ? { parents: [parentId] } : {}) }),
    }),
    'Criação de pasta',
  );
  return created.id;
}

async function deleteDriveFile(token: string, fileId: string): Promise<void> {
  const res = await fetch(`https://www.googleapis.com/drive/v3/files/${encodeURIComponent(fileId)}`, { method: 'DELETE', headers: { authorization: `Bearer ${token}` } });
  if (!res.ok && res.status !== 404) throw new DriveError(`Exclusão: ${res.status}`, res.status);
}

/* ───────────── Criptografia (AES-256-GCM) e assinatura do state ───────────── */
function encKey(): Buffer {
  const raw = process.env.OT_STORAGE_ENCRYPTION_KEY || '';
  if (!raw) throw new Error('OT_STORAGE_ENCRYPTION_KEY não configurada (32 bytes em hexadecimal ou base64)');
  const buf = /^[0-9a-fA-F]{64}$/.test(raw) ? Buffer.from(raw, 'hex') : Buffer.from(raw, 'base64');
  if (buf.length !== 32) throw new Error('OT_STORAGE_ENCRYPTION_KEY precisa ter 32 bytes');
  return buf;
}

function encryptSecret(plain: string): string {
  const iv = randomBytes(12);
  const c = createCipheriv('aes-256-gcm', encKey(), iv);
  const data = Buffer.concat([c.update(plain, 'utf8'), c.final()]);
  return ['v1', iv.toString('base64url'), c.getAuthTag().toString('base64url'), data.toString('base64url')].join('.');
}

function decryptSecret(token: string): string {
  const [v, iv, tag, data] = token.split('.');
  if (v !== 'v1' || !iv || !tag || !data) throw new Error('Segredo em formato inválido');
  const d = createDecipheriv('aes-256-gcm', encKey(), Buffer.from(iv, 'base64url'));
  d.setAuthTag(Buffer.from(tag, 'base64url'));
  return Buffer.concat([d.update(Buffer.from(data, 'base64url')), d.final()]).toString('utf8');
}

function sign(value: string): string {
  return `${value}.${createHmac('sha256', encKey()).update(value).digest('base64url')}`;
}

function verifySigned(signed: string): string | null {
  const i = signed.lastIndexOf('.');
  if (i < 0) return null;
  const value = signed.slice(0, i);
  const a = Buffer.from(sign(value));
  const b = Buffer.from(signed);
  return a.length === b.length && timingSafeEqual(a, b) ? value : null;
}

/* ───────────── Supabase ───────────── */
const service = (): SupabaseClient => createClient(SUPABASE_URL, SERVICE_KEY, { auth: { persistSession: false, autoRefreshToken: false } });
const asUser = (token: string, routine = ''): SupabaseClient =>
  createClient(SUPABASE_URL, ANON_KEY, { auth: { persistSession: false, autoRefreshToken: false }, global: { headers: { Authorization: `Bearer ${token}`, ...(UUID_RE.test(routine) ? { 'x-f5-routine': routine } : {}) } } });

type Session = { token: string; db: SupabaseClient; me: string; role: string | null; ws: string | null };

function cookieOf(req: VercelRequest, name: string): string | null {
  const raw = String(req.headers.cookie || '');
  for (const part of raw.split(';')) {
    const [k, ...v] = part.trim().split('=');
    if (k === name) return decodeURIComponent(v.join('='));
  }
  return null;
}

/** Usuário do F5 pelo token (Authorization: Bearer ou cookie ot_at, usado por <img>/<video> e pelo OAuth). */
async function session(req: VercelRequest): Promise<Session | null> {
  const header = String(req.headers.authorization || '');
  const token = header.startsWith('Bearer ') ? header.slice(7).trim() : cookieOf(req, AUTH_COOKIE) || '';
  if (!token) return null;
  // anexos no modelo de uma rotina: o banco só mostra a tarefa escondida com este cabeçalho (a RLS segue valendo)
  const db = asUser(token, String(req.headers['x-f5-routine'] || ''));
  const [{ data: me }, { data: role }, { data: ws }] = await Promise.all([db.rpc('ot_uid'), db.rpc('ot_my_role'), db.rpc('ot_my_workspace_id')]);
  if (!me) return null;
  return { token, db, me: String(me), role: role ? String(role) : null, ws: ws ? String(ws) : null };
}

/** Conectar/vincular contas do Drive: só o Master (dono da conta) ou dev. */
const isOwner = (s: Session) => s.role === 'owner';

/* ───────────── Contas do Drive (por conexão) e vínculo por unidade ───────────── */
type Conn = { id: string; workspace_id: string; account_email: string | null; root_folder_id: string | null };
const tokenCache = new Map<string, { token: string; expiresAt: number }>();

async function connById(id: string): Promise<Conn | null> {
  const { data } = await service().from('ot_storage_connections').select('id, workspace_id, account_email, root_folder_id').eq('id', id).eq('provider', 'google-drive').maybeSingle();
  return (data as Conn | null) ?? null;
}

/** Conta vinculada à unidade (no máximo uma). */
async function connForVenue(ws: string, venueId: string): Promise<Conn | null> {
  const { data } = await service().from('ot_storage_venue_links').select('connection_id').eq('workspace_id', ws).eq('venue_id', venueId).maybeSingle();
  return data?.connection_id ? connById(String(data.connection_id)) : null;
}

async function getAccessToken(connId: string, force = false): Promise<string> {
  const cfg = driveConfig();
  if (!cfg) throw new DriveError('Google Drive não configurado (faltam GOOGLE_CLIENT_ID/GOOGLE_CLIENT_SECRET)', 501);
  const cached = tokenCache.get(connId);
  if (!force && cached && cached.expiresAt - 60_000 > Date.now()) return cached.token;
  const { data: secret } = await service().from('ot_storage_secrets').select('refresh_token_enc').eq('connection_id', connId).maybeSingle();
  if (!secret) throw new DriveError('Credenciais do Drive ausentes: reconecte a conta', 409);
  const t = await refreshAccessToken(cfg, decryptSecret(String(secret.refresh_token_enc)));
  tokenCache.set(connId, { token: t.accessToken, expiresAt: t.expiresAt });
  return t.accessToken;
}

/** Executa com o token da conta; se o Google recusar (401), renova uma vez e tenta de novo. */
async function withDrive<T>(connId: string, fn: (token: string) => Promise<T>): Promise<T> {
  try {
    return await fn(await getAccessToken(connId));
  } catch (e) {
    if (!(e instanceof DriveError) || e.status !== 401) throw e;
    tokenCache.delete(connId);
    return fn(await getAccessToken(connId, true));
  }
}

async function cachedFolder(conn: Conn, venueId: string, key: string, name: string, parentId: string | undefined, token: string): Promise<string> {
  const db = service();
  const { data } = await db.from('ot_drive_folders').select('drive_folder_id').eq('connection_id', conn.id).eq('venue_id', venueId).eq('key', key).maybeSingle();
  if (data) return String(data.drive_folder_id);
  const id = await ensureFolder(token, name.replace(/[\\/]/g, '-').slice(0, 120) || 'Sem nome', parentId);
  await db.from('ot_drive_folders').upsert(
    { workspace_id: conn.workspace_id, connection_id: conn.id, venue_id: venueId, key, drive_folder_id: id },
    { onConflict: 'connection_id,venue_id,key' },
  );
  return id;
}

const kindFolderOf = (mime?: string) => (mime?.startsWith('image/') ? 'Imagens' : mime?.startsWith('video/') ? 'Vídeos' : 'Documentos');
const code = (k: 'S' | 'L' | 'T', n: number) => `${k}-${String(Math.max(0, Math.floor(n))).padStart(k === 'T' ? 6 : 4, '0')}`;

type TaskCtx = { venueId: string; venueName: string; spaceId: string; spaceCode: number; listId: string; listCode: number; taskId: string; taskCode: number };

/** F5 Projetos / <Unidade> / S-0001 / L-0001 / T-000001 / (Imagens|Vídeos|Documentos), criadas sob demanda. */
async function ensureTaskFolder(conn: Conn, ctx: TaskCtx, mime: string, token: string): Promise<string> {
  const root = conn.root_folder_id ?? (await cachedFolder(conn, ctx.venueId, 'root', ROOT_FOLDER_NAME, undefined, token));
  const venue = await cachedFolder(conn, ctx.venueId, 'venue', ctx.venueName, root, token);
  const space = await cachedFolder(conn, ctx.venueId, `space:${ctx.spaceId}`, code('S', ctx.spaceCode), venue, token);
  const list = await cachedFolder(conn, ctx.venueId, `list:${ctx.listId}`, code('L', ctx.listCode), space, token);
  const task = await cachedFolder(conn, ctx.venueId, `task:${ctx.taskId}`, code('T', ctx.taskCode), list, token);
  const kind = kindFolderOf(mime);
  return cachedFolder(conn, ctx.venueId, `task:${ctx.taskId}:${kind}`, kind, task, token);
}

/** Tarefa visível para o usuário (RLS: workspace + unidade) com os códigos de espaço/lista e a unidade. */
async function taskCtx(s: Session, ws: string, taskId: string): Promise<TaskCtx | null> {
  const { data } = await s.db
    .from('ot_tasks')
    .select('id, code, list_id, lists:ot_lists(id, code, space_id, spaces:ot_spaces(id, code, venue_id))')
    .eq('id', taskId)
    .eq('workspace_id', ws)
    .maybeSingle();
  if (!data) return null;
  type Sp = { id: string; code: number; venue_id: string | null };
  const list = (Array.isArray(data.lists) ? data.lists[0] : data.lists) as { id: string; code: number; spaces: Sp | Sp[] } | null;
  const space = list ? (Array.isArray(list.spaces) ? list.spaces[0] : list.spaces) : null;
  if (!list || !space || !space.venue_id) return null;
  const { data: venue } = await service().from('venues').select('name').eq('id', space.venue_id).maybeSingle();
  return {
    venueId: space.venue_id,
    venueName: String(venue?.name || 'Unidade'),
    spaceId: space.id,
    spaceCode: Number(space.code),
    listId: list.id,
    listCode: Number(list.code),
    taskId: data.id as string,
    taskCode: Number(data.code),
  };
}

/** Unidade do tenant do workspace (validação do Master). */
async function venueOfWorkspace(ws: string, venueId: string): Promise<boolean> {
  if (!UUID_RE.test(venueId)) return false;
  const db = service();
  const { data: w } = await db.from('ot_workspaces').select('master_id').eq('id', ws).maybeSingle();
  if (!w) return false;
  const { data: v } = await db.from('venues').select('id').eq('id', venueId).eq('master_id', w.master_id).maybeSingle();
  return Boolean(v);
}

async function masterOfWorkspace(ws: string): Promise<string | null> {
  const { data } = await service().from('ot_workspaces').select('master_id').eq('id', ws).maybeSingle();
  return data?.master_id ? String(data.master_id) : null;
}

/* ───────────── Armazenamento F5 (unidade sem Drive): R2 primeiro, Supabase Storage como reserva ───────────── */
const LOCAL_BUCKET = 'ot-files';
const R2_MAX_FILE = 500 * 1024 * 1024;
const SUPA_MAX_FILE = 50 * 1024 * 1024;
/** Cópia de arquivo do Drive por link: o servidor baixa e grava dentro do tempo da função (60 s). */
const IMPORT_MAX_FILE = Number(process.env.PROJETOS_IMPORT_MAX_MB ?? 150) * 1024 * 1024;
const R2_MAX_TOTAL = Number(process.env.PROJETOS_R2_MAX_GB ?? 10) * 1024 * 1024 * 1024;
const KEY_RE = /^projetos\/[0-9a-f-]{36}\/[0-9a-f-]{36}\/[0-9a-f-]{36}\/[\w.-]{1,120}$/i;

type R2 = { client: S3Client; bucket: string };
let r2Client: R2 | null | undefined;
function r2(): R2 | null {
  if (r2Client !== undefined) return r2Client;
  const accountId = process.env.CLOUDFLARE_R2_ACCOUNT_ID || '';
  const accessKeyId = process.env.CLOUDFLARE_R2_ACCESS_KEY_ID || '';
  const secretAccessKey = process.env.CLOUDFLARE_R2_SECRET_ACCESS_KEY || '';
  const bucket = process.env.CLOUDFLARE_R2_BUCKET_NAME || '';
  r2Client = accountId && accessKeyId && secretAccessKey && bucket
    ? { client: new S3Client({ region: 'auto', endpoint: `https://${accountId}.r2.cloudflarestorage.com`, credentials: { accessKeyId, secretAccessKey } }), bucket }
    : null;
  return r2Client;
}

/** Quanto Projetos já ocupa no R2 (soma dos anexos provider='r2'); acima do teto, vai para o Supabase. */
async function r2UsageBytes(): Promise<number> {
  const { data, error } = await service().rpc('ot_r2_usage_bytes');
  if (error) return Number.POSITIVE_INFINITY; // sem a conta, não arrisca estourar o R2
  return Number(data || 0);
}

const extOf = (name: string, mime: string) => {
  const fromName = name.includes('.') ? name.split('.').pop()!.toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 8) : '';
  if (fromName) return fromName;
  const m = mime.toLowerCase();
  return m.includes('png') ? 'png' : m.includes('jpeg') ? 'jpg' : m.includes('webp') ? 'webp' : m.includes('pdf') ? 'pdf' : m.includes('mp4') ? 'mp4' : 'bin';
};

/** Pasta do arquivo: sempre isolada por Master > unidade > tarefa. */
const localPrefix = (master: string, ctx: TaskCtx) => `projetos/${master}/${ctx.venueId}/${ctx.taskId}/`;

async function localSignedGet(provider: string, key: string, name: string, download: boolean): Promise<string | null> {
  const disposition = `${download ? 'attachment' : 'inline'}; filename*=UTF-8''${encodeURIComponent(name)}`;
  if (provider === 'r2') {
    const c = r2();
    if (!c) return null;
    return getSignedUrl(c.client, new GetObjectCommand({ Bucket: c.bucket, Key: key, ResponseContentDisposition: disposition }), { expiresIn: 3600 });
  }
  const { data } = await service().storage.from(LOCAL_BUCKET).createSignedUrl(key, 3600, download ? { download: name } : undefined);
  return data?.signedUrl ?? null;
}

async function localExists(provider: string, key: string): Promise<boolean> {
  if (provider === 'r2') {
    const c = r2();
    if (!c) return false;
    try { await c.client.send(new HeadObjectCommand({ Bucket: c.bucket, Key: key })); return true; } catch { return false; }
  }
  const dir = key.slice(0, key.lastIndexOf('/'));
  const file = key.slice(key.lastIndexOf('/') + 1);
  const { data } = await service().storage.from(LOCAL_BUCKET).list(dir, { search: file, limit: 5 });
  return Boolean(data?.some((o) => o.name === file));
}

async function localDelete(provider: string, key: string): Promise<void> {
  if (provider === 'r2') {
    const c = r2();
    if (c) await c.client.send(new DeleteObjectCommand({ Bucket: c.bucket, Key: key }));
    return;
  }
  await service().storage.from(LOCAL_BUCKET).remove([key]);
}

/* ───────────── Respostas ───────────── */
const send = (res: VercelResponse, status: number, payload: unknown) => {
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json');
  res.setHeader('Cache-Control', 'no-store');
  res.end(JSON.stringify(payload));
};

const appUrl = (req: VercelRequest) => {
  const fromEnv = process.env.APP_URL;
  if (fromEnv) return fromEnv.replace(/\/$/, '');
  const proto = String(req.headers['x-forwarded-proto'] || 'https').split(',')[0];
  return `${proto}://${req.headers['x-forwarded-host'] || req.headers.host}`;
};
const redirectUri = (req: VercelRequest) => `${appUrl(req)}/api/opentask-drive?action=callback`;

/** Volta para a seção Diretoria do portal (onde o Master gerencia as contas do Drive). */
const backToApps = (req: VercelRequest, res: VercelResponse, _ws: string, flag: string) => {
  const target = `${appUrl(req)}/?tab=diretoria&drive=${encodeURIComponent(flag)}`;
  res.setHeader('Set-Cookie', `${STATE_COOKIE}=; Path=/api; Max-Age=0; HttpOnly; Secure; SameSite=Lax`);
  res.statusCode = 302;
  res.setHeader('Location', target);
  res.end();
};

const str = (v: unknown) => (Array.isArray(v) ? String(v[0] ?? '') : String(v ?? ''));

function readBody(req: VercelRequest): Record<string, unknown> {
  const b = req.body as unknown;
  if (!b) return {};
  if (typeof b === 'string') {
    try { return JSON.parse(b); } catch { return {}; }
  }
  return b as Record<string, unknown>;
}

/* ───────────── Handler ───────────── */
export default async function handler(req: VercelRequest, res: VercelResponse) {
  const action = str(req.query.action);
  try {
    if (!SUPABASE_URL || !ANON_KEY || !SERVICE_KEY) return send(res, 500, { error: 'Servidor sem configuração do banco.' });

    /* ── Arquivo de um anexo (com Range, para vídeo) ── */
    if (action === 'file' && req.method === 'GET') {
      const id = str(req.query.id);
      if (!UUID_RE.test(id)) return send(res, 400, { error: 'Anexo inválido' });
      const s = await session(req);
      if (!s) return send(res, 401, { error: 'Não autenticado' });
      // RLS: o anexo só aparece se a tarefa estiver numa unidade visível para o usuário
      const cols = 'workspace_id, task_id, connection_id, kind, provider, name, mime, external_id, storage_path';
      let { data: a } = await s.db.from('ot_attachments').select(cols).eq('id', id).maybeSingle();
      if (!a) {
        // imagem colocada no modelo de uma rotina (e reaproveitada nas cópias): o modelo é escondido, então
        // repetimos a consulta COMO O USUÁRIO liberando só aquela rotina (conta e unidade continuam valendo na RLS)
        const { data: row } = await service().from('ot_attachments').select('task:ot_tasks(routine_id, is_template)').eq('id', id).maybeSingle();
        const task = (Array.isArray(row?.task) ? row?.task[0] : row?.task) as { routine_id: string | null; is_template: boolean } | undefined;
        if (task?.is_template && task.routine_id) ({ data: a } = await asUser(s.token, task.routine_id).from('ot_attachments').select(cols).eq('id', id).maybeSingle());
      }
      // Armazenamento F5 (R2 ou Supabase): redireciona para um link assinado de 1 hora (o arquivo nunca fica público)
      if (a && a.kind === 'file' && (a.provider === 'r2' || a.provider === 'supabase') && a.storage_path) {
        const url = await localSignedGet(String(a.provider), String(a.storage_path), String(a.name), str(req.query.download) === '1');
        if (!url) return send(res, 404, { error: 'Arquivo não encontrado' });
        res.statusCode = 302;
        res.setHeader('cache-control', 'private, max-age=1800');
        res.setHeader('Location', url);
        return res.end();
      }
      if (!a || a.kind !== 'file' || a.provider !== 'google-drive' || !a.external_id) return send(res, 404, { error: 'Anexo não encontrado' });
      let connId = a.connection_id ? String(a.connection_id) : null;
      if (!connId) {
        const ctx = await taskCtx(s, String(a.workspace_id), String(a.task_id));
        connId = ctx ? (await connForVenue(String(a.workspace_id), ctx.venueId))?.id ?? null : null;
      }
      if (!connId) return send(res, 404, { error: 'Conta do Drive desta unidade não encontrada' });
      const range = req.headers.range ? String(req.headers.range) : null;
      let upstream: Response;
      try {
        upstream = await withDrive(connId, async (token) => {
          const r = await fetch(`https://www.googleapis.com/drive/v3/files/${encodeURIComponent(String(a.external_id))}?alt=media`, {
            headers: { authorization: `Bearer ${token}`, 'accept-encoding': 'identity', ...(range ? { range } : {}) },
          });
          if (!r.ok && r.status !== 206) throw new DriveError(`Download: ${r.status}`, r.status);
          return r;
        });
      } catch (e) {
        const notFound = e instanceof DriveError && e.status === 404;
        return send(res, notFound ? 404 : 502, { error: notFound ? 'Arquivo não existe mais no Drive' : 'Não foi possível obter o arquivo' });
      }
      for (const h of ['content-length', 'content-range', 'etag', 'last-modified']) {
        const v = upstream.headers.get(h);
        if (v) res.setHeader(h, v);
      }
      res.setHeader('content-type', String(a.mime || upstream.headers.get('content-type') || 'application/octet-stream'));
      res.setHeader('accept-ranges', 'bytes');
      // o conteúdo de um anexo nunca muda (id próprio): o navegador pode reaproveitar por 1 dia
      res.setHeader('cache-control', 'private, max-age=86400, immutable');
      const download = str(req.query.download) === '1';
      res.setHeader('content-disposition', `${download ? 'attachment' : 'inline'}; filename*=UTF-8''${encodeURIComponent(String(a.name))}`);
      res.statusCode = upstream.status;
      if (!upstream.body) return res.end();
      Readable.fromWeb(upstream.body as never).pipe(res);
      return;
    }

    /* ── Início da conexão OAuth (navegação do navegador; só o Master) ── */
    if (action === 'connect' && req.method === 'GET') {
      const s = await session(req);
      const ws = str(req.query.ws);
      if (!s || !s.ws || s.ws !== ws) return send(res, 403, { error: 'Sem acesso a este workspace.' });
      if (!isOwner(s)) return backToApps(req, res, ws, 'forbidden');
      const cfg = driveConfig();
      if (!cfg) return backToApps(req, res, ws, 'not-configured');
      // unidades a vincular logo após conectar (opcional): ids separados por vírgula
      const venues = str(req.query.venues).split(',').filter((v) => UUID_RE.test(v)).slice(0, 50).join('|');
      const state = sign(`${ws}:${s.me}:${randomUUID()}:${venues}`);
      res.setHeader('Set-Cookie', `${STATE_COOKIE}=${encodeURIComponent(state)}; Path=/api; Max-Age=600; HttpOnly; Secure; SameSite=Lax`);
      res.statusCode = 302;
      res.setHeader('Location', buildAuthUrl(cfg, redirectUri(req), state));
      return res.end();
    }

    /* ── Volta do Google: guarda o refresh token criptografado, cria a pasta raiz e vincula as unidades ── */
    if (action === 'callback' && req.method === 'GET') {
      const stateParam = str(req.query.state);
      const value = verifySigned(stateParam);
      const [ws, userId, , venuesRaw] = value?.split(':') ?? [];
      if (!value || !ws || !UUID_RE.test(ws)) return send(res, 400, { error: 'Estado inválido.' });
      if (cookieOf(req, STATE_COOKIE) !== stateParam) return backToApps(req, res, ws, 'state');
      if (req.query.error) return backToApps(req, res, ws, 'denied');
      const codeParam = str(req.query.code);
      const cfg = driveConfig();
      if (!codeParam || !cfg) return backToApps(req, res, ws, 'error');
      const s = await session(req);
      if (!s || s.me !== userId || s.ws !== ws) return backToApps(req, res, ws, 'forbidden');
      if (!isOwner(s)) return backToApps(req, res, ws, 'forbidden');
      try {
        const tokens = await exchangeCode(cfg, codeParam, redirectUri(req));
        const email = (tokens.email ?? '').toLowerCase() || null;
        const db = service();
        const { data: all } = await db.from('ot_storage_connections').select('id, account_email').eq('workspace_id', ws).eq('provider', 'google-drive');
        const existing = (all ?? []).find((c) => String(c.account_email ?? '').toLowerCase() === (email ?? ''));
        if (!tokens.refreshToken && !existing) return backToApps(req, res, ws, 'no-refresh');
        const root = await ensureFolder(tokens.accessToken, ROOT_FOLDER_NAME);
        let connId: string;
        if (existing) {
          // mesma conta reconectada: renova o token e mantém os vínculos
          await db.from('ot_storage_connections').update({ root_folder_id: root, connected_by: userId }).eq('id', existing.id);
          connId = String(existing.id);
          await db.from('ot_drive_folders').delete().eq('connection_id', connId);
        } else {
          const { data: conn, error } = await db
            .from('ot_storage_connections')
            .insert({ workspace_id: ws, provider: 'google-drive', account_email: email, root_folder_id: root, connected_by: userId })
            .select('id')
            .single();
          if (error || !conn) return backToApps(req, res, ws, 'error');
          connId = String(conn.id);
        }
        if (tokens.refreshToken) {
          await db.from('ot_storage_secrets').upsert(
            { connection_id: connId, workspace_id: ws, refresh_token_enc: encryptSecret(tokens.refreshToken), updated_at: new Date().toISOString() },
            { onConflict: 'connection_id' },
          );
        }
        tokenCache.delete(connId);
        // vincula as unidades pedidas que ainda não têm conta (nunca troca a conta de uma unidade em silêncio)
        const master = await masterOfWorkspace(ws);
        let skipped = 0;
        for (const venueId of (venuesRaw ?? '').split('|').filter(Boolean)) {
          if (!master || !(await venueOfWorkspace(ws, venueId))) continue;
          const { error } = await db.from('ot_storage_venue_links').insert({ venue_id: venueId, master_id: master, workspace_id: ws, connection_id: connId, linked_by: userId });
          if (error) skipped++;
        }
        return backToApps(req, res, ws, skipped ? 'connected-partial' : 'connected');
      } catch (e) {
        console.error('[opentask-drive] falha ao concluir a conexão:', e instanceof Error ? e.message : e);
        return backToApps(req, res, ws, 'error');
      }
    }

    /* ── Demais ações: JSON com Authorization: Bearer ── */
    const s = await session(req);
    if (!s) return send(res, 401, { error: 'Sessão expirada. Entre novamente.' });
    const body = req.method === 'POST' ? readBody(req) : {};
    const ws = str(body.ws || req.query.ws);
    if (!UUID_RE.test(ws) || s.ws !== ws) return send(res, 403, { error: 'Sem acesso a este workspace.' });

    /* ── Contas conectadas e unidades vinculadas (Diretoria) ── */
    if (action === 'accounts' && req.method === 'GET') {
      if (!isOwner(s)) return send(res, 403, { error: 'Só o Master gerencia as contas do Drive.' });
      const db = service();
      const [{ data: conns }, { data: links }] = await Promise.all([
        db.from('ot_storage_connections').select('id, account_email, created_at').eq('workspace_id', ws).eq('provider', 'google-drive').order('created_at'),
        db.from('ot_storage_venue_links').select('venue_id, connection_id').eq('workspace_id', ws),
      ]);
      return send(res, 200, {
        configured: Boolean(driveConfig()),
        accounts: (conns ?? []).map((c) => ({
          id: c.id,
          email: c.account_email ?? 'conta conectada',
          venueIds: (links ?? []).filter((l) => l.connection_id === c.id).map((l) => l.venue_id),
        })),
      });
    }

    if (action === 'link-venue' && req.method === 'POST') {
      if (!isOwner(s)) return send(res, 200, { ok: false, error: 'Só o Master vincula unidades.' });
      const venueId = str(body.venue);
      const connId = str(body.connection);
      if (!UUID_RE.test(connId) || !(await venueOfWorkspace(ws, venueId))) return send(res, 200, { ok: false, error: 'Unidade ou conta inválida.' });
      const conn = await connById(connId);
      if (!conn || conn.workspace_id !== ws) return send(res, 200, { ok: false, error: 'Conta não encontrada.' });
      const master = await masterOfWorkspace(ws);
      const { error } = await service().from('ot_storage_venue_links').insert({ venue_id: venueId, master_id: master, workspace_id: ws, connection_id: connId, linked_by: s.me });
      if (error) {
        const dup = error.code === '23505';
        return send(res, 200, { ok: false, error: dup ? 'Esta unidade já usa outra conta do Drive. Desvincule lá primeiro.' : 'Não foi possível vincular.' });
      }
      return send(res, 200, { ok: true });
    }

    if (action === 'unlink-venue' && req.method === 'POST') {
      if (!isOwner(s)) return send(res, 200, { ok: false, error: 'Só o Master desvincula unidades.' });
      const venueId = str(body.venue);
      if (!UUID_RE.test(venueId)) return send(res, 200, { ok: false, error: 'Unidade inválida.' });
      const { error } = await service().from('ot_storage_venue_links').delete().eq('workspace_id', ws).eq('venue_id', venueId);
      return send(res, 200, error ? { ok: false, error: 'Não foi possível desvincular.' } : { ok: true });
    }

    if (action === 'test' && req.method === 'POST') {
      if (!isOwner(s)) return send(res, 200, { ok: false, error: 'Só o Master testa as contas.' });
      const connId = str(body.connection);
      const conn = UUID_RE.test(connId) ? await connById(connId) : null;
      if (!conn || conn.workspace_id !== ws) return send(res, 200, { ok: false, error: 'Conta não encontrada.' });
      try {
        const info = await withDrive(conn.id, (token) => aboutDrive(token));
        return send(res, 200, { ok: true, ...info });
      } catch (e) {
        console.error('[opentask-drive] teste de conexão falhou:', e instanceof Error ? e.message : e);
        return send(res, 200, { ok: false, error: 'Não consegui falar com o Google Drive. Reconecte a conta.' });
      }
    }

    if (action === 'disconnect' && req.method === 'POST') {
      if (!isOwner(s)) return send(res, 200, { ok: false, error: 'Só o Master pode desconectar.' });
      const connId = str(body.connection);
      if (!UUID_RE.test(connId)) return send(res, 200, { ok: false, error: 'Conta inválida.' });
      // vínculos e cache de pastas caem em cascata
      const { error } = await service().from('ot_storage_connections').delete().eq('id', connId).eq('workspace_id', ws);
      tokenCache.delete(connId);
      return send(res, 200, error ? { ok: false, error: 'Não foi possível desconectar.' } : { ok: true });
    }

    if (action === 'upload-session' && req.method === 'POST') {
      const taskId = str(body.task);
      const name = str(body.name).slice(0, 300) || 'arquivo';
      const mime = str(body.mime) || 'application/octet-stream';
      const size = Number(body.size) || 0;
      if (!UUID_RE.test(taskId)) return send(res, 400, { error: 'Dados inválidos.' });
      if (size > MAX_BYTES) return send(res, 413, { error: `Arquivo grande demais (máximo ${Math.round(MAX_BYTES / 1048576)} MB).` });
      if (s.role === 'guest') return send(res, 403, { error: 'Sem permissão para anexar.' });
      const ctx = await taskCtx(s, ws, taskId);
      if (!ctx) return send(res, 404, { error: 'Tarefa não encontrada.' });
      const conn = await connForVenue(ws, ctx.venueId);
      if (!conn) return send(res, 409, { error: 'Esta unidade não tem Google Drive conectado. Peça ao Master para vincular uma conta em Diretoria > Aplicativos > Projetos.' });
      const origin = String(req.headers.origin || appUrl(req));
      try {
        const uploadUrl = await withDrive(conn.id, async (token) => {
          const folderId = await ensureTaskFolder(conn, ctx, mime, token);
          const start = await fetch('https://www.googleapis.com/upload/drive/v3/files?uploadType=resumable&fields=id,name,mimeType,size,parents', {
            method: 'POST',
            headers: {
              authorization: `Bearer ${token}`,
              'content-type': 'application/json; charset=UTF-8',
              'x-upload-content-type': mime,
              ...(size ? { 'x-upload-content-length': String(size) } : {}),
              // a sessão aceita o envio direto do navegador (CORS) a partir desta origem
              origin,
            },
            body: JSON.stringify({ name, parents: [folderId] }),
          });
          if (!start.ok) throw new DriveError(`Início do upload: ${start.status} ${(await start.text()).slice(0, 200)}`, start.status);
          const location = start.headers.get('location');
          if (!location) throw new DriveError('O Drive não devolveu a sessão de upload', 502);
          return location;
        });
        return send(res, 200, { uploadUrl });
      } catch (e) {
        console.error('[opentask-drive] sessão de upload falhou:', e instanceof Error ? e.message : e);
        return send(res, 502, { error: 'Não foi possível enviar para o Google Drive. Peça ao Master para reconectar a conta em Diretoria > Aplicativos > Projetos.' });
      }
    }

    if (action === 'complete' && req.method === 'POST') {
      const taskId = str(body.task);
      const fileId = str(body.fileId);
      if (!UUID_RE.test(taskId) || !/^[\w-]{10,200}$/.test(fileId)) return send(res, 400, { error: 'Dados inválidos.' });
      const ctx = await taskCtx(s, ws, taskId);
      if (!ctx) return send(res, 404, { error: 'Tarefa não encontrada.' });
      const conn = await connForVenue(ws, ctx.venueId);
      if (!conn) return send(res, 409, { error: 'Esta unidade não tem Google Drive conectado.' });
      try {
        const file = await withDrive(conn.id, async (token) => {
          const f = await json<{ id: string; name: string; mimeType: string; size?: string; parents?: string[] }>(
            await fetch(`https://www.googleapis.com/drive/v3/files/${encodeURIComponent(fileId)}?fields=id,name,mimeType,size,parents`, { headers: { authorization: `Bearer ${token}` } }),
            'Arquivo enviado',
          );
          // o arquivo precisa estar na pasta desta tarefa (impede registrar arquivo de outra tarefa/conta)
          const folderId = await ensureTaskFolder(conn, ctx, f.mimeType, token);
          if (!f.parents?.includes(folderId)) throw new DriveError('Arquivo fora da pasta da tarefa', 403);
          return f;
        });
        const { data: att, error } = await s.db
          .from('ot_attachments')
          .insert({ task_id: taskId, kind: 'file', provider: 'google-drive', name: file.name, external_id: file.id, mime: file.mimeType, size: file.size ? Number(file.size) : null, connection_id: conn.id })
          .select('*')
          .single();
        if (error || !att) return send(res, 500, { error: 'O arquivo foi enviado, mas não foi possível registrá-lo.' });
        return send(res, 200, { attachment: att });
      } catch (e) {
        console.error('[opentask-drive] conclusão do upload falhou:', e instanceof Error ? e.message : e);
        return send(res, 502, { error: 'Não foi possível registrar o arquivo enviado.' });
      }
    }

    /* ── Armazenamento F5: unidade sem Drive. R2 primeiro; se faltar credencial, passar do teto ou o envio falhar
          (o navegador pede de novo com fallback=1), vai para o Supabase Storage (bucket privado ot-files). ── */
    if (action === 'local-upload-session' && req.method === 'POST') {
      const taskId = str(body.task);
      const name = str(body.name).slice(0, 300) || 'arquivo';
      const mime = str(body.mime) || 'application/octet-stream';
      const size = Number(body.size) || 0;
      const forceFallback = str(body.fallback) === '1' || body.fallback === true;
      if (!UUID_RE.test(taskId)) return send(res, 400, { error: 'Dados inválidos.' });
      if (s.role === 'guest') return send(res, 403, { error: 'Sem permissão para anexar.' });
      if (size > R2_MAX_FILE) return send(res, 413, { error: `Arquivo grande demais (máximo ${R2_MAX_FILE / 1048576} MB). Conecte o Google Drive da unidade para arquivos maiores.` });
      const ctx = await taskCtx(s, ws, taskId);
      if (!ctx) return send(res, 404, { error: 'Tarefa não encontrada.' });
      if (await connForVenue(ws, ctx.venueId)) return send(res, 409, { error: 'Esta unidade usa o Google Drive.' });
      const master = await masterOfWorkspace(ws);
      if (!master) return send(res, 403, { error: 'Conta não encontrada.' });
      const key = `${localPrefix(master, ctx)}${Date.now()}_${randomBytes(4).toString('hex')}.${extOf(name, mime)}`;

      const c = r2();
      if (!forceFallback && c && (await r2UsageBytes()) + size <= R2_MAX_TOTAL) {
        try {
          const uploadUrl = await getSignedUrl(c.client, new PutObjectCommand({ Bucket: c.bucket, Key: key, ContentType: mime }), { expiresIn: 3600 });
          return send(res, 200, { provider: 'r2', uploadUrl, key });
        } catch (e) {
          console.error('[opentask-drive] R2 indisponível, usando o Supabase:', e instanceof Error ? e.message : e);
        }
      }
      if (size > SUPA_MAX_FILE) return send(res, 413, { error: `Arquivo grande demais para o armazenamento reserva (máximo ${SUPA_MAX_FILE / 1048576} MB). Conecte o Google Drive da unidade.` });
      const { data: signed, error } = await service().storage.from(LOCAL_BUCKET).createSignedUploadUrl(key);
      if (error || !signed?.signedUrl) return send(res, 502, { error: 'Não foi possível preparar o envio do arquivo.' });
      return send(res, 200, { provider: 'supabase', uploadUrl: signed.signedUrl, key });
    }

    if (action === 'local-complete' && req.method === 'POST') {
      const taskId = str(body.task);
      const provider = str(body.provider);
      const key = str(body.key);
      const name = str(body.name).slice(0, 300) || 'arquivo';
      const mime = str(body.mime) || 'application/octet-stream';
      const size = Number(body.size) || null;
      if (!UUID_RE.test(taskId) || (provider !== 'r2' && provider !== 'supabase') || !KEY_RE.test(key)) return send(res, 400, { error: 'Dados inválidos.' });
      const ctx = await taskCtx(s, ws, taskId);
      if (!ctx) return send(res, 404, { error: 'Tarefa não encontrada.' });
      const master = await masterOfWorkspace(ws);
      // a chave precisa ser da pasta desta tarefa, deste Master (impede registrar arquivo de outra conta/tarefa)
      if (!master || !key.startsWith(localPrefix(master, ctx))) return send(res, 403, { error: 'Arquivo fora da pasta da tarefa.' });
      if (!(await localExists(provider, key))) return send(res, 404, { error: 'O arquivo não chegou ao armazenamento.' });
      const { data: att, error } = await s.db
        .from('ot_attachments')
        .insert({ task_id: taskId, kind: 'file', provider, name, storage_path: key, mime, size })
        .select('*')
        .single();
      if (error || !att) return send(res, 500, { error: 'O arquivo foi enviado, mas não foi possível registrá-lo.' });
      return send(res, 200, { attachment: att });
    }

    /* ── Trazer cópia de um arquivo do Google Drive (compartilhado por link) para o armazenamento F5 ──
          Não exige Drive vinculado: baixa o arquivo público pelo servidor e grava no R2, na pasta da tarefa.
          Assim vídeos/imagens vindos de link ganham comentários com tempo e ponto, como um arquivo enviado. */
    if (action === 'import-drive-link' && req.method === 'POST') {
      const taskId = str(body.task);
      const driveId = str(body.driveId);
      const sourceUrl = str(body.url).slice(0, 2000);
      if (!UUID_RE.test(taskId) || !/^[A-Za-z0-9_-]{10,200}$/.test(driveId)) return send(res, 400, { error: 'Dados inválidos.' });
      if (s.role === 'guest') return send(res, 403, { error: 'Sem permissão para anexar.' });
      const ctx = await taskCtx(s, ws, taskId);
      if (!ctx) return send(res, 404, { error: 'Tarefa não encontrada.' });
      const master = await masterOfWorkspace(ws);
      if (!master) return send(res, 403, { error: 'Conta não encontrada.' });
      const c = r2();
      if (!c) return send(res, 503, { error: 'Armazenamento do F5 indisponível no momento.' });

      const dl = await fetch(`https://drive.usercontent.google.com/download?id=${encodeURIComponent(driveId)}&export=download&confirm=t`, { redirect: 'follow' });
      const ctype = String(dl.headers.get('content-type') || '').split(';')[0].trim().toLowerCase();
      if (!dl.ok || !dl.body || ctype === 'text/html') {
        return send(res, 422, { error: 'Não foi possível baixar. No Google Drive, compartilhe o arquivo como "Qualquer pessoa com o link" e tente de novo.' });
      }
      const size = Number(dl.headers.get('content-length') || 0);
      if (!size) return send(res, 422, { error: 'O Google Drive não informou o tamanho do arquivo. Baixe e envie pelo botão "Enviar arquivo".' });
      if (size > IMPORT_MAX_FILE) {
        return send(res, 413, { error: `Arquivo grande demais para trazer pelo link (máximo ${IMPORT_MAX_FILE / 1048576} MB). Baixe e envie pelo botão "Enviar arquivo".` });
      }
      if ((await r2UsageBytes()) + size > R2_MAX_TOTAL) return send(res, 507, { error: 'O armazenamento do F5 desta conta está cheio.' });
      const disp = String(dl.headers.get('content-disposition') || '');
      const fromHeader = /filename\*=UTF-8''([^;]+)/i.exec(disp)?.[1] || /filename="?([^";]+)"?/i.exec(disp)?.[1] || '';
      let name = 'arquivo do Drive';
      try { name = (decodeURIComponent(fromHeader) || name).slice(0, 300); } catch { name = (fromHeader || name).slice(0, 300); }
      const mime = ctype || 'application/octet-stream';
      const key = `${localPrefix(master, ctx)}${Date.now()}_${randomBytes(4).toString('hex')}.${extOf(name, mime)}`;
      try {
        await c.client.send(new PutObjectCommand({
          Bucket: c.bucket,
          Key: key,
          ContentType: mime,
          ContentLength: size,
          Body: Readable.fromWeb(dl.body as unknown as import('stream/web').ReadableStream),
        }));
      } catch (e) {
        console.error('[opentask-drive] import-drive-link falhou no R2:', e instanceof Error ? e.message : e);
        return send(res, 502, { error: 'Não foi possível guardar a cópia no F5. Tente de novo.' });
      }
      const { data: att, error } = await s.db
        .from('ot_attachments')
        .insert({ task_id: taskId, kind: 'file', provider: 'r2', name, storage_path: key, mime, size, ...(sourceUrl.startsWith('https://') ? { url: sourceUrl } : {}) })
        .select('*')
        .single();
      if (error || !att) {
        await localDelete('r2', key).catch(() => undefined);
        return send(res, 500, { error: 'A cópia foi feita, mas não foi possível registrá-la.' });
      }
      return send(res, 200, { attachment: att });
    }

    if (action === 'delete-attachment' && req.method === 'POST') {
      const attachmentId = str(body.attachmentId);
      if (!UUID_RE.test(attachmentId)) return send(res, 400, { ok: false, error: 'Anexo inválido.' });
      const { data: att } = await s.db.from('ot_attachments').select('kind, provider, external_id, connection_id, storage_path').eq('id', attachmentId).eq('workspace_id', ws).maybeSingle();
      const { data, error } = await s.db.from('ot_attachments').delete().eq('id', attachmentId).eq('workspace_id', ws).select('id');
      if (error || !data?.length) return send(res, 200, { ok: false, error: 'Não foi possível remover o anexo.' });
      // só remover o anexo apaga o arquivo do Drive (melhor esforço: o anexo já saiu da tarefa)
      if (att?.kind === 'file' && att.provider === 'google-drive' && att.external_id && att.connection_id) {
        try {
          await withDrive(String(att.connection_id), (token) => deleteDriveFile(token, String(att.external_id)));
        } catch (e) {
          console.error('[opentask-drive] arquivo ficou no Drive:', e instanceof Error ? e.message : e);
        }
      }
      if (att?.kind === 'file' && (att.provider === 'r2' || att.provider === 'supabase') && att.storage_path && KEY_RE.test(String(att.storage_path))) {
        try {
          await localDelete(String(att.provider), String(att.storage_path));
        } catch (e) {
          console.error('[opentask-drive] arquivo ficou no armazenamento:', e instanceof Error ? e.message : e);
        }
      }
      return send(res, 200, { ok: true });
    }

    /* ── Limpeza: apaga do armazenamento os arquivos de anexos excluídos definitivamente (fila ot_file_trash) ── */
    if (action === 'purge-files' && req.method === 'POST') {
      const db = service();
      const { data: items } = await db.from('ot_file_trash').select('id, provider, storage_path, external_id, connection_id').eq('workspace_id', ws).order('created_at').limit(100);
      let removed = 0;
      for (const it of items || []) {
        try {
          // outro anexo ainda aponta para o mesmo arquivo (tarefa duplicada): o arquivo fica
          let q = db.from('ot_attachments').select('id', { count: 'exact', head: true }).eq('workspace_id', ws);
          q = it.provider === 'google-drive' ? q.eq('external_id', String(it.external_id)) : q.eq('storage_path', String(it.storage_path));
          const { count, error } = await q;
          if (error) continue;
          if (!count) {
            if (it.provider === 'google-drive' && it.external_id && it.connection_id) {
              await withDrive(String(it.connection_id), (token) => deleteDriveFile(token, String(it.external_id)));
              removed++;
            } else if ((it.provider === 'r2' || it.provider === 'supabase') && KEY_RE.test(String(it.storage_path))) {
              await localDelete(String(it.provider), String(it.storage_path));
              removed++;
            }
          }
          await db.from('ot_file_trash').delete().eq('id', it.id);
        } catch (e) {
          console.error('[opentask-drive] limpeza falhou, tenta depois:', e instanceof Error ? e.message : e);
        }
      }
      return send(res, 200, { ok: true, removed });
    }

    return send(res, 404, { error: 'Ação desconhecida.' });
  } catch (err) {
    console.error('[api/opentask-drive]', err);
    return send(res, 500, { error: 'Erro no servidor do OpenTask.' });
  }
}
