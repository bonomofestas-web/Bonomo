import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { createHash, randomUUID } from 'crypto';
import type { VercelResponse } from '@vercel/node';
import { attempt, record, loadHooks } from './agent-webhook.js';
import { cleanMessageText, mediaOf } from './agent-media.js';

/**
 * Agente resumidor: um agente de IA que vale para a CONTA INTEIRA (todos os funis do Master), nunca dono de lead.
 * - O F5 avisa por webhook quando uma conversa encerra (ou fica parada com a nossa mensagem por último):
 *   evento "conversation.closed", só se há mensagens novas suficientes desde o último resumo.
 * - Enquanto o resumo do lead está sendo feito, o agente responsável espera (agent_lead_state.summarizing_until, 3 min).
 * - O resumidor também trabalha por conta própria: lista leads por período e resume o que a equipe pedir ("summary.requested").
 * - Tudo filtrado por master_id; ele só lê conversa e grava o resumo (até 10 linhas). Não envia mensagem nem mexe no lead.
 */

const SUPABASE_URL = process.env.VITE_SUPABASE_URL || '';
const SERVICE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY || '';
const LOCK_SECONDS = 180;
const JOB_EXPIRE_MS = 10 * 60_000;
const MAX_LINES = 10;
const MAX_LINE_CHARS = 400;
const MESSAGE_TEXT_MAX = 500;
const EVENT_MESSAGES = 200;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

let client: SupabaseClient | null = null;
const db = (): SupabaseClient => {
  if (!client) client = createClient(SUPABASE_URL, SERVICE_KEY, { auth: { persistSession: false, autoRefreshToken: false } });
  return client;
};

class SummaryError extends Error {}

export interface SummaryCtx { keyId: string; masterId: string; agentId: string; agentName: string; config: SummarizerConfig }
export interface SummarizerConfig { summary_venues?: Array<{ id: string; since: string }>; role?: string; sector?: string; summary_min_messages?: number; summary_idle_minutes?: number; summary_min_interval?: number; instructions?: string }

const cfgNum = (v: unknown, d: number, min: number, max: number) => { const n = Number(v); return Number.isFinite(n) ? Math.min(Math.max(Math.round(n), min), max) : d; };
export const summarizerRules = (c: SummarizerConfig) => ({
  min_messages: cfgNum(c.summary_min_messages, 3, 1, 50),
  idle_minutes: cfgNum(c.summary_idle_minutes, 5, 1, 120),
  min_interval: cfgNum(c.summary_min_interval, 0, 0, 1440),
});

/** Unidades liberadas ao resumidor e a partir de quando (nada antes disso é resumido). Sem unidade escolhida = não atua. */
export const summaryScope = (c: SummarizerConfig) => {
  const list = (Array.isArray(c.summary_venues) ? c.summary_venues : []).filter(v => v && typeof v.id === 'string' && Number.isFinite(Date.parse(v.since)));
  return { venueIds: list.map(v => v.id), since: Object.fromEntries(list.map(v => [v.id, v.since])) as Record<string, string> };
};

/** Chave f5_sk_ de um agente resumidor → contexto. Qualquer inconsistência = null. */
export async function resolveSummarizerByKey(rawKey: string): Promise<SummaryCtx | null> {
  if (!/^f5_sk_[A-Za-z0-9_-]{20,}$/.test(rawKey)) return null;
  const { data: key } = await db().from('collaborator_api_keys').select('id, master_id, collaborator_id, expires_at, revoked_at, last_used_at')
    .eq('key_hash', createHash('sha256').update(rawKey, 'utf8').digest('hex')).maybeSingle();
  if (!key || key.revoked_at) return null;
  if (key.expires_at && new Date(key.expires_at).getTime() < Date.now()) return null;
  const { data: agent } = await db().from('collaborators').select('id, name, master_id, active, is_agent, agent_config')
    .eq('id', key.collaborator_id).eq('master_id', key.master_id).maybeSingle();
  if (!agent || !agent.is_agent || agent.active === false || agent.agent_config?.role !== 'summarizer') return null;
  if (!key.last_used_at || Date.now() - new Date(key.last_used_at).getTime() > 60_000) {
    await db().from('collaborator_api_keys').update({ last_used_at: new Date().toISOString() }).eq('id', key.id);
  }
  return { keyId: key.id, masterId: key.master_id, agentId: agent.id, agentName: agent.name, config: agent.agent_config || {} };
}

/* ───────────────────────────── Dados do lead para o resumo ───────────────────────────── */

