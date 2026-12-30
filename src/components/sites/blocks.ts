// Blocos prontos e estilos de página. Cada chamada gera ids novos.
import { DEFAULT_SETTINGS, node, normalize, toContainer, type Item, type PageContent, type PageNode, type Props, type Style } from './model.js';

/** O que o estilo usa do negócio para a página já nascer com a cara dele. */
export interface Brand { name: string; logoUrl?: string; address?: string; phone?: string; formSlug?: string }

export const PHOTO = (name: string) => `/sites/${name}.jpg`;

/** Nome da parte: aparece nas camadas e agrupa o estilo. */
const as = (name: string, n: PageNode): PageNode => ({ ...n, name });

const section = (style: Style, children: PageNode[], name?: string, props: Props = {}): PageNode =>
  ({ ...node('container', props, { direction: 'column', gap: 18, paddingY: 88, paddingX: 24, boxed: true, ...style }, children), name });
const col = (style: Style, children: PageNode[]) => node('container', {}, { direction: 'column', gap: 14, ...style }, children);
const row = (style: Style, children: PageNode[]) => node('container', {}, { direction: 'row', gap: 24, align: 'stretch', ...style }, children);
const h = (text: string, fontSize = 38, style: Style = {}) => node('heading', { text }, { fontSize, fontWeight: 800, textAlign: 'center', ...style });
const t = (text: string, style: Style = {}) => node('text', { text }, { fontSize: 17, textAlign: 'center', ...style });
const btn = (text: string, href = '#formulario', style: Style = {}) => node('button', { text, href, variant: 'solid' }, { fontSize: 15, radius: 10, textAlign: 'center', ...style });
const img = (name: string, height: number, style: Style = {}) => node('image', { src: PHOTO(name), height }, { width: 100, radius: 18, ...style });
const icon = (name: string, style: Style = {}) => node('icon', { icon: name }, { fontSize: 34, textAlign: 'center', ...style });
const items = (list: string[]): Item[] => list.map(title => ({ title }));
const form = (brand: Brand, style: Style = {}) => node('form', { formSlug: brand.formSlug || '', height: 620, anchor: 'formulario' }, { width: 100, radius: 18, ...style });

interface Skin { bg: string; alt: string; card: string; text: string; soft: string; line: string; dark: string; radius: number }
const LIGHT: Skin = { bg: '#FFFFFF', alt: '#F6F8FB', card: '#FFFFFF', text: '#0F172A', soft: '#475569', line: '#E6EBF2', dark: '#0B1526', radius: 18 };

const card = (s: Skin, children: PageNode[], style: Style = {}) =>
  col({ paddingY: 30, paddingX: 26, radius: s.radius, borderWidth: 1, borderColor: s.line, background: s.card, color: s.text, shadow: true, ...style }, children);

/** Barra do topo: logo ou nome do negócio e o botão principal. */
const header = (brand: Brand, s: { background: string; color: string }, action = 'Fale com a gente') => {
  const identity = brand.logoUrl
    ? node('image', { src: brand.logoUrl, height: 52, fit: 'contain', alt: brand.name }, { width: 100, textAlign: 'left' })
    : h(brand.name, 20, { textAlign: 'left' });
  const bar = row({ align: 'center', justify: 'space-between', gap: 12 }, [col({ align: 'flex-start', width: 42 }, [identity]), col({ align: 'flex-end', width: 58 }, [btn(action, '#formulario', { fontSize: 14, textAlign: 'right' })])]);
  bar.mobile = { direction: 'row' };
  return section({ paddingY: 16, ...s }, [bar], 'Topo');
};

const hero = (brand: Brand, photo: string, title: string, sub: string, style: Style = {}, titleStyle: Style = {}) =>
  section({ minHeight: 640, justify: 'center', align: 'center', color: '#FFFFFF', bgImage: PHOTO(photo), overlay: 55, maxWidth: 860, gap: 22, ...style }, [
    as('Chamada pequena', t(brand.name.toUpperCase(), { fontSize: 13, fontWeight: 700 })),
    as('Título', h(title, 58, titleStyle)),
    as('Subtítulo', t(sub, { fontSize: 19 })),
    btn('Quero saber mais'),
  ], 'Capa');

