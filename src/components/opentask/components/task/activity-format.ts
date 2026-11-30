import { format } from "date-fns";
import { ptBR } from "date-fns/locale";
import type { ActivityItem } from "../../lib/task-detail";
import type { Person, Status, Tag } from "../../lib/tasks-logic";
import { formatDuration } from "../../lib/duration";
import { priorityInfo } from "../../ux-repositorio/priorities";

type Ctx = { statuses: Status[]; people: Person[]; tags: Tag[] };

function fmtDate(iso: unknown): string {
  if (typeof iso !== "string") return "sem data";
  const d = new Date(iso);
  const hasTime = d.getHours() !== 0 || d.getMinutes() !== 0;
  return format(d, hasTime ? "d MMM yyyy 'às' HH:mm" : "d MMM yyyy", { locale: ptBR });
}

/** Frase curta do histórico, ex.: "Ana mudou o status de A fazer para Em andamento". */
export function describeActivity(a: ActivityItem, ctx: Ctx): string {
  const person = (id: unknown) => ctx.people.find((p) => p.id === id)?.name ?? "alguém";
  const status = (id: unknown) => ctx.statuses.find((s) => s.id === id)?.name ?? "outro status";
  const tag = (id: unknown) => ctx.tags.find((t) => t.id === id)?.name ?? "tag";
  const who = a.actorId ? person(a.actorId) : "O sistema";
  const p = a.payload;

  switch (a.type) {
    case "created":
      return `${who} criou a tarefa`;
    case "status":
      return `${who} mudou o status de ${status(p.from)} para ${status(p.to)}`;
    case "priority":
      return `${who} mudou a prioridade de ${priorityInfo(p.from as string).label} para ${priorityInfo(p.to as string).label}`;
    case "due":
      return p.to ? `${who} definiu o prazo para ${fmtDate(p.to)}` : `${who} removeu o prazo`;
    case "start":
      return p.to ? `${who} definiu o início para ${fmtDate(p.to)}` : `${who} removeu o início`;
    case "title":
      return `${who} renomeou a tarefa para “${String(p.to)}”`;
    case "assigned":
      return `${who} atribuiu a tarefa a ${person(p.user_id)}`;
    case "unassigned":
      return `${who} removeu ${person(p.user_id)} da tarefa`;
    case "tag_added":
      return `${who} adicionou a tag ${tag(p.tag_id)}`;
    case "tag_removed":
      return `${who} removeu a tag ${tag(p.tag_id)}`;
    case "moved":
      return `${who} moveu a tarefa para outra lista`;
    case "rescheduled":
      return `${who} reagendou a tarefa por dependência`;
    case "kind":
      return p.to === "milestone" ? `${who} transformou a tarefa em um marco` : `${who} transformou o marco em tarefa`;
    case "estimate":
      return p.to ? `${who} definiu a estimativa para ${formatDuration(p.to as number)}` : `${who} removeu a estimativa`;
    case "subtask_added":
      return `${who} adicionou a subtarefa “${String(p.title)}”`;
    case "objective_added":
      return `${who} adicionou o objetivo “${String(p.title)}”`;
    case "objective_done":
      return `${who} concluiu o objetivo “${String(p.title)}”`;
    case "objective_reopened":
      return `${who} reabriu o objetivo “${String(p.title)}”`;
    case "objective_removed":
      return `${who} removeu o objetivo “${String(p.title)}”`;
    case "action_requested":
      return p.user_id ? `${who} pediu uma ação a ${person(p.user_id)}` : `${who} pediu uma ação`;
    case "action_resolved":
      return `${who} marcou o pedido de ação como feito`;
    case "action_reopened":
      return `${who} reabriu o pedido de ação`;
    case "field":
      return p.to
        ? p.from
          ? `${who} mudou o campo ${String(p.field)} de “${String(p.from)}” para “${String(p.to)}”`
          : `${who} definiu o campo ${String(p.field)} como “${String(p.to)}”`
        : `${who} limpou o campo ${String(p.field)}`;
    case "link_added":
      return `${who} vinculou a tarefa “${String(p.title)}”${p.field ? ` em ${String(p.field)}` : ""}`;
    case "link_removed":
      return `${who} removeu o vínculo com “${String(p.title)}”${p.field ? ` em ${String(p.field)}` : ""}`;
    case "dependency_added":
      return p.related
        ? `${who} relacionou a tarefa “${String(p.title)}”`
        : p.role === "depends_on"
          ? `${who} marcou que depende de “${String(p.title)}”`
          : `${who} marcou que bloqueia “${String(p.title)}”`;
    case "dependency_removed":
      return `${who} removeu a relação com “${String(p.title)}”`;
    case "attachment_added":
      return p.kind === "link" ? `${who} adicionou o link “${String(p.name)}”` : `${who} anexou o arquivo “${String(p.name)}”`;
    case "attachment_removed":
      return `${who} removeu o anexo “${String(p.name)}”`;
    default:
      return `${who} atualizou a tarefa`;
  }
}
