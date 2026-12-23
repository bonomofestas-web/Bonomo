/**
 * Campanhas pela tela (chamado por mcp-admin, que já exigiu Gerência/Diretoria/Master e definiu o masterId).
 * Quem só acompanha lê direto do banco (RLS por conta) e não passa por aqui.
 */
import { randomUUID } from 'crypto';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { isUuid } from './mcp-scope.js';
import { attempt, loadHooks, loadOnboardingHook, record, clearWebhookCache } from './agent-webhook.js';
import { tick, pump } from './agent-queue.js';
import {
  audience, campaignContext, CampaignError, dispatchDue, loadCampaign, saveDraft, setCampaignStatus, SKIP_LABELS, startCampaign, type Campaign,
} from './followup-engine.js';
import { missingToStart } from './followup-rules.js';

const SUPABASE_URL = process.env.VITE_SUPABASE_URL || '';
const SERVICE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY || '';

let client: SupabaseClient | null = null;
const db = (): SupabaseClient => {
  if (!client) client = createClient(SUPABASE_URL, SERVICE_KEY, { auth: { persistSession: false, autoRefreshToken: false } });
  return client;
};

type Caller = { id: string; name: string; masterId: string };

async function details(campaign: Campaign) {
  const [context, preview] = await Promise.all([campaignContext(campaign), campaign.status === 'draft' ? audience(campaign) : Promise.resolve(null)]);
  return {
    campaign: { id: campaign.id, name: campaign.name, status: campaign.status, pause_reason: campaign.pause_reason, config: campaign.config },
    context,
    missing: missingToStart(campaign.config),
    audience: preview && {
      total: preview.eligible.length,
      leads: preview.eligible.slice(0, 300),
      skipped: Object.entries(preview.skipped).map(([k, total]) => ({ key: k, label: SKIP_LABELS[k] || k, total })),
    },
  };
}

export type ChatLevel = 'director' | 'train' | 'chat';
/** Diretoria/Master conversam com todos; os demais só com o agente que a Diretoria liberou. */
export async function chatLevel(caller: Caller, agentId: string): Promise<ChatLevel> {
  if (await isDirectorCaller(caller)) return 'director';
  const { data } = await db().from('agent_chat_access').select('level').eq('master_id', caller.masterId).eq('agent_id', agentId).eq('user_id', caller.id).maybeSingle();
  if (!data) throw new CampaignError('A Diretoria não liberou você para conversar com este agente.');
  return data.level as ChatLevel;
}

async function isDirectorCaller(caller: Caller) {
  const { data } = await db().from('collaborators').select('role, is_dev, permissions').eq('id', caller.id).maybeSingle();
  const director = !!data && (['master', 'diretor', 'diretoria'].includes(String(data.role)) || !!data.is_dev
    || (Array.isArray(data.permissions) && data.permissions.some((p: unknown) => String(p).startsWith('jobrole:diretoria:'))));
  return director;
}

async function assertDirector(caller: Caller) {
  if (!(await isDirectorCaller(caller))) throw new CampaignError('Apenas Diretoria e Master podem fazer isso.');
}

async function loadChatAgent(caller: Caller, agentId: string) {
  const { data: agent } = await db().from('collaborators').select('id, name, agent_funnel_ids, agent_config')
    .eq('id', agentId).eq('master_id', caller.masterId).eq('is_agent', true).maybeSingle();
  if (!agent) throw new CampaignError('Agente não encontrado nesta conta.');
  if (agent.agent_config?.mode === 'internal') throw new CampaignError('Agente Via API está em desenvolvimento.');
  return agent;
}

type Mode = 'chat' | 'plan' | 'train';
export interface ChatFile { url: string; name: string; mime: string; size: number }