const heroSplit = (photo: string, title: string, sub: string, style: Style = {}, titleStyle: Style = {}) =>
  section({ paddingY: 72, ...style }, [row({ align: 'center', gap: 48 }, [
    col({ gap: 20, justify: 'center' }, [as('Título', h(title, 52, { textAlign: 'left', ...titleStyle })), as('Subtítulo', t(sub, { textAlign: 'left', fontSize: 18 })), btn('Agendar uma visita', '#formulario', { textAlign: 'left' })]),
    col({}, [img(photo, 520, { radius: 24, shadow: true })]),
  ])], 'Capa dividida');

const features = (s: Skin, title: string, list: Array<[string, string, string]>, style: Style = {}) =>
  section({ background: s.alt, color: s.text, ...style }, [
    as('Título da seção', h(title)),
    // dois blocos por linha: com número ímpar entra mais um
    row({ paddingY: 16 }, (list.length % 2 ? [...list, ['clock', 'Atendimento próximo', 'Do primeiro contato ao pós, sempre com resposta.'] as [string, string, string]] : list).map(([i, name, text]) => card(s, [as('Ícone', icon(i)), as('Título do item', h(name, 20)), as('Descrição', t(text, { fontSize: 15, color: s.soft }))]))),
  ], 'Diferenciais');

const mosaic = (title: string, photos: string[], style: Style = {}, titleStyle: Style = {}) =>
  section(style, [as('Título da seção', h(title, 38, titleStyle)), row({ gap: 16, paddingY: 12 }, photos.map(p => col({}, [img(p, 340)])))], 'Galeria');

const story = (photo: string, title: string, text: string, list: string[], style: Style = {}, titleStyle: Style = {}) =>
  section(style, [row({ align: 'center', gap: 48 }, [
    col({}, [img(photo, 440, { shadow: true })]),
    col({ gap: 18, justify: 'center' }, [as('Título', h(title, 36, { textAlign: 'left', ...titleStyle })), as('Texto', t(text, { textAlign: 'left' })), as('Lista', node('list', { icon: 'check', items: items(list) }, { fontSize: 16, gap: 12 }))]),
  ])], 'Sobre');

const numbers = (style: Style, list: Array<[string, string]> = [['10+', 'anos de experiência'], ['500+', 'eventos realizados'], ['4,9', 'nota dos clientes']]) =>
  section({ paddingY: 56, ...style }, [row({}, (list.length % 2 ? [...list, ['100%', 'de dedicação'] as [string, string]] : list).map(([n, l]) => col({ gap: 4 }, [as('Número', h(n, 48)), as('Legenda', t(l, { fontSize: 15 }))])))], 'Números');

const testimonials = (s: Skin, style: Style = {}) =>
  section({ background: s.alt, color: s.text, ...style }, [
    as('Título da seção', h('Quem já viveu, recomenda')),
    row({ paddingY: 16 }, ['Cliente um', 'Cliente dois'].map(n => card(s, [
      as('Depoimento', node('text', { text: '"Escreva aqui o depoimento de um cliente real, com o que ele mais gostou."' }, { fontSize: 16, textAlign: 'left' })),
      as('Nome do cliente', h(n, 15, { textAlign: 'left' })),
    ]))),
  ], 'Depoimentos');

const faq = (style: Style = {}) => section({ maxWidth: 780, ...style }, [as('Título da seção', h('Perguntas frequentes')), node('faq', { items: [
  { title: 'Como faço para visitar?', text: 'Preencha o formulário e combinamos o melhor horário.' }, { title: 'Quais as formas de pagamento?', text: 'Liste as opções.' }, { title: 'Onde fica?', text: 'Informe o endereço.' },
] }, { width: 100 })], 'Perguntas');

const contact = (brand: Brand, style: Style = {}, title = 'Vamos conversar?') =>
  section({ maxWidth: 720, align: 'center', ...style }, [as('Título da seção', h(title)), as('Descrição', t('Preencha e retornamos em breve.')), form(brand, { color: '#0F172A' })], 'Contato');

const location = (brand: Brand, style: Style = {}) =>
  section(style, [as('Título da seção', h('Onde estamos')), node('map', { address: brand.address || '', height: 380 }, { width: 100, radius: 18 })], 'Localização');

