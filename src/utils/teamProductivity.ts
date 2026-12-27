// Produção do dia por colaborador, calculada sobre o que já está carregado (leads com mensagens e tarefas).
// Sem consulta extra ao banco.
import type { Lead } from '../types/admin';

export interface CollaboratorDayStats {
  sentToday: number;          // mensagens enviadas hoje por ele (pelo sistema)
  waiting: number;            // conversas dele em que o cliente está esperando resposta
  avgResponseMs: number;      // tempo médio de resposta hoje (0 = sem amostra)
  tasksDoneToday: number;
  openLeads: number;          // leads ativos sob responsabilidade dele
}

const tsOf = (a: any) => new Date(a?.timestamp || 0).getTime() || 0;
const isChat = (a: any) => a?.type === 'contact' && !a?.metadata?.isViewAudit && Boolean((a.text || '').trim() || a.mediaUrl);
const isIncoming = (a: any) => /recebid|compartilhado/i.test(a?.title || '');

export const startOfToday = () => { const d = new Date(); d.setHours(0, 0, 0, 0); return d.getTime(); };

export function computeTeamDayStats(
  collaboratorIds: string[],
  leads: Lead[],
  tasks: Array<{ status?: string; completedAt?: string | null; assignedToIds?: string[] | null; customProperties?: Record<string, unknown> | null }>,
): Map<string, CollaboratorDayStats> {
  const since = startOfToday();
  const out = new Map<string, CollaboratorDayStats>();
  const ids = new Set(collaboratorIds);
  ids.forEach(id => out.set(id, { sentToday: 0, waiting: 0, avgResponseMs: 0, tasksDoneToday: 0, openLeads: 0 }));
  const deltas = new Map<string, number[]>();

  for (const l of leads) {
    const owner = (l.sdrId && ids.has(l.sdrId)) ? l.sdrId : (l.closerId && ids.has(l.closerId)) ? l.closerId : null;
    const stage = String(l.stage || '');
    if (owner && stage !== 'lost' && stage !== 'deal_closed') out.get(owner)!.openLeads += 1;
    const acts = (l.activities || []).filter(isChat).sort((a, b) => tsOf(a) - tsOf(b));
    if (!acts.length) continue;
    let waitingSince = 0;
    for (const a of acts) {
      const t = tsOf(a);
      if (isIncoming(a)) { if (!waitingSince) waitingSince = t; continue; }
      const author = a.authorId && ids.has(a.authorId) ? a.authorId : owner;
      if (author && t >= since) {
        if (a.authorId && ids.has(a.authorId)) out.get(a.authorId)!.sentToday += 1;
        if (waitingSince && waitingSince >= since) {
          const list = deltas.get(author) || [];
          list.push(t - waitingSince);
          deltas.set(author, list);
        }
      }
      waitingSince = 0;
    }
    if (owner && isIncoming(acts[acts.length - 1])) out.get(owner)!.waiting += 1;
  }

  for (const t of tasks) {
    if (t.status !== 'completed' || !t.completedAt || new Date(t.completedAt).getTime() < since) continue;
    // fechada em lote pela limpeza do sistema não é trabalho de ninguém
    if ((t.customProperties as { closedInBulk?: boolean } | undefined)?.closedInBulk) continue;
    (t.assignedToIds || []).forEach(id => { if (ids.has(id)) out.get(id)!.tasksDoneToday += 1; });
  }
  deltas.forEach((list, id) => { out.get(id)!.avgResponseMs = list.reduce((a, b) => a + b, 0) / list.length; });
  return out;
}

export const formatDuration = (ms: number) => {
  if (!ms) return '—';
  const m = Math.round(ms / 60000);
  if (m < 60) return `${m} min`;
  return `${Math.floor(m / 60)} h ${m % 60} min`;
};
