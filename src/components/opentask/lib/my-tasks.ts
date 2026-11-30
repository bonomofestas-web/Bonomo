import { subDays } from "date-fns";
import { createClient } from "../shims/supabase-server";
import { getWorkspacePeople, mapTask, TASK_COLUMNS } from "./tasks";
import type { Person, Status, StatusCategory, Task } from "./tasks-logic";

export type MyTask = Task & { listName: string; spaceName: string; spaceColor: string };

export type MyData = {
  tasks: MyTask[];
  statusesByList: Record<string, Status[]>;
  people: Person[];
};

const PAGE = 1000;

/**
 * Tarefas atribuídas a uma pessoa em TODAS as listas do workspace:
 * as abertas + as concluídas nos últimos 7 dias.
 */
export async function getMyTasks(workspaceId: string, userId: string): Promise<MyData> {
  const supabase = await createClient();
  const since = subDays(new Date(), 7).toISOString();

  const tasks: MyTask[] = [];
  for (let from = 0; ; from += PAGE) {
    const { data } = await supabase
      .from("ot_task_assignees")
      .select(`task_id, tasks:ot_tasks!inner(${TASK_COLUMNS}, lists:ot_lists!inner(name, archived_at, spaces:ot_spaces!inner(name, color)))`)
      .eq("user_id", userId)
      .eq("workspace_id", workspaceId)
      .is("tasks.lists.archived_at", null)
      .or(`completed_at.is.null,completed_at.gte.${since}`, { referencedTable: "tasks" })
      .order("task_id")
      .range(from, from + PAGE - 1);

    const rows = (data ?? []) as unknown as Array<{ tasks: Record<string, unknown> & { lists: { name: string; spaces: { name: string; color: string } } } }>;
    for (const r of rows) {
      const { lists, ...task } = r.tasks;
      tasks.push({
        ...mapTask(task as never),
        listName: lists.name,
        spaceName: lists.spaces.name,
        spaceColor: lists.spaces.color,
      });
    }
    if (rows.length < PAGE) break;
  }

  const listIds = [...new Set(tasks.map((t) => t.listId))];
  const statusesByList: Record<string, Status[]> = {};
  for (let i = 0; i < listIds.length; i += 200) {
    const { data } = await supabase
      .from("ot_statuses")
      .select("id, list_id, name, color, category, position")
      .in("list_id", listIds.slice(i, i + 200))
      .order("position");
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

  return { tasks, statusesByList, people: await getWorkspacePeople(workspaceId) };
}