const footer = (brand: Brand, style: Style = {}) =>
  section({ paddingY: 40, background: '#0B1526', color: '#CBD5E1', gap: 6, ...style }, [
    as('Nome da empresa', t(brand.name, { fontWeight: 800, fontSize: 18 })),
    as('Endereço e contato', t([brand.address, brand.phone].filter(Boolean).join('  |  ') || 'Endereço, telefone e redes sociais', { fontSize: 13 })),
  ], 'Rodapé');

const sample: Brand = { name: 'Sua empresa' };
const READY: Array<{ id: string; label: string; make: () => PageNode }> = [
  { id: 'header', label: 'Topo', make: () => header(sample, { background: '#FFFFFF', color: '#0F172A' }) },
  { id: 'hero', label: 'Capa', make: () => hero(sample, 'salao', 'Uma frase que diz o que você entrega', 'Explique em uma ou duas linhas para quem é.') },
  { id: 'heroSplit', label: 'Capa dividida', make: () => heroSplit('mesa-flores', 'Sua oferta principal em destaque', 'Conte o diferencial e chame para a ação.') },
  { id: 'about', label: 'Sobre', make: () => story('cerimonia', 'Sobre nós', 'Conte a sua história e por que as pessoas voltam.', ['Primeiro diferencial', 'Segundo diferencial', 'Terceiro diferencial']) },
  { id: 'services', label: 'Serviços', make: () => features(LIGHT, 'O que fazemos', [['star', 'Serviço um', 'Descreva em uma frase.'], ['heart', 'Serviço dois', 'Descreva em uma frase.'], ['gift', 'Serviço três', 'Descreva em uma frase.']]) },
  { id: 'numbers', label: 'Números', make: () => numbers({ background: '#0B1526', color: '#FFFFFF' }) },
  { id: 'gallery', label: 'Galeria', make: () => mosaic('Galeria', ['salao', 'mesa-flores', 'buffet']) },
  { id: 'carousel', label: 'Carrossel', make: () => section({}, [h('Nossos momentos'), node('carousel', { items: ['salao', 'cerimonia', 'baloes'].map(p => ({ src: PHOTO(p) })), height: 480 }, { width: 100, radius: 18 })], 'Carrossel') },
  { id: 'testimonials', label: 'Depoimentos', make: () => testimonials(LIGHT) },
  { id: 'prices', label: 'Preços', make: () => section({}, [h('Escolha o seu plano'), row({ paddingY: 16 }, ['Essencial', 'Completo'].map(n => card(LIGHT, [as('Nome do plano', h(n, 20)), as('Preço', h('R$ 0', 36)), as('O que inclui', node('list', { icon: 'check', items: items(['O que está incluso', 'Outro item', 'Mais um item']) }, { fontSize: 15, gap: 10 })), as('Botão', btn('Quero este'))])))], 'Preços') },
  { id: 'faq', label: 'Perguntas', make: () => faq() },
  { id: 'logos', label: 'Logos', make: () => section({ paddingY: 48, align: 'center' }, [t('Quem confia no nosso trabalho', { fontWeight: 700 }), row({ align: 'center', justify: 'center', gap: 32 }, [1, 2, 3, 4].map(() => node('image', {}, { width: 100 })))], 'Logos') },
  { id: 'location', label: 'Localização', make: () => location(sample) },
  { id: 'contact', label: 'Formulário', make: () => contact(sample, { background: '#F6F8FB', color: '#0F172A' }) },
  { id: 'footer', label: 'Rodapé', make: () => footer(sample) },
];

export const BLOCKS = READY.map(b => ({ ...b, make: () => ({ ...toContainer(b.make()), name: b.label }) }));

const page = (primary: string, font: string, nodes: PageNode[], background = '#FFFFFF', textColor = '#0F172A'): PageContent =>
  normalize({ version: 1, settings: { ...DEFAULT_SETTINGS, primary, font, background, textColor }, nodes });

export interface Template { id: string; label: string; hint: string; colors: string[]; make: (primary: string, brand: Brand) => PageContent }

