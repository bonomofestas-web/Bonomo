// Tipos da Agenda do F5 (somente leitura): um item unificado e as agendas que o agrupam.
export type AgendaItemKind = 'task' | 'appointment' | 'visit' | 'tasting' | 'party' | 'availability' | 'deadline' | 'closing';
export type AgendaCalendarGroup = 'personal' | 'venue' | 'collaborator';

export interface AgendaItem {
  id: string;
  kind: AgendaItemKind;
  title: string;
  date: string;       // YYYY-MM-DD
  endDate?: string;
  startTime?: string; // HH:mm
  endTime?: string;
  allDay: boolean;
  venueId?: string;
  ownerIds: string[];
  /** Quem criou (tarefa ou agendamento). */
  creatorId?: string;
  calendarId: string;
  color: string;
  done?: boolean;
  /** Cancelado, remarcado ou não compareceu: continua no histórico, mas fora do caminho. */
  inactive?: boolean;
  /** Referência de origem para abrir o card existente. */
  source: { type: 'lead' | 'task' | 'event' | 'appointment' | 'contract'; id: string; leadId?: string };
  statusLabel?: string;
  /** Agendamento (appointments) por trás do item e quem pode agir sobre ele. */
  /** Responsáveis mostrados como fotos no canto do item. */
  owners?: { id: string; name: string; avatarUrl?: string }[];
  apptId?: string;
  leadId?: string;
  actors?: string[];
  apptStatus?: string;
  /** Situacao do agendamento para o filtro da lateral (agendada, confirmada, remarcada, cancelada, nao compareceu, realizada). */
  statusKey?: string;
  subtitle?: string;
  details?: { label: string; value: string }[];
  venueColor?: string;
  venueName?: string;
  /** Tarefa pessoal (só do usuário, criada na Agenda ou sem lead/cliente). */
  personal?: boolean;
  /** Item que me diz respeito (responsável, SDR/Closer, tarefa atribuída). */
  mine?: boolean;
  /** Tarefa de um avatar de IA (dele para fazer ou criada por ele). */
  agentId?: string;
  /** Só em blocos de disponibilidade. */
  blockOf?: 'visit' | 'tasting' | 'blocked';
  occupancy?: string;
}

export interface AgendaPrefs {
  /** Chaves: 'me', 'venue:<id>:<tipo>', 'collab:<id>'. */
  calendars: Record<string, boolean>;
  view: AgendaViewId;
  showWeekends: boolean;
  showCompleted: boolean;
  /** Cancelados, remarcados e não compareceu (padrão: mostrar). */
  showCanceled?: boolean;
  /** Situacoes dos agendamentos a mostrar (padrao: todas). */
  statuses?: Record<string, boolean>;
  /** Seções da lateral recolhidas/abertas pelo usuário ('me', 'collabs', 'venue:<id>'). */
  open?: Record<string, boolean>;
}
export const ME_KINDS: { kind: 'task' | 'personal' | 'visit' | 'tasting' | 'appointment'; label: string }[] = [
  { kind: 'task', label: 'Tarefas' },
  { kind: 'personal', label: 'Tarefas pessoais' },
  { kind: 'visit', label: 'Visitas' },
  { kind: 'tasting', label: 'Degustações' },
  { kind: 'appointment', label: 'Compromissos' },
];
export type AgendaViewId = 'day' | 'month' | 'year' | 'schedule' | 'days3';
export const VENUE_KINDS: { kind: 'party' | 'appointment' | 'tasting' | 'visit' | 'deadline' | 'closing'; label: string }[] = [
  { kind: 'deadline', label: 'Prazos' },
  { kind: 'closing', label: 'Contratos fechados' },
  { kind: 'party', label: 'Festas' },
  { kind: 'appointment', label: 'Compromissos' },
  { kind: 'tasting', label: 'Degustações' },
  { kind: 'visit', label: 'Visitas' },
];
/** Situacoes do agendamento que a pessoa liga e desliga na lateral (realizadas seguem em "Mostrar concluidos"). */
export const STATUS_FILTERS: { key: string; label: string; color: string }[] = [
  { key: 'scheduled', label: 'Agendadas', color: '#3B82F6' },
  { key: 'confirmed', label: 'Confirmadas', color: '#16A34A' },
  { key: 'rescheduled', label: 'Remarcadas', color: '#D97706' },
  { key: 'cancelled', label: 'Canceladas', color: '#DC2626' },
  { key: 'no_show', label: 'Não compareceram', color: '#7C3AED' },
];
/** Situacoes listadas na setinha de "Degustacoes" (Minha agenda e cada unidade). */
export const TASTING_STATUS: { key: string; label: string; color: string }[] = [
  ...STATUS_FILTERS.slice(0, 2),
  { key: 'completed', label: 'Realizadas', color: '#0F766E' },
  ...STATUS_FILTERS.slice(2),
];
export const KIND_LABEL: Record<AgendaItemKind, string> = {
  task: 'Tarefa', appointment: 'Compromisso', visit: 'Visita', tasting: 'Degustação', party: 'Festa', availability: 'Disponibilidade', deadline: 'Prazo', closing: 'Contrato fechado',
};

export interface AgendaCalendar {
  id: string;
  label: string;
  group: AgendaCalendarGroup;
  color: string;
  venueId?: string;
  collaboratorId?: string;
}

export const AGENDA_KIND_COLORS: Record<string, string> = {
  party: '#EC4899',
  deadline: '#EA580C',
  closing: '#D4AF37',
  visit: '#3B82F6',
  tasting: '#8B5CF6',
  appointment: '#F59E0B',
  task: '#10B981',
  personal: '#14B8A6',
  availability: '#94A3B8',
};
