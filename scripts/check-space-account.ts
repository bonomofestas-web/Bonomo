/**
 * Só no staging: quem participa de dois espaços precisa ser resolvido pelo espaço ABERTO nas funções do servidor.
 * Cria duas contas e um login temporários e apaga no fim. Rodar: npx tsx scripts/check-space-account.ts
 */
import { readFileSync } from 'fs';
import { randomUUID } from 'crypto';
import { createClient } from '@supabase/supabase-js';

for (const line of readFileSync('.env.local', 'utf8').split('\n')) {
  const m = /^([A-Z0-9_]+)=(.*)$/.exec(line.trim());
  if (m) process.env[m[1]] = m[2].replace(/^["']|["']$/g, '');
}
const url = process.env.VITE_SUPABASE_URL || '';
if (!url.includes('zwozhktkapedthteckai')) throw new Error('Só roda no staging.');

async function main() {
  const db = createClient(url, process.env.SUPABASE_SERVICE_ROLE_KEY!, { auth: { persistSession: false } });
  const { default: mcpAdmin } = await import('../api/_handlers/mcp-admin.js');
  const tag = Date.now();
  const { default: removeFile } = await import('../api/r2-delete.js');
  const { isSafeUploadPath } = await import('../api/_handlers/require-user.js');
  const email = `zz-espaco-${tag}@example.com`;
  const password = `Zz!${randomUUID()}`;
  const [a, b, guest] = [randomUUID(), randomUUID(), randomUUID()];
  let authId = '';
  let failures = 0;
  const check = (ok: boolean, what: string) => { console.log(`${ok ? 'ok  ' : 'FALHA'} ${what}`); if (!ok) failures++; };
  const must = (error: { message: string } | null) => { if (error) throw new Error(error.message); };
  try {
    // A = espaço próprio (ficha mais antiga); B = outro espaço, onde a mesma pessoa é gerência
    must((await db.from('collaborators').insert({ id: a, email, name: 'ZZ Espaco A', role: 'master', master_id: a, active: true })).error);
    must((await db.from('collaborators').insert({ id: b, email: `zz-dono-${tag}@example.com`, name: 'ZZ Espaco B', role: 'master', master_id: b, active: true })).error);
    must((await db.from('spaces').upsert([{ id: a, name: 'ZZ Espaco A', kind: 'company' }, { id: b, name: 'ZZ Espaco B', kind: 'company' }])).error);
    must((await db.from('collaborators').insert({ id: guest, email, name: 'ZZ Convidado', role: 'gerencia', master_id: b, active: true })).error);
    must((await db.from('venues').insert([{ name: 'ZZ Negocio A', master_id: a }, { name: 'ZZ Negocio B', master_id: b }])).error);
    const created = await db.auth.admin.createUser({ email, password, email_confirm: true });
    must(created.error);
    authId = created.data.user!.id;

    for (const [space, expected] of [[a, 'ZZ Negocio A'], [b, 'ZZ Negocio B'], [a, 'ZZ Negocio A']] as const) {
      must((await db.auth.admin.updateUserById(authId, { app_metadata: { active_space_id: space } })).error);
      const anon = createClient(url, process.env.VITE_SUPABASE_ANON_KEY!, { auth: { persistSession: false } });
      const signed = await anon.auth.signInWithPassword({ email, password });
      must(signed.error);
      let out = '';
      const res: any = { statusCode: 0, setHeader() {}, end(s: string) { out = s; }, status(c: number) { this.statusCode = c; return this; }, json(o: unknown) { out = JSON.stringify(o); } };
      await mcpAdmin({ method: 'POST', headers: { authorization: `Bearer ${signed.data.session!.access_token}` }, body: { op: 'account_structure' } } as any, res);
      const names = (JSON.parse(out || '{}').venues || []).map((v: any) => v.name).join(', ');
      check(names === expected, `espaço ${expected.slice(-1)} aberto: o servidor responde com "${names || out.slice(0, 120)}"`);
      // apagar arquivo: só a foto de contato da conta aberta (os arquivos citados não existem)
      const del = async (key: string) => {
        res.statusCode = 0;
        await removeFile({ method: 'POST', headers: { authorization: `Bearer ${signed.data.session!.access_token}` }, body: { key } } as any, res);
        return res.statusCode;
      };
      const other = space === a ? b : a;
      check(await del(`avatars/${space}/picture_ZZ-TESTE.jpg`) === 200, 'apaga a foto de contato da própria conta');
      check(await del(`avatars/${other}/picture_ZZ-TESTE.jpg`) === 403, 'não apaga a de outra conta');
      check(await del('contracts/zz-teste.pdf') === 403 && await del(`avatars/${space}/../x.jpg`) !== 200, 'não apaga outros arquivos');
      check(!isSafeUploadPath(`avatars/${other}`, 'picture_X.jpg', space) && isSafeUploadPath('avatars', '5500900000000.jpg', space), 'não grava por cima da foto de outra conta');
      check(!isSafeUploadPath('contracts', 'abc.pdf', space) && isSafeUploadPath('contracts', undefined, space), 'não escolhe o nome de um contrato já enviado');
    }
  } finally {
    if (authId) await db.auth.admin.deleteUser(authId);
    await db.from('venues').delete().in('master_id', [a, b]);
    await db.from('spaces').delete().in('id', [a, b]);
    await db.from('collaborators').delete().eq('id', guest);
    await db.from('collaborators').delete().in('id', [a, b]);
  }
  const left = await db.from('collaborators').select('id').in('id', [a, b, guest]);
  check(!left.data?.length, 'dados temporários apagados');
  console.log(failures ? `${failures} FALHA(S)` : 'Espaço aberto OK');
  process.exit(failures ? 1 : 0);
}
void main().catch(e => { console.error(e.message); process.exit(1); });
