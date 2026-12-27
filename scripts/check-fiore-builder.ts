/**
 * Fiore Construtor, só no staging: proposta, aprovação por código, telefone errado, expiração, nível,
 * operação proibida, desfazer, isolamento entre contas. Cria um funil temporário e apaga no fim.
 * Rodar: npx tsx scripts/check-fiore-builder.ts
 */
import { readFileSync } from 'fs';

for (const line of readFileSync('.env.local', 'utf8').split('\n')) {
  const m = /^([A-Z0-9_]+)=(.*)$/.exec(line.trim());
  if (m) process.env[m[1]] = m[2].replace(/^["']|["']$/g, '');
}
if (!process.env.VITE_SUPABASE_URL?.includes('zwozhktkapedthteckai')) throw new Error('Só roda no staging.');

const MASTER = 'a0000000-0000-0000-0000-000000000001';
const PHONE = '5500900000001';

async function main() {
  const { db } = await import('../api/_handlers/mcp-scope.js');
  const b = await import('../api/_handlers/fiore-builder.js');
  const { BUILTIN_BLOCKS, KPI_METRICS } = await import('../src/utils/dashboardViews.js');
  let failures = 0;
  const check = (ok: boolean, what: string) => { console.log(`${ok ? 'ok  ' : 'FALHA'} ${what}`); if (!ok) failures++; };
  const refused = async (fn: () => Promise<unknown>, what: string, expected: RegExp) => {
    try { await fn(); check(false, what); } catch (e) { check(expected.test((e as Error).message), `${what} (${(e as Error).message.slice(0, 90)})`); }
  };

  check(BUILTIN_BLOCKS.map(x => x.id).join() === Object.keys(b.DASH_BLOCKS).join(), 'blocos do dashboard iguais aos da tela');
  check(KPI_METRICS.map(x => x.id).sort().join() === Object.keys(b.DASH_NUMBERS).sort().join(), 'números do dashboard iguais aos da tela');

  const { data: account } = await db().from('saas_accounts').select('features').eq('master_id', MASTER).maybeSingle();
  const sent: string[] = [];
  const deps = { send: async (_p: string, t: string) => { sent.push(t); }, menu: async (_p: string, t: string, c: string[]) => { sent.push(`${t} ${c.join(' ')}`); } };
  const { data: contact, error } = await db().from('fiore_contacts').insert({ master_id: MASTER, name: 'Teste Construtor', phone: PHONE, active: true, level: 'analista', verified_until: new Date(Date.now() + 86400000).toISOString() }).select('id').single();
  if (error) throw new Error(error.message);
  const ctx = { phone: PHONE, masterId: MASTER, contactId: contact.id as string, venueIds: null };
  const { data: venue } = await db().from('venues').select('id, name').eq('master_id', MASTER).limit(1).single();
  const funnel = () => db().from('commercial_funnels').select('*').eq('master_id', MASTER).eq('name', 'ZZ Teste Construtor').maybeSingle().then(r => r.data);
  const code = () => /(?:APROVAR|EXCLUIR) (\d{4})/.exec(sent[sent.length - 1])![1];
  const create = { operations: [{ op: 'create_funnel', name: 'ZZ Teste Construtor', unit: venue!.name, kind: 'comercial', fields: [{ label: 'Sabor', type: 'select', options: ['Ninho', 'Brigadeiro'] }], stages: [{ name: 'Em conversa', responsibility: 'sdr' }, { name: 'Pedido', required_fields: ['Sabor'], automations: [{ type: 'notify_closer' }] }] }] };

  try {
    await refused(() => b.proposeChanges(ctx, create, deps), 'nível analista não propõe', /Construtor/);
    await db().from('fiore_contacts').update({ level: 'construtor' }).eq('id', contact.id);
    // liga o módulo do construtor só durante o teste
    const features = (account as any)?.features || {};
    const on = { ...features, modules: { ...(features.modules || {}), fiore_construtor: true } };
    const put = account ? await db().from('saas_accounts').update({ features: on }).eq('master_id', MASTER) : await db().from('saas_accounts').insert({ master_id: MASTER, features: on });
    const { data: now } = await db().rpc('f5_entitlements', { p_master: MASTER });
    if ((now as any)?.modules?.fiore_construtor !== true) throw new Error(`Não liguei o módulo no teste: ${put.error?.message}`);

    await refused(() => b.proposeChanges(ctx, { operations: [{ op: 'add_collaborator', name: 'x' }] }, deps), 'operação proibida', /não existe/);
    await refused(() => b.proposeChanges(ctx, { operations: [{ op: 'create_funnel', name: 'ZZ Teste Construtor' }] }, deps), 'proposta incompleta', /kind/);
    await b.proposeChanges(ctx, create, deps);
    console.log('\n' + sent.join('\n---\n') + '\n');
    check(!(await funnel()), 'proposta não cria nada');
    const c1 = code();
    check(!(await b.handleApprovalReply('5500900000002', `APROVAR ${c1}`, deps)) && !(await funnel()), 'outro telefone não aprova');
    await db().from('fiore_proposals').update({ expires_at: new Date(Date.now() - 1000).toISOString() }).eq('contact_id', contact.id);
    await b.handleApprovalReply(PHONE, `APROVAR ${c1}`, deps);
    check(!(await funnel()) && /expirou/.test(sent[sent.length - 1]), 'proposta expirada não aplica');

    await b.proposeChanges(ctx, create, deps);
    await b.handleApprovalReply(PHONE, `aprovar ${code()}`, deps);
    const f = await funnel();
    check(!!f && f.stages.length === 5 && f.venue_id === venue!.id && f.stages[2].requiredFieldKeys[0].startsWith('cf_'), `aprovação cria o funil: ${sent[sent.length - 1].slice(0, 60)}`);

    await b.proposeChanges(ctx, { operations: [
      { op: 'update_funnel', funnel: 'ZZ Teste Construtor', color: '#10B981', loss_reasons: ['Preço'] },
      { op: 'set_sheet_layout', funnel: 'ZZ Teste Construtor', required: ['Sabor'], hide: ['Entrada'], sections: [{ title: 'Pedido', fields: ['Sabor', 'Valor Venda'] }] },
      { op: 'set_agent', funnel: 'ZZ Teste Construtor', auto_activate: false, rules: { standby_minutes: 30, takeover_stages: ['Em conversa'] } },
    ] }, deps);
    console.log('\n' + sent[sent.length - 2] + '\n');
    await b.handleApprovalReply(PHONE, `APROVAR ${code()}`, deps);
    const g = await funnel();
    check(g?.badge_color === '#10B981' && g?.agent_auto_activate === false && g?.agent_rules?.standby_minutes === 30 && !!g?.duplicate_rule_config?._sheetLayout, 'alterações aplicadas');

    await b.proposeChanges(ctx, { operations: [{ op: 'set_fields', funnel: 'ZZ Teste Construtor', remove: ['Sabor'] }] }, deps);
    const c3 = /EXCLUIR (\d{4})/.exec(sent[sent.length - 1])![1];
    await b.handleApprovalReply(PHONE, `APROVAR ${c3}`, deps);
    check((await funnel())?.custom_fields.length === 1, 'remoção não aceita APROVAR');
    await b.handleApprovalReply(PHONE, `EXCLUIR ${c3}`, deps);
    check((await funnel())?.custom_fields.length === 0, 'remoção com EXCLUIR');

    await b.requestUndo(ctx, {}, deps);
    await b.handleApprovalReply(PHONE, `APROVAR ${code()}`, deps);
    check((await funnel())?.custom_fields.length === 1, 'desfazer devolve o campo');

    check((await b.listHistory('d0000000-0000-0000-0000-000000000001')).every((c: any) => !String(c.description).includes('ZZ Teste')), 'outra conta não vê o histórico');
    await refused(() => b.buildPlan({ ...ctx, venueIds: ['00000000-0000-0000-0000-000000000000'] }, [{ op: 'update_funnel', funnel: 'ZZ Teste Construtor', color: '#000000' }]), 'pessoa de outra unidade não altera', /não encontrado/);

    await b.proposeChanges(ctx, { operations: [{ op: 'archive_funnel', funnel: 'ZZ Teste Construtor' }] }, deps);
    await b.handleApprovalReply(PHONE, `EXCLUIR ${/EXCLUIR (\d{4})/.exec(sent[sent.length - 1])![1]}`, deps);
    check(!(await funnel()), 'arquivar pelo Fiore');
    const first = (await b.listHistory(MASTER))[0] as any;
    await b.undoChange(MASTER, first.id, 'teste');
    check(!!(await funnel()), 'desfazer o arquivamento traz o funil');

    await b.proposeChanges(ctx, { operations: [{ op: 'update_funnel', funnel: 'ZZ Teste Construtor', description: 'nova' }] }, deps);
    await db().from('commercial_funnels').update({ description: 'mudaram na tela' }).eq('master_id', MASTER).eq('name', 'ZZ Teste Construtor');
    await b.handleApprovalReply(PHONE, `APROVAR ${code()}`, deps);
    check((await funnel())?.description === 'mudaram na tela', 'não sobrescreve o que mudou depois da proposta');
  } finally {
    await db().from('commercial_funnels').delete().eq('master_id', MASTER).eq('name', 'ZZ Teste Construtor');
    await db().from('f5_trash').delete().eq('master_id', MASTER).eq('title', 'ZZ Teste Construtor');
    await db().from('fiore_changes').delete().eq('master_id', MASTER).eq('contact_id', contact.id);
    await db().from('fiore_contacts').delete().eq('id', contact.id);
    if (account) await db().from('saas_accounts').update({ features: account.features }).eq('master_id', MASTER);
    else await db().from('saas_accounts').delete().eq('master_id', MASTER);
  }
  console.log(failures ? `${failures} falha(s)` : 'Fiore Construtor OK');
  process.exit(failures ? 1 : 0);
}
main().catch(e => { console.error(e); process.exit(1); });
