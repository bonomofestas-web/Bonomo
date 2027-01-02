import { buildDemoWorld } from './demoWorld';
import { buildDemoServices } from './demoServices';
import { seedDemoCatalog } from './demoCatalog';
import { PARTY_CONTRACT_FORM } from '../utils/contractForm';
// Dados fictícios da demonstração, no formato que o sistema real guarda (camelCase). Empresa inventada: nenhuma pessoa nem casa de verdade.
const uid = () => (crypto as Crypto).randomUUID();
const iso = (minutesAgo: number) => new Date(Date.now() - minutesAgo * 60_000).toISOString();
const dayStr = (offset: number) => { const d = new Date(); d.setDate(d.getDate() + offset); return d.toISOString().slice(0, 10); };

export function buildDemoStorage(who: 'dono' | 'colaborador', history = false, account = false): Record<string, unknown> {
  const masterId = uid();
  const venueId = uid();
  const sdrId = uid();
  const closerId = uid();
  const posId = uid();
  const funnelId = uid();
  const postFunnelId = uid();
  const sourceId = uid();
  const now = iso(0);

  const person = (id: string, name: string, role: string, extra: Record<string, unknown> = {}): Record<string, any> => ({
    id, name, email: `${name.split(' ')[0].toLowerCase()}@demo.f5`, role, venueId: role === 'master' ? 'all' : venueId, venueIds: role === 'master' ? [] : [venueId],
    active: true, isFirstAccess: false, createdAt: now, masterId: role === 'master' ? undefined : masterId, ...extra,
  });
  const collaborators = [
    person(masterId, 'Marina Alves', 'master', { sectors: ['diretoria'], primarySector: 'diretoria', department: 'diretoria' }),
    person(sdrId, 'Rafael Costa', 'sdr', { sectors: ['comercial'], primarySector: 'comercial', department: 'comercial', jobRoles: ['comercial:sdr'] }),
    person(closerId, 'Camila Duarte', 'closer', { sectors: ['comercial'], primarySector: 'comercial', department: 'comercial', jobRoles: ['comercial:closer'] }),
    person(posId, 'Bruno Lima', 'pos_venda', { sectors: ['pos_venda'], primarySector: 'pos_venda', department: 'pos_venda' }),
  ];

  const sdr2 = uid();
  const closer2 = uid();
  if (history) collaborators.push(
    person(sdr2, 'Larissa Melo', 'sdr', { sectors: ['comercial'], primarySector: 'comercial', department: 'comercial', jobRoles: ['comercial:sdr'] }),
    person(closer2, 'Diego Ramos', 'closer', { sectors: ['comercial'], primarySector: 'comercial', department: 'comercial', jobRoles: ['comercial:closer'] }),
  );

  if (account) collaborators.push(
    person(uid(), 'Fernanda Souza', 'admin', { sectors: ['gerencia'], primarySector: 'gerencia', department: 'gerencia', jobRoles: ['gerencia:gerente_geral'] }),
    person(uid(), 'Lucas Pereira', 'financeiro', { sectors: ['financeiro'], primarySector: 'financeiro', department: 'financeiro' }),
    person(uid(), 'Patrícia Gomes', 'pos_venda', { sectors: ['pos_venda'], primarySector: 'pos_venda', department: 'pos_venda' }),
    person(uid(), 'Thiago Reis', 'sdr', { sectors: ['comercial'], primarySector: 'comercial', department: 'comercial', jobRoles: ['comercial:sdr'] }),
    person(uid(), 'Aline Prado', 'crm', { sectors: ['comercial'], primarySector: 'comercial', department: 'comercial' }),
  );

  const me = who === 'dono' ? collaborators[0] : collaborators[1];
  const currentUser = {
    id: me.id, name: me.name, email: me.email, role: me.role, venueIds: me.role === 'master' ? [] : [venueId], isFirstAccess: false,
    sectors: me.sectors, primarySector: me.primarySector, department: me.department, jobRoles: (me as any).jobRoles, masterId: me.role === 'master' ? undefined : masterId,
    isDev: false, lastLoginAt: now,
  };

  const venue = {
    id: venueId, masterId, name: 'Casa Aurora Festas', tagline: 'Festas que viram memória', description: 'Espaço completo para aniversários, casamentos e eventos corporativos.',
    experienceText: '', address: 'Av. das Palmeiras, 1200, Jardim Botânico', phone: '(21) 3000-0000', whatsappNumber: '(21) 99000-0000', email: 'contato@casaaurora.demo',
    yearsInBusiness: 8, eventsCompleted: 640, guestsDelighted: 52000, googleMapsEmbedUrl: '', googleMapsLink: '', wazeLink: '', defaultDressCode: '',
    primaryColor: '#10a8dc', secondaryColor: '#57bcbb', accentColor: '#F59E0B', glowColor: '#10a8dc', fontFamily: 'Plus Jakarta Sans', ballroomImageUrl: '',
    calendarColor: '#10a8dc', active: true, createdAt: now,
  };

  const stage = (id: string, name: string, color: string, order: number, extra: Record<string, unknown> = {}) => ({ id, name, color, order, ...extra });
  const funnel = {
    id: funnelId, masterId, name: 'Pipeline Principal', category: 'Vendas & Atendimento', venueId, isPostSale: false, isWonStageEnabled: true, isEntryStageActive: true,
    badge: 'PIPELINE', stages: [
      stage('new_lead', 'NOVO LEAD', '#EF4444', 0, { isFixed: true }),
      stage('in_negotiation', 'EM CONTATO', '#3B82F6', 1),
      stage('scheduled', 'VISITA AGENDADA', '#EAB308', 2, { isMeetingStage: true }),
      stage('decision', 'PROPOSTA', '#F97316', 3, { requiredFieldKeys: ['estimatedGuests'] }),
      stage('deal_closed', 'GANHO', '#10B981', 4, { isFixed: true, isWon: true, icon: 'dollar' }),
      stage('lost', 'PERDIDO', '#64748B', 5, { isFixed: true, isLoss: true }),
    ], customFields: [{ id: 'demo_tema', label: 'Tema da festa', type: 'select', options: ['Princesas', 'Super-heróis', 'Tropical', 'Clássico'] }], createdAt: now,
  };
  const funnel2Id = uid();
  const funnel2 = {
    ...funnel, id: funnel2Id, name: 'Pipeline Corporativo', customFields: [],
    stages: [
      stage('new_lead', 'PEDIDO RECEBIDO', '#0284C7', 0, { isFixed: true }), stage('in_negotiation', 'BRIEFING', '#F59E0B', 1),
      stage('scheduled', 'VISITA TÉCNICA', '#8B5CF6', 2), stage('decision', 'ORÇAMENTO ENVIADO', '#EC4899', 3),
      stage('deal_closed', 'FECHADO', '#10B981', 4, { isFixed: true, isWon: true }), stage('lost', 'PERDIDO', '#64748B', 5, { isFixed: true, isLoss: true }),
    ],
  };
  const postFunnel = {
    id: postFunnelId, masterId, name: 'Pós-venda', category: 'Pós-Venda', venueId, isPostSale: true, badge: 'PÓS-VENDA', stages: [
      stage('onboarding', 'ENTRADA', '#3B82F6', 0, { isFixed: true }), stage('in_negotiation', 'PLANEJAMENTO', '#F59E0B', 1),
      stage('scheduled', 'EVENTO CONFIRMADO', '#8B5CF6', 2), stage('deal_closed', 'CONCLUÍDO', '#10B981', 3, { isFixed: true, isWon: true }),
      stage('lost', 'CANCELADO', '#64748B', 4, { isFixed: true, isLoss: true }),
    ], customFields: [], createdAt: now,
  };

  const source = {
    id: sourceId, venueId, masterId, name: 'WhatsApp Comercial', type: 'whatsapp_api', funnelId, status: 'active', slug: 'whatsapp-comercial',
    configuration: { whatsappDisplayName: 'Casa Aurora', connectedPhone: '5521990000000', isConnected: true, connectionStatus: 'connected', ...(account ? { instanceToken: 'demo-instance-token' } : {}) }, phone: '(21) 99000-0000', createdAt: now,
  };

  const msg = (leadId: string, name: string, minutesAgo: number, fromClient: boolean, text: string) => ({
    id: uid(), leadId, timestamp: iso(minutesAgo), type: 'contact', title: fromClient ? 'Mensagem Recebida' : 'Mensagem Enviada', text,
    authorName: fromClient ? name : 'Rafael Costa', authorId: fromClient ? undefined : sdrId, messageType: 'text', status: fromClient ? undefined : 'read',
    metadata: { fromMe: !fromClient },
  });

  type Seed = { name: string; phone: string; stage: string; value?: number; visit?: [number, string]; today?: boolean; temp?: 'hot' | 'warm' | 'cold'; type?: string; guests?: number; unread?: number; chat?: Array<[number, boolean, string]>; sdr?: boolean; closer?: boolean };
  const seeds: Seed[] = [
    { name: 'Juliana Prado', phone: '5521988100001', today: true, stage: 'new_lead', temp: 'warm', type: 'Infantil', unread: 2, chat: [[42, true, 'Oi! Vi o perfil de vocês no Instagram, queria saber valores para festa infantil.'], [40, true, 'Seria para umas 60 pessoas, em março.']] },
    { name: 'Carlos Menezes', phone: '5521988100002', stage: 'new_lead', temp: 'cold', type: 'Corporativo', unread: 1, chat: [[180, true, 'Boa tarde, vocês fazem confraternização de empresa?']] },
    { name: 'Fernanda Lopes', phone: '5521988100003', visit: [-2, 'no_show'], stage: 'in_negotiation', temp: 'hot', type: 'Casamento', guests: 120, sdr: true, chat: [[2900, true, 'Olá, gostaria de conhecer o espaço para o meu casamento.'], [2880, false, 'Oi, Fernanda! Que alegria. Posso te mostrar o espaço numa visita, qual dia fica bom?'], [1500, true, 'Sábado pela manhã seria ótimo.']] },
    { name: 'Roberto Almeida', phone: '5521988100004', stage: 'in_negotiation', temp: 'warm', type: '15 Anos', guests: 150, sdr: true, chat: [[4300, true, 'Quanto custa o pacote completo para 15 anos?'], [4290, false, 'Olá, Roberto! Te mando as opções agora. São quantos convidados?'], [4200, true, 'Uns 150.']] },
    { name: 'Patrícia Nunes', phone: '5521988100005', visit: [0, 'scheduled'], stage: 'scheduled', temp: 'hot', type: '15 Anos', guests: 180, sdr: true, closer: true, chat: [[7000, true, 'Confirmando nossa visita de sexta às 15h!'], [6990, false, 'Confirmado, Patrícia! A Camila vai te receber.']] },
    { name: 'Lucas Ferreira', phone: '5521988100006', visit: [1, 'scheduled'], stage: 'scheduled', temp: 'warm', type: 'Infantil', guests: 80, sdr: true, closer: true, chat: [[900, false, 'Lucas, lembrando da sua degustação amanhã às 11h.'], [880, true, 'Combinado, estaremos aí!']] },
    { name: 'Beatriz Souza', phone: '5521988100007', visit: [-1, 'completed'], value: 28500, stage: 'decision', temp: 'hot', type: 'Casamento', guests: 200, sdr: true, closer: true, chat: [[300, true, 'Recebi a proposta. Podemos ajustar a parcela da entrada?'], [290, false, 'Claro, Beatriz! A Camila retorna em instantes.']] },
    { name: 'Eduardo Martins', phone: '5521988100008', visit: [-3, 'completed'], value: 14900, stage: 'decision', temp: 'warm', type: 'Corporativo', guests: 90, sdr: true, closer: true },
    { name: 'Amanda Rocha', phone: '5521988100009', today: true, stage: 'new_lead', temp: 'warm', type: 'Infantil', unread: 1, chat: [[15, true, 'Boa noite! Ainda tem data para outubro?']] },
    { name: 'Thiago Barbosa', phone: '5521988100010', stage: 'in_negotiation', temp: 'cold', type: 'Outro', guests: 40, sdr: true },
    { name: 'Renata Farias', phone: '5521988100011', stage: 'deal_closed', type: '15 Anos', guests: 160, value: 32000, visit: [-4, 'completed'], sdr: true, closer: true },
    ...(account ? [
      { name: 'Marcela Tavares', phone: '5521988200001', today: true, stage: 'in_negotiation', temp: 'hot', type: 'Casamento', guests: 140, unread: 0, chat: [[34, true, 'Oi! Queria saber se vocês têm data livre em novembro para um casamento com uns 140 convidados.'], [33, false, 'Olá, Marcela! Aqui é a Luana, assistente da Casa Aurora. Novembro tem algumas datas livres sim. Você prefere sábado à noite ou domingo ao meio-dia?'], [30, true, 'Sábado à noite, de preferência.']] },
      { name: 'Otávio Brandão', phone: '5521988200002', stage: 'in_negotiation', temp: 'warm', type: 'Infantil', guests: 60, chat: [[240, true, 'Boa tarde! Qual o valor do pacote para aniversário de 7 anos?'], [238, false, 'Boa tarde, Otávio! O pacote infantil para 60 convidados sai a partir de R$ 7.800, com buffet, decoração e recreação. Quer conhecer o espaço?'], [200, true, 'Quero sim, pode ser na quinta?']] },
      { name: 'Larissa Moura', phone: '5521988200008', today: true, stage: 'new_lead', temp: 'warm', unread: 1, chat: [[1, true, 'Oi, boa tarde!']] },
      { name: 'Helena Vasconcelos', phone: '5521988200003', stage: 'new_lead', temp: 'warm', type: '15 Anos', guests: 120, unread: 1, chat: [[8, true, 'Olá! Vi o anúncio de vocês e queria um orçamento de 15 anos.']] },
      { name: 'Diego Cavalcanti', phone: '5521988200004', visit: [2, 'scheduled'], stage: 'scheduled', temp: 'hot', type: 'Corporativo', guests: 70, sdr: true, closer: true, chat: [[600, false, 'Diego, sua visita está confirmada para sexta às 15h. Te esperamos!'], [590, true, 'Perfeito, estarei aí.']] },
      { name: 'Sabrina Teixeira', phone: '5521988200005', stage: 'decision', temp: 'hot', type: 'Casamento', guests: 180, value: 41800, visit: [-2, 'completed'], sdr: true, closer: true, chat: [[1500, true, 'Adoramos o espaço! Podem mandar a proposta?'], [1490, false, 'Claro, Sabrina! Acabei de enviar por aqui. Qualquer dúvida é só chamar.']] },
      { name: 'Gustavo Pimentel', phone: '5521988200006', stage: 'lost', temp: 'cold', type: 'Outro', guests: 30, sdr: true, chat: [[9000, true, 'Obrigado, vamos fechar com outro local.']] },
      { name: 'Aline Quintela', phone: '5521988200007', stage: 'deal_closed', type: 'Infantil', guests: 90, value: 19800, visit: [-6, 'completed'], sdr: true, closer: true, chat: [[7200, true, 'Contrato assinado! Obrigada por tudo.']] },
    ] as Seed[] : []),
  ];

  const leads = seeds.map((s, i) => {
    const id = uid();
    const lastChat = s.chat?.[s.chat.length - 1];
    const activities = (s.chat || []).map(([m, c, t]) => msg(id, s.name, m, c, t));
    return {
      id, masterId, code: `LEAD-D${String(i + 1).padStart(5, '0')}`, debutanteId: '', debutanteName: '', debutanteSlug: '', venueId, funnelId, sourceId, sourceName: 'WhatsApp Comercial',
      name: s.name, phone: s.phone, group: 'WhatsApp', age: 0, stage: s.stage, isValidated: false, pointsGranted: 0, participants: [], tasks: [], activities,
      eventType: s.type, estimatedGuests: s.guests, temperature: s.temp, unreadCount: s.unread || 0, tags: [],
      sdrId: s.sdr ? sdrId : undefined, sdrName: s.sdr ? 'Rafael Costa' : undefined, assignedTo: s.sdr ? 'Rafael Costa' : undefined,
      closerId: s.closer ? closerId : undefined, closerName: s.closer ? 'Camila Duarte' : undefined,
      lastMessageText: lastChat?.[2], lastMessageAt: lastChat ? iso(lastChat[0]) : undefined, lastInteractionAt: lastChat ? iso(lastChat[0]) : undefined,
      lastMessageDirection: lastChat ? (lastChat[1] ? 'incoming' : 'outgoing') : undefined,
      funnelEnteredAt: iso(5000 - i * 300), createdAt: s.today ? iso(50) : iso(6000 - i * 400),
      dealValue: s.value, contractDate: s.stage === 'deal_closed' ? dayStr(0) : undefined,
      visitCommitment: s.visit ? { scheduled: true, status: s.visit[1], date: dayStr(s.visit[0]), time: '15:00', createdAt: iso(20) } : undefined, updatedAt: lastChat ? iso(lastChat[0]) : iso(1000),
    };
  });

  // Só no ?demo=sistema: dois meses de movimento para o Dashboard ter o que mostrar (sorteio fixo, sempre igual)
  const pastProposals: Record<string, unknown>[] = [];
  if (history) {
    let n = 7;
    const rnd = () => { n = (n * 9301 + 49297) % 233280; return n / 233280; };
    const pick = <T,>(list: T[]) => list[Math.floor(rnd() * list.length)];
    const firstNames = ['Ana', 'Bruna', 'Caio', 'Daniela', 'Elaine', 'Fábio', 'Gabriela', 'Helena', 'Igor', 'Joana', 'Kelly', 'Leandro', 'Márcia', 'Nathan', 'Olívia', 'Paulo', 'Raquel', 'Sérgio', 'Talita', 'Vitor'];
    const lastNames = ['Azevedo', 'Bastos', 'Cardoso', 'Dias', 'Esteves', 'Freitas', 'Gomes', 'Henriques', 'Lima', 'Moura', 'Neves', 'Pires'];
    const at = (daysAgo: number, hour: number) => { const d = new Date(); d.setDate(d.getDate() - daysAgo); d.setHours(hour, Math.floor(rnd() * 60), 0, 0); return new Date(Math.min(d.getTime(), Date.now() - 60_000)).toISOString(); };
    for (let i = 0; i < 150; i++) {
      const age = Math.floor(rnd() * rnd() * 70);
      const id = uid();
      const roll = rnd();
      const visited = age > 1 && roll > 0.45;
      const missed = visited && rnd() < 0.22;
      const proposed = visited && !missed && rnd() < 0.75;
      const won = proposed && age > 4 && rnd() < 0.45;
      const lost = !won && age > 10 && rnd() < 0.3;
      const value = 12000 + Math.floor(rnd() * 24) * 1000;
      const visitAge = Math.max(0, age - 1 - Math.floor(rnd() * 4));
      const createdAt = at(age, pick([9, 10, 10, 11, 12, 13, 14, 14, 15, 18, 19, 19, 20, 20, 21]));
      const sdr = rnd() < 0.6 ? [sdrId, 'Rafael Costa'] : [sdr2, 'Larissa Melo'];
      const closer = rnd() < 0.6 ? [closerId, 'Camila Duarte'] : [closer2, 'Diego Ramos'];
      const touched = at(Math.max(0, age - Math.floor(rnd() * 9)), 10 + Math.floor(rnd() * 9));
      leads.push({
        id, masterId, code: `LEAD-H${String(i + 1).padStart(5, '0')}`, debutanteId: '', debutanteName: '', debutanteSlug: '', venueId, funnelId: history && i % 4 === 0 ? funnel2Id : funnelId, sourceId, sourceName: 'WhatsApp Comercial',
        neighborhood: pick(['Jardim Botânico', 'Tijuca', 'Tijuca', 'Barra da Tijuca', 'Barra da Tijuca', 'Barra da Tijuca', 'Copacabana', 'Méier', 'Recreio dos Bandeirantes', 'Botafogo']),
        customFieldValues: { demo_tema: pick(['Princesas', 'Super-heróis', 'Tropical', 'Clássico', 'Clássico']) },
        source: pick(['instagram', 'instagram', 'instagram', 'trafego_pago', 'trafego_pago', 'indicacao', 'indicacao', 'whatsapp', 'parceria']),
        name: `${pick(firstNames)} ${pick(lastNames)}`, phone: `55219770${String(10000 + i)}`, group: 'WhatsApp', age: 0,
        stage: won ? 'deal_closed' : lost ? 'lost' : proposed ? 'decision' : visited ? 'scheduled' : roll > 0.2 ? 'in_negotiation' : 'new_lead',
        isValidated: false, pointsGranted: 0, participants: [], tasks: [], activities: [], tags: [], unreadCount: 0,
        sdrId: sdr[0], sdrName: sdr[1], assignedTo: sdr[1], closerId: visited ? closer[0] : undefined, closerName: visited ? closer[1] : undefined,
        lastInteractionAt: touched, lastMessageDirection: rnd() < 0.06 && !won && !lost ? 'incoming' : 'outgoing',
        funnelEnteredAt: createdAt, createdAt, updatedAt: touched, dealValue: proposed ? value : undefined,
        contractDate: won ? dayStr(-Math.max(0, visitAge - 2)) : undefined,
        visitCommitment: visited ? { scheduled: true, status: missed ? 'no_show' : 'completed', date: dayStr(-visitAge), time: '15:00', createdAt: at(age, 16) } : undefined,
      } as unknown as (typeof leads)[number]);
      if (proposed) pastProposals.push({
        id: uid(), venueId, leadId: id, title: 'Orçamento', total: value, status: won ? 'converted' : lost ? 'lost' : 'active',
        validUntil: dayStr(10), createdAt: at(visitAge, 17), updatedAt: at(visitAge, 17), closerId: closer[0], sdrId: sdr[0],
      });
    }
  }

  const tasks = [
    { id: uid(), masterId, venueId, title: 'Ligar para Fernanda Lopes e confirmar a visita', status: 'todo', priority: 'high', type: 'call', createdById: sdrId, createdByName: 'Rafael Costa', assignedToIds: [sdrId], assignedToName: 'Rafael Costa', dueDate: dayStr(0), dueTime: '15:00', leadId: leads[2].id, leadName: 'Fernanda Lopes', createdAt: iso(300) },
    { id: uid(), masterId, venueId, title: 'Enviar proposta revisada para Beatriz Souza', status: 'todo', priority: 'urgent', type: 'followup', createdById: closerId, createdByName: 'Camila Duarte', assignedToIds: [closerId], assignedToName: 'Camila Duarte', dueDate: dayStr(0), dueTime: '17:30', leadId: leads[6].id, leadName: 'Beatriz Souza', createdAt: iso(200) },
    { id: uid(), masterId, venueId, title: 'Preparar degustação de amanhã', status: 'todo', priority: 'medium', type: 'tasting', createdById: masterId, createdByName: 'Marina Alves', assignedToIds: [closerId], assignedToName: 'Camila Duarte', dueDate: dayStr(1), dueTime: '10:00', createdAt: iso(600) },
  ];

  const quickMessages = [
    { id: uid(), masterId, venueId, keyword: 'oi', message: 'Olá! Tudo bem? Aqui é da Casa Aurora Festas. Como posso te ajudar?', isActive: true, createdAt: now },
    { id: uid(), masterId, venueId, keyword: 'visita', message: 'Que tal conhecer o espaço pessoalmente? Temos horários livres na semana. Qual dia fica melhor para você?', isActive: true, createdAt: now },
  ];

  const proposal = (i: number, status: string, daysAgo: number) => ({
    id: uid(), venueId, leadId: leads[i].id, title: leads[i].name, total: leads[i].dealValue || 0, status,
    validUntil: dayStr(10), createdAt: iso(daysAgo * 1440), updatedAt: iso(daysAgo * 1440), closerId, sdrId,
  });
  const month = new Date().getMonth() + 1;
  const venueGoals = [{ venueId, month, year: new Date().getFullYear(), period: 'monthly', revenueTarget: history ? 380000 : 120000, salesTarget: history ? 16 : 6, leadsTarget: 60, appointmentsTarget: history ? 50 : 20, responseTimeTargetMinutes: 15 }];
  if (history) collaborators.forEach(c => { if (c.role === 'closer') c.goals = { cycle: 'monthly', revenueTarget: 190000 }; if (c.role === 'sdr') c.goals = { cycle: 'monthly', leadsTarget: 25 }; });

  // Equipe na demonstração: mensagens, respostas e tempo de uso de quem é do comercial
  const team = history ? collaborators.filter(c => c.role === 'sdr' || c.role === 'closer') : [];
  const demoUsage = team.flatMap((c, p) => Array.from({ length: 30 }, (_u, d) => d).filter(d => (d + p) % 7 !== 0).map(d => {
    const online = (5 + ((p * 3 + d) % 4)) * 3600 + d * 120;
    return { collaboratorId: c.id, day: dayStr(-d), onlineSeconds: online, productiveSeconds: Math.round(online * (0.55 + p * 0.08)), byView: { whatsapp: Math.round(online * 0.4), crm: Math.round(online * 0.15) } };
  }));
  const demoPresence = Object.fromEntries(team.map((c, p) => {
    const leadIds = leads.filter((_l, i) => i % team.length === p).slice(0, 30).map(l => l.id);
    return [c.id, { messages: 420 - p * 71, conversations: leadIds.length - p * 3, leadIds, minutes: 0, days: 20 }];
  }));
  const demoPairs = team.length ? leads.slice(0, 120).map((l, i) => {
    const p = i % team.length;
    const clientAt = new Date(l.createdAt).getTime();
    const minutes = 4 + p * 9 + (i % 13);
    return { leadId: l.id, responderId: team[p].id, clientAt, replyAt: clientAt + minutes * 60000, minutes, isFirst: true };
  }) : [];

  // Passagens por etapa (com idas e voltas) para desenhar a jornada do funil na demonstração
  const demoStages = history ? leads.filter(l => l.funnelId === funnelId || l.funnelId === funnel2Id).flatMap((l, i) => {
    const path = ['new_lead', 'in_negotiation'];
    if (i % 4 === 1) path.push('new_lead', 'in_negotiation');
    if (['scheduled', 'decision', 'deal_closed'].includes(String(l.stage))) path.push('scheduled');
    if (i % 5 === 2 && path.includes('scheduled')) path.push('in_negotiation', 'scheduled');
    if (['decision', 'deal_closed'].includes(String(l.stage))) path.push('decision');
    if (l.stage === 'deal_closed' || l.stage === 'lost') path.push(String(l.stage));
    let at = new Date(l.createdAt).getTime();
    return path.map((stageId, n) => {
      const enteredAt = new Date(at).toISOString();
      at += (3 + ((i + n * 5) % 40)) * 3_600_000;
      return { leadId: l.id, stageId, stageName: stageId, funnelId: l.funnelId, enteredAt, leftAt: n < path.length - 1 ? new Date(at).toISOString() : undefined };
    }).filter(r => r.enteredAt <= now);
  }) : [];

  const demoView = (name: string, stageIds: string[], position: number) => ({
    id: uid(), funnelId, ownerId: masterId, name, stageIds, filters: {}, visibility: 'shared', isDefault: false, position,
  });

  // Conta de demonstração: o Avatar de IA (Luana) atende dois leads, e o servidor do WhatsApp aponta para um endereço que nunca é chamado
  const agentId = uid();
  const demoAgent = account ? {
    agent: { id: agentId, name: 'Luana', funnelIds: [funnelId], active: true, avatarUrl: '', masterId },
    states: ['Larissa Moura', 'Marcela Tavares', 'Otávio Brandão'].map((n) => {
      const l = leads.find(x => x.name === n);
      return l ? { lead_id: l.id, agent_id: agentId, owner: 'bot', state: 'waiting', reason: null, task_id: null, queued_at: null, taken_by: null, takeover_due_at: null, followup_since: null } : null;
    }).filter(Boolean),
  } : null;

  seedDemoCatalog({ masterId, venueId, now });
  const world: Record<string, unknown> = account ? buildDemoWorld({ masterId, venueId, venueName: venue.name, funnelId, funnel2Id, postFunnelId, sourceId, collaborators, leads }) : {};

  const services = account ? buildDemoServices({ masterId, partyVenueId: venueId, team: [collaborators[0], collaborators[2], collaborators[3]], now, baseForm: PARTY_CONTRACT_FORM }) : null;
  if (services) {
    collaborators.forEach(p => { if (p.role !== 'master') p.venueIds = [venueId, services.venue.id]; });
    (world.bonomo_admin_appointments_v1 as unknown[]).push(...services.appointments);
  }

  return {
    ...(demoAgent ? { f5_demo_agent: demoAgent } : {}),
    f5_demo_funnel_views: [demoView('Visão do SDR', ['new_lead', 'in_negotiation', 'scheduled'], 0), demoView('Visão do vendedor', ['scheduled', 'decision', 'deal_closed'], 1)],
    f5_demo_stage_history: demoStages,
    f5_demo_usage: demoUsage,
    f5_demo_presence: demoPresence,
    f5_demo_response_pairs: demoPairs,
    f5_demo_proposals: [proposal(6, 'active', 0), proposal(7, 'active', 6), proposal(10, 'converted', 2), ...pastProposals],
    f5_demo_venue_goals: venueGoals,
    bonomo_admin_user_v7: currentUser,
    bonomo_admin_collaborators_v7: collaborators,
    bonomo_admin_venues_v7: services ? [venue, services.venue] : [venue],
    bonomo_admin_funnels_v7: history ? [funnel, funnel2, postFunnel] : [funnel, postFunnel],
    bonomo_admin_sources_v1: [source],
    f5_admin_leads_v12: leads,
    bonomo_admin_tasks_v7: tasks,
    f5_admin_quick_messages_v1: quickMessages,
    bonomo_admin_active_venue_v7: venueId,
    bonomo_admin_theme_v7: 'light',
    [`f5_agenda_prefs_${me.id}`]: { view: services ? 'schedule' : 'month', calendars: Object.fromEntries([...['party', 'appointment', 'tasting', 'visit'].map(k => `venue:${venueId}:${k}`), ...(services?.calendars || [])].map(k => [k, true])), open: {} },
    ...world,
  };
}
