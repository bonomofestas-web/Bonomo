// Cria (ou recria a senha de) a conta da Central de Gestão: gestao@sistemaf5.com.br
//
// Uso:
//   node scripts/create-platform-admin.mjs          → staging (.env.local)
//   node scripts/create-platform-admin.mjs --prod   → PRODUÇÃO (.env) — só com autorização explícita
//
// O que faz:
//   1. Gera uma senha forte (32 caracteres aleatórios) e cria/atualiza o login no Supabase Auth (e-mail confirmado).
//      A senha fica só no Supabase Auth (hash). NÃO é gravada em collaborators.
//   2. Cria o colaborador como Master da PRÓPRIA conta (espaço de testes isolado), sem is_dev
//      (is_dev ignora o isolamento entre contas; a gestão não precisa disso).
//   3. Cria a unidade "F5 Gestão (Testes)" e registra a conta em platform_admins.
//   4. Imprime a senha UMA ÚNICA VEZ. Guarde num gerenciador de senhas.
import fs from 'node:fs';
import crypto from 'node:crypto';
import { createClient } from '@supabase/supabase-js';

const EMAIL = 'gestao@sistemaf5.com.br';
const NAME = 'Gestão F5 System';
const VENUE_NAME = 'F5 Gestão (Testes)';
const PROD = process.argv.includes('--prod');

const env = Object.fromEntries(
  fs.readFileSync(PROD ? '.env' : '.env.local', 'utf8').split('\n')
    .map(l => l.match(/^\s*([A-Z_]+)\s*=\s*(.*)\s*$/)).filter(Boolean)
    .map(m => [m[1], m[2].trim().replace(/^['"]|['"]$/g, '')]),
);
const url = env.VITE_SUPABASE_URL;
const key = env.SUPABASE_SERVICE_ROLE_KEY;
if (!url || !key) throw new Error('Faltam VITE_SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY');
const isProdUrl = url.includes('isclgcnxzkzdztrwfxng');
if (PROD !== isProdUrl) throw new Error(`Ambiente inesperado: --prod=${PROD} mas URL=${url}`);

function strongPassword(len = 32) {
  const sets = ['ABCDEFGHJKLMNPQRSTUVWXYZ', 'abcdefghijkmnopqrstuvwxyz', '23456789', '!@#$%^&*()-_=+[]{}?'];
  const all = sets.join('');
  const pick = s => s[crypto.randomInt(s.length)];
  const chars = sets.map(pick); // pelo menos 1 de cada grupo
  while (chars.length < len) chars.push(pick(all));
  for (let i = chars.length - 1; i > 0; i--) { const j = crypto.randomInt(i + 1); [chars[i], chars[j]] = [chars[j], chars[i]]; }
  return chars.join('');
}

const db = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
const password = strongPassword();

// 1. login (Supabase Auth)
let userId;
for (let page = 1; page <= 20 && !userId; page++) {
  const { data, error } = await db.auth.admin.listUsers({ page, perPage: 200 });
  if (error) throw error;
  userId = data.users.find(u => (u.email || '').toLowerCase() === EMAIL)?.id;
  if (data.users.length < 200) break;
}
if (userId) {
  const { error } = await db.auth.admin.updateUserById(userId, { password, email_confirm: true });
  if (error) throw error;
} else {
  const { data, error } = await db.auth.admin.createUser({ email: EMAIL, password, email_confirm: true, user_metadata: { name: NAME, role: 'master' } });
  if (error) throw error;
  userId = data.user.id;
}

// 2. colaborador Master da própria conta (sem senha gravada aqui)
const { data: existing } = await db.from('collaborators').select('id').ilike('email', EMAIL).maybeSingle();
const collabId = existing?.id || userId;
const { error: cErr } = await db.from('collaborators').upsert({
  id: collabId, email: EMAIL, name: NAME, role: 'master', master_id: null,
  active: true, is_first_access: false, is_dev: false, sectors: [], permissions: [],
  last_login_at: null,
}, { onConflict: 'id' });
if (cErr) throw cErr;

// 3. unidade de testes
let { data: venue } = await db.from('venues').select('id').eq('master_id', collabId).eq('name', VENUE_NAME).maybeSingle();
if (!venue) {
  const { data, error } = await db.from('venues').insert({ name: VENUE_NAME, master_id: collabId }).select('id').single();
  if (error) throw error;
  venue = data;
}
await db.from('collaborators').update({ venue_id: venue.id, venue_ids: [venue.id] }).eq('id', collabId);

// 4. admin da plataforma
const { error: pErr } = await db.from('platform_admins').upsert({ collaborator_id: collabId }, { onConflict: 'collaborator_id' });
if (pErr) throw pErr;

console.log('');
console.log(`Conta da Central de Gestão pronta (${PROD ? 'PRODUÇÃO' : 'staging'})`);
console.log(`  E-mail: ${EMAIL}`);
console.log(`  Senha:  ${password}`);
console.log('');
console.log('Guarde a senha agora: ela não é gravada em nenhum outro lugar. Rodar de novo gera uma senha nova.');
