import Link from "../../shims/next-link";
import { useMemo, useState, type ReactNode } from "react";
import { useMyTasks } from "../my/my-tasks-store";
import type { MyTask } from "../../lib/my-tasks";
import { isOverdue, type StatusCategory } from "../../lib/tasks-logic";
import { cn } from "../../ux-repositorio/cn";
import { PRIORITIES } from "../../ux-repositorio/priorities";

const CAT_COLOR: Record<StatusCategory, string> = { todo: "#64748B", doing: "#0284C7", done: "#10B981" };
const CAT_LABEL: Record<StatusCategory, string> = { todo: "Não iniciado", doing: "Em andamento", done: "Concluído" };

function Card({ title, hint, children, className }: { title: string; hint?: string; children: ReactNode; className?: string }) {
  return (
    <section className={cn("rounded-xl border border-line bg-surface p-4", className)}>
      <div className="mb-3 flex items-baseline justify-between gap-2">
        <h2 className="text-[11px] font-extrabold tracking-[0.06em] text-ink-3 uppercase">{title}</h2>
        {hint && <span className="text-xs text-ink-3">{hint}</span>}
      </div>
      {children}
    </section>
  );
}

function Bars({ rows, empty }: { rows: Array<{ key: string; label: string; value: number; color: string }>; empty: string }) {
  const max = Math.max(1, ...rows.map((r) => r.value));
  if (!rows.length) return <p className="text-sm text-ink-3">{empty}</p>;
  return (
    <ul className="space-y-1.5">
      {rows.map((r) => (
        <li key={r.key} className="grid grid-cols-[minmax(90px,150px)_1fr_36px] items-center gap-2 text-[13px]">
          <span className="truncate text-ink-2" title={r.label}>
            {r.label}
          </span>
          <span className="h-2.5 overflow-hidden rounded-full bg-surface-3">
            <span className="block h-full rounded-full" style={{ width: `${(r.value / max) * 100}%`, backgroundColor: r.color }} />
          </span>
          <span className="text-right tabular-nums text-ink-3">{r.value}</span>
        </li>
      ))}
    </ul>
  );
}

/** Visão geral da pasta: números e gráficos (progresso por lista, etapas, prioridade e responsáveis). */
type Scope = "main" | "all" | "subs";
const SCOPES: Array<{ id: Scope; label: string; hint: string }> = [
  { id: "main", label: "Tarefas principais", hint: "Cada funcionalidade conta uma vez; subtarefas ficam de fora." },
  { id: "all", label: "Todas (com subtarefas)", hint: "Soma tarefas principais e subtarefas." },
  { id: "subs", label: "Só subtarefas", hint: "Apenas as partes dentro das tarefas." },
];

