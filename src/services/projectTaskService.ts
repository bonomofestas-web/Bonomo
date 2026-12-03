import { useCallback, useEffect, useState } from 'react';
import { supabase, isSupabaseConfigured } from '../lib/supabase';

/** Tarefa do módulo Projetos (OpenTask) atribuída ao usuário, resumida para a Home. */
export interface MyProjectTask {
  id: string;
  title: string;
  /** ISO; em tarefas "dia inteiro" representa a data. */
  dueAt: string | null;
  allDay: boolean;
  listName: string;
  spaceName: string;
  venueId: string | null;
  statusName: string;
  statusColor: string;
  statusCategory: 'todo' | 'doing' | 'done';
  /** preenchido quando é uma subtarefa (ela aparece sozinha, com o nome da tarefa principal) */
  parentTitle: string | null;
  parentId: string | null;
  listId: string;
  statusId: string;
}

/** Data local (AAAA-MM-DD) do prazo da tarefa. */
export const projectTaskDueDate = (t: MyProjectTask): string | null => {
  if (!t.dueAt) return null;
  if (t.allDay) return t.dueAt.slice(0, 10);
  const d = new Date(t.dueAt);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

/** Hora local (HH:MM) de tarefas com horário. */
export const projectTaskDueTime = (t: MyProjectTask): string | null => {
  if (!t.dueAt || t.allDay) return null;
  const d = new Date(t.dueAt);
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
};

export const projectTaskService = {
  /**
   * Tarefas abertas atribuídas ao usuário logado. A RLS já limita ao Master e às unidades do usuário
   * com Projetos ativo; tarefas arquivadas e listas arquivadas ficam de fora.
   */
  async listMine(asUserId?: string): Promise<MyProjectTask[]> {
    if (!isSupabaseConfigured) return [];
    // asUserId: "ver como colaborador" (a RLS continua limitando ao que o usuário logado pode ver)
    const { data: uid } = asUserId ? { data: asUserId } : await supabase.rpc('ot_uid');
    if (!uid) return [];
    const { data, error } = await supabase
      .from('ot_task_assignees')
      .select('task_id, tasks:ot_tasks!inner(id, parent_id, list_id, status_id, title, due_at, all_day, completed_at, parent:parent_id(title), status:ot_statuses(name, color, category), lists:ot_lists!inner(name, archived_at, spaces:ot_spaces!inner(name, venue_id)))')
      .eq('user_id', String(uid))
      // abertas + concluídas nos últimos 14 dias
      .or(`completed_at.is.null,completed_at.gte.${new Date(Date.now() - 14 * 86400000).toISOString()}`, { referencedTable: 'tasks' })
      .is('tasks.lists.archived_at', null)
      .limit(1000);
    if (error) {
      console.error('[projectTaskService] listMine:', error.message);
      return [];
    }
    type Row = { tasks: { id: string; parent_id: string | null; list_id: string; status_id: string; title: string; due_at: string | null; all_day: boolean | null; completed_at: string | null; parent: { title: string } | null; status: { name: string; color: string; category: string } | null; lists: { name: string; spaces: { name: string; venue_id: string | null } } } };
    return ((data ?? []) as unknown as Row[]).map(({ tasks: t }) => ({
      id: t.id,
      title: t.title,
      dueAt: t.due_at,
      allDay: Boolean(t.all_day),
      listName: t.lists?.name ?? '',
      spaceName: t.lists?.spaces?.name ?? '',
      venueId: t.lists?.spaces?.venue_id ?? null,
      parentTitle: t.parent?.title ?? null,
      parentId: t.parent_id,
      listId: t.list_id,
      statusId: t.status_id,
      statusName: t.status?.name ?? '',
      statusColor: t.status?.color ?? '#64748B',
      statusCategory: t.completed_at || t.status?.category === 'done' ? 'done' : t.status?.category === 'todo' ? 'todo' : 'doing',
    }));
  },
};

/** Carrega as tarefas de Projetos do usuário quando `enabled` (sem Realtime: recarrega ao focar a janela). */
export function useMyProjectTasks(enabled: boolean, asUserId?: string) {
  const [tasks, setTasks] = useState<MyProjectTask[]>([]);
  const [loading, setLoading] = useState(false);
  const reload = useCallback(async () => {
    if (!enabled) return;
    setLoading(true); // a lista atual continua na tela enquanto recarrega
    setTasks(await projectTaskService.listMine(asUserId));
    setLoading(false);
  }, [enabled, asUserId]);
  useEffect(() => {
    if (!enabled) {
      setTasks([]);
      return;
    }
    void reload();
    const onFocus = () => void reload();
    window.addEventListener('focus', onFocus);
    return () => window.removeEventListener('focus', onFocus);
  }, [enabled, reload]);
  return { tasks, loading, reload };
}