const LEAD_COLS = 'id, code, name, phone, stage, funnel_id, sdr_name, closer_name, tags, temperature, event_type, event_date, party_date, estimated_guests, desired_period, interest_service, estimated_budget, debutante_name, team_context, last_message_at';

async function loadLeadOf(masterId: string, ref: unknown, cols = LEAD_COLS) {
  const r = String(ref || '').trim();
  if (!r) throw new SummaryError('Informe o lead.');
  const q = db().from('leads').select(cols).eq('master_id', masterId);
  const { data } = await (UUID.test(r) ? q.eq('id', r) : q.eq('code', r)).maybeSingle();
  if (!data) throw new SummaryError('Lead não encontrado.');
  return data as any;
}

async function funnelNames(masterId: string, ids: string[]) {
  const out = new Map<string, { name: string; stages: any[] }>();
  if (!ids.length) return out;
  const { data } = await db().from('commercial_funnels').select('id, name, stages').eq('master_id', masterId).in('id', ids);
  for (const f of data || []) out.set(f.id, { name: f.name, stages: Array.isArray(f.stages) ? f.stages : [] });
  return out;
}

/** Mensagens da conversa em ordem, só as que o resumo ainda não leu. */
async function messagesAfter(leadId: string, after: string | null, limit: number, upTo?: string | null) {
  let q = db().from('lead_activities').select('id, title, text, author_name, message_type, timestamp, metadata')
    .eq('lead_id', leadId).eq('type', 'contact').order('timestamp', { ascending: true }).limit(limit + 1);
  if (after) q = q.gt('timestamp', after);
  if (upTo) q = q.lte('timestamp', upTo);
  const { data } = await q;
  const rows = (data || []).filter((a: any) => !a.metadata?.isViewAudit && a.title !== 'Mensagem Visualizada');
  const more = rows.length > limit;
  const items = rows.slice(0, limit).map((a: any) => {
    const media = mediaOf(a.text, a.message_type, a.metadata);
    const text = cleanMessageText(a.text).trim();
    const end = a.metadata?.isSessionEnd || /conversa encerrada|atendimento finalizado/i.test(a.title || '');
    return {
      id: a.id, at: a.timestamp,
      direction: end ? 'system' : /enviad/i.test(a.title || '') ? 'outgoing' : 'incoming',
      type: end ? 'conversation_closed' : a.message_type || 'text',
      text: text.length > MESSAGE_TEXT_MAX ? `${text.slice(0, MESSAGE_TEXT_MAX)}...` : text,
      ...(a.author_name && !end ? { author: a.author_name } : {}),
      ...(media?.transcription ? { transcription: media.transcription } : media ? { media_type: media.type } : {}),
    };
  });
  return { items, more, cursor: items.length ? items[items.length - 1].at : after };
}

async function summaryOf(leadId: string, masterId: string) {
  const { data } = await db().from('lead_summaries').select('text, read_through_at, updated_at').eq('lead_id', leadId).eq('master_id', masterId).maybeSingle();
  return data || null;
}

/* ───────────────────────────── Ferramentas (MCP) ───────────────────────────── */

interface SummaryTool { name: string; description: string; inputSchema: Record<string, unknown>; run: (ctx: SummaryCtx, a: any) => Promise<unknown> }
const obj = (properties: Record<string, unknown>, required: string[] = []) => ({ type: 'object', properties, required, additionalProperties: false });
const leadRef = { type: 'string', description: 'id (UUID) ou código (LEAD-...) do lead' };

