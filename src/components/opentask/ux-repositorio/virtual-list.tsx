import { useVirtualizer } from "@tanstack/react-virtual";
import { useRef, type ReactNode } from "react";
import { cn } from "./cn";

/**
 * Lista virtualizada: só desenha o que está na tela (milhares de itens sem travar).
 * O contêiner precisa ter altura definida (ex.: `className="h-[600px]"` ou flex-1).
 * `header` fica fixo no topo do próprio contêiner de rolagem (acompanha a rolagem horizontal).
 */
export function VirtualList<T>({
  items,
  estimateSize = 36,
  overscan = 8,
  getKey,
  renderItem,
  className,
  header,
  footer,
  headerHeight = 0,
  testId,
}: {
  items: T[];
  estimateSize?: number;
  overscan?: number;
  getKey: (item: T, index: number) => string;
  renderItem: (item: T, index: number) => ReactNode;
  className?: string;
  header?: ReactNode;
  /** Fica fixo no rodapé do contêiner de rolagem (ex.: totais da tabela). */
  footer?: ReactNode;
  headerHeight?: number;
  testId?: string;
}) {
  const parentRef = useRef<HTMLDivElement>(null);
  // eslint-disable-next-line react-hooks/incompatible-library
  const virtualizer = useVirtualizer({
    count: items.length,
    getScrollElement: () => parentRef.current,
    estimateSize: () => estimateSize,
    overscan,
    scrollMargin: headerHeight,
    getItemKey: (i) => getKey(items[i], i),
  });

  return (
    <div ref={parentRef} data-testid={testId} className={cn("overflow-auto", className)}>
      {header && <div className="sticky top-0 z-10">{header}</div>}
      <div style={{ height: virtualizer.getTotalSize(), position: "relative", width: "100%" }}>
        {virtualizer.getVirtualItems().map((v) => (
          <div
            key={v.key}
            data-index={v.index}
            ref={virtualizer.measureElement}
            style={{ position: "absolute", top: 0, left: 0, width: "100%", transform: `translateY(${v.start - headerHeight}px)` }}
          >
            {renderItem(items[v.index], v.index)}
          </div>
        ))}
      </div>
      {footer && <div className="sticky bottom-0 z-10">{footer}</div>}
    </div>
  );
}
