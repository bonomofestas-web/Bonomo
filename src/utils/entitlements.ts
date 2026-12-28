// O que o plano da conta libera: módulos (telas) e limites. Fonte única para o menu, o portal e a Central.
// Módulo ausente = liberado; limite ausente = sem limite.

export interface Entitlements {
  modules: Record<string, boolean>;
  limits: Record<string, number | null>;
  /** Código do plano (ex.: 'fundador'). */
  plan_code?: string | null;
  brand_name?: string | null;
  brand_logo_url?: string | null;
  /** Data em que a conta será apagada (pedido de exclusão em prazo de desistência). */
  deletion_scheduled_for?: string | null;
  /** 'eventos' = casa de festas; 'servicos' = venda de serviço, sem nada de festa. */
  segment?: Segment | null;
  billing?: BillingState | null;
}

export type Segment = 'eventos' | 'servicos';
export const SEGMENTS: Record<Segment, string> = { eventos: 'Casa de festas', servicos: 'Serviços (B2B)' };
export const isEventsSegment = (e: Entitlements) => e.segment !== 'servicos';

/** Cobrança da assinatura: vencida avisa; 7 dias depois bloqueia. Calculado no banco. */
export interface BillingState {
  state: 'ok' | 'warning' | 'blocked' | 'closed';
  reason?: 'overdue' | 'suspended' | 'canceled' | 'blocked' | 'closing';
  due_date?: string | null;
  block_on?: string | null;
  delete_on?: string | null;
}

export const ALL_ACCESS: Entitlements = { modules: {}, limits: {} };

export const MODULES: Array<{ id: string; label: string; hint: string; views: string[] }> = [
  { id: 'funil', label: 'Pipeline', hint: 'Funis, leads e dashboard', views: ['dashboard', 'crm', 'leads'] },
  { id: 'mensagens', label: 'Mensagens', hint: 'WhatsApp e mensagens rápidas', views: ['whatsapp', 'quick-messages'] },
  { id: 'contatos', label: 'Contatos', hint: 'Central de contatos', views: ['contacts'] },
  { id: 'agenda', label: 'Agendamento', hint: 'Agenda, visitas e datas', views: ['agenda', 'post-sale-appointments', 'appointments', 'team-calendar', 'venue-events', 'post-sale-visits-tastings'] },
  { id: 'tarefas', label: 'Tarefas', hint: 'Central de tarefas', views: ['tasks'] },
  { id: 'contratos', label: 'Contratos', hint: 'Triagem e contratos', views: ['contracts'] },
  { id: 'posvenda', label: 'Pós-venda', hint: 'Funis e clientes do pós-venda', views: ['post-sale-crm', 'post-sale-clients'] },
  { id: 'financeiro', label: 'Financeiro', hint: 'Aprovação, visão geral e calendário', views: ['finance', 'finance-approval', 'finance-calendar', 'finance-payables', 'finance-cashflow', 'finance-dre', 'finance-settings'] },
  { id: 'aniversariantes', label: 'Aniversariante e indicações', hint: 'App do aniversariante, benefícios e links', views: ['debutantes', 'benefits', 'templates'] },
  { id: 'agentes', label: 'Avatares de IA', hint: 'Atendimento por avatares', views: ['agentes-ia'] },
  { id: 'ligacoes', label: 'Ligações', hint: 'Ligar e gravar pelo F5', views: [] },
  { id: 'assistente', label: 'Fiore', hint: 'Chat, rotinas e avisos do Fiore', views: ['assistente'] },
  { id: 'fiore_construtor', label: 'Fiore Construtor', hint: 'Fiore configura funis e fichas com aprovação (desligado por padrão)', views: [] },
  { id: 'marca_propria', label: 'Marca própria', hint: 'Tela de login, cor, logo e endereço do cliente (desligado por padrão)', views: [] },
  { id: 'sites', label: 'Site e páginas', hint: 'Construtor de páginas e publicação (desligado por padrão)', views: ['sites'] },
  { id: 'marketplace', label: 'Marketplace', hint: 'Loja de avatares de IA (só Master)', views: ['marketplace'] },
  { id: 'marketing', label: 'Marketing', hint: 'Anúncios e campanhas (desligado por padrão)', views: ['marketing-ads'] },
  { id: 'qualificacao', label: 'Qualificação', hint: 'Pontuação de leads', views: ['mql'] },
  { id: 'origens', label: 'Origens', hint: 'Números e rastreamento', views: ['sources'] },
  { id: 'metas', label: 'Metas', hint: 'Metas da equipe', views: ['venue-goals', 'my-goals', 'sla-settings'] },
  { id: 'tv', label: 'Modo TV', hint: 'Painel em telão', views: ['tv-mode'] },
  { id: 'pesquisas', label: 'Pesquisas', hint: 'Pesquisa de satisfação', views: ['surveys'] },
  { id: 'gerencial', label: 'Dashboard gerencial', hint: 'Visão da gerência', views: ['master-dashboard'] },
];

