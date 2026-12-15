/**
 * Checagem do agente que acorda no prazo e do pacote do lead (tarefa vencida, cancelamentos, janela, pacote). Roda SÓ contra o staging.
 *   npx tsx scripts/check-agent-wake.ts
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

const received: any[] = [];
const server = http.createServer((req, res) => {
  let body = '';
  req.on('data', c => { body += c; });
  req.on('end', () => { try { received.push(JSON.parse(body)); } catch { /* noop */ } res.statusCode = 202; res.end('ok'); });
});

const leads: string[] = [];
async function newLead(name: string) {
  const id = randomUUID();
  const { error } = await db.from('leads').insert({ id, code: `LEAD-WK${randomBytes(3).toString('hex').toUpperCase()}`, name, phone: `55119${Math.floor(10000000 + Math.random() * 89999999)}`, stage: 'novo', funnel_id: F_A, venue_id: VENUE, master_id: MASTER });
  if (error) throw error;
  leads.push(id);
  if ((await db.from('agent_lead_state').select('agent_id').eq('lead_id', id).maybeSingle()).data?.agent_id !== AG) await db.from('agent_lead_state').update({ agent_id: AG }).eq('lead_id', id);
  return id;
}
async function activity(leadId: string, o: { title: string; text?: string; meta?: Record<string, unknown>; minutesAgo?: number }) {
  const id = randomUUID();
  const { error } = await db.from('lead_activities').insert({ id, lead_id: leadId, master_id: MASTER, type: 'contact', title: o.title, text: o.text || 'teste', author_name: 'x', metadata: o.meta || {}, timestamp: new Date(Date.now() - (o.minutesAgo || 0) * 60000).toISOString() });
  if (error) throw error;
  return id;
}
const incoming = (leadId: string, text = 'oi', minutesAgo = 0) => activity(leadId, { title: 'Mensagem recebida no WhatsApp', text, minutesAgo });
const state = async (leadId: string) => (await db.from('agent_lead_state').select('*').eq('lead_id', leadId).maybeSingle()).data as any;
const task = async (id: string) => (await db.from('admin_tasks').select('*').eq('id', id).maybeSingle()).data as any;
const wokenFor = (leadId: string) => received.filter(p => p.type === 'task.due' && p.lead?.id === leadId);

