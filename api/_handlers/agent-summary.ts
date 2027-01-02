import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { createHash, randomUUID } from 'crypto';
import type { VercelResponse } from '@vercel/node';
import { attempt, record, loadHooks } from './agent-webhook.js';
import { cleanMessageText, leadAdOrigin, mediaOf } from './agent-media.js';

/**
 * Agente resumidor: um agente de IA que vale para a CONTA INTEIRA (todos os funis do Master), nunca dono de lead.
 * - O F5 avisa por webhook SÓ quando uma conversa é encerrada: evento "conversation.closed", se há algo novo desde o último resumo.
 * - Enquanto o resumo do lead está sendo feito, o agente responsável espera (agent_lead_state.summarizing_until, 3 min).
 * - O resumidor também trabalha por conta própria: lista leads por período e resume o que a equipe pedir ("summary.requested").
 * - Um único resumo por lead (lead_summaries), reescrito e aprimorado a cada vez; aparece na aba Resumo da ficha.
 * - Tudo filtrado por master_id; ele só lê conversa e ficha e grava o resumo. Não envia mensagem nem mexe no lead.
 */

const SUPABASE_URL = process.env.VITE_SUPABASE_URL || '';
const SERVICE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY || '';
const LOCK_SECONDS = 180;
const JOB_EXPIRE_MS = 10 * 60_000;
// Sem limite prático de tamanho (o resumo é um texto só que cresce com a história); o teto é apenas proteção contra erro
const MAX_CHARS = 60_000;
const MESSAGE_TEXT_MAX = 1500;
const PARTNER_FUNNEL = 'Colaboradores e Fornecedores';
// Recursos visuais que a ficha desenha (src/components/admin/SummaryText.tsx)
const EMPHASIS = 'Destaque o que o time não pode deixar passar, com moderação: **negrito** para nomes, datas, valores e decisões; ==marca-texto== para o trecho que muda o atendimento; e, em linha própria, caixas começando com [atenção] (cuidado que o time precisa ter), [combinado] (o que foi prometido ou acertado) ou [próximo passo] (o que fazer e quando). No máximo 3 caixas, uma frase curta em cada; o restante continua em texto corrido. Se nada merecer destaque, não destaque.';
const MAX_BOXES = 3;
const BOX = /^(?:>\s*)?\[\s*(?:aten[cç][aã]o|combinado|pr[oó]ximo passo)\s*\]/i;
const CONSOLIDATE = 'O resumo é ÚNICO por lead e substitui o anterior. Escreva um TEXTO CORRIDO, como quem conta o caso para um colega: quem é a pessoa e de onde é, o que procura e para quem, quem decide, o que já foi conversado e combinado, o que está pendente e quando retomar. Sem títulos, tópicos, listas ou linha do tempo. A cada vez, parta do resumo atual e REESCREVA o texto inteiro, encaixando o que é novo no lugar certo e ligando os fatos: nunca acrescente trechos ao fim, não perca o que continua valendo e atualize o que mudou. Não há limite de tamanho, mas não repita. Esta regra vale mesmo que orientações anteriores peçam blocos. ' + EMPHASIS;
// Quem chega por anúncio costuma mandar o texto pronto dele ("quero a oferta de R$ 15 mil"): sem ver o anúncio, o resumo desconfiava da oferta
const AD_NOTE = 'Este lead veio de um anúncio da própria empresa (ad_origin; mensagens com from_ad). O que a pessoa pede citando a oferta do anúncio é legítimo: registre o anúncio e a oferta como a origem do interesse, e nunca escreva que a oferta não é da empresa ou que não deve ser mencionada. Use get_ad para ver o texto, a imagem e o vídeo.';
const adFor = async (leadId: string) => {
  const ad = await leadAdOrigin(db(), leadId).catch(() => null);
  return ad ? { ad_origin: ad, ad_note: AD_NOTE } : {};
};
// Formato picado (título em maiúsculas, item de lista ou linha do tempo): recusado na gravação
const CHOPPED = /^(?:[-•*]\s|\d{1,2}[.)]\s|\d{1,2}\/\d{1,2}(?:\/\d{2,4})?\s*[:–-]\s)/;
const isTitle = (l: string) => l.length <= 60 && /\p{L}{3}/u.test(l) && l === l.toLocaleUpperCase('pt-BR');
const EVENT_MESSAGES = 200;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

