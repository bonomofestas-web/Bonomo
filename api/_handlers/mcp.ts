import type { VercelRequest, VercelResponse } from '@vercel/node';
import mcpAdmin from './mcp-admin.js';
import { tick } from './agent-queue.js';
import {
  AgentError, audit, resolveAgentByKey, type AgentCtx,
  listLeads, getLead, getConversation, updateLead, moveLeadStage, addNote, listTeam, createTask, getContract, sendWhatsAppText, endTurn, handoffToHuman,
} from './mcp-scope.js';

/**
 * /api/mcp — servidor MCP do F5 para agentes de IA (transporte Streamable HTTP, sem sessão: cada POST é independente).
 * Autenticação: Authorization: Bearer f5_sk_... (chave criada na tela de Equipe, mostrada uma única vez).
 * O agente enxerga e mexe SÓ no próprio funil (ver mcp-scope.ts). As tools não acessam o banco diretamente.
 * /api/mcp?action=admin → gestão dos agentes pela tela (login do usuário), ver mcp-admin.ts.
 */

const PROTOCOL_VERSIONS = ['2025-06-18', '2025-03-26', '2024-11-05'];

type Json = Record<string, unknown>;
interface ToolDef {
  name: string;
  description: string;
  scope?: string;
  modes?: Array<'comercial' | 'pos_venda'>;
  inputSchema: Json;
  run: (ctx: AgentCtx, a: any) => Promise<unknown>;
}

const leadRef = { type: 'string', description: 'id (UUID) ou código LEAD-... de um lead do seu funil' };
const obj = (properties: Json, required: string[] = []): Json => ({ type: 'object', properties, required, additionalProperties: false });

