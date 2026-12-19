import { isDemoMode } from '../demo/demoMode';
import { supabase, isSupabaseConfigured } from '../lib/supabase';
import { classifyChatActivity } from '../utils/chatActivity';
import { agentIdsService } from './agentIdsService';
import type { CommercialFunnel, Lead } from '../types/admin';

/**
 * Tempo de resposta do COMERCIAL (pos-venda nunca entra: quem chama filtra os leads comerciais).
 * Um par = uma mensagem do cliente sem resposta ate a proxima mensagem da equipe. Regras:
 * - o numero e a MEDIANA (tempo tipico), em dois indicadores: 1a resposta (lead novo) e demais respostas;
 * - "Conversa Encerrada" para o contador, e o "obrigado/ok" depois dela nao abre nova espera;
 * - pessoas: so conta o horario comercial (8h as 20h, todos os dias, Brasilia); agentes de IA: tempo real;
 * Bot/automacao nao responde.
 */
export interface ResponsePair {
  leadId: string;
  clientAt: number;
  replyAt: number;
  minutes: number;
  responderId?: string;
  isFirst: boolean; // primeira resposta ao lead
}

export interface ResponseWindowStats {
  avgAll: number | null;   // mediana das respostas que nao sao a 1a do lead
  avgFirst: number | null; // mediana da 1a resposta (leads criados na janela)
  pairs: number;
  firstCount: number;
}

export interface ResponderStats { avgAll: number | null; avgFirst: number | null; pairs: number }

interface ActivityRow { lead_id: string; type: string; title: string; text?: string | null; timestamp: string; author_id: string | null; author_name?: string | null; metadata?: Record<string, any> | null }

export const median = (values: number[]): number | null => {
  if (!values.length) return null;
  const s = [...values].sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};

const HOUR = 3_600_000;
const BR_OFFSET = 3 * HOUR; // Brasilia e UTC-3 o ano todo
const OPEN_HOUR = 8;
const CLOSE_HOUR = 20;

/** Minutos entre dois instantes contando apenas das 8h as 20h de Brasilia. */
export const businessMinutes = (from: number, to: number): number => {
  const a = from - BR_OFFSET;
  const b = to - BR_OFFSET;
  let total = 0;
  for (let day = Math.floor(a / (24 * HOUR)) * 24 * HOUR; day < b; day += 24 * HOUR) {
    total += Math.max(0, Math.min(b, day + CLOSE_HOUR * HOUR) - Math.max(a, day + OPEN_HOUR * HOUR));
  }
  return total / 60_000;
};

const ACK = new Set(('ok okay okk obrigado obrigada obg brigado brigada muito mt muitissimo valeu vlw blz beleza perfeito combinado certo certinho show otimo '
  + 'ta esta bom tudo bem de nada amem igualmente entendi agradeco grata grato vc voce tambem viu linda querida boa noite tarde dia ate mais logo abraco beijo bjs').split(' '));

const ACK_CORE = new Set('ok okay okk obrigado obrigada obg brigado brigada valeu vlw blz beleza perfeito combinado certo certinho show otimo amem igualmente entendi agradeco grata grato nada'.split(' '));

/** "Obrigado", "ok", so emoji: mensagem que encerra o assunto e nao pede resposta. */
export const isClosingAck = (text?: string | null): boolean => {
  const t = String(text || '').trim();
  if (t.includes('?') || t.startsWith('[')) return false;
  const words = t.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z\s]/g, ' ').split(/\s+/).filter(Boolean);
  const norm = words.map(w => w.replace(/(.)\1{2,}/g, '$1'));
  // so cumprimento ("bom dia") e o cliente retomando a conversa: conta
  return norm.length <= 8 && norm.every(w => ACK.has(w)) && (!norm.length || norm.some(w => ACK_CORE.has(w)));
};

