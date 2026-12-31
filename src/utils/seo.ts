/**
 * Dados de busca das páginas públicas da F5. Entram em tempo de execução porque o mesmo index.html
 * serve o sistema e os sites dos clientes, que não podem herdar o endereço nem a empresa da F5.
 */
const SITE = 'https://sistemaf5.com.br';

const set = (selector: string, create: () => HTMLElement, attr: string, value: string) => {
  let node = document.head.querySelector(selector);
  if (!node) { node = create(); document.head.appendChild(node); }
  node.setAttribute(attr, value);
};

const meta = (key: 'name' | 'property', name: string, content: string) =>
  set(`meta[${key}="${name}"]`, () => { const m = document.createElement('meta'); m.setAttribute(key, name); return m; }, 'content', content);

export function applySeo({ title, description, path, data }: { title: string; description: string; path: string; data?: object }) {
  const url = `${SITE}${path}`;
  document.title = title;
  meta('name', 'description', description);
  meta('property', 'og:title', title);
  meta('property', 'og:description', description);
  meta('property', 'og:url', url);
  set('link[rel="canonical"]', () => { const l = document.createElement('link'); l.rel = 'canonical'; return l; }, 'href', url);
  document.getElementById('f5-ld')?.remove();
  if (!data) return;
  const script = document.createElement('script');
  script.type = 'application/ld+json';
  script.id = 'f5-ld';
  script.textContent = JSON.stringify(data);
  document.head.appendChild(script);
}

export const HOME_TITLE = 'F5 System | CRM com Avatar de IA para WhatsApp';
export const HOME_DESCRIPTION = 'F5 System (Sistema F5): CRM com Avatar de IA que atende, qualifica e agenda pelo WhatsApp 24 horas. Funis, equipe e indicadores em um só lugar.';

/** Quem é a empresa e o que ela vende: ajuda o Google a ligar o nome "F5 System" a este site. */
export const HOME_DATA = {
  '@context': 'https://schema.org',
  '@graph': [
    { '@type': 'WebSite', '@id': `${SITE}/#site`, url: `${SITE}/`, name: 'F5 System', alternateName: ['Sistema F5', 'F5 Sistema'], inLanguage: 'pt-BR', publisher: { '@id': `${SITE}/#empresa` } },
    { '@type': 'Organization', '@id': `${SITE}/#empresa`, name: 'F5 System', alternateName: 'Sistema F5', url: `${SITE}/`, logo: `${SITE}/icon-512.png`, email: 'contato@sistemaf5.com.br', telephone: '+55-21-99700-6264', founder: { '@type': 'Person', name: 'Yuri Bonomo' } },
    { '@type': 'SoftwareApplication', name: 'F5 System', url: `${SITE}/`, applicationCategory: 'BusinessApplication', operatingSystem: 'Web', inLanguage: 'pt-BR', description: HOME_DESCRIPTION, publisher: { '@id': `${SITE}/#empresa` }, offers: { '@type': 'AggregateOffer', priceCurrency: 'BRL', lowPrice: '197', highPrice: '5900', offerCount: 3 } },
  ],
};
