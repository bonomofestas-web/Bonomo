import { createClient } from "../shims/supabase-server";
import type { MyData, MyTask } from "./my-tasks";
import { getWorkspacePeople, mapTask, must, TASK_COLUMNS } from "./tasks";
import type { Status, StatusCategory } from "./tasks-logic";

const PAGE = 1000;
const MAX_PAGES = 5;

export type FolderData = MyData & { listOrder: Array<{ id: string; name: string }> };

/** Todas as tarefas (sem subtarefas) das listas de uma pasta, com os status reais de cada lista. */
export async function getFolderData(workspaceId: string, folderId: string): Promise<FolderData> {
  const supabase = await createClient();

  const lists = must(
    await supabase
      .from("ot_lists")
      .select("id, name, spaces:ot_spaces!inner(name, color)")
      .eq("workspace_id", workspaceId)
      .eq("folder_id", folderId)
      .is("archived_at", null)
      .order("position"),
    "listas da pasta",
  );
  const listRows = (lists ?? []) as unknown as Array<{ id: string; name: string; spaces: { name: string; color: string } }>;
  const meta = new Map(listRows.map((l) => [l.id, l]));
  const listIds = listRows.map((l) => l.id);

  const tasks: MyTask[] = [];
  if (listIds.length) {
    for (let page = 0; page < MAX_PAGES; page++) {
      const from = page * PAGE;
      const data = must(
        await supabase
          .from("ot_tasks")
          .select(TASK_COLUMNS)
          .in("list_id", listIds)
          .is("parent_id", null)
          .order("position")
          .order("id")
          .range(from, from + PAGE - 1),
        "tarefas da pasta",
      );
      const rows = (data ?? []) as unknown as Array<Record<string, unknown>>;
      for (const r of rows) {
        const t = mapTask(r as never);
        const l = meta.get(t.listId);
        tasks.push({ ...t, listName: l?.name ?? "", spaceName: l?.spaces.name ?? "", spaceColor: l?.spaces.color ?? "gray" });
      }
      if (rows.length < PAGE) break;
    }
  }

  const statusesByList: Record<string, Status[]> = {};
  if (listIds.length) {
    const data = must(await supabase.from("ot_statuses").select("id, list_id, name, color, category, position").in("list_id", listIds).order("position"), "etapas");
    for (const s of data ?? []) {
      (statusesByList[s.list_id as string] ??= []).push({
        id: s.id as string,
        listId: s.list_id as string,
        name: s.name as string,
        color: s.color as string,
        category: s.category as StatusCategory,
        position: s.position as number,
      });
    }
  }

  return { tasks, statusesByList, people: await getWorkspacePeople(workspaceId), listOrder: listRows.map((l) => ({ id: l.id, name: l.name })) };
}

export type ListStat = { listId: string; todo: number; doing: number; done: number; overdue: number };
export type WorkloadRow = { userId: string; open: number; overdue: number };

/** Números do setor (Espaço): por lista, em 3 grupos de status; e carga por pessoa. */
export async function getSpaceStats(spaceId: string): Promise<{ stats: Map<string, ListStat>; workload: WorkloadRow[] }> {
  const supabase = await createClient();
  const [a, b] = await Promise.all([supabase.rpc("ot_space_list_stats", { p_space: spaceId }), supabase.rpc("ot_space_workload", { p_space: spaceId })]);
  const stats = new Map<string, ListStat>();
  for (const r of (a.data ?? []) as Array<{ list_id: string; category: StatusCategory; total: number; overdue: number }>) {
    const s = stats.get(r.list_id) ?? { listId: r.list_id, todo: 0, doing: 0, done: 0, overdue: 0 };
    s[r.category] += Number(r.total);
    s.overdue += Number(r.overdue);
    stats.set(r.list_id, s);
  }
  const workload = ((b.data ?? []) as Array<{ user_id: string; open_count: number; overdue: number }>).map((r) => ({
    userId: r.user_id,
    open: Number(r.open_count),
    overdue: Number(r.overdue),
  }));
  return { stats, workload };
}
