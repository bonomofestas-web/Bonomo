import type { VercelRequest, VercelResponse } from '@vercel/node';
import { createClient } from '@supabase/supabase-js';
import { sendAccountWelcome } from './fiore.js';
import { accessInviteMail, sendMail } from './mail.js';
import { S3Client, ListObjectsV2Command, type ListObjectsV2CommandOutput } from '@aws-sdk/client-s3';

/**
 * /api/platform — medições da Central de Gestão (só admin da plataforma).
 * - action=r2        → armazenamento do bucket (total, por pasta, por conta) + operações Classe A/B (API GraphQL da Cloudflare)
 * - action=supabase  → projeto, saúde dos serviços, requisições por serviço, tráfego por rota e erros (logs) — API de gestão
 * - action=vercel    → projeto, deploys, uso e custo do mês por serviço (API da Vercel)
 * Resultados ficam em platform_usage_snapshots (cache); force=1 mede de novo.
 * Variável ausente → { configured: false, missing: [...] } (a tela explica como configurar).
 * - action=create-client (POST) → cria a conta Master de um cliente novo e envia o convite por e-mail
 * Quem não é admin recebe 404: a rota não se revela.
 */

const SUPABASE_URL = process.env.VITE_SUPABASE_URL || '';
const ANON_KEY = process.env.VITE_SUPABASE_ANON_KEY || '';
const SERVICE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY || '';
const CACHE_MS: Record<Kind, number> = { r2: 6 * 60 * 60 * 1000, supabase: 30 * 60 * 1000, vercel: 30 * 60 * 1000 };
const UUID_G = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi;

type Kind = 'r2' | 'supabase' | 'vercel';

/** Funções serverless publicadas (teto de 12 no plano Hobby). Atualizar ao criar/remover arquivo em api/. */
const SERVERLESS_FUNCTIONS = [
  'activate-collaborator', 'hub', 'invite-collaborator', 'presign', 'proxy-image',
  'r2-delete', 'referral', 'survey', 'upload', 'whatsapp-webhook',
];
const VERCEL_CRONS = [
  { path: '/api/r2-cleanup', schedule: '0 6 * * *' },
  { path: '/api/whatsapp-replay', schedule: '30 6 * * *' },
];

// Classes de operação do R2 (página de preços do R2). Exclusões são gratuitas.
const R2_CLASS_A = new Set(['ListBuckets', 'PutBucket', 'ListObjects', 'PutObject', 'CopyObject', 'CompleteMultipartUpload', 'CreateMultipartUpload',
  'LifecycleStorageTierTransition', 'ListMultipartUploads', 'UploadPart', 'UploadPartCopy', 'ListParts', 'PutBucketEncryption', 'PutBucketCors',
  'PutBucketLifecycleConfiguration']);
const R2_CLASS_B = new Set(['HeadBucket', 'HeadObject', 'GetObject', 'UsageSummary', 'GetBucketEncryption', 'GetBucketLocation', 'GetBucketCors',
  'GetBucketLifecycleConfiguration']);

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

/** Acesso à Gestão por área (o banco decide com o token de quem chama). */
async function canPlatform(req: VercelRequest, area: string): Promise<boolean> {
  const header = String(req.headers.authorization || '');
  const token = header.startsWith('Bearer ') ? header.slice(7).trim() : '';
  if (!token || !SUPABASE_URL || !ANON_KEY) return false;
  const db = createClient(SUPABASE_URL, ANON_KEY, {
    auth: { persistSession: false, autoRefreshToken: false },
    global: { headers: { Authorization: `Bearer ${token}` } },
  });
  const { data, error } = await db.rpc('f5_platform_can', { p_area: area });
  return !error && data === true;
}

const service = () => createClient(SUPABASE_URL, SERVICE_KEY, { auth: { persistSession: false, autoRefreshToken: false } });

async function cached(kind: Kind) {
  const { data } = await service().from('platform_usage_snapshots').select('data, taken_at').eq('kind', kind).order('taken_at', { ascending: false }).limit(1).maybeSingle();
  if (data && Date.now() - new Date(String(data.taken_at)).getTime() < CACHE_MS[kind]) return data;
  return null;
}

