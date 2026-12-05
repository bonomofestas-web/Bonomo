/**
 * Checagem das campanhas de follow-up. Roda SÓ contra o staging e SÓ em simulação (nada vai ao WhatsApp).
 *   npx tsx scripts/check-followup-engine.ts
 * Pré-requisito: dados de scripts/check-agent-isolation.ts. Cria leads, número e webhook temporários e apaga no fim.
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

const db = createClient(process.env.VITE_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY || '', { auth: { persistSession: false } });
const MASTER = 'd0000000-0000-0000-0000-000000000001';
const VENUE = 'a1111111-1111-1111-1111-111111111111';
const F_A = 'aa000000-0000-4000-8000-0000000000a1';
const AG = 'aa000000-0000-4000-8000-0000000a9e01';

let failures = 0;
const check = (label: string, ok: boolean, info: unknown = '') => {
  if (!ok) failures++;
  console.log(`${ok ? 'OK  ' : 'FALHA'} ${label}${!ok && info ? `  → ${typeof info === 'string' ? info : JSON.stringify(info)}` : ''}`);
};

const events: any[] = [];
const server = http.createServer((req, res) => {
  let body = '';
  req.on('data', c => { body += c; });
  req.on('end', () => { try { events.push(JSON.parse(body)); } catch { /* noop */ } res.statusCode = 202; res.end('ok'); });
});

const leads: string[] = [];
const sourceId = randomUUID();
let campaignId = '';
let keyId = '';

async function cleanup() {
  await db.from('agent_chat_messages').delete().eq('agent_id', AG);
  await db.from('agent_chat_sessions').delete().eq('agent_id', AG);
  await db.from('agent_knowledge').delete().eq('agent_id', AG);
  if (campaignId) await db.from('followup_campaigns').delete().eq('id', campaignId);
  if (leads.length) await db.from('leads').delete().in('id', leads);
  await db.from('followup_number_pace').delete().eq('source_id', sourceId);
  await db.from('sources').delete().eq('id', sourceId);
  await db.from('agent_webhooks').delete().eq('collaborator_id', AG);
  if (keyId) await db.from('collaborator_api_keys').update({ revoked_at: new Date().toISOString() }).eq('id', keyId);
}

async function newLead(name: string, phone: string, extra: Record<string, unknown> = {}) {
  const id = randomUUID();
  const old = new Date(Date.now() - 20 * 86_400_000).toISOString();
  const { error } = await db.from('leads').insert({ id, code: `LEAD-FU${randomBytes(3).toString('hex').toUpperCase()}`, name, phone, stage: 'novo', funnel_id: F_A, venue_id: VENUE, master_id: MASTER, last_message_at: old, ...extra });
  if (error) throw error;
  leads.push(id);
  await db.from('lead_activities').insert({ id: randomUUID(), lead_id: id, master_id: MASTER, type: 'contact', title: 'Mensagem recebida no WhatsApp', text: 'oi', author_name: 'x', metadata: {}, timestamp: old });
  return id;
}
const target = async (leadId: string) => (await db.from('followup_targets').select('*').eq('lead_id', leadId).eq('campaign_id', campaignId).maybeSingle()).data as any;