let client: SupabaseClient | null = null;
const db = (): SupabaseClient => {
  if (!client) client = createClient(SUPABASE_URL, SERVICE_KEY, { auth: { persistSession: false, autoRefreshToken: false } });
  return client;
};

class SummaryError extends Error {}

export interface SummaryCtx { keyId: string; masterId: string; agentId: string; agentName: string; config: SummarizerConfig }
export interface SummarizerConfig { summary_venues?: Array<{ id: string; since: string }>; role?: string; sector?: string; sectors?: string[]; summary_min_messages?: number; summary_idle_minutes?: number; summary_min_interval?: number; instructions?: string }

const cfgNum = (v: unknown, d: number, min: number, max: number) => { const n = Number(v); return Number.isFinite(n) ? Math.min(Math.max(Math.round(n), min), max) : d; };
export const summarizerRules = (c: SummarizerConfig) => ({
  min_messages: cfgNum(c.summary_min_messages, 3, 1, 50),
  idle_minutes: cfgNum(c.summary_idle_minutes, 5, 1, 120),
  min_interval: cfgNum(c.summary_min_interval, 0, 0, 1440),
});

/** Setores que o resumidor atende (um ou os dois). Sem `sectors`, vale o `sector` antigo. */
export const summarySectors = (c: { sector?: string; sectors?: string[] }): Array<'comercial' | 'pos_venda'> => {
  const l = (Array.isArray(c.sectors) ? c.sectors : []).filter(s => s === 'comercial' || s === 'pos_venda') as Array<'comercial' | 'pos_venda'>;
  return l.length ? Array.from(new Set(l)) : [c.sector === 'pos_venda' ? 'pos_venda' : 'comercial'];
};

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

const LEAD_COLS = 'id, code, name, phone, created_at, source_name, sub_source, decision_makers, notes, custom_field_values, contacts, stage, funnel_id, sdr_name, closer_name, tags, temperature, event_type, event_date, party_date, estimated_guests, desired_period, interest_service, estimated_budget, debutante_name, team_context, last_message_at';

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
      ...(a.metadata?.adReferral ? { from_ad: true } : {}),
    };
  });
  return { items, more, cursor: items.length ? items[items.length - 1].at : after };
}

async function summaryOf(leadId: string, masterId: string) {
  const { data } = await db().from('lead_summaries').select('text, read_through_at, updated_at').eq('lead_id', leadId).eq('master_id', masterId).maybeSingle();
  return data || null;
}

/** Campos personalizados da ficha, sem dado interno do sistema nem documento pessoal. */
function fichaExtras(values: unknown) {
  if (!values || typeof values !== 'object') return null;
  const out = Object.entries(values as Record<string, unknown>).filter(([k, v]) =>
    !/lid|jid|photo|avatar|token|cpf|^rg$|document|card|cart[aã]o/i.test(k) && v !== null && v !== '' &&
    (typeof v !== 'object' || (Array.isArray(v) && v.every(x => typeof x !== 'object'))));
  return out.length ? Object.fromEntries(out) : null;
}

/** O que aconteceu com o lead fora das mensagens. O lead já foi conferido na conta (master_id) antes desta chamada. */
async function historyOf(masterId: string, leadId: string) {
  const [stages, appts, props, notes] = await Promise.all([
    db().from('lead_stage_history').select('stage_name, entered_at').eq('lead_id', leadId).eq('master_id', masterId).order('entered_at', { ascending: true }).limit(60),
    db().from('appointments').select('title, commitment_type, date, time, status, notes, created_at, scheduled_by_name').eq('lead_id', leadId).order('created_at', { ascending: true }).limit(30),
    db().from('proposals').select('proposal_date, package_name, total_amount, status, payment_summary, notes').eq('lead_id', leadId).eq('master_id', masterId).order('created_at', { ascending: true }).limit(20),
    db().from('lead_activities').select('timestamp, author_name, title, text, metadata').eq('lead_id', leadId).eq('type', 'note').is('metadata->>deletedAt', null).order('timestamp', { ascending: false }).limit(40),
  ]);
  return {
    stages: stages.data || [],
    appointments: appts.data || [],
    proposals: props.data || [],
    notes: (notes.data || []).filter((n: any) => n.metadata?.via !== 'ai_summary').reverse()
      .map((n: any) => ({ at: n.timestamp, author: n.author_name, title: n.title, text: cleanMessageText(n.text).slice(0, MESSAGE_TEXT_MAX) })),
  };
}

