import { differenceInCalendarDays, format, parseISO, startOfDay } from "date-fns";
import { ptBR } from "date-fns/locale";
import { AlertTriangle, CalendarClock, CheckCircle2, CircleDashed, FolderPlus, Infinity as InfinityIcon, Sun } from "lucide-react";
import Link from "../../shims/next-link";
import type { ReactNode } from "react";
import type { HomeStats, HomeTask } from "../../lib/home-stats";
import { Avatar } from "../../ux-repositorio/display";
import { formatRelativeDate } from "../../ux-repositorio/date-utils";
import { tagColor } from "../../ux-repositorio/tag-colors";
import { cn } from "../../ux-repositorio/cn";

function Card({ title, children, action, className }: { title: string; children: ReactNode; action?: ReactNode; className?: string }) {
  return (
    <section aria-label={title} className={cn("rounded-2xl border border-line bg-surface p-5", className)}>
      <div className="mb-4 flex items-center justify-between">
        <h2 className="text-[11px] font-extrabold tracking-[0.06em] text-ink-3 uppercase">{title}</h2>
        {action}
      </div>
      {children}
    </section>
  );
}

function Kpi({ label, value, hint, tone, icon, testId }: { label: string; value: number; hint?: string; tone?: "danger" | "success" | "accent"; icon: ReactNode; testId: string }) {
  const color = tone === "danger" ? "text-danger" : tone === "success" ? "text-success" : tone === "accent" ? "text-accent" : "text-ink";
  return (
    <div className="rounded-2xl border border-line bg-surface p-5">
      <div className="flex items-center justify-between text-ink-3">
        <span className="text-sm font-medium text-ink-2">{label}</span>
        {icon}
      </div>
      <p className={cn("mt-2 text-3xl font-semibold tracking-tight", color)} data-testid={testId}>
        {value}
      </p>
      {hint && <p className="mt-0.5 text-xs text-ink-3">{hint}</p>}
    </div>
  );
}

function TaskLink({ t, workspaceId, late }: { t: HomeTask; workspaceId: string; late?: boolean }) {
  return (
    <Link
      href={`/w/${workspaceId}/l/${t.listId}?task=${t.id}`}
      data-testid="home-task"
      className="flex items-center gap-3 rounded-lg px-2 py-2 hover:bg-surface-2"
    >
      <div className="min-w-0 flex-1">
        <p className="truncate text-sm font-medium">{t.title}</p>
        <p className="truncate text-xs text-ink-3">{t.listName}</p>
      </div>
      <span className={cn("shrink-0 text-xs", late ? "font-medium text-danger" : "text-ink-2")}>{formatRelativeDate(new Date(t.dueAt))}</span>
    </Link>
  );
}

