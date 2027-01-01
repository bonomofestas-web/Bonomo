// Uma entrada por sócio: o endereço é /bio/<chave> (ou bio.sistemaf5.com.br/<chave>).
// Link com valor vazio não aparece na página.
export interface BioPerson {
  name: string;
  firstName: string;
  /** Nome curto na lista da Gestão, quando há mais de uma bio da mesma pessoa */
  label?: string;
  role: string;
  /** Foto recortada (fundo transparente) em public/bio */
  photo: string;
  /** Frase da própria pessoa; vazia, o bloco não aparece */
  quote: string;
  instagram: string;
  /** Só números, com 55 e DDD */
  whatsapp: string;
  /** Com fotos e história, a bio abre nelas e o botão fica sempre à vista */
  story?: {
    /** [arquivo em public/landing, lugar] */
    photos: Array<[string, string]>;
    /** Parágrafos antes e depois da frase em destaque (quote) */
    before: string[];
    after: string[];
  };
}

export const BIO_PEOPLE: Record<string, BioPerson> = {
  yuri: {
    name: 'Yuri Bonomo',
    firstName: 'Yuri',
    role: 'Fundador da F5 System',
    photo: '/bio/yuri.webp',
    quote: 'Meus anúncios funcionavam 24 horas por dia. Minha equipe não.',
    instagram: '',
    whatsapp: '',
  },
  // Segunda versão da bio do Yuri: abre nas fotos e na história
  yuri2: {
    name: 'Yuri Bonomo',
    firstName: 'Yuri',
    label: 'Yuri 2',
    role: 'Fundador da F5 System',
    photo: '/bio/yuri.webp',
    quote: 'Meus anúncios funcionavam 24 horas por dia. Minha equipe não.',
    instagram: '',
    whatsapp: '',
    story: {
      photos: [['yuri-paris', 'Paris'], ['yuri-barcelona', 'Barcelona'], ['yuri-orlando', 'Orlando'], ['yuri-noite', 'Nova York']],
      before: [
        'Tudo começou quando minhas empresas começaram a crescer. Quando faturávamos menos, eu conseguia acompanhar a operação de um jeito simples. Ao passar da marca de R$ 1 milhão em faturamento, percebi que precisava profissionalizar o comercial: criei o pré-vendas, transformei minhas vendedoras em especialistas de fechamento e estruturei o pós-vendas. Com mais gente veio a primeira grande dor: controlar tudo isso.',
        'Começamos a desenvolver um sistema para reunir vários telefones em um só ambiente. O atendimento, que era espalhado, passou a ter padrão. Então veio outra dor: eu treinava, explicava a abordagem, e nem sempre aquilo era aplicado. Foi quando começamos a criar atendentes de inteligência artificial.',
      ],
      after: [
        'Na nossa operação, a média de primeira resposta não conseguia ficar abaixo de sete minutos, mesmo no expediente. Com Avatares de IA treinados passamos a atender o tempo todo e, pela minha experiência, a agendar mais do que só com pessoas. Os dados me permitiram sair do operacional. Em 2026 passei cerca de 25 dias na Europa e 18 nos Estados Unidos sem ver meu faturamento cair, com equipe estruturada e processos implantados.',
        'A F5 System nasceu dessa experiência. Quero entregar a outros empresários a estrutura e a inteligência que me ajudaram a crescer com mais controle.',
      ],
    },
  },
  patrick: {
    name: 'Patrick Couto',
    firstName: 'Patrick',
    role: 'Fundador da F5 System',
    photo: '/bio/patrick.webp',
    quote: '',
    instagram: '',
    whatsapp: '',
  },
};

export const bioSlugFromLocation = (host: string, pathname: string): string | null => {
  const path = pathname.replace(/^\/+|\/+$/g, '').toLowerCase();
  if (host.toLowerCase().startsWith('bio.')) return path || 'yuri';
  return path.match(/^bio(?:\/([a-z0-9-]+))?$/)?.[1] ?? (path === 'bio' ? 'yuri' : null);
};
