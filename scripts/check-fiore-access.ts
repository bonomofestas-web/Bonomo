/**
 * Acesso do Fiore: confirmação de identidade e número removido. Roda SÓ contra o staging.
 *   npx tsx scripts/check-fiore-access.ts
 * Cria dados temporários (número e chave), chama as ferramentas pelo MCP e apaga tudo no fim.
 */
import fs from 'node:fs';
import { createHash, randomBytes } from 'node:crypto';
for (const line of fs.readFileSync('.env.local', 'utf8').split('\n')) {
  const m = line.match(/^([A-Z0-9_]+)=(.*)$/);
  if (m && !process.env[m[1]]) process.env[m[1]] = m[2].trim().replace(/^["']|["']$/g, '');
}
if (!process.env.VITE_SUPABASE_URL || process.env.VITE_SUPABASE_URL.includes('isclgcnxzkzdztrwfxng')) { console.error('Abortado: só roda no staging.'); process.exit(1); }
process.env.AI_KEYS_ENCRYPTION_KEY ||= randomBytes(32).toString('hex');

const { default: handler, issueSessionToken } = await import('../api/_handlers/fiore.ts');
const { db } = await import('../api/_handlers/mcp-scope.ts');
const { isSensitive, redactReport } = await import('../api/_handlers/fiore-access.ts');

let fail = 0;
const check = (ok: boolean, msg: string) => { if (ok) console.log('ok', msg); else { fail++; console.error('FALHA:', msg); } };

// regras puras
const fin = new Set(['receivables']);
check(isSensitive('query_data', { dataset: 'receivables' }, fin), 'financeiro é sensível');
check(isSensitive('query_data', { dataset: 'leads', group_by: ['name'] }, fin), 'agrupar por nome é sensível');
check(isSensitive('query_data', { dataset: 'leads', metrics: [{ op: 'ratio', where: [{ field: 'name' }] }] }, fin), 'filtrar por nome na métrica é sensível');
check(!isSensitive('query_data', { dataset: 'leads', group_by: ['unit'] }, fin), 'total por unidade continua liberado');
check(redactReport({ visits_today: { total: 1, list: [{ name: 'X' }] } }).visits_today.list[0].name === null, 'relatório sem nomes');

const A = 'a0000000-0000-0000-0000-000000000001';
const phone = `5500${Date.now().toString().slice(-9)}`;
const rawKey = `f5_fk_${randomBytes(24).toString('base64url')}`;
const before = (await db().from('fiore_settings').select('enabled').eq('id', true).maybeSingle()).data;

const call = async (name: string, args: Record<string, unknown> = {}) => {
  let body = '';
  const res: any = { statusCode: 0, setHeader() {}, end(v: string) { body = v || ''; } };
  await handler({ method: 'POST', headers: { authorization: `Bearer ${rawKey}` }, query: { action: 'mcp' }, body: { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: { session: issueSessionToken(phone), ...args } } } } as any, res);
  const r = JSON.parse(body).result;
  return { error: !!r?.isError, text: String(r?.content?.[0]?.text || '') };
};

try {
  await db().from('fiore_settings').update({ enabled: true }).eq('id', true);
  const key = await db().from('fiore_api_keys').insert({ key_hash: createHash('sha256').update(rawKey).digest('hex'), key_prefix: rawKey.slice(0, 10) });
  if (key.error) throw new Error(`chave: ${key.error.message}`);
  const contact = await db().from('fiore_contacts').insert({ master_id: A, phone, name: 'Teste de acesso', welcomed_at: new Date().toISOString() }).select('id').single();
  if (contact.error) throw new Error(`contato: ${contact.error.message}`);
  const id = contact.data.id;

  let r = await call('query_data', { dataset: 'leads', period: 'tudo' });
  check(!r.error, `total sem confirmação liberado ${r.error ? r.text : ''}`);
  r = await call('find_person', { query: 'ana' });
  check(r.error && r.text.includes('Informação protegida'), 'sem confirmação: busca de pessoa bloqueada');

  await db().from('fiore_contacts').update({ verified_until: new Date(Date.now() + 86_400_000).toISOString() }).eq('id', id);
  r = await call('find_person', { query: 'ana' });
  check(!r.error, `confirmado: busca liberada ${r.error ? r.text : ''}`);

  r = await call('describe_database');
  check(!r.error && r.text.includes('lead_activities'), 'describe_database lista as tabelas');
  r = await call('run_sql', { sql: "select count(*) as n from leads" });
  check(!r.error && JSON.parse(r.text).rows[0].n > 0, `run_sql confirmado ${r.error ? r.text : ''}`);
  r = await call('run_sql', { sql: 'delete from leads' });
  check(r.error && r.text.includes('Consulta recusada'), 'run_sql recusa escrita com mensagem clara');
  r = await call('response_time', {});
  const rt = r.error ? null : JSON.parse(r.text);
  check(!!rt && typeof rt.replies === 'number', `response_time ${r.error ? r.text : `(${rt?.replies} respostas, mediana ${rt?.reply_minutes} min)`}`);

  await db().from('fiore_contacts').update({ verified_until: null }).eq('id', id);
  r = await call('run_sql', { sql: 'select 1 as x' });
  check(r.error && r.text.includes('Informação protegida'), 'run_sql sem confirmação é bloqueado');

  await db().from('fiore_contacts').update({ verified_until: new Date(Date.now() - 1000).toISOString() }).eq('id', id);
  r = await call('read_rows', { dataset: 'leads' });
  check(r.error && r.text.includes('Informação protegida'), 'confirmação vencida bloqueia');

  const log = await db().from('fiore_audit').select('outcome, detail').eq('contact_id', id);
  check((log.data || []).some(x => x.outcome === 'blocked') && (log.data || []).some(x => x.outcome === 'ok'), 'registro de uso gravado');
  check(!(log.data || []).some(x => (x.detail as any)?.session), 'registro sem token de sessão');

  await db().from('fiore_contacts').update({ active: false }).eq('id', id);
  r = await call('query_data', { dataset: 'leads' });
  check(r.error && r.text.includes('não tem mais acesso'), 'número desativado perde o acesso com token válido');
} finally {
  await db().from('fiore_audit').delete().eq('phone', phone);
  await db().from('fiore_sessions').delete().eq('phone', phone);
  await db().from('fiore_contacts').delete().eq('phone', phone);
  await db().from('fiore_api_keys').delete().eq('key_hash', createHash('sha256').update(rawKey).digest('hex'));
  await db().from('fiore_settings').update({ enabled: !!before?.enabled }).eq('id', true);
}
console.log(fail ? `\n${fail} falha(s)` : '\nAcesso do Fiore OK');
process.exit(fail ? 1 : 0);
