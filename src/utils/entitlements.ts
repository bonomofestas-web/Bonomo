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
}

export const ALL_ACCESS: Entitlements = { modules: {}, limits: {} };

export const MODULES: Array<{ id: string; label: string; hint: string; views: string[] }> = [
  { id: 'funil', label: 'Funil comercial', hint: 'Funis, leads e dashboard', views: ['dashboard', 'crm', 'leads'] },
  { id: 'mensagens', label: 'Mensagens', hint: 'WhatsApp e mensagens rápidas', views: ['whatsapp', 'quick-messages'] },
  { id: 'contatos', label: 'Contatos', hint: 'Central de contatos', views: ['contacts'] },
  { id: 'agenda', label: 'Agenda', hint: 'Agenda e compromissos', views: ['agenda', 'post-sale-appointments', 'appointments', 'team-calendar'] },
  { id: 'tarefas', label: 'Tarefas', hint: 'Central de tarefas', views: ['tasks'] },
  { id: 'contratos', label: 'Contratos', hint: 'Triagem e contratos', views: ['contracts'] },
  { id: 'posvenda', label: 'Pós-venda', hint: 'Funis e clientes do pós-venda', views: ['post-sale-crm', 'post-sale-clients'] },
  { id: 'financeiro', label: 'Financeiro', hint: 'Aprovação, visão geral e calendário', views: ['finance', 'finance-approval', 'finance-calendar', 'finance-payables', 'finance-cashflow', 'finance-dre', 'finance-settings'] },
  { id: 'projetos', label: 'Projetos e marketing', hint: 'Gerenciador de projetos', views: ['opentask'] },
  { id: 'eventos', label: 'Ferramentas de eventos', hint: 'Aniversariantes, degustações e datas', views: ['debutantes', 'benefits', 'templates', 'venue-events', 'post-sale-visits-tastings'] },
  { id: 'agentes', label: 'Agentes de IA', hint: 'Atendimento por agentes', views: ['agentes-ia'] },
  { id: 'assistente', label: 'Assistente', hint: 'Assistente Fiore', views: ['assistente'] },
  { id: 'qualificacao', label: 'Qualificação', hint: 'Pontuação de leads', views: ['mql'] },
  { id: 'origens', label: 'Origens', hint: 'Números e rastreamento', views: ['sources'] },
  { id: 'metas', label: 'Metas', hint: 'Metas da equipe', views: ['venue-goals', 'my-goals', 'sla-settings'] },
  { id: 'tv', label: 'Modo TV', hint: 'Painel em telão', views: ['tv-mode'] },
  { id: 'pesquisas', label: 'Pesquisas', hint: 'Pesquisa de satisfação', views: ['surveys'] },
  { id: 'gerencial', label: 'Dashboard gerencial', hint: 'Visão da gerência', views: ['master-dashboard'] },
];

export const LIMITS: Array<{ id: string; label: string; unit: string }> = [
  { id: 'users', label: 'Usuários', unit: 'pessoas ativas' },
  { id: 'venues', label: 'Unidades', unit: 'lojas ou casas' },
  { id: 'funnels', label: 'Funis', unit: 'funis criados' },
  { id: 'whatsapp', label: 'Números de WhatsApp', unit: 'instâncias' },
  { id: 'agents', label: 'Agentes de IA', unit: 'agentes ativos' },
  { id: 'agent_conversations', label: 'Conversas do agente', unit: 'contatos atendidos por mês' },
  { id: 'agent_messages', label: 'Mensagens do agente', unit: 'envios por mês' },
];

export const isModuleEnabled = (e: Entitlements, moduleId: string) => e.modules?.[moduleId] !== false;

export const isViewEnabled = (e: Entitlements, view: string) => {
  const m = MODULES.find(x => x.views.includes(view));
  return !m || isModuleEnabled(e, m.id);
};