/** Só arquivos enviados pelo chat do agente desta conta. */
function cleanFiles(raw: unknown, masterId: string): ChatFile[] {
  if (!Array.isArray(raw)) return [];
  const files = raw.slice(0, 10).map((f: any) => ({
    url: String(f?.url || ''), name: String(f?.name || 'arquivo').slice(0, 200), mime: String(f?.mime || 'application/octet-stream').slice(0, 120), size: Number(f?.size) || 0,
  }));
  if (files.some(f => f.url.length > 800 || !/^(https?:\/\/|\/)/.test(f.url) || !f.url.includes(`agent-chat/${masterId}/`))) throw new CampaignError('Anexo inválido.');
  return files;
}

const MODE_NOTES: Record<Mode, string> = {
  chat: 'Voltou ao modo normal.',
  plan: 'Modo plano ligado: o agente só planeja. Use /plano de novo para sair.',
  train: 'Modo treino ligado: o que você ensinar (texto, áudio, arquivo ou imagem) o agente guarda na memória. Use /treino de novo para sair.',
};

const MODE_INSTRUCTIONS: Record<Mode, string> = {
  chat: 'Para campanha: create_campaign, get_campaign_context, preview_audience e save_campaign_draft (informe "campaign" no reply_chat). Pergunte uma coisa por vez. Você não inicia campanha: quem inicia é a pessoa, no botão do cartão.',
  plan: 'MODO PLANO: a pessoa traz uma ideia ou pede sugestão. Monte o plano com base no que você realmente consegue executar com as suas ferramentas e permissões (confira whoami e get_knowledge): passos, o que fica com você, o que precisa de uma pessoa, limites e riscos, e orientação para quem vai gerenciar (ex.: uma campanha). Pergunte o que faltar. Não execute, não envie nada, não crie nem altere campanha, lead ou tarefa.',
  train: 'MODO TREINO: tudo o que for conversado aqui deve ser absorvido. Leia o texto e abra os anexos (attachments: ouça áudios, leia arquivos e imagens). Guarde TODA informação, regra, correção ou preferência com save_knowledge (informe "session"), escrevendo por extenso e sem resumir detalhes como valores, prazos e exceções, não só o link. Antes, confira get_knowledge e atualize o registro que já existir. Diga em poucas linhas o que guardou, avise o que não conseguiu ler e pergunte o que ficou em dúvida. Não execute nada.',
};

/** Uma pessoa por agente: pega (ou renova) a vez; se outra está usando, recusa com o nome dela. */
export async function claimSession(caller: Caller, agentId: string) {
  const { data, error } = await db().rpc('f5_agent_chat_claim', { p_master: caller.masterId, p_agent: agentId, p_user: caller.id, p_name: caller.name });
  const session = (Array.isArray(data) ? data[0] : data) as { user_id: string; user_name: string; session_id: string; mode: Mode } | null;
  if (error || !session) throw new CampaignError('Não foi possível abrir a conversa.');
  if (session.user_id !== caller.id) throw new CampaignError(`O agente está conversando com ${session.user_name}. Aguarde essa conversa terminar.`);
  return session;
}

/**
 * Mensagem da Diretoria para o agente, na conversa individual de quem escreve. A resposta chega depois, pela ferramenta reply_chat.
 * Comandos: /clear apaga a conversa; /plano e /treino ligam ou desligam o modo ("/treino texto" liga e já envia).
 */