const TOOLS: SummaryTool[] = [
  {
    name: 'whoami',
    description: 'Quem você é e as regras do resumo: até 10 linhas, quantas mensagens novas justificam um resumo automático e o tempo de conversa parada. Você atua na conta inteira do cliente.',
    inputSchema: obj({}),
    run: async ctx => ({ agent: { id: ctx.agentId, name: ctx.agentName, role: 'summarizer' }, rules: { max_lines: MAX_LINES, ...summarizerRules(ctx.config) }, scope: 'todos os leads desta conta; só leitura da conversa e gravação do resumo', instructions: ctx.config.instructions || null }),
  },
  {
    name: 'list_leads_to_summarize',
    description: 'Lista leads da conta com conversa no período (from e to em AAAA-MM-DD; padrão últimos 7 dias), para você resumir quando a equipe pedir. Cada lead diz se já tem resumo e se há mensagens depois dele (stale). Use funnel (id ou nome) para limitar a um funil e limit (até 100).',
    inputSchema: obj({ from: { type: 'string' }, to: { type: 'string' }, funnel: { type: 'string' }, only_stale: { type: 'boolean', description: 'só os que não têm resumo ou têm conversa nova depois dele' }, limit: { type: 'number' } }),
    run: async (ctx, a) => {
      const day = (s: unknown) => (/^\d{4}-\d{2}-\d{2}$/.test(String(s || '')) ? String(s) : '');
      const to = day(a.to) ? new Date(`${day(a.to)}T23:59:59-03:00`) : new Date();
      const from = day(a.from) ? new Date(`${day(a.from)}T00:00:00-03:00`) : new Date(to.getTime() - 7 * 86400_000);
      const limit = Math.min(Math.max(Number(a.limit) || 50, 1), 100);
      let q = db().from('leads').select('id, code, name, stage, funnel_id, last_message_at')
        .eq('master_id', ctx.masterId).in('venue_id', summaryScope(ctx.config).venueIds).eq('is_archived', false).gte('last_message_at', from.toISOString()).lte('last_message_at', to.toISOString())
        .order('last_message_at', { ascending: false }).limit(limit);
      if (a.funnel) {
        const key = String(a.funnel);
        const { data: fs } = await db().from('commercial_funnels').select('id, name').eq('master_id', ctx.masterId);
        const match = (fs || []).find((f: any) => f.id === key || String(f.name).toLowerCase() === key.toLowerCase());
        if (!match) throw new SummaryError('Funil não encontrado nesta conta.');
        q = q.eq('funnel_id', match.id);
      }
      const { data: leads } = await q;
      const ids = (leads || []).map((l: any) => l.id);
      const { data: sums } = ids.length ? await db().from('lead_summaries').select('lead_id, read_through_at, updated_at').eq('master_id', ctx.masterId).in('lead_id', ids) : { data: [] as any[] };
      const funnels = await funnelNames(ctx.masterId, Array.from(new Set((leads || []).map((l: any) => l.funnel_id).filter(Boolean))));
      const rows = (leads || []).map((l: any) => {
        const s = (sums || []).find((x: any) => x.lead_id === l.id);
        const stale = !s || (l.last_message_at && s.read_through_at ? Date.parse(l.last_message_at) > Date.parse(s.read_through_at) : true);
        return { id: l.id, code: l.code, name: l.name, funnel_name: funnels.get(l.funnel_id)?.name || null, stage: l.stage, last_message_at: l.last_message_at, has_summary: Boolean(s), summary_updated_at: s?.updated_at || null, stale };
      }).filter((r: any) => !a.only_stale || r.stale);
      return { from: from.toISOString(), to: to.toISOString(), count: rows.length, leads: rows };
    },
  },
  {
    name: 'get_conversation_for_summary',
    description: 'Lê o que falta resumir de um lead: ficha essencial, o resumo atual e as mensagens (áudios já transcritos) desde o último resumo, em ordem. "after" (data/hora ISO) lê a partir de outro ponto; "limit" até 300. Se has_more for true, leia o resto com after = next_after antes de gravar. Ao gravar, passe read_through_at = next_after.',
    inputSchema: obj({ lead: leadRef, after: { type: 'string' }, limit: { type: 'number' } }, ['lead']),
    run: async (ctx, a) => {
      const lead = await loadLeadOf(ctx.masterId, a.lead);
      const sum = await summaryOf(lead.id, ctx.masterId);
      const after = a.after ? new Date(String(a.after)).toISOString() : sum?.read_through_at || null;
      const m = await messagesAfter(lead.id, after, Math.min(Math.max(Number(a.limit) || 100, 1), 300));
      const f = (await funnelNames(ctx.masterId, [lead.funnel_id])).get(lead.funnel_id);
      const { funnel_id: _f, stage: stg, team_context, ...essential } = lead;
      return {
        lead: { ...essential, stage: stg, stage_name: f?.stages.find((s: any) => s?.id === stg)?.name || stg, funnel_name: f?.name || null },
        team_context: team_context || null,
        summary: sum ? { text: sum.text, updated_at: sum.updated_at, read_through_at: sum.read_through_at } : null,
        messages: m.items, has_more: m.more, next_after: m.cursor,
      };
    },
  },
  {
    name: 'save_lead_summary',
    description: `Grava o resumo do lead: até ${MAX_LINES} linhas curtas (uma por linha), reescrevendo o anterior com o que mudou. Passe read_through_at (o next_after da leitura) para o F5 só te mandar o que for novo depois. job_id (do evento conversation.closed) fecha o trabalho. Libera o agente responsável, que estava esperando você.`,
    inputSchema: obj({ lead: leadRef, text: { type: 'string', maxLength: MAX_LINES * MAX_LINE_CHARS }, read_through_at: { type: 'string' }, job_id: { type: 'string' } }, ['lead', 'text']),
    run: (ctx, a) => saveLeadSummary(ctx, a.lead, String(a.text || ''), a.read_through_at, a.job_id),
  },
];

