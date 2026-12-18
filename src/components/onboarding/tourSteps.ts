// Roteiro da apresentação guiada do sistema real: cada passo leva a uma tela de verdade e destaca o item do menu.
export type TourVariant = 'owner' | 'collaborator';

export interface TourStep {
  title: string;
  text: string;
  /** Aba do portal a abrir (id usado pelo evento admin_switch_tab). */
  tab: string;
  /** Texto do item do menu a destacar; se o item não existir para este usuário/plano, o passo é pulado. */
  menu?: string;
  /** Abre o primeiro pipeline (comercial) em vez da central de pipelines. */
  openPipeline?: boolean;
  /** Passo do Pipeline: mostra o selo "Pipeline" e ganha mais destaque. */
  pipeline?: boolean;
}

export const OWNER_TOUR: TourStep[] = [
  { tab: 'home', menu: 'Início', title: 'Início: o seu dia em uma tela', text: 'Tarefas, agenda e os números que pedem atenção. É aqui que você começa o dia e é para cá que voltamos no final.' },
  { tab: 'agenda', menu: 'Agenda', title: 'Agenda', text: 'Todos os compromissos da equipe em um calendário, por pessoa e por unidade.' },
  { tab: 'whatsapp', menu: 'Mensagens', title: 'Mensagens', text: 'O WhatsApp da empresa dentro do sistema. Cada conversa já está ligada ao lead, com histórico e responsável.' },
  { tab: 'contacts', menu: 'Contatos', title: 'Contatos', text: 'Sua carteira em um lugar só. Cada pessoa tem uma ficha única com atendimentos, contratos e vínculos.' },
  { tab: 'dashboard', menu: 'Dashboard', title: 'Dashboard comercial', text: 'Conversão, tempo de resposta e desempenho da equipe, para decidir com número e não com impressão.' },
  { tab: 'crm', menu: 'Pipeline', pipeline: true, title: 'Pipeline: o coração do F5', text: 'Aqui ficam os seus pipelines, um para cada jeito de vender. É a parte mais importante do sistema, então vamos com calma. Primeiro, a central: ela mostra todos os pipelines e quantos leads cada um tem.' },
  { tab: 'crm', menu: 'Pipeline', pipeline: true, openPipeline: true, title: 'Pipeline: o quadro de etapas', text: 'Cada coluna é uma etapa da venda e cada cartão é um cliente. Quanto mais à direita, mais perto de fechar. Você vê de relance onde cada cliente está e quanto tempo ele espera.' },
  { tab: 'crm', menu: 'Pipeline', pipeline: true, openPipeline: true, title: 'Pipeline: avançar o cliente', text: 'Arraste o cartão para a próxima etapa ou abra a ficha. Cada etapa pode exigir dados para o cliente entrar ou sair dela (por exemplo, número de convidados antes da proposta), e o sistema avisa o que falta.' },
  { tab: 'crm', menu: 'Pipeline', pipeline: true, openPipeline: true, title: 'Pipeline: a ficha do cliente', text: 'Ao abrir um cartão você vê os dados do cliente, o responsável, a conversa, o histórico e os compromissos. Tudo o que acontece com ele fica registrado em um só lugar.' },
  { tab: 'crm', menu: 'Pipeline', pipeline: true, openPipeline: true, title: 'Pipeline: três jeitos de ver', text: 'Use o quadro para acompanhar a venda, a caixa de entrada para responder quem está esperando e a lista para filtrar e exportar. Os filtros e a ordenação ficam no topo da tela.' },
  { tab: 'crm', menu: 'Pipeline', pipeline: true, openPipeline: true, title: 'Pipeline: ajustar do seu jeito', text: 'Na engrenagem do topo você muda etapas e cores, define campos obrigatórios, cria automações e liga o agente de IA para atender e agendar por você.' },
  { tab: 'post-sale-visits-tastings', menu: 'Agendamentos', title: 'Agendamentos', text: 'Visitas, degustações e reuniões marcadas com os seus leads, com status de confirmação e presença.' },
  { tab: 'post-sale-crm', menu: 'Funis de Pós-Venda', title: 'Pós-venda', text: 'Depois que o cliente fecha, ele continua em um pipeline próprio de pós-venda, com as etapas da entrega e do relacionamento.' },
  { tab: 'contracts', menu: 'Contratos', title: 'Contratos', text: 'Do sim do cliente ao contrato aprovado, com os dados do contratante e o plano de pagamento.' },
  { tab: 'team', menu: 'Equipe', title: 'Equipe', text: 'Veja quem está atendendo agora e o que cada pessoa está fazendo. Para convidar mais gente ou mudar acessos, use as configurações da unidade.' },
  { tab: 'home', title: 'Pronto, agora é com você', text: 'Esse foi o passeio. Você pode voltar a qualquer momento: cada tela tem tudo o que precisa e a nossa equipe está a um clique no suporte.' },
];

export const COLLABORATOR_TOUR: TourStep[] = [
  { tab: 'home', menu: 'Início', title: 'Início: o seu dia', text: 'Suas tarefas, compromissos e avisos de hoje. Comece sempre por aqui.' },
  { tab: 'whatsapp', menu: 'Mensagens', title: 'Mensagens', text: 'As conversas dos seus clientes. Quem está esperando resposta aparece primeiro, com o tempo de espera.' },
  { tab: 'crm', menu: 'Pipeline', pipeline: true, title: 'Pipeline: os seus leads', text: 'O pipeline é onde o trabalho acontece. Veja os pipelines da sua unidade e escolha o seu.' },
  { tab: 'crm', menu: 'Pipeline', pipeline: true, openPipeline: true, title: 'Pipeline: etapas e cartões', text: 'Cada coluna é uma etapa e cada cartão é um cliente. Use "Meus leads" para ver só os seus e arraste o cartão quando o cliente avançar.' },
  { tab: 'crm', menu: 'Pipeline', pipeline: true, openPipeline: true, title: 'Pipeline: dados para avançar', text: 'Algumas etapas pedem dados do cliente antes de avançar. Se faltar algo, o sistema mostra o que preencher na ficha do cliente.' },
  { tab: 'agenda', menu: 'Agenda', title: 'Agenda', text: 'Seus compromissos e os da equipe. Se você atende visitas, configure a sua disponibilidade para receber agendamentos.' },
  { tab: 'notifications', menu: 'Notificações', title: 'Notificações', text: 'Novas tarefas, mensagens e agendamentos chegam aqui, com quem pediu e para quando.' },
  { tab: 'home', title: 'Pronto, agora é com você', text: 'Esse foi o passeio. Qualquer dúvida, fale com o gestor da sua unidade ou use o suporte.' },
];
