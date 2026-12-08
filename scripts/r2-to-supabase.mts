/**
 * Copia todos os objetos do Cloudflare R2 (bucket 001) para o Supabase Storage, com a MESMA chave.
 *   projetos/*  -> PRODUCAO, bucket privado ot-files (Drive do OpenTask)
 *   local_dev/* -> STAGING,  bucket publico media
 *   resto       -> PRODUCAO, bucket publico media
 * Pula o que ja existe no destino (pode rodar de novo para pegar o que entrou depois).
 * Nao apaga nada no R2.
 *
 * Uso: npx tsx scripts/r2-to-supabase.mts [--max-mb 50] [--conc 6]
 */
import { readFileSync, appendFileSync, mkdirSync } from 'node:fs';
import { S3Client, ListObjectsV2Command, GetObjectCommand, type _Object } from '@aws-sdk/client-s3';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';

const args = process.argv.slice(2);
const MAX = Number(args.includes('--max-mb') ? args[args.indexOf('--max-mb') + 1] : 50) * 1024 * 1024;
const CONC = Number(args.includes('--conc') ? args[args.indexOf('--conc') + 1] : 6);
const readEnv = (f: string) => Object.fromEntries(readFileSync(f, 'utf-8').split(/\r?\n/).filter((l) => l && !l.trim().startsWith('#') && l.includes('='))
  .map((l) => [l.slice(0, l.indexOf('=')).trim(), l.slice(l.indexOf('=') + 1).trim().replace(/^["']|["']$/g, '')]));
const prodEnv = readEnv('.env');
const stgEnv = readEnv('.env.local');
if (!prodEnv.VITE_SUPABASE_URL.includes('isclgcnxzkzdztrwfxng')) throw new Error('.env nao aponta para a producao');
if (!stgEnv.VITE_SUPABASE_URL.includes('zwozhktkapedthteckai')) throw new Error('.env.local nao aponta para o staging');
const prod = createClient(prodEnv.VITE_SUPABASE_URL, prodEnv.SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false } });
const stg = createClient(stgEnv.VITE_SUPABASE_URL, stgEnv.SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false } });
const s3 = new S3Client({ region: 'auto', endpoint: `https://${prodEnv.CLOUDFLARE_R2_ACCOUNT_ID}.r2.cloudflarestorage.com`, credentials: { accessKeyId: prodEnv.CLOUDFLARE_R2_ACCESS_KEY_ID, secretAccessKey: prodEnv.CLOUDFLARE_R2_SECRET_ACCESS_KEY } });
const R2_BUCKET = prodEnv.CLOUDFLARE_R2_BUCKET_NAME || '001';

mkdirSync('scripts/r2-to-supabase-logs', { recursive: true });
const LOG = 'scripts/r2-to-supabase-logs/copy.jsonl';
const log = (o: Record<string, unknown>) => appendFileSync(LOG, JSON.stringify({ at: new Date().toISOString(), ...o }) + '\n');

const dest = (key: string): { sb: SupabaseClient; bucket: string; label: string } =>
  key.startsWith('projetos/') ? { sb: prod, bucket: 'ot-files', label: 'prod/ot-files' }
  : key.startsWith('local_dev/') ? { sb: stg, bucket: 'media', label: 'staging/media' }
  : { sb: prod, bucket: 'media', label: 'prod/media' };

/** Lista recursiva de um bucket do Storage (nome completo -> tamanho). */
async function listAll(sb: SupabaseClient, bucket: string, prefix = '', out = new Map<string, number>()) {
  for (let offset = 0; ; offset += 1000) {
    const { data, error } = await sb.storage.from(bucket).list(prefix, { limit: 1000, offset });
    if (error) throw new Error(`list ${bucket}/${prefix}: ${error.message}`);
    for (const o of data || []) {
      const full = prefix ? `${prefix}/${o.name}` : o.name;
      if (o.id === null) await listAll(sb, bucket, full, out); // pasta
      else out.set(full, Number((o.metadata as any)?.size ?? 0));
    }
    if (!data || data.length < 1000) break;
  }
  return out;
}

const objs: _Object[] = [];
let token: string | undefined;
do {
  const r = await s3.send(new ListObjectsV2Command({ Bucket: R2_BUCKET, ContinuationToken: token }));
  objs.push(...(r.Contents || []));
  token = r.IsTruncated ? r.NextContinuationToken : undefined;
} while (token);
console.log(`R2: ${objs.length} objetos`);

const existing = new Map<string, Map<string, number>>();
for (const d of ['prod/media', 'prod/ot-files', 'staging/media']) {
  const [env, bucket] = d.split('/');
  existing.set(d, await listAll(env === 'prod' ? prod : stg, bucket));
  console.log(`ja no destino ${d}: ${existing.get(d)!.size}`);
}

const todo = objs.filter((o) => { const d = dest(o.Key!); return existing.get(d.label)!.get(o.Key!) !== o.Size; });
const big = todo.filter((o) => o.Size! > MAX);
const queue = todo.filter((o) => o.Size! <= MAX);
console.log(`a copiar: ${queue.length} (${(queue.reduce((s, o) => s + o.Size!, 0) / 1024 ** 3).toFixed(2)} GB) | acima de ${MAX / 1048576} MB, pulados: ${big.length}`);
big.forEach((o) => log({ kind: 'grande', key: o.Key, size: o.Size }));

let done = 0, fail = 0, bytes = 0;
async function copy(o: _Object) {
  const key = o.Key!;
  const d = dest(key);
  for (let attempt = 1; attempt <= 4; attempt++) {
    try {
      const g = await s3.send(new GetObjectCommand({ Bucket: R2_BUCKET, Key: key }));
      const body = Buffer.from(await g.Body!.transformToByteArray());
      const { error } = await d.sb.storage.from(d.bucket).upload(key, body, { contentType: g.ContentType || 'application/octet-stream', cacheControl: '31536000', upsert: true });
      if (error) throw new Error(error.message);
      done++; bytes += o.Size!;
      return;
    } catch (e: any) {
      if (attempt === 4) { fail++; log({ kind: 'erro', key, dest: d.label, error: String(e?.message || e) }); return; }
      await new Promise((r) => setTimeout(r, 1500 * attempt));
    }
  }
}
const started = Date.now();
let i = 0;
await Promise.all(Array.from({ length: CONC }, async () => {
  while (i < queue.length) {
    await copy(queue[i++]);
    if ((done + fail) % 200 === 0) console.log(`  ${done + fail}/${queue.length} | ${(bytes / 1024 ** 3).toFixed(2)} GB | erros ${fail} | ${Math.round((Date.now() - started) / 1000)}s`);
  }
}));
console.log(`Fim: copiados ${done}, erros ${fail}, grandes pulados ${big.length}. Log: ${LOG}`);
