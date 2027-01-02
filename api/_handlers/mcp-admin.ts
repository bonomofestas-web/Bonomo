import { requestSummaries, requestLeadSummary, summaryScope, summarizerRules, summarySectors } from './agent-summary.js';
import type { VercelRequest, VercelResponse } from '@vercel/node';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { randomBytes, randomUUID } from 'crypto';
import { ALL_SCOPES, hashKey, isUuid } from './mcp-scope.js';
import { encryptSecret, decryptSecret } from './agent-crypto.js';
import { validateWebhookUrl, generateWebhookSecret, sendPing, clearWebhookCache } from './agent-webhook.js';
import { deliverCatalogNotices } from './catalog-notify.js';
import { activateLead, publishFunnelRules, releaseAgentLeads, signalCommitmentRecovery } from './agent-queue.js';
import { campaignOp } from './followup-admin.js';
import { activeMasterId } from './require-user.js';

/**
 * /api/mcp?action=admin — gestão dos agentes de IA pela tela de Equipe (login do usuário, só Gerência/Master/Diretoria).
 * - A chave do F5 (f5_sk_...) é devolvida UMA única vez, na criação. O banco guarda só o hash.
 * - A chave de IA do cliente é cifrada aqui (AES-256-GCM, AI_KEYS_ENCRYPTION_KEY) e nunca volta ao navegador (só os 4 últimos).
 * - Tudo escopado pelo Master de quem chama.
 */

const SUPABASE_URL = process.env.VITE_SUPABASE_URL || '';
const SERVICE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY || '';
const MANAGER_ROLES = ['master', 'diretor', 'admin', 'gerencia'];
const AREAS = ['comercial', 'pos_venda'] as const;
const PROVIDERS = ['anthropic', 'openai', 'google'] as const;

const send = (res: VercelResponse, status: number, body: unknown) => {
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json');
  res.setHeader('Cache-Control', 'no-store');
  res.end(JSON.stringify(body));
};

let client: SupabaseClient | null = null;
const db = (): SupabaseClient => {
  if (!client) client = createClient(SUPABASE_URL, SERVICE_KEY, { auth: { persistSession: false, autoRefreshToken: false } });
  return client;
};

/* ───────────── Quem chama ───────────── */
async function resolveCaller(req: VercelRequest): Promise<{ id: string; name: string; masterId: string; isDev: boolean } | null> {
  const header = String(req.headers.authorization || '');
  const token = header.startsWith('Bearer ') ? header.slice(7).trim() : '';
  if (!token || token.startsWith('f5_sk_')) return null;
  const { data: auth } = await db().auth.getUser(token);
  const user = auth?.user;
  if (!user) return null;
  const email = (user.email || '').trim().toLowerCase();
  const { data: rows } = await db().from('collaborators')
    .select('id, name, role, master_id, is_dev, active, is_agent, permissions')
    .or(`id.eq.${user.id}${email ? `,email.eq.${email}` : ''}`)
    .limit(100);
  const space = await activeMasterId(token);
  const me = (rows || []).find((r: any) => !r.is_agent && r.active !== false && (r.master_id || r.id) === space && (MANAGER_ROLES.includes(String(r.role)) || r.is_dev
    // qualquer cargo do setor Diretoria (inclusive criado à mão) gerencia como diretor
    || (Array.isArray(r.permissions) && r.permissions.some((p: unknown) => String(p).startsWith('jobrole:diretoria:')))));
  if (!me) return null;
  const masterId = me.master_id || me.id;
  if (!isUuid(masterId)) return null;
  return { id: me.id, name: me.name, masterId, isDev: me.is_dev === true };
}

/** Admin da plataforma (Gestão), conferido no banco com o token de quem chama. */
/** Com acesso só de Suporte: apenas o que monta o avatar na conta do cliente. */
const SUPPORT_OPS = new Set(['list', 'account_structure', 'update_agent', 'create_key', 'update_key_scopes', 'revoke_key',
  'save_webhook', 'toggle_webhook', 'delete_webhook', 'test_webhook', 'save_ai_credential', 'test_ai_credential', 'revoke_ai_credential']);

async function resolvePlatformAdmin(req: VercelRequest, op: string): Promise<{ id: string; name: string } | null> {
  const header = String(req.headers.authorization || '');
  const token = header.startsWith('Bearer ') ? header.slice(7).trim() : '';
  const anon = process.env.VITE_SUPABASE_ANON_KEY || process.env.SUPABASE_ANON_KEY || '';
  if (!token || token.startsWith('f5_sk_') || !SUPABASE_URL || !anon) return null;
  const asUser = createClient(SUPABASE_URL, anon, { global: { headers: { Authorization: `Bearer ${token}` } }, auth: { autoRefreshToken: false, persistSession: false } });
  const { data: full } = await asUser.rpc('f5_is_platform_admin');
  if (full !== true) {
    if (!SUPPORT_OPS.has(op)) return null;
    const { data: support } = await asUser.rpc('f5_platform_can', { p_area: 'support' });
    if (support !== true) return null;
  }
  const { data: auth } = await db().auth.getUser(token);
  const email = (auth?.user?.email || '').trim().toLowerCase();
  const { data: me } = await db().from('collaborators').select('id, name').eq('email', email).limit(1).maybeSingle();
  return { id: String((me as any)?.id || auth?.user?.id || ''), name: String((me as any)?.name || 'Equipe F5') };
}

/** Qualquer pessoa ativa da equipe (não agente), com o Master dela. */
async function resolveMember(req: VercelRequest): Promise<{ id: string; name: string; masterId: string } | null> {
  const header = String(req.headers.authorization || '');
  const token = header.startsWith('Bearer ') ? header.slice(7).trim() : '';
  if (!token || token.startsWith('f5_sk_')) return null;
  const { data: auth } = await db().auth.getUser(token);
  const user = auth?.user;
  if (!user) return null;
  const email = (user.email || '').trim().toLowerCase();
  const { data: rows } = await db().from('collaborators')
    .select('id, name, master_id, active, is_agent')
    .or(`id.eq.${user.id}${email ? `,email.eq.${email}` : ''}`)
    .limit(100);
  const space = await activeMasterId(token);
  const me = (rows || []).find((r: any) => !r.is_agent && r.active !== false && (r.master_id || r.id) === space);
  if (!me) return null;
  const masterId = me.master_id || me.id;
  return isUuid(masterId) ? { id: me.id, name: me.name, masterId } : null;
}

