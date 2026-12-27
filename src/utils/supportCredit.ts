// Crédito entre o avatar de IA e o SDR de apoio dele. Uma regra só para dashboard, metas e ganhos.
// Sem imports: o servidor (Modo TV) usa a mesma regra.
type SupportFunnel = { venueDistributionConfig?: Record<string, { agentOwners?: Record<string, string> } | undefined> | null };

/**
 * O SDR de apoio só leva o mérito do lead que atendeu sozinho, ou que o avatar passou para a equipe.
 * Se o avatar já tinha atendido o lead e não o passou, o mérito é do avatar.
 */
export type CreditResolver = (leadId: string | undefined | null, personId: string | undefined | null, at?: string | number) => string;

/** Agendamento: quem marcou e é o SDR registrado nele fica com o mérito, mesmo que o avatar tenha conversado antes. */
export const appointmentCredit = (e: { leadId: string; sdrId: string; bookedById?: string; createdAt?: string; date?: string }, credit: CreditResolver): string =>
  (e.bookedById && e.bookedById === e.sdrId ? e.sdrId : credit(e.leadId, e.sdrId, e.createdAt || e.date) || e.sdrId);

export const keepCredit: CreditResolver = (_lead, person) => person || '';

const SLACK = 300_000; // mensagem registrada logo depois da marcação ainda conta (mesma folga da participação)

/** `${unidade}|${pessoa}` -> avatares de quem a pessoa é SDR de apoio. */
export const supportMap = (funnels: SupportFunnel[]): Map<string, Set<string>> => {
  const map = new Map<string, Set<string>>();
  funnels.forEach(f => Object.entries(f.venueDistributionConfig || {}).forEach(([venueId, cfg]) => {
    Object.entries(cfg?.agentOwners || {}).forEach(([agentId, personId]) => {
      const key = `${venueId}|${personId}`;
      map.set(key, (map.get(key) || new Set<string>()).add(agentId));
    });
  }));
  return map;
};

export const createCreditResolver = (input: {
  support: Map<string, Set<string>>;
  leads: { id: string; venueId: string }[];
  agentFirst: Map<string, number>; // `${avatar}|${lead}` -> primeira mensagem
  handoffs: Map<string, number[]>; // lead -> quando o avatar passou para a equipe
}): CreditResolver => {
  const venueOf = new Map(input.leads.map(l => [l.id, l.venueId]));
  return (leadId, personId, at) => {
    if (!leadId || !personId) return personId || '';
    const agents = input.support.get(`${venueOf.get(leadId)}|${personId}`);
    if (!agents) return personId;
    const time = typeof at === 'number' ? at : at ? new Date(at.length === 10 ? `${at}T23:59:59` : at).getTime() : Date.now();
    const limit = (Number.isNaN(time) ? Date.now() : time) + SLACK;
    for (const agentId of agents) {
      const first = input.agentFirst.get(`${agentId}|${leadId}`);
      if (first === undefined || first > limit) continue;
      if (!(input.handoffs.get(leadId) || []).some(h => h >= first && h <= limit)) return agentId;
    }
    return personId;
  };
};
