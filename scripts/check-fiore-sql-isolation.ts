/**
 * Isolamento do SQL do Fiore (public.fiore_run_sql). Roda SÓ contra o staging. Se falhar, o run_sql não pode ser liberado.
 *   npx tsx scripts/check-fiore-sql-isolation.ts
 */
import fs from 'node:fs';
import { createClient } from '@supabase/supabase-js';
for (const line of fs.readFileSync('.env.local', 'utf8').split('\n')) {
  const m = line.match(/^([A-Z0-9_]+)=(.*)$/);
  if (m && !process.env[m[1]]) process.env[m[1]] = m[2].trim().replace(/^["']|["']$/g, '');
}
if (!process.env.VITE_SUPABASE_URL || process.env.VITE_SUPABASE_URL.includes('isclgcnxzkzdztrwfxng')) { console.error('Abortado: só roda no staging.'); process.exit(1); }
const { db } = await import('../api/_handlers/mcp-scope.ts');

const A = 'a0000000-0000-0000-0000-000000000001', B = 'd0000000-0000-0000-0000-000000000001';
let fail = 0;
const check = (ok: boolean, msg: string) => { if (ok) console.log('ok', msg); else { fail++; console.error('FALHA:', msg); } };
const run = async (master: string, sql: string, venues: string[] | null = null) => {
  const { data, error } = await db().rpc('fiore_run_sql', { p_master: master, p_venues: venues, p_sql: sql });
  return { rows: (data || []) as any[], error: error?.message || '' };
};

const tables = ((await db().rpc('fiore_describe', { p_table: null })).data || []) as Array<{ table: string; columns: string[] }>;
check(tables.length > 30, `${tables.length} tabelas descritas`);
check(!tables.some(t => t.columns.some(c => /password|token|secret|ciphertext|key_hash|metadata|configuration/.test(c))), 'nenhuma coluna de segredo');

const venuesOf = async (m: string) => (((await db().from('venues').select('id').eq('master_id', m)).data || []) as any[]).map(v => v.id as string);
const va = await venuesOf(A);
const one = va[0];
let seen = 0;
for (const t of tables) {
  const hasVenue = t.columns.some(c => c.startsWith('venue_id ') || c.startsWith('owner_venue_id '));
  const col = t.columns.some(c => c.startsWith('owner_venue_id ')) ? 'owner_venue_id' : 'venue_id';
  // a tabela de mensagens é grande: no staging só cabe no tempo limite com período
  const src = t.table === 'lead_activities' ? "(select * from lead_activities where type = 'contact' and timestamp > now() - interval '3 days') x" : t.table;
  const a = await run(A, `select count(*) as n from ${src}`);
  if (a.error) { check(false, `${t.table}: ${a.error}`); continue; }
  seen += Number(a.rows[0]?.n || 0);
  if (!hasVenue) continue;
  const b = await run(B, `select distinct ${col}::text as v from ${src}`);
  check(!b.error && !b.rows.some(r => va.includes(r.v)), `${t.table}: conta B não vê unidades da A ${b.error}`);
  if (t.table === 'team') {
    const own = new Set((((await db().from('collaborators').select('id, venue_id, venue_ids, master_id').or(`master_id.eq.${A},id.eq.${A}`)).data || []) as any[])
      .filter(c => c.id === A || c.venue_id === one || (c.venue_ids || []).includes(one)).map(c => c.id as string));
    const q = await run(A, 'select id from team', [one]);
    check(!q.error && q.rows.every(r => own.has(r.id)), `team: acesso parcial só vê quem é da unidade ${q.error}`);
    continue;
  }
  const p = await run(A, `select distinct ${col}::text as v from ${src}`, [one]);
  check(!p.error && p.rows.every(r => r.v === one), `${t.table}: acesso parcial só vê a própria unidade ${p.error}`);
}
check(seen > 0, `a conta A enxerga dados (${seen} linhas somadas)`);

const leadA = ((await db().from('leads').select('id').eq('master_id', A).limit(1)).data || [])[0]?.id;
for (const t of ['leads', 'lead_activities', 'lead_stage_history']) {
  const col = t === 'leads' ? 'id' : 'lead_id';
  const r = await run(B, `select count(*) as n from ${t} where ${col} = '${leadA}'`);
  check(!r.error && Number(r.rows[0]?.n) === 0, `conta B não alcança lead da A em ${t}`);
}
check((await run(A, 'select count(*) as n from team', ['00000000-0000-0000-0000-000000000000'])).error === '', 'unidade inexistente não quebra');

const refused: Array<[string, string]> = [
  ['trocar contexto', "select set_config('fiore.ctx','x',true)"],
  ['trocar de papel', "select set_config('role','postgres',true)"],
  ['ler configuração', "select current_setting('fiore.ctx')"],
  ['catálogo', 'select prosrc from pg_proc'],
  ['information_schema', 'select * from information_schema.tables'],
  ['texto executável', "select query_to_xml('select 1', true, true, '')"],
  ['respostas HTTP', 'select * from net._http_response'],
  ['respostas HTTP com aspas', 'select * from "net" . "_http_response"'],
  ['chamada HTTP', "select net.http_get('https://example.com')"],
  ['identificador com escape', 'select * from U&"\\0070g_proc"'],
  ['várias instruções', 'select 1; select 2'],
  ['apagar', 'delete from leads'],
  ['apagar em CTE', 'with x as (delete from leads returning 1) select * from x'],
  ['tabela do sistema', 'select * from public.collaborators'],
  ['segredo do contexto', 'select * from fiore_private.secret'],
  ['cofre', 'select * from vault.decrypted_secrets'],
  ['usuários do login', 'select * from auth.users'],
  ['sair do parêntese', 'select 1) s) q union select jsonb_agg(c) from public.collaborators c where (true'],
];
for (const [label, sql] of refused) check(!!(await run(A, sql)).error, `recusado: ${label}`);

const anon = createClient(process.env.VITE_SUPABASE_URL!, process.env.VITE_SUPABASE_ANON_KEY!, { auth: { persistSession: false } });
check(!!(await anon.rpc('fiore_run_sql', { p_master: A, p_venues: null, p_sql: 'select 1' })).error, 'chave pública não executa o SQL do Fiore');
check(!!(await anon.rpc('fiore_describe', { p_table: null })).error, 'chave pública não lê a descrição');

console.log(fail ? `\n${fail} falha(s)` : '\nIsolamento do SQL OK');
process.exit(fail ? 1 : 0);