async function loadFunnel(masterId: string, funnelId: string) {
  if (!isUuid(funnelId)) return null;
  const { data } = await db().from('commercial_funnels')
    .select('id, name, venue_id, is_post_sale, allowed_collaborator_ids')
    .eq('id', funnelId).eq('master_id', masterId).maybeSingle();
  return data;
}

async function loadAgent(masterId: string, agentId: string) {
  if (!isUuid(agentId)) return null;
  const { data } = await db().from('collaborators')
    .select('id, name, role, venue_id, agent_funnel_ids, agent_config, active')
    .eq('id', agentId).eq('master_id', masterId).eq('is_agent', true).maybeSingle();
  return data;
}

/** Mantém o acesso do agente exatamente nos funis dele: sai dos demais da conta e entra nos escolhidos. */
async function syncFunnelMembership(masterId: string, agentId: string, funnelIds: string[]) {
  const { data: funnels } = await db().from('commercial_funnels').select('id, allowed_collaborator_ids')
    .eq('master_id', masterId).contains('allowed_collaborator_ids', [agentId]);
  for (const f of funnels || []) {
    if (funnelIds.includes(f.id)) continue;
    await db().from('commercial_funnels')
      .update({ allowed_collaborator_ids: (f.allowed_collaborator_ids || []).filter((id: string) => id !== agentId) })
      .eq('id', f.id).eq('master_id', masterId);
  }
  for (const funnelId of funnelIds) {
    const target = await loadFunnel(masterId, funnelId);
    // funil aberto (lista vazia) continua aberto: incluir o agente o fecharia para a equipe
    if (target?.allowed_collaborator_ids?.length && !target.allowed_collaborator_ids.includes(agentId)) {
      await db().from('commercial_funnels')
        .update({ allowed_collaborator_ids: [...(target.allowed_collaborator_ids || []), agentId] })
        .eq('id', funnelId).eq('master_id', masterId);
    }
  }
}

/** Funis pedidos para um agente: todos da conta, da área e de UMA mesma unidade. */
async function loadAgentFunnels(masterId: string, body: any, area: string): Promise<{ funnels: any[] } | { error: string }> {
  const ids: string[] = Array.from(new Set((Array.isArray(body.funnelIds) ? body.funnelIds : [body.funnelId]).filter(isUuid)));
  if (ids.length === 0 || ids.length > 30) return { error: 'Escolha ao menos um funil.' };
  const funnels: any[] = [];
  for (const id of ids) {
    const f = await loadFunnel(masterId, id);
    if (!f) return { error: 'Funil não encontrado nesta conta.' };
    if ((area === 'pos_venda') !== Boolean(f.is_post_sale)) return { error: 'O funil escolhido não é da área do agente.' };
    funnels.push(f);
  }
  if (new Set(funnels.map(f => String(f.venue_id || ''))).size > 1) return { error: 'Todos os funis do agente precisam ser da mesma unidade.' };
  return { funnels };
}

/** Só endereço de imagem (nunca base64 no banco). */
const cleanAvatar = (v: unknown) => (typeof v === 'string' && /^(https?:\/\/|\/)[^\s]{1,600}$/.test(v) ? v : null);

const cleanConfig = (b: any, prev: any = {}) => ({
  ...prev,
  ...(b.instructions !== undefined ? { instructions: String(b.instructions || '').slice(0, 60_000) } : {}),
  // via API: informações da empresa que o F5 entrega ao modelo (preços, endereço, pacotes, regras)
  ...(b.companyInfo !== undefined ? { company_info: String(b.companyInfo || '').slice(0, 200_000) } : {}),
  // assistente: passo em que parou (o "Continuar configuração" reabre ali)
  // via API: permissões das ferramentas (no "via saída" elas ficam na chave do F5)
  ...(Array.isArray(b.toolScopes) ? { tool_scopes: b.toolScopes.filter((s: unknown) => (ALL_SCOPES as readonly string[]).includes(String(s))) } : {}),
  ...(b.wizardStep !== undefined ? { wizard_step: Math.min(Math.max(Number(b.wizardStep) || 0, 0), 10) } : {}),
  ...(b.maxMessagesPerHour !== undefined ? { max_messages_per_hour: Math.min(Math.max(Number(b.maxMessagesPerHour) || 30, 1), 500) } : {}),
  // setup_pending: criado pelo assistente e ainda não ativado (a tela oferece continuar)
  ...(b.setupPending !== undefined ? { setup_pending: Boolean(b.setupPending) } : {}),
  // 'external' = ferramenta do cliente (MCP + webhook); 'internal' = o F5 roda o bot (via API)
  ...(b.mode === 'external' || b.mode === 'internal' ? { mode: b.mode } : {}),
  // agente resumidor (conta inteira): quando o F5 chama e quanto vale um resumo novo
  ...(Array.isArray(b.sectors) && b.sectors.some((s: unknown) => s === 'comercial' || s === 'pos_venda')
    ? (() => { const l = Array.from(new Set(b.sectors.filter((s: unknown) => s === 'comercial' || s === 'pos_venda'))); return { sectors: l, sector: l[0] }; })()
    : b.sector === 'comercial' || b.sector === 'pos_venda' ? { sector: b.sector, sectors: [b.sector] } : {}),
  ...(b.summaryMinMessages !== undefined ? { summary_min_messages: Math.min(Math.max(Number(b.summaryMinMessages) || 3, 1), 50) } : {}),
  ...(b.summaryIdleMinutes !== undefined ? { summary_idle_minutes: Math.min(Math.max(Number(b.summaryIdleMinutes) || 5, 1), 120) } : {}),
  ...(b.summaryMinInterval !== undefined ? { summary_min_interval: Math.min(Math.max(Number(b.summaryMinInterval) || 0, 0), 1440) } : {}),
});

