import { FloatingFocusManager, FloatingOverlay, FloatingPortal, useDismiss, useFloating, useInteractions, useRole } from "@floating-ui/react";
import { Search } from "lucide-react";
import { useEffect, useId, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { cn } from "./cn";
import { Kbd } from "./display";
import { normalize } from "./select";

export type Command = {
  id: string;
  label: string;
  group?: string;
  icon?: ReactNode;
  hint?: string;
  keywords?: string;
  run: () => void;
};

/** Paleta de comandos (Ctrl+K): busca difusa, grupos, teclado. */
export function CommandPalette({
  open,
  onOpenChange,
  commands,
  placeholder = "Buscar tarefas, listas, comandos…",
  onQueryChange,
  loading,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  commands: Command[];
  placeholder?: string;
  /** Para buscas no servidor: avisa quando a pessoa digita. */
  onQueryChange?: (q: string) => void;
  loading?: boolean;
}) {
  const { refs, context } = useFloating({ open, onOpenChange });
  const dismiss = useDismiss(context, { outsidePressEvent: "mousedown" });
  const role = useRole(context, { role: "dialog" });
  const { getFloatingProps } = useInteractions([dismiss, role]);

  if (!open) return null;
  return (
    <FloatingPortal>
      <FloatingOverlay lockScroll className="z-[2080] grid place-items-start justify-items-center bg-[var(--ot-overlay)] backdrop-blur-[6px] p-4 pt-[14vh] animate-fade">
        <FloatingFocusManager context={context}>
          <div
            ref={refs.setFloating}
            {...getFloatingProps()}
            aria-label="Paleta de comandos"
            className="w-full max-w-xl overflow-hidden rounded-2xl border border-line bg-surface shadow-pop animate-pop outline-none"
          >
            <PaletteBody
              commands={commands}
              placeholder={placeholder}
              onQueryChange={onQueryChange}
              loading={loading}
              onClose={() => onOpenChange(false)}
            />
          </div>
        </FloatingFocusManager>
      </FloatingOverlay>
    </FloatingPortal>
  );
}

function PaletteBody({
  commands,
  placeholder,
  onQueryChange,
  loading,
  onClose,
}: {
  commands: Command[];
  placeholder: string;
  onQueryChange?: (q: string) => void;
  loading?: boolean;
  onClose: () => void;
}) {
  const uid = useId();
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(0);
  const listRef = useRef<HTMLDivElement>(null);

  const q = normalize(query.trim());
  const filtered = useMemo(
    () => (q ? commands.filter((c) => normalize(`${c.label} ${c.keywords ?? ""} ${c.group ?? ""}`).includes(q)) : commands),
    [commands, q],
  );
  const activeIdx = Math.min(active, Math.max(filtered.length - 1, 0));

  useEffect(() => {
    listRef.current?.querySelector(`[data-idx="${activeIdx}"]`)?.scrollIntoView({ block: "nearest" });
  }, [activeIdx]);

  function run(i: number) {
    const c = filtered[i];
    if (!c) return;
    onClose();
    c.run();
  }

  function onKeyDown(e: KeyboardEvent) {
    const n = filtered.length;
    if (!n) return;
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setActive((activeIdx + 1) % n);
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setActive((activeIdx - 1 + n) % n);
    } else if (e.key === "Enter") {
      e.preventDefault();
      run(activeIdx);
    }
  }

  return (
    <div onKeyDown={onKeyDown}>
      <div className="flex items-center gap-3 border-b border-line px-4">
        <Search size={16} className="text-ink-3" />
        <input
          autoFocus
          role="combobox"
          aria-expanded
          aria-controls={`${uid}-list`}
          aria-activedescendant={filtered.length ? `${uid}-${activeIdx}` : undefined}
          value={query}
          onChange={(e) => {
            setQuery(e.target.value);
            setActive(0);
            onQueryChange?.(e.target.value);
          }}
          placeholder={placeholder}
          className="h-12 w-full bg-transparent text-[15px] outline-none placeholder:text-ink-3"
        />
        {loading && <span className="size-4 animate-spin rounded-full border-2 border-ink-3 border-t-transparent" />}
        <Kbd>Esc</Kbd>
      </div>
      <div ref={listRef} id={`${uid}-list`} role="listbox" className="max-h-[50vh] overflow-auto p-2">
        {filtered.length === 0 && <p className="px-3 py-8 text-center text-sm text-ink-3">Nada encontrado</p>}
        {filtered.map((c, i) => {
          const showGroup = !!c.group && c.group !== filtered[i - 1]?.group;
          return (
            <div key={c.id}>
              {showGroup && <p className="px-3 pt-2 pb-1 text-[10px] font-extrabold tracking-[0.06em] text-ink-3 uppercase">{c.group}</p>}
              <div
                id={`${uid}-${i}`}
                data-idx={i}
                role="option"
                aria-selected={i === activeIdx}
                onMouseMove={() => setActive(i)}
                onClick={() => run(i)}
                className={cn("flex cursor-pointer items-center gap-3 rounded-lg px-3 py-2 text-sm", i === activeIdx && "bg-surface-2")}
              >
                {c.icon && <span className="grid size-5 place-items-center text-ink-3">{c.icon}</span>}
                <span className="flex-1 truncate">{c.label}</span>
                {c.hint && <span className="text-xs text-ink-3">{c.hint}</span>}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