async function main() {
  const rules = await import('../api/_handlers/followup-rules.ts');
  const w = { days: [1, 2, 3, 4, 5], start: '09:00', end: '18:00' };
  // 2026-12-05 é sábado: abre segunda 07/12 às 09:00 de São Paulo (12:00 UTC)
  check('fora da janela vai para a próxima abertura', rules.nextInWindow(new Date('2026-12-05T15:00:00Z'), w).toISOString() === '2026-12-07T12:00:00.000Z', rules.nextInWindow(new Date('2026-12-05T15:00:00Z'), w).toISOString());
  check('dentro da janela não muda', rules.nextInWindow(new Date('2026-12-07T15:00:00Z'), w).toISOString() === '2026-12-07T15:00:00.000Z');
  const pick = (o: object) => rules.pickNumber({ usable: ['a', 'b'], keepConversation: true, freeAt: {}, sentToday: {}, dailyCap: 10, now: 1000, ...o });
  check('número da conversa tem preferência', pick({ conversation: 'b' }) === 'b');
  check('rodízio vai no menos usado', pick({ sentToday: { a: 3, b: 1 } }) === 'b');
  check('número fixo do lead ocupado: espera', pick({ fixed: 'a', freeAt: { a: 5000 } }) === null);
  check('teto diário tira o número', pick({ sentToday: { a: 10, b: 10 } }) === null);
  check('mesmo telefone com e sem nono dígito', rules.phoneKey('5511987654321') === rules.phoneKey('551187654321'));

  const engine = await import('../api/_handlers/followup-engine.ts');
  const { tick, notifyAgents } = await import('../api/_handlers/agent-queue.ts');
  const { clearWebhookCache } = await import('../api/_handlers/agent-webhook.ts');
  const { encryptSecret } = await import('../api/_handlers/agent-crypto.ts');
  const mcp = (await import('../api/_handlers/mcp.ts')).default;

  const { data: agent } = await db.from('collaborators').select('id').eq('id', AG).maybeSingle();
  if (!agent) throw new Error('Rode antes: npx tsx scripts/check-agent-isolation.ts');
  await new Promise<void>(r => server.listen(0, '127.0.0.1', r));
  await db.from('agent_queue').delete().eq('agent_id', AG);
  await db.from('agent_webhooks').delete().eq('collaborator_id', AG);
  await db.from('agent_webhooks').insert({ master_id: MASTER, collaborator_id: AG, url: `http://127.0.0.1:${(server.address() as any).port}/h`, secret_ciphertext: encryptSecret(`whsec_${randomBytes(32).toString('base64')}`), secret_last4: 'test' });
  await db.from('collaborators').update({ active: true }).eq('id', AG);
  clearWebhookCache();
  const src = await db.from('sources').insert({ id: sourceId, name: 'TESTE follow-up (falso)', type: 'whatsapp_api', funnel_id: F_A, venue_id: VENUE, status: 'active', whatsapp_instance_id: 'token-falso', configuration: {} });
  if (src.error) throw src.error;

  const raw = `f5_sk_${randomBytes(32).toString('base64url')}`;
  const { data: key } = await db.from('collaborator_api_keys').insert({ master_id: MASTER, collaborator_id: AG, name: 'teste-campanha', key_prefix: raw.slice(0, 12), key_hash: createHash('sha256').update(raw).digest('hex'), scopes: ['leads:read', 'activities:write', 'whatsapp:read', 'whatsapp:send'] }).select('id').single();
  keyId = key!.id;
  const tool = async (name: string, args: any) => {
    let text = '';
    const res: any = { statusCode: 200, setHeader() {}, end(t?: string) { text = t || ''; } };
    await mcp({ method: 'POST', headers: { authorization: `Bearer ${raw}` }, query: {}, body: { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } } } as any, res);
    const r = JSON.parse(text || '{}').result;
    return { isError: Boolean(r?.isError), text: String(r?.content?.[0]?.text || '') };
  };

  const A = await newLead('[TESTE FU] A', '5511970000001');
  const B = await newLead('[TESTE FU] B', '5511970000002');
  await newLead('[TESTE FU] Recente', '5511970000003', { last_message_at: new Date().toISOString() });
  await newLead('[TESTE FU] Opt-out', '5511970000004', { followup_opt_out_at: new Date().toISOString() });

  const { data: c, error: ce } = await db.from('followup_campaigns').insert({ master_id: MASTER, funnel_id: F_A, agent_id: AG, config: { simulate: true, leadIds: [...leads] } }).select('id').single();
  if (ce) throw ce;
  campaignId = c.id;

  const other = await db.from('followup_campaigns').insert({ master_id: randomUUID(), funnel_id: F_A, agent_id: AG, config: {} });
  check('banco recusa campanha de outra conta neste funil', Boolean(other.error));

  const bad = await tool('save_campaign_draft', { campaign: campaignId, draft: { numbers: { sourceIds: ['numero-de-fora'] } } });
  check('rascunho recusa número de fora do funil', bad.isError, bad.text);
  const good = await tool('save_campaign_draft', { campaign: campaignId, name: 'Teste', draft: { objective: 'Retomar contato', steps: [{ wait: 0, unit: 'min', guidance: 'Pergunte pela festa' }, { wait: 20, unit: 'min', guidance: 'Reforce' }], numbers: { sourceIds: [sourceId] }, window: { days: [0, 1, 2, 3, 4, 5, 6], start: '00:00', end: '23:59' } } });
  check('agente grava o rascunho pelo chat', !good.isError && JSON.parse(good.text).audience_total === 2, good.text);

  const listed = await tool('list_campaigns', {});
  check('agente lista as próprias campanhas', !listed.isError && listed.text.includes(campaignId), listed.text);
  const outside = await tool('create_campaign', { funnel_id: randomUUID() });
  check('agente não cria campanha fora dos funis dele', outside.isError, outside.text);

  const { campaignOp } = await import('../api/_handlers/followup-admin.ts');
  const asked = await campaignOp('agent_chat_send', { agentId: AG, text: 'Quero uma campanha' }, { id: MASTER, name: 'Teste', masterId: MASTER });
  check('mensagem da gestão chega ao agente por agent.chat', asked.status === 200 && events.some(e => e.type === 'agent.chat' && e.message?.text === 'Quero uma campanha'), asked);
  const stranger = await campaignOp('agent_chat_send', { agentId: AG, text: 'oi' }, { id: MASTER, name: 'x', masterId: randomUUID() });
  check('outra conta não conversa com este agente', stranger.status === 400, stranger);
  const reply = await tool('reply_chat', { campaign: campaignId, text: 'Qual número?', options: ['Número 1'] });
  check('agente responde no chat', !reply.isError, reply.text);

  const asMaster = { id: MASTER, name: 'Teste', masterId: MASTER };
  const { data: mate } = await db.from('collaborators').select('id').eq('master_id', MASTER).neq('id', MASTER).eq('is_agent', false).limit(1).maybeSingle();
  if (mate) {
    const claim = await db.rpc('f5_agent_chat_claim', { p_master: MASTER, p_agent: AG, p_user: mate.id, p_name: 'Outra' });
    const row: any = Array.isArray(claim.data) ? claim.data[0] : claim.data;
    check('uma pessoa por agente: a vez continua com quem está conversando', row?.user_id === MASTER, claim.error?.message || row);
  }
  const planned = await campaignOp('agent_chat_send', { agentId: AG, text: '/plano Vamos planejar' }, asMaster);
  check('/plano envia em modo plano', planned.status === 200 && events.some(e => e.type === 'agent.chat' && e.mode === 'plan' && e.message?.text === 'Vamos planejar'), planned);
  const blockedPlan = await tool('create_campaign', { funnel_id: F_A });
  check('em modo plano o agente não cria campanha', blockedPlan.isError, blockedPlan.text);
  await campaignOp('agent_chat_send', { agentId: AG, text: '/plano' }, asMaster);
  if (mate) {
    const notice = await tool('notify_collaborator', { collaborator: mate.id, text: 'Marque a visita', lead: leads[0] });
    check('agente avisa colaborador com o lead', !notice.isError, notice.text);
    const foreign = await tool('notify_collaborator', { collaborator: randomUUID(), text: 'x' });
    check('agente não avisa quem é de fora da conta', foreign.isError, foreign.text);
  }
  const early = await tool('save_knowledge', { title: 'x', content: 'y' });
  check('fora do treino a memória não muda', early.isError, early.text);
  const file = { url: `https://exemplo.test/agent-chat/${MASTER}/a.pdf`, name: 'a.pdf', mime: 'application/pdf', size: 10 };
  const taught = await campaignOp('agent_chat_send', { agentId: AG, text: '/treino Preço do pacote', attachments: [file] }, asMaster);
  check('/treino envia texto e anexo', taught.status === 200 && events.some(e => e.mode === 'train' && e.message?.attachments?.[0]?.url === file.url), taught);
  const alien = await campaignOp('agent_chat_send', { agentId: AG, text: 'x', attachments: [{ ...file, url: `https://exemplo.test/agent-chat/${randomUUID()}/b.pdf` }] }, asMaster);
  check('anexo de outra conta é recusado', alien.status === 400, alien);
  const saved = await tool('save_knowledge', { title: 'Pacote', content: 'Custa 10', files: [file.url] });
  check('no treino o agente guarda na memória', !saved.isError, saved.text);
  const recall = await tool('get_knowledge', {});
  check('o agente lê a memória', !recall.isError && recall.text.includes('Custa 10') && recall.text.includes(file.url), recall.text);
  await campaignOp('agent_chat_send', { agentId: AG, text: '/treino sair' }, asMaster);

  const oldSession = events.filter(e => e.type === 'agent.chat').pop()?.session;
  await campaignOp('agent_chat_send', { agentId: AG, text: '/clear' }, asMaster);
  const { data: leftover } = await db.from('agent_chat_messages').select('id').eq('agent_id', AG).eq('thread_user_id', MASTER).eq('kind', 'chat');
  check('/clear apaga a conversa de quem pediu', leftover?.length === 0, leftover);
  const late = await tool('reply_chat', { text: 'atrasada', session: oldSession });
  check('resposta atrasada de conversa apagada é recusada', late.isError, late.text);
  await campaignOp('agent_chat_send', { agentId: AG, text: 'Voltei' }, asMaster);

  const { data: me } = await db.from('collaborators').select('email').eq('id', MASTER).single();
  const { data: link } = await db.auth.admin.generateLink({ type: 'magiclink', email: me!.email });
  const user = createClient(process.env.VITE_SUPABASE_URL!, process.env.VITE_SUPABASE_ANON_KEY!, { auth: { persistSession: false } });
  await user.auth.verifyOtp({ token_hash: link!.properties!.hashed_token, type: 'email' });
  const read = await user.from('agent_chat_messages').select('id').eq('agent_id', AG);
  check('Master lê a conversa na tela', !read.error && (read.data?.length || 0) > 0, read.error?.message);
  const anon = createClient(process.env.VITE_SUPABASE_URL!, process.env.VITE_SUPABASE_ANON_KEY!, { auth: { persistSession: false } });
  const blind = await anon.from('agent_chat_messages').select('id').eq('agent_id', AG);
  check('sem login não lê a conversa', Boolean(blind.error) || blind.data?.length === 0);

  const campaign = await engine.loadCampaign(MASTER, campaignId);
  const aud = await engine.audience(campaign);
  check('público: entram os 2 parados; recente e opt-out ficam fora', aud.eligible.length === 2 && aud.skipped.recente === 1 && aud.skipped.opt_out === 1, aud);
  const started = await engine.startCampaign(campaign);
  check('inicia com 2 leads', started.total === 2, started);

  await tick();
  const first = events.filter(e => e.type === 'followup.requested');
  check('agente recebe um passo por vez (1 número = 1 por rodada)', first.length === 1, events.map(e => e.type));
  const lead1 = first[0]?.lead?.id as string;
  const lead2 = lead1 === A ? B : A;
  check('aviso leva orientação e objetivo', first[0]?.step?.guidance === 'Pergunte pela festa' && first[0]?.campaign?.objective === 'Retomar contato', first[0]);

  const sent = await tool('send_whatsapp_text', { lead: lead1, text: 'Oi, tudo bem?' });
  check('envio em simulação não vai ao WhatsApp', !sent.isError && JSON.parse(sent.text).simulation === true, sent.text);
  await new Promise(r => setTimeout(r, 1500));
  let t = await target(lead1);
  check('passo avança e agenda o próximo', t?.status === 'waiting' && t?.steps_sent === 1 && Date.parse(t.next_at) > Date.now(), t);

  const incomingId = randomUUID();
  await db.from('lead_activities').insert({ id: incomingId, lead_id: lead1, master_id: MASTER, type: 'contact', title: 'Mensagem recebida no WhatsApp', text: 'quero saber mais', author_name: 'x', metadata: {}, timestamp: new Date().toISOString() });
  t = await target(lead1);
  check('cliente respondeu: sai da sequência', t?.status === 'replied', t);
  await notifyAgents({ masterId: MASTER, leadId: lead1, activityId: incomingId });

  await db.from('lead_activities').insert({ id: randomUUID(), lead_id: lead2, master_id: MASTER, type: 'contact', title: 'Mensagem recebida no WhatsApp', text: 'Parar', author_name: 'x', metadata: {}, timestamp: new Date().toISOString() });
  t = await target(lead2);
  const { data: l2 } = await db.from('leads').select('followup_opt_out_at').eq('id', lead2).single();
  check('"parar" vira pedido de não contato', t?.status === 'exited' && t?.reason === 'opt_out' && Boolean(l2?.followup_opt_out_at), t);

  await engine.dispatchDue(campaignId, true);
  const { data: done } = await db.from('followup_campaigns').select('status').eq('id', campaignId).single();
  // devolução do atendimento quando o agente não envia
  const { data: givenBack } = await db.from('followup_targets').select('id, lead_id').eq('campaign_id', campaignId).limit(1).single();
  await db.from('agent_lead_state').upsert({ lead_id: givenBack!.lead_id, master_id: MASTER, agent_id: AG, owner: 'bot', state: 'replying' });
  await db.from('followup_targets').update({ status: 'queued', steps_sent: 0, previous_state: { agent_id: AG, owner: 'human', state: 'needs_human', reason: 'teste' } }).eq('id', givenBack!.id);
  await engine.followupNotSent(MASTER, givenBack!.id, 'skip');
  const { data: back } = await db.from('agent_lead_state').select('owner, state').eq('lead_id', givenBack!.lead_id).single();
  check('agente não enviou: lead volta a aguardar humano', back?.owner === 'human' && back?.state === 'needs_human', back);

  check('sem ninguém na sequência, a campanha conclui', done?.status === 'finished', done);
}

main()
  .catch(err => { failures++; console.error(err); })
  .finally(async () => {
    await cleanup();
    server.close();
    console.log(failures ? `\n${failures} falha(s).` : '\nCampanhas OK.');
    process.exit(failures ? 1 : 0);
  });