async function main() {
  const { data: agent } = await db.from('collaborators').select('id').eq('id', AG).maybeSingle();
  if (!agent) { console.error('Rode antes: npx tsx scripts/check-agent-isolation.ts'); process.exit(1); }
  const { tick, finishTurn } = await import('../api/_handlers/agent-queue.ts');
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
  const { data: fun } = await db.from('commercial_funnels').select('agent_rules').eq('id', F_A).single();
  const oldRules = fun?.agent_rules ?? null;
  const setRules = async (patch: Record<string, unknown>) => { await db.from('commercial_funnels').update({ agent_rules: { ...(oldRules || {}), ...patch } }).eq('id', F_A); clearWebhookCache(); };

  const raw = `f5_sk_${randomBytes(32).toString('base64url')}`;
  const { data: key } = await db.from('collaborator_api_keys').insert({ master_id: MASTER, collaborator_id: AG, name: 'teste-acorda', key_prefix: raw.slice(0, 12), key_hash: createHash('sha256').update(raw).digest('hex'), scopes: ['leads:read', 'leads:write', 'activities:write', 'tasks:write', 'whatsapp:read', 'whatsapp:send'] }).select('id').single();
  const tool = async (name: string, args: any) => {
    let text = '';
    const res: any = { statusCode: 200, setHeader() {}, end(t?: string) { text = t || ''; } };
    await mcp({ method: 'POST', headers: { authorization: `Bearer ${raw}` }, query: {}, body: { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } } } as any, res);
    const r = JSON.parse(text || '{}').result;
    let json: any = null;
    try { json = JSON.parse(String(r?.content?.[0]?.text || '')); } catch { /* noop */ }
    return { isError: Boolean(r?.isError), text: String(r?.content?.[0]?.text || ''), json };
  };
  const ymd = (d: Date) => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }).format(d);
  const today = ymd(new Date());
  const mkTask = async (lead: string, extra: Record<string, unknown> = {}) => {
    const r = await tool('create_task', { lead, title: 'Retomar conversa', due_date: today, due_time: '00:01', type: 'followup', ...extra });
    return r.json?.task_id as string;
  };

  await setRules({ followup_window: { from: '00:00', to: '23:59' } });

  // ── Acorda no prazo, com o pacote
  const A = await newLead('[TESTE WK] Acorda');
  await incoming(A, 'Quero saber de valores', 30);
  const tA = await mkTask(A);
  check('create_task do próprio agente com data e hora acorda no prazo (wakes_you)', Boolean((await task(tA))?.agent_wake) && (await task(tA))?.cancel_on?.length === 4, await task(tA));
  await tick();
  const evA = wokenFor(A);
  check('tarefa vencida gera task.due uma vez', evA.length === 1, received.map(p => p.type));
  check('task.due traz a tarefa', evA[0]?.task?.id === tA, evA[0]?.task);
  check('pacote traz ficha, atendimento e mensagens novas', evA[0]?.package?.lead?.name === '[TESTE WK] Acorda' && evA[0]?.package?.attendance?.owner === 'agent' && evA[0]?.package?.new_messages?.count >= 1, evA[0]?.package);
  check('pacote sem resumo vem com summary nulo', evA[0]?.package && evA[0].package.summary === null);
  check('ponto lido avança depois da entrega', Boolean((await state(A))?.read_through_at), await state(A));
  await tick();
  check('tarefa já avisada não acorda de novo', wokenFor(A).length === 1);
  await finishTurn(MASTER, A);

  // ── Só mensagens novas desde a última vez
  await incoming(A, 'Segunda mensagem');
  const t2 = await mkTask(A);
  await tick();
  const ev2 = wokenFor(A);
  check('segundo aviso traz só as mensagens novas', ev2.length === 2 && ev2[1]?.package?.new_messages?.items?.every((m: any) => m.text !== 'Quero saber de valores'), ev2[1]?.package?.new_messages);
  await finishTurn(MASTER, A);
  void t2;

  // ── Conversa encerrada NÃO cancela
  const B = await newLead('[TESTE WK] Conversa encerrada');
  const tB = await mkTask(B);
  await activity(B, { title: 'Conversa Encerrada', text: 'Atendimento encerrado', meta: { isSessionEnd: true } });
  await tick();
  check('conversa encerrada não cancela a tarefa', wokenFor(B).length === 1 && !(await task(tB))?.cancel_reason, await task(tB));
  await finishTurn(MASTER, B);

  // ── Cancelamentos
  const C = await newLead('[TESTE WK] Respondeu');
  const tC = await mkTask(C);
  await incoming(C, 'respondi');
  await tick();
  check('cliente respondeu: cancela sem acordar', wokenFor(C).length === 0 && (await task(tC))?.cancel_reason === 'cliente_respondeu', await task(tC));

  const D = await newLead('[TESTE WK] Parar');
  const tD = await mkTask(D);
  await db.from('leads').update({ followup_opt_out_at: new Date().toISOString() }).eq('id', D);
  await tick();
  check('pediu para parar: cancela sem acordar', wokenFor(D).length === 0 && (await task(tD))?.cancel_reason === 'pediu_para_parar', await task(tD));

  const E = await newLead('[TESTE WK] Perdido');
  const tE = await mkTask(E);
  await db.from('leads').update({ stage: 'lost' }).eq('id', E);
  await tick();
  check('lead perdido: cancela sem acordar', wokenFor(E).length === 0 && (await task(tE))?.cancel_reason === 'lead_ganho_ou_perdido', await task(tE));

  const F = await newLead('[TESTE WK] Equipe assumiu');
  const tF = await mkTask(F);
  await db.from('agent_lead_state').update({ owner: 'human', state: 'human' }).eq('lead_id', F);
  await tick();
  check('equipe assumiu: cancela sem acordar', wokenFor(F).length === 0 && (await task(tF))?.cancel_reason === 'equipe_assumiu', await task(tF));

  const G = await newLead('[TESTE WK] Sem cancelar por resposta');
  const tG = await mkTask(G, { cancel_on: ['opt_out'] });
  await incoming(G, 'respondi mas a tarefa mantem');
  await tick();
  check('cancel_on personalizado: resposta não cancela quando não está na lista', wokenFor(G).length === 1, await task(tG));
  await finishTurn(MASTER, G);

  // ── Limite de follow-ups seguidos
  const H = await newLead('[TESTE WK] Limite');
  const tH = await mkTask(H);
  await db.from('agent_lead_state').update({ followup_streak: 5 }).eq('lead_id', H);
  await tick();
  check('sexto follow-up seguido é cancelado', wokenFor(H).length === 0 && (await task(tH))?.cancel_reason === 'limite_followups', await task(tH));

  // ── Fora da janela: adia, não cancela
  const I = await newLead('[TESTE WK] Fora da janela');
  const tI = await mkTask(I);
  await setRules({ followup_window: { from: '03:00', to: '03:01' } });
  await tick();
  check('fora da janela: não acorda e não cancela', wokenFor(I).length === 0 && !(await task(tI))?.cancel_reason && !(await task(tI))?.agent_notified_at, await task(tI));
  await setRules({ followup_window: { from: '00:00', to: '23:59' } });
  await tick();
  check('dentro da janela: acorda', wokenFor(I).length === 1);
  await finishTurn(MASTER, I);

  // ── Tarefa sem data e hora ou de outra pessoa não acorda
  const J = await newLead('[TESTE WK] Sem hora');
  const rJ = await tool('create_task', { lead: J, title: 'Sem hora', due_date: today });
  check('sem hora: não acorda o agente (wakes_you falso)', rJ.json?.wakes_you === false, rJ.text);

  // ── complete_turn: fechamento em uma chamada
  const K = await newLead('[TESTE WK] Fechamento');
  await incoming(K, 'Primeira mensagem');
  await db.from('agent_lead_state').update({ read_through_at: new Date().toISOString() }).eq('lead_id', K);
  await new Promise(r => setTimeout(r, 1200));
  await incoming(K, 'Chegou enquanto eu preparava');
  const abort = await tool('complete_turn', { lead: K, messages: [{ text: 'Resposta velha' }], note: 'não deve gravar', abort_if_new_message: true });
  check('complete_turn aborta se chegou mensagem nova e devolve o pacote', abort.json?.aborted?.reason === 'novas_mensagens_do_cliente' && abort.json?.package?.new_messages?.items?.some((m: any) => m.text === 'Chegou enquanto eu preparava') && !abort.json?.steps?.length, abort.text.slice(0, 300));
  const noteCount = (await db.from('lead_activities').select('id').eq('lead_id', K).eq('type', 'note')).data?.length || 0;
  check('abortado não grava nada das outras partes', noteCount === 0, noteCount);

  const L = await newLead('[TESTE WK] Tudo de uma vez');
  await incoming(L, 'Olá');
  const done = await tool('complete_turn', { lead: L, fields: { desired_period: 'noite' }, agent_context: 'Quer festa de 15 anos; decide a mae.', note: 'Fechamento de teste', next_task: { title: 'Retomar', due_date: today, due_time: '00:02', type: 'followup' }, close: true, idempotency_key: 'k1' });
  check('complete_turn faz ficha, contexto, nota, próxima tarefa e encerra, em uma chamada', done.json?.done === true && done.json.steps.map((x: any) => x.part).join() === 'ficha,contexto_do_agente,nota,proxima_tarefa,encerrar_conversa' && done.json.steps.every((x: any) => x.ok), done.text.slice(0, 500));
  const ctxRow = (await db.from('lead_agent_context').select('text').eq('lead_id', L).eq('agent_id', AG).maybeSingle()).data;
  check('contexto do agente gravado em seção própria', ctxRow?.text?.includes('decide a mae'), ctxRow);
  const nt = (await db.from('admin_tasks').select('agent_wake').eq('lead_id', L).eq('title', 'Retomar').maybeSingle()).data;
  check('próxima tarefa criada já acordando o agente', nt?.agent_wake === true, nt);
  const again = await tool('complete_turn', { lead: L, note: 'repetida', idempotency_key: 'k1' });
  check('mesma chamada repetida (idempotency_key) não refaz', again.json?.repeated === true, again.text.slice(0, 200));
  const M2 = await newLead('[TESTE WK] Falha no meio');
  const fail = await tool('complete_turn', { lead: M2, fields: { desired_period: 'tarde' }, move_to_stage: 'etapa-que-nao-existe', note: 'depois da falha' });
  check('falha em uma parte interrompe as seguintes e mostra o que foi feito', fail.json?.done === false && fail.json?.stopped_at === 'etapa' && fail.json.steps[0]?.ok === true, fail.text.slice(0, 400));

  // ── Limpeza
  await db.from('commercial_funnels').update({ agent_rules: oldRules }).eq('id', F_A);
  const { data: tasks } = await db.from('admin_tasks').select('id').in('lead_id', leads);
  if (tasks?.length) { await db.from('notifications').delete().in('entity_id', tasks.map(t => t.id)); await db.from('admin_tasks').delete().in('id', tasks.map(t => t.id)); }
  await db.from('agent_queue').delete().in('lead_id', leads);
  await db.from('leads').delete().in('id', leads);
  await db.from('agent_webhooks').delete().eq('collaborator_id', AG);
  await db.from('collaborator_api_keys').update({ revoked_at: new Date().toISOString() }).eq('id', key!.id);
  server.close();
  console.log(failures ? `\n${failures} falha(s).` : '\nAcorda no prazo OK.');
  process.exit(failures ? 1 : 0);
}

main().catch(async err => {
  console.error(err);
  if (leads.length) { await db.from('agent_queue').delete().in('lead_id', leads); await db.from('leads').delete().in('id', leads); }
  process.exit(1);
});
