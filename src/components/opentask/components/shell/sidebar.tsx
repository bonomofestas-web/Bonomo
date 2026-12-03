import { Archive, Info, KanbanSquare, PanelLeftClose, Repeat } from "lucide-react";
import Link from "../../shims/next-link";
import { usePathname } from "../../shims/next-navigation";
import type { ReactNode } from "react";
import type { CurrentUser } from "../../lib/auth";
import { canEdit, type WorkspaceSummary } from "../../lib/roles";
import { IconButton } from "../../ux-repositorio/button";
import { cn } from "../../ux-repositorio/cn";

export type SidebarProps = {
  workspace: WorkspaceSummary;
  workspaces: WorkspaceSummary[];
  user: CurrentUser;
  onCollapse: () => void;
  spaces?: ReactNode;
  /** F5: menu travado aberto (menu inteligente do sistema ligado); o texto explica o motivo */
  lockedReason?: string;
};

function NavLink({ href, icon, children, exact }: { href: string; icon: ReactNode; children: ReactNode; exact?: boolean }) {
  const pathname = usePathname();
  const active = exact ? pathname === href : pathname === href || pathname.startsWith(`${href}/`);
  return (
    <Link
      href={href}
      aria-current={active ? "page" : undefined}
      className={cn(
        "flex h-8 items-center gap-2.5 rounded-lg px-2 text-sm transition-colors",
        active ? "bg-accent-soft font-bold text-accent" : "font-medium text-ink-2 hover:bg-surface-2 hover:text-ink",
      )}
    >
      <span className="grid size-4 place-items-center">{icon}</span>
      {children}
    </Link>
  );
}

// F5 (Projetos): um workspace por Master com espaços por unidade. Início, Meu dia e Minhas tarefas vivem na Home
// do portal ("Meus afazeres" > Marketing); notificações na central do portal; usuário no menu do portal; contas do
// Google Drive em Diretoria (Master).
export function Sidebar({ workspace, onCollapse, spaces, lockedReason, width = 290, floating = false }: SidebarProps & { width?: number; floating?: boolean }) {
  const base = `/w/${workspace.id}`;

  return (
    <aside
      className="flex shrink-0 flex-col border-r border-line bg-surface"
      style={floating
        ? { width, position: 'absolute', top: 0, bottom: 0, left: 0, zIndex: 40, boxShadow: 'var(--shadow-pop)', borderRadius: '0 18px 18px 0' }
        : { width }}
    >
      <div className="flex items-center gap-1 p-2">
        <Link href={base} className="flex h-9 min-w-0 flex-1 items-center gap-2 rounded-xl px-1.5 hover:bg-surface-2" title="Visão geral de Projetos">
          <span className="grid size-7 shrink-0 place-items-center rounded-lg bg-accent-soft text-accent">
            <KanbanSquare size={15} />
          </span>
          <span className="min-w-0 flex-1 truncate text-[15px] font-extrabold tracking-[-0.01em]">Projetos</span>
        </Link>
        {lockedReason ? (
          <span title={lockedReason} aria-label={lockedReason} className="grid size-7 shrink-0 cursor-help place-items-center rounded-lg text-ink-3 hover:bg-surface-2 hover:text-ink">
            <Info size={15} />
          </span>
        ) : (
          <IconButton label="Recolher menu ( [ )" size="sm" onClick={onCollapse}>
            <PanelLeftClose size={16} />
          </IconButton>
        )}
      </div>


      <div className="mt-1 min-h-0 flex-1 overflow-auto px-2">{spaces}</div>

      <div className="space-y-0.5 border-t border-line p-2">
        <NavLink href={`${base}/routines`} icon={<Repeat size={16} />}>
          Rotinas
        </NavLink>
        {canEdit(workspace.role) && (
          <NavLink href={`${base}/archive`} icon={<Archive size={16} />}>
            Arquivados
          </NavLink>
        )}
      </div>
    </aside>
  );
}
