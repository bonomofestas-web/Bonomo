// Planos 2027 (fonte: catálogo comercial). Única fonte dos preços e do comparativo: a seção da LP e a página /planos leem daqui.
export type PlanId = 'silver' | 'gold' | 'black';
export type Billing = 'mensal' | 'anual';

/** Quem trabalha no plano: a foto é a do Avatar no sistema; `many` desenha vários Avatares de uma vez. */
export interface Agent { name: string; role: string; photo?: string; many?: number; kind?: 'fiore'; locked?: boolean }

export interface Plan {
  id: PlanId; name: string; tagline: string;
  monthly: string; regular: string; setup: string; annual: string; annualTotal: string; saving: string;
  featured?: boolean;
  team: Agent[];
  /** Na ordem de CAPACITY */
  capacity: string[];
  includes: string;
  highlights: string[];
  /** O que este plano não tem: aparece com X no cartão */
  missing: string[];
}

export const CAPACITY = ['Lead acompanhado por', 'Negócios', 'Landing pages', 'WhatsApps', 'Usuários', 'Contatos ativos', 'Leads por Avatar/mês', 'Mensagens por Avatar/mês'];

export const PLANS: Plan[] = [
  {
    id: 'silver', name: 'Silver', tagline: 'Inteligência para atender',
    monthly: '197', regular: '297', setup: 'Sem taxa de implementação', annual: '249,90', annualTotal: '2.998,80', saving: '265,20',
    team: [
      { name: 'Luana', photo: '/landing/avatar-luana.webp', role: 'Atende 24h e recupera nas primeiras 72h' },
      { name: 'Carolina, Rafaela e Fiore', many: 3, locked: true, role: 'Entram a partir do Gold' },
    ],
    capacity: ['3 dias', '1', '1', '1', '5', '2.500', '100', '2.000'],
    includes: 'O essencial para vender',
    highlights: ['Agente resumidor das conversas', 'Funis personalizados ilimitados', 'Metas, indicadores e gamificação', 'Suporte por WhatsApp e tutoriais'],
    missing: ['Recuperação depois do 3º dia', 'Criar tarefas para o Avatar', 'Resgate da base até 180 dias', 'Pós-venda, upsell e indicações', 'Fiore, gerente de IA', 'Implementação consultiva', 'White label e tela de login própria'],
  },
  {
    id: 'gold', name: 'Gold', tagline: 'Inteligência para crescer', featured: true,
    monthly: '2.900', regular: '3.900', setup: 'Implementação de R$ 3.000', annual: '2.499,90', annualTotal: '29.998,80', saving: '16.801,20',
    team: [
      { name: 'Luana', photo: '/landing/avatar-luana.webp', role: 'Atende 24h, recupera em 72h e segue até o dia 30' },
      { name: 'Carolina', photo: '/landing/avatar-carolina.webp', role: 'Assume do dia 30 ao 180 e resgata a base' },
      { name: 'Rafaela', photo: '/landing/avatar-rafaela.webp', role: 'Cuida do cliente e vende de novo' },
      { name: 'Fiore Analista', kind: 'fiore', role: 'Relatórios, alertas e gargalos no seu WhatsApp' },
    ],
    capacity: ['180 dias', '1', '3', '5', '15', '4.500', '300', '6.000'],
    includes: 'Tudo do Silver, e mais',
    highlights: ['Upsell, avaliações e indicações', 'Implementação consultiva e revisão mensal', 'Relatórios diários do Fiore no WhatsApp', 'Orçamento automatizado e ligações em até 5 números'],
    missing: ['Fiore Construtor, que configura o sistema', 'White label e tela de login própria', 'Múltiplos negócios'],
  },
  {
    id: 'black', name: 'Black', tagline: 'Inteligência para escalar',
    monthly: '4.900', regular: '5.900', setup: 'Implementação de R$ 6.000', annual: '3.999,90', annualTotal: '47.998,80', saving: '25.801,20',
    team: [
      { name: '6 Avatares sob medida', many: 6, role: 'Desenhados para a sua operação' },
      { name: 'Fiore Construtor', kind: 'fiore', role: 'Analisa e também configura o sistema, com a sua aprovação' },
    ],
    capacity: ['180 dias', 'Até 5', '5 por negócio', '30', 'Ilimitados', '25.000', '1.000', '20.000'],
    includes: 'Tudo do Gold, e mais',
    highlights: ['Sistema white label: seu logotipo, cores e endereço', 'Tela de login personalizada', 'Múltiplos negócios, com indicadores separados e consolidados', 'Suporte prioritário'],
    missing: [],
  },
];

/** true = incluso; false = não incluso; 'soon' = em breve; texto = valor ou condição. */
export type Cell = boolean | string;
export interface Group { title: string; rows: [string, Cell, Cell, Cell][] }

const all = (label: string): Group['rows'][number] => [label, true, true, true];
const up = (label: string): Group['rows'][number] => [label, false, true, true];

