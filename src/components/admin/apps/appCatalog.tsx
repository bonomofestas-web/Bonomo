// Catálogo de aplicativos da conta (seção Diretoria > Aplicativos). Um lugar só para ativar e configurar
// os apps de cada unidade. Novos apps entram aqui; os "Em breve" aparecem desabilitados.
import React from 'react';
import { Cake, KanbanSquare } from 'lucide-react';
import { FacebookLogo, GoogleAdsLogo, GoogleDriveLogo, InstagramLogo, MetaLogo } from './BrandLogos';

export type AppId = 'projetos' | 'aniversariante' | 'meta_ads' | 'google_ads' | 'instagram' | 'facebook';
export type AppCategory = 'Produtividade' | 'Experiência do cliente' | 'Anúncios' | 'Canais de entrada';

export interface AppDefinition {
  id: AppId;
  name: string;
  description: string;
  category: AppCategory;
  icon: React.ReactNode;
  /** Cor de destaque do ícone (o fundo usa a mesma cor bem suave). */
  color: string;
  status: 'available' | 'soon';
  /** App de terceiros: usa o logo oficial colorido, sobre fundo branco. */
  brand?: boolean;
  /** Serviços externos que o app conecta (mostrados com o logo oficial no card). */
  connects?: Array<{ name: string; logo: React.ReactNode }>;
  /** O que o app vai fazer (texto mostrado na tela de configuração dos apps em breve). */
  details?: string;
}

export const APP_CATEGORIES: AppCategory[] = ['Produtividade', 'Experiência do cliente', 'Anúncios', 'Canais de entrada'];

export const APP_CATALOG: AppDefinition[] = [
  {
    id: 'projetos',
    name: 'Projetos',
    description: 'Planejamento e tarefas do Marketing, com espaços por unidade e arquivos no Google Drive.',
    category: 'Produtividade',
    icon: <KanbanSquare size={20} />,
    color: '#6366F1',
    status: 'available',
    connects: [{ name: 'Google Drive', logo: <GoogleDriveLogo size={14} /> }],
  },
  {
    id: 'aniversariante',
    name: 'App da Aniversariante',
    description: 'App da debutante com convidados, jornada e benefícios. Configure o vídeo de indicação de cada unidade.',
    category: 'Experiência do cliente',
    icon: <Cake size={20} />,
    color: '#EC4899',
    status: 'available',
  },
  {
    id: 'meta_ads',
    name: 'Meta Ads',
    description: 'Campanhas do Facebook e do Instagram com custo por lead e retorno por unidade.',
    category: 'Anúncios',
    icon: <MetaLogo size={28} />,
    brand: true,
    color: '#2563EB',
    status: 'soon',
    details: 'Conecte a conta de anúncios da Meta para acompanhar investimento, custo por lead e origem das oportunidades em cada unidade.',
  },
  {
    id: 'google_ads',
    name: 'Google Ads',
    description: 'Campanhas de pesquisa e Performance Max ligadas aos leads que chegam no funil.',
    category: 'Anúncios',
    icon: <GoogleAdsLogo size={26} />,
    brand: true,
    color: '#F59E0B',
    status: 'soon',
    details: 'Conecte a conta do Google Ads para cruzar cliques e conversões com os leads e contratos de cada unidade.',
  },
  {
    id: 'instagram',
    name: 'Instagram',
    description: 'Mensagens diretas do Instagram entrando como oportunidade de lead.',
    category: 'Canais de entrada',
    icon: <InstagramLogo size={26} />,
    brand: true,
    color: '#D946EF',
    status: 'soon',
    details: 'Cada DM recebida no perfil da unidade vira uma oportunidade no funil comercial, com a conversa registrada no lead.',
  },
  {
    id: 'facebook',
    name: 'Facebook',
    description: 'Mensagens do Messenger da página entrando como oportunidade de lead.',
    category: 'Canais de entrada',
    icon: <FacebookLogo size={26} />,
    brand: true,
    color: '#0EA5E9',
    status: 'soon',
    details: 'Cada mensagem recebida na página da unidade vira uma oportunidade no funil comercial, com a conversa registrada no lead.',
  },
];

/** Fundo suave a partir da cor do app (hex #RRGGBB). */
export const softBg = (hex: string, alpha = 0.12) => {
  const n = parseInt(hex.slice(1), 16);
  return `rgba(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}, ${alpha})`;
};