async function save(kind: Kind, data: unknown) {
  const db = service();
  const { data: row } = await db.from('platform_usage_snapshots').insert({ kind, data }).select('data, taken_at').single();
  // guarda só as últimas 60 medições de cada tipo
  const { data: old } = await db.from('platform_usage_snapshots').select('id').eq('kind', kind).order('taken_at', { ascending: false }).range(60, 500);
  if (old?.length) await db.from('platform_usage_snapshots').delete().in('id', old.map(o => o.id));
  return row;
}

const monthStart = () => { const d = new Date(); return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1)); };
const errText = (e: unknown) => (e instanceof Error ? e.message : String(e)).slice(0, 300);

/* ───────────── Cloudflare R2 ───────────── */
async function r2Operations(accountId: string, apiToken: string) {
  const start = monthStart().toISOString();
  const end = new Date().toISOString();
  const query = `query R2Ops($accountTag: string!, $start: Time!, $end: Time!) {
    viewer { accounts(filter: { accountTag: $accountTag }) {
      byAction: r2OperationsAdaptiveGroups(limit: 1000, filter: { datetime_geq: $start, datetime_leq: $end }) {
        sum { requests } dimensions { actionType }
      }
      byStatus: r2OperationsAdaptiveGroups(limit: 1000, filter: { datetime_geq: $start, datetime_leq: $end }) {
        sum { requests } dimensions { actionStatus }
      }
      storage: r2StorageAdaptiveGroups(limit: 100, filter: { datetime_geq: $start, datetime_leq: $end }, orderBy: [datetime_DESC]) {
        max { objectCount payloadSize metadataSize uploadCount } dimensions { bucketName }
      }
    } }
  }`;
  const r = await fetch('https://api.cloudflare.com/client/v4/graphql', { signal: AbortSignal.timeout(25_000),
    method: 'POST',
    headers: { Authorization: `Bearer ${apiToken}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ query, variables: { accountTag: accountId, start, end } }),
  });
  const body = await r.json().catch(() => null) as any;
  if (!r.ok || body?.errors?.length) return { error: body?.errors?.[0]?.message || `HTTP ${r.status}` };
  const acc = body?.data?.viewer?.accounts?.[0] || {};
  const byAction: Record<string, number> = {};
  let classA = 0, classB = 0, free = 0;
  for (const g of acc.byAction || []) {
    const name = String(g.dimensions?.actionType || 'Outro');
    const n = Number(g.sum?.requests || 0);
    byAction[name] = (byAction[name] || 0) + n;
    if (R2_CLASS_A.has(name)) classA += n; else if (R2_CLASS_B.has(name)) classB += n; else free += n;
  }
  const byStatus: Record<string, number> = {};
  for (const g of acc.byStatus || []) byStatus[String(g.dimensions?.actionStatus || 'outro')] = Number(g.sum?.requests || 0);
  const buckets = (acc.storage || []).map((g: any) => ({
    bucket: g.dimensions?.bucketName, objects: Number(g.max?.objectCount || 0),
    bytes: Number(g.max?.payloadSize || 0) + Number(g.max?.metadataSize || 0), uploads_in_progress: Number(g.max?.uploadCount || 0),
  }));
  return { period_start: start, period_end: end, class_a: classA, class_b: classB, free_ops: free, by_action: byAction, by_status: byStatus, buckets };
}

async function measureR2() {
  const accountId = process.env.CLOUDFLARE_R2_ACCOUNT_ID || '';
  const accessKeyId = process.env.CLOUDFLARE_R2_ACCESS_KEY_ID || '';
  const secretAccessKey = process.env.CLOUDFLARE_R2_SECRET_ACCESS_KEY || '';
  const bucket = process.env.CLOUDFLARE_R2_BUCKET_NAME || '';
  const apiToken = process.env.CLOUDFLARE_API_TOKEN || '';
  if (!accountId || !accessKeyId || !secretAccessKey || !bucket) {
    return { configured: false, missing: ['CLOUDFLARE_R2_ACCOUNT_ID', 'CLOUDFLARE_R2_ACCESS_KEY_ID', 'CLOUDFLARE_R2_SECRET_ACCESS_KEY', 'CLOUDFLARE_R2_BUCKET_NAME'].filter(k => !process.env[k]) };
  }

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
  const byType: Record<string, { bytes: number; files: number }> = {};
  const largest: Array<{ key: string; bytes: number }> = [];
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
      const ext = (key.match(/\.([a-z0-9]{2,5})$/i)?.[1] || 'sem extensão').toLowerCase();
      (byType[ext] ||= { bytes: 0, files: 0 });
      byType[ext].bytes += size;
      byType[ext].files += 1;
      const ids = key.match(UUID_G) || [];
      const acc = ids.map(id => owner.get(id.toLowerCase())).find(Boolean) || 'sem_conta';
      (byAccount[acc] ||= { bytes: 0, files: 0 });
      byAccount[acc].bytes += size;
      byAccount[acc].files += 1;
      // maiores arquivos: só o caminho da pasta (sem o nome do arquivo, que pode identificar o cliente)
      if (largest.length < 10 || size > largest[largest.length - 1].bytes) {
        largest.push({ key: key.split('/').slice(0, -1).join('/') || '(raiz)', bytes: size });
        largest.sort((a, b) => b.bytes - a.bytes);
        if (largest.length > 10) largest.pop();
      }
    }
    token = out.IsTruncated ? out.NextContinuationToken : undefined;
    pages += 1;
  } while (token && pages < 500);

  let operations: unknown = { configured: false, missing: ['CLOUDFLARE_API_TOKEN'] };
  if (apiToken) {
    try { operations = { configured: true, ...(await r2Operations(accountId, apiToken)) }; }
    catch (e) { operations = { configured: true, error: errText(e) }; }
  }

  return {
    configured: true, bucket, total_bytes: total, files, by_folder: byFolder, by_account: byAccount, by_type: byType,
    largest_folders: largest, partial: Boolean(token), operations,
  };
}

/* ───────────── Supabase (API de gestão) ───────────── */
async function measureSupabase() {
  const accessToken = process.env.SUPABASE_ACCESS_TOKEN || '';
  const ref = (SUPABASE_URL.match(/https:\/\/([a-z0-9]+)\.supabase\.co/) || [])[1] || '';
  if (!accessToken || !ref) return { configured: false, ref, missing: accessToken ? [] : ['SUPABASE_ACCESS_TOKEN'] };
  const get = async (path: string) => {
    try {
      const r = await fetch(`https://api.supabase.com/v1/projects/${ref}/${path}`, { signal: AbortSignal.timeout(25_000), headers: { Authorization: `Bearer ${accessToken}` } });
      if (!r.ok) return { error: `HTTP ${r.status}` };
      return await r.json();
    } catch (e) { return { error: errText(e) }; }
  };
  const logs = async (sql: string, hours: number) => {
    const end = new Date();
    const start = new Date(end.getTime() - hours * 3600 * 1000);
    const qs = new URLSearchParams({ sql, iso_timestamp_start: start.toISOString(), iso_timestamp_end: end.toISOString() });
    const out = await get(`analytics/endpoints/logs.all?${qs.toString()}`) as any;
    if (out?.error && typeof out.error !== 'string') return { error: JSON.stringify(out.error).slice(0, 300) };
    return out?.error ? { error: out.error } : { rows: out?.result || [], start: start.toISOString(), end: end.toISOString() };
  };

  const [project, health, apiCounts, routes, daily, statuses] = await Promise.all([
    get(''),
    get('health?services=auth&services=db&services=pooler&services=realtime&services=rest&services=storage'),
    get('analytics/endpoints/usage.api-counts?interval=7day'),
    // tráfego por rota nas últimas 24 h (bytes de resposta = egress da API)
    logs(`select r.path as path, count(*) as requests,
            sum(safe_cast(h.content_length as int64)) as bytes,
            countif(res.status_code >= 400) as errors
          from edge_logs as f
          cross join unnest(f.metadata) as m
          cross join unnest(m.request) as r
          cross join unnest(m.response) as res
          cross join unnest(res.headers) as h
          group by path order by bytes desc limit 20`, 24),
    // volume por hora nas últimas 24 h
    logs(`select timestamp_trunc(f.timestamp, hour) as hour, count(*) as requests,
            sum(safe_cast(h.content_length as int64)) as bytes
          from edge_logs as f
          cross join unnest(f.metadata) as m
          cross join unnest(m.response) as res
          cross join unnest(res.headers) as h
          group by hour order by hour`, 24),
    logs(`select res.status_code as status, count(*) as requests
          from edge_logs as f
          cross join unnest(f.metadata) as m
          cross join unnest(m.response) as res
          group by status order by requests desc limit 20`, 24),
  ]);

  return {
    configured: true, ref,
    project: project && !(project as any).error ? {
      name: (project as any).name, region: (project as any).region, status: (project as any).status,
      created_at: (project as any).created_at, db_version: (project as any).database?.version,
    } : project,
    health, api_counts_7d: apiCounts, routes_24h: routes, hourly_24h: daily, statuses_24h: statuses,
    dashboard_usage_url: `https://supabase.com/dashboard/project/${ref}/settings/usage`,
  };
}

/* ───────────── Vercel ───────────── */
async function measureVercel() {
  const token = process.env.VERCEL_TOKEN || '';
  const projectId = process.env.VERCEL_PROJECT_ID || '';
  const teamId = process.env.VERCEL_TEAM_ID || '';
  const missing = [!token && 'VERCEL_TOKEN', !projectId && 'VERCEL_PROJECT_ID'].filter(Boolean) as string[];
  const base = { functions: SERVERLESS_FUNCTIONS, functions_limit: 12, crons: VERCEL_CRONS };
  if (missing.length) return { configured: false, missing, ...base };
  const team = teamId ? `teamId=${encodeURIComponent(teamId)}` : '';
  const headers = { Authorization: `Bearer ${token}` };
  const get = async (path: string) => {
    try {
      const r = await fetch(`https://api.vercel.com${path}`, { signal: AbortSignal.timeout(25_000), headers });
      if (!r.ok) return { error: `HTTP ${r.status}` };
      return await r.json();
    } catch (e) { return { error: errText(e) }; }
  };

  const [project, deployments] = await Promise.all([
    get(`/v9/projects/${encodeURIComponent(projectId)}${team ? `?${team}` : ''}`),
    get(`/v6/deployments?projectId=${encodeURIComponent(projectId)}&limit=20${team ? `&${team}` : ''}`),
  ]);

  // Uso e custo do mês (FOCUS em JSONL): agrupado por serviço
  let billing: unknown;
  try {
    const qs = new URLSearchParams({ from: monthStart().toISOString(), to: new Date().toISOString() });
    if (teamId) qs.set('teamId', teamId);
    const r = await fetch(`https://api.vercel.com/v1/billing/charges?${qs.toString()}`, { signal: AbortSignal.timeout(25_000), headers });
    if (!r.ok) {
      billing = { error: `HTTP ${r.status}` };
    } else {
      const text = await r.text();
      const services: Record<string, { quantity: number; unit: string; cost: number }> = {};
      let total = 0;
      for (const line of text.split('\n')) {
        if (!line.trim()) continue;
        let row: any;
        try { row = JSON.parse(line); } catch { continue; }
        const name = String(row.ServiceName || row.serviceName || row.ChargeDescription || row.SkuId || 'Outro');
        const unit = String(row.ConsumedUnit || row.PricingUnit || row.consumedUnit || '');
        const qty = Number(row.ConsumedQuantity ?? row.PricingQuantity ?? row.consumedQuantity ?? 0);
        const cost = Number(row.BilledCost ?? row.EffectiveCost ?? row.billedCost ?? 0);
        const key = `${name}${unit ? ` (${unit})` : ''}`;
        (services[key] ||= { quantity: 0, unit, cost: 0 });
        services[key].quantity += qty;
        services[key].cost += cost;
        total += cost;
      }
      billing = { services, total_cost: total, period_start: monthStart().toISOString() };
    }
  } catch (e) { billing = { error: errText(e) }; }

  const p = project as any;
  const deps = (deployments as any)?.deployments;
  return {
    configured: true, ...base,
    project: p && !p.error ? {
      name: p.name, framework: p.framework, node_version: p.nodeVersion, region: p.serverlessFunctionRegion,
      domains: (p.alias || []).map((a: any) => a.domain).filter(Boolean).slice(0, 10),
      created_at: p.createdAt, updated_at: p.updatedAt,
    } : p,
    deployments: Array.isArray(deps) ? deps.map((d: any) => ({
      id: d.uid, url: d.url, state: d.state || d.readyState, target: d.target, created_at: d.created,
      ready_at: d.ready, building_at: d.buildingAt, author: d.creator?.username,
      commit: d.meta?.githubCommitMessage ? String(d.meta.githubCommitMessage).split('\n')[0].slice(0, 120) : null,
      sha: d.meta?.githubCommitSha ? String(d.meta.githubCommitSha).slice(0, 7) : null,
    })) : deployments,
    billing,
    dashboard_usage_url: 'https://vercel.com/dashboard/usage',
  };
}

const MEASURE: Record<Kind, () => Promise<any>> = { r2: measureR2, supabase: measureSupabase, vercel: measureVercel };

async function run(kind: Kind, force: boolean) {
  if (!force) {
    const hit = await cached(kind);
    if (hit) return { ...hit, cached: true };
  }
  const data = await MEASURE[kind]();
  if (!data?.configured) return { data, taken_at: new Date().toISOString(), cached: false };
  const row = await save(kind, data);
  return { ...(row || { data, taken_at: new Date().toISOString() }), cached: false };
}

/** O Vercel já entrega req.body pronto; o middleware local não. */
async function readJson(req: VercelRequest): Promise<Record<string, unknown>> {
  if (req.body && typeof req.body === 'object') return req.body as Record<string, unknown>;
  let raw = typeof req.body === 'string' ? req.body : '';
  if (!raw) for await (const chunk of req) raw += chunk;
  try { return JSON.parse(raw || '{}'); } catch { return {}; }
}

/** Conta nova de cliente: o navegador informa só os dados; papel e conta são definidos aqui. */
async function createClientAccount(req: VercelRequest, res: VercelResponse) {
  const body = await readJson(req);
  const email = String(body.email || '').trim().toLowerCase();
  const name = String(body.name || '').trim();
  const companyName = String(body.company_name || '').trim();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return send(res, 400, { error: 'Informe um e-mail válido.' });
  if (!name || !companyName) return send(res, 400, { error: 'Informe o responsável e a empresa.' });

  const phone = String(body.phone || '').replace(/\D/g, '');
  const db = service();
  const { data: taken } = await db.from('collaborators').select('id').ilike('email', email.replace(/[\\%_]/g, '\\$&')).limit(1);
  if (taken?.length) return send(res, 409, { error: 'Este e-mail já tem cadastro no sistema.' });

  // Acesso criado SEM link de sessão: a pessoa entra pelo primeiro acesso e pede o próprio código (vale 5 minutos)
  const { data, error } = await db.auth.admin.createUser({ email, email_confirm: true, user_metadata: { name } });
  if (error || !data?.user) return send(res, 400, { error: error?.message || 'Não foi possível criar o acesso.' });
  const id = data.user.id;

  // O gatilho de cadastro cria uma ficha neutra; aqui ela vira o Master da própria conta
  const { error: collabError } = await db.from('collaborators').upsert(
    { id, email, name, role: 'master', master_id: id, active: true, is_first_access: true, ...(phone.length >= 10 ? { phone } : {}), updated_at: new Date().toISOString() },
    { onConflict: 'id' },
  );
  const { error: accountError } = collabError ? { error: null } : await db.from('saas_accounts').insert({
    master_id: id, company_name: companyName, plan_id: body.plan_id || null, niche: String(body.niche || 'eventos'), status: 'active',
  });
  if (collabError || accountError) {
    // sem meia conta: desfaz o convite
    await db.from('collaborators').delete().eq('id', id);
    await db.auth.admin.deleteUser(id);
    console.error('[api/platform] create-client', collabError?.message || accountError?.message);
    return send(res, 500, { error: 'Não foi possível criar a conta.' });
  }
  // Aviso de boas-vindas pelo WhatsApp do Fiore (só se o telefone foi informado; nunca impede a criação)
  const mail = accessInviteMail(name, 'O nosso time', 'https://app.sistemaf5.com.br');
  const emailed = await sendMail(email, mail.subject, mail.html);
  const welcomed = phone.length >= 10 ? await sendAccountWelcome(phone, name, { beta: body.kind === 'beta', days: Math.max(0, Math.min(365, Number(body.trial_days) || 0)) }) : false;
  return send(res, 200, { master_id: id, welcomed, emailed });
}

/** Pessoa que já tem acesso (convidada em outro espaço) e agora contrata o próprio: nasce um espaço novo dela, sem mexer nos acessos que ela já tem. */
async function createOwnSpace(req: VercelRequest, res: VercelResponse) {
  const body = await readJson(req);
  const email = String(body.email || '').trim().toLowerCase();
  const spaceName = String(body.company_name || '').trim();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return send(res, 400, { error: 'Informe um e-mail válido.' });
  if (!spaceName) return send(res, 400, { error: 'Informe o nome do espaço.' });
  const db = service();
  const { data: fichas } = await db.from('collaborators').select('id, name, role, master_id, avatar_url, phone, theme, created_at').ilike('email', email.replace(/[\\%_]/g, '\\$&')).order('created_at');
  if (!fichas?.length) return send(res, 404, { error: 'Este e-mail ainda não tem cadastro: crie o cliente normalmente.' });
  const ownId = fichas.find(f => String(f.role).toLowerCase() === 'master' && (f.master_id || f.id) === f.id)?.id;
  if (ownId) return send(res, 200, { master_id: ownId, existing: true }); // já tem espaço próprio: só completar o plano
  const base = fichas[0] as any;
  const id = crypto.randomUUID();
  const { error: collabError } = await db.from('collaborators').insert({
    id, email, name: String(body.name || base.name || email.split('@')[0]), role: 'master', master_id: id, active: true, is_first_access: false,
    avatar_url: base.avatar_url || null, phone: base.phone || null, theme: base.theme || null,
  });
  const { error: spaceError } = collabError ? { error: null } : await db.from('spaces').insert({ id, name: spaceName, kind: 'company' });
  if (collabError || spaceError) {
    await db.from('collaborators').delete().eq('id', id);
    console.error('[api/platform] create-own-space', collabError?.message || spaceError?.message);
    return send(res, 500, { error: 'Não foi possível criar o espaço.' });
  }
  return send(res, 200, { master_id: id, existing: false });
}

export default async function handler(req: VercelRequest, res: VercelResponse) {
  try {
    if (!SUPABASE_URL || !SERVICE_KEY) return notFound(res);
    const action = String(Array.isArray(req.query.action) ? req.query.action[0] : req.query.action || '');
    // criar espaço próprio só para quem tem todas as áreas; o resto pede a área correspondente
    const area = action === 'create-client' ? 'clients' : action === 'create-own-space' ? '' : 'infra';
    if (!(await canPlatform(req, area))) return notFound(res);
    const force = String(req.query.force || '') === '1';

    if (action === 'create-client') {
      if (req.method !== 'POST') return notFound(res);
      return await createClientAccount(req, res);
    }

    if (action === 'create-own-space') {
      if (req.method !== 'POST') return notFound(res);
      return await createOwnSpace(req, res);
    }

    if (action === 'r2' || action === 'supabase' || action === 'vercel') {
      return send(res, 200, await run(action, force));
    }
    if (action === 'all') {
      const [r2, supabase, vercel] = await Promise.all((['r2', 'supabase', 'vercel'] as Kind[]).map(k => run(k, force).catch(e => ({ error: errText(e) }))));
      return send(res, 200, { r2, supabase, vercel });
    }
    return notFound(res);
  } catch (err) {
    console.error('[api/platform]', err instanceof Error ? err.message : err);
    return send(res, 500, { error: 'Falha ao medir.' });
  }
}
