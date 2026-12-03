import {
  autoUpdate,
  flip,
  FloatingPortal,
  offset,
  shift,
  useDismiss,
  useFloating,
  useFocus,
  useHover,
  useInteractions,
  useMergeRefs,
  useRole,
  type Placement,
} from "@floating-ui/react";
import { cloneElement, useState, type ReactElement, type ReactNode } from "react";

export function Tooltip({
  content,
  children,
  placement = "top",
  delay = 350,
}: {
  content: ReactNode;
  children: ReactElement<Record<string, unknown>>;
  placement?: Placement;
  delay?: number;
}) {
  const [open, setOpen] = useState(false);
  const { refs, floatingStyles, context, isPositioned } = useFloating({
    open,
    onOpenChange: setOpen,
    placement,
    whileElementsMounted: autoUpdate,
    middleware: [offset(6), flip(), shift({ padding: 8 })],
  });
  const hover = useHover(context, { move: false, delay: { open: delay, close: 0 } });
  const focus = useFocus(context);
  const dismiss = useDismiss(context);
  const role = useRole(context, { role: "tooltip" });
  const { getReferenceProps, getFloatingProps } = useInteractions([hover, focus, dismiss, role]);

  const childRef = (children.props as { ref?: unknown }).ref;
  const ref = useMergeRefs([refs.setReference, childRef as never]);

  return (
    <>
      {cloneElement(children, { ref, ...getReferenceProps(children.props) })}
      {open && content && (
        <FloatingPortal>
          <div
            ref={refs.setFloating}
            style={{ ...floatingStyles, visibility: isPositioned ? undefined : "hidden" }}
            {...getFloatingProps()}
            className="z-[2090] max-w-xs rounded-lg border border-line bg-[var(--ot-tooltip-bg)] px-2.5 py-1.5 text-[11.5px] font-semibold text-ink shadow-pop animate-fade"
          >
            {content}
          </div>
        </FloatingPortal>
      )}
    </>
  );
}