const TOOLS: ToolDef[] = [
  {
    name: 'whoami',
    description: 'Quem você é no F5: área, funil em que trabalha, etapas do funil (ids e nomes), permissões e instruções da empresa. Chame primeiro.',
    inputSchema: obj({}),
    run: async ctx => ({
      agent: { id: ctx.agentId, name: ctx.agentName, area: ctx.mode === 'pos_venda' ? 'Pós-venda' : 'Comercial' },
      funnel: { id: ctx.funnel.id, name: ctx.funnel.name, stages: ctx.funnel.stages.map(s => ({ id: s.id, name: s.name })) },
      scopes: ctx.scopes,
      instructions: ctx.config.instructions || '',
      tips: 'Se você recebe avisos por webhook e perdeu algum (serviço fora do ar), recupere chamando list_leads com unread_only=true. Antes de responder, leia a conversa com get_conversation.',
      rules: [
        'Você atende um cliente por vez: o aviso por webhook chega quando é a vez dele. Responda (send_whatsapp_text) ou, se não houver o que responder, chame finish_turn. Sem isso em 2 minutos o cliente passa para a equipe.',
        'Leads com atendimento "humano" ou "outro_agente" não são seus: não aja neles.',
        'Se não conseguir conduzir (falta contexto, agendamento, análise, pedido fora do seu alcance), use handoff_to_human. NUNCA diga ao cliente que vai transferir ou chamar outra pessoa.',
      ],
      limits: { max_messages_per_hour: Number(ctx.config.max_messages_per_hour) > 0 ? Number(ctx.config.max_messages_per_hour) : 30 },
    }),
  },
  {
    name: 'list_leads',
    description: 'Lista os leads do seu funil (mais recentes primeiro). Filtros opcionais por etapa, busca (nome, telefone, código) e não lidos.',
    scope: 'leads:read',
    inputSchema: obj({
      stage_id: { type: 'string' }, search: { type: 'string' }, unread_only: { type: 'boolean' },
      include_archived: { type: 'boolean' }, limit: { type: 'integer', minimum: 1, maximum: 100 }, offset: { type: 'integer', minimum: 0 },
    }),
    run: (ctx, a) => listLeads(ctx, { stageId: a.stage_id, search: a.search, unreadOnly: a.unread_only, includeArchived: a.include_archived, limit: a.limit, offset: a.offset }),
  },
  {
    name: 'get_lead',
    description: 'Ficha do lead: dados, campos personalizados, histórico recente (sem mensagens) e tarefas abertas.',
    scope: 'leads:read',
    inputSchema: obj({ lead: leadRef }, ['lead']),
    run: (ctx, a) => getLead(ctx, a.lead),
  },
  {
    name: 'get_conversation',
    description: 'Mensagens de WhatsApp do lead em ordem cronológica. Use "before" (ISO) para paginar para trás.',
    scope: 'whatsapp:read',
    inputSchema: obj({ lead: leadRef, limit: { type: 'integer', minimum: 1, maximum: 100 }, before: { type: 'string' } }, ['lead']),
    run: (ctx, a) => getConversation(ctx, a.lead, { limit: a.limit, before: a.before }),
  },
  {
    name: 'update_lead',
    description: 'Preenche dados do lead. Campos aceitos em "fields": name, email, event_type, event_date (AAAA-MM-DD), estimated_guests, desired_period, interest_service, estimated_budget, profession, temperature, notes, tags (lista). "custom_fields" grava campos personalizados (chave: valor).',
    scope: 'leads:write',
    inputSchema: obj({ lead: leadRef, fields: { type: 'object' }, custom_fields: { type: 'object' } }, ['lead']),
    run: (ctx, a) => updateLead(ctx, a.lead, a.fields || {}, a.custom_fields),
  },
  {
    name: 'move_lead_stage',
    description: 'Move o lead para outra etapa do seu funil (use os ids de etapa do whoami). Registra na jornada e no histórico.',
    scope: 'leads:write',
    inputSchema: obj({ lead: leadRef, stage_id: { type: 'string' } }, ['lead', 'stage_id']),
    run: (ctx, a) => moveLeadStage(ctx, a.lead, a.stage_id),
  },
  {
    name: 'add_note',
    description: 'Registra uma nota interna no histórico do lead (não vai para o cliente).',
    scope: 'activities:write',
    inputSchema: obj({ lead: leadRef, text: { type: 'string' } }, ['lead', 'text']),
    run: (ctx, a) => addNote(ctx, a.lead, a.text),
  },
  {
    name: 'list_team',
    description: 'Pessoas (e agentes) da equipe do seu funil que podem receber tarefas.',
    scope: 'tasks:write',
    inputSchema: obj({}),
    run: ctx => listTeam(ctx),
  },
  {
    name: 'create_task',
    description: 'Cria uma tarefa vinculada ao lead. Sem "assign_to_id" a tarefa fica com você. type: call, meeting, tasting, followup, document, general. priority: low, normal, medium, high, urgent.',
    scope: 'tasks:write',
    inputSchema: obj({
      lead: leadRef, title: { type: 'string' }, description: { type: 'string' },
      due_date: { type: 'string', description: 'AAAA-MM-DD' }, due_time: { type: 'string', description: 'HH:MM' },
      type: { type: 'string' }, priority: { type: 'string' }, assign_to_id: { type: 'string' },
    }, ['lead', 'title']),
    run: (ctx, a) => createTask(ctx, a.lead, { title: a.title, description: a.description, dueDate: a.due_date, dueTime: a.due_time, type: a.type, priority: a.priority, assignToId: a.assign_to_id }),
  },
  {
    name: 'get_contract',
    description: 'Contrato do cliente (somente leitura: contrato aprovado não pode ser alterado).',
    scope: 'leads:read',
    modes: ['pos_venda'],
    inputSchema: obj({ lead: leadRef }, ['lead']),
    run: (ctx, a) => getContract(ctx, a.lead),
  },
  {
    name: 'finish_turn',
    description: 'Encerra a sua vez neste cliente quando não há o que responder, liberando o próximo da fila. Enviar uma mensagem já encerra a vez.',
    inputSchema: obj({ lead: leadRef }, ['lead']),
    run: (ctx, a) => endTurn(ctx, a.lead),
  },
  {
    name: 'handoff_to_human',
    description: 'Passa o cliente para a equipe: cria uma tarefa para o responsável e você para de agir neste lead. Use quando não conseguir conduzir. NUNCA diga ao cliente que vai transferir ou chamar alguém. kind: agendamento, analise ou atendimento. summary: o que a equipe precisa fazer e o contexto.',
    scope: 'tasks:write',
    inputSchema: obj({ lead: leadRef, kind: { type: 'string', enum: ['agendamento', 'analise', 'atendimento'] }, summary: { type: 'string' }, due_date: { type: 'string', description: 'AAAA-MM-DD' } }, ['lead', 'summary']),
    run: (ctx, a) => handoffToHuman(ctx, a.lead, { kind: a.kind, summary: a.summary, dueDate: a.due_date }),
  },
  {
    name: 'send_whatsapp_text',
    description: 'Envia uma mensagem de texto REAL pelo WhatsApp do seu funil para o lead. Só para leads que já têm conversa. Confira a conversa antes de responder.',
    scope: 'whatsapp:send',
    inputSchema: obj({ lead: leadRef, text: { type: 'string', maxLength: 4096 } }, ['lead', 'text']),
    run: (ctx, a) => sendWhatsAppText(ctx, a.lead, a.text),
  },
];

const toolsFor = (ctx: AgentCtx) =>
  TOOLS.filter(t => (!t.scope || ctx.scopes.includes(t.scope)) && (!t.modes || t.modes.includes(ctx.mode)));

const send = (res: VercelResponse, status: number, body?: unknown, headers: Record<string, string> = {}) => {
  res.statusCode = status;
  res.setHeader('Cache-Control', 'no-store');
  for (const [k, v] of Object.entries(headers)) res.setHeader(k, v);
  if (body === undefined) { res.end(); return; }
  res.setHeader('Content-Type', 'application/json');
  res.end(JSON.stringify(body));
};

