/** Busca de lead por relevância: sem acento, sem emoji, e o nome certo vem primeiro. */

export const normalizeSearch = (v?: string | null): string =>
  (v || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

const textScore = (field: string | null | undefined, q: string, words: string[]): number => {
  const f = normalizeSearch(field);
  if (!f || !q) return 0;
  if (f === q) return 100;
  if (f.startsWith(q)) return 90;
  const tokens = f.split(' ');
  if (words.every(w => tokens.some(t => t.startsWith(w)))) return 80;
  if (f.includes(q)) return 60;
  return words.every(w => f.includes(w)) ? 50 : 0;
};

export interface SearchableLead {
  name?: string | null;
  phone?: string | null;
  code?: string | null;
  debutanteName?: string | null;
  payerName?: string | null;
  contacts?: Array<{ name?: string | null; phone?: string | null }> | null;
}

/** 0 = não casou. 100 = nome, código ou telefone exato. Nome do lead pesa mais que os demais campos. */
export function leadSearchScore(lead: SearchableLead, term: string): number {
  const q = normalizeSearch(term);
  if (!q) return 0;
  const words = q.split(' ');
  let best = textScore(lead.name, q, words);
  const others = [lead.debutanteName, lead.payerName, ...(lead.contacts || []).map(c => c.name)];
  for (const o of others) best = Math.max(best, textScore(o, q, words) - 5);

  const code = normalizeSearch(lead.code);
  if (code && code === q) return 100;
  if (code && q.length >= 4 && code.includes(q)) best = Math.max(best, 60);

  // telefone só quando o que foi digitado é um número
  const digits = term.replace(/\D/g, '');
  if (digits.length >= 4 && !/[a-z]/i.test(term)) {
    for (const p of [lead.phone, ...(lead.contacts || []).map(c => c.phone)]) {
      const d = (p || '').replace(/\D/g, '');
      if (!d) continue;
      if (d === digits || (digits.length >= 8 && d.endsWith(digits.slice(-8)))) return 100;
      if (d.includes(digits)) best = Math.max(best, 70);
    }
  }
  return Math.max(best, 0);
}
