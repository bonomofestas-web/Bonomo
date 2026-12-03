import type { CalcKind } from "../../../lib/calc";
import { emptyNode, type FilterNode } from "../../../lib/filter-tree";
import { EMPTY_FILTERS, type Filters, type GroupBy, type SortBy, type SortDir } from "../../../lib/tasks-logic";

export type BuiltinColumn = "status" | "assignees" | "start" | "due" | "priority" | "tags" | "estimate" | "created" | "closed" | "kind";
/** Colunas nativas ou um campo personalizado da lista ("f:<id do campo>"). */
export type ColumnId = BuiltinColumn | `f:${string}`;
export const isFieldColumn = (c: ColumnId): c is `f:${string}` => c.startsWith("f:");
export const columnWidth = (c: ColumnId) => (isFieldColumn(c) ? "150px" : COLUMNS[c].width);

export const COLUMNS: Record<BuiltinColumn, { label: string; width: string }> = {
  status: { label: "Etapa", width: "132px" },
  assignees: { label: "Responsável", width: "112px" },
  start: { label: "Início", width: "100px" },
  due: { label: "Prazo", width: "116px" },
  priority: { label: "Prioridade", width: "124px" },
  tags: { label: "Etiquetas", width: "190px" },
  estimate: { label: "Estimativa", width: "96px" },
  created: { label: "Criada em", width: "110px" },
  closed: { label: "Concluída em", width: "120px" },
  kind: { label: "Tipo", width: "100px" },
};

export const COLUMN_ORDER: BuiltinColumn[] = ["status", "assignees", "start", "due", "priority", "tags", "estimate", "created", "closed", "kind"];

export type ViewId = "list" | "board" | "timeline" | "calendar";
export type BoardGroupBy = "status" | "priority" | "assignee";

export type ViewPrefs = {
  view: ViewId;
  boardGroupBy: BoardGroupBy;
  collapsedColumns: string[];
  groupBy: GroupBy;
  sortBy: SortBy;
  sortDir: SortDir;
  columns: ColumnId[];
  collapsedGroups: string[];
  filters: Filters;
  showFilters: boolean;
  /** direção dos grupos */
  groupDir?: "asc" | "desc";
  /** subtarefas: recolhidas (padrão), expandidas ou separadas (cada uma como linha própria) */
  subtasks?: "collapsed" | "expanded" | "separate";
  /** mostra grupos sem tarefas (padrão: não, exceto por status) */
  showEmptyGroups?: boolean;
  wrapText?: boolean;
  /** mostra o nome da lista de cada tarefa (útil em pastas e espaços) */
  showLocation?: boolean;
  /** nas subtarefas separadas, mostra o nome da tarefa-pai */
  showParentNames?: boolean;
  /** mostra tarefas fechadas (padrão: não — a missão é zerar a lista) */
  showClosed?: boolean;
  /** filtro avançado (E/OU e grupos) */
  filter?: FilterNode;
  /** só as minhas tarefas */
  mine?: boolean;
  /** cálculo do rodapé por coluna (ausente = nenhum) */
  calcs?: Record<string, CalcKind>;
  /** mostra a linha de totais no fim da lista (padrão: sim) */
  showCalcs?: boolean;
  /** F5: quadro mostra a capa (imagem) das tarefas, na proporção original */
  boardCovers?: boolean;
  /** F5: propriedades mostradas nos cartões além do título, por visão (padrão em card-props.tsx) */
  cardFieldsByView?: Partial<Record<"board" | "calendar" | "timeline", Array<ColumnId | "subtasks">>>;
  /** F5: cor do cartão: "status" (padrão), "priority", "tag" ou "f:<campo de seleção>" */
  colorBy?: string;
  /** F5: modo do calendário salvo na visão (mês/semana/dia/agenda) */
  calendarMode?: "month" | "week" | "day" | "agenda";
  /** F5: zoom do cronograma salvo na visão */
  timelineZoom?: "day" | "week" | "month";
};

export const DEFAULT_PREFS: ViewPrefs = {
  view: "list",
  boardGroupBy: "status",
  collapsedColumns: [],
  groupBy: "status",
  sortBy: "manual",
  sortDir: "asc",
  columns: ["assignees", "due", "priority", "tags"],
  collapsedGroups: [],
  filters: EMPTY_FILTERS,
  showFilters: false,
  calcs: {},
  showCalcs: true,
  groupDir: "asc",
  subtasks: "collapsed",
  showEmptyGroups: false,
  wrapText: false,
  showLocation: false,
  showParentNames: true,
  showClosed: false,
  filter: emptyNode("and"),
  mine: false,
};

export const GROUP_LABEL: Record<string, string> = {
  status: "Etapa",
  priority: "Prioridade",
  assignee: "Responsável",
  tag: "Etiqueta",
  due: "Data de vencimento",
  kind: "Tipo de tarefa",
  none: "Sem agrupamento",
};

export const SORT_LABEL: Record<SortBy, string> = {
  manual: "Manual",
  due: "Prazo",
  priority: "Prioridade",
  title: "Título",
  created: "Criação",
};
