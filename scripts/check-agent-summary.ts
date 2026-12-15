/**
 * Checagem do agente resumidor da conta (aviso ao encerrar, mínimos, trava do agente responsável, isolamento). Roda SÓ contra o staging.
 *   npx tsx scripts/check-agent-summary.ts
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

const sumEvents: any[] = [];
const agentEvents: any[] = [];
const server = http.createServer((req, res) => {
  let body = '';
  req.on('data', c => { body += c; });
  req.on('end', () => { try { (req.url === '/s' ? sumEvents : agentEvents).push(JSON.parse(body)); } catch { /* noop */ } res.statusCode = 202; res.end('ok'); });
});

const leads: string[] = [];
async function newLead(name: string) {
  const id = randomUUID();
  const { error } = await db.from('leads').insert({ id, code: `LEAD-SM${randomBytes(3).toString('hex').toUpperCase()}`, name, phone: `55119${Math.floor(10000000 + Math.random() * 89999999)}`, stage: 'novo', funnel_id: F_A, venue_id: VENUE, master_id: MASTER, last_message_at: new Date().toISOString() });
  if (error) throw error;
  leads.push(id);
  if ((await db.from('agent_lead_state').select('agent_id').eq('lead_id', id).maybeSingle()).data?.agent_id !== AG) await db.from('agent_lead_state').update({ agent_id: AG }).eq('lead_id', id);
  return id;
}
async function msg(leadId: string, title: string, text: string, minutesAgo: number, meta: Record<string, unknown> = {}) {
  const { error } = await db.from('lead_activities').insert({ id: randomUUID(), lead_id: leadId, master_id: MASTER, type: 'contact', title, text, author_name: 'x', metadata: meta, timestamp: new Date(Date.now() - minutesAgo * 60000).toISOString() });
  if (error) throw error;
}
const inMsg = (l: string, t: string, ago: number) => msg(l, 'Mensagem recebida no WhatsApp', t, ago);
const outMsg = (l: string, t: string, ago: number) => msg(l, 'Mensagem enviada via WhatsApp', t, ago);
const closeMsg = (l: string, ago: number) => msg(l, 'Conversa Encerrada', 'Atendimento encerrado', ago, { isSessionEnd: true });
const state = async (id: string) => (await db.from('agent_lead_state').select('*').eq('lead_id', id).maybeSingle()).data as any;
const evFor = (leadId: string) => sumEvents.filter(p => p.type === 'conversation.closed' && p.lead?.id === leadId);

