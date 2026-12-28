import { isDemoMode } from '../demo/demoMode';
import { supabase, isSupabaseConfigured } from '../lib/supabase';
import { agentIdsService } from './agentIdsService';
import type { CommercialFunnel, Lead } from '../types/admin';
import { classifyChatActivity } from '../utils/chatActivity';
import { buildResponsePairs, summarizeResponsePairs, type ActivityRow, type ResponsePair, type ResponderStats, type ResponseWindowStats } from '../utils/responseTime';

export * from '../utils/responseTime';

const CHUNK = 120;
const PAGE = 1000;
const MAX_PAGES = 100;
// Só o que o cálculo usa: texto e metadata inteiros pesavam dezenas de MB por período
const PAIR_COLUMNS = 'id, lead_id, type, title, timestamp, author_id, author_name, from_me:metadata->fromMe, view_audit:metadata->isViewAudit, session_end:metadata->isSessionEnd';
type PairRow = ActivityRow & { id: string };

/** O texto só decide uma coisa: "ok" e "obrigado" depois de conversa encerrada. Busca apenas o dessas mensagens. */
async function fillClosingTexts(byLead: Map<string, PairRow[]>, known: Set<string>) {
  const wanted = new Map<string, PairRow>();
  byLead.forEach(rows => {
    let closed = false;
    rows.forEach(row => {
      const kind = classifyChatActivity({ type: row.type, title: row.title, authorId: row.author_id, authorName: row.author_name, metadata: row.metadata }, known);
      if (kind === 'session_end') closed = true;
      else if (kind === 'team') closed = false;
      else if (kind === 'client' && closed) wanted.set(row.id, row);
    });
  });
  const ids = Array.from(wanted.keys());
  const chunks: string[][] = [];
  for (let i = 0; i < ids.length; i += CHUNK) chunks.push(ids.slice(i, i + CHUNK));
  for (let i = 0; i < chunks.length; i += 4) {
    await Promise.all(chunks.slice(i, i + 4).map(async chunk => {
      const { data, error } = await supabase.from('lead_activities').select('id, text').in('id', chunk);
      if (error) throw error;
      (data || []).forEach(r => { const row = wanted.get(r.id as string); if (row) row.text = r.text as string; });
    }));
  }
}

/** Cache em memoria: o mesmo escopo/janela nao volta ao banco por 10 min (protege a banda do plano gratuito). */
const CACHE_TTL_MS = 10 * 60 * 1000;
const pairsCache = new Map<string, { at: number; value: { pairs: ResponsePair[]; truncated: boolean } }>();

/** Última vez que a conversa se mexeu. Sem atividade desde o início da janela não há resposta a medir (e a base inteira estouraria o limite de páginas). */
export const lastConversationAt = (l: Pick<Lead, 'lastMessageAt' | 'lastInteractionAt' | 'createdAt'>): number =>
  Math.max(...[l.lastMessageAt, l.lastInteractionAt, l.createdAt].map(d => (d ? Date.parse(d) || 0 : 0)));

// a chave do cache considera todos os leads, não só os primeiros
const hashIds = (ids: string[]) => {
  let h = 0;
  for (const id of [...ids].sort()) for (let i = 0; i < id.length; i++) h = (h * 31 + id.charCodeAt(i)) | 0;
  return h;
};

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
    const cacheKey = `${leadIds.length}:${hashIds(leadIds)}:${Math.floor(startMs / 3600000)}:${Math.floor(endMs / 3600000)}`;
    const hit = pairsCache.get(cacheKey);
    if (hit && Date.now() - hit.at < CACHE_TTL_MS) return hit.value;
    const agentIds = new Set(await agentIdsService.list());
    const known = new Set([...collaboratorIds, ...agentIds]); // o agente responde como ele mesmo, nao como o SDR
    const fromIso = new Date(startMs - 7 * 86400000).toISOString();
    const toIso = new Date(endMs).toISOString();
    const byLead = new Map<string, PairRow[]>();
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
          .select(PAIR_COLUMNS)
          .in('lead_id', chunk)
          .in('type', ['contact', 'whatsapp', 'creation'])
          .gte('timestamp', fromIso)
          .lte('timestamp', toIso)
          .order('timestamp', { ascending: true })
          .order('id')
          .range(page * PAGE, page * PAGE + PAGE - 1);
        if (error) throw error;
        (data || []).forEach((raw: any) => {
          const { from_me, view_audit, session_end, ...base } = raw;
          const row: PairRow = { ...base, metadata: { fromMe: from_me ?? undefined, isViewAudit: view_audit ?? undefined, isSessionEnd: session_end ?? undefined } };
          const list = byLead.get(row.lead_id);
          if (list) list.push(row); else byLead.set(row.lead_id, [row]);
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

    await fillClosingTexts(byLead, known);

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
  const startMs = new Date(`${params.startsOn}T00:00:00`).getTime();
  params.leads.forEach(l => {
    if (l.venueId !== params.venueId || l.isRemovedFromFunnel) return;
    if (l.funnelId && !commercial.has(l.funnelId)) return;
    if (lastConversationAt(l) < startMs) return;
    ids.push(l.id);
    created.set(l.id, new Date(l.createdAt).getTime());
    const o = l.sdrId || l.closerId;
    if (o) owner.set(l.id, o);
  });
  const endMs = new Date(`${params.endsOn}T23:59:59.999`).getTime();
  const { pairs } = await responseTimeService.fetchPairs({
    leadIds: ids, startMs, endMs, collaboratorIds: params.collaboratorIds, ownerByLead: owner,
  });
  return summarizeResponsePairs(pairs, { start: startMs, end: endMs }, created);
};