export function HomeDashboard({ workspaceId, workspaceName, userName, stats }: { workspaceId: string; workspaceName: string; userName: string; stats: HomeStats }) {
  const today = startOfDay(new Date());
  const { todo, doing, done } = stats.byCategory;
  const total = Math.max(stats.total, 1);
  const open = todo + doing;
  const maxLoad = Math.max(1, ...stats.workload.map((w) => w.open));

  if (stats.total === 0) {
    return (
      <div className="mx-auto max-w-3xl px-8 py-16 text-center">
        <p className="text-sm text-ink-3">{workspaceName}</p>
        <h1 className="mt-1 text-[1.3rem] font-extrabold tracking-[-0.02em]">Olá, {userName}</h1>
        <div className="mx-auto mt-10 max-w-md space-y-3 rounded-2xl border border-dashed border-line-strong p-8">
          <FolderPlus className="mx-auto text-ink-3" />
          <p className="font-semibold">Seus projetos ainda estão vazios</p>
          <p className="text-sm text-ink-2">Crie um Espaço (uma casa ou setor) na barra lateral e, dentro dele, a primeira lista de tarefas.</p>
        </div>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-6xl space-y-6 px-8 py-8">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="text-sm text-ink-3">
            {workspaceName} · {format(today, "EEEE, d 'de' MMMM", { locale: ptBR })}
          </p>
          <h1 className="text-[1.3rem] font-extrabold tracking-[-0.02em]">Olá, {userName}</h1>
        </div>
        <div className="flex gap-2">
          <Link href={`/w/${workspaceId}/my-day`} className="inline-flex h-9 items-center gap-2 rounded-ui border border-line-strong bg-surface px-3 text-sm font-medium hover:bg-surface-2">
            <Sun size={15} /> Meu dia
          </Link>
          <Link href={`/w/${workspaceId}/my-tasks`} className="inline-flex h-9 items-center rounded-ui bg-accent px-3 text-sm font-medium text-accent-ink hover:bg-accent-hover">
            Minhas tarefas
          </Link>
        </div>
      </header>

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Kpi label="Em aberto" value={open} hint={`${stats.unassigned} sem responsável`} tone="accent" icon={<CircleDashed size={18} />} testId="kpi-open" />
        <Kpi label="Atrasadas" value={stats.overdue} hint={stats.overdue ? "precisam de atenção" : "tudo em dia"} tone={stats.overdue ? "danger" : undefined} icon={<AlertTriangle size={18} />} testId="kpi-overdue" />
        <Kpi label="Vencem em 7 dias" value={stats.dueNext7} icon={<CalendarClock size={18} />} testId="kpi-next7" />
        <Kpi label="Concluídas (7 dias)" value={stats.doneLast7} tone="success" icon={<CheckCircle2 size={18} />} testId="kpi-done7" />
      </div>

      <Card title="Panorama das tarefas">
        <div className="flex h-3 overflow-hidden rounded-full bg-surface-3" role="img" aria-label={`A fazer ${todo}, em andamento ${doing}, concluídas ${done}`}>
          <div style={{ width: `${(todo / total) * 100}%`, backgroundColor: "#64748B" }} />
          <div style={{ width: `${(doing / total) * 100}%`, backgroundColor: "#0284C7" }} />
          <div style={{ width: `${(done / total) * 100}%`, backgroundColor: "#10B981" }} />
        </div>
        <ul className="mt-3 flex flex-wrap gap-x-6 gap-y-1 text-sm">
          {[
            ["A fazer", todo, "#64748B"],
            ["Em andamento", doing, "#0284C7"],
            ["Concluídas", done, "#10B981"],
          ].map(([label, n, color]) => (
            <li key={label as string} className="flex items-center gap-2 text-ink-2">
              <span className="size-2.5 rounded-full" style={{ backgroundColor: color as string }} />
              {label} <strong className="text-ink">{n}</strong>
            </li>
          ))}
        </ul>
      </Card>

      <div className="grid gap-6 lg:grid-cols-3">
        <div className="space-y-6 lg:col-span-2">
          <Card title="Campanhas ativas">
            {stats.campaigns.length === 0 ? (
              <p className="py-4 text-sm text-ink-3">Nenhuma campanha ativa. Listas “sazonais” com período vigente e “perpétuas” aparecem aqui.</p>
            ) : (
              <ul className="space-y-4">
                {stats.campaigns.map((c) => {
                  const pct = c.total ? Math.round((c.done / c.total) * 100) : 0;
                  const daysLeft = c.endsOn ? differenceInCalendarDays(parseISO(c.endsOn), today) : null;
                  return (
                    <li key={c.id} data-testid="campaign">
                      <Link href={`/w/${workspaceId}/l/${c.id}`} className="group block">
                        <div className="flex items-center justify-between gap-3">
                          <p className="flex min-w-0 items-center gap-2 text-sm font-medium group-hover:text-accent">
                            <span className="size-2.5 shrink-0 rounded-sm" style={{ backgroundColor: tagColor(c.spaceColor).dot }} />
                            <span className="truncate">{c.name}</span>
                            <span className="shrink-0 text-xs font-normal text-ink-3">{c.spaceName}</span>
                          </p>
                          <span className="flex shrink-0 items-center gap-2 text-xs text-ink-2">
                            {c.overdue > 0 && <span className="rounded bg-danger-soft px-1.5 py-0.5 font-medium text-danger">{c.overdue} atrasada{c.overdue > 1 ? "s" : ""}</span>}
                            {c.kind === "perpetua" ? (
                              <span className="inline-flex items-center gap-1"><InfinityIcon size={12} /> contínua</span>
                            ) : daysLeft !== null ? (
                              <span>{daysLeft < 0 ? "encerrada" : daysLeft === 0 ? "termina hoje" : `${daysLeft} ${daysLeft === 1 ? "dia" : "dias"} restantes`}</span>
                            ) : null}
                          </span>
                        </div>
                        <div className="mt-2 flex items-center gap-3">
                          <div className="h-2 flex-1 overflow-hidden rounded-full bg-surface-3" role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100} aria-label={`Progresso de ${c.name}`}>
                            <div className="h-full rounded-full bg-accent" style={{ width: `${pct}%` }} />
                          </div>
                          <span className="w-24 shrink-0 text-right text-xs text-ink-2">
                            {c.done} de {c.total}
                          </span>
                        </div>
                      </Link>
                    </li>
                  );
                })}
              </ul>
            )}
          </Card>

          <Card title="Carga por pessoa" action={<span className="text-xs text-ink-3">tarefas em aberto</span>}>
            {stats.workload.length === 0 ? (
              <p className="py-4 text-sm text-ink-3">Ninguém tem tarefas atribuídas ainda.</p>
            ) : (
              <ul className="space-y-3">
                {stats.workload.map((w) => (
                  <li key={w.userId} data-testid="workload-row" className="flex items-center gap-3">
                    <Avatar name={w.person?.name ?? "?"} src={w.person?.avatarUrl} size="sm" className="ring-0" />
                    <span className="w-36 shrink-0 truncate text-sm">{w.person?.name ?? "Ex-membro"}</span>
                    <div className="flex h-2.5 flex-1 overflow-hidden rounded-full bg-surface-3" aria-hidden>
                      <div className="bg-accent" style={{ width: `${((w.open - w.overdue) / maxLoad) * 100}%` }} />
                      <div className="bg-danger" style={{ width: `${(w.overdue / maxLoad) * 100}%` }} />
                    </div>
                    <span className="w-24 shrink-0 text-right text-xs text-ink-2">
                      {w.open} {w.open === 1 ? "aberta" : "abertas"}
                      {w.overdue > 0 && <span className="text-danger"> · {w.overdue} atras.</span>}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </Card>
        </div>

        <div className="space-y-6">
          <Card title="Atrasadas">
            {stats.overdueList.length === 0 ? (
              <p className="py-2 text-sm text-ink-3">Nenhuma tarefa atrasada.</p>
            ) : (
              <div className="-mx-2">
                {stats.overdueList.map((t) => (
                  <TaskLink key={t.id} t={t} workspaceId={workspaceId} late />
                ))}
              </div>
            )}
          </Card>
          <Card title="Próximas entregas">
            {stats.upcoming.length === 0 ? (
              <p className="py-2 text-sm text-ink-3">Nada com prazo à frente.</p>
            ) : (
              <div className="-mx-2">
                {stats.upcoming.map((t) => (
                  <TaskLink key={t.id} t={t} workspaceId={workspaceId} />
                ))}
              </div>
            )}
          </Card>
        </div>
      </div>
    </div>
  );
}