// Linhas do catálogo comercial (comparativos de capacidade, gestão e investimento). Não acrescentar função que não esteja lá:
// lista longa de itens iguais nos três planos faz o upgrade parecer sem sentido.
export const GROUPS: Group[] = [
  {
    title: 'Capacidade', rows: [
      ['WhatsApps conectados', '1', '5', '30'],
      ['Usuários', '5', '15', 'Ilimitados'],
      ['Contatos ativos', '2.500', '4.500', '25.000'],
      ['Negócios (empresas ou unidades)', '1', '1', 'Até 5'],
      ['Landing pages criadas no F5', '1', '3', '5 por negócio'],
      ['Avatares operacionais', '1', '3', '6'],
      ['Leads por Avatar ao mês', '100', '300', '1.000'],
      ['Mensagens por Avatar ao mês', '2.000', '6.000', '20.000'],
    ],
  },
  {
    title: 'Atendimento e inteligência artificial', rows: [
      all('Agente resumidor'),
      all('Atendimento de novos leads 24h'),
      all('Qualificação e agendamento'),
      all('Negociação e vendas'),
      all('Follow-up manual'),
      ['Lead acompanhado pela IA por', '3 dias', '180 dias', '180 dias'],
      ['Atendimento 24h e recuperação nas primeiras 72h', true, true, true],
      up('Tentativas de recuperação até o dia 30'),
      up('Acompanhamento do dia 30 ao 180'),
      ['Follow-up pela Luana', 'Só 3 dias', true, true],
      up('Agente exclusivo de resgate'),
      up('Agente de sucesso do cliente'),
      up('Upsell e cross-sell'),
      up('Avaliações e indicações'),
      ['Números habilitados para ligações', 'Adicional', 'Até 5', 'Sob consulta'],
      ['Orçamento automatizado', 'Adicional', true, true],
    ],
  },
  {
    title: 'Fiore, o seu gerente de IA', rows: [
      up('Fiore Analista: converse com os seus dados no WhatsApp'),
      up('Relatórios diários, alertas e gargalos'),
      up('Treinar os Avatares conversando com o Fiore'),
      ['Fiore Construtor: cria funis, etapas e fichas', false, false, true],
      ['Fiore configura a Luana, a distribuição e o dashboard', false, false, true],
    ],
  },
  {
    title: 'Sua marca (white label)', rows: [
      ['Sistema com o seu logotipo e as suas cores', false, false, true],
      ['Tela de login personalizada', false, false, true],
      ['Endereço próprio para a sua empresa', false, false, true],
    ],
  },
  {
    title: 'Gestão e implementação', rows: [
      all('Funis personalizados ilimitados'),
      all('Centralização e histórico dos atendimentos'),
      all('Tarefas ilimitadas e permissões'),
      up('Criação de tarefas para o Avatar'),
      all('Controle de entradas, saídas e tempo online'),
      all('Mensagens, primeira resposta e conversões'),
      all('Metas, indicadores e gamificação'),
      all('Treinamento pelo próprio cliente'),
      up('Implementação consultiva'),
      up('Revisão mensal do treinamento'),
      ['Suporte por WhatsApp', true, true, 'Prioritário'],
      ['Avatares e usuários adicionais', 'Futuro', 'Futuro', 'Futuro'],
    ],
  },
  {
    title: 'Em breve', rows: [
      ['Instagram e Facebook na mesma caixa de entrada', 'soon', 'soon', 'soon'],
      ['TikTok na mesma caixa de entrada', 'soon', 'soon', 'soon'],
      ['Traqueamento de anúncios (Meta e Google)', false, 'soon', 'soon'],
    ],
  },
  {
    title: 'Investimento e economia', rows: [
      ['Mensalidade nos 3 primeiros meses', 'R$ 197', 'R$ 2.900', 'R$ 4.900'],
      ['Mensalidade a partir do 4º mês', 'R$ 297', 'R$ 3.900', 'R$ 5.900'],
      ['Implementação no mensal', 'Isento', 'R$ 3.000', 'R$ 6.000'],
      ['Anual em 12x sem juros', 'R$ 249,90', 'R$ 2.499,90', 'R$ 3.999,90'],
      ['Implementação no anual', 'Isento', 'Grátis', 'Grátis'],
      ['Economia no primeiro ano', 'R$ 265,20', 'R$ 16.801,20', 'R$ 25.801,20'],
    ],
  },
];

export const ADDONS: [string, string][] = [
  ['WhatsApp adicional (no Silver, até 1 extra)', 'R$ 49,90/mês'],
  ['Habilitação de ligação por número', 'R$ 49,90/mês'],
  ['Orçamento automatizado no Silver', 'R$ 69,90'],
  ['Usuário adicional (em breve)', 'R$ 29,90/mês'],
  ['Avatar adicional, 300 leads e 6.000 mensagens (em breve)', 'R$ 349,90/mês'],
];