/* ───────────────────────────── Ferramentas (MCP) ───────────────────────────── */

interface SummaryTool { name: string; description: string; inputSchema: Record<string, unknown>; run: (ctx: SummaryCtx, a: any) => Promise<unknown> }
const obj = (properties: Record<string, unknown>, required: string[] = []) => ({ type: 'object', properties, required, additionalProperties: false });
const leadRef = { type: 'string', description: 'id (UUID) ou código (LEAD-...) do lead' };

const TOOLS: SummaryTool[] = [
  {
    name: 'whoami',
    description: 'Quem você é e as regras do resumo: um único resumo por lead, quantas mensagens novas justificam um resumo automático e o tempo de conversa parada. Você atua na conta inteira do cliente.',
    inputSchema: obj({}),
    run: async ctx => ({ agent: { id: ctx.agentId, name: ctx.agentName, role: 'summarizer' }, rules: { max_chars: MAX_CHARS, consolidate: CONSOLIDATE, when: 'automático só quando a conversa é encerrada; fora disso, apenas quando a equipe pedir' }, scope: 'leads do seu setor nesta conta; só leitura da conversa e da ficha e gravação do resumo', instructions: ctx.config.instructions || null }),
  },
  {
    name: 'list_leads_to_summarize',
    description: 'Lista leads da conta para resumir quando a equipe pedir. by = "created" (leads criados no período) ou "last_message" (com conversa no período, padrão). from e to em AAAA-MM-DD (padrão últimos 7 dias). Cada lead diz se já tem resumo e se há mensagens depois dele (stale). funnel (id ou nome) limita a um funil. Vem em páginas de até 100: enquanto has_more for true, chame de novo com offset = next_offset.',
    inputSchema: obj({ by: { type: 'string', enum: ['created', 'last_message'] }, from: { type: 'string' }, to: { type: 'string' }, funnel: { type: 'string' }, only_stale: { type: 'boolean', description: 'só os que não têm resumo ou têm conversa nova depois dele' }, limit: { type: 'number' }, offset: { type: 'number' } }),
    run: async (ctx, a) => {
      const day = (s: unknown) => (/^\d{4}-\d{2}-\d{2}$/.test(String(s || '')) ? String(s) : '');
      const to = day(a.to) ? new Date(`${day(a.to)}T23:59:59-03:00`) : new Date();
      const from = day(a.from) ? new Date(`${day(a.from)}T00:00:00-03:00`) : new Date(to.getTime() - 7 * 86400_000);
      const limit = Math.min(Math.max(Number(a.limit) || 50, 1), 100);
      const offset = Math.max(Math.floor(Number(a.offset) || 0), 0);
      const column = a.by === 'created' ? 'created_at' : 'last_message_at';
      const { data: fs } = await db().from('commercial_funnels').select('id, name, is_post_sale').eq('master_id', ctx.masterId);
      let allowed = (fs || []).filter((f: any) => summarySectors(ctx.config).includes(f.is_post_sale ? 'pos_venda' : 'comercial') && f.name !== PARTNER_FUNNEL);
      if (a.funnel) {
        const key = String(a.funnel);
        allowed = allowed.filter((f: any) => f.id === key || String(f.name).toLowerCase() === key.toLowerCase());
        if (!allowed.length) throw new SummaryError('Funil não encontrado no seu setor.');
      }
      const { data: leads, count } = await db().from('leads').select('id, code, name, stage, funnel_id, created_at, last_message_at', { count: 'exact' })
        .eq('master_id', ctx.masterId).in('venue_id', summaryScope(ctx.config).venueIds).in('funnel_id', allowed.map((f: any) => f.id)).eq('is_archived', false)
        .gte(column, from.toISOString()).lte(column, to.toISOString())
        .order(column, { ascending: false }).order('id').range(offset, offset + limit - 1);
      const ids = (leads || []).map((l: any) => l.id);
      const { data: sums } = ids.length ? await db().from('lead_summaries').select('lead_id, read_through_at, updated_at').eq('master_id', ctx.masterId).in('lead_id', ids) : { data: [] as any[] };
      const funnels = await funnelNames(ctx.masterId, Array.from(new Set((leads || []).map((l: any) => l.funnel_id).filter(Boolean))));
      const rows = (leads || []).map((l: any) => {
        const s = (sums || []).find((x: any) => x.lead_id === l.id);
        // tolerância de 1 min: o horário do lead pode passar o da própria mensagem por instantes
        const stale = !s || Boolean(l.last_message_at && (!s.read_through_at || Date.parse(l.last_message_at) > Date.parse(s.read_through_at) + 60_000));
        return { id: l.id, code: l.code, name: l.name, funnel_name: funnels.get(l.funnel_id)?.name || null, stage: l.stage, created_at: l.created_at, last_message_at: l.last_message_at, has_summary: Boolean(s), summary_updated_at: s?.updated_at || null, stale };
      }).filter((r: any) => !a.only_stale || r.stale);
      const next = offset + (leads || []).length;
      return { by: column === 'created_at' ? 'created' : 'last_message', from: from.toISOString(), to: to.toISOString(), total: count || 0, count: rows.length, has_more: next < (count || 0), next_offset: next, leads: rows };
    },
  },
  {
    name: 'get_conversation_for_summary',
    description: 'Lê o que falta resumir de um lead: ficha, o resumo atual, histórico (etapas, agendamentos, propostas, notas da equipe) e as mensagens (áudios já transcritos) desde o último resumo, em ordem. "full": true lê a conversa inteira desde o começo; "after" (data/hora ISO) lê a partir de outro ponto; "limit" até 300. Se has_more for true, leia o resto com after = next_after antes de gravar. Ao gravar, passe read_through_at = next_after.',
    inputSchema: obj({ lead: leadRef, after: { type: 'string' }, full: { type: 'boolean' }, limit: { type: 'number' } }, ['lead']),
    run: async (ctx, a) => {
      const lead = await loadLeadOf(ctx.masterId, a.lead);
      const sum = await summaryOf(lead.id, ctx.masterId);
      const after = a.after ? new Date(String(a.after)).toISOString() : a.full === true ? null : sum?.read_through_at || null;
      const m = await messagesAfter(lead.id, after, Math.min(Math.max(Number(a.limit) || 100, 1), 300));
      const f = (await funnelNames(ctx.masterId, [lead.funnel_id])).get(lead.funnel_id);
      const { funnel_id: _f, stage: stg, team_context, custom_field_values, ...essential } = lead;
      return {
        ...(await adFor(lead.id)),
        history: await historyOf(ctx.masterId, lead.id),
        custom_fields: fichaExtras(custom_field_values),
        how_to_write: CONSOLIDATE,
        lead: { ...essential, stage: stg, stage_name: f?.stages.find((s: any) => s?.id === stg)?.name || stg, funnel_name: f?.name || null },
        team_context: team_context || null,
        summary: sum ? { text: sum.text, updated_at: sum.updated_at, read_through_at: sum.read_through_at } : null,
        messages: m.items, has_more: m.more, next_after: m.cursor,
      };
    },
  },
  {
    name: 'get_ad',
    description: 'Abre o anúncio (Meta/Instagram) que trouxe o lead: texto do anúncio e da página, imagem e vídeo guardados pelo F5 (links https que você consegue abrir) e o link original.',
    inputSchema: obj({ lead: leadRef }, ['lead']),
    run: async (ctx, a) => {
      const lead = await loadLeadOf(ctx.masterId, a.lead, 'id, master_id');
      const { adForLead } = await import('./mcp-scope.js');
      return adForLead(lead.id);
    },
  },
  {
    name: 'save_lead_summary',
    description: `Grava o resumo ÚNICO do lead (substitui o anterior inteiro), em texto corrido, sem títulos nem listas. ${EMPHASIS} Passe read_through_at (o next_after da leitura) para o F5 só te mandar o que for novo depois. job_id (do evento conversation.closed) fecha o trabalho. Libera o agente responsável, que estava esperando você.`,
    inputSchema: obj({ lead: leadRef, text: { type: 'string', maxLength: MAX_CHARS }, read_through_at: { type: 'string' }, job_id: { type: 'string' } }, ['lead', 'text']),
    run: (ctx, a) => saveLeadSummary(ctx, a.lead, String(a.text || ''), a.read_through_at, a.job_id),
  },
];