const rpcError = (id: unknown, code: number, message: string) => ({ jsonrpc: '2.0', id: id ?? null, error: { code, message } });

async function handleMessage(ctx: AgentCtx, msg: any): Promise<Json | null> {
  if (!msg || msg.jsonrpc !== '2.0' || typeof msg.method !== 'string') return rpcError(msg?.id, -32600, 'Requisição inválida');
  const isNotification = msg.id === undefined || msg.id === null;
  if (isNotification) return null;
  const id = msg.id;
  switch (msg.method) {
    case 'initialize': {
      const asked = String(msg.params?.protocolVersion || '');
      return {
        jsonrpc: '2.0', id,
        result: {
          protocolVersion: PROTOCOL_VERSIONS.includes(asked) ? asked : PROTOCOL_VERSIONS[0],
          capabilities: { tools: { listChanged: false } },
          serverInfo: { name: 'f5-system', version: '1.0.0' },
          instructions: `Você é ${ctx.agentName}, colaborador de IA (${ctx.mode === 'pos_venda' ? 'Pós-venda' : 'Comercial'}) no funil "${ctx.funnel.name}". Só existe acesso a este funil. Chame whoami para ver etapas e instruções da empresa.`,
        },
      };
    }
    case 'ping':
      return { jsonrpc: '2.0', id, result: {} };
    case 'tools/list':
      return { jsonrpc: '2.0', id, result: { tools: toolsFor(ctx).map(t => ({ name: t.name, description: t.description, inputSchema: t.inputSchema })) } };
    case 'tools/call': {
      const name = String(msg.params?.name || '');
      const args = (msg.params?.arguments && typeof msg.params.arguments === 'object') ? msg.params.arguments : {};
      const tool = toolsFor(ctx).find(t => t.name === name);
      const leadId = typeof args.lead === 'string' ? args.lead : undefined;
      if (!tool) {
        await audit(ctx, name || '?', args, 'denied', 'tool indisponível para esta chave', leadId);
        return { jsonrpc: '2.0', id, result: { isError: true, content: [{ type: 'text', text: 'Ferramenta indisponível para esta chave.' }] } };
      }
      try {
        const out = await tool.run(ctx, args);
        // Não grava o texto das mensagens na auditoria, só o tamanho
        const auditArgs = name === 'send_whatsapp_text' ? { lead: args.lead, length: String(args.text || '').length } : args;
        await audit(ctx, name, auditArgs, 'ok', undefined, (out as any)?.lead_id || leadId);
        return { jsonrpc: '2.0', id, result: { content: [{ type: 'text', text: JSON.stringify(out) }] } };
      } catch (err: any) {
        const message = err instanceof AgentError ? err.message : 'Erro interno ao executar a ferramenta.';
        if (!(err instanceof AgentError)) console.error('[mcp] tool error', name, err);
        await audit(ctx, name, name === 'send_whatsapp_text' ? { lead: args.lead } : args, 'error', message, leadId);
        return { jsonrpc: '2.0', id, result: { isError: true, content: [{ type: 'text', text: message }] } };
      }
    }
    default:
      return rpcError(id, -32601, `Método não suportado: ${msg.method}`);
  }
}

export default async function mcp(req: VercelRequest, res: VercelResponse) {
  if (String(req.query.action || '') === 'admin') return mcpAdmin(req, res);
  if (String(req.query.action || '') === 'tick') {
    // Chamado pelo pg_cron quando há item pendente/preso na fila (mesmo segredo do replay)
    const secret = (process.env.CRON_SECRET || '').trim();
    if (!secret || String(req.headers.authorization || '') !== `Bearer ${secret}`) return send(res, 404, { error: 'Not found' });
    return send(res, 200, await tick());
  }

  if (req.method === 'GET' || req.method === 'DELETE') return send(res, 405, undefined, { Allow: 'POST' });
  if (req.method !== 'POST') return send(res, 405, undefined, { Allow: 'POST' });

  const header = String(req.headers.authorization || '');
  const rawKey = header.startsWith('Bearer ') ? header.slice(7).trim() : '';
  const ctx = rawKey ? await resolveAgentByKey(rawKey).catch(() => null) : null;
  if (!ctx) return send(res, 401, rpcError(null, -32001, 'Chave de API inválida ou revogada.'));

  let body: any = req.body;
  if (typeof body === 'string') {
    try { body = JSON.parse(body); } catch { return send(res, 400, rpcError(null, -32700, 'JSON inválido')); }
  }
  if (Array.isArray(body)) {
    if (body.length === 0 || body.length > 20) return send(res, 400, rpcError(null, -32600, 'Lote inválido'));
    const out = (await Promise.all(body.map(m => handleMessage(ctx, m)))).filter(Boolean);
    return out.length ? send(res, 200, out) : send(res, 202);
  }
  const out = await handleMessage(ctx, body);
  return out ? send(res, 200, out) : send(res, 202);
}