export const LIMITS: Array<{ id: string; label: string; unit: string }> = [
  { id: 'users', label: 'Usuários', unit: 'pessoas ativas' },
  { id: 'venues', label: 'Negócios', unit: 'negócios na conta' },
  { id: 'funnels', label: 'Funis', unit: 'funis criados' },
  { id: 'whatsapp', label: 'Números de WhatsApp', unit: 'instâncias' },
  { id: 'leads', label: 'Leads', unit: 'leads na conta' },
  { id: 'contacts', label: 'Contatos', unit: 'contatos na conta' },
  { id: 'conversations', label: 'Conversas do mês', unit: 'contatos atendidos por mês' },
  { id: 'workspaces', label: 'Espaços de trabalho', unit: 'espaços próprios' },
  { id: 'pages_per_venue', label: 'Páginas por negócio', unit: 'páginas em cada negócio' },
  { id: 'call_numbers', label: 'Números para ligação', unit: 'números que ligam' },
  { id: 'agents', label: 'Avatares de IA', unit: 'avatares ativos' },
  { id: 'custom_avatars', label: 'Avatares personalizados', unit: 'avatares sob medida' },
  { id: 'agent_conversations', label: 'Conversas do avatar', unit: 'contatos atendidos por mês' },
  { id: 'agent_messages', label: 'Mensagens do avatar', unit: 'envios por mês' },
  { id: 'avatar_implementations', label: 'Implementações de avatar do catálogo', unit: 'avatares do catálogo' },
  { id: 'avatar_funnels', label: 'Funis por avatar', unit: 'funis por avatar' },
];

/** Módulos que nascem desligados: só ficam ativos quando a Gestão liga de propósito. */
export const DEFAULT_OFF_MODULES = ['marketing', 'fiore_construtor', 'marca_propria', 'sites'];
export const moduleDefault = (moduleId: string) => !DEFAULT_OFF_MODULES.includes(moduleId);
export const moduleOn = (modules: Record<string, boolean> | undefined | null, moduleId: string) => modules?.[moduleId] ?? moduleDefault(moduleId);
export const isModuleEnabled = (e: Entitlements, moduleId: string) => moduleOn(e.modules, moduleId);

/** Telas que só fazem sentido para casa de festas. */
const EVENTS_ONLY_VIEWS = ['venue-events', 'debutantes', 'benefits', 'templates', 'diretoria'];

export const isViewEnabled = (e: Entitlements, view: string) => {
  if (!isEventsSegment(e) && EVENTS_ONLY_VIEWS.includes(view)) return false;
  // Conta sem o módulo Financeiro (clientes) mantém só o calendário de lançamentos dos contratos, dentro do Pós-venda
  if (view === 'finance-calendar' || view === 'finance-settings') return isModuleEnabled(e, 'financeiro') || isModuleEnabled(e, 'posvenda');
  const m = MODULES.find(x => x.views.includes(view));
  return !m || isModuleEnabled(e, m.id);
};