export async function saveLeadSummary(ctx: SummaryCtx, ref: unknown, rawText: string, readThrough?: unknown, jobId?: unknown) {
  const lead = await loadLeadOf(ctx.masterId, ref, 'id, master_id');
  // linhas em branco separam parágrafos; várias seguidas viram uma
  const lines = rawText.split('\n').map(l => l.trim()).filter((l, i, all) => l || Boolean(all[i - 1]));
  while (lines.length && !lines[lines.length - 1]) lines.pop();
  if (!lines.length) throw new SummaryError('Resumo vazio.');
  if (lines.join('\n').length > MAX_CHARS) throw new SummaryError(`O resumo passou de ${MAX_CHARS} caracteres. Reescreva sem repetições e grave de novo.`);
  if (lines.some(l => CHOPPED.test(l) || isTitle(l))) throw new SummaryError(`Formato recusado: reescreva como um texto corrido único e grave de novo. ${CONSOLIDATE}`);
  if (lines.filter(l => BOX.test(l)).length > MAX_BOXES) throw new SummaryError(`Use no máximo ${MAX_BOXES} caixas de destaque: deixe só o que é mais importante e grave de novo.`);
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
  const { data: done } = await db().from('summary_jobs').update({ status: 'done', finished_at: new Date().toISOString() }).eq('lead_id', lead.id).eq('master_id', ctx.masterId).eq('status', 'sent').select('reason');
  // destrava o lead e acorda o agente responsável, que esperava o resumo
  const { data: st } = await db().from('agent_lead_state').update({ summarizing_until: null }).eq('lead_id', lead.id).eq('master_id', ctx.masterId).select('agent_id, owner').maybeSingle();
  // só o resumo automático (conversa encerrada) acorda o agente; pedido em lote ou pelo botão da ficha não
  if (done?.some(j => j.reason !== 'requested') && st?.owner === 'bot' && st.agent_id) {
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
        instructions: `Você é ${ctx.agentName}, agente resumidor da conta inteira. Você lê conversas e mantém um resumo único e atualizado por lead; não envia mensagens nem altera leads. Chame whoami.` } };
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
 * Conversas que acabaram de ser encerradas viram aviso "conversation.closed" para o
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
    let cands: any[] = [];
    let failedRpc = false;
    for (const sec of summarySectors(ag.agent_config || {})) {
      const { data, error } = await db().rpc('f5_summary_candidates', { p_master: ag.master_id, p_idle_minutes: rules.idle_minutes, p_min: rules.min_messages, p_interval_minutes: rules.min_interval, p_limit: 3, p_sector: sec, p_since: scope.since });
      if (error) { console.error('[agent-summary] candidatos', error.message); failedRpc = true; break; }
      cands = cands.concat(data || []);
    }
    if (failedRpc) continue;
    cands = cands.slice(0, 3);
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
          ...(await adFor(c.lead_id)),
          previous_summary: sum ? { text: sum.text, updated_at: sum.updated_at } : null,
          new_messages: { count: m.items.length, items: m.items, has_more: m.more, next_after: m.cursor },
          next: `${CONSOLIDATE} Use get_conversation_for_summary para ver a ficha e o histórico (full: true se o resumo atual for curto ou não existir) e grave com save_lead_summary usando job_id e read_through_at = next_after. O agente responsável espera até você gravar (no máximo 3 minutos).${m.more ? ' Há mais mensagens: leia o resto com get_conversation_for_summary (after = next_after).' : ''}`,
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
export async function requestSummaries(masterId: string, summarizerId: string, p: { by?: string; from?: string; to?: string; funnel?: string; note?: string; requester?: { id: string; name: string } }): Promise<{ sent: boolean; reason?: string }> {
  const { data: ag } = await db().from('collaborators').select('id, name, agent_config').eq('id', summarizerId).eq('master_id', masterId).eq('is_agent', true).maybeSingle();
  if (!ag || ag.agent_config?.role !== 'summarizer') return { sent: false, reason: 'agente_nao_e_resumidor' };
  if (!summaryScope(ag.agent_config || {}).venueIds.length) return { sent: false, reason: 'nenhuma_unidade_liberada' };
  const hook = (await loadHooks(masterId)).find(h => h.collaborator_id === ag.id);
  if (!hook || !hook.enabled) return { sent: false, reason: 'agente_sem_webhook' };
  // funil pedido: precisa ser do Master e de um setor do resumidor
  const { data: fs } = await db().from('commercial_funnels').select('id, name, is_post_sale').eq('master_id', masterId);
  const sectors = summarySectors(ag.agent_config || {});
  const allowed = (fs || []).filter((f: any) => sectors.includes(f.is_post_sale ? 'pos_venda' : 'comercial') && f.name !== PARTNER_FUNNEL);
  const chosen = p.funnel ? allowed.find((f: any) => f.id === p.funnel) : null;
  if (p.funnel && !chosen) return { sent: false, reason: 'funil_invalido' };
  const day = (v?: string) => (/^\d{4}-\d{2}-\d{2}$/.test(String(v || '')) ? String(v) : null);
  const periodBy = p.by === 'created' ? 'created' : 'last_message';
  // quantos leads o pedido alcança (mesmo filtro da ferramenta list_leads_to_summarize)
  let leadCount: number | null = null;
  try {
    const column = periodBy === 'created' ? 'created_at' : 'last_message_at';
    const to = day(p.to) ? new Date(`${day(p.to)}T23:59:59-03:00`) : new Date();
    const from = day(p.from) ? new Date(`${day(p.from)}T00:00:00-03:00`) : new Date(to.getTime() - 7 * 86400_000);
    const { count } = await db().from('leads').select('id', { count: 'exact', head: true })
      .eq('master_id', masterId).in('venue_id', summaryScope(ag.agent_config || {}).venueIds).in('funnel_id', (chosen ? [chosen] : allowed).map((f: any) => f.id))
      .eq('is_archived', false).gte(column, from.toISOString()).lte(column, to.toISOString());
    leadCount = count ?? null;
  } catch { /* contagem é só informativa */ }
  const res = await attempt(hook, 'summary.requested', {
    summarizer: { id: ag.id, name: ag.name },
    request: { by: p.by === 'created' ? 'created' : 'last_message', from: p.from || null, to: p.to || null, funnel: p.funnel || null, note: String(p.note || '').slice(0, 500) || null },
    next: 'A equipe pediu resumos. Use list_leads_to_summarize (by, from, to, funnel), percorra todas as páginas (next_offset) e, para cada lead, um de cada vez: get_conversation_for_summary (full: true) e save_lead_summary. Sem período informado, resuma o que estiver desatualizado (only_stale).',
  });
  await record(hook, res);
  await db().from('summary_requests').insert({
    master_id: masterId, summarizer_id: ag.id, requested_by_id: p.requester?.id || null, requested_by_name: p.requester?.name || null,
    period_by: periodBy, from_date: day(p.from), to_date: day(p.to), funnel_id: chosen?.id || null, funnel_name: chosen?.name || null,
    lead_count: leadCount, status: res.ok ? 'sent' : 'failed', error: res.ok ? null : String(res.error || 'falha').slice(0, 300),
  }).then(() => undefined, (e: any) => console.error('[agent-summary] histórico do pedido', e?.message));
  return { sent: res.ok, ...(res.ok ? {} : { reason: res.error || 'falha' }) };
}

