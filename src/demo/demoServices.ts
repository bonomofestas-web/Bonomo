// Segundo negócio da conta de demonstração, sem nada de casa de festas: agenda com marcos já pronta para apresentar.
import { DEMO_RPC, DEMO_TABLES } from './demoRest';

const uid = () => (crypto as Crypto).randomUUID();
const dayStr = (offset: number) => { const d = new Date(); d.setDate(d.getDate() + offset); return d.toLocaleDateString('en-CA'); };

export function buildDemoServices(c: { masterId: string; partyVenueId: string; team: Array<Record<string, any>>; now: string; baseForm: Record<string, any> }) {
  const venueId = uid();
  const venue = { id: venueId, masterId: c.masterId, name: 'Prisma Soluções', tagline: 'Projetos e instalações', description: '', experienceText: '', address: 'Rua do Comércio, 85, Centro', phone: '(21) 3000-1111', whatsappNumber: '', email: 'contato@prisma.demo', yearsInBusiness: 5, eventsCompleted: 0, guestsDelighted: 0, googleMapsEmbedUrl: '', googleMapsLink: '', wazeLink: '', defaultDressCode: '', primaryColor: '#7C3AED', secondaryColor: '#57bcbb', accentColor: '#F59E0B', glowColor: '#7C3AED', fontFamily: 'Plus Jakarta Sans', ballroomImageUrl: '', calendarColor: '#7C3AED', active: true, createdAt: c.now };

  const types: Array<[string, string, string]> = [
    ['tecnica', 'Visita técnica', 'comercial'], ['briefing', 'Reunião de briefing', 'comercial'], ['online', 'Reunião online', 'comercial'], ['atendimento', 'Atendimento', 'comercial'],
    ['instalacao', 'Instalação', 'pos_venda'], ['entrega', 'Entrega', 'pos_venda'], ['ensaio', 'Ensaio fotográfico', 'pos_venda'], ['treinamento', 'Treinamento', 'pos_venda'],
  ];
  DEMO_TABLES.appointment_types = types.map(([key, label, area], i) => ({ id: uid(), master_id: c.masterId, venue_id: venueId, key, label, color: '#CA8A04', area, participant_mode: 'team', rule: null, sort: i + 1, is_active: true, cover: null }));

  const slots: Array<[number, string, string, string]> = [
    [-2, '10:00', 'tecnica', 'Clínica Vértice'], [-1, '15:00', 'instalacao', 'Padaria Trigo Bom'],
    [0, '09:00', 'briefing', 'Construtora Alicerce'], [0, '11:00', 'entrega', 'Óptica Visão Clara'], [0, '15:30', 'online', 'Escola Horizonte'],
    [1, '10:00', 'instalacao', 'Clínica Vértice'], [1, '14:00', 'ensaio', 'Boutique Alameda'],
    [2, '09:30', 'atendimento', 'Mariana Teles'], [2, '16:00', 'treinamento', 'Equipe da Escola Horizonte'],
    [3, '11:00', 'entrega', 'Restaurante Maré'], [4, '10:00', 'tecnica', 'Academia Impulso'], [6, '14:00', 'briefing', 'Imobiliária Porto'],
    [8, '09:00', 'instalacao', 'Restaurante Maré'], [10, '15:00', 'online', 'Construtora Alicerce'],
  ];
  const appointments = slots.map(([d, time, key, client], i) => {
    const who = c.team[i % c.team.length];
    const label = types.find(t => t[0] === key)![1];
    return { id: uid(), title: `${label} · ${client}`, category: `tipo:${key}`, commitmentType: key, date: dayStr(d), time, location: client, address: '', status: d < 0 ? 'completed' : i % 3 === 0 ? 'confirmed' : 'scheduled', notes: '', venueId, responsibleCollaboratorId: who.id, responsibleName: who.name, targetType: 'team', createdAt: c.now, scheduledById: who.id, scheduledByName: who.name };
  });

  DEMO_TABLES.venues = [
    { id: c.partyVenueId, master_id: c.masterId, agenda_sections: null },
    { id: venueId, master_id: c.masterId, agenda_sections: { events: { on: false, label: 'Eventos' }, deadlines: { on: true, label: 'Entregas' }, closings: { on: false, label: 'Contratos fechados' } } },
  ];
  const deadline = (d: number, title: string) => ({ id: uid(), master_id: c.masterId, venue_id: venueId, contract_id: uid(), client_id: null, kind: 'deadline', field_id: 'demo_prazo', title, date: dayStr(d), color: '#EA580C', done_at: null });
  DEMO_TABLES.agenda_milestones = [deadline(2, 'Prazo de entrega · Restaurante Maré'), deadline(5, 'Prazo de entrega · Óptica Visão Clara'), deadline(12, 'Prazo de entrega · Academia Impulso')];
  DEMO_TABLES.agenda_mark_prefs = [];
  let form: Record<string, any> = { ...c.baseForm, fields: [{ id: 'demo_prazo', label: 'Prazo de entrega', type: 'date', agenda: { show: true } }] };
  DEMO_RPC.my_contract_form = () => form;
  DEMO_RPC.space_set_contract_form = (a) => { form = a.p_form; return form; };

  return { venue, appointments, calendars: ['appointment', 'deadline'].map(k => `venue:${venueId}:${k}`) };
}
