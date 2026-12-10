// Modelos de slide: pontos de partida que a pessoa ajusta no editor
import type { TvBlock, TvBlockType, TvSlide } from '../../../types/tv';

const uid = () => `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
const b = (type: TvBlockType, x: number, y: number, w: number, h: number, config: TvBlock['config'] = {}): TvBlock =>
  ({ id: `${type}-${uid()}`, type, x, y, w, h, config });

export const SLIDE_TEMPLATES: Record<string, { label: string; blocks: () => TvBlock[] }> = {
  goals: {
    label: 'Metas',
    blocks: () => [
      b('goal', 0, 0, 6, 4, { metric: 'closings', title: 'Meta de fechamentos' }),
      b('goal', 6, 0, 6, 4, { metric: 'revenue', title: 'Meta de faturamento' }),
      b('numbers', 0, 4, 5, 4, { period: 'month' }),
      b('evolution', 5, 4, 7, 4),
    ],
  },
  intake: {
    label: 'Entrada comercial',
    blocks: () => [
      b('intake', 0, 0, 5, 8, { period: 'month' }),
      b('numbers', 5, 0, 7, 3, { period: 'today', title: 'Hoje' }),
      b('evolution', 5, 3, 7, 5),
    ],
  },
  journey: {
    label: 'Funil de qualificação',
    blocks: () => [
      b('journey', 0, 0, 8, 8, { period: 'month' }),
      b('journey', 8, 0, 4, 8, { period: 'week', title: 'Nesta semana' }),
    ],
  },
  tastings: {
    label: 'Agenda de degustação',
    blocks: () => [
      b('tastingDates', 0, 0, 8, 8),
      b('agenda', 8, 0, 4, 5),
      b('numbers', 8, 5, 4, 3, { period: 'week', title: 'Marcados na semana' }),
    ],
  },
  team: {
    label: 'Desempenho do time',
    blocks: () => [
      b('team', 0, 0, 8, 8),
      b('ranking', 8, 0, 4, 4, { role: 'closer', title: 'Quem mais vendeu' }),
      b('ranking', 8, 4, 4, 4, { role: 'sdr', title: 'Quem mais agendou' }),
    ],
  },
  podiums: {
    label: 'Pódios (SDR e Closer)',
    blocks: () => [
      b('ranking', 0, 0, 6, 8, { role: 'sdr', title: 'Pódio de agendamentos (SDR)' }),
      b('ranking', 6, 0, 6, 8, { role: 'closer', title: 'Pódio de vendas (Closer)' }),
    ],
  },
  opportunities: {
    label: 'Oportunidades em aberto',
    blocks: () => [
      b('opportunities', 0, 0, 8, 8),
      b('waiting', 8, 0, 4, 3),
      b('agenda', 8, 3, 4, 5),
    ],
  },
  blank: { label: 'Em branco', blocks: () => [b('clock', 4, 3, 4, 2)] },
};

export const newSlide = (template: string): TvSlide => {
  const t = SLIDE_TEMPLATES[template] || SLIDE_TEMPLATES.blank;
  return { id: uid(), name: t.label, seconds: 20, blocks: t.blocks() };
};

/** Lista de conteudos para colocar em um quadro. */
export const BLOCK_OPTIONS: Array<{ key: string; label: string; hint: string; type: TvBlockType; config: TvBlock['config'] }> = [
  { key: 'goal-closings', label: 'Meta de fechamentos', hint: 'Quantas festas fechadas da meta', type: 'goal', config: { metric: 'closings', title: 'Meta de fechamentos' } },
  { key: 'goal-revenue', label: 'Meta de faturamento', hint: 'Quanto já faturou da meta', type: 'goal', config: { metric: 'revenue', title: 'Meta de faturamento' } },
  { key: 'intake', label: 'Entrada comercial', hint: 'Leads que entraram e de onde vieram', type: 'intake', config: { period: 'month' } },
  { key: 'journey', label: 'Funil de qualificação', hint: 'Entraram, qualificados, agendaram e fecharam', type: 'journey', config: { period: 'month' } },
  { key: 'tastingDates', label: 'Próximas degustações', hint: 'As 3 próximas datas e a lotação', type: 'tastingDates', config: {} },
  { key: 'agenda', label: 'Agenda de hoje', hint: 'Visitas e degustações do dia', type: 'agenda', config: {} },
  { key: 'numbers', label: 'Números', hint: 'Leads, visitas, degustações e vendas', type: 'numbers', config: { period: 'month' } },
  { key: 'evolution', label: 'Evolução diária', hint: 'Leads e vendas dia a dia no período', type: 'evolution', config: {} },
  { key: 'team', label: 'Desempenho do time', hint: 'Cada pessoa no período', type: 'team', config: {} },
  { key: 'rank-closer', label: 'Pódio de vendas (Closer)', hint: 'Por valor vendido', type: 'ranking', config: { role: 'closer', title: 'Pódio de vendas (Closer)' } },
  { key: 'rank-sdr', label: 'Pódio de agendamentos (SDR)', hint: 'Pela nota de agendamento e comparecimento', type: 'ranking', config: { role: 'sdr', title: 'Pódio de agendamentos (SDR)' } },
  { key: 'opportunities', label: 'Oportunidades em aberto', hint: 'Em aberto, quentes e por etapa', type: 'opportunities', config: {} },
  { key: 'funnel', label: 'Etapas de um funil', hint: 'Leads em cada etapa do funil escolhido', type: 'funnel', config: {} },
  { key: 'waiting', label: 'Aguardando resposta', hint: 'Quem está sem retorno', type: 'waiting', config: {} },
  { key: 'clock', label: 'Relógio', hint: 'Hora e data', type: 'clock', config: {} },
  { key: 'text', label: 'Mural', hint: 'Um recado para o time', type: 'text', config: {} },
  { key: 'image', label: 'Imagem', hint: 'Uma foto ou arte enviada', type: 'image', config: {} },
];