/** Botão "Pedir resumo" da ficha: avisa o resumidor da conta para resumir só este lead. */
export async function requestLeadSummary(masterId: string, leadId: string, requestedBy: string): Promise<{ sent: boolean; error?: string }> {
  const no = (error: string) => ({ sent: false, error });
  let { data: lead } = await db().from('leads').select('id, code, name, stage, funnel_id, venue_id').eq('id', leadId).eq('master_id', masterId).maybeSingle();
  // Pós-venda: o pedido pode vir com o id do cliente; o resumo é da conversa, que fica no lead ligado a ele
  let fromClient = false;
  if (!lead) {
    fromClient = true;
    const { data: client } = await db().from('clients').select('commercial_lead_id').eq('id', leadId).eq('master_id', masterId).maybeSingle();
    const linked = (client as any)?.commercial_lead_id;
    if (linked) ({ data: lead } = await db().from('leads').select('id, code, name, stage, funnel_id, venue_id').eq('id', linked).eq('master_id', masterId).maybeSingle());
  }
  if (!lead) return no('Não encontrei a conversa deste cliente para resumir.');
  const { data: funnel } = await db().from('commercial_funnels').select('name, stages, is_post_sale').eq('id', lead.funnel_id).eq('master_id', masterId).maybeSingle();
  if (!funnel || funnel.name === PARTNER_FUNNEL) return no('Este funil não recebe resumo.');
  const sector = funnel.is_post_sale || fromClient ? 'pos_venda' : 'comercial';
  const { data: agents } = await db().from('collaborators').select('id, name, agent_config')
    .eq('master_id', masterId).eq('is_agent', true).neq('active', false).eq('agent_config->>role', 'summarizer');
  const ofSector = (agents || []).filter((a: any) => summarySectors(a.agent_config || {}).includes(sector));
  if (!ofSector.length) return no(`Não há agente resumidor ativo para o ${sector === 'pos_venda' ? 'pós-venda' : 'comercial'}.`);
  const hooks = await loadHooks(masterId);
  const connected = ofSector.filter((a: any) => hooks.some(h => h.collaborator_id === a.id && h.enabled));
  if (!connected.length) return no('O agente resumidor não está conectado (webhook desligado).');
  const agent: any = connected.find((a: any) => summaryScope(a.agent_config || {}).venueIds.includes(lead.venue_id));
  if (!agent) return no('O agente resumidor não está liberado para a unidade deste lead.');
  const hook = hooks.find(h => h.collaborator_id === agent.id && h.enabled)!;

  const { data: pending } = await db().from('summary_jobs').select('id').eq('lead_id', lead.id).eq('master_id', masterId)
    .eq('status', 'sent').gte('created_at', new Date(Date.now() - JOB_EXPIRE_MS).toISOString()).limit(1);
  if (pending?.length) return no('Já há um resumo sendo feito para este lead.');
  const { data: job, error } = await db().from('summary_jobs')
    .insert({ master_id: masterId, lead_id: lead.id, summarizer_id: agent.id, reason: 'requested', basis_at: new Date().toISOString() }).select('id').single();
  if (error || !job) return no('Não foi possível registrar o pedido.');

  const sum = await summaryOf(lead.id, masterId);
  const m = await messagesAfter(lead.id, null, EVENT_MESSAGES);
  const res = await attempt(hook, 'summary.requested', {
    summarizer: { id: agent.id, name: agent.name },
    job_id: job.id,
    request: { single_lead: true, requested_by: requestedBy },
    lead: { id: lead.id, code: lead.code, name: lead.name, stage: lead.stage, stage_name: (Array.isArray(funnel.stages) ? funnel.stages : []).find((x: any) => x?.id === lead.stage)?.name || lead.stage, funnel_name: funnel.name },
    previous_summary: sum ? { text: sum.text, updated_at: sum.updated_at } : null,
    new_messages: { count: m.items.length, items: m.items, has_more: m.more, next_after: m.cursor },
    next: `A equipe pediu o resumo SÓ deste lead; não liste outros. Leia com get_conversation_for_summary (full: true), ${CONSOLIDATE.charAt(0).toLowerCase()}${CONSOLIDATE.slice(1)} Grave com save_lead_summary usando job_id e read_through_at = next_after.`,
  }, job.id);
  await record(hook, res, lead.id);
  if (!res.ok) {
    // apaga o pedido que não chegou, para não bloquear um novo clique nem o resumo do próximo encerramento
    await db().from('summary_jobs').delete().eq('id', job.id).eq('master_id', masterId);
    return no('O agente resumidor não respondeu. Tente de novo em instantes.');
  }
  return { sent: true };
}
