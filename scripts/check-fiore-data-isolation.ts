/**
 * Isolamento do motor de dados do Fiore (api/_handlers/fiore-data.ts). Roda SÓ contra o staging.
 *   npx tsx scripts/check-fiore-data-isolation.ts
 * Para cada conjunto: (1) a conta B nunca enxerga unidades da conta A; (2) quem vê uma unidade só enxerga essa unidade;
 * (3) conjuntos sem unidade são recusados para quem tem acesso parcial; (4) mensagens nunca expõem texto.
 */
import fs from 'node:fs';
const PROD_REF = 'isclgcnxzkzdztrwfxng';
for (const line of fs.readFileSync('.env.local', 'utf8').split('\n')) {
  const m = line.match(/^([A-Z0-9_]+)=(.*)$/);
  if (m && !process.env[m[1]]) process.env[m[1]] = m[2].trim().replace(/^["']|["']$/g, '');
}
if (!process.env.VITE_SUPABASE_URL || process.env.VITE_SUPABASE_URL.includes(PROD_REF)) { console.error('Abortado: só roda no staging.'); process.exit(1); }
const { DATASETS, queryData, readRows } = await import('../api/_handlers/fiore-data.ts');
const { db } = await import('../api/_handlers/mcp-scope.ts');

const A = 'a0000000-0000-0000-0000-000000000001', B = 'd0000000-0000-0000-0000-000000000001';
const names = async (m: string) => new Map(((await db().from('venues').select('id, name').eq('master_id', m)).data || []).map((v: any) => [v.id as string, v.name as string]));
const va = await names(A), vb = await names(B);
const oneVenue = [...va.keys()][0];
let fail = 0;
const bad = (msg: string) => { fail++; console.error('FALHA:', msg); };

for (const [key, ds] of Object.entries(DATASETS)) {
  const hasUnit = ds.scope !== 'master_only';
  const unitKey = ds.cols.some(c => c.n === 'venue_id' || c.n === 'owner_venue_id') || ds.scope === 'lead';
  // (1) conta B
  try {
    const r: any = await queryData({ masterId: B, venueIds: null }, { dataset: key, period: 'tudo', ...(unitKey ? { group_by: ['unit'] } : {}) });
    for (const row of r.rows) if (row.unit && [...va.values()].includes(row.unit) && !vb.has(row.unit)) bad(`${key}: conta B viu unidade da conta A (${row.unit})`);
  } catch (e: any) { console.log(`  ${key}: B -> ${e.message}`); }
  // (2)/(3) acesso parcial
  try {
    const r: any = await queryData({ masterId: A, venueIds: [oneVenue] }, { dataset: key, period: 'tudo', ...(unitKey ? { group_by: ['unit'] } : {}) });
    if (!hasUnit) bad(`${key}: conjunto sem unidade foi liberado para acesso parcial`);
    for (const row of r.rows) if (row.unit && row.unit !== va.get(oneVenue)) bad(`${key}: acesso parcial viu outra unidade (${row.unit})`);
  } catch (e: any) { if (hasUnit) console.log(`  ${key}: parcial -> ${e.message}`); }
  console.log('ok', key);
}
try { await readRows({ masterId: A, venueIds: null }, { dataset: 'messages' }); bad('read_rows de mensagens foi permitido'); } catch { console.log('ok mensagens sem texto'); }
console.log(fail ? `\n${fail} falha(s)` : '\nIsolamento OK');
process.exit(fail ? 1 : 0);
