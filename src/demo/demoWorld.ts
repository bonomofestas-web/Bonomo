import { DEMO_RPC, DEMO_TABLES } from './demoRest';

/**
 * Conta de demonstração: o que faz o sistema parecer vivo (agenda, tarefas, notificações, financeiro, pesquisa, TV, loja, ligações...).
 * Tudo fictício, relativo ao dia de hoje, e só em memória.
 */
const uid = () => (crypto as Crypto).randomUUID();
const dayStr = (offset: number) => { const d = new Date(); d.setDate(d.getDate() + offset); return d.toLocaleDateString('en-CA'); };
const iso = (minutesAgo: number) => new Date(Date.now() - minutesAgo * 60_000).toISOString();
const isoAt = (dayOffset: number, hhmm: string) => new Date(`${dayStr(dayOffset)}T${hhmm}:00`).toISOString();

interface Ctx {
  masterId: string; venueId: string; venueName: string; funnelId: string; funnel2Id: string; postFunnelId: string; sourceId: string;
  collaborators: any[]; leads: any[];
}

export function buildDemoWorld(c: Ctx): Record<string, unknown> {
  const { masterId, venueId, venueName } = c;
  const who = (role: string, i = 0) => c.collaborators.filter(x => x.role === role)[i] || c.collaborators[0];
  const sdrs = c.collaborators.filter(x => x.role === 'sdr');
  const closers = c.collaborators.filter(x => x.role === 'closer');
  const lead = (name: string) => c.leads.find(l => l.name === name);

  // ---------- Qualificação (MQL): perguntas e nota nos leads ----------
  const profileId = uid();
  const q = (title: string, options: Array<[string, number]>, order: number) => ({
    id: uid(), profileId, masterId, venueId, funnelId: c.funnelId, funnelIds: [c.funnelId, c.funnel2Id], profileName: 'Qualificação Comercial', title, weight: 1, order,
    options: options.map(([label, points]) => ({ id: uid(), label, points })),
  });
  const mqlQuestions = [
    q('Qual a data prevista da festa?', [['Nos próximos 3 meses', 10], ['De 3 a 6 meses', 7], ['Mais de 6 meses', 3], ['Ainda não definiu', 0]], 0),
    q('Quantos convidados?', [['Mais de 150', 10], ['De 80 a 150', 7], ['Até 80', 4]], 1),
    q('Qual a faixa de investimento?', [['Acima de R$ 30 mil', 10], ['R$ 15 a 30 mil', 7], ['Até R$ 15 mil', 3], ['Não sabe informar', 0]], 2),
    q('Quem decide a contratação?', [['Quem está falando', 10], ['Casal / família junto', 7], ['Outra pessoa', 2]], 3),
  ];
  let seed = 11;
  const rnd = () => { seed = (seed * 9301 + 49297) % 233280; return seed / 233280; };
  c.leads.forEach((l, i) => {
    if (l.stage === 'lost' && rnd() < 0.5) return;
    const score = Math.round(15 + rnd() * 80 + (['decision', 'deal_closed', 'scheduled'].includes(l.stage) ? 10 : 0));
    const s = Math.min(100, score);
    l.mqlScore = s;
    l.mqlLevel = s >= 70 ? 'top' : s >= 40 ? 'qualified' : 'cold';
    void i;
  });

  // ---------- Agenda: semana inteira, passado e futuro ----------
  const leadNames = ['Juliana Prado', 'Fernanda Lopes', 'Patrícia Nunes', 'Lucas Ferreira', 'Beatriz Souza', 'Eduardo Martins', 'Amanda Rocha', 'Roberto Almeida', 'Renata Farias', 'Carlos Menezes', 'Marcela Tavares', 'Diego Cavalcanti', 'Sabrina Teixeira', 'Helena Vasconcelos', 'Otávio Brandão', 'Aline Quintela'];
  type Slot = [number, string, 'tasting' | 'visit' | 'meeting' | 'event', string, string, number];
  const slots: Slot[] = [
    [-6, '15:00', 'visit', 'completed', leadNames[0], 40], [-5, '11:00', 'tasting', 'completed', leadNames[1], 4], [-4, '16:00', 'visit', 'no_show', leadNames[9], 2],
    [-3, '14:00', 'tasting', 'completed', leadNames[4], 4], [-2, '10:00', 'visit', 'completed', leadNames[5], 3], [-2, '17:00', 'tasting', 'cancelled', leadNames[7], 4],
    [-1, '15:30', 'visit', 'completed', leadNames[8], 2], [-1, '11:00', 'tasting', 'completed', leadNames[12], 4],
    [0, '09:30', 'meeting', 'scheduled', 'Alinhamento comercial da semana', 6], [0, '11:00', 'tasting', 'confirmed', leadNames[2], 4], [0, '14:00', 'visit', 'scheduled', leadNames[3], 3], [0, '16:30', 'visit', 'confirmed', leadNames[15], 2],
    [1, '10:00', 'tasting', 'scheduled', leadNames[6], 4], [1, '15:00', 'visit', 'confirmed', leadNames[11], 2], [1, '18:00', 'meeting', 'scheduled', 'Reunião de metas com o time', 8],
    [2, '11:00', 'tasting', 'scheduled', leadNames[10], 4], [2, '14:30', 'visit', 'scheduled', leadNames[13], 3], [2, '16:00', 'visit', 'confirmed', leadNames[14], 2],
    [3, '10:30', 'tasting', 'scheduled', leadNames[1], 4], [3, '15:00', 'visit', 'scheduled', leadNames[9], 2],
    [4, '19:00', 'event', 'confirmed', 'Festa de 15 anos da Isabela (salão principal)', 150], [5, '14:00', 'event', 'confirmed', 'Casamento Ana e Pedro', 180], [5, '11:00', 'tasting', 'scheduled', leadNames[4], 4],
    [6, '16:00', 'event', 'scheduled', 'Aniversário infantil do Miguel', 70], [8, '10:00', 'tasting', 'scheduled', leadNames[0], 4], [9, '15:00', 'visit', 'scheduled', leadNames[7], 3],
  ];
  const appointments = slots.map(([d, t, kind, status, title, pax], i) => {
    const l = lead(title);
    const cl = closers[i % Math.max(closers.length, 1)];
    const sdr = sdrs[i % Math.max(sdrs.length, 1)];
    const isPerson = kind === 'tasting' || kind === 'visit';
    return {
      id: uid(), title: isPerson ? `${kind === 'tasting' ? 'Degustação' : 'Visita'}: ${title}` : title,
      category: kind === 'tasting' ? 'Buffet & Degustação' : kind === 'visit' ? 'Cerimonial' : kind === 'event' ? 'Decoração & Flores' : 'Cerimonial',
      date: dayStr(d), time: t, location: venueName, address: 'Av. das Palmeiras, 1200, Jardim Botânico', status, notes: '', venueId,
      responsibleCollaboratorId: cl?.id, responsibleName: cl?.name, responsibleRole: 'closer', targetType: l ? 'lead' : 'team',
      leadId: l?.id, leadName: l?.name, pax, guestsCount: pax, commitmentType: isPerson ? kind : kind === 'event' ? 'event' : 'meeting',
      createdAt: iso(60 * 24 * 7), sdrId: sdr?.id, scheduledById: sdr?.id, scheduledByName: sdr?.name,
    };
  });

  // ---------- Tarefas: hoje, próximas e finalizadas ----------
  const mt = (title: string, due: number, status: string, type: string, priority: string, assignee: any, extra: Record<string, unknown> = {}) => ({
    id: uid(), masterId, venueId, title, status, priority, type, dueDate: dayStr(due), dueTime: '10:00',
    createdById: masterId, createdByName: 'Marina Alves', assignedToIds: [assignee.id], assignedToName: assignee.name, createdAt: iso(60 * 24 * 4),
    ...(status === 'completed' ? { completedAt: isoAt(due, '16:20') } : {}), ...extra,
  });
  const lf = (n: string) => { const l = lead(n); return l ? { leadId: l.id, leadName: l.name } : {}; };
  const me = c.collaborators[0];
  const tasks = [
    mt('Ligar para Fernanda Lopes e confirmar a visita', 0, 'todo', 'call', 'high', sdrs[0], lf('Fernanda Lopes')),
    mt('Enviar proposta revisada para Beatriz Souza', 0, 'todo', 'followup', 'urgent', closers[0], lf('Beatriz Souza')),
    mt('Preparar degustação de amanhã', 0, 'in_progress', 'tasting', 'medium', closers[0]),
    mt('Responder orçamento da Juliana Prado', 0, 'todo', 'followup', 'high', sdrs[1] || sdrs[0], lf('Juliana Prado')),
    mt('Conferir cardápio do casamento de sábado com a cozinha', 0, 'todo', 'general', 'medium', who('pos_venda')),
    mt('Atualizar planilha de metas da semana', 0, 'completed', 'document', 'low', me),
    mt('Confirmar presença da degustação do Lucas Ferreira', 1, 'todo', 'call', 'medium', sdrs[0], lf('Lucas Ferreira')),
    mt('Follow-up da proposta do Eduardo Martins', 1, 'todo', 'followup', 'high', closers[1] || closers[0], lf('Eduardo Martins')),
    mt('Revisar contrato da festa de 15 anos', 2, 'todo', 'document', 'high', who('pos_venda')),
    mt('Montar orçamento do evento corporativo', 2, 'todo', 'general', 'medium', closers[0], lf('Carlos Menezes')),
    mt('Reunião de alinhamento com o time comercial', 3, 'todo', 'meeting', 'medium', me),
    mt('Visita técnica de decoração', 4, 'todo', 'meeting', 'medium', who('pos_venda')),
    mt('Enviar relatório de resultados para a diretoria', 5, 'todo', 'document', 'low', me),
    mt('Ligar para Thiago Barbosa e retomar contato', -1, 'completed', 'call', 'medium', sdrs[0]),
    mt('Enviar comprovante de degustação para a Renata', -1, 'completed', 'followup', 'medium', sdrs[1] || sdrs[0], lf('Renata Farias')),
    mt('Registrar resultado das visitas de ontem', -1, 'completed', 'general', 'low', closers[0]),
    mt('Fechar fluxo de caixa da semana anterior', -2, 'completed', 'document', 'high', c.collaborators.find(x => x.role === 'financeiro') || me),
    mt('Visita da Patrícia Nunes (confirmada)', -3, 'completed', 'meeting', 'high', closers[0], lf('Patrícia Nunes')),
    mt('Treinar o novo SDR no atendimento do WhatsApp', -4, 'completed', 'general', 'medium', me),
    mt('Reativar leads parados há 30 dias', -5, 'completed', 'followup', 'medium', sdrs[0]),
  ];

  // ---------- Clientes de pós-venda ----------
  const stages = ['onboarding', 'in_negotiation', 'scheduled', 'deal_closed'];
  const cl = (name: string, honoree: string, type: string, daysToEvent: number, value: number, stage: string, pay: string, guests: number, idx: number) => {
    const pos = c.collaborators.filter(x => x.role === 'pos_venda');
    const owner = pos[idx % Math.max(pos.length, 1)] || me;
    const l = lead(name);
    return {
      id: uid(), masterId, code: `CLI-D${String(idx + 1).padStart(5, '0')}`, name: honoree, honoreeName: honoree, payerName: name, payerPhone: l?.phone || `55219990${String(1000 + idx)}`,
      birthdayPersonName: honoree, eventType: type, eventDate: dayStr(daysToEvent), partyDate: dayStr(daysToEvent), eventTime: '19:00', guestCount: guests, estimatedGuests: guests,
      venueId, venueName, packageSold: type === 'Casamento' ? 'Pacote Cerimônia & Festa' : type === '15 Anos' ? 'Pacote Debutante Ouro' : 'Pacote Festa Completa', dealValue: value, contractDate: dayStr(-20 - idx * 7),
      contractStatus: 'contrato_assinado', signalPaid: true, signalValue: Math.round(value * 0.2), contractDownPayment: Math.round(value * 0.2),
      contractInstallmentsRemaining: Math.round(value * 0.8), contractInstallmentsCount: 8, paymentStatus: pay,
      funnelId: c.postFunnelId, stage, assignedSuccessManagerId: owner.id, assignedSuccessManagerName: owner.name, assignedTo: owner.name, assignedToId: owner.id,
      commercialLeadId: l?.id, commercialHistory: { origin: 'WhatsApp', closedBy: closers[idx % closers.length]?.name, sdrName: sdrs[idx % sdrs.length]?.name, closerName: closers[idx % closers.length]?.name, closedAt: dayStr(-20 - idx * 7) },
      notes: 'Cliente atendido pela equipe de pós-venda: cardápio, decoração e cronograma em andamento.', documents: [], activities: [], tags: [],
      funnelEnteredAt: iso(60 * 24 * (10 + idx)), createdAt: iso(60 * 24 * (20 + idx * 7)), updatedAt: iso(60 * (idx + 2)),
    };
  };
  const clients = [
    cl('Aline Quintela', 'Sofia', 'Infantil', 40, 19800, 'onboarding', 'up_to_date', 90, 0),
    cl('Renata Farias', 'Manuella', '15 Anos', 62, 32000, 'in_negotiation', 'up_to_date', 160, 1),
    cl('Beatriz Souza', 'Beatriz e Henrique', 'Casamento', 95, 28500, 'in_negotiation', 'up_to_date', 200, 2),
    cl('Sabrina Teixeira', 'Sabrina e Rodrigo', 'Casamento', 120, 41800, 'onboarding', 'up_to_date', 180, 3),
    cl('Eduardo Martins', 'Confraternização Delta', 'Corporativo', 18, 14900, 'scheduled', 'up_to_date', 90, 4),
    cl('Roberto Almeida', 'Isabela', '15 Anos', 4, 36500, 'scheduled', 'paid_in_full', 150, 5),
    cl('Carlos Menezes', 'Miguel', 'Infantil', 6, 12400, 'scheduled', 'paid_in_full', 70, 6),
    cl('Fernanda Lopes', 'Ana e Pedro', 'Casamento', 5, 52000, 'scheduled', 'overdue', 180, 7),
    cl('Patrícia Nunes', 'Valentina', '15 Anos', -12, 30200, 'deal_closed', 'paid_in_full', 140, 8),
    cl('Lucas Ferreira', 'Theo', 'Infantil', -25, 11800, 'deal_closed', 'paid_in_full', 60, 9),
  ];
  void stages;

  // ---------- Banco de mentira: tabelas ----------
  const T = DEMO_TABLES;
  const notif = (minutesAgo: number, type: string, title: string, body: string, read = false, entityType?: string) => ({
    id: uid(), master_id: masterId, venue_id: venueId, recipient_id: masterId, type, title, body, entity_type: entityType || null, entity_id: null, payload: {}, dedupe_key: uid(),
    read_at: read ? iso(minutesAgo - 5) : null, delivery_status: 'delivered', delivered_at: iso(minutesAgo), created_at: iso(minutesAgo),
  });
  T.notifications = [
    notif(4, 'visit_tasting', 'Degustação em 2 horas', 'Patrícia Nunes, 4 pessoas, hoje às 11:00. Especialista: Camila Duarte.', false, 'appointment'),
    notif(18, 'task', 'Nova tarefa para você', 'Enviar proposta revisada para Beatriz Souza (prazo hoje).', false, 'task'),
    notif(42, 'contract', 'Contrato assinado', 'Aline Quintela assinou o contrato do aniversário da Sofia (R$ 19.800).', false, 'contract'),
    notif(75, 'appointment', 'Visita confirmada', 'Diego Cavalcanti confirmou a visita de amanhã às 15:00.', false, 'appointment'),
    notif(130, 'post_sale', 'Cliente avançou no pós-venda', 'Roberto Almeida (15 anos da Isabela) foi para Evento confirmado.', true, 'placement'),
    notif(210, 'task', 'Tarefa concluída', 'Atualizar planilha de metas da semana foi concluída por Marina Alves.', true, 'task'),
    notif(320, 'visit_tasting', 'Cliente não compareceu', 'Carlos Menezes não compareceu à visita de ontem. Quer remarcar?', true, 'appointment'),
    notif(480, 'announcement', 'Novidade no F5', 'Agora você pode registrar o resultado da visita e da degustação direto na ficha.', true, 'announcement'),
    notif(700, 'contract', 'Contrato aguardando revisão', 'O contrato de Sabrina Teixeira está esperando conferência do financeiro.', true, 'contract'),
    notif(900, 'appointment', 'Agendamento criado pela Luana', 'Marcela Tavares marcou uma visita para terça às 15:00.', true, 'appointment'),
    notif(1300, 'support', 'Resposta do suporte', 'Sua solicitação sobre o número de WhatsApp adicional foi respondida.', true, 'ticket'),
    notif(1700, 'post_sale', 'Pagamento em atraso', 'A parcela de Fernanda Lopes venceu há 3 dias.', true, 'placement'),
    notif(2600, 'task', 'Tarefa atrasada', 'Revisar contrato da festa de 15 anos está vencendo amanhã.', true, 'task'),
    notif(3400, 'visit_tasting', 'Degustação marcada', 'Beatriz Souza marcou degustação para sábado às 11:00.', true, 'appointment'),
  ];
  T.notification_prefs = [{ id: uid(), user_id: masterId, recipient_id: masterId, muted_types: [], sound_enabled: false, push_enabled: false }];

  const item = (i: number, name: string, role: string, tagline: string, price: number, what: string[], impacts: string[], kind = 'avatar', qty = 1, limit: string | null = null) => ({
    id: uid(), name, role_title: role, tagline, description: tagline, photo_url: null, price_cents: price, period_label: 'por mês', schedule_text: kind === 'avatar' ? 'Atende 24 horas, todos os dias' : '',
    limits_text: kind === 'avatar' ? 'Até 500 conversas por mês' : '', what_it_does: what, impacts, active: true, sort_order: i, kind, addon_limit: limit, addon_qty: qty, created_at: iso(60 * 24 * 30),
  });
  T.marketplace_items = [
    item(1, 'Luana', 'SDR de WhatsApp', 'Atende o lead na hora, qualifica e agenda a visita ou a degustação.', 49700, ['Responde em segundos, de dia e de madrugada', 'Qualifica com as perguntas do seu funil', 'Marca visita e degustação na agenda', 'Chama a equipe quando o cliente pede humano'], ['Mais leads atendidos', 'Menos lead esfriando fora do horário']),
    item(2, 'Caio', 'Follow-up e reativação', 'Retoma conversas paradas e traz o lead de volta ao funil.', 34700, ['Faz follow-up no ritmo que você definir', 'Reativa leads parados há semanas', 'Move a etapa e registra tudo no histórico'], ['Mais propostas respondidas', 'Funil sempre em movimento']),
    item(3, 'Bia', 'Pós-venda e relacionamento', 'Cuida do cliente depois da venda: lembretes, checklists e pesquisa de satisfação.', 29700, ['Lembra datas e pendências do contrato', 'Envia pesquisa depois do evento', 'Avisa o pós-venda quando algo foge do combinado'], ['Clientes mais satisfeitos', 'Mais indicações']),
    item(4, 'Theo', 'Cobrança e financeiro', 'Avisa parcelas a vencer e cobra atrasos com educação.', 27700, ['Lembra a parcela antes do vencimento', 'Cobra atrasos com mensagens do seu jeito', 'Atualiza o calendário financeiro'], ['Menos inadimplência', 'Caixa mais previsível']),
    item(5, 'Número extra de WhatsApp', 'Extra do plano', 'Mais um número conectado ao F5.', 9700, [], [], 'addon', 1, 'whatsapp'),
    item(6, 'Colaborador extra', 'Extra do plano', 'Mais uma pessoa na sua equipe.', 4900, [], [], 'addon', 1, 'collaborators'),
  ];
  T.marketplace_orders = [];
  DEMO_RPC.marketplace_request = (a) => { T.marketplace_orders.unshift({ id: uid(), item_id: a.p_item_id, item_name: a.p_item_name, note: a.p_note || null, status: 'pending', created_at: new Date().toISOString(), handled_at: null }); return null; };

  // Pesquisas
  const sv = (title: string, desc: string, status: string, days: number) => ({
    id: uid(), master_id: masterId, venue_id: venueId, slug: title.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, '-').slice(0, 30) + '-x7k2', title, description: desc, status,
    welcome: { title, description: desc, buttonLabel: 'Começar' }, thanks: { title: 'Obrigado pela sua resposta!', description: 'Ela nos ajuda a melhorar cada festa.' }, theme: {},
    created_by_name: 'Marina Alves', created_at: iso(60 * 24 * days), updated_at: iso(60 * 24 * (days - 1)),
  });
  const s1 = sv('Como foi a sua festa? (NPS pós-evento)', 'Pesquisa enviada aos clientes depois do evento.', 'published', 30);
  const s2 = sv('Satisfação da degustação', 'Avaliação rápida logo após a degustação.', 'published', 12);
  T.surveys = [s1, s2];
  const sq = (survey: any, position: number, type: string, title: string, options: Record<string, unknown> = {}) => ({ id: uid(), master_id: masterId, survey_id: survey.id, position, type, title, description: null, required: true, options, logic: [] });
  const nps = sq(s1, 0, 'scale', 'De 0 a 10, o quanto você indicaria a Casa Aurora para um amigo?', { scaleMin: 0, scaleMax: 10, minLabel: 'Nada provável', maxLabel: 'Com certeza' });
  const food = sq(s1, 1, 'rating', 'Como você avalia o buffet?', { scaleMin: 1, scaleMax: 5 });
  const team = sq(s1, 2, 'single_choice', 'O que mais marcou na sua festa?', { choices: [{ id: 'a', label: 'O atendimento da equipe' }, { id: 'b', label: 'A comida' }, { id: 'c', label: 'A decoração' }, { id: 'd', label: 'O espaço' }] });
  const txt = sq(s1, 3, 'long_text', 'Quer deixar um comentário?', {});
  const tast = sq(s2, 0, 'rating', 'Como foi a degustação?', { scaleMin: 1, scaleMax: 5 });
  const tast2 = sq(s2, 1, 'yes_no', 'Você pretende fechar conosco?', {});
  T.survey_questions = [nps, food, team, txt, tast, tast2];
  const comments = ['Festa perfeita, todos elogiaram!', 'Equipe atenciosa do início ao fim.', 'A comida estava incrível.', '', 'Ótimo espaço, voltaria com certeza.', '', 'Tudo no horário e muito bem organizado.'];
  T.survey_responses = Array.from({ length: 34 }, (_v, i) => {
    const first = i < 24; const s = first ? s1 : s2; const score = [10, 10, 9, 9, 10, 8, 7, 10, 9, 6][i % 10];
    return {
      id: uid(), master_id: masterId, survey_id: s.id, token: `demo${i}tok`, lead_id: null, contact_id: null, status: 'completed',
      answers: first ? { [nps.id]: score, [food.id]: 3 + (i % 3), [team.id]: ['a', 'b', 'c', 'd'][i % 4], [txt.id]: comments[i % comments.length] } : { [tast.id]: 4 + (i % 2), [tast2.id]: i % 4 ? 'yes' : 'no' },
      path: [], sent_by_name: 'Bia', sent_at: iso(60 * 24 * (i + 2)), started_at: iso(60 * 24 * (i + 2) - 3), completed_at: iso(60 * 24 * (i + 2) - 6), created_at: iso(60 * 24 * (i + 2)),
    };
  });

  // Modo TV
  const tvBlock = (type: string, x: number, y: number, w: number, h: number, config: Record<string, unknown> = {}) => ({ id: uid(), type, x, y, w, h, config });
  T.tv_screens = [{
    id: uid(), master_id: masterId, name: 'TV do comercial', venue_ids: [venueId], theme: 'dark', audio_url: null, audio_volume: 40, share_token: 'demo' + 'a'.repeat(60), link_enabled: true, position: 0,
    slides: [
      { id: uid(), name: 'Metas do mês', seconds: 20, blocks: [tvBlock('goal', 0, 0, 6, 4, { title: 'Meta de faturamento', metric: 'revenue', period: 'month' }), tvBlock('ranking', 6, 0, 6, 4, { title: 'Ranking de closers', role: 'closer', metric: 'revenue', period: 'month' }), tvBlock('funnel', 0, 4, 6, 4, { title: 'Funil do mês' }), tvBlock('clock', 6, 4, 6, 4, {})] },
      { id: uid(), name: 'Time e agenda', seconds: 20, blocks: [tvBlock('team', 0, 0, 6, 8, { title: 'Time hoje' }), tvBlock('agenda', 6, 0, 6, 8, { title: 'Agenda de hoje' })] },
    ],
    rules: {},
  }, {
    id: uid(), master_id: masterId, name: 'TV da recepção', venue_ids: [venueId], theme: 'light', audio_url: null, audio_volume: 40, share_token: 'demo' + 'b'.repeat(60), link_enabled: true, position: 1,
    slides: [{ id: uid(), name: 'Boas-vindas', seconds: 15, blocks: [tvBlock('text', 0, 0, 12, 4, { text: 'Bem-vindo à Casa Aurora Festas' }), tvBlock('clock', 0, 4, 12, 4, {})] }], rules: {},
  }];
  T.tv_media = [];

  // Financeiro: contratos, parcelas, contas a pagar e lançamentos do mês
  const contracts = clients.slice(0, 8).map((cli, i) => ({ id: uid(), master_id: masterId, venue_id: venueId, contract_title: `${cli.payerName} – ${cli.honoreeName}`, contract_code: `CTR-2026-${String(100 + i).padStart(6, '0')}` }));
  T.contracts = contracts;
  const recs: any[] = []; const txs: any[] = [];
  contracts.forEach((ct, i) => {
    const total = (clients[i] as any).dealValue; const per = Math.round(total * 0.8 / 8);
    for (let k = 0; k < 8; k++) {
      const due = -30 + i * 3 + k * 14; const paid = due < 0 && !(i === 7 && k < 2);
      recs.push({ id: uid(), master_id: masterId, venue_id: venueId, contract_id: ct.id, kind: k === 0 ? 'entrada' : 'parcela', seq: k + 1, total_seq: 8, due_date: dayStr(due), amount: per, paid_amount: paid ? per : 0, status: paid ? 'pago' : 'pendente', payment_method: 'pix' });
      if (paid) txs.push({ id: uid(), master_id: masterId, venue_id: venueId, contract_id: ct.id, receivable_id: recs[recs.length - 1].id, tx_date: dayStr(due), direction: 'in', gross_amount: per, description: `Recebimento ${ct.contract_title}` });
    }
  });
  T.fin_receivables = recs;
  const pay = (desc: string, sup: string, amount: number, due: number, paid = false) => ({ id: uid(), master_id: masterId, venue_id: venueId, due_date: dayStr(due), amount, paid_amount: paid ? amount : 0, status: paid ? 'pago' : 'pendente', description: desc, supplier_name: sup });
  T.fin_payables = [
    pay('Aluguel do espaço', 'Imobiliária Central', 12500, 5), pay('Folha de pagamento', 'Equipe', 38200, 8), pay('Buffet: fornecedor de carnes', 'Frigorífico Serra', 9800, 3), pay('Energia elétrica', 'Light', 4300, 10),
    pay('Decoração: flores', 'Floricultura Bela', 3600, 1), pay('Marketing: anúncios', 'Meta Ads', 6000, 12), pay('Contador', 'Escritório Contábil', 1800, 15), pay('Limpeza pós-evento', 'Clean Eventos', 2400, 4),
    pay('Internet e telefonia', 'Vivo Empresas', 650, -6, true), pay('Segurança', 'Guarda Forte', 5200, -3, true), pay('Manutenção do ar-condicionado', 'Clima Frio', 1900, -8, true),
  ];
  (T.fin_payables as any[]).filter(p => p.paid_amount > 0).forEach(p => txs.push({ id: uid(), master_id: masterId, venue_id: venueId, contract_id: null, receivable_id: null, tx_date: p.due_date, direction: 'out', gross_amount: p.amount, description: p.description }));
  T.fin_transactions = txs;
  T.fin_recurrences = [];

  // Ligações de exemplo (com gravação) no histórico de dois leads
  const callRow = (leadName: string, minutesAgo: number, dir: 'in' | 'out', status: string, secs: number, rec: boolean) => ({
    id: uid(), master_id: masterId, lead_id: lead(leadName)?.id, direction: dir, status, duration_seconds: secs, via_pool: false, source_id: c.sourceId, collaborator_id: sdrs[0]?.id,
    started_at: iso(minutesAgo), answered_at: secs ? iso(minutesAgo - 0.2) : null, heartbeat_at: iso(minutesAgo), recording_path: rec ? `demo/${uid()}.wav` : null,
  });
  T.lead_calls = [
    callRow('Fernanda Lopes', 95, 'out', 'completed', 214, true), callRow('Fernanda Lopes', 60 * 26, 'out', 'completed', 87, true), callRow('Fernanda Lopes', 60 * 50, 'in', 'missed', 0, false),
    callRow('Patrícia Nunes', 60 * 5, 'out', 'completed', 342, true), callRow('Beatriz Souza', 60 * 30, 'in', 'completed', 156, true), callRow('Juliana Prado', 60 * 3, 'out', 'completed', 63, true),
  ];

  return {
    bonomo_admin_appointments_v1: appointments,
    bonomo_admin_tasks_v7: tasks,
    bonomo_admin_clients_v9: clients,
    bonomo_admin_mql_questions_v1: mqlQuestions,
  };
}
