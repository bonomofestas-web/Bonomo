// Visitas e degustações para os indicadores: regra única do dashboard e do Modo TV (servidor). Sem imports.

export interface EventRow {
  leadId: string; type: 'visit' | 'tasting'; status: string;
  date: string;       // data do compromisso
  createdAt: string;  // quando foi marcado
  sdrId: string;      // SDR gravado no agendamento ('' = vale o do lead)
  bookedById?: string; // quem marcou (agente de IA assina o agendamento; o SDR fica de apoio)
}

export interface CommitmentLike {
  status?: string; date?: string; scheduledAt?: string; completedAt?: string; createdAt?: string; scheduled?: boolean;
}

export interface LeadCommitments { id: string; sdrId?: string; visit?: CommitmentLike | null; tasting?: CommitmentLike | null }

export interface CommercialEvent extends EventRow {
  booked: boolean;   // conta como marcado (não cancelado nem remarcado)
  done: boolean;     // realizado
  finished: boolean; // realizado, falta ou cancelado
}

export function commitmentType(category?: string | null, type?: string | null): 'visit' | 'tasting' | null {
  if ((category || '').startsWith('tipo:')) return null; // tipo criado pela unidade: fora dos indicadores de visita/degustação
  if (type === 'tasting' || /degusta/i.test(category || '')) return 'tasting';
  if (type === 'visit' || /visita/i.test(category || '')) return 'visit';
  return null;
}

const finish = (r: EventRow): CommercialEvent => ({
  ...r,
  // ninguém marca depois da visita: registro lançado depois (importação) vale pela data da visita
  createdAt: r.date && (!r.createdAt || r.createdAt.slice(0, 10) > r.date.slice(0, 10)) ? r.date : r.createdAt,
  booked: !/cancel|resched|not_scheduled/i.test(r.status),
  done: r.status === 'completed',
  finished: r.status === 'completed' || r.status === 'no_show' || r.status === 'cancelled',
});

/**
 * Cada linha da agenda conta uma vez, com o SDR registrado nela. O compromisso que só existe na ficha do lead
 * (registro antigo, sem linha na agenda) entra como complemento.
 */
export function buildCommercialEvents(rows: EventRow[], leads: LeadCommitments[]): CommercialEvent[] {
  const byId = new Map(leads.map(l => [l.id, l]));
  const seen = new Set<string>();
  const out: CommercialEvent[] = [];
  rows.forEach(r => {
    const lead = byId.get(r.leadId);
    if (!lead) return;
    seen.add(`${r.leadId}:${r.type}`);
    out.push(finish({ ...r, sdrId: r.sdrId || lead.sdrId || '' }));
  });
  leads.forEach(l => {
    (['visit', 'tasting'] as const).forEach(type => {
      const c = l[type];
      if (!c || c.scheduled === false || seen.has(`${l.id}:${type}`)) return;
      const date = c.completedAt || c.date || c.scheduledAt || '';
      out.push(finish({
        leadId: l.id, type, status: c.status || 'scheduled', date,
        createdAt: c.createdAt || c.scheduledAt || date, sdrId: l.sdrId || '',
      }));
    });
  });
  return out;
}
