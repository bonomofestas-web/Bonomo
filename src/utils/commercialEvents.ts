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
  chain: string;     // remarcações do mesmo compromisso têm a mesma cadeia
  moved: boolean;    // este horário foi trocado por outro (a linha seguinte da cadeia)
  movedTo?: string;  // a data nova, quando foi trocado
  afterResched: boolean; // é a nova data de um compromisso já marcado antes
  bookedFor: string; // data para a qual foi marcado da primeira vez
  booked: boolean;   // conta como marcado: uma vez por cadeia, na data em que foi marcado pela primeira vez
  done: boolean;     // realizado
  finished: boolean; // realizado, falta ou cancelado
}

export function commitmentType(category?: string | null, type?: string | null): 'visit' | 'tasting' | null {
  if ((category || '').startsWith('tipo:')) return null; // tipo criado pelo negócio: fora dos indicadores de visita/degustação
  if (type === 'tasting' || /degusta/i.test(category || '')) return 'tasting';
  if (type === 'visit' || /visita/i.test(category || '')) return 'visit';
  return null;
}

const finish = (r: EventRow): CommercialEvent => ({
  ...r,
  chain: `${r.leadId}:${r.type}`,
  moved: false,
  afterResched: false,
  bookedFor: r.date,
  // ninguém marca depois da visita: registro lançado depois (importação) vale pela data da visita
  createdAt: r.date && (!r.createdAt || r.createdAt.slice(0, 10) > r.date.slice(0, 10)) ? r.date : r.createdAt,
  booked: !/cancel|resched|not_scheduled/i.test(r.status),
  done: r.status === 'completed',
  finished: r.status === 'completed' || r.status === 'no_show' || r.status === 'cancelled',
});

// Depois destes status, o próximo registro do mesmo tipo é o mesmo compromisso em nova data.
// Depois de um realizado, é um agendamento novo.
const REPLACEABLE = /resched|no_show|cancel/i;

/** Liga as datas de um mesmo compromisso: marcado uma vez; cada troca conta como remarcação e cada presença como comparecimento. */
function linkChains(events: CommercialEvent[]): CommercialEvent[] {
  const groups = new Map<string, CommercialEvent[]>();
  events.forEach(e => { const k = `${e.leadId}:${e.type}`; groups.set(k, [...(groups.get(k) || []), e]); });
  groups.forEach((list, key) => {
    list.sort((a, b) => String(a.createdAt).localeCompare(String(b.createdAt)) || String(a.date).localeCompare(String(b.date)));
    let start = 0;
    list.forEach((e, i) => {
      e.chain = `${key}:${start}`;
      e.afterResched = i > start;
      if (i < list.length - 1 && REPLACEABLE.test(e.status)) {
        const next = list[i + 1];
        e.moved = true;
        e.movedTo = next.date;
        e.booked = false;
        // remarcação simples: o agendamento continua de quem marcou
        if (/resched/i.test(e.status)) { next.sdrId = e.sdrId || next.sdrId; next.bookedById = e.bookedById || next.bookedById; }
        return;
      }
      e.createdAt = list[start].createdAt;
      e.bookedFor = list[start].date;
      start = i + 1;
    });
  });
  return events;
}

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
  return linkChains(out);
}