/** Funcao pura: monta os pares de resposta de uma conversa (atividades de um unico lead). */
export const buildResponsePairs = (
  leadId: string,
  rows: ActivityRow[],
  collaboratorIds: Set<string>,
  fallbackResponderId?: string,
  agentIds: Set<string> = new Set(),
): ResponsePair[] => {
  const sorted = [...rows].sort((a, b) => new Date(a.timestamp).getTime() - new Date(b.timestamp).getTime());
  const pairs: ResponsePair[] = [];
  let pendingSince: number | null = null;
  let hadReply = false;
  let closed = false;

  sorted.forEach(row => {
    const t = new Date(row.timestamp).getTime();
    if (!Number.isFinite(t)) return;
    const kind = classifyChatActivity({
      type: row.type, title: row.title, authorId: row.author_id, authorName: row.author_name, metadata: row.metadata,
    }, collaboratorIds);
    if (kind === 'client') {
      if (closed && isClosingAck(row.text)) return; // agradecimento depois de encerrada: nao abre espera
      closed = false;
      if (pendingSince === null) pendingSince = t; // varias seguidas contam a partir da primeira
      return;
    }
    if (kind === 'session_end') { pendingSince = null; closed = true; return; }
    if (kind === 'team') closed = false;
    if (kind === 'team' && pendingSince !== null) {
      // Mensagens do celular/web chegam sem autor: atribui ao responsavel do lead
      const responderId = row.author_id && collaboratorIds.has(row.author_id) ? row.author_id : fallbackResponderId;
      pairs.push({
        leadId,
        clientAt: pendingSince,
        replyAt: t,
        minutes: responderId && agentIds.has(responderId) ? Math.max(0, (t - pendingSince) / 60000) : businessMinutes(pendingSince, t),
        responderId,
        isFirst: !hadReply,
      });
      hadReply = true;
      pendingSince = null;
    }
  });
  return pairs;
};

/** Funcao pura: resume os pares em uma janela [start, end] (ms). */
export const summarizeResponsePairs = (
  pairs: ResponsePair[],
  windowMs: { start: number; end: number },
  leadCreatedAt: Map<string, number>,
): { total: ResponseWindowStats; byResponder: Map<string, ResponderStats> } => {
  const inWin = (t: number) => t >= windowMs.start && t <= windowMs.end;
  const all = pairs.filter(p => inWin(p.replyAt));
  // 1a resposta: leads CRIADOS na janela (a conversa nasce nela). Ela nao entra de novo no tempo de resposta.
  const first = pairs.filter(p => p.isFirst && inWin(leadCreatedAt.get(p.leadId) ?? p.clientAt));
  const firstSet = new Set(first);
  const rest = all.filter(p => !firstSet.has(p));

  const total: ResponseWindowStats = {
    avgAll: median(rest.map(p => p.minutes)),
    avgFirst: median(first.map(p => p.minutes)),
    pairs: all.length,
    firstCount: first.length,
  };

  const ids = new Set<string>();
  [...all, ...first].forEach(p => { if (p.responderId) ids.add(p.responderId); });
  const byResponder = new Map<string, ResponderStats>();
  ids.forEach(id => {
    const a = rest.filter(p => p.responderId === id);
    const f = first.filter(p => p.responderId === id);
    byResponder.set(id, { avgAll: median(a.map(p => p.minutes)), avgFirst: median(f.map(p => p.minutes)), pairs: all.filter(p => p.responderId === id).length });
  });
  return { total, byResponder };
};

const CHUNK = 120;
const PAGE = 1000;
const MAX_PAGES = 100;
/** Cache em memoria: o mesmo escopo/janela nao volta ao banco por 10 min (protege a banda do plano gratuito). */
const CACHE_TTL_MS = 10 * 60 * 1000;
const pairsCache = new Map<string, { at: number; value: { pairs: ResponsePair[]; truncated: boolean } }>();

