// Roteiro da apresentação guiada: cada passo abre a tela de verdade e ilumina exatamente o que está sendo explicado.
export type TourVariant = 'owner' | 'collaborator';

export interface TourStep {
  title: string;
  text: string;
  /** Aba do portal a abrir (id usado pelo evento admin_switch_tab). */
  tab: string;
  /** Item do menu lateral a iluminar. */
  menu?: string;
  /** Elemento da tela a iluminar (valor de data-tour). */
  target?: string;
  /** Abre o primeiro pipeline (comercial) em vez da central de pipelines. */
  openPipeline?: boolean;
  /** Abre a ficha do cliente de exemplo (clicando no cartão). */
  openLead?: boolean;
  /** Passo do Pipeline: mostra o selo "Pipeline". */
  pipeline?: boolean;
}

const board = { tab: 'crm', pipeline: true, openPipeline: true } as const;
const record = { ...board, openLead: true } as const;

const PIPELINE: TourStep[] = [
  { tab: 'crm', pipeline: true, target: 'funnel-card', title: 'Este é o seu pipeline', text: 'Pipeline é o caminho que o cliente percorre até fechar. Cada cartão destes é um pipeline, com a contagem de clientes.' },
  { ...board, target: 'kanban-column', title: 'As etapas', text: 'Cada coluna é uma etapa da venda. Quanto mais à direita, mais perto de fechar.' },
  { ...board, target: 'lead-card', title: 'O cliente', text: 'Cada cartão é um cliente. Este é o Marcos, um exemplo. Arraste o cartão para a próxima etapa quando ele avançar, ou clique para abrir a ficha.' },
  { ...record, target: 'lead-record', title: 'A ficha do cliente', text: 'Dados, valor, responsáveis e etapa. É aqui que a equipe preenche e consulta tudo sobre o cliente.' },
  { ...record, target: 'conversation', title: 'A conversa', text: 'As mensagens do WhatsApp ficam dentro da ficha. Quem atender depois vê o que já foi combinado.' },
  { ...record, target: 'composer-tabs', title: 'Responder, anotar e agendar', text: 'Responda pelo WhatsApp, deixe uma anotação que só a equipe vê ou crie uma tarefa com data para não esquecer o retorno.' },
];

const INTRO: TourStep = { tab: 'home', title: 'Vamos conhecer o F5', text: 'Um passeio rápido com um cliente de exemplo. Nada do que aparece aqui é salvo: ao terminar, o seu sistema abre limpo.' };
const END: TourStep = { tab: 'home', title: 'Agora é com você', text: 'O cliente de exemplo será apagado e o seu sistema abre do jeito que ele é.' };

export const OWNER_TOUR: TourStep[] = [
  INTRO,
  ...PIPELINE,
  { tab: 'whatsapp', menu: 'Mensagens', title: 'Mensagens', text: 'Todas as conversas da empresa em um lugar. No primeiro acesso, é aqui que você conecta o seu WhatsApp.' },
  { tab: 'contacts', menu: 'Contatos', title: 'Contatos', text: 'Cada pessoa tem uma ficha única, com atendimentos e contratos.' },
  { tab: 'agenda', menu: 'Agenda', title: 'Agenda', text: 'Os compromissos da equipe, por pessoa e por negócio.' },
  { tab: 'dashboard', target: 'dashboard-tabs', title: 'Dashboard', text: 'Conversão, tempo de resposta e desempenho da equipe, para decidir com número.' },
  END,
];

export const COLLABORATOR_TOUR: TourStep[] = [
  INTRO,
  ...PIPELINE,
  { tab: 'whatsapp', menu: 'Mensagens', title: 'Mensagens', text: 'As conversas dos seus clientes. Quem está esperando resposta aparece primeiro.' },
  { tab: 'agenda', menu: 'Agenda', title: 'Agenda', text: 'Seus compromissos e os da equipe.' },
  END,
];
