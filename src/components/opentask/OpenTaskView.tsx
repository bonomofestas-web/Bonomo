// Projetos (OpenTask) dentro do F5 System: gerenciador de tarefas e planejamento do Marketing (porte do f5-tasks).
// Espaços por unidade: o Master ativa o módulo por unidade em Diretoria.
// Separado da Central de Tarefas do comercial. Usa o login, a equipe, a central de notificações e o tema do portal.
import { Component, Suspense, useEffect, useMemo, useRef, useState, type ErrorInfo, type ReactNode } from 'react';
import { KanbanSquare, SearchX } from 'lucide-react';
import { supabase } from '../../lib/supabase';
import './opentask-base.css';
import './opentask.css';
import { OpenTaskRouterProvider, readOtHref, useOtRouter } from './shims/router';
import { clearAsyncCache } from './shims/async-render';
import { NotFoundError, RedirectError } from './shims/next-navigation';
import { syncAuthCookie } from './shims/drive-api';
import { resumePendingUploads } from './lib/local-media';
import { linkCommentAttachmentsAction } from './routes/list/panel-actions';
import { ensureWorkspace } from './lib/workspace';
import { ToastProvider } from './ux-repositorio/toast';
import { ShellSkeleton } from './components/shell/app-shell';
import WorkspaceLayout from './routes/layout';
import WorkspaceHome from './routes/home-page';
import ListPage from './routes/list/page';
import FolderPage from './routes/folder-page';
import SpacePage from './routes/space-page';
import MyDayPage from './routes/my-day-page';
import MyTasksRoute from './routes/my-tasks-page';
import ArchivePage from './routes/archive/page';
import RoutinesPage from './routes/routines/page';
import { OtVenueProvider, type OtPerms, type OtVenue } from './lib/venue-context';
import { searchBridge } from './lib/search-bridge';

/* ───────────── Memória entre visitas ─────────────
 * F5: sair e voltar para Projetos não refaz a carga inicial (workspace e permissões ficam em memória
 * enquanto a sessão for do mesmo usuário); a confirmação segue em segundo plano. */
let memo: { uid: string | null; workspaceId?: string | null; perms?: OtPerms } = { uid: null };
void supabase.auth.getSession().then(({ data }) => {
  memo.uid = data.session?.user?.id ?? null;
});
supabase.auth.onAuthStateChange((_e, s) => {
  const uid = s?.user?.id ?? null;
  if (uid !== memo.uid) memo = { uid };
});

/* ───────────── Erros de rota (não encontrado / redirecionamento) ───────────── */
class RouteBoundary extends Component<{ children: ReactNode; onRedirect: (href: string) => void; onRetry?: () => void; resetKey?: string }, { error: Error | null }> {
  state: { error: Error | null } = { error: null };
  componentDidUpdate(prev: { resetKey?: string }) {
    // F5: navegar para outra página limpa o erro (antes o módulo inteiro ficava preso até sair e voltar)
    if (this.state.error && prev.resetKey !== this.props.resetKey) this.setState({ error: null });
  }
  private retry = () => {
    clearAsyncCache();
    this.setState({ error: null });
    this.props.onRetry?.();
  };
  static getDerivedStateFromError(error: Error) {
    return { error };
  }
  componentDidCatch(error: Error, _info: ErrorInfo) {
    if (error instanceof RedirectError) this.props.onRedirect(error.href);
    else if (!(error instanceof NotFoundError)) console.error('[OpenTask]', error);
  }
  render() {
    const { error } = this.state;
    if (!error) return this.props.children;
    if (error instanceof RedirectError) return null;
    const notFound = error instanceof NotFoundError;
    return (
      <div className="mx-auto flex max-w-md flex-col items-center gap-3 px-8 py-20 text-center">
        <span className="grid size-12 place-items-center rounded-2xl bg-surface-2 text-ink-3"><SearchX size={22} /></span>
        <h2 className="text-lg font-semibold">{notFound ? 'Não encontramos esta página' : 'Algo deu errado'}</h2>
        <p className="text-sm text-ink-2">
          {notFound ? 'O item pode ter sido arquivado, excluído ou não pertence às suas unidades.' : 'Pode ter sido uma falha de conexão. Tente de novo; se continuar, avise o suporte.'}
        </p>
        {!notFound && (
          <button type="button" onClick={this.retry} className="ot-grad mt-1 rounded-[10px] px-5 py-2 text-[13px] font-extrabold transition-all">
            Tentar de novo
          </button>
        )}
      </div>
    );
  }
}

