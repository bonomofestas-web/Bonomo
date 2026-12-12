/**
 * Bairros do municipio do Rio de Janeiro (limites oficiais do Instituto Pereira Passos) e normalizacao do texto
 * digitado nos leads ("barra", "Jacarepagua", "recreio") para o nome oficial.
 * Os desenhos do mapa ficam em src/data/rioBairros.json (carregado so quando o mapa aparece).
 */
export const RIO_BAIRROS: string[] = ["Abolição", "Acari", "Alto da Boa Vista", "Anchieta", "Andaraí", "Anil", "Argentino", "Bancários", "Bangu", "Barra Olímpica", "Barra da Tijuca", "Barra de Guaratiba", "Barros Filho", "Benfica", "Bento Ribeiro", "Bonsucesso", "Botafogo", "Brás de Pina", "Cachambi", "Cacuia", "Caju", "Camorim", "Campinho", "Campo Grande", "Campo dos Afonsos", "Cascadura", "Catete", "Catumbi", "Cavalcanti", "Centro", "Cidade Nova", "Cidade Universitária", "Cidade de Deus", "Cocotá", "Coelho Neto", "Colégio", "Complexo do Alemão", "Copacabana", "Cordovil", "Cosme Velho", "Cosmos", "Costa Barros", "Curicica", "Del Castilho", "Deodoro", "Encantado", "Engenheiro Leal", "Engenho Novo", "Engenho da Rainha", "Engenho de Dentro", "Estácio", "Flamengo", "Freguesia (Ilha)", "Freguesia (Jacarepaguá)", "Galeão", "Gamboa", "Gardênia Azul", "Gericinó", "Glória", "Grajaú", "Grumari", "Guadalupe", "Guaratiba", "Gávea", "Higienópolis", "Honório Gurgel", "Humaitá", "Ilha de Guaratiba", "Imperial de São Cristóvão", "Ingleses", "Inhaúma", "Inhoaíba", "Ipanema", "Irajá", "Itanhangá", "Jabour", "Jacarepaguá", "Jacarezinho", "Jacaré", "Jardim América", "Jardim Botânico", "Jardim Carioca", "Jardim Guanabara", "Jardim Sulacap", "Joá", "Lagoa", "Lapa", "Laranjeiras", "Leblon", "Leme", "Lins de Vasconcelos", "Madureira", "Magalhães Bastos", "Mangueira", "Manguinhos", "Maracanã", "Marechal Hermes", "Maria da Graça", "Maré", "Moneró", "Méier", "Olaria", "Osvaldo Cruz", "Paciência", "Padre Miguel", "Paquetá", "Parada de Lucas", "Parque Anchieta", "Parque Colúmbia", "Pavuna", "Pechincha", "Pedra de Guaratiba", "Penha", "Penha Circular", "Piedade", "Pilares", "Pitangueiras", "Portuguesa", "Praia da Bandeira", "Praça Seca", "Praça da Bandeira", "Quintino Bocaiúva", "Ramos", "Realengo", "Recreio dos Bandeirantes", "Riachuelo", "Ribeira", "Ricardo de Albuquerque", "Rio Comprido", "Rocha", "Rocha Miranda", "Rocinha", "Sampaio", "Santa Cruz", "Santa Teresa", "Santo Cristo", "Santíssimo", "Saúde", "Senador Camará", "Senador Vasconcelos", "Sepetiba", "São Conrado", "São Francisco Xavier", "Tanque", "Taquara", "Tauá", "Tijuca", "Todos os Santos", "Tomás Coelho", "Turiaçú", "Urca", "Vargem Grande", "Vargem Pequena", "Vasco da Gama", "Vaz Lobo", "Vicente de Carvalho", "Vidigal", "Vigário Geral", "Vila Isabel", "Vila Kennedy", "Vila Kosmos", "Vila Militar", "Vila Valqueire", "Vila da Penha", "Vista Alegre", "Zumbi", "Água Santa"];

const key = (s: string): string =>
  s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/\(.*?\)/g, ' ').replace(/[^a-z0-9]+/g, ' ').trim();

const OFFICIAL = new Map<string, string>();
RIO_BAIRROS.forEach(n => {
  const k = key(n);
  // "Freguesia (Jacarepagua)" e "Freguesia (Ilha)": o nome sem parenteses vale para a primeira (Jacarepagua e a mais comum)
  if (!OFFICIAL.has(k) || /jacarepagu/i.test(n.normalize('NFD').replace(/[\u0300-\u036f]/g, ''))) OFFICIAL.set(k, n);
});

/** Apelidos comuns que nao batem com o nome oficial. */
const ALIASES: Record<string, string> = {
  barra: 'Barra da Tijuca', 'barra tijuca': 'Barra da Tijuca', recreio: 'Recreio dos Bandeirantes', 'recreio bandeirantes': 'Recreio dos Bandeirantes',
  jacarepagua: 'Jacarepaguá', 'jpa': 'Jacarepaguá', 'vila valqueire': 'Vila Valqueire', 'vargem': 'Vargem Grande', 'cidade de deus': 'Cidade de Deus',
};

const resolved = new Map<string, string | null>();

/** Nome oficial do bairro ou null quando o texto nao e um bairro do Rio. */
export const rioBairroOf = (raw?: string | null): string | null => {
  const text = String(raw || '').trim();
  if (!text) return null;
  const hit = resolved.get(text);
  if (hit !== undefined) return hit;
  const k = key(text);
  const found = OFFICIAL.get(k) || (ALIASES[k] && OFFICIAL.get(key(ALIASES[k]))) || null;
  resolved.set(text, found);
  return found;
};

/** Bairro de um lead: campo proprio ou, se vazio, o que veio nos campos extras. */
export const leadBairro = (l: { neighborhood?: string | null; customFieldValues?: Record<string, unknown> | null }): string | null =>
  rioBairroOf(l.neighborhood || (l.customFieldValues && (l.customFieldValues as Record<string, unknown>).neighborhood as string) || '');

const ADDRESS_NAMES = RIO_BAIRROS
  .map(n => ({ official: OFFICIAL.get(key(n)) || n, k: key(n) }))
  // nomes curtos ou genericos aparecem em qualquer endereco ("Centro Empresarial"): ficam de fora da leitura de endereco
  .filter(x => x.k.length >= 5 && x.k !== 'centro')
  .sort((a, b) => b.k.length - a.k.length);

/** Procura um bairro do Rio dentro de um endereco escrito livremente ("Rua X, 12 - Freguesia - Rio de Janeiro"). */
export const bairroInText = (text?: string | null): string | null => {
  const t = ` ${key(String(text || ''))} `;
  if (t.trim().length < 5) return null;
  return ADDRESS_NAMES.find(x => t.includes(` ${x.k} `))?.official || null;
};
