// Caixa de entrada: o lead e a ficha; cada contato dela que tem conversa ganha a propria linha (todas abrem a mesma ficha).
import type { Lead, LeadActivity } from '../types/admin';
import { getLeadConversationTime } from './leadSorting';

export type InboxRow = Lead & {
  rowKey: string;
  /** Preenchido quando a linha e de um contato da ficha (nao do numero principal) */
  rowContact?: { name: string; phone: string };
  /** 8 digitos finais da conversa desta linha; vazio quando o lead tem uma linha so */
  rowTail?: string;
  /** Todos os numeros da pessoa desta linha (principal e extras) */
  rowTails?: string[];
  /** Segunda linha em diante do mesmo lead (sem menu de acoes repetido) */
  rowExtra?: boolean;
};

export const phoneTail = (p?: string | null): string => {
  const d = String(p || '').replace(/\D/g, '');
  return d.length >= 8 ? d.slice(-8) : '';
};

/** Numero (8 digitos finais) -> pessoa da ficha ('main' ou id do contato). Numero extra aponta para o dono. */
export function personByTail(lead: Pick<Lead, 'phone' | 'contacts'>): Map<string, string> {
  const out = new Map<string, string>();
  const main = phoneTail(lead.phone);
  if (main) out.set(main, 'main');
  const list = lead.contacts || [];
  for (const c of list) {
    const t = phoneTail(c.phone);
    if (!t || out.has(t)) continue;
    const owner = c.phoneOf && (c.phoneOf === 'main' || list.some(o => o.id === c.phoneOf && !o.phoneOf)) ? c.phoneOf : '';
    // dono com o mesmo numero do principal conta como o principal
    const ownerTail = owner && owner !== 'main' ? phoneTail(list.find(o => o.id === owner)?.phone) : '';
    out.set(t, ownerTail && ownerTail === main ? 'main' : owner || c.id || t);
  }
  return out;
}

const isChat = (a: LeadActivity) => a.type === 'contact' && (a as any).metadata?.isViewAudit !== true;
const isIncoming = (a: LeadActivity) => /recebid/i.test(a.title || '') || a.authorId === 'lead';
const tailOfActivity = (a: LeadActivity) => {
  const m = ((a as any).metadata || {}) as Record<string, string>;
  return phoneTail(isIncoming(a) ? m.fromPhone || m.customerPhone || m.phone : m.recipientPhone || m.fromPhone || m.customerPhone || m.phone);
};

export function splitByContact(lead: Lead): InboxRow[] {
  const single: InboxRow = { ...lead, rowKey: lead.id };
  const main = phoneTail(lead.phone);
  const persons = personByTail(lead);
  const contacts = new Map<string, { name: string; phone: string }>();
  for (const c of lead.contacts || []) {
    const person = persons.get(phoneTail(c.phone));
    if (!person || person === 'main' || contacts.has(person)) continue;
    const owner = (lead.contacts || []).find(o => o.id === person) || c;
    contacts.set(person, { name: owner.name || owner.phone || 'Contato', phone: (owner.phone || c.phone) as string });
  }
  if (contacts.size === 0) return [single];

  // mensagem sem numero, ou de numero que nao e de um contato, fica na linha do numero principal
  const groups = new Map<string, LeadActivity[]>();
  for (const a of lead.activities || []) {
    if (!isChat(a)) continue;
    const person = persons.get(tailOfActivity(a));
    const key = person && contacts.has(person) ? person : '';
    const list = groups.get(key);
    if (list) list.push(a); else groups.set(key, [a]);
  }
  if (![...groups.keys()].some(Boolean)) return [single];

  const rows: InboxRow[] = [...groups.entries()].map(([key, acts]) => {
    const last = acts.reduce((x, y) => (new Date(y.timestamp || 0).getTime() >= new Date(x.timestamp || 0).getTime() ? y : x));
    const tails = [...persons.entries()].filter(([, who]) => who === (key || 'main')).map(([t]) => t);
    return {
      ...lead,
      activities: acts,
      lastMessageText: last.text,
      lastMessageAt: last.timestamp,
      lastMessageDirection: isIncoming(last) ? 'incoming' : 'outgoing',
      avatarUrl: key ? undefined : lead.avatarUrl,
      notes: key ? undefined : lead.notes,
      rowKey: `${lead.id}:${key || 'main'}`,
      rowTail: tails[0] || main,
      rowTails: tails,
      rowContact: key ? contacts.get(key) : undefined,
    } as InboxRow;
  }).sort((x, y) => getLeadConversationTime(y) - getLeadConversationTime(x));

  // nao lidas: ficam so na linha da mensagem recebida mais recente
  const incomingAt = (r: InboxRow) => Math.max(0, ...(r.activities || []).filter(isIncoming).map(a => new Date(a.timestamp || 0).getTime()));
  const owner = rows.reduce((x, y) => (incomingAt(y) > incomingAt(x) ? y : x));
  return rows.map((r, i) => ({ ...r, unreadCount: r === owner ? lead.unreadCount : 0, rowExtra: i > 0 }));
}