/* ───────────── Rotas do OpenTask ───────────── */
function RouteOutlet() {
  const r = useOtRouter();
  const parts = r.pathname.split('/').filter(Boolean); // ["w", ws, ...]
  const ws = parts[1] ?? '';
  const [section, id] = [parts[2], parts[3]];
  const key = r.pathname;
  const params = useMemo(() => Promise.resolve({ workspaceId: ws, listId: id ?? '', folderId: id ?? '', spaceId: id ?? '' }), [ws, id]);

  let page: ReactNode;
  if (!section) page = <WorkspaceHome params={params} />;
  else if (section === 'l' && id) page = <ListPage params={params} />;
  else if (section === 'f' && id) page = <FolderPage params={params} />;
  else if (section === 's' && id) page = <SpacePage params={params} />;
  else if (section === 'my-day') page = <MyDayPage params={params} />;
  else if (section === 'my-tasks') page = <MyTasksRoute params={params} />;
  else if (section === 'archive') page = <ArchivePage params={params} />;
  else if (section === 'routines') page = <RoutinesPage params={params} />;
  else page = <WorkspaceHome params={params} />;

  return (
    <RouteBoundary key={key} onRedirect={(href) => r.navigate(href, true)} onRetry={r.refresh}>
      {page}
    </RouteBoundary>
  );
}

function Workspace({ workspaceId }: { workspaceId: string }) {
  const r = useOtRouter();
  const params = useMemo(() => Promise.resolve({ workspaceId }), [workspaceId]);
  return (
    <RouteBoundary onRedirect={(href) => r.navigate(href, true)} onRetry={r.refresh} resetKey={r.pathname}>
      <WorkspaceLayout params={params}>
        <RouteOutlet />
      </WorkspaceLayout>
    </RouteBoundary>
  );
}

/** F5: liga a barra de busca do topo do portal ao roteador do módulo enquanto ele está aberto. */
function SearchBridgeRegistrar({ workspaceId }: { workspaceId: string }) {
  const r = useOtRouter();
  const navigateRef = useRef(r.navigate);
  navigateRef.current = r.navigate;
  useEffect(() => {
    searchBridge.set({ workspaceId, navigate: (href) => navigateRef.current(href) });
    return () => searchBridge.set(null);
  }, [workspaceId]);
  return null;
}

/** Abre a tarefa vinda de uma notificação (central do F5). */
function TaskOpener({ workspaceId, taskId, onDone }: { workspaceId: string; taskId?: string | null; onDone?: () => void }) {
  const r = useOtRouter();
  useEffect(() => {
    if (!taskId) return;
    let cancelled = false;
    void supabase
      .from('ot_tasks')
      .select('id, list_id')
      .eq('id', taskId)
      .maybeSingle()
      .then(({ data }) => {
        if (cancelled) return;
        if (data?.list_id) r.navigate(`/w/${workspaceId}/l/${data.list_id}?task=${data.id}`);
        onDone?.();
      });
    return () => { cancelled = true; };
  }, [taskId]); // eslint-disable-line react-hooks/exhaustive-deps
  return null;
}

type OpenTaskViewProps = {
  openTaskId?: string | null;
  onTaskOpened?: () => void;
  /** Unidades do usuário com Projetos ativo. */
  venues: OtVenue[];
  activeVenueId: string | null;
  /** Master: mostra o atalho para Diretoria quando nenhuma unidade está ativa. */
  isMaster?: boolean;
  onOpenDirectorate?: () => void;
};

