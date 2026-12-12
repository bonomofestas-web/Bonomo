// Modo TV: formatos usados pelo editor, pela tela e pelo servidor (api/_handlers/tv.ts). Sem imports.
export type TvBlockType =
  | 'goal' | 'ranking' | 'team' | 'numbers' | 'evolution' | 'funnel' | 'opportunities' | 'agenda' | 'waiting' | 'text' | 'image' | 'clock' | 'intake' | 'journey' | 'tastingDates';

/** 'month' num bloco quer dizer "o periodo escolhido para a tela" (mes ou semana). */
export type TvPeriod = 'today' | 'week' | 'month' | 'quarter';
/** Audio importado toca no maximo este tempo. */
export const TV_MAX_MEDIA_SECONDS = 30;

export type TvChart = 'podium' | 'list' | 'bars' | 'columns' | 'donut' | 'funnel' | 'lines' | 'numbers';

export interface TvBlock {
  id: string;
  type: TvBlockType;
  x: number; // coluna inicial (0..11)
  y: number; // linha inicial (0..7)
  w: number;
  h: number;
  config: {
    title?: string;
    metric?: 'revenue' | 'closings';
    role?: 'closer' | 'sdr';
    period?: TvPeriod;
    capacity?: number; // vagas por data de degustacao, quando a pessoa quer fixar
    funnelId?: string;
    text?: string;
    imageUrl?: string;
    chart?: TvChart; // vazio = o padrao do tipo
    venueIds?: string[]; // unidades deste bloco (subconjunto das da tela); vazio = todas as da tela
  };
}

export interface TvSlide {
  id: string;
  name: string;
  seconds: number;
  blocks: TvBlock[];
}

export const TV_COLS = 12;
export const TV_ROWS = 8;

export type TvEventType = 'sale' | 'tasting' | 'visit' | 'new_lead';
export type TvAlertKey = TvEventType | 'waiting' | 'fill';
/** Marcos de lotacao de uma data de degustacao. */
export const TV_FILL_STEPS = [50, 75, 100];

/** Data de degustacao com horarios definidos e quanto ja encheu (dia livre nao entra). */
export interface TvFill { venueId: string; venue: string; date: string; families: number; capacity: number; pct: number }
export const fillId = (f: Pick<TvFill, 'venueId' | 'date'>) => `${f.venueId}|${f.date}`;
export type TvSoundId = 'applause' | 'fanfare' | 'cash' | 'doorbell' | 'bell' | 'chime' | 'alert' | 'custom' | 'none';

export interface TvAlertRule {
  enabled: boolean;
  seconds: number;
  sound: TvSoundId;
  soundUrl?: string; // quando sound = 'custom'
  soundName?: string;
}

export interface TvRules {
  alerts: Record<TvAlertKey, TvAlertRule>;
  waitingMinutes: number;
  waitingStart: string; // HH:mm
  waitingEnd: string;
  showValues: boolean;
  showClientNames: boolean;
  periodMode: 'month' | 'week';
  periodRef: string;     // '' = atual (vira sozinho); mes 'AAAA-MM' ou segunda-feira 'AAAA-MM-DD'
  fillSteps: number[];
  fillAll: boolean;      // todas as proximas datas; falso = so as escolhidas
  fillDates: string[];   // fillId das datas no radar
  excludedFunnelIds: string[]; // funis cuja base nao conta nos numeros de leads (vazio = todos contam)
}

export const DEFAULT_RULES: TvRules = {
  alerts: {
    sale: { enabled: true, seconds: 20, sound: 'applause' },
    tasting: { enabled: true, seconds: 12, sound: 'fanfare' },
    visit: { enabled: true, seconds: 12, sound: 'chime' },
    new_lead: { enabled: true, seconds: 8, sound: 'doorbell' },
    waiting: { enabled: true, seconds: 15, sound: 'alert' },
    fill: { enabled: true, seconds: 12, sound: 'fanfare' },
  },
  waitingMinutes: 15,
  waitingStart: '09:00',
  waitingEnd: '20:00',
  showValues: true,
  showClientNames: true,
  periodMode: 'month',
  periodRef: '',
  fillSteps: [50, 100],
  fillAll: true,
  fillDates: [],
  excludedFunnelIds: [],
};

export const mergeRules = (raw: any): TvRules => ({
  ...DEFAULT_RULES,
  ...(raw || {}),
  alerts: Object.fromEntries(
    (Object.keys(DEFAULT_RULES.alerts) as TvAlertKey[]).map(k => [k, { ...DEFAULT_RULES.alerts[k], ...(raw?.alerts?.[k] || {}) }]),
  ) as TvRules['alerts'],
});

export interface TvPerson { name: string; avatar?: string }
export interface TvCounts { leads: number; visits: number; tastings: number; sales: number }

/** Chave de um conjunto de unidades (ordem nao importa). */
export const tvScopeKey = (ids: string[]): string => [...ids].sort().join(',');

/** Tudo o que a TV mostra, ja calculado e com a privacidade aplicada no servidor. */
export interface TvData {
  /** Numeros recalculados so para as unidades de blocos que escolheram um subconjunto (chave = tvScopeKey). */
  scoped?: Record<string, TvData>;
  periodLabel: string;
  goal: { closings: { actual: number; target: number }; revenue: { pct: number; actual?: number; target?: number } | null };
  numbers: Record<'today' | 'week' | 'month', TvCounts>;
  intake: Record<TvPeriod, { total: number; sources: Array<{ name: string; count: number }> }>;
  journey: Record<TvPeriod, { captured: number; qualified: number; mqlInUse: boolean; scheduled: number; won: number }>;
  tastingDates: Array<{ venueId: string; venue: string; dates: Array<{ date: string; families: number; pax: number; capacity: number | null; paxCapacity: number | null }> }>;
  ranking: {
    closer: Array<TvPerson & { count: number; total?: number; partner?: string; partnerCount?: number }>;
    sdr: Array<TvPerson & { count: number; done: number; schedRate: number | null; attendRate: number | null }>;
  };
  team: Array<TvPerson & TvCounts>;
  evolution: Array<{ day: string; leads: number; sales: number }>;
  funnels: Array<{ id: string; stages: Array<{ name: string; count: number }> }>;
  opportunities: { open: number; hot: number; waiting: number; newWeek: number; stages: Array<{ name: string; count: number }> };
  agenda: Array<{ id: string; time: string; name: string; kind: string }>;
}

export interface TvWaiting { id: string; name: string; since: string; owner?: string }

export interface TvEvent {
  id: string;
  type: TvEventType;
  actor?: TvPerson;
  partner?: TvPerson; // SDR na venda
  clientName?: string;
  eventTitle?: string;
  amount?: number;
  date?: string;
  time?: string;
  pax?: number;
}

export interface TvScreenView {
  name: string;
  theme: 'dark' | 'light';
  slides: TvSlide[];
  rules: TvRules;
  audioUrl?: string;
  audioVolume: number;
}