export function FolderOverview({ workspaceId, listOrder, tasks }: { workspaceId: string; listOrder: Array<{ id: string; name: string }>; tasks: MyTask[] }) {
  const my = useMyTasks();
  const [scope, setScope] = useState<Scope>("main");
  const data = useMemo(() => {
    const main = tasks.filter((t) => (scope === "main" ? !t.parentId : scope === "subs" ? !!t.parentId : true));
    const cat = (t: MyTask): StatusCategory => (t.completedAt ? "done" : (my.statusesFor(t.listId).find((s) => s.id === t.statusId)?.category ?? "todo"));
    const counts: Record<StatusCategory, number> = { todo: 0, doing: 0, done: 0 };
    let overdue = 0;
    const byList = new Map<string, Record<StatusCategory, number>>();
    const byStatus = new Map<string, { label: string; color: string; value: number }>();
    const byPrio = new Map<string, number>();
    const byPerson = new Map<string, number>();
    for (const t of main) {
      const c = cat(t);
      counts[c]++;
      if (c !== "done" && isOverdue(t)) overdue++;
      const l = byList.get(t.listId) ?? { todo: 0, doing: 0, done: 0 };
      l[c]++;
      byList.set(t.listId, l);
      const st = my.statusesFor(t.listId).find((s) => s.id === t.statusId);
      const sk = st?.name ?? "—";
      const cur = byStatus.get(sk) ?? { label: sk, color: st?.color ?? "#64748B", value: 0 };
      cur.value++;
      byStatus.set(sk, cur);
      byPrio.set(t.priority, (byPrio.get(t.priority) ?? 0) + 1);
      if (t.assigneeIds.length === 0) byPerson.set("—", (byPerson.get("—") ?? 0) + 1);
      for (const a of t.assigneeIds) byPerson.set(a, (byPerson.get(a) ?? 0) + 1);
    }
    return { main, counts, overdue, byList, byStatus, byPrio, byPerson, subs: tasks.filter((t) => !!t.parentId).length };
  }, [tasks, my, scope]);

  const total = data.main.length;
  const pct = (n: number) => (total ? Math.round((n / total) * 100) : 0);
  const lists = listOrder
    .map((l) => {
      const c = data.byList.get(l.id) ?? { todo: 0, doing: 0, done: 0 };
      return { ...l, c, total: c.todo + c.doing + c.done };
    })
    .sort((a, b) => b.total - a.total);
  const maxList = Math.max(1, ...lists.map((l) => l.total));

  return (
    <div className="mx-auto max-w-6xl space-y-4 px-6 py-5" data-testid="folder-overview">
      <div className="flex flex-wrap items-center gap-3">
        <span className="text-sm font-medium">Contar:</span>
        <div role="radiogroup" aria-label="O que contar nos gráficos" className="inline-flex rounded-lg border border-line bg-surface p-0.5">
          {SCOPES.map((s) => (
            <button
              key={s.id}
              type="button"
              role="radio"
              aria-checked={scope === s.id}
              onClick={() => setScope(s.id)}
              title={s.hint}
              className={cn("rounded-md px-3 py-1 text-[13px] font-medium transition-colors", scope === s.id ? "bg-accent text-accent-ink" : "text-ink-2 hover:bg-surface-2")}
            >
              {s.label}
            </button>
          ))}
        </div>
        <span className="text-xs text-ink-3">{SCOPES.find((s) => s.id === scope)?.hint}</span>
      </div>
      <div className="grid grid-cols-2 gap-3 md:grid-cols-5">
        {[
          { label: scope === "subs" ? "Subtarefas" : "Tarefas", value: total, sub: scope === "main" ? (data.subs ? `+ ${data.subs} subtarefas` : "principais") : scope === "all" ? "com subtarefas" : "dentro das tarefas", color: "#5b5bd6" },
          { label: CAT_LABEL.done, value: data.counts.done, sub: `${pct(data.counts.done)}% do total`, color: CAT_COLOR.done },
          { label: CAT_LABEL.doing, value: data.counts.doing, sub: `${pct(data.counts.doing)}% do total`, color: CAT_COLOR.doing },
          { label: CAT_LABEL.todo, value: data.counts.todo, sub: `${pct(data.counts.todo)}% do total`, color: CAT_COLOR.todo },
          { label: "Atrasadas", value: data.overdue, sub: "com prazo vencido", color: "#dc3b41" },
        ].map((k) => (
          <div key={k.label} className="rounded-xl border border-line bg-surface p-3.5">
            <p className="text-xs text-ink-3">{k.label}</p>
            <p className="mt-0.5 text-2xl font-semibold tabular-nums" style={{ color: k.color }}>
              {k.value}
            </p>
            <p className="text-xs text-ink-3">{k.sub}</p>
          </div>
        ))}
      </div>

      <Card title="Quanto falta para concluir" hint={`${pct(data.counts.done)}% concluído · faltam ${total - data.counts.done}`}>
        <div className="flex h-3 overflow-hidden rounded-full bg-surface-3" role="img" aria-label={`${pct(data.counts.done)}% concluído`}>
          {(["done", "doing", "todo"] as const).map((c) => (
            <span key={c} title={`${CAT_LABEL[c]}: ${data.counts[c]}`} style={{ width: `${pct(data.counts[c])}%`, backgroundColor: CAT_COLOR[c] }} />
          ))}
        </div>
        <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs text-ink-3">
          {(["done", "doing", "todo"] as const).map((c) => (
            <span key={c} className="inline-flex items-center gap-1.5">
              <span className="size-2 rounded-full" style={{ backgroundColor: CAT_COLOR[c] }} />
              {CAT_LABEL[c]} {data.counts[c]}
            </span>
          ))}
        </div>
      </Card>

      <Card title="Progresso por lista" hint="ordenado pelo número de tarefas">
        {lists.length === 0 ? (
          <p className="text-sm text-ink-3">Esta pasta ainda não tem listas.</p>
        ) : (
          <ul className="space-y-2">
            {lists.map((l) => (
              <li key={l.id} className="grid grid-cols-[minmax(130px,220px)_1fr_90px] items-center gap-3 text-[13px]">
                <Link href={`/w/${workspaceId}/l/${l.id}`} className="truncate hover:text-accent" title={l.name}>
                  {l.name}
                </Link>
                <span className="h-3 overflow-hidden rounded-full bg-surface-3" style={{ width: `${Math.max(6, (l.total / maxList) * 100)}%` }}>
                  <span className="flex h-full">
                    {(["done", "doing", "todo"] as const).map((c) => (
                      <span key={c} title={`${CAT_LABEL[c]}: ${l.c[c]}`} style={{ width: `${l.total ? (l.c[c] / l.total) * 100 : 0}%`, backgroundColor: CAT_COLOR[c] }} />
                    ))}
                  </span>
                </span>
                <span className="text-right tabular-nums text-ink-3">
                  {l.total ? `${Math.round((l.c.done / l.total) * 100)}%` : "—"} · {l.total}
                </span>
              </li>
            ))}
          </ul>
        )}
      </Card>

      <div className="grid gap-4 md:grid-cols-3">
        <Card title="Por etapa">
          <Bars rows={[...data.byStatus.entries()].map(([key, v]) => ({ key, label: v.label, value: v.value, color: v.color })).sort((a, b) => b.value - a.value)} empty="Sem tarefas." />
        </Card>
        <Card title="Por prioridade">
          <Bars rows={PRIORITIES.map((p) => ({ key: p.value, label: p.label, value: data.byPrio.get(p.value) ?? 0, color: p.color })).filter((r) => r.value > 0)} empty="Sem tarefas." />
        </Card>
        <Card title="Por responsável">
          <Bars
            rows={[...data.byPerson.entries()]
              .map(([id, value]) => ({ key: id, label: id === "—" ? "Sem responsável" : (my.people.find((p) => p.id === id)?.name ?? "Alguém"), value, color: id === "—" ? "#c4c4cf" : "#5b5bd6" }))
              .sort((a, b) => b.value - a.value)
              .slice(0, 8)}
            empty="Sem tarefas."
          />
        </Card>
      </div>
    </div>
  );
}
