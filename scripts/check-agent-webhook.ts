/**
 * Checagem do webhook de "mensagem recebida" dos agentes de IA. Roda SÓ contra o staging.
 *   npx tsx scripts/check-agent-webhook.ts
 * Pré-requisito: os dados de teste criados por scripts/check-agent-isolation.ts (funis "Teste IA A/B/Pós", agentes de teste).
 * Sobe um servidor local de captura (http só é aceito fora da Vercel) e confere: assinatura Standard Webhooks, isolamento por funil/Master,
 * mensagens que NÃO devem disparar, anti-SSRF, redirecionamento, tentativas, disjuntor e cache (conta sem webhook = 0 consultas).
 */
import fs from 'node:fs';
import http from 'node:http';
import { createHmac, randomBytes, randomUUID } from 'node:crypto';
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
process.env.AI_KEYS_ENCRYPTION_KEY ||= randomBytes(32).toString('hex'); // chave efêmera só deste processo
delete process.env.VERCEL;

// Conta as chamadas ao Supabase (para provar que conta sem webhook não gera consulta extra depois do cache)
let supabaseCalls = 0;
const realFetch = globalThis.fetch;
globalThis.fetch = ((input: any, init?: any) => {
  if (String(input?.url || input).includes(process.env.VITE_SUPABASE_URL!)) supabaseCalls++;
  return realFetch(input, init);
}) as typeof fetch;

const db = createClient(process.env.VITE_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY || '', { auth: { persistSession: false } });
const MASTER = 'd0000000-0000-0000-0000-000000000001';
const OTHER_MASTER = 'a0000000-0000-0000-0000-000000000001';
const L_A1 = 'aa000000-0000-4000-8000-00000000a001';
const L_B1 = 'aa000000-0000-4000-8000-00000000b001';
const L_C1 = 'aa000000-0000-4000-8000-00000000c001';
const AG_COM = 'aa000000-0000-4000-8000-0000000a9e01';
let SECRET = '';

let failures = 0;
const check = (label: string, ok: boolean, info = '') => {
  if (!ok) failures++;
  console.log(`${ok ? 'OK  ' : 'FALHA'} ${label}${!ok && info ? `  → ${info}` : ''}`);
};

/* Servidor de captura */
interface Hit { path: string; headers: http.IncomingHttpHeaders; body: string }
let hits: Hit[] = [];
let mode: '200' | '202' | '500' | '503' | '401' | 'redirect' = '200';
const server = http.createServer((req, res) => {
  let body = '';
  req.on('data', c => { body += c; });
  req.on('end', () => {
    hits.push({ path: req.url || '', headers: req.headers, body });
    if (mode === 'redirect') { res.statusCode = 302; res.setHeader('Location', '/seguiu'); res.end(); return; }
    res.statusCode = Number(mode);
    res.end('ok');
  });
});

async function newActivity(leadId: string, o: { title?: string; minutesAgo?: number; text?: string } = {}) {
  const id = randomUUID();
  const { error } = await db.from('lead_activities').insert({
    id, lead_id: leadId, master_id: leadId === L_B1 || leadId === L_A1 || leadId === L_C1 ? MASTER : MASTER,
    type: 'contact', title: o.title || 'Mensagem recebida no WhatsApp', text: o.text || 'Oi, tenho uma dúvida sobre o pacote',
    author_name: 'Cliente (WhatsApp)', timestamp: new Date(Date.now() - (o.minutesAgo || 0) * 60_000).toISOString(),
    status: 'delivered', metadata: {},
  });
  if (error) throw error;
  return id;
}

