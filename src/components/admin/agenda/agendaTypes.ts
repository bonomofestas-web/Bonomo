// Tipos da Agenda do F5 (somente leitura): um item unificado e as agendas que o agrupam.
export type AgendaItemKind = 'task' | 'appointment' | 'visit' | 'tasting' | 'party' | 'project' | 'availability';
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
  calendarId: string;
  color: string;
  done?: boolean;
  /** Cancelado, remarcado ou não compareceu: continua no histórico, mas fora do caminho. */
  inactive?: boolean;
  /** Referência de origem para abrir o card existente. */
  source: { type: 'lead' | 'task' | 'event' | 'appointment' | 'project'; id: string; leadId?: string };
  statusLabel?: string;
  /** Agendamento (appointments) por trás do item e quem pode agir sobre ele. */
  /** Responsáveis mostrados como fotos no canto do item. */
  owners?: { id: string; name: string; avatarUrl?: string }[];
  apptId?: string;
  leadId?: string;
  actors?: string[];
  apptStatus?: string;
  subtitle?: string;
  details?: { label: string; value: string }[];
  venueColor?: string;
  venueName?: string;
  /** Tarefa pessoal (só do usuário, criada na Agenda ou sem lead/cliente). */
  personal?: boolean;
  /** Item que me diz respeito (responsável, SDR/Closer, tarefa atribuída). */
  mine?: boolean;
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
  /** Seções da lateral recolhidas/abertas pelo usuário ('me', 'collabs', 'venue:<id>'). */
  open?: Record<string, boolean>;
}
export const ME_KINDS: { kind: 'task' | 'personal' | 'visit' | 'tasting' | 'appointment' | 'project'; label: string }[] = [
  { kind: 'task', label: 'Tarefas' },
  { kind: 'personal', label: 'Tarefas pessoais' },
  { kind: 'visit', label: 'Visitas' },
  { kind: 'tasting', label: 'Degustações' },
  { kind: 'appointment', label: 'Compromissos' },
  { kind: 'project', label: 'Projetos' },
];
export type AgendaViewId = 'day' | 'month' | 'year' | 'schedule' | 'days3';
export const VENUE_KINDS: { kind: 'party' | 'appointment' | 'tasting' | 'visit'; label: string }[] = [
  { kind: 'party', label: 'Festas' },
  { kind: 'appointment', label: 'Compromissos' },
  { kind: 'tasting', label: 'Degustações' },
  { kind: 'visit', label: 'Visitas' },
];
export const KIND_LABEL: Record<AgendaItemKind, string> = {
  task: 'Tarefa', appointment: 'Compromisso', visit: 'Visita', tasting: 'Degustação', party: 'Festa', project: 'Tarefa de projeto', availability: 'Disponibilidade',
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
  visit: '#3B82F6',
  tasting: '#8B5CF6',
  appointment: '#F59E0B',
  task: '#10B981',
  personal: '#14B8A6',
  project: '#10B981',
  availability: '#94A3B8',
};
