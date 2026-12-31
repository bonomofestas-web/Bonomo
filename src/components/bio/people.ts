// Uma entrada por sócio: o endereço é /bio/<chave> (ou bio.sistemaf5.com.br/<chave>).
// Link com valor vazio não aparece na página.
export interface BioPerson {
  name: string;
  firstName: string;
  role: string;
  /** Foto recortada (fundo transparente) em public/bio */
  photo: string;
  /** Frase da própria pessoa; vazia, o bloco não aparece */
  quote: string;
  instagram: string;
  /** Só números, com 55 e DDD */
  whatsapp: string;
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