export async function saveLeadSummary(ctx: SummaryCtx, ref: unknown, rawText: string, readThrough?: unknown, jobId?: unknown) {
  const lead = await loadLeadOf(ctx.masterId, ref, 'id, master_id');
  const lines = rawText.split('\n').map(l => l.trim()).filter(Boolean);
  if (!lines.length) throw new SummaryError('Resumo vazio.');
  if (lines.length > MAX_LINES) throw new SummaryError(`O resumo tem ${lines.length} linhas; o máximo é ${MAX_LINES}. Condense e grave de novo.`);
  if (lines.some(l => l.length > MAX_LINE_CHARS)) throw new SummaryError(`Cada linha pode ter até ${MAX_LINE_CHARS} caracteres.`);
  let job: any = null;
  if (jobId) {
    if (!UUID.test(String(jobId))) throw new SummaryError('job_id inválido.');
    const { data } = await db().from('summary_jobs').select('id, basis_at').eq('id', String(jobId)).eq('master_id', ctx.masterId).eq('lead_id', lead.id).maybeSingle();
    job = data;
  }
  const through = readThrough ? new Date(String(readThrough)) : job ? new Date(job.basis_at) : new Date();
  if (Number.isNaN(through.getTime())) throw new SummaryError('read_through_at inválido (use data e hora ISO).');
  const { error } = await db().from('lead_summaries').upsert({
    lead_id: lead.id, master_id: ctx.masterId, text: lines.join('\n'), read_through_at: through.toISOString(), updated_by: ctx.agentId, updated_at: new Date().toISOString(),
  }, { onConflict: 'lead_id' });
  if (error) throw new SummaryError('Não foi possível gravar o resumo.');
  // a nota do resumo aparece na conversa do lead, em cor própria (via ai_summary), para ficar claro que é um resumo
  await db().from('lead_activities').insert({
    id: randomUUID(), lead_id: lead.id, master_id: ctx.masterId, type: 'note', title: 'Resumo da conversa', text: lines.join('\n'),
    author_name: ctx.agentName, author_id: ctx.agentId, timestamp: new Date().toISOString(), metadata: { via: 'ai_summary', inChat: true },
  }).then(() => undefined, e => console.error('[agent-summary] nota', e?.message));
  await db().from('summary_jobs').update({ status: 'done', finished_at: new Date().toISOString() }).eq('lead_id', lead.id).eq('master_id', ctx.masterId).eq('status', 'sent');
  // destrava o lead e acorda o agente responsável, que esperava o resumo
  const { data: st } = await db().from('agent_lead_state').update({ summarizing_until: null }).eq('lead_id', lead.id).eq('master_id', ctx.masterId).select('agent_id, owner').maybeSingle();
  if (st?.owner === 'bot' && st.agent_id) {
    // sinal explícito de resumo pronto (se já houver aviso do lead na fila, ele mesmo leva o resumo)
    await db().rpc('f5_agent_enqueue_summary_ready', { p_lead: lead.id }).then(() => undefined, e => console.error('[agent-summary] sinal', e?.message));
    const { pump } = await import('./agent-queue.js');
    await pump(ctx.masterId, st.agent_id).catch(e => console.error('[agent-summary] pump', e?.message));
  }
  return { lead_id: lead.id, saved: true, lines: lines.length, read_through_at: through.toISOString() };
}

/* ───────────────────────────── MCP (JSON-RPC) ───────────────────────────── */

const rpcErr = (id: unknown, code: number, message: string) => ({ jsonrpc: '2.0', id: id ?? null, error: { code, message } });

