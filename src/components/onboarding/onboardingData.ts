// Dados do onboarding do primeiro acesso: perguntas, modelos de funil e limites do plano inicial.
export type ObSegment = 'eventos' | 'servicos';
export type ObFunnelStyle = 'simples' | 'consultivo' | 'agendamento';

export interface OnboardingResult {
  name: string;
  photoUrl: string;
  company: string;
  segment: ObSegment;
  serviceType: string;
  teamSize: string;
  goals: string[];
  funnelStyle: ObFunnelStyle;
}

export interface ObStage { id: string; name: string; color: string }

export const SEGMENT_OPTIONS: Array<{ id: ObSegment; title: string; text: string }> = [
  { id: 'eventos', title: 'Festas e eventos', text: 'Casa de festas, buffet, espaço de eventos. Visitas, degustações e datas de festa.' },
  { id: 'servicos', title: 'Negócios e serviços', text: 'Empresas que vendem serviço ou produto para outras empresas e clientes. Reuniões e propostas.' },
];

export const SERVICE_TYPES: Record<ObSegment, string[]> = {
  eventos: ['Casa de festas infantis', 'Buffet', 'Casamentos', 'Eventos corporativos', 'Espaço de eventos', 'Outro'],
  servicos: ['Esquadrias e vidros', 'Consultoria', 'Agência e marketing', 'Saúde e clínicas', 'Educação', 'Tecnologia', 'Outro'],
};

export const TEAM_SIZES = ['Só eu', '2 a 5 pessoas', '6 a 15 pessoas', 'Mais de 15 pessoas'];

export const GOALS: Array<{ id: string; label: string }> = [
  { id: 'organizar', label: 'Organizar meus leads em um só lugar' },
  { id: 'whatsapp', label: 'Atender clientes pelo WhatsApp' },
  { id: 'agenda', label: 'Controlar agendamentos' },
  { id: 'vendas', label: 'Acompanhar minhas vendas' },
  { id: 'equipe', label: 'Dar acesso à minha equipe' },
];

const C = { novo: '#EF4444', contato: '#3B82F6', agendado: '#EAB308', compareceu: '#8B5CF6', proposta: '#F97316', ganho: '#10B981', perdido: '#64748B' };

export const funnelStages = (style: ObFunnelStyle, segment: ObSegment): ObStage[] => {
  const meet = segment === 'eventos' ? 'Visita' : 'Reunião';
  const base: Record<ObFunnelStyle, ObStage[]> = {
    simples: [
      { id: 'novo', name: 'Novo lead', color: C.novo }, { id: 'contato', name: 'Em contato', color: C.contato },
      { id: 'proposta', name: 'Proposta', color: C.proposta }, { id: 'ganho', name: 'Ganho', color: C.ganho }, { id: 'perdido', name: 'Perdido', color: C.perdido },
    ],
    consultivo: [
      { id: 'novo', name: 'Novo lead', color: C.novo }, { id: 'contato', name: 'Qualificação', color: C.contato },
      { id: 'agendado', name: `${meet} agendada`, color: C.agendado }, { id: 'proposta', name: 'Proposta', color: C.proposta },
      { id: 'negociacao', name: 'Negociação', color: C.compareceu }, { id: 'ganho', name: 'Ganho', color: C.ganho }, { id: 'perdido', name: 'Perdido', color: C.perdido },
    ],
    agendamento: [
      { id: 'novo', name: 'Novo lead', color: C.novo }, { id: 'contato', name: 'Em contato', color: C.contato },
      { id: 'agendado', name: 'Agendado', color: C.agendado }, { id: 'compareceu', name: 'Compareceu', color: C.compareceu },
      { id: 'proposta', name: 'Proposta', color: C.proposta }, { id: 'ganho', name: 'Ganho', color: C.ganho }, { id: 'perdido', name: 'Perdido', color: C.perdido },
    ],
  };
  return base[style];
};

export const FUNNEL_STYLES: Array<{ id: ObFunnelStyle; title: string; text: string }> = [
  { id: 'simples', title: 'Simples e direto', text: 'Poucas etapas. Para quem fecha rápido e quer começar sem complicação.' },
  { id: 'consultivo', title: 'Consultivo', text: 'Qualificação, reunião e negociação. Para vendas com decisão mais longa.' },
  { id: 'agendamento', title: 'Focado em agendamento', text: 'Do contato ao comparecimento. Para quem vende depois de receber o cliente.' },
];

/** Plano inicial da demonstração: o que libera e o que pede upgrade. */
export const DEMO_PLAN = {
  name: 'Essencial',
  limits: { users: 1, venues: 1, funnels: 1, whatsapp: 1 },
  locked: ['equipe', 'agentes', 'financeiro', 'projetos'] as string[],
};