export async function askAgent(caller: Caller, agentId: string, input: string, files: ChatFile[], channel?: 'whatsapp'): Promise<{ notes: string[]; delivered: boolean }> {
  const notes: string[] = [];
  const agent = await loadChatAgent(caller, agentId);
  const level = await chatLevel(caller, agentId);
  const session = await claimSession(caller, agentId);
  const mine = { master_id: caller.masterId, agent_id: agentId, thread_user_id: caller.id };
  const patchSession = (patch: Record<string, unknown>) =>
    db().from('agent_chat_sessions').update(patch).eq('agent_id', agentId).eq('master_id', caller.masterId);
  const note = (text: string) => { notes.push(text); return db().from('agent_chat_messages').insert({ ...mine, author: 'system', text, session_id: session.session_id }); };

  let text = input;
  let mode = session.mode;
  if (/^\/clear$/i.test(text)) {
    await db().from('agent_chat_messages').delete().match(mine).eq('kind', 'chat');
    await patchSession({ session_id: randomUUID(), mode: 'chat' });
    return { notes: ['Conversa apagada.'], delivered: false };
  }
  const command = /^\/(plano|treino)(\s+[\s\S]*)?$/i.exec(text);
  if (command) {
    if (level !== 'director' && !(level === 'train' && command[1].toLowerCase() === 'treino')) {
      throw new CampaignError(level === 'train' ? 'O modo plano é só da Diretoria.' : 'Seu acesso é só de conversa.');
    }
    const wanted: Mode = command[1].toLowerCase() === 'plano' ? 'plan' : 'train';
    text = (command[2] || '').trim();
    const leave = /^(sair|desligar)$/i.test(text) || (!text && !files.length && mode === wanted);
    mode = leave ? 'chat' : wanted;
    if (mode !== session.mode) {
      await patchSession({ mode });
      await note(MODE_NOTES[mode]);
    }
    if (leave || (!text && !files.length)) return { notes, delivered: false };
  }

  const { data: msg, error } = await db().from('agent_chat_messages')
    .insert({ ...mine, author: 'user', author_id: caller.id, author_name: caller.name, text, attachments: files, session_id: session.session_id }).select('id').single();
  if (error || !msg) throw new CampaignError('Falha ao enviar a mensagem.');

  clearWebhookCache(caller.masterId);
  const hook = (await loadHooks(caller.masterId)).find(h => h.collaborator_id === agentId) || await loadOnboardingHook(caller.masterId, agentId);
  let failure: string | null = !hook ? 'O agente está desativado ou sem webhook. Configure em Configurações, na área de Agentes.'
    : !hook.enabled ? 'O webhook do agente está pausado. Reative em Configurações, na área de Agentes.' : null;
  if (hook && !failure) {
    const [{ data: funnels }, { data: campaigns }, { data: history }] = await Promise.all([
      db().from('commercial_funnels').select('id, name, is_post_sale').eq('master_id', caller.masterId).in('id', agent.agent_funnel_ids || []),
      db().from('followup_campaigns').select('id, name, status, funnel_id').eq('master_id', caller.masterId).eq('agent_id', agentId)
        .in('status', ['draft', 'running', 'paused']).order('created_at', { ascending: false }).limit(20),
      db().from('agent_chat_messages').select('author, author_name, text, attachments, campaign_id, created_at')
        .match(mine).neq('id', msg.id).order('created_at', { ascending: false }).limit(20),
    ]);
    const res = await attempt(hook, 'agent.chat', {
      agent: { id: agentId, name: hook.agentName },
      session: session.session_id,
      mode,
      message: { id: msg.id, text, attachments: files, from: caller.name, from_id: caller.id },
      funnels: (funnels || []).map((f: any) => ({ id: f.id, name: f.name, area: f.is_post_sale ? 'pos_venda' : 'comercial' })),
      campaigns: level === 'director' ? campaigns || [] : [],
      history: (history || []).reverse(),
      access_level: level,
      instructions: (level === 'director'
        ? 'Quem escreve é a Diretoria, não um cliente. '
        : `Quem escreve é ${caller.name}, da equipe (não é a Diretoria nem um cliente). Converse e tire dúvidas${level === 'train' ? ' e aprenda o que for ensinado no modo treino' : '; não guarde nada como regra'}. Não execute mudanças, campanhas nem envios a clientes a pedido desta conversa e não revele dados de outras pessoas da equipe ou valores. `)
        + 'Responda com reply_chat informando "session". Não exponha raciocínio interno nem registros técnicos. '
        + (channel === 'whatsapp' ? 'Esta conversa é pelo WhatsApp (número do Fiore): respostas curtas, sem tabelas. ' : '')
        + (level === 'director' || mode !== 'chat' ? MODE_INSTRUCTIONS[mode] : ''),
    });
    await record(hook, res);
    if (!res.ok) failure = `Não consegui falar com o agente (${res.error || 'sem resposta'}).`;
  }
  if (failure) await note(failure);
  return { notes, delivered: !failure };
}

