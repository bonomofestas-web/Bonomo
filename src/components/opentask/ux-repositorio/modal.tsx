import {
  FloatingFocusManager,
  FloatingNode,
  FloatingOverlay,
  FloatingPortal,
  FloatingTree,
  useDismiss,
  useFloating,
  useFloatingNodeId,
  useFloatingParentNodeId,
  useInteractions,
  useRole,
} from "@floating-ui/react";
import { X } from "lucide-react";
import type { ComponentType, ReactNode } from "react";
import { cn } from "./cn";
import { IconButton } from "./button";

type Common = {
  open: boolean;
  onClose: () => void;
  title?: string;
  description?: string;
  children: ReactNode;
  footer?: ReactNode;
};

/**
 * Registra a janela na árvore do Floating UI. Assim, uma janela aberta DENTRO de outra
 * (ex.: confirmação sobre o painel da tarefa) é tratada como filha: o foco do teclado e o Esc
 * não brigam com a janela de baixo.
 */
function useLayer(open: boolean, onClose: () => void) {
  const nodeId = useFloatingNodeId();
  const { refs, context } = useFloating({ nodeId, open, onOpenChange: (o) => !o && onClose() });
  const dismiss = useDismiss(context, { outsidePressEvent: "mousedown" });
  const role = useRole(context, { role: "dialog" });
  const { getFloatingProps } = useInteractions([dismiss, role]);
  return { nodeId, refs, context, getFloatingProps };
}

/** Garante que exista uma árvore (a janela de nível mais alto cria; as filhas reaproveitam). */
export function withLayerTree<P extends object>(Inner: ComponentType<P>): ComponentType<P> {
  function WithTree(props: P) {
    const parentId = useFloatingParentNodeId();
    const inner = <Inner {...props} />;
    return parentId === null ? <FloatingTree>{inner}</FloatingTree> : inner;
  }
  return WithTree;
}

const MODAL_SIZES = { sm: "max-w-sm", md: "max-w-lg", lg: "max-w-2xl", xl: "max-w-4xl", task: "max-w-[1440px] h-[94vh] max-h-[94vh]!", taskFull: "max-w-none h-[calc(100vh-24px)] max-h-[calc(100vh-24px)]!" };

function ModalInner({ open, onClose, title, description, children, footer, size = "md", bare }: Common & { size?: keyof typeof MODAL_SIZES; bare?: boolean }) {
  const { nodeId, refs, context, getFloatingProps } = useLayer(open, onClose);
  if (!open) return null;
  return (
    <FloatingNode id={nodeId}>
      <FloatingPortal>
        <FloatingOverlay lockScroll className="z-[2050] grid place-items-center bg-[var(--ot-overlay)] p-4 animate-fade">
          <FloatingFocusManager context={context}>
            <div
              ref={refs.setFloating}
              {...getFloatingProps()}
              aria-label={title}
              className={cn(
                "flex max-h-[90vh] w-full flex-col rounded-2xl border border-line bg-surface shadow-pop animate-pop outline-none",
                MODAL_SIZES[size],
              )}
            >
              {!bare && (title || description) && (
                <header className="flex items-start justify-between gap-4 border-b border-line px-[22px] py-[18px]">
                  <div className="space-y-0.5">
                    {title && <h2 className="text-[1.05rem] font-extrabold tracking-[-0.01em] text-ink">{title}</h2>}
                    {description && <p className="text-[12.5px] text-ink-3">{description}</p>}
                  </div>
                  <IconButton label="Fechar" size="sm" onClick={onClose}>
                    <X size={16} />
                  </IconButton>
                </header>
              )}
              {bare ? <div className="min-h-0 flex-1 overflow-hidden rounded-2xl">{children}</div> : <div className="min-h-0 flex-1 overflow-auto px-[22px] py-4">{children}</div>}
              {footer && <footer className="flex justify-end gap-2 border-t border-line px-[22px] py-3.5">{footer}</footer>}
            </div>
          </FloatingFocusManager>
        </FloatingOverlay>
      </FloatingPortal>
    </FloatingNode>
  );
}

/** Janela modal centralizada. */
export const Modal = withLayerTree(ModalInner);

function DrawerInner({ open, onClose, title, children, footer, width = 720 }: Common & { width?: number }) {
  const { nodeId, refs, context, getFloatingProps } = useLayer(open, onClose);
  if (!open) return null;
  return (
    <FloatingNode id={nodeId}>
      <FloatingPortal>
        <FloatingOverlay lockScroll className="z-[2050] flex justify-end bg-[var(--ot-overlay)] backdrop-blur-[4px] animate-fade">
          <FloatingFocusManager context={context}>
            <div
              ref={refs.setFloating}
              {...getFloatingProps()}
              aria-label={title}
              style={{ width: `min(${width}px, 100vw)` }}
              className="flex h-full flex-col border-l border-line bg-surface shadow-pop animate-slide-in outline-none"
            >
              {children}
              {footer && <footer className="border-t border-line px-[22px] py-3.5">{footer}</footer>}
            </div>
          </FloatingFocusManager>
        </FloatingOverlay>
      </FloatingPortal>
    </FloatingNode>
  );
}

/** Painel lateral (ex.: painel da tarefa). */
export const Drawer = withLayerTree(DrawerInner);

/** Confirmação rápida (excluir, arquivar...). */
export function ConfirmDialog({
  open,
  onClose,
  onConfirm,
  title,
  description,
  confirmLabel = "Confirmar",
  danger,
}: {
  open: boolean;
  onClose: () => void;
  onConfirm: () => void;
  title: string;
  description?: string;
  confirmLabel?: string;
  danger?: boolean;
}) {
  return (
    <Modal
      open={open}
      onClose={onClose}
      title={title}
      description={description}
      size="sm"
      footer={
        <>
          <button type="button" onClick={onClose} className="h-9 rounded-lg border border-line px-3.5 text-[13px] font-bold text-ink-2 hover:bg-surface-2">
            Cancelar
          </button>
          <button
            type="button"
            onClick={() => {
              onConfirm();
              onClose();
            }}
            className={cn("h-9 rounded-lg px-4 text-[13px] font-extrabold text-white transition-all", danger ? "bg-danger hover:opacity-90" : "ot-grad")}
          >
            {confirmLabel}
          </button>
        </>
      }
    >
      <span />
    </Modal>
  );
}