export const TEMPLATES: Template[] = [
  {
    id: 'celebracao', label: 'Celebração', hint: 'Escuro e sofisticado, com detalhes dourados', colors: ['#C9973F', '#B08D57', '#9F1239'],
    make: (c, b) => {
      const s: Skin = { bg: '#0F0C15', alt: '#17131F', card: '#1E1928', text: '#F5EFE4', soft: '#B9AFC4', line: '#332B42', dark: '#0A080E', radius: 16 };
      const serif = { fontWeight: 700 };
      return page(c, 'Playfair Display', [
        header(b, { background: s.dark, color: s.text }, 'Reservar data'),
        hero(b, 'salao', 'Onde os grandes momentos acontecem', 'Um espaço completo para você celebrar com conforto, beleza e tranquilidade.', { overlay: 62 }, serif),
        features(s, 'Tudo pensado para a sua festa', [['spark', 'Ambiente elegante', 'Salão climatizado, iluminação cênica e decoração sob medida.'], ['food', 'Buffet completo', 'Cardápios que encantam do começo ao fim.'], ['users', 'Equipe presente', 'Gente experiente cuidando de cada detalhe.']]),
        mosaic('Conheça o espaço', ['cerimonia', 'mesa-flores', 'buffet'], {}, serif),
        story('casal', 'Sua história merece um cenário à altura', 'Casamentos, 15 anos, aniversários e eventos corporativos.', ['Visita com hora marcada', 'Proposta personalizada', 'Acompanhamento até o grande dia'], { background: s.alt }, serif),
        numbers({ background: c, color: '#14101C' }),
        testimonials(s, { background: s.bg }),
        contact(b, { background: s.alt }, 'Consulte a disponibilidade da sua data'),
        location(b),
        footer(b, { background: s.dark }),
      ], s.bg, s.text);
    },
  },
  {
    id: 'encanto', label: 'Encanto', hint: 'Claro e delicado, para casamentos e 15 anos', colors: ['#B5656F', '#7D8F69', '#8C6A9E'],
    make: (c, b) => {
      const s: Skin = { bg: '#FBF7F2', alt: '#F4ECE2', card: '#FFFFFF', text: '#3B2F2F', soft: '#7A6A63', line: '#EADFD2', dark: '#3B2F2F', radius: 24 };
      return page(c, 'Lora', [
        header(b, { background: s.bg, color: s.text }, 'Agendar visita'),
        heroSplit('cerimonia', 'O dia que você sempre imaginou', 'Um lugar encantador para dizer sim, comemorar e guardar para sempre.', { background: s.bg, color: s.text }),
        features(s, 'Cada detalhe com carinho', [['heart', 'Cerimônia ao ar livre', 'Jardim preparado para o seu momento.'], ['food', 'Jantar impecável', 'Menu montado com você.'], ['camera', 'Cenários para fotos', 'Cantinhos que viram lembrança.']]),
        mosaic('Momentos que passaram por aqui', ['casal', 'mesa-flores', 'luzes']),
        story('mesa-flores', 'Planejado junto com você', 'Do primeiro café à última música, você tem uma equipe ao seu lado.', ['Decoração personalizada', 'Fornecedores de confiança', 'Cronograma do dia'], { background: s.alt }),
        testimonials(s, { background: s.bg }),
        faq({ background: s.alt }),
        contact(b, {}, 'Conte para a gente sobre o seu sonho'),
        footer(b, { background: s.dark, color: '#EADFD2' }),
      ], s.bg, s.text);
    },
  },
  {
    id: 'festa', label: 'Festa', hint: 'Colorido e alegre, para festas infantis e aniversários', colors: ['#E11D74', '#F97316', '#7C3AED'],
    make: (c, b) => {
      const s: Skin = { ...LIGHT, alt: '#FFF5F9', line: '#FBDDEB', radius: 28 };
      return page(c, 'Poppins', [
        header(b, { background: '#FFFFFF', color: s.text }, 'Quero minha festa'),
        hero(b, 'baloes', 'A festa dos sonhos começa aqui', 'Diversão para as crianças e sossego para quem organiza.', { overlay: 42 }),
        features(s, 'Por que as famílias escolhem a gente', [['gift', 'Festa completa', 'Decoração, buffet e recreação no mesmo lugar.'], ['shield', 'Espaço seguro', 'Brinquedos revisados e equipe atenta.'], ['clock', 'Sem correria', 'Você chega e só aproveita.']]),
        mosaic('Um pouco do que rola por aqui', ['confete', 'buffet', 'luzes']),
        numbers({ background: c, color: '#FFFFFF' }),
        testimonials(s),
        faq(),
        contact(b, { background: s.alt }, 'Peça seu orçamento'),
        location(b),
        footer(b, {}),
      ]);
    },
  },
  {
    id: 'noite', label: 'Noite', hint: 'Impactante, para shows, baladas e formaturas', colors: ['#8B5CF6', '#06B6D4', '#F43F5E'],
    make: (c, b) => {
      const s: Skin = { bg: '#07060D', alt: '#0F0D1A', card: '#161326', text: '#F4F2FF', soft: '#A8A3C2', line: '#2A2542', dark: '#04030A', radius: 16 };
      return page(c, 'Montserrat', [
        header(b, { background: s.dark, color: s.text }, 'Garantir data'),
        hero(b, 'confete-show', 'A noite que ninguém vai esquecer', 'Som, luz e estrutura para a sua festa acontecer de verdade.', { overlay: 48, minHeight: 700 }),
        numbers({ background: s.dark, color: s.text }, [['800', 'pessoas de capacidade'], ['360°', 'de luz e som'], ['4,9', 'nota de quem foi']]),
        mosaic('A energia da casa', ['palco', 'dj', 'confete'], { background: s.bg }),
        features(s, 'Estrutura completa', [['music', 'Som profissional', 'Equipamento e técnico inclusos.'], ['bolt', 'Iluminação cênica', 'Pista que responde à música.'], ['shield', 'Segurança', 'Equipe treinada do portão à pista.']]),
        contact(b, { background: s.bg }, 'Reserve a sua noite'),
        location(b, { background: s.alt }),
        footer(b, { background: s.dark }),
      ], s.bg, s.text);
    },
  },
  {
    id: 'negocios', label: 'Negócios', hint: 'Limpo e direto, para serviços e empresas', colors: ['#1D4ED8', '#0F766E', '#0B1526'],
    make: (c, b) => page(c, 'Plus Jakarta Sans', [
      header(b, { background: '#FFFFFF', color: '#0F172A' }, 'Falar com especialista'),
      heroSplit('reuniao', 'Resultado que aparece no seu dia a dia', 'Explique em uma frase o problema que você resolve e para quem.', { background: '#F6F8FB', color: '#0F172A' }),
      features(LIGHT, 'Como ajudamos', [['bolt', 'Rapidez', 'Comece em poucos dias.'], ['users', 'Time dedicado', 'Gente que conhece o seu setor.'], ['award', 'Qualidade comprovada', 'Método testado com clientes reais.']], { background: '#FFFFFF' }),
      story('equipe', 'Quem está do outro lado', 'Apresente a equipe e a experiência da empresa.', ['Diagnóstico sem custo', 'Plano sob medida', 'Acompanhamento contínuo'], { background: '#F6F8FB' }),
      numbers({ background: c, color: '#FFFFFF' }, [['10+', 'anos de mercado'], ['300', 'empresas atendidas'], ['98%', 'renovam o contrato']]),
      testimonials(LIGHT),
      faq(),
      contact(b, { background: '#F6F8FB' }, 'Peça uma proposta'),
      footer(b, {}),
    ]),
  },
  {
    id: 'captura', label: 'Captura', hint: 'Uma tela: chamada e formulário, ideal para anúncio', colors: ['#EA580C', '#0284C7', '#16A34A'],
    make: (c, b) => page(c, 'Poppins', [
      section({ minHeight: 800, justify: 'center', bgImage: PHOTO('mesa-flores'), overlay: 68, color: '#FFFFFF', paddingY: 48 }, [row({ align: 'center', gap: 48 }, [
        col({ gap: 18, justify: 'center' }, [t(b.name.toUpperCase(), { textAlign: 'left', fontSize: 13, fontWeight: 700 }), h('Peça seu orçamento hoje', 52, { textAlign: 'left' }), t('Responda em um minuto e receba o nosso contato.', { textAlign: 'left', fontSize: 18 }), node('list', { icon: 'check', items: items(['Atendimento rápido', 'Sem compromisso', 'Proposta personalizada']) }, { fontSize: 17, gap: 12 })]),
        col({}, [form(b, { color: '#0F172A', shadow: true })]),
      ])], 'Capa com formulário'),
      footer(b, { background: '#05070D' }),
    ], '#05070D'),
  },
  { id: 'branco', label: 'Em branco', hint: 'Comece do zero', colors: ['#0284C7'], make: c => page(c, 'Poppins', []) },
];

