/**
 * Checagem da operação dos bots (posse bot x humano, rodízio, fila, passagem para humano). Roda SÓ contra o staging.
 *   npx tsx scripts/check-agent-operation.ts
 * Pré-requisito: dados de scripts/check-agent-isolation.ts. Cria leads temporários no funil "Teste IA A" e os apaga no fim.
 * Nunca envia WhatsApp real (o funil de teste não tem número).
 */
import fs from 'node:fs';
import http from 'node:http';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { createClient } from '@supabase/supabase-js';

const PROD_REF = 'isclgcnxzkzdztrwfxng';
for (const line of fs.readFileSync('.env.local', 'utf8').split('\n')) {
  const m = line.match(/^([A-Z0-9_]+)=(.*)$/);
  if (m && !process.env[m[1]]) process.env[m[1]] = m[2].trim().replace(/^["']|["']$/g, '');
}
if (!process.env.VITE_SUPABASE_URL || process.env.VITE_SUPABASE_URL.includes(PROD_REF)) {
  console.error('Abortado: este teste só roda no staging.');
  process.exit(1);
}
process.env.AI_KEYS_ENCRYPTION_KEY ||= randomBytes(32).toString('hex');
delete process.env.VERCEL;

const URL_ = process.env.VITE_SUPABASE_URL!;
const db = createClient(URL_, process.env.SUPABASE_SERVICE_ROLE_KEY || '', { auth: { persistSession: false } });
const MASTER = 'd0000000-0000-0000-0000-000000000001';
const VENUE = 'a1111111-1111-1111-1111-111111111111';
const F_A = 'aa000000-0000-4000-8000-0000000000a1';
const AG = 'aa000000-0000-4000-8000-0000000a9e01';
const AG2 = 'aa000000-0000-4000-8000-0000000a9e04';

let failures = 0;
const check = (label: string, ok: boolean, info: unknown = '') => {
  if (!ok) failures++;
  console.log(`${ok ? 'OK  ' : 'FALHA'} ${label}${!ok && info ? `  → ${typeof info === 'string' ? info : JSON.stringify(info)}` : ''}`);
};
const wait = (ms: number) => new Promise(r => setTimeout(r, ms));

const received: string[] = [];
const server = http.createServer((req, res) => {
  let body = '';
  req.on('data', c => { body += c; });
  req.on('end', () => { try { const p = JSON.parse(body); if (p.type === 'message.received') received.push(p.lead.id); } catch { /* noop */ } res.statusCode = 202; res.end('ok'); });
});

const leads: string[] = [];
async function newLead(name: string, venue = VENUE) {
  const id = randomUUID();
  const { error } = await db.from('leads').insert({ id, code: `LEAD-OP${randomBytes(3).toString('hex').toUpperCase()}`, name, phone: `55119${Math.floor(10000000 + Math.random() * 89999999)}`, stage: 'novo', funnel_id: F_A, venue_id: venue, master_id: MASTER });
  if (error) throw error;
  leads.push(id);
  return id;
}
async function activity(leadId: string, o: { type?: string; title: string; author?: string | null; meta?: Record<string, unknown>; minutesAgo?: number }) {
  const id = randomUUID();
  const { error } = await db.from('lead_activities').insert({ id, lead_id: leadId, master_id: MASTER, type: o.type || 'contact', title: o.title, text: 'teste', author_name: 'x', author_id: o.author ?? null, metadata: o.meta || {}, timestamp: new Date(Date.now() - (o.minutesAgo || 0) * 60000).toISOString() });
  if (error) throw error;
  return id;
}
const incoming = (leadId: string) => activity(leadId, { title: 'Mensagem recebida no WhatsApp' });
const state = async (leadId: string) => (await db.from('agent_lead_state').select('*').eq('lead_id', leadId).maybeSingle()).data as any;
const queue = async (leadId?: string) => {
  let q = db.from('agent_queue').select('lead_id, status').eq('agent_id', AG).in('status', ['queued', 'active']).order('first_message_at');
  if (leadId) q = q.eq('lead_id', leadId);
  return (await q).data || [];
};

async function main() {
  const { data: agent } = await db.from('collaborators').select('id').eq('id', AG).maybeSingle();
  if (!agent) { console.error('Rode antes: npx tsx scripts/check-agent-isolation.ts'); process.exit(1); }
  const { notifyAgents, finishTurn, tick, releaseAgentLeads } = await import('../api/_handlers/agent-queue.ts');
  const { clearWebhookCache } = await import('../api/_handlers/agent-webhook.ts');
  const { encryptSecret } = await import('../api/_handlers/agent-crypto.ts');
  const mcp = (await import('../api/_handlers/mcp.ts')).default;

  await new Promise<void>(r => server.listen(0, '127.0.0.1', r));
  const port = (server.address() as any).port;
  await db.from('agent_queue').delete().in('agent_id', [AG, AG2]);
  await db.from('agent_webhooks').delete().eq('collaborator_id', AG);
  await db.from('agent_webhooks').insert({ master_id: MASTER, collaborator_id: AG, url: `http://127.0.0.1:${port}/h`, secret_ciphertext: encryptSecret(`whsec_${randomBytes(32).toString('base64')}`), secret_last4: 'test' });
  await db.from('collaborators').update({ active: true }).eq('id', AG);
  clearWebhookCache();

  const raw = `f5_sk_${randomBytes(32).toString('base64url')}`;
  const { data: key } = await db.from('collaborator_api_keys').insert({ master_id: MASTER, collaborator_id: AG, name: 'teste-operacao', key_prefix: raw.slice(0, 12), key_hash: createHash('sha256').update(raw).digest('hex'), scopes: ['leads:read', 'leads:write', 'activities:write', 'tasks:write', 'whatsapp:read', 'whatsapp:send'] }).select('id').single();
  const tool = async (name: string, args: any) => {
    let text = '';
    const res: any = { statusCode: 200, setHeader() {}, end(t?: string) { text = t || ''; } };
    await mcp({ method: 'POST', headers: { authorization: `Bearer ${raw}` }, query: {}, body: { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } } } as any, res);
    const r = JSON.parse(text || '{}').result;
    return { isError: Boolean(r?.isError), text: String(r?.content?.[0]?.text || '') };
  };

  // ── Vínculo e posse
  const A = await newLead('[TESTE OP] Cliente A');
  let s = await state(A);
  check('lead novo em funil com bot nasce vinculado e com o bot', s?.agent_id === AG && s?.owner === 'bot', s);
  await incoming(A);
  check('mensagem do cliente não passa para humano', (await state(A))?.owner === 'bot');
  await activity(A, { type: 'note', title: 'Mensagem Visualizada', author: MASTER });
  check('abrir/ler a conversa não passa para humano', (await state(A))?.owner === 'bot');
  await activity(A, { type: 'note', title: 'Nota do agente de IA', author: AG, meta: { via: 'ai_agent' } });
  check('gravação do próprio bot não passa para humano', (await state(A))?.owner === 'bot');
  await activity(A, { type: 'task_created', title: 'Tarefa agendada: X • Follow-up WhatsApp', author: MASTER });
  check('tarefa automática de follow-up não passa para humano', (await state(A))?.owner === 'bot');
  await activity(A, { title: 'Mensagem enviada via WhatsApp (Celular/Web)', minutesAgo: 60 });
  check('histórico antigo importado não passa para humano', (await state(A))?.owner === 'bot');

  const H1 = await newLead('[TESTE OP] Humano composer');
  await activity(H1, { title: 'Mensagem enviada via WhatsApp', author: MASTER });
  check('humano envia pelo F5 → lead fica com humano', (await state(H1))?.owner === 'human');
  const H2 = await newLead('[TESTE OP] Humano celular');
  await activity(H2, { title: 'Mensagem enviada via WhatsApp (Celular/Web)' });
  check('humano envia pelo celular → lead fica com humano', (await state(H2))?.owner === 'human');
  const H3 = await newLead('[TESTE OP] Humano nota');
  await activity(H3, { type: 'note', title: 'Nota', author: MASTER });
  check('humano registra nota → lead fica com humano', (await state(H3))?.owner === 'human');

  const E = await newLead('[TESTE OP] Eco do bot');
  await db.from('agent_lead_state').update({ last_bot_send_at: new Date().toISOString() }).eq('lead_id', E);
  await activity(E, { title: 'Mensagem enviada via WhatsApp (Celular/Web)' });
  check('eco do envio do próprio bot não passa para humano', (await state(E))?.owner === 'bot');

  // ── Ações pela tela (sessão real do Master)
  const { data: me } = await db.from('collaborators').select('email').eq('id', MASTER).single();
  const { data: link } = await db.auth.admin.generateLink({ type: 'magiclink', email: me!.email });
  const user = createClient(URL_, process.env.VITE_SUPABASE_ANON_KEY!, { auth: { persistSession: false } });
  const { data: sess } = await user.auth.verifyOtp({ token_hash: link!.properties!.hashed_token, type: 'email' });
  check('sessão de teste do Master', Boolean(sess.session));
  const U = await newLead('[TESTE OP] Tela');
  await user.from('leads').update({ unread_count: 0 }).eq('id', U);
  check('marcar como lido na tela não passa para humano', (await state(U))?.owner === 'bot', await state(U));
  const upd = await user.from('leads').update({ stage: 'qualificado' }).eq('id', U).select('id');
  check('humano move a etapa na tela → lead fica com humano', (await state(U))?.owner === 'human', { s: await state(U), e: upd.error?.message, n: upd.data?.length });
  check('registra quem assumiu (para o aviso na tela de quem agiu)', (await state(U))?.taken_by === MASTER, await state(U));
  const rel = await user.rpc('f5_agent_release', { p_lead: U });
  check('botão "reativar agente" devolve ao mesmo bot', !rel.error && (await state(U))?.owner === 'bot' && (await state(U))?.agent_id === AG, rel.error?.message);
  const take = await user.rpc('f5_agent_take', { p_lead: U });
  check('botão "parar agente" passa para humano', !take.error && (await state(U))?.owner === 'human', take.error?.message);
  const direct = await user.from('agent_lead_state').update({ owner: 'bot' }).eq('lead_id', U).select('lead_id');
  check('navegador não grava a posse direto na tabela', Boolean(direct.error) || !direct.data?.length);
  const readState = await user.from('agent_lead_state').select('lead_id').eq('lead_id', U);
  check('navegador lê o estado do próprio Master', (readState.data || []).length === 1, readState.error?.message);
  const { data: foreign } = await db.from('leads').select('id').neq('master_id', MASTER).limit(1).maybeSingle();
  if (foreign) check('não age em lead de outro Master', Boolean((await user.rpc('f5_agent_release', { p_lead: foreign.id })).error));
  check('navegador não chama funções internas da fila', Boolean((await user.rpc('f5_agent_claim', { p_agent: AG })).error));

  // ── Fila: A, depois B, depois A de novo
  await db.from('agent_queue').delete().eq('agent_id', AG);
  const QA = await newLead('[TESTE OP] Fila A');
  const QB = await newLead('[TESTE OP] Fila B');
  received.length = 0;
  await notifyAgents({ masterId: MASTER, leadId: QA, activityId: await incoming(QA) });
  await notifyAgents({ masterId: MASTER, leadId: QB, activityId: await incoming(QB) });
  await notifyAgents({ masterId: MASTER, leadId: QB, activityId: await incoming(QB) });
  await notifyAgents({ masterId: MASTER, leadId: QA, activityId: await incoming(QA) });
  check('um por vez: só A foi entregue', received.length === 1 && received[0] === QA, received);
  const q1 = await queue();
  check('fila: A em atendimento, B (mensagens juntas) em 2º, A de novo em 3º', q1.length === 3 && q1[0].lead_id === QA && q1[0].status === 'active' && q1[1].lead_id === QB && q1[2].lead_id === QA, q1);
  check('estado: A acionado (aviso entregue), B na fila', (await state(QA))?.state === 'acionado' && (await state(QB))?.state === 'queued');

  check('card: B tem ordem na fila', Boolean((await state(QB))?.queued_at), await state(QB));

  const busy = await tool('send_whatsapp_text', { lead: QB, text: 'oi' });
  check('sem trava de vez: atendendo A, o envio para B só para no que for real (número)', !/outro cliente/i.test(busy.text), busy.text);
  const humanLead = await tool('add_note', { lead: H1, text: 'x' });
  check('bot não age em lead com humano', humanLead.isError && /equipe/i.test(humanLead.text), humanLead.text);

  const ft = await tool('finish_turn', { lead: QA });
  await wait(2500);
  check('finish_turn libera e entrega B', !ft.isError && received.length === 2 && received[1] === QB, { ft: ft.text, received });
  await finishTurn(MASTER, QB);
  check('depois de B vem o A de novo', received.length === 3 && received[2] === QA, received);
  await finishTurn(MASTER, QA);
  check('fila vazia e A aguardando cliente', (await queue()).length === 0 && (await state(QA))?.state === 'waiting', await queue());

  // ── Passagem para humano
  await notifyAgents({ masterId: MASTER, leadId: QA, activityId: await incoming(QA) });
  await notifyAgents({ masterId: MASTER, leadId: QB, activityId: await incoming(QB) });
  received.length = 0;
  const ho = await tool('handoff_to_human', { lead: QA, kind: 'agendamento', summary: 'Quer agendar visita no sábado' });
  await wait(2500);
  const taskId = ho.isError ? null : JSON.parse(ho.text).task_id;
  const { data: task } = await db.from('admin_tasks').select('title, assigned_to_ids, status').eq('id', taskId).maybeSingle();
  const { data: notif } = await db.from('notifications').select('recipient_id').eq('entity_id', taskId);
  check('handoff cria tarefa para uma pessoa (não bot)', !!task && !task.assigned_to_ids.includes(AG) && /Agendar/.test(task.title), ho.text);
  check('handoff grava notificação do responsável', (notif || []).length === 1);
  check('lead fica "precisa de humano"', (await state(QA))?.state === 'needs_human' && (await state(QA))?.owner === 'human');
  check('e o próximo da fila é chamado', received.includes(QB), received);
  const after = await tool('send_whatsapp_text', { lead: QA, text: 'oi' });
  check('depois do handoff o bot não envia para o cliente', after.isError && /equipe/i.test(after.text), after.text);

  // ── Estouro de tempo
  await db.from('agent_queue').update({ started_at: new Date(Date.now() - 3 * 60000).toISOString() }).eq('lead_id', QB).eq('status', 'active');
  await tick();
  check('2 minutos sem resposta → passa para humano', (await state(QB))?.state === 'needs_human' && (await state(QB))?.reason === 'sem_resposta', await state(QB));

  // ── Rodízio entre dois bots e vínculo fixo
  await db.from('collaborators').upsert({ id: AG2, email: `agente-${AG2}@agentes.f5system.local`, name: '[TESTE IA] Atendente 2', role: 'comercial', master_id: MASTER, venue_id: VENUE, venue_ids: [VENUE], active: true, is_first_access: false, is_agent: true, agent_funnel_id: F_A, permissions: ['dept:comercial', 'sector:comercial'] }, { onConflict: 'id' });
  await db.from('collaborators').update({ active: true }).eq('id', AG2);
  const R: string[] = [];
  for (let i = 0; i < 4; i++) R.push((await state(await newLead(`[TESTE OP] Rodízio ${i}`)))?.agent_id);
  check('rodízio equilibrado entre os dois bots', R.filter(x => x === AG).length === 2 && R.filter(x => x === AG2).length === 2 && R[0] !== R[1], R);
  const again = await db.rpc('f5_agent_assign', { p_lead: leads[leads.length - 1] });
  check('vínculo é fixo (reatribuir devolve o mesmo bot)', (Array.isArray(again.data) ? again.data[0] : again.data)?.agent_id === R[3]);
  const otherLead = leads[leads.length - 4 + R.indexOf(AG2)];
  const notMine = await tool('add_note', { lead: otherLead, text: 'x' });
  check('bot não age no cliente de outro bot', notMine.isError && /outro agente/i.test(notMine.text), notMine.text);

  // ── Ativação de bot: vincula os leads do funil sem vínculo
  const V = await newLead('[TESTE OP] Sem vínculo');
  await db.from('agent_lead_state').delete().eq('lead_id', V);
  const af = await db.rpc('f5_agent_assign_funnel', { p_master: MASTER, p_funnel: F_A });
  check('ao ativar, leads sem vínculo entram para um bot', !af.error && Boolean((await state(V))?.agent_id), af.error?.message);

  // ── Bot fora do ar
  const W = await newLead('[TESTE OP] Aguardando');
  if ((await state(W))?.agent_id !== AG) await db.from('agent_lead_state').update({ agent_id: AG }).eq('lead_id', W);
  await notifyAgents({ masterId: MASTER, leadId: W, activityId: await incoming(W) });
  const moved = await releaseAgentLeads(MASTER, AG, 'bot_fora');
  const sw = await state(W);
  check('bot desativado: quem esperava vira tarefa e nenhum outro bot assume', moved >= 1 && sw?.owner === 'human' && sw?.state === 'needs_human' && sw?.agent_id === AG && !!sw?.task_id, sw);

  // ── Limpeza
  await db.from('collaborators').update({ active: false }).eq('id', AG2);
  const { data: tasks } = await db.from('admin_tasks').select('id').in('lead_id', leads);
  if (tasks?.length) { await db.from('notifications').delete().in('entity_id', tasks.map(t => t.id)); await db.from('admin_tasks').delete().in('id', tasks.map(t => t.id)); }
  await db.from('leads').delete().in('id', leads);
  await db.from('agent_webhooks').delete().eq('collaborator_id', AG);
  await db.from('collaborator_api_keys').update({ revoked_at: new Date().toISOString() }).eq('id', key!.id);
  server.close();
  console.log(failures ? `\n${failures} falha(s).` : '\nOperação OK.');
  process.exit(failures ? 1 : 0);
}

main().catch(async err => {
  console.error(err);
  await db.from('collaborators').update({ active: false }).eq('id', AG2);
  if (leads.length) await db.from('leads').delete().in('id', leads);
  process.exit(1);
});