async function handle(ctx: SummaryCtx, msg: any): Promise<unknown | null> {
  if (!msg || msg.jsonrpc !== '2.0' || typeof msg.method !== 'string') return rpcErr(msg?.id, -32600, 'Requisição inválida');
  if (msg.id === undefined || msg.id === null) return null;
  const id = msg.id;
  switch (msg.method) {
    case 'initialize':
      return { jsonrpc: '2.0', id, result: { protocolVersion: String(msg.params?.protocolVersion || '2025-03-26'), capabilities: { tools: { listChanged: false } }, serverInfo: { name: 'f5-system', version: '1.0.0' },
        instructions: `Você é ${ctx.agentName}, agente resumidor da conta inteira. Você lê conversas e grava resumos de até ${MAX_LINES} linhas; não envia mensagens nem altera leads. Chame whoami.` } };
    case 'ping': return { jsonrpc: '2.0', id, result: {} };
    case 'tools/list': return { jsonrpc: '2.0', id, result: { tools: TOOLS.map(t => ({ name: t.name, description: t.description, inputSchema: t.inputSchema })) } };
    case 'tools/call': {
      const name = String(msg.params?.name || '');
      const args = msg.params?.arguments && typeof msg.params.arguments === 'object' ? msg.params.arguments : {};
      const tool = TOOLS.find(t => t.name === name);
      const audit = (status: 'ok' | 'error' | 'denied', error?: string) => db().from('agent_audit_log').insert({ master_id: ctx.masterId, collaborator_id: ctx.agentId, api_key_id: ctx.keyId, tool: name || '?', args: name === 'save_lead_summary' ? { lead: args.lead, lines: String(args.text || '').split('\n').length } : args, result_status: status, error: error ? error.slice(0, 500) : null, lead_id: UUID.test(String(args.lead || '')) ? args.lead : null }).then(() => undefined, () => undefined);
      if (!tool) { await audit('denied', 'tool indisponível'); return { jsonrpc: '2.0', id, result: { isError: true, content: [{ type: 'text', text: 'Ferramenta indisponível para esta chave.' }] } }; }
      try {
        const out = await tool.run(ctx, args);
        await audit('ok');
        return { jsonrpc: '2.0', id, result: { content: [{ type: 'text', text: JSON.stringify(out) }] } };
      } catch (err: any) {
        const message = err instanceof SummaryError ? err.message : 'Erro interno ao executar a ferramenta.';
        if (!(err instanceof SummaryError)) console.error('[agent-summary] tool', name, err);
        await audit('error', message);
        return { jsonrpc: '2.0', id, result: { isError: true, content: [{ type: 'text', text: message }] } };
      }
    }
    default: return rpcErr(id, -32601, `Método não suportado: ${msg.method}`);
  }
}

/** Resposta MCP do agente resumidor (corpo único ou lote). */
export async function summaryMcp(ctx: SummaryCtx, body: any, res: VercelResponse): Promise<void> {
  const finish = (status: number, payload?: unknown) => {
    res.statusCode = status;
    res.setHeader('Cache-Control', 'no-store');
    if (payload === undefined) { res.end(); return; }
    res.setHeader('Content-Type', 'application/json');
    res.end(JSON.stringify(payload));
  };
  if (Array.isArray(body)) {
    if (!body.length || body.length > 20) return finish(400, rpcErr(null, -32600, 'Lote inválido'));
    const out = (await Promise.all(body.map(m => handle(ctx, m)))).filter(Boolean);
    return out.length ? finish(200, out) : finish(202);
  }
  const out = await handle(ctx, body);
  return out ? finish(200, out) : finish(202);
}

/* ───────────────────────────── Entrega do aviso (tick) ───────────────────────────── */

/**
 * Conversas que acabaram de encerrar (ou pararam com a nossa mensagem por último) viram aviso "conversation.closed" para o
 * resumidor da conta, com as mensagens novas desde o último resumo. Trava o lead por 3 min para o agente responsável esperar.
 */
