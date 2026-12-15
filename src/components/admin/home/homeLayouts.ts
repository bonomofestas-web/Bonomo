// Catálogo de blocos do Início e o layout padrão de cada setor (preset do menu).
// O preset escolhe QUAIS blocos e em que ORDEM; o acesso de cada bloco é checado à parte (nunca libera dado novo).
import type { MenuSectionId } from '../../../services/menuPresetService';

export type HomeKind = 'geral' | 'gerencia' | 'comercial' | 'pos_venda' | 'financeiro' | 'marketing';

/** Bloco principal (ao lado da Agenda do dia) */
export type HomeMainBlock = 'tasks' | 'parties' | 'finance' | 'projects';

/** Blocos de apoio (grade abaixo da faixa principal) */
export type HomeWidgetId =
  | 'network' | 'parties' | 'team' | 'commercial' | 'post_sale' | 'finance' | 'projects' | 'inboxes' | 'tastings_week' | 'contracts_pending';

export const HOME_WIDGET_LABELS: Record<HomeWidgetId, string> = {
  network: 'Resumo da rede',
  parties: 'Festas',
  team: 'Equipe agora',
  commercial: 'Comercial hoje',
  post_sale: 'Pós-venda hoje',
  finance: 'Financeiro',
  projects: 'Projetos',
  inboxes: 'Caixas de entrada',
  tastings_week: 'Degustações da semana',
  contracts_pending: 'Contratos para finalizar',
};

export const HOME_KIND_LABELS: Record<HomeKind, string> = {
  geral: 'Geral', gerencia: 'Diretoria e Gerência', comercial: 'Comercial', pos_venda: 'Pós-venda', financeiro: 'Financeiro', marketing: 'Marketing',
};

export interface HomeLayout { main: HomeMainBlock; widgets: HomeWidgetId[] }

export const DEFAULT_HOME_LAYOUTS: Record<HomeKind, HomeLayout> = {
  // Geral: resumo por área (cartões compactos no topo) + afazeres e agenda + caixas/projetos. Detalhe fica no Início de cada setor.
  geral: { main: 'tasks', widgets: ['inboxes', 'projects'] },
  // Diretoria: festas e agenda em cima; equipe e financeiro lado a lado; rede inteira embaixo
  gerencia: { main: 'parties', widgets: ['team', 'finance', 'network'] },
  comercial: { main: 'tasks', widgets: ['tastings_week', 'contracts_pending', 'commercial', 'inboxes', 'team'] },
  pos_venda: { main: 'tasks', widgets: ['post_sale', 'parties', 'inboxes'] },
  financeiro: { main: 'finance', widgets: ['parties'] },
  marketing: { main: 'projects', widgets: [] },
};

/** Tipo do Início a partir do preset ativo (prontos pelo id; pessoais pelas seções escolhidas). */
export const homeKindOf = (presetId: string, sections: MenuSectionId[]): HomeKind => {
  if (['geral', 'gerencia', 'comercial', 'pos_venda', 'financeiro', 'marketing'].includes(presetId)) return presetId as HomeKind;
  const sectors = sections.filter(s => ['comercial', 'pos_venda', 'financeiro', 'marketing', 'gerencia'].includes(s));
  if (sectors.length === 1) return sectors[0] as HomeKind;
  if (sectors.includes('gerencia') || sectors.includes('diretoria' as MenuSectionId)) return 'gerencia';
  return 'geral';
};