/** Estilo para quem não é casa de festas: mesma estrutura, textos e fotos de empresa. */
const company = (o: { id: string; label: string; hint: string; colors: string[]; font: string; skin: Skin; photo: string; split?: boolean; title: string; sub: string; gallery: string[] }): Template => ({
  id: o.id, label: o.label, hint: o.hint, colors: o.colors,
  make: (c, b) => {
    const s = o.skin;
    return page(c, o.font, [
      header(b, { background: o.split || s.dark === '#0B1526' ? s.bg : s.dark, color: s.text }, 'Fale com a gente'),
      o.split ? heroSplit(o.photo, o.title, o.sub, { background: s.bg, color: s.text }) : hero(b, o.photo, o.title, o.sub, { overlay: 62 }),
      features(s, 'Como ajudamos', [['bolt', 'Rapidez', 'Comece em poucos dias.'], ['users', 'Time dedicado', 'Gente que conhece o seu setor.'], ['award', 'Qualidade comprovada', 'Método testado com clientes reais.']]),
      mosaic('Um pouco do nosso dia a dia', o.gallery),
      story('equipe', 'Quem está do outro lado', 'Apresente a equipe e a experiência da empresa.', ['Diagnóstico sem custo', 'Plano sob medida', 'Acompanhamento contínuo'], { background: s.alt }),
      numbers({ background: c, color: '#FFFFFF' }, [['10+', 'anos de mercado'], ['300', 'clientes atendidos'], ['4,9', 'nota dos clientes']]),
      testimonials(s, { background: s.bg }),
      contact(b, { background: s.alt }, 'Peça uma proposta'),
      location(b),
      footer(b, { background: s.dark }),
    ], s.bg, s.text);
  },
});

