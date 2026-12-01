// F5: barra de busca do topo do portal quando a aba Projetos está aberta. Busca só dentro de Projetos
// (tarefas, listas, pastas e espaços das unidades do usuário) e mostra os resultados logo abaixo.
import React, { useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { CheckCircle2, Circle, FolderClosed, LayoutGrid, List as ListIcon, Loader2, Search, X } from "lucide-react";
import { searchBridge } from "../../lib/search-bridge";
import { searchStructureAction, searchTasksAction, type SearchHit, type StructureHit } from "../../routes/search-actions";

type Item =
  | { key: string; group: "Tarefas"; title: string; context: string; done: boolean; href: (ws: string) => string }
  | { key: string; group: "Listas" | "Pastas" | "Espaços"; title: string; context: string; kind: StructureHit["kind"]; href: (ws: string) => string };

const GROUP_OF: Record<StructureHit["kind"], "Listas" | "Pastas" | "Espaços"> = { list: "Listas", folder: "Pastas", space: "Espaços" };
const PATH_OF: Record<StructureHit["kind"], string> = { list: "l", folder: "f", space: "s" };

export function ProjectsHeaderSearch() {
  const bridge = useSyncExternalStore(searchBridge.subscribe, searchBridge.get, searchBridge.get);
  const [q, setQ] = useState("");
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [results, setResults] = useState<{ q: string; tasks: SearchHit[]; structure: StructureHit[] }>({ q: "", tasks: [], structure: [] });
  const [active, setActive] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const boxRef = useRef<HTMLDivElement>(null);
  const ws = bridge?.workspaceId ?? null;

  // Ctrl K (e o atalho do módulo) focam esta barra
  useEffect(() => {
    const focus = () => {
      inputRef.current?.focus();
      inputRef.current?.select();
      setOpen(true);
    };
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        focus();
      }
    };
    window.addEventListener("keydown", onKey);
    window.addEventListener("opentask:focus-search", focus);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("opentask:focus-search", focus);
    };
  }, []);

  // fecha ao clicar fora
  useEffect(() => {
    const onDown = (e: MouseEvent) => {
      if (boxRef.current && !boxRef.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", onDown);
    return () => document.removeEventListener("mousedown", onDown);
  }, []);

  // busca com atraso curto
  useEffect(() => {
    const term = q.trim();
    if (!ws || term.length < 2) {
      setResults({ q: term, tasks: [], structure: [] });
      setLoading(false);
      return;
    }
    setLoading(true);
    const t = setTimeout(() => {
      void Promise.all([searchTasksAction(ws, term), searchStructureAction(ws, term)]).then(([tasks, structure]) => {
        setResults({ q: term, tasks, structure });
        setLoading(false);
        setActive(0);
      });
    }, 250);
    return () => clearTimeout(t);
  }, [q, ws]);

  const items = useMemo<Item[]>(() => {
    const tasks: Item[] = results.tasks.map((t) => ({
      key: `t-${t.id}`,
      group: "Tarefas",
      title: t.title,
      context: `${t.spaceName} / ${t.listName}`,
      done: t.done,
      href: (w) => `/w/${w}/l/${t.listId}?task=${t.id}`,
    }));
    const structure: Item[] = results.structure.map((s) => ({
      key: `${s.kind}-${s.id}`,
      group: GROUP_OF[s.kind],
      title: s.name,
      context: s.context,
      kind: s.kind,
      href: (w) => `/w/${w}/${PATH_OF[s.kind]}/${s.id}`,
    }));
    return [...tasks, ...structure];
  }, [results]);

  const go = (it: Item) => {
    if (!bridge) return;
    bridge.navigate(it.href(bridge.workspaceId));
    setOpen(false);
    inputRef.current?.blur();
  };

  const onKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setActive((a) => (items.length ? (a + 1) % items.length : 0));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setActive((a) => (items.length ? (a - 1 + items.length) % items.length : 0));
    } else if (e.key === "Enter") {
      e.preventDefault();
      if (items[active]) go(items[active]);
    } else if (e.key === "Escape") {
      setOpen(false);
      inputRef.current?.blur();
    }
  };

  const term = q.trim();
  const showPanel = open && term.length >= 2;
  let lastGroup = "";

  const iconOf = (it: Item) =>
    it.group === "Tarefas" ? (
      it.done ? <CheckCircle2 size={14} style={{ color: "var(--adm-green, #10B981)" }} /> : <Circle size={14} style={{ color: "var(--adm-text-muted)" }} />
    ) : it.kind === "list" ? (
      <ListIcon size={14} style={{ color: "var(--adm-text-muted)" }} />
    ) : it.kind === "folder" ? (
      <FolderClosed size={14} style={{ color: "var(--adm-text-muted)" }} />
    ) : (
      <LayoutGrid size={14} style={{ color: "var(--adm-text-muted)" }} />
    );

  return (
    <div ref={boxRef} style={{ position: "relative", width: "100%", minWidth: 0, maxWidth: "340px", boxSizing: "border-box" }}>
      <div
        style={{
          display: "flex",
          alignItems: "center",
          gap: 6,
          background: "var(--adm-bg-input, var(--adm-bg-card))",
          border: `1.5px solid ${open ? "var(--adm-accent)" : "var(--adm-border)"}`,
          borderRadius: 8,
          padding: "5px 10px",
          boxShadow: open ? "0 0 12px rgba(20, 169, 215, 0.25)" : "none",
          transition: "border-color 0.15s ease, box-shadow 0.15s ease",
        }}
      >
        <Search size={15} color="var(--adm-accent)" style={{ flexShrink: 0 }} />
        <input
          ref={inputRef}
          type="text"
          value={q}
          onChange={(e) => {
            setQ(e.target.value);
            setOpen(true);
          }}
          onFocus={() => setOpen(true)}
          onKeyDown={onKeyDown}
          placeholder="Buscar em Projetos..."
          aria-label="Buscar em Projetos"
          style={{
            flex: 1,
            minWidth: 0,
            background: "transparent",
            border: "none",
            outline: "none",
            color: "var(--adm-text-title)",
            fontSize: "0.80rem",
            fontWeight: 600,
            fontFamily: "inherit",
          }}
        />
        {loading ? (
          <Loader2 size={14} className="animate-spin" style={{ color: "var(--adm-text-muted)", flexShrink: 0 }} />
        ) : q ? (
          <button type="button" aria-label="Limpar busca" onClick={() => setQ("")} style={{ border: "none", background: "transparent", padding: 0, cursor: "pointer", color: "var(--adm-text-muted)", display: "grid" }}>
            <X size={14} />
          </button>
        ) : (
          <span style={{ fontSize: "0.66rem", fontWeight: 700, color: "var(--adm-text-muted)", border: "1px solid var(--adm-border)", borderRadius: 6, padding: "1px 5px", flexShrink: 0 }}>Ctrl K</span>
        )}
      </div>

      {showPanel && (
        <div
          role="listbox"
          aria-label="Resultados em Projetos"
          style={{
            position: "absolute",
            top: "calc(100% + 6px)",
            left: 0,
            right: 0,
            minWidth: 320,
            maxHeight: 420,
            overflowY: "auto",
            background: "var(--adm-bg-elevated, var(--adm-bg-card))",
            border: "1px solid var(--adm-border)",
            borderRadius: 14,
            boxShadow: "0 12px 32px rgba(0,0,0,0.18)",
            padding: 6,
            zIndex: 60,
          }}
        >
          {!ws && <div style={{ padding: "10px 12px", fontSize: "0.8rem", color: "var(--adm-text-muted)" }}>Carregando Projetos...</div>}
          {ws && !loading && items.length === 0 && results.q === term && (
            <div style={{ padding: "10px 12px", fontSize: "0.8rem", color: "var(--adm-text-muted)" }}>Nada encontrado para "{term}".</div>
          )}
          {items.map((it, i) => {
            const header = it.group !== lastGroup ? it.group : null;
            lastGroup = it.group;
            return (
              <React.Fragment key={it.key}>
                {header && (
                  <div style={{ padding: "8px 10px 4px", fontSize: "0.64rem", fontWeight: 800, textTransform: "uppercase", letterSpacing: "0.06em", color: "var(--adm-text-muted)" }}>{header}</div>
                )}
                <button
                  type="button"
                  role="option"
                  aria-selected={i === active}
                  onMouseEnter={() => setActive(i)}
                  onClick={() => go(it)}
                  style={{
                    display: "flex",
                    alignItems: "center",
                    gap: 10,
                    width: "100%",
                    textAlign: "left",
                    border: "none",
                    borderRadius: 10,
                    padding: "8px 10px",
                    cursor: "pointer",
                    background: i === active ? "var(--adm-bg-surface, rgba(127,127,140,0.1))" : "transparent",
                  }}
                >
                  {iconOf(it)}
                  <span style={{ flex: 1, minWidth: 0 }}>
                    <span
                      style={{
                        display: "block",
                        fontSize: "0.82rem",
                        fontWeight: 600,
                        color: "var(--adm-text-title)",
                        overflow: "hidden",
                        textOverflow: "ellipsis",
                        whiteSpace: "nowrap",
                        textDecoration: it.group === "Tarefas" && it.done ? "line-through" : undefined,
                      }}
                    >
                      {it.title}
                    </span>
                    {it.context && (
                      <span style={{ display: "block", fontSize: "0.7rem", color: "var(--adm-text-muted)", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{it.context}</span>
                    )}
                  </span>
                </button>
              </React.Fragment>
            );
          })}
        </div>
      )}
    </div>
  );
}
