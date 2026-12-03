import {
  autoUpdate,
  flip,
  FloatingFocusManager,
  FloatingPortal,
  offset,
  shift,
  size,
  useClick,
  useDismiss,
  useFloating,
  useInteractions,
  useMergeRefs,
  useRole,
  type Placement,
} from "@floating-ui/react";
import { cloneElement, useState, type ReactElement, type ReactNode } from "react";
import { cn } from "./cn";

export type PopoverApi = { close: () => void };

export type PopoverProps = {
  /** Elemento que abre o popover (um único elemento, ex.: <button>). */
  trigger: ReactElement<Record<string, unknown>>;
  children: ReactNode | ((api: PopoverApi) => ReactNode);
  placement?: Placement;
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  /** Painel com a mesma largura do gatilho. */
  matchWidth?: boolean;
  /** Largura mínima do painel (px). */
  minWidth?: number;
  className?: string;
  disabled?: boolean;
  /** Foca o primeiro elemento focável ao abrir (padrão) ou nenhum (-1). */
  initialFocus?: number;
};

/**
 * Popover base (usado por Select, DatePicker, TagPicker, Menu...).
 * Fecha com Esc/clique fora, devolve o foco ao gatilho, reposiciona sozinho.
 */
export function Popover({
  trigger,
  children,
  placement = "bottom-start",
  open: openProp,
  onOpenChange,
  matchWidth,
  minWidth,
  className,
  disabled,
  initialFocus = 0,
}: PopoverProps) {
  const [inner, setInner] = useState(false);
  const controlled = openProp !== undefined;
  const open = controlled ? openProp : inner;

  const setOpen = (v: boolean) => {
    if (!controlled) setInner(v);
    onOpenChange?.(v);
  };

  const { refs, floatingStyles, context, isPositioned } = useFloating({
    open,
    onOpenChange: setOpen,
    placement,
    whileElementsMounted: autoUpdate,
    middleware: [
      offset(6),
      flip({ padding: 8 }),
      shift({ padding: 8 }),
      size({
        padding: 8,
        apply({ rects, availableHeight, elements }) {
          const el = elements.floating;
          el.style.maxHeight = `${Math.max(180, availableHeight)}px`;
          if (matchWidth) el.style.width = `${rects.reference.width}px`;
          else el.style.minWidth = `${Math.max(minWidth ?? 0, rects.reference.width)}px`;
        },
      }),
    ],
  });

  const click = useClick(context, { enabled: !disabled });
  const dismiss = useDismiss(context);
  const role = useRole(context, { role: "dialog" });
  const { getReferenceProps, getFloatingProps } = useInteractions([click, dismiss, role]);

  const triggerRef = (trigger.props as { ref?: unknown }).ref;
  const mergedRef = useMergeRefs([refs.setReference, triggerRef as never]);

  const content = typeof children === "function" ? children({ close: () => setOpen(false) }) : children;

  return (
    <>
      {cloneElement(trigger, {
        ref: mergedRef,
        ...getReferenceProps(trigger.props),
        "data-open": open ? "" : undefined,
      })}
      {open && (
        <FloatingPortal>
          <FloatingFocusManager context={context} modal={false} initialFocus={initialFocus} returnFocus>
            <div
              ref={refs.setFloating}
              style={{ ...floatingStyles, visibility: isPositioned ? undefined : "hidden" }}
              {...getFloatingProps()}
              className={cn(
                "z-[2070] overflow-auto rounded-xl border border-line bg-surface text-ink shadow-pop animate-pop outline-none",
                className,
              )}
            >
              {content}
            </div>
          </FloatingFocusManager>
        </FloatingPortal>
      )}
    </>
  );
}
