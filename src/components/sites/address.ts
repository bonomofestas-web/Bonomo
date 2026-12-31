// Endereço dos sites dos clientes: nome.sistemaf5.com.br
export const SITE_DOMAIN = 'sistemaf5.com.br';

/** Nome do cliente quando a visita chega por nome.sistemaf5.com.br. */
export const siteSlugFromHost = (host: string): string => {
  const name = host.toLowerCase().match(/^([a-z0-9-]+)\.sistemaf5\.com\.br$/)?.[1] || '';
  return name === 'app' || name === 'www' || name === 'bio' ? '' : name;
};
export const siteAddress = (slug: string, path = '') => `${slug}.${SITE_DOMAIN}${path ? `/${path}` : ''}`;
/** Link que abre a página publicada enquanto o endereço definitivo não está no ar. */
export const previewUrl = (slug: string, path = '') => `${window.location.origin}/s/${slug}${path ? `/${path}` : ''}`;
