import { PanelLeftOpen } from "lucide-react";
import React, { useEffect, useState, type ReactNode } from "react";
import { IconButton } from "../../ux-repositorio/button";
import { useHotkey } from "../../ux-repositorio/hotkeys";
import { Sidebar, type SidebarProps } from "./sidebar";

export function AppShell({
  children,
  spaces,
  overlay,
  ...sidebar
}: Omit<SidebarProps, "onCollapse"> & { children: ReactNode; spaces?: ReactNode; overlay?: ReactNode }) {
  const [open, setOpen] = useState(true);
  // Largura do menu de Projetos: ajustável arrastando a borda (lembrada por navegador)
  const [width, setWidth] = useState<number>(() => {
    // F5: padrão mais estreito (o portal já tem o próprio menu ao lado)
    try { const v = Number(localStorage.getItem("f5_ot_sidebar_width")); return v >= 260 && v <= 560 ? v : 290; } catch { return 290; }
  });
  // Menu recolhido: passar o mouse na borda esquerda abre uma visão rápida dos espaços, pastas e listas
  const [peek, setPeek] = useState(false);
  useHotkey("[", () => setOpen((o) => !o));

  const startResize = (e: React.PointerEvent) => {
    e.preventDefault();
    const startX = e.clientX;
    const startW = width;
    const move = (ev: PointerEvent) => setWidth(Math.max(260, Math.min(560, startW + ev.clientX - startX)));
    const up = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      setWidth((w) => { try { localStorage.setItem("f5_ot_sidebar_width", String(w)); } catch { /* ignore */ } return w; });
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
  };
  useEffect(() => {
    // Telas estreitas começam com o menu recolhido.
    if (window.matchMedia("(max-width: 767px)").matches) setOpen(false); // eslint-disable-line react-hooks/set-state-in-effect
  }, []);

  return (
    <div className="relative flex h-full overflow-hidden bg-app">
      {open && (
        <div className="relative flex shrink-0">
          <Sidebar {...sidebar} onCollapse={() => setOpen(false)} spaces={spaces} width={width} />
          <div
            role="separator"
            aria-label="Ajustar largura do menu"
            onPointerDown={startResize}
            onDoubleClick={() => { setWidth(290); try { localStorage.setItem("f5_ot_sidebar_width", "290"); } catch { /* ignore */ } }}
            style={{ position: "absolute", top: 0, right: -3, bottom: 0, width: 6, cursor: "col-resize", zIndex: 5 }}
          />
        </div>
      )}
      {!open && (
        <div
          onMouseEnter={() => setPeek(true)}
          onMouseLeave={() => setPeek(false)}
          style={{ position: "absolute", top: 0, bottom: 0, left: 0, zIndex: 30, width: peek ? width : 14 }}
        >
          {peek && <Sidebar {...sidebar} onCollapse={() => setPeek(false)} spaces={spaces} width={width} floating />}
        </div>
      )}
      <div className="relative flex min-w-0 flex-1 flex-col">
        {!open && (
          <IconButton
            label="Abrir menu lateral ( [ )"
            variant="secondary"
            className="absolute top-2.5 left-4 z-20"
            onClick={() => setOpen(true)}
          >
            <PanelLeftOpen size={16} />
          </IconButton>
        )}
        <main className="min-h-0 flex-1 overflow-auto">{children}</main>
      </div>
      {overlay}
    </div>
  );
}

/** Esqueleto mostrado enquanto o workspace carrega. */
export function ShellSkeleton() {
  return (
    <div className="flex h-full bg-app">
      <aside className="hidden w-64 shrink-0 space-y-3 border-r border-line bg-surface p-3 md:block">
        <div className="h-9 animate-pulse rounded-lg bg-surface-3" />
        <div className="h-8 animate-pulse rounded-lg bg-surface-2" />
        {Array.from({ length: 6 }, (_, i) => (
          <div key={i} className="h-7 animate-pulse rounded-md bg-surface-2" />
        ))}
      </aside>
      <div className="flex-1 p-6">
        <div className="h-8 w-56 animate-pulse rounded-md bg-surface-3" />
      </div>
    </div>
  );
}
