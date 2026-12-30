/**
 * Só no staging: faz o "Fiore" montar uma página de demonstração, passo a passo, para ver o cursor trabalhando
 * em Site e páginas no sistema local. Não usa o agente nem manda WhatsApp. A página fica em rascunho; apague pela tela.
 * Rodar: npx tsx scripts/simulate-fiore-page.ts  (e abrir a página "Demonstração do Fiore")
 */
import { readFileSync } from 'fs';

for (const line of readFileSync('.env.local', 'utf8').split('\n')) {
  const m = /^([A-Z0-9_]+)=(.*)$/.exec(line.trim());
  if (m) process.env[m[1]] = m[2].replace(/^["']|["']$/g, '');
}
if (!process.env.VITE_SUPABASE_URL?.includes('zwozhktkapedthteckai')) throw new Error('Só roda no staging.');

const MASTER = 'a0000000-0000-0000-0000-000000000001';
const PHONE = '5500900000004';
const wait = (s: number) => new Promise(done => setTimeout(done, s * 1000));

async function main() {
  const { db } = await import('../api/_handlers/mcp-scope.js');
  const s = await import('../api/_handlers/fiore-sites.js');
  const { data: account } = await db().from('saas_accounts').select('features').eq('master_id', MASTER).maybeSingle();
  const features = (account as any)?.features || {};
  const on = { ...features, modules: { ...(features.modules || {}), fiore_construtor: true, sites: true, assistente: true } };
  if (account) await db().from('saas_accounts').update({ features: on }).eq('master_id', MASTER);
  else await db().from('saas_accounts').insert({ master_id: MASTER, features: on });
  const { data: contact, error } = await db().from('fiore_contacts').insert({ master_id: MASTER, name: 'Demonstração', phone: PHONE, active: true, level: 'construtor', collaborator_id: MASTER, verified_until: new Date(Date.now() + 3600000).toISOString() }).select('id').single();
  if (error) throw new Error(error.message);
  const ctx = { phone: PHONE, masterId: MASTER, contactId: contact.id as string, venueIds: null };
  try {
    const catalog = await s.siteCatalog(ctx);
    const venue = catalog.venues[0];
    const { page_id } = await s.createPage(ctx, { venue: venue.id, name: 'Demonstração do Fiore', model: catalog.models[0].id });
    console.log(`Abra agora: Site e páginas, negócio ${venue.name}, "Demonstração do Fiore". O Fiore começa em 25 segundos.`);
    await wait(25);
    const model = catalog.models[0].id;
    for (const section of ['Topo', 'Capa', 'Diferenciais', 'Galeria', 'Sobre', 'Contato', 'Rodapé']) {
      try { await s.editPage(ctx, { page_id, operations: [{ op: 'add_section', section, model }] }); console.log('seção', section); }
      catch (e) { console.log('pulou', section, (e as Error).message); }
      await wait(6);
    }
    const page = await s.getPage(ctx, { page_id });
    const capa = page.outline.find((n: any) => n.name === 'Capa');
    const titulo = capa?.children?.flatMap((b: any) => b.children || []).find((e: any) => e.type === 'heading');
    if (capa && titulo) {
      await s.editPage(ctx, { page_id, operations: [{ op: 'update', id: titulo.id, text: `Sua festa começa no ${venue.name}` }, { op: 'set_background', id: capa.id, photo: 'pending', photo_wanted: 'Salão montado, foto deitada' }] });
    }
    await wait(20);
    await s.finishPage(ctx, { page_id });
    console.log('Pronto: a página ficou em rascunho.');
  } finally {
    await db().from('fiore_contacts').delete().eq('id', contact.id);
  }
  process.exit(0);
}
main().catch(e => { console.error(e); process.exit(1); });
