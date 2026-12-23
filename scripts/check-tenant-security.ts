/**
 * Ataques que o F5 precisa recusar. Roda SÓ contra o staging, com duas contas fictícias criadas e apagadas aqui.
 *   npx tsx scripts/check-tenant-security.ts
 * Cria usuários direto pela API administrativa (nenhum e-mail é enviado). Falha (exit 1) se algum ataque passar
 * ou se uma ação legítima de gestão deixar de funcionar.
 */
import fs from 'node:fs';
import { randomUUID } from 'node:crypto';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';

const PROD_REF = 'isclgcnxzkzdztrwfxng';
for (const line of fs.readFileSync('.env.local', 'utf8').split('\n')) {
  const m = line.match(/^([A-Z0-9_]+)=(.*)$/);
  if (m && !process.env[m[1]]) process.env[m[1]] = m[2].trim().replace(/^["']|["']$/g, '');
}
const SB_URL = process.env.VITE_SUPABASE_URL || '';
const ANON = process.env.VITE_SUPABASE_ANON_KEY || '';
if (!SB_URL || SB_URL.includes(PROD_REF)) {
  console.error('Abortado: este teste só roda no staging.');
  process.exit(1);
}
const db = createClient(SB_URL, process.env.SUPABASE_SERVICE_ROLE_KEY || '', { auth: { persistSession: false } });

const RUN = randomUUID().slice(0, 8);
const PASS = `Teste!${randomUUID()}`;
const mail = (who: string) => `sec-${RUN}-${who}@teste.f5system.local`;
const authIds: string[] = [];
const venueIds: string[] = [];
let failures = 0;

function check(name: string, ok: boolean, detail?: unknown) {
  if (!ok) failures++;
  console.log(`${ok ? 'OK   ' : 'FALHA'} ${name}${ok || detail === undefined ? '' : ` -> ${JSON.stringify(detail)}`}`);
}

async function authUser(who: string, meta: Record<string, unknown> = {}) {
  const { data, error } = await db.auth.admin.createUser({ email: mail(who), password: PASS, email_confirm: true, user_metadata: meta });
  if (error || !data.user) throw new Error(`createUser ${who}: ${error?.message}`);
  authIds.push(data.user.id);
  return data.user.id;
}

async function session(who: string): Promise<{ client: SupabaseClient; token: string }> {
  const client = createClient(SB_URL, ANON, { auth: { persistSession: false } });
  // Entra por link administrativo: não depende do captcha nem envia e-mail
  const { data: link } = await db.auth.admin.generateLink({ type: 'magiclink', email: mail(who) });
  const { data, error } = await client.auth.verifyOtp({ token_hash: link!.properties!.hashed_token, type: 'email' });
  if (error || !data.session) throw new Error(`login ${who}: ${error?.message}`);
  return { client, token: data.session.access_token };
}

async function row(id: string) {
  const { data } = await db.from('collaborators').select('*').eq('id', id).maybeSingle();
  return data as any;
}

async function secret(id: string) {
  const { data } = await db.from('collaborator_secrets').select('password_hash').eq('collaborator_id', id).maybeSingle();
  return (data as any)?.password_hash || null;
}

async function call(file: string, req: Record<string, unknown>) {
  const { default: handler } = await import(`../api/${file}.ts`);
  let status = 200;
  let body: any = null;
  const res: any = {
    setHeader() {}, getHeader() {},
    status(c: number) { status = c; return res; },
    json(b: unknown) { body = b; return res; },
    send(b: unknown) { body = b; return res; },
    end() { return res; },
  };
  await handler({ method: 'POST', headers: {}, query: {}, body: {}, ...req }, res);
  return { status, body };
}

/** Cria a conta fictícia: master + unidade (+ SDR na conta A). */
async function tenant(tag: 'a' | 'b') {
  const masterId = await authUser(`${tag}-master`);
  await db.from('collaborators').upsert({ id: masterId, email: mail(`${tag}-master`), name: `[TESTE SEG] Master ${tag}`, role: 'master', master_id: masterId, active: true }, { onConflict: 'id' });
  const venueId = randomUUID();
  const { error } = await db.from('venues').insert({ id: venueId, name: `[TESTE SEG] Unidade ${tag} ${RUN}`, master_id: masterId });
  if (error) throw new Error(`venue ${tag}: ${error.message}`);
  venueIds.push(venueId);
  return { masterId, venueId };
}

async function member(who: string, t: { masterId: string; venueId: string }) {
  const id = await authUser(who);
  await db.from('collaborators').upsert({ id, email: mail(who), name: `[TESTE SEG] ${who}`, role: 'sdr', master_id: t.masterId, venue_id: t.venueId, venue_ids: [t.venueId], permissions: ['dept:comercial'], active: true }, { onConflict: 'id' });
  return id;
}

async function seesTenant(client: SupabaseClient, masterId: string) {
  const { data } = await client.from('collaborators').select('id').eq('master_id', masterId).limit(1);
  return (data?.length || 0) > 0;
}

async function run() {
  const A = await tenant('a');
  const B = await tenant('b');
  const sdr = await member('a-sdr', A);
  const sdr2 = await member('a-colega', A);
  const bUser = await member('b-sdr', B);

  console.log('\nCadastro');
  await authUser('intruso', { master_id: B.masterId, role: 'gerencia', venue_id: B.venueId, venue_ids: [B.venueId] });
  const intruder = await session('intruso');
  check('estranho não entra na conta de outro Master pelo cadastro', !(await seesTenant(intruder.client, B.masterId)));

  console.log('\nEscalada de privilégio (usuário comum)');
  const u = await session('a-sdr');
  await u.client.from('collaborators').update({ is_dev: true }).eq('id', sdr);
  check('não vira dev', (await row(sdr)).is_dev !== true);
  check('não enxerga a outra conta', !(await seesTenant(u.client, B.masterId)));
  await db.from('collaborators').update({ is_dev: false }).eq('id', sdr);
  await u.client.from('collaborators').update({ role: 'master' }).eq('id', sdr);
  check('não muda o próprio cargo', (await row(sdr)).role === 'sdr');
  await u.client.from('collaborators').update({ permissions: ['dept:gerencia', 'jobrole:diretoria:diretor'] }).eq('id', sdr);
  check('não se dá permissões', !JSON.stringify((await row(sdr)).permissions).includes('diretoria'));
  await db.from('collaborators').update({ role: 'sdr', permissions: ['dept:comercial'] }).eq('id', sdr);
  await db.from('collaborators').update({ password: PASS }).eq('id', sdr2);
  const before = await secret(sdr2);
  await u.client.from('collaborators').update({ password: `Invasao!${RUN}` }).eq('id', sdr2);
  check('não troca a senha de um colega', (await secret(sdr2)) === before);
  await u.client.from('collaborators').delete().eq('id', sdr2);
  check('não apaga um colega', Boolean(await row(sdr2)));

  console.log('\nRota de convite');
  const inv = await call('invite-collaborator', { headers: { authorization: `Bearer ${u.token}` }, body: { email: mail('a-colega'), name: 'x', role: 'gerencia', masterId: A.masterId } });
  check('usuário comum não convida nem promove', inv.status === 403, inv.status);
  await db.from('collaborators').update({ role: 'sdr' }).eq('id', sdr2);
  const master = await session('a-master');
  const steal = await call('invite-collaborator', { headers: { authorization: `Bearer ${master.token}` }, body: { email: mail('b-sdr'), name: 'x', role: 'sdr', masterId: A.masterId } });
  // Espaços de trabalho: e-mail de outro espaço NÃO entra direto (vira convite que a própria pessoa aceita)
  const { data: pulled } = await db.from('collaborators').select('id').ilike('email', mail('b-sdr')).eq('master_id', A.masterId);
  check('gestor não puxa usuário de outra conta', steal.status !== 500 && (await row(bUser)).master_id === B.masterId && (pulled || []).length === 0, steal.status);
  await db.from('collaborators').update({ master_id: B.masterId, venue_id: B.venueId, venue_ids: [B.venueId] }).eq('id', bUser);

  console.log('\nArquivos sem login');
  const pre = await call('presign', { body: { contentType: 'text/plain', fileName: 'x.txt', folder: 'teste-seg' } });
  check('não gera link de envio sem login', pre.status === 401, pre.status);
  const up = await call('upload', { body: {} });
  check('não aceita envio sem login', up.status === 401, up.status);
  const proxy = await call('proxy-image', { method: 'GET', query: { url: 'https://example.com/' } });
  check('proxy de imagem não busca endereço de fora', proxy.status === 403, proxy.status);

  console.log('\nAções legítimas que precisam continuar funcionando');
  const okUp = await call('presign', { headers: { authorization: `Bearer ${u.token}` }, body: { contentType: 'text/plain', fileName: 'x.txt', folder: 'teste-seg' } });
  check('usuário logado recebe link de envio', okUp.status === 200, okUp.body);
  const other = await call('presign', { headers: { authorization: `Bearer ${u.token}` }, body: { contentType: 'text/plain', folder: `team-chat/${B.masterId}/x` } });
  check('não grava na pasta de outra conta', other.status === 400, other.status);
  await u.client.from('collaborators').update({ name: '[TESTE SEG] Novo nome', phone: '5511900000000' }).eq('id', sdr);
  check('usuário edita o próprio perfil', (await row(sdr)).name === '[TESTE SEG] Novo nome');
  await u.client.from('collaborators').update({ permissions: ['dept:comercial', 'ui:sidebar_collapsed'] }).eq('id', sdr);
  check('usuário salva preferência de menu', JSON.stringify((await row(sdr)).permissions).includes('ui:sidebar_collapsed'));
  const own = await secret(sdr);
  await u.client.from('collaborators').update({ password: `Nova!${RUN}senha` }).eq('id', sdr);
  check('usuário troca a própria senha', (await secret(sdr)) !== own);
  await master.client.from('collaborators').update({ role: 'gerencia', permissions: ['dept:gerencia'] }).eq('id', sdr2);
  check('master muda cargo da equipe', (await row(sdr2)).role === 'gerencia');
  const newId = randomUUID();
  const ins = await master.client.from('collaborators').insert({ id: newId, email: mail('novo'), name: '[TESTE SEG] Novo', role: 'sdr', master_id: A.masterId, active: true });
  check('master cadastra colaborador', !ins.error && Boolean(await row(newId)), ins.error?.message);
}

async function cleanup() {
  const { data } = await db.from('collaborators').select('id').like('email', `sec-${RUN}-%`);
  const ids = (data || []).map((r: any) => r.id);
  if (venueIds.length) await db.from('venues').delete().in('id', venueIds);
  // Um a um: a exclusão em lote falha quando um gatilho recusa uma das linhas
  // A primeira exclusão de um Master pode estourar o tempo do banco; na segunda passada ela conclui
  for (let attempt = 0; attempt < 3; attempt++) {
    for (const id of ids) await db.from('collaborators').delete().eq('id', id);
  }
  for (const id of authIds) await db.auth.admin.deleteUser(id);
  const { count } = await db.from('collaborators').select('id', { count: 'exact', head: true }).like('email', `sec-${RUN}-%`);
  if (count) console.log(`AVISO: sobraram ${count} fichas de teste (sec-${RUN}-*) no staging.`);
}

run()
  .catch(err => { failures++; console.error('Erro no teste:', err.message); })
  .finally(async () => {
    await cleanup();
    console.log(`\n${failures ? `${failures} falha(s)` : 'Tudo certo'}`);
    process.exit(failures ? 1 : 0);
  });
