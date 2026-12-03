// F5: a tarefa de Projetos num pop-up, fora do módulo (ex.: tela inicial). É o MESMO painel de Projetos.
import { KanbanSquare } from 'lucide-react';
import { useEffect, useState } from 'react';
import { supabase } from '../../lib/supabase';
import './opentask-base.css';
import './opentask.css';
import { TaskPanel } from './components/task/task-panel';
import { TasksStoreProvider } from './components/views/tasks-store';
import { MoveTasksDialog } from './components/task/move-tasks-dialog';
import { requireUser } from './lib/auth';
import { canEdit, canManage, type Role } from './lib/roles';
import { getListData, getStorageProvider, type ListData } from './lib/tasks';
import { OtVenueProvider, type OtPerms, type OtVenue } from './lib/venue-context';
import { ensureWorkspace, requireWorkspace } from './lib/workspace';
import { syncAuthCookie } from './shims/drive-api';
import { OpenTaskRouterProvider } from './shims/router';
import { ToastProvider } from './ux-repositorio/toast';

type Loaded = { ws: string; role: Role; userId: string; data: ListData; storage: 'supabase' | 'google-drive' | 'none'; perms?: OtPerms };

export default function TaskPopup({ taskId, venues, onClose, onGoToProject }: { taskId: string; venues: OtVenue[]; onClose: () => void; onGoToProject: (taskId: string) => void }) {
  const [state, setState] = useState<Loaded | null>(null);
  const [current, setCurrent] = useState(taskId);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let alive = true;
    void (async () => {
      const { data: session } = await supabase.auth.getSession();
      syncAuthCookie(session.session?.access_token ?? null);
      const ws = await ensureWorkspace();
      const { data: row } = await supabase.from('ot_tasks').select('list_id').eq('id', taskId).maybeSingle();
      if (!ws || !row) throw new Error('sem acesso');
      const [data, user, workspace, storage, perms] = await Promise.all([
        getListData(ws, row.list_id as string), requireUser(), requireWorkspace(ws), getStorageProvider(ws, row.list_id as string), supabase.rpc('ot_my_permissions'),
      ]);
      if (!data) throw new Error('lista');
      if (alive) setState({ ws, role: workspace.role, userId: user.id, data, storage, perms: (perms.data as OtPerms | null) ?? undefined });
    })().catch(() => alive && setFailed(true));
    return () => { alive = false; };
  }, [taskId]);

  if (failed || !state) {
    return (
      <div onClick={onClose} style={{ position: 'fixed', inset: 0, zIndex: 2000, background: 'rgba(0,0,0,0.5)', display: 'grid', placeItems: 'center' }}>
        <div style={{ background: 'var(--adm-bg-card)', color: 'var(--adm-text-title)', padding: '18px 24px', borderRadius: 14, fontSize: '0.85rem' }}>
          {failed ? 'Não foi possível abrir esta tarefa. Clique para fechar.' : 'Abrindo tarefa...'}
        </div>
      </div>
    );
  }

  return (
    <OtVenueProvider value={{ venues, activeVenueId: null, perms: state.perms }}>
      <ToastProvider>
        <OpenTaskRouterProvider initialHref={`/w/${state.ws}`}>
          <TasksStoreProvider workspaceId={state.ws} data={state.data}>
            <TaskPanel
              taskId={current}
              workspaceId={state.ws}
              currentUserId={state.userId}
              editable={canEdit(state.role)}
              canModerate={canManage(state.role)}
              storageProvider={state.storage}
              onClose={onClose}
              onOpenTask={setCurrent}
              headerExtra={
                <button type="button" onClick={() => onGoToProject(current)} className="inline-flex h-8 shrink-0 items-center gap-1.5 rounded-ui border border-line px-2.5 text-xs font-semibold text-ink-2 hover:bg-surface-2 hover:text-ink">
                  <KanbanSquare size={14} /> Ver no projeto
                </button>
              }
            />
            <MoveTasksDialog />
          </TasksStoreProvider>
        </OpenTaskRouterProvider>
      </ToastProvider>
    </OtVenueProvider>
  );
}