const COMPANY: Template[] = [
  company({ id: 'executivo', label: 'Executivo', hint: 'Escuro e sofisticado, para serviços de alto valor', colors: ['#C9973F', '#38BDF8', '#10B981'], font: 'Playfair Display',
    skin: { bg: '#0D1117', alt: '#141A23', card: '#19212C', text: '#F1F5F9', soft: '#A7B3C4', line: '#2A3544', dark: '#07090D', radius: 14 },
    photo: 'predios', title: 'Excelência em cada entrega', sub: 'Explique em uma frase o que a sua empresa faz de melhor.', gallery: ['reuniao', 'escritorio', 'equipe'] }),
  company({ id: 'claro', label: 'Claro', hint: 'Leve e acolhedor, para clínicas, estúdios e consultorias', colors: ['#0F766E', '#B5656F', '#6D5BD0'], font: 'Lora',
    skin: { bg: '#FBFAF7', alt: '#F1EEE7', card: '#FFFFFF', text: '#27302E', soft: '#66736F', line: '#E5E0D5', dark: '#27302E', radius: 24 },
    split: true, photo: 'escritorio', title: 'Cuidado que você percebe', sub: 'Conte para quem é o seu atendimento e o que muda para a pessoa.', gallery: ['equipe', 'reuniao', 'predios'] }),
  company({ id: 'vibrante', label: 'Vibrante', hint: 'Colorido e direto, para lojas e marcas', colors: ['#E11D74', '#F97316', '#7C3AED'], font: 'Poppins',
    skin: { ...LIGHT, alt: '#FFF5F9', line: '#FBDDEB', radius: 28 },
    photo: 'equipe', title: 'Feito para o que você precisa', sub: 'Mostre a sua oferta principal e chame para a ação.', gallery: ['escritorio', 'equipe', 'reuniao'] }),
];

export const templatesFor = (events: boolean): Template[] =>
  events ? TEMPLATES : [...COMPANY, ...TEMPLATES.filter(t => t.id === 'negocios' || t.id === 'captura' || t.id === 'branco').map(t => (t.id !== 'captura' ? t
    : { ...t, make: (c: string, b: Brand) => JSON.parse(JSON.stringify(t.make(c, b)).split('/sites/mesa-flores.jpg').join('/sites/reuniao.jpg')) as PageContent }))];
