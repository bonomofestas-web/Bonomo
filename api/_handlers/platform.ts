import type { VercelRequest, VercelResponse } from '@vercel/node';
import { createClient } from '@supabase/supabase-js';
import { S3Client, ListObjectsV2Command, type ListObjectsV2CommandOutput } from '@aws-sdk/client-s3';

/**
 * /api/platform — medições da Central de Gestão (só admin da plataforma).
 * - action=r2        → tamanho do bucket R2 (total, por pasta e por conta quando o caminho traz o id da unidade/conta)
 * - action=supabase  → uso da API do Supabase pela API de gestão (precisa de SUPABASE_ACCESS_TOKEN)
 * Resultados ficam em platform_usage_snapshots (cache); force=1 mede de novo.
 * Quem não é admin recebe 404: a rota não se revela.
 */

const SUPABASE_URL = process.env.VITE_SUPABASE_URL || '';
const ANON_KEY = process.env.VITE_SUPABASE_ANON_KEY || '';
const SERVICE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY || '';
const R2_CACHE_MS = 6 * 60 * 60 * 1000;
const SUPABASE_CACHE_MS = 30 * 60 * 1000;
const UUID_G = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi;

const notFound = (res: VercelResponse) => {
  res.statusCode = 404;
  res.setHeader('Content-Type', 'application/json');
  res.end(JSON.stringify({ error: 'Not found' }));
};
const send = (res: VercelResponse, status: number, body: unknown) => {
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json');
  res.setHeader('Cache-Control', 'no-store');
  res.end(JSON.stringify(body));
};

async function isPlatformAdmin(req: VercelRequest): Promise<boolean> {
  const header = String(req.headers.authorization || '');
  const token = header.startsWith('Bearer ') ? header.slice(7).trim() : '';
  if (!token || !SUPABASE_URL || !ANON_KEY) return false;
  const db = createClient(SUPABASE_URL, ANON_KEY, {
    auth: { persistSession: false, autoRefreshToken: false },
    global: { headers: { Authorization: `Bearer ${token}` } },
  });
  const { data, error } = await db.rpc('f5_is_platform_admin');
  return !error && data === true;
}

const service = () => createClient(SUPABASE_URL, SERVICE_KEY, { auth: { persistSession: false, autoRefreshToken: false } });

async function cached(kind: 'r2' | 'supabase', maxAgeMs: number) {
  const { data } = await service().from('platform_usage_snapshots').select('data, taken_at').eq('kind', kind).order('taken_at', { ascending: false }).limit(1).maybeSingle();
  if (data && Date.now() - new Date(String(data.taken_at)).getTime() < maxAgeMs) return data;
  return null;
}

async function save(kind: 'r2' | 'supabase', data: unknown) {
  const db = service();
  const { data: row } = await db.from('platform_usage_snapshots').insert({ kind, data }).select('data, taken_at').single();
  // guarda só as últimas 60 medições de cada tipo
  const { data: old } = await db.from('platform_usage_snapshots').select('id').eq('kind', kind).order('taken_at', { ascending: false }).range(60, 500);
  if (old?.length) await db.from('platform_usage_snapshots').delete().in('id', old.map(o => o.id));
  return row;
}

