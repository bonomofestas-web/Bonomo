// Vendas: regra única do dashboard comercial e do Modo TV (servidor). Sem imports.
// Cada contrato aprovado é uma venda; o lead ganho só entra quando não há contrato da mesma pessoa.

export interface ContractSale {
  id: string; venueId: string; total: number; closedAt: string;
  originLeadId?: string | null; contactId?: string | null; phone?: string | null;
  closerId?: string | null; sdrId?: string | null;
  clientName?: string | null; // nome do cadastro do contrato (para as listas do dashboard)
  clientAddress?: string | null; // endereco do cadastro do contrato (para o mapa de clientes)
}

export interface WonLead {
  id: string; venueId: string; contactId?: string | null; phone?: string | null;
  date?: string | null;   // data de fechamento; sem ela a venda não entra em período nenhum
  value: number; closerId?: string | null; sdrId?: string | null;
}

export interface Sale {
  key: string; venueId: string; day: string; total: number;
  closerId: string; sdrId: string; leadId: string; // '' quando não há
  name?: string; // nome do cliente no contrato
  address?: string; // endereco do cliente no contrato
}

const tail = (phone?: string | null) => {
  const d = String(phone || '').replace(/\D/g, '');
  return d.length >= 8 ? d.slice(-8) : '';
};

/** `undated` = leads ganhos sem contrato e sem data de fechamento. */
export function buildSales(contracts: ContractSale[], leads: WonLead[]): { sales: Sale[]; undated: WonLead[] } {
  const byLead = new Map<string, WonLead>();
  const byPerson = new Map<string, WonLead>();
  leads.forEach(l => {
    byLead.set(l.id, l);
    if (l.contactId) byPerson.set(`${l.venueId}|c|${l.contactId}`, l);
    if (tail(l.phone)) byPerson.set(`${l.venueId}|p|${tail(l.phone)}`, l);
  });
  const covered = new Set<string>();
  const sales: Sale[] = contracts.map(c => {
    const found = [
      c.originLeadId ? byLead.get(c.originLeadId) : undefined,
      c.contactId ? byPerson.get(`${c.venueId}|c|${c.contactId}`) : undefined,
      tail(c.phone) ? byPerson.get(`${c.venueId}|p|${tail(c.phone)}`) : undefined,
    ].filter((l): l is WonLead => Boolean(l));
    // todos os cards da mesma pessoa ficam cobertos pelo contrato
    leads.forEach(l => {
      if (l.venueId !== c.venueId) return;
      if (l.id === c.originLeadId || (c.contactId && l.contactId === c.contactId) || (tail(c.phone) && tail(l.phone) === tail(c.phone))) covered.add(l.id);
    });
    const lead = found[0];
    return {
      key: c.id, venueId: c.venueId, day: c.closedAt.slice(0, 10), total: c.total,
      closerId: c.closerId || lead?.closerId || '', sdrId: c.sdrId || lead?.sdrId || '', leadId: lead?.id || c.originLeadId || '',
      name: c.clientName || undefined, address: c.clientAddress || undefined,
    };
  });
  const undated: WonLead[] = [];
  leads.forEach(l => {
    if (covered.has(l.id)) return;
    if (!l.date) { undated.push(l); return; }
    sales.push({ key: l.id, venueId: l.venueId, day: l.date.slice(0, 10), total: l.value, closerId: l.closerId || '', sdrId: l.sdrId || '', leadId: l.id });
  });
  return { sales, undated };
}
