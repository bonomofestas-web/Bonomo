import { format, startOfDay } from "date-fns";
import { createClient } from "../shims/supabase-server";
import { getWorkspacePeople } from "./tasks";
import type { Person } from "./tasks-logic";
import type { ListKind } from "./tree-utils";

export type HomeTask = { id: string; title: string; listId: string; listName: string; dueAt: string };
export type Campaign = {
  id: string;
  name: string;
  kind: ListKind;
  startsOn: string | null;
  endsOn: string | null;
  spaceName: string;
  spaceColor: string;
  total: number;
  done: number;
  overdue: number;
};

export type HomeStats = {
  total: number;
  byCategory: { todo: number; doing: number; done: number };
  overdue: number;
  dueNext7: number;
  doneLast7: number;
  unassigned: number;
  workload: Array<{ person: Person | null; userId: string; open: number; overdue: number }>;
  campaigns: Campaign[];
  overdueList: HomeTask[];
  upcoming: HomeTask[];
};

type RawTask = { id: string; title: string; list_id: string; list_name: string; due_at: string };

const toTask = (t: RawTask): HomeTask => ({ id: t.id, title: t.title, listId: t.list_id, listName: t.list_name, dueAt: new Date(t.due_at).toISOString() });

export async function getHomeStats(workspaceId: string): Promise<HomeStats> {
  const supabase = await createClient();
  const now = new Date();
  const { data, error } = await supabase.rpc("ot_workspace_stats", {
    p_ws: workspaceId,
    p_today: startOfDay(now).toISOString(),
    p_now: now.toISOString(),
    p_date: format(now, "yyyy-MM-dd"),
  });
  if (error || !data) throw new Error(error?.message ?? "Não foi possível carregar os indicadores");

  const people = await getWorkspacePeople(workspaceId);
  const s = data as Record<string, unknown>;
  const cat = (s.byCategory ?? {}) as Record<string, number>;

  return {
    total: Number(s.total ?? 0),
    byCategory: { todo: cat.todo ?? 0, doing: cat.doing ?? 0, done: cat.done ?? 0 },
    overdue: Number(s.overdue ?? 0),
    dueNext7: Number(s.dueNext7 ?? 0),
    doneLast7: Number(s.doneLast7 ?? 0),
    unassigned: Number(s.unassigned ?? 0),
    workload: ((s.workload ?? []) as Array<{ user_id: string; open: number; overdue: number }>).map((w) => ({
      userId: w.user_id,
      person: people.find((p) => p.id === w.user_id) ?? null,
      open: Number(w.open),
      overdue: Number(w.overdue),
    })),
    campaigns: ((s.campaigns ?? []) as Array<Record<string, unknown>>).map((c) => ({
      id: c.id as string,
      name: c.name as string,
      kind: c.kind as ListKind,
      startsOn: (c.starts_on as string | null) ?? null,
      endsOn: (c.ends_on as string | null) ?? null,
      spaceName: c.space_name as string,
      spaceColor: c.space_color as string,
      total: Number(c.total),
      done: Number(c.done),
      overdue: Number(c.overdue),
    })),
    overdueList: ((s.overdueList ?? []) as RawTask[]).map(toTask),
    upcoming: ((s.upcoming ?? []) as RawTask[]).map(toTask),
  };
}