export const responseTimeService = {
  /**
   * Busca as atividades de conversa dos leads COMERCIAIS informados e monta os pares.
   * `leadIds` ja deve conter so leads comerciais do escopo (master/unidades) do usuario.
   */
  async fetchPairs(params: {
    leadIds: string[];
    startMs: number;
    endMs: number;
    collaboratorIds: Set<string>;
    ownerByLead: Map<string, string>;
  }): Promise<{ pairs: ResponsePair[]; truncated: boolean }> {
    if (isDemoMode) return { pairs: JSON.parse(localStorage.getItem('f5_demo_response_pairs') || '[]'), truncated: false };
    const { leadIds, startMs, endMs, collaboratorIds, ownerByLead } = params;
    if (!isSupabaseConfigured || leadIds.length === 0) return { pairs: [], truncated: false };
    // Margem antes da janela: a pergunta do cliente pode ter vindo antes da resposta
    const cacheKey = `${leadIds.length}:${[...leadIds].sort().slice(0, 40).join(',')}:${Math.floor(startMs / 3600000)}:${Math.floor(endMs / 3600000)}`;
    const hit = pairsCache.get(cacheKey);
    if (hit && Date.now() - hit.at < CACHE_TTL_MS) return hit.value;
    const agentIds = new Set(await agentIdsService.list());
    const known = new Set([...collaboratorIds, ...agentIds]); // o agente responde como ele mesmo, nao como o SDR
    const fromIso = new Date(startMs - 7 * 86400000).toISOString();
    const toIso = new Date(endMs).toISOString();
    const byLead = new Map<string, ActivityRow[]>();
    let truncated = false;
    let pagesUsed = 0;

    // Lotes de leads buscados em paralelo (até 4 ao mesmo tempo); as páginas de cada lote seguem em ordem
    const chunks: string[][] = [];
    for (let i = 0; i < leadIds.length; i += CHUNK) chunks.push(leadIds.slice(i, i + CHUNK));
    let nextChunk = 0;
    const runChunk = async (chunk: string[]) => {
      for (let page = 0; page < MAX_PAGES; page++) {
        if (pagesUsed >= MAX_PAGES) { truncated = true; break; } // limite total: avisa que ficou incompleto
        pagesUsed += 1;
        const { data, error } = await supabase
          .from('lead_activities')
          .select('lead_id, type, title, text, timestamp, author_id, author_name, metadata')
          .in('lead_id', chunk)
          .in('type', ['contact', 'whatsapp', 'creation'])
          .gte('timestamp', fromIso)
          .lte('timestamp', toIso)
          .order('timestamp', { ascending: true })
          .range(page * PAGE, page * PAGE + PAGE - 1);
        if (error) throw error;
        (data || []).forEach(row => {
          const list = byLead.get(row.lead_id as string);
          if (list) list.push(row as ActivityRow); else byLead.set(row.lead_id as string, [row as ActivityRow]);
        });
        if (!data || data.length < PAGE) break;
        if (page === MAX_PAGES - 1) truncated = true;
      }
    };
    const worker = async () => {
      while (nextChunk < chunks.length) {
        const idx = nextChunk++;
        await runChunk(chunks[idx]);
      }
    };
    await Promise.all(Array.from({ length: Math.min(4, chunks.length) }, () => worker()));

    const pairs: ResponsePair[] = [];
    byLead.forEach((rows, leadId) => {
      pairs.push(...buildResponsePairs(leadId, rows, known, ownerByLead.get(leadId), agentIds));
    });
    const value = { pairs, truncated };
    if (pairsCache.size > 30) pairsCache.clear();
    pairsCache.set(cacheKey, { at: Date.now(), value });
    return value;
  },
};

/**
 * Tempo de resposta COMERCIAL de uma unidade em uma janela (datas YYYY-MM-DD, inclusivas).
 * Usado pelas metas (progresso e virada de periodo). Leads de funis de pos-venda ficam de fora.
 */
export const summarizeVenueResponseWindow = async (params: {
  leads: Lead[];
  funnels: Pick<CommercialFunnel, 'id' | 'isPostSale'>[];
  collaboratorIds: Set<string>;
  venueId: string;
  startsOn: string;
  endsOn: string;
}): Promise<{ total: ResponseWindowStats; byResponder: Map<string, ResponderStats> }> => {
  const commercial = new Set(params.funnels.filter(f => !f.isPostSale).map(f => f.id));
  const ids: string[] = [];
  const created = new Map<string, number>();
  const owner = new Map<string, string>();
  params.leads.forEach(l => {
    if (l.venueId !== params.venueId || l.isRemovedFromFunnel) return;
    if (l.funnelId && !commercial.has(l.funnelId)) return;
    ids.push(l.id);
    created.set(l.id, new Date(l.createdAt).getTime());
    const o = l.sdrId || l.closerId;
    if (o) owner.set(l.id, o);
  });
  const startMs = new Date(`${params.startsOn}T00:00:00`).getTime();
  const endMs = new Date(`${params.endsOn}T23:59:59.999`).getTime();
  const { pairs } = await responseTimeService.fetchPairs({
    leadIds: ids, startMs, endMs, collaboratorIds: params.collaboratorIds, ownerByLead: owner,
  });
  return summarizeResponsePairs(pairs, { start: startMs, end: endMs }, created);
};
