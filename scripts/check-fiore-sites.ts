/**
 * Fiore construindo páginas, só no staging: acesso, construção passo a passo, fundo de reserva, código recusado,
 * isolamento entre contas e unidades, assumir, e publicar só com aprovação. Cria uma página temporária e apaga no fim.
 * Rodar: npx tsx scripts/check-fiore-sites.ts
 */
import { readFileSync } from 'fs';

for (const line of readFileSync('.env.local', 'utf8').split('\n')) {
  const m = /^([A-Z0-9_]+)=(.*)$/.exec(line.trim());
  if (m) process.env[m[1]] = m[2].replace(/^["']|["']$/g, '');
}
if (!process.env.VITE_SUPABASE_URL?.includes('zwozhktkapedthteckai')) throw new Error('Só roda no staging.');

const MASTER = 'a0000000-0000-0000-0000-000000000001';
const PHONE = '5500900000003';

async function main() {
  const { db } = await import('../api/_handlers/mcp-scope.js');
  const s = await import('../api/_handlers/fiore-sites.js');
  const b = await import('../api/_handlers/fiore-builder.js');
  const { applyStep } = await import('../src/components/sites/steps.js');
  const { PHOTO_PENDING } = await import('../src/components/sites/model.js');
  let failures = 0;
  const check = (ok: boolean, what: string) => { console.log(`${ok ? 'ok  ' : 'FALHA'} ${what}`); if (!ok) failures++; };
  const refused = async (fn: () => Promise<unknown>, what: string, expected: RegExp) => {
    try { await fn(); check(false, what); } catch (e) { check(expected.test((e as Error).message), `${what} (${(e as Error).message.slice(0, 100)})`); }
  };

  const { data: account } = await db().from('saas_accounts').select('features').eq('master_id', MASTER).maybeSingle();
  const { data: contact, error } = await db().from('fiore_contacts').insert({ master_id: MASTER, name: 'Teste Páginas', phone: PHONE, active: true, level: 'construtor', collaborator_id: MASTER, verified_until: new Date(Date.now() + 86400000).toISOString() }).select('id').single();
  if (error) throw new Error(error.message);
  const ctx = { phone: PHONE, masterId: MASTER, contactId: contact.id as string, venueIds: null as string[] | null };
  const sent: string[] = [];
  const deps = { send: async (_p: string, t: string) => { sent.push(t); }, menu: async (_p: string, t: string, c: string[]) => { sent.push(`${t} ${c.join(' ')}`); } };
  const { data: venue } = await db().from('venues').select('id, name').eq('master_id', MASTER).limit(1).single();
  let pageId = '';
  let tempSite = false;
  const row = async () => (await db().from('landing_pages').select('*').eq('id', pageId).single()).data!;

  try {
    const features = (account as any)?.features || {};
    const on = { ...features, modules: { ...(features.modules || {}), fiore_construtor: true, sites: true, assistente: true } };
    if (account) await db().from('saas_accounts').update({ features: on }).eq('master_id', MASTER);
    else await db().from('saas_accounts').insert({ master_id: MASTER, features: on });

    await db().from('fiore_contacts').update({ level: 'analista' }).eq('id', contact.id);
    await refused(() => s.siteCatalog(ctx), 'nível analista não constrói', /Construtor/);
    await db().from('fiore_contacts').update({ level: 'construtor' }).eq('id', contact.id);
    const catalog = await s.siteCatalog(ctx);
    check(catalog.venues.length > 0 && catalog.models.length > 0 && !(catalog.elements as string[]).includes('code'), 'catálogo sem o elemento de código');

    pageId = (await s.createPage(ctx, { venue: venue!.name, name: 'ZZ Teste Fiore', model: catalog.models[0].id })).page_id;
    const empty = (await row()).draft;
    check((await row()).builder === 'fiore', 'página criada com o Fiore');
    const added = await s.editPage(ctx, { page_id: pageId, operations: [{ op: 'add_section', section: 'Capa', model: catalog.models[0].id }, { op: 'add_section', section: 'Galeria' }, { op: 'add_section', section: 'Formulário' }] });
    let page = await row();
    const json = JSON.stringify(page.draft);
    check(page.draft.nodes.length === 3 && !json.includes('/sites/') && added.missing_photos.length >= 2, 'três seções, fotos de exemplo trocadas pelo fundo de reserva');
    const { data: steps } = await db().from('landing_build_steps').select('step').eq('page_id', pageId).order('id');
    const replay = (steps || []).reduce((c: any, r: any) => applyStep(c, r.step), empty);
    check(JSON.stringify(replay.nodes) === JSON.stringify(page.draft.nodes), 'os passos gravados reproduzem o rascunho');

    const top = page.draft.nodes[0];
    const block = top.children[0];
    await s.editPage(ctx, { page_id: pageId, operations: [{ op: 'add_element', type: 'text', parent: block.id, text: 'Texto do teste' }, { op: 'set_background', id: top.id, photo: 'pending', photo_wanted: 'Salão montado' }, { op: 'move', id: page.draft.nodes[2].id, before: page.draft.nodes[1].id }, { op: 'remove', id: page.draft.nodes[1].id }] });
    page = await row();
    check(page.draft.nodes.length === 2 && JSON.stringify(page.draft).includes('Texto do teste') && page.draft.nodes[0].style.bgImage === PHOTO_PENDING, 'texto, fundo, mover e remover');
    const { data: all } = await db().from('landing_build_steps').select('step').eq('page_id', pageId).order('id');
    check(JSON.stringify((all || []).reduce((c: any, r: any) => applyStep(c, r.step), empty).nodes) === JSON.stringify(page.draft.nodes), 'passos seguem iguais ao rascunho');

    await refused(() => s.editPage(ctx, { page_id: pageId, operations: [{ op: 'add_element', type: 'code', parent: block.id }] }), 'código HTML recusado', /não permitido/);
    await refused(() => s.editPage(ctx, { page_id: pageId, operations: [{ op: 'update', id: block.id, props: { code: '<script>' } }] }), 'propriedade de código recusada', /não permitida/);
    await refused(() => s.editPage(ctx, { page_id: pageId, operations: [{ op: 'set_background', id: top.id, photo: 'https://outro.site/x.jpg' }] }), 'imagem de fora recusada', /Imagem não aceita/);
    await refused(() => s.editPage(ctx, { page_id: pageId, operations: [{ op: 'add_element', type: 'button', parent: block.id, props: { href: 'javascript:alert(1)' } }] }), 'link que executa código recusado', /Link inválido/);
    await refused(() => s.getPage({ ...ctx, masterId: 'd0000000-0000-0000-0000-000000000001' }, { page_id: pageId }), 'outra conta não abre a página', /./);
    await refused(() => s.getPage({ ...ctx, venueIds: ['00000000-0000-0000-0000-000000000000'] }, { page_id: pageId }), 'pessoa de outra unidade não abre', /não encontrada/);

    await db().from('landing_pages').update({ builder: 'person' }).eq('id', pageId);
    const before = JSON.stringify((await row()).draft);
    await refused(() => s.editPage(ctx, { page_id: pageId, operations: [{ op: 'set_page', title: 'Não pode' }] }), 'depois de assumir o Fiore não altera', /assumiu/);
    check(JSON.stringify((await row()).draft) === before, 'rascunho intacto');
    await db().from('landing_pages').update({ builder: 'fiore' }).eq('id', pageId);

    await s.finishPage(ctx, { page_id: pageId });
    check((await row()).builder === null, 'concluir libera a página');
    let { data: site } = await db().from('landing_sites').select('slug').eq('venue_id', venue!.id).eq('master_id', MASTER).maybeSingle();
    if (!site) {
      await refused(() => b.requestPublish(ctx, { page_id: pageId }, deps), 'sem endereço não publica', /endereço/);
      const { error: e } = await db().from('landing_sites').insert({ master_id: MASTER, venue_id: venue!.id, slug: 'zz-teste-fiore' });
      if (!e) { tempSite = true; site = { slug: 'zz-teste-fiore' }; } else console.log('sem endereço de teste:', e.message);
    }
    if (site?.slug) {
      await b.requestPublish(ctx, { page_id: pageId }, deps);
      check(!(await row()).published, 'pedir publicação não publica');
      const code = /APROVAR (\d{4})/.exec(sent[sent.length - 1])![1];
      await b.handleApprovalReply('5500900000002', `APROVAR ${code}`, deps);
      check(!(await row()).published, 'outro telefone não publica');
      await b.handleApprovalReply(PHONE, `APROVAR ${code}`, deps);
      check(!!(await row()).published, `aprovação publica: ${sent[sent.length - 1].slice(0, 60)}`);
    }
  } finally {
    if (tempSite) await db().from('landing_sites').delete().eq('master_id', MASTER).eq('slug', 'zz-teste-fiore');
    if (pageId) await db().from('landing_pages').delete().eq('id', pageId).eq('master_id', MASTER);
    await db().from('fiore_contacts').delete().eq('id', contact.id);
    if (account) await db().from('saas_accounts').update({ features: account.features }).eq('master_id', MASTER);
    else await db().from('saas_accounts').delete().eq('master_id', MASTER);
  }
  console.log(failures ? `${failures} falha(s)` : 'Fiore páginas OK');
  process.exit(failures ? 1 : 0);
}
main().catch(e => { console.error(e); process.exit(1); });
