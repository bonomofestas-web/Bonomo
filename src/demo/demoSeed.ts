// Dados fictícios da demonstração, no formato que o sistema real guarda (camelCase). Empresa inventada: nenhuma pessoa nem casa de verdade.
const uid = () => (crypto as Crypto).randomUUID();
const iso = (minutesAgo: number) => new Date(Date.now() - minutesAgo * 60_000).toISOString();
const dayStr = (offset: number) => { const d = new Date(); d.setDate(d.getDate() + offset); return d.toISOString().slice(0, 10); };

export function buildDemoStorage(who: 'dono' | 'colaborador'): Record<string, unknown> {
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
    ], customFields: [], createdAt: now,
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
    configuration: { whatsappDisplayName: 'Casa Aurora', connectedPhone: '5521990000000', isConnected: true, connectionStatus: 'connected' }, createdAt: now,
  };

  const msg = (leadId: string, name: string, minutesAgo: number, fromClient: boolean, text: string) => ({
    id: uid(), leadId, timestamp: iso(minutesAgo), type: 'contact', title: fromClient ? 'Mensagem Recebida' : 'Mensagem Enviada', text,
    authorName: fromClient ? name : 'Rafael Costa', authorId: fromClient ? undefined : sdrId, messageType: 'text', status: fromClient ? undefined : 'read',
    metadata: { fromMe: !fromClient },
  });

  type Seed = { name: string; phone: string; stage: string; temp?: 'hot' | 'warm' | 'cold'; type?: string; guests?: number; unread?: number; chat?: Array<[number, boolean, string]>; sdr?: boolean; closer?: boolean };
  const seeds: Seed[] = [
    { name: 'Juliana Prado', phone: '5521988100001', stage: 'new_lead', temp: 'warm', type: 'Infantil', unread: 2, chat: [[42, true, 'Oi! Vi o perfil de vocês no Instagram, queria saber valores para festa infantil.'], [40, true, 'Seria para umas 60 pessoas, em março.']] },
    { name: 'Carlos Menezes', phone: '5521988100002', stage: 'new_lead', temp: 'cold', type: 'Corporativo', unread: 1, chat: [[180, true, 'Boa tarde, vocês fazem confraternização de empresa?']] },
    { name: 'Fernanda Lopes', phone: '5521988100003', stage: 'in_negotiation', temp: 'hot', type: 'Casamento', guests: 120, sdr: true, chat: [[2900, true, 'Olá, gostaria de conhecer o espaço para o meu casamento.'], [2880, false, 'Oi, Fernanda! Que alegria. Posso te mostrar o espaço numa visita, qual dia fica bom?'], [1500, true, 'Sábado pela manhã seria ótimo.']] },
    { name: 'Roberto Almeida', phone: '5521988100004', stage: 'in_negotiation', temp: 'warm', type: '15 Anos', guests: 150, sdr: true, chat: [[4300, true, 'Quanto custa o pacote completo para 15 anos?'], [4290, false, 'Olá, Roberto! Te mando as opções agora. São quantos convidados?'], [4200, true, 'Uns 150.']] },
    { name: 'Patrícia Nunes', phone: '5521988100005', stage: 'scheduled', temp: 'hot', type: '15 Anos', guests: 180, sdr: true, closer: true, chat: [[7000, true, 'Confirmando nossa visita de sexta às 15h!'], [6990, false, 'Confirmado, Patrícia! A Camila vai te receber.']] },
    { name: 'Lucas Ferreira', phone: '5521988100006', stage: 'scheduled', temp: 'warm', type: 'Infantil', guests: 80, sdr: true, closer: true, chat: [[900, false, 'Lucas, lembrando da sua degustação amanhã às 11h.'], [880, true, 'Combinado, estaremos aí!']] },
    { name: 'Beatriz Souza', phone: '5521988100007', stage: 'decision', temp: 'hot', type: 'Casamento', guests: 200, sdr: true, closer: true, chat: [[300, true, 'Recebi a proposta. Podemos ajustar a parcela da entrada?'], [290, false, 'Claro, Beatriz! A Camila retorna em instantes.']] },
    { name: 'Eduardo Martins', phone: '5521988100008', stage: 'decision', temp: 'warm', type: 'Corporativo', guests: 90, sdr: true, closer: true },
    { name: 'Amanda Rocha', phone: '5521988100009', stage: 'new_lead', temp: 'warm', type: 'Infantil', unread: 1, chat: [[15, true, 'Boa noite! Ainda tem data para outubro?']] },
    { name: 'Thiago Barbosa', phone: '5521988100010', stage: 'in_negotiation', temp: 'cold', type: 'Outro', guests: 40, sdr: true },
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
      funnelEnteredAt: iso(5000 - i * 300), createdAt: iso(6000 - i * 400), updatedAt: lastChat ? iso(lastChat[0]) : iso(1000),
    };
  });

  const tasks = [
    { id: uid(), masterId, venueId, title: 'Ligar para Fernanda Lopes e confirmar a visita', status: 'todo', priority: 'high', type: 'call', createdById: sdrId, createdByName: 'Rafael Costa', assignedToIds: [sdrId], assignedToName: 'Rafael Costa', dueDate: dayStr(0), dueTime: '15:00', leadId: leads[2].id, leadName: 'Fernanda Lopes', createdAt: iso(300) },
    { id: uid(), masterId, venueId, title: 'Enviar proposta revisada para Beatriz Souza', status: 'todo', priority: 'urgent', type: 'followup', createdById: closerId, createdByName: 'Camila Duarte', assignedToIds: [closerId], assignedToName: 'Camila Duarte', dueDate: dayStr(0), dueTime: '17:30', leadId: leads[6].id, leadName: 'Beatriz Souza', createdAt: iso(200) },
    { id: uid(), masterId, venueId, title: 'Preparar degustação de amanhã', status: 'todo', priority: 'medium', type: 'tasting', createdById: masterId, createdByName: 'Marina Alves', assignedToIds: [closerId], assignedToName: 'Camila Duarte', dueDate: dayStr(1), dueTime: '10:00', createdAt: iso(600) },
  ];

  const quickMessages = [
    { id: uid(), masterId, venueId, keyword: 'oi', message: 'Olá! Tudo bem? Aqui é da Casa Aurora Festas. Como posso te ajudar?', isActive: true, createdAt: now },
    { id: uid(), masterId, venueId, keyword: 'visita', message: 'Que tal conhecer o espaço pessoalmente? Temos horários livres na semana. Qual dia fica melhor para você?', isActive: true, createdAt: now },
  ];

  return {
    bonomo_admin_user_v7: currentUser,
    bonomo_admin_collaborators_v7: collaborators,
    bonomo_admin_venues_v7: [venue],
    bonomo_admin_funnels_v7: [funnel, postFunnel],
    bonomo_admin_sources_v1: [source],
    f5_admin_leads_v11: leads,
    bonomo_admin_tasks_v7: tasks,
    f5_admin_quick_messages_v1: quickMessages,
    bonomo_admin_active_venue_v7: venueId,
    bonomo_admin_theme_v7: 'dark',
  };
}