async function measureR2() {
  const accountId = process.env.CLOUDFLARE_R2_ACCOUNT_ID || '';
  const accessKeyId = process.env.CLOUDFLARE_R2_ACCESS_KEY_ID || '';
  const secretAccessKey = process.env.CLOUDFLARE_R2_SECRET_ACCESS_KEY || '';
  const bucket = process.env.CLOUDFLARE_R2_BUCKET_NAME || '';
  if (!accountId || !accessKeyId || !secretAccessKey || !bucket) return { configured: false };

  const s3 = new S3Client({ region: 'auto', endpoint: `https://${accountId}.r2.cloudflarestorage.com`, credentials: { accessKeyId, secretAccessKey } });

  // ids de unidade e conta para atribuir arquivos a uma conta pelo caminho
  const db = service();
  const [{ data: venues }, { data: masters }] = await Promise.all([
    db.from('venues').select('id, master_id'),
    db.from('collaborators').select('id').eq('role', 'master'),
  ]);
  const owner = new Map<string, string>();
  for (const v of venues || []) if (v.master_id) owner.set(String(v.id).toLowerCase(), String(v.master_id));
  for (const m of masters || []) owner.set(String(m.id).toLowerCase(), String(m.id));

  let total = 0;
  let files = 0;
  const byFolder: Record<string, { bytes: number; files: number }> = {};
  const byAccount: Record<string, { bytes: number; files: number }> = {};
  let token: string | undefined;
  let pages = 0;
  do {
    const out: ListObjectsV2CommandOutput = await s3.send(new ListObjectsV2Command({ Bucket: bucket, ContinuationToken: token, MaxKeys: 1000 }));
    for (const o of out.Contents || []) {
      const size = Number(o.Size || 0);
      const key = String(o.Key || '');
      total += size;
      files += 1;
      const folder = key.includes('/') ? key.split('/')[0] : '(raiz)';
      (byFolder[folder] ||= { bytes: 0, files: 0 });
      byFolder[folder].bytes += size;
      byFolder[folder].files += 1;
      const ids = key.match(UUID_G) || [];
      const acc = ids.map(id => owner.get(id.toLowerCase())).find(Boolean) || 'sem_conta';
      (byAccount[acc] ||= { bytes: 0, files: 0 });
      byAccount[acc].bytes += size;
      byAccount[acc].files += 1;
    }
    token = out.IsTruncated ? out.NextContinuationToken : undefined;
    pages += 1;
  } while (token && pages < 500);

  return { configured: true, bucket, total_bytes: total, files, by_folder: byFolder, by_account: byAccount, partial: Boolean(token) };
}

async function measureSupabase() {
  const accessToken = process.env.SUPABASE_ACCESS_TOKEN || '';
  const ref = (SUPABASE_URL.match(/https:\/\/([a-z0-9]+)\.supabase\.co/) || [])[1] || '';
  if (!accessToken || !ref) return { configured: false, ref };
  const get = async (path: string) => {
    const r = await fetch(`https://api.supabase.com/v1/projects/${ref}/${path}`, { headers: { Authorization: `Bearer ${accessToken}` } });
    if (!r.ok) return { error: `${r.status}` };
    return r.json();
  };
  const [apiCounts, requests] = await Promise.all([
    get('analytics/endpoints/usage.api-counts?interval=7day'),
    get('analytics/endpoints/usage.api-requests-count'),
  ]);
  return { configured: true, ref, api_counts_7d: apiCounts, api_requests: requests };
}

export default async function handler(req: VercelRequest, res: VercelResponse) {
  try {
    if (!SUPABASE_URL || !SERVICE_KEY) return notFound(res);
    if (!(await isPlatformAdmin(req))) return notFound(res);

    const action = String(Array.isArray(req.query.action) ? req.query.action[0] : req.query.action || '');
    const force = String(req.query.force || '') === '1';

    if (action === 'r2' || action === 'supabase') {
      const maxAge = action === 'r2' ? R2_CACHE_MS : SUPABASE_CACHE_MS;
      if (!force) {
        const hit = await cached(action, maxAge);
        if (hit) return send(res, 200, { ...hit, cached: true });
      }
      const data = action === 'r2' ? await measureR2() : await measureSupabase();
      if (!(data as { configured?: boolean }).configured) return send(res, 200, { data, taken_at: new Date().toISOString(), cached: false });
      const row = await save(action, data);
      return send(res, 200, { ...(row || { data, taken_at: new Date().toISOString() }), cached: false });
    }
    return notFound(res);
  } catch (err) {
    console.error('[api/platform]', err instanceof Error ? err.message : err);
    return send(res, 500, { error: 'Falha ao medir.' });
  }
}
