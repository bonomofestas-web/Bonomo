import {
  autoUpdate,
  flip,
  FloatingFocusManager,
  FloatingPortal,
  offset,
  shift,
  useDismiss,
  useFloating,
  useInteractions,
  useRole,
} from "@floating-ui/react";
import { useState, type KeyboardEvent, type ReactElement, type ReactNode } from "react";
import { cn } from "./cn";
import { Popover } from "./popover";

export type MenuItem =
  | { type: "separator"; id: string }
  | {
      id: string;
      label: string;
      icon?: ReactNode;
      shortcut?: string;
      danger?: boolean;
      disabled?: boolean;
      onSelect: () => void;
    };

/** Lista de itens com navegação por setas, Home/End e Enter. */
export function MenuList({ items, onDone }: { items: MenuItem[]; onDone: () => void }) {
  function onKeyDown(e: KeyboardEvent<HTMLDivElement>) {
    const nodes = Array.from(e.currentTarget.querySelectorAll<HTMLElement>('[role="menuitem"]:not([disabled])'));
    if (nodes.length === 0) return;
    const idx = nodes.indexOf(document.activeElement as HTMLElement);
    let next = -1;
    if (e.key === "ArrowDown") next = (idx + 1) % nodes.length;
    else if (e.key === "ArrowUp") next = (idx - 1 + nodes.length) % nodes.length;
    else if (e.key === "Home") next = 0;
    else if (e.key === "End") next = nodes.length - 1;
    if (next >= 0) {
      e.preventDefault();
      nodes[next].focus();
    }
  }

  return (
    <div role="menu" onKeyDown={onKeyDown} className="min-w-48 p-1">
      {items.map((it) =>
        "type" in it ? (
          <div key={it.id} role="separator" className="my-1 h-px bg-line" />
        ) : (
          <button
            key={it.id}
            type="button"
            role="menuitem"
            disabled={it.disabled}
            onClick={() => {
              it.onSelect();
              onDone();
            }}
            className={cn(
              "flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-sm outline-none transition-colors",
              "focus-visible:bg-surface-2 hover:bg-surface-2 disabled:opacity-40",
              it.danger ? "text-danger" : "text-ink",
            )}
          >
            {it.icon && <span className="grid size-4 place-items-center text-ink-3">{it.icon}</span>}
            <span className="flex-1 truncate">{it.label}</span>
            {it.shortcut && <span className="text-xs text-ink-3">{it.shortcut}</span>}
          </button>
        ),
      )}
    </div>
  );
}

/** Menu suspenso a partir de um botão. */
export function Menu({
  trigger,
  items,
  placement = "bottom-end",
}: {
  trigger: ReactElement<Record<string, unknown>>;
  items: MenuItem[];
  placement?: "bottom-end" | "bottom-start" | "right-start";
}) {
  return (
    <Popover trigger={trigger} placement={placement} minWidth={192}>
      {({ close }) => <MenuList items={items} onDone={close} />}
    </Popover>
  );
}

/** Menu de clique direito sobre qualquer área. */
export function ContextMenu({ items, children, className }: { items: MenuItem[]; children: ReactNode; className?: string }) {
  const [open, setOpen] = useState(false);
  const { refs, floatingStyles, context } = useFloating({
    open,
    onOpenChange: setOpen,
    placement: "bottom-start",
    whileElementsMounted: autoUpdate,
    middleware: [offset(2), flip(), shift({ padding: 8 })],
  });
  const dismiss = useDismiss(context);
  const role = useRole(context, { role: "menu" });
  const { getFloatingProps } = useInteractions([dismiss, role]);

  return (
    <div
      className={className}
      onContextMenu={(e) => {
        e.preventDefault();
        refs.setPositionReference({
          getBoundingClientRect: () => ({
            x: e.clientX,
            y: e.clientY,
            width: 0,
            height: 0,
            top: e.clientY,
            right: e.clientX,
            bottom: e.clientY,
            left: e.clientX,
          }),
        });
        setOpen(true);
      }}
    >
      {children}
      {open && (
        <FloatingPortal>
          <FloatingFocusManager context={context} modal={false}>
            <div
              ref={refs.setFloating}
              style={floatingStyles}
              {...getFloatingProps()}
              className="z-[2070] rounded-xl border border-line bg-surface shadow-pop animate-pop outline-none"
            >
              <MenuList items={items} onDone={() => setOpen(false)} />
            </div>
          </FloatingFocusManager>
        </FloatingPortal>
      )}
    </div>
  );
}