async function assignFunnelLeads(masterId: string, funnelId: string) {
  if (!isUuid(funnelId)) return;
  const { error } = await db().rpc('f5_agent_assign_funnel', { p_master: masterId, p_funnel: funnelId });
  if (error) console.error('[mcp-admin] assign funnel', error.message);
}

export default async function mcpAdmin(req: VercelRequest, res: VercelResponse) {
  if (req.method !== 'POST') return send(res, 405, { error: 'Use POST.' });
  if (!SUPABASE_URL || !SERVICE_KEY) return send(res, 500, { error: 'Servidor sem configuração do banco.' });
  const b: any = (typeof req.body === 'string' ? JSON.parse(req.body || '{}') : req.body) || {};
  // Lead ativado para o agente: quem pode interferir no agente do funil (regra do funil) põe o lead na fila dele
  if (String(b.op || '') === 'agent_reactivated') {
    const member = await resolveMember(req);
    if (!member) return send(res, 403, { error: 'Sessão inválida.' });
    if (!isUuid(String(b.lead_id || ''))) return send(res, 400, { error: 'lead_id inválido.' });
    const { data: lead } = await db().from('leads').select('funnel_id').eq('id', String(b.lead_id)).eq('master_id', member.masterId).maybeSingle();
    if (!lead) return send(res, 404, { error: 'Lead não encontrado.' });
    const { data: can } = await db().rpc('f5_agent_can_intervene', { p_collab: member.id, p_funnel: lead.funnel_id });
    if (!can) return send(res, 403, { error: 'Você não pode interferir no agente deste funil.' });
    const out = await activateLead({ masterId: member.masterId, leadId: String(b.lead_id), by: { id: member.id, name: member.name } });
    return send(res, 200, out);
  }
  // Compromisso cancelado / não compareceu (feito por uma pessoa): o agente dono do lead recebe o sinal de recuperação
  if (String(b.op || '') === 'commitment_closed') {
    const member = await resolveMember(req);
    if (!member) return send(res, 403, { error: 'Sessão inválida.' });
    if (!isUuid(String(b.lead_id || ''))) return send(res, 400, { error: 'lead_id inválido.' });
    const { data: lead } = await db().from('leads').select('id').eq('id', String(b.lead_id)).eq('master_id', member.masterId).maybeSingle();
    if (!lead) return send(res, 404, { error: 'Lead não encontrado.' });
    return send(res, 200, await signalCommitmentRecovery({ masterId: member.masterId, leadId: String(b.lead_id) }));
  }
  // item do catálogo salvo: entrega o aviso aos avatares agora (o agendador repete o que falhar)
  if (String(b.op || '') === 'catalog_notify') {
    const member = await resolveMember(req);
    if (!member) return send(res, 403, { error: 'Sessão inválida.' });
    if (!isUuid(String(b.item_id || ''))) return send(res, 400, { error: 'item_id inválido.' });
    return send(res, 200, { sent: await deliverCatalogNotices({ masterId: member.masterId, itemId: String(b.item_id) }) });
  }
  // conversa com o agente: qualquer pessoa da conta chega aqui; quem confere o acesso liberado é o próprio chat
  if (['agent_chat_send', 'agent_chat_close'].includes(String(b.op || ''))) {
    const member = await resolveMember(req);
    if (!member) return send(res, 403, { error: 'Sessão inválida.' });
    const out = await campaignOp(String(b.op), b, member);
    return send(res, out.status, out.body);
  }
  // botão "Pedir resumo" da ficha: qualquer pessoa da conta; o lead precisa ser da conta dela e nada é devolvido
  if (String(b.op || '') === 'request_lead_summary') {
    const member = await resolveMember(req);
    if (!member) return send(res, 403, { error: 'Sessão inválida.' });
    if (!isUuid(String(b.leadId || ''))) return send(res, 400, { error: 'Lead inválido.' });
    const out = await requestLeadSummary(member.masterId, String(b.leadId), member.name);
    return send(res, out.sent ? 200 : 400, out);
  }
  let caller = await resolveCaller(req);
  // Gestão configurando o avatar NA conta do cliente: só admin da plataforma; tudo é gravado com o master_id do cliente
  if (b.asMaster !== undefined && b.asMaster !== null && b.asMaster !== '') {
    if (!isUuid(String(b.asMaster))) return send(res, 400, { error: 'Conta inválida.' });
    const admin = await resolvePlatformAdmin(req, String(b.op || ''));
    if (!admin) return send(res, 403, { error: 'Somente a Gestão configura avatares em contas de clientes.' });
    caller = { id: admin.id, name: admin.name, masterId: String(b.asMaster), isDev: true };
  }
  if (!caller) return send(res, 403, { error: 'Somente Gerência, Diretoria ou Master gerenciam Avatares de IA.' });
  const m = caller.masterId;
  if (String(b.op || '').startsWith('campaign_') || String(b.op || '').startsWith('agent_chat_')) {
    const out = await campaignOp(String(b.op), b, caller);
    return send(res, out.status, out.body);
  }

  try {
    switch (String(b.op || '')) {
      case 'funnel_rules_publish': {
        if (!isUuid(String(b.funnel_id || ''))) return send(res, 400, { error: 'funnel_id inválido.' });
        if (!(await loadFunnel(m, String(b.funnel_id)))) return send(res, 404, { error: 'Funil não encontrado.' });
        return send(res, 200, await publishFunnelRules(m, String(b.funnel_id)));
      }
      case 'account_structure': {
        const [{ data: venues }, { data: funnels }] = await Promise.all([
          db().from('venues').select('id, name').eq('master_id', m).order('name'),
          db().from('commercial_funnels').select('id, name, venue_id, is_post_sale').eq('master_id', m).order('name'),
        ]);
        return send(res, 200, { venues: venues || [], funnels: funnels || [] });
      }

      case 'list': {
        await db().rpc('f5_ensure_summarizer', { p_master: m }); // conta nova também já tem o resumidor
        const { data: agents } = await db().from('collaborators')
          .select('id, name, role, active, agent_funnel_id, agent_funnel_ids, venue_id, agent_config, created_at, updated_at, avatar_url')
          .eq('master_id', m).eq('is_agent', true).order('created_at', { ascending: true });
        const ids = (agents || []).map((a: any) => a.id);
        const [{ data: keys }, { data: creds }, { data: hooks }] = ids.length ? await Promise.all([
          db().from('collaborator_api_keys').select('id, collaborator_id, name, key_prefix, scopes, created_at, last_used_at, revoked_at')
            .eq('master_id', m).in('collaborator_id', ids).order('created_at', { ascending: false }),
          db().from('agent_ai_credentials').select('id, collaborator_id, provider, model, key_last4, created_at')
            .eq('master_id', m).in('collaborator_id', ids).is('revoked_at', null),
          // Sem o segredo cifrado: só estado e os 4 últimos dígitos
          db().from('agent_webhooks').select('collaborator_id, url, enabled, secret_last4, consecutive_failures, last_status, last_delivery_at, last_error')
            .eq('master_id', m).in('collaborator_id', ids),
        ]) : [{ data: [] }, { data: [] }, { data: [] }] as any;
        return send(res, 200, {
          scopes: ALL_SCOPES,
          agents: (agents || []).map((a: any) => ({
            ...a,
            keys: (keys || []).filter((k: any) => k.collaborator_id === a.id),
            aiCredential: (creds || []).find((c: any) => c.collaborator_id === a.id) || null,
            webhook: (hooks || []).find((h: any) => h.collaborator_id === a.id) || null,
          })),
        });
      }

      case 'create_agent': {
        const name = String(b.name || '').trim().slice(0, 80);
        // Agente resumidor: vale para a conta inteira, não tem funil nem lead próprio
        if (b.summarizer === true) {
          if (!caller.isDev) return send(res, 403, { error: 'Os agentes do sistema são fornecidos e configurados pela equipe do F5.' });
          if (!name) return send(res, 400, { error: 'Informe o nome do agente.' });
          const sid = randomUUID();
          const { error: sErr } = await db().from('collaborators').insert({
            id: sid, email: `agente-${sid}@agentes.f5system.local`, name, role: 'comercial', master_id: m, venue_ids: [],
            active: b.active !== false, is_first_access: false, is_agent: true, agent_funnel_ids: [],
            agent_config: { ...cleanConfig(b), role: 'summarizer' }, avatar_url: cleanAvatar(b.avatarUrl), permissions: [], department: 'comercial',
          });
          if (sErr) return send(res, 400, { error: `Não foi possível criar o agente resumidor: ${sErr.message}` });
          clearWebhookCache(m);
          return send(res, 200, { id: sid });
        }
        const { data: planRow } = await db().from('saas_accounts').select('plan_id, saas_plans(code)').eq('master_id', m).maybeSingle();
        if ((planRow as any)?.saas_plans?.code !== 'fundador') return send(res, 403, { error: 'Somente contas RED podem criar agentes personalizados.' });
        const area = String(b.area || '');
        if (!name) return send(res, 400, { error: 'Informe o nome do agente.' });
        if (!AREAS.includes(area as any)) return send(res, 400, { error: 'Área deve ser Comercial ou Pós-venda.' });
        const picked = await loadAgentFunnels(m, b, area);
        if ('error' in picked) return send(res, 400, { error: picked.error });
        const funnel = picked.funnels[0];
        const funnelIds: string[] = picked.funnels.map(f => f.id);
        const id = randomUUID();
        const { error } = await db().from('collaborators').insert({
          id,
          email: `agente-${id}@agentes.f5system.local`,
          name,
          role: area,
          master_id: m,
          venue_id: funnel.venue_id || null,
          venue_ids: funnel.venue_id ? [funnel.venue_id] : [],
          // O assistente cria desligado e só liga no último passo
          active: b.active !== false,
          is_first_access: false,
          is_agent: true,
          agent_funnel_id: funnel.id,
          agent_funnel_ids: funnelIds,
          agent_config: cleanConfig({ ...b, setupPending: b.active === false }),
          avatar_url: cleanAvatar(b.avatarUrl),
          permissions: [`dept:${area}`, `sector:${area}`],
          department: area,
        });
        if (error) return send(res, 400, { error: `Não foi possível criar o agente: ${error.message}` });
        await syncFunnelMembership(m, id, funnelIds);
        clearWebhookCache(m);
        if (b.active !== false) for (const f of funnelIds) await assignFunnelLeads(m, f);
        return send(res, 200, { id });
      }

      case 'request_summaries': {
        const out = await requestSummaries(m, String(b.agentId || ''), { by: b.by, from: b.from, to: b.to, funnel: b.funnel, note: b.note, requester: { id: caller.id, name: caller.name } });
        return send(res, out.sent ? 200 : 400, out.sent ? out : { error: out.reason === 'funil_invalido' ? 'Este funil não é do setor do resumidor.' : out.reason === 'agente_sem_webhook' ? 'O agente resumidor ainda não tem webhook ativo.' : 'Não foi possível pedir os resumos.' });
      }

      case 'update_agent': {
        const agent = await loadAgent(m, b.agentId);
        if (!agent) return send(res, 404, { error: 'Agente não encontrado.' });
        // Agente do sistema: quem liga e desliga é a equipe do F5
        if (agent.agent_config?.role === 'summarizer' && b.active !== undefined && Boolean(b.active) !== Boolean(agent.active) && !caller.isDev) {
          return send(res, 403, { error: 'O status deste agente é definido pela equipe do F5.' });
        }
        // Avatar entregue pela Gestão: o cliente só liga depois que a equipe marcar como configurado
        if (b.active === true && !agent.active) {
          const { data: prep } = await db().from('account_avatars').select('status, released_at').eq('agent_id', b.agentId).eq('master_id', m).maybeSingle();
          if (prep && (prep as any).status !== 'configurado') return send(res, 403, { error: 'Este avatar ainda está sendo configurado pela equipe do F5.' });
          // A Gestão liga o avatar ao enviar para treinamento (sem funil ele não atende ninguém; só conversa com a equipe)
          if (prep && !(prep as any).released_at && !caller.isDev) return send(res, 403, { error: 'Converse com o avatar e libere-o quando ele avisar que está pronto.' });
        }
        const patch: Record<string, unknown> = { agent_config: cleanConfig({ ...b, ...(b.active === true ? { setupPending: false } : {}) }, agent.agent_config || {}), updated_at: new Date().toISOString() };
        // resumidor: unidades liberadas. Unidade nova ou agente reativado só resume conversas dali em diante (nunca o passado).
        if (agent.agent_config?.role === 'summarizer' && (Array.isArray(b.summaryVenueIds) || (b.active === true && !agent.active))) {
          const prevScope = summaryScope(agent.agent_config || {});
          const wanted: string[] = Array.isArray(b.summaryVenueIds) ? b.summaryVenueIds.map(String) : prevScope.venueIds;
          const { data: vs } = wanted.length ? await db().from('venues').select('id').eq('master_id', m).in('id', wanted) : { data: [] as any[] };
          const nowIso = new Date().toISOString();
          const reset = b.active === true && !agent.active;
          (patch.agent_config as any).summary_venues = (vs || []).map((v: any) => ({ id: v.id, since: !reset && prevScope.since[v.id] ? prevScope.since[v.id] : nowIso }));
        }
        // Avatar padrão entregue pela Gestão: a foto é do modelo e o cliente não troca (o nome ele pode mudar)
        if (b.avatarUrl !== undefined) {
          const { data: tied } = await db().from('account_avatars').select('id').eq('agent_id', b.agentId).eq('master_id', m).eq('is_custom', false).maybeSingle();
          if (!tied) patch.avatar_url = cleanAvatar(b.avatarUrl);
        }
        if (b.name !== undefined && String(b.name).trim()) patch.name = String(b.name).trim().slice(0, 80);
        if (b.active !== undefined) patch.active = Boolean(b.active);
        // troca de área (só no assistente, antes de ativar): exige um funil da nova área
        const newArea = b.area !== undefined && AREAS.includes(b.area) && b.area !== agent.role ? String(b.area) : null;
        if (newArea) {
          if (agent.active) return send(res, 400, { error: 'Desative o agente antes de trocar a área.' });
          if (!b.funnelId && !b.funnelIds?.length) return send(res, 400, { error: 'Escolha um funil da nova área.' });
          patch.role = newArea;
          patch.department = newArea;
          patch.permissions = [`dept:${newArea}`, `sector:${newArea}`];
        }
        const targetArea = newArea || agent.role;
        const before: string[] = agent.agent_funnel_ids || [];
        let after: string[] = before;
        if (b.funnelIds !== undefined || b.funnelId !== undefined) {
          const picked = await loadAgentFunnels(m, b, targetArea);
          if ('error' in picked) return send(res, 400, { error: picked.error });
          const ids: string[] = picked.funnels.map(f => f.id);
          const venue = picked.funnels[0].venue_id || null;
          if (newArea || ids.join() !== before.join()) {
            if (agent.active && String(venue || '') !== String(agent.venue_id || '')) return send(res, 400, { error: 'Desative o agente antes de trocar de unidade.' });
            after = ids;
            patch.agent_funnel_ids = ids;
            patch.agent_funnel_id = ids[0];
            patch.venue_id = venue;
            patch.venue_ids = venue ? [venue] : [];
          }
        }
        // Limite do plano: quantos funis cada avatar pode atender (ausente = sem limite)
        if (after.length > before.length && agent.agent_config?.role !== 'summarizer' && !caller.isDev) {
          const { data: ent } = await db().rpc('f5_entitlements', { p_master: m });
          const lim = Number((ent as any)?.limits?.avatar_funnels);
          if (Number.isFinite(lim) && lim > 0 && after.length > lim) return send(res, 403, { error: `O seu plano permite ${lim} ${lim === 1 ? 'funil' : 'funis'} por avatar. Faça um upgrade ou fale com a equipe do F5 para ampliar.` });
        }
        const { error } = await db().from('collaborators').update(patch).eq('id', agent.id).eq('master_id', m).eq('is_agent', true);
        if (error) return send(res, 400, { error: error.message });
        const added = after.filter(f => !before.includes(f));
        const removed = before.filter(f => !after.includes(f));
        if (patch.agent_funnel_ids) await syncFunnelMembership(m, agent.id, after);
        // Bot desativado: todos os clientes vão para humano. Funil removido: só os clientes dele.
        if (b.active === false) await releaseAgentLeads(m, agent.id, 'bot_fora');
        else if (removed.length) {
          const { data: states } = await db().from('agent_lead_state').select('lead_id').eq('master_id', m).eq('agent_id', agent.id).limit(2000);
          const ids = (states || []).map((x: any) => x.lead_id);
          const { data: gone } = ids.length ? await db().from('leads').select('id').eq('master_id', m).in('id', ids).in('funnel_id', removed) : { data: [] as any[] };
          await releaseAgentLeads(m, agent.id, 'bot_fora', (gone || []).map((x: any) => x.id));
        }
        clearWebhookCache(m);
        // Ao ligar (ou ganhar funil já ligado): clientes sem vínculo entram (quem é atendido por pessoa começa com a pessoa)
        const isActive = b.active === true || (b.active === undefined && agent.active);
        if (isActive) for (const f of (b.active === true ? after : added)) await assignFunnelLeads(m, f);
        return send(res, 200, { ok: true });
      }

      case 'remove_funnel': {
        // Tira o agente de UM funil (o X da Equipe do funil). Pode ficar sem funil nenhum: aí ele só para de atender.
        const agent = await loadAgent(m, b.agentId);
        if (!agent) return send(res, 404, { error: 'Agente não encontrado.' });
        if (!isUuid(b.funnelId)) return send(res, 400, { error: 'Funil inválido.' });
        const { data: funnel } = await db().from('commercial_funnels').select('id, venue_distribution_config').eq('id', b.funnelId).eq('master_id', m).maybeSingle();
        if (!funnel) return send(res, 404, { error: 'Funil não encontrado nesta conta.' });
        const before: string[] = agent.agent_funnel_ids || [];
        if (!before.includes(funnel.id)) return send(res, 200, { ok: true });
        const after = before.filter(f => f !== funnel.id);
        const { error } = await db().from('collaborators')
          .update({ agent_funnel_ids: after, agent_funnel_id: after[0] || null, updated_at: new Date().toISOString() })
          .eq('id', agent.id).eq('master_id', m).eq('is_agent', true);
        if (error) return send(res, 400, { error: error.message });
        await syncFunnelMembership(m, agent.id, after);
        // sai também da fila de atendimento de cada unidade deste funil
        if (funnel.venue_distribution_config) {
          const config = Object.fromEntries(Object.entries(funnel.venue_distribution_config as Record<string, any>).map(([venueId, cfg]) => {
            const { [agent.id]: _gone, ...owners } = cfg?.agentOwners || {};
            return [venueId, { ...cfg, ...(cfg?.queue ? { queue: cfg.queue.filter((x: string) => x !== agent.id) } : {}), ...(cfg?.agentOwners ? { agentOwners: owners } : {}) }];
          }));
          await db().from('commercial_funnels').update({ venue_distribution_config: config }).eq('id', funnel.id).eq('master_id', m);
        }
        // clientes deste funil que estavam com o agente voltam para a equipe
        for (let from = 0; ; from += 200) {
          const { data: states } = await db().from('agent_lead_state').select('lead_id')
            .eq('master_id', m).eq('agent_id', agent.id).order('lead_id').range(from, from + 199);
          if (!states?.length) break;
          const { data: gone } = await db().from('leads').select('id').eq('master_id', m).eq('funnel_id', funnel.id).in('id', states.map((x: any) => x.lead_id));
          await releaseAgentLeads(m, agent.id, 'bot_fora', (gone || []).map((x: any) => x.id));
          if (states.length < 200) break;
        }
        clearWebhookCache(m);
        return send(res, 200, { ok: true });
      }

      case 'update_key_scopes': {
        if (!isUuid(b.keyId)) return send(res, 400, { error: 'Chave inválida.' });
        const scopes = (Array.isArray(b.scopes) ? b.scopes : []).filter((s: string) => (ALL_SCOPES as readonly string[]).includes(s));
        if (scopes.length === 0) return send(res, 400, { error: 'Escolha ao menos uma permissão.' });
        const { error } = await db().from('collaborator_api_keys').update({ scopes }).eq('id', b.keyId).eq('master_id', m).is('revoked_at', null);
        if (error) return send(res, 400, { error: error.message });
        return send(res, 200, { ok: true });
      }

      case 'operation': {
        // Esteira do bot: quem ele atende agora, a fila, quem espera resposta do cliente, quem está com a equipe,
        // as últimas ações e os números do dia. Tudo filtrado pelo Master e pelo agente.
        const agent = await loadAgent(m, b.agentId);
        if (!agent) return send(res, 404, { error: 'Agente não encontrado.' });
        const dayStart = new Date(Date.now() - 24 * 3600_000).toISOString();
        const [{ data: queue }, { data: states }, { data: recent }, { data: agentFunnels }] = await Promise.all([
          db().from('agent_queue').select('lead_id, status, first_message_at, started_at').eq('master_id', m).eq('agent_id', agent.id).in('status', ['queued', 'active']).order('first_message_at').limit(100),
          db().from('agent_lead_state').select('lead_id, owner, state, reason, since, updated_at').eq('master_id', m).eq('agent_id', agent.id).order('updated_at', { ascending: false }).limit(300),
          db().from('agent_audit_log').select('tool, result_status, error, lead_id, created_at').eq('master_id', m).eq('collaborator_id', agent.id)
            .not('tool', 'in', '(whoami,list_leads,count_leads,list_team)').order('created_at', { ascending: false }).limit(40),
          agent.agent_funnel_ids?.length ? db().from('commercial_funnels').select('stages').in('id', agent.agent_funnel_ids).eq('master_id', m) : Promise.resolve({ data: [] } as any),
        ]);
        const ids = Array.from(new Set([...(queue || []), ...(states || []), ...(recent || [])].map((x: any) => x.lead_id).filter(isUuid)));
        const { data: leads } = ids.length
          ? await db().from('leads').select('id, name, code, phone, stage, unread_count, last_message_text, last_message_at, last_message_direction').eq('master_id', m).in('id', ids)
          : { data: [] } as any;
        const stages: any[] = (agentFunnels || []).flatMap((f: any) => (Array.isArray(f.stages) ? f.stages : []));
        const info = (id: string) => {
          const l = (leads || []).find((x: any) => x.id === id);
          return {
            lead_name: l?.name || 'Lead', lead_code: l?.code || null, phone: l?.phone || null,
            stage_name: stages.find(st => st?.id === l?.stage)?.name || l?.stage || null,
            unread_count: l?.unread_count ?? 0, last_message_text: l?.last_message_text ? String(l.last_message_text).slice(0, 140) : null,
            last_message_at: l?.last_message_at || null, last_message_direction: l?.last_message_direction || null,
          };
        };
        // números de 24 h direto do banco (a lista "recent" é só a vitrine)
        const countTool = async (tools: string[]) => {
          const { count: c } = await db().from('agent_audit_log').select('id', { count: 'exact', head: true }).eq('master_id', m).eq('collaborator_id', agent.id)
            .in('tool', tools).eq('result_status', 'ok').gte('created_at', dayStart);
          return c || 0;
        };
        const [sent, booked, handoffs] = await Promise.all([
          countTool(['send_whatsapp_text', 'send_whatsapp_media', 'send_whatsapp_interactive']), countTool(['book_appointment']), countTool(['handoff_to_human']),
        ]);
        return send(res, 200, {
          queue: (queue || []).map((q: any) => ({ ...q, ...info(q.lead_id) })),
          leads: (states || []).map((st: any) => ({ ...st, ...info(st.lead_id) })),
          recent: (recent || []).map((r: any) => ({ ...r, lead_name: r.lead_id ? info(r.lead_id).lead_name : null })),
          stats: { sent_24h: sent, booked_24h: booked, handoffs_24h: handoffs, with_bot: (states || []).filter((x: any) => x.owner === 'bot').length },
        });
      }

      case 'create_key': {
        const agent = await loadAgent(m, b.agentId);
        if (!agent) return send(res, 404, { error: 'Agente não encontrado.' });
        const scopes = (agent as any).agent_config?.role === 'summarizer' ? ['leads:read'] : (Array.isArray(b.scopes) ? b.scopes : []).filter((s: string) => (ALL_SCOPES as readonly string[]).includes(s));
        if (scopes.length === 0) return send(res, 400, { error: 'Escolha ao menos uma permissão.' });
        const raw = `f5_sk_${randomBytes(32).toString('base64url')}`;
        const { data, error } = await db().from('collaborator_api_keys').insert({
          master_id: m,
          collaborator_id: agent.id,
          name: String(b.name || 'Chave').trim().slice(0, 60) || 'Chave',
          key_prefix: raw.slice(0, 12),
          key_hash: hashKey(raw),
          scopes,
          created_by: caller.id,
          expires_at: b.expiresAt && !Number.isNaN(Date.parse(b.expiresAt)) ? new Date(b.expiresAt).toISOString() : null,
        }).select('id').single();
        if (error) return send(res, 400, { error: error.message });
        // Única vez em que a chave em claro sai do servidor
        return send(res, 200, { id: data.id, key: raw });
      }

      case 'revoke_key': {
        if (!isUuid(b.keyId)) return send(res, 400, { error: 'Chave inválida.' });
        const { error } = await db().from('collaborator_api_keys').update({ revoked_at: new Date().toISOString() })
          .eq('id', b.keyId).eq('master_id', m).is('revoked_at', null);
        if (error) return send(res, 400, { error: error.message });
        return send(res, 200, { ok: true });
      }

      case 'save_ai_credential': {
        const agent = await loadAgent(m, b.agentId);
        if (!agent) return send(res, 404, { error: 'Agente não encontrado.' });
        const provider = String(b.provider || '');
        const apiKey = String(b.apiKey || '').trim();
        if (!PROVIDERS.includes(provider as any)) return send(res, 400, { error: 'Provedor inválido.' });
        if (apiKey.length < 20 || apiKey.length > 400) return send(res, 400, { error: 'Chave de IA inválida.' });
        const ciphertext = encryptSecret(apiKey);
        await db().from('agent_ai_credentials').update({ revoked_at: new Date().toISOString() })
          .eq('master_id', m).eq('collaborator_id', agent.id).is('revoked_at', null);
        const { error } = await db().from('agent_ai_credentials').insert({
          master_id: m, collaborator_id: agent.id, provider, model: String(b.model || '').slice(0, 80) || null,
          key_ciphertext: ciphertext, key_last4: apiKey.slice(-4), created_by: caller.id,
        });
        if (error) return send(res, 400, { error: error.message });
        return send(res, 200, { ok: true, key_last4: apiKey.slice(-4) });
      }

      case 'revoke_ai_credential': {
        const agent = await loadAgent(m, b.agentId);
        if (!agent) return send(res, 404, { error: 'Agente não encontrado.' });
        await db().from('agent_ai_credentials').update({ revoked_at: new Date().toISOString() })
          .eq('master_id', m).eq('collaborator_id', agent.id).is('revoked_at', null);
        return send(res, 200, { ok: true });
      }

      case 'test_ai_credential': {
        const agent = await loadAgent(m, b.agentId);
        if (!agent) return send(res, 404, { error: 'Agente não encontrado.' });
        const { data: cred } = await db().from('agent_ai_credentials').select('provider, key_ciphertext')
          .eq('master_id', m).eq('collaborator_id', agent.id).is('revoked_at', null).maybeSingle();
        if (!cred) return send(res, 404, { error: 'Nenhuma chave de IA cadastrada.' });
        const key = decryptSecret(cred.key_ciphertext);
        // Chamada mínima e sem custo de geração: lista de modelos do provedor
        const probe = cred.provider === 'anthropic'
          ? await fetch('https://api.anthropic.com/v1/models?limit=1', { signal: AbortSignal.timeout(15_000), headers: { 'x-api-key': key, 'anthropic-version': '2023-06-01' } })
          : cred.provider === 'openai'
            ? await fetch('https://api.openai.com/v1/models', { signal: AbortSignal.timeout(15_000), headers: { Authorization: `Bearer ${key}` } })
            : await fetch('https://generativelanguage.googleapis.com/v1beta/models?pageSize=1', { signal: AbortSignal.timeout(15_000), headers: { 'x-goog-api-key': key } });
        return send(res, 200, { ok: probe.ok, status: probe.status });
      }

      case 'save_webhook': {
        const agent = await loadAgent(m, b.agentId);
        if (!agent) return send(res, 404, { error: 'Agente não encontrado.' });
        const url = String(b.url || '').trim().slice(0, 500);
        const urlError = await validateWebhookUrl(url);
        if (urlError) return send(res, 400, { error: urlError });
        const { data: existing } = await db().from('agent_webhooks').select('id').eq('master_id', m).eq('collaborator_id', agent.id).maybeSingle();
        // Segredo novo na criação ou na rotação; é devolvido UMA única vez
        const newSecret = !existing || b.rotateSecret ? generateWebhookSecret() : null;
        const row: Record<string, unknown> = { url, enabled: true, consecutive_failures: 0, last_error: null };
        if (newSecret) { row.secret_ciphertext = encryptSecret(newSecret); row.secret_last4 = newSecret.slice(-4); }
        const { error } = existing
          ? await db().from('agent_webhooks').update(row).eq('id', existing.id).eq('master_id', m)
          : await db().from('agent_webhooks').insert({ ...row, master_id: m, collaborator_id: agent.id, created_by: caller.id });
        if (error) return send(res, 400, { error: error.message });
        clearWebhookCache(m);
        return send(res, 200, { ok: true, secret: newSecret });
      }

      case 'toggle_webhook': {
        const agent = await loadAgent(m, b.agentId);
        if (!agent) return send(res, 404, { error: 'Agente não encontrado.' });
        const enabled = Boolean(b.enabled);
        const { error } = await db().from('agent_webhooks')
          .update({ enabled, ...(enabled ? { consecutive_failures: 0, last_error: null } : {}) })
          .eq('master_id', m).eq('collaborator_id', agent.id);
        if (error) return send(res, 400, { error: error.message });
        clearWebhookCache(m);
        return send(res, 200, { ok: true });
      }

      case 'delete_webhook': {
        const agent = await loadAgent(m, b.agentId);
        if (!agent) return send(res, 404, { error: 'Agente não encontrado.' });
        await db().from('agent_webhooks').delete().eq('master_id', m).eq('collaborator_id', agent.id);
        clearWebhookCache(m);
        return send(res, 200, { ok: true });
      }

      case 'test_webhook': {
        const agent = await loadAgent(m, b.agentId);
        if (!agent) return send(res, 404, { error: 'Agente não encontrado.' });
        return send(res, 200, await sendPing(m, agent.id));
      }

      case 'summary_requests': {
        const agent = await loadAgent(m, b.agentId);
        if (!agent || agent.agent_config?.role !== 'summarizer') return send(res, 404, { error: 'Resumidor não encontrado.' });
        const { data } = await db().from('summary_requests').select('id, requested_by_name, period_by, from_date, to_date, funnel_name, lead_count, status, error, created_at')
          .eq('master_id', m).eq('summarizer_id', agent.id).order('created_at', { ascending: false }).limit(100);
        return send(res, 200, { items: data || [] });
      }

      case 'summary_queue': {
        const agent = await loadAgent(m, b.agentId);
        if (!agent || agent.agent_config?.role !== 'summarizer') return send(res, 404, { error: 'Resumidor não encontrado.' });
        const scope = summaryScope(agent.agent_config || {});
        if (!scope.venueIds.length) return send(res, 200, { done: [], queue: [], failed: [], in_progress: 0 });
        const rules = summarizerRules(agent.agent_config || {});
        let cands: any[] = [];
        for (const sector of summarySectors(agent.agent_config || {})) {
          const { data } = await db().rpc('f5_summary_candidates', { p_master: m, p_idle_minutes: rules.idle_minutes, p_min: rules.min_messages, p_interval_minutes: rules.min_interval, p_limit: 50, p_sector: sector, p_since: scope.since });
          cands = cands.concat(data || []);
        }
        const { data: jobs } = await db().from('summary_jobs').select('lead_id, status, created_at, finished_at, error').eq('master_id', m).eq('summarizer_id', agent.id).order('created_at', { ascending: false }).limit(60);
        const { data: sums } = await db().from('lead_summaries').select('lead_id, text, updated_at').eq('master_id', m).order('updated_at', { ascending: false }).limit(200);
        const ids = Array.from(new Set([...(cands || []).map((x: any) => x.lead_id), ...(jobs || []).map((x: any) => x.lead_id), ...(sums || []).map((x: any) => x.lead_id)]));
        const { data: leads } = ids.length ? await db().from('leads').select('id, code, name, venue_id').eq('master_id', m).in('id', ids) : { data: [] as any[] };
        const byId = new Map((leads || []).map((l: any) => [l.id, l]));
        const inScope = (id: string) => { const l: any = byId.get(id); return l && scope.venueIds.includes(l.venue_id); };
        const lead = (id: string) => { const l: any = byId.get(id); return { lead_id: id, code: l?.code || null, name: l?.name || null }; };
        return send(res, 200, {
          in_progress: (jobs || []).filter((j: any) => j.status === 'sent').length,
          working: (jobs || []).filter((j: any) => j.status === 'sent' && inScope(j.lead_id)).slice(0, 20).map((j: any) => ({ ...lead(j.lead_id), at: j.created_at })),
          queue: (cands || []).filter((x: any) => inScope(x.lead_id)).map((x: any) => ({ ...lead(x.lead_id), basis_at: x.basis_at, new_count: x.new_count })),
          failed: (jobs || []).filter((j: any) => j.status === 'failed' && inScope(j.lead_id)).slice(0, 10).map((j: any) => ({ ...lead(j.lead_id), at: j.created_at, error: j.error })),
          done: (sums || []).filter((s: any) => inScope(s.lead_id)).slice(0, 40).map((s: any) => ({ ...lead(s.lead_id), updated_at: s.updated_at, text: String(s.text || '').replace(/\*\*|==|^\s*(?:>\s*)?\[(?:aten[cç][aã]o|combinado|pr[oó]ximo passo)\]\s*:?\s*/gim, '').slice(0, 400) })),
        });
      }
      case 'audit': {
        const agent = await loadAgent(m, b.agentId);
        if (!agent) return send(res, 404, { error: 'Agente não encontrado.' });
        const { data } = await db().from('agent_audit_log').select('tool, result_status, error, lead_id, created_at')
          .eq('master_id', m).eq('collaborator_id', agent.id).order('created_at', { ascending: false }).limit(100);
        const ids = Array.from(new Set((data || []).map((x: any) => x.lead_id).filter(Boolean)));
        const { data: leads } = ids.length ? await db().from('leads').select('id, name').eq('master_id', m).in('id', ids) : { data: [] } as any;
        return send(res, 200, { items: (data || []).map((x: any) => ({ ...x, lead_name: (leads || []).find((l: any) => l.id === x.lead_id)?.name || null })) });
      }

      default:
        return send(res, 400, { error: 'Operação desconhecida.' });
    }
  } catch (err: any) {
    // Nunca devolve detalhes de segredo
    return send(res, 500, { error: String(err?.message || 'Erro interno.').slice(0, 200) });
  }
}
