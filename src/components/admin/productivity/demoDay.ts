// Dia fictício (bem cheio) para ver a tela no ambiente local. Só é carregado em desenvolvimento; nada vai para o banco.
import type { ActionRow, CallEvent, DayData, Segment } from '../../../services/productivityService';

const FIRST = ['Mariana', 'Carlos', 'Juliana', 'Rafael', 'Beatriz', 'Fernanda', 'Lucas', 'Patrícia', 'Gustavo', 'Camila', 'Eduardo', 'Larissa', 'Thiago', 'Aline'];
const LAST = ['Alves', 'Menezes', 'Prado', 'Torres', 'Lima', 'Souza', 'Ribeiro', 'Nunes'];
const LEADS = Array.from({ length: 56 }, (_, i) => `${FIRST[i % FIRST.length]} ${LAST[(i * 3 + Math.floor(i / FIRST.length)) % LAST.length]}`);
export const DEMO_NAMES: Record<string, string> = Object.fromEntries(LEADS.map((name, i) => [`demo-lead-${i}`, name]));

// cada pessoa: jornada em blocos e o jeito de trabalhar
const PROFILES = [
  { id: 'demo-ana', name: 'Ana (exemplo)', periods: [['08:02', '12:05'], ['13:05', '18:10']], pause: 0.14, long: 0.03, mix: ['whatsapp', 'whatsapp', 'whatsapp', 'whatsapp', 'crm', 'tasks', 'agenda'], phone: 0.08 },
  { id: 'demo-bruno', name: 'Bruno (exemplo)', periods: [['09:18', '12:20'], ['14:05', '17:45']], pause: 0.3, long: 0.16, mix: ['dashboard', 'dashboard', 'whatsapp', 'crm', 'contacts', 'home'], phone: 0.05 },
  { id: 'demo-carla', name: 'Carla (exemplo)', periods: [['07:45', '11:58'], ['13:00', '17:20']], pause: 0.18, long: 0.05, mix: ['whatsapp', 'whatsapp', 'post-sale-crm', 'contracts', 'finance', 'agenda', 'leads'], phone: 0.2 },
  { id: 'demo-diego', name: 'Diego (exemplo)', periods: [['10:00', '13:10'], ['14:10', '20:30']], pause: 0.22, long: 0.07, mix: ['whatsapp', 'whatsapp', 'followups', 'crm', 'agenda', 'quick-messages'], phone: 0.35 },
  { id: 'demo-elisa', name: 'Elisa (exemplo)', periods: [['08:30', '12:00'], ['13:00', '17:30']], pause: 0.2, long: 0.09, mix: ['whatsapp', 'crm', 'crm', 'tasks', 'venue-events', 'dashboard'], phone: 0.1 },
];
export const DEMO_PEOPLE = PROFILES.map(p => ({ id: p.id, name: p.name, avatarUrl: undefined as string | undefined, active: true }));

const PHRASES = ['Oi! Passando para confirmar a sua visita.', 'Segue a proposta atualizada.', 'Posso te ligar em 10 minutos?', 'Temos essa data disponível.', 'Enviei as fotos do salão.', 'Ficou alguma dúvida sobre o pacote?', 'Combinado, até sábado!'];
const STAGES = ['Qualificação', 'Visita agendada', 'Proposta enviada', 'Negociação', 'Fechamento'];

export function demoDay(day: string): DayData {
  const at = (time: string) => new Date(`${day}T${time}:00`).getTime();
  const segments: Segment[] = [];
  const actions: ActionRow[] = [];
  const calls: CallEvent[] = [];
  PROFILES.forEach((person, index) => {
    let seed = [...`${day}${person.id}`].reduce((a, c) => (a * 31 + c.charCodeAt(0)) % 2147483647, 7) || 1;
    const rand = () => { seed = (seed * 48271) % 2147483647; return seed / 2147483647; };
    const between = (a: number, b: number) => Math.round(a + rand() * (b - a));
    const pick = <T,>(list: T[]) => list[Math.floor(rand() * list.length)];
    let n = 0;
    person.periods.forEach(([startTime, endTime]) => {
      let t = at(startTime) + between(0, 8) * 60_000;
      const end = at(endTime) - between(0, 10) * 60_000;
      while (t < end) {
        const view = pick(person.mix);
        const to = Math.min(end, t + between(3, view === 'whatsapp' ? 16 : 12) * 60_000);
        const hasLead = ['whatsapp', 'crm', 'followups', 'post-sale-crm', 'contracts'].includes(view);
        const lead = hasLead ? `demo-lead-${(index * 9 + between(0, 19)) % LEADS.length}` : '';
        const mobile = rand() < person.phone;
        segments.push({ collaboratorId: person.id, from: t, to, productive: true, view, entityType: lead ? 'lead' : 'none', entityId: lead, entityLabel: lead ? DEMO_NAMES[lead] : '', mobile });
        const push = (when: number, type: string, title: string, text: string) => actions.push({ id: `${person.id}-${n++}`, collaboratorId: person.id, leadId: lead, at: when, type, title, text });
        if (lead && (view === 'whatsapp' || view === 'followups')) {
          for (let m = t + between(20, 90) * 1000; m < to; m += between(60, 260) * 1000) push(m, 'contact', 'Mensagem enviada', pick(PHRASES));
        }
        if (lead) {
          const when = () => t + Math.floor(rand() * (to - t));
          if (rand() < (view === 'crm' ? 0.75 : 0.12)) { const s = between(0, STAGES.length - 2); push(when(), 'status_change', `Moveu de "${STAGES[s]}" para "${STAGES[s + 1]}"`, ''); }
          if (rand() < 0.16) push(when(), 'task_created', 'Criou tarefa', 'Retornar com a proposta');
          if (rand() < 0.08) push(when(), 'task_completed', 'Concluiu tarefa', 'Confirmar visita');
          if (rand() < 0.1) push(when(), 'note', 'Anotação', 'Prefere contato no fim da tarde.');
          if (rand() < 0.06) push(when(), 'appointment', 'Agendou visita', 'Sábado, 10h');
          if (rand() < 0.11) {
            const from = to - between(1, 2) * 60_000;
            const answered = rand() < 0.7;
            const seconds = answered ? between(50, 480) : 0;
            calls.push({ id: `${person.id}-call-${n++}`, collaboratorId: person.id, leadId: lead, from, to: from + seconds * 1000, direction: rand() < 0.75 ? 'out' : 'in', status: answered ? 'ended' : 'missed' });
          }
        }
        t = to;
        const r = rand();
        const pause = r < person.long ? between(12, 45) : r < person.pause + person.long ? between(1, 9) : 0;
        if (pause) {
          // o sistema aberto sem ação (até parar de contar, depois de 15 min)
          segments.push({ collaboratorId: person.id, from: t, to: Math.min(end, t + Math.min(pause, 15) * 60_000), productive: false, view, entityType: 'none', entityId: '', entityLabel: '', mobile: false });
          t += pause * 60_000;
        }
      }
    });
  });
  return { segments, actions, calls, truncated: false };
}