export default function OpenTaskView({ openTaskId, onTaskOpened, venues, activeVenueId, isMaster, onOpenDirectorate }: OpenTaskViewProps) {
  // F5: sem permissão até a resposta chegar (antes começava com tudo liberado e ficava assim se a consulta falhasse)
  const [perms, setPerms] = useState<OtPerms | undefined>(memo.perms);
  // permissões do usuário (membro do Marketing segue a configuração de Aplicativos > Projetos > Equipe)
  useEffect(() => {
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const load = (tries: number) => {
      void supabase.rpc('ot_my_permissions').then(({ data, error }) => {
        if (cancelled) return;
        if (!error && data && typeof data === 'object') {
          const d = data as Partial<OtPerms>;
          const next = { tasks_create: d.tasks_create !== false, tasks_delete: d.tasks_delete !== false, structure: d.structure !== false };
          memo.perms = next;
          setPerms((cur) => (cur && cur.tasks_create === next.tasks_create && cur.tasks_delete === next.tasks_delete && cur.structure === next.structure ? cur : next));
        } else if (tries < 3) {
          timer = setTimeout(() => load(tries + 1), 2000 * (tries + 1));
        }
      });
    };
    load(0);
    return () => { cancelled = true; if (timer) clearTimeout(timer); };
  }, []);
  const venueState = useMemo(() => ({ venues, activeVenueId, perms }), [venues, activeVenueId, perms]);
  const [workspaceId, setWorkspaceId] = useState<string | null | undefined>(memo.workspaceId);

  // token da sessão num cookie de /api: imagens/vídeos do Drive (/api/files/<id>) e conexão OAuth
  useEffect(() => {
    void supabase.auth.getSession().then(({ data }) => syncAuthCookie(data.session?.access_token ?? null));
    const { data: sub } = supabase.auth.onAuthStateChange((_e, s) => syncAuthCookie(s?.access_token ?? null));
    return () => sub.subscription.unsubscribe();
  }, []);

  const [loadError, setLoadError] = useState(false);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let cancelled = false;
    ensureWorkspace().then((id) => {
      if (cancelled) return;
      setLoadError(false);
      memo.workspaceId = id;
      setWorkspaceId(id);
      // imagens que ficaram na fila (aba fechada no meio do envio) sobem agora
      if (id) void resumePendingUploads(linkCommentAttachmentsAction);
    }, () => {
      if (!cancelled) setLoadError(true);
    });
    return () => { cancelled = true; };
  }, [attempt]);

  const initialHref = useMemo(() => {
    if (!workspaceId) return '';
    const fromUrl = readOtHref();
    return fromUrl && fromUrl.startsWith(`/w/${workspaceId}`) ? fromUrl : `/w/${workspaceId}`;
  }, [workspaceId]);

  return (
    <div className="ot-root">
      {venues.length === 0 ? (
        <div className="mx-auto flex max-w-md flex-col items-center gap-3 px-8 py-20 text-center">
          <span className="grid size-12 place-items-center rounded-2xl bg-surface-2 text-ink-3"><KanbanSquare size={22} /></span>
          <h2 className="text-lg font-semibold">Projetos não está ativo</h2>
          <p className="text-sm text-ink-2">
            {isMaster ? 'Ative o Projetos nas unidades em Diretoria > Aplicativos.' : 'Nenhuma das suas unidades está com Projetos ativo. Fale com o Master da conta.'}
          </p>
          {isMaster && onOpenDirectorate && (
            <button type="button" onClick={onOpenDirectorate} className="ot-grad mt-1 rounded-[10px] px-5 py-2 text-[13px] font-extrabold transition-all">
              Abrir Aplicativos
            </button>
          )}
        </div>
      ) : loadError && !workspaceId ? (
        <div className="mx-auto flex max-w-md flex-col items-center gap-3 px-8 py-20 text-center">
          <span className="grid size-12 place-items-center rounded-2xl bg-surface-2 text-ink-3"><KanbanSquare size={22} /></span>
          <h2 className="text-lg font-semibold">Não foi possível carregar Projetos</h2>
          <p className="text-sm text-ink-2">Pode ter sido uma falha de conexão.</p>
          <button type="button" onClick={() => { setLoadError(false); setAttempt((a) => a + 1); }} className="ot-grad mt-1 rounded-[10px] px-5 py-2 text-[13px] font-extrabold transition-all">
            Tentar de novo
          </button>
        </div>
      ) : workspaceId === undefined ? (
        <ShellSkeleton />
      ) : workspaceId === null ? (
        <div className="mx-auto flex max-w-md flex-col items-center gap-3 px-8 py-20 text-center">
          <span className="grid size-12 place-items-center rounded-2xl bg-surface-2 text-ink-3"><KanbanSquare size={22} /></span>
          <h2 className="text-lg font-semibold">Projetos indisponível</h2>
          <p className="text-sm text-ink-2">Projetos é do setor de Marketing e da gestão. Peça acesso ao responsável pela sua equipe.</p>
        </div>
      ) : (
        <OtVenueProvider value={venueState}>
        <ToastProvider>
          <OpenTaskRouterProvider initialHref={initialHref}>
            <TaskOpener workspaceId={workspaceId} taskId={openTaskId} onDone={onTaskOpened} />
            <SearchBridgeRegistrar workspaceId={workspaceId} />
            <Suspense fallback={<ShellSkeleton />}>
              <Workspace workspaceId={workspaceId} />
            </Suspense>
          </OpenTaskRouterProvider>
        </ToastProvider>
        </OtVenueProvider>
      )}
    </div>
  );
}