async function main() {
  const { tick } = await import('../api/_handlers/agent-queue.ts');
  const { clearWebhookCache } = await import('../api/_handlers/agent-webhook.ts');
  const { encryptSecret } = await import('../api/_handlers/agent-crypto.ts');
  const mcp = (await import('../api/_handlers/mcp.ts')).default;

  await new Promise<void>(r => server.listen(0, '127.0.0.1', r));
  const port = (server.address() as any).port;
  await db.from('agent_queue').delete().in('agent_id', [AG, AG2]);
  await db.from('agent_webhooks').delete().eq('collaborator_id', AG);
  const secret = () => encryptSecret(`whsec_${randomBytes(32).toString('base64')}`);
  await db.from('agent_webhooks').insert({ master_id: MASTER, collaborator_id: AG, url: `http://127.0.0.1:${port}/h`, secret_ciphertext: secret(), secret_last4: 'test' });
  await db.from('collaborators').update({ active: true }).eq('id', AG);

  // agente resumidor da conta (sem funil)
  const SUM = randomUUID();
  const ins = await db.from('collaborators').insert({ id: SUM, email: `agente-${SUM}@agentes.f5system.local`, name: '[TESTE] Resumidor', role: 'comercial', master_id: MASTER, venue_ids: [], active: true, is_first_access: false, is_agent: true, agent_funnel_ids: [], agent_config: { role: 'summarizer' }, permissions: [], department: 'comercial' });
  if (ins.error) throw new Error(`criar resumidor: ${ins.error.message}`);
  await db.from('agent_webhooks').insert({ master_id: MASTER, collaborator_id: SUM, url: `http://127.0.0.1:${port}/s`, secret_ciphertext: secret(), secret_last4: 'sum1' });
  clearWebhookCache();
  const raw = `f5_sk_${randomBytes(32).toString('base64url')}`;
  const { data: key } = await db.from('collaborator_api_keys').insert({ master_id: MASTER, collaborator_id: SUM, name: 'teste-resumidor', key_prefix: raw.slice(0, 12), key_hash: createHash('sha256').update(raw).digest('hex'), scopes: [] }).select('id').single();
  const tool = async (name: string, args: any, k = raw) => {
    let text = '';
    const res: any = { statusCode: 200, setHeader() {}, end(t?: string) { text = t || ''; } };
    await mcp({ method: 'POST', headers: { authorization: `Bearer ${k}` }, query: {}, body: { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } } } as any, res);
    const r = JSON.parse(text || '{}').result;
    let json: any = null;
    try { json = JSON.parse(String(r?.content?.[0]?.text || '')); } catch { /* noop */ }
    return { isError: Boolean(r?.isError), text: String(r?.content?.[0]?.text || ''), json, status: res.statusCode };
  };

  // ── Conversa encerrada com mensagens novas suficientes → aviso
  const A = await newLead('[TESTE SM] Encerrada');
  await inMsg(A, 'Oi, quero festa de 15 anos', 12); await outMsg(A, 'Claro! Qual a data?', 11); await inMsg(A, 'Em março', 10); await closeMsg(A, 1);
  await tick();
  const evA = evFor(A);
  check('conversa encerrada com 3+ mensagens avisa o resumidor uma vez', evA.length === 1, sumEvents.map(p => p.type));
  check('aviso traz as mensagens novas e o job', evA[0]?.new_messages?.count >= 3 && Boolean(evA[0]?.job_id) && evA[0]?.reason === 'closed', evA[0]);
  check('lead fica travado enquanto resume (um agente por lead)', new Date((await state(A))?.summarizing_until || 0).getTime() > Date.now(), await state(A));
  await tick();
  check('mesmo encerramento não gera outro aviso', evFor(A).length === 1);

  // ── Agente responsável espera o resumo
  await inMsg(A, 'Voltei! Pode me atender?', 0);
  await db.from('agent_queue').delete().eq('lead_id', A);
  await db.rpc('f5_agent_enqueue', { p_lead: A, p_activity: (await db.from('lead_activities').select('id').eq('lead_id', A).ilike('title', '%recebid%').order('timestamp', { ascending: false }).limit(1).single()).data!.id });
  const { pump } = await import('../api/_handlers/agent-queue.ts');
  await pump(MASTER, AG);
  check('agente responsável NÃO é chamado enquanto o resumo está sendo feito', agentEvents.filter(p => p.lead?.id === A).length === 0, agentEvents.map(p => p.type));

  // ── Ferramentas do resumidor
  const who = await tool('whoami', {});
  check('resumidor entra com a própria chave e enxerga as regras', who.json?.agent?.role === 'summarizer' && who.json?.rules?.max_lines === 10, who.text.slice(0, 200));
  const list = await tool('list_leads_to_summarize', {});
  check('lista leads da conta com conversa recente', list.json?.leads?.some((l: any) => l.id === A), list.text.slice(0, 200));
  const conv = await tool('get_conversation_for_summary', { lead: A });
  check('lê o que falta resumir', conv.json?.messages?.length >= 3 && conv.json?.next_after, conv.text.slice(0, 200));
  const big = await tool('save_lead_summary', { lead: A, text: Array.from({ length: 11 }, (_, i) => `linha ${i + 1}`).join('\n') });
  check('resumo com mais de 10 linhas é recusado', big.isError, big.text);
  const ok = await tool('save_lead_summary', { lead: A, text: 'Quer festa de 15 anos em março.\nPediu atendimento.', read_through_at: conv.json.next_after, job_id: evA[0]?.job_id });
  check('grava o resumo', ok.json?.saved === true, ok.text);
  check('trava liberada e trabalho concluído', !(await state(A))?.summarizing_until && (await db.from('summary_jobs').select('status').eq('id', evA[0]?.job_id).single()).data?.status === 'done');
  await new Promise(r => setTimeout(r, 22_000)); // o banco segura a fila por 20 s para juntar mensagens seguidas
  await tick();
  check('depois do resumo o agente responsável é chamado', agentEvents.filter(p => p.lead?.id === A).length >= 1 && agentEvents.find(p => p.lead?.id === A)?.package?.summary?.text?.includes('15 anos'), agentEvents.map(p => [p.type, p.package?.summary]));

  // ── Mínimo de mensagens
  const B = await newLead('[TESTE SM] Poucas mensagens');
  await inMsg(B, 'oi', 3); await closeMsg(B, 1);
  await tick();
  check('menos que o mínimo de mensagens novas: não avisa', evFor(B).length === 0);

  // ── Parada: última mensagem nossa há 10 min avisa; última do cliente, não
  const C = await newLead('[TESTE SM] Parada com a nossa');
  await inMsg(C, 'quero valores', 20); await outMsg(C, 'segue a tabela', 19); await inMsg(C, 'obrigada, vou ver', 18); await outMsg(C, 'qualquer dúvida estou aqui', 10);
  const D = await newLead('[TESTE SM] Cliente esperando');
  await inMsg(D, 'oi', 20); await outMsg(D, 'olá', 19); await inMsg(D, 'preciso de ajuda', 10);
  await tick();
  check('conversa parada com a nossa mensagem por último avisa (idle)', evFor(C).length === 1 && evFor(C)[0]?.reason === 'idle', sumEvents.map(p => [p.type, p.reason]));
  check('cliente esperando resposta NÃO dispara resumo', evFor(D).length === 0);

  // ── Resumo pronto: o agente responsável recebe o sinal quando não há outro aviso do lead na fila
  await db.from('agent_queue').delete().in('lead_id', leads); // libera a vez do agente (uma conversa ativa por vez)
  await db.rpc('f5_agent_assign', { p_lead: C }).then(() => null, () => null);
  await db.from('agent_lead_state').update({ agent_id: AG, owner: 'bot' }).eq('lead_id', C);
  const savedC = await tool('save_lead_summary', { lead: C, text: 'Pediu valores e vai avaliar.', job_id: evFor(C)[0]?.job_id });
  check('resumo do lead parado grava', savedC.json?.saved === true, savedC.text);
  await new Promise(r => setTimeout(r, 22_000));
  await tick();
  const sig = agentEvents.filter(p => p.lead?.id === C);
  check('agente responsável recebe o sinal de resumo pronto com o resumo', sig.some(p => p.type === 'lead.summary_ready' && p.package?.summary?.text?.includes('valores')), agentEvents.map(p => [p.type, p.lead?.id === C]));

  // ── Isolamento entre contas
  const other = (await db.from('leads').select('id, code').neq('master_id', MASTER).limit(1)).data?.[0];
  if (other) {
    const r1 = await tool('get_conversation_for_summary', { lead: other.id });
    const r2 = await tool('save_lead_summary', { lead: other.code, text: 'invadindo' });
    check('resumidor não lê lead de outra conta', r1.isError, r1.text.slice(0, 100));
    check('resumidor não grava resumo em lead de outra conta', r2.isError && !(await db.from('lead_summaries').select('lead_id').eq('lead_id', other.id).maybeSingle()).data, r2.text.slice(0, 100));
  } else console.log('(sem lead de outra conta no staging para o teste de isolamento)');

  // ── Chave de agente comum não vira resumidor, e vice-versa
  const agentTool = await tool('save_lead_summary', { lead: A, text: 'x' }, 'f5_sk_invalida_invalida_invalida_1234');
  check('chave inválida é recusada', agentTool.status === 401 || agentTool.isError || !agentTool.json, agentTool.text.slice(0, 100));

  // ── Limpeza
  await db.from('agent_queue').delete().in('lead_id', leads);
  await db.from('summary_jobs').delete().in('lead_id', leads);
  await db.from('lead_summaries').delete().in('lead_id', leads);
  await db.from('leads').delete().in('id', leads);
  await db.from('agent_webhooks').delete().in('collaborator_id', [AG, SUM]);
  await db.from('collaborator_api_keys').delete().eq('id', key!.id);
  await db.from('agent_audit_log').delete().eq('collaborator_id', SUM);
  await db.from('collaborators').delete().eq('id', SUM);
  server.close();
  console.log(failures ? `\n${failures} falha(s).` : '\nResumidor OK.');
  process.exit(failures ? 1 : 0);
}

main().catch(async err => {
  console.error(err);
  if (leads.length) { await db.from('agent_queue').delete().in('lead_id', leads); await db.from('summary_jobs').delete().in('lead_id', leads); await db.from('leads').delete().in('id', leads); }
  process.exit(1);
});