async function main() {
  const { data: agent } = await db.from('collaborators').select('id').eq('id', AG_COM).eq('is_agent', true).maybeSingle();
  if (!agent) { console.error('Dados de teste ausentes. Rode antes: npx tsx scripts/check-agent-isolation.ts'); process.exit(1); }

  const { validateWebhookUrl, sendPing, clearWebhookCache, generateWebhookSecret } = await import('../api/_handlers/agent-webhook.ts');
  const { notifyAgents } = await import('../api/_handlers/agent-queue.ts');
  const { encryptSecret } = await import('../api/_handlers/agent-crypto.ts');

  await new Promise<void>(r => server.listen(0, '127.0.0.1', r));
  const port = (server.address() as any).port;
  const url = `http://127.0.0.1:${port}/hook`;
  const createdActs: string[] = [];
  const act = async (...a: Parameters<typeof newActivity>) => { const id = await newActivity(...a); createdActs.push(id); return id; };
  // A fila é uma conversa por vez: cada cenário começa com fila e posse zeradas
  const clearOps = async () => {
    await db.from('agent_queue').delete().in('lead_id', [L_A1, L_B1, L_C1]);
    await db.from('agent_lead_state').delete().in('lead_id', [L_A1, L_B1, L_C1]);
  };
  const reset = async (patch: Record<string, unknown> = {}) => {
    await clearOps();
    await db.from('agent_webhooks').update({ enabled: true, consecutive_failures: 0, last_error: null, url, ...patch }).eq('collaborator_id', AG_COM);
    clearWebhookCache(); hits = []; mode = '200';
  };

  // Segredo no formato Standard Webhooks: whsec_ + base64 padrão de 32 bytes
  SECRET = generateWebhookSecret();
  check('segredo gerado: whsec_ + base64 padrão de 32 bytes', /^whsec_[A-Za-z0-9+/]{43}=$/.test(SECRET) && Buffer.from(SECRET.replace(/^whsec_/, ''), 'base64').length === 32, SECRET);

  await db.from('agent_webhooks').delete().eq('collaborator_id', AG_COM);
  await db.from('agent_webhooks').insert({ master_id: MASTER, collaborator_id: AG_COM, url, secret_ciphertext: encryptSecret(SECRET), secret_last4: SECRET.slice(-4) });

  // ── Anti-SSRF (simula a Vercel: sem a exceção de localhost)
  process.env.VERCEL = '1';
  const bad: Array<[string, string]> = [
    ['http (sem TLS)', 'http://example.com/hook'], ['loopback', 'https://127.0.0.1/hook'], ['metadata de nuvem', 'https://169.254.169.254/latest/meta-data'],
    ['rede privada 10/8', 'https://10.0.0.5/hook'], ['rede privada 192.168/16', 'https://192.168.1.10/hook'], ['rede privada 172.16/12', 'https://172.20.0.1/hook'],
    ['IPv6 loopback', 'https://[::1]/hook'], ['IPv4 mapeado em IPv6', 'https://[::ffff:127.0.0.1]/hook'], ['CGNAT', 'https://100.64.0.1/hook'],
    ['localhost por nome', 'https://localhost/hook'], ['credenciais na URL', 'https://user:senha@example.com/hook'], ['porta diferente de 443', 'https://example.com:8443/hook'], ['texto qualquer', 'nao-e-url'],
  ];
  for (const [label, u] of bad) check(`SSRF: ${label} recusado`, (await validateWebhookUrl(u)) !== null, u);
  const okPublic = await validateWebhookUrl('https://example.com/hook');
  check('URL https pública é aceita', okPublic === null || /resolver/i.test(okPublic), String(okPublic));
  delete process.env.VERCEL;

  // ── Entrega e assinatura
  await reset();
  const a1 = await act(L_A1);
  await notifyAgents({ masterId: MASTER, leadId: L_A1, activityId: a1 });
  check('mensagem no funil do agente → 1 chamada', hits.length === 1, String(hits.length));
  const h = hits[0];
  if (h) {
    // Verificação independente, igual ao exemplo do OpenBot (Standard Webhooks)
    const id = String(h.headers['webhook-id'] || '');
    const ts = String(h.headers['webhook-timestamp'] || '');
    const sigHeader = String(h.headers['webhook-signature'] || '');
    const key = Buffer.from(SECRET.replace(/^whsec_/, ''), 'base64');
    const expected = `v1,${createHmac('sha256', key).update(`${id}.${ts}.${h.body}`).digest('base64')}`;
    const p = JSON.parse(h.body);
    check('webhook-signature = "v1," + base64(HMAC-SHA256(chave decodificada, id.ts.corpo))', sigHeader === expected, sigHeader);
    check('webhook-timestamp em SEGUNDOS (10 dígitos, até 5 min do relógio)', /^\d{10}$/.test(ts) && Math.abs(Date.now() / 1000 - Number(ts)) < 300, ts);
    check('webhook-id = delivery_id do corpo', id === p.delivery_id && /^[0-9a-f-]{36}$/.test(id), id);
    check('content-type application/json e sem X-F5-Signature', String(h.headers['content-type']).startsWith('application/json') && !('x-f5-signature' in h.headers));
    check('corpo: "type" na raiz (sem "event"), lead e message mantidos', p.type === 'message.received' && !('event' in p) && p.lead?.id === L_A1 && p.message?.id === a1 && p.message?.type === 'text' && p.message?.text?.includes('pacote') && p.agent?.id === AG_COM && !!p.delivery_id && !!p.occurred_at && p.lead?.unread_count !== undefined, h.body);
    check('payload sem telefone', !/phone|5511900000001/.test(h.body), h.body);
  }

  // ── Endereço com NOME (não IP): passa pela resolução de DNS fixada no IP validado
  await reset({ url: `http://localhost:${port}/hook-nome` });
  await notifyAgents({ masterId: MASTER, leadId: L_A1, activityId: await act(L_A1) });
  check('entrega para URL com nome de domínio (localhost) funciona', hits.length === 1 && hits[0].path === '/hook-nome', JSON.stringify(hits.map(x => x.path)));
  await reset();

  // ── Isolamento
  hits = [];
  await notifyAgents({ masterId: MASTER, leadId: L_B1, activityId: await act(L_B1, { text: 'SEGREDO FUNIL B' }) });
  check('lead de OUTRO funil (B) → 0 chamadas', hits.length === 0, String(hits.length));
  await notifyAgents({ masterId: MASTER, leadId: L_C1, activityId: await act(L_C1) });
  check('lead do funil pós-venda → 0 chamadas', hits.length === 0, String(hits.length));
  await notifyAgents({ masterId: OTHER_MASTER, leadId: L_A1, activityId: a1 });
  check('mesmo lead, mas pelo Master errado → 0 chamadas', hits.length === 0, String(hits.length));
  const { data: foreign } = await db.from('leads').select('id').neq('master_id', MASTER).limit(1).maybeSingle();
  if (foreign) {
    await notifyAgents({ masterId: MASTER, leadId: foreign.id, activityId: a1 });
    check('lead de outro Master com masterId do agente → 0 chamadas', hits.length === 0, String(hits.length));
  }

  // ── O que NÃO deve disparar
  await notifyAgents({ masterId: MASTER, leadId: L_A1, activityId: await act(L_A1, { title: 'Mensagem enviada via WhatsApp (Celular/Web)' }) });
  check('mensagem ENVIADA (celular/agente) → 0 chamadas', hits.length === 0, String(hits.length));
  await db.from('lead_activities').delete().eq('id', createdActs[createdActs.length - 1]); // senão o lead passa a ter histórico humano
  await notifyAgents({ masterId: MASTER, leadId: L_A1, activityId: await act(L_A1, { minutesAgo: 30 }) });
  check('mensagem antiga (30 min, replay/histórico) → 0 chamadas', hits.length === 0, String(hits.length));
  await db.from('collaborators').update({ active: false }).eq('id', AG_COM); clearWebhookCache();
  await notifyAgents({ masterId: MASTER, leadId: L_A1, activityId: await act(L_A1) });
  check('agente inativo → 0 chamadas', hits.length === 0, String(hits.length));
  await db.from('collaborators').update({ active: true }).eq('id', AG_COM);
  await reset({ enabled: false });
  await notifyAgents({ masterId: MASTER, leadId: L_A1, activityId: await act(L_A1) });
  check('webhook pausado → 0 chamadas', hits.length === 0, String(hits.length));

  // ── Cache: conta sem webhook não gera consulta extra
  clearWebhookCache();
  await notifyAgents({ masterId: OTHER_MASTER, leadId: L_A1, activityId: a1 }); // 1ª vez: consulta e guarda "vazio"
  const before = supabaseCalls;
  await notifyAgents({ masterId: OTHER_MASTER, leadId: L_A1, activityId: a1 });
  await notifyAgents({ masterId: OTHER_MASTER, leadId: L_B1, activityId: a1 });
  check('conta sem webhook: 0 consultas ao Supabase após o cache', supabaseCalls === before, `${supabaseCalls - before} consultas`);

  // ── Falhas, tentativas, redirecionamento e disjuntor
  await reset(); mode = '500';
  await notifyAgents({ masterId: MASTER, leadId: L_A1, activityId: await act(L_A1) });
  check('servidor com erro 500 → 2 tentativas', hits.length === 2, String(hits.length));
  check('tentativas repetem o MESMO webhook-id e o mesmo corpo (idempotência)', hits.length === 2 && hits[0].headers['webhook-id'] === hits[1].headers['webhook-id'] && hits[0].body === hits[1].body);
  let { data: w } = await db.from('agent_webhooks').select('consecutive_failures, enabled, last_status').eq('collaborator_id', AG_COM).single();
  check('falha registrada (1 seguida, ainda ativo)', w?.consecutive_failures === 1 && w?.enabled === true && w?.last_status === 500, JSON.stringify(w));

  await reset(); mode = '503';
  await notifyAgents({ masterId: MASTER, leadId: L_A1, activityId: await act(L_A1) });
  check('503 → tenta de novo (2 tentativas)', hits.length === 2, String(hits.length));
  await reset(); mode = '401';
  await notifyAgents({ masterId: MASTER, leadId: L_A1, activityId: await act(L_A1) });
  check('401 (assinatura recusada) → NÃO repete (1 tentativa)', hits.length === 1, String(hits.length));
  await reset(); mode = '202';
  await notifyAgents({ masterId: MASTER, leadId: L_A1, activityId: await act(L_A1) });
  ({ data: w } = await db.from('agent_webhooks').select('consecutive_failures, enabled').eq('collaborator_id', AG_COM).single());
  check('202 (aceito) conta como entregue', hits.length === 1 && w?.consecutive_failures === 0 && w?.enabled === true, JSON.stringify(w));

  await reset(); mode = 'redirect';
  await notifyAgents({ masterId: MASTER, leadId: L_A1, activityId: await act(L_A1) });
  check('redirecionamento (302) NÃO é seguido nem repetido', hits.length === 1 && hits[0].path === '/hook', JSON.stringify(hits.map(x => x.path)));

  await reset(); mode = '500';
  for (let i = 0; i < 5; i++) { await clearOps(); clearWebhookCache(); await notifyAgents({ masterId: MASTER, leadId: L_A1, activityId: await act(L_A1) }); }
  ({ data: w } = await db.from('agent_webhooks').select('consecutive_failures, enabled').eq('collaborator_id', AG_COM).single());
  check('disjuntor: pausa na 5ª falha seguida', w?.enabled === false && (w?.consecutive_failures ?? 0) >= 5, JSON.stringify(w));
  hits = [];
  await notifyAgents({ masterId: MASTER, leadId: L_A1, activityId: await act(L_A1) });
  check('depois da pausa → 0 chamadas', hits.length === 0, String(hits.length));
  const { data: audit } = await db.from('agent_audit_log').select('error').eq('collaborator_id', AG_COM).eq('tool', 'webhook.message.received').order('created_at', { ascending: false }).limit(1);
  check('falhas ficam na auditoria (sem texto de mensagem)', !!audit?.length && !String(audit[0].error).includes('pacote'));

  // ── Ping (botão Testar)
  await reset();
  const ping = await sendPing(MASTER, AG_COM);
  check('ping devolve ok e chega com type=ping', ping.ok && hits.length === 1 && JSON.parse(hits[0].body).type === 'ping', JSON.stringify(ping));
  const bad2 = await sendPing(OTHER_MASTER, AG_COM);
  check('ping pelo Master errado → webhook não encontrado', !bad2.ok && /não cadastrado/i.test(String(bad2.error)));

  // ── Limpeza
  await db.from('agent_webhooks').delete().eq('collaborator_id', AG_COM);
  await clearOps();
  const { data: tks } = await db.from('admin_tasks').select('id').eq('created_by_id', AG_COM).in('lead_id', [L_A1]);
  if (tks?.length) { await db.from('notifications').delete().in('entity_id', tks.map(t => t.id)); await db.from('admin_tasks').delete().in('id', tks.map(t => t.id)); }
  await db.from('lead_activities').delete().eq('lead_id', L_A1).eq('title', 'Agente passou para a equipe');
  if (createdActs.length) await db.from('lead_activities').delete().in('id', createdActs);
  server.close();
  console.log(failures ? `\n${failures} falha(s).` : '\nWebhook OK.');
  process.exit(failures ? 1 : 0);
}

main().catch(err => { console.error(err); process.exit(1); });
