// Páginas públicas do site da F5. O App usa esta lista para abrir cada endereço e a Gestão (seção Site) para listá-las:
// página nova entra aqui e aparece nos dois lugares. Os links da bio saem sozinhos de BIO_PEOPLE.
import React from 'react';
import { BIO_PEOPLE } from '../components/bio/people';

export const SITE_ORIGIN = 'https://sistemaf5.com.br';
export const BIO_ORIGIN = 'https://bio.sistemaf5.com.br';

const LandingPage = React.lazy(() => import('../components/landing/LandingPage'));
const PlansPage = React.lazy(() => import('../components/landing/PlansPage'));
const PainPage = React.lazy(() => import('../components/landing/PainPage'));
const RedPage = React.lazy(() => import('../components/landing/RedPage'));

export interface SitePageInfo {
  path: string;
  title: string;
  description: string;
  /** Sem componente: a rota é resolvida em outro ponto (página principal) */
  component?: React.ComponentType;
  /** Endereço usado na prévia quando difere do endereço público */
  preview?: string;
  /** Endereço público quando não é o do site (subdomínio próprio) */
  url?: string;
}

export const SITE_PAGES: SitePageInfo[] = [
  { path: '/', title: 'Página principal', description: 'Apresentação do F5 System e da Luana.', preview: '/conheca' },
  { path: '/atendimento', title: 'Atendimento', description: 'A dor do empresário: quem responde fora do horário.', component: PainPage },
  { path: '/planos', title: 'Planos', description: 'Preços e comparativo completo.', component: PlansPage },
  { path: '/red', title: 'F5 RED', description: 'Candidatura por seleção.', component: RedPage },
  { path: '/conheca', title: 'Conheça', description: 'Outro endereço da página principal.', component: LandingPage },
];

export const BIO_PAGES: SitePageInfo[] = Object.entries(BIO_PEOPLE).map(([slug, person]) => (
  { path: `/bio/${slug}`, url: `${BIO_ORIGIN}/${slug}`, title: `Bio do ${person.label || person.firstName}`, description: `Link da bio de ${person.name}.` }
));