export async function summaryTick(): Promise<{ sent: number }> {
  if (!SUPABASE_URL || !SERVICE_KEY) return { sent: 0 };
  const stale = await db().from('summary_jobs').update({ status: 'expired', finished_at: new Date().toISOString() }).eq('status', 'sent').lt('created_at', new Date(Date.now() - JOB_EXPIRE_MS).toISOString());
  void stale;
  const { data: agents } = await db().from('collaborators').select('id, master_id, name, agent_config')
    .eq('is_agent', true).neq('active', false).eq('agent_config->>role', 'summarizer');
  let sent = 0;
  for (const ag of agents || []) {
    const hook = (await loadHooks(ag.master_id)).find(h => h.collaborator_id === ag.id);
    if (!hook || !hook.enabled) continue;
    const rules = summarizerRules(ag.agent_config || {});
    const scope = summaryScope(ag.agent_config || {});
    if (!scope.venueIds.length) continue;
    const { data: cands, error } = await db().rpc('f5_summary_candidates', { p_master: ag.master_id, p_idle_minutes: rules.idle_minutes, p_min: rules.min_messages, p_interval_minutes: rules.min_interval, p_limit: 3, p_sector: (ag.agent_config || {}).sector === 'pos_venda' ? 'pos_venda' : 'comercial', p_since: scope.since });
    if (error) { console.error('[agent-summary] candidatos', error.message); continue; }
    for (const c of (cands || []) as Array<{ lead_id: string; basis_at: string; reason: 'closed' | 'idle' }>) {
      try {
        const { data: job, error: jobError } = await db().from('summary_jobs').insert({ master_id: ag.master_id, lead_id: c.lead_id, summarizer_id: ag.id, reason: c.reason, basis_at: c.basis_at }).select('id').single();
        if (jobError || !job) continue;
        await db().from('agent_lead_state').update({ summarizing_until: new Date(Date.now() + LOCK_SECONDS * 1000).toISOString() }).eq('lead_id', c.lead_id).eq('master_id', ag.master_id);
        const lead = await loadLeadOf(ag.master_id, c.lead_id);
        const sum = await summaryOf(c.lead_id, ag.master_id);
        const m = await messagesAfter(c.lead_id, sum?.read_through_at || null, EVENT_MESSAGES, c.basis_at);
        const f = (await funnelNames(ag.master_id, [lead.funnel_id])).get(lead.funnel_id);
        const res = await attempt(hook, 'conversation.closed', {
          summarizer: { id: ag.id, name: ag.name },
          job_id: job.id, reason: c.reason, closed_at: c.basis_at,
          lead: { id: lead.id, code: lead.code, name: lead.name, stage: lead.stage, stage_name: f?.stages.find((s: any) => s?.id === lead.stage)?.name || lead.stage, funnel_name: f?.name || null },
          previous_summary: sum ? { text: sum.text, updated_at: sum.updated_at } : null,
          new_messages: { count: m.items.length, items: m.items, has_more: m.more, next_after: m.cursor },
          next: `Atualize o resumo do lead (até ${MAX_LINES} linhas) e grave com save_lead_summary usando job_id e read_through_at = next_after. O agente responsável espera até você gravar (no máximo 3 minutos).${m.more ? ' Há mais mensagens: leia o resto com get_conversation_for_summary (after = next_after).' : ''}`,
        }, job.id);
        await record(hook, res, c.lead_id);
        if (res.ok) sent += 1;
        else {
          await db().from('summary_jobs').update({ status: 'failed', error: (res.error || 'falha').slice(0, 300), finished_at: new Date().toISOString() }).eq('id', job.id);
          await db().from('agent_lead_state').update({ summarizing_until: null }).eq('lead_id', c.lead_id).eq('master_id', ag.master_id);
        }
      } catch (e) { console.error('[agent-summary] entrega', e); }
    }
  }
  return { sent };
}

/** Pedido da equipe: o resumidor resume o que quiser (todos os leads ou um período). Só avisa; ele escolhe como trabalhar. */
export async function requestSummaries(masterId: string, summarizerId: string, p: { from?: string; to?: string; funnel?: string; note?: string }): Promise<{ sent: boolean; reason?: string }> {
  const { data: ag } = await db().from('collaborators').select('id, name, agent_config').eq('id', summarizerId).eq('master_id', masterId).eq('is_agent', true).maybeSingle();
  if (!ag || ag.agent_config?.role !== 'summarizer') return { sent: false, reason: 'agente_nao_e_resumidor' };
  if (!summaryScope(ag.agent_config || {}).venueIds.length) return { sent: false, reason: 'nenhuma_unidade_liberada' };
  const hook = (await loadHooks(masterId)).find(h => h.collaborator_id === ag.id);
  if (!hook || !hook.enabled) return { sent: false, reason: 'agente_sem_webhook' };
  const res = await attempt(hook, 'summary.requested', {
    summarizer: { id: ag.id, name: ag.name },
    request: { from: p.from || null, to: p.to || null, funnel: p.funnel || null, note: String(p.note || '').slice(0, 500) || null },
    next: 'A equipe pediu resumos. Use list_leads_to_summarize (from, to, funnel) e, para cada lead, get_conversation_for_summary e save_lead_summary. Sem período informado, resuma o que estiver desatualizado (only_stale).',
  });
  await record(hook, res);
  return { sent: res.ok, ...(res.ok ? {} : { reason: res.error || 'falha' }) };
}