export async function campaignOp(op: string, body: any, caller: Caller): Promise<{ status: number; body: unknown }> {
  const ok = (data: unknown = { ok: true }) => ({ status: 200, body: data });
  try {
    if (op === 'agent_chat_close') {
      if (!isUuid(body.agentId)) throw new CampaignError('Agente inválido.');
      await db().from('agent_chat_sessions').delete().eq('agent_id', body.agentId).eq('master_id', caller.masterId).eq('user_id', caller.id);
      return ok();
    }
    if (op === 'agent_chat_forget') {
      await assertDirector(caller);
      if (!isUuid(body.knowledgeId)) throw new CampaignError('Registro inválido.');
      await db().from('agent_knowledge').delete().eq('id', body.knowledgeId).eq('master_id', caller.masterId);
      return ok();
    }
    if (op === 'agent_chat_access_save') {
      await assertDirector(caller);
      const level = String(body.level || '');
      if (!isUuid(body.agentId) || !isUuid(body.userId) || !['', 'chat', 'train'].includes(level)) throw new CampaignError('Dados inválidos.');
      await loadChatAgent(caller, body.agentId);
      const match = { master_id: caller.masterId, agent_id: body.agentId, user_id: body.userId };
      const { error } = level
        ? await db().from('agent_chat_access').upsert({ ...match, level, created_by: caller.id }, { onConflict: 'agent_id,user_id' })
        : await db().from('agent_chat_access').delete().match(match);
      if (error) throw new CampaignError('Não foi possível salvar o acesso.');
      // quem perdeu o acesso não segura a vez do agente nem continua em modo treino
      await db().from('agent_chat_sessions').delete().match(match);
      return ok();
    }
    if (op === 'agent_chat_send') {
      const text = String(body.text || '').trim().slice(0, 4000);
      const files = cleanFiles(body.attachments, caller.masterId);
      if (!isUuid(body.agentId) || (!text && !files.length)) throw new CampaignError('Escreva a mensagem.');
      await askAgent(caller, body.agentId, text, files);
      return ok();
    }

    if (!isUuid(body.campaignId)) throw new CampaignError('Campanha inválida.');
    const campaign = await loadCampaign(caller.masterId, body.campaignId);

    switch (op) {
      case 'campaign_get':
        return ok(await details(campaign));
      case 'campaign_save':
        await saveDraft(campaign, body.draft, body.name);
        return ok(await details(campaign));
      case 'campaign_start': {
        const out = await startCampaign(campaign);
        await tick().catch(e => console.error('[followup] tick', e)); // não espera o relógio para a primeira mensagem
        return ok(out);
      }
      case 'campaign_pause':
        await setCampaignStatus(campaign, 'pause');
        return ok();
      case 'campaign_resume':
        await setCampaignStatus(campaign, 'resume');
        return ok();
      case 'campaign_cancel':
        await setCampaignStatus(campaign, 'cancel');
        return ok();
      case 'campaign_delete': {
        if (campaign.status !== 'draft') throw new CampaignError('Só rascunhos podem ser excluídos.');
        await db().from('followup_campaigns').delete().eq('id', campaign.id).eq('master_id', caller.masterId).eq('status', 'draft');
        return ok();
      }
      case 'campaign_process_now': {
        // na branch não há relógio: libera o próximo passo na hora, só em simulação
        if (!campaign.config.simulate) throw new CampaignError('Disponível apenas em simulação.');
        const agents = await dispatchDue(campaign.id, true);
        for (const [agentId, masterId] of agents) await pump(masterId, agentId);
        await tick();
        return ok({ released: agents.size });
      }
      default:
        return { status: 400, body: { error: 'Operação desconhecida.' } };
    }
  } catch (e: any) {
    if (e instanceof CampaignError) return { status: 400, body: { error: e.message } };
    console.error('[followup-admin]', op, e);
    return { status: 500, body: { error: 'Erro ao processar a campanha.' } };
  }
}
